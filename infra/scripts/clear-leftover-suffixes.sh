#!/usr/bin/env bash
# Clears generated name suffixes left in a state file by an apply that failed
# before it created anything. They don't match the real resources, so Terraform
# would otherwise plan to replace those resources under new names.
#
#   infra/scripts/clear-leftover-suffixes.sh dev|prod
#
# Only edits the state file, never Azure resources. Saves a backup first, and
# refuses to run if the state holds anything but random_string suffixes and lookups.
# Run preview.sh for the same environment first: it sets up the working copy.
set -euo pipefail

env="${1:-}"
case "$env" in dev | prod) ;; *) echo "Usage: $0 dev|prod" >&2; exit 2 ;; esac

cd "$(dirname "$0")/../.work/$env"
ARM_SUBSCRIPTION_ID="$(az account show --query id -o tsv)"
export ARM_SUBSCRIPTION_ID

state="$(terraform state list)"
[ -n "$state" ] || { echo "[$env] Nothing to clear."; exit 0; }

# Data sources ("data.") are read-only lookups that Terraform repeats on every run.
if real="$(grep -vE '^(module\.[a-z_]+\.)*(random_string\.[a-z_]+|data\.[a-z_]+\.[a-z_]+)$' <<<"$state")"; then
  echo "[$env] Stopped: the state file tracks real resources, so nothing was cleared:" >&2
  echo "$real" >&2
  exit 1
fi

backup="$HOME/ratethings-$env-state-$(date +%Y%m%d-%H%M%S).json"
terraform state pull >"$backup"
[ -s "$backup" ] || { echo "[$env] Stopped: the backup is empty." >&2; exit 1; }
echo "[$env] Backup saved to $backup"

mapfile -t leftovers <<<"$state"
terraform state rm "${leftovers[@]}"
