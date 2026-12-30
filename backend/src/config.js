require('dotenv').config();
const path = require('path');

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && v !== undefined && v !== '' ? n : d; };
const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));

const env = process.env.NODE_ENV || 'development';
const deployedFrontendOrigin = 'https://campus-navigation-system-smvitm.netlify.app';
const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
if (!corsOrigins.includes(deployedFrontendOrigin)) corsOrigins.push(deployedFrontendOrigin);
const config = {
  env,
  isProd: env === 'production',
  port: num(process.env.PORT, 4000),
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: bool(process.env.DATABASE_SSL, false),
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  corsOrigins,
  cookieSecure: bool(process.env.COOKIE_SECURE, env === 'production'),
  storageDriver: process.env.STORAGE_DRIVER || 'local',
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads'),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${num(process.env.PORT, 4000)}`).replace(/\/$/, ''),
  maxImageBytes: num(process.env.MAX_IMAGE_MB, 3) * 1024 * 1024,
  duplicateRadiusM: num(process.env.DUPLICATE_RADIUS_M, 15),
  smtpUrl: process.env.SMTP_URL || '',
  mailFrom: process.env.MAIL_FROM || 'Campus Navigation <no-reply@localhost>',
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, ''),
  limits: { maxPointsPerRoute: 20000, maxPointsPerBatch: 500, maxWaypoints: 50 },
  gpsGapAfterMs: num(process.env.GPS_GAP_AFTER_MS, 15000),
  // Soft-deleted records stay restorable for this many days, then a Super Admin
  // may remove them permanently from the Trash screen.
  trashRetentionDays: num(process.env.TRASH_RETENTION_DAYS, 30),
  // A building is only snapped onto a recorded walking path when it is this
  // close to it; otherwise no route is invented.
  graphMaxSnapM: num(process.env.GRAPH_MAX_SNAP_M, 100),
  // Login throttling is easy to raise for automated tests without changing the
  // production default.
  loginRateLimitMax: num(process.env.LOGIN_RATE_LIMIT_MAX, 10),
};

/** Fail fast on bad configuration instead of failing on the first request. */
config.validate = () => {
  const problems = [];
  if (!config.databaseUrl) problems.push('DATABASE_URL is required');
  if (!config.jwtSecret || config.jwtSecret.length < 32) problems.push('JWT_SECRET must be set and at least 32 characters');
  if (!['local'].includes(config.storageDriver)) problems.push(`Unsupported STORAGE_DRIVER "${config.storageDriver}"`);
  if (problems.length) throw new Error('Invalid configuration:\n - ' + problems.join('\n - '));
};

module.exports = config;
