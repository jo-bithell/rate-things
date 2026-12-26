#!/usr/bin/env bash
# Previews what Terraform would do to an environment. Changes nothing.
#
#   infra/scripts/preview.sh dev|prod [extra terraform plan options]
#
# If resources exist in Azure but not in the environment's state file, this also
# writes import blocks, so that applying the preview takes over the existing
# resources instead of trying to create them again.
#
# Each environment is previewed in its own copy of the config, infra/.work/<env>,
# so dev and prod can't mix, even if both are previewed at the same time.
set -euo pipefail

env="${1:-}"
case "$env" in dev | prod) ;; *) echo "Usage: $0 dev|prod" >&2; exit 2 ;; esac
shift

cd "$(dirname "$0")/.."
work=".work/$env"
mkdir -p "$work"
rm -rf "$work"/*.tf "$work/modules" "$work/envs"
rm -f imports_dev.tf imports_prod.tf # left behind by an earlier version of this script
cp -R ./*.tf modules envs "$work/"
cd "$work"
prefix="ratethings-$env"
rg="$prefix-rg"
imports="imports.tf"

ARM_SUBSCRIPTION_ID="$(az account show --query id -o tsv)"
export ARM_SUBSCRIPTION_ID

kv="$(az keyvault list -g "$rg" --query '[0].name' -o tsv)"
TF_VAR_jwt_signing_key="$(az keyvault secret show --vault-name "$kv" -n jwt-signing-key --query value -o tsv)"
export TF_VAR_jwt_signing_key
[ -n "$TF_VAR_jwt_signing_key" ] || { echo "Could not read the JWT signing key from $kv" >&2; exit 1; }

state_sa="$(az storage account list -g ratethings-tfstate-rg --query '[0].name' -o tsv)"
terraform init -input=false -reconfigure \
  -backend-config="storage_account_name=$state_sa" \
  -backend-config="key=$prefix.tfstate" >/dev/null

# The B1 plan can live in a different region from everything else. Use its real one.
region="$(az appservice plan show -g "$rg" -n "$prefix-plan" --query location -o tsv 2>/dev/null | tr -d ' ' | tr '[:upper:]' '[:lower:]' || true)"
args=(-input=false "-var-file=envs/$env.tfvars")
[ -z "$region" ] || args+=("-var=function_app_compute_location=$region")
args+=("$@")

manages_legacy_api=true
if grep -qE '^keep_legacy_api *= *false' "envs/$env.tfvars"; then manages_legacy_api=false; fi

block() { printf 'import {\n  to = %s\n  id = "%s"\n}\n\n' "$1" "$2" >>"$imports"; }

# Imports any containers that exist in Azure but not in the state file.
import_containers() {
  local cosmos name address
  cosmos="$(az cosmosdb list -g "$rg" --query '[0].name' -o tsv)"
  existing_containers="$(az cosmosdb sql container list -g "$rg" -a "$cosmos" -d ratethings --query '[].name' -o tsv)"
  for name in $existing_containers; do
    address="module.cosmos_db.azurerm_cosmosdb_sql_container.$name"
    case "$name" in users | topics | entities | lists | friendships) ;; *) continue ;; esac
    if ! grep -qxF "$address" <<<"$state"; then
      block "$address" "/subscriptions/$ARM_SUBSCRIPTION_ID/resourceGroups/$rg/providers/Microsoft.DocumentDB/databaseAccounts/$cosmos/sqlDatabases/ratethings/containers/$name"
    fi
  done
}

write_imports() {
  local base="/subscriptions/$ARM_SUBSCRIPTION_ID/resourceGroups/$rg"
  local web="$base/providers/Microsoft.Web"
  local cosmos storage principal name kv_id="$base/providers/Microsoft.KeyVault/vaults/$kv"
  cosmos="$(az cosmosdb list -g "$rg" --query '[0].name' -o tsv)"
  storage="$(az storage account list -g "$rg" --query "[?starts_with(name, '${prefix//-/}fn')].name | [0]" -o tsv)"
  local cosmos_id="$base/providers/Microsoft.DocumentDB/databaseAccounts/$cosmos"

  block module.resource_group.azurerm_resource_group.this "$base"

  block module.cosmos_db.random_string.cosmos_suffix "${cosmos##*-}"
  block module.cosmos_db.azurerm_cosmosdb_account.this "$cosmos_id"
  block module.cosmos_db.azurerm_cosmosdb_sql_database.this "$cosmos_id/sqlDatabases/ratethings"

  block module.key_vault.random_string.kv_suffix "${kv##*-}"
  block module.key_vault.azurerm_key_vault.this "$kv_id"
  block module.key_vault.azurerm_key_vault_secret.jwt_signing_key \
    "$(az keyvault secret show --vault-name "$kv" -n jwt-signing-key --query id -o tsv)"
  name="$(az keyvault secret list --vault-name "$kv" --query "[?name=='cosmos-connection-string'].name" -o tsv)"
  if [ -n "$name" ]; then
    block module.key_vault.azurerm_key_vault_secret.cosmos_connection_string \
      "$(az keyvault secret show --vault-name "$kv" -n "$name" --query id -o tsv)"
  fi

  block module.function_app.random_string.storage_suffix "${storage#"${prefix//-/}fn"}"
  block module.function_app.azurerm_storage_account.this "$base/providers/Microsoft.Storage/storageAccounts/$storage"
  block module.function_app.azurerm_log_analytics_workspace.this "$base/providers/Microsoft.OperationalInsights/workspaces/$prefix-law"
  block module.function_app.azurerm_application_insights.this "$base/providers/Microsoft.Insights/components/$prefix-appi"
  block module.static_web_app.azurerm_static_web_app.this "$web/staticSites/$prefix-swa"

  $manages_legacy_api || return 0
  block 'module.function_app.azurerm_service_plan.this[0]' "$web/serverFarms/$prefix-plan"
  block 'module.function_app.azurerm_linux_function_app.this[0]' "$web/sites/$prefix-func"

  principal="$(az functionapp identity show -g "$rg" -n "$prefix-func" --query principalId -o tsv)"
  if [ -n "$principal" ] && [ -n "$(az keyvault show -n "$kv" --query "properties.accessPolicies[?objectId=='$principal'].objectId" -o tsv)" ]; then
    block 'module.function_app.azurerm_key_vault_access_policy.function_app[0]' "$kv_id/objectId/$principal"
  fi

  for name in $(az rest --method get --url "https://management.azure.com$web/staticSites/$prefix-swa/userProvidedFunctionApps?api-version=2023-12-01" --query 'value[].name' -o tsv); do
    block 'module.static_web_app.azurerm_static_web_app_function_app_registration.this[0]' "$web/staticSites/$prefix-swa/userProvidedFunctionApps/$name"
  done
}

state="$(terraform state list 2>/dev/null || true)"
if ! grep -q '^module\.resource_group\.' <<<"$state"; then
  if [ -n "$state" ]; then
    echo "[$env] Stopped: the state file has no resource group but does contain:" >&2
    echo "$state" >&2
    echo "If those are only random_string suffixes and data lookups, run infra/scripts/clear-leftover-suffixes.sh $env" >&2
    exit 1
  fi
  echo "[$env] The state file is empty, so importing what already exists."
  write_imports
fi
existing_containers=""
import_containers

plan="$env.tfplan"
terraform plan "${args[@]}" -out="$plan" >/dev/null

echo "===== $env (B1 region: $region) ====="
# Resource names, totals, and which settings change on existing resources.
# Subscription and object ids are masked, and so are values that may be secret.
terraform show -no-color "$plan" | awk '
  /^  # .* (will be|must be|has moved)/ { print; show = /updated in-place|must be replaced/; next }
  /^Plan:|^No changes/                  { print; next }
  /^    }$/                             { show = 0 }
  # App settings can hold secrets, so show their names but never their values.
  /^ +([~+-]|-\/\+) [a-z_]+ /           { settings = /app_settings/ }
  settings && /^ +([~+-]) +"/           { sub(/= .*/, "= <hidden>") }
  show && /^ +([~+-]|-\/\+) /           { print }
' | sed -E 's/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/<id>/g'

echo "--- database containers in Azure"
echo $existing_containers
echo "--- app settings on $prefix-func (names only)"
az functionapp config appsettings list -g "$rg" -n "$prefix-func" --query '[].name' -o tsv 2>/dev/null | sort | paste -sd' ' || true
