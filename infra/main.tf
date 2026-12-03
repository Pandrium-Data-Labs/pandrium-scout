# Pandrium Scout on AWS: ONE EC2 instance running our docker compose (app + caddy).
#
#   Internet --443/80--> [Security group] --> EC2 (Elastic IP, <ip-with-dashes>.sslip.io)
#                                              ├─ caddy (HTTPS via Let's Encrypt)
#                                              └─ app   (FastAPI + LangGraph)
#   EC2 --IAM role--> SSM Parameter Store (/pandrium-scout/*: API keys, encrypted)
#   EC2 /data <-- separate encrypted EBS volume (chats + TLS certs survive instance replacement)
#
# Terraform words: a PROVIDER talks to an API (AWS); a RESOURCE is something Terraform creates
# and owns; a DATA source only looks something up; VARIABLES are inputs; OUTPUTS are printed
# after apply. Everything Terraform created is remembered in the STATE file (terraform.tfstate,
# git-ignored), so `plan` can show the diff and `destroy` knows what to delete.

terraform {
  required_version = ">= 1.11" # write-only arguments (value_wo) keep the API keys OUT of the state file
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
  # Added to every resource automatically (spec: tag everything).
  default_tags {
    tags = {
      Company = "pandrium"
      Project = "pandrium-scout"
    }
  }
}

# ---------- Look-ups (data sources: read-only) ----------

data "aws_caller_identity" "me" {}

# The default VPC every AWS account has: no networking to build or pay for.
data "aws_vpc" "default" {
  default = true
}

# One public subnet in a fixed AZ, so the data volume and the instance are always together.
data "aws_subnet" "public" {
  vpc_id            = data.aws_vpc.default.id
  availability_zone = "${var.region}a"
  default_for_az    = true
}

# Latest Amazon Linux 2023 image, published by AWS as a public SSM parameter.
data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

# ---------- Secrets: SSM Parameter Store (SecureString = encrypted with KMS) ----------
# value_wo = "write-only": sent to AWS but never saved in terraform.tfstate or the plan.
# To rotate a key: change TF_VAR_..., bump var.secrets_version, apply, then replace the instance.

resource "aws_ssm_parameter" "groq" {
  name             = "/pandrium-scout/GROQ_API_KEY"
  type             = "SecureString"
  value_wo         = var.groq_api_key
  value_wo_version = var.secrets_version
}

resource "aws_ssm_parameter" "tavily" {
  name             = "/pandrium-scout/TAVILY_API_KEY"
  type             = "SecureString"
  value_wo         = var.tavily_api_key
  value_wo_version = var.secrets_version
}

# ---------- IAM: what the instance itself is allowed to do ----------

resource "aws_iam_role" "scout" {
  name = "pandrium-scout-ec2"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

# Lets us open a shell through SSM Session Manager instead of SSH (no port 22, no key pair).
resource "aws_iam_role_policy_attachment" "ssm_core" {
  role       = aws_iam_role.scout.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

# Read OUR secrets only (/pandrium-scout/*), nothing else.
resource "aws_iam_role_policy" "read_secrets" {
  name = "read-pandrium-scout-params"
  role = aws_iam_role.scout.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["ssm:GetParameter", "ssm:GetParameters"]
      Resource = "arn:aws:ssm:${var.region}:${data.aws_caller_identity.me.account_id}:parameter/pandrium-scout/*"
    }]
  })
}

resource "aws_iam_instance_profile" "scout" {
  name = "pandrium-scout-ec2"
  role = aws_iam_role.scout.name
}

# ---------- Network: firewall + fixed public IP ----------

resource "aws_security_group" "web" {
  name        = "pandrium-scout-web"
  description = "HTTP/HTTPS only. No SSH: we use SSM Session Manager."
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "HTTP (Caddy redirects to HTTPS; also used by Lets Encrypt)"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    description = "Outbound: Groq, Tavily, GitHub, package repos, SSM"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# Elastic IP: the address never changes, so the sslip.io hostname (and its certificate) stays valid.
resource "aws_eip" "scout" {
  domain = "vpc"
  tags   = { Name = "pandrium-scout" }
}

locals {
  # Our own name (deSEC: pandriumscout.dedyn.io, A record -> the Elastic IP), or as a fallback
  # 13.233.1.2 -> 13-233-1-2.sslip.io : free DNS that resolves back to that IP.
  site_host = var.domain != "" ? var.domain : "${replace(aws_eip.scout.public_ip, ".", "-")}.sslip.io"
}

# ---------- Storage: chats live on their own volume ----------

resource "aws_ebs_volume" "data" {
  availability_zone = data.aws_subnet.public.availability_zone
  size              = var.data_volume_gb
  type              = "gp3"
  encrypted         = true
  tags              = { Name = "pandrium-scout-data" }
}

# ---------- The server ----------

resource "aws_instance" "scout" {
  ami                    = nonsensitive(data.aws_ssm_parameter.al2023.value)
  instance_type          = var.instance_type
  subnet_id              = data.aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.web.id]
  iam_instance_profile   = aws_iam_instance_profile.scout.name

  # IMDSv2 only (session tokens), and hop limit 1 so containers can't reach the metadata service.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = var.root_volume_gb
    encrypted   = true
  }

  # Boot script (runs once, as root). "\r" stripped in case Windows saved it with CRLF.
  user_data = replace(templatefile("${path.module}/user_data.sh", {
    region         = var.region
    site_host      = local.site_host
    repo_url       = var.repo_url
    repo_ref       = var.repo_ref
    data_volume_id = aws_ebs_volume.data.id
  }), "\r", "")
  user_data_replace_on_change = true # changed script => new instance (chats are safe on the data volume)

  # The secrets and permissions must exist before the boot script asks for them.
  depends_on = [
    aws_ssm_parameter.groq,
    aws_ssm_parameter.tavily,
    aws_iam_role_policy.read_secrets,
  ]

  lifecycle {
    ignore_changes = [ami] # a newer AL2023 image shouldn't silently replace the server
  }

  tags = { Name = "pandrium-scout" }
}

resource "aws_volume_attachment" "data" {
  device_name                    = "/dev/sdf"
  volume_id                      = aws_ebs_volume.data.id
  instance_id                    = aws_instance.scout.id
  stop_instance_before_detaching = true # clean unmount when the instance is replaced
}

resource "aws_eip_association" "scout" {
  instance_id   = aws_instance.scout.id
  allocation_id = aws_eip.scout.id
}

# ---------- Optional: email me if the month's bill passes $1 ----------

resource "aws_budgets_budget" "monthly" {
  count        = var.budget_email == "" ? 0 : 1
  name         = "pandrium-scout-monthly"
  budget_type  = "COST"
  limit_amount = "1"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.budget_email]
  }
}
