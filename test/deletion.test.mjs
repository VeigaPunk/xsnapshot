import test from 'node:test';
import assert from 'node:assert/strict';
import { deletionResult } from '../public/assets/deletion.js';
const id = 'a'.repeat(32);

test('only an exact successful deletion confirms removal', () => {
  const result = deletionResult(200, { deleted: true, id }, id);
  assert.equal(result.deleted, true);
  assert.match(result.message, /^Deleted\./);
  assert.match(result.message, /already-sent publication could still finish/);
  for (const status of [201, 202, 204, 301, 307, 400, 401, 404, 500]) {
    assert.equal(deletionResult(status, { deleted: true, id }, id).deleted, false);
  }
  for (const body of [null, {}, { deleted: true }, { deleted: 'true', id }, { deleted: true, id: 'b'.repeat(32) }]) {
    assert.equal(deletionResult(200, body, id).deleted, false);
  }
  assert.equal(deletionResult(200, { deleted: true, id: '' }, '').deleted, false);
});

test('missing, unauthorized and malformed outcomes keep recovery usable', () => {
  const missing = deletionResult(404, { error: 'not_found' }, id);
  assert.equal(missing.deleted, false);
  assert.match(missing.message, /Not found now/);
  assert.match(missing.message, /not a permanent cancellation/);
  const unauthorized = deletionResult(401, { error: 'unauthorized', message: 'Untrusted response' }, id);
  assert.equal(unauthorized.deleted, false);
  assert.match(unauthorized.message, /did not accept/);
  assert.ok(!unauthorized.message.includes('Untrusted response'));
  for (const result of [deletionResult(), deletionResult(404, {}), deletionResult(401, {})]) {
    assert.equal(result.deleted, false);
    assert.match(result.message, /could not be confirmed/);
  }
});
