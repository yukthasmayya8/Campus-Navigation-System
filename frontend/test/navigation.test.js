import test from 'node:test';
import assert from 'node:assert';
import { buildManeuvers, getNavigationCue, formatTurnDistance } from '../src/lib/navigation.js';
import { fromLocalMetric } from '../src/lib/positionFilter.js';

const O = { latitude: 13.2548, longitude: 74.7852 };
const pt = (x, y) => fromLocalMetric(x, y, O);

test('buildManeuvers detects a right turn from actual geometry', () => {
  const pts = [[0,0],[0,30],[0,60],[30,60],[60,60]].map(([x,y]) => pt(x,y));
  const m = buildManeuvers(pts);
  assert.ok(m.length >= 3);
  assert.strictEqual(m[0].type, 'start');
  assert.strictEqual(m[m.length - 1].type, 'arrive');
  assert.ok(m.some((x) => x.type === 'right' || x.type === 'slight_right' || x.type === 'sharp_right'));
});

test('getNavigationCue tracks next turn by remaining distance', () => {
  const pts = [[0,0],[0,50],[50,50]].map(([x,y]) => pt(x,y));
  const maneuvers = buildManeuvers(pts);
  const total = 100;
  const cue = getNavigationCue(maneuvers, total, 60); // traveled 40m, before turn
  assert.ok(cue);
  assert.ok(cue.distanceToNext >= 0);
  assert.ok(['right','slight_right','sharp_right','arrive'].includes(cue.next.type));
});

test('formatTurnDistance is human readable', () => {
  assert.strictEqual(formatTurnDistance(0.2), 'now');
  assert.strictEqual(formatTurnDistance(25), 'in 25 m');
});
