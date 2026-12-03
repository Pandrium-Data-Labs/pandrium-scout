# Inputs. Defaults cover everything except the two API keys, which come from environment
# variables (TF_VAR_groq_api_key / TF_VAR_tavily_api_key), never from a file in Git.

variable "region" {
  description = "AWS region (Sydney): the only region our Free-plan project allows"
  type        = string
  default     = "ap-southeast-2"
}

variable "instance_type" {
  description = "t3.small: 2 vCPU / 2 GB, Free-plan eligible"
  type        = string
  default     = "t3.small"
}

variable "root_volume_gb" {
  description = "OS + Docker images"
  type        = number
  default     = 16
}

variable "data_volume_gb" {
  description = "Separate volume mounted at /data (SQLite chats + TLS certs)"
  type        = number
  default     = 2
}

variable "domain" {
  description = "Public hostname (e.g. pandriumscout.dedyn.io) whose A record points at the Elastic IP. Empty = <ip-with-dashes>.sslip.io"
  type        = string
  default     = "pandriumscout.duckdns.org" # free DuckDNS name; deSEC's dedyn.io sign-ups were suspended
}

variable "repo_url" {
  description = "Public Git repo the instance clones at boot"
  type        = string
  default     = "https://github.com/Pandrium-Data-Labs/pandrium-scout.git"
}

variable "repo_ref" {
  description = "Branch or tag to deploy"
  type        = string
  default     = "main"
}

# ephemeral = Terraform uses the value during plan/apply but never writes it to the plan or state.
variable "groq_api_key" {
  description = "Groq API key (set TF_VAR_groq_api_key)"
  type        = string
  sensitive   = true
  ephemeral   = true
}

variable "tavily_api_key" {
  description = "Tavily API key (set TF_VAR_tavily_api_key)"
  type        = string
  sensitive   = true
  ephemeral   = true
}

variable "secrets_version" {
  description = "Bump (2, 3, ...) to push new key values to SSM"
  type        = number
  default     = 1
}

variable "budget_email" {
  description = "If set, AWS emails this address when the monthly bill passes $1"
  type        = string
  default     = ""
}
