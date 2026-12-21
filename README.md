# LinkOps: URL Shortener with CI/CD on AWS

A URL shortener (FastAPI, PostgreSQL, React) built to show the full DevOps lifecycle:
**Docker** images, a **Docker Compose** stack with **Prometheus and Grafana** monitoring, **GitHub Actions** CI/CD,
**Terraform** for the AWS infrastructure (EC2, ECR, IAM), and **Kubernetes** manifests with health probes and autoscaling.

![App](docs/app.png)

## What it does

- Turns a long URL into a short one like `/s/Ab3dE9x`, or a custom ending like `/s/my-resume`
- Redirects visitors and counts every click (with a 7-day click chart per link)
- Exposes `/health` (liveness), `/ready` (readiness, checks the database) and `/metrics` (Prometheus)

## Architecture

```mermaid
flowchart LR
  dev[git push] --> ci[GitHub Actions CI<br/>tests, build, smoke test,<br/>terraform + k8s validate]
  ci --> cd[GitHub Actions CD]
  cd -->|push images| ecr[(Amazon ECR)]
  cd -->|ssh deploy| ec2[EC2 server<br/>created by Terraform]
  ecr --> ec2
  subgraph ec2stack [Docker Compose on EC2]
    nginx[nginx + React] --> api[FastAPI]
    api --> pg[(PostgreSQL)]
  end
  ec2 --- ec2stack
  prom[Prometheus] -->|scrape /metrics| api
  graf[Grafana] --> prom
```

| Area | What is used | Where |
|---|---|---|
| App | FastAPI, SQLAlchemy, PostgreSQL, React + TypeScript | `backend/`, `frontend/` |
| Containers | Multi-stage Dockerfiles, non-root user, health checks, nginx reverse proxy | `backend/Dockerfile`, `frontend/Dockerfile` |
| Local stack | Docker Compose: app, database, Prometheus, Grafana | `docker-compose.yml` |
| CI | Tests against a real PostgreSQL service, frontend build, image build + smoke test, Terraform and Kubernetes validation | `.github/workflows/ci.yml` |
| CD | Build and push images to ECR tagged with the commit SHA, deploy to EC2 over SSH, smoke test | `.github/workflows/cd.yml` |
| Infrastructure as Code | Terraform: security group, EC2 (Ubuntu 24.04, Docker installed on boot), 2 ECR repos with lifecycle policy, IAM role so the server pulls images without keys | `infra/terraform/` |
| Kubernetes | Deployments with liveness/readiness probes, resource limits, zero-downtime rolling updates, HPA (2 to 5 pods at 70% CPU), PVC for Postgres | `k8s/` |
| Monitoring | Prometheus metrics (request rate, p95 latency, 5xx rate, links created, redirects) and a provisioned Grafana dashboard | `monitoring/` |

![Grafana](docs/grafana.png)

## Run it locally (Docker)

Needs Docker Desktop.

```bash
docker compose up --build
```

| URL | What |
|---|---|
| http://localhost:8080 | The app |
| http://localhost:8000/docs | API docs |
| http://localhost:9090 | Prometheus |
| http://localhost:3000 | Grafana (admin / admin), dashboard **LinkOps service** |

Stop it with `docker compose down` (add `-v` to also delete the database).

## Run it without Docker (development)

```bash
# backend (uses a local SQLite file by default)
cd backend
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000

# frontend, in a second terminal
cd frontend
npm install
npm run dev                       # http://localhost:5173
```

Tests: `cd backend && pytest -q`

## Run it on Kubernetes (minikube)

```bash
minikube start
minikube addons enable metrics-server
docker compose build backend frontend
minikube image load linkops-backend:latest
minikube image load linkops-frontend:latest
kubectl apply -k k8s/
kubectl -n linkops get pods
minikube service frontend -n linkops   # opens the app
```

## Deploy to AWS (Terraform + GitHub Actions)

AWS charges for resources while they run. A `t3.micro` server is free-tier eligible on many accounts. Run `terraform destroy` when you are done.

1. **Create an SSH key**
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/linkops -N ""
   ```
2. **Create the infrastructure**
   ```bash
   cd infra/terraform
   cp terraform.tfvars.example terraform.tfvars   # put your public IP in allowed_ssh_cidr
   terraform init
   terraform plan
   terraform apply
   ```
   Outputs: the server IP, app URL and ECR repository URLs.
3. **Add GitHub secrets** (repo → Settings → Secrets and variables → Actions)
   - Secrets: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (an IAM user that can push to ECR), `EC2_HOST` (server IP), `EC2_SSH_KEY` (contents of `~/.ssh/linkops`)
   - Variables: `DEPLOY_ENABLED` = `true`, `AWS_REGION` = `ap-south-1`
4. **Push to `main`.** CI runs the tests, then CD builds the images, pushes them to ECR and deploys them to the server. Open `http://<server-ip>`.
5. **Clean up:** `terraform destroy`

## Project structure

```
url-shortener-devops/
├── backend/                 FastAPI app, tests, Dockerfile
├── frontend/                React app, nginx config, Dockerfile
├── docker-compose.yml       local stack with monitoring
├── deploy/                  production compose file used on EC2
├── monitoring/              Prometheus config, Grafana datasource + dashboard
├── k8s/                     Kubernetes manifests (kubectl apply -k k8s/)
├── infra/terraform/         AWS infrastructure as code
└── .github/workflows/       CI and CD pipelines
```

## API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/links` | Create a short link `{ "url": "...", "alias": "optional" }` |
| GET | `/api/links` | Recent links |
| GET | `/api/links/{code}` | One link with clicks per day |
| GET | `/api/overview` | Totals |
| GET | `/s/{code}` | Redirect (307) and count the click |
| GET | `/health`, `/ready`, `/metrics` | Probes and Prometheus metrics |
