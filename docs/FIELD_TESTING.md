# Phase H — Real On-Campus Field Testing Checklist

**Project:** SMVITM Campus Navigation System  
**Document date:** 2026-12-02  
**Test location:** Shri Madhwa Vadiraja Institute of Technology and Management (SMVITM), Bantakal, Karnataka  
**Status of results: NOT RUN**

> **Integrity statement**
>
> No physical on-campus test has been performed for this document. Every result in this file is `NOT RUN`. No positional error, route-following error, time-to-first-fix, page-load time, device result, usability finding, or accessibility finding is claimed. Do not copy the example rows in this document or in `docs/SURVEY_TEMPLATE.csv` as results. They are templates only and contain no measured coordinates or times.
>
> Results may be entered only by a tester who performed the step on the stated device, at the stated place, at the stated time. A row may be marked `REAL` only after that. Never backfill, estimate, or reconstruct a result from memory.

## 1. Purpose and scope

This checklist verifies the public navigation experience on the real SMVITM campus, on real mobile devices and real networks. It covers:

- static GPS positional error against independently surveyed control points;
- route-following (cross-track) error on published routes;
- deliberate off-path crossings and alert latency;
- arrival detection;
- time-to-first-fix (TTFF);
- 4G page load and Lighthouse/Chrome performance;
- offline behavior after a successful sync;
- Android Chrome and iPhone Safari parity;
- one-hand usability;
- contrast, screen-reader, focus, zoom, and touch-target accessibility;
- wake lock, backgrounding, poor-signal, and recovery behavior.

It does **not** cover indoor navigation, entrance-level routing, or claims that the app can guide a user to a specific door or room. The building coordinate is a reference point, not a surveyed entrance.

## 2. Safety, consent, and privacy

1. Walk on pedestrian areas only. Do not enter roads, construction zones, or restricted areas. Do not test alone after dark.
2. Use a two-person team where possible: one walker and one recorder. The recorder should not walk while entering data.
3. Do not photograph or record bystanders. If a photo or video is needed as evidence, frame only the phone screen, path, or control point.
4. Do not collect names, phone numbers, or device identifiers beyond the minimum device label needed for the test (for example, `DEV-A`). Device serial numbers are not needed.
5. Stop immediately if weather, visibility, or campus operations make walking unsafe. Record `NOT RUN — safety stop`, not a pass.
6. Carry water, a power bank, and a charged phone. Battery drain is part of the test; a dead phone invalidates the run.

## 3. Preconditions and build freeze

Complete these before the first test:

| Item | Requirement | Record |
| --- | --- | --- |
| Build under test | Commit hash and deploy URL or local preview URL are frozen for the whole test window. | `[ ]` |
| Backend | Correct environment, migrations applied, SMVITM seed or production data present. | `[ ]` |
| Data state | Note the number of active locations and published routes. Do not edit data during a test run. | `[ ]` |
| Devices | All devices charged to at least 80%, location enabled, browser updated, screen lock timeout known. | `[ ]` |
| Accounts | A test admin account for diagnostics; do not use a personal Super Admin account. | `[ ]` |
| Network | A 4G test SIM or a phone hotspot with a known plan; Wi-Fi SSID and band recorded. | `[ ]` |
| Consent | Campus security/estate office informed if required by institute policy. | `[ ]` |
| Safety | Test window has daylight and acceptable weather. | `[ ]` |
| Survey | Control points established and documented (Section 5). | `[ ]` |
| Forms | `docs/SURVEY_TEMPLATE.csv` copied to a dated result file; `record_status` defaults to `TEMPLATE_ONLY` until data is entered. | `[ ]` |

## 4. Device and browser matrix

Record the **actual** device used. The examples are targets, not claims.

| Device ID | Class | Target example | OS | Browser | Required? |
| --- | --- | --- | --- | --- | --- |
| `DEV-A` | Android mid-range | 4–6 GB RAM, released within the last 3–4 years | Android 12 or newer | Chrome stable | Yes |
| `DEV-B` | iPhone | iPhone 12 or newer, or the oldest supported iPhone available to the team | iOS 16 or newer | Safari | Yes |
| `DEV-C` | Low-end Android (recommended) | 3 GB RAM or older mid-range device | Android 11+ | Chrome stable | Recommended |
| `DEV-D` | Desktop control (optional) | Laptop with Chrome DevTools | Windows/macOS/Linux | Chrome stable | Optional |

Record for each device: model, OS version, browser version, screen size in CSS pixels, location permission state, battery saver state, and whether a case or holder affects GPS. A device with a thick case or a magnetic mount may behave differently; note it.

## 5. Surveyed control points

Positional error cannot be measured against the app’s own map pin or against a building’s stored reference coordinate. It must be measured against an independent, documented control point.

### 5.1 Control-point requirements

- Establish **at least 8** control points: building entrances, major path junctions, and open-sky points along the published routes used for testing.
- Each point must have a unique ID (`CP-01` … `CP-08`), a description, a WGS84 latitude/longitude, the survey method, the estimated coordinate accuracy, the survey date, and the surveyor.
- Acceptable sources, in order of preference:
  1. RTK GNSS or a total-station survey tied to a known campus benchmark.
  2. A campus estate/engineering survey with documented coordinates and datum.
  3. A high-quality differential GNSS service with a stated accuracy.
- A single phone fix is **not** an authoritative control point. If no authoritative source is available, label the point `REFERENCE ONLY` and do not use it to claim a positional-accuracy PASS. The test may still be recorded as a relative consistency check, but the result must say so.
- Mark the point physically (chalk, tape, or a temporary marker) and photograph the marker without people in frame. Remove markers after the test.
- Record the datum and projection. The app and the survey must both be WGS84 (EPSG:4326) or explicitly converted.

### 5.2 Control-point log

| Control point | Description | Latitude | Longitude | Source/method | Stated accuracy (m) | Surveyed on | Surveyor | Usable for PASS? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `CP-01` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` |
| `CP-02` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` |
| `CP-03` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` |
| `CP-04` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` |
| `CP-05` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` |
| `CP-06` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` |
| `CP-07` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` |
| `CP-08` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` | `TBD` |

Do not write coordinates in this table until they are surveyed. `TBD` is intentional.

## 6. Test cases and procedures

Run the cases in the order below unless the run sheet says otherwise. Record the start and end time of every case. If a case is skipped, write why and mark it `NOT RUN`.

### FT-01 — Cold-start time-to-first-fix (TTFF)

**Goal:** measure how long a user waits before the app accepts a usable GPS fix.

Procedure:

1. Force-stop the browser or close the tab. Disable and re-enable location if the platform requires it to clear a cached fix.
2. Stand at an open-sky control point (`CP-01`).
3. Start a stopwatch when you tap **Use my current location** (or the equivalent capture action).
4. Stop the stopwatch when the app displays an accepted fix with coordinates and accuracy, not merely a “locating” spinner.
5. Record the elapsed seconds, the reported accuracy, and whether the app displayed a stale/permission/weak-signal message.
6. Repeat three times per device with at least two minutes between trials. Report all three trials and the median.

**Do not** count a cached last-known position as a first fix. If the app shows a cached position, note it and continue until a fresh fix is accepted.

### FT-02 — Static positional error at surveyed control points

**Goal:** compare the device’s reported position with an independent control point.

Procedure:

1. Stand still at `CP-01`, holding the phone at normal reading height, with a clear sky view.
2. Open the app’s GPS readout or diagnostics. Record a fix once per second for **60 seconds** (or use the app’s survey mode if it reports individual samples).
3. Record at least 30 accepted fixes with latitude, longitude, reported accuracy, and timestamp.
4. Repeat at each control point (`CP-01` … `CP-08`), on each required device.
5. Compute the horizontal error for every accepted fix:

```text
error_i = haversine(lat_fix_i, lon_fix_i, lat_control, lon_control)
```

6. Report the median, 95th percentile, maximum, and sample count per control point and per device.

Do not exclude high-error fixes silently. Record rejected fixes separately with the rejection reason. A test that only reports accepted fixes must say so.

### FT-03 — Route-following (cross-track) error

**Goal:** measure how far the reported position sits from the surveyed route centerline while walking a published route.

Procedure:

1. Select a published route with a clear, walkable centerline. Record the route ID, source, destination, and route name.
2. Mark or survey at least five stations along the route, approximately every 20 m, including a straight segment, a corner, and a narrow section.
3. Walk the route at normal pace, following the centerline. At each station, stop, let the position settle for 5 seconds, and record the reported latitude/longitude, accuracy, and the station ID.
4. Compute cross-track error as the shortest distance from the reported fix to the **surveyed centerline** (point-to-polyline distance), not to the app’s displayed pin.
5. Repeat the walk twice per route per device, in the same direction, unless the route is one-way.
6. Report the median and 95th percentile cross-track error. Note any segment where the app’s projection visibly departs from the walked line.

### FT-04 — Deliberate off-path crossing and alert latency

**Goal:** verify that sustained off-path movement is detected and that the app does not switch routes automatically.

Procedure:

1. Start navigation on a published route and walk to a safe, open point beside the route.
2. Step **15 m** perpendicular to the route. Hold for 10 seconds. Record whether an alert appears. This is below the documented 30 m minimum threshold and should not trigger a sustained off-path decision.
3. Return to the route and continue to a second safe point.
4. Step **30–35 m** perpendicular to the route. Hold still. Record:
   - the distance from the route at the first alert;
   - the time from crossing 30 m to the first visible alert;
   - the number of fixes/seconds the alert took;
   - whether the app offered an alternative, showed “no verified alternative”, or stayed silent.
5. Do **not** accept an automatic route switch. Confirm that any switch requires an explicit user action and keeps the destination unchanged.
6. Repeat at three distinct locations, including one with a published alternative and one without.

Record the actual route geometry and the crossing point so the distance can be recomputed later.

### FT-05 — Arrival detection

**Goal:** check that arrival is declared at the end of the recorded route and not early.

Procedure:

1. Start navigation on a published route. Approach the destination normally.
2. Stop at 30 m, 20 m, 10 m, and 5 m before the recorded endpoint. At each point, hold for 10 seconds and record whether “arrived” is shown.
3. Record the reported accuracy at each point.
4. Continue past the endpoint by 20 m and confirm whether arrival remains shown or is cleared.
5. Repeat on at least two routes and two devices.

A false arrival more than 30 m before the endpoint is a failure even if the reported accuracy is poor. A late arrival after passing the endpoint is a failure if the app fails to confirm within 30 m.

### FT-06 — Published route alternatives and metadata

**Goal:** confirm that route alternatives are real published recordings and that the UI does not invent a path.

Procedure:

1. For each source/destination pair with multiple published routes, open the alternatives list.
2. Record the number of alternatives, route names, distance, directionality, and accessibility chips.
3. Compare against the admin route list for the same pair. Do not use a pair with no published route to “see what happens” unless you are explicitly testing the empty state.
4. Start each alternative once and confirm the map geometry matches the published route.
5. For a pair with no published route, confirm the app says no verified route is available and does not draw a straight line or road-based path.
6. For a one-way route, confirm it is not offered in the reverse direction. For a bidirectional route, confirm the reverse presentation.

### FT-07 — 4G page load and Lighthouse/Chrome performance

**Goal:** measure a realistic first load on a mobile network.

Procedure:

1. Use the deployed HTTPS URL (or the frozen preview URL) on a real phone with mobile data. Record the carrier, radio type (4G/5G), and signal bars.
2. For a cold load, clear site data and unregister the service worker, then reload. For a repeat load, keep the service worker and cache.
3. In Chrome DevTools on the desktop control device, use Lighthouse mobile with the default throttling preset. Run **three** audits and keep the median.
4. Also run Chrome DevTools Performance with **Slow 4G** network throttling and **4× CPU slowdown**. Record:
   - LCP (largest contentful paint);
   - TBT (total blocking time);
   - CLS (cumulative layout shift);
   - Lighthouse performance, accessibility, best-practices, and PWA scores;
   - total transferred bytes and JS bundle size.
5. On the phone, record time to first meaningful map render, time until the building list is usable, and time until search responds.
6. Repeat once on a warm cache and label it as warm, not cold.

Lighthouse on `localhost` is not a 4G field result. Record the URL and throttling settings with every run.

### FT-08 — Offline read behavior

**Goal:** confirm cached data works and no route is fabricated offline.

Procedure:

1. Online, open the app, allow the offline snapshot to sync, and confirm the “Offline data saved” timestamp.
2. Enable airplane mode (or block network in DevTools).
3. Cold-reload the app. Record whether the shell loads, the offline banner appears, and the cache timestamp is shown.
4. Search for a cached building. Open its details.
5. Request a route for a cached pair. Confirm the saved route is shown or a clear “no saved route” message appears. Confirm no invented path is drawn.
6. Start live GPS guidance offline on a cached route. Confirm GPS still tracks and the app does not claim to reroute.
7. Re-enable network. Confirm the online state and a successful refresh.
8. Repeat on both required devices.

### FT-09 — Android Chrome and iPhone Safari parity

**Goal:** find browser-specific breakage.

Procedure:

1. Run FT-01, FT-02, FT-03, FT-08, FT-10, and FT-11 on `DEV-A` (Android Chrome) and `DEV-B` (iPhone Safari).
2. Record any difference in permission prompts, GPS acquisition, wake lock, background suspension, voice search support, map gestures, and layout.
3. For voice search, record whether the browser supports it. Unsupported is a documented limitation, not necessarily a product failure, but it must be reported.
4. For Safari, record whether the home-screen/PWA mode changes behavior.

### FT-10 — One-hand usability

**Goal:** confirm primary actions are reachable and usable with one hand.

Procedure:

1. Hold the phone in one hand, thumb only. Do not use the other hand or a table.
2. Perform each primary action:
   - focus the search field and type a building name;
   - choose a start and a destination;
   - open route alternatives;
   - start navigation;
   - stop navigation;
   - recenter/follow the map;
   - switch map layer.
3. Record `PASS` only if every action can be completed without changing grip. Record the screen size and whether the action required a scroll or a two-hand reach.
4. Repeat with the other hand if the team wants bilateral coverage.
5. Note any control that is obscured by the browser toolbar, the keyboard, or the safe-area inset.

### FT-11 — Wake lock and backgrounding

**Goal:** verify the screen stays awake during navigation and recovers after backgrounding.

Procedure:

1. Start navigation and leave the phone untouched for 10 minutes. Confirm the screen does not sleep. Record the device setting and any battery-saver interference.
2. Stop navigation. Confirm the wake lock is released and the screen can sleep normally.
3. Start navigation again, lock the screen for 2 minutes, then unlock and return to the browser.
4. Record whether the route, progress, and selected endpoints are preserved; whether a GPS-pause notice appears; and whether guidance resumes without switching routes.
5. Put the browser in the background for 2 minutes (switch apps) and repeat.

### FT-12 — Poor signal, permission denial, and recovery

**Goal:** verify honest failure and safe recovery.

Procedure:

1. Deny location permission. Confirm the app explains the problem and still allows manual building selection.
2. Cover the phone or move under a dense structure to degrade accuracy. Confirm fixes worse than the documented threshold are rejected and a clear message is shown.
3. Confirm no arrival is declared while the fix is poor and no route is switched automatically.
4. Restore a clear sky view and confirm the app recovers only after several good fixes.
5. Record the messages shown, the time to recover, and whether the last valid progress was corrupted.

### FT-13 — Accessibility, contrast, focus, and zoom

**Goal:** verify the public UI is usable with assistive technology and low vision.

Procedure:

1. Run axe DevTools or Lighthouse accessibility on the main public page and the navigation panel. Record violations and affected elements.
2. Check text contrast against WCAG 2.1 AA: 4.5:1 for normal text and 3:1 for large text. Record the tool and the sampled colors.
3. Use keyboard only on the desktop control device: reach search, suggestions, start/destination selects, route actions, and the stop button. Confirm visible focus and no keyboard trap.
4. Turn on TalkBack (Android) and VoiceOver (iOS). Confirm the search field, suggestion list, route cards, map alternative text, and stop button have meaningful labels.
5. Set text size or browser zoom to 200%. Confirm no critical control is clipped or overlapped.
6. Check touch targets on the phone. Record any primary control smaller than 44 × 44 CSS pixels.
7. Confirm color is not the only way status is conveyed (for example, off-path and arrival states also have text).

### FT-14 — Route problem observation (manual)

**Goal:** capture field defects even though the product has no in-app reporting feature.

Procedure:

1. During every walk, note blocked paths, missing segments, wrong accessibility metadata, misleading building pins, or unsafe crossings.
2. Record the location, a description, a photo of the path only (no people), and the route ID.
3. File the observation in the test notes. This is a **manual observation**, not an in-app report feature. The gap report records route problem reporting as missing.

## 7. Metrics and formulas

Use the same formulas for every tester. Keep raw rows; do not only report aggregates.

| Metric | Definition | Unit |
| --- | --- | --- |
| Positional error | Haversine distance between an accepted fix and the surveyed control point. | metres |
| Median error | 50th percentile of all accepted fix errors at a control point. | metres |
| p95 error | 95th percentile of accepted fix errors; use a documented percentile method. | metres |
| Cross-track error | Shortest distance from the reported fix to the surveyed route centerline. | metres |
| TTFF | Seconds from the capture action to the first accepted fresh fix. | seconds |
| Off-path alert distance | Route distance at the first visible off-path alert. | metres |
| Off-path alert latency | Seconds from crossing the documented threshold to the first visible alert. | seconds |
| Arrival error | Distance from the recorded endpoint when “arrived” first appears. Negative means before the end. | metres |
| LCP | Largest contentful paint from Lighthouse or Performance panel. | seconds |
| TBT | Total blocking time. | milliseconds |
| CLS | Cumulative layout shift. | unitless |
| Lighthouse performance | Mobile Lighthouse performance score. | 0–100 |

Store raw fixes and timestamps so a reviewer can recompute every aggregate. A report without raw data is not auditable.

## 8. Proposed acceptance criteria

These thresholds are **proposed for team approval before test day**. They are not measured results. Do not change them after seeing data; if the team changes a threshold, record the change and the reason in the run sheet.

| Test | Proposed PASS criterion | Notes |
| --- | --- | --- |
| FT-01 TTFF | Median ≤ 30 s and p95 ≤ 60 s on open sky | Three cold trials per device. Cached fixes do not count. |
| FT-02 Static error | Median ≤ 10 m, p95 ≤ 20 m, max ≤ 30 m at open-sky control points | Only valid against authoritative control points. Report per point and per device. |
| FT-03 Cross-track | Median ≤ 8 m and p95 ≤ 15 m on open segments | Narrow/canopy segments reported separately, not averaged away. |
| FT-04 Off-path | No sustained alert below 30 m; first alert at 30–35 m within 15 s; no automatic switch | Three consecutive accepted fixes are expected by design. |
| FT-05 Arrival | No “arrived” more than 30 m before the endpoint; confirmation within 30 m of the endpoint | Poor-accuracy cases recorded separately. |
| FT-06 Alternatives | 100% of shown routes exist as published eligible routes; reverse shown only for bidirectional; no invented path for an empty pair | Functional correctness, not a GPS measurement. |
| FT-07 4G load | Cold LCP ≤ 4.0 s, Lighthouse mobile performance ≥ 70, CLS < 0.1, TBT ≤ 300 ms | Median of three runs on the deployed URL with documented throttling. |
| FT-08 Offline | Shell loads offline within 5 s; cached search/details/routes work; no fabricated route | Cold reload in airplane mode after a confirmed sync. |
| FT-09 Parity | All required flows complete on Android Chrome and iPhone Safari, except documented browser limitations | Voice search may be unsupported on Safari; record it, do not hide it. |
| FT-10 One-hand | All primary actions reachable without changing grip on the target device | Record screen size and any scroll/reach exception. |
| FT-11 Wake lock | Screen stays awake for 10 minutes of navigation; lock releases on stop; state recovers after 2-minute background | Note battery saver and OS policy. |
| FT-12 Poor signal | Clear message, no false arrival, no automatic reroute, recovery only after sustained good fixes | Safety-critical behavior. |
| FT-13 Accessibility | No critical axe violations; WCAG AA contrast; meaningful labels; visible focus; 200% zoom usable; primary targets ≥ 44 × 44 CSS px | Manual assistive-technology checks are required even if automated tools pass. |

A result is `PASS` only when **all** criteria in its row are met. If one criterion fails, the row is `FAIL` even if other measurements are good. If a prerequisite is missing (no authoritative control point, no deployed URL, no device), the row is `NOT RUN`, not `PASS` or `FAIL`.

## 9. Result-recording rules

1. Every row must include the test ID, date, start/end time, site, device ID, actual model, OS, browser, network, build/commit, and tester initials.
2. Enter raw measurements, not just a summary. Attach or link the raw CSV and any screen recording.
3. For a `FAIL`, include the observed value, the criterion, the expected value, and a reproducible step. Attach a screenshot or log.
4. For `NOT RUN`, include the blocking reason (no control point, no device, weather, safety, feature absent).
5. Do not delete an inconvenient trial. Mark it as an outlier with the reason and keep it in the raw data.
6. Do not use a desktop simulated location for FT-01 through FT-06 unless the row is explicitly labelled `SIMULATED` and excluded from physical PASS claims.
7. Get a second person to spot-check at least 10% of rows against the raw data.

## 10. PASS / FAIL / NOT RUN results template

All rows are currently `NOT RUN`. Replace the result only after execution and review. The device column is an example assignment; record the actual device.

| ID | Test | Device | Proposed criterion (summary) | Result | Evidence / notes |
| --- | --- | --- | --- | --- | --- |
| FT-01 | Cold-start TTFF | `DEV-A` | Median ≤ 30 s, p95 ≤ 60 s | **NOT RUN** | No physical trial performed. |
| FT-02 | Static positional error | `DEV-A` | Median ≤ 10 m, p95 ≤ 20 m, max ≤ 30 m | **NOT RUN** | Requires surveyed control points. |
| FT-03 | Route-following cross-track | `DEV-A` | Median ≤ 8 m, p95 ≤ 15 m | **NOT RUN** | Requires surveyed route stations. |
| FT-04 | Off-path alert and latency | `DEV-A` | Alert at 30–35 m within 15 s; no auto-switch | **NOT RUN** | Requires safe off-path locations. |
| FT-05 | Arrival detection | `DEV-A` | No early arrival > 30 m; confirm within 30 m | **NOT RUN** | No physical trial performed. |
| FT-06 | Route alternatives | `DEV-A` | All shown routes published/eligible; no invented path | **NOT RUN** | Requires admin route cross-check. |
| FT-07 | 4G page load / Lighthouse | `DEV-A` + desktop | LCP ≤ 4.0 s; performance ≥ 70; CLS < 0.1 | **NOT RUN** | Requires deployed URL and throttled audit. |
| FT-08 | Offline read behavior | `DEV-A` | Offline shell ≤ 5 s; cached reads work; no fabricated route | **NOT RUN** | Requires a confirmed cache sync first. |
| FT-09 | Android/iOS parity | `DEV-A` + `DEV-B` | Required flows complete; limitations documented | **NOT RUN** | No iPhone/Android trial performed. |
| FT-10 | One-hand usability | `DEV-A` | All primary actions reachable without grip change | **NOT RUN** | No usability session performed. |
| FT-11 | Wake lock / background | `DEV-A` | 10 min awake; release on stop; recover after 2 min | **NOT RUN** | No physical trial performed. |
| FT-12 | Poor signal / permission | `DEV-A` | Honest message; no false arrival; no auto-reroute | **NOT RUN** | No physical trial performed. |
| FT-13 | Accessibility / contrast | `DEV-A` + `DEV-B` | AA contrast; labels; focus; 200% zoom; 44 px targets | **NOT RUN** | No assistive-technology audit performed. |
| FT-14 | Field defect observation | All | Defects recorded with location and route ID | **NOT RUN** | No campus walk performed. |

## 11. CSV schema and template rows

Use `docs/SURVEY_TEMPLATE.csv` as the working file. One row per measurement or observation, not one row per test case. The header is:

```text
record_status,test_id,test_date,start_time,end_time,site,device_id,device_model,os_version,browser,network,build_ref,test_case,control_point_id,station_id,expected_lat,expected_lng,observed_lat,observed_lng,reported_accuracy_m,positional_error_m,ttff_s,off_path_distance_m,off_path_alert_latency_s,cross_track_error_m,arrival_distance_m,lcp_s,tbt_ms,cls,lighthouse_perf,offline_ok,one_hand_ok,accessibility_ok,result,evidence_file,notes,tester
```

Rules:

- `record_status` is `TEMPLATE_ONLY` until a real measurement is entered, then `REAL`.
- `expected_lat`/`expected_lng` are the surveyed control point or station coordinates. Use `TBD` until surveyed. Never invent coordinates.
- `observed_lat`/`observed_lng` are the app-reported coordinates. Leave blank or `TBD` in template rows.
- Use `NOT_RUN` in `result` for unexecuted rows. Allowed results: `PASS`, `FAIL`, `NOT_RUN`, `BLOCKED`.
- Use ISO dates (`YYYY-MM-DD`) and 24-hour times (`HH:MM:SS`).
- Do not include personal data in `notes` or `evidence_file`.
- Keep failed trials. Do not overwrite them.

**Template rows — TEMPLATE ONLY, no data:**

```csv
record_status,test_id,test_date,start_time,end_time,site,device_id,device_model,os_version,browser,network,build_ref,test_case,control_point_id,station_id,expected_lat,expected_lng,observed_lat,observed_lng,reported_accuracy_m,positional_error_m,ttff_s,off_path_distance_m,off_path_alert_latency_s,cross_track_error_m,arrival_distance_m,lcp_s,tbt_ms,cls,lighthouse_perf,offline_ok,one_hand_ok,accessibility_ok,result,evidence_file,notes,tester
TEMPLATE_ONLY,FT-02,YYYY-MM-DD,HH:MM:SS,HH:MM:SS,SMVITM,DEV-A,Android mid-range,Android 13,Chrome,4G,TBD,static positional error,CP-01,,TBD,TBD,TBD,TBD,TBD,TBD,,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,NOT_RUN,,TEMPLATE ONLY — not measured,TBD
TEMPLATE_ONLY,FT-03,YYYY-MM-DD,HH:MM:SS,HH:MM:SS,SMVITM,DEV-A,Android mid-range,Android 13,Chrome,4G,TBD,route cross-track,CP-03,ST-02,TBD,TBD,TBD,TBD,TBD,TBD,,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,NOT_RUN,,TEMPLATE ONLY — not measured,TBD
TEMPLATE_ONLY,FT-07,YYYY-MM-DD,HH:MM:SS,HH:MM:SS,SMVITM,DEV-B,iPhone,Safari,iOS 17,4G,TBD,4G cold page load,,,,TBD,TBD,TBD,,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,TBD,NOT_RUN,,TEMPLATE ONLY — not measured,TBD
```

The example rows deliberately contain `TBD` and `NOT_RUN`. They are not results and must not be cited as evidence.

## 12. Run sheet and sign-off

| Field | Entry |
| --- | --- |
| Test window (date/time) | `TBD` |
| Build/commit under test | `TBD` |
| Deployed or preview URL | `TBD` |
| Weather and ground conditions | `TBD` |
| Active locations / published routes | `TBD` |
| Devices used | `TBD` |
| Control-point source and accuracy | `TBD` |
| Tester(s) and initials | `TBD` |
| Recorder / spot-checker | `TBD` |
| Incidents or safety stops | `TBD` |
| Overall result | **NOT RUN** |

**Sign-off:** No physical result is claimed until this sheet is complete, the raw CSV is attached, and a second reviewer checks at least 10% of the rows. Until then, the correct summary is:

> **Field testing status: NOT RUN. No accuracy, latency, usability, accessibility, or performance result is claimed.**
