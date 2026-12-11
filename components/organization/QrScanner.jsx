 'use client';
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
export default function QrScanner({onScan,onClose}) {
  const video=useRef(null), callback=useRef(onScan);
  const [error,setError]=useState('');
  callback.current=onScan;
  useEffect(()=> {
    let stopped=false, stream, frame;
    const canvas=document.createElement('canvas');const context=canvas.getContext('2d',{willReadFrequently:true});
    async function start() {
      try {
        if(!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires HTTPS or localhost. You can enter the invite code below instead.');
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
        if(stopped){stream.getTracks().forEach(t=>t.stop());return;}
        video.current.srcObject=stream;await video.current.play();
        const scan=()=> {
          if(stopped) return;
          const v=video.current;
          if(v?.readyState>=2) {
            canvas.width=Math.min(v.videoWidth,800);canvas.height=Math.round(v.videoHeight*canvas.width/v.videoWidth);
            context.drawImage(v,0,0,canvas.width,canvas.height);
            const data=context.getImageData(0,0,canvas.width,canvas.height);
            const code=jsQR(data.data,data.width,data.height,{inversionAttempts:'dontInvert'});
            if(code){stopped=true;stream.getTracks().forEach(t=>t.stop());callback.current(code.data);return;}
          }
          frame=setTimeout(scan,150);
        };scan();
      } catch(e){if(!stopped)setError(e.name==='NotAllowedError'?'Camera permission was denied. Allow camera access or enter the invite code instead.':e.message);}
    }
    start();return()=>{stopped=true;clearTimeout(frame);stream?.getTracks().forEach(t=>t.stop());};
  },[]);
  return <section aria-label="QR scanner"><video ref={video} muted playsInline style={{width:'100%',maxHeight:360,borderRadius:16,background:'#061829'}} aria-label="Camera preview"/>{error && <p role="alert">{error}</p>}<button type="button" onClick={onClose}>Close scanner</button></section>;
}
