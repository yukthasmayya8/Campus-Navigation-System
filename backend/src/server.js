const config = require('./config');
config.validate();
const { createApp } = require('./app');
const db = require('./db');
const { purgeExpired } = require('./services/trash');

const server = createApp().listen(config.port, () => console.log(`[server] listening on :${config.port} (${config.env})`));
const trashCleanup = setInterval(() => {
  purgeExpired().catch((err) => console.error('[trash] expiry cleanup failed:', err.message));
}, 60 * 60 * 1000);
trashCleanup.unref();
purgeExpired().catch((err) => console.error('[trash] initial expiry cleanup failed:', err.message));

async function shutdown(signal) {
  console.log(`[server] ${signal} received, shutting down`);
  clearInterval(trashCleanup);
  server.close(async () => { await db.close().catch(() => {}); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (r) => console.error('[unhandledRejection]', r));
process.on('uncaughtException', (e) => { console.error('[uncaughtException]', e); shutdown('uncaughtException'); });
