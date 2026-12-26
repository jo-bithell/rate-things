resource "azurerm_static_web_app" "this" {
  name                = "${var.name_prefix}-swa"
  location            = var.location
  resource_group_name = var.resource_group_name
  sku_tier            = var.sku
  sku_size            = var.sku
  tags                = var.tags

  # Recorded by the GitHub deployment, not managed here.
  lifecycle {
    ignore_changes = [repository_branch, repository_url]
  }
}

# Only the legacy B1 API is linked, which needs the Standard SKU. The Flex
# Consumption API is called directly by the frontend.
resource "azurerm_static_web_app_function_app_registration" "this" {
  count = var.link_legacy_api ? 1 : 0

  static_web_app_id = azurerm_static_web_app.this.id
  function_app_id   = var.legacy_function_app_id
}
