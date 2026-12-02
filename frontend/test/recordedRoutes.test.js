import test from 'node:test';
import assert from 'node:assert';
import { findRecordedRouteFromPosition } from '../src/lib/recordedRoutes.js';

const p = (i) => ({ latitude: 13 + i * 0.0001, longitude: 74 + i * 0.0001 });
const dest = { locationId: 2, latitude: 13.0004, longitude: 74.0004 };
const make = (over = {}) => ({
  routeId: 7, routeName: 'Recorded A to B', sourceLocationId: 1, destinationLocationId: 2,
  directionality: 'bidirectional', points: [p(0), p(1), p(2), p(3)],
  ...over,
});

test('uses a whole recorded route when the user is near its start', () => {
  const r = findRecordedRouteFromPosition([make()], p(0), dest, { maxSnapM: 40 });
  assert.deepStrictEqual(r.points, [p(0), p(1), p(2), p(3)]);
  assert.strictEqual(r.reversed, false);
  assert.strictEqual(r.startMatchMeters, 0);
});

test('reverses an existing bidirectional recording, never a one-way route', () => {
  const bToA = { ...dest, locationId: 1 };
  const reversed = findRecordedRouteFromPosition([make()], p(3), bToA, { maxSnapM: 40 });
  assert.strictEqual(reversed.reversed, true);
  assert.deepStrictEqual(reversed.points, [p(3), p(2), p(1), p(0)]);
  const oneWay = make({ directionality: 'one_way' });
  assert.strictEqual(findRecordedRouteFromPosition([oneWay], p(3), bToA, { maxSnapM: 40 }), null);
});

test('does not invent a route or return a route whose start is far away', () => {
  assert.strictEqual(findRecordedRouteFromPosition([make()], { latitude: 13.1, longitude: 74.1 }, dest), null);
  assert.strictEqual(findRecordedRouteFromPosition([], p(0), dest), null);
});

test('can exclude the active route and honours gap-split segments', () => {
  const r = make({ segments: [[p(0), p(1)], [p(2), p(3)]] });
  assert.strictEqual(findRecordedRouteFromPosition([r], p(0), dest, { excludeRouteId: 7 }), null);
  const chosen = findRecordedRouteFromPosition([r], p(0), dest);
  assert.deepStrictEqual(chosen.segments, [[p(0), p(1)], [p(2), p(3)]]);
});
