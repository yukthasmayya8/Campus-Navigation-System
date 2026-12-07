# SMVITM Campus Navigation System

A full-stack campus wayfinding application for **Shri Madhwa Vadiraja Institute of Technology and Management (SMVITM), Bantakal, Karnataka**. Visitors can explore campus locations and navigate published walking routes; authorized administrators can maintain location data and record, review, and publish routes.

**Live application:** [campus-navigation-system-smvitm.netlify.app](https://campus-navigation-system-smvitm.netlify.app)

**API health:** [campus-navigation-system-5bj3.onrender.com/api/health](https://campus-navigation-system-5bj3.onrender.com/api/health)

> **Route integrity:** Directions use published walking-route recordings and connected paths in that verified network. The application does not invent a route when no usable recorded path connects the selected locations.

## Features

### Find places and plan a route

- Browse an interactive campus map and searchable building directory, with location details, categories, and photos.
- Search by location name or find nearby locations using device coordinates.
- Compare published route options and view route distance, waypoints, and recorded accessibility details.
- Plan a route through connected published recordings when no direct recording is available. One-way recordings are not reversed.
- Share a trip using `?from=<location-id>&to=<location-id>` URL parameters.

### Navigate with GPS

- Follow a selected route with live position, route progress, remaining distance, and landmark guidance.
- Filter GPS fixes and match the current position to recorded route geometry to reduce the effect of noisy readings.
- Receive off-route and arrival feedback. When another verified route is available, the app offers it for confirmation rather than switching automatically.
- Use optional compass and spoken guidance when supported by the browser and device.
- Report a missing place or location issue for administrator review.

### Administer campus data

- Manage locations, descriptions, categories, coordinates, images, activation status, and landmarks.
- Record walking paths using GPS, add waypoints, and update route details.
- Inspect routes and graph connectivity; publish or deactivate routes through the admin workflow.
- Review public location suggestions and field reports.
- Access version history, audit history, and Trash workflows according to account role.
- Use GPS diagnostics and field-survey tools to assess location data.

### Offline access

Previously synchronized active locations and published route recordings are available from the browser cache. The application shell and previously viewed map tiles can also be cached. Offline mode is read-only: authentication, administration, edits, uploads, route updates, and server-side rerouting require a network connection.

## How route planning works

The backend builds a weighted walking graph from active, published route recordings. Recorded paths can be traversed in either direction only when the route is marked bidirectional. Direct recorded alternatives are returned alongside a shortest connected path through the published network when one is available. The graph path is calculated by distance; a location must be anchored to the recorded network within the configured snap distance.

Navigation tracks progress along recorded geometry rather than estimating progress from straight-line distance to the destination. Recording gaps are not treated as walkable segments or included in route distance. GPS thresholds are safeguards, not guarantees of device accuracy. Seeded campus locations and route traces are demonstration data and should be field-verified before use for real-world directions.

## Architecture

```text
React + Leaflet web application
           │ HTTPS / REST
           ▼
Node.js + Express API
           │ PostgreSQL protocol
           ▼
PostgreSQL + PostGIS
```

The frontend is a Vite-built React single-page application. The Express API serves public and admin endpoints, validates requests, and enforces account roles. PostgreSQL stores campus locations, route recordings, waypoints, users, version history, and audit records; PostGIS supports spatial queries.

| Area | Implementation |
| --- | --- |
| Frontend | React, Vite, React Router |
| Mapping | Leaflet |
| Backend | Node.js 18+, Express |
| Database | PostgreSQL with PostGIS |
| Authentication | JWT in HTTP-only cookies; role-based authorization |
| Validation and protection | Zod, Helmet, CORS, rate limiting |
| Offline data | Service worker and IndexedDB |
| Hosting configuration | Netlify frontend, Render API, Neon database |

## Run locally

### Requirements

- Node.js **18 or newer** and npm
- PostgreSQL with PostGIS, or Docker Compose
- A modern browser; geolocation and service-worker features require HTTPS or `localhost`

### 1. Install dependencies and start the database

From the repository root:

```bash
npm install
docker compose up -d db
```

The Compose service exposes PostgreSQL at `localhost:5432` with database `campus_nav`, username `postgres`, and password `postgres`.

### 2. Configure the backend

```bash
cp backend/.env.example backend/.env
```

Update `backend/.env` with a private `JWT_SECRET` of at least 32 characters. To provision the initial Super Admin on an empty database, set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` as well; the password must be at least 10 characters and must be changed on first sign-in. Never commit `.env` files or real credentials.

### 3. Migrate the database and start the API

```bash
npm run migrate
npm run dev:backend
```

The migration applies `backend/db/schema.sql`. It seeds baseline campus data only when the locations table is empty, so existing data is not overwritten. Check the API at [http://localhost:4000/api/health](http://localhost:4000/api/health).

### 4. Start the frontend

In a second terminal, from the repository root:

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The Vite development server proxies `/api` and `/uploads` to the local backend. The admin sign-in page is at `/admin/login`.

The complete environment-variable reference is in [`backend/.env.example`](backend/.env.example). For local setup, GPS testing, and troubleshooting, see [`RUNNING.md`](RUNNING.md).

## Commands and tests

Run these commands from the repository root:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the frontend development server |
| `npm run dev:backend` | Start the API in watch mode |
| `npm run migrate` | Apply the database schema and seed baseline data when appropriate |
| `npm test` | Run frontend and backend tests |
| `npm run build` | Build the frontend for production |

Backend integration tests require an isolated PostGIS database configured with `TEST_DATABASE_URL`. These tests perform database setup and cleanup; do not point the variable at a database containing data you need to keep. See [`RUNNING.md`](RUNNING.md) for the test-database setup.

## API overview

All API paths are under `/api`. The full request and response schemas are documented in [`docs/api-contracts.yaml`](docs/api-contracts.yaml).

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | API and database health |
| `GET /api/locations` | Public | List active locations |
| `GET /api/locations/search?q=<text>` | Public | Search active locations |
| `GET /api/locations/nearest?lat=<lat>&lng=<lng>` | Public | Find nearby active locations |
| `GET /api/routes?from=<id>&to=<id>` | Public | Get eligible recorded routes and a connected graph route, when available |
| `GET /api/offline/snapshot` | Public | Retrieve active locations and published route geometry for offline caching |
| `POST /api/location-suggestions` | Public | Submit a place suggestion |
| `/api/auth/*` | Session | Login, logout, current user, and password operations |
| `/api/admin/*` | Admin or Super Admin | Manage campus data and administrative workflows, subject to role authorization |

## Deployment

Deployment configuration is included in the repository:

- `netlify.toml` — frontend build and SPA routing
- `render.yaml` — backend service configuration and health check
- `vercel.json` — frontend hosting configuration

Production requires a PostgreSQL database with PostGIS, a strong `JWT_SECRET`, HTTPS, and correctly configured database and frontend origins. Configure SMTP to send password-reset emails. The current image-storage driver uses the local filesystem, which may not persist across host restarts; production deployments should use durable storage. See [`DEPLOYMENT.md`](DEPLOYMENT.md) and [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md) for operational guidance.

## Scope and limitations

- Navigation supports outdoor, building-to-building directions; indoor positioning and room-level navigation are not implemented.
- Seeded location coordinates and route traces are approximate demonstration data. Verify and refine them through on-campus field recording before relying on them for directions.
- GPS performance depends on device hardware, permissions, browser behavior, and the environment.
- Building proximity is approximate unless verified boundary geometry is supplied; current seed data does not include verified building boundaries.
- Offline mode depends on previously synchronized data and previously viewed map tiles. Administrative changes and server-side rerouting require connectivity.
- Accessibility metadata may be unknown or incomplete; an unknown value is not confirmation that a route is accessible.

## Documentation

- [`RUNNING.md`](RUNNING.md) — local setup, testing, and troubleshooting
- [`DEPLOYMENT.md`](DEPLOYMENT.md) — deployment configuration
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — components and data flows
- [`docs/api-contracts.yaml`](docs/api-contracts.yaml) — API contract
- [`docs/demo-and-testing.md`](docs/demo-and-testing.md) — demo and testing guide
- [`docs/FIELD_TESTING.md`](docs/FIELD_TESTING.md) — field-testing checklist
- [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md) — deployment runbook
- [`docs/RESEARCH_COMPARISON.md`](docs/RESEARCH_COMPARISON.md) — research comparison
- [`research_implementation_mapping.md`](research_implementation_mapping.md) — requirements-to-implementation mapping

## Project team

- Shravya
- Shreekala
- Vidhusha S Naik
- Yuktha S Mayya

## License

This repository is private and intended for the SMVITM campus navigation project. No redistribution license is currently specified.
