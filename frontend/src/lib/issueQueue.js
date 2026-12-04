// Offline-capable location issue queue (IndexedDB). Reports are kept until server confirms.
const DB_NAME = 'campus-nav-issues';
const STORE = 'reports';
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: 'clientReportId' });
        s.createIndex('status', 'status', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function withStore(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result;
      Promise.resolve(fn(store)).then((v) => { result = v; }).catch(reject);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    });
  } finally { db.close(); }
}

export async function queueIssue(report) {
  const item = { ...report, status: 'pending', queuedAt: new Date().toISOString() };
  await withStore('readwrite', (store) => store.put(item));
  return item;
}

export async function listPendingIssues() {
  return withStore('readonly', (store) => new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result || []).filter((r) => r.status === 'pending'));
    req.onerror = () => reject(req.error);
  }));
}

export async function markIssueSynced(clientReportId) {
  return withStore('readwrite', (store) => store.delete(clientReportId));
}

export function makeClientReportId() {
  return `iss_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
