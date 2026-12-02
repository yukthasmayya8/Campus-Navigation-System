/**
 * Pure 2-D position filtering. No React, no DOM, no geolocation API.
 *
 * All maths happens in a local metric tangent plane around a fixed campus
 * origin. Reported accuracy is used as the measurement noise of a constant
 * velocity Kalman filter; it is an estimate, never a guaranteed error bound.
 * Raw fixes are returned alongside the filtered estimate so the debug overlay
 * can show both.
 */
import { GPS_THRESHOLDS } from './gpsThresholds.js';

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function distanceMeters(a, b) {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Equirectangular local metric frame; centimetre-accurate over a campus. */
export function toLocalMetric(p, origin) {
  return {
    x: rad(p.longitude - origin.longitude) * R * Math.cos(rad(origin.latitude)),
    y: rad(p.latitude - origin.latitude) * R,
  };
}

export function fromLocalMetric(x, y, origin) {
  return {
    latitude: origin.latitude + deg(y / R),
    longitude: origin.longitude + deg(x / (R * Math.cos(rad(origin.latitude)))),
  };
}

const norm360 = (v) => ((v % 360) + 360) % 360;

/**
 * Heading policy: GPS course-over-ground only while actually moving;
 * otherwise device orientation. Returns null when neither is trustworthy —
 * callers must then draw no heading cone at all.
 */
export function chooseHeading(fix, deviceHeading) {
  const speed = Number.isFinite(fix?.speed) ? fix.speed : 0;
  if (speed > 1 && Number.isFinite(fix?.heading)) return { heading: norm360(fix.heading), source: 'gps_course' };
  if (Number.isFinite(deviceHeading)) return { heading: norm360(deviceHeading), source: 'device_orientation' };
  return { heading: null, source: null };
}

export class PositionFilter {
  constructor({
    maxAccuracy = GPS_THRESHOLDS.navigationMaxM,
    maxSpeed = GPS_THRESHOLDS.walkingMaxSpeedMps,
    maxAgeMs = GPS_THRESHOLDS.navigationStaleMs,
    consensusFixes = GPS_THRESHOLDS.jumpConsensusFixes,
    jumpToleranceM = GPS_THRESHOLDS.jumpConsensusM,
    processNoise = 0.35,
    now = () => Date.now(),
  } = {}) {
    this.maxAccuracy = maxAccuracy;
    this.maxSpeed = maxSpeed;
    this.maxAgeMs = maxAgeMs;
    this.consensusFixes = Math.max(1, consensusFixes);
    this.jumpToleranceM = jumpToleranceM;
    this.processNoise = processNoise;
    this.now = now;
    this.reset();
  }

  reset() {
    this.origin = null;
    this.s = null; // {x,y,vx,vy,px,py,pvx,pvy}
    this.pendingJump = null; // {x,y,count}
    this.stationaryStreak = 0;
    this.lastTime = null;
    this.lastRaw = null;
    this.lastRawMetric = null;
    this.consensusJump = false;
  }

  /** Initialise the state at the first accepted fix (origin = that fix). */
  seed(latitude, longitude, accuracy, time) {
    const v = Math.max(1, accuracy * accuracy);
    this.origin = { latitude, longitude };
    this.s = { x: 0, y: 0, vx: 0, vy: 0, px: v, py: v, pvx: 4, pvy: 4, pvv: 1 };
    this.lastRawMetric = { x: 0, y: 0 };
    this.lastTime = time;
  }

  /**
   * Accept one raw fix. Reasons: invalid, no_accuracy, low_accuracy, stale,
   * backwards, jump. A jump is only accepted after `consensusFixes` consecutive
   * raw fixes agree on the new location; otherwise it is ignored.
   */
  accept(fix) {
    const lat = fix?.latitude;
    const lng = fix?.longitude;
    const accuracy = fix?.accuracy;
    const time = Number.isFinite(fix?.timestamp) ? fix.timestamp : this.now();
    if (![lat, lng].every(Number.isFinite)) return { ok: false, reason: 'invalid' };
    if (!Number.isFinite(accuracy)) return { ok: false, reason: 'no_accuracy' };
    if (accuracy > this.maxAccuracy) return { ok: false, reason: 'low_accuracy' };
    if (Math.abs(this.now() - time) > this.maxAgeMs) return { ok: false, reason: 'stale' };
    if (this.lastTime != null && time < this.lastTime) return { ok: false, reason: 'backwards' };

    this.consensusJump = false;
    const rawFix = { latitude: lat, longitude: lng, accuracy, timestamp: time };
    this.lastRaw = rawFix;
    if (!this.s) {
      this.seed(lat, lng, accuracy, time);
      return this.result({ latitude: lat, longitude: lng }, accuracy, 0, 0);
    }

    const m = toLocalMetric(rawFix, this.origin);
    const dt = this.lastTime == null ? 0 : Math.max((time - this.lastTime) / 1000, 0.001);
    const s = this.s;

    // Constant-velocity prediction in the metric frame.
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.px += dt * (2 * s.pvx) + dt * dt * s.pvv;
    s.py += dt * (2 * s.pvy) + dt * dt * s.pvv;
    s.pvx += dt * s.pvv;
    s.pvy += dt * s.pvv;

    // Physical plausibility is judged from consecutive RAW fixes. Comparing to
    // the smoothed state would turn normal filter lag into a false "jump".
    const rawDelta = Math.hypot(m.x - this.lastRawMetric.x, m.y - this.lastRawMetric.y);
    const impliedSpeed = rawDelta / dt;
    // Small tolerance absorbs metric-projection rounding at the walking limit.
    if (impliedSpeed > this.maxSpeed * 1.1) {
      const tol = Math.max(this.jumpToleranceM, accuracy * 2);
      if (this.pendingJump && Math.hypot(m.x - this.pendingJump.x, m.y - this.pendingJump.y) <= tol) {
        this.pendingJump.count += 1;
      } else {
        this.pendingJump = { x: m.x, y: m.y, count: 1 };
      }
      if (this.pendingJump.count < this.consensusFixes) {
        this.lastTime = time; // keep the consensus window moving
        return { ok: false, reason: 'jump', speed: impliedSpeed };
      }
      // Consensus reached: treat it as a genuine relocation, not walking noise.
      this.lastRawMetric = m;
      s.x = m.x;
      s.y = m.y;
      s.vx = 0; s.vy = 0;
      s.px = Math.max(1, accuracy * accuracy); s.py = s.px;
      s.pvx = 4; s.pvy = 4;
      this.pendingJump = null;
      this.stationaryStreak = 0;
      this.lastTime = time;
      this.consensusJump = true;
      return this.result({ latitude: lat, longitude: lng }, accuracy, 0, impliedSpeed);
    }
    this.pendingJump = null;
    this.lastRawMetric = m;

    // Kalman update; measurement variance comes from the browser's own accuracy.
    const variance = Math.max(1, accuracy * accuracy);
    const kx = s.px / (s.px + variance);
    const ky = s.py / (s.py + variance);
    s.x += kx * (m.x - s.x);
    s.y += ky * (m.y - s.y);
    s.px *= (1 - kx);
    s.py *= (1 - ky);
    s.pvx *= (1 - kx);
    s.pvy *= (1 - ky);

    // Stationary drift is suppressed rather than followed.
    if (impliedSpeed < 0.4) {
      this.stationaryStreak += 1;
      s.vx *= 0.5; s.vy *= 0.5;
    } else {
      this.stationaryStreak = 0;
    }
    s.pvx += this.processNoise;
    s.pvy += this.processNoise;
    this.lastTime = time;

    const filtered = fromLocalMetric(s.x, s.y, this.origin);
    return this.result(filtered, accuracy, Math.hypot(s.vx, s.vy), impliedSpeed);
  }

  result(filtered, accuracy, filteredSpeed, rawSpeed) {
    return {
      ok: true,
      position: filtered,
      raw: this.lastRaw || null,
      accuracy,
      filteredSpeed,
      rawSpeed,
      stationary: this.stationaryStreak >= 3,
      consensusJump: this.consensusJump,
    };
  }
}

/**
 * Backwards-compatible wrapper: same option names and return shape as the
 * filter that previously lived in geo.js. New code should import
 * `PositionFilter` directly.
 */
export class GpsFilter extends PositionFilter {
  constructor(opts = {}) {
    super({
      maxAccuracy: opts.maxAccuracy ?? GPS_THRESHOLDS.navigationMaxM,
      maxSpeed: opts.maxSpeed ?? GPS_THRESHOLDS.walkingMaxSpeedMps,
      maxAgeMs: opts.maxAgeMs ?? GPS_THRESHOLDS.navigationStaleMs,
      now: opts.now || (() => Date.now()),
    });
  }
  accept(fix) {
    const r = super.accept(fix);
    return { ok: r.ok, reason: r.reason, position: r.position, accuracy: r.accuracy,
      speed: r.rawSpeed, stationary: r.stationary };
  }
}
