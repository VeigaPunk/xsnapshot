import test from 'node:test';
import assert from 'node:assert/strict';
import { upstreamHeaders } from '../test-support/action-proxy.mjs';

test('loopback action proxy maps only its own origin to its fixed upstream', () => {
  const proxy = 'http://127.0.0.1:45678';
  for (const origin of [proxy, 'https://elsewhere.invalid', 'null', undefined]) {
    const original = { host: '127.0.0.1:45678', authorization: 'Bearer synthetic', ...(origin ? { origin } : {}) };
    const copy = { ...original };
    const headers = upstreamHeaders(original, proxy);
    assert.equal(headers.host, '127.0.0.1:8788');
    assert.equal(headers.origin, origin === proxy ? 'http://127.0.0.1:8788' : origin);
    assert.equal(headers.authorization, original.authorization);
    assert.deepEqual(original, copy);
  }
});
