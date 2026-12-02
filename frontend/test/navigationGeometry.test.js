import test from 'node:test';
import assert from 'node:assert';
import { PathTracker } from '../src/lib/tracker.js';
import { locateOnPath } from '../src/lib/geo.js';
import { fromLocalMetric } from '../src/lib/positionFilter.js';

const O = { latitude: 13.2548, longitude: 74.7852 };
const pt = (x, y) => fromLocalMetric(x, y, O);

test('projection handles corners, loops and endpoints without changing geometry', () => {
  const loop = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]].map(([x, y]) => pt(x, y));
  const copy = JSON.parse(JSON.stringify(loop));
  const corner = locateOnPath(pt(100, 0), loop);
  assert.ok(corner.distance <= 0.5);
  assert.ok(Math.abs(corner.remaining - 300) <= 1);
  const edge = locateOnPath(pt(50, -10), loop);
  assert.ok(Math.abs(edge.distance - 10) <= 0.5);
  assert.ok(Math.abs(edge.remaining - 350) <= 1);
  const end = locateOnPath(pt(0, 0), loop);
  assert.ok(end.distance <= 0.5);
  // Both ends of a closed loop are the same point: either end is a valid projection.
  assert.ok(end.remaining <= 1 || end.remaining >= 399);
  assert.deepStrictEqual(loop, copy);
});

function walker(points, opts = {}) {
  let time = 1_000_000;
  const tracker = new PathTracker(points, { now: () => time, ...opts });
  return {
    tracker,
    at(x, y, accuracy = 8) {
      time += 2000;
      return tracker.update({ ...pt(x, y), accuracy, timestamp: time });
    },
  };
}

test('progress is monotonic through backtracking and noise', () => {
  const path = [pt(0, 0), pt(0, 100)];
  const w = walker(path);
  let previous = Infinity;
  for (const y of [0, 5, 10, 8, 11, 15, 20, 18, 25, 30]) {
    const r = w.at(0, y);
    assert.strictEqual(r.ok, true, `fix at ${y} rejected: ${r.reason}`);
    assert.ok(r.remainingMeters <= previous, `${r.remainingMeters} > ${previous}`);
    previous = r.remainingMeters;
  }
  assert.ok(previous < 100);
});

test('off-path needs sustained cross-track error and clears with hysteresis', () => {
  const path = [pt(0, 0), pt(0, 500)];
  const w = walker(path, { offPathFixes: 3, offPathClearFixes: 2 });
  w.at(0, 0);
  let r = null;
  for (let east = 7; east <= 63; east += 7) r = w.at(east, 0);
  assert.strictEqual(r.offPath, true, `expected off-path at ${r.distanceFromPath} m`);
  // One on-path fix is not enough to clear; two consecutive ones are.
  let back = null;
  for (let east = 56; east >= -14; east -= 7) back = w.at(east, 0);
  assert.strictEqual(back.offPath, false);
});

test('weak accuracy never raises an off-path claim', () => {
  const path = [pt(0, 0), pt(0, 500)];
  const w = walker(path);
  w.at(0, 0, 28);
  let r = null;
  for (let east = 7; east <= 63; east += 7) r = w.at(east, 0, 28);
  assert.strictEqual(r.weakSignal, true);
  assert.strictEqual(r.offPath, false);
});

test('arrival uses max(15 m, accuracy), a surveyed entrance and confirmation', () => {
  const path = [pt(0, 0), pt(0, 200)];
  const entrance = pt(0, 200);
  const w = walker(path, { destinationEntrance: entrance, arrivalConfirmFixes: 2 });
  w.at(0, 0);
  for (let y = 8; y <= 192; y += 8) w.at(0, y);
  assert.strictEqual(w.at(0, 192).arrived, false);
  assert.strictEqual(w.at(0, 194).arrived, true);

  const wrong = walker(path, { destinationEntrance: pt(500, 500), arrivalConfirmFixes: 2 });
  wrong.at(0, 0);
  for (let y = 8; y <= 104; y += 8) wrong.at(0, y);
  const last = wrong.at(0, 100);
  assert.strictEqual(last.arrived, false, 'must not arrive at a wrong entrance');
});

test('reversed bidirectional geometry navigates and arrives at the reversed end', () => {
  const forward = [pt(0, 0), pt(0, 40), pt(0, 80), pt(0, 120)];
  const reversed = forward.slice().reverse();
  const w = walker(reversed, { destinationEntrance: reversed[reversed.length - 1], arrivalConfirmFixes: 2 });
  let previous = Infinity;
  let last = null;
  for (let y = 120; y >= 0; y -= 8) {
    last = w.at(0, y);
    assert.ok(last.remainingMeters <= previous, 'reversed progress must also be monotonic');
    previous = last.remainingMeters;
  }
  // One more confirming fix at the recorded end (arrival needs two).
  last = w.at(0, -8);
  assert.strictEqual(last.arrived, true);
});
