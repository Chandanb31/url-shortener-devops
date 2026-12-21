variable "region" {
  description = "AWS region to deploy into"
  type        = string
  default     = "ap-south-1" # Mumbai
}

variable "project" {
  description = "Name prefix for all resources"
  type        = string
  default     = "linkops"
}

variable "instance_type" {
  description = "EC2 size (t3.micro is free-tier eligible in most regions)"
  type        = string
  default     = "t3.micro"
}

variable "public_key_path" {
  description = "Path to your SSH public key, used to log in to the server"
  type        = string
  default     = "~/.ssh/linkops.pub"
}

variable "allowed_ssh_cidr" {
  description = "Your IP in CIDR form, e.g. 203.0.113.10/32. Only this address can SSH in."
  type        = string
}
