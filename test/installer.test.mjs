import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, symlinkSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const source = readFileSync(new URL('../public/install.sh', import.meta.url), 'utf8');
const official = 'https://github.com/VeigaPunk/xsnapshot-pc.git';
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const quote = s => `'${s.replaceAll("'", "'\\''")}'`;
const RELEASE_TAG = 'v1.1.0';
const RELEASE_COMMIT = 'f85db15333a0e67cf62cd823112e81765cc30349';
const tagLine = /^COLLECTOR_TAG="[^"\n]*"$/m;
const commitLine = /^COLLECTOR_COMMIT="[^"\n]*"$/m;
// Replace the shipped release constants in an in-memory copy only. Throws if the
// script layout changes, so a failed patch can never silently run the real pin.
function pinned(tag, commit, script = source) {
  assert.match(script, tagLine); assert.match(script, commitLine);
  return script.replace(tagLine, `COLLECTOR_TAG="${tag}"`).replace(commitLine, `COLLECTOR_COMMIT="${commit}"`);
}

// Every execution is isolated. The only collector is this inert synthetic script;
// git network protocols are disabled and clone is redirected to the local fixture.
function fixture(t, { annotated = false } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'xsnapshot-installer-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, 'collector');
  const bin = join(base, 'tools');
  mkdirSync(join(repo, 'bin'), { recursive: true });
  mkdirSync(join(repo, 'lib'));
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
  writeFileSync(join(repo, 'bin/xsnapshot'), '#!/usr/bin/env bash\nexec python3 "$(dirname "$0")/../lib/xsnapshot.py" "$@"\n');
  writeFileSync(join(repo, 'lib/xsnapshot.py'), `# Inert fixture. No machine inventory or network access.
import json
import os
from pathlib import Path
import sys
if not sys.flags.isolated or not sys.flags.no_site:
    raise SystemExit("Collector was not isolated")
assert sys.argv[1] == "--root"
state = Path(sys.argv[2])
with open(os.environ["TEST_LOG"], "a") as log:
    log.write(" ".join(sys.argv[3:]) + "\\n")
snapshot = state / "snapshots" / "2020-01-02"
(snapshot / "data").mkdir(parents=True, exist_ok=True)
(snapshot / "data/snapshot.json").write_text(json.dumps({}))
(snapshot / "REPORT.md").write_text("Synthetic report")
(snapshot / "ARTIFACTS.sha256").write_text("Synthetic seal")
`);

  git('init'); git('add', '.'); git('commit', '-m', 'Synthetic collector');
  git('remote', 'add', 'origin', official);
  git('tag', ...(annotated ? ['-a', '-m', 'Synthetic release'] : []), 'v-test');
  const commit = git('rev-parse', 'HEAD');
  writeFileSync(join(bin, 'date'), '#!/bin/sh\nprintf "2020-01-02\\n"\n', { mode: 0o755 });
  writeFileSync(join(bin, 'git'), `#!/usr/bin/env bash
set -eu
command=""
for arg in "$@"; do
  if [[ "$arg" == clone || "$arg" == status ]]; then command="$arg"; fi
done
if [[ "$command" == clone ]]; then
  dest="\${@: -1}"
  GIT_ALLOW_PROTOCOL=file ${quote(realGit)} -c core.hooksPath=/dev/null -c init.templateDir= clone --quiet -- "$TEST_SOURCE" "$dest"
  ${quote(realGit)} -C "$dest" remote set-url origin ${quote(official)}
else
  if [[ "\${TEST_FAIL_STATUS:-}" == 1 && "$command" == status ]]; then exit 73; fi
  exec ${quote(realGit)} "$@"
fi
`, { mode: 0o755 });
  const run = (extra = {}, script = pinned('v-test', commit)) =>
    spawnSync('bash', [], { input: script, env: { ...env, ...extra }, cwd: base, encoding: 'utf8', timeout: 5000 });
  const log = () => existsSync(env.TEST_LOG) ? readFileSync(env.TEST_LOG, 'utf8') : '';
  return { repo, base, git, run, log, env };
}

function refused(f, result, message) {
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, message);
  assert.equal(f.log(), '');
}

test('shipped installer pins collector v1.1.0 to its exact commit, once, as constants', () => {
  assert.equal(source.match(new RegExp(tagLine, 'gm')).length, 1);
  assert.equal(source.match(new RegExp(commitLine, 'gm')).length, 1);
  assert.match(source, /^COLLECTOR_TAG="v1\.1\.0"$/m);
  assert.match(source, /^COLLECTOR_COMMIT="f85db15333a0e67cf62cd823112e81765cc30349"$/m);
  assert.match(RELEASE_COMMIT, /^[0-9a-f]{40}$/);
  assert.match(source, new RegExp(`^REPO_URL="${official.replaceAll('.', '\\.')}"$`, 'm'));
  // The pin is never read from the environment (no ${VAR:-default} or := forms).
  assert.doesNotMatch(source, /\$\{COLLECTOR_(TAG|COMMIT)[:=?+-]/);
  assert.doesNotMatch(source, /\$\{REPO_URL[:=?+-]/);
});
test('environment variables cannot override the shipped pin', t => {
  // Existing synthetic checkout: the shipped script never clones, so nothing reaches the network.
  const f = fixture(t), commit = f.git('rev-parse', 'HEAD');
  const result = f.run({ COLLECTOR_TAG: 'v-test', COLLECTOR_COMMIT: commit, REPO_URL: f.repo }, source);
  refused(f, result, /does not match the pinned commit/);
  assert.notEqual(commit, RELEASE_COMMIT);
});
for (const [tag, commit, label] of [['', RELEASE_COMMIT, 'empty tag'], [RELEASE_TAG, '', 'empty commit'], [RELEASE_TAG, 'A'.repeat(40), 'uppercase commit'], [RELEASE_TAG, 'a'.repeat(39), 'short commit'], [RELEASE_TAG, 'main', 'branch-like commit']]) test(`fail-closed guard refuses a ${label} pin`, t => {
  const f = fixture(t), destination = join(f.base, 'not-cloned');
  refused(f, f.run({ XSNAPSHOT_DIR: destination }, pinned(tag, commit)), /verified tagged collector release/);
  assert.equal(existsSync(destination), false);
});
test('final messages name the complete dated folder, the optional repository command and the upload distinction', t => {
  const f = fixture(t), folder = join(f.env.XSNAPSHOT_STATE_DIR, 'snapshots', '2020-01-02');
  const first = f.run();
  assert.equal(first.status, 0, first.stderr);
  assert.ok(first.stdout.includes(`Local snapshot folder: ${folder}`), first.stdout);
  assert.ok(first.stdout.includes(`complete folder (not just data/snapshot.json):\n  ${folder}\n`), first.stdout);
  assert.match(first.stdout, /Nothing was uploaded\./);
  assert.match(first.stdout, /Optional: keep this folder in a private GitHub repository you own \(uploads the folder\)/);
  assert.ok(first.stdout.includes(`${join(f.repo, 'bin/xsnapshot-repo')} --root ${f.env.XSNAPSHOT_STATE_DIR} init`), first.stdout);
  assert.doesNotMatch(source, /(?:exec|spawn|system|popen|subprocess|os\.system)[^\n]*xsnapshot-repo/);
  const repeat = f.run();
  assert.ok(repeat.stdout.includes(`choose this complete folder: ${folder}`), repeat.stdout);
  assert.match(repeat.stdout, /nothing was uploaded/);
  assert.doesNotMatch(first.stdout + repeat.stdout, /drop (only )?(the )?data\/snapshot\.json/i);
});
for (const annotated of [false, true]) test(`verified ${annotated ? 'annotated' : 'lightweight'} tag: collect, rerun, explicit force`, t => {
  const f = fixture(t, { annotated });
  const first = f.run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /choose this complete folder/);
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
  const script = pinned('v-test', f.git('rev-parse', 'v-test'));
  refused(f, f.run({}, script), /pinned commit/);
});
test('branch with the configured name is not a release tag', t => {
  const f = fixture(t); f.git('tag', '-d', 'v-test'); f.git('branch', 'v-test');
  refused(f, f.run(), /release tag/);
});
test('tag moved away from HEAD fails closed', t => {
  const f = fixture(t); f.git('commit', '--allow-empty', '-m', 'Another commit');
  const script = pinned('v-test', f.git('rev-parse', 'HEAD'));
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
  const script = pinned('v-test', 'a'.repeat(40));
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


for (const flag of ['--assume-unchanged','--skip-worktree']) for (const path of ['bin/xsnapshot','lib/xsnapshot.py']) test(`hidden ${flag} change to ${path} cannot pass source verification`,t=>{
 const f=fixture(t);f.git('update-index',flag,path);writeFileSync(join(f.repo,path),readFileSync(join(f.repo,path),'utf8')+'\n# Hidden modification\n');
 assert.equal(f.git('status','--porcelain','--untracked-files=all'),'');
 refused(f,f.run(),/source bytes differ from the pinned commit/);
});
test('ignored Python shadow modules cannot execute through the collector import path',t=>{
 const f=fixture(t),marker=join(f.base,'shadow-ran');
 writeFileSync(join(f.repo,'.git/info/exclude'),'lib/json.py\nlib/sitecustomize.py\n');
 const shadow=`import os\nfrom pathlib import Path\nPath(os.environ['TEST_SHADOW_MARKER']).write_text('unexpected execution')\nraise RuntimeError('shadow loaded')\n`;
 for(const file of ['json.py','sitecustomize.py'])writeFileSync(join(f.repo,'lib',file),shadow);
 assert.equal(f.git('status','--porcelain','--untracked-files=all'),'');
 const result=f.run({TEST_SHADOW_MARKER:marker});assert.equal(result.status,0,result.stderr);assert.equal(f.log(),'collect\n');assert.equal(existsSync(marker),false);
});
test('Python path/home overrides do not affect verification or collector startup',t=>{
 const f=fixture(t),extra=join(f.base,'python-shadow'),marker=join(f.base,'python-env-ran');mkdirSync(extra);
 writeFileSync(join(extra,'sitecustomize.py'),`from pathlib import Path\nPath(${JSON.stringify(marker)}).write_text('unexpected startup')\n`);
 const result=f.run({PYTHONPATH:extra,PYTHONHOME:join(f.base,'not-a-python-home')});assert.equal(result.status,0,result.stderr);assert.equal(f.log(),'collect\n');assert.equal(existsSync(marker),false);
});
test('repository fsmonitor commands are not run during source verification',t=>{
 const f=fixture(t),hook=join(f.base,'fsmonitor'),marker=join(f.base,'fsmonitor-ran');
 writeFileSync(hook,`#!/bin/sh\nprintf unexpected > ${quote(marker)}\nexit 1\n`,{mode:0o755});f.git('config','core.fsmonitor',hook);
 const result=f.run();assert.equal(result.status,0,result.stderr);assert.equal(f.log(),'collect\n');assert.equal(existsSync(marker),false);
});
test('Git replacement objects cannot substitute another collector for the pinned source',t=>{
 const f=fixture(t),original=f.git('rev-parse','HEAD');writeFileSync(join(f.repo,'lib/xsnapshot.py'),"raise SystemExit('replacement source ran')\n");f.git('add','.');f.git('commit','-m','Synthetic replacement');const replacement=f.git('rev-parse','HEAD');f.git('checkout',original);f.git('replace',original,replacement);
 const result=f.run();assert.equal(result.status,0,result.stderr);assert.equal(f.log(),'collect\n');
});
test('caller Git routing/config overrides cannot select another object database',t=>{
 const f=fixture(t),result=f.run({GIT_DIR:join(f.base,'wrong-git'),GIT_WORK_TREE:join(f.base,'wrong-tree'),GIT_CONFIG_PARAMETERS:'invalid config syntax',GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.bare',GIT_CONFIG_VALUE_0:'true'});
 assert.equal(result.status,0,result.stderr);assert.equal(f.log(),'collect\n');
});
for (const directory of [false,true]) test(`hidden source ${directory?'directory':'file'} symlink is refused`,t=>{
 const f=fixture(t);f.git('update-index','--skip-worktree','lib/xsnapshot.py');
 const original=join(f.repo,directory?'lib':'lib/xsnapshot.py'),outside=join(f.base,'outside-source');renameSync(original,outside);symlinkSync(outside,original);
 if(directory)writeFileSync(join(f.repo,'.git/info/exclude'),'lib\n');
 assert.equal(f.git('status','--porcelain','--untracked-files=all'),'');refused(f,f.run(),/symlink collector source/);
});
test('a hidden FIFO source fails without waiting for a writer',t=>{
 const f=fixture(t),path=join(f.repo,'lib/xsnapshot.py');f.git('update-index','--skip-worktree','lib/xsnapshot.py');rmSync(path);execFileSync('mkfifo',[path]);
 const result=f.run();assert.equal(result.error,undefined);refused(f,result,/source bytes differ/);
});
test('unsupported isolated Python stops before cloning or source execution',t=>{
 const f=fixture(t),destination=join(f.base,'not-cloned');writeFileSync(join(f.base,'tools/python3'),'#!/bin/sh\nexit 1\n',{mode:0o755});
 refused(f,f.run({XSNAPSHOT_DIR:destination}),/Python 3.10 or newer/);assert.equal(existsSync(destination),false);
});
