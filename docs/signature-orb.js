/* A CPU ray-cast sphere, rendered once per material or photo and cached.
   Surface normals, spherical UVs, environment reflection and rim illumination.
   No dependency, animation loop, network requests or WebGL context. */
(() => {
 'use strict';
 const cache=new Map(),mounts=new WeakMap(),N=640;
 const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
 const mix=(a,b,t)=>a+(b-a)*t;
 const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
 const materials={
 mercury:{base:[145,151,159],light:[244,247,250],deep:[65,70,78],shine:1},
 obsidian:{base:[8,9,12],light:[145,151,160],deep:[1,2,3],shine:.55},
 crystal:{base:[66,128,172],light:[220,249,255],deep:[8,27,51],shine:.92},
 nebula:{base:[67,46,127],light:[220,184,255],deep:[8,12,39],shine:.76},
 aurora:{base:[122,81,35],light:[255,232,174],deep:[25,12,7],shine:.92},
 custom:{base:[70,85,101],light:[238,247,255],deep:[5,9,16],shine:.68}};
 async function photoPixels(src){
  if(!src)return null;
  const image=new Image();image.src=src;await image.decode();
  const cv=document.createElement('canvas');cv.width=1024;cv.height=1024;
  const g=cv.getContext('2d',{willReadFrequently:true});
  g.drawImage(image,0,0,1024,1024);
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
  const m=materials[kind==='signature'?'crystal':kind]||materials.mercury,photo=kind==='custom'?await photoPixels(src).catch(()=>null):null;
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
   if(photo){const u=clamp(.5+Math.atan2(nx,nz)/(2*Math.PI)),v=clamp(.5+Math.asin(clamp(ny,-1,1))/Math.PI);const p=(Math.round(v*1023)*1024+Math.round(u*1023))*4;texture=[photo[p],photo[p+1],photo[p+2]];}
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

 // GPU ray marching of distinct implicit 3D geometry. The CPU renderer is a fallback.
 const fragment = `
 precision highp float;
 uniform vec2 resolution;
 uniform float time;
 uniform int material;
 uniform sampler2D photo;
 uniform bool hasPhoto;
 mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
 float noise(vec3 p){return sin(p.x)*sin(p.y)*sin(p.z);}
 float torus(vec3 p,float r,float w,float h){
   vec2 q=vec2(length(p.xz)-r,p.y);
   return (length(q/vec2(w,h))-1.0)*min(w,h);
 }
 float smoothUnion(float a,float b,float k){
   float h=clamp(.5+.5*(b-a)/k,0.,1.);
   return mix(b,a,h)-k*h*(1.-h);
 }
 float mercuryField(vec3 p){
   float t=time*1.25;
   vec3 a=vec3(.39*sin(t),.34*cos(t*.83),.24*sin(t*.71));
   vec3 b=vec3(-.40*cos(t*.91),.36*sin(t*.77+1.8),.24*cos(t*.63));
   vec3 c=vec3(.33*sin(t*.68+2.5),-.40*cos(t*.92),.28*sin(t*.82+1.));
   vec3 d=vec3(.49*cos(t*.59+1.),.29*sin(t*.95),-.21*cos(t*.81));
   vec3 q=p+.045*sin(p.yzx*6.+vec3(t,-t*.8,t*.6));
   float u=length(q-a)-(.29+.045*sin(t*.81));
   float v=length(q-b)-(.26+.04*cos(t*.91));
   float w=length(q-c)-(.23+.035*sin(t*.72+2.));
   float z=length(q-d)-(.14+.025*cos(t*.87));
   return max(smoothUnion(smoothUnion(u,v,.16),smoothUnion(w,z,.12),.14),length(p)-.81);
 }
 vec2 stoneCells(vec3 p){
   vec3 cell=floor(p),f=fract(p);float first=10.,second=10.;
   for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
     vec3 o=vec3(float(x),float(y),float(z)),id=cell+o;
     vec3 h=fract(sin(vec3(dot(id,vec3(127.1,311.7,74.7)),dot(id,vec3(269.5,183.3,246.1)),dot(id,vec3(113.5,271.9,124.6))))*43758.5453);
     vec3 v=o+.15+.7*h-f;float d=dot(v,v);
     if(d<first){second=first;first=d;}else second=min(second,d);
   }
   return vec2(sqrt(first),sqrt(second)-sqrt(first));
 }
 float shell(vec3 p){
   float r=length(p);vec3 n=p/max(r,.001);
   if(material==0) return mercuryField(p);
   if(material==1){
     vec2 cells=stoneCells(n*2.7+.12*sin(n.zxy*9.));
     float crack=1.-smoothstep(.012,.085,cells.y);
     float facets=max(abs(dot(n,normalize(vec3(.8,.3,.5)))),max(abs(dot(n,normalize(vec3(-.2,.9,.4)))),abs(dot(n,normalize(vec3(.4,-.3,.85))))));
     float hollow=pow(clamp(1.-cells.x,0.,1.),2.5);
     return r-(.83-.095*facets-.035*crack-.23*hollow);
   }
   if(material==2){
     float fac=max(max(abs(n.x+n.y),abs(n.x-n.y)),max(abs(n.z+n.y),abs(n.z-n.y)))*.7071;
     return r-(.77-.10*fac);
   }
   if(material==4 || material==6){
     vec3 a=p,b=p,c=p;
     a.xy=rot(.85)*a.xy; b.xy=rot(-.95)*b.xy;b.yz=rot(.8)*b.yz;
     c.yz=rot(1.1)*c.yz;c.xy=rot(.2)*c.xy;
     float d=min(torus(a,.70,.105,.047),min(torus(b,.67,.085,.055),torus(c,.72,.095,.043)));
     if(material==6)d=min(d,length(p)-.42);
     return d;
   }
   return r-.77;
 }
 vec3 norm(vec3 p){vec2 e=vec2(.002,0.);return normalize(vec3(shell(p+e.xyy)-shell(p-e.xyy),shell(p+e.yxy)-shell(p-e.yxy),shell(p+e.yyx)-shell(p-e.yyx)));}
 vec3 env(vec3 d){
   // High-contrast studio environment: rectangular light cards, dark flags and floor.
   vec3 col=vec3(.006,.009,.014)+vec3(.06,.075,.09)*smoothstep(.05,.95,d.y);
   float box=(1.-smoothstep(.22,.26,abs(d.x+.42)))*(1.-smoothstep(.38,.43,abs(d.y-.38)))*smoothstep(-.32,-.24,d.z);
   float strip=(1.-smoothstep(.035,.065,abs(d.x-.69)))*(1.-smoothstep(.55,.65,abs(d.y+.03)));
   float roof=(1.-smoothstep(.065,.11,abs(d.y-.83)))*smoothstep(-.7,-.2,d.z);
   float floor=(1.-smoothstep(.045,.085,abs(d.y+.62)))*smoothstep(-.2,.35,d.z);
   return col+vec3(5.4,5.7,6.1)*box+vec3(3.9,4.2,4.6)*strip+vec3(2.4,2.6,2.9)*roof+vec3(.65,.7,.8)*floor;
 }
 vec3 clouds(vec3 p){
   float f=noise(p*5.)+.46*noise(p*10.4+vec3(2.,4.,1.))+.22*noise(p*22.2);
   float d=smoothstep(-.25,.72,f);
   float stars=pow(max(0.,noise(p*92.)),45.);
   return mix(vec3(.07,.025,.27),vec3(.25,.55,1.),smoothstep(-.5,.7,p.x+p.z))*d+vec3(3.)*stars;
 }
 void main(){
   vec2 uv=(gl_FragCoord.xy-.5*resolution)/resolution.y*2.15;
   vec3 ro=vec3(uv,2.6),rd=vec3(0.,0.,-1.);
   // Mercury deforms in object space; other materials retain turntable rotation.
   float spin=material==0?0.:time*.23;
   ro.xz=rot(spin)*ro.xz;rd.xz=rot(spin)*rd.xz;
   ro.yz=rot(.22)*ro.yz;rd.yz=rot(.22)*rd.yz;
   // All existing materials fit inside this conservative bounding sphere.
   float chord2=.96*.96-dot(uv,uv);
   if(chord2<=0.){gl_FragColor=vec4(0.);return;}
   float reach=sqrt(chord2),t=2.6-reach,limit=2.6+reach;vec3 p=ro;bool hit=false;
   if(material==3 || material==5){
     // Exact intersection for undeformed spheres; no iterative marching required.
     float sphereChord=.77*.77-dot(uv,uv);
     if(sphereChord>=0.){p=ro+rd*(2.6-sqrt(sphereChord));hit=true;}
   }else{
     for(int i=0;i<76;i++){p=ro+rd*t;float d=shell(p);if(d<.0025){hit=true;break;}t+=max(.002,d*.58);if(t>limit)break;}
   }
   if(!hit){gl_FragColor=vec4(0.);return;}
   vec3 n=(material==3 || material==5)?normalize(p):norm(p),v=-rd;
   float fr=pow(1.-clamp(dot(n,v),0.,1.),4.);
   vec3 reflected=env(reflect(rd,n));
   float diffuse=max(0.,dot(n,normalize(vec3(-.5,.7,.9))));
   vec3 col=reflected*vec3(.85,.96,1.08);
   if(material==0){
     // Silver liquid metal: broad neutral studio bounce, with dark reflected flags.
     vec3 direction=reflect(rd,n);
     float flag=smoothstep(.18,.42,abs(direction.y+.12+direction.x*.32));
     float bounce=.035+.75*flag+.18*smoothstep(-.4,.75,direction.y);
     col=vec3(bounce)+reflected*vec3(.98,1.,1.02)*1.3;
   }
   if(material==1){
     float ao=clamp(shell(p+n*.09)/.09,.12,1.);
     // Black dielectric with silver grazing reflection, not a diffuse grey plastic.
     vec2 cells=stoneCells(normalize(p)*2.7+.12*sin(normalize(p).zxy*9.));
     float seam=1.-smoothstep(.008,.045,cells.y);
     float heat=.12+.88*pow(.5+.5*sin(p.x*7.+p.y*9.+p.z*5.),4.);
     col=reflected*(.22+.68*fr)*(.24+.76*ao)+vec3(.001,.002,.004)*diffuse+vec3(.10,.12,.15)*seam*heat;
   }
   if(material==2 || material==3 || (material==6&&length(p)<.44)){
     float radius=material==6?.42:.77;
     vec3 ray=refract(rd,n,.72);
     float chord=max(0.,-2.*dot(p,ray));vec3 volume=vec3(0.);
     for(int j=0;j<20;j++){
       vec3 q=p+ray*(float(j)+.5)/20.*chord;
       if(material==3)volume+=clouds(q)*.065;
       else {
         float layer=pow(.5+.5*cos(length(q)*23.+noise(q*6.)*2.),12.);
         volume+=vec3(.12,.48,.73)*layer*.15;
       }
     }
     vec3 exitN=normalize(p+ray*chord);
     vec3 transmitted=env(refract(ray,-exitN,1.38));
     col=material==3?volume+reflected*(.10+.35*fr):volume+transmitted*vec3(.19,.42,.55)*(1.-fr)+reflected*(.12+.8*fr);
   }
   if(material==4)col=reflected*vec3(1.18,.72,.26)+vec3(.13,.055,.012)*diffuse;
   if(material==6&&length(p)>=.44)col=reflected*vec3(.88,.96,1.1);
   if(material==5&&hasPhoto){
     vec3 q=normalize(p);
     vec2 st=vec2(.5+atan(q.x,q.z)/6.283185,.5+asin(clamp(q.y,-1.,1.))/3.141593);
     col=texture2D(photo,st).rgb*(.35+.65*diffuse)+reflected*(.08+.45*fr);
   }
   col+=vec3(.018,.022,.035)*fr;
   col=pow(max(col/(1.+col),vec3(0.)),vec3(.55));
   gl_FragColor=vec4(col,1.);
 }
`;
 const kinds=['mercury','obsidian','crystal','nebula','aurora','custom','signature'];
 function mountGPU(host,kind,src){
   const canvas=document.createElement('canvas');
   canvas.className='sig-orb-canvas';canvas.setAttribute('aria-hidden','true');
   const gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false,preserveDrawingBuffer:false});
   if(!gl)return false;
   function shader(type,source){const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){const error=gl.getShaderInfoLog(sh);gl.deleteShader(sh);throw Error(error)}return sh}
   let program;
   try{
     const vs=shader(gl.VERTEX_SHADER,'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}'),fs=shader(gl.FRAGMENT_SHADER,fragment);
     program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
     gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
   }catch(error){gl.getExtension('WEBGL_lose_context')?.loseContext();return false}
   gl.useProgram(program);
   const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
   const loc=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
   const res=gl.getUniformLocation(program,'resolution'),tm=gl.getUniformLocation(program,'time'),hp=gl.getUniformLocation(program,'hasPhoto');
   gl.uniform1i(gl.getUniformLocation(program,'material'),Math.max(0,kinds.indexOf(kind)));gl.uniform1i(hp,0);
   const tex=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   gl.uniform1i(gl.getUniformLocation(program,'photo'),0);
   const limit=Math.min(640,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
   let dirty=true,frame=0,last=-100,elapsed=0,stopped=false,visible=true,quality=1,slow=0,fast=0;
   const reduced=matchMedia('(prefers-reduced-motion: reduce)');
   const active=()=>canvas.isConnected&&visible&&!document.hidden&&!host.closest('.id-swipe-outgoing');
   const schedule=()=>{if(!stopped&&!frame&&active()&&(dirty||!reduced.matches))frame=requestAnimationFrame(draw)};
   const wake=()=>{dirty=true;last=-100;if(!active()&&frame){cancelAnimationFrame(frame);frame=0}schedule()};
   const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;wake()}):null;
   const resize=typeof ResizeObserver==='function'?new ResizeObserver(wake):null;
   const lifecycle=new MutationObserver(()=>{if(!canvas.isConnected){cleanup();return}if(!active()&&frame){cancelAnimationFrame(frame);frame=0}else schedule()});
   const cleanup=()=>{if(stopped)return;stopped=true;cancelAnimationFrame(frame);frame=0;observer?.disconnect();resize?.disconnect();lifecycle.disconnect();document.removeEventListener('visibilitychange',wake);window.removeEventListener('resize',wake);reduced.removeEventListener?.('change',wake);gl.deleteTexture(tex);gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext();if(mounts.get(host)?.canvas===canvas)mounts.delete(host)};
   if(kind==='custom'&&src){const image=new Image();image.onload=()=>{if(stopped)return;gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);const limit=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));const scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));let source=image;if(scale<1){source=document.createElement('canvas');source.width=Math.max(1,Math.floor(image.naturalWidth*scale));source.height=Math.max(1,Math.floor(image.naturalHeight*scale));const ctx=source.getContext('2d');if(!ctx)return;ctx.drawImage(image,0,0,source.width,source.height)}gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);if(gl.getError()===gl.NO_ERROR){gl.uniform1i(hp,1);wake()}};image.src=src}
   host.replaceChildren(canvas);host.dataset.orbRenderer='webgl';
   mounts.set(host,{kind,src,canvas,cleanup});
   observer?.observe(host);resize?.observe(host);
   lifecycle.observe(document.documentElement,{childList:true,subtree:true});
   // Swipe state changes on ancestors can occur without a DOM insertion or intersection change.
   for(let node=host;node&&node!==document.documentElement;node=node.parentElement)lifecycle.observe(node,{attributes:true,attributeFilter:['class']});
   document.addEventListener('visibilitychange',wake);window.addEventListener('resize',wake);reduced.addEventListener?.('change',wake);
   function draw(now){
     frame=0;if(!canvas.isConnected){cleanup();return}if(!active())return;
     // Allow sub-millisecond rAF jitter around the 30 Hz target.
     if(dirty||(!reduced.matches&&now-last>=1000/30-1)){
       if(!dirty&&last>=0){const dt=now-last;if(dt>48){slow++;fast=0}else if(dt<39){fast++;slow=0}else{slow=0;fast=0}if(slow>=8){quality=Math.max(.55,quality*.85);slow=0}if(fast>=90){quality=Math.min(1,quality+.08);fast=0}}
       const size=Math.min(limit,Math.max(128,Math.round((host.clientWidth||220)*Math.min(devicePixelRatio||1,2.5)*quality/16)*16));
       if(canvas.width!==size||canvas.height!==size){canvas.width=canvas.height=size;}
       gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
       if(!reduced.matches&&last>=0)elapsed+=Math.min(.10,Math.max(0,(now-last)/1000));
       gl.uniform2f(res,gl.drawingBufferWidth,gl.drawingBufferHeight);gl.uniform1f(tm,elapsed);gl.drawArrays(gl.TRIANGLES,0,3);dirty=false;last=now;
     }
     schedule();
   }
   canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();if(!stopped&&canvas.isConnected&&mounts.get(host)?.canvas===canvas){cleanup();mount(host,kind,src,true)}},{once:true});
   schedule();return true;
 }

 function mount(host,kind,src,forceCPU=false){
  if(!host)return;
  src=kind==='custom'?(src||''):'';
  const previous=mounts.get(host);
  if(!forceCPU&&previous?.kind===kind&&previous.src===src&&previous.canvas.parentNode===host)return;
  previous?.cleanup();
  if(kind==='original'){if(previous?.canvas.parentNode===host)previous.canvas.remove();delete host.dataset.sigOrb;delete host.dataset.orbRenderer;return}
  const token=kind+'|'+src;
  host.dataset.sigOrb=token.slice(0,24);if(!forceCPU&&mountGPU(host,kind,src))return;host.dataset.orbRenderer='cpu-fallback';const canvas=document.createElement('canvas');canvas.className='sig-orb-canvas';canvas.width=canvas.height=N;canvas.setAttribute('aria-hidden','true');host.replaceChildren(canvas);
  mounts.set(host,{kind,src,canvas,cleanup:()=>{if(mounts.get(host)?.canvas===canvas)mounts.delete(host)}});
  if(!cache.has(token)){if(cache.size>7)cache.clear();cache.set(token,make(kind,src));}
  cache.get(token).then(img=>{if(canvas.isConnected)canvas.getContext('2d').drawImage(img,0,0)}).catch(()=>{host.style.background='var(--ux-sphere)'});
 }
 window.BetaSignatureOrb={mount};
})();
