import { useEffect, useState } from 'react';
import { getTrash, restoreTrash, purgeTrash, errorMessage } from '../../api.js';

/** Super Admin trash: soft-deleted records remain restorable for the configured retention window. */
export default function TrashPanel({ onChange }) {
  const [data, setData] = useState({ retentionDays: 30, locations: [], routes: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setLoading(true); setErr('');
    try { setData(await getTrash()); }
    catch (e) { setErr(errorMessage(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function restore(type, item) {
    if (!window.confirm(`Restore “${item.name || item.routeName}”?`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await restoreTrash(type, type === 'route' ? item.routeId : item.locationId);
      setMsg('Record restored.');
      await load(); onChange?.();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  async function purge(type, item) {
    const label = item.name || item.routeName;
    if (!window.confirm(`Delete “${label}” permanently? This cannot be undone.`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await purgeTrash(type, type === 'route' ? item.routeId : item.locationId);
      setMsg('Record permanently deleted.');
      await load(); onChange?.();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  const Row = ({ type, item }) => (
    <tr>
      <td>
        <strong>{item.name || item.routeName}</strong>
        <div className="muted" style={{ fontSize: 12 }}>
          {type === 'route' ? `Route #${item.routeId}` : `Location #${item.locationId}`}
          {item.deletedAt ? ` · deleted ${new Date(item.deletedAt).toLocaleString()}` : ''}
        </div>
      </td>
      <td className="muted">{item.category || (type === 'route' ? item.status : '')}</td>
      <td>
        <div className="actions">
          <button type="button" className="secondary" onClick={() => restore(type, item)} disabled={busy}>Restore</button>
          <button type="button" className="danger" onClick={() => purge(type, item)} disabled={busy}>Delete forever</button>
        </div>
      </td>
    </tr>
  );

  return (
    <section>
      <div className="section-head">
        <div>
          <div className="section-title">🗑️ Trash</div>
          <div className="muted">
            Soft-deleted records are hidden from the public. They stay restorable for {data.retentionDays} days.
            Permanent deletion is Super Admin only and is recorded in the audit log.
          </div>
        </div>
        <button type="button" onClick={load} disabled={loading || busy}>Refresh</button>
      </div>

      {err && <div className="alert error" style={{ marginBottom: 10 }}>{err}</div>}
      {msg && <div className="alert success" style={{ marginBottom: 10 }}>{msg}</div>}
      {loading && <p className="muted">Loading trash…</p>}

      {!loading && (
        <>
          <h3 style={{ marginTop: 18 }}>Locations ({data.locations.length})</h3>
          {data.locations.length === 0 ? <p className="muted">No deleted locations.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Location</th><th>Category</th><th>Actions</th></tr></thead>
                <tbody>{data.locations.map((l) => <Row key={l.locationId} type="location" item={l} />)}</tbody>
              </table>
            </div>
          )}

          <h3 style={{ marginTop: 22 }}>Routes ({data.routes.length})</h3>
          {data.routes.length === 0 ? <p className="muted">No deleted routes.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Route</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>{data.routes.map((r) => <Row key={r.routeId} type="route" item={r} />)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
