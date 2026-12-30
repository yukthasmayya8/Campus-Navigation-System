import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import MapView from '../components/MapView.jsx';
import { LocationPicker } from '../components/MapView.jsx';
import GpsDiagnosticsPanel from '../components/GpsDiagnosticsPanel.jsx';
import SearchBox from '../components/SearchBox.jsx';
import LocationDetails from '../components/LocationDetails.jsx';
import { getLocations, searchLocations, getRoutes, submitLocationSuggestion, submitLocationIssue, syncOfflineData, offlineStatus, api, me } from '../api.js';
import { readCache } from '../lib/offline.js';
import { queueIssue, listPendingIssues, markIssueSynced, makeClientReportId } from '../lib/issueQueue.js';
import { PathTracker } from '../lib/tracker.js';
import { formatDistance, formatWalkTime, splitAtTimeGaps, haversine, pathLength, GAP_AFTER_MS } from '../lib/geo.js';
import { findRecordedRouteFromPosition } from '../lib/recordedRoutes.js';
import { pickNavigationRoute, normalizeRoute } from '../lib/routeLogic.js';
import { buildManeuvers, getNavigationCue, formatTurnDistance } from '../lib/navigation.js';
import { chooseHeading } from '../lib/positionFilter.js';
import { isDebugEnabled } from '../lib/gpsDiagnostics.js';
import { resolveBuilding, trackBuilding, navigationSource, formatBuildingStatus } from '../lib/buildingDetection.js';
import { captureBestPosition, normalisePosition, secureContextAllowed, gpsConfidence, formatFixCoordinates, validateCoordinateInput } from '../lib/geolocation.js';
import { createGpsSimulator, isSimEnabled } from '../lib/gpsSimulator.js';
import { useLocationCapture } from '../hooks/useLocationCapture.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import { useCompass } from '../hooks/useCompass.js';
import { backgroundHint, wakeLockHint } from '../lib/platform.js';
import { speakPhrase, speakText, stopSpeech, readVoicePreference, writeVoicePreference, speechSupported } from '../lib/speech.js';
import RouteFacts from '../components/RouteFacts.jsx';

const ARRIVAL_M = 15;
const OFFPATH_M = 30;
const OFFPATH_FIXES = 3;
const ACTIVE_ROUTE_KEY = 'campus-nav-active-route-v1';
const UI_INTERVAL_MS = 1000;

let initialNotice = null;

const inferCategory = (loc) => {
  const text = `${loc.name} ${loc.description || ''}`.toLowerCase();
  if (/library|reading/.test(text)) return 'Library';
  if (/canteen|food|cafeteria|mess|snack/.test(text)) return 'Food';
  if (/admin|office|accounts|principal|placement/.test(text)) return 'Admin';
  if (/sport|ground|gym|play/.test(text)) return 'Sports';
  if (/lab|computer|engineering|block|academic|department|class/.test(text)) return 'Academic';
  return 'Other';
};

const itemFor = (l) => ({ id: l.locationId, label: l.name, sublabel: l.description?.slice(0, 64) || '', icon: '🏢', loc: l });

const formatFixLine = (fix) => {
  if (!fix || !Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude)) return '';
  const accuracy = Number.isFinite(fix.accuracy) ? ` · ±${Math.round(fix.accuracy)} m` : '';
  const time = Number.isFinite(fix.timestamp) ? ` · ${new Date(fix.timestamp).toLocaleTimeString()}` : '';
  return `${Number(fix.latitude).toFixed(6)}, ${Number(fix.longitude).toFixed(6)}${accuracy}${time}`;
};

export default function PublicPage() {
  const nav = useNavigate();
  // Public data and panel state.
  const [locations, setLocations] = useState([]);
  const [detailsId, setDetailsId] = useState(null);
  const [browseMode, setBrowseMode] = useState(false);
  const [sheet, setSheet] = useState('peek');
  const [allRoutes, setAllRoutes] = useState([]);
  const [debugEnabled, setDebugEnabled] = useState(() => isDebugEnabled());
  const [loadError, setLoadError] = useState('');
  const [landed, setLanded] = useState(false);
  const [firstTip, setFirstTip] = useState(true);
  const [navigationScale, setNavigationScale] = useState(1);
  const [category, setCategory] = useState('All');
  const [startSel, setStartSel] = useState(null);
  const [destSel, setDestSel] = useState(null);
  const [sourceMode, setSourceMode] = useState('auto'); // 'auto' (nearest building) | 'manual'
  const sourceModeRef = useRef('auto');
  sourceModeRef.current = sourceMode;
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueBusy, setIssueBusy] = useState(false);
  const [issueMsg, setIssueMsg] = useState('');
  const [issueErr, setIssueErr] = useState('');
  const [issueForm, setIssueForm] = useState({ category: 'Incorrect nearest-building selection', description: '' });
  const [confirmNav, setConfirmNav] = useState(false);
  const [tipMin, setTipMin] = useState(true);
  const [plannerMode, setPlannerMode] = useState('full'); // 'quick' (Plan a walk) | 'full' (Start navigation)
  const [mapType, setMapType] = useState(() => {
    try { return sessionStorage.getItem('campus-map-type') || 'satellite'; } catch { return 'satellite'; }
  });
  const [routes, setRoutes] = useState(null);
  const [routeMsg, setRouteMsg] = useState('');
  const [routeSort, setRouteSort] = useState('recommended');
  const [avoidStairs, setAvoidStairs] = useState(false);
  const [preferCovered, setPreferCovered] = useState(false);
  const [preferRamp, setPreferRamp] = useState(false);
  const [voicePref, setVoicePref] = useState(readVoicePreference);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [navigating, setNavigating] = useState(false);
  // Separate state: raw device GPS, filtered position used for route math, and building suggestion.
  const [rawGps, setRawGps] = useState(null);
  const [gpsState, setGpsState] = useState('initializing');
  const [gpsGoodStreak, setGpsGoodStreak] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [filterAccepted, setFilterAccepted] = useState(null);
  const [filterReason, setFilterReason] = useState(null);
  const [filteredGps, setFilteredGps] = useState(null);
  const [currentBuilding, setCurrentBuilding] = useState(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestForm, setSuggestForm] = useState({ name: '', category: 'Other', description: '' });
  const [suggestCoords, setSuggestCoords] = useState(null);
  const [suggestBusy, setSuggestBusy] = useState(false);
  const [suggestNearby, setSuggestNearby] = useState([]);
  const suggestGps = useLocationCapture();
  const [routeSourceLabel, setRouteSourceLabel] = useState('');
  const [navInfo, setNavInfo] = useState(null);
  const [gpsNote, setGpsNote] = useState('');
  const [notice, setNotice] = useState(() => {
    try {
      const m = sessionStorage.getItem('campus-nav-notice');
      if (m) { sessionStorage.removeItem('campus-nav-notice'); initialNotice = m; return m; }
      if (initialNotice) { const m = initialNotice; initialNotice = null; return m; }
    } catch { /* ignore */ }
    return '';
  });
  const [locatingMe, setLocatingMe] = useState(false);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [cache, setCache] = useState({ syncedAt: null, routes: 0 });
  const [followMe, setFollowMe] = useState(true);
  const [headingUp, setHeadingUp] = useState(false);
  const [navDetailsOpen, setNavDetailsOpen] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [reroute, setReroute] = useState(null);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [fitNonce, setFitNonce] = useState(0);
  const rerouteCooldown = useRef(0);
  const uiPendingRef = useRef(null);
  const uiLastAtRef = useRef(0);

  const watchId = useRef(null);
  const simRef = useRef(null);
  const walkedTrailRef = useRef([]);
  const autoFindRef = useRef(false);
  const tracker = useRef(null);
  const reqSeq = useRef(0);
  const posRef = useRef(null); // last raw device fix, used only for map recentering
  const currentBuildingRef = useRef(null);
  const gpsGoodStreakRef = useRef(0);
  const navigatingRef = useRef(false);
  const hiddenAtRef = useRef(null);
  const locationsRef = useRef(locations);
  const destSelRef = useRef(destSel);
  const selectedRef = useRef(selected);
  const allRoutesRef = useRef(allRoutes);
  locationsRef.current = locations;
  destSelRef.current = destSel;
  selectedRef.current = selected;
  allRoutesRef.current = allRoutes;
  const wake = useWakeLock(navigating);
  const compass = useCompass(navigating);
  const shareInitRef = useRef(false);
  const spokenRef = useRef({ arrived: false, offPath: false, lastTurnKey: '' });

  // Persist the spoken-guidance preference and stop speech when it is disabled.
  useEffect(() => {
    writeVoicePreference(voicePref);
    if (!voicePref.enabled) stopSpeech();
  }, [voicePref]);

  // Speak only short, factual navigation events. Never invent turn instructions.
  useEffect(() => {
    if (!navigating || !voicePref.enabled) return;
    if (navInfo?.arrived && !spokenRef.current.arrived) {
      spokenRef.current.arrived = true;
      if (navigator?.vibrate) try { navigator.vibrate([80, 60, 120]); } catch {}
      speakPhrase('arrived', voicePref.lang, { rate: voicePref.rate ?? 0.95 });
    }
    if (navInfo?.offPath && !spokenRef.current.offPath) {
      spokenRef.current.offPath = true;
      if (navigator?.vibrate) try { navigator.vibrate([40, 30, 40]); } catch {}
      speakPhrase('offPath', voicePref.lang, { rate: voicePref.rate ?? 0.95 });
    }
    if (!navInfo?.offPath) spokenRef.current.offPath = false;
  }, [navInfo, navigating, voicePref]);

  const navManeuvers = useMemo(() => buildManeuvers(selected?.points || []), [selected?.routeId, selected?.points?.length]);
  const navCue = useMemo(() => {
    if (!navigating || !selected) return null;
    const total = selected.distanceMeters || pathLength(selected.points || []) || 0;
    const remaining = navInfo?.remainingMeters ?? total;
    return getNavigationCue(navManeuvers, total, remaining);
  }, [navigating, selected, navManeuvers, navInfo?.remainingMeters]);

  // Turn-by-turn voice cue from actual route geometry (no invented routing).
  useEffect(() => {
    if (!navigating || !voicePref.enabled || !navCue?.next) return;
    const acc = Number(rawGps?.accuracy);
    if (!Number.isFinite(acc) || acc > 35 || navInfo?.weakSignal) return; // avoid misleading indoor directions
    const next = navCue.next;
    const d = navCue.distanceToNext;
    const turnLabel = (type, lang) => {
      const en = { straight:'Continue straight', slight_right:'Bear right', slight_left:'Bear left', right:'Turn right', left:'Turn left', sharp_right:'Turn sharply right', sharp_left:'Turn sharply left', arrive:'Arrive at destination', start:'Head toward the route' };
      const kn = { straight:'ನೇರವಾಗಿ ಮುಂದುವರಿಯಿರಿ', slight_right:'ಸ್ವಲ್ಪ ಬಲಕ್ಕೆ ಹೋಗಿ', slight_left:'ಸ್ವಲ್ಪ ಎಡಕ್ಕೆ ಹೋಗಿ', right:'ಬಲಕ್ಕೆ ತಿರುಗಿ', left:'ಎಡಕ್ಕೆ ತಿರುಗಿ', sharp_right:'ತೀವ್ರವಾಗಿ ಬಲಕ್ಕೆ ತಿರುಗಿ', sharp_left:'ತೀವ್ರವಾಗಿ ಎಡಕ್ಕೆ ತಿರುಗಿ', arrive:'ಗಮ್ಯಸ್ಥಾನಕ್ಕೆ ತಲುಪಿದ್ದೀರಿ', start:'ಮಾರ್ಗದ ಕಡೆಗೆ ಹೋಗಿ' };
      return (lang === 'kn' ? kn : en)[type] || en[type] || 'Continue';
    };
    let key = '';
    let text = '';
    let vibrate = false;
    if (next.type === 'arrive') {
      if (d <= 20 && !navInfo?.arrived) {
        key = `arrive-near-${selected?.routeId || ''}`;
        text = voicePref.lang === 'kn' ? 'ನೀವು ಗಮ್ಯಸ್ಥಾನಕ್ಕೆ ಹತ್ತಿರದಲ್ಲಿದ್ದೀರಿ.' : 'You are near your destination.';
        vibrate = d <= 10;
      }
    } else if (next.type !== 'start' && next.type !== 'straight') {
      const label = turnLabel(next.type, voicePref.lang);
      if (d <= 45 && d > 18) {
        key = `soon-${next.type}-${Math.round(next.at)}`;
        text = voicePref.lang === 'kn' ? `${Math.round(d)} ಮೀಟರ್ ನಂತರ, ${label}.` : `In ${Math.round(d)} meters, ${label.toLowerCase()}.`;
      } else if (d <= 18 && d > 8) {
        key = `near-${next.type}-${Math.round(next.at)}`;
        text = voicePref.lang === 'kn' ? `ಸಿದ್ಧರಾಗಿ, ${Math.round(d)} ಮೀಟರ್ ನಂತರ ${label}.` : `Get ready, ${Math.round(Math.max(10, d))} meters, ${label.toLowerCase()}.`;
        vibrate = true;
      } else if (d <= 8) {
        key = `now-${next.type}-${Math.round(next.at)}`;
        text = voicePref.lang === 'kn' ? `ಈಗ ${label}.` : `${label} now.`;
        vibrate = true;
      }
    }
    if (key && key !== spokenRef.current.lastTurnKey) {
      spokenRef.current.lastTurnKey = key;
      if (vibrate && navigator?.vibrate) try { navigator.vibrate([60, 40, 60]); } catch {}
      speakText(text, voicePref.lang, { interrupt: false, rate: voicePref.rate ?? 0.95 });
    }
  }, [navigating, voicePref, navCue, navInfo?.arrived, navInfo?.weakSignal, rawGps?.accuracy, selected?.routeId]);

  useEffect(() => {
    me().then((data) => {
      const u = data?.user ?? data;
      if (u?.role === 'admin' || u?.role === 'super_admin') setIsAdmin(true);
    }).catch(() => { /* public users do not get diagnostics */ });
  }, []);

  const refreshCache = () => offlineStatus().then(setCache).catch(() => {});

  // Auto-detect user location (even far from campus) and choose nearest building as start.
  const autoLocateRef = useRef(false);
  useEffect(() => {
    if (autoLocateRef.current || !locations.length) return;
    autoLocateRef.current = true;
    if (!('geolocation' in navigator)) return;
    let cancelled = false;
    const onFix = (pos) => {
      if (cancelled) return;
      const fix = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy, timestamp: pos.timestamp || Date.now(), speed: pos.coords.speed, heading: pos.coords.heading };
      setRawGps(fix); posRef.current = fix;
      observeBuilding(fix);
      if (navigatingRef.current) return;
      const nearest = (locationsRef.current || [])
        .filter((l) => Number.isFinite(l.latitude) && Number.isFinite(l.longitude))
        .sort((a, b) => haversine(fix, a) - haversine(fix, b))[0];
      if (!nearest) return;
      setStartSel((cur) => {
        if (cur && sourceModeRef.current !== 'auto') return cur;
        if (cur && cur.id) return cur;
        return itemFor(nearest); // nearest building as start (no GPS snap)
      });
    };
    const onErr = () => { /* permission denied/unavailable - manual selection remains available */ };
    navigator.geolocation.getCurrentPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 });
    const id = navigator.geolocation.watchPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    return () => { cancelled = true; try { navigator.geolocation.clearWatch(id); } catch {} };
  }, [locations.length]);

  useEffect(() => {
    try {
      if (startSel?.id) localStorage.setItem('campus-nav-last-start', String(startSel.id));
      else localStorage.removeItem('campus-nav-last-start');
    } catch { /* ignore */ }
  }, [startSel]);
  useEffect(() => {
    try {
      if (destSel?.id) localStorage.setItem('campus-nav-last-dest', String(destSel.id));
      else localStorage.removeItem('campus-nav-last-dest');
    } catch { /* ignore */ }
  }, [destSel]);
  // Shareable link support: ?from=<id>&to=<id> opens a route plan directly.
  const applyShareParams = useCallback((locs) => {
    if (shareInitRef.current) return;
    shareInitRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const from = params.get('from');
      const to = params.get('to');
      if (!from && !to) return;
      const find = (idValue) => locs.find((l) => String(l.locationId) === String(idValue));
      const startLoc = from ? find(from) : null;
      const destLoc2 = to ? find(to) : null;
      if (startLoc) setStartSel(itemFor(startLoc));
      if (destLoc2) {
        setDestSel(itemFor(destLoc2));
        setLanded(true);
        setSheet('half');
      }
    } catch { /* ignore malformed URLs */ }
  }, []);

  const loadLocations = useCallback(() => {
    setLoadError('');
    getLocations().then((locs) => {
      setLocations(locs || []);
      locationsRef.current = locs || [];
      // Restore an in-progress route after a reload (never raw GPS coordinates).
      try {
        const saved = JSON.parse(sessionStorage.getItem(ACTIVE_ROUTE_KEY) || 'null');
        const restoredRoute = normalizeRoute(saved?.route);
        if (restoredRoute?.points?.length) {
          setSelected(restoredRoute);
          selectedRef.current = restoredRoute;
          setRouteSourceLabel(saved.sourceLabel || '');
          if (saved.destId) {
            const l = (locs || []).find((x) => String(x.locationId) === String(saved.destId));
            if (l) setDestSel(itemFor(l));
          }
          setLanded(true); setSheet('half');
          setNotice('Route restored after reload. Tap Start navigation to continue; GPS is requested only then.');
        }
      } catch { /* ignore a corrupt session snapshot */ }
      // Lightly restore the last used start/destination (optional).
      try {
        const sid = localStorage.getItem('campus-nav-last-start');
        const did = localStorage.getItem('campus-nav-last-dest');
        if (sid) {
          const l = (locs || []).find((x) => String(x.locationId) === sid);
          if (l) setStartSel((cur) => cur || itemFor(l));
        }
        if (did) {
          const l = (locs || []).find((x) => String(x.locationId) === did);
          if (l) setDestSel((cur) => cur || itemFor(l));
        }
      } catch { /* ignore */ }
      applyShareParams(locs || []);
    }).catch(async (e) => {
      // Fallback: use cached/offline snapshot locations if the API is unreachable.
      try {
        const snap = await readCache();
        if (snap?.locations?.length) {
          setLocations(snap.locations);
          setLoadError('');
          applyShareParams(snap.locations);
          return;
        }
      } catch { /* ignore */ }
      setLoadError(e.message);
    });
  }, []);
  const sync = () => syncOfflineData().then(refreshCache).catch(() => {});

  useEffect(() => {
    loadLocations();
    refreshCache();
    if (navigator.onLine) sync();
    // Load whole published recordings so alternatives never synthesise geometry.
    // Works offline by falling back to the IndexedDB cache.
    (async () => {
      try {
        let snap = null;
        try { snap = await api('/offline/snapshot'); } catch { snap = await readCache().catch(() => null); }
        if (!snap) snap = await readCache().catch(() => null);
        if (snap?.routes) setAllRoutes(snap.routes || []);
        if (Array.isArray(snap?.locations) && snap.locations.length) {
          setLocations((cur) => (cur && cur.length ? cur : snap.locations));
        }
      } catch { /* offline or unavailable; keep cached graph */ }
    })();
    const onOnline = () => { setOnline(true); loadLocations(); sync(); };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      wake.release();
    };
  }, [loadLocations]);

  // Best-effort auto source detection: only when geolocation permission is already granted
  // (no surprise prompt). When a reliable fix arrives, auto mode selects the nearest building.
  useEffect(() => {
    if (!locations.length) return;
    let cancelled = false;
    (async () => {
      try {
        if (navigator.permissions?.query) {
          const p = await navigator.permissions.query({ name: 'geolocation' });
          if (p.state !== 'granted' || cancelled) return;
        } else {
          return;
        }
        const { fix, warning } = await captureBestPosition();
        if (cancelled) return;
        setRawGps(fix);
        posRef.current = fix;
        const building = observeBuilding(fix);
        const confidence = gpsConfidence(fix);
        setGpsState(classifyGpsState(building, confidence, 'unknown'));
        if (warning) setGpsNote(warning);
      } catch { /* silent: manual "Use my current location" remains available */ }
    })();
    return () => { cancelled = true; };
  }, [locations.length]);

  // Keep the same recorded route across tab suspension / screen lock, but never
  // auto-reroute or switch routes. A long backgrounding only produces a notice.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (navigatingRef.current) hiddenAtRef.current = Date.now();
        return;
      }
      const hiddenFor = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
      hiddenAtRef.current = null;
      if (!navigatingRef.current) return;
      if (hiddenFor > GAP_AFTER_MS) {
        setGpsNote('GPS was paused while this tab was in the background or the screen was locked. The recorded route and your progress are unchanged; no rerouting was performed. Keep the screen on and wait for the next fix.');
      } else if (hiddenFor > 3000) {
        setGpsNote('Back in the app. Mobile browsers can pause GPS in the background; waiting for a fresh fix.');
      }
      wake.acquire();
      startWatch();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [wake]);

  // Arrival ends GPS acquisition; the recorded route and arrival screen remain visible.
  useEffect(() => {
    if (navigatingRef.current && navInfo?.arrived) {
      stopWatch();
      wake.release();
    }
  }, [navInfo?.arrived]);

  const fetchSuggestions = useCallback(async (q) => (await searchLocations(q, 8)).map(itemFor), []);

  function stopWatch() {
    if (simRef.current) { try { simRef.current.stop(); } catch {} simRef.current = null; }
    if (watchId.current !== null) {
      try { navigator.geolocation.clearWatch(watchId.current); } catch { /* ignore */ }
      watchId.current = null;
    }
  }

  const classifyGpsState = (building, confidence, previousState) => {
    const base = building?.status === 'between' ? 'ambiguous'
      : building?.status === 'outside' ? 'outside'
        : confidence === 'stale' ? 'stale'
          : confidence === 'low' ? 'low'
            : confidence === 'moderate' ? 'moderate' : 'high';
    const good = confidence === 'high' || confidence === 'moderate';
    if (good && (previousState === 'low' || previousState === 'stale' || previousState === 'unavailable' || previousState === 'recovering')) {
      if (gpsGoodStreakRef.current < 3) {
        gpsGoodStreakRef.current += 1;
        setGpsGoodStreak(gpsGoodStreakRef.current);
        return 'recovering';
      }
    }
    if (good) gpsGoodStreakRef.current = Math.min(3, gpsGoodStreakRef.current + 1);
    else gpsGoodStreakRef.current = 0;
    setGpsGoodStreak(gpsGoodStreakRef.current);
    return base;
  };

  const gpsReasonNote = (reason, accuracy) => ({
    low_accuracy: `GPS signal weak (±${Math.round(accuracy || 0)} m). Waiting for a better fix…`,
    jump: 'Ignored an unreliable GPS jump. The route and progress are unchanged.',
    stale: 'The last GPS fix was old. Waiting for a fresh position; no route change was made.',
    invalid: 'Ignoring invalid GPS coordinates.',
    no_path: 'No walkable route geometry is available for this route.',
  }[reason] || 'Waiting for a valid GPS fix…');

  function observeBuilding(fix) {
    const observation = resolveBuilding(fix, locationsRef.current);
    const next = trackBuilding(currentBuildingRef.current, observation);
    currentBuildingRef.current = next;
    setCurrentBuilding(next);
    return next;
  }

  /** Off-route handling: detect sustained deviation and auto-correct using mapped walking network. */
  function considerReroute(r) {
    if (!r.offPath || !destSelRef.current?.id || Date.now() - rerouteCooldown.current < 30000) return;
    rerouteCooldown.current = Date.now();
    const destLoc = destSelRef.current.loc || locationsRef.current.find((l) => l.locationId === destSelRef.current.id);
    if (!destLoc || !allRoutesRef.current.length) {
      setReroute({ message: 'You are moving in the wrong direction. No mapped alternative was found. Please return to the suggested path.' });
      return;
    }
    const candidate = findRecordedRouteFromPosition(allRoutesRef.current, r.position, destLoc, {
      maxSnapM: 40,
    });
    if (candidate) {
      // Automatic route correction: switch to a verified mapped path from current position.
      const pseudoRoute = {
        routeId: `reroute-${Date.now()}`,
        routeName: `Corrected path from your position to ${destSelRef.current?.label || 'your destination'}`,
        points: candidate.points,
        segments: candidate.segments,
        waypoints: [],
        distanceMeters: Math.round(candidate.distance),
        hasStairs: null, hasRamp: null, isCovered: null,
        reversed: false,
        sourceLabel: 'My GPS position',
      };
      setReroute(null);
      setNotice('You were off the selected route. Route corrected from your current position using a mapped walking path.');
      if (voicePref.enabled) speakPhrase('routeCorrected', voicePref.lang, { rate: voicePref.rate ?? 0.95 });
      startNav(pseudoRoute);
      rerouteCooldown.current = Date.now(); // prevent immediate re-trigger loop
      return;
    }
    setReroute({ message: 'You are moving in the wrong direction. Please return to the suggested path. No verified correction was found yet.' });
  }

  /** UI updates are capped at ~1 Hz; route maths still runs on every fix. */
  function flushUi(payload) {
    if (!payload) return;
    if (payload.fix) { setRawGps(payload.fix); posRef.current = payload.fix; }
    if (payload.gpsState) setGpsState(payload.gpsState);
    if (payload.note !== undefined) setGpsNote(payload.note);
    if (payload.accepted === false) {
      setFilterAccepted(false);
      setFilterReason(payload.reason || 'rejected');
    }
    if (payload.accepted === true) {
      setFilterAccepted(true);
      setFilterReason('accepted');
      setFilteredGps({ ...payload.r.position, accuracy: payload.r.accuracy });
      if (payload.r.projected && Number.isFinite(payload.r.projected.latitude)) {
        const last = walkedTrailRef.current[walkedTrailRef.current.length - 1];
        const next = { latitude: payload.r.projected.latitude, longitude: payload.r.projected.longitude };
        if (!last || Math.abs(last.latitude - next.latitude) > 0.000005 || Math.abs(last.longitude - next.longitude) > 0.000005) {
          walkedTrailRef.current = [...walkedTrailRef.current.slice(-400), next];
        }
      }
      setNavInfo(payload.r);
      if (payload.r.offPath) considerReroute(payload.r);
      else setReroute((cur) => (cur ? null : cur));
    }
  }
  function queueUi(payload) {
    uiPendingRef.current = { ...(uiPendingRef.current || {}), ...payload };
    const now = Date.now();
    if (now - uiLastAtRef.current >= UI_INTERVAL_MS) {
      uiLastAtRef.current = now;
      const next = uiPendingRef.current;
      uiPendingRef.current = null;
      flushUi(next);
    }
  }
  useEffect(() => {
    const id = setInterval(() => {
      if (!uiPendingRef.current) return;
      uiLastAtRef.current = Date.now();
      const next = uiPendingRef.current;
      uiPendingRef.current = null;
      flushUi(next);
    }, UI_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  function startWatch() {
    const simEnabled = isSimEnabled();
    if (!simEnabled && !('geolocation' in navigator)) {
      setGpsNote('This browser does not support GPS. You can still follow the route on the map.');
      return;
    }
    if (!simEnabled && !secureContextAllowed()) {
      setGpsNote('GPS requires HTTPS. Open this site over https:// to use live navigation.');
      return;
    }
    stopWatch();
    try {
      if (simEnabled) {
        const route = pickNavigationRoute(selectedRef.current, selected);
        const pts = route?.points?.length ? route.points : (selectedRef.current?.points || selected?.points || []);
        simRef.current = createGpsSimulator({
          points: pts,
          speedMps: 1.4,
          onStatus: (msg) => setGpsNote(msg),
          onFix: (p) => {
            try {
              const fix = normalisePosition(p);
              const age = Date.now() - fix.timestamp;
              const building = observeBuilding(fix);
              const confidence = gpsConfidence(fix);
              const state = age > 10000 ? 'stale' : building?.status === 'between' ? 'ambiguous' : building?.status === 'outside' ? 'outside' : confidence === 'stale' ? 'stale' : confidence === 'low' ? 'low' : confidence === 'moderate' ? 'moderate' : 'high';
              if (!tracker.current) { queueUi({ fix, gpsState: state, note: age > 10000 ? 'Searching for GPS…' : '' }); return; }
              const r = tracker.current.update(fix);
              if (!r.ok) { queueUi({ fix, gpsState: state, accepted: false, reason: r.reason, note: r.reason === 'stale' || age > 10000 ? 'Searching for GPS — waiting for a fresh fix.' : gpsReasonNote(r.reason, fix.accuracy) }); return; }
              queueUi({ fix, gpsState: state, accepted: true, r, note: r.weakSignal ? `GPS signal weak (±${Math.round(r.accuracy)} m). No off-path alerts while accuracy is poor.` : '' });
            } catch (e) { console.error('[sim] fix error', e); }
          },
        });
        simRef.current.start();
        return;
      }
      watchId.current = navigator.geolocation.watchPosition(
        (p) => {
          const fix = normalisePosition(p);
          const age = Date.now() - fix.timestamp;
          const building = observeBuilding(fix);
          const confidence = gpsConfidence(fix);
          const state = age > 10000 ? 'stale'
            : building?.status === 'between' ? 'ambiguous'
              : building?.status === 'outside' ? 'outside'
                : confidence === 'stale' ? 'stale'
                  : confidence === 'low' ? 'low'
                    : confidence === 'moderate' ? 'moderate' : 'high';
          if (!tracker.current) {
            queueUi({ fix, gpsState: state, note: age > 10000 ? 'Searching for GPS…' : '' });
            return;
          }
          const r = tracker.current.update(fix);
          if (!r.ok) {
            queueUi({
              fix, gpsState: state, accepted: false, reason: r.reason,
              note: r.reason === 'stale' || age > 10000 ? 'Searching for GPS — waiting for a fresh fix.' : gpsReasonNote(r.reason, fix.accuracy),
            });
            return;
          }
          queueUi({
            fix, gpsState: state, accepted: true, r,
            note: r.weakSignal ? `GPS signal weak (±${Math.round(r.accuracy)} m). No off-path alerts while accuracy is poor.`
              : age > 10000 ? 'Searching for GPS — last fix is old.' : '',
          });
        },
        (err) => {
          gpsGoodStreakRef.current = 0;
          setGpsGoodStreak(0);
          setGpsState(err.code === 1 ? 'unavailable' : 'low');
          setGpsNote(err.code === 1
            ? 'Location permission denied. Allow location access in your browser settings, then retry.'
            : err.code === 2 ? 'Position unavailable. The recorded route remains visible; retry when GPS returns.'
              : 'Location request timed out. Move to an open area, then retry.');
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
      );
    } catch {
      setGpsNote('Could not start GPS tracking. Check browser location permissions.');
    }
  }

  /* Current-location readout while simply viewing the map (not only while navigating).
     Separate watch; does not set navigation source or claim a building without a
     verified boundary. Does nothing when GPS is unavailable/insecure. */
  useEffect(() => {
    if (navigating) return undefined;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !secureContextAllowed()) return undefined;
    let id = null;
    try {
      id = navigator.geolocation.watchPosition(
        (p) => {
          try {
            const fix = normalisePosition(p);
            observeBuilding(fix);
            setRawGps(fix); posRef.current = fix;
          } catch { /* ignore */ }
        },
        () => { /* a quiet map view keeps working without GPS */ },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
      );
    } catch { /* ignore */ }
    return () => { if (id !== null) { try { navigator.geolocation.clearWatch(id); } catch { /* ignore */ } } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigating]);

  function startNav(routeArg) {
    try {
      let route = pickNavigationRoute(routeArg, selectedRef.current) || pickNavigationRoute(selected, null);
      if (!route) route = normalizeRoute(selectedRef.current) || normalizeRoute(selected) || normalizeRoute(routeArg);
      if (!route || !Array.isArray(route.points) || route.points.length < 2) {
        const dbg = routeArg || selectedRef.current || selected;
        const pts = Array.isArray(dbg?.points) ? dbg.points.length : (dbg?.points ? 'invalid' : 0);
        const geom = Array.isArray(dbg?.geometry) ? dbg.geometry.length : 0;
        const msg = `No walkable route geometry is available for this route. (route=${dbg?.routeId ?? dbg?.routeName ?? 'none'}, points=${pts}, geometry=${geom})`;
        console.error('[startNav] no geometry', { dbg, routeArg, selected, selectedRef: selectedRef.current });
        setNotice(msg);
        return;
      }
      route = normalizeRoute(route) || route;
      selectedRef.current = route;
      setSelected(route);
      setGpsNote('');
      const canUseLiveGps = ('geolocation' in navigator) && secureContextAllowed();
      if (!canUseLiveGps) {
        setGpsNote('Live GPS needs a modern browser over HTTPS (or localhost). You can still follow the route on the map.');
      }
      const segments = route.segments?.length ? route.segments : splitAtTimeGaps(route.points || []);
      const destLoc = destSelRef.current?.loc
        || locationsRef.current.find((l) => l.locationId === destSelRef.current?.id);
      tracker.current = new PathTracker(route.points || [], {
        segments, offPathMeters: OFFPATH_M, offPathFixes: OFFPATH_FIXES, arrivalMeters: ARRIVAL_M,
        destinationEntrance: route.navigationDestinationEntrance || route.destinationEntrance
          || (destLoc ? { latitude: destLoc.latitude, longitude: destLoc.longitude } : null),
      });
      try {
        sessionStorage.setItem(ACTIVE_ROUTE_KEY, JSON.stringify({
          route, sourceLabel: routeSourceLabel || startSel?.label || '', destId: destSelRef.current?.id,
        }));
      } catch { /* session storage is optional */ }
      setNavInfo(null);
      setFilteredGps(null);
      setReroute(null);
      walkedTrailRef.current = [];
      spokenRef.current = { arrived: false, offPath: false, lastTurnKey: '' };
      if (voicePref.enabled) speakPhrase('start', voicePref.lang, { rate: voicePref.rate ?? 0.95 });
      rerouteCooldown.current = 0;
      setNavigating(true);
      navigatingRef.current = true;
      setFollowMe(true);
      setFitNonce((n) => n + 1);
      setSheet('half');
      wake.acquire();
      if (canUseLiveGps) startWatch();
    } catch (err) {
      console.error('[startNav] failed', err);
      setNotice(err?.message || 'Could not start navigation. Please try again.');
    }
  }

  function stopNav() {
    stopWatch();
    uiPendingRef.current = null;
    wake.release();
    stopSpeech();
    try { sessionStorage.removeItem(ACTIVE_ROUTE_KEY); } catch { /* ignore */ }
    tracker.current = null;
    navigatingRef.current = false;
    setNavigating(false);
    // Raw GPS and current-building state are intentionally kept: they describe the device,
    // not the active route. Only navigation-derived state is cleared here.
    walkedTrailRef.current = [];
    setFilteredGps(null); setNavInfo(null); setReroute(null); setGpsNote('');
  }

  async function retryGps() {
    if (!tracker.current) return;
    setLocatingMe(true);
    try {
      const { fix, warning } = await captureBestPosition();
      setRawGps(fix);
      posRef.current = fix;
      const building = observeBuilding(fix);
      const confidence = gpsConfidence(fix);
      setGpsState(classifyGpsState(building, confidence, gpsState));
      const r = tracker.current.update(fix);
      if (r.ok) {
        setFilterAccepted(true);
        setFilterReason('accepted');
        setGpsNote(warning || '');
        setFilteredGps({ ...r.position, accuracy: r.accuracy });
        setNavInfo(r);
      } else {
        setFilterAccepted(false);
        setFilterReason(r.reason);
        setGpsNote(gpsReasonNote(r.reason, fix.accuracy));
      }
    } catch (e) { setGpsNote(e.message || 'Could not get your position. Move outdoors and retry.'); }
    finally { setLocatingMe(false); }
  }

  async function routeFromMyLocation() {
    if (!destSel) { setNotice('Select a destination first.'); return; }
    if (!allRoutes.length) { setNotice('Published route data is not available on this device yet. Connect once to download it.'); return; }
    setGpsNote('');
    setLocatingMe(true);
    try {
      const { fix, warning } = await captureBestPosition();
      setRawGps(fix);
      posRef.current = fix;
      const building = observeBuilding(fix);
      const confidence = gpsConfidence(fix);
      setGpsState(classifyGpsState(building, confidence, gpsState));
      const destLoc = destSel.loc || locations.find((l) => l.locationId === destSel.id);
      if (!destLoc) { setNotice('Destination not found.'); return; }
      const match = findRecordedRouteFromPosition(allRoutes, fix, destLoc, { maxSnapM: 40 });
      if (!match) {
        setNotice('No recorded path starts within 40 m of your position. Stand at a building entrance or choose a start building; no path was invented.');
        return;
      }
      const pseudoRoute = {
        ...match,
        routeId: `recorded-${match.routeId}-${Date.now()}`,
        routeName: `${match.routeName}${match.reversed ? ' (recorded in reverse)' : ''}`,
        sourceLabel: 'My GPS position (recorded path)',
      };
      chooseRoute(pseudoRoute, pseudoRoute.sourceLabel);
      setNotice(warning || `Using the recorded path that starts near you (≈ ${formatDistance(match.distanceMeters)}). No geometry was invented.`);

    } catch (e) {
      const msg = e?.message || 'Could not get your position.';
      if (e?.code === 'poor_accuracy' || /accuracy/i.test(msg)) setGpsNote('GPS is weak right now. Prefer selecting a starting building.');
      else if (e?.code === 1 || /permission/i.test(msg)) setGpsNote('Location permission denied. Allow location access in your browser settings, then retry.');
      else setGpsNote(msg);
    }
    finally { setLocatingMe(false); }
  }

  function resetPlanning() {
    reqSeq.current++;
    stopNav();
    setRoutes(null); setSelected(null); selectedRef.current = null; setRouteSourceLabel(''); setRouteMsg(''); setNotice(''); setBusy(false); setConfirmNav(false);
  }

  async function syncPendingIssues() {
    try {
      const pending = await listPendingIssues();
      for (const item of pending) {
        try {
          await submitLocationIssue(item);
          await markIssueSynced(item.clientReportId);
        } catch {
          // keep pending; will retry on next online/app foreground
        }
      }
    } catch { /* IndexedDB unavailable */ }
  }

  useEffect(() => {
    syncPendingIssues();
    const onOnline = () => { syncPendingIssues(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  async function submitIssueReport() {
    setIssueBusy(true); setIssueErr(''); setIssueMsg('');
    const fix = rawGps || posRef.current || null;
    const nearest = nearestBuildings[0] || null;
    const report = {
      clientReportId: makeClientReportId(),
      category: issueForm.category,
      description: issueForm.description || '',
      latitude: fix?.latitude ?? null,
      longitude: fix?.longitude ?? null,
      accuracyM: fix?.accuracy ?? null,
      observedAt: fix?.capturedAt || new Date().toISOString(),
      nearestBuildingId: nearest?.locationId ?? null,
      nearestBuildingName: nearest?.name ?? null,
      nearestDistanceM: nearest?.distanceMeters ?? null,
      nearbyBuildings: nearestBuildings.slice(0, 5).map((b) => ({ locationId: b.locationId, name: b.name, distanceMeters: Math.round(b.distanceMeters) })),
      selectedSourceId: startSel?.id ?? null,
      selectedSourceName: startSel?.label ?? null,
      selectedDestinationId: destSel?.id ?? null,
      selectedDestinationName: destSel?.label ?? null,
      sourceMode,
      mapContext: { gpsState, mapType: 'current', navigating, selectedRouteId: selected?.routeId ?? null },
    };
    try {
      if (navigator.onLine) {
        await submitLocationIssue(report);
        setIssueMsg('Issue report submitted. Thank you ? an administrator can review it.');
      } else {
        await queueIssue(report);
        setIssueMsg('You are offline. The report was saved on this device and will be submitted automatically when you are back online.');
      }
      setIssueForm((f) => ({ ...f, description: '' }));
    } catch (e) {
      try {
        await queueIssue(report);
        setIssueMsg('Could not reach the server. The report was saved on this device and will retry when online.');
      } catch (qErr) {
        setIssueErr(e?.message || 'Could not submit or save the report.');
      }
    } finally { setIssueBusy(false); }
  }

  async function useMyLocation() {
    setGpsNote('');
    setLocatingMe(true);
    try {
      const { fix, warning } = await captureBestPosition();
      setRawGps(fix);
      posRef.current = fix;
      const building = observeBuilding(fix);
      const confidence = gpsConfidence(fix);
      setGpsState(classifyGpsState(building, confidence, gpsState));
      setSheet('half');
      setGpsNote(warning || '');
      // "Use my current location": choose the nearest building as the start.
      // "Use my current location": choose nearest building only when GPS is reliable and near campus.
      const nearest = (locationsRef.current || [])
        .filter((l) => Number.isFinite(l.latitude) && Number.isFinite(l.longitude))
        .sort((a, b) => haversine(fix, a) - haversine(fix, b))[0];
      resetPlanning();
      const accuracy = Number(fix?.accuracy);
      const tooInaccurate = !Number.isFinite(accuracy) || accuracy > 100;
      const dist = nearest ? Math.round(haversine(fix, nearest)) : null;
      const tooFar = Number.isFinite(dist) && dist > 1500;
      if (nearest) {
        setSourceMode('auto');
        setStartSel(itemFor(nearest));
        if (tooFar) {
          setNotice(`You seem far from campus (~${formatDistance(dist)}). Start set to ${nearest.name}. You can change it.`);
        } else if (tooInaccurate) {
          setNotice(`GPS is weak. Start set to ${nearest.name}. You can change it.`);
        } else {
          setNotice(`Start: ${nearest.name} (${formatDistance(dist)} away).`);
        }
      } else {
        setStartSel(null);
        setNotice('Could not detect a nearby building. Please select start manually.');
      }
    } catch (e) {
      const msg = e?.message || 'Could not get your location. Pick a starting building manually.';
      if (e?.code === 'poor_accuracy' || /accuracy/i.test(msg)) setGpsNote('GPS is weak right now. Prefer selecting a starting building.');
      else if (e?.code === 1 || /permission/i.test(msg)) setGpsNote('Location permission denied. Allow location access in your browser settings, then retry.');
      else setGpsNote(msg);
    }
    finally { setLocatingMe(false); }
  }

  function confirmReroute() {
    const candidate = reroute?.candidate;
    if (!candidate) return;
    const pseudoRoute = {
      routeId: `reroute-${Date.now()}`,
      routeName: `Verified path from your position to ${destSelRef.current?.label || 'your destination'}`,
      points: candidate.points,
      segments: candidate.segments,
      waypoints: [],
      distanceMeters: Math.round(candidate.distance),
      hasStairs: null, hasRamp: null, isCovered: null,
      reversed: false,
      sourceLabel: 'My GPS position',
    };
    setRouteSourceLabel('My GPS position');
    startNav(pseudoRoute);
    setNotice('Route corrected from your current GPS position. Follow the updated path.');
    if (voicePref.enabled) speakPhrase('routeCorrected', voicePref.lang, { rate: voicePref.rate ?? 0.95 });
  }

  async function findRoutes(overrides = {}) {
    if (!startSel || !destSel) return;
    const prefs = {
      avoidStairs: overrides.avoidStairs ?? avoidStairs,
      preferCovered: overrides.preferCovered ?? preferCovered,
      preferRamp: overrides.preferRamp ?? preferRamp,
    };
    const seq = ++reqSeq.current;
    setRoutes(null); setSelected(null); setRouteMsg(''); setNotice(''); stopNav();
    setRouteSourceLabel(startSel.label); setBusy(true); setSheet('half');
    try {
      const data = await getRoutes(startSel.id, destSel.id, prefs);
      if (seq !== reqSeq.current) return;
      // Recorded routes take priority; fall back to graph route(s) if available.
      let displayedRoutes = Array.isArray(data.items) ? data.items : (data.items?.items || []);
      const graphRoutes = Array.isArray(data.graphRoutes) ? data.graphRoutes : (data.graphRoute ? [data.graphRoute] : (data.items?.graphRoute ? [data.items.graphRoute] : []));
      const graphOptions = graphRoutes.filter(Boolean).map((gr, idx) => ({
        routeId: `graph-${gr.distance || 'net'}-${idx}`,
        routeName: graphRoutes.length > 1 ? `Connected route option ${idx + 1}` : 'Connected route',
        points: gr.geometry || [],
        segments: [gr.geometry || []],
        waypoints: gr.waypoints || [],
        navigationDestinationEntrance: gr.destinationEntrance || null,
        distanceMeters: gr.distance || 0,
        hasStairs: null,
        hasRamp: null,
        isCovered: null,
        reversed: false,
        directionality: 'bidirectional',
        sourceLabel: 'Verified walking network',
        isGraphRoute: true,
      }));

      if (!displayedRoutes.length && graphOptions.length) {
        displayedRoutes = graphOptions;
        setRouteMsg(data.message || 'Showing path(s) via verified walking network.');
      } else if (displayedRoutes.length > 0) {
        // Add only distinct graph alternatives (e.g. other side/circular path). Skip duplicates/same-path.
        const pathOverlap = (aPts, bPts) => {
          if (!aPts.length || !bPts.length) return 0;
          let shared = 0;
          for (const p of aPts) {
            if (bPts.some((q) => Math.abs((p.latitude||0)-(q.latitude||0)) < 0.00012 && Math.abs((p.longitude||0)-(q.longitude||0)) < 0.00012)) shared++;
          }
          return shared / Math.max(1, aPts.length);
        };
        for (const graphOption of graphOptions) {
          const gp = Array.isArray(graphOption.points) ? graphOption.points : [];
          const isDup = displayedRoutes.some((r) => {
            const rp = Array.isArray(r.points) ? r.points : [];
            if (!rp.length || !gp.length) return false;
            const sameDist = Math.abs((Number(r.distanceMeters)||0) - (Number(graphOption.distanceMeters)||0)) < 25;
            const overlapA = pathOverlap(gp, rp);
            const overlapB = pathOverlap(rp, gp);
            const sameShape = (overlapA > 0.75 && overlapB > 0.75 && sameDist);
            return sameShape;
          });
          if (!isDup) displayedRoutes = [...displayedRoutes, graphOption];
        }
        setRouteMsg(data.message || (data.offline ? 'Showing verified routes saved on this device (offline).' : ''));
      }

      const normalized = displayedRoutes.map((r) => normalizeRoute(r) || r).filter(Boolean);
      // Deduplicate repeated routes (same route id or same path signature).
      const seen = new Set();
      const sigOf = (r) => {
        const pts = Array.isArray(r?.points) ? r.points : [];
        const a = pts[0]; const b = pts[pts.length - 1];
        const key = [Number(r?.distanceMeters)||0, pts.length,
          a?.latitude?.toFixed?.(5), a?.longitude?.toFixed?.(5), b?.latitude?.toFixed?.(5), b?.longitude?.toFixed?.(5)].join('|');
        return key;
      };
      const overlap = (aPts, bPts) => {
        if (!aPts.length || !bPts.length) return 0;
        let shared = 0;
        for (const p of aPts) {
          if (bPts.some((q) => Math.abs((p.latitude||0)-(q.latitude||0)) < 0.00012 && Math.abs((p.longitude||0)-(q.longitude||0)) < 0.00012)) shared++;
        }
        return shared / Math.max(1, aPts.length);
      };
      const deduped = [];
      for (const r of normalized) {
        const idKey = String(r?.routeId ?? '');
        const sig = sigOf(r);
        const pts = Array.isArray(r?.points) ? r.points : [];
        const isDup = (idKey && seen.has('id:'+idKey)) || seen.has('sig:'+sig) || deduped.some((x) => {
          const xp = Array.isArray(x?.points) ? x.points : [];
          const sameDist = Math.abs((Number(x?.distanceMeters)||0) - (Number(r?.distanceMeters)||0)) < 25;
          return sameDist && overlap(pts, xp) > 0.75 && overlap(xp, pts) > 0.75;
        });
        if (isDup) continue;
        if (idKey) seen.add('id:'+idKey);
        seen.add('sig:'+sig);
        deduped.push(r);
      }
      // Apply client-side preference ordering as a safety net (backend also orders).
      const prefRank = (r) => (
        (prefs.avoidStairs && r?.hasStairs === true ? 10 : 0) +
        (prefs.preferRamp && r?.hasRamp === true ? -1 : 0) +
        (prefs.preferCovered && r?.isCovered === true ? -1 : 0)
      );
      deduped.sort((a,b) => prefRank(a)-prefRank(b) || ((Number(a.distanceMeters)||0)-(Number(b.distanceMeters)||0)));

      setRoutes(deduped);
      if (deduped.length > 0) {
        const first = deduped[0];
        // Auto-select when only one option; otherwise let user choose (multi-route suggestion).
        if (deduped.length === 1) {
          setSelected(first);
          selectedRef.current = first;
          setRouteSourceLabel(startSel?.label || first.sourceLabel || '');
        } else {
          setSelected(null);
          selectedRef.current = null;
          setRouteSourceLabel(startSel?.label || '');
          setRouteMsg((m) => m || 'Multiple routes found. Pick your preferred option.');
        }
      }
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('from', String(startSel.id));
        url.searchParams.set('to', String(destSel.id));
        window.history.replaceState({}, '', url);
      } catch { /* ignore */ }
    } catch (e) {
      if (seq === reqSeq.current) setRouteMsg(e.message);
    } finally {
      if (seq === reqSeq.current) setBusy(false);
    }
  }

  function chooseRoute(r, sourceLabel = '') {
    stopNav();
    const route = normalizeRoute(r) || r;
    setSelected(route);
    selectedRef.current = route;
    setRouteSourceLabel(sourceLabel || route?.sourceLabel || startSel?.label || '');
    setNotice('');
    setSheet('half');
  }

  async function copyShareLink() {
    if (!startSel || !destSel) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('from', String(startSel.id));
      url.searchParams.set('to', String(destSel.id));
      window.history.replaceState({}, '', url);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url.toString());
        setNotice('Shareable link copied. Anyone can open this route plan (public, no login).');
      } else {
        setNotice(`Share this link: ${url.toString()}`);
      }
    } catch {
      setNotice('Could not copy the link automatically. Copy the address bar URL instead.');
    }
  }

  function chooseDestination(loc) {
    resetPlanning();
    setDestSel(itemFor(loc));
    setDetailsId(null);
    setBrowseMode(false);
    setSheet('half');
  }

  function navigateFromDetails(id) {
    const loc = locations.find((l) => l.locationId === id);
    if (loc) chooseDestination(loc);
  }

  const sameChoice = startSel && destSel && String(startSel.id) === String(destSel.id);
  const canFind = startSel && destSel && !sameChoice && !busy;
  useEffect(() => {
    if (!autoFindRef.current) return;
    if (startSel && destSel && !sameChoice && !busy && !routes && !selected && !navigating) {
      autoFindRef.current = false;
      setConfirmNav(false);
      findRoutes();
    }
  }, [startSel?.id, destSel?.id, sameChoice, busy, !!routes, !!selected, navigating]);
  const selectedHasGap = selected ? splitAtTimeGaps(selected.points || []).length > 1 : false;
  const remainingRoute = useMemo(() => {
    if (!navigating || !selected || !navInfo?.projected || !Array.isArray(selected.points) || selected.points.length < 2) return null;
    const idx = Math.max(0, Math.min((selected.points.length - 2), navInfo.segment ?? navInfo.pointIndex ?? 0));
    const rest = selected.points.slice(idx + 1).map((p) => ({ latitude: p.latitude, longitude: p.longitude }));
    const pts = [navInfo.projected, ...rest];
    return pts.length >= 2 ? { ...selected, points: pts, segments: null } : null;
  }, [navigating, selected, navInfo?.projected, navInfo?.segment, navInfo?.pointIndex]);
  const destLoc = destSel?.loc || locations.find((l) => l.locationId === destSel?.id);
  const upcomingWaypoints = (() => {
    if (!selected || !navInfo) return [];
    const segment = navInfo.segment ?? 0;
    const points = selected.points || [];
    return (selected.waypoints || []).map((w) => {
      const loc = locations.find((l) => l.locationId === w.locationId);
      if (!loc) return null;
      let best = Infinity;
      points.forEach((p) => {
        const d = Math.hypot(p.latitude - loc.latitude, p.longitude - loc.longitude);
        if (d < best) best = d;
      });
      const idx = points.findIndex((p) => Math.hypot(p.latitude - loc.latitude, p.longitude - loc.longitude) === best);
      return idx > segment ? { ...w, name: w.name || loc.name, idx } : null;
    }).filter(Boolean).sort((a, b) => a.idx - b.idx);
  })();
  const nextWaypoint = upcomingWaypoints.length ? upcomingWaypoints[0].name : (destSel?.label || null);

  const sortedRoutes = (routes || []).slice().sort((a, b) => (
    routeSort === 'shortest'
      ? (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity) || a.routeId - b.routeId
      : 0
  ));
  // Accessibility-first filter: only remove routes explicitly recorded as having
  // stairs. NULL means "not verified" and is never treated as "no stairs".
  const visibleRoutes = avoidStairs ? sortedRoutes.filter((r) => r.hasStairs !== true) : sortedRoutes;
  const stairsFilteredCount = sortedRoutes.length - visibleRoutes.length;
  const categories = ['All', ...Array.from(new Set(locations.map((l) => l.category || inferCategory(l)))).sort()];
  const visible = locations.filter((l) => category === 'All' || (l.category || inferCategory(l)) === category);

  const nearestBuildings = useMemo(() => {
    if (!rawGps || !Number.isFinite(rawGps.latitude) || !Number.isFinite(rawGps.longitude)) return [];
    return (locations || [])
      .filter((l) => Number.isFinite(l.latitude) && Number.isFinite(l.longitude))
      .map((l) => ({ ...l, distanceMeters: haversine(rawGps, l) }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 5);
  }, [locations, rawGps]);

  // Auto mode: keep source set to nearest verified building when a reliable fix is available.
  useEffect(() => {
    if (sourceMode !== 'auto' || navigating) return;
    const nearest = nearestBuildings[0];
    if (!nearest) return;
    const confidence = gpsConfidence(rawGps);
    if (confidence === 'unavailable' || confidence === 'stale') return;
    // Even if far/inaccurate, pick nearest building so navigation can proceed.
    setStartSel((prev) => (prev && String(prev.id) === String(nearest.locationId) ? prev : itemFor(nearest)));
  }, [sourceMode, navigating, nearestBuildings, rawGps]);
  const detailsOpen = detailsId != null;
  // These remain separate: the suggestion describes where the device is; only the
  // user's explicit choice (`startSel`) is used as a building-to-building source.
  const sourceInfo = navigationSource(startSel, currentBuilding);
  const buildingStatus = formatBuildingStatus(currentBuilding);
  const suggestedBuilding = sourceInfo.buildingSuggestion?.buildingId
    ? locations.find((l) => String(l.locationId) === String(sourceInfo.buildingSuggestion.buildingId))
    : null;
  const suggestionIsApproximate = sourceInfo.buildingSuggestion?.status === 'approximate';
  const navSourceLabel = routeSourceLabel || startSel?.label || '—';
  // GPS course while moving (>1 m/s), otherwise device orientation; no cone if neither.
  const headingInfo = chooseHeading(rawGps, compass.heading);

  const buildingDirectory = () => (
    <div>
      <div className="chip-row" role="group" aria-label="Filter by category">
        {categories.map((c) => (
          <button key={c} type="button" className={`chip-btn${category === c ? ' active' : ''}`} onClick={() => setCategory(c)}>
            {{ All:'🗂️', Academic:'🎓', Library:'📚', Food:'🍽️', Admin:'🏛️', Sports:'⚽', Other:'📍' }[c] || '📍'} {c}
          </button>
        ))}
      </div>
      {locations.length === 0 && !loadError && (
        <div className="skeleton-list">{[1,2,3].map((i) => <div key={i} className="skeleton-card" />)}</div>
      )}
      {locations.length > 0 && visible.length === 0 && (
        <div className="empty-state">
          <div className="empty-icon">🏢</div>
          <div>No buildings in this category yet.</div>
        </div>
      )}
      <div className="building-list">
        {visible.map((l) => (
          <button
            key={l.locationId}
            type="button"
            className="building-card"
            onClick={() => {
              setDetailsId(l.locationId);
              setLanded(true);
              setSheet('half');
            }}
          >
            <b>{l.name}</b>
            <span>{inferCategory(l)}{l.description ? ` · ${l.description.slice(0, 80)}${l.description.length > 80 ? '…' : ''}` : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const sheetBody = () => {
    if (detailsOpen) {
      return (
        <LocationDetails
          locationId={detailsId}
          fallbackLocation={locations.find((l) => String(l.locationId) === String(detailsId)) || null}
          onNavigate={navigateFromDetails}
          onClose={() => setDetailsId(null)}
        />
      );
    }

    if (browseMode) {
      return (
        <div className="stack">
          <div className="sheet-head">
            <div>
              <div className="sheet-title">Explore campus buildings</div>
              <div className="sheet-sub">Choose a place to view its photo, information and directions.</div>
            </div>
            <button type="button" className="icon ghost" onClick={() => { setBrowseMode(false); setLanded(false); }} aria-label="Back to welcome screen">←</button>
          </div>
          {buildingDirectory()}
        </div>
      );
    }

    if (!landed) {
      return (
        <>
          <div className="hero">
            <div className="hero-photo-wrap">
              <img className="hero-photo" src="/campus-drone.jpg" alt="Aerial view of SMVITM campus, Bantakal" />
            </div>
            <div>
              <h2 style={{ marginBottom: 4 }}>Find your way around campus</h2>
              <p style={{ margin: 0 }}>Pick a place and follow the route.</p>
            </div>
            <div className="hero-actions">
              <button type="button" className="hero-main" onClick={() => { setPlannerMode('quick'); setLanded(true); setSheet('half'); setConfirmNav(false); }}>Plan a walk</button>
              <button type="button" onClick={() => nav('/buildings')}>Browse buildings</button>
            </div>
          </div>
          <div className="stack sm">
            <label htmlFor="landing-search">Where to?</label>
            <SearchBox
              id="landing-search"
              value={destSel}
              onSelect={async (item) => {
                if (!item) return;
                resetPlanning();
                setDestSel(item);
                setLanded(true);
                setSheet('half');
                setPlannerMode('quick');
                setSourceMode('auto');
                setConfirmNav(false);
                autoFindRef.current = true;
                // Auto-detect current location as start (user gesture from selection).
                setTimeout(() => { useMyLocation(); }, 0);
              }}
              fetchItems={fetchSuggestions}
              placeholder="Search a building..."
            />
            {destLoc && (
              <div className="loc-card">
                <div className="loc-card-body">
                  <div className="loc-card-name">{destLoc.name}</div>
                  {destLoc.description && <div className="loc-card-desc">{destLoc.description}</div>}
                </div>
              </div>
            )}
          </div>
        </>
      );
    }

    return (
      <div className="stack">
        <div className="sheet-head">
          <div>
            <div className="sheet-title">{selected ? 'Route' : navigating ? 'Navigating' : 'Plan your walk'}</div>
            <div className="sheet-sub">SMVITM campus</div>
          </div>
          {!navigating && !selected && (
            <button type="button" className="icon ghost" onClick={() => setLanded(false)} aria-label="Home">⌂</button>
          )}
        </div>

        {confirmNav && destSel && !selected && !navigating && plannerMode === 'full' && (
          <div className="panel-card stack sm" style={{ marginBottom: 12, padding: 14, border: '1px solid #cfe0f5', borderRadius: 14, background: '#f7fbff' }}>
            <div className="section-title" style={{ margin: 0 }}>Confirm route</div>
            <div style={{ fontSize: 14 }}><strong>To:</strong> {destSel.label}</div>
            <div style={{ fontSize: 14 }}><strong>From:</strong> {startSel?.label || (locatingMe ? 'Detecting location...' : 'Choose start')}</div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="primary" style={{ width: 'auto' }} disabled={!startSel || !destSel || busy} onClick={() => { setConfirmNav(false); findRoutes(); }}>{busy ? 'Finding...' : 'Show routes'}</button>
              <button type="button" style={{ width: 'auto' }} disabled={locatingMe} onClick={useMyLocation}>{locatingMe ? 'Detecting...' : 'Use my location'}</button>
              <button type="button" style={{ width: 'auto' }} onClick={() => setConfirmNav(false)}>Change</button>
            </div>
          </div>
        )}

        {issueOpen && (
          <div className="panel-card stack sm" style={{ marginBottom: 12, padding: 14, border: '1px solid #f0d6d6', borderRadius: 14, background: '#fffafb' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
              <div className="section-title" style={{ margin: 0 }}>Report navigation issue</div>
              <button type="button" className="link" onClick={() => setIssueOpen(false)}>Close</button>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>Captures GPS, nearest-building result, selected source/destination, and map context. Submitted only when you confirm. Admins/superadmins are notified.</div>
            <label>Issue category
              <select value={issueForm.category} onChange={(e) => setIssueForm((f) => ({ ...f, category: e.target.value }))}>
                <option>Incorrect nearest-building selection</option>
                <option>Incorrect distance</option>
                <option>GPS ambiguity</option>
                <option>Unstable building selection</option>
                <option>Incorrect building coordinates</option>
                <option>Missing reference point</option>
                <option>Incorrect graph connection</option>
                <option>Other</option>
              </select>
            </label>
            <label>Explanation (optional)
              <textarea rows={3} maxLength={4000} value={issueForm.description} onChange={(e) => setIssueForm((f) => ({ ...f, description: e.target.value }))} placeholder="Describe what seems wrong..." />
            </label>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="primary" style={{ width: 'auto' }} disabled={issueBusy} onClick={submitIssueReport}>{issueBusy ? 'Submitting?' : 'Submit issue report'}</button>
              <button type="button" style={{ width: 'auto' }} onClick={() => {
                const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
                if (!SR) { setIssueErr('Voice dictation is not supported in this browser.'); return; }
                try {
                  const rec = new SR(); rec.lang = 'en-IN'; rec.interimResults = false; rec.maxAlternatives = 1;
                  rec.onresult = (ev) => { const text = ev?.results?.[0]?.[0]?.transcript || ''; if (text) setIssueForm((f) => ({ ...f, description: (f.description ? f.description + ' ' : '') + text })); };
                  rec.onerror = () => setIssueErr('Voice dictation failed. You can type the explanation instead.');
                  rec.start();
                  setIssueMsg('Listening for dictation...');
                } catch { setIssueErr('Voice dictation could not start.'); }
              }}>Dictate</button>
            </div>
            {issueErr && <div className="alert error">{issueErr}</div>}
            {issueMsg && <div className="alert info">{issueMsg}</div>}
            <div className="muted" style={{ fontSize: 11 }}>
              {rawGps ? `GPS: ${Number(rawGps.latitude).toFixed(6)}, ${Number(rawGps.longitude).toFixed(6)} (?${Math.round(rawGps.accuracy || 0)} m)` : 'GPS: not available'}{nearestBuildings[0] ? ` ? Nearest: ${nearestBuildings[0].name} (${formatDistance(nearestBuildings[0].distanceMeters)})` : ''}
            </div>
          </div>
        )}

        {!selected && !navigating && plannerMode === 'quick' && (
          <>
            <div className="panel-card stack sm" style={{ marginBottom: 12, padding: 16, border: '1px solid #dbe5f2', borderRadius: 14, background: '#fbfdff' }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                <div>
                  <div className="section-title" style={{ margin: 0 }}>Plan a walk</div>
                  <div className="muted" style={{ fontSize: 12 }}>Pick destination. Start is auto-detected.</div>
                </div>
                <button type="button" className="link" onClick={() => setPlannerMode('full')}>Full navigation</button>
              </div>

              <label htmlFor="dest-quick" style={{ fontWeight: 600 }}>Where to?</label>
              <SearchBox
                id="dest-quick"
                value={destSel}
                onSelect={async (item) => {
                  if (!item) return;
                  resetPlanning();
                  setDestSel(item);
                  setSourceMode('auto');
                  setConfirmNav(false);
                  autoFindRef.current = true;
                  setTimeout(() => { useMyLocation(); }, 0);
                }}
                fetchItems={fetchSuggestions}
                placeholder="Search destination..."
              />

              <label style={{ fontWeight: 600, marginTop: 4 }}>Start (auto-detected)</label>
              <select
                className="building-select"
                aria-label="Choose starting building"
                value={startSel?.id != null ? String(startSel.id) : ''}
                onChange={(e) => { resetPlanning(); setSourceMode('manual'); const loc = locations.find((l) => String(l.locationId) === e.target.value); setStartSel(loc ? itemFor(loc) : null); }}
              >
                <option value="">{locatingMe ? 'Detecting current location?' : 'Select starting building?'}</option>
                {[...locations].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((l) => <option key={l.locationId} value={String(l.locationId)}>{l.name}</option>)}
              </select>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="secondary" style={{ width: 'auto' }} disabled={locatingMe} onClick={useMyLocation}>{locatingMe ? 'Detecting?' : 'Use current location'}</button>
                <button type="button" className="primary" style={{ width: 'auto' }} disabled={!startSel || !destSel || busy} onClick={() => { setConfirmNav(false); findRoutes(); }}>{busy ? 'Finding routes?' : 'Show routes'}</button>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {startSel ? `Start: ${startSel.label}` : 'Start will be auto-detected from GPS when available.'} {destSel ? ` ? Destination: ${destSel.label}` : ''}
              </div>
            </div>
          </>
        )}

        {!selected && !navigating && plannerMode === 'full' && (
          <>
            <div className="panel-card stack sm" style={{ marginBottom: 12, padding: 14, border: '1px solid #dbe5f2', borderRadius: 14, background: '#fbfdff' }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                <div className="section-title" style={{ margin: 0 }}>Source</div>
                {sourceMode === 'auto' ? <span className="chip blue">Auto: nearest</span> : <span className="chip">Manual</span>}
              </div>
              <label htmlFor="start-search" style={{ fontWeight: 600 }}>Starting building</label>
              <select
                id="start-select"
                className="building-select" style={{ marginBottom: 6 }}
                aria-label="Choose starting building from list"
                value={startSel?.id != null ? String(startSel.id) : ''}
                onChange={(e) => { resetPlanning(); setSourceMode('manual'); const loc = locations.find((l) => String(l.locationId) === e.target.value); setStartSel(loc ? itemFor(loc) : null); if (loc) setSheet('half'); }}
              >
                <option value="">Select a starting building?</option>
                {[...locations].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((l) => <option key={l.locationId} value={String(l.locationId)}>{l.name}</option>)}
              </select>
              <SearchBox
                id="start-search"
                value={startSel}
                onSelect={(item) => { resetPlanning(); setSourceMode('manual'); setStartSel(item); if (item) setSheet('half'); }}
                fetchItems={fetchSuggestions}
                placeholder="Search starting point?"
              />
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="secondary"
                  style={{ flex: 1, fontSize: 13 }}
                  onClick={useMyLocation}
                  disabled={locatingMe}
                >
                  {locatingMe ? 'Detecting location...' : 'Use my current location'}
                </button>
                {sourceMode === 'manual' && (
                  <button
                    type="button"
                    style={{ fontSize: 13 }}
                    onClick={() => { setSourceMode('auto'); setNotice('Automatic nearest-building detection restored.'); }}
                  >
                    Use automatic
                  </button>
                )}
              </div>
              <p className="muted" style={{ marginTop: 6, fontSize: 12 }}>
                {sourceMode === 'auto'
                  ? 'Start is auto-detected from GPS when reliable. You can change it anytime.'
                  : 'Manual start selected. It will not be overwritten automatically.'}
              </p>
              {rawGps && nearestBuildings.length > 0 && (() => {
                const confidence = gpsConfidence(rawGps);
                const accuracy = Number(rawGps?.accuracy);
                const unreliable = confidence === 'unavailable' || confidence === 'stale' || confidence === 'low' || (Number.isFinite(accuracy) && accuracy > 100);
                const farFromCampus = Number.isFinite(nearestBuildings[0].distanceMeters) && nearestBuildings[0].distanceMeters > 1500;
                if (unreliable || farFromCampus) {
                  return (
                    <div className="alert warn" style={{ marginTop: 8 }}>
                      <div style={{ fontWeight: 600 }}>Current location is not reliable enough</div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>
                        {farFromCampus
                          ? `Detected location is far from campus (about ${formatDistance(nearestBuildings[0].distanceMeters)} from the nearest building).`
                          : `GPS accuracy is low (${Number.isFinite(accuracy) ? `?${Math.round(accuracy)} m` : 'unknown'}).`}
                        {' '}Please select your starting building manually.
                      </div>
                    </div>
                  );
                }
                return (
                  <div className="loc-card" style={{ marginTop: 8 }}>
                    <div className="loc-card-body">
                      <div className="loc-card-name" style={{ fontSize: 13 }}>
                        Nearest building: {nearestBuildings[0].name} (about {formatDistance(nearestBuildings[0].distanceMeters)} away)
                      </div>
                      <div className="loc-card-desc">
                        {nearestBuildings.slice(1, 4).map((b) => `${b.name} (${formatDistance(b.distanceMeters)})`).join(' ? ')}
                      </div>
                      <div className="loc-card-desc mono" style={{ fontSize: 11 }}>
                        {formatFixLine(rawGps)} ? confidence: {confidence}
                      </div>
                      <div className="loc-card-desc" style={{ fontSize: 12 }}>
                        {sourceMode === 'auto' ? 'Start is set to the nearest verified building.' : 'Manual start selected.'}
                      </div>
                    </div>
                  </div>
                );
              })()}
              {!rawGps && (
                <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>
                  No GPS fix yet. Use current location or choose a starting building manually.
                </div>
              )}
            </div>

            <div className="panel-card stack sm" style={{ marginBottom: 12, padding: 14, border: '1px solid #dbe5f2', borderRadius: 14, background: '#fbfdff' }}>
              <div className="section-title" style={{ margin: 0 }}>Destination</div>
              <label htmlFor="dest-search" style={{ fontWeight: 600 }}>Destination building</label>
              <select
                id="dest-select"
                className="building-select" style={{ marginBottom: 6 }}
                aria-label="Choose destination from list"
                value={destSel?.id != null ? String(destSel.id) : ''}
                onChange={(e) => { resetPlanning(); const loc = locations.find((l) => String(l.locationId) === e.target.value); setDestSel(loc ? itemFor(loc) : null); if (loc) setSheet('half'); }}
              >
                <option value="">Select a destination…</option>
                {[...locations].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((l) => <option key={l.locationId} value={String(l.locationId)}>{l.name}</option>)}
              </select>
              <SearchBox
                id="dest-search"
                value={destSel}
                onSelect={(item) => { resetPlanning(); setDestSel(item); if (item) setSheet('half'); }}
                fetchItems={fetchSuggestions}
                placeholder="Search destination…"
              />
            </div>

            <button type="button" className="secondary block" onClick={() => { setSuggestOpen(true); setSuggestNearby([]); }} style={{ fontSize: 13 }}>
              ➕ Add a missing place
            </button>

            {sameChoice && <div className="alert warn">Start and destination must be different.</div>}

            <button type="button" className="primary" disabled={!canFind} onClick={findRoutes}>
              {busy ? 'Searching…' : 'Find routes'}
            </button>

            {destSel && (
              <button type="button" onClick={routeFromMyLocation} style={{ width: 'auto' }} disabled={locatingMe || allRoutes.length === 0}>
                📍 Route from my current location
              </button>
            )}
            {destSel && allRoutes.length === 0 && (
              <p className="muted" style={{ fontSize: 12 }}>Route-from-GPS needs published route data. Connect once to download it.</p>
            )}

            {destLoc && !routes && (
              <div className="loc-card">
                {destLoc.imageUrl
                  ? <img className="loc-card-img" src={destLoc.imageUrl} alt={destLoc.name} onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  : <div className="loc-card-img-placeholder">🏢</div>}
                <div className="loc-card-body">
                  <div className="loc-card-name">{destLoc.name}</div>
                  {destLoc.description && <div className="loc-card-desc">{destLoc.description}</div>}
                  <button type="button" className="secondary" style={{ marginTop: 9, width: '100%', fontSize: 13 }} onClick={() => setDetailsId(destLoc.locationId)}>
                    View photos & details
                  </button>
                </div>
              </div>
            )}

            {!routes && (
              <div>
                <div className="section-title" style={{ marginBottom: 8 }}>Campus buildings</div>
                <div className="chip-row" role="group" aria-label="Filter by category">
                  {categories.map((c) => (
                    <button key={c} type="button" className={`chip-btn${category === c ? ' active' : ''}`} onClick={() => setCategory(c)}>{{ All:'🗂️', Academic:'🎓', Library:'📚', Food:'🍽️', Admin:'🏛️', Sports:'⚽', Other:'📍' }[c] || '📍'} {c}</button>
                  ))}
                </div>
                {locations.length === 0 && !loadError && (
                  <div className="skeleton-list">{[1,2,3].map((i) => <div key={i} className="skeleton-card" />)}</div>
                )}
                {locations.length > 0 && visible.length === 0 && (
                  <div className="empty-state">
                    <div className="empty-icon">🏢</div>
                    <div>No buildings in this category yet.</div>
                  </div>
                )}
                <div className="building-list">
                  {visible.map((l) => (
                    <button key={l.locationId} type="button" className="building-card" onClick={() => { setDetailsId(l.locationId); setSheet('half'); }}>
                      <b>{l.name}</b>
                      <span>{l.category || inferCategory(l)}{l.description ? ` · ${l.description.slice(0, 80)}${l.description.length > 80 ? '…' : ''}` : ''}</span>
                    </button>
                  ))}
                </div>              </div>
            )}
          </>
        )}

        {routeMsg && <div className="alert info">{routeMsg}</div>}

        {busy && (
          <div className="skeleton-list">{[1,2].map((i) => <div key={i} className="skeleton-card" />)}</div>
        )}
        {routes && !selected && !navigating && (
          <div>
            <div className="section-title" style={{ marginBottom: 8 }}>
              {routes.length} route option{routes.length === 1 ? '' : 's'}
            </div>
            <div className="sort-row" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <button type="button" className={routeSort === 'recommended' ? 'secondary' : ''} onClick={() => { setRouteSort('recommended'); findRoutes({ avoidStairs, preferCovered, preferRamp }); }}>Recommended</button>
              <button type="button" className={routeSort === 'shortest' ? 'secondary' : ''} onClick={() => { setRouteSort('shortest'); findRoutes({ avoidStairs, preferCovered, preferRamp }); }}>Shortest</button>
              <button type="button" className={avoidStairs ? 'secondary' : ''} onClick={() => { const v = !avoidStairs; setAvoidStairs(v); findRoutes({ avoidStairs: v, preferCovered, preferRamp }); }}>Avoid stairs</button>
              <button type="button" className={preferCovered ? 'secondary' : ''} onClick={() => { const v = !preferCovered; setPreferCovered(v); findRoutes({ avoidStairs, preferCovered: v, preferRamp }); }}>Prefer covered</button>
              <button type="button" className={preferRamp ? 'secondary' : ''} onClick={() => { const v = !preferRamp; setPreferRamp(v); findRoutes({ avoidStairs, preferCovered, preferRamp: v }); }}>Prefer ramp</button>
              <button type="button" onClick={copyShareLink}>Share link</button>
            </div>
            {(avoidStairs || preferCovered || preferRamp) && (
              <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                Preferences applied. Routes marked "not verified" may still appear.
                {avoidStairs && stairsFilteredCount > 0 ? ` ${stairsFilteredCount} stairs route${stairsFilteredCount === 1 ? '' : 's'} hidden.` : ''}
              </div>
            )}
            <p className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
              Pick a route that fits you (stairs/covered/ramp when verified). GPS-recorded routes only.
            </p>
            {visibleRoutes.length > 1 && (
              <div className="muted" style={{ fontSize: 11, marginBottom: 8, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <span style={{color:'#1e8e3e', fontWeight:600}}>Near</span>
                <span style={{color:'#b45309', fontWeight:600}}>Medium</span>
                <span style={{color:'#dc2626', fontWeight:600}}>Far</span>
                <span>(by distance)</span>
              </div>
            )}
            <div className="route-list">
              {visibleRoutes.map((r) => {
                const ds = visibleRoutes.map((x) => Number(x?.distanceMeters)).filter((n) => Number.isFinite(n) && n > 0);
                const minD = ds.length ? Math.min(...ds) : 0;
                const d = Number(r?.distanceMeters);
                const diff = (Number.isFinite(d) && minD > 0) ? (d - minD) : 0;
                const ratio = (Number.isFinite(d) && minD > 0) ? (d / minD) : 1;
                // Use both absolute and relative difference; small differences should not be called Far.
                const isNear = !Number.isFinite(d) || !ds.length || minD <= 0 || d === minD || diff <= 40 || ratio <= 1.10;
                const isMedium = !isNear && (diff <= 120 || ratio <= 1.30);
                const color = isNear ? '#1e8e3e' : (isMedium ? '#b45309' : '#dc2626');
                const label = isNear ? 'Near' : (isMedium ? 'Medium' : 'Far');
                return (
                <button key={r.routeId} type="button" className={`route-card${selected?.routeId === r.routeId ? ' selected' : ''}`} onClick={() => chooseRoute(r)}>
                  <div className="route-card-name" style={{ alignItems: 'flex-start' }}>
                    <span className={r.isGraphRoute ? 'chip amber' : 'chip green'}>{r.isGraphRoute ? 'Connected' : 'Recorded'}</span>
                    {/* reversed hidden: all routes are bidirectional */}
                    <span style={{ color, fontWeight: 700 }}>{r.routeName}</span>
                    <span className="chip" style={{ marginLeft: 'auto', borderColor: color, color }}>{label}</span>
                  </div>
                  <RouteFacts route={r} />
                </button>
              );})}
            </div>
            {visibleRoutes.length === 0 && (
              <div className="empty-card">
                <div className="empty-title">No route without stairs is recorded for this pair.</div>
                <div className="empty-sub">Turn off the accessibility filter to see all verified routes, or ask an administrator to record an accessible path.</div>
              </div>
            )}
            {routes.length === 0 && (
              <div className="empty-card">
                <div className="empty-icon">🗺️</div>
                <div className="empty-title">No recorded route found.</div>
                <div className="empty-sub">Try a different start or use your location.</div>
                <div className="empty-actions">
                  <button type="button" className="secondary" onClick={() => setSuggestOpen(true)}>Suggest place</button>
                  <button type="button" className="secondary" onClick={() => { setStartSel(null); setNotice('Choose a different start.'); }}>Change start</button>
                  <button type="button" onClick={useMyLocation} disabled={locatingMe}>{locatingMe ? 'Detecting…' : 'Use my location'}</button>
                </div>
              </div>
            )}
          </div>
        )}

        {selected && !navigating && (
          <div className="stack sm">
            {navInfo?.arrived ? (
              <div className="arrived-screen">
                <div className="arrived-icon">🎉</div>
                <div className="arrived-title">You've arrived! 🎉</div>
                <div className="arrived-sub">Great walk — welcome to {destLoc?.name || destSel?.label}</div>
                <button type="button" className="primary" style={{ marginTop: 14 }} onClick={() => { stopNav(); setSelected(null); setRoutes(null); setNotice(''); }}>
                  Plan another route
                </button>
              </div>
            ) : (
              <>
                <div className="route-card selected">
                  <div className="route-card-name">{selected.routeName}</div>
                  <RouteFacts route={selected} detailed />
                  <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                    Start: {navSourceLabel} · Total route: {formatDistance(selected.distanceMeters)}
                  </div>
                  {Array.isArray(selected.waypoints) && selected.waypoints.filter((w) => w?.name && w.name !== startSel?.label && w.name !== destSel?.label).length > 0 && (<div className="muted" style={{ fontSize: 12, marginTop: 6 }}><strong>Landmarks on this route:</strong> {selected.waypoints.filter((w) => w?.name && w.name !== startSel?.label && w.name !== destSel?.label).map((w) => w.name).join(' -> ')}</div>)}
                </div>
                {selectedHasGap && (
                  <div className="alert warn">
                    This recorded route has a GPS gap. The line is intentionally broken there — follow the visible path on site.
                  </div>
                )}
                <button type="button" className="primary" onClick={() => startNav()}>Start navigation</button>
                {gpsNote && <div className="alert warn">{gpsNote}</div>}
                <button type="button" onClick={() => { stopNav(); setSelected(null); }}>Choose another route</button>
              </>
            )}
          </div>
        )}

        {navigating && selected && (
          <div className="stack sm nav-compact">
            {navInfo?.arrived ? (
              <div className="arrived-screen">
                <div className="arrived-icon">OK</div>
                <div className="arrived-title">You've arrived!</div>
                <div className="arrived-sub">Welcome to {destLoc?.name || destSel?.label}. You followed a recorded campus route.</div>
                <div className="arrived-actions">
                  <button type="button" className="primary" onClick={() => { stopNav(); setSelected(null); setRoutes(null); setNotice(''); }}>Plan another route</button>
                  <button type="button" className="secondary" onClick={() => { setIssueOpen(true); setIssueForm((f) => ({ ...f, category: 'Other issue', description: `Route feedback (${selected?.routeName || 'route'}): ` })); }}>Rate / Report issue</button>
                </div>
              </div>
            ) : navCollapsed ? (
              <div className="nav-hero" style={{padding:10}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                  <div style={{fontWeight:700, flex:1}}>{destSel?.label || destLoc?.name || 'Navigating'}</div>
                  <div style={{fontSize:12, color:'#555'}}>{navInfo ? `${formatDistance(navInfo.remainingMeters)} left` : ''}</div>
                  <button type="button" className="secondary" style={{width:'auto', minHeight:34, padding:'6px 10px'}} onClick={() => { setNavCollapsed(false); setSheet('half'); }}>Show panel</button>
                </div>
              </div>
            ) : (
              <>
                {(() => {
                  const acc = Number(rawGps?.accuracy);
                  const poorGps = !Number.isFinite(acc) || acc > 35;
                  const indoorsLike = poorGps || navInfo?.weakSignal || (navInfo?.offPath && acc > 25);
                  const next = navCue?.next;
                  const nextLabel = next?.label || ({straight:'Continue straight',slight_right:'Bear right',slight_left:'Bear left',right:'Turn right',left:'Turn left',sharp_right:'Sharp right',sharp_left:'Sharp left',arrive:'Arrive at destination',start:'Follow the route'})[next?.type] || 'Follow the blue route line';
                  const nearTurn = next && next.type !== 'arrive' && next.type !== 'straight' && Number.isFinite(navCue?.distanceToNext) && navCue.distanceToNext <= 18;
                  return (
                    <div className={`nav-hero${indoorsLike ? ' weak' : ''}${nearTurn ? ' imminent' : ''}`}>
                      <div className="nav-hero-top">
                        <div className="nav-turn-icon" aria-hidden="true">{next?.icon || '?'}</div>
                        <div className="nav-turn-main">
                          <div className="nav-turn-label">{nextLabel}</div>
                          <div className="nav-turn-sub">
                            {next?.type === 'arrive'
                              ? `To ${destSel?.label || destLoc?.name || 'destination'}`
                              : `${formatTurnDistance(navCue?.distanceToNext)} ? ${formatDistance(navCue?.distanceToNext)}`}
                          </div>
                          <div className="nav-turn-nextlandmark">Next: <strong>{nextWaypoint || destSel?.label || destLoc?.name || 'destination'}</strong></div>
                        </div>
                      </div>
                      <div className="nav-hero-stats">
                        <div className="nav-hero-stat">
                          <div className="nav-hero-value">{navInfo ? formatDistance(navInfo.remainingMeters) : '?'}</div>
                          <div className="nav-hero-label">Remaining</div>
                        </div>
                        <div className="nav-hero-stat">
                          <div className="nav-hero-value">{navInfo ? formatWalkTime(navInfo.remainingMeters) : '?'}</div>
                          <div className="nav-hero-label">ETA</div>
                        </div>
                        <div className="nav-hero-stat">
                          <div className="nav-hero-value">{navInfo ? formatDistance(navInfo.distanceFromPath) : '?'}</div>
                          <div className="nav-hero-label">Off path</div>
                        </div>
                      </div>
                      {indoorsLike && <div className="nav-gps-warn">GPS weak{Number.isFinite(acc) ? ` (?${Math.round(acc)} m)` : ''}. Keep following the blue line.</div>}
                      {nearTurn && <div className="nav-imminent">Prepare for turn</div>}
                    </div>
                  );
                })()}

                {navInfo?.offPath && (
                  <div className="alert warn nav-offroute">
                    <div><strong>You are moving in the wrong direction.</strong> Please return to the suggested path. If needed, recalculate from your current position.</div>
                    <div className="nav-offroute-actions">
                      <button type="button" className="primary" onClick={routeFromMyLocation} disabled={locatingMe}>{locatingMe ? 'Recalculating?' : 'Back to path'}</button>
                      <button type="button" className="secondary" onClick={() => { setFollowMe(true); setRecenterNonce((n) => n + 1); }}>Recenter</button>
                    </div>
                  </div>
                )}

                {selectedHasGap && (
                  <div className="alert warn" style={{ marginBottom: 8 }}>
                    GPS gap in this recording. The line is broken on purpose?follow landmarks and rejoin the line.
                  </div>
                )}
                {gpsNote && <div className="alert warn" style={{ marginBottom: 8 }}>{gpsNote}</div>}
                {reroute && (
                  <div className="alert info" style={{ marginBottom: 8 }}>
                    <div>{reroute.message}</div>
                    {reroute.candidate && (
                      <button type="button" className="secondary" style={{ marginTop: 8, width: '100%', fontSize: 12 }} onClick={confirmReroute}>
                        Switch to verified path (? {formatDistance(reroute.candidate.distance)})
                      </button>
                    )}
                    <button type="button" className="link" style={{ marginTop: 6 }} onClick={() => setReroute(null)}>Keep current route</button>
                  </div>
                )}

                <div className="nav-quick-controls">
                  <button type="button" className={headingUp ? 'secondary' : ''} onClick={() => { if (!headingUp && compass.supported && headingInfo.heading == null) compass.requestPermission(); setHeadingUp((v) => !v); }} title="Rotate map with your direction">{headingUp ? 'Heading up' : 'North up'}</button>
                  <button type="button" className={followMe ? 'secondary' : ''} onClick={() => setFollowMe((f) => !f)}>{followMe ? 'Following' : 'Follow me'}</button>
                  <button type="button" onClick={() => { setFollowMe(true); setRecenterNonce((n) => n + 1); }}>Recenter</button>
                  <button type="button" onClick={() => setNavDetailsOpen((v) => !v)}>{navDetailsOpen ? 'Hide details' : 'Details'}</button>
                  <button type="button" onClick={() => { setNavCollapsed((v) => !v); if (!navCollapsed) setSheet('peek'); else setSheet('half'); }}>{navCollapsed ? 'Show panel' : 'Minimize panel'}</button>
                </div>

                {speechSupported() && (
                  <div className="nav-voice-row">
                    <label className="nav-voice-label">Voice</label>
                    <select aria-label="Spoken guidance language" value={voicePref.lang} onChange={(e) => setVoicePref((v) => ({ ...v, lang: e.target.value }))}>
                      <option value="en">English</option>
                      <option value="kn">Kannada</option>
                    </select>
                    <select aria-label="Speech speed" value={String(voicePref.rate ?? 0.95)} onChange={(e) => setVoicePref((v) => ({ ...v, rate: Number(e.target.value) }))}>
                      <option value="0.85">Slow</option>
                      <option value="0.95">Normal</option>
                      <option value="1.1">Fast</option>
                    </select>
                    <button type="button" className={voicePref.enabled ? 'secondary' : ''} onClick={() => setVoicePref((v) => ({ ...v, enabled: !v.enabled }))}>{voicePref.enabled ? 'Voice On' : 'Voice Off'}</button>
                  </div>
                )}

                {navDetailsOpen && (
                  <div className="nav-details">
                    <div className="nav-detail-row"><span>Destination</span><strong>{destSel?.label || destLoc?.name || '-'}</strong></div>
                    <div className="nav-detail-row"><span>Next landmark</span><strong>{nextWaypoint || destSel?.label || '-'}</strong></div>
                    <div className="nav-detail-row"><span>Route total</span><span>{formatDistance(selected.distanceMeters)}</span></div>
                    <div className="nav-detail-row"><span>Start</span><span>{navSourceLabel}</span></div>
                    <div className="nav-detail-row"><span>GPS accuracy</span><span><span className={`gps-dot ${Number.isFinite(rawGps?.accuracy) && rawGps.accuracy <= 30 ? 'good' : 'poor'}`} /> {Number.isFinite(rawGps?.accuracy) ? `${Math.round(rawGps.accuracy)} m` : 'unknown'}</span></div>
                    <div className="nav-detail-row"><span>GPS quality</span><span><span className={`gps-dot ${gpsState === 'high' || gpsState === 'moderate' ? 'good' : 'poor'}`} /> {gpsState === 'high' ? 'High' : gpsState === 'moderate' ? 'Moderate' : gpsState === 'recovering' ? 'Recovering' : 'Low'}</span></div>
                    {headingInfo.heading != null ? (
                      <div className="nav-detail-row"><span>Heading</span><span>{Math.round(headingInfo.heading)}? ? {headingInfo.source === 'gps_course' ? 'GPS' : 'Compass'}</span></div>
                    ) : compass.supported ? (
                      <button type="button" className="link" style={{ textAlign: 'left' }} onClick={compass.requestPermission}>Enable compass heading</button>
                    ) : null}
                    {upcomingWaypoints.length > 1 && <div className="nav-detail-row"><span>Upcoming</span><span style={{ fontSize: 12 }}>{upcomingWaypoints.map((w) => w.name).join(' -> ')}</span></div>}
                    {rawGps && <div className="nav-detail-row mono" style={{ fontSize: 11 }}><span>Device GPS</span><span>{formatFixLine(rawGps)}</span></div>}
                    {filteredGps && <div className="nav-detail-row mono" style={{ fontSize: 11 }}><span>Route fix</span><span>{formatFixLine(filteredGps)}</span></div>}
                    <div className="nav-detail-row mono" style={{ fontSize: 11 }}><span>GPS state</span><span>{gpsState}</span></div>
                    <button type="button" onClick={retryGps} disabled={locatingMe} style={{ width: 'auto', fontSize: 12, marginTop: 4 }}>{locatingMe ? 'Retrying?' : 'Retry GPS'}</button>
                  </div>
                )}

                <div className="nav-actions">
                  <button type="button" className="secondary" onClick={stopNav} style={{fontWeight:700}}>Stop navigation</button>
                  <button type="button" className="secondary" onClick={() => { setIssueOpen(true); setIssueForm((f) => ({ ...f, category: 'Other issue', description: `Navigation issue (${selected?.routeName || 'route'}): ` })); }}>Report issue</button>
                </div>
                <p className="muted" style={{ fontSize: 11, margin: '4px 0 0' }}>{backgroundHint()}</p>
              </>
            )}
          </div>
        )}

        {!online && <div className="alert warn">Offline. Saved routes/places still work. GPS may still work outdoors.</div>}
        {notice && <div className="alert info">{notice}</div>}
        {loadError && (
          <div className="alert error">
            {loadError} <button type="button" className="link" onClick={loadLocations}>Retry</button>
          </div>
        )}
        {(isAdmin || debugEnabled) && (
          <GpsDiagnosticsPanel
            rawGps={rawGps}
            filteredGps={filteredGps}
            gpsState={gpsState}
            gpsGoodStreak={gpsGoodStreak}
            permissionState={rawGps ? 'granted' : 'unknown'}
            filterAccepted={filterAccepted}
            filterReason={filterReason}
            navInfo={navInfo}
            tracker={tracker.current}
            selectedRoute={selected}
            currentBuilding={currentBuilding}
            destination={destLoc}
            now={Date.now()}
            heading={headingInfo.heading}
            headingSource={headingInfo.source}
          />
        )}
        <div className="cache-note">
          {cache.syncedAt ? `Offline data saved ${new Date(cache.syncedAt).toLocaleString()}` : 'No offline data saved yet'}
        </div>
      </div>
    );
  };

  return (
    <div className="public-page">
      <div className="map-stage">
        <MapView
          locations={navigating ? locations.filter((l) => l.locationId === startSel?.id || l.locationId === destSel?.id || (selected?.waypoints || []).some((w) => w.locationId === l.locationId)) : locations}
          route={selected}
          alternativeRoutes={visibleRoutes}
          remainingRoute={navigating ? remainingRoute : null}
          walkedPath={navigating ? walkedTrailRef.current : null}
          userPosition={rawGps}
          projectedPosition={navigating && navInfo?.projected ? navInfo.projected : null}
          startId={startSel?.id || null}
          destinationId={destSel?.id || null}
          followMe={followMe}
          heading={navigating ? headingInfo.heading : null}
          headingUp={navigating && headingUp}
          recenterNonce={recenterNonce}
          fitNonce={fitNonce}
          onFollowMeChange={setFollowMe}
          onLocateMe={useMyLocation}
          onSelectLocation={(l) => { setDetailsId(l.locationId); setLanded(true); setSheet('half'); }}
          showMyLocation={false}
          mapType={mapType}
          onMapTypeChange={(t) => { setMapType(t); try { sessionStorage.setItem('campus-map-type', t); } catch {} }}
        />
        <div className="current-building-badge" role="status" aria-live="polite">
          <strong>{buildingStatus.current}</strong>
          {rawGps && <span>GPS ±{Number.isFinite(rawGps.accuracy) ? `${Math.round(rawGps.accuracy)} m` : 'unknown'}</span>}
        </div>
        {firstTip && sheet === 'peek' && !selected && !navigating && (
          tipMin ? (
            <button
              type="button"
              className="first-tip-card first-tip-card--minimized"
              onClick={() => setTipMin(false)}
              aria-label="Show tip"
            >
              Tip
            </button>
          ) : (
            <div className="first-tip-card first-tip-card--expanded">
              <div className="first-tip-content">
                <strong>Tip:</strong> Search a place, then tap Plan a walk.
              </div>
              <div className="first-tip-actions">
                <button type="button" className="link" onClick={() => setTipMin(true)}>Minimize</button>
                <button type="button" className="link" onClick={() => { try { localStorage.setItem('campus-nav-first-tip', '1'); } catch {} setFirstTip(false); }}>Dismiss</button>
              </div>
            </div>
          )
        )}
      </div>

      <header className="public-header public-header--map">
        <div className="public-brand">
          <span className="brand-icon" aria-hidden="true">🧭</span>
          <span>SMVITM Navigate<small>Bantakal, Udupi</small></span>
        </div>
        <div className="header-actions">
          <span className={`pill-link ${online ? 'online' : ''}`} title={online ? 'Online' : 'Offline — saved data is used'}>
            <span className="gps-dot" style={{ background: online ? 'var(--success)' : 'var(--warn)' }} />
            {online ? 'Online' : 'Offline'}
          </span>
          <button type="button" className="pill-link" onClick={() => { setLanded(true); setSheet('half'); setIssueOpen(true); setIssueErr(''); setIssueMsg(''); }} aria-label="Report navigation issue" title="Report navigation issue">Report</button>
          <Link to="/admin/login" className="pill-link">Admin</Link>
        </div>
      </header>

      {!online && (
        <div className="offline-bar">
          You are offline. {cache.routes ? `Using ${cache.routes} saved route${cache.routes === 1 ? '' : 's'}.` : 'No saved data yet — connect once to enable offline use.'}
        </div>
      )}

      {sheet === 'peek' && !navigating && !detailsOpen && (
        <div className="map-fabs" role="group" aria-label="Map controls">
          <button type="button" className="map-fab" onClick={() => { setFollowMe(true); setRecenterNonce((n) => n + 1); if (!rawGps) useMyLocation(); }} aria-label="My location" title="My location">📍</button>
          <button type="button" className={`map-fab${followMe ? ' active' : ''}`} onClick={() => setFollowMe((f) => !f)} aria-label="Toggle follow my location" title="Follow my location">🧭</button>
          <button type="button" className="map-fab" onClick={() => setSheet('half')} aria-label="Open route planner" title="Plan a route">🔎</button>
        </div>
      )}

      <section className={`sheet ${sheet}`} aria-label="Navigation panel">
        {notice && <div className="alert info" style={{ margin: '10px 12px 0' }}>{notice}</div>}
        <button
          type="button"
          className="sheet-handle"
          aria-label={sheet === 'full' ? 'Collapse panel' : 'Expand panel'}
          onClick={() => setSheet((s) => (s === 'full' ? 'half' : s === 'half' ? 'full' : 'half'))}
        />
        <div className="sheet-scroll">
          <div className="navigation-scale-control" role="group" aria-label="Navigation interface size">
            <span>UI size</span>
            <button type="button" onClick={() => setNavigationScale((scale) => Math.max(0.5, Number((scale - 0.1).toFixed(1))))} disabled={navigationScale <= 0.5} aria-label="Decrease navigation interface size">−</button>
            <output aria-live="polite">{Math.round(navigationScale * 100)}%</output>
            <button type="button" onClick={() => setNavigationScale((scale) => Math.min(1.3, Number((scale + 0.1).toFixed(1))))} disabled={navigationScale >= 1.3} aria-label="Increase navigation interface size">+</button>
          </div>
          <div className="sheet-content" style={{ zoom: navigationScale, fontSize: navigationScale < 0.8 ? `${Math.round(16 / Math.max(navigationScale, 0.5))}px` : undefined }}>{sheetBody()}</div>
        </div>
      </section>

      {suggestOpen && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setSuggestOpen(false); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Add a missing place">
            <div className="modal-head">
              <div>
                <h3>Add a missing place</h3>
                <div className="muted">Capture your current location, then review before submitting for admin approval.</div>
              </div>
              <button type="button" className="icon ghost" onClick={() => setSuggestOpen(false)} aria-label="Close">✕</button>
            </div>
            <div className="modal-body stack">
              <label>Place name *
                <input value={suggestForm.name} maxLength={150} onChange={(e) => setSuggestForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. New lab entrance" />
              </label>
              <label>Category
                <select value={suggestForm.category} onChange={(e) => setSuggestForm((f) => ({ ...f, category: e.target.value }))}>
                  <option>Academic</option>
                  <option>Admin</option>
                  <option>Library</option>
                  <option>Food</option>
                  <option>Sports</option>
                  <option>Other</option>
                </select>
              </label>
              <label>Description
                <textarea value={suggestForm.description} maxLength={4000} rows={3} onChange={(e) => setSuggestForm((f) => ({ ...f, description: e.target.value }))} />
              </label>

              <div className="loc-card">
                <div className="loc-card-body">
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="secondary" onClick={async () => {
                      const result = await suggestGps.capture();
                      if (!result) return;
                      const coords = formatFixCoordinates(result.fix);
                      setSuggestCoords({ lat: Number(coords.latitude), lng: Number(coords.longitude) });
                      // Nearest is computed from cached locations on the device:
                      // the user's coordinates are never sent to the server here.
                      const p = { latitude: Number(coords.latitude), longitude: Number(coords.longitude) };
                      const nearby = locationsRef.current
                        .map((l) => ({ name: l.name, distanceMeters: Math.round(haversine(p, l)) }))
                        .filter((n) => n.distanceMeters < 30)
                        .sort((a, b) => a.distanceMeters - b.distanceMeters)
                        .slice(0, 3);
                      setSuggestNearby(nearby);
                    }} disabled={suggestGps.status === 'waiting' || suggestBusy}>
                      {suggestGps.status === 'waiting' ? 'Waiting for GPS…' : '📍 Detect my current location'}
                    </button>
                    {suggestGps.status === 'waiting' && <button type="button" onClick={suggestGps.cancel}>Cancel</button>}
                  </div>
                  {suggestGps.message && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>{suggestGps.message}</div>}
                  {suggestGps.error && <div className="alert warn" style={{ marginTop: 8, fontSize: 12 }}>{suggestGps.error}</div>}
                  {suggestGps.fix && (
                    <div style={{ fontSize: 12, marginTop: 8 }}>
                      <div className="mono">{formatFixCoordinates(suggestGps.fix).latitude}, {formatFixCoordinates(suggestGps.fix).longitude}</div>
                      <div className="muted">±{Math.round(suggestGps.fix.accuracy)} m · {new Date(suggestGps.fix.timestamp).toLocaleString()}</div>
                    </div>
                  )}
                  {suggestNearby.length > 0 && (
                    <div className="alert warn" style={{ marginTop: 8, fontSize: 12 }}>
                      A registered place is nearby: {suggestNearby.map((n) => n.name).join(', ')}. This may be a duplicate.
                    </div>
                  )}
                </div>
              </div>

              <LocationPicker
                value={suggestCoords}
                onChange={(v) => { setSuggestCoords(v); setSuggestNearby([]); }}
                height={200}
              />
              <div className="muted" style={{ fontSize: 12 }}>Drag the marker to correct the position if GPS is inaccurate.</div>
            </div>
            <div className="modal-foot">
              <button type="button" onClick={() => setSuggestOpen(false)} disabled={suggestBusy}>Cancel</button>
              <button type="button" className="primary" disabled={suggestBusy || !suggestForm.name.trim() || !suggestCoords} onClick={async () => {
                const coords = validateCoordinateInput(suggestCoords.lat, suggestCoords.lng);
                if (!coords.ok) { alert(coords.message); return; }
                setSuggestBusy(true);
                try {
                  await submitLocationSuggestion({
                    name: suggestForm.name.trim(),
                    description: suggestForm.description.trim(),
                    category: suggestForm.category,
                    latitude: coords.latitude,
                    longitude: coords.longitude,
                    accuracy: suggestGps.fix?.accuracy ?? null,
                  });
                  setSuggestOpen(false);
                  setSuggestForm({ name: '', category: 'Other', description: '' });
                  setSuggestCoords(null);
                  setSuggestNearby([]);
                  setNotice('Missing place submitted for admin review. It will not appear in navigation until approved.');
                } catch (e) {
                  alert(e?.message || 'Could not submit the place.');
                } finally {
                  setSuggestBusy(false);
                }
              }}>
                {suggestBusy ? 'Submitting…' : 'Submit for review'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}







