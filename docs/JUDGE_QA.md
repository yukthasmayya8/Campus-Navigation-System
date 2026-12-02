# JUDGE_QA — Critical Examination (SMVITM Campus Navigation System)

**Scope:** Static code inspection of backend, frontend, schema, tests, and documentation in `D:\Campus Navigation System`.  
**Constraint observed:** No code was modified.  
**Method:** Read implementation files directly; did not guess behavior.  
**Execution status:** No tests, builds, linters, or runtime checks were executed in this review. Any item not executed is marked **NOT RUN**.

## Evidence base (inspected)

| Area | Files inspected |
|---|---|
| Project overview | `README.md`, `docs/demo-and-testing.md`, `docs/api-contracts.yaml` (present, not fully reviewed), `package.json`, `backend/package.json`, `frontend/package.json` |
| Schema | `backend/db/schema.sql` |
| Backend app/security | `backend/src/app.js`, `backend/src/config.js`, `backend/src/server.js`, `backend/src/db.js`, `backend/src/middleware/auth.js`, `backend/src/middleware/error.js` |
| Backend routes | `backend/src/routes/auth.js`, `backend/src/routes/public.js`, `backend/src/routes/admin.js` |
| Backend services/utils | `backend/src/services/routes.js`, `backend/src/services/locations.js`, `backend/src/services/users.js`, `backend/src/services/storage.js`, `backend/src/services/audit.js`, `backend/src/services/locationSuggestions.js`, `backend/src/services/mailer.js`, `backend/src/utils/schemas.js`, `backend/src/utils/geo.js`, `backend/src/utils/errors.js`, `backend/src/utils/image.js` |
| Frontend core | `frontend/src/api.js`, `frontend/public/sw.js`, `frontend/src/lib/geo.js`, `frontend/src/lib/tracker.js`, `frontend/src/lib/routeGraph.js`, `frontend/src/lib/gpsThresholds.js`, `frontend/src/lib/geolocation.js`, `frontend/src/lib/buildingDetection.js`, `frontend/src/lib/offline.js`, `frontend/src/lib/routeLogic.js`, `frontend/src/lib/gpsDiagnostics.js` |
| Frontend usage | `frontend/src/pages/PublicPage.jsx` (grep/context), `frontend/src/components/MapView.jsx` (grep), `frontend/src/components/RouteFacts.jsx` (grep), `frontend/src/hooks/useGpsRecorder.js` (grep) |
| Seed/tests | `backend/scripts/seed-smvitm.js` (head), `backend/test/integration.test.js` (grep), `backend/test/logic.test.js` (grep), `frontend/test/*.test.js` (grep) |

## Critical findings summary

- **Designed-only / documentation drift:** README claims publishing requires acknowledgement when a route contains GPS gaps (`README.md:181`), but backend publish only checks point count and active endpoints (`backend/src/services/routes.js:214-232`). No gap-acknowledgement field was found in publish schema/route.
- **Security posture gaps:** CORS allows requests with no `Origin` header (`backend/src/app.js:18-21`); cookie is `SameSite=None` when `cookieSecure` is true (`backend/src/middleware/auth.js:9-15`), which is required for cross-site cookies but increases CSRF exposure if an allowed origin is compromised or if deployment is misconfigured away from same-origin proxy. No CSRF token was observed.
- **Data integrity gaps:** Route points are deleted/replaced on full route update without diff/merge (`backend/src/services/routes.js:114-117, 202-205`); batch point appends have idempotent sequence conflict handling but no server-side accuracy/speed/spacing validation equivalent to frontend recorder.
- **Offline/staleness:** Offline cache has no TTL/expiry; stale snapshot can be used indefinitely (`frontend/src/lib/offline.js:27-52`, `frontend/src/api.js:62-112`).
- **Scalability/performance:** Public/offline route hydration loads all active routes with all points and waypoints (`backend/src/services/routes.js:57-66`); frontend builds in-memory graph from full snapshot (`frontend/src/pages/PublicPage.jsx:179`, `frontend/src/lib/routeGraph.js:41-76`).
- **Seed data accuracy:** Seed script explicitly states coordinates are approximate and route geometries interpolated, to be replaced by on-site GPS recordings (`backend/scripts/seed-smvitm.js:5-13`).

---

## 40+ Critical Questions

### GPS accuracy

#### Q1. Can the system distinguish GPS accuracy from actual positional correctness?
- **Severity:** Critical
- **Technical objection:** Browser `coords.accuracy` is an estimated horizontal accuracy radius, not ground truth. The system uses it for thresholds (`frontend/src/lib/gpsThresholds.js`, `frontend/src/lib/geolocation.js:66-88`, `frontend/src/lib/geo.js:73-106`, `frontend/src/lib/tracker.js:52-104`) but cannot prove the user is within that radius; multipath/urban canyon errors can exceed reported accuracy.
- **Required fix:** Explicitly label accuracy as estimated in UI/API, log raw accuracy metadata, add field calibration/ground-truth audits, and consider confidence downgrade when accuracy fluctuates or speed/heading are inconsistent. Do not present arrival/building claims as certain when only estimated accuracy is available.
- **Verification evidence:** Inspect `frontend/src/lib/gpsThresholds.js`, `frontend/src/lib/geolocation.js`, `frontend/src/lib/tracker.js`, UI copy in `PublicPage.jsx`. Field test with known surveyed points. **NOT RUN**.

#### Q2. What prevents low-quality GPS fixes from being accepted during live navigation?
- **Severity:** High
- **Technical objection:** `GpsFilter.accept` rejects invalid coords, accuracy > `maxAccuracy` (default 30m), stale fixes, out-of-order timestamps, and jumps above `maxSpeed` (`frontend/src/lib/geo.js:73-107`). However, max speed is 12 m/s for live nav (`tracker.js` uses `GpsFilter` default? `tracker.js:45-46` creates `new GpsFilter()` with defaults from `geo.js:74-79` where maxSpeed default is 12) and recorder uses 10 m/s; thresholds are heuristic and can reject legitimate fast movement or accept plausible but wrong fixes.
- **Required fix:** Make thresholds configurable per mode/device, expose rejection reasons in diagnostics, and add test coverage for boundary conditions on real device traces. Consider altitude/heading/speed consistency where available.
- **Verification evidence:** Inspect `frontend/src/lib/geo.js:73-107`, `frontend/src/lib/tracker.js:45-50`, `frontend/test/logic.test.js` GPS filter tests. Run `cd frontend && npm test` — **NOT RUN**.

#### Q3. Is GPS accuracy validated server-side for recorded route points?
- **Severity:** High
- **Technical objection:** Frontend recorder filters accuracy > 25m, spacing <3m, speed >10m/s (`frontend/src/lib/geo.js:7-10`, `frontend/src/hooks/useGpsRecorder.js` grep shows constants/gap handling). Backend `pointSchema` accepts `accuracy` as 0..100000 or null and does not enforce recorder-quality constraints (`backend/src/utils/schemas.js:14-19`). A malicious/buggy client can POST inaccurate points.
- **Required fix:** Add server-side validation for recording batches: max accuracy, max implied speed, min spacing/timestamp sanity, and optional quarantine/review state. Reject or flag points outside policy.
- **Verification evidence:** Inspect `backend/src/utils/schemas.js:14-19`, `backend/src/services/routes.js:166-179,103-113`, `frontend/src/hooks/useGpsRecorder.js`. Attempt POST `/api/admin/routes/:id/points` with poor accuracy/jumps — **NOT RUN**.

#### Q4. How does the system behave when browser accuracy is missing or NaN?
- **Severity:** Medium
- **Technical objection:** `normalisePosition` sets accuracy to null if not finite (`frontend/src/lib/geolocation.js:58-65`); `validateCapture` rejects missing accuracy (`frontend/src/lib/geolocation.js:75-77`); `GpsFilter` substitutes `maxAccuracy` when accuracy is not finite (`frontend/src/lib/geo.js:84-85`), which can over-accept unknown-quality fixes.
- **Required fix:** Do not substitute max accuracy for missing accuracy in live tracking; treat missing accuracy as unknown/reject or isolate with explicit low-confidence state.
- **Verification evidence:** Inspect `frontend/src/lib/geolocation.js:58-88`, `frontend/src/lib/geo.js:84-88`, `frontend/test/geolocation.test.js`. **NOT RUN**.

### Location verification

#### Q5. Are building coordinates verified as surveyed ground truth?
- **Severity:** Critical
- **Technical objection:** Seed data is explicitly approximate (`backend/scripts/seed-smvitm.js:5-13`). Schema stores lat/lng and optional survey metadata (`backend/db/schema.sql:34-47,151-156`) but nothing enforces surveyed verification before publishing/using for navigation. Admin can manually enter/map-drag coordinates (`README.md:210-211`).
- **Required fix:** Add verification workflow/state: unverified/surveyed/approved, require survey metadata or field capture evidence for production navigation, and surface "approximate/unverified" labels in public UI.
- **Verification evidence:** Inspect `backend/db/schema.sql:151-156`, `backend/src/services/locations.js:86-149`, `backend/scripts/seed-smvitm.js:5-13`, public UI behavior. **NOT RUN**.

#### Q6. Does "nearest building" imply the user is at or inside a building?
- **Severity:** High
- **Technical objection:** Backend nearest endpoint returns closest active reference coordinates by PostGIS distance (`backend/src/services/locations.js:44-51`, `backend/src/routes/public.js:17-22`). Frontend/buildingDetection correctly labels approximate suggestions (`frontend/src/lib/buildingDetection.js`), but API consumers could misuse nearest as "current building".
- **Required fix:** Rename/document API response as "nearest reference points"; include `isApproximate`, `source=reference_coordinate`, and explicit warning in contract/UI. Avoid "inside" unless verified boundary exists.
- **Verification evidence:** Inspect `backend/src/services/locations.js:44-51`, `backend/src/routes/public.js:17-22`, `frontend/src/lib/buildingDetection.js:99-178`, `docs/api-contracts.yaml`. **NOT RUN**.

#### Q7. Is duplicate-location detection sufficient at 15m radius?
- **Severity:** Medium
- **Technical objection:** Nearby duplicate check uses hardcoded/configured 15m radius (`backend/src/services/locations.js:69-87`, `backend/src/config.js:28`, `backend/src/services/locationSuggestions.js:85-93`). Dense campuses, multi-entrance buildings, or poor GPS can create false positives/negatives. Confirmation allows override.
- **Required fix:** Make radius policy explicit per location type; show all nearby candidates with distances; require admin justification/audit reason when overriding; consider name+category similarity.
- **Verification evidence:** Inspect `backend/src/services/locations.js:69-87`, `backend/src/services/locationSuggestions.js:85-93`, admin UI behavior. **NOT RUN**.

#### Q8. Can inactive location references break route integrity?
- **Severity:** High
- **Technical objection:** Routes reference locations via FKs (`backend/db/schema.sql:75-77`), and public alternatives filter active endpoints (`backend/src/services/routes.js:48-52`). Admin can deactivate locations; existing active routes may become unusable publicly but still exist. Publishing/reactivating checks active endpoints (`routes.js:219-226`), but there is no automatic cascade/deactivation policy visible.
- **Required fix:** Define lifecycle policy: deactivating a location should warn/block if active routes depend on it, or auto-deactivate affected routes with audit trail. Expose impacted routes in admin UI.
- **Verification evidence:** Inspect `backend/db/schema.sql:75-77`, `backend/src/services/routes.js:48-52,219-226`, `backend/src/services/locations.js:151-162`. **NOT RUN**.

### Route recording

#### Q9. Are route recordings protected against fabricated or replayed GPS points?
- **Severity:** Critical
- **Technical objection:** Authenticated admin can append arbitrary point batches (`backend/src/routes/admin.js:88-90`, `backend/src/services/routes.js:166-179`). Backend validates schema ranges but not plausibility, device provenance, capture session, or replay. Sequence dedupe only ignores duplicates (`ON CONFLICT DO NOTHING`).
- **Required fix:** Add recording session IDs, server-issued upload tokens, monotonic timestamps, plausibility checks, rate limits per route, and audit metadata (device, app version, capture start/end). Consider signed capture attestations if threat model requires it.
- **Verification evidence:** Inspect `backend/src/services/routes.js:103-113,166-179`, `backend/src/utils/schemas.js:14-19,85`, admin recorder hook. **NOT RUN**.

#### Q10. What happens when a route has GPS gaps?
- **Severity:** High
- **Technical objection:** Frontend splits by time gaps and excludes gap jumps from walkable distance (`frontend/src/lib/geo.js:109-142`, `frontend/src/lib/tracker.js:29-42,71,105-112`, `frontend/src/components/RouteFacts.jsx`, `frontend/src/components/MapView.jsx`). README claims publish requires acknowledgement when route contains GPS gaps (`README.md:181`), but backend publish has no gap acknowledgement check (`backend/src/services/routes.js:214-232`) and schema has no gap metadata.
- **Required fix:** Either implement server-side gap detection and publish acknowledgement/blocking, or correct README/API contract. Store gap metadata or derive consistently; prevent publishing unsafe routes without explicit review.
- **Verification evidence:** Inspect `README.md:181`, `backend/src/services/routes.js:214-232`, `frontend/src/lib/geo.js:123-142`, `frontend/src/hooks/useGpsRecorder.js` gap handling. **NOT RUN**.

#### Q11. Can route points be appended after publication or in invalid states?
- **Severity:** Medium
- **Technical objection:** `appendPoints` only allows draft routes (`backend/src/services/routes.js:166-171`). This is good. However, full `update` can replace points on active/inactive routes if version matches and final point count >=2 (`routes.js:182-206`), potentially changing published navigation geometry without a dedicated review workflow.
- **Required fix:** Require draft/review state for geometry changes, or create a new versioned draft from published route. Add explicit approval before active geometry replacement.
- **Verification evidence:** Inspect `backend/src/services/routes.js:182-206,214-232`. **NOT RUN**.

#### Q12. Is route self-intersection, campus-boundary, or walkability validated?
- **Severity:** Medium
- **Technical objection:** No validation ensures recorded points stay within campus bounds, on walkable paths, or free of impossible loops/jumps beyond simple schema/range checks. Graph builder merges nearby points within 6m (`frontend/src/lib/routeGraph.js:19,46-55`), which may hide bad data.
- **Required fix:** Add geofence/bounds validation, max segment length, self-intersection warnings, admin preview quality checks, and post-recording QA workflow.
- **Verification evidence:** Inspect `frontend/src/lib/routeGraph.js:19-76`, `backend/src/utils/schemas.js`, route preview/admin UI. **NOT RUN**.

### Database integrity

#### Q13. Are foreign keys and lifecycle rules complete for all entities?
- **Severity:** High
- **Technical objection:** Core FKs exist (`backend/db/schema.sql:75-77,95-114,118-147`). `routes.created_by` references users with no ON DELETE rule; deleting users would be blocked or require careful handling. `route_versions` cascades on route delete but routes are only discarded when draft (`routes.js:234-244`); published route deletion is not exposed. Audit/location version user refs are nullable.
- **Required fix:** Document lifecycle rules explicitly. Use soft-delete/disabled users, not hard deletes. Add FK ON DELETE/UPDATE policies consistent with audit retention.
- **Verification evidence:** Inspect `backend/db/schema.sql:75-147`, `backend/src/services/routes.js:234-244`, `backend/src/services/users.js`. **NOT RUN**.

#### Q14. Can optimistic locking be bypassed by concurrent multi-request workflows?
- **Severity:** High
- **Technical objection:** Locations/routes use `expectedVersion`, row lock, and version increment in transactions (`backend/src/services/locations.js:103-124,130-162`, `backend/src/services/routes.js:134-149,182-232,246-263`). This is good for single-record updates. However, multi-entity operations (approve suggestion creates location + updates suggestion + writes audit/version) are transactional, but no global invariant prevents conflicting route/location edits across related entities beyond checks at time of write.
- **Required fix:** Add integration tests for concurrent publish/deactivate/restore flows. Consider advisory locks for related-entity workflows and explicit conflict responses in UI.
- **Verification evidence:** Inspect services using `withTransaction`, `backend/test/integration.test.js` has version conflict case for route update/restore but limited concurrency coverage. Run backend integration tests with TEST_DATABASE_URL — **NOT RUN**.

#### Q15. Is the schema migration strategy safe for production evolution?
- **Severity:** Medium
- **Technical objection:** `schema.sql` is idempotent with `CREATE ... IF NOT EXISTS` and additive `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (`backend/db/schema.sql:1-156`). There is no versioned migration history table, rollback strategy, or checksum/order management beyond single SQL file execution.
- **Required fix:** Adopt versioned migrations (e.g., Flyway/Prisma migrate/node-pg-migrate) with migration ledger, rollback/forward repair plan, and CI migration tests against clean and existing DBs.
- **Verification evidence:** Inspect `backend/db/schema.sql`, `backend/scripts/migrate.js` (not read), deployment docs. **NOT RUN**.

#### Q16. Are JSONB snapshots trusted and bounded?
- **Severity:** Medium
- **Technical objection:** Version snapshots store full JSONB (`backend/db/schema.sql:120,131`), including route points/waypoints. Large routes (up to 20000 points) can create very large snapshots and audit payloads, impacting storage and query performance. No snapshot size limit observed.
- **Required fix:** Limit snapshot size, compress or store point diffs/geometry blobs, paginate history details, and add retention/archival policy.
- **Verification evidence:** Inspect `backend/db/schema.sql:118-147`, `backend/src/services/routes.js:125-133,246-263`, config limits in `backend/src/config.js:32`. **NOT RUN**.

### Authentication

#### Q17. How are passwords stored and verified?
- **Severity:** High (positive control, residual risk)
- **Technical objection:** Passwords are bcrypt-hashed with cost 12 (`backend/src/services/users.js:9,32,60,72,91`). Login uses dummy hash compare to reduce timing leak (`users.js:10,20-26`). This is reasonable. Residual risks: no MFA, password reset token delivery depends on SMTP config; dev mode logs reset emails (`mailer.js:4-8`).
- **Required fix:** Enforce MFA/SSO for admins where possible, add breached-password checks, ensure prod SMTP is mandatory (already enforced in mailer), and add account lockout/audit alerts for repeated failures.
- **Verification evidence:** Inspect `backend/src/services/users.js`, `backend/src/services/mailer.js`, `backend/src/routes/auth.js`. **NOT RUN**.

#### Q18. Are JWTs invalidated on role change, deactivation, or password reset?
- **Severity:** High
- **Technical objection:** `authenticate` loads user from DB on every request and rejects inactive accounts (`backend/src/middleware/auth.js:30-47`), so deactivation/role changes take effect immediately. Password reset/change does not rotate a server-side session version; existing JWTs remain valid until expiry unless account is deactivated. JWT expiry is 8h (`config.js:21`, cookie maxAge 8h).
- **Required fix:** Add `token_version`/`password_changed_at` claim check, revoke sessions on password reset/change, and provide admin "sign out all sessions".
- **Verification evidence:** Inspect `backend/src/middleware/auth.js:30-47`, `backend/src/services/users.js:28-62`, `backend/src/config.js:21`. **NOT RUN**.

#### Q19. Is the login rate limit sufficient against credential stuffing?
- **Severity:** Medium
- **Technical objection:** Login is limited to 10 attempts per 15 min per IP (`backend/src/app.js:32`); forgot/reset have IP limits. Distributed attacks, shared NATs, or username-targeted spraying may bypass or cause lockout collateral. No account-based lockout/captcha/device fingerprinting.
- **Required fix:** Add account/email-based throttling, progressive backoff/captcha, anomaly detection, and audit logging for auth failures. Consider WAF/rate limiting at edge.
- **Verification evidence:** Inspect `backend/src/app.js:31-35`, auth routes. **NOT RUN**.

#### Q20. Is password reset token handling secure?
- **Severity:** High
- **Technical objection:** Reset tokens are random 32 bytes, stored as SHA-256 hash, single-use, 30 min expiry, and old tokens invalidated in transaction (`backend/src/services/users.js:37-62`). Good baseline. Risks: reset link in email query param can leak via referrer/logs if frontend mishandles; token returned/logged in dev mailer console; no reset request notification beyond email.
- **Required fix:** Use POST-only token submission from fragment/one-time form, set strict Referrer-Policy, avoid logging tokens, and add reset audit notifications. Ensure frontend does not leak token in third-party requests.
- **Verification evidence:** Inspect `backend/src/services/users.js:37-62`, `backend/src/services/mailer.js:4-8`, frontend reset flow (not fully inspected). **NOT RUN**.

### Authorization

#### Q21. Is role enforcement consistently applied server-side?
- **Severity:** Critical
- **Technical objection:** Admin routes use `requireAdmin`/`requireSuperAdmin` middleware (`backend/src/routes/admin.js`, `backend/src/middleware/auth.js:56-61`). This is server-side. Risk remains if any new route is added without middleware or if public endpoints expose sensitive data. Audit logs/users/restore are Super Admin only - good.
- **Required fix:** Maintain route-level authorization tests for every endpoint, deny by default, and add automated authorization matrix tests in CI.
- **Verification evidence:** Inspect `backend/src/routes/admin.js`, `backend/src/middleware/auth.js:56-61`, `backend/test/integration.test.js` authZ cases. **NOT RUN**.

#### Q22. Can an admin bypass forced password change?
- **Severity:** Medium
- **Technical objection:** `requirePasswordChanged` blocks admin APIs except routes not wrapped by it; auth routes `/me`, `/change-password`, `/logout` are accessible after `authenticate` (`backend/src/routes/auth.js:22-28`, `backend/src/middleware/auth.js:50-54`). This matches intended flow. Public endpoints remain accessible without auth; not a bypass.
- **Required fix:** Add explicit tests for all admin endpoints under forced-password-change state. Ensure no privileged action is mounted outside protected middleware.
- **Verification evidence:** Inspect `backend/src/middleware/auth.js:50-61`, `backend/src/routes/auth.js`, route mounting in `app.js`. **NOT RUN**.

#### Q23. Is the Super Admin bootstrap/reset process safe?
- **Severity:** High
- **Technical objection:** README describes Render-generated `SUPERADMIN_PASSWORD` and reset command; scripts exist (`backend/package.json:11-12`, `README.md:510-517`). I did not inspect scripts. Resetting via env secrets is operationally sensitive; auditability and least privilege depend on script implementation.
- **Required fix:** Inspect and harden bootstrap/reset scripts: require strong random passwords, force password change, write audit log, prevent accidental multi-user reset, and document secure secret handling/rotation.
- **Verification evidence:** Inspect `backend/scripts/seed-superadmin.js`, `backend/scripts/reset-superadmin-password.js`, Render env practices. **NOT RUN**.

#### Q24. Are audit logs tamper-evident and complete?
- **Severity:** Medium
- **Technical objection:** Audit logs are inserted in DB table (`backend/src/services/audit.js`, `backend/db/schema.sql:138-149`) and exposed via Super Admin endpoint (`backend/src/routes/admin.js:115-127`). They are not append-only at DB privilege level from application DB role perspective; no hash chain/signature/WORM storage. Some actions may not be audited (failed logins, reads, exports).
- **Required fix:** Add immutable audit storage controls, log auth failures/sensitive reads, include request ID/IP/user agent, and protect audit table with restricted DB permissions.
- **Verification evidence:** Inspect `backend/src/services/audit.js`, `backend/db/schema.sql:138-149`, `backend/src/routes/admin.js:115-127`. **NOT RUN**.

### Concurrency

#### Q25. How are concurrent route edits handled?
- **Severity:** High
- **Technical objection:** Route updates lock row `FOR UPDATE` and compare `expectedVersion` (`backend/src/services/routes.js:134-139,182-206`). This prevents silent overwrite. But clients must handle 409 properly; offline or stale admin UI can lose work. Point appends on drafts do not use route version optimistic lock (`routes.js:166-179`) - concurrent append batches are serialized by row lock and sequence conflict handling.
- **Required fix:** Ensure admin UI surfaces 409 with reload/merge. Consider draft edit leases or autosave conflict UI. Add concurrency integration tests for append/publish/update races.
- **Verification evidence:** Inspect `backend/src/services/routes.js:134-139,166-206`, frontend admin route manager behavior. **NOT RUN**.

#### Q26. Can concurrent location suggestion approvals create duplicate/invalid locations?
- **Severity:** Medium
- **Technical objection:** Approval locks suggestion row and checks nearby active locations before insert (`backend/src/services/locationSuggestions.js:79-110`). Two different suggestions approved concurrently may both pass nearby check if neither is active yet, creating near-duplicate active locations.
- **Required fix:** Use transaction-level protection: lock relevant spatial area or recheck nearby after insert in serializable/locked pattern; enforce unique spatial constraint where appropriate; add duplicate detection on name and proximity atomically.
- **Verification evidence:** Inspect `backend/src/services/locationSuggestions.js:79-110`, `backend/db/schema.sql` (no spatial uniqueness). Concurrency test — **NOT RUN**.

#### Q27. What happens when route recording uploads are retried out of order?
- **Severity:** Medium
- **Technical objection:** Batch append accepts client-supplied sequence numbers and uses `ON CONFLICT (route_id, sequence_number) DO NOTHING` (`backend/src/services/routes.js:103-113,166-179`). This is idempotent for duplicates but can accept out-of-order or sparse sequences if client sends them; `max(sequence_number)` becomes next base. No contiguity validation.
- **Required fix:** Validate contiguous sequence batches, enforce server-assigned sequence or strict expected next sequence, and reject gaps/rewrites.
- **Verification evidence:** Inspect `backend/src/services/routes.js:103-113,166-179`, recorder hook behavior. **NOT RUN**.

### Offline behaviour

#### Q28. Can offline cached data become stale and misleading?
- **Severity:** High
- **Technical objection:** Offline snapshot is cached in IndexedDB with `syncedAt` but no TTL/invalidity check (`frontend/src/lib/offline.js:27-52`). Frontend falls back to cache on network errors (`frontend/src/api.js:62-112`). Users may navigate using deactivated/old routes/locations indefinitely while offline.
- **Required fix:** Show snapshot age prominently, enforce max stale age for navigation warnings, require resync before sensitive use, and mark data as "last synced at..." with stale badge.
- **Verification evidence:** Inspect `frontend/src/lib/offline.js`, `frontend/src/api.js:62-120`, UI offline indicators. **NOT RUN**.

#### Q29. Does offline mode prevent privileged/admin actions safely?
- **Severity:** Medium
- **Technical objection:** SW bypasses `/api` and `/uploads` requests (`frontend/public/sw.js:69-71`), and API methods for admin are online-only. Read-only public endpoints may fall back to cache on network errors. This is acceptable, but error handling could confuse admins into thinking writes succeeded/failed ambiguously.
- **Required fix:** Explicitly disable admin mutation UI offline, queue nothing, and show clear "admin actions require connection" errors.
- **Verification evidence:** Inspect `frontend/public/sw.js:69-71`, `frontend/src/api.js`, admin UI. **NOT RUN**.

#### Q30. Is service worker cache poisoning/update handled safely?
- **Severity:** Medium
- **Technical objection:** SW caches same-origin assets and shell; activation clears old known caches (`frontend/public/sw.js:29-35`). It caches `/` on successful navigations and uses cache-first for assets. No integrity checks (SRI) for cached assets beyond HTTPS transport. `CACHE_URLS` message accepts arbitrary same-origin URLs from clients (`sw.js:37-47`).
- **Required fix:** Restrict `CACHE_URLS` to allowlist/static manifest, validate origins/paths, use versioned build assets, and add SW update UX/testing. Consider `no-store` for sensitive HTML where appropriate.
- **Verification evidence:** Inspect `frontend/public/sw.js:37-47,116-129`. **NOT RUN**.

#### Q31. Are map tiles cached with license/usage constraints in mind?
- **Severity:** Low
- **Technical objection:** SW caches viewed OSM/Carto tiles with max 400 entries (`frontend/public/sw.js:7,72-88`). Comments say no bulk download - good. Tile usage policies/attribution should be confirmed for deployment scale.
- **Required fix:** Verify tile provider terms, add attribution checks, configure proper tile provider/key if needed, and limit cache size by policy.
- **Verification evidence:** Inspect `frontend/public/sw.js:7,72-88`, map attribution in UI. **NOT RUN**.

### Accessibility

#### Q32. Is accessibility metadata trustworthy for navigation decisions?
- **Severity:** High
- **Technical objection:** Route accessibility fields are tri-state (`has_stairs`, `has_ramp`, `is_covered` nullable) and README correctly states NULL means not verified (`README.md:627`). However, route ranking prioritizes `hasStairs === false`, `hasRamp === true`, `isCovered === true` (`backend/src/utils/geo.js:29-37`, `frontend/src/lib/routeLogic.js:8-11`), so unknown (NULL) is treated similarly to not-true in ranking and may be misinterpreted by users.
- **Required fix:** Display "not verified" prominently; avoid ranking unknown above known-safe unless explicitly chosen by user; add accessibility filter with "verified only" option.
- **Verification evidence:** Inspect `backend/src/utils/geo.js:29-37`, `frontend/src/components/RouteFacts.jsx` (not fully read), public route UI. **NOT RUN**.

#### Q33. Are accessibility needs covered beyond stairs/ramp/covered flags?
- **Severity:** Medium
- **Technical objection:** Schema only tracks stairs/ramp/covered/notes (`backend/db/schema.sql:80-83`). No surface type, slope, width, lighting, handrails, elevator, tactile cues, or temporary closures. This limits real accessibility use.
- **Required fix:** Extend data model with verified accessibility attributes, audit dates, and user-selectable accessibility profiles. Do not claim accessible routing without richer data.
- **Verification evidence:** Inspect `backend/db/schema.sql:80-83`, `backend/src/utils/schemas.js:63-84`. **NOT RUN**.

#### Q34. Is the UI accessible to screen readers and keyboard-only users?
- **Severity:** Medium
- **Technical objection:** This review focused on logic/data; I did not inspect all JSX for ARIA labels, focus management, contrast, or keyboard navigation. Map-heavy interfaces are often inaccessible.
- **Required fix:** Run axe/Lighthouse/keyboard/screen-reader audits; ensure form labels, dialog focus traps, live regions for GPS status, and non-map alternatives.
- **Verification evidence:** Inspect frontend components/pages, run accessibility audits. **NOT RUN**.

### Privacy

#### Q35. Does live GPS tracking expose user location to the server?
- **Severity:** High
- **Technical objection:** Live navigation uses browser geolocation and local tracker (`frontend/src/lib/tracker.js`, `PublicPage.jsx` geolocation usage). Public routes/locations are fetched, but I did not observe continuous location POSTing. However, nearest-location requests send lat/lng query params to server (`frontend/src/api.js:100-112`, `backend/src/routes/public.js:17-22`); logs/proxies could capture them.
- **Required fix:** Document privacy model clearly; minimize location transmission; avoid logging raw coordinates in server/proxy logs; consider client-side nearest computation from cached data when possible.
- **Verification evidence:** Inspect `frontend/src/api.js:100-112`, `backend/src/routes/public.js:17-22`, server logging/proxy config. **NOT RUN**.

#### Q36. Are location suggestions and audit logs privacy-safe?
- **Severity:** Medium
- **Technical objection:** Public suggestion endpoint stores submitted name/description/category/lat/lng/accuracy without authentication (`backend/src/routes/public.js:40-42`, `backend/db/schema.sql:52-71`). This can be abused for spam or privacy-sensitive submissions. Audit logs store previous/new JSONB including user/location data and are viewable by Super Admin.
- **Required fix:** Add anti-abuse controls (rate limit, captcha, moderation queue, PII warnings), retention policy, and access logging for audit exports. Avoid storing unnecessary personal data.
- **Verification evidence:** Inspect `backend/src/routes/public.js:40-42`, `backend/src/services/locationSuggestions.js`, `backend/src/routes/admin.js:115-127`. **NOT RUN**.

#### Q37. Are uploaded images and metadata handled with privacy in mind?
- **Severity:** Medium
- **Technical objection:** Image uploads accept JPEG/PNG/WEBP by magic bytes and store on local disk with random name (`backend/src/utils/image.js`, `backend/src/services/storage.js`). No EXIF stripping, malware scanning, or content moderation. Images are served statically from `/uploads` (`app.js:24`).
- **Required fix:** Strip EXIF/metadata, re-encode images, scan for malware, store in private bucket with signed URLs or controlled access if needed, and enforce content policy.
- **Verification evidence:** Inspect `backend/src/services/storage.js`, `backend/src/utils/image.js`, `backend/src/app.js:24`. **NOT RUN**.

### Performance

#### Q38. Can offline snapshot and route graph scale to larger campuses?
- **Severity:** High
- **Technical objection:** `/api/offline/snapshot` returns all active locations and all published routes with full geometry (`backend/src/routes/public.js:35-38`, `backend/src/services/routes.js:57-66`). Frontend builds graph in memory and runs Dijkstra/KSP-like logic on client (`frontend/src/lib/routeGraph.js`). Large route sets will increase payload, parse time, memory, and battery use.
- **Required fix:** Add pagination/tiles/region-based snapshots, compress payloads, precompute graph server-side or cache incremental deltas, and measure performance budgets.
- **Verification evidence:** Inspect `backend/src/services/routes.js:57-66`, `frontend/src/lib/offline.js`, `frontend/src/lib/routeGraph.js`, `frontend/src/pages/PublicPage.jsx:179`. Load/perf test — **NOT RUN**.

#### Q39. Are expensive geospatial queries indexed and bounded?
- **Severity:** Medium
- **Technical objection:** Locations have GiST geography index and trigram name index (`backend/db/schema.sql:48-50`). Nearest query uses `geom <->` KNN (`locations.js:46-50`) - good. Route alternatives query joins locations/routes and computes `ST_Length(ST_MakeLine(...))` in select (`routes.js:45-52,59-64`); for many points/routes this can be expensive. No route geometry spatial index because points are stored per row.
- **Required fix:** Add materialized route length, precomputed geometry/line, bounding-box filters, and query performance tests with representative data volumes.
- **Verification evidence:** Inspect `backend/db/schema.sql`, `backend/src/services/routes.js:45-66,76-83`. EXPLAIN on realistic DB — **NOT RUN**.

#### Q40. Is there any protection against large/slow admin or public payload abuse?
- **Severity:** Medium
- **Technical objection:** JSON body limit is 5mb (`app.js:22`), rate limit is 300 req/min globally on `/api` (`app.js:31`), and point batch max is 500 (`config.js:32`, schema). But snapshot endpoint can be large and unauthenticated; suggestion endpoint has no dedicated tighter rate limit; no response size/pagination for snapshot.
- **Required fix:** Add endpoint-specific rate limits, compression, pagination/chunked snapshot, caching/ETag, and CDN/edge caching for public read endpoints.
- **Verification evidence:** Inspect `backend/src/app.js:22,31-35`, `backend/src/routes/public.js:35-42`, `backend/src/config.js:32`. **NOT RUN**.

### Novelty

#### Q41. What is genuinely novel versus standard CRUD + map routing?
- **Severity:** Medium
- **Technical objection:** The system combines recorded-route navigation, gap-aware tracking, approximate building detection, and admin versioning. These are sensible engineering choices but mostly standard patterns (PostGIS, optimistic locking, IndexedDB, geolocation filtering). Novelty claims should be scoped to campus-specific workflow and data quality model, not generic map navigation.
- **Required fix:** In project/report claims, separate implemented engineering contributions from standard components. Provide comparative evaluation against baseline (Google Maps/static map/dijkstra-only).
- **Verification evidence:** Inspect `README.md` feature/algorithm sections, actual code modules. No comparative benchmark observed — **NOT RUN**.

#### Q42. Is the "no path inference" claim consistently enforced?
- **Severity:** High
- **Technical objection:** README states no inferred paths and building-to-building alternatives match published recordings (`README.md:18-20,94-101`). Backend alternatives endpoint does follow this; GPS-origin routing builds graph from published route geometry and projects onto nearby edge (`frontend/src/lib/routeGraph.js:147-188,280-300`). This is constrained to published geometry, but it creates synthesized route combinations/segments from recorded data, which should be clearly described.
- **Required fix:** Clarify terminology: "no inference from external road networks" vs "composed from published route segments." Ensure UI labels composed routes as derived from recorded segments.
- **Verification evidence:** Inspect `README.md:18-20`, `backend/src/services/routes.js:42-55`, `frontend/src/lib/routeGraph.js:147-188,280-300`, `PublicPage.jsx:419-487`. **NOT RUN**.

### Scalability

#### Q43. Can a single Node/Express process handle peak campus usage?
- **Severity:** Medium
- **Technical objection:** App is a single Express process with in-memory rate limiter and local upload storage (`backend/src/app.js`, `backend/src/services/storage.js`). Render deployment may scale horizontally, but local disk uploads and in-memory rate limits won't be shared across instances.
- **Required fix:** Use shared rate-limit store (Redis), external object storage for images, stateless sessions/JWT revocation strategy, and horizontal scaling tests.
- **Verification evidence:** Inspect `backend/src/app.js:10-35`, `backend/src/services/storage.js`, `render.yaml`, `README.md:607`. **NOT RUN**.

#### Q44. Will version history and audit logs grow unbounded?
- **Severity:** Medium
- **Technical objection:** Location/route versions and audit logs are append-only with no retention/archival policy in schema or services (`backend/db/schema.sql:118-149`, `backend/src/services/audit.js`). Frequent edits and route point replacements can create large JSONB history.
- **Required fix:** Define retention, archival, partitioning, and purge/anonymization policies. Add admin UI pagination already exists partially; ensure DB maintenance.
- **Verification evidence:** Inspect schema and history services/routes. **NOT RUN**.

#### Q45. Is offline sync efficient for large datasets?
- **Severity:** Medium
- **Technical objection:** `syncOffline` fetches full snapshot and compares version numbers client-side, replacing changed records in one transaction (`frontend/src/lib/offline.js:27-45`). Full download every sync is simple but inefficient as data grows.
- **Required fix:** Add delta sync (`since` timestamp/version), ETag/If-None-Match, compression, and background sync scheduling.
- **Verification evidence:** Inspect `frontend/src/lib/offline.js`, `backend/src/routes/public.js:35-38`. **NOT RUN**.

### Deployment risks

#### Q46. Is local-disk image storage safe for Render/production?
- **Severity:** Critical
- **Technical objection:** Storage driver is local disk only (`backend/src/services/storage.js:14-22`, `config.js:24,40`); README acknowledges durable object storage is required (`README.md:607,626`). Render ephemeral filesystem can lose uploads on restart/deploy.
- **Required fix:** Implement S3/Supabase/Cloudinary driver before production. Add migration for existing local URLs and backup policy.
- **Verification evidence:** Inspect `backend/src/services/storage.js`, `backend/src/config.js:24,40`, `README.md:607,626`. **NOT RUN**.

#### Q47. Are secrets and bootstrap credentials operationally safe?
- **Severity:** High
- **Technical objection:** Config validates JWT secret and DB URL (`backend/src/config.js:36-42`). README warns not to commit credentials but includes operational details; seed/reset scripts require env secrets. No evidence of secret rotation automation. Dev fallback in mailer logs reset links.
- **Required fix:** Use managed secrets, rotation runbook, audit superadmin resets, disable dev mail logging in deployed non-prod as needed, and scan repo/CI logs for secret leaks.
- **Verification evidence:** Inspect `backend/src/config.js`, `backend/src/services/mailer.js`, `README.md:510-517,604-613`. **NOT RUN**.

#### Q48. Is CORS/cookie configuration robust across environments?
- **Severity:** High
- **Technical objection:** CORS origin callback allows no-origin and configured origins; deployed Netlify origin is hardcoded into allowlist (`backend/src/config.js:8-13`, `app.js:18-21`). Cookies use `SameSite=None; Secure` when secure (`auth.js:9-15`). Same-origin `/api` proxy in prod (README:600) reduces need for cross-site cookies, but backend still configured for cross-site. Misconfiguration can break auth or weaken CSRF posture.
- **Required fix:** Make CORS/cookie strategy environment-explicit. If same-origin proxy is used, prefer `SameSite=Lax` and same-site cookies. Reject unexpected origins explicitly and log CORS denials. Add CSRF protection if cross-site cookies remain.
- **Verification evidence:** Inspect `backend/src/app.js:18-21`, `backend/src/config.js:8-13,23`, `backend/src/middleware/auth.js:9-15`, `README.md:600-602`. **NOT RUN**.

#### Q49. Is there a backup/restore and disaster recovery plan for PostgreSQL/PostGIS data?
- **Severity:** High
- **Technical objection:** Schema includes version history, but no backup/restore automation, PITR, migration rollback, or RPO/RTO targets were found in code/docs inspected. Neon provides platform features, but app-level procedures are undocumented.
- **Required fix:** Document and test backups, PITR, restore drills, schema migration rollback, and data export/import procedures. Protect audit/version tables in backups.
- **Verification evidence:** Inspect `README.md`, `DEPLOYMENT.md` (not read), infra scripts. **NOT RUN**.

#### Q50. Do tests prove production readiness?
- **Severity:** Critical
- **Technical objection:** There are frontend unit/logic tests and backend logic/integration tests (`backend/test/*.js`, `frontend/test/*.js`, `docs/demo-and-testing.md:1-82`). Integration tests require isolated TEST_DATABASE_URL and skip/fail-fast if misconfigured. I did not execute them. No evidence of E2E browser/mobile GPS field tests in CI, load tests, security tests, or accessibility audits.
- **Required fix:** Run all existing tests in CI, add E2E (Playwright/Cypress) for auth/admin/public flows, add security scans (dependency, SAST, DAST), load tests, and field GPS validation reports.
- **Verification evidence:** Inspect test files and `docs/demo-and-testing.md`. Execute `cd frontend && npm test && npm run build`; `cd backend && npm test` with proper env — **NOT RUN**.

---

## Viva Section

### Required questions

#### Why PostgreSQL and PostGIS?
- **Answer:** PostgreSQL provides relational integrity, transactions, constraints, JSONB snapshots, and mature indexing. PostGIS adds geography/geometry types and spatial operations used for nearest-location KNN (`ST_Distance`, `<->`), nearby-duplicate checks (`ST_DWithin`), and route length calculations (`ST_Length(ST_MakeLine(...))`). Evidence: `backend/db/schema.sql:2-3,40-50,59-70,100-106`, `backend/src/services/locations.js:44-75`, `backend/src/services/routes.js:45-47,59-61,76-79`.
- **Caveat:** Spatial correctness still depends on data quality and query design; route lengths computed on stored points are only as good as recorded GPS points.

#### Why recorded routes instead of automatic pathfinding?
- **Answer:** The implementation treats admin-recorded, published routes as authoritative campus walking paths. Public building-to-building alternatives come from exact published endpoint matches and optional bidirectional reversal (`backend/src/services/routes.js:42-55`). GPS-origin routing composes paths only over published route graph edges (`frontend/src/lib/routeGraph.js:147-188,280-300`). This avoids inventing paths over unmapped campus areas/roads.
- **Caveat:** "No automatic pathfinding over external roads" is true by design, but the frontend does compute shortest paths over recorded graph segments; README wording should be precise.

#### How does optimistic locking work?
- **Answer:** Locations/routes carry `version_number`. Mutations require `expectedVersion`; service locks row (`SELECT ... FOR UPDATE` or checks current), compares versions, throws `409 VERSION_CONFLICT` on mismatch, applies update, increments `version_number`, writes snapshot, and audits in a transaction. Evidence: `backend/src/services/locations.js:103-124`, `backend/src/services/routes.js:134-149,182-232,246-263`, `backend/src/utils/errors.js:14-18`.
- **Caveat:** Clients must handle 409 gracefully; appendPoints for draft uses lock/idempotent sequence insert but not expectedVersion.

#### Why is NULL different from FALSE?
- **Answer:** For accessibility fields (`has_stairs`, `has_ramp`, `is_covered`), NULL means "not verified", while FALSE/TRUE are explicit claims. Ranking treats specific desired values as preferred and everything else (including NULL) as lower rank; it does not convert NULL to FALSE. Evidence: `backend/db/schema.sql:80-82`, `backend/src/utils/geo.js:29-37`, `frontend/src/lib/routeLogic.js:8-11`, `README.md:627`.
- **Caveat:** UI must clearly communicate "not verified"; otherwise users may over-trust unknown accessibility.

#### How is GPS accuracy measured?
- **Answer:** The system uses browser Geolocation `coords.accuracy` (meters, estimated horizontal accuracy) as reported by device/browser. It is captured/validated in `frontend/src/lib/geolocation.js`, filtered in `frontend/src/lib/geo.js`, and used for match/off-path/arrival thresholds in `frontend/src/lib/tracker.js` and `frontend/src/lib/gpsThresholds.js`.
- **Caveat:** This is not true measurement against surveyed ground truth; it is an estimate and can be wrong.

#### What happens when the network disconnects?
- **Answer:** Service worker serves cached shell/assets and previously viewed tiles; it does not cache `/api` or `/uploads` (`frontend/public/sw.js:69-129`). Public API helpers fall back to IndexedDB snapshot for locations/search/routes/nearest on network errors (`frontend/src/api.js:62-112`). Admin/auth/write actions remain online-dependent.
- **Caveat:** Offline data can be stale; no TTL enforcement was observed. GPS can still work if device/browser permits, but reroute candidates depend on available graph/snapshot.

### Additional viva questions

#### How are cookies secured?
- **Answer:** Auth cookie `campus_nav_token` is `httpOnly`, `secure` when `config.cookieSecure`, `sameSite='none'` when secure else `'lax'`, `path=/`, `maxAge=8h` (`backend/src/middleware/auth.js:8-15`). JWT is signed with `JWT_SECRET` (`auth.js:17-19`, `config.js:39`).
- **Caveat:** `SameSite=None` is needed for cross-site cookies but weakens CSRF defense if cross-site deployment is used; no CSRF token seen. README says production uses same-origin `/api` proxy, so cookie policy should be revisited for that deployment model.

#### How is role enforcement done server-side?
- **Answer:** `authenticate` verifies JWT, loads current user/role/status from DB on each request; `requireRole` checks role; `requirePasswordChanged` blocks admin actions until password changed. Routes mount `requireAdmin`/`requireSuperAdmin` (`backend/src/middleware/auth.js:30-61`, `backend/src/routes/admin.js`).
- **Caveat:** Authorization coverage depends on every privileged route using middleware; automated auth matrix tests should be maintained.

#### How are image uploads validated?
- **Answer:** Multer memory storage with 1 file and size limit (`backend/src/routes/admin.js:16,38-41`, `config.js:27`). `saveImage` sniffs magic bytes for JPEG/PNG/WEBP, rejects invalid/oversized files, generates random filename, writes with `wx`, and returns public URL (`backend/src/services/storage.js:14-22`, `backend/src/utils/image.js:2-8`).
- **Caveat:** No EXIF stripping, re-encoding, malware scan, or content moderation. Local disk storage is not durable in production.

#### How are SQL injection and rate limiting handled?
- **Answer:** SQL injection: queries use parameterized `pg` queries/placeholders extensively (`backend/src/services/*.js`, `routes/admin.js:115-127`). Dynamic WHERE clauses add parameterized conditions, not raw user values. Rate limiting: global `/api` 300/min, login 10/15min, forgot-password 5/hour, reset-password 10/hour, per IP via `express-rate-limit` (`backend/src/app.js:10-35`).
- **Caveat:** No distributed/shared rate-limit store; some endpoints (suggestions, snapshot) may need tighter limits. Parameterization is good but code review must continue for any new raw SQL.

#### How does the offline snapshot avoid stale data?
- **Answer:** It does not fully avoid staleness. `syncOffline` replaces cache atomically in one IndexedDB transaction and only updates changed versioned records / deletes removed ones (`frontend/src/lib/offline.js:27-45`). `syncedAt` is stored. Reads fall back to cache on network errors (`frontend/src/api.js`).
- **Caveat:** No TTL/expiry/invalidation; old snapshot can be used indefinitely offline. This is a known limitation/risk.

#### How is route reversal handled?
- **Answer:** For exact reverse match of a bidirectional active route, backend reverses in response only: swaps endpoints, reverses points and waypoints, renumbers sequence numbers, sets `reversed=true`; DB is not mutated (`backend/src/services/routes.js:42-55`, `backend/src/utils/geo.js:15-26`). Frontend offline logic mirrors this (`frontend/src/lib/routeLogic.js:2-21`).
- **Caveat:** README mentions recalculating waypoint end offsets; current waypoint schema/objects do not show end offsets. Documentation should match implementation.

#### How are GPS gaps handled?
- **Answer:** Recorder marks interruptions/gaps (`frontend/src/hooks/useGpsRecorder.js` grep shows gap state/sessionStorage). Saved routes are split by timestamp gaps > 15s (`frontend/src/lib/geo.js:123-142`, `GAP_AFTER_MS=15000`). Tracker excludes gap jumps from remaining distance and never treats pre-gap segment end as arrival (`frontend/src/lib/tracker.js:29-42,71,97-102`). Map/route facts show gaps (`frontend/src/components/MapView.jsx`, `RouteFacts.jsx`).
- **Caveat:** Backend publish does not enforce gap acknowledgement despite README claim; gap metadata is inferred from timestamps, not stored explicitly.

#### What is the accuracy of the seeded data?
- **Answer:** **Approximate, not field-surveyed.** Seed script explicitly says "Coordinates are approximate campus-area coordinates for SMVITM, Bantakal, Udupi... should be verified/refined with on-site GPS recording for production accuracy. Route geometries are interpolated pedestrian paths..." (`backend/scripts/seed-smvitm.js:5-13`). Routes are interpolated via `interpolatePath`/`concatPaths`.
- **Caveat:** Seeded data is suitable for demo/bootstrap only, not for authoritative real-world navigation.

---

## Bottom line

The codebase shows meaningful engineering effort: parameterized SQL, optimistic locking, transactional writes, role checks, tri-state accessibility metadata, GPS filtering, and gap-aware route handling. However, it is **not audit-clean**. The main exam risks are documentation drift (gap acknowledgement), production storage durability, stale offline data, server-side validation gaps for recorded points, CSRF/cookie deployment hardening, limited automated proof of end-to-end/mobile/security behavior, and approximate seeded geodata.

**DONE** — Static inspection report created at `docs/JUDGE_QA.md`. No code modified. Tests/builds/runtime checks were **NOT RUN**.

**NEXT (if requested):** Run frontend/backend tests and build in a controlled environment, then append an evidence addendum with actual pass/fail output.