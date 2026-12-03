# Printed after `terraform apply` (and any time with `terraform output`).

output "url" {
  description = "Open this in the browser (give the boot script ~5 minutes first)"
  value       = "https://${local.site_host}"
}

output "elastic_ip" {
  description = "Point your domain's A record here (deSEC)"
  value       = aws_eip.scout.public_ip
}

output "instance_id" {
  value = aws_instance.scout.id
}

output "shell" {
  description = "Open a shell on the server (no SSH needed; requires the Session Manager plugin)"
  value       = "aws ssm start-session --region ${var.region} --target ${aws_instance.scout.id}"
}

output "boot_log" {
  description = "Run inside that shell to watch the boot script"
  value       = "sudo tail -f /var/log/cloud-init-output.log"
}
