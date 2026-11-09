import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { localWranglerInvocation } from '../scripts/wrangler-local.mjs';
import { localOrigin, localPort } from '../test-support/local-origin.mjs';

test('local tooling places logs in its writable project workspace',()=>{
 const result=localWranglerInvocation('dev','/tmp/project',{});
 assert.equal(result.options.env.WRANGLER_LOG_PATH,join('/tmp/project','.wrangler','logs'));
 assert.equal(result.options.env.WRANGLER_SEND_METRICS,'false');
 assert.deepEqual(result.args.slice(1),['pages','dev','--ip','127.0.0.1','--port','8788']);
 assert.equal(result.options.cwd,'/tmp/project');
 assert.equal(localPort({}),8788);
 assert.equal(localOrigin({}),'http://127.0.0.1:8788');
});
test('explicit log preference and existing config environment are preserved',()=>{
 const result=localWranglerInvocation('dev','/tmp/project',{WRANGLER_LOG_PATH:'/tmp/selected',XDG_CONFIG_HOME:'/home/example/config'});
 assert.equal(result.options.env.WRANGLER_LOG_PATH,'/tmp/selected');
 assert.equal(result.options.env.XDG_CONFIG_HOME,'/home/example/config');
});
test('XSNAPSHOT_PORT overrides the local wrangler port and origin',()=>{
 const environment={XSNAPSHOT_PORT:'8811'};
 const result=localWranglerInvocation('dev','/tmp/project',environment);
 assert.deepEqual(result.args.slice(1),['pages','dev','--ip','127.0.0.1','--port','8811']);
 assert.equal(localPort(environment),8811);
 assert.equal(localOrigin(environment),'http://127.0.0.1:8811');
});
test('XSNAPSHOT_PORT rejects non-integers and ports outside the unprivileged range',()=>{
 for(const XSNAPSHOT_PORT of ['', 'not-a-port', '8811.5', ' 8811 ', '1023', '65536']) {
  const environment={XSNAPSHOT_PORT};
  assert.throws(()=>localWranglerInvocation('dev','/tmp/project',environment),/XSNAPSHOT_PORT/);
  assert.throws(()=>localPort(environment),/XSNAPSHOT_PORT/);
 }
});
test('build compiles locally without publishing or expanding runtime permissions',()=>{
 const result=localWranglerInvocation('build','/tmp/project',{});
 assert.deepEqual(result.args.slice(1),['pages','functions','build','--outdir',join('/tmp/project','.wrangler','functions-build')]);
 assert.throws(()=>localWranglerInvocation('deploy'),/does not deploy/);
});
