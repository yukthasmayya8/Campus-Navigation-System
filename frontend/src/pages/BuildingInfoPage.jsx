import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import MapView from '../components/MapView.jsx';
import { getLocation } from '../api.js';

/** Full public building information page (second click from the building browser). */
export default function BuildingInfoPage() {
  const { id } = useParams();
  const [location, setLocation] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    let ignore = false;
    setStatus('loading');
    getLocation(id)
      .then((loc) => { if (!ignore) { setLocation(loc); setStatus('success'); } })
      .catch((e) => {
        if (ignore) return;
        setError(e?.status === 404 ? 'This building is not available.' : e.message || 'Could not load this building.');
        setStatus('error');
      });
    return () => { ignore = true; };
  }, [id]);

  return (
    <div className="public-page" style={{ minHeight: '100dvh', overflow: 'auto' }}>
      <header className="public-header" style={{ position: 'sticky', top: 0 }}>
        <div className="public-brand">
          <span className="brand-icon" aria-hidden="true">🏢</span>
          <span>{location?.name || 'Building information'}<small>SMVITM campus · Bantakal</small></span>
        </div>
        <div className="header-actions">
          <Link to="/buildings" className="pill-link">← All buildings</Link>
          <Link to="/" className="pill-link">Campus map</Link>
        </div>
      </header>

      <main style={{ maxWidth: 860, margin: '0 auto', padding: '18px 16px 40px' }}>
        {status === 'loading' && (
          <div className="stack sm">
            <div className="skeleton" style={{ height: 280, borderRadius: 16 }} />
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-text" />
          </div>
        )}

        {status === 'error' && (
          <div className="stack sm">
            <div className="alert error">{error}</div>
            <Link to="/buildings" className="secondary">Back to buildings</Link>
          </div>
        )}

        {status === 'success' && location && (
          <article className="loc-card" style={{ overflow: 'hidden' }}>
            {location.imageUrl && !imageFailed ? (
              <img
                className="loc-card-img-full"
                src={location.imageUrl}
                alt={`Photo of ${location.name}`}
                onError={() => setImageFailed(true)}
              />
            ) : (
              <div className="loc-card-img-placeholder" role="img" aria-label="No photo available">🏢</div>
            )}
            <div className="loc-card-body stack sm" style={{ padding: 20 }}>
              <div className="loc-card-name" style={{ fontSize: 24 }}>{location.name}</div>
              <div className="loc-meta">
                <span className="chip blue">{location.category || 'Other'}</span>
                <span className="chip">📍 {Number(location.latitude).toFixed(6)}, {Number(location.longitude).toFixed(6)}</span>
              </div>
              <p className="loc-card-desc" style={{ fontSize: 15, lineHeight: 1.6 }}>
                {location.description || 'No description has been added for this building yet.'}
              </p>
              <div style={{ height: 260, borderRadius: 14, overflow: 'hidden' }}>
                <MapView
                  locations={[location]}
                  startId={null}
                  destinationId={location.locationId}
                  fit
                  height="100%"
                  defaultMapType="satellite"
                />
              </div>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <Link className="secondary" to={`/?to=${location.locationId}`} style={{ flex: 1 }}>
                  Navigate to {location.name}
                </Link>
                <Link className="secondary" to="/buildings" style={{ flex: 1 }}>Browse more buildings</Link>
              </div>
              <p className="muted" style={{ fontSize: 12 }}>
                Outdoor building-to-building directions only. Indoor navigation is not available.
              </p>
            </div>
          </article>
        )}
      </main>
    </div>
  );
}
