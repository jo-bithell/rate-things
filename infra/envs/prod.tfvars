environment  = "prod"
location     = "eastus2"
project_name = "ratethings"
# App Service compute quota on this subscription is only granted in eastus, not
# eastus2 (Static Web Apps isn't available in eastus at all, hence the split).
function_app_compute_location = "eastus"
# jwt_signing_key should be supplied via TF_VAR_jwt_signing_key, not committed here.
# Both forms are listed so the site keeps working even if the bare domain ever
# stops redirecting to www.
site_origins = ["https://www.ratethings.uk", "https://ratethings.uk"]
# The site uses the pay-per-use API, so the B1 one and the paid tier it needed go.
keep_legacy_api    = false
static_web_app_sku = "Free"
