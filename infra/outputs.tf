output "resource_group_name" {
  value = module.resource_group.name
}

output "cosmos_account_endpoint" {
  value = module.cosmos_db.endpoint
}

output "function_app_name" {
  description = "Value for the FUNCTION_APP_NAME GitHub environment variable."
  value       = module.function_app.function_app_name
}

output "api_base_url" {
  description = "Value for the API_BASE_URL GitHub environment variable."
  value       = "https://${module.function_app.default_hostname}/api"
}

output "legacy_function_app_name" {
  description = "Value FUNCTION_APP_NAME goes back to when rolling back. Null once the legacy API is removed."
  value       = module.function_app.legacy_function_app_name
}

output "static_web_app_default_hostname" {
  value = module.static_web_app.default_hostname
}

output "static_web_app_api_key" {
  value     = module.static_web_app.api_key
  sensitive = true
}
