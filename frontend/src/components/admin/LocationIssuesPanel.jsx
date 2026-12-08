import { useEffect, useState } from 'react';
import { adminLocationIssues, updateLocationIssue, errorMessage } from '../../api.js';

export default function LocationIssuesPanel() {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('open');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);

  async function load() {
    setLoading(true); setErr('');
    try { const data = await adminLocationIssues(status || undefined); setItems(data.items || []); }
    catch (e) { setErr(errorMessage(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [status]);

  async function setReportStatus(id, nextStatus) {
    const note = window.prompt('Internal note (optional):', '') ?? undefined;
    if (note === undefined) return;
    setBusy(id); setErr('');
    try { await updateLocationIssue(id, { status: nextStatus, adminNote: note || null }); await load(); }
    catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(null); }
  }

  return (
    <section>
      <div className="section-head">
        <div>
          <div className="section-title">Location issues</div>
          <div className="muted">User-submitted GPS/nearest-building reports. Reports never auto-change coordinates or graph data.</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="open">Open</option>
            <option value="reviewing">Reviewing</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
            <option value="duplicate">Duplicate</option>
            <option value="">All</option>
          </select>
          <button type="button" onClick={load} disabled={loading}>Refresh</button>
        </div>
      </div>
      {err && <div className="alert error" style={{ marginBottom: 10 }}>{err}</div>}
      {loading && <p className="muted">Loading...</p>}
      {!loading && items.length === 0 && <p className="muted">No reports for this filter.</p>}
      <div className="stack sm">
        {items.map((r) => (
          <div key={r.reportId} className="card" style={{ padding: 14 }}>
            <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <strong>#{r.reportId} - {r.category}</strong>
              <span className="chip blue">{r.status}</span>
            </div>
            {r.description && <p style={{ marginTop: 8 }}>{r.description}</p>}
            <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
              {r.latitude != null && r.longitude != null ? `GPS: ${Number(r.latitude).toFixed(6)}, ${Number(r.longitude).toFixed(6)}` : 'GPS: n/a'}
              {r.accuracyM != null ? ` (±${Math.round(r.accuracyM)} m)` : ''}
              {r.observedAt ? ` · observed ${new Date(r.observedAt).toLocaleString()}` : ''}
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              Nearest: {r.nearestBuildingName || 'n/a'}{r.nearestDistanceM != null ? ` (${Math.round(r.nearestDistanceM)} m)` : ''} · Source: {r.selectedSourceName || 'n/a'} ({r.sourceMode || 'n/a'}) · Destination: {r.selectedDestinationName || 'n/a'}
            </div>
            {Array.isArray(r.nearbyBuildings) && r.nearbyBuildings.length > 0 && (
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Nearby: {r.nearbyBuildings.map((b) => `${b.name} (${Math.round(b.distanceMeters)} m)`).join(', ')}</div>
            )}
            {r.adminNote && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}><strong>Admin note:</strong> {r.adminNote}</div>}
            <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button type="button" disabled={busy===r.reportId} onClick={() => setReportStatus(r.reportId, 'reviewing')}>Mark reviewing</button>
              <button type="button" disabled={busy===r.reportId} onClick={() => setReportStatus(r.reportId, 'resolved')}>Resolve</button>
              <button type="button" disabled={busy===r.reportId} onClick={() => setReportStatus(r.reportId, 'dismissed')}>Dismiss</button>
              <button type="button" disabled={busy===r.reportId} onClick={() => setReportStatus(r.reportId, 'duplicate')}>Duplicate</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
