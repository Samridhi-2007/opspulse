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

All application endpoints use the `/api` prefix. Except `GET /health` and `GET /auth/csrf`, endpoints require an authenticated session. All state-changing requests require CSRF validation. Admin-only endpoints are marked below.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /auth/csrf` | Public | Issues a CSRF cookie and returns its matching token. |
| `POST /auth/register` | Public, rate-limited | Creates a Viewer and signs it in. Body: `{ email, password }`. |
| `POST /auth/login` | Public, rate-limited | Signs in. Body: `{ email, password }`. |
| `POST /auth/bootstrap-admin` | One-time secret, rate-limited | Creates the first Admin. Requires `X-Admin-Bootstrap-Secret`. |
| `GET /auth/me` | Signed in | Returns the current user's ID, email, and role. |
| `POST /auth/logout` | Signed in | Invalidates the user's JWT sessions and clears the cookie. |
| `GET /health` | Public | Basic API process health response; contains no infrastructure metrics. |
| `GET /dashboard` | Signed in | Service summary, availability metrics, recent checks, incidents. |
| `GET /services`, `GET /services/:id` | Signed in | Read service information. |
| `GET /services/:id/checks?limit=50` | Signed in | Read a service's check history (maximum 200). |
| `POST /services/:id/check` | Admin | Trigger a manual HTTP check. Scheduled checks do not use this route. |
| `POST /services` | Authenticated user (Viewer or Admin) | Create a monitored service. |
| `PATCH /services/:id` | Admin | Update a monitored service. |
| `DELETE /services/:id` | Admin | Delete service and its check/incident history. |
| `GET /incidents?status=OPEN` | Signed in | Read incidents; optional status is `OPEN`, `ACKNOWLEDGED`, or `RESOLVED`. |
| `PATCH /incidents/:id/acknowledge` | Admin | Acknowledge an open incident. |

Login allows 10 attempts per IP per 15 minutes; registration allows 5 attempts per IP per hour. Authentication errors do not disclose whether an email exists. Prometheus, Grafana, and exporter endpoints are separate from this API and are not proxied by it.

## Infrastructure monitoring

Metrics travel from the backend host's exporter to Prometheus at a 15-second scrape interval, are retained locally for 15 days, and are queried by Grafana. The provisioned dashboards use actual Prometheus time series; they do not contain sample or static metrics.

- **Windows:** Windows Exporter is installed on the host as a Windows service and exposes only the CPU, memory, logical disk, network, and system collectors. Prometheus uses `host.docker.internal:9182` from Docker Desktop. Its Windows Firewall access must remain restricted to the local Docker Desktop path; do not add a broad inbound rule.
- **Linux:** Compose starts Node Exporter with read-only host mounts for `/proc`, `/sys`, and `/`, and the host PID namespace. Prometheus scrapes it over the private Compose network.
- Prometheus (`9090`), Grafana (`3000`), and the optional host-mapped Node Exporter (`9100`) bind to `127.0.0.1` by default. Grafana anonymous access and self-registration are disabled; set its initial admin password in the local monitoring env file. Do not change bind addresses to public interfaces without an access-control and TLS plan.

### Start the Windows monitoring stack

1. Copy `monitoring/.env.windows.example` to `monitoring/.env.monitoring` and replace the Grafana password with a long random value.
2. Install the pinned Windows Exporter MSI (v0.32.2) from the [official releases](https://github.com/prometheus-community/windows_exporter/releases). Use `monitoring/windows-exporter.yml` as its config file, do not install the installer's broad firewall exception, and keep Windows Firewall enabled. Confirm the exporter is only reachable on the machine and from the local Docker Desktop path.
   From an elevated PowerShell prompt in the directory containing the MSI, pass its full config path:

   ```powershell
   msiexec /i .\windows_exporter-0.32.2-amd64.msi --% CONFIG_FILE="C:\path\to\opspulse\monitoring\windows-exporter.yml" REMOVE=FirewallException
   ```

3. Start the exporter service, then run from `monitoring`: `docker compose --env-file .env.monitoring up -d`.
4. Open Grafana at `http://localhost:3000`, sign in with the configured admin password, and open **OpsPulse / OpsPulse Infrastructure — Windows host**. Check Prometheus at `http://localhost:9090/targets`; `windows-host` should be `UP`.
5. Stop the containers with `docker compose --env-file .env.monitoring down`. Stop the host exporter service separately if desired.

### Start the Linux monitoring stack

1. Copy `monitoring/.env.linux.example` to `monitoring/.env.monitoring` and set a long random Grafana admin password.
2. From `monitoring`, run `docker compose --profile linux --env-file .env.monitoring up -d`.
3. Open Grafana and select **OpsPulse / OpsPulse Infrastructure — Linux host**. Check `http://localhost:9090/targets`; `linux-host` should be `UP`.
4. Stop the stack with `docker compose --profile linux --env-file .env.monitoring down`.

The Windows and Linux targets/dashboard files are intentionally separate. For Linux, set the frontend host label/exporter and dashboard URL in `frontend/.env` to describe that deployment. For Windows, the label should name the Windows machine that runs the API. Installing an exporter or starting the stack is local infrastructure work; this repository does not deploy or publish these services.

## Ports and environment variables

| Component | Local port | Environment/config |
| --- | ---: | --- |
| React/Vite | 5173 | `VITE_API_BASE_URL`, `VITE_INFRASTRUCTURE_GRAFANA_URL`, `VITE_INFRASTRUCTURE_HOST_LABEL`, `VITE_INFRASTRUCTURE_EXPORTER` |
| OpsPulse API | 5000 | `PORT`, `MONGODB_URI`, `JWT_SECRET`, `ADMIN_BOOTSTRAP_SECRET`, `CORS_ORIGIN`, `NODE_ENV` |
| MongoDB | 27017 | Local MongoDB default; set `MONGODB_URI` to your own database. |
| Prometheus | 9090 | `PROMETHEUS_BIND`, `PROMETHEUS_PORT`, `PROMETHEUS_CONFIG` |
| Grafana | 3000 | `GRAFANA_BIND`, `GRAFANA_PORT`, `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD`, `GRAFANA_ROOT_URL` |
| Windows Exporter | 9182 | `monitoring/windows-exporter.yml`; native Windows service. |
| Node Exporter | 9100 | `NODE_EXPORTER_PORT`; Linux Compose profile only. |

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
