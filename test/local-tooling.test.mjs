import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { localWranglerInvocation } from '../scripts/wrangler-local.mjs';

test('local tooling places logs in its writable project workspace',()=>{
 const result=localWranglerInvocation('dev','/tmp/project',{});
 assert.equal(result.options.env.WRANGLER_LOG_PATH,join('/tmp/project','.wrangler','logs'));
 assert.equal(result.options.env.WRANGLER_SEND_METRICS,'false');
 assert.deepEqual(result.args.slice(1),['pages','dev','--ip','127.0.0.1','--port','8788']);
 assert.equal(result.options.cwd,'/tmp/project');
});
test('explicit log preference and existing config environment are preserved',()=>{
 const result=localWranglerInvocation('dev','/tmp/project',{WRANGLER_LOG_PATH:'/tmp/selected',XDG_CONFIG_HOME:'/home/example/config'});
 assert.equal(result.options.env.WRANGLER_LOG_PATH,'/tmp/selected');
 assert.equal(result.options.env.XDG_CONFIG_HOME,'/home/example/config');
});
test('build compiles locally without publishing or expanding runtime permissions',()=>{
 const result=localWranglerInvocation('build','/tmp/project',{});
 assert.deepEqual(result.args.slice(1),['pages','functions','build','--outdir',join('/tmp/project','.wrangler','functions-build')]);
 assert.throws(()=>localWranglerInvocation('deploy'),/does not deploy/);
});
