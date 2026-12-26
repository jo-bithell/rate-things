variable "name_prefix" {
  type = string
}

variable "location" {
  type = string
}

variable "resource_group_name" {
  type = string
}

variable "tags" {
  type    = map(string)
  default = {}
}

variable "sku" {
  type = string
}

variable "link_legacy_api" {
  type = bool
}

variable "legacy_function_app_id" {
  type    = string
  default = null
}
