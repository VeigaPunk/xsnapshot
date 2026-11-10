import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectPublishText } from '../public/assets/schema.js';
import { onRequestPost } from '../functions/api/snapshots.js';

const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url)));
const raw = patch => JSON.stringify({ ...fixture, ...patch });
const services = patch => raw({ services: { ...fixture.services, ...patch } });
const packages = patch => raw({ packages: { ...fixture.packages, ...patch } });
const counts = (result, id) => (result.scan && result.scan.counts[id]) || { review: 0, info: 0 };
const baseInfo = counts(inspectPublishText(raw({})), 'ipv4').info; // fixture package versions

// Line shapes observed in a real `systemctl list-units` capture (synthetic values).
const unitLines = [
  '  user@1000.service             loaded active running User Manager for UID 1000',
  '  app-walker@autostart.service                      loaded active running Walker',
  '  app-com.onepassword.OnePassword@autostart.service loaded active running 1Password',
  '  app-limine\\x2dsnapper\\x2dnotify@autostart.service loaded active running Limine-snapper-notify',
  '  dbus-:1.18-org.a11y.atspi.Registry@0.service      loaded active running dbus-:1.18-org.a11y.atspi.Registry@0.service',
  '  wayland-session-bindpid@1582.service              loaded active running Bind graphical session to PID 1582',
  '  wayland-wm@hyprland.desktop.service               loaded active running Main service for Hyprland, via uwsm',
  '● getty@tty1.service loaded failed failed Getty on tty1',
  'Mon 2026-11-10 00:00:00 -03 5h left Sun 2026-11-09 00:00:00 -03 18h ago btrfs-scrub@-.timer btrfs-scrub@-.service',
].join('\n');
const loopbackLine = '  local-dev.service loaded active running Dev server (source checkout ~/Projects/x, http://127.0.0.1:7456)';
const largest = ['5324.99 MiB cuda 13.4.3-1', '386.43 MiB spotify 1:1.3.4.258-1', '197.57 MiB krita 6.0.4.1-2', '12.00 MiB linux 6.12.0-1'];

test('systemd unit instance names are informational findings, not emails', () => {
  const patch = {};
  const keys = ['system_running', 'user_running', 'system_enabled', 'user_enabled', 'timers', 'failed', 'user_failed'];
  for (const key of keys) patch[key] = unitLines;
  const result = inspectPublishText(services(patch));
  assert.equal(result.code, 'ok');
  assert.equal(result.ok, true);
  assert.deepEqual(counts(result, 'email'), { review: 0, info: 0 });
  assert.deepEqual(counts(result, 'systemd-unit'), { review: 0, info: 11 * keys.length });
  assert.ok(result.scan.findings.some(hit => hit.id === 'systemd-unit' && hit.severity === 'info' && hit.match === 'wayland-wm@hyprland.desktop.service'));
});

test('identifying instance names stay visible to the reviewer', () => {
  const result = inspectPublishText(services({ user_running: '  syncthing@jane.service loaded active running Syncthing\n  x@jane@example.com.service bad\n  mail@jane@example.com.service' }));
  // `x@jane@example.com.service` has two `@`: not a unit token, so it blocks as an email.
  assert.equal(result.code, 'privacy_blocked');
  const ok = inspectPublishText(services({ user_running: '  syncthing@jane.service loaded active running Syncthing\n  sync@jane.example.com.service loaded active running Sync' }));
  assert.equal(ok.code, 'ok');
  const units = ok.scan.findings.filter(hit => hit.id === 'systemd-unit').map(hit => [hit.severity, hit.match, hit.path]);
  assert.deepEqual(units, [['info', 'syncthing@jane.service', '$.services.user_running'], ['info', 'sync@jane.example.com.service', '$.services.user_running']]);
});

test('loopback and unspecified IPv4 are informational only', () => {
  for (const text of [loopbackLine, 'listening on 127.0.0.53:53', 'bind 0.0.0.0:8080', '127.255.255.254']) {
    const result = inspectPublishText(services({ user_running: text }));
    assert.equal(result.code, 'ok', text);
    assert.equal(result.scan.reviewCount, 0);
    assert.equal(counts(result, 'ipv4').info, baseInfo + 1);
  }
});

test('collector largest-package lines get the inventory version treatment', () => {
  const result = inspectPublishText(packages({ largest }));
  assert.equal(result.code, 'ok');
  assert.equal(result.scan.reviewCount, 0);
  assert.equal(counts(result, 'ipv4').info, baseInfo + 2); // spotify and krita versions
});

test('all three observed classes together publish through the API', async () => {
  let stored;
  const body = raw({
    services: { ...fixture.services, user_running: `${unitLines}\n${loopbackLine}`, system_running: unitLines },
    packages: { ...fixture.packages, largest },
  });
  assert.equal(inspectPublishText(body).ok, true);
  const env = { SNAPSHOTS: { get() {}, put(key, value) { stored = value; } } };
  const response = await onRequestPost({ env, request: new Request('https://example.test/api/snapshots', { method: 'POST', headers: { 'content-type': 'application/json' }, body }) });
  assert.equal(response.status, 201);
  assert.equal(stored, body);
});

const blocked = (label, text, id) => test(`still blocked: ${label}`, () => {
  const result = inspectPublishText(text);
  assert.equal(result.code, 'privacy_blocked');
  assert.equal(result.ok, false);
  assert.ok(counts(result, id).review >= 1, `${id} review finding expected`);
});

// Email near-misses.
blocked('real address in a unit description', services({ system_running: '  mail.service loaded active running Mail for admin@example.org' }), 'email');
blocked('domain merely contains .service', services({ user_running: '  x.service loaded active running someone@corp.service-desk.io' }), 'email');
blocked('.service followed by more labels', services({ user_running: 'contact x@corp.service.example.com' }), 'email');
blocked('.target is a real TLD', services({ timers: 'admin@example.target' }), 'email');
blocked('unit-type word not in the exempt set', services({ failed: '● app-x@abc.scope loaded failed failed X' }), 'email');
blocked('plus sign is outside the unit-name charset', services({ user_running: 'user+tag@1000.service' }), 'email');
blocked('unit suffix with trailing punctuation', services({ user_running: 'see secret@1000.service, ok' }), 'email');
blocked('address glued to a unit token', services({ user_running: 'a@1.service/admin@example.org' }), 'email');
blocked('unit-shaped string outside services', raw({ notes: ['secret@1000.service'] }), 'email');
blocked('unit-shaped string when services is an array', raw({ services: ['jane@example.com.service'] }), 'email');
blocked('unit-shaped string under an array-valued services entry', services({ system_running: ['jane@example.com.service'] }), 'email');
blocked('unit-shaped string nested under services', services({ extra: { list: 'secret@1000.service' } }), 'email');
blocked('unit-shaped string in a services array', services({ extra: ['secret@1000.service'] }), 'email');
blocked('unit-shaped object key under services', services({ 'secret@1000.service': 'x' }), 'email');

// IPv4 near-misses.
for (const address of ['10.1.2.3', '172.16.5.4', '172.31.255.1', '192.168.0.1', '169.254.1.1', '100.64.0.1', '224.0.0.251', '8.8.8.8', '128.0.0.1', '126.255.255.255', '0.0.0.1', '0.255.255.255', '127.000.000.001', '127.0.0.01']) {
  blocked(`ipv4 ${address} in services`, services({ user_running: `  x.service loaded active running http://${address}:7456` }), 'ipv4');
}
blocked('routable address next to loopback', services({ user_running: `${loopbackLine} 192.168.1.10` }), 'ipv4');
blocked('routable address comma-joined to loopback', raw({ notes: ['127.0.0.1,10.0.0.5'] }), 'ipv4');
blocked('routable address in a URL with a loopback host', raw({ notes: ['http://127.0.0.1:7456@203.0.113.9/'] }), 'ipv4');

// Package inventory near-misses.
blocked('largest line with a trailing IPv4 field', packages({ largest: ['386.43 MiB spotify 1:1.3.4.258-1 192.168.1.5'] }), 'ipv4');
blocked('largest line with a second IPv4 inside the version', packages({ largest: ['386.43 MiB spotify 1.3.4.258-1,192.168.1.5'] }), 'ipv4');
blocked('largest line with an IPv4 package name', packages({ largest: ['386.43 MiB 192.168.1.5 1.0-1'] }), 'ipv4');
blocked('largest line in a non-collector size unit', packages({ largest: ['386.43 KiB spotify 1.3.4.258-1'] }), 'ipv4');
blocked('largest line with a non-collector size precision', packages({ largest: ['386.4 MiB spotify 1.3.4.258-1'] }), 'ipv4');
blocked('inventory line with an IPv4 package name', packages({ all: ['192.168.1.5 1.0-1'] }), 'ipv4');
blocked('inventory-shaped line in an unrecognized list', packages({ other: ['spotify 1.3.4.258-1'] }), 'ipv4');
blocked('inventory-shaped line nested deeper', packages({ largest: [['386.43 MiB spotify 1.3.4.258-1']] }), 'ipv4');

// Passwords in URL userinfo block whatever the host, and the value is withheld.
for (const host of ['127.0.0.1', 'localhost', 'db.internal']) {
  for (const url of [`postgres://app:S3cretPassw0rd@${host}:5432/app`, `redis://:hunter2hunter2@${host}:6379`, `http://jdoe:Winter2026!@${host}:3128`]) {
    blocked(`URL credential ${url}`, services({ user_running: `  x.service loaded active running ${url}` }), 'url-credential');
  }
}
test('URL credential findings never echo the password', () => {
  const result = inspectPublishText(raw({ notes: ['postgres://app:S3cretPassw0rd@localhost/app'] }));
  assert.equal(result.code, 'privacy_blocked');
  assert.ok(!JSON.stringify(result.scan.findings).includes('S3cretPassw0rd'));
});
test('ports, scp paths and collector placeholders are not URL credentials', () => {
  for (const text of ['http://127.0.0.1:7456/path@x', 'https://example.org:8443/a/b@c', 'deploy@backup:/srv/data', 'https://user@localhost/',
    'postgres://app:<redacted>@localhost:5432/app', 'postgres://app:$DB_PASSWORD@localhost/app', 'postgres://app:${DB_PASSWORD}@localhost/app']) {
    const result = inspectPublishText(raw({ notes: [text] }));
    assert.equal(result.code, 'ok', text);
    assert.deepEqual(counts(result, 'url-credential'), { review: 0, info: 0 });
  }
});

// UUIDs written with systemd's `\x2d` escape.
blocked('cryptsetup unit with an escaped UUID', services({ system_running: '  systemd-cryptsetup@luks\\x2d3f1c2b7a\\x2d1234\\x2d5678\\x2d9abc\\x2ddef012345678.service loaded active exited Cryptography Setup' }), 'uuid');
blocked('fsck unit with an escaped by-uuid path', services({ system_running: '  systemd-fsck@dev-disk-by\\x2duuid-3f1c2b7a\\x2d1234\\x2d5678\\x2d9abc\\x2ddef012345678.service loaded active exited File System Check' }), 'uuid');

// The email rule stays linear.
test('over-long local part still yields an email finding', () => {
  const result = inspectPublishText(raw({ notes: [`${'x'.repeat(200)}@example.org`] }));
  assert.equal(result.code, 'privacy_blocked');
  assert.equal(counts(result, 'email').review, 1);
});
test('adversarial dotted text scans in bounded time', () => {
  const started = Date.now();
  const result = inspectPublishText(raw({ notes: [`${'a.'.repeat(3_750_000)}@`] }));
  assert.equal(result.code, 'ok');
  assert.ok(Date.now() - started < 15_000, `scan took ${Date.now() - started} ms`);
});
