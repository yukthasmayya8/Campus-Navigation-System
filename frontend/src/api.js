export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message); this.name = 'ApiError'; this.status = status; this.code = code; this.details = details;
  }
}

const configuredApiUrl = (import.meta.env.PROD ? '' : (import.meta.env.VITE_API_URL || '')).replace(/\/+$/, '');
const apiPrefix = configuredApiUrl.endsWith('/api') ? configuredApiUrl : `${configuredApiUrl}/api`;

export const apiUrl = (path) => `${apiPrefix}${path.startsWith('/') ? path : `/${path}`}`;

/** Every backend call goes through here: cookies included, consistent errors. */
export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(apiUrl(path), {
      method, credentials: 'include', signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body */ }
  if (!res.ok) {
    const e = data?.error || {};
    throw new ApiError(res.status, e.code || 'ERROR', e.message || `Request failed (${res.status})`, e.details);
  }
  return data;
}

/** Human-readable message for an ApiError (used by both public and admin screens). */
export function errorMessage(err) {
  if (!err) return '';
  if (err.code === 'NETWORK' || err.status === 0) return 'Cannot reach the server. Check your connection and try again.';
  if (err.status === 403) return 'You do not have permission for this action.';
  if (err.code === 'VERSION_CONFLICT') return 'Someone else changed this record. Reload to see the latest version.';
  const details = Array.isArray(err.details) ? err.details.map((d) => d?.message || d).filter(Boolean) : [];
  return [err.message || 'Something went wrong.', ...details].join(' ');
}

const qs = (params = {}) => {
  const s = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') s.set(k, v); });
  const t = s.toString();
  return t ? `?${t}` : '';
};

import { haversine } from './lib/geo.js';

/* ── Public reads (offline-aware) ─────────────────────────────────────────── */
let offline = null;
async function offlineHelpers() {
  if (!offline) offline = await import('./lib/offline.js');
  return offline;
}
const isNetwork = (e) => e instanceof ApiError && e.code === 'NETWORK';

export async function getLocations() {
  try { return (await api('/locations')).items; }
  catch (e) {
    if (!isNetwork(e)) throw e;
    const c = await offlineHelpers().then((m) => m.readCache()).catch(() => null);
    if (c?.locations?.length) return c.locations.slice().sort((a, b) => a.name.localeCompare(b.name));
    throw e;
  }
}

export async function searchLocations(q, limit = 8) {
  try { return (await api(`/locations/search${qs({ q, limit })}`)).items; }
  catch (e) {
    if (!isNetwork(e)) throw e;
    const c = await offlineHelpers().then((m) => m.readCache()).catch(() => null);
    if (!c) throw e;
    const term = q.toLowerCase();
    return c.locations
      .filter((l) => l.name.toLowerCase().includes(term))
      .sort((a, b) => (a.name.toLowerCase().startsWith(term) === b.name.toLowerCase().startsWith(term)
        ? a.name.localeCompare(b.name) : a.name.toLowerCase().startsWith(term) ? -1 : 1))
      .slice(0, limit);
  }
}

export const getLocation = (id) => api(`/locations/${id}`);

export async function getRoutes(from, to, opts = {}) {
  try { const data = await api(`/routes${qs({ from, to, avoidStairs: opts.avoidStairs ? 'true' : undefined, preferCovered: opts.preferCovered ? 'true' : undefined, preferRamp: opts.preferRamp ? 'true' : undefined })}`); return data; }
  catch (e) {
    if (!isNetwork(e)) throw e;
    const { readCache } = await offlineHelpers();
    const { alternativesFrom, buildGraphFromRoutes, dijkstra, pathGeometryFromResult } = await import('./lib/routeLogic.js');
    const c = await readCache().catch(() => null);
    if (!c || !c.routes?.length) throw new ApiError(0, 'NETWORK', 'You are offline and no routes are saved on this device yet. Open the app once with internet to enable offline use.');

    const fromId = Number(from); const toId = Number(to);
    const recorded = alternativesFrom(c.routes, fromId, toId);
    if (recorded.length > 0) return { items: recorded, graphRoute: null, offline: true, message: undefined };

    // Offline graph fallback: map location IDs to nearest graph nodes (no invented connections).
    const graph = buildGraphFromRoutes(c.routes);
    const locs = c.locations || [];
    const fromLoc = locs.find((l) => Number(l.locationId) === fromId);
    const toLoc = locs.find((l) => Number(l.locationId) === toId);
    if (graph?.nodes?.length && graph?.edges?.length && fromLoc && toLoc) {
      const nearestNode = (loc) => {
        let best = null; let bestD = Infinity;
        for (const n of graph.nodes) {
          const dLat = (n.lat - loc.latitude) * Math.PI / 180;
          const dLng = (n.lng - loc.longitude) * Math.PI / 180;
          const aa = Math.sin(dLat/2)**2 + Math.cos(loc.latitude*Math.PI/180)*Math.cos(n.lat*Math.PI/180)*Math.sin(dLng/2)**2;
          const d = 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(aa)));
          if (d < bestD) { bestD = d; best = n.id; }
        }
        return bestD <= 40 ? best : null;
      };
      const sourceNode = nearestNode(fromLoc);
      const destNode = nearestNode(toLoc);
      if (sourceNode != null && destNode != null && sourceNode !== destNode) {
        const result = dijkstra(graph, sourceNode, destNode);
        if (result) {
          const points = pathGeometryFromResult(graph, result);
          if (points.length >= 2) {
            const graphRoute = { distance: result.distance, geometry: points, sourceLocationId: fromId, destinationLocationId: toId, sourceName: fromLoc.name, destName: toLoc.name };
            return { items: [], graphRoute, offline: true, message: 'Route via verified walking network (offline).' };
          }
        }
      }
    }
    return { items: [], graphRoute: null, offline: true, message: 'No verified route is currently available between these locations offline.' };
  }
}

export async function getNearest(lat, lng) {
  try { return (await api(`/locations/nearest${qs({ lat, lng })}`)).items; }
  catch (e) {
    if (!isNetwork(e)) throw e;
    const { readCache } = await offlineHelpers();
    const c = await readCache().catch(() => null);
    if (!c) throw e;
    const p = { latitude: lat, longitude: lng };
    return c.locations.map((l) => ({ ...l, distanceMeters: Math.round(haversine(p, l)) }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 3);
  }
}

export const submitLocationSuggestion = (body) => api('/location-suggestions', { method: 'POST', body });

/* ?? Location issue reports (offline-capable) ??????????????????????????????? */
export const submitLocationIssue = (body) => api('/location-issues', { method: 'POST', body });
export const adminLocationIssues = (status) => api(`/admin/location-issues${qs({ status })}`);
export const updateLocationIssue = (id, body) => api(`/admin/location-issues/${id}`, { method: 'PATCH', body });

export const syncOfflineData = async () => (await offlineHelpers()).syncOffline(() => api('/offline/snapshot'));
export const offlineStatus = async () => (await offlineHelpers()).readCache()
  .then((c) => ({ syncedAt: c.syncedAt, routes: c.routes.length }))
  .catch(() => ({ syncedAt: null, routes: 0 }));

/* ── Auth ─────────────────────────────────────────────────────────────────── */
export const login = (email, password) => api('/auth/login', { method: 'POST', body: { email, password } });
export const logout = () => api('/auth/logout', { method: 'POST' });
export const me = () => api('/auth/me');
export const changePassword = (currentPassword, newPassword) => api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
export const forgotPassword = (email) => api('/auth/forgot-password', { method: 'POST', body: { email } });
export const resetPassword = (token, newPassword) => api('/auth/reset-password', { method: 'POST', body: { token, newPassword } });

/* ── Admin: locations ─────────────────────────────────────────────────────── */
export const adminLocationsAll = (params = {}) => api(`/admin/locations${qs(params)}`).then((d) => d.items);
export const adminLocations = () => adminLocationsAll({ status: 'active' });
export const getAdminLocation = (id) => api(`/admin/locations/${id}`);
export const createLocation = (body) => api('/admin/locations', { method: 'POST', body });
export const updateLocation = (id, body) => api(`/admin/locations/${id}`, { method: 'PUT', body });
export const deactivateLocation = (id, expectedVersion) => api(`/admin/locations/${id}/deactivate`, { method: 'POST', body: { expectedVersion } });
export const reactivateLocation = (id, expectedVersion) => api(`/admin/locations/${id}/reactivate`, { method: 'POST', body: { expectedVersion } });
export const deleteLocation = (id, expectedVersion) => api(`/admin/locations/${id}`, { method: 'DELETE', body: { expectedVersion } });
export const trashLocation = deleteLocation;
export const nearbyLocations = (lat, lng) => api(`/admin/locations/nearby${qs({ lat, lng })}`);
export const adminLocationSuggestions = (params = {}) => api(`/admin/location-suggestions${qs(params)}`).then((d) => d.items ? d : d);
export const getLocationSuggestion = (id) => api(`/admin/location-suggestions/${id}`);
export const updateLocationSuggestion = (id, body) => api(`/admin/location-suggestions/${id}`, { method: 'PUT', body });
export const approveLocationSuggestion = (id, body = {}) => api(`/admin/location-suggestions/${id}/approve`, { method: 'POST', body });
export const rejectLocationSuggestion = (id, body = {}) => api(`/admin/location-suggestions/${id}/reject`, { method: 'POST', body });

/* ── Admin: image upload (compressed client-side before sending) ──────────── */
async function compressImageFile(file, { maxWidth = 1600, maxHeight = 1600, quality = 0.82, maxBytes = 900000 } = {}) {
  if (!(file instanceof File) || !file.type.startsWith('image/')) return file;
  if (file.size <= maxBytes) return file;
  const loadImage = () => new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
  try {
    const img = await loadImage();
    let { width, height } = img;
    const scale = Math.min(1, maxWidth / width, maxHeight / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);
    const toBlob = (type, q) => new Promise((resolve) => canvas.toBlob(resolve, type, q));
    let blob = await toBlob('image/jpeg', quality);
    if (blob && blob.size > maxBytes) blob = await toBlob('image/jpeg', 0.72);
    if (blob && blob.size > maxBytes) blob = await toBlob('image/webp', 0.75);
    if (!blob || blob.size >= file.size) return file;
    const name = (file.name || 'upload').replace(/\.[^.]+$/, '') + (blob.type === 'image/webp' ? '.webp' : '.jpg');
    return new File([blob], name, { type: blob.type, lastModified: Date.now() });
  } catch { return file; }
}

export async function uploadImage(file) {
  const optimized = await compressImageFile(file);
  const form = new FormData();
  form.append('image', optimized, optimized.name || file.name);
  let res;
  try {
    res = await fetch(apiUrl('/admin/uploads/image'), { method: 'POST', credentials: 'include', body: form });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error || {};
    throw new ApiError(res.status, e.code || 'ERROR', e.message || 'Upload failed');
  }
  return data;
}

/* ── Admin: routes ────────────────────────────────────────────────────────── */
export const adminRoutesList = (params = {}) => api(`/admin/routes${qs({ limit: 15, offset: 0, ...params })}`);
export const getRoute = (id) => api(`/admin/routes/${id}`);
export const createDraftRoute = (body) => api('/admin/routes', { method: 'POST', body });
export const appendRoutePoints = (id, points) => api(`/admin/routes/${id}/points`, { method: 'POST', body: { points } });
export const updateRoute = (id, body) => api(`/admin/routes/${id}`, { method: 'PUT', body });
export const publishRoute = (id, expectedVersion, acknowledgeGaps = false) => api(`/admin/routes/${id}/publish`, { method: 'POST', body: { expectedVersion, acknowledgeGaps } });
export const deactivateRoute = (id, expectedVersion) => api(`/admin/routes/${id}/deactivate`, { method: 'POST', body: { expectedVersion } });
export const reactivateRoute = (id, expectedVersion) => api(`/admin/routes/${id}/reactivate`, { method: 'POST', body: { expectedVersion } });
export const discardRoute = (id) => api(`/admin/routes/${id}`, { method: 'DELETE' });
export const deleteRoute = (id, expectedVersion) => api(`/admin/routes/${id}`, { method: 'DELETE', body: { expectedVersion } });
export const approveRoute = (id, expectedVersion, acknowledgeGaps = false) => api(`/admin/routes/${id}/approve`, { method: 'POST', body: { expectedVersion, acknowledgeGaps } });
export const trashRoute = (id, expectedVersion) => api(`/admin/routes/${id}/trash`, { method: 'POST', body: { expectedVersion } });

/* ?? Trash (Super Admin restore / permanent delete) ????????????????????????? */
export const getTrash = () => api('/admin/trash');
export const getAdminTrash = getTrash;
export const restoreTrash = (type, id) => api(`/admin/trash/${type === 'route' ? 'routes' : 'locations'}/${id}/restore`, { method: 'POST' });
export const purgeTrash = (type, id) => api(`/admin/trash/${type === 'route' ? 'routes' : 'locations'}/${id}`, { method: 'DELETE' });
export const restoreTrashedLocation = (id) => restoreTrash('location', id);
export const restoreTrashedRoute = (id) => restoreTrash('route', id);

/* ── Admin: version history ───────────────────────────────────────────────── */
const historyBase = (type, id) => `/admin/${type === 'route' ? 'routes' : 'locations'}/${id}/versions`;
export const getVersions = (type, id, params = {}) => api(`${historyBase(type, id)}${qs({ limit: 20, offset: 0, ...params })}`);
export const getVersion = (type, id, versionNumber) => api(`${historyBase(type, id)}/${versionNumber}`);
export const compareVersions = (type, id, from, to) => api(`${historyBase(type, id)}/compare${qs({ from, to })}`);
export const restoreVersion = (type, id, versionNumber, expectedVersion) =>
  api(`/admin/${type === 'route' ? 'routes' : 'locations'}/${id}/restore`, { method: 'POST', body: { versionNumber, expectedVersion } });

/* ── Super Admin ──────────────────────────────────────────────────────────── */
export const listUsers = () => api('/admin/users').then((d) => d.items);
export const createUser = (body) => api('/admin/users', { method: 'POST', body });
export const updateUser = (id, body) => api(`/admin/users/${id}`, { method: 'PATCH', body });
export const getAuditLogs = (params = {}) => api(`/admin/audit-logs${qs({ limit: 20, offset: 0, ...params })}`);


/* Admin: calculated route previews */
export const adminCalculatedPairs = (limit = 60) => api(`/admin/routes-calculated/pairs${qs({ limit })}`);
export const adminCalculatedPreview = (from, to) => api(`/admin/routes-calculated/preview${qs({ from, to })}`);
