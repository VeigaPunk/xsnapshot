import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const source = readFileSync(new URL('../public/install.sh', import.meta.url), 'utf8');
const official = 'https://github.com/VeigaPunk/xsnapshot-pc.git';
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const quote = s => `'${s.replaceAll("'", "'\\''")}'`;

// Every execution is isolated. The only collector is this inert synthetic script;
// git network protocols are disabled and clone is redirected to the local fixture.
function fixture(t, { annotated = false } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'xsnapshot-installer-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, 'collector');
  const bin = join(base, 'tools');
  mkdirSync(join(repo, 'bin'), { recursive: true });
  mkdirSync(bin);
  const env = { ...process.env, HOME: base, XDG_CONFIG_HOME: base,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_ALLOW_PROTOCOL: 'file', GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    GIT_AUTHOR_DATE: '2020-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z',
    PATH: `${bin}:${process.env.PATH}`, XSNAPSHOT_DIR: repo, XSNAPSHOT_FORCE: '', XSNAPSHOT_STATE_DIR: join(base, 'state'),
    TEST_LOG: join(base, 'executions'), TEST_SOURCE: repo };
  for (const key of Object.keys(env)) {
    if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG_COUNT|CONFIG_KEY_|CONFIG_VALUE_)/.test(key)) delete env[key];
  }
  const git = (...args) => execFileSync(realGit, ['-C', repo, ...args], { env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  // Real collector tracks capture output. Do not hide generated files in this fixture.
  writeFileSync(join(repo, '.gitignore'), '# Synthetic source has no ignored capture path.\n');
  writeFileSync(join(repo, 'bin/xsnapshot'), `#!/usr/bin/env bash
set -eu
[[ "$1" == --root ]] || exit 90
state="$2"
shift 2
printf '%s\\n' "$*" >> "$TEST_LOG"
mkdir -p "$state/snapshots/2020-01-02/data"
printf '{}' > "$state/snapshots/2020-01-02/data/snapshot.json"
printf 'Synthetic report' > "$state/snapshots/2020-01-02/REPORT.md"
printf 'Synthetic seal' > "$state/snapshots/2020-01-02/ARTIFACTS.sha256"
`);

  git('init'); git('add', '.'); git('commit', '-m', 'Synthetic collector');
  git('remote', 'add', 'origin', official);
  git('tag', ...(annotated ? ['-a', '-m', 'Synthetic release'] : []), 'v-test');
  const commit = git('rev-parse', 'HEAD');
  writeFileSync(join(bin, 'date'), '#!/bin/sh\nprintf "2020-01-02\\n"\n', { mode: 0o755 });
  writeFileSync(join(bin, 'git'), `#!/usr/bin/env bash
set -eu
if [[ "$1" == clone ]]; then
  dest="\${@: -1}"
  ${quote(realGit)} clone --quiet -- "$TEST_SOURCE" "$dest"
  ${quote(realGit)} -C "$dest" remote set-url origin ${quote(official)}
else
  if [[ "\${TEST_FAIL_STATUS:-}" == 1 && "\${3:-}" == status ]]; then exit 73; fi
  exec ${quote(realGit)} "$@"
fi
`, { mode: 0o755 });
  const run = (extra = {}, script = source.replace('COLLECTOR_TAG=""', 'COLLECTOR_TAG="v-test"').replace('COLLECTOR_COMMIT=""', `COLLECTOR_COMMIT="${commit}"`)) =>
    spawnSync('bash', [], { input: script, env: { ...env, ...extra }, cwd: base, encoding: 'utf8' });
  const log = () => existsSync(env.TEST_LOG) ? readFileSync(env.TEST_LOG, 'utf8') : '';
  return { repo, base, git, run, log, env };
}

function refused(f, result, message) {
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, message);
  assert.equal(f.log(), '');
}

test('production installer stays unavailable even with environment pin overrides', t => {
  const f = fixture(t);
  refused(f, f.run({ COLLECTOR_TAG: 'v-test', COLLECTOR_COMMIT: f.git('rev-parse', 'HEAD') }, source), /verified tagged collector release/);
});
for (const annotated of [false, true]) test(`verified ${annotated ? 'annotated' : 'lightweight'} tag: collect, rerun, explicit force`, t => {
  const f = fixture(t, { annotated });
  const first = f.run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /complete snapshot folder/);
  assert.match(first.stdout, /JSON-only imports are local previews/);
  assert.equal(f.log(), 'collect\n');
  const repeat = f.run();
  assert.equal(repeat.status, 0, repeat.stderr);
  assert.match(repeat.stdout, /Snapshot already exists/);
  assert.equal(f.log(), 'collect\n');
  assert.equal(f.run({ XSNAPSHOT_FORCE: '1' }).status, 0);
  assert.equal(f.log(), 'collect\ncollect --force\n');
});
test('new checkout is verified after local synthetic clone', t => {
  const f = fixture(t);
  const result = f.run({ XSNAPSHOT_DIR: join(f.base, 'new checkout') });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.log(), 'collect\n');
});
test('wrong origin fails closed', t => {
  const f = fixture(t); f.git('remote', 'set-url', 'origin', 'https://example.invalid/collector.git');
  refused(f, f.run(), /origin differs/);
});
test('wrong HEAD fails closed', t => {
  const f = fixture(t); f.git('checkout', '--orphan', 'other'); f.git('commit', '-m', 'Different commit');
  // Original tag remains the release pin rather than current HEAD.
  const script = source.replace('COLLECTOR_TAG=""', 'COLLECTOR_TAG="v-test"').replace('COLLECTOR_COMMIT=""', `COLLECTOR_COMMIT="${f.git('rev-parse', 'v-test')}"`);
  refused(f, f.run({}, script), /pinned commit/);
});
test('branch with the configured name is not a release tag', t => {
  const f = fixture(t); f.git('tag', '-d', 'v-test'); f.git('branch', 'v-test');
  refused(f, f.run(), /release tag/);
});
test('tag moved away from HEAD fails closed', t => {
  const f = fixture(t); f.git('commit', '--allow-empty', '-m', 'Another commit');
  const script = source.replace('COLLECTOR_TAG=""', 'COLLECTOR_TAG="v-test"').replace('COLLECTOR_COMMIT=""', `COLLECTOR_COMMIT="${f.git('rev-parse', 'HEAD')}"`);
  refused(f, f.run({}, script), /tag does not match/);
});
for (const tracked of [true, false]) test(`${tracked ? 'tracked' : 'untracked'} changes refuse execution`, t => {
  const f = fixture(t); writeFileSync(join(f.repo, tracked ? 'bin/xsnapshot' : 'unexpected.py'), 'changed');
  refused(f, f.run(), /dirty collector checkout/);
});
test('git status failure cannot be mistaken for a clean worktree', t => {
  const f = fixture(t); refused(f, f.run({ TEST_FAIL_STATUS: '1' }), /Cannot verify collector worktree status/);
});
test('partial capture is not reported as a completed snapshot', t => {
  const f = fixture(t); const data = join(f.env.XSNAPSHOT_STATE_DIR, 'snapshots/2020-01-02/data');
  mkdirSync(data, { recursive: true }); writeFileSync(join(data, 'snapshot.json'), '{}');
  refused(f, f.run(), /snapshot is incomplete/);
});
test('existing non-repository destination is preserved', t => {
  const f = fixture(t); const dest = join(f.base, 'occupied'); mkdirSync(dest);
  refused(f, f.run({ XSNAPSHOT_DIR: dest }), /new, nonexistent path/);
  assert.equal(existsSync(dest), true);
});
test('symlink destination is refused', t => {
  const f = fixture(t); const dest = join(f.base, 'link'); symlinkSync(f.repo, dest);
  refused(f, f.run({ XSNAPSHOT_DIR: dest }), /symlink/);
});

test('new clone at a different commit is never executed', t => {
  const f = fixture(t);
  const script = source.replace('COLLECTOR_TAG=""', 'COLLECTOR_TAG="v-test"').replace('COLLECTOR_COMMIT=""', 'COLLECTOR_COMMIT="' + 'a'.repeat(40) + '"');
  refused(f, f.run({ XSNAPSHOT_DIR: join(f.base, 'wrong clone') }, script), /pinned commit/);
});

test('capture state leaves tracked source clean across first capture and recapture',t=>{
 const f=fixture(t);assert.equal(f.run().status,0);assert.equal(f.git('status','--porcelain','--untracked-files=all'),'');
 assert.equal(existsSync(join(f.repo,'snapshots')),false);
 assert.equal(existsSync(join(f.env.XSNAPSHOT_STATE_DIR,'snapshots/2020-01-02/REPORT.md')),true);
 assert.equal(f.run({XSNAPSHOT_FORCE:'1'}).status,0);
 assert.equal(f.git('status','--porcelain','--untracked-files=all'),'');
});
test('source and state cannot overlap in either direction',t=>{
 const f=fixture(t);
 for(const state of [f.repo,join(f.repo,'state'),f.base])refused(f,f.run({XSNAPSHOT_STATE_DIR:state}),/separate directories/);
});
test('symlink state, snapshot container and dated capture are preserved',t=>{
 const f=fixture(t),outside=join(f.base,'outside');mkdirSync(outside);
 const state=f.env.XSNAPSHOT_STATE_DIR;
 symlinkSync(outside,state);refused(f,f.run(),/symlink capture-state/);rmSync(state);
 mkdirSync(state);symlinkSync(outside,join(state,'snapshots'));refused(f,f.run(),/symlink capture-state/);rmSync(join(state,'snapshots'));
 mkdirSync(join(state,'snapshots'));symlinkSync(outside,join(state,'snapshots/2020-01-02'));
 refused(f,f.run({XSNAPSHOT_FORCE:'1'}),/symlink capture-state/);assert.equal(existsSync(outside),true);
});
test('state path may contain spaces and existing files are never replaced',t=>{
 const f=fixture(t),state=join(f.base,'state with spaces');assert.equal(f.run({XSNAPSHOT_STATE_DIR:state}).status,0);
 assert.equal(existsSync(join(state,'snapshots/2020-01-02/REPORT.md')),true);
 const file=join(f.base,'state-file');writeFileSync(file,'keep');
 const result=f.run({XSNAPSHOT_STATE_DIR:file});assert.notEqual(result.status,0);assert.match(result.stderr,/directories, not files/);assert.equal(readFileSync(file,'utf8'),'keep');
});
