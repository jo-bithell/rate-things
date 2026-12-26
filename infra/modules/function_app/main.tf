data "azurerm_client_config" "current" {}

resource "random_string" "storage_suffix" {
  length  = 6
  special = false
  upper   = false

  # An imported suffix always reads as special/upper = true. Without this,
  # Terraform would generate a new suffix and replace the resource it names.
  lifecycle {
    ignore_changes = [special, upper]
  }
}

resource "azurerm_storage_account" "this" {
  name                     = "${replace(var.name_prefix, "-", "")}fn${random_string.storage_suffix.result}"
  resource_group_name      = var.resource_group_name
  location                 = var.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  tags                     = var.tags
}

resource "azurerm_log_analytics_workspace" "this" {
  name                = "${var.name_prefix}-law"
  location            = var.location
  resource_group_name = var.resource_group_name
  sku                 = "PerGB2018"
  retention_in_days   = 30
  tags                = var.tags
}

resource "azurerm_application_insights" "this" {
  name                = "${var.name_prefix}-appi"
  location            = var.location
  resource_group_name = var.resource_group_name
  workspace_id        = azurerm_log_analytics_workspace.this.id
  application_type    = "web"
  tags                = var.tags
}

# --- Pay-per-use API (Flex Consumption) ------------------------------------
# Scales to zero, so it costs nothing while idle. The frontend calls it directly
# rather than through a Static Web Apps linked backend: Microsoft doesn't list
# Flex Consumption as a supported linked-backend plan, and linking would also
# force the paid Static Web Apps tier.

resource "azurerm_storage_container" "deployments" {
  name                  = "flex-deployments" # dev already has an unrelated "deployments"
  storage_account_id    = azurerm_storage_account.this.id
  container_access_type = "private"
}

resource "azurerm_service_plan" "flex" {
  name                = "${var.name_prefix}-flex-plan"
  location            = var.location
  resource_group_name = var.resource_group_name
  os_type             = "Linux"
  sku_name            = "FC1"
  tags                = var.tags
}

resource "azurerm_function_app_flex_consumption" "this" {
  name                = "${var.name_prefix}-flex-func"
  location            = var.location
  resource_group_name = var.resource_group_name
  service_plan_id     = azurerm_service_plan.flex.id
  https_only          = true

  # Same storage account as before: uploaded images live in it, and the API finds
  # it through AzureWebJobsStorage, which the provider sets from these values.
  storage_container_type      = "blobContainer"
  storage_container_endpoint  = "${azurerm_storage_account.this.primary_blob_endpoint}${azurerm_storage_container.deployments.name}"
  storage_authentication_type = "StorageAccountConnectionString"
  storage_access_key          = azurerm_storage_account.this.primary_access_key

  runtime_name          = "dotnet-isolated"
  runtime_version       = "10.0"
  instance_memory_in_mb = 2048

  # Caps how far a traffic spike or abuse can push up the bill.
  maximum_instance_count = var.maximum_instance_count

  tags = var.tags

  identity {
    type = "SystemAssigned"
  }

  site_config {
    application_insights_connection_string = azurerm_application_insights.this.connection_string
    application_insights_key               = azurerm_application_insights.this.instrumentation_key

    # The browser calls this API cross-origin. Only the site's own origins are allowed.
    cors {
      allowed_origins = var.allowed_origins
    }
  }

  app_settings = {
    CosmosDb__ConnectionString = "@Microsoft.KeyVault(SecretUri=${var.cosmos_connection_string_secret_uri})"
    Jwt__SigningKey            = "@Microsoft.KeyVault(SecretUri=${var.jwt_signing_key_secret_uri})"
    Jwt__Issuer                = "ratethings-api"
    Jwt__Audience              = "ratethings-client"
  }

  lifecycle {
    ignore_changes = [
      tags["hidden-link: /app-insights-resource-id"], # set by Azure
    ]
  }
}

resource "azurerm_key_vault_access_policy" "flex_function_app" {
  key_vault_id = var.key_vault_id
  tenant_id    = data.azurerm_client_config.current.tenant_id
  object_id    = azurerm_function_app_flex_consumption.this.identity[0].principal_id

  secret_permissions = ["Get", "List"]
}

# --- Legacy always-on API (B1) ----------------------------------------------
# Kept only until the site has switched to the Flex Consumption app above. Set
# keep_legacy_api = false to remove it. See infra/README.md.

resource "azurerm_service_plan" "this" {
  count = var.keep_legacy_api ? 1 : 0

  name                = "${var.name_prefix}-plan"
  location            = var.compute_location
  resource_group_name = var.resource_group_name
  os_type             = "Linux"
  sku_name            = "B1" # Y1 (Consumption) quota is broken on this subscription; see infra/README.md.
  tags                = var.tags
}

resource "azurerm_linux_function_app" "this" {
  count = var.keep_legacy_api ? 1 : 0

  name                = "${var.name_prefix}-func"
  location            = var.compute_location
  resource_group_name = var.resource_group_name
  service_plan_id     = azurerm_service_plan.this[0].id

  storage_account_name       = azurerm_storage_account.this.name
  storage_account_access_key = azurerm_storage_account.this.primary_access_key

  tags = var.tags

  identity {
    type = "SystemAssigned"
  }

  site_config {
    application_insights_connection_string = azurerm_application_insights.this.connection_string
    application_insights_key               = azurerm_application_insights.this.instrumentation_key

    application_stack {
      dotnet_version              = "10.0"
      use_dotnet_isolated_runtime = true
    }

    # No cors block: the Static Web App reaches this API through its linked-backend
    # proxy (see azurerm_static_web_app_function_app_registration), which is a
    # server-to-server call and isn't subject to browser CORS. Leaving this open
    # would let any origin call the API directly with a stolen/guessed token.
  }

  app_settings = {
    FUNCTIONS_WORKER_RUNTIME   = "dotnet-isolated"
    CosmosDb__ConnectionString = "@Microsoft.KeyVault(SecretUri=${var.cosmos_connection_string_secret_uri})"
    Jwt__SigningKey            = "@Microsoft.KeyVault(SecretUri=${var.jwt_signing_key_secret_uri})"
    Jwt__Issuer                = "ratethings-api"
    Jwt__Audience              = "ratethings-client"
  }

  lifecycle {
    ignore_changes = [
      app_settings["WEBSITE_RUN_FROM_PACKAGE"],
      # Azure sets these itself: the sign-in rule comes from the Static Web Apps
      # link and keeps this API reachable only through the site.
      auth_settings_v2,
      tags["hidden-link: /app-insights-resource-id"],
    ]
  }
}

# This access policy can only be created after the function app exists (it needs
# the app's managed-identity principal_id), which means on first-ever deploy the
# app_settings above may briefly fail to resolve their @Microsoft.KeyVault(...)
# references. Azure retries resolution automatically; restart the app once post-
# deploy if it doesn't pick them up on its own.
resource "azurerm_key_vault_access_policy" "function_app" {
  count = var.keep_legacy_api ? 1 : 0

  key_vault_id = var.key_vault_id
  tenant_id    = data.azurerm_client_config.current.tenant_id
  object_id    = azurerm_linux_function_app.this[0].identity[0].principal_id

  secret_permissions = ["Get", "List"]
}
