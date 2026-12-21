output "server_public_ip" {
  description = "Put this in the EC2_HOST GitHub secret"
  value       = aws_instance.app.public_ip
}

output "app_url" {
  value = "http://${aws_instance.app.public_dns}"
}

output "ecr_repositories" {
  value = { for k, r in aws_ecr_repository.app : k => r.repository_url }
}

output "ssh_command" {
  value = "ssh -i ~/.ssh/linkops ubuntu@${aws_instance.app.public_ip}"
}
