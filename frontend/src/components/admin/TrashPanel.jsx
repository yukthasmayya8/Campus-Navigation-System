import { useEffect, useState } from 'react';
import {
  errorMessage, getAdminTrash, restoreTrashedLocation, restoreTrashedRoute,
} from '../../api.js';

function daysLeft(expiresAt) {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000));
}

export default function TrashPanel({ onChange }) {
  const [data, setData] = useState({ locations: [], routes: [], retentionDays: 60 });
  const [kind, setKind] = useState('locations');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setLoading(true); setErr('');
    try { setData(await getAdminTrash()); }
    catch (e) { setErr(errorMessage(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function restore(item) {
    setBusyId(item.locationId ?? item.routeId); setErr(''); setMsg('');
    try {
      if (kind === 'locations') await restoreTrashedLocation(item.locationId);
      else await restoreTrashedRoute(item.routeId);
      setMsg(`${kind === 'locations' ? 'Location' : 'Route'} restored.`);
      await load();
      onChange?.();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusyId(null); }
  }

  const items = data[kind] || [];
  return (
    <section>
      <div className="section-head">
        <div>
          <div className="section-title">🗑️ Trash</div>
          <div className="muted" style={{ fontSize: 12 }}>Items are automatically and permanently removed after {data.retentionDays} days.</div>
        </div>
      </div>
      {err && <div className="alert error" role="alert" style={{ marginBottom: 10 }}>{err}</div>}
      {msg && <div className="alert success" role="status" style={{ marginBottom: 10 }}>{msg}</div>}
      <div className="sort-row" style={{ marginBottom: 12 }}>
        <button type="button" className={kind === 'locations' ? 'secondary' : ''} onClick={() => setKind('locations')}>
          Locations ({data.locations.length})
        </button>
        <button type="button" className={kind === 'routes' ? 'secondary' : ''} onClick={() => setKind('routes')}>
          Routes ({data.routes.length})
        </button>
      </div>
      {loading ? <p className="muted">Loading Trash…</p> : items.length === 0 ? (
        <div className="empty-card"><div className="empty-title">No deleted {kind}.</div></div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Deleted</th><th>Permanent removal</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const id = item.locationId ?? item.routeId;
                const name = kind === 'locations' ? item.name : item.routeName;
                const detail = kind === 'locations'
                  ? item.description
                  : `#${item.sourceLocationId} → #${item.destinationLocationId} · ${item.status}`;
                const days = daysLeft(item.expiresAt);
                return (
                  <tr key={id}>
                    <td><strong>{name}</strong>{detail && <div className="muted" style={{ fontSize: 12 }}>{detail}</div>}</td>
                    <td>{new Date(item.deletedAt).toLocaleDateString()}</td>
                    <td>{days === 0 ? 'Expired — cleanup pending' : `${days} day${days === 1 ? '' : 's'} left`}</td>
                    <td><button type="button" className="secondary" disabled={busyId === id} onClick={() => restore(item)}>Restore</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
