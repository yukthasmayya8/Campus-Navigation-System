import test from 'node:test';
import assert from 'node:assert';
import {
  computeSurvey, compareSurveySessions, computeControlPointStats, SURVEY_METHOD,
} from '../src/lib/survey.js';
import { fromLocalMetric } from '../src/lib/positionFilter.js';

const O = { latitude: 13.2548, longitude: 74.7852 };
const point = (east, north, accuracy) => ({ ...fromLocalMetric(east, north, O), accuracy });

test('survey rejects MAD outliers and reports the 95% radius of retained samples', () => {
  const samples = [];
  for (let i = 0; i < 28; i += 1) {
    const east = (i % 5) - 2; // -2..2 m
    const north = ((i % 7) - 3) * 0.5;
    samples.push(point(east, north, 6 + (i % 4)));
  }
  samples.push(point(40, 40, 5)); // good reported accuracy, wrong position
  const r = computeSurvey(samples);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.sampleCount, 28);
  assert.strictEqual(r.rejectedCount, 1);
  assert.strictEqual(r.surveyMethod, SURVEY_METHOD);
  assert.ok(r.accuracy <= 5, `95% radius ${r.accuracy} m`);
});

test('survey refuses to invent a coordinate with too few good fixes', () => {
  const r = computeSurvey([point(0, 0, 8), point(1, 1, 9), point(2, 0, 7)]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'insufficient_samples');
  assert.match(r.message, /open sky/);
  assert.strictEqual(r.latitude, undefined);
});

test('two sessions more than 8 m apart are flagged', () => {
  assert.strictEqual(compareSurveySessions(point(0, 0), point(3, 0)).flag, false);
  const far = compareSurveySessions(point(0, 0), point(12, 5));
  assert.strictEqual(far.flag, true);
  assert.match(far.message, /Re-survey required/);
});

test('control-point error reports mean, max and 95th percentile in metres', () => {
  const rows = [2, 4, 6, 8, 10].map((m) => ({
    expectedLat: O.latitude, expectedLng: O.longitude,
    observedLat: fromLocalMetric(m, 0, O).latitude, observedLng: fromLocalMetric(m, 0, O).longitude,
  }));
  const s = computeControlPointStats(rows);
  assert.strictEqual(s.count, 5);
  assert.strictEqual(s.meanM, 6);
  assert.strictEqual(s.maxM, 10);
  assert.strictEqual(s.p95M, 10);
});
