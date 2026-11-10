import test from 'node:test';
import assert from 'node:assert/strict';
import { datedAddresses, normalizeMe, oldestSnapshot, servedBy } from '../public/assets/account-state.js';

const id = number => number.toString(16).padStart(32, '0');
const item = (number, captureDate) => ({
  id: id(number), path: `/s/${id(number)}`, published_at: new Date(Date.UTC(2026, 10, number)).toISOString(),
  expires_at: '2027-05-01T00:00:00.000Z', snapshot_id: captureDate || 'manual', host: `host-${number}`, capture_date: captureDate,
});
const me = extra => normalizeMe({
  signed_in: true, provider: 'github', label: '@VeigaPunk', limit: 3, retention_days: 180, providers: ['github'],
  snapshots: [item(3, '2026-11-10'), item(2, '2026-11-10'), item(1, '2026-11-09')], ...extra,
});

test('the state carries a checked username and pointers that name listed snapshots only', () => {
  const state = me({ username: 'veigapunk', pins: { lkg: id(1), front: id(9) } });
  assert.equal(state.username, 'veigapunk');
  assert.deepEqual(state.pins, { lkg: id(1), front: null });
  assert.equal(me({ username: 'Not Valid' }).username, null);
  assert.equal(me({}).username, null);
  assert.deepEqual(me({}).pins, { lkg: null, front: null });
  assert.equal(state.snapshots[0].captureDate, '2026-11-10');
  assert.equal(me({ snapshots: [item(1, '2026-02-30')] }).snapshots[0].captureDate, '');
});

test('each day address belongs to the newest snapshot of that day, and only with a username', () => {
  const state = me({ username: 'veigapunk' });
  assert.deepEqual([...datedAddresses(state)], [[id(3), '/veigapunk/2026-11-10'], [id(1), '/veigapunk/2026-11-09']]);
  assert.equal(datedAddresses(me({})).size, 0);
});

test('what each address serves: its pointer, else the newest', () => {
  assert.equal(servedBy(me({ username: 'veigapunk' }), 'lkg'), id(3));
  const pinned = me({ username: 'veigapunk', pins: { lkg: id(1), front: id(2) } });
  assert.equal(servedBy(pinned, 'lkg'), id(1));
  assert.equal(servedBy(pinned, 'front'), id(2));
  assert.equal(servedBy(pinned, 'latest'), id(3));
  assert.equal(servedBy(me({ snapshots: [] }), 'latest'), null);
});

test('the snapshot an eleventh publication replaces is the oldest without a pointer', () => {
  assert.equal(oldestSnapshot(me({})).id, id(1));
  assert.equal(oldestSnapshot(me({ pins: { lkg: id(1), front: null } })).id, id(2));
  assert.equal(oldestSnapshot(me({ snapshots: [item(1, '2026-11-09')], pins: { lkg: id(1) } })), null);
});
