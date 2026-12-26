#!/usr/bin/env bash
# Removes an environment's old always-on API and moves its site to the Free tier.
# This is what stops the fixed monthly charges.
#
#   infra/scripts/remove-old-api.sh dev|prod
#
# Checks first that the published site calls the pay-per-use API and that the API
# answers. Shows each step, asks before it starts, and stops if Terraform wants to
# do anything beyond these removals. Safe to run again if it stops part-way.
#
# Switching back afterwards means creating the B1 plan and its API again. The
# database, images and secrets are not touched.
set -euo pipefail

env="${1:-}"
case "$env" in dev | prod) ;; *) echo "Usage: $0 dev|prod" >&2; exit 2 ;; esac

scripts="$(cd "$(dirname "$0")" && pwd)"
prefix="ratethings-$env"
rg="$prefix-rg"
work="$scripts/../.work/$env"
new_api="https://$prefix-flex-func.azurewebsites.net/api"
stop() { echo "[$env] Stopped: $*" >&2; exit 1; }

ARM_SUBSCRIPTION_ID="$(az account show --query id -o tsv)"
export ARM_SUBSCRIPTION_ID
swa="https://management.azure.com/subscriptions/$ARM_SUBSCRIPTION_ID/resourceGroups/$rg/providers/Microsoft.Web/staticSites/$prefix-swa"

# --- Is the site really using the new API?
site="https://$(az staticwebapp show -g "$rg" -n "$prefix-swa" --query defaultHostname -o tsv)"
bundles="$(curl -fsS "$site/" | grep -oE '/assets/[A-Za-z0-9_.-]+\.js' | sort -u || true)"
[ -n "$bundles" ] || stop "couldn't read the published site at $site"
uses_new_api=false
for bundle in $bundles; do
  code="$(curl -fsS "$site$bundle")"
  if grep -qF "$new_api" <<<"$code"; then uses_new_api=true; fi
done
$uses_new_api || stop "the published site doesn't call $new_api yet"

# Without a token the API should refuse with 401, which proves it is running.
status="$(curl -s -o /dev/null -m 90 -w '%{http_code}' "$new_api/topics" || true)"
[ "$status" = 401 ] || stop "the new API answered $status instead of 401"
echo "[$env] The site uses the new API, and the new API is running."

# apply_only ALLOWED_JSON [plan options]: applies a preview if every change in it
# is an "action address" pair in ALLOWED_JSON.
apply_only() {
  local allowed="$1" unexpected
  shift
  "$scripts/preview.sh" "$env" "$@"
  unexpected="$(cd "$work" && terraform show -json "$env.tfplan" | jq -r --argjson allowed "$allowed" '
    .resource_changes[]
    | select(.change.actions != ["no-op"] and .change.actions != ["read"])
    | "\(.change.actions | join("+")) \(.address)"
    | select(IN($allowed[]) | not)')"
  [ -z "$unexpected" ] || stop "Terraform also wants to: $unexpected"
  (cd "$work" && terraform apply -input=false "$env.tfplan")
}

echo
echo "This will permanently delete $prefix-func and $prefix-plan, and move $prefix-swa to the Free tier."
read -r -p "[$env] Type remove to go ahead: " answer
[ "$answer" = remove ] || { echo "Nothing was removed."; exit 1; }

# --- 1. Remove the old API, its plan and its link to the site
apply_only '[
  "delete module.static_web_app.azurerm_static_web_app_function_app_registration.this[0]",
  "delete module.function_app.azurerm_key_vault_access_policy.function_app[0]",
  "delete module.function_app.azurerm_linux_function_app.this[0]",
  "delete module.function_app.azurerm_service_plan.this[0]"
]' -var=static_web_app_sku=Standard

# Whatever was created outside Terraform, as on dev.
for kind in userProvidedFunctionApps linkedBackends; do
  names="$(az rest --method get --url "$swa/$kind?api-version=2023-12-01" --query 'value[].name' -o tsv)"
  for name in $names; do
    echo "[$env] Unlinking $name"
    az rest --method delete --url "$swa/$kind/$name?api-version=2023-12-01" -o none
  done
done
if [ -n "$(az functionapp list -g "$rg" --query "[?name=='$prefix-func'].name" -o tsv)" ]; then
  echo "[$env] Deleting $prefix-func"
  az functionapp delete -g "$rg" -n "$prefix-func" --keep-empty-plan -o none
fi
if [ -n "$(az appservice plan list -g "$rg" --query "[?name=='$prefix-plan'].name" -o tsv)" ]; then
  # Azure refuses this if anything else still runs on the plan.
  echo "[$env] Deleting $prefix-plan"
  az appservice plan delete -g "$rg" -n "$prefix-plan" --yes -o none
fi

# --- 2. Move the site to the Free tier
apply_only '["update module.static_web_app.azurerm_static_web_app.this"]'

echo
echo "===== $env: what is left ====="
echo "Plans (FC1 is the pay-per-use one):"
az appservice plan list -g "$rg" --query '[].{name:name, tier:sku.name}' -o table
echo "Site tier: $(az staticwebapp show -g "$rg" -n "$prefix-swa" --query sku.name -o tsv)"
echo "New API: $(curl -s -o /dev/null -m 90 -w '%{http_code}' "$new_api/topics" || true) (401 is right)"
