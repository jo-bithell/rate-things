variable "environment" {
  description = "Environment name (dev, prod, etc.) used in resource naming."
  type        = string
}

variable "location" {
  description = "Azure region for all resources. Must be a region that supports Microsoft.Web/staticSites (currently centralus, eastus2, westus2, westeurope, eastasia)."
  type        = string
  default     = "eastus2"
}

variable "function_app_compute_location" {
  description = "Azure region for the legacy B1 App Service Plan and Function App specifically. Leave blank to use `location`. Override when the Y1 (Consumption) plan quota isn't available in the primary region — check with `az quota show --resource-name Y1 --scope /subscriptions/<id>/providers/Microsoft.Web/locations/<region>`."
  type        = string
  default     = ""
}

variable "project_name" {
  description = "Short project name used as a naming prefix."
  type        = string
  default     = "ratethings"
}

variable "jwt_signing_key" {
  description = "Symmetric key used to sign JWTs. Generate a strong random value and pass via TF_VAR_jwt_signing_key or a tfvars file kept out of source control."
  type        = string
  sensitive   = true
}

variable "site_origins" {
  description = "Custom-domain origins the site is served from, e.g. [\"https://example.com\"]. The default azurestaticapps.net hostname is always allowed. No trailing slashes."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for o in var.site_origins : can(regex("^https://[^/*]+$", o))])
    error_message = "Each origin must look like https://example.com, with no path, trailing slash or wildcard."
  }
}

variable "keep_legacy_api" {
  description = "Keep the always-on B1 API and its Static Web Apps link. Set to false once the site uses the pay-per-use API. See infra/README.md."
  type        = bool
  default     = true
}

variable "static_web_app_sku" {
  description = "Static Web Apps tier: Standard while the legacy API is linked, Free afterwards."
  type        = string
  default     = "Standard"

  validation {
    condition     = contains(["Free", "Standard"], var.static_web_app_sku)
    error_message = "static_web_app_sku must be Free or Standard."
  }

  validation {
    condition     = var.static_web_app_sku == "Standard" || !var.keep_legacy_api
    error_message = "The Free tier can't have a linked API. Set keep_legacy_api = false and apply that first."
  }
}
