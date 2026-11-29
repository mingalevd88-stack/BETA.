/* A CPU ray-cast sphere, rendered once per material or photo and cached.
   Surface normals, spherical UVs, environment reflection and rim illumination.
   No dependency, animation loop, network requests or WebGL context. */
(() => {
 'use strict';
 const cache=new Map(),N=640;
 const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
 const mix=(a,b,t)=>a+(b-a)*t;
 const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
 const materials={
 mercury:{base:[48,65,84],light:[228,241,255],deep:[5,9,16],shine:1},
 obsidian:{base:[28,28,44],light:[175,166,224],deep:[3,4,9],shine:.8},
 crystal:{base:[66,128,172],light:[220,249,255],deep:[8,27,51],shine:.92},
 nebula:{base:[67,46,127],light:[220,184,255],deep:[8,12,39],shine:.76},
 aurora:{base:[122,81,35],light:[255,232,174],deep:[25,12,7],shine:.92},
 custom:{base:[70,85,101],light:[238,247,255],deep:[5,9,16],shine:.68}};
 async function photoPixels(src){
  if(!src)return null;
  const image=new Image();image.src=src;await image.decode();
  const cv=document.createElement('canvas');cv.width=1024;cv.height=1024;
  const g=cv.getContext('2d',{willReadFrequently:true});const s=Math.min(image.width,image.height);
  g.drawImage(image,(image.width-s)/2,(image.height-s)/2,s,s,0,0,1024,1024);
  return g.getImageData(0,0,1024,1024).data;
 }
 function reflect(nx,ny,nz){
  const rx=2*nz*nx,ry=2*nz*ny,rz=2*nz*nz-1;
  const phi=Math.atan2(ry,rx),theta=Math.atan2(rz,Math.hypot(rx,ry));
  const flow=theta+Math.sin(phi*2.0+theta*2.7)*.53+Math.sin(phi*3.0-theta*2)*.13;
  const band1=Math.exp(-Math.pow((flow+.34)/.16,2)),band2=Math.exp(-Math.pow((flow-.57)/.095,2));
  const band3=Math.exp(-Math.pow((flow+.88)/.055,2));
  const soft=.5+.5*Math.sin(flow*5.7+phi*.75);
  const studio=Math.pow(Math.max(0,-rx*.52-ry*.68+rz*.48),22);
  return clamp(.07+.22*soft+.65*band1+.9*band2+.52*band3+.75*studio);
 }
 async function make(kind,src){
  const m=materials[kind]||materials.mercury,photo=kind==='custom'?await photoPixels(src).catch(()=>null):null;
  const cv=document.createElement('canvas');cv.width=cv.height=N;const ctx=cv.getContext('2d'),out=ctx.createImageData(N,N),d=out.data;
  const R=N*.447,center=N*.5;
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
   const nx=(x+.5-center)/R,ny=(y+.5-center)/R,r2=nx*nx+ny*ny;if(r2>1.003)continue;
   const nz=Math.sqrt(Math.max(0,1-r2)),edge=clamp((1-Math.sqrt(r2))*R+.5),i=(y*N+x)*4;
   const f=Math.pow(1-nz,2.4),light=clamp(-nx*.42-ny*.56+nz*.71),refl=reflect(nx,ny,nz);
   const highlight=Math.pow(Math.max(0,-nx*.38-ny*.52+nz*.765),36);
   const rim=Math.exp(-Math.pow((nz-.13)/.13,2))*(.30+.7*clamp(-ny*.6+nx*.24+.42));
   let texture=null;
   if(photo){const u=clamp(.5+Math.atan2(nx,nz)/Math.PI),v=clamp(.5+Math.asin(clamp(ny,-1,1))/Math.PI);const p=(Math.round(v*1023)*1024+Math.round(u*1023))*4;texture=[photo[p],photo[p+1],photo[p+2]];}
   const dust=kind==='nebula'&&Math.sin(nx*917+ny*673)*Math.sin(nx*431-ny*129)>.982?45:0;
   for(let k=0;k<3;k++){
    let val;
    if(texture){val=texture[k]*(.32+.67*light)+m.light[k]*(.12*f+.09*refl+.32*highlight+.36*rim);}
    else {const t=clamp(refl*m.shine+highlight*.48);val=mix(m.deep[k],m.base[k],.22+.48*light);val=mix(val,m.light[k],t*.9);val+=m.light[k]*(rim*.26+f*.08)+dust;}
    d[i+k]=Math.round(clamp(val,0,255));
   }
   d[i+3]=Math.round(edge*255);
  }
  ctx.putImageData(out,0,0);return cv;
 }
 function mount(host,kind,src){
  if(!host||kind==='original')return;
  const token=kind+'|'+(kind==='custom'?src:'');
  if(host.dataset.sigOrb===token.slice(0,24)&&host.querySelector('canvas')&&kind!=='custom')return;
  host.dataset.sigOrb=token.slice(0,24);const canvas=document.createElement('canvas');canvas.className='sig-orb-canvas';canvas.width=canvas.height=N;canvas.setAttribute('aria-hidden','true');host.replaceChildren(canvas);
  if(!cache.has(token)){if(cache.size>7)cache.clear();cache.set(token,make(kind,src));}
  cache.get(token).then(img=>{if(canvas.isConnected)canvas.getContext('2d').drawImage(img,0,0)}).catch(()=>{host.style.background='var(--ux-sphere)'});
 }
 window.BetaSignatureOrb={mount};
})();
