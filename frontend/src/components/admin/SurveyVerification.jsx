import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { adminLocationsAll, errorMessage } from '../../api.js';
import { TILE_URLS, TILE_ATTRIBUTIONS } from '../MapView.jsx';
import { computeControlPointStats } from '../../lib/survey.js';

const EMPTY_CP = { expectedLat: '', expectedLng: '', observedLat: '', observedLng: '' };
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

/**
 * Admin verification of surveyed entrances. The footprint test is shown as
 * NOT RUN when no boundary polygons exist — it is never guessed from a pin.
 */
export default function SurveyVerification() {
  const [locations, setLocations] = useState([]);
  const [err, setErr] = useState('');
  const [cp, setCp] = useState(EMPTY_CP);
  const [controlPoints, setControlPoints] = useState([]);
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);

  useEffect(() => {
    let active = true;
    adminLocationsAll({ limit: 200, offset: 0 })
      .then((items) => { if (active) setLocations(items || []); })
      .catch((e) => { if (active) setErr(errorMessage(e)); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!el.current || map.current) return undefined;
    const m = L.map(el.current, { attributionControl: true }).setView([13.2548, 74.7852], 17);
    L.tileLayer(TILE_URLS.satellite, { maxZoom: 20, attribution: TILE_ATTRIBUTIONS.satellite }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; layer.current = null; };
  }, []);

  const surveyed = useMemo(() => locations.filter((l) => Number.isFinite(l.latitude) && Number.isFinite(l.longitude)), [locations]);
  const verified = surveyed.filter((l) => l.surveyedAt && Number.isFinite(l.surveyAccuracy));
  const flagged = verified.filter((l) => l.surveyAccuracy > 10);

  useEffect(() => {
    if (!map.current || !layer.current) return;
    const g = layer.current;
    g.clearLayers();
    surveyed.forEach((l) => {
      const color = l.surveyedAt ? (l.surveyAccuracy > 10 ? '#d93025' : '#188038') : '#9aa0a6';
      if (l.surveyedAt && Number.isFinite(l.surveyAccuracy) && l.surveyAccuracy > 0) {
        L.circle([l.latitude, l.longitude], { radius: l.surveyAccuracy, color, weight: 1, fillOpacity: 0.08 })
          .bindTooltip(`${l.name}: surveyed ±${Math.round(l.surveyAccuracy)} m`).addTo(g);
      }
      L.circleMarker([l.latitude, l.longitude], { radius: 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(`${l.name}${l.surveyedAt ? ` · ±${Math.round(l.surveyAccuracy || 0)} m · ${l.surveySampleCount || 0} fixes` : ' · not surveyed'}`)
        .addTo(g);
    });
    if (surveyed.length) {
      try { map.current.fitBounds(L.latLngBounds(surveyed.map((l) => [l.latitude, l.longitude])).pad(0.25)); } catch { /* ignore */ }
    }
  }, [surveyed]);

  function exportCsv() {
    const header = ['id', 'name', 'lat', 'lng', 'accuracy', 'samples', 'surveyed_at'];
    const lines = [header.join(',')];
    verified.forEach((l) => lines.push([
      l.locationId, l.name, l.latitude, l.longitude, l.surveyAccuracy,
      l.surveySampleCount, l.surveyedAt,
    ].map(csvCell).join(',')));
    const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'building-survey-export.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const stats = computeControlPointStats(controlPoints);

  return (
    <section className="stack">
      <div className="section-head">
        <div className="section-title">✅ Survey verification</div>
        <button type="button" onClick={exportCsv} disabled={!verified.length}>Export CSV</button>
      </div>
      {err && <div className="alert error">{err}</div>}
      <div className="muted" style={{ fontSize: 12 }}>
        Green = surveyed with a 95% radius ≤10 m; red = radius &gt;10 m (re-survey); grey = no survey.
        Building-footprint overlap check: <strong>NOT RUN</strong> — no footprint polygons are stored for this campus.
      </div>
      <div ref={el} style={{ height: 380, width: '100%', borderRadius: 12, overflow: 'hidden' }} />
      <div className="muted" style={{ fontSize: 12 }}>
        {verified.length} surveyed · {flagged.length} flagged above 10 m · {surveyed.length - verified.length} unsurveyed.
      </div>

      <table className="table">
        <thead><tr><th>ID</th><th>Name</th><th>Lat</th><th>Lng</th><th>95% radius</th><th>Fixes</th><th>Surveyed at</th><th>Flag</th></tr></thead>
        <tbody>
          {surveyed.map((l) => (
            <tr key={l.locationId}>
              <td>{l.locationId}</td>
              <td>{l.name}</td>
              <td className="mono">{Number(l.latitude).toFixed(7)}</td>
              <td className="mono">{Number(l.longitude).toFixed(7)}</td>
              <td>{l.surveyedAt ? `±${Math.round(l.surveyAccuracy || 0)} m` : '—'}</td>
              <td>{l.surveySampleCount ?? '—'}</td>
              <td>{l.surveyedAt ? new Date(l.surveyedAt).toLocaleString() : '—'}</td>
              <td>{!l.surveyedAt ? 'Not surveyed' : l.surveyAccuracy > 10 ? '⚠ Re-survey' : 'OK'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="loc-card">
        <div className="loc-card-body">
          <div className="loc-card-name">Control-point validation (independent ground truth)</div>
          <div className="muted" style={{ fontSize: 12 }}>
            Record at least 5 obvious ground-truth points (road junctions, gate posts, visible corners) independently.
            Single phone fixes are REFERENCE ONLY, not authoritative control.
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <label>Expected lat<input value={cp.expectedLat} onChange={(e) => setCp({ ...cp, expectedLat: e.target.value })} /></label>
            <label>Expected lng<input value={cp.expectedLng} onChange={(e) => setCp({ ...cp, expectedLng: e.target.value })} /></label>
            <label>Observed lat<input value={cp.observedLat} onChange={(e) => setCp({ ...cp, observedLat: e.target.value })} /></label>
            <label>Observed lng<input value={cp.observedLng} onChange={(e) => setCp({ ...cp, observedLng: e.target.value })} /></label>
          </div>
          <button type="button" style={{ marginTop: 8 }} onClick={() => {
            if (Object.values(cp).every((v) => Number.isFinite(Number(v)) && v !== '')) {
              setControlPoints((rows) => [...rows, cp]); setCp(EMPTY_CP);
            }
          }}>Add control point</button>
          <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            {stats.count} points · mean error {stats.meanM == null ? '—' : `${stats.meanM} m`} ·
            max {stats.maxM == null ? '—' : `${stats.maxM} m`} ·
            95th percentile {stats.p95M == null ? '—' : `${stats.p95M} m`}
            {stats.count > 0 && stats.count < 5 ? ' · need at least 5 before reporting' : ''}
          </div>
        </div>
      </div>
    </section>
  );
}
