// Local test runner only. Environment is confined to this child process.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','3000'],{windowsHide:true,stdio:'inherit',env:{...process.env,WRENQUE_API_BASE_URL:'http://127.0.0.1:4123',WRENQUE_ALLOW_LOCAL_HTTP:'true',WRENQUE_COOKIE_SECRET:randomBytes(32).toString('hex')}});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.kill());
server.on('exit',code=>process.exit(code ?? 0));
