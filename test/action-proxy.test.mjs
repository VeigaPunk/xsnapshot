import test from 'node:test';
import assert from 'node:assert/strict';
import { actionProxy, upstreamHeaders } from '../test-support/action-proxy.mjs';

test('loopback action proxy maps only its own origin to its default upstream', () => {
  const proxy = 'http://127.0.0.1:45678';
  for (const origin of [proxy, 'https://elsewhere.invalid', 'null', undefined]) {
    const original = { host: '127.0.0.1:45678', authorization: 'Bearer synthetic', ...(origin ? { origin } : {}) };
    const copy = { ...original };
    const headers = upstreamHeaders(original, proxy, {});
    assert.equal(headers.host, '127.0.0.1:8788');
    assert.equal(headers.origin, origin === proxy ? 'http://127.0.0.1:8788' : origin);
    assert.equal(headers.authorization, original.authorization);
    assert.deepEqual(original, copy);
  }
});

test('loopback action proxy honours an XSNAPSHOT_PORT override', () => {
  const proxy = 'http://127.0.0.1:45678';
  const headers = upstreamHeaders({ origin: proxy }, proxy, { XSNAPSHOT_PORT: '8811' });
  assert.equal(headers.host, '127.0.0.1:8811');
  assert.equal(headers.origin, 'http://127.0.0.1:8811');
});

test('loopback action proxy rejects an invalid XSNAPSHOT_PORT', async () => {
  const proxy = 'http://127.0.0.1:45678';
  assert.throws(() => upstreamHeaders({ origin: proxy }, proxy, { XSNAPSHOT_PORT: 'invalid' }), /XSNAPSHOT_PORT/);
  await assert.rejects(actionProxy({ method: 'POST', path: '/', environment: { XSNAPSHOT_PORT: '1023' } }), /XSNAPSHOT_PORT/);
});
