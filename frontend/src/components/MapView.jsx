import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { splitAtTimeGaps } from '../lib/geo.js';

export const TILE_URLS = {
  // Keyless OpenStreetMap raster (no API key).
  standard: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
};
const TILE_MAX_NATIVE_ZOOM = {
  standard: 19,
  satellite: 18, // Esri native tiles can be unavailable at deeper zoom in some areas
};
const TILE_MAX_ZOOM = {
  standard: 20,
  satellite: 20, // allow overzoom (stretched) instead of blocking zoom
};
export const TILE_ATTRIBUTIONS = {
  standard: '(c) OpenStreetMap contributors',
  satellite: 'Tiles (c) Esri - Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
};
export const DEFAULT_CENTER = [13.2548, 74.7852]; // SMVITM, Bantakal
// Approximate georeferenced bounds for the supplied campus drone image.
export const DRONE_BOUNDS = [[13.25375, 74.78348], [13.25595, 74.78702]];

const dot = (color, r = 7) => ({ radius: r, color: '#fff', weight: 2.5, fillColor: color, fillOpacity: 1 });

const PLACE_COLOR = '#607D8B'; // uniform color for normal building markers
const START_COLOR = '#1e8e3e';
const DEST_COLOR = '#d93025';

/** Route lines, split wherever the recorder marked a signal gap. */
function routeParts(route) {
  if (!route) return [];
  if (Array.isArray(route.segments) && route.segments.length) return route.segments.filter((s) => s.length);
  return splitAtTimeGaps(Array.isArray(route.points) ? route.points : []);
}

/**
 * Interactive campus map.
 *
 * Props:
 *   locations, route ({points,segments,waypoints}), userPosition, startId, destinationId
 *   fit (bool), followMe (bool), projectedPosition (navigation-only route projection), onSelectLocation(location), height, className
 *   mapType: 'standard' | 'satellite' (controlled), onMapTypeChange
 */
export default function MapView({
  locations = [], route = null, alternativeRoutes = [], remainingRoute = null, walkedPath = null, userPosition = null, projectedPosition = null, startId, destinationId,
  fit = true, followMe = false, heading = null, headingUp = false, recenterNonce = 0, fitNonce = 0, onFollowMeChange,
  onSelectLocation, onLocateMe, height, className = '',
  mapType: mapTypeProp, onMapTypeChange, defaultMapType, showMyLocation = true,
}) {
  const el = useRef(null);
  const map = useRef(null);
  const baseLayer = useRef(null);
  const droneOverlay = useRef(null);
  const layers = useRef({ places: null, route: null });
  const userMarker = useRef(null);
  const accuracyCircle = useRef(null);
  const headingMarker = useRef(null);
  const projectedMarker = useRef(null);
  const fittedRoute = useRef('');
  const selectRef = useRef(onSelectLocation);
  selectRef.current = onSelectLocation;
  const followChangeRef = useRef(onFollowMeChange);
  followChangeRef.current = onFollowMeChange;
  const locatePending = useRef(false);
  const [ready, setReady] = useState(false);
  const [mapType, setMapType] = useState(() => {
    const stored = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('campus-map-type') : null;
    const v = mapTypeProp || defaultMapType || stored || 'satellite';
    return v === 'drone' ? 'satellite' : v;
  });
  const fitted = useRef('');

  // Sync controlled prop
  useEffect(() => { if (mapTypeProp && mapTypeProp !== mapType) setMapType(mapTypeProp); }, [mapTypeProp]);

  useEffect(() => {
    if (!el.current) return undefined;
    const m = L.map(el.current, { zoomControl: false, attributionControl: true }).setView(DEFAULT_CENTER, 17);
    // In drone view the campus photo is a plain reference; no basemap tile is added.
    if (mapType !== 'drone') {
      baseLayer.current = L.tileLayer(TILE_URLS[mapType] || TILE_URLS.standard, { maxZoom: 20, attribution: TILE_ATTRIBUTIONS[mapType] }).addTo(m);
    }
    L.control.zoom({ position: 'topright' }).addTo(m);
    // A user pan turns follow-me off; the parent owns the button state.
    m.on('dragstart', () => followChangeRef.current?.(false));
    layers.current.places = L.layerGroup().addTo(m);
    layers.current.route = L.layerGroup().addTo(m);
    map.current = m;
    setReady(true);

    const invalidate = () => { try { m.invalidateSize(); } catch { /* ignore */ } };
    const t1 = setTimeout(invalidate, 60);
    const t2 = setTimeout(invalidate, 350);
    window.addEventListener('resize', invalidate);
    window.addEventListener('orientationchange', invalidate);
    document.addEventListener('visibilitychange', invalidate);
    let ro;
    if (typeof ResizeObserver !== 'undefined' && el.current) {
      ro = new ResizeObserver(() => invalidate());
      ro.observe(el.current);
    }

    return () => {
      clearTimeout(t1); clearTimeout(t2);
      window.removeEventListener('resize', invalidate);
      window.removeEventListener('orientationchange', invalidate);
      document.removeEventListener('visibilitychange', invalidate);
      try { ro?.disconnect(); } catch { /* ignore */ }
      m.remove();
      if (droneOverlay.current) { try { droneOverlay.current.remove(); } catch { /* ignore */ } droneOverlay.current = null; }
      map.current = null; baseLayer.current = null;
      layers.current = { places: null, route: null };
      userMarker.current = null; accuracyCircle.current = null; headingMarker.current = null; projectedMarker.current = null;
    };
  }, []);

  // Swap basemap when type changes
  useEffect(() => {
    if (!ready || !map.current) return;
    if (droneOverlay.current) { map.current.removeLayer(droneOverlay.current); droneOverlay.current = null; }
    if (baseLayer.current) { map.current.removeLayer(baseLayer.current); baseLayer.current = null; }
    if (mapType === 'drone') {
      droneOverlay.current = L.imageOverlay('/campus-drone.jpg', DRONE_BOUNDS, { opacity: 0.92, interactive: false }).addTo(map.current);
      droneOverlay.current.bringToBack();
      try { map.current.fitBounds(DRONE_BOUNDS, { padding: [20, 20] }); } catch { /* ignore */ }
    } else {
      baseLayer.current = L.tileLayer(TILE_URLS[mapType] || TILE_URLS.standard, { maxZoom: TILE_MAX_ZOOM[mapType] || 20, maxNativeZoom: TILE_MAX_NATIVE_ZOOM[mapType] || 19, attribution: TILE_ATTRIBUTIONS[mapType], errorTileUrl: '' }).addTo(map.current);
      baseLayer.current.bringToBack();
    }
    // Fix blank/unclear map after layer switch or layout changes.
    setTimeout(() => { try { map.current?.invalidateSize(); } catch { /* ignore */ } }, 60);
  }, [mapType, ready]);

  const handleMapTypeChange = (t) => {
    setMapType(t);
    try { sessionStorage.setItem('campus-map-type', t); } catch { /* ignore */ }
    if (onMapTypeChange) onMapTypeChange(t);
  };

  /* Places */
  useEffect(() => {
    if (!ready || !map.current) return;
    const g = layers.current.places;
    g.clearLayers();

    // Drone view is a plain campus-photo reference; no geographic markers/routes.
    if (mapType === 'drone') return;

    locations.forEach((l) => {
      const isStart = l.locationId === startId;
      const isDest = l.locationId === destinationId;
      const color = isDest ? DEST_COLOR : isStart ? START_COLOR : PLACE_COLOR;
      const marker = L.circleMarker([l.latitude, l.longitude], dot(color, isStart || isDest ? 11 : 7)).addTo(g);
      marker.bindTooltip(l.name, { direction: 'top', offset: [0, -8] });
      if (selectRef.current) {
        marker.on('click', () => selectRef.current(l));
        marker.getElement()?.setAttribute('role', 'button');
      }
    });

    if (!route && locations.length) {
      const key = `places:${locations.map((l) => l.locationId).join(',')}`;
      if (fitted.current !== key) {
        fitted.current = key;
        try { map.current.fitBounds(L.latLngBounds(locations.map((l) => [l.latitude, l.longitude])).pad(0.25), { maxZoom: 18 }); } catch { /* ignore */ }
      }
    }
  }, [ready, locations, startId, destinationId, route, mapType]);

  /* Route + waypoints. Fit only when the route changes, never on every GPS fix. */
  useEffect(() => {
    if (!ready || !map.current) return;
    const g = layers.current.route;
    g.clearLayers();

    // Drone view shows the plain campus photo; routes/points are omitted there.
    if (mapType === 'drone') return;

    const drawParts = (r, style) => {
      routeParts(r).forEach((part) => {
        if (part.length < 2) return;
        const latlngs = part.map((p) => [p.latitude, p.longitude]);
        L.polyline(latlngs, { color: '#000', weight: style.outerW, opacity: style.outerO, lineCap: 'round', lineJoin: 'round' }).addTo(g);
        L.polyline(latlngs, { color: style.color, weight: style.innerW, opacity: style.innerO, lineCap: 'round', lineJoin: 'round' }).addTo(g);
        L.polyline(latlngs, { color: '#fff', weight: style.dashW, opacity: style.dashO, dashArray: '1 16', dashOffset: '8' }).addTo(g);
      });
    };

    const altList = Array.isArray(alternativeRoutes) ? alternativeRoutes.filter(Boolean) : [];
    const selectedId = route?.routeId ?? null;
    const distances = altList.map((r) => Number(r?.distanceMeters)).filter((n) => Number.isFinite(n) && n > 0);
    const minD = distances.length ? Math.min(...distances) : 0;
    const maxD = distances.length ? Math.max(...distances) : 0;
    const colorFor = (r) => {
      const d = Number(r?.distanceMeters);
      if (!Number.isFinite(d) || !distances.length || minD <= 0) return '#1e8e3e';
      const diff = d - minD;
      const ratio = d / minD;
      // Use absolute + relative difference; small gaps (e.g. 210m vs 230m) should both be Near.
      if (d === minD || diff <= 40 || ratio <= 1.10) return '#1e8e3e'; // near
      if (diff <= 120 || ratio <= 1.30) return '#f59e0b'; // medium
      return '#dc2626'; // far
    };

    // Draw all alternative routes simultaneously (when provided), then selected on top.
    if (altList.length > 1) {
      altList.forEach((r) => {
        if (selectedId != null && r.routeId === selectedId) return;
        const c = colorFor(r);
        const faint = !!remainingRoute;
        drawParts(r, { color: c, outerW: faint ? 7 : 8, outerO: faint ? 0.10 : 0.14, innerW: faint ? 3 : 4, innerO: faint ? 0.35 : 0.55, dashW: 2, dashO: faint ? 0.25 : 0.35 });
      });
    } else if (altList.length === 1 && !route) {
      const r = altList[0];
      drawParts(r, { color: colorFor(r), outerW: 10, outerO: 0.2, innerW: 6, innerO: 0.9, dashW: 2, dashO: 0.7 });
    }

    const parts = routeParts(route);
    if (remainingRoute) {
      drawParts(route, { color: '#9aa0a6', outerW: 8, outerO: 0.10, innerW: 4, innerO: 0.35, dashW: 2, dashO: 0.28 });
      drawParts(remainingRoute, { color: '#1a73e8', outerW: 10, outerO: 0.24, innerW: 6, innerO: 1, dashW: 2, dashO: 0.85 });
    } else if (route) {
      const c = (altList.length > 1) ? colorFor(route) : '#1a73e8';
      // selected route: stronger highlight
      drawParts(route, { color: c, outerW: 11, outerO: 0.24, innerW: 6, innerO: 1, dashW: 2, dashO: 0.85 });
    }
    if (parts.length > 1) {
      parts.slice(0, -1).forEach((part) => {
        const end = part[part.length - 1];
        if (end) L.circleMarker([end.latitude, end.longitude], dot('#f9ab00', 6)).bindTooltip('GPS gap', { direction: 'top' }).addTo(g);
      });
    }

    (route?.waypoints || []).forEach((w) => {
      const loc = locations.find((l) => l.locationId === w.locationId);
      if (loc) L.circleMarker([loc.latitude, loc.longitude], { radius: 8, color: '#fff', weight: 2, fillColor: '#9334e6', fillOpacity: 1 }).bindTooltip(w.name || loc.name, { direction: 'top' }).addTo(g);
    });

    if (Array.isArray(walkedPath) && walkedPath.length >= 2) {
      const wLatLngs = walkedPath.map((p) => [p.latitude, p.longitude]);
      L.polyline(wLatLngs, { color: '#34a853', weight: 6, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(g);
    }

    const allAltPts = altList.flatMap((r) => routeParts(r).flat());
    const fitPts = (route && parts.length) ? parts.flat() : allAltPts;
    const routeKey = `${route?.routeId || 'none'}:${fitPts.length}:${altList.length}:${fitNonce}`;
    if (fit && fitPts.length && fittedRoute.current !== routeKey) {
      fittedRoute.current = routeKey;
      try { map.current.fitBounds(L.latLngBounds(fitPts.map((p) => [p.latitude, p.longitude])).pad(0.2), { maxZoom: 18 }); } catch { /* ignore */ }
    }
    if (!route && !altList.length) fittedRoute.current = '';
  }, [ready, route, alternativeRoutes, remainingRoute, walkedPath, fit, locations, mapType, fitNonce]);

  /* Device GPS marker: always the actual fix, never a building coordinate or snapped point. */
  useEffect(() => {
    if (!ready || !map.current) return;
    // Drone view is a plain campus photo reference: no GPS/navigation overlays.
    if (mapType === 'drone') {
      if (userMarker.current) { map.current.removeLayer(userMarker.current); userMarker.current = null; }
      if (accuracyCircle.current) { map.current.removeLayer(accuracyCircle.current); accuracyCircle.current = null; }
      if (headingMarker.current) { map.current.removeLayer(headingMarker.current); headingMarker.current = null; }
      if (projectedMarker.current) { map.current.removeLayer(projectedMarker.current); projectedMarker.current = null; }
      return;
    }
    if (!userPosition || !Number.isFinite(userPosition.latitude) || !Number.isFinite(userPosition.longitude)) {
      if (userMarker.current) { map.current.removeLayer(userMarker.current); userMarker.current = null; }
      if (accuracyCircle.current) { map.current.removeLayer(accuracyCircle.current); accuracyCircle.current = null; }
      if (headingMarker.current) { map.current.removeLayer(headingMarker.current); headingMarker.current = null; }
      return;
    }
    const { latitude, longitude } = userPosition;
    const poor = !(Number.isFinite(userPosition.accuracy) && userPosition.accuracy <= 30)
      || (Number.isFinite(userPosition.timestamp) && Date.now() - userPosition.timestamp > 10000);
    const icon = L.divIcon({
      className: 'user-loc-icon',
      html: `<div class="user-loc-pin${poor ? ' poor' : ''}" aria-label="Current location">
        <span class="user-loc-pulse"></span>
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="position:relative;z-index:2">
          <circle cx="12" cy="12" r="9" fill="#1a73e8" fill-opacity="0.18"/>
          <circle cx="12" cy="12" r="5.8" fill="#1a73e8" stroke="#ffffff" stroke-width="2.6"/>
          <circle cx="12" cy="12" r="2.2" fill="#ffffff"/>
        </svg>
      </div>`,
      iconSize: [44, 44], iconAnchor: [22, 22],
    });
    if (!userMarker.current) {
      userMarker.current = L.marker([latitude, longitude], { icon, interactive: true, zIndexOffset: 1000 })
        .bindTooltip('You are here', { direction: 'top', offset: [0, -10] }).addTo(map.current);
    } else {
      userMarker.current.setLatLng([latitude, longitude]);
      userMarker.current.setIcon(icon);
    }
    if (Number.isFinite(userPosition.accuracy) && userPosition.accuracy > 0) {
      if (accuracyCircle.current) {
        accuracyCircle.current.setLatLng([latitude, longitude]);
        accuracyCircle.current.setRadius(userPosition.accuracy);
      } else {
        accuracyCircle.current = L.circle([latitude, longitude], {
          radius: userPosition.accuracy, color: '#4285F4', weight: 1, fillColor: '#4285F4', fillOpacity: 0.10,
        }).addTo(map.current);
      }
    } else if (accuracyCircle.current) {
      map.current.removeLayer(accuracyCircle.current); accuracyCircle.current = null;
    }
    // A heading cone is drawn only when a trustworthy heading exists.
    if (Number.isFinite(heading)) {
      const hIcon = L.divIcon({
        className: 'heading-cone',
        html: `<div style="transform:rotate(${heading}deg);width:0;height:0;border-left:8px solid transparent;border-right:8px solid transparent;border-bottom:22px solid rgba(66,133,244,0.85);transform-origin:50% 100%;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.3))"></div>`,
        iconSize: [16, 22], iconAnchor: [8, 18],
      });
      if (headingMarker.current) { headingMarker.current.setLatLng([latitude, longitude]); headingMarker.current.setIcon(hIcon); }
      else headingMarker.current = L.marker([latitude, longitude], { icon: hIcon, interactive: false, zIndexOffset: 900 }).addTo(map.current);
    } else if (headingMarker.current) {
      map.current.removeLayer(headingMarker.current); headingMarker.current = null;
    }
  }, [ready, userPosition, heading, mapType]);

  /* Follow-me: pan on fixes while enabled; a user pan disables it in the parent. */
  useEffect(() => {
    if (!ready || !map.current || !followMe || !userPosition) return;
    if (!Number.isFinite(userPosition.latitude) || !Number.isFinite(userPosition.longitude)) return;
    try { map.current.setView([userPosition.latitude, userPosition.longitude], Math.max(map.current.getZoom(), 17), { animate: false }); } catch { /* ignore */ }
  }, [ready, followMe, userPosition]);

  /* Explicit Recenter button: pan immediately even if no new fix has arrived. */
  useEffect(() => {
    if (!recenterNonce || !ready || !map.current || !userPosition) return;
    if (!Number.isFinite(userPosition.latitude) || !Number.isFinite(userPosition.longitude)) return;
    try { map.current.setView([userPosition.latitude, userPosition.longitude], Math.max(map.current.getZoom(), 17), { animate: true }); } catch { /* ignore */ }
  }, [recenterNonce, ready, userPosition]);

  /* Heading-up mode: rotate map so travel direction points up. */
  useEffect(() => {
    if (!ready || !map.current || !el.current) return;
    const pane = map.current.getPanes?.()?.mapPane;
    const wrap = el.current;
    if (!pane) return;
    const active = headingUp && Number.isFinite(heading);
    const rot = active ? (-heading) : 0;
    pane.style.transformOrigin = '50% 50%';
    pane.style.transition = 'transform 220ms linear';
    pane.style.transform = active ? `rotate(${rot}deg)` : '';
    wrap.classList.toggle('heading-up', active);
    wrap.style.setProperty('--map-rot', active ? `${-rot}deg` : '0deg');
    return () => {
      try { pane.style.transform = ''; wrap.classList.remove('heading-up'); wrap.style.removeProperty('--map-rot'); } catch {}
    };
  }, [ready, headingUp, heading]);

  // Recenter on the user's position when explicitly requested (My location button).
  useEffect(() => {
    if (!ready || !map.current || !locatePending.current) return;
    if (!userPosition || !Number.isFinite(userPosition.latitude) || !Number.isFinite(userPosition.longitude)) return;
    try { map.current.setView([userPosition.latitude, userPosition.longitude], Math.max(map.current.getZoom(), 17), { animate: true }); } catch { /* ignore */ }
    locatePending.current = false;
  }, [ready, userPosition]);

  /* Optional, visually distinct projection on the route (navigation state only). */
  useEffect(() => {
    if (!ready || !map.current) return;
    if (mapType === 'drone' || !projectedPosition || !Number.isFinite(projectedPosition.latitude)) {
      if (projectedMarker.current) { map.current.removeLayer(projectedMarker.current); projectedMarker.current = null; }
      return;
    }
    const ll = [projectedPosition.latitude, projectedPosition.longitude];
    if (!projectedMarker.current) {
      projectedMarker.current = L.circleMarker(ll, { radius: 6, color: '#1a73e8', weight: 2, fillColor: '#fff', fillOpacity: 0.9, dashArray: '3 3' })
        .bindTooltip('Projected onto route', { direction: 'top' }).addTo(map.current);
    } else projectedMarker.current.setLatLng(ll);
  }, [ready, projectedPosition, mapType]);

  const recenterOnMe = () => {
    if (userPosition && Number.isFinite(userPosition.latitude) && Number.isFinite(userPosition.longitude)) {
      try { map.current?.setView([userPosition.latitude, userPosition.longitude], Math.max(map.current.getZoom(), 17), { animate: true }); } catch { /* ignore */ }
    } else {
      locatePending.current = true;
      if (onLocateMe) onLocateMe();
    }
  };

  // Map type selector below the Leaflet zoom controls.
  return (
    <div className={`map ${className}`} style={height ? { height } : undefined}>
      <div ref={el} style={{ width: '100%', height: '100%' }} />
      {/* Keep the map type selector grouped with the zoom controls. */}
      <div className="map-type-toggle">
        <button type="button" onClick={() => handleMapTypeChange('standard')} aria-pressed={mapType === 'standard'}>Map (Leaflet)</button>
        <button type="button" aria-pressed={mapType === 'satellite'} onClick={() => handleMapTypeChange('satellite')}>Satellite map</button>
      </div>
      {showMyLocation && (
        <button type="button" className="map-my-location" onClick={recenterOnMe} aria-label="My location" title="My location"
          style={{ position: 'absolute', right: 12, bottom: 16, zIndex: 440, width: 44, height: 44, minHeight: 44, padding: 0, borderRadius: '50%', background: 'rgba(255,255,255,0.95)', border: '1px solid var(--line)', boxShadow: '0 2px 8px rgba(0,0,0,0.2)', fontSize: 20, cursor: 'pointer' }}>
          📍
        </button>
      )}
    </div>
  );
}
export function LocationPicker({ value, onChange, others = [], accuracyM = null, currentPosition = null, height = 230 }) {
  const el = useRef(null);
  const map = useRef(null);
  const baseLayer = useRef(null);
  const marker = useRef(null);
  const accuracyCircle = useRef(null);
  const currentMarker = useRef(null);
  const currentAccuracyCircle = useRef(null);
  const othersLayer = useRef(null);
  const [ready, setReady] = useState(false);
  const [mapType, setMapType] = useState('satellite');

  useEffect(() => {
    if (!el.current) return undefined;
    const center = value ? [value.lat, value.lng] : DEFAULT_CENTER;
    const m = L.map(el.current, { zoomControl: true, attributionControl: false }).setView(center, 17);
    baseLayer.current = L.tileLayer(TILE_URLS[mapType], { maxZoom: 20, attribution: TILE_ATTRIBUTIONS[mapType] }).addTo(m);
    othersLayer.current = L.layerGroup().addTo(m);
    map.current = m;
    setReady(true);
    m.on('click', (e) => {
      const { lat, lng } = e.latlng;
      if (marker.current) marker.current.setLatLng([lat, lng]);
      else {
        marker.current = L.marker([lat, lng], { draggable: true }).addTo(m);
        marker.current.on('dragend', () => {
          const p = marker.current.getLatLng();
          onChange?.({ lat: p.lat, lng: p.lng });
        });
      }
      onChange?.({ lat, lng });
    });
    return () => {
      m.remove(); map.current = null; marker.current = null; accuracyCircle.current = null;
      currentMarker.current = null; currentAccuracyCircle.current = null; othersLayer.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !map.current || !othersLayer.current) return;
    othersLayer.current.clearLayers();
    (others || []).forEach((l) => {
      L.circleMarker([l.latitude, l.longitude], { radius: 5, color: '#999', weight: 1, fillOpacity: 0.5 }).addTo(othersLayer.current);
    });
  }, [ready, others]);

  useEffect(() => {
    if (!ready || !map.current) return;
    if (!value) {
      if (marker.current) { map.current.removeLayer(marker.current); marker.current = null; }
      if (accuracyCircle.current) { map.current.removeLayer(accuracyCircle.current); accuracyCircle.current = null; }
      return;
    }
    const ll = [value.lat, value.lng];
    if (!marker.current) {
      marker.current = L.marker(ll, { draggable: true }).addTo(map.current);
      marker.current.on('dragend', () => {
        const p = marker.current.getLatLng();
        onChange?.({ lat: p.lat, lng: p.lng });
      });
    } else marker.current.setLatLng(ll);
    if (accuracyCircle.current) map.current.removeLayer(accuracyCircle.current);
    if (Number.isFinite(accuracyM) && accuracyM > 0) {
      accuracyCircle.current = L.circle(ll, { radius: accuracyM, color: '#1a73e8', weight: 1, fillOpacity: 0.1 })
        .bindTooltip(`GPS ±${Math.round(accuracyM)} m`).addTo(map.current);
    }
    // Keep the pin centred when a fresh GPS capture replaces the previous coordinate.
    map.current.panTo(ll);
  }, [ready, value, accuracyM, onChange]);

  useEffect(() => {
    if (!ready || !map.current) return;
    if (!currentPosition || !Number.isFinite(currentPosition.latitude) || !Number.isFinite(currentPosition.longitude)) {
      if (currentMarker.current) { map.current.removeLayer(currentMarker.current); currentMarker.current = null; }
      if (currentAccuracyCircle.current) { map.current.removeLayer(currentAccuracyCircle.current); currentAccuracyCircle.current = null; }
      return;
    }
    const ll = [currentPosition.latitude, currentPosition.longitude];
    if (!currentMarker.current) {
      currentMarker.current = L.circleMarker(ll, {
        radius: 8, color: '#fff', weight: 2, fillColor: '#188038', fillOpacity: 1,
      }).bindTooltip('Live device location', { direction: 'top' }).addTo(map.current);
    } else currentMarker.current.setLatLng(ll);
    if (Number.isFinite(currentPosition.accuracy) && currentPosition.accuracy > 0) {
      if (currentAccuracyCircle.current) {
        currentAccuracyCircle.current.setLatLng(ll);
        currentAccuracyCircle.current.setRadius(currentPosition.accuracy);
      } else {
        currentAccuracyCircle.current = L.circle(ll, {
          radius: currentPosition.accuracy, color: '#188038', weight: 1, fillOpacity: 0.06,
        }).addTo(map.current);
      }
    }
  }, [ready, currentPosition]);

  useEffect(() => {
    if (!ready || !map.current || !baseLayer.current) return;
    map.current.removeLayer(baseLayer.current);
    baseLayer.current = L.tileLayer(TILE_URLS[mapType] || TILE_URLS.standard, { maxZoom: TILE_MAX_ZOOM[mapType] || 20, maxNativeZoom: TILE_MAX_NATIVE_ZOOM[mapType] || 19, attribution: TILE_ATTRIBUTIONS[mapType], errorTileUrl: '' }).addTo(map.current);
    baseLayer.current.bringToBack();
  }, [mapType, ready]);

  return (
    <div style={{ position: 'relative', width: '100%', height, borderRadius: 12, overflow: 'hidden' }}>
      <div ref={el} style={{ width: '100%', height: '100%' }} />
      <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 500, display: 'flex', gap: 4, background: 'rgba(255,255,255,0.9)', borderRadius: 8, padding: 3, boxShadow: '0 2px 6px rgba(0,0,0,0.15)' }}>
        <button type="button" onClick={() => setMapType('standard')} style={{ padding: '3px 8px', fontSize: 11, border: 'none', borderRadius: 6, background: mapType === 'standard' ? '#1a73e8' : 'transparent', color: mapType === 'standard' ? '#fff' : '#333', cursor: 'pointer' }}>Map</button>
        <button type="button" onClick={() => setMapType('satellite')} style={{ padding: '3px 8px', fontSize: 11, border: 'none', borderRadius: 6, background: mapType === 'satellite' ? '#1a73e8' : 'transparent', color: mapType === 'satellite' ? '#fff' : '#333', cursor: 'pointer' }}>Satellite</button>
      </div>
    </div>
  );
}