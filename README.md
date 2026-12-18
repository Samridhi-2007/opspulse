# OpsPulse

OpsPulse is a MERN operations dashboard for HTTP service availability, incidents, and infrastructure metrics from the machine running the backend. It uses React/Vite, Express, MongoDB/Mongoose, Prometheus, host exporters, and Grafana.

## Features

- Scheduled HTTP/HTTPS availability checks, response times, history, and incidents.
- Viewer and Admin accounts with bcrypt password hashes, JWT sessions, CSRF checks, and role-protected APIs.
- Prometheus/Grafana host monitoring with separate Windows and Linux scrape configurations.
- Grafana dashboards for CPU, RAM, disk usage, uptime, and network throughput.

Website/API checks and infrastructure metrics are separate data sources: the first reports whether configured URLs respond; the second reports resources on the OpsPulse backend host.

## Requirements

- Node.js 20 or newer and npm.
- MongoDB running locally or a MongoDB URI you control.
- Docker Desktop with Docker Compose for the local Prometheus/Grafana stack.
- For the Windows host profile, Windows Exporter installed on the backend host. For Linux, the Compose profile starts Node Exporter with host filesystem and process metrics.

## Local application setup

1. Install dependencies in `backend` and `frontend` with `npm install`.
2. Copy `backend/.env.example` to `backend/.env`. Set a MongoDB URI, a private random `JWT_SECRET` of at least 32 bytes, and (for the initial administrator) a separate random `ADMIN_BOOTSTRAP_SECRET`. Set `CORS_ORIGIN` to the exact frontend origin. Never commit `.env` files.
3. Start MongoDB, then start the API with `npm run dev` from `backend`.
4. Copy `frontend/.env.example` to `frontend/.env`, adjust the API URL and host label if needed, then run `npm run dev` from `frontend`.
5. Create the initial administrator once using the bootstrap API (see Authentication below). Public sign-up always creates a Viewer account.

For deployment, use HTTPS, set `NODE_ENV=production`, use strong random secrets, set explicit CORS origins, and use a dedicated MongoDB database with backups. The Vercel frontend uses `frontend/vercel.json` to proxy `/api/*` to the Render API so the browser sees authentication cookies as first-party. Keep the deployed frontend on this same-origin API path; a direct browser call to the separate `onrender.com` host can be blocked by third-party-cookie restrictions even with `SameSite=None; Secure`.

## Authentication and roles

The browser uses an HTTP-only `opspulse_session` cookie. JWTs are signed with HS256, expire after 15 minutes, and are checked against the user's token version on each request. Logout increments that version to invalidate issued tokens and clears the cookie. There is no refresh token; users sign in again when a session expires. State-changing requests require the `opspulse_csrf` cookie value in the `X-CSRF-Token` header. Local cookies use `SameSite=Strict`; production cookies use `SameSite=None; Secure` through the same-origin Vercel proxy.

| Role | Access |
| --- | --- |
| Viewer | Read dashboard, services, check history, and incidents; create services. |
| Admin | Viewer access plus update/delete services, trigger a manual check, and acknowledge incidents. |

Registration accepts email and a password of at least 12 characters and at most 72 UTF-8 bytes, hashes it with bcrypt, and ignores any requested role. Admin bootstrap is only open when `ADMIN_BOOTSTRAP_SECRET` is configured, only works once, and is permanently closed after its database latch is claimed. Keep the secret private and remove it from the runtime environment after bootstrap. If bootstrap is interrupted after the latch is claimed, inspect the `bootstrapstates` collection before attempting recovery.

### One-time administrator bootstrap

The endpoint requires a valid CSRF cookie/header and the separate `X-Admin-Bootstrap-Secret` header. Use a password manager to generate a unique password. Run this only against the intended local OpsPulse database:

```powershell
$env:ADMIN_BOOTSTRAP_SECRET = Read-Host 'Bootstrap secret configured for the API'
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$csrf = Invoke-RestMethod -WebSession $session -Uri http://localhost:5000/api/auth/csrf
$headers = @{
  'X-CSRF-Token' = $csrf.csrfToken
  'X-Admin-Bootstrap-Secret' = $env:ADMIN_BOOTSTRAP_SECRET
}
$body = @{ email = 'admin@example.test'; password = '<unique password from your password manager>' } | ConvertTo-Json
Invoke-RestMethod -Method Post -WebSession $session -Headers $headers -ContentType 'application/json' -Uri http://localhost:5000/api/auth/bootstrap-admin -Body $body
$env:ADMIN_BOOTSTRAP_SECRET = $null
```

Avoid putting real passwords or secrets into shell history. After creating the Admin, remove `ADMIN_BOOTSTRAP_SECRET` from the running environment and restart the API.

## API reference

Application endpoints use the `/api` prefix. Except `GET /health` and `GET /auth/csrf`, application API endpoints require an authenticated session. `GET /metrics` is outside `/api`; it requires the configured bearer token in every environment. All state-changing requests require CSRF validation. Admin-only endpoints are marked below.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /auth/csrf` | Public | Issues a CSRF cookie and returns its matching token. |
| `POST /auth/register` | Public, rate-limited | Creates a Viewer and signs it in. Body: `{ email, password }`. |
| `POST /auth/login` | Public, rate-limited | Signs in. Body: `{ email, password }`. |
| `POST /auth/bootstrap-admin` | One-time secret, rate-limited | Creates the first Admin. Requires `X-Admin-Bootstrap-Secret`. |
| `GET /auth/me` | Signed in | Returns the current user's ID, email, and role. |
| `POST /auth/logout` | Signed in | Invalidates the user's JWT sessions and clears the cookie. |
| `GET /health` | Public | Basic API process health response; contains no infrastructure metrics. |
| `GET /metrics` | Bearer token | Prometheus exposition for process and HTTP request metrics. Returns 503 until a metrics token is configured. |
| `GET /dashboard` | Signed in | Service summary, availability metrics, recent checks, incidents. |
| `GET /services`, `GET /services/:id` | Signed in | Read service information. |
| `GET /services/:id/checks?limit=50` | Signed in | Read a service's check history (maximum 200). |
| `POST /services/:id/check` | Admin | Trigger a manual HTTP check. Scheduled checks do not use this route. |
| `POST /services` | Authenticated user (Viewer or Admin) | Create a monitored service. |
| `PATCH /services/:id` | Admin | Update a monitored service. |
| `DELETE /services/:id` | Admin | Delete service and its check/incident history. |
| `GET /incidents?status=OPEN` | Signed in | Read incidents; optional status is `OPEN`, `ACKNOWLEDGED`, or `RESOLVED`. |
| `PATCH /incidents/:id/acknowledge` | Admin | Acknowledge an open incident. |

Login allows 10 attempts per IP per 15 minutes; registration allows 5 attempts per IP per hour. Authentication errors do not disclose whether an email exists. Prometheus, Grafana, and exporter endpoints are separate from the application API and are not proxied through the Vercel frontend.

## Infrastructure monitoring

The repository includes a local Prometheus/Grafana stack and a production Grafana Cloud path. These are separate deployments: Vercel and Render do not run the local Docker Compose stack. The dashboards query actual Prometheus series and show no sample or static values.

The API exposes `GET /metrics` in Prometheus text format. It records actual Node.js process CPU time, resident/heap memory, process uptime, completed HTTP request totals, and response-time histograms. The CPU series is process CPU time (cores used), not total machine CPU percentage. The endpoint returns `503` unless `PROMETHEUS_METRICS_TOKEN` is configured and returns `401` unless the caller supplies that token as a bearer credential. Never put this token or Grafana Cloud credentials in a `VITE_` variable.

The existing OS dashboards report machine-wide CPU, memory, disk, uptime, and network metrics only when Windows Exporter or Node Exporter is running on that host and being scraped. Render does not expose its host exporter to this app, so the production Grafana Cloud dashboard covers the OpsPulse Node process and HTTP requests only. It does not claim to report Render host disk/network or total-host CPU.

- **Windows:** Windows Exporter is installed on the host as a Windows service and exposes only the CPU, memory, logical disk, network, and system collectors. Prometheus uses `host.docker.internal:9182` from Docker Desktop. Its Windows Firewall access must remain restricted to the local Docker Desktop path; do not add a broad inbound rule.
- **Linux:** Compose starts Node Exporter with read-only host mounts for `/proc`, `/sys`, and `/`, and the host PID namespace. Prometheus scrapes it over the private Compose network.
- **Backend process:** Prometheus scrapes `http://host.docker.internal:5000/metrics` in local Compose using a bearer token. Set `PROMETHEUS_METRICS_TOKEN` in `backend/.env` and write the same value without a trailing newline to `monitoring/.metrics-token`; that file is gitignored and mounted read-only inside Prometheus. The endpoint excludes its own scrape from request totals.
- Prometheus (`9090`), Grafana (`3000`), and the optional host-mapped Node Exporter (`9100`) bind to `127.0.0.1` by default. Grafana anonymous access and self-registration are disabled; set its initial admin password in the local monitoring env file. Do not change bind addresses to public interfaces without an access-control and TLS plan.

### Start the Windows monitoring stack

1. Copy `monitoring/.env.windows.example` to `monitoring/.env.monitoring` and replace the Grafana password and metrics token with long random values. Set the same metrics token in `backend/.env`, then write it without a trailing newline to `monitoring/.metrics-token` (PowerShell: `$token = Read-Host 'Metrics token'; Set-Content -NoNewline -Path .\.metrics-token -Value $token`).
2. Install the pinned Windows Exporter MSI (v0.32.2) from the [official releases](https://github.com/prometheus-community/windows_exporter/releases). Use `monitoring/windows-exporter.yml` as its config file, do not install the installer's broad firewall exception, and keep Windows Firewall enabled. Confirm the exporter is only reachable on the machine and from the local Docker Desktop path.
   From an elevated PowerShell prompt in the directory containing the MSI, pass its full config path:

   ```powershell
   msiexec /i .\windows_exporter-0.32.2-amd64.msi --% CONFIG_FILE="C:\path\to\opspulse\monitoring\windows-exporter.yml" REMOVE=FirewallException
   ```

3. Start the exporter service, then run from `monitoring`: `docker compose --env-file .env.monitoring up -d`.
4. Open Grafana at `http://localhost:3000`, sign in with the configured admin password, and open **OpsPulse / OpsPulse Infrastructure — Windows host**. Check Prometheus at `http://localhost:9090/targets`; `windows-host` should be `UP`.
5. Stop the containers with `docker compose --env-file .env.monitoring down`. Stop the host exporter service separately if desired.

### Start the Linux monitoring stack

1. Copy `monitoring/.env.linux.example` to `monitoring/.env.monitoring`, set a long random Grafana admin password and metrics token, and set the same metrics token in `backend/.env` and `monitoring/.metrics-token`.
2. From `monitoring`, run `docker compose --profile linux --env-file .env.monitoring up -d`.
3. Open Grafana and select **OpsPulse / OpsPulse Infrastructure — Linux host**. Check `http://localhost:9090/targets`; `linux-host` should be `UP`.
4. Stop the stack with `docker compose --profile linux --env-file .env.monitoring down`.

The Windows and Linux host targets/dashboard files are intentionally separate. Set the local `VITE_INFRASTRUCTURE_GRAFANA_URL` to the dashboard for the active local host profile. The `opspulse-backend.json` dashboard contains API process metrics and is provisioned locally with the host dashboards.

### Optional: Grafana Cloud Monitoring Setup

Grafana Cloud monitoring is optional. You can run the core OpsPulse application without it. Each developer who wants Cloud metrics needs their own Grafana Cloud account and Prometheus remote-write credentials; these are separate from GitHub repository access.

From the `monitoring` directory:

1. Copy `.env.monitoring.example` to `.env.monitoring` (`Copy-Item .env.monitoring.example .env.monitoring` in PowerShell). Replace the placeholders with your Cloud URL, username, API key, and the deployed OpsPulse backend hostname. Keep the file private.
2. Generate a random metrics token and set the same value as `PROMETHEUS_METRICS_TOKEN` on the OpsPulse backend and in `.env.monitoring`. The `GRAFANA_ADMIN_PASSWORD` placeholder is needed for Compose to read the local Grafana service definition; Alloy does not use it. Replace it before starting local Grafana.
3. Start Alloy:

   ```sh
   docker compose --env-file .env.monitoring --profile cloud up -d alloy
   ```

Alloy scrapes the deployed backend's protected `/metrics` endpoint and forwards the metrics to Grafana Cloud. This local collector runs in Docker on your computer: the computer and container must remain running for collection to continue. Stop it with `docker compose --env-file .env.monitoring --profile cloud stop alloy`.

### Production Grafana Cloud setup

The deployed application does not include Grafana, Prometheus, or an OS exporter. To send real Render API metrics to Grafana Cloud:

1. Create a Grafana Cloud stack with a Prometheus metrics instance. In the Cloud Portal, open the Prometheus instance details and note its remote-write URL and username. Create a Cloud Access Policy token with metrics write permission. Grafana documents the [Prometheus remote-write endpoint and credentials](https://grafana.com/docs/grafana-cloud/send-data/metrics/metrics-prometheus/) and [Alloy remote-write configuration](https://grafana.com/docs/grafana-cloud/send-data/alloy/reference/components/prometheus/prometheus.remote_write/).
2. Set `PROMETHEUS_METRICS_TOKEN` in the Render **API web service** environment to a new, long random secret. Keep it private. The endpoint is enabled only when this variable exists.
3. Deploy a separate always-on **background worker** for Grafana Alloy from this repository. Use Docker with repository root as the build context and `monitoring/Dockerfile.alloy` as the Dockerfile. This collector must be able to make outbound HTTPS requests and reach the public Render API. It does not need an inbound public port.
4. Set these variables on the Alloy worker only:

   | Variable | Value |
   | --- | --- |
   | `OPSPULSE_METRICS_HOST` | `opspulse-9sm4.onrender.com` (hostname only) |
   | `OPSPULSE_METRICS_SCHEME` | `https` |
   | `PROMETHEUS_METRICS_TOKEN` | Same secret configured on the Render API |
   | `GRAFANA_CLOUD_PROMETHEUS_URL` | Cloud Prometheus remote-write URL (`https://…/api/prom/push`) |
   | `GRAFANA_CLOUD_PROMETHEUS_USERNAME` | Cloud Prometheus instance username/ID |
   | `GRAFANA_CLOUD_API_KEY` | Cloud Access Policy token with metrics write permission |

   The Alloy configuration scrapes `/metrics` every 15 seconds and remote-writes the series to Grafana Cloud. Credentials stay on the server-side services; do not set them in Vercel.
5. Import `monitoring/grafana/opspulse-backend-cloud.json` into the Grafana Cloud stack and select its Prometheus data source when prompted. The file `monitoring/grafana/dashboards/opspulse-backend.json` remains provisioned for the local Grafana stack.
6. Set Vercel's `VITE_INFRASTRUCTURE_GRAFANA_URL` to the URL of the imported Grafana Cloud dashboard, and redeploy the frontend. The Infrastructure page shows “Monitoring is not configured” and hides the link if this variable is unset or still points to localhost in a production build.
7. Verify `/metrics` returns `401` without the bearer token and `200` with it, check Alloy logs for successful scrapes/remote writes, and confirm `opspulse_process_uptime_seconds` returns data in Grafana Explore. A configured link alone does not mean the collector or datasource is healthy.

For a local Alloy-to-Cloud experiment, the optional Compose `cloud` profile reads the same environment variables. Do not use that profile as a durable production collector from a personal computer.

## Ports and environment variables

| Component | Local port | Environment/config |
| --- | ---: | --- |
| React/Vite | 5173 | `VITE_API_BASE_URL`, `VITE_INFRASTRUCTURE_GRAFANA_URL` |
| OpsPulse API | 5000 | `PORT`, `MONGODB_URI`, `JWT_SECRET`, `ADMIN_BOOTSTRAP_SECRET`, `CORS_ORIGIN`, `NODE_ENV`, `PROMETHEUS_METRICS_TOKEN` |
| MongoDB | 27017 | Local MongoDB default; set `MONGODB_URI` to your own database. |
| Prometheus | 9090 | `PROMETHEUS_BIND`, `PROMETHEUS_PORT`, `PROMETHEUS_CONFIG` |
| Grafana | 3000 | `GRAFANA_BIND`, `GRAFANA_PORT`, `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD`, `GRAFANA_ROOT_URL` |
| Windows Exporter | 9182 | `monitoring/windows-exporter.yml`; native Windows service. |
| Node Exporter | 9100 | `NODE_EXPORTER_PORT`; Linux Compose profile only. |
| Grafana Alloy | — | `GRAFANA_CLOUD_PROMETHEUS_URL`, `GRAFANA_CLOUD_PROMETHEUS_USERNAME`, `GRAFANA_CLOUD_API_KEY`, `PROMETHEUS_METRICS_TOKEN`, `OPSPULSE_METRICS_HOST`, `OPSPULSE_METRICS_SCHEME`; cloud Compose profile or production background worker. |

See [architecture documentation](docs/architecture.md) for the component and data-flow diagrams.

## Development checks

```powershell
# Isolated backend auth/config integration tests
Set-Location backend
npm test

# Backend syntax
Get-ChildItem src -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
node --check server.js

# Frontend build and lint
Set-Location ..\frontend
npm run build
npm run lint
```

The backend test suite starts a pinned MongoDB 7.0.14 test server with database `opspulse_auth_test`; on first run, MongoDB Memory Server downloads the binary into ignored `backend/.mongodb-binaries`. It does not use `MONGODB_URI`. Do not run destructive tests against a production URI.
