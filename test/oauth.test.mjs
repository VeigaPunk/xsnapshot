import test from 'node:test';
import assert from 'node:assert/strict';
import { enabledProviders } from '../functions/_lib/oauth.js';

const secret = 'test-only-session-secret-0123456789abcdef';
const all = {
  SESSION_SECRET: secret,
  GOOGLE_CLIENT_ID: 'fake-google-id', GOOGLE_CLIENT_SECRET: 'fake-google-secret',
  GITHUB_CLIENT_ID: 'fake-github-id', GITHUB_CLIENT_SECRET: 'fake-github-secret',
  X_CLIENT_ID: 'fake-x-id', X_CLIENT_SECRET: 'fake-x-secret',
  KIMI_CLIENT_ID: 'fake-kimi-id', KIMI_CLIENT_SECRET: 'fake-kimi-secret',
  KIMI_AUTHORIZE_URL: 'https://kimi.example.test/authorize',
  KIMI_TOKEN_URL: 'https://kimi.example.test/token',
  KIMI_USERINFO_URL: 'https://kimi.example.test/userinfo',
};
const without = (...keys) => Object.fromEntries(Object.entries(all).filter(([key]) => !keys.includes(key)));

test('all providers enabled in the contract order when fully configured', () => {
  assert.deepEqual(enabledProviders(all), ['google', 'github', 'x', 'kimi']);
});

test('no provider is enabled without a usable session secret', () => {
  assert.deepEqual(enabledProviders(without('SESSION_SECRET')), []);
  assert.deepEqual(enabledProviders({ ...all, SESSION_SECRET: 'x'.repeat(31) }), []);
  assert.deepEqual(enabledProviders({}), []);
  assert.deepEqual(enabledProviders(undefined), []);
});

test('a provider missing any required variable is disabled', () => {
  assert.deepEqual(enabledProviders(without('GOOGLE_CLIENT_SECRET')), ['github', 'x', 'kimi']);
  assert.deepEqual(enabledProviders(without('GITHUB_CLIENT_ID')), ['google', 'x', 'kimi']);
  assert.deepEqual(enabledProviders({ ...all, X_CLIENT_SECRET: '' }), ['google', 'github', 'kimi']);
  for (const key of ['KIMI_CLIENT_ID', 'KIMI_CLIENT_SECRET', 'KIMI_AUTHORIZE_URL', 'KIMI_TOKEN_URL', 'KIMI_USERINFO_URL']) {
    assert.deepEqual(enabledProviders(without(key)), ['google', 'github', 'x'], key);
  }
});

test('generic provider URLs must be https, or http only on loopback', () => {
  const kimi = urls => enabledProviders({ ...all, ...urls }).includes('kimi');
  assert.equal(kimi({ KIMI_TOKEN_URL: 'http://kimi.example.test/token' }), false);
  assert.equal(kimi({ KIMI_AUTHORIZE_URL: 'javascript:alert(1)' }), false);
  assert.equal(kimi({ KIMI_USERINFO_URL: 'ftp://kimi.example.test/u' }), false);
  assert.equal(kimi({ KIMI_USERINFO_URL: 'not a url' }), false);
  assert.equal(kimi({ KIMI_TOKEN_URL: 'http://[::1]:9/token' }), false);
  assert.equal(kimi({ KIMI_AUTHORIZE_URL: 'http://127.0.0.1:9/a', KIMI_TOKEN_URL: 'http://localhost:9/t', KIMI_USERINFO_URL: 'http://127.0.0.1:9/u' }), true);
});
