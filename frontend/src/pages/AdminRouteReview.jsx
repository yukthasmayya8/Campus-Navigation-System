import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MapView from '../components/MapView.jsx';
import { me, adminLocations, adminCalculatedPairs, adminCalculatedPreview, createDraftRoute } from '../api.js';
import { formatDistance } from '../lib/geo.js';

export default function AdminRouteReview() {
  const nav = useNavigate();
  const [locations, setLocations] = useState([]);
  const [pairs, setPairs] = useState([]);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [preview, setPreview] = useState(null);
  const [selectedGraph, setSelectedGraph] = useState(0);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        await me();
      } catch (e) {
        if (e?.status === 401 || e?.status === 403) { nav('/admin/login'); return; }
        setErr(e?.message || 'Could not verify admin session.');
      }
      try {
        const locs = await adminLocations();
        setLocations(Array.isArray(locs) ? locs : []);
      } catch (e) { setErr(e?.message || 'Failed to load locations.'); }
      try {
        const res = await adminCalculatedPairs(80);
        setPairs(Array.isArray(res?.items) ? res.items : []);
      } catch (e) { /* pairs list is optional */ }
    })();
  }, [nav]);

  async function loadPreview(f = fromId, t = toId) {
    const from = String(f || '');
    const to = String(t || '');
    if (!from || !to || from === to) { setErr('Select two different buildings.'); return; }
    setBusy(true); setErr(''); setMsg(''); setPreview(null); setSelectedGraph(0);
    try {
      const data = await adminCalculatedPreview(from, to);
      setPreview(data);
      if (!data?.graphRoutes?.length) setMsg('No calculated graph route found for this pair.');
    } catch (e) { setErr(e?.message || 'Could not load preview.'); }
    finally { setBusy(false); }
  }

  async function saveDraft() {
    const g = preview?.graphRoutes?.[selectedGraph];
    if (!g || !fromId || !toId) return;
    const points = (g.geometry || []).map((p, i) => ({ latitude: p.latitude, longitude: p.longitude, sequenceNumber: i + 1 }));
    if (points.length < 2) { setErr('Calculated route has no usable geometry.'); return; }
    setBusy(true); setErr(''); setMsg('');
    try {
      await createDraftRoute({
        sourceLocationId: Number(fromId),
        destinationLocationId: Number(toId),
        routeName: `Calculated: ${preview?.directRecorded?.[0]?.routeName || 'Campus route'} (${fromId}-${toId})`,
        directionality: 'bidirectional',
        hasStairs: null, hasRamp: null, isCovered: null,
        notes: 'Saved from calculated graph preview for admin review.',
        points,
        waypointLocationIds: [],
      });
      setMsg('Saved as draft route. Review/publish it in Routes.');
    } catch (e) { setErr(e?.message || 'Could not save draft route.'); }
    finally { setBusy(false); }
  }

  const graphRoutes = Array.isArray(preview?.graphRoutes) ? preview.graphRoutes : [];
  const selected = graphRoutes[selectedGraph] || null;
  const routeForMap = selected ? { routeId: `calc-${selectedGraph}`, points: selected.geometry || [], distanceMeters: selected.distance || 0 } : null;

  return (
    <div style={{ padding: 16, maxWidth: 1100, margin: '0 auto' }}>
      <div style={{ display:'flex', justifyContent:'space-between', gap:8, alignItems:'center', flexWrap:'wrap' }}>
        <div>
          <h2 style={{ margin: 0 }}>Calculated Route Review</h2>
          <p style={{ margin: '4px 0 0', color:'#555' }}>Preview calculated (graph) routes between buildings. Save correct ones as draft routes for review/publish.</p>
        </div>
        <button type="button" onClick={() => nav('/admin')}>Back to Admin</button>
      </div>

      {err && <div className="alert error" style={{ marginTop: 10 }}>{err}</div>}
      {msg && <div className="alert info" style={{ marginTop: 10 }}>{msg}</div>}

      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr auto', gap:8, marginTop: 12 }}>
        <label>From
          <select value={fromId} onChange={(e)=>setFromId(e.target.value)}>
            <option value="">Select building</option>
            {locations.map((l) => <option key={l.locationId} value={l.locationId}>{l.name}</option>)}
          </select>
        </label>
        <label>To
          <select value={toId} onChange={(e)=>setToId(e.target.value)}>
            <option value="">Select building</option>
            {locations.map((l) => <option key={l.locationId} value={l.locationId}>{l.name}</option>)}
          </select>
        </label>
        <div style={{ display:'flex', alignItems:'end' }}>
          <button type="button" className="primary" onClick={() => loadPreview()} disabled={busy}>{busy ? 'Loading...' : 'Preview'}</button>
        </div>
      </div>

      <div style={{ marginTop: 14, borderRadius: 12, overflow:'hidden', border:'1px solid #ddd' }}>
        <MapView
          locations={locations.filter((l)=>String(l.locationId)===String(fromId) || String(l.locationId)===String(toId))}
          route={routeForMap}
          alternativeRoutes={graphRoutes.map((g,i)=>({ routeId:`calc-${i}`, points:g.geometry||[], distanceMeters:g.distance||0 }))}
          startId={Number(fromId)||null}
          destinationId={Number(toId)||null}
          height={420}
          fit
        />
      </div>

      {preview && (
        <div style={{ marginTop: 12 }}>
          <div><strong>Direct recorded routes:</strong> {preview.directRecordedCount || 0}</div>
          <div style={{ marginTop: 8, display:'flex', gap:8, flexWrap:'wrap' }}>
            {graphRoutes.map((g, i) => (
              <button key={i} type="button" className={i===selectedGraph ? 'secondary' : ''} onClick={() => setSelectedGraph(i)}>
                Calculated option {i+1} ({formatDistance(g.distance || 0)})
              </button>
            ))}
            {!graphRoutes.length && <span style={{ color:'#666' }}>No calculated route.</span>}
          </div>
          {selected && (
            <div style={{ marginTop: 10, display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
              <span>Selected: {formatDistance(selected.distance || 0)}</span>
              <button type="button" className="primary" onClick={saveDraft} disabled={busy || !selected}>Save selected as draft route</button>
              <span style={{ color:'#666', fontSize:12 }}>Admin can then review/publish in Routes.</span>
            </div>
          )}
        </div>
      )}

      <div style={{ marginTop: 18 }}>
        <h3 style={{ marginBottom: 8 }}>Pairs missing direct recorded route (calculated path exists)</h3>
        <div style={{ maxHeight: 260, overflow:'auto', border:'1px solid #eee', borderRadius: 8 }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize: 13 }}>
            <thead><tr><th style={{textAlign:'left',padding:8}}>From</th><th style={{textAlign:'left',padding:8}}>To</th><th style={{textAlign:'left',padding:8}}>Distance</th><th style={{padding:8}}>Action</th></tr></thead>
            <tbody>
              {pairs.map((p) => (
                <tr key={`${p.fromId}-${p.toId}`}>
                  <td style={{padding:8,borderTop:'1px solid #f0f0f0'}}>{p.fromName}</td>
                  <td style={{padding:8,borderTop:'1px solid #f0f0f0'}}>{p.toName}</td>
                  <td style={{padding:8,borderTop:'1px solid #f0f0f0'}}>{formatDistance(p.distanceMeters)}</td>
                  <td style={{padding:8,borderTop:'1px solid #f0f0f0'}}><button type="button" onClick={() => { const f=String(p.fromId); const t=String(p.toId); setFromId(f); setToId(t); loadPreview(f,t); }}>Preview</button></td>
                </tr>
              ))}
              {!pairs.length && <tr><td colSpan={4} style={{padding:10,color:'#666'}}>No calculated-only pairs found (or load failed).</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
