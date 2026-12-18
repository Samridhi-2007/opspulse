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

The application API is responsible for website/API availability and incident state. The scheduler runs inside the backend process and invokes the monitoring service directly; it does not need a user JWT. Protected user routes read/write MongoDB through Express. Grafana is a separate local service with its own login and is not embedded or proxied by the Express API.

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
  Win[Windows Exporter<br/>9182]
  Node[Node Exporter<br/>9100]
  Prom[Prometheus<br/>15-second scrape<br/>15-day retention]
  Grafana[Grafana<br/>provisioned datasource + dashboards]
  App[OpsPulse React dashboard]
  Host --> Win
  Host --> Node
  Win -. Windows deployment only .->|host.docker.internal:9182| Prom
  Node -. Linux deployment only .->|Compose network: node-exporter:9100| Prom
  Prom --> Grafana
  App -->|external link; Grafana sign-in required| Grafana
```

The exporter is installed/run on the machine whose host resources are reported. On Windows, Windows Exporter gathers the `cpu`, `memory`, `logical_disk`, `net`, and `system` collectors; its config avoids process, user, service, and other unrelated host detail. On Linux, Node Exporter gathers OS/kernel metrics using read-only host mounts. Prometheus stores samples and Grafana queries them into the dashboards; values update only when actual exporter scrapes arrive.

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
| MongoDB | 27017 | Use a local/private MongoDB listener and a dedicated database. |
| Prometheus | 9090 | Docker maps to `127.0.0.1` only. No application proxy. |
| Grafana | 3000 | Docker maps to `127.0.0.1` only; anonymous access and sign-up disabled. |
| Windows Exporter | 9182 | Native Windows service; do not create a broad inbound firewall rule. |
| Node Exporter | 9100 | Linux Compose profile; host port maps to `127.0.0.1`, scrape stays on private Compose network. |

The Windows and Linux scrape configs (`monitoring/prometheus/windows.yml` and `linux.yml`) and dashboards are distinct. The Windows config targets Docker Desktop's `host.docker.internal:9182`; Linux uses the Compose service DNS name. Neither Prometheus nor Node Exporter is exposed through unauthenticated OpsPulse endpoints. Grafana links from OpsPulse require a separate Grafana login.

## Configuration and setup

Application configuration is described in the root README and `backend/.env.example`; monitoring-specific configuration is in `monitoring/.env.windows.example` and `monitoring/.env.linux.example`. The monitoring Compose file requires an explicit Grafana admin password and binds user-facing ports to loopback by default. The Windows profile requires installing the Windows Exporter service on the host. The Linux profile starts Node Exporter with the host PID namespace and read-only `/proc`, `/sys`, and root mounts so its metrics refer to the host.

The intended startup/shutdown instructions, API list, roles, ports, and environment variables are in [README.md](../README.md). No public deployment is configured by this repository.
