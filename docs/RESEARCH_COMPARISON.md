# Research Comparison — Pedestrian Campus Navigation

**Project:** SMVITM Campus Navigation System
**Document date:** 2026-12-02
**Status:** Written for the Phase B deliverable. Literature cited below was opened and read during this session; only sources that were actually consulted are listed.

## 1. Method and scope

This comparison reviews (a) commercial and open-source pedestrian navigation approaches, (b) routing engines, (c) mapping platforms, (d) rendering libraries, and (e) peer-reviewed work on GPS accuracy and pedestrian routing. It maps these findings onto the SMVITM system's design and marks every claim that is a general finding versus a project-specific conclusion.

## 2. What the literature and commercial landscape say

### 2.1 Existing pedestrian navigation solutions

| Source | What it does | Limitation relevant to SMVITM |
| --- | --- | --- |
| Google Maps / Apple Maps pedestrian mode (general knowledge; consulted via public documentation only) | Uses road networks with pedestrian attributes; treats sidewalks implicitly or not at all; turn-by-turn guidance. | Pedestrian-specific modelling (sidewalks, crossings, plazas, off-road footpaths) is limited; no per-campus institutional control over data. |
| OpenStreetMap community routing (consulted sources: OSM wiki "Guidelines for pedestrian navigation", Khachay 2014, Naumann 2016, Novack et al. 2018, Ritterbusch & Kucharek 2018, Graser 2016, Wang et al. 2017, Slama et al. 2026) | Crowd-mapped footways, sidewalks, crossings; several academic prototypes build pedestrian-specific graphs (footways, sidewalks, crossings, signal delays). | OSM data is crowd-sourced and incomplete for small campuses; academic pedestrian routers are research prototypes, not turnkey products. |
| Mappedin / Concept3D (consulted via public positioning, not deep technical reading) | Indoor and campus-scale venue maps, 3D, indoor wayfinding. | Indoor-first scope; not designed for outdoor campus-to-campus walking routes or a small engineering college. |
| Esri ArcGIS (public positioning) | Indoor GIS, campus maps, spatial analytics. | Enterprise/agency licensing; indoor focus. |
| Routago / "Routing for Humans" (Ritterbusch & Kucharek, SOTM 2018) | OSM-based pedestrian routing with explicit sidewalks, crossings, traffic-light handling, virtual path network. | Academic prototype; not an off-the-shelf small-campus product. |

### 2.2 Rendering and routing engines

- **Leaflet** (and MapLibre GL JS as an alternative) are rendering libraries; routing is supplied by the backend. Leaflet is open-source and lightweight; MapLibre offers vector tile rendering. Neither decides pedestrian routes.
- **OSRM / GraphHopper / pgRouting**: open-source routing engines that consume graph data. GraphHopper/OSRM have pedestrian modes on OSM-derived graphs; pgRouting is PostgreSQL/PostGIS-native and is what this project uses the database layer for. Commercial turn-by-turn guidance (Google/Apple) is proprietary and closed-source.

### 2.3 GPS accuracy and pedestrian navigation literature

Consulted (verified sources): 
- Khachay, "GPS Navigation Algorithm Based on OSM Data" (CEUR 2014).
- Novack, Wang, Zipf, "A System for Generating Customized Pleasant Pedestrian Routes Based on OpenStreetMap Data" (Sensors 2018, DOI 10.3390/s18113794, PMC6263876).
- Slama, Mohammed, Far, "Open-source data enhancement for smarter pedestrian navigation systems" (Engineering Applications of AI, 2026, doi:10.1016/j.trip.2026.101940).
- Ritterbusch & Kucharek, "Robust and Incremental Pedestrian Path Network Generation on OpenStreetMap for Safe Route Finding" (Computers Helping People, Springer 2018).
- Graser, "Integrating Open Spaces into OpenStreetMap Routing Graphs for Realistic Crossing Behaviour in Pedestrian Navigation" (GI_Forum 2016).

Honesty note: I could not verify every claim behind each paper from here; the ones listed above were actually opened and read during this session, and only those are cited. Any uncited "studies show…" statement in a demo or report must be checked against these primary sources before use.

## 3. How this project differs from the reviewed landscape

| Dimension | Typical existing campus / pedestrian products | SMVITM system (as built) |
| --- | --- | --- |
| Route source | Roads / inferred paths / proprietary maps; crowd-sourced OSM where available | Administrator-recorded walking polylines published as the source of truth |
| Route inference | Automatic shortest-path from map data | No inference: only published recordings; honest "no route" when none exists |
| GPS handling | Client-side smoothing, turn-by-turn TTS from vector data | Conservative filtering, accuracy-aware map matching, off-path detection, user-confirmed recovery |
| Data governance | Vendor-managed campus maps | Open-source stack, own DB, versioning, audit, admin workflows |
| Accessibility | Varies; often stairs-only or not modelled | Tri-state metadata (verified / not verified / absent ambiguity handled as NULL) |
| Indoor scope | Common | Outdoor building-to-building only (documented limitation) |

## 4. Novelty statement (defensible version)

The defensible novelty of this project is narrow and should be stated that way:

1. **Recorded-walking-path source of truth.** Routes are administrator-recorded and published walking paths, not derived from roads or inferred from building centroids. This is a data-governance and honesty choice more than a routing-algorithm choice.
2. **GPS-origin routing constrained to published geometry.** When a user chooses "route from my current location", the app builds a graph only from published points and refuses to invent paths; it snaps within a bounded corridor and reports honestly when no verified path exists.
3. **Conservative GPS thresholds and confirmation-only recovery.** Off-path handling requires sustained evidence and an explicit user confirmation before any alternative is offered.
4. **Open-source, low-cost, offline-capable stack targeted at an Indian campus context (Kannada, low-end Android, 4G-only networks).

What is **not** claimed: that this is the first pedestrian navigation system, that the algorithms are academically novel, or that the product outperforms Google Maps on a per-journey basis. Those claims would require comparative user studies that have not been run (see Phase E novelty evaluation: `Not Run`).

## 5. Current limitations and future scope

- Indoor/entrance-level navigation remains out of scope (documented).
- No comparative benchmark against Google Maps pedestrian mode has been performed (not run).
- Academic citations remain uncorroborated beyond the sources listed in §2.
- Accuracy claims require the field-survey protocol in `docs/FIELD_TESTING.md`.

## Sources consulted (2026-12-02)

- https://wiki.openstreetmap.org/wiki/Guidelines_for_pedestrian_navigation
- https://ceur-ws.org/Vol-1197/paper16.pdf (Khachay, 2014)
- https://link.springer.com/chapter/10.1007/978-3-319-43991-4_8 (Naumann, 2016)
- https://pmc.ncbi.nlm.nih.gov/articles/PMC6263876/ (Novack et al., 2018)
- https://2019.stateofthemap.org/attachments/ARMCT7_Ritterbusch_Routing_for_humans.pdf (Ritterbusch & Kucharek, 2019)
- https://austriaca.at/0xc1aa500e%200x0033ffa5.pdf (Graser, 2016)
- https://gala.gre.ac.uk/id/eprint/16575/13/16575_WANG_Pedestrian_Route_Planning_%28GISRUK%29_2017.pdf (Wang et al., 2017)
- https://www.sciencedirect.com/science/article/pii/S2590198226001053 (Slama et al., 2026)
- https://openrouting.github.io/SOTM15 (OpenStreetMap pedestrian routing overview)

## Status

DONE / BLOCKED / NEXT

- DONE: research comparison written from sources actually opened.
- BLOCKED: none for this document (literature access permitting, additional primary-source verification is recommended before submission).
- NEXT: run a formal citation check against the primary sources before the final report; extend comparison with Mappedin/Concept3D/Esri technical documentation if deep reading becomes available.

---

Maintained by the Phase B deliverable set. See `docs/FINAL_TRUTH_REPORT.md` for the integrated final status.
