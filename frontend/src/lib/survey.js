/**
 * Building-entrance survey maths. Pure: no React, no browser APIs.
 *
 * Fixes are converted to a local metric frame, outliers are rejected with a
 * median-absolute-deviation test, and the retained points are combined with an
 * inverse-variance weighted mean. The reported accuracy is the 95th percentile
 * radius of the RETAINED samples around that centre — not the device's own
 * accuracy estimate. It is an observed spread, not a claim of "exact".
 */
import { toLocalMetric, fromLocalMetric, distanceMeters } from './positionFilter.js';

export const SURVEY_METHOD = 'phone-gnss-local-frame-median-mad-weighted-v1';
export const TWO_SESSION_FLAG_M = 8;

export function median(values) {
  const nums = (values || []).filter((v) => Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function percentile(values, p) {
  const nums = (values || []).filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!nums.length) return null;
  return nums[Math.min(nums.length - 1, Math.ceil(p * nums.length) - 1)];
}

export function computeSurvey(samples, {
  maxAccuracyM = 15,
  minSamples = 20,
  outlierZ = 3.5,
  minSpreadM = 3,
} = {}) {
  const accepted = (samples || []).filter((s) => s
    && Number.isFinite(s.latitude) && Number.isFinite(s.longitude)
    && Number.isFinite(s.accuracy) && s.accuracy > 0 && s.accuracy <= maxAccuracyM);
  const insufficient = (count) => ({
    ok: false, reason: 'insufficient_samples', samples: count,
    message: `Only ${count} good GPS fixes collected (need ${minSamples}). Move to open sky and retry.`,
  });
  if (accepted.length < minSamples) return insufficient(accepted.length);

  const origin = {
    latitude: median(accepted.map((s) => s.latitude)),
    longitude: median(accepted.map((s) => s.longitude)),
  };
  const local = accepted.map((s) => toLocalMetric(s, origin));
  const mx = median(local.map((l) => l.x));
  const my = median(local.map((l) => l.y));
  const madX = median(local.map((l) => Math.abs(l.x - mx)));
  const madY = median(local.map((l) => Math.abs(l.y - my)));
  // 1.4826 converts MAD to a normal-consistent sigma estimate.
  const sx = Math.max(minSpreadM, 1.4826 * (madX ?? 0));
  const sy = Math.max(minSpreadM, 1.4826 * (madY ?? 0));
  const retained = local.filter((l) => Math.abs(l.x - mx) <= outlierZ * sx && Math.abs(l.y - my) <= outlierZ * sy);
  if (retained.length < minSamples) return insufficient(retained.length);

  let wx = 0; let wy = 0; let cx = 0; let cy = 0;
  retained.forEach((l, i) => {
    const w = 1 / (accepted[i].accuracy ** 2);
    wx += w * l.x; wy += w * l.y; cx += w; cy += w;
  });
  const centre = fromLocalMetric(wx / cx, wy / cy, origin);
  const radii = retained.map((l) => distanceMeters(centre, fromLocalMetric(l.x, l.y, origin)));
  const accuracy95 = Number(percentile(radii, 0.95).toFixed(2));
  return {
    ok: true,
    latitude: centre.latitude,
    longitude: centre.longitude,
    accuracy: accuracy95,
    surveyedAccuracyM: accuracy95,
    sampleCount: retained.length,
    rejectedCount: accepted.length - retained.length,
    spreadMeters: Number(Math.max(...radii).toFixed(1)),
    capturedAt: new Date().toISOString(),
    surveyMethod: SURVEY_METHOD,
  };
}

/** Two independent sessions at different times: >8 m difference needs a re-survey. */
export function compareSurveySessions(first, second, flagM = TWO_SESSION_FLAG_M) {
  if (!first || !second) return null;
  const distanceM = distanceMeters(first, second);
  return {
    distanceM: Math.round(distanceM),
    flag: distanceM > flagM,
    message: distanceM > flagM
      ? `Two survey sessions differ by about ${Math.round(distanceM)} m (> ${flagM} m). Re-survey required; both sessions are kept in history.`
      : `Two sessions agree within about ${Math.round(distanceM)} m.`,
  };
}

/** Horizontal error statistics for independently recorded control points. */
export function computeControlPointStats(rows = []) {
  const errors = rows.map((r) => {
    const expected = { latitude: Number(r.expectedLat), longitude: Number(r.expectedLng) };
    const observed = { latitude: Number(r.observedLat), longitude: Number(r.observedLng) };
    return [expected, observed].every((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
      ? distanceMeters(expected, observed) : null;
  }).filter(Number.isFinite);
  if (!errors.length) return { count: 0, meanM: null, maxM: null, p95M: null };
  return {
    count: errors.length,
    meanM: Number((errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(2)),
    maxM: Number(Math.max(...errors).toFixed(2)),
    p95M: Number(percentile(errors, 0.95).toFixed(2)),
  };
}
