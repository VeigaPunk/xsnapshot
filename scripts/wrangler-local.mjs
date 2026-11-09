/** Local tooling only. Uses Wrangler's documented log-path setting. */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localPort } from '../test-support/local-origin.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function localWranglerInvocation(mode, directory=root, environment=process.env) {
  const commands={
    dev:['pages','dev','--ip','127.0.0.1','--port',String(localPort(environment))],
    build:['pages','functions','build','--outdir',join(directory,'.wrangler','functions-build')],
  };
  if (!commands[mode]) throw new Error('Choose dev or build. This wrapper does not deploy.');
  return {
    command:process.execPath,
    args:[join(directory,'node_modules','wrangler','bin','wrangler.js'),...commands[mode]],
    options:{cwd:directory,stdio:'inherit',env:{...environment,WRANGLER_SEND_METRICS:'false',WRANGLER_LOG_PATH:environment.WRANGLER_LOG_PATH||join(directory,'.wrangler','logs')}},
  };
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const invocation=localWranglerInvocation(process.argv[2]||'dev');
  await mkdir(join(root,'.wrangler','logs'),{recursive:true});
  const child=spawn(invocation.command,invocation.args,invocation.options);
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
  child.once('error',error=>{console.error(`Local Wrangler could not start: ${error.message}`);process.exitCode=1;});
  child.once('exit',(code,signal)=>{process.exitCode=code??(signal?1:0);});
}
