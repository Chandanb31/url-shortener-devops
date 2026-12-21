#!/bin/bash
# Runs once when the EC2 server first boots: installs Docker, Compose and the AWS CLI,
# and prepares /opt/linkops where the CD workflow deploys the app.
set -euxo pipefail

apt-get update -y
apt-get install -y ca-certificates curl unzip openssl

# Docker Engine + Compose plugin (official convenience script)
curl -fsSL https://get.docker.com | sh
usermod -aG docker ubuntu
systemctl enable --now docker

# AWS CLI v2, used to log in to ECR with the instance role
curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscliv2.zip
unzip -q /tmp/awscliv2.zip -d /tmp && /tmp/aws/install

# 1 GB swap so small instances don't run out of memory
fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# App folder and a database password generated on the server (never stored in git)
mkdir -p /opt/linkops
PW=$(openssl rand -hex 16)
cat > /opt/linkops/.env <<ENV
POSTGRES_USER=linkops
POSTGRES_PASSWORD=$PW
POSTGRES_DB=linkops
DATABASE_URL=postgresql://linkops:$PW@db:5432/linkops
ENV
chmod 600 /opt/linkops/.env
chown -R ubuntu:ubuntu /opt/linkops
