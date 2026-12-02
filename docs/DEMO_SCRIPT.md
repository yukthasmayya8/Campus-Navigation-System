# SMVITM Campus Navigation System — Five-Minute Demo Script

> **This is a rehearsal script, not a test report.** It describes the intended demo path and the UI labels that exist in the repository. It does **not** claim that any step has passed on a real device or with real campus data. Record actual results in the verification log at the end.
>
> **Live demo URLs**
> - Public app: `https://campus-navigation-system-smvitm.netlify.app`
> - Admin sign-in: `https://campus-navigation-system-smvitm.netlify.app/admin/login`
> - Backend health: `https://campus-navigation-system-5bj3.onrender.com/api/health`
>
> **Demo credentials:** use placeholders supplied by the demo owner, for example `<DEMO_SUPERADMIN_EMAIL>` and `<DEMO_TEMP_PASSWORD>`. Never put real passwords in this file or in chat.

## Legend

| Tag | Meaning |
| --- | --- |
| `[PHYS]` | Requires a physical phone, real GPS, and/or real on-campus data. Must be verified on site before the demo can be described as live navigation. |
| `[NET]` | Requires HTTPS and working network access. |
| `[DATA]` | Requires specific seeded or rehearsal-created data. |
| `[REHEARSAL]` | Must be pre-staged before the clock starts. |

## Before the clock starts (T-30 minutes)

### 1. Demo roles

Use two people if possible:

- **Presenter:** drives the laptop/public screen and narrates.
- **Walker/operator:** carries the phone for live navigation and the admin recorder.
- **Co-pilot (optional):** switches browser tabs/profiles and has the admin session ready.

One person can do it, but the five-minute timing assumes at least one pre-opened tab and a phone already on the route.

### 2. Pre-flight checks

- [ ] Public production page loads over HTTPS.
- [ ] `GET /api/health` returns HTTP 200 with `{"status":"ok"}`. **Do not show this as a demo step unless it actually responds.**
- [ ] The public app has loaded once online and the footer shows `Offline data saved <timestamp>`. `[NET]`
- [ ] At least one building photo is available, or the presenter is prepared to explain the placeholder. `[DATA]`
- [ ] A route exists between the chosen start and destination. Verify by searching the pair in rehearsal. `[DATA]`
- [ ] If the demo must show **multiple route alternatives**, a second verified route has already been published between the same endpoints. The SMVITM seed data creates one route per seeded pair, not multiple alternatives for one pair. `[DATA][REHEARSAL]`
- [ ] The demo Super Admin account has `force_password_change = true`, or a fresh disposable account exists. Do not force-change the only production Super Admin during a public demo. `[REHEARSAL]`
- [ ] A route with at least two versions exists, for History/Compare/Restore. Create version 2 by editing route metadata in rehearsal. `[REHEARSAL]`
- [ ] The phone has location permission granted for the Netlify origin and is on the rehearsed walking segment. `[PHYS]`
- [ ] The phone screen is unlocked and the browser is in the foreground at the start of live navigation.
- [ ] The laptop browser profile for admin is signed out, so the forced-password-change screen can be shown.
- [ ] A second browser profile/tab is signed in as a Super Admin for the History/Restore/Audit segment, or one account is used for both segments after the forced change.
- [ ] The route-recording form is pre-filled with start, destination, and route name. Do **not** type long names live.
- [ ] A test route draft is prepared but not published. `[REHEARSAL]`
- [ ] Cleanup is planned: discard the test draft, restore the route state, and reset the demo account's forced-change flag after the demo.

### 3. Recommended demo pair

Use the seeded pair **Main Academic Block → Central Library** for the safest first run:

- Seed data includes `Main Block to Central Library Walkway`.
- It is marked bidirectional, so the reverse direction is also returned.
- Seed route geometry is interpolated and approximate. `[PHYS]` is still required before calling it a verified campus path.

If a second route between the same pair is needed, publish it only after recording it with real GPS and reviewing it. Do not duplicate seed geometry just to make the UI show more cards.

### 4. Open tabs before starting

| Tab | URL/state |
| --- | --- |
| Public demo | Production home page, already loaded once online |
| Admin login | `/admin/login`, signed out |
| Recorder | `/admin/record`, open after the forced-password-change segment, or prepared in a second profile |
| Admin dashboard | `/admin` after sign-in |
| Offline-ready public tab | Same public app, already synced; do not reload after going offline |

---

## 0:00–1:00 — Public discovery: search, voice, building details

**Goal:** show that a visitor can find a building with no login and that voice search is an input aid, not an automatic navigator.

### Exact actions

1. Open the public home page. Do not start on an admin screen.
2. Point at the map and the header: `SMVITM Navigate`, `Bantakal, Udupi`, `Online`, `Admin`.
3. In the landing search field labelled **“Where do you want to go?”**, type `Lib`.
4. Let the dropdown appear. Select **Central Library**.
5. Clear the search and demonstrate voice search:
   - Click the **🎤** button inside the search field.
   - Say: **“Central Library.”**
   - Expected states: `Listening… say a building or place name.` → `Heard “Central Library”. Choose a suggestion below.`
   - **Explicitly click the suggestion.** Voice never selects or navigates by itself.
6. Click **View photos & details** on the destination card.
7. In the **Location details** panel, point out:
   - Building name and description.
   - Building photo, or the 🏢 placeholder if no photo was uploaded.
   - Coordinates, e.g. `📍 13.25530, 74.78580`.
   - Version chip, e.g. `v1`.
   - **Navigate to Central Library** button.
   - The note: “Outdoor building-to-building directions only. Indoor navigation is not available.”
8. Close details with **✕** or continue to the next segment.

`[NET]` Voice search depends on the browser’s Web Speech implementation, HTTPS, microphone permission, and usually a network connection. `[PHYS]` Confirm on the actual demo phone/browser; desktop Chrome behaviour is not interchangeable with iOS Safari.

### What to say

> “This is the public campus map. No login is needed. Search finds active buildings by name, and voice search only fills the search box — the visitor still has to choose a result. Building details show the building’s description, reference coordinates, and version. This is outdoor, building-to-building guidance; there is no indoor room or floor navigation.”

### Fallback

- **Microphone blocked or unsupported:** type `Central Library` and say, “Voice is a convenience input; typing always works.” Do not claim voice succeeded.
- **No network:** stay on the cached page and show the offline banner. Search may work from IndexedDB; the detail endpoint is **not** cached, so do not promise details while offline.
- **No photo:** show the placeholder and explain that images are uploaded by admins and that the current Render local-storage limitation can remove images after a restart.

---

## 1:00–2:00 — Building details → route alternatives

**Goal:** show that routes come from published recordings, not from street routing or straight lines between buildings.

### Exact actions

1. From the details panel, click **Navigate to Central Library**. This sets the destination, not the start.
2. In **Starting building**, type `Main` and select **Main Academic Block**.
3. Confirm the two endpoints are different. If they are the same, the UI shows “Start and destination must be different.”
4. Click **Find routes**.
5. Expected result: one or more **verified route** cards. Each card can show:
   - `Reverse` chip for a reversed bidirectional route.
   - `📏 ≈ <distance>` and `🚶 <walk time>`.
   - `⚠ N GPS gap(s)` if the recording was split.
   - `Stairs`, `Step-free`, `Ramp`, `Covered`, or “not verified” chips in detailed views.
6. If more than one route is returned, point out **Recommended** and **Shortest distance** sorting. The map does not invent a third route.
7. Hover/point at the route line on the map. The line is the recorded polyline; gaps are intentionally broken.
8. Optional: use the top-left **Map / Satellite / Drone** buttons to switch basemaps. Satellite uses Esri World Imagery; Drone uses the bundled campus image with approximate bounds. `[DATA]`

`[DATA]` Requires published routes for the exact endpoints. `[PHYS]` Real route geometry and accessibility metadata must be field-verified; seed routes are interpolated approximations.

### What to say

> “The planner only returns routes that an administrator has recorded and published for these exact endpoints. If a route is marked bidirectional, the backend can return it in reverse without storing a duplicate line. If nothing is published, the app says so instead of drawing a path across roads or buildings. Accessibility fields that were never checked show as unverified, not as confirmed.”

### Fallback

- **Only one route card:** say, “One verified route is published for this pair. The sort controls appear when there is more than one.” Do not claim multiple alternatives.
- **No route card:** use the empty state: **“No verified walking route found between these places yet.”** Explain that this is the correct safety behaviour, then switch to a pre-verified pair from rehearsal. `[DATA]`
- **Route has GPS gaps:** show the warning: “This recorded route has a GPS gap. The line is intentionally broken there — follow the visible path on site.” Do not describe the gap as walkable distance.
- **Offline:** route alternatives can be served from the IndexedDB snapshot if that pair was cached. The UI may say “Showing verified routes saved on this device (offline).” `[NET]`

---

## 2:00–3:00 — Live navigation, off-path warning, arrival

**Goal:** show follow-the-recorded-polyline guidance and the confirmation-only recovery behaviour.

> **Physical verification required.** This segment is only a live-navigation demo if the phone has a real GPS fix on the rehearsed route. If GPS is unavailable, show the route preview and explicitly say live tracking is not being demonstrated.

### Exact actions

1. On the phone, select the verified route card.
2. Point out **Start**, **Total route**, accessibility chips, and any GPS-gap warning.
3. Tap **Start navigation**.
4. Grant location permission if prompted. Keep the browser in the foreground.
5. On the **Navigating** panel, point out:
   - **Remaining on route** and walk time.
   - **From path** distance.
   - **Route total** (fixed for the selected route).
   - **GPS accuracy** and **GPS quality** (`High`, `Moderate`, `Recovering`, `Low`).
   - **Device GPS** coordinates versus **Route fix** coordinates.
   - **Projected on route** coordinates.
   - The blue GPS marker can sit off the line while the projected marker stays on the recorded path.
6. Walk along the route for 15–25 seconds. Show the remaining distance decreasing and the next waypoint/destination label.
7. **Off-path demonstration:** step more than approximately 30 m from the recorded line and stay there for at least three accepted GPS fixes.
   - Expected warning: “You’re a little off the recorded path. Your route is unchanged — keep following or recalculate from here.”
   - If a published graph path exists, the app may also show: “A verified path from your current position is available. Switch only if you want to.” with **Switch to verified path (≈ …)**.
   - If no published path exists, the message must say no verified alternative exists.
   - The route is **never** switched automatically.
8. Optional: tap **Recalculate from here** or **Switch to verified path** only if the presenter explicitly wants to demo a confirmed switch. Confirm the destination stays unchanged.
9. **Arrival demonstration:** continue to the final recorded segment and enter the arrival allowance. Expected screen: **“You've arrived! 🎉”** with “Great walk — welcome to <destination>” and **Plan another route**.
10. Tap **Stop** if arrival is not reached before the time box expires.

`[PHYS]` Off-path requires three consecutive accepted fixes beyond `max(30 m, accuracy × 2)`. Arrival uses `15 m + min(accuracy, 5 m)` and also requires the fix to remain within that allowance of the route. A desktop simulator is not evidence of device GPS behaviour.

### What to say

> “This is follow-the-recorded-line guidance, not turn-by-turn road routing. The blue dot is the raw device fix; the projected marker is where the app thinks you are on the recorded path. If you leave the line, it waits for three sustained fixes before warning you. It will not silently switch routes. If a different published path is close enough, it offers it for confirmation. Arrival is checked against the end of the recorded route, with a small accuracy allowance.”

### Fallback

- **Permission denied:** show the message “Location permission denied. Allow location access in your browser settings.” Do not claim live tracking; show route details and explain thresholds.
- **GPS unavailable/timed out:** the route remains visible. Say, “GPS is not available in this room, so I will not claim live tracking. This is the recorded route preview; on site, the tracker reports remaining distance, off-path state, and arrival.”
- **Accuracy too poor:** show the low-accuracy message and explain that poor fixes are ignored. Do not wait indefinitely; move on.
- **Off-path not triggered:** point at **From path** and say, “The threshold has not been reached; the app deliberately requires sustained off-path fixes.” Do not fake the warning.
- **Arrival not triggered:** do not force it. Say, “Arrival requires entering the end-of-route allowance; we are outside it,” then show **Stop** and return to route details.
- **Screen locks/backgrounds:** explain that mobile browsers can pause GPS. The app keeps the recorded route and progress and does not auto-reroute.

---

## 3:00–4:00 — Offline mode and admin sign-in

### 3A. Offline mode (about 25 seconds)

1. Use the already-loaded public tab. Confirm the footer says `Offline data saved <timestamp>`.
2. In Chrome DevTools, set **Network → Offline**, or enable airplane mode on the phone after the page has loaded.
3. Expected UI:
   - Header pill changes to **Offline (saved data)**.
   - Offline bar: “You are offline. Using N saved route(s).”
   - Public search and cached route alternatives continue to work.
   - The app does **not** synthesize routes.
4. Search a cached building such as `Canteen` and show the cached result. Do not open **View photos & details** while offline; the location-detail endpoint is not part of the offline fallback.
5. Reconnect and confirm the online state returns. `[NET]`

`[DATA]` The cache only contains data downloaded while online. `[PHYS]` Verify offline search/routes on the actual demo phone or a browser profile that has loaded the production app successfully.

**Say:**

> “Only read-only public data is cached: active buildings and published routes, plus map tiles that were actually viewed. Admin writes, uploads, publishing, authentication, and location details still need the network. Offline mode cannot create a route or invent directions.”

**Fallback:** If there is no saved timestamp, do not claim offline support. Say, “This profile has not downloaded the cache yet,” and move on. If the service worker is not controlling the page, reload once online before the demo.

### 3B. Admin login and forced password change (about 35 seconds)

1. Open `/admin/login` in the signed-out admin profile.
2. Enter `<DEMO_SUPERADMIN_EMAIL>` and `<DEMO_TEMP_PASSWORD>`.
3. Click **Sign in →**.
4. Expected: because the account has `force_password_change = true`, the same card shows **Set a new password** with:
   - “Your temporary password must be changed before you can continue.”
   - New password field, at least 10 characters.
   - Requirement text: “At least 10 characters with uppercase, lowercase and a number.”
5. Enter a new password, e.g. `<DEMO_NEW_PASSWORD>`, and click **Set password & continue →**.
6. Expected: redirect to **Admin dashboard** with stat cards **Active locations**, **Published routes**, **Draft routes**, and tabs **📍 Locations**, **📌 Suggested places**, **🛤️ Routes**. As Super Admin, also **📋 Audit log** and **👤 Accounts**.

**Say:**

> “Administrator access uses an HTTP-only JWT cookie, not a token in local storage. New or reset accounts are forced to change their temporary password before any admin API is allowed. Passwords need at least ten characters with uppercase, lowercase, and a digit.”

**Fallback:** If the account is not forced, do not reset the only production Super Admin live. Either use a pre-created disposable account or say, “This account has already completed its forced change; the Accounts tab shows the **Must change password** state for new accounts.” If cookies/login fail, use the Netlify origin, not the Render API origin directly, and check `COOKIE_SECURE`/`SameSite` before proceeding.

---

## 4:00–5:00 — Route recording, version history/restore, audit log

> **Physical verification required.** Recording must use real GPS fixes. For a five-minute demo, record only a short 15–25 second segment near the start building and save it as a draft; do not publish unverified geometry just to fill the map.

### 4A. Route recording (about 24 seconds)

1. Click **Record** in the admin top bar, or open `/admin/record`.
2. Show the pre-filled setup:
   - **Start building**
   - **Destination building**
   - **Route name**
   - **Directionality** (`One way` or `Bidirectional`)
   - **Has stairs / Has ramp / Covered walkway** (`Not verified`, `Verified: yes`, `Verified: no`)
   - **Notes**
3. Tap **Start recording**.
4. Expected status area:
   - Status changes to **Recording** with “Receiving GPS fixes”.
   - Accuracy chip, point count, duration, and pending upload count.
   - Points upload in batches; unsaved geometry remains in session storage.
5. Walk 10–20 m. Show the point count increasing.
6. Tap **Finish & review**.
7. On **Preview & publish**, point out:
   - Real GPS point count, distance, segment count, duration.
   - Any GPS-gap warning and the acknowledgement checkbox.
   - **Save draft** and **Publish** buttons. Publish requires at least two points; gaps require acknowledgement.
8. Tap **Save draft**. Expected message: “Draft saved on the server. It stays hidden from the public until published.”
9. Return to **Routes**, find the draft, and discard it after the demo. Do not leave test geometry in production. `[DATA]`

**Say:**

> “Points come only from the browser’s location fixes. The recorder filters poor accuracy, rejects implausible jumps, splits on GPS gaps, and uploads batches with sequence numbers. Drafts are never public. Publishing is a separate admin decision, and a route with gaps requires explicit acknowledgement.”

**Fallback:** If GPS produces no points, show the pre-staged review screen and say, “Live recording requires a real GPS fix; this is a pre-staged draft for layout.” Do not call it a successful recording.

### 4B. Version history and restore (about 20 seconds)

1. Go to **Routes**. Find the route with at least two versions. Click **History**.
2. Expected modal:
   - **Version history**, route name.
   - **Version N**, timestamp, administrator name, change description.
   - **Current** tag on the newest version.
   - **Compare versions**: **From** / **To** selectors and **Compare**.
   - **Restore vN** buttons only for a Super Admin, and not for the current version.
3. Choose **From** version 1 and **To** version 2, click **Compare**. Show the changed fields.
4. Click **Restore v1** (or the saved version chosen in rehearsal). Confirm the browser prompt.
5. Expected: “Restored version 1 as version 3. Status: …” and the history list reloads. Restore creates a new version; it does not delete older history.

`[REHEARSAL]` This requires a route with at least two versions and a Super Admin session. `[DATA]` Location History uses the same panel and is also available from **Locations → History**.

**Say:**

> “Locations and routes keep append-only version history. Comparison shows field changes, and a Super Admin can restore an earlier snapshot. Restore creates a new version, so the audit trail is preserved.”

**Fallback:** If **Restore** is not visible, the signed-in user is not a Super Admin. Do not claim restore; switch accounts or show Compare only. If there is only one version, edit route metadata once in rehearsal to create a second version, or explain that history appears after a change.

### 4C. Audit log (about 16 seconds)

1. Open **📋 Audit log** (Super Admin only).
2. In the filter, choose **Routes** or **All types**. Optionally enter the route/location entity ID.
3. Click **Apply**.
4. Expected entries include the recent action, timestamp, entity type/ID, administrator ID, and expandable **Before / after details**.
5. Expand one entry and show that previous/new data is recorded.

**Say:**

> “Every administrative change is recorded with who changed what and when. The audit log is Super Admin only, and the before/after payload is available for investigation.”

**Fallback:** If the log is empty, the demo actions may not have produced an entry yet; use a pre-existing entry from rehearsal. Do not fabricate an audit record.

### Close (last 5–10 seconds)

> “That is the full loop: public discovery, verified route alternatives, live follow-the-route guidance, offline reads, and an audited admin workflow for recording and restoring campus data.”

---

## If the demo is running late

Protect the claims, not the checklist. Cut in this order:

1. Drop map-layer switching.
2. Drop the second route alternative and show one verified route honestly.
3. Drop **Recalculate from here**; keep the off-path warning and “no automatic switch” explanation.
4. Drop live arrival if the threshold is not reached; show route preview and explain.
5. In admin, keep login + forced change + recording **or** history + audit. Do not rush a restore you cannot explain.
6. Never claim a step passed if it was skipped or simulated.

## Global failure fallback matrix

| Failure | Immediate fallback | Do not do |
| --- | --- | --- |
| GPS denied/unavailable | Choose the start building manually. Show route preview, route facts, and explain the tracker thresholds. Mark live navigation as not demonstrated. | Do not claim the blue dot is live GPS. |
| GPS accuracy too poor | Keep the last valid route state; explain that poor fixes are ignored. Move to offline/admin. | Do not wait silently; do not force arrival. |
| Network down before public demo | Use the pre-cached public tab and offline mode. | Do not switch to a different dataset without saying so. |
| Network down before admin demo | Admin writes require network. Mark the admin segment **BLOCKED** and show the signed-out login screen or a rehearsed screenshot clearly labelled as pre-recorded. | Do not pretend a write succeeded. |
| Voice unsupported/mic blocked | Type the building name. Explain that voice needs HTTPS, permission, and browser support. | Do not say “voice search works” after typing. |
| No route for chosen pair | Show the empty state and switch to the pre-verified pair. | Do not draw a line or imply a route exists. |
| Only one route alternative | Show one card and explain when the sort controls appear. | Do not duplicate seed geometry to create fake alternatives. |
| Off-path warning not triggered | Point to **From path** and explain the `max(30 m, accuracy × 2)` / 3-fix rule. | Do not fabricate the warning. |
| Arrival not triggered | Explain the `15 m + min(accuracy, 5 m)` allowance and stop navigation. | Do not tap **Plan another route** as if arrival happened. |
| Admin login/cookie failure | Use the Netlify origin (same-origin `/api` proxy), not the Render API origin. Check browser cookies and `COOKIE_SECURE=true`. If still failing, skip writes. | Do not expose tokens or credentials in logs. |
| Forced-change account already changed | Use a disposable account created before the demo, or show **Accounts → Must change password**. | Do not reset the only Super Admin during the demo. |
| Restore button missing | Confirm the account is Super Admin. Show Compare/history only if not. | Do not claim a restore. |
| Offline cache missing | Reload once online, wait for `Offline data saved`, then retry. If still missing, skip offline claims. | Do not manufacture cached data. |
| Image missing/404 | Explain the Render local-storage limitation and show the placeholder. | Do not imply durable image storage exists. |

## Physical verification register

Fill this in during an on-site rehearsal. Blank means **not verified**.

| Item | Where | Verified by/date | Result/notes |
| --- | --- | --- | --- |
| Building coordinates match the actual campus | Public map and admin location editor |  |  |
| Main Academic Block → Central Library route geometry matches a walkable path | Public route preview |  |  |
| GPS accuracy reaches the required threshold on the demo phone | Live navigation |  |  |
| Off-path warning appears after sustained >30 m deviation | Live navigation |  |  |
| Arrival screen appears inside the allowance | Live navigation |  |  |
| Voice search works on the demo phone/browser | Public search |  |  |
| Offline cache survives a real disconnect | Public app |  |  |
| Admin recorder captures real points and uploads batches | `/admin/record` |  |  |
| Forced password change completes | `/admin/login` |  |  |
| Route History/Compare/Restore works | Admin → Routes → History |  |  |
| Audit log shows the demo actions | Admin → Audit log |  |  |

## Demo evidence log

| Run | Date | Environment | Steps passed | Steps skipped/blocked | Notes |
| --- | --- | --- | --- | --- | --- |
| Rehearsal 1 |  |  |  |  |  |
| Live demo |  |  |  |  |  |

---

## Status

- **DONE:** Five-minute demo script created from the current UI labels and documented behavior; covers public search/voice, building details, route alternatives, live navigation/off-path/arrival, offline mode, admin login/forced password change, route recording, version history/restore, and audit.
- **BLOCKED:** Live GPS, real campus route geometry, voice search, and the forced-change account are not verified here. Physical on-site verification and demo-data staging are still required. Multiple route alternatives do not exist in the seed data for a single pair without an additional recorded/published route.
- **NEXT:** Rehearse on site with the actual phone/browser profile, fill the physical verification register, publish a second real route if alternatives must be shown, and mark any failed segment before presenting it as live.
