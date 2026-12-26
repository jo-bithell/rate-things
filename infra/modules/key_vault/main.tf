data "azurerm_client_config" "current" {}

resource "random_string" "kv_suffix" {
  length  = 4
  special = false
  upper   = false

  # An imported suffix always reads as special/upper = true. Without this,
  # Terraform would generate a new suffix and replace the resource it names.
  lifecycle {
    ignore_changes = [special, upper]
  }
}

resource "azurerm_key_vault" "this" {
  name                       = "${substr(var.name_prefix, 0, 15)}-kv-${random_string.kv_suffix.result}"
  location                   = var.location
  resource_group_name        = var.resource_group_name
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  soft_delete_retention_days = 7
  tags                       = var.tags

  access_policy {
    tenant_id = data.azurerm_client_config.current.tenant_id
    object_id = data.azurerm_client_config.current.object_id

    secret_permissions = ["Get", "List", "Set", "Delete", "Purge", "Recover"]
  }

  # The Function Apps' access is granted by separate azurerm_key_vault_access_policy
  # resources. Without this, an apply can reset the vault to only the policy above
  # and cut the live API off from its secrets.
  lifecycle {
    ignore_changes = [access_policy]
  }
}

resource "azurerm_key_vault_secret" "jwt_signing_key" {
  name         = "jwt-signing-key"
  value        = var.jwt_signing_key
  key_vault_id = azurerm_key_vault.this.id
}

resource "azurerm_key_vault_secret" "cosmos_connection_string" {
  name         = "cosmos-connection-string"
  value        = var.cosmos_connection_string
  key_vault_id = azurerm_key_vault.this.id
}
