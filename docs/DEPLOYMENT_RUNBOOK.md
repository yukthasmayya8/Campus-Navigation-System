# Deployment Runbook — SMVITM Campus Navigation System

> **Operational runbook for the current repository state.** This document describes the Netlify frontend, Render backend, Neon PostgreSQL + PostGIS database, and JWT HTTP-only cookie authentication that the code actually uses. It does not contain real credentials. Replace every `<...>` placeholder through the hosting provider's secret/environment settings.
>
> **Generated from repository state on 2026-12-02.** Re-check `render.yaml`, `netlify.toml`, and the application code before using this runbook for a production change.

## 1. Architecture and source of truth

```text
Browser (HTTPS)
  |
  | same-origin /api and /uploads through the Netlify proxy
  v
Netlify static site (frontend/, Vite build, publish dist/)
  |
  | HTTPS to the Render API origin
  v
Render web service (backend/, Express, Node 18+)
  |
  | PostgreSQL protocol with TLS
  v
Neon PostgreSQL + PostGIS + pg_trgm
```

| Component | Current configuration | Source |
| --- | --- | --- |
| Frontend | Netlify, base `frontend`, build `npm run build`, publish `dist` | `netlify.toml` |
| Frontend API base | Production build uses same-origin `/api`; `VITE_API_URL` is only used in development | `frontend/src/api.js` |
| Backend | Render web service, root `backend`, health check `/api/health` | `render.yaml` |
| Backend entry point | `node src/server.js` | `backend/package.json` |
| Database | PostgreSQL + PostGIS + `pg_trgm`; schema is idempotent | `backend/db/schema.sql`, `backend/scripts/migrate.js` |
| Auth | JWT in the `campus_nav_token` HTTP-only cookie, 8-hour max age, `SameSite=None` when secure | `backend/src/middleware/auth.js` |
| Image storage | Local filesystem `uploads/`, URL under `PUBLIC_BASE_URL/uploads/...`, max 3 MB | `backend/src/services/storage.js` |
| CI | GitHub Actions, Node 20, PostGIS 16-3.4 service, `npm ci`, build if present, tests | `.github/workflows/node.js.yml` |

### 1.1 Provisioning files found (and not found)

Found and reviewed:

- `render.yaml`
- `netlify.toml`
- `vercel.json` (alternate static host)
- `docker-compose.yml` (local PostGIS)
- `scripts/start-local.ps1` (local Windows startup only)
- `backend/.env.example`
- `DEPLOYMENT.md`, `RUNNING.md`, `README.md`

**No reprovision script or infrastructure-as-code file named `reprovision*` exists in this repository at the time of writing.** Provisioning is driven by the Render Blueprint and Netlify configuration above. Do not assume a one-command re-provision exists.

### 1.2 Configuration mismatches to know before deploying

These are real repository issues, not documentation preferences:

1. **`render.yaml` build command was incompatible with the backend as written (FIXED).** `render.yaml` used `buildCommand: npm install && npm run build`, but `backend/package.json` has no `build` script, so a fresh Render Blueprint deploy would fail with `Missing script: "build"`. The build command has been corrected to `buildCommand: npm install --omit=dev`. A clean Blueprint deploy should be re-verified as part of deployment validation.
2. **The backend runs migrations on every boot.**
   `startCommand` is `npm run migrate && npm start`. That is idempotent, but it slows free-tier cold starts and means every restart re-runs the migration and account-provisioning logic.
3. **The migration script provisions hardcoded Super Admin fallbacks and prints one password to the deploy log.**
   - If `SUPERADMIN_PASSWORD`/`SUPERADMIN_TEMP_PASSWORD` is unset, the bootstrap account uses a hardcoded fallback password and `force_password_change=false`.
   - It also creates `superadmin@smvitm.ac.in` with a hardcoded password and `force_password_change=false` whenever that account is missing, and logs that password in plaintext.
   This conflicts with the README/security intent and is a release blocker for a public deployment. The credentials are intentionally not reproduced here. Rotate or remove both accounts, restrict or purge access to the Render logs, and fix the provisioning logic before treating the deployment as production-safe.
4. **`DEPLOYMENT.md` is stale on the frontend API base.**
   It says `frontend/.env.production` sets `VITE_API_URL`; the current production build deliberately ignores `VITE_API_URL` and uses the same-origin `/api` proxy. Do not add a cross-origin API URL unless you also change the code and cookie strategy.
5. **`config.js` unconditionally appends the deployed Netlify origin to the CORS allowlist**, even if `CORS_ORIGINS` does not include it. This makes the allowlist less restrictive than the environment variable suggests. Account for this during security review.

## 2. Prerequisites

### Accounts and access

- GitHub repository access with permission to create Netlify and Render projects.
- Neon account with permission to create a project, database, and branches.
- Render account; a paid plan if you need always-on service, persistent disks, or zero-downtime deploys.
- Netlify account connected to the GitHub repository.
- A password manager or secret store for the Super Admin temporary password, JWT secret, database URL, and SMTP credentials.
- Access to the SMVITM campus and an Android/iOS phone for post-deploy field verification. GPS and route verification cannot be completed from a desk.

### Local tooling

- Node.js 18 or newer (CI uses Node 20).
- npm.
- PostgreSQL client tools (`psql`, `pg_dump`, `pg_restore`) matching or newer than the server major version, for migrations/backups from an operator machine.
- `curl` for verification. On Windows PowerShell, use `curl.exe` to avoid the `Invoke-WebRequest` alias.
- Optional: Docker Desktop for local PostGIS.

### Non-negotiable production requirements

- HTTPS on both the Netlify site and the Render API. Geolocation and secure cookies require HTTPS (or `localhost`).
- A strong `JWT_SECRET` of at least 32 characters.
- `COOKIE_SECURE=true` in production.
- `DATABASE_SSL=true` for Neon.
- A restricted `CORS_ORIGINS` value (while remembering the code appends the Netlify origin).
- Durable object storage before relying on uploaded images. The current `local` driver is ephemeral on Render.
- Real campus route recordings before describing navigation as verified.

## 3. Environment variables

### 3.1 Render backend

Set these in the Render service's **Environment** page or in the Blueprint. Values marked “generated” should be generated by Render or by a cryptographically secure password generator; never commit them.

| Variable | Required | Safe placeholder / example | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `production` | Enables production cookie defaults. |
| `PORT` | Auto | `4000` | Render supplies the listen port; the app reads `PORT`. |
| `DATABASE_URL` | Yes | `postgresql://<user>:<password>@<neon-host>/<database>?sslmode=require` | Use the Neon connection string. Keep it secret. Prefer the pooled endpoint for runtime if your Neon plan provides one; use the direct endpoint for migrations and `pg_dump`/`pg_restore`. |
| `DATABASE_SSL` | Yes | `true` | The app uses `ssl: { rejectUnauthorized: false }` when true. Neon requires TLS. |
| `JWT_SECRET` | Yes | `<generate-48+-random-bytes-as-hex>` | Minimum 32 characters. Rotating it invalidates all sessions. |
| `JWT_EXPIRES_IN` | Recommended | `8h` | Must match the cookie lifetime expectation. The cookie `maxAge` is 8 hours. |
| `CORS_ORIGINS` | Yes | `https://campus-navigation-system-smvitm.netlify.app` | Comma-separated origins. The code also appends the deployed Netlify origin unconditionally. |
| `COOKIE_SECURE` | Yes | `true` | `true` gives `Secure; SameSite=None`. `false` gives `SameSite=Lax`, which breaks cross-site cookie auth. |
| `STORAGE_DRIVER` | Yes | `local` | Only `local` is implemented. It is not durable on Render. |
| `UPLOAD_DIR` | Optional | `uploads` | Resolved relative to the process working directory. |
| `PUBLIC_BASE_URL` | Yes | `https://campus-navigation-system-5bj3.onrender.com` | Used to build image URLs. Must be the public backend origin, without a trailing slash. |
| `FRONTEND_URL` | Yes | `https://campus-navigation-system-smvitm.netlify.app` | Used in password-reset links. |
| `SUPERADMIN_NAME` | Optional | `SMVITM Super Admin` | First-boot account name. |
| `SUPERADMIN_EMAIL` | Optional | `<superadmin-email>` | First-boot account identity. Do not use a personal mailbox you cannot control. |
| `SUPERADMIN_PASSWORD` | Optional/generated | `<generated-temporary-password>` | Render Blueprint requests `generateValue: true`. Used only when no Super Admin exists. Force a change at first login. If unset, the migration falls back to a hardcoded password (see §1.2). |
| `SUPERADMIN_TEMP_PASSWORD` | Optional alias | `<generated-temporary-password>` | Takes precedence over `SUPERADMIN_PASSWORD` in the migration. Do not store both. |
| `SMTP_URL` | Optional | `<smtp-connection-string>` | Required for password-reset email delivery. Without it, reset mail cannot be delivered. |
| `MAIL_FROM` | Optional | `Campus Navigation <no-reply@<your-domain>>` | Sender identity for reset email. |
| `MAX_IMAGE_MB` | Optional | `3` | Upload size limit; server also validates the image signature. |
| `DUPLICATE_RADIUS_M` | Optional | `15` | Nearby-duplicate check radius for locations/suggestions. |
| `ADMIN_NAME` | Optional | `Campus Admin` | Only for `npm run seed:accounts`. |
| `ADMIN_EMAIL` | Optional | `<admin-email>` | Only for `npm run seed:accounts`. |
| `ADMIN_PASSWORD` | Optional | `<temporary-password>` | Only for `npm run seed:accounts`; never keep a production admin password in the environment longer than needed. |

### 3.2 Netlify frontend

| Variable | Required | Value | Notes |
| --- | --- | --- | --- |
| `NODE_VERSION` | Recommended | `18` | Already set in `netlify.toml` under `[build.environment]`. |
| `VITE_API_URL` | No in production | Do not set | Production builds use same-origin `/api`; `api.js` ignores this variable when `import.meta.env.PROD` is true. |
| `VITE_API_URL` | Development only | `http://localhost:4000` | Optional; Vite already proxies `/api` and `/uploads` to `localhost:4000`. |

### 3.3 Secrets hygiene

- Never commit `backend/.env`, Netlify environment files, database dumps, or browser cookie jars.
- Do not paste a real `Set-Cookie` value into a ticket or chat. Treat the JWT as a session credential.
- Rotate any credential that has appeared in a screenshot, chat, or git history.
- Use separate Neon credentials for migration/backup work versus runtime if your plan supports it.

## 4. Ordered deployment steps

### Step 0 — Pre-flight gate

Run locally before touching production:

```bash
npm ci
npm run build
npm test
```

The root scripts run the frontend tests and backend tests; the backend integration suite is skipped unless `TEST_DATABASE_URL` points at an isolated PostGIS database. To include it:

```bash
export JWT_SECRET='ci-test-secret-at-least-32-characters-long'
export TEST_DATABASE_URL='postgresql://<user>:<password>@<host>/campus_nav_test'
npm test
```

Notes:

- `frontend/package.json` has no TypeScript check step; do not invent an `npx tsc --noEmit` gate.
- Backend integration tests require `JWT_SECRET` (at least 32 characters) and will truncate the `TEST_DATABASE_URL` database. Never point them at production.
- A green local build is necessary but not sufficient. The Render Blueprint build command issue is independent of the local build.

Record the commit SHA that passed. Deploy that SHA, not an uncommitted working tree.

### Step 1 — Provision Neon PostgreSQL + PostGIS

1. Create a Neon project and database in a region close to the Render service.
2. Save the connection string as `DATABASE_URL` in the secret store. Use `sslmode=require`.
3. Confirm the database user can create extensions. The migration runs:
   - `CREATE EXTENSION IF NOT EXISTS postgis;`
   - `CREATE EXTENSION IF NOT EXISTS pg_trgm;`
   If the role is not allowed to create extensions, enable them once from the Neon SQL editor as the database owner, then re-run migrations.
4. Keep a direct (non-pooler) connection string for migrations/backups. Use the pooled endpoint for the running app only if your Neon plan and connection limits require it.
5. Do not run `npm run seed:smvitm` against production after the campus has real edits; see §5.2.

### Step 2 — Deploy the Render backend

#### Option A: Render Blueprint (recommended starting point)

1. In Render, choose **New → Blueprint** and select the repository.
2. Select the `campus-navigation-api` service from `render.yaml`.
3. Set `DATABASE_URL` when prompted (the Blueprint marks it `sync: false`).
4. **Before the first build, override the build command** in the service settings if the Blueprint uses the checked-in `npm install && npm run build`. Use:
   ```text
   npm install --omit=dev
   ```
   The checked-in command fails because `backend/package.json` has no `build` script. If you prefer not to override, add a valid backend build script in a code change and redeploy.
5. Confirm the start command:
   ```text
   npm run migrate && npm start
   ```
   The migration runs on every boot. If you configure a Render **Pre-Deploy Command** instead, use `npm run migrate` there and `npm start` as the start command, and verify the app still seeds correctly on first boot.
6. Confirm the health check path is `/api/health`.
7. Deploy and watch the build and runtime logs.

#### Option B: Manual Render web service

Use these settings if you are not using the Blueprint:

```text
Root Directory: backend
Build Command: npm install --omit=dev
Start Command: npm run migrate && npm start
Health Check Path: /api/health
```

Set every required environment variable from §3.1. Do not rely on defaults for `JWT_SECRET`, `DATABASE_URL`, `COOKIE_SECURE`, `PUBLIC_BASE_URL`, or `FRONTEND_URL`.

#### First-boot behavior

The migration script:

1. Applies `backend/db/schema.sql` in a transaction and verifies PostGIS.
2. Creates a Super Admin from `SUPERADMIN_*` only if no Super Admin exists.
3. Creates a dedicated Super Admin account with a hardcoded fallback password and no forced change if that specific account is missing. **This is the release blocker described in §1.2.** Do not treat the deployment as production-safe until that account is rotated/removed or the script is fixed.
4. Seeds the six SMVITM buildings and three routes only when the `locations` table is empty.
5. Runs `seed-smvitm` as a child process during that first-boot seed.

If the service restarts, migrations run again. They should be idempotent; if they are not, stop and restore from backup before retrying.

#### Cold starts

The Render free plan can spin the service down. Expect a cold start before the health check and first API response succeed. Warm the service before a demo or verification run; do not interpret the first timeout as a permanent failure.

### Step 3 — Deploy the Netlify frontend

1. In Netlify, import the repository.
2. Use the checked-in configuration:
   ```text
   Base directory: frontend
   Build command: npm run build
   Publish directory: dist
   ```
3. Keep the redirects from `netlify.toml`:
   - `/api/*` → `https://campus-navigation-system-5bj3.onrender.com/api/:splat`
   - `/uploads/*` → `https://campus-navigation-system-5bj3.onrender.com/uploads/:splat`
   - `/*` → `/index.html` (SPA fallback)
4. Do **not** set `VITE_API_URL` in the production environment unless you intentionally change the frontend code and cookie strategy. The current production build uses the same-origin proxy.
5. Deploy. If the Render API origin changes, update both Netlify redirect targets and the Render `PUBLIC_BASE_URL`/`FRONTEND_URL`/`CORS_ORIGINS` values.
6. Open the site over HTTPS and check the browser console for mixed-content or CORS errors.

### Step 4 — First login and security hardening

1. Retrieve the generated `SUPERADMIN_PASSWORD` from the Render environment if you are using the generated-account flow. Do not print it in logs or tickets.
2. Sign in at `https://<netlify-site>/admin/login` with the configured Super Admin email and temporary password.
3. Complete the forced password change. The new password must be at least 10 characters with uppercase, lowercase, and a digit.
4. **Immediately address the dedicated hardcoded-fallback Super Admin account** described in §1.2: rotate its password or deactivate it, then verify no unintended Super Admin remains. The first migration logs that password, so restrict Render log access and treat the log history as sensitive.
5. Create named Admin/Super Admin accounts from **Accounts** rather than sharing the bootstrap account. Temporary passwords are shown once and must be changed at first login.
6. Configure `SMTP_URL` and `MAIL_FROM` if password reset by email is required. Test the reset flow with a non-critical account.
7. Confirm `COOKIE_SECURE=true` and that the browser receives `HttpOnly; Secure; SameSite=None` on the `campus_nav_token` cookie.
8. Restrict who can access Render/Netlify/Neon dashboards and the repository.

### Step 5 — Data readiness

1. Verify the six seeded buildings exist. Their coordinates and the three seeded routes are approximate and interpolated.
2. Before calling navigation production-ready, field-verify building coordinates and replace seed routes with real `Admin → Record` GPS recordings.
3. Publish only reviewed routes. Drafts are hidden from the public.
4. If you run `npm run seed:smvitm` after edits, understand that it upserts the named seed locations/routes and increments versions. See §5.2.
5. Test at least one building-to-building pair, one GPS-origin route, one off-path warning, and one arrival on a physical phone.

## 5. Database migration and seed

### 5.1 Apply the schema

From the service root (Render Shell) or locally with `DATABASE_URL` set:

```bash
cd backend
npm run migrate
```

The script applies the idempotent schema, verifies PostGIS, provisions accounts, and seeds baseline campus data only when `locations` is empty. It is safe to run repeatedly in normal operation, but always take a backup before a production migration.

For a hosted database locally:

```bash
export DATABASE_URL='postgresql://<user>:<password>@<host>/<database>?sslmode=require'
export DATABASE_SSL=true
cd backend
npm run migrate
```

PowerShell equivalent:

```powershell
$env:DATABASE_URL = 'postgresql://<user>:<password>@<host>/<database>?sslmode=require'
$env:DATABASE_SSL = 'true'
cd backend
npm run migrate
```

### 5.2 Seed data: use with care

| Command | Behavior | Production guidance |
| --- | --- | --- |
| `npm run migrate` | Applies schema; seeds six buildings + three routes only if `locations` is empty; provisions accounts. | Normal deploy path. Back up first. |
| `npm run seed:smvitm` | Idempotent upsert of the named seed buildings and routes. Replaces route points/waypoints and increments versions. | **Do not run after real campus edits unless you intend to overwrite those seed records.** Use it only on a fresh/demo database or with a reviewed plan. |
| `npm run seed:accounts` | Creates Admin/Super Admin accounts from `ADMIN_*`/`SUPERADMIN_*` only if absent; requires passwords. | Optional. Prefer the Accounts UI for named staff. Remove temporary env passwords afterward. |
| `npm run seed:superadmin` | Creates a Super Admin from `SUPERADMIN_*` only if absent. | Optional; the migration already provisions one. |
| `npm run reset:superadmin` | Resets the configured Super Admin and forces a password change. | Emergency use only; remove the temporary password env value after use. |

The seed coordinates are approximate campus-area coordinates. They are not surveyed entrances, floors, rooms, or indoor positions. Published seed routes are interpolated pedestrian lines, not verified on-site recordings.

## 6. Post-deploy verification

Run these after every deploy. Replace `<...>` values. Do not paste cookie values or passwords into shared logs.

### 6.1 Backend health and public reads

```bash
BASE="https://campus-navigation-system-5bj3.onrender.com"

# Expected: HTTP 200 and {"status":"ok"}
curl -fsS "$BASE/api/health"

# Expected: HTTP 200 and a JSON object with an items array
curl -fsS "$BASE/api/locations"

# Expected: HTTP 200 and matching active buildings
curl -fsS "$BASE/api/locations/search?q=library&limit=3"

# Expected: HTTP 200; contains active locations and published routes
curl -fsS "$BASE/api/offline/snapshot" > /dev/null && echo "snapshot OK"
```

PowerShell:

```powershell
$BASE = 'https://campus-navigation-system-5bj3.onrender.com'
curl.exe -fsS "$BASE/api/health"
curl.exe -fsS "$BASE/api/locations"
```

### 6.2 Netlify proxy and SPA fallback

```bash
SITE="https://campus-navigation-system-smvitm.netlify.app"

# Expected: the same health JSON as the backend, served through the Netlify proxy
curl -fsS "$SITE/api/health"

# Expected: HTTP 200 (SPA fallback)
curl -sS -o /dev/null -w '%{http_code}\n' "$SITE/admin/login"

# Expected: HTTP 200; service worker is served
curl -sS -o /dev/null -w '%{http_code}\n' "$SITE/sw.js"
```

If `/api/health` through Netlify returns HTML or 404, the redirects are wrong or the Render origin changed.

### 6.3 Admin login and cookie flags

```bash
BASE="https://campus-navigation-system-5bj3.onrender.com"

# Do not echo the cookie or the response body into a shared terminal.
curl -sS -D headers.txt -o login.json -c cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"email":"<ADMIN_EMAIL>","password":"<ADMIN_PASSWORD>"}' \
  "$BASE/api/auth/login"

# Expected: 200, user object, and Set-Cookie with HttpOnly; Secure; SameSite=None
grep -i '^set-cookie:' headers.txt
cat login.json

# Expected: the signed-in user object
curl -fsS -b cookies.txt "$BASE/api/auth/me"

# Clean up the session artifact
rm -f headers.txt login.json cookies.txt
```

In production, also perform the login through the Netlify origin in a browser and confirm the cookie is stored for the Netlify site.

### 6.4 Database integrity

Run against the Neon direct endpoint:

```sql
SELECT postgis_version();

SELECT extname
FROM pg_extension
WHERE extname IN ('postgis', 'pg_trgm');

SELECT count(*) AS active_locations
FROM locations
WHERE status = 'active';

SELECT count(*) AS published_routes
FROM routes
WHERE status = 'active';

SELECT count(*) AS forced_change_accounts
FROM users
WHERE force_password_change = true;

SELECT count(*) AS audit_entries
FROM audit_logs;
```

Expected after a fresh seed: six active locations, three published routes, and at least one Super Admin. Production counts may differ after edits; the important checks are that the extensions exist, the API returns data, and no unexpected Super Admin remains.

### 6.5 Migration idempotency

On a staging service or isolated database:

```bash
cd backend
npm run migrate
npm run migrate
```

Both runs should finish without schema errors. Do not use this as a substitute for a backup on production.

### 6.6 Image upload behavior (staging only)

The current local storage driver is expected to lose files on Render restart/redeploy. Verify the limitation explicitly in staging:

1. Upload a small JPEG/PNG/WebP through **Locations → Add location → Upload photo**.
2. Record the returned image URL.
3. Restart/redeploy the Render service.
4. Fetch the URL again. A 404 is expected with `STORAGE_DRIVER=local`; do not treat it as a new regression unless durable storage was configured.

Do not run this destructive test on production data.

### 6.7 Physical field verification

The following cannot be verified from a desk:

- Building coordinates match the actual campus.
- Recorded route geometry is walkable.
- GPS accuracy, off-path detection, and arrival behave on a real phone.
- Voice search works on the actual device/browser.
- Offline cache works after a real disconnect.

Record results in `docs/DEMO_SCRIPT.md` or the project verification log.

## 7. Rollback

### 7.1 Frontend rollback (Netlify)

1. Open the Netlify site's **Deploys** page.
2. Find the last known-good production deploy.
3. Use the deploy's publish/rollback action to make it live.
4. Verify the Netlify proxy health check and the public page.
5. If the service worker cached a broken shell, tell users to reload; a hard reload or site-data clear may be needed until the new service worker activates.

### 7.2 Backend rollback (Render)

1. Open the Render service's deploy/event history.
2. Roll back or redeploy the last known-good commit/deploy. If the dashboard has no rollback action, deploy the previous commit SHA explicitly.
3. Watch the logs: `startCommand` runs `npm run migrate` again, so a rollback still executes the current migration chain against the database.
4. Verify `/api/health` and a public read.
5. Do not assume a backend code rollback undoes a database migration. Schema changes are mostly additive/idempotent, but data changes are not.

### 7.3 Database rollback

- Prefer a Neon branch or point-in-time restore into a **new** database/branch, verify it, then repoint `DATABASE_URL`.
- Do not restore over production without a maintenance window and a fresh backup.
- If a bad seed overwrote data, restore the affected records from a backup or from version history; do not re-run `seed:smvitm` hoping to fix it.
- After any database rollback, restart/redeploy the backend so the connection pool reconnects to the restored database.

### 7.4 Secret rotation rollback

- Rotating `JWT_SECRET` logs out every administrator. That is expected. Re-login after the deploy.
- Rotating `DATABASE_URL` requires a backend restart and re-verification of the health check.
- Never roll back to a leaked secret.

## 8. Backup and restore

### 8.1 What to back up

| Asset | Method | Notes |
| --- | --- | --- |
| PostgreSQL data | Neon point-in-time restore/branches plus scheduled `pg_dump` | Includes users, password hashes, buildings, routes, versions, audit logs. Treat as sensitive. |
| Uploaded images | Object storage bucket, once implemented | The current Render local disk is ephemeral; there is no durable image backup. Back up the bucket if/when storage moves off `local`. |
| Configuration | Secret manager/export of non-secret env values | Do not store secrets in git or plain-text runbooks. |
| Frontend build | Netlify deploy history | Rollback uses the previous published deploy. |

### 8.2 PostgreSQL backup

Use the direct Neon endpoint (not the `-pooler` endpoint) for dumps:

```bash
export DATABASE_URL='postgresql://<user>:<password>@<direct-neon-host>/<database>?sslmode=require'
STAMP="$(date +%F-%H%M)"

pg_dump --format=custom --no-owner --no-privileges \
  --file="campus_nav_${STAMP}.dump" "$DATABASE_URL"

# Optional plain SQL
pg_dump --no-owner --no-privileges "$DATABASE_URL" > "campus_nav_${STAMP}.sql"
```

PowerShell:

```powershell
$env:DATABASE_URL = 'postgresql://<user>:<password>@<direct-neon-host>/<database>?sslmode=require'
$STAMP = Get-Date -Format 'yyyy-MM-dd-HHmm'
pg_dump --format=custom --no-owner --no-privileges --file="campus_nav_$STAMP.dump" $env:DATABASE_URL
```

Store dumps encrypted and access-controlled. Define a retention period that matches the project's data policy; do not keep them indefinitely by accident.

### 8.3 PostgreSQL restore

Restore to a new database/branch first:

```bash
# Create an empty target database/branch in Neon first.
TARGET='postgresql://<user>:<password>@<host>/<restored-database>?sslmode=require'

pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$TARGET" campus_nav_YYYY-MM-DD-HHMM.dump
```

Then verify:

```sql
SELECT postgis_version();
SELECT count(*) FROM locations;
SELECT count(*) FROM routes;
SELECT count(*) FROM users;
```

Only after verification, repoint `DATABASE_URL` to the restored database and restart the backend. Keep the old database available until the new one passes verification.

### 8.4 Restore drill

At least once per release cycle:

1. Restore the latest dump into a Neon branch or staging database.
2. Run the migration and health checks against the restored copy.
3. Confirm an administrator can sign in (with a known test account) and public reads work.
4. Record the restore duration and any missing extensions.
5. Delete the drill database when finished, per data-retention policy.

## 9. Known limitations

1. **Render Blueprint build failure.** `render.yaml` runs `npm run build` in `backend/`, but there is no backend build script. New Blueprint deploys fail unless the Build Command is overridden to `npm install --omit=dev` or the repository is corrected.
2. **Ephemeral local image storage.** Uploaded images live on the Render filesystem. A restart, redeploy, or free-tier recycle can delete them. The database only stores URLs, so broken images remain referenced. Configure durable object storage before production use.
3. **Hardcoded fallback Super Admin provisioning and log exposure.** The migration script can create a bootstrap Super Admin with a hardcoded fallback password and `force_password_change=false`, and always creates `superadmin@smvitm.ac.in` with a hardcoded password and no forced change if it is missing. It also prints that dedicated password to the Render log. This is a release blocker; rotate/remove the accounts, restrict log access, and fix the script.
4. **Approximate seed data.** The six buildings and three routes are seeded approximations. Building points are not entrances, floors, or rooms. Route geometry is interpolated, not field-recorded.
5. **`seed:smvitm` is destructive to seed records.** Running it after edits overwrites the named seed buildings/routes, replaces route points/waypoints, and increments versions. Do not treat it as a read-only demo seed.
6. **Outdoor, building-to-building only.** No indoor floors, rooms, doors, or guaranteed entrance routing. No turn-by-turn voice guidance.
7. **Exact-endpoint route coverage.** Building-to-building alternatives require published routes for that exact pair. The server does not synthesize a path when none exists.
8. **GPS-origin limits.** A GPS-origin route requires the fix to be within 60 m of a published graph edge and the destination within 60 m of a graph node. Missing/disconnected paths are not invented.
9. **Offline is read-only.** Cached active locations and published routes support search and route alternatives. Authentication, administration, uploads, publishing, and all writes require network. The single-location detail endpoint is not cached.
10. **Voice search is browser- and network-dependent.** It needs HTTPS, microphone permission, and Web Speech support. It fills the search box but never selects or navigates by itself.
11. **Free Render cold starts.** The free plan can spin down. Expect slow first responses; warm the service before a demo or timed verification.
12. **Migration runs on every boot.** If the service scales to multiple instances, coordinate migrations or move them to a single pre-deploy step.
13. **CORS allowlist includes the deployed Netlify origin unconditionally.** `CORS_ORIGINS` alone does not fully restrict origins in the current code.
14. **Netlify service-worker cache headers are not configured.** `vercel.json` sets `Cache-Control` for `/sw.js`; `netlify.toml` does not. A stale service worker can survive a deploy until the browser updates it. Verify after releases.
15. **Documentation drift.** `DEPLOYMENT.md` still refers to `frontend/.env.production` and `VITE_API_URL` for production; the current `api.js` uses same-origin `/api`. Trust the code and this runbook over that section.

## 10. Troubleshooting matrix

| Symptom | Likely cause | Check | Fix |
| --- | --- | --- | --- |
| Render build fails with `Missing script: "build"` | `render.yaml` build command runs a nonexistent backend script | Render build log; `backend/package.json` scripts | Override Build Command to `npm install --omit=dev`; or add a valid build script in a code change |
| Render health check fails or returns 503 | Database unreachable, bad SSL setting, Neon suspended, or app still starting | Render logs; `curl -i /api/health`; Neon status | Fix `DATABASE_URL`/`DATABASE_SSL`; wake Neon; wait for cold start; redeploy |
| Logs show `password authentication failed` | Wrong database user/password or URL encoding | Connection string; special characters in password | Re-copy the Neon URL; URL-encode reserved characters; update the secret |
| Migration fails at `CREATE EXTENSION postgis` | Role lacks permission or extension unavailable | Migration log; `SELECT * FROM pg_available_extensions WHERE name='postgis'` | Enable PostGIS as the database owner from Neon SQL editor; use a role with extension rights |
| Login returns 401 with the correct password | Account inactive, password reset, or forced-change state mismatch | `users.account_status`, `force_password_change`; Render logs | Reactivate/rotate the account; use the reset flow; do not bypass the forced change |
| Login succeeds but admin redirects back to sign-in | Cookie not stored; `COOKIE_SECURE`/`SameSite` mismatch; wrong origin | Browser devtools → Application → Cookies; `Set-Cookie` header | Use the Netlify HTTPS origin; set `COOKIE_SECURE=true`; keep `SameSite=None`; do not use the Render origin directly for the browser |
| Browser console shows CORS error | Origin not allowed, or direct API origin used instead of the proxy | Request `Origin` header; `CORS_ORIGINS`; `config.js` appended origin | Use same-origin `/api`; add the exact origin; remove trailing slash; redeploy |
| Admin API returns 403 `PASSWORD_CHANGE_REQUIRED` | Forced password change not completed | User record; browser session | Complete **Set a new password**; log out/in; do not disable the middleware |
| Netlify `/api/*` returns HTML or 404 | Redirect missing, wrong Render origin, or SPA fallback swallowing the request | `netlify.toml`; deploy log; `curl -i $SITE/api/health` | Fix the `/api/*` redirect target; ensure it precedes the SPA fallback; redeploy |
| Geolocation unavailable | HTTP instead of HTTPS, permission denied, or unsupported browser | Browser address bar; site permissions; `navigator.geolocation` | Use HTTPS; grant location permission; try a supported mobile browser |
| Voice search says unsupported or needs network | Browser lacks Web Speech; mic blocked; no HTTPS; offline | Browser type; mic permission; HTTPS | Type instead; use a supported browser; allow microphone; reconnect |
| Images return 404 after a Restart/Redeploy | Render local storage is ephemeral | Compare upload timestamp with deploy/restart time | Re-upload after deploy for a demo; configure durable object storage for production |
| Offline mode shows no saved data | App was not loaded online long enough, service worker not controlling, or cache was cleared | Footer `Offline data saved`; DevTools → Application → Service Workers/IndexedDB | Load once online, wait for sync, reload, then retry; clear stale site data and resync |
| Offline search works but building details fail | Detail endpoint is not cached | Network panel while offline | Expected limitation; only list/search/routes/nearest fall back to IndexedDB |
| `409 VERSION_CONFLICT` on save/publish/restore | Another admin changed the record; stale `expectedVersion` | Version number in the UI; audit log | Reload the record and retry with the current version; do not force through |
| Route recording produces zero points | GPS denied, indoors, poor accuracy, or no fresh fix | Recorder status, accuracy chip, pending count, browser permission | Move outdoors; allow location; wait for a fresh fix; do not publish with <2 points |
| Restore button missing | Signed in as Admin, not Super Admin | Account role; `/api/auth/me` | Use a Super Admin account; regular Admins can view history but not restore |
| Audit log is empty or 403 | Not Super Admin, or no matching actions yet | Account role; filter values; `audit_logs` table | Use Super Admin; clear filters; perform a test action in staging |
| Neon connection limit/timeouts | Pool exhaustion or too many instances | Neon metrics; `pg_stat_activity`; Render instance count | Reduce instances; use the pooled endpoint; inspect slow queries; raise plan limits if needed |
| `seed:smvitm` overwrote edits | Seed upserts named records and replaces geometry | Compare versions; audit log; seed output | Restore from history/backup; do not rerun the seed on a live edited database |
| Service worker serves an old build | Cached shell/assets; Netlify lacks `sw.js` no-cache headers | DevTools → Application → Service Workers; `sw.js` response headers | Hard reload; clear site data; update the service worker/cache headers in a code change |
| JWT suddenly invalid for everyone | `JWT_SECRET` changed or missing | Render env; logs; browser cookies | Re-login after intentional rotation; restore the previous secret only if it was not leaked |
| Render log shows a Super Admin password | Migration's dedicated/fallback account provisioning logs the credential | First-boot deploy log; `users` table for `superadmin@smvitm.ac.in` | Rotate/remove the account immediately; restrict/purge log access; fix the provisioning script before the next deploy |

## 11. Production checklist

### Repository and CI

- [ ] The deployed commit is the reviewed commit SHA, not a dirty working tree.
- [ ] `npm ci` passes.
- [ ] Frontend `npm test` passes.
- [ ] Frontend `npm run build` passes.
- [ ] Backend `npm test` passes; integration tests ran against a separate PostGIS test database, or the skip is documented.
- [ ] GitHub Actions is green for the deployed commit.
- [ ] No secrets, `.env` files, dumps, or cookie jars are committed.

### Neon and data

- [ ] Neon project and database created in an appropriate region.
- [ ] `DATABASE_URL` stored as a secret; `sslmode=require` present.
- [ ] `DATABASE_SSL=true` set on Render.
- [ ] `postgis` and `pg_trgm` extensions verified.
- [ ] Migration completed successfully and is idempotent on a second run.
- [ ] A backup/PITR policy exists and has been tested.
- [ ] Seed data is understood to be approximate.
- [ ] Real campus buildings and routes have been field-verified before being called production navigation.
- [ ] `seed:smvitm` has not been run over live edited data without a reviewed plan.

### Render

- [ ] Blueprint build command overridden to `npm install --omit=dev`, or the backend build script issue is fixed in code.
- [ ] `JWT_SECRET` is at least 32 characters and stored only in Render secrets.
- [ ] `COOKIE_SECURE=true`.
- [ ] `CORS_ORIGINS` contains the exact Netlify HTTPS origin; the code's unconditional append is accounted for.
- [ ] `PUBLIC_BASE_URL` is the public Render origin with no trailing slash.
- [ ] `FRONTEND_URL` is the Netlify HTTPS origin.
- [ ] `DATABASE_URL` is present and not logged.
- [ ] Health check `/api/health` returns 200 `{"status":"ok"}`.
- [ ] Start command and migration behavior are understood; cold-start behavior is acceptable.
- [ ] Logs contain no passwords, JWTs, or database URLs. The current migration prints the dedicated Super Admin password on first creation; until that is fixed, restrict log access and rotate that account.

### Netlify

- [ ] Site connected to the correct repository and branch.
- [ ] Base `frontend`, build `npm run build`, publish `dist`.
- [ ] `/api/*` proxy points to the current Render origin.
- [ ] `/uploads/*` proxy points to the current Render origin.
- [ ] SPA fallback `/* → /index.html` is present.
- [ ] `VITE_API_URL` is not set for production unless the code/cookie strategy was deliberately changed.
- [ ] HTTPS is active.
- [ ] The public page loads without console errors.
- [ ] `/api/health` through the Netlify proxy returns the backend health JSON.

### Security and accounts

- [ ] The hardcoded-fallback dedicated Super Admin is rotated or removed.
- [ ] The generated/bootstrap Super Admin password has been changed.
- [ ] Every named admin has an individual account; no shared credentials.
- [ ] `force_password_change` is true for new/reset accounts and the flow works.
- [ ] Password reset email is configured (`SMTP_URL`, `MAIL_FROM`) or the limitation is documented.
- [ ] `COOKIE_SECURE=true` and the cookie is `HttpOnly; Secure; SameSite=None`.
- [ ] Role separation is verified: Admin cannot access restore, audit, or account management.
- [ ] Render/Netlify/Neon dashboard access is limited and MFA-protected where available.
- [ ] Uploaded images have a durable-storage plan; the ephemeral Render limitation is accepted or fixed.

### Verification

- [ ] Public search returns active buildings.
- [ ] Voice search is verified on the actual device/browser, or the limitation is documented.
- [ ] Building details render correctly, including the no-photo placeholder.
- [ ] Route alternatives return only published routes for exact endpoints.
- [ ] A route with no published match returns the empty state, not a fabricated path.
- [ ] Live navigation works on a physical phone over HTTPS.
- [ ] Off-path warning appears after sustained deviation and never auto-switches.
- [ ] Arrival screen appears within the documented allowance.
- [ ] Offline cache works after a real disconnect; admin writes remain online-only.
- [ ] Admin login, forced password change, route recording, version history, restore, and audit are exercised in staging.
- [ ] Image upload persistence is tested or explicitly marked as a known limitation.
- [ ] Physical verification register in `docs/DEMO_SCRIPT.md` is filled in.

### Operations

- [ ] Rollback procedure for Netlify, Render, and Neon has been read by the on-call operator.
- [ ] A restore drill has been completed and timed.
- [ ] Backups are encrypted and access-controlled.
- [ ] Monitoring/alerting exists for health-check failures (or the manual check cadence is documented).
- [ ] The runbook owner and escalation contact are recorded outside this file.
- [ ] The demo script is rehearsed on the actual devices and network.

---

## Status

- **DONE:** Operational runbook created for the actual Netlify + Render + Neon/PostGIS + JWT-cookie stack, including prerequisites, environment variables, ordered deploy steps, migration/seed guidance, post-deploy verification commands, rollback, backup/restore, known limitations, troubleshooting matrix, and a production checklist.
- **BLOCKED:** A fresh Render Blueprint deploy is expected to fail until the `render.yaml` build command is overridden or the backend build script is fixed. Uploaded images remain ephemeral on Render. The migration script's hardcoded-fallback Super Admin is a release blocker. Physical GPS/campus verification and the production Neon/Render/Netlify accounts were not exercised here.
- **NEXT:** Fix the Render build configuration and the Super Admin provisioning in source, configure durable object storage, run the runbook end-to-end in staging, complete a backup restore drill, and field-verify routes before declaring production ready.
