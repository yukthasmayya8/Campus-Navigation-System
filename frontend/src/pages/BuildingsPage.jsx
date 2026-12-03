import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import MapView from '../components/MapView.jsx';
import { getLocations } from '../api.js';

const CATEGORY_ICONS = { All: '🗂️', Academic: '🎓', Library: '📚', Food: '🍽️', Admin: '🏛️', Sports: '⚽', Other: '📍' };

/** Public building browser (no login). First click opens this browser; the next click opens the full building page. */
export default function BuildingsPage() {
  const nav = useNavigate();
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');

  useEffect(() => {
    let ignore = false;
    getLocations()
      .then((items) => { if (!ignore) { setLocations(items || []); setError(''); } })
      .catch((e) => { if (!ignore) setError(e.message || 'Could not load buildings.'); })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, []);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(locations.map((l) => l.category || 'Other'))).sort()],
    [locations],
  );
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return locations.filter((l) => (
      (category === 'All' || (l.category || 'Other') === category)
      && (!term || `${l.name} ${l.description || ''}`.toLowerCase().includes(term))
    ));
  }, [locations, query, category]);

  return (
    <div className="public-page" style={{ minHeight: '100dvh', overflow: 'auto' }}>
      <header className="public-header" style={{ position: 'sticky', top: 0 }}>
        <div className="public-brand">
          <span className="brand-icon" aria-hidden="true">🏢</span>
          <span>Buildings<small>SMVITM campus · Bantakal</small></span>
        </div>
        <div className="header-actions">
          <Link to="/" className="pill-link">← Campus map</Link>
        </div>
      </header>

      <main style={{ maxWidth: 1080, margin: '0 auto', padding: '18px 16px 40px' }}>
        <div style={{ height: 300, borderRadius: 16, overflow: 'hidden', marginBottom: 18 }}>
          <MapView
            locations={locations}
            fit
            height="100%"
            defaultMapType="satellite"
            onSelectLocation={(l) => nav(`/buildings/${l.locationId}`)}
          />
        </div>

        <div className="toolbar" style={{ marginBottom: 12 }}>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search buildings and facilities…"
            aria-label="Search buildings"
          />
        </div>

        <div className="chip-row" role="group" aria-label="Filter by category" style={{ marginBottom: 16 }}>
          {categories.map((c) => (
            <button key={c} type="button" className={`chip-btn${category === c ? ' active' : ''}`} onClick={() => setCategory(c)}>
              {CATEGORY_ICONS[c] || '📍'} {c}
            </button>
          ))}
        </div>

        {error && <div className="alert error">{error}</div>}
        {loading && <div className="skeleton-list">{[1, 2, 3].map((i) => <div key={i} className="skeleton-card" />)}</div>}
        {!loading && !error && visible.length === 0 && (
          <div className="empty-state">
            <div className="empty-icon">🏢</div>
            <div>No buildings match your search.</div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14 }}>
          {visible.map((l) => (
            <Link
              key={l.locationId}
              to={`/buildings/${l.locationId}`}
              style={{ textDecoration: 'none', color: 'inherit', border: '1px solid var(--line)', borderRadius: 16, overflow: 'hidden', background: '#fff' }}
            >
              {l.imageUrl
                ? <img className="loc-card-img" src={l.imageUrl} alt={`Photo of ${l.name}`} loading="lazy" />
                : <div className="loc-card-img-placeholder" aria-hidden="true">🏢</div>}
              <div className="loc-card-body">
                <div className="loc-card-name">{l.name}</div>
                <div className="loc-meta"><span className="chip blue">{l.category || 'Other'}</span></div>
                {l.description && <div className="loc-card-desc">{l.description.slice(0, 140)}{l.description.length > 140 ? '…' : ''}</div>}
                <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>Open building information →</div>
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
