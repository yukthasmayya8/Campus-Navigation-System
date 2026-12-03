import { useEffect, useRef, useState } from 'react';
import {
  adminLocationsAll, createLocation, updateLocation, deactivateLocation, reactivateLocation, deleteLocation, trashLocation,

  uploadImage, errorMessage,
} from '../../api.js';
import { LocationPicker } from '../MapView.jsx';
import HistoryPanel from './HistoryPanel.jsx';
import { useLocationCapture } from '../../hooks/useLocationCapture.js';
import { useFieldSurvey } from '../../hooks/useFieldSurvey.js';
import { formatFixCoordinates, normalisePosition, secureContextAllowed, validateCoordinateInput, SURVEY_LIMITS } from '../../lib/geolocation.js';
import { compareSurveySessions } from '../../lib/survey.js';
import { haversine } from '../../lib/geo.js';

const EMPTY = { name: '', description: '', category: 'Other', latitude: '', longitude: '', imageUrl: '', confirmNearby: false };
const NO_FIX_META = { source: '', accuracy: null, timestamp: null, quality: null };
const NO_SURVEY = {
  surveyAccuracy: null, surveyedAt: null, surveySampleCount: null,
  surveyDurationSeconds: null, surveyMethod: null, surveySessions: null,
};

export default function LocationManager({ user, onChange }) {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editing, setEditing] = useState(null); // null | 'new' | location
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [history, setHistory] = useState(null);
  const [gpsMeta, setGpsMeta] = useState(NO_FIX_META);
  const [surveyMeta, setSurveyMeta] = useState(NO_SURVEY);
  const [surveySessions, setSurveySessions] = useState([]);
  const [surveyComparison, setSurveyComparison] = useState(null);
  const [movedFromSurveyM, setMovedFromSurveyM] = useState(null);
  const [liveFix, setLiveFix] = useState(null);
  const [liveGpsMessage, setLiveGpsMessage] = useState('');
  const gps = useLocationCapture();
  const survey = useFieldSurvey();
  const fileRef = useRef(null);
  const autoCoordinateAssigned = useRef(false);

  async function load() {
    setLoading(true); setErr('');
    try { setLocations(await adminLocationsAll({ limit: 100, offset: 0 })); }
    catch (e) { setErr(errorMessage(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (editing === null) {
      setLiveFix(null);
      setLiveGpsMessage('');
      return undefined;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation || !secureContextAllowed()) {
      setLiveGpsMessage('Live GPS needs location permission and a secure HTTPS connection. You can still enter coordinates or place the pin manually.');
      return undefined;
    }
    let active = true;
    let watchId;
    setLiveGpsMessage('Detecting your current position…');
    try {
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          if (!active) return;
          const fix = normalisePosition(position);
          setLiveFix(fix);
          setLiveGpsMessage(`Live device position · ±${Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : '?'} m`);
          if (editing === 'new' && !autoCoordinateAssigned.current && form.latitude === '' && form.longitude === ''
            && Number.isFinite(fix.accuracy) && fix.accuracy <= 30
            && Date.now() - fix.timestamp <= 15000) {
            const coords = formatFixCoordinates(fix);
            autoCoordinateAssigned.current = true;
            setForm((current) => ({ ...current, ...coords }));
            setGpsMeta({ source: 'gps', accuracy: fix.accuracy, timestamp: fix.timestamp, quality: fix.accuracy <= 20 ? 'good' : 'acceptable' });
            setMsg('Current GPS coordinates filled automatically. Check the live marker and accuracy circle before saving.');
          }
        },
        (error) => {
          if (!active) return;
          setLiveGpsMessage(error.code === 1
            ? 'Location permission denied. Allow location access to show your live position on the map.'
            : error.code === 2 ? 'Current position is unavailable. You can still place the pin manually.'
              : 'GPS timed out while finding your position. Waiting for another fix.');
        },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
      );
    } catch {
      setLiveGpsMessage('Could not start live GPS. You can still place the pin manually.');
    }
    return () => {
      active = false;
      if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
    };
  }, [editing, form.latitude, form.longitude]);

  const setF = (k) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: value }));
    // A hand-edited coordinate is no longer the captured fix, so hide GPS accuracy metadata.
    if (k === 'latitude' || k === 'longitude') {
      autoCoordinateAssigned.current = true;
      setGpsMeta(NO_FIX_META); setSurveyMeta(NO_SURVEY);
      setSurveySessions([]); setSurveyComparison(null); setMovedFromSurveyM(null);
    }
  };

  function closeEditor() {
    gps.reset();
    survey.reset();
    setGpsMeta(NO_FIX_META);
    setSurveyMeta(NO_SURVEY);
    setSurveySessions([]); setSurveyComparison(null); setMovedFromSurveyM(null);
    setEditing(null);
  }

  function startNew() {
    gps.reset();
    survey.reset();
    setGpsMeta(NO_FIX_META);
    setSurveyMeta(NO_SURVEY);
    setSurveySessions([]); setSurveyComparison(null); setMovedFromSurveyM(null);
    autoCoordinateAssigned.current = false;
    setEditing('new'); setForm(EMPTY); setErr(''); setMsg('');
  }

  function startEdit(loc) {
    gps.reset();
    survey.reset();
    setGpsMeta(NO_FIX_META);
    setSurveyMeta({
      surveyAccuracy: loc.surveyAccuracy ?? null,
      surveyedAt: loc.surveyedAt ?? null,
      surveySampleCount: loc.surveySampleCount ?? null,
      surveyDurationSeconds: loc.surveyDurationSeconds ?? null,
      surveyMethod: loc.surveyMethod ?? null,
      surveySessions: loc.surveySessions ?? null,
    });
    setSurveySessions(Array.isArray(loc.surveySessions) ? loc.surveySessions : []);
    setSurveyComparison(null); setMovedFromSurveyM(null);
    autoCoordinateAssigned.current = true;
    setEditing(loc);
    setForm({
      name: loc.name, description: loc.description || '', category: loc.category || 'Other',
      latitude: loc.latitude, longitude: loc.longitude,
      imageUrl: loc.imageUrl || '', confirmNearby: false,
    });
    setErr(''); setMsg('');
  }

  async function captureLocation() {
    setErr('');
    const result = await gps.capture();
    if (!result) return;
    const coords = formatFixCoordinates(result.fix);
    autoCoordinateAssigned.current = true;
    setForm((f) => ({ ...f, latitude: coords.latitude, longitude: coords.longitude }));
    setGpsMeta({ source: 'gps', accuracy: result.fix.accuracy, timestamp: result.fix.timestamp, quality: result.quality });
    setMsg(result.warning || `GPS fix captured (±${Math.round(result.fix.accuracy)} m). Review the map pin before saving.`);
  }

  async function runFieldSurvey() {
    setErr(''); setMsg('');
    const result = await survey.survey();
    if (!result) return;
    const coords = formatFixCoordinates({ latitude: result.latitude, longitude: result.longitude });
    autoCoordinateAssigned.current = true;
    setForm((f) => ({ ...f, latitude: coords.latitude, longitude: coords.longitude }));
    setGpsMeta(NO_FIX_META);
    setMovedFromSurveyM(null);
    const session = {
      latitude: result.latitude, longitude: result.longitude,
      accuracy: result.accuracy, samples: result.sampleCount, at: result.capturedAt,
    };
    const sessions = [...surveySessions, session];
    setSurveySessions(sessions);
    if (sessions.length >= 2) setSurveyComparison(compareSurveySessions(sessions[0], sessions[sessions.length - 1]));
    setSurveyMeta({
      surveyAccuracy: result.accuracy,
      surveyedAt: result.capturedAt,
      surveySampleCount: result.sampleCount,
      surveyDurationSeconds: result.durationSeconds,
      surveyMethod: result.surveyMethod,
      surveySessions: sessions,
    });
    setMsg(`Field survey complete: ${result.sampleCount} fixes over ${result.durationSeconds}s, 95% radius ±${result.accuracy} m (spread ${result.spreadMeters} m). Cross-check against satellite imagery before saving.`);
  }

  async function handleUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setErr('');
    try {
      const { url } = await uploadImage(file);
      setForm((f) => ({ ...f, imageUrl: url }));
      setMsg('Image uploaded. Save the location to keep it.');
    } catch (ex) { setErr(errorMessage(ex)); } finally { setUploading(false); }
  }

  async function save() {
    setErr(''); setMsg('');
    const name = form.name.trim();
    if (!name) { setErr('Building name is required.'); return; }
    const coords = validateCoordinateInput(form.latitude, form.longitude);
    if (!coords.ok) { setErr(coords.message); return; }
    setBusy(true);
    try {
      const payload = {
        name,
        description: form.description.trim(),
        category: form.category || 'Other',
        latitude: coords.latitude,
        longitude: coords.longitude,
        imageUrl: form.imageUrl || null,
        confirmNearby: Boolean(form.confirmNearby),
        ...surveyMeta,
      };
      if (editing === 'new') { await createLocation(payload); setMsg('Location created.'); }
      else { await updateLocation(editing.locationId, { ...payload, expectedVersion: editing.versionNumber }); setMsg('Location updated.'); }
      gps.reset();
      survey.reset();
      setGpsMeta(NO_FIX_META);
      setSurveyMeta(NO_SURVEY);
      setEditing(null);
      await load();
      onChange?.();
    } catch (ex) {
      if (ex.code === 'NEARBY_LOCATION') {
        const near = ex.details?.nearby?.[0];
        setErr(`Another building${near?.name ? ` (“${near.name}”)` : ''} is within ${ex.details?.radiusMeters || 15} m. Tick “Confirm anyway” to register it here.`);
      } else {
        const first = Array.isArray(ex.details) ? ex.details[0] : null;
        setErr(first ? `${first.field ? `${first.field}: ` : ''}${first.message}` : errorMessage(ex));
      }
    } finally { setBusy(false); }
  }

  async function toggleStatus(loc) {
    const action = loc.status === 'active' ? 'Deactivate' : 'Reactivate';
    if (!window.confirm(`${action} “${loc.name}”?`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      if (loc.status === 'active') await deactivateLocation(loc.locationId, loc.versionNumber);
      else await reactivateLocation(loc.locationId, loc.versionNumber);
      setMsg(`Location ${action.toLowerCase()}d.`);
      await load();
      onChange?.();
    } catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
  }

  async function removeLocation(loc) {
    if (!window.confirm(`Move “${loc.name}” to the trash? A Super Admin can restore it for 30 days.`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await deleteLocation(loc.locationId, loc.versionNumber);
      setMsg('Location moved to trash.');      await load();
      onChange?.();
    } catch (ex) { setErr(errorMessage(ex)); } finally { setBusy(false); }
  }

  const filtered = locations.filter((l) => {
    const q = filter.trim().toLowerCase();
    return (!q || l.name.toLowerCase().includes(q)) && (statusFilter === 'all' || l.status === statusFilter);
  });

  const pickerValue = form.latitude !== '' && form.longitude !== '' && Number.isFinite(Number(form.latitude)) && Number.isFinite(Number(form.longitude))
    ? { lat: Number(form.latitude), lng: Number(form.longitude) } : null;
  const capturedCoords = gps.fix ? formatFixCoordinates(gps.fix) : null;
  const fixLabel = gps.status === 'waiting' ? 'Waiting for GPS…'
    : gps.status === 'captured' ? 'Recapture location'
      : gps.status === 'error' ? 'Retry location capture' : '📍 Capture My Current Location';
  const surveyLabel = survey.status === 'surveying' ? 'Surveying…'
    : survey.status === 'done' ? 'Re-run field survey (45 s)' : '🧭 Field survey (45 s)';

  return (
    <section>
      <div className="section-head">
        <div className="section-title">📍 Campus locations</div>
        <button type="button" className="primary" style={{ width: 'auto', fontSize: 13, padding: '9px 14px' }} onClick={startNew}>+ Add location</button>
      </div>

      {err && <div className="alert error" style={{ marginBottom: 10 }}>{err}</div>}
      {msg && <div className="alert success" style={{ marginBottom: 10 }}>{msg}</div>}

      <div className="toolbar">
        <input type="search" placeholder="Search by name…" value={filter} onInput={(e) => setFilter(e.target.value)} />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {loading ? <p className="muted">Loading locations…</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Coordinates</th><th>Survey</th><th>Status</th><th>Ver.</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {filtered.length === 0 && <tr><td colSpan={6} className="muted" style={{ textAlign: 'center', padding: 22 }}>No locations found.</td></tr>}
              {filtered.map((loc) => (
                <tr key={loc.locationId}>
                  <td>
                    <strong>{loc.name}</strong>
                    {loc.imageUrl && <span title="Has photo"> 📷</span>}
                    <div className="muted" style={{ fontSize: 12 }}>{loc.category || 'Other'} · {loc.description?.slice(0, 54) || ''}</div>
                  </td>
                  <td className="mono">{Number(loc.latitude).toFixed(5)}, {Number(loc.longitude).toFixed(5)}</td>
                  <td>{loc.surveyedAt
                    ? <span title={`${loc.surveySampleCount || 0} samples over ${loc.surveyDurationSeconds || 0}s`}>✅ ±{Math.round(loc.surveyAccuracy || 0)} m</span>
                    : <span className="muted">Not surveyed</span>}</td>
                  <td><span className={`badge ${loc.status}`}>{loc.status}</span></td>
                  <td className="muted">v{loc.versionNumber}</td>
                  <td>
                    <div className="actions">
                      <button type="button" onClick={() => startEdit(loc)}>Edit</button>
                      <button type="button" className={loc.status === 'active' ? 'danger' : 'secondary'} onClick={() => toggleStatus(loc)} disabled={busy}>
                        {loc.status === 'active' ? 'Deactivate' : 'Reactivate'}
                      </button>
                      <button type="button" className="danger" onClick={() => moveLocationToTrash(loc)} disabled={busy}>Move to Trash</button>
                      <button type="button" onClick={() => setHistory(loc)}>History</button>
                      <button type="button" className="danger" onClick={() => removeLocation(loc)} disabled={busy}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing !== null && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) closeEditor(); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={editing === 'new' ? 'Add location' : `Edit ${editing.name}`}>
            <div className="modal-head">
              <div>
                <h3>{editing === 'new' ? 'Add new location' : `Edit ${editing.name}`}</h3>
                <div className="muted">Stand outdoors at the building entrance, capture your GPS fix, then review the pin before saving.</div>
              </div>
              <button type="button" className="icon ghost" onClick={closeEditor} aria-label="Close">✕</button>
            </div>
            <div className="modal-body stack">
              <label>Building name *
                <input value={form.name} maxLength={150} onChange={setF('name')} placeholder="e.g. Main Block" />
              </label>
              <label>Description
                <textarea value={form.description} maxLength={4000} rows={3} onChange={setF('description')} placeholder="Brief description of this building or facility…" />
              </label>
              <label>Category
                <select value={form.category} onChange={setF('category')}>
                  <option>Academic</option>
                  <option>Admin</option>
                  <option>Library</option>
                  <option>Food</option>
                  <option>Sports</option>
                  <option>Other</option>
                </select>
              </label>

              <div className="loc-card">
                <div className="loc-card-body">
                  <div className="loc-card-name" style={{ fontSize: 13 }}>GPS capture</div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button type="button" className="primary" onClick={captureLocation} disabled={gps.status === 'waiting' || busy} style={{ width: '100%', fontSize: 14 }}>
                      {fixLabel}
                    </button>
                    {gps.status === 'waiting' && <button type="button" onClick={gps.cancel}>Cancel capture</button>}
                  </div>
                  {gps.status === 'waiting' && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Waiting for a fresh fix with accuracy of 30 m or better. Enable device location services and stay outdoors.</div>}
                  {gps.message && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>{gps.message}</div>}
                  {gps.error && <div className="alert warn" style={{ marginTop: 8, fontSize: 12 }}>{gps.error}</div>}
                  {capturedCoords && (
                    <div style={{ marginTop: 8, fontSize: 12 }}>
                      <div className="muted">Last captured fix{gpsMeta.source !== 'gps' ? ' (coordinates below were edited afterwards)' : ''}:</div>
                      <div className="mono">{capturedCoords.latitude}, {capturedCoords.longitude}</div>
                      <div className="muted">
                        ±{Math.round(gps.fix.accuracy)} m · {new Date(gps.fix.timestamp).toLocaleString()} · {gps.quality === 'good' ? 'good fix' : 'acceptable fix'}
                      </div>
                      {Number.isFinite(gps.spreadMeters) && gps.spreadMeters > 0 && (
                        <div className="muted">Position spread during capture: ±{Math.round(gps.spreadMeters)} m</div>
                      )}
                      {Number.isFinite(gps.fix?.accuracy) && gps.fix.accuracy > 20 && (
                        <div className="alert warn" style={{ marginTop: 8, fontSize: 12 }}>
                          GPS accuracy is ±{Math.round(gps.fix.accuracy)} m (above 20 m). You can still use these values or fine-tune manually.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="loc-card">
                <div className="loc-card-body">
                  <div className="loc-card-name" style={{ fontSize: 13 }}>Field survey mode</div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    Stand at the building entrance (not the roof centre). Collects fixes for {Math.round(SURVEY_LIMITS.durationMs / 1000)}-{Math.round(SURVEY_LIMITS.maxDurationMs / 1000)} s, needs at least {SURVEY_LIMITS.minSamples} fixes at or below {SURVEY_LIMITS.maxAccuracyM} m, and stores a local-frame centre, its 95% radius, method, timestamp and your administrator ID.
                  </div>
                  {surveyMeta.surveyedAt && (
                    <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                      Last survey: ±{Math.round(surveyMeta.surveyAccuracy || 0)} m · {surveyMeta.surveySampleCount || 0} samples · {new Date(surveyMeta.surveyedAt).toLocaleString()}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button type="button" className="secondary" onClick={runFieldSurvey} disabled={survey.status === 'surveying' || busy} style={{ width: '100%', fontSize: 13 }}>
                      {surveyLabel}
                    </button>
                    {survey.status === 'surveying' && <button type="button" onClick={survey.cancel}>Cancel survey</button>}
                  </div>
                  {(survey.status === 'surveying' || survey.progress?.count > 0) && (
                      <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                        Live: {survey.progress?.count || 0}/{SURVEY_LIMITS.minSamples} fixes · current ±{survey.progress?.accuracy == null ? '?' : Math.round(survey.progress.accuracy)} m · spread ±{Math.round(survey.progress?.spreadMeters || 0)} m
                      </div>
                    )}
                    {surveyComparison && (
                      <div className={`alert ${surveyComparison.flag ? 'warn' : 'success'}`} style={{ fontSize: 12, marginTop: 8 }}>
                        {surveyComparison.message}
                      </div>
                    )}
                    {movedFromSurveyM != null && (
                      <div className="alert warn" style={{ fontSize: 12, marginTop: 8 }}>
                        Marker moved {movedFromSurveyM} m from the surveyed point. Survey metadata was cleared — re-survey before saving as verified.
                      </div>
                    )}
                    {survey.message && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>{survey.message}</div>}
                  {survey.error && <div className="alert warn" style={{ marginTop: 8, fontSize: 12 }}>{survey.error}</div>}
                  {survey.result && (
                    <div style={{ marginTop: 8, fontSize: 12 }}>
                      <div className="mono">{Number(survey.result.latitude).toFixed(7)}, {Number(survey.result.longitude).toFixed(7)}</div>
                      <div className="muted">{survey.result.sampleCount} retained fixes · 95% radius ±{survey.result.accuracy} m · spread ±{survey.result.spreadMeters} m · {survey.result.surveyMethod}. Cross-check this pin against satellite imagery.</div>
                    </div>
                  )}
                </div>
              </div>

              <div className="row">
                <label>Latitude *
                  <input type="number" step="any" value={form.latitude} onChange={setF('latitude')} placeholder="Captured or entered manually" />
                </label>
                <label>Longitude *
                  <input type="number" step="any" value={form.longitude} onChange={setF('longitude')} placeholder="Captured or entered manually" />
                </label>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>Manual fallback: enter values or tap/drag the map pin. This is allowed when GPS is weak, but it is a manual choice rather than a device claim.</div>
              <LocationPicker
                value={pickerValue}
                currentPosition={liveFix}
                onChange={(v) => {
                  autoCoordinateAssigned.current = true;
                  const moved = surveyMeta.surveyedAt && Number.isFinite(Number(form.latitude)) && Number.isFinite(Number(form.longitude))
                    ? haversine(
                      { latitude: Number(form.latitude), longitude: Number(form.longitude) },
                      { latitude: v.lat, longitude: v.lng },
                    ) : null;
                  setMovedFromSurveyM(moved == null ? null : Number(moved.toFixed(1)));
                  setForm((f) => ({ ...f, latitude: v.lat.toFixed(7), longitude: v.lng.toFixed(7) }));
                  setGpsMeta(NO_FIX_META); setSurveyMeta(NO_SURVEY);
                  setSurveySessions([]); setSurveyComparison(null);
                }}
                others={locations.filter((l) => editing === 'new' || l.locationId !== editing.locationId)}
                accuracyM={gpsMeta.source === 'gps' && gps.fix ? gps.fix.accuracy : null}
                height={230}
              />
              {liveGpsMessage && <div className="muted" role="status" style={{ fontSize: 12, marginTop: -4 }}>{liveGpsMessage}</div>}
              <label>Building photo URL
                <input value={form.imageUrl} onChange={setF('imageUrl')} placeholder="https://… or upload below" />
              </label>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }} onChange={handleUpload} />
              <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? '⏳ Uploading…' : '📷 Upload photo (compressed automatically)'}
              </button>
              {form.imageUrl && <img src={form.imageUrl} alt="Location preview" style={{ width: '100%', maxHeight: 280, objectFit: 'contain', background: 'var(--surface-alt)', borderRadius: 12 }} onError={(e) => { e.currentTarget.style.display = 'none'; }} />}

              <label className="checkline">
                <input type="checkbox" checked={form.confirmNearby} onChange={setF('confirmNearby')} />
                <span>Register even if another building is very close (confirm the pin is correct).</span>
              </label>
            </div>
            <div className="modal-foot">
              <button type="button" onClick={closeEditor} disabled={busy}>Cancel</button>
              <button type="button" className="primary" onClick={save} disabled={busy || !form.name.trim() || form.latitude === '' || form.longitude === ''}>
                {busy ? 'Saving…' : editing === 'new' ? 'Add location' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {history && (
        <HistoryPanel
          entityType="location"
          entityId={history.locationId}
          entityName={history.name}
          canRestore={Boolean(user?.canRestore)}
          onClose={() => setHistory(null)}
          onChanged={load}
        />
      )}
    </section>
  );
}
