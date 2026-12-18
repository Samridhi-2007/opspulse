# OpsPulse architecture

## Application components

```mermaid
flowchart LR
  Browser[React / Vite browser]
  API[Express API]
  DB[(MongoDB)]
  Scheduler[Health-check scheduler]
  Sites[Configured HTTP / HTTPS services]
  Auth[Auth middleware<br/>JWT + CSRF + RBAC]
  Browser -->|JSON API + HttpOnly session cookie| Auth
  Auth --> API
  API <--> DB
  Scheduler -->|periodic HTTP requests| Sites
  Scheduler -->|write check history/incidents| DB
  Browser -->|separate authenticated link| Grafana[Grafana]
```

The application API is responsible for website/API availability and incident state. The scheduler runs inside the backend process and invokes the monitoring service directly; it does not need a user JWT. Protected user routes read/write MongoDB through Express. Grafana is a separate service with its own login and is not embedded or proxied by the Express API.

## Authentication workflow

1. The browser obtains a CSRF value from `GET /api/auth/csrf`. The API sets `opspulse_csrf` and returns the same random value for the browser to retain in memory.
2. Sign-up (`POST /api/auth/register`) or sign-in (`POST /api/auth/login`) sends that value as `X-CSRF-Token`. The API hashes new passwords with bcrypt, creates/loads the user, and returns a 15-minute JWT in an HTTP-only `opspulse_session` cookie.
3. Subsequent protected requests send the session cookie automatically. Express verifies the JWT signature, issuer, expiration, user identity, and stored token version. The API returns the user's email and `Admin`/`Viewer` role through `GET /api/auth/me`.
4. Every state-changing request validates the CSRF cookie/header pair. Cookies use `SameSite=Strict`; the session cookie is secure-only when `NODE_ENV=production`. CORS allows only configured origins and credentials.
5. `POST /api/auth/logout` increments the account token version and clears the session cookie, invalidating all JWTs for that account. There is no refresh token.

Public registration always assigns `Viewer`. Any authenticated user can create a service. Admin authorization is applied server-side to service update/delete, manual checks, and incident acknowledgement. Viewers can read dashboard, service, history, and incident data. Hiding buttons in React is only a usability aid; Express role middleware is the enforcement point.

The initial Admin is created through `POST /api/auth/bootstrap-admin` only when `ADMIN_BOOTSTRAP_SECRET` is configured. The request requires CSRF plus `X-Admin-Bootstrap-Secret`. A unique MongoDB bootstrap latch permits one attempt; if it is claimed and user creation then fails, it fails closed and requires operator review of `bootstrapstates`. Remove the secret from the runtime environment after setup.

## Infrastructure metrics data flow

```mermaid
flowchart LR
  Host[OpsPulse backend host]
  API[Express API /metrics]
  Win[Windows Exporter<br/>9182]
  Node[Node Exporter<br/>9100]
  Prom[Prometheus<br/>15-second scrape<br/>15-day retention]
  Grafana[Grafana<br/>provisioned datasource + dashboards]
  Alloy[Grafana Alloy<br/>production collector]
  Cloud[Grafana Cloud Prometheus]
  App[OpsPulse React dashboard]
  API -->|process + HTTP metrics| Prom
  Host --> Win
  Host --> Node
  Win -. Windows deployment only .->|host.docker.internal:9182| Prom
  Node -. Linux deployment only .->|Compose network: node-exporter:9100| Prom
  Prom --> Grafana
  API -->|bearer-authenticated scrape| Alloy
  Alloy -->|Prometheus remote write| Cloud
  Cloud --> Grafana
  App -->|external link; Grafana sign-in required| Grafana
```

The local Windows/Linux exporters report host-wide metrics only on machines where they run. The Express `/metrics` endpoint reports actual Node process CPU time, resident/heap memory, uptime, request counts, and response-time histograms. In production, a separately deployed Alloy worker scrapes that endpoint with a bearer token and remote-writes to Grafana Cloud Prometheus. Render process metrics do not include host disk/network or total-host CPU. Grafana dashboard URLs are configured on the frontend using `VITE_INFRASTRUCTURE_GRAFANA_URL`; this is a public link, never a credential.

Website/API availability continues to flow separately:

```mermaid
flowchart LR
  Scheduler[OpsPulse scheduler] -->|HTTP status / latency| Endpoints[Configured public HTTP endpoints]
  Scheduler -->|checks and incidents| Mongo[(MongoDB)]
  API[Express API] --> Mongo
  React[OpsPulse dashboard] -->|authenticated API requests| API
```

## Private-by-default network layout

| Service | Port | Default reachability |
| --- | ---: | --- |
| Vite frontend | 5173 | Development server on local machine. |
| Express API | 5000 | Application API; `GET /api/health` is a minimal public liveness response. |
| Metrics | 5000 | `GET /metrics`; bearer-token protected in every environment and disabled with HTTP 503 until configured. |
| MongoDB | 27017 | Use a local/private MongoDB listener and a dedicated database. |
| Prometheus | 9090 | Docker maps to `127.0.0.1` only. No application proxy. |
| Grafana | 3000 | Docker maps to `127.0.0.1` only; anonymous access and sign-up disabled. |
| Windows Exporter | 9182 | Native Windows service; do not create a broad inbound firewall rule. |
| Node Exporter | 9100 | Linux Compose profile; host port maps to `127.0.0.1`, scrape stays on private Compose network. |

The Windows and Linux scrape configs (`monitoring/prometheus/windows.yml` and `linux.yml`) and host dashboards are distinct. Both scrape the local backend at `host.docker.internal:5000/metrics`; Windows targets Docker Desktop's `host.docker.internal:9182`, while Linux uses the Compose Node Exporter service. Production collection is configured in `monitoring/alloy/config.alloy`. The Alloy worker holds the Cloud write token and the API scrape token; neither is exposed to the frontend. Grafana links from OpsPulse require a separate Grafana login.

## Configuration and setup

Application configuration is described in the root README and `backend/.env.example`; local monitoring configuration is in `monitoring/.env.windows.example` and `monitoring/.env.linux.example`. The monitoring Compose file requires an explicit Grafana admin password and binds user-facing ports to loopback by default. The Windows profile requires installing the Windows Exporter service on the host. The Linux profile starts Node Exporter with the host PID namespace and read-only `/proc`, `/sys`, and root mounts so its metrics refer to the host. The production Alloy worker uses `monitoring/Dockerfile.alloy` and server-side environment variables documented in the root README.

The intended startup/shutdown instructions, API list, roles, ports, and environment variables are in [README.md](../README.md). No public deployment is configured by this repository.
