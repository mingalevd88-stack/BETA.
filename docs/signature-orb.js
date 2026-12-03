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
 // Material-specific surface relief in object space, not screen-space swirls.
 function relief(kind,x,y,z){
  const w=Math.sin(x*5+y*2+z*3),v=Math.sin(y*7-z*4+x*2);
  if(kind==='obsidian')return -.14*Math.pow(Math.max(0,w*v),2)+.025*Math.sin(x*19+y*13+z*11);
  if(kind==='mercury')return .065*Math.sin(x*5+y*3+z*4)*Math.cos(y*5-z*3);
  if(kind==='crystal')return .035*Math.abs(Math.sin(x*8+y*4+z*6));
  if(kind==='aurora')return .045*Math.sin(y*9+x*3+z*4);
  return 0;
 }
 function normal(kind,x,y,z){
  const e=.008,h=relief(kind,x,y,z);
  const g=[(relief(kind,x+e,y,z)-h)/e,(relief(kind,x,y+e,z)-h)/e,(relief(kind,x,y,z+e)-h)/e];
  const radial=g[0]*x+g[1]*y+g[2]*z;
  const n=[x-g[0]+radial*x,y-g[1]+radial*y,z-g[2]+radial*z],l=Math.hypot(...n)||1;
  return n.map(v=>v/l);
 }
 function reflect(nx,ny,nz){
  const rx=2*nz*nx,ry=2*nz*ny,rz=2*nz*nz-1;
  const softbox=Math.exp(-Math.pow((rx+.48)/.25,4)-Math.pow((ry+.52)/.65,4))*smooth(-.2,.35,rz);
  const strip=Math.exp(-Math.pow((rx-.65)/.09,2))*Math.exp(-Math.pow((ry+.1)/.8,4));
  const ceiling=smooth(.3,.85,-ry)*.38;
  const floor=smooth(.3,.95,ry)*.13;
  return clamp(.035+softbox*.94+strip*.85+ceiling+floor);
 }
 async function make(kind,src){
  const m=materials[kind]||materials.mercury,photo=kind==='custom'?await photoPixels(src).catch(()=>null):null;
  const cv=document.createElement('canvas');cv.width=cv.height=N;const ctx=cv.getContext('2d'),out=ctx.createImageData(N,N),d=out.data;
  const R=N*.447,center=N*.5;
  for(let y=0;y<N;y++){if(y%24===0)await new Promise(resolve=>setTimeout(resolve,0));for(let x=0;x<N;x++){
   const nx=(x+.5-center)/R,ny=(y+.5-center)/R,r2=nx*nx+ny*ny;if(r2>1.003)continue;
   const nz=Math.sqrt(Math.max(0,1-r2)),edge=clamp((1-Math.sqrt(r2))*R+.5),i=(y*N+x)*4;
   const [sx,sy,sz]=normal(kind,nx,ny,nz);const f=Math.pow(1-nz,2.4),light=clamp(-sx*.42-sy*.56+sz*.71),refl=reflect(sx,sy,sz);
   const highlight=Math.pow(Math.max(0,-sx*.38-sy*.52+sz*.765),36);
   const cloud=clamp(.5+.28*Math.sin(nx*8+ny*5+nz*7)+.19*Math.sin(nx*17-ny*11+nz*13));
   const rim=Math.exp(-Math.pow((nz-.13)/.13,2))*(.30+.7*clamp(-ny*.6+nx*.24+.42));
   let texture=null;
   if(photo){const u=clamp(.5+Math.atan2(nx,nz)/Math.PI),v=clamp(.5+Math.asin(clamp(ny,-1,1))/Math.PI);const p=(Math.round(v*1023)*1024+Math.round(u*1023))*4;texture=[photo[p],photo[p+1],photo[p+2]];}
   const dust=kind==='nebula'&&Math.sin(nx*917+ny*673)*Math.sin(nx*431-ny*129)>.982?45:0;
   for(let k=0;k<3;k++){
    let val;
    if(texture){val=texture[k]*(.32+.67*light)+m.light[k]*(.12*f+.09*refl+.32*highlight+.36*rim);}
    else {const t=clamp(refl*m.shine+highlight*.48);val=mix(m.deep[k],m.base[k],.22+.48*light);val=mix(val,m.light[k],t*.9);val+=m.light[k]*(rim*.26+f*.08)+dust;}
    if(kind==='nebula')val=val*.45+m.base[k]*cloud*(.5+.7*nz)+dust;
    if(kind==='crystal')val+=m.light[k]*.22*Math.pow(cloud,4)*nz;
    if(kind==='aurora')val+=m.light[k]*.35*Math.pow(Math.max(0,Math.sin(ny*10+nx*4+nz*3)),8)*nz;
    d[i+k]=Math.round(clamp(val,0,255));
   }
   d[i+3]=Math.round(edge*255);
  }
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
