output "function_app_name" {
  value = azurerm_function_app_flex_consumption.this.name
}

output "default_hostname" {
  value = azurerm_function_app_flex_consumption.this.default_hostname
}

output "legacy_function_app_id" {
  value = one(azurerm_linux_function_app.this[*].id)
}

output "legacy_function_app_name" {
  value = one(azurerm_linux_function_app.this[*].name)
}
