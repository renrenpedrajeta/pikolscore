import { NextResponse } from 'next/server';
import { bridgeConfig, COOKIE_NAME, newDevice, openDevice, sealDevice, forwardWrenque, BridgeError } from '@/lib/wrenque/server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
async function handle(request, {params}) {
  let device; let config;
  try {
    const {operation}=await params;
    if ((request.method==='GET') !== (operation==='connection')) throw new BridgeError('Method not allowed.',405,'METHOD_NOT_ALLOWED');
    if (request.method==='POST' && request.headers.get('origin') !== (process.env.PIKOLSCORE_ORIGIN || new URL(request.url).origin)) throw new BridgeError('Request origin is not permitted.',403,'INVALID_ORIGIN');
    config=bridgeConfig();
    device=openDevice(request.cookies.get(COOKIE_NAME)?.value,config.key);
    if (!device) {
      if (operation!=='connection') throw new BridgeError('Refresh the connection page before continuing.',401,'DEVICE_SESSION_REQUIRED');
      device=newDevice();
    }
    const raw=request.method==='POST'?await request.text():'';
    if(raw.length>16384) throw new BridgeError('Request too large.',413,'INVALID_REQUEST');
    let body={};
    try {body=raw?JSON.parse(raw):{};} catch {throw new BridgeError('Invalid JSON.',400,'INVALID_REQUEST');}
    const data=await forwardWrenque(operation,body,device.token,config);
    const result=NextResponse.json({...data,deviceSessionExpiresAt:device.expiresAt},{headers:{'Cache-Control':'no-store'}});
    result.cookies.set(COOKIE_NAME,sealDevice(device,config.key),{httpOnly:true,secure:new URL(request.url).protocol==='https:',sameSite:'strict',path:'/api/wrenque',maxAge:Math.max(0,Math.floor((device.expiresAt-Date.now())/1000))});
    return result;
  } catch(error) {
    return NextResponse.json({error:{code:error.code || 'BRIDGE_ERROR',message:error instanceof BridgeError?error.message:'Unable to process the Wrenque request.'}},{status:error.status || 500,headers:{'Cache-Control':'no-store'}});
  }
}
export const GET=handle;
export const POST=handle;
