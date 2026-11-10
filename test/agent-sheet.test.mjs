import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderSheet } from '../public/assets/agent-sheet.js';

const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(fixture);
const ID = 'a'.repeat(32);
const ORIGIN = 'https://example.test';
const KNOWN = ['schema', 'snapshot_id', 'captured_at', 'collector', 'host', 'os', 'omarchy', 'hardware', 'storage', 'network', 'services', 'boot', 'desktop', 'dev', 'docker', 'agents', 'packages', 'config_footprint', 'config_index', 'privacy', 'commands', 'notes', 'artifacts'];
// The id may be printed in full or abbreviated with an ellipsis; both are the same URL shape.
const ID_PATTERN = 'a{4}(?:…a|a{28})';
const HEADINGS = [
  '# xsnapshot of',
  '## At a glance', '## Notes', '## Hardware', '### CPU', '### Memory', '### GPU', '### Board', '### PCI devices', '### USB devices',
  '## Operating system and boot', '### Host', '### OS release', '### Omarchy', '### Boot',
  '## Storage', '### Block devices', '## Network', '## Services', '## Desktop',
  '## Development tools', '### Tools', '## Containers', '### Daemon', '### Containers', '### Images', '### Volumes', '### Networks',
  '## Agent tooling', '### OMP model roles', '## Packages', '### Explicitly installed', '### Foreign', '### Largest', '### All installed',
  '## Config files', '### Footprint', '### Index', '## Commands the collector ran', '## Privacy', '## Artifacts', '## Other fields',
];

// CommonMark-ish fence tracker: a fence opens on a line starting with 3+ backticks and closes on a
// line that is only a backtick run at least as long as the opener.
function scanFences(text) {
  const lines = text.split('\n');
  const inside = [];
  const fenceLine = [];
  let open = 0;
  for (const line of lines) {
    if (open) {
      const close = /^(`{3,})\s*$/.exec(line);
      if (close && close[1].length >= open) { open = 0; inside.push(false); fenceLine.push(true); continue; }
      inside.push(true); fenceLine.push(false); continue;
    }
    const opener = /^(`{3,})/.exec(line);
    if (opener) { open = opener[1].length; inside.push(false); fenceLine.push(true); continue; }
    inside.push(false); fenceLine.push(false);
  }
  return { lines, inside, fenceLine, closed: open === 0 };
}

// Remove code spans: a backtick run of length n up to the next run of exactly length n on the same line.
function stripCodeSpans(line) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] !== '`') { out += line[i]; i += 1; continue; }
    let n = 0;
    while (line[i + n] === '`') n += 1;
    let j = i + n;
    let found = -1;
    while (j < line.length) {
      if (line[j] === '`') {
        let k = 0;
        while (line[j + k] === '`') k += 1;
        if (k === n) { found = j; break; }
        j += k;
        continue;
      }
      j += 1;
    }
    if (found < 0) { out += line.slice(i); break; }
    i = found + n;
  }
  return out;
}

test('output is deterministic, newline-terminated and free of carriage returns', () => {
  const first = renderSheet(clone());
  const second = renderSheet(clone());
  assert.equal(first, second);
  assert.ok(first.endsWith('\n'));
  assert.ok(!first.endsWith('\n\n'));
  assert.ok(!first.includes('\r'));
});

test('every top-level fixture key changes the sheet', () => {
  const full = renderSheet(clone());
  for (const key of Object.keys(fixture)) {
    const data = clone();
    delete data[key];
    assert.notEqual(renderSheet(data), full, `dropping ${key} changed nothing`);
  }
});

test('unknown top-level keys are rendered as data, multi-line values inside fences', () => {
  const data = clone();
  data.future_scalar = 'sentinel-scalar-1';
  data.future_text = 'line-a\nline-b';
  data.future_list = ['item-x', 'item-y'];
  data.future_obj = { inner: { deep: 'sentinel-deep-2', n: 7 } };
  const out = renderSheet(data);
  for (const text of ['future_scalar', 'sentinel-scalar-1', 'future_text', 'future_list', 'item-x', 'item-y', 'future_obj', 'inner', 'deep', 'sentinel-deep-2']) {
    assert.ok(out.includes(text), `${text} missing from the sheet`);
  }
  const { lines, inside, closed } = scanFences(out);
  assert.ok(closed, 'a fence was left open');
  for (const text of ['line-a', 'line-b', 'item-x', 'item-y']) {
    assert.ok(lines.some((line, i) => inside[i] && line.includes(text)), `${text} is not inside a fence`);
  }
});

test('brief drops the four long tails and keeps the counts', () => {
  const full = renderSheet(clone());
  const brief = renderSheet(clone(), { brief: true });
  const listed = new Set([...fixture.packages.explicit, ...fixture.packages.foreign, ...fixture.packages.largest]);
  const onlyAll = fixture.packages.all.filter((line) => !listed.has(line));
  assert.ok(onlyAll.length > 0);
  for (const line of onlyAll) assert.ok(!brief.includes(line), `brief leaked the all-installed package ${line}`);
  for (const entry of fixture.config_index) assert.ok(!brief.includes(entry.snapshot_sha256), 'brief leaked a config index hash');
  for (const entry of fixture.commands) assert.ok(!brief.includes(entry.command), `brief leaked the command ${entry.command}`);
  for (const entry of fixture.artifacts) assert.ok(!brief.includes(entry.sha256), 'brief leaked an artifact hash');
  const briefLines = brief.split('\n');
  const countOn = (pattern, count) => assert.ok(
    briefLines.some((line) => pattern.test(line) && new RegExp(`\\b${count}\\b`).test(line)),
    `no brief line matching ${pattern} carries the count ${count}`,
  );
  countOn(/all installed packages/i, 6);
  countOn(/config index/i, 3);
  countOn(/commands/i, 2);
  countOn(/artifacts/i, 4);
  for (const line of [...fixture.packages.explicit, ...fixture.packages.foreign, ...fixture.packages.largest]) {
    assert.ok(brief.includes(line), `brief dropped the short list entry ${line}`);
  }
  assert.ok(full.includes('glibc 2.41-1'));
  for (const entry of fixture.config_index) assert.ok(full.includes(entry.snapshot_sha256));
  for (const entry of fixture.commands) assert.ok(full.includes(entry.command));
  for (const entry of fixture.artifacts) assert.ok(full.includes(entry.sha256));
  assert.ok(brief.length < full.length);
});

test('links appear only for a valid id and an http(s) origin', () => {
  const out = renderSheet(clone(), { id: ID, origin: ORIGIN });
  assert.match(out, new RegExp(`https://example\\.test/s/${ID_PATTERN}`));
  assert.match(out, new RegExp(`https://example\\.test/s/${ID_PATTERN}\\.md`));
  assert.match(out, new RegExp(`https://example\\.test/api/snapshots/${ID_PATTERN}`));
  for (const options of [{ id: ID }, { origin: ORIGIN }, {}]) {
    const text = renderSheet(clone(), options);
    assert.ok(!text.includes('/s/'), `unexpected page link for ${JSON.stringify(options)}`);
    assert.ok(!text.includes('/api/snapshots/'), `unexpected JSON link for ${JSON.stringify(options)}`);
  }
  for (const options of [{ id: '../x', origin: ORIGIN }, { id: ID, origin: 'javascript:alert(1)' }]) {
    const text = renderSheet(clone(), options);
    assert.ok(!text.includes('/s/'), `unexpected page link for ${JSON.stringify(options)}`);
    assert.ok(!text.includes('/api/snapshots/'), `unexpected JSON link for ${JSON.stringify(options)}`);
  }
});

test('expiresAt is printed only when supplied', () => {
  const stamp = '2026-12-01T00:00:00Z';
  assert.ok(renderSheet(clone(), { expiresAt: stamp }).includes(stamp));
  const plain = renderSheet(clone());
  assert.ok(!plain.includes(stamp));
  assert.ok(!plain.split('\n').some((line) => line.startsWith('- Expires')));
});

test('hostile snapshot values stay inert text and never become markup', () => {
  const payloads = [
    '```three', '````four', '```````seven', '# Injected heading', '[click](https://evil.test)',
    '<script>alert(1)</script>', '<img src=x>', 'carriage\rreturn\u0000nul', '`leading', 'trailing`',
  ];
  const data = clone();
  data.hardware.cpu.model = payloads.join(' ');
  data.services.system_enabled = payloads.join('\n');
  data.packages.all = [...data.packages.all, payloads.join(' ')];
  data.dev.tools['`evil`\n# Injected heading'] = '<script>alert(1)</script>';
  data['# Injected heading `x`'] = { '[click](https://evil.test)': '<img src=x>' };
  data['future_`tick`'] = '```````seven\n# Injected heading';
  const out = renderSheet(data);
  const { lines, inside, fenceLine, closed } = scanFences(out);
  assert.ok(closed, 'a fence was left open');
  assert.ok(!out.includes('\r'));
  assert.ok(!out.includes('\u0000'));
  for (const [i, line] of lines.entries()) {
    assert.ok(!line.includes('\r') && !line.includes('\u0000'), `control character on line ${i + 1}`);
    if (inside[i] || fenceLine[i]) continue;
    const bare = stripCodeSpans(line);
    assert.ok(!bare.includes('<script'), `raw script tag on line ${i + 1}: ${line}`);
    assert.ok(!bare.includes('<img'), `raw image tag on line ${i + 1}: ${line}`);
    assert.ok(!bare.includes(']('), `raw link on line ${i + 1}: ${line}`);
    if (line.startsWith('#')) {
      assert.ok(!line.includes('Injected'), `injected heading on line ${i + 1}: ${line}`);
      assert.ok(HEADINGS.some((heading) => line.startsWith(heading)), `unexpected heading on line ${i + 1}: ${line}`);
    }
  }
  assert.ok(out.includes('Injected heading'), 'the payload text was dropped instead of rendered as data');
  assert.ok(out.includes('evil.test'));
  const outside = (needle) => lines.some((line, i) => !inside[i] && !fenceLine[i] && line.startsWith(needle));
  assert.ok(outside('## Packages'), 'the Packages heading is missing or fenced');
  assert.ok(outside('## Other fields'), 'the last section heading is missing or fenced');
});

test('renderSheet never throws on malformed input', () => {
  for (const value of [null, undefined, [], 'x', 42, {}, { schema: 'xsnapshot/v1' }]) {
    assert.equal(typeof renderSheet(value), 'string');
  }
  for (const key of KNOWN) {
    for (const value of ['x', 42, null, [], {}]) {
      const data = clone();
      data[key] = value;
      assert.equal(typeof renderSheet(data), 'string', `${key} = ${JSON.stringify(value)}`);
    }
  }
  const shapes = [
    (data) => { data.hardware.cpu = 'x'; },
    (data) => { data.storage.lsblk_json = { blockdevices: 'x' }; },
    (data) => { data.packages.all = {}; },
    (data) => { data.config_index = [null, 1, 'x']; },
    (data) => { data.commands = [{}]; },
    (data) => { data.desktop.bindings = 42; },
  ];
  for (const mutate of shapes) {
    const data = clone();
    mutate(data);
    assert.equal(typeof renderSheet(data), 'string');
  }
});

test('known-section nested objects expected as scalars render without throwing', () => {
  const broken = { toString: 1 };
  const cases = [
    (data) => { data.docker = { transport: broken }; },
    (data) => { data.docker = { socket_kind: broken }; },
    (data) => { data.docker = { daemon_identity_verified: broken }; },
    (data) => { data.docker = { transport: { other: 1 } }; },
    (data) => { data.storage = { lsblk_json: { blockdevices: [{ name: broken, type: 'disk' }] } }; },
    (data) => { data.storage = { lsblk_json: { blockdevices: [{ name: 'sda', size: broken, type: 'disk' }] } }; },
    (data) => { data.desktop = { ...(data.desktop && typeof data.desktop === 'object' ? data.desktop : {}), bindings: { raw: true } }; },
  ];
  for (const mutate of cases) {
    const data = clone();
    mutate(data);
    assert.equal(typeof renderSheet(data), 'string');
  }

  const transport = clone();
  transport.docker = { transport: broken };
  const transportSheet = renderSheet(transport);
  assert.match(transportSheet, /docker\.transport\.toString/);
  assert.doesNotMatch(transportSheet, /\[object Object\]/);

  const socket = clone();
  socket.docker = { socket_kind: broken };
  assert.match(renderSheet(socket), /docker\.socket_kind\.toString/);

  const daemon = clone();
  daemon.docker = { daemon_identity_verified: broken };
  assert.match(renderSheet(daemon), /docker\.daemon_identity_verified\.toString/);

  const disk = clone();
  disk.storage = { lsblk_json: { blockdevices: [{ name: broken, type: 'disk' }] } };
  const diskSheet = renderSheet(disk);
  assert.match(diskSheet, /name=\{"toString":1\}/);
  assert.match(diskSheet, /\bdisk\b/);
  assert.doesNotMatch(diskSheet, /\[object Object\]/);

  const bindings = clone();
  bindings.desktop = { ...(bindings.desktop && typeof bindings.desktop === 'object' ? bindings.desktop : {}), bindings: { raw: true } };
  const bindingsSheet = renderSheet(bindings);
  // compactBindings rejects non-strings; textField then routes the object through generic.
  assert.match(bindingsSheet, /Key bindings\.raw/);
  assert.doesNotMatch(bindingsSheet, /\[object Object\]/);
});

test('valid docker and block-device scalars keep their prior rendering', () => {
  const data = clone();
  data.docker = {
    ...(data.docker && typeof data.docker === 'object' ? data.docker : {}),
    transport: 'local-unix-socket-only',
    socket_kind: 'unix',
    daemon_identity_verified: true,
  };
  data.storage = {
    lsblk_json: {
      blockdevices: [{ name: 'sda', size: '100G', type: 'disk', model: 'X', tran: 'sata', rota: false }],
    },
  };
  const sheet = renderSheet(data);
  assert.match(sheet, /^- Transport: `local-unix-socket-only` · local Unix socket only; remote contexts omitted$/m);
  assert.match(sheet, /^- Socket kind: `unix`$/m);
  assert.match(sheet, /^- Daemon identity verified: `yes`$/m);
  assert.match(sheet, /^sda  100G  disk  X  sata  rota=false$/m);
});

test('the fixture facts and the section order survive', () => {
  const out = renderSheet(clone());
  for (const fact of ['Example Eight-Core Processor', '8192 MiB', '6.12.0-example', '40G', '450G', '9%', 'example-sync.service', 'bash 5.2.37-1']) {
    assert.ok(out.includes(fact), `${fact} missing from the sheet`);
  }
  const order = ['## At a glance', '## Hardware', '## Storage', '## Services', '## Desktop', '## Packages', '## Config files', '## Privacy', '## Artifacts'];
  let previous = -1;
  for (const heading of order) {
    const at = out.indexOf(heading);
    assert.ok(at > previous, `${heading} is missing or out of order`);
    previous = at;
  }
});
