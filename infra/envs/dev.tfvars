environment  = "dev"
location     = "eastus2"
project_name = "ratethings"
# jwt_signing_key should be supplied via TF_VAR_jwt_signing_key, not committed here.
# Dev's B1 API (ratethings-dev-func on ratethings-dev-plan) and its link to the
# site were set up outside Terraform, so Terraform doesn't manage them. remove-old-api.sh deletes them.
keep_legacy_api    = false
static_web_app_sku = "Free"
