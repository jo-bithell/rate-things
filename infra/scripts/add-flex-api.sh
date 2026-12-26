#!/usr/bin/env bash
# Creates the pay-per-use API next to an environment's current one.
#
#   infra/scripts/add-flex-api.sh dev|prod
#
# Runs preview.sh, then applies that exact preview, but only if it does nothing
# except create the four new resources and take over existing ones as they are.
# If it would change, replace or delete anything, it stops.
set -euo pipefail

env="${1:-}"
case "$env" in dev | prod) ;; *) echo "Usage: $0 dev|prod" >&2; exit 2 ;; esac

scripts="$(cd "$(dirname "$0")" && pwd)"
"$scripts/preview.sh" "$env"

cd "$scripts/../.work/$env"
ARM_SUBSCRIPTION_ID="$(az account show --query id -o tsv)"
export ARM_SUBSCRIPTION_ID

unexpected="$(terraform show -json "$env.tfplan" | jq -r '
  [ "module.function_app.azurerm_function_app_flex_consumption.this",
    "module.function_app.azurerm_key_vault_access_policy.flex_function_app",
    "module.function_app.azurerm_service_plan.flex",
    "module.function_app.azurerm_storage_container.deployments" ] as $new
  | .resource_changes[]
  | select(.change.actions != ["no-op"] and .change.actions != ["read"])
  | select((.change.actions == ["create"] and (.address | IN($new[]))) | not)
  | "\(.change.actions | join("+")) \(.address)"')"
if [ -n "$unexpected" ]; then
  echo "[$env] Stopped, nothing was applied. The preview also wants to:" >&2
  echo "$unexpected" >&2
  exit 1
fi

echo
read -r -p "[$env] Only the new API will be created. Type yes to go ahead: " answer
[ "$answer" = yes ] || { echo "Nothing was applied."; exit 1; }

terraform apply -input=false "$env.tfplan"

echo
echo "===== GitHub variables for the $env environment ====="
echo "FUNCTION_APP_NAME = $(terraform output -raw function_app_name)"
echo "API_BASE_URL      = $(terraform output -raw api_base_url)"
