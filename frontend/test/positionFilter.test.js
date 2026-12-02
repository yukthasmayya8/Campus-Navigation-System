import test from 'node:test';
import assert from 'node:assert';
import {
  PositionFilter, toLocalMetric, fromLocalMetric, distanceMeters, chooseHeading,
} from '../src/lib/positionFilter.js';

const ORIGIN = { latitude: 13.2548, longitude: 74.7852 };
const at = (east, north) => fromLocalMetric(east, north, ORIGIN);
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('metric frame round-trips to centimetres and distance is in metres', () => {
  const p = at(120, -75);
  const m = toLocalMetric(p, ORIGIN);
  near(m.x, 120, 0.01);
  near(m.y, -75, 0.01);
  near(distanceMeters(ORIGIN, p), Math.hypot(120, 75), 0.5);
});

test('rejects accuracy outliers, missing accuracy, stale and backwards fixes', () => {
  const t = 1_700_000_000_000;
  let now = t;
  const f = new PositionFilter({ now: () => now });
  assert.strictEqual(f.accept({ ...ORIGIN, accuracy: 80, timestamp: t }).reason, 'low_accuracy');
  assert.strictEqual(f.accept({ ...ORIGIN, timestamp: t }).reason, 'no_accuracy');
  now = t + 60000;
  assert.strictEqual(f.accept({ ...ORIGIN, accuracy: 5, timestamp: t }).reason, 'stale');
  now = t + 1000;
  assert.ok(f.accept({ ...ORIGIN, accuracy: 5, timestamp: t }).ok);
  assert.strictEqual(f.accept({ ...ORIGIN, accuracy: 5, timestamp: t - 1000 }).reason, 'backwards');
});

test('rejects an impossible jump until three consecutive fixes agree', () => {
  const t = 1_700_000_000_000;
  let now = t;
  const f = new PositionFilter({ now: () => now, consensusFixes: 3 });
  const jumped = at(40, 0);
  now = t;
  assert.ok(f.accept({ ...ORIGIN, accuracy: 5, timestamp: t }).ok);
  now = t + 5000;
  assert.strictEqual(f.accept({ ...jumped, accuracy: 5, timestamp: now }).reason, 'jump');
  now = t + 6000;
  assert.strictEqual(f.accept({ ...jumped, accuracy: 5, timestamp: now }).reason, 'jump');
  now = t + 7000;
  const accepted = f.accept({ ...jumped, accuracy: 5, timestamp: now });
  assert.strictEqual(accepted.ok, true);
  assert.strictEqual(accepted.consensusJump, true);
  near(distanceMeters(accepted.position, jumped), 0, 1);
});

test('accuracy weighting: a tight fix pulls the estimate further than a loose one', () => {
  const t = 1_700_000_000_000;
  const tight = new PositionFilter({ now: () => t + 3000 });
  const loose = new PositionFilter({ now: () => t + 3000 });
  const target = at(10, 0);
  let rTight, rLoose;
  for (const [filter, accuracy, slot] of [[tight, 2, 'tight'], [loose, 20, 'loose']]) {
    assert.ok(filter.accept({ ...ORIGIN, accuracy: 5, timestamp: t }).ok);
    const r = filter.accept({ ...target, accuracy, timestamp: t + 3000 });
    assert.strictEqual(r.ok, true, `${slot} rejected: ${r.reason}`);
    if (slot === 'tight') rTight = r; else rLoose = r;
  }
  const dTight = distanceMeters(rTight.position, target);
  const dLoose = distanceMeters(rLoose.position, target);
  assert.ok(dTight < dLoose, `${dTight} should be closer than ${dLoose}`);
});

test('converges on a stationary noisy stream and flags stationary state', () => {
  const t = 1_700_000_000_000;
  const truth = at(25, 10);
  let now = t;
  const f = new PositionFilter({ now: () => now });
  let last = null;
  for (let i = 0; i < 40; i += 1) {
    now = t + i * 1000;
    const noise = i % 2 ? 0.1 : -0.1;
    const fix = at(25 + noise, 10 - noise);
    const r = f.accept({ ...fix, accuracy: 8, timestamp: now });
    assert.strictEqual(r.ok, true, `fix ${i} rejected: ${r.reason}`);
    last = r;
  }
  assert.strictEqual(last.stationary, true);
  assert.ok(distanceMeters(last.position, truth) <= 0.5, `offset ${distanceMeters(last.position, truth)} m`);
});

test('heading uses GPS course only while moving, otherwise device orientation', () => {
  assert.deepStrictEqual(chooseHeading({ speed: 2, heading: 90 }, 200), { heading: 90, source: 'gps_course' });
  assert.deepStrictEqual(chooseHeading({ speed: 0.2, heading: 90 }, 200), { heading: 200, source: 'device_orientation' });
  assert.deepStrictEqual(chooseHeading({ speed: 0.2 }, null), { heading: null, source: null });
  assert.strictEqual(chooseHeading({ speed: 2, heading: 350 }, 10).heading, 350);
});
