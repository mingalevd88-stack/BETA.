/* BETA home and studio materials. GPU surfaces with a software fallback. */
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
 function* make(kind,photo){
  const m=materials[kind]||materials.mercury;
  const cv=document.createElement('canvas');cv.width=cv.height=N;const ctx=cv.getContext('2d'),out=ctx.createImageData(N,N),d=out.data;
  const R=N*.447,center=N*.5;
  let start=performance.now();
  for(let y=0;y<N;y++){
   if(y%8===0&&performance.now()-start>5){yield;start=performance.now()}
   for(let x=0;x<N;x++){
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

 // A shared triangle surface for the animated materials. The CPU path uses
 // the same positions and depth test, so holes aren't painted-on shadows.
 const meshKinds=new Set(['mercury','obsidian','obsidian2']);
 const tau=2*Math.PI;
 const {sin,cos,sqrt,abs,max,min}=Math;
 function surface(rows,cols){
  const grid=new Float32Array((rows+1)*cols*7);
  const triangles=new Float32Array(rows*cols*6*7);
  function point(i,x,y,z,ember=0){
   i*=7;grid[i]=x;grid[i+1]=y;grid[i+2]=z;grid[i+6]=ember;
  }
  function finish(){
   let dst=0;
   function vertex(i){
    for(let k=0;k<7;k++)triangles[dst++]=grid[i+k];
   }
   for(let j=0;j<=rows;j++)for(let i=0;i<cols;i++){
    const p=(j*cols+i)*7,l=p+(i===0?cols-1:-1)*7,r=p+(i===cols-1?1-cols:1)*7;
    const u=j?p-cols*7:p,d=j===rows?p:p+cols*7;
    const x=grid[r]-grid[l],y=grid[r+1]-grid[l+1],z=grid[r+2]-grid[l+2];
    const a=grid[d]-grid[u],b=grid[d+1]-grid[u+1],c=grid[d+2]-grid[u+2];
    const nx=y*c-z*b,ny=z*a-x*c,nz=x*b-y*a,s=1/(sqrt(nx*nx+ny*ny+nz*nz)||1);
    grid[p+3]=nx*s;grid[p+4]=ny*s;grid[p+5]=nz*s;
   }
   for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const p=(j*cols+i)*7,r=p+(i===cols-1?1-cols:1)*7,d=cols*7;
    vertex(p);vertex(r);vertex(r+d);vertex(r+d);vertex(p+d);vertex(p);
   }
   return triangles;
  }
  return {point,finish,triangles};
 }

 // Chisel overlapping, asymmetrical scoops into the sphere once. Each cut
 // has its own direction, aspect, tilt and depth. Only a few lower edges catch warm light.
 function glassMesh(fine){
  const rows=76,cols=128,mesh=surface(rows,cols);
  let seed=147;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const count=fine?126:52,cuts=[];
  for(let i=0;i<count;i++){
   const h=2*(i+.5)/count-1,a=i*2.39996+rand()*.42,k=sqrt(1-h*h);
   const radius=(fine?.16:.26)*(.63+rand()*.91),angle=rand()*tau;
   cuts.push({x:sin(a)*k,y:h,z:cos(a)*k,ux:cos(a),uz:-sin(a),
    vx:-h*sin(a),vy:k,vz:-h*cos(a),ca:cos(angle),sa:sin(angle),
    inv:1/radius,aspect:.55+rand()*.55,depth:radius*(.21+rand()*.42),
    tilt:rand()-.5,heat:h<-.12&&rand()<.38?1:0});
  }
  for(let j=0;j<=rows;j++){
   const lat=(j/rows-.5)*(Math.PI-.0002);
   for(let i=0;i<cols;i++){
    const lon=tau*i/cols,x=cos(lat)*sin(lon),y=sin(lat),z=cos(lat)*cos(lon);
    const warp=.025*sin(x*12+y*9+z*4)+.011*sin(23*z-16*x+19*y);
    let dent=0,ember=0;
    for(const c of cuts){
     if(x*c.x+y*c.y+z*c.z<.87)continue;
     const a=x*c.ux+z*c.uz,b=x*c.vx+y*c.vy+z*c.vz;
     const u=(a*c.ca-b*c.sa+warp)*c.inv;
     const v=(a*c.sa+b*c.ca-warp*.4)*c.inv/c.aspect;
     const d=1-u*u-v*v*(1+c.tilt*u);
     if(d<=0)continue;
     const scoop=c.depth*d*(.93+c.tilt*u+.14*v);
     if(scoop>dent){
      dent=scoop;
      ember=c.heat*max(0,1-abs(d-.22)*5)*smooth(.12,.68,-v)*smooth(.65,.12,abs(u));
     }
    }
    const r=.77-dent+.009*sin(7*x-4*y)*cos(8*z+3*y);
    mesh.point(j*cols+i,x*r,y*r,z*r,ember);
   }
  }
  return mesh.finish();
 }

 // Open ribbons trace different arcs through the volume. The section twists,
 // swells and tapers to a rounded end. Small free drops follow separate paths.
 function liquidMesh(){
  const rows=44,cols=22,ribbon=surface(rows,cols),drop=surface(12,16);
  const ribbons=[
   [.535, .22, 3.08, .14, .16],
   [.52, 3.58, 2.61,-.14, .175],
   [.26, 2.18, 3.57, .22, .16],
   [.38,-1.15, 2.25,-.27, .11]
  ];
  const drops=[[.65,.18,.09],[.62,3.32,.08],[.68,5.13,.052],[.67,1.34,.071],[.49,4.52,.092],[.11,.33,.137],[.58,2.38,.054]];
  const data=new Float32Array(ribbons.length*ribbon.triangles.length+drops.length*drop.triangles.length);
  return t=>{
   let offset=0;
   for(let n=0;n<ribbons.length;n++){
    const [base,start,span,depth,w]=ribbons[n],phase=t*(.65+n*.1)+n*1.72;
    for(let j=0;j<=rows;j++){
     const v=j/rows,s=.5-.5*cos(v*Math.PI),a=start+span*s+.34*sin(phase)+.16*t*(n%2?1:-1);
     const r=base+.067*sin(phase+6*s)+.038*cos(11*s-phase*.7);
     const z=depth+.14*sin(phase*.84+4*s);
     const end=sqrt(1-.99999*(2*s-1)**10);
     const width=w*end*(.84+.26*cos(s*10+phase)+.10*sin(5*s-phase));
     const twist=phase*.66+3*s;
     for(let i=0;i<cols;i++){
      const u=tau*i/cols,dx=width*cos(u),dy=width*.62*sin(u);
      const radial=r+dx*cos(twist)-dy*sin(twist),pz=z+dx*sin(twist)+dy*cos(twist);
      const scale=min(1,.803/sqrt(radial*radial+pz*pz));
      ribbon.point(j*cols+i,scale*radial*cos(a),scale*radial*sin(a),scale*pz);
     }
    }
    data.set(ribbon.finish(),offset);offset+=ribbon.triangles.length;
   }
   for(let n=0;n<drops.length;n++){
    const [radius,phase,size]=drops[n],a=phase+.29*sin(t*.71+n)+t*(n%2?.24:-.2);
    const r=radius+.045*cos(t+n),cx=r*cos(a),cy=r*sin(a),cz=.19*sin(.85*t+n);
    for(let j=0;j<=12;j++){
     const lat=(j/12-.5)*(Math.PI-.0002);
     for(let i=0;i<16;i++){
      const u=tau*i/16;
      drop.point(j*16+i,cx+size*cos(lat)*sin(u),cy+size*sin(lat)*(1+.18*sin(a+t)),cz+size*cos(lat)*cos(u));
     }
    }
    data.set(drop.finish(),offset);offset+=drop.triangles.length;
   }
   return data;
  };
 }

 const meshVertex=`
  attribute vec3 pos,normal;
  attribute float heat;
  uniform float angle;
  varying vec3 N;
  varying float warmth;
  void main(){
   float c=cos(angle),s=sin(angle);
   mat3 rotation=mat3(c,0.,s, 0.,1.,0., -s,0.,c);
   vec3 p=rotation*pos;
   gl_Position=vec4(p.xy/1.075,-p.z,1.);
   N=rotation*normal;warmth=heat;
  }`;
 const meshFragment=`
  precision highp float;
  varying vec3 N;
  varying float warmth;
  uniform bool liquid;
  float card(float x,float edge,float blur){return 1.-smoothstep(edge,edge+blur,abs(x));}
  void main(){
   vec3 n=normalize(N);
   vec3 d=reflect(vec3(0.,0.,-1.),n);
   float rim=pow(1.-abs(n.z),3.);
   float sky=smoothstep(-.1,.85,d.y);
   // Broaden the reflected lights on the glass without blurring the cuts.
   float spread=liquid?0.:.115;
   float a=card(d.x+.48+.23*d.y,.15-.4*spread,.045+spread)*card(d.y-.36,.4-.4*spread,.06+spread)*smoothstep(-.3,.1,d.z);
   float b=card(d.x-.69,.032-.18*spread,.035+.65*spread)*card(d.y-.17,.48,.12+spread);
   float c=card(d.y-.81+.14*d.x,.04-.2*spread,.05+.65*spread)*smoothstep(-.8,.2,d.z);
   float floorLight=card(d.y+.67-.15*d.x,.06-.25*spread,.12+spread)*smoothstep(-.75,.4,d.z);
   float light=1.1*a+.84*b+.65*c+.32*floorLight;
   vec3 color;
   if(liquid){
    float horizon=d.y+.31*d.x+.08*d.z;
    float bounce=.035+.56*smoothstep(.045,.5,abs(horizon))+.20*sky;
    bounce+=.22*card(horizon-.31,.018,.1)+.09*card(d.y+.25*d.x+.41,.02,.08);
    bounce-=.37*card(d.x+.18*d.y-.25,.07,.17)*smoothstep(.0,.45,d.z);
    color=vec3(.94,.97,1.)*max(.035,bounce)+light+.27*rim;
   }else{
    float diffuse=max(0.,dot(n,vec3(-.4,.7,.59)));
    float gloss=(.26+.44*rim)*light+.064*sky+.085*rim+.022*diffuse;
    color=vec3(.012,.017,.024)+vec3(.84,.92,1.)*gloss+vec3(.95,.39,.11)*warmth;
   }
   gl_FragColor=vec4(color,1.);
  }`;

 function prepareMesh(gl,program,kind){
  const liquid=kind==='mercury',flow=liquid?liquidMesh():null;
  const stone=liquid?null:glassMesh(kind==='obsidian2');
  const count=stone?.length/7;
  if(stone)gl.bufferData(gl.ARRAY_BUFFER,stone,gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  if(stone)gl.enable(gl.CULL_FACE);
  for(const [name,count,offset] of [['pos',3,0],['normal',3,12],['heat',1,24]]){
   const loc=gl.getAttribLocation(program,name);
   gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,count,gl.FLOAT,false,28,offset);
  }
  const angle=gl.getUniformLocation(program,'angle');
  gl.uniform1i(gl.getUniformLocation(program,'liquid'),+liquid);
  return time=>{
   const data=liquid?flow(time):null;
   if(liquid)gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
   gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
   gl.uniform1f(angle,liquid?.28*sin(time*.45):time*.21);
   gl.drawArrays(gl.TRIANGLES,0,liquid?data.length/7:count);
  };
 }
 // Match the three tilted rings and optional crystal core in software.
 function ringMesh(core){
  const ring=surface(80,12),ball=surface(22,28);
  const data=new Float32Array(3*ring.triangles.length+(core?ball.triangles.length:0));
  let offset=0;
  for(const [radius,width,height,roll,pitch] of [[.70,.105,.047,.85,0],[.67,.085,.055,-.95,.8],[.72,.095,.043,.2,1.1]]){
   for(let j=0;j<=80;j++)for(let i=0;i<12;i++){
    const a=tau*j/80,b=tau*i/12,r=radius+width*cos(b),x=r*cos(a),y=height*sin(b),z=r*sin(a);
    const v=y*cos(pitch)-z*sin(pitch),w=y*sin(pitch)+z*cos(pitch);
    ring.point(j*12+i,x*cos(roll)-v*sin(roll),x*sin(roll)+v*cos(roll),w);
   }
   data.set(ring.finish(),offset);offset+=ring.triangles.length;
  }
  if(core){
   for(let j=0;j<=22;j++)for(let i=0;i<28;i++){
    const lat=(j/22-.5)*(Math.PI-.0002),lon=tau*i/28;
    ball.point(j*28+i,.42*cos(lat)*sin(lon),.42*sin(lat),.42*cos(lat)*cos(lon),-1);
   }
   data.set(ball.finish(),offset);
  }
  return data;
 }

 // Software z-buffer for browsers without WebGL. Interpolate the surface
 // normals and reflect the studio lights per pixel, including during motion.
 function softwareMesh(canvas,kind){
  const rings=kind==='signature'||kind==='aurora';
  const liquid=kind==='mercury',flow=liquid?liquidMesh():null;
  const stone=liquid?null:rings?ringMesh(kind==='signature'):glassMesh(kind==='obsidian2');
  const g=canvas.getContext('2d'),size=canvas.width,scale=size/2.15;
  const frame=g.createImageData(size,size),pixels=frame.data,depth=new Float32Array(size*size);
  const tri=new Float32Array(21);
  return t=>{
   const data=liquid?flow(t):stone,angle=liquid?.28*sin(t*.45):t*.21,c=cos(angle),s=sin(angle);
   pixels.fill(0);depth.fill(-1);
   for(let i=0;i<data.length;i+=21){
    for(let k=0;k<21;k+=7){
     const j=i+k;
     tri[k]=size*.5+scale*(c*data[j]-s*data[j+2]);
     tri[k+1]=size*.5-scale*data[j+1];
     tri[k+2]=s*data[j]+c*data[j+2];
     tri[k+3]=c*data[j+3]-s*data[j+5];tri[k+4]=data[j+4];
     tri[k+5]=s*data[j+3]+c*data[j+5];tri[k+6]=data[j+6];
    }
    const x0=tri[0],y0=tri[1],a=tri[7]-x0,b=tri[8]-y0,h=tri[14]-x0,k=tri[15]-y0;
    const det=a*k-b*h;if(abs(det)<.00001)continue;
    const xmax=max(x0,tri[7],tri[14]),ymax=max(y0,tri[8],tri[15]);
    const xmin=Math.floor(min(x0,tri[7],tri[14])),ymin=Math.floor(min(y0,tri[8],tri[15]));
    for(let y=ymin;y<ymax;y++)for(let x=xmin;x<xmax;x++){
     const u=((x+.5-x0)*k-(y+.5-y0)*h)/det,v=((y+.5-y0)*a-(x+.5-x0)*b)/det,w=1-u-v;
     if(u<0||v<0||w<0)continue;
     const index=y*size+x,z=w*tri[2]+u*tri[9]+v*tri[16];
     if(z<=depth[index])continue;
     depth[index]=z;
     const nx=w*tri[3]+u*tri[10]+v*tri[17],ny=w*tri[4]+u*tri[11]+v*tri[18],nz=w*tri[5]+u*tri[12]+v*tri[19];
     const inv=1/max(.0001,nx*nx+ny*ny+nz*nz),dx=2*nz*nx*inv,dy=2*nz*ny*inv,dz=2*nz*nz*inv-1;
     const light=liquid||rings?
      (dz>-.3&&abs(dx+.48+.23*dy)<.18&&abs(dy-.36)<.45?1:0)+
       .85*smooth(.08,.03,abs(dx-.69))+.6*smooth(.09,.03,abs(dy-.81+.14*dx)):
      1.1*smooth(.264,.104,abs(dx+.48+.23*dy))*smooth(.529,.354,abs(dy-.36))*smooth(-.3,.1,dz)+
       .84*smooth(.121,.011,abs(dx-.69))*smooth(.715,.48,abs(dy-.17))+
       .65*smooth(.142,.017,abs(dy-.81+.14*dx))*smooth(-.8,.2,dz)+
       .32*smooth(.266,.031,abs(dy+.67-.15*dx))*smooth(-.75,.4,dz);
     const rim=(1-abs(nz)*sqrt(inv))**3,heat=w*tri[6]+u*tri[13]+v*tri[20];
     const m=liquid||rings?.055+.64*smooth(.04,.44,abs(dy+.31*dx+.08*dz))+.23*max(0,dy)+light+.27*rim:
      .017+(.26+.44*rim)*light+.064*smooth(-.1,.85,dy)+.085*rim+.022*max(0,(-.4*nx+.7*ny+.59*nz)*sqrt(inv));
     const p=index*4;
     if(rings){
      const core=heat<-.5,gold=kind==='aurora';
      pixels[p]=m*(core?90:245);pixels[p+1]=m*(core?182:gold?190:247);pixels[p+2]=m*(gold?95:255);pixels[p+3]=255;
      continue;
     }
     pixels[p]=235*m+240*heat;pixels[p+1]=246*m+99*heat;pixels[p+2]=255*m+28*heat;pixels[p+3]=255;
    }
   }
   g.putImageData(frame,0,0);
  };
 }

 // One pending frame per live canvas. Intersection alone doesn't detect
 // a fullscreen overlay, a hidden parent iframe or an outgoing swipe layer.
 let paused=false;
 const live=new Set();
 function pause(value){paused=value;for(const wake of live)wake()}
 function animate(host,canvas,render,dispose,once=false){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let frame=0,last=-100,elapsed=0,dirty=true,stopped=false,visible=true,width=0;
  const active=()=>canvas.isConnected&&visible&&!paused&&!document.hidden&&!host.closest('.id-swipe-outgoing,[hidden]');
  function schedule(){
   if(!frame&&!stopped&&active()&&(dirty||(!once&&!reduced.matches)))frame=requestAnimationFrame(draw);
  }
  function wake(){
   dirty=true;last=-100;
   if(frame&&!active()){cancelAnimationFrame(frame);frame=0}
   schedule();
  }
  function draw(now){
   frame=0;
   if(!canvas.isConnected){cleanup();return}
   if(!active())return;
   const dt=now-last;
   if(dirty||(!reduced.matches&&dt>=1000/30-1)){
    if(!reduced.matches&&last>=0)elapsed+=min(.1,max(0,dt/1000));
    if(!width)width=host.clientWidth||220;
    // A one-shot software texture can request another visible frame to finish.
    dirty=render(elapsed,width,dirty?0:dt)===true;
    last=now;
   }
   schedule();
  }
  const intersection=new IntersectionObserver(entries=>{
   visible=entries[entries.length-1].isIntersecting;wake();
  });
  const resize=new ResizeObserver(([entry])=>{
   width=entry.contentRect.width;wake();
  });
  const lifecycle=new MutationObserver(()=>{
   if(!canvas.isConnected){cleanup();return}
   if(host.parentNode!==parent)watch();
   if(!active()&&frame){cancelAnimationFrame(frame);frame=0;last=-100}
   else schedule();
  });
  let parent;
  function watch(){
   lifecycle.disconnect();parent=host.parentNode;
   lifecycle.observe(document.documentElement,{childList:true,subtree:true});
   for(let node=host;node&&node!==document.documentElement;node=node.parentElement)
    lifecycle.observe(node,{attributes:true,attributeFilter:['class','hidden']});
  }
  function cleanup(){
   if(stopped)return;
   stopped=true;cancelAnimationFrame(frame);live.delete(wake);
   intersection.disconnect();resize.disconnect();lifecycle.disconnect();
   document.removeEventListener('visibilitychange',wake);reduced.removeEventListener('change',wake);
   dispose();
   if(mounts.get(host)?.canvas===canvas)mounts.delete(host);
  }
  watch();intersection.observe(host);resize.observe(host);
  document.addEventListener('visibilitychange',wake);reduced.addEventListener('change',wake);
  live.add(wake);schedule();
  return {cleanup,wake};
 }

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
 float shell(vec3 p){
   float r=length(p);vec3 n=p/max(r,.001);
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
   float spin=time*.23;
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
   const mesh=meshKinds.has(kind);
   const gl=canvas.getContext('webgl',{alpha:true,antialias:mesh&&devicePixelRatio<1.6,premultipliedAlpha:false,preserveDrawingBuffer:false});
   if(!gl)return false;
   function shader(type,source){const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){const error=gl.getShaderInfoLog(sh);gl.deleteShader(sh);throw Error(error)}return sh}
   let program;
   try{
     const vs=shader(gl.VERTEX_SHADER,mesh?meshVertex:'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}'),fs=shader(gl.FRAGMENT_SHADER,mesh?meshFragment:fragment);
     program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
     gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
   }catch(error){gl.getExtension('WEBGL_lose_context')?.loseContext();return false}
   gl.useProgram(program);
   const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
   let render,hp,tex=null;
   if(mesh)render=prepareMesh(gl,program,kind);
   else{
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
   const loc=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
   const res=gl.getUniformLocation(program,'resolution'),tm=gl.getUniformLocation(program,'time');hp=gl.getUniformLocation(program,'hasPhoto');
   gl.uniform1i(gl.getUniformLocation(program,'material'),Math.max(0,kinds.indexOf(kind)));gl.uniform1i(hp,0);
   tex=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   gl.uniform1i(gl.getUniformLocation(program,'photo'),0);
   render=time=>{
    gl.uniform2f(res,gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.uniform1f(tm,time);gl.drawArrays(gl.TRIANGLES,0,3);
   };
   }
   const limit=min(640,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
   let quality=1,slow=0,fast=0;
   host.replaceChildren(canvas);host.dataset.orbRenderer='webgl';
   const {cleanup,wake}=animate(host,canvas,(time,width,dt)=>{
    if(dt){
     if(dt>48){slow++;fast=0}else if(dt<39){fast++;slow=0}else{slow=0;fast=0}
     if(slow>=8){quality=max(.65,quality*.85);slow=0}
     if(fast>=90){quality=min(1,quality+.08);fast=0}
    }
    const size=min(limit,max(128,Math.round(width*min(devicePixelRatio||1,2.5)*quality/16)*16));
    if(canvas.width!==size||canvas.height!==size){canvas.width=canvas.height=size}
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
    render(time);
   },()=>{
    if(tex)gl.deleteTexture(tex);
    gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext();
   });
   mounts.set(host,{kind,src,canvas,cleanup,wake});
   if(kind==='custom'&&src){const image=new Image();image.onload=()=>{if(mounts.get(host)?.canvas!==canvas)return;gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);const limit=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));const scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));let source=image;if(scale<1){source=document.createElement('canvas');source.width=Math.max(1,Math.floor(image.naturalWidth*scale));source.height=Math.max(1,Math.floor(image.naturalHeight*scale));const ctx=source.getContext('2d');if(!ctx)return;ctx.drawImage(image,0,0,source.width,source.height)}gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);if(gl.getError()===gl.NO_ERROR){gl.uniform1i(hp,1);wake()}};image.src=src}
   canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();if(canvas.isConnected&&mounts.get(host)?.canvas===canvas){cleanup();mount(host,kind,src,true)}},{once:true});
   return true;
 }

 function mount(host,kind,src,forceCPU=false){
  if(!host)return;
  src=kind==='custom'?(src||''):'';
  const previous=mounts.get(host);
  if(!forceCPU&&previous?.kind===kind&&previous.src===src&&previous.canvas.parentNode===host){previous.wake?.();return}
  previous?.cleanup();
  if(kind==='original'){if(previous?.canvas.parentNode===host)previous.canvas.remove();delete host.dataset.sigOrb;delete host.dataset.orbRenderer;return}
  const token=kind+'|'+src;
  host.dataset.sigOrb=token.slice(0,24);if(!forceCPU&&mountGPU(host,kind,src))return;host.dataset.orbRenderer='cpu-fallback';const canvas=document.createElement('canvas');canvas.className='sig-orb-canvas';canvas.width=canvas.height=N;canvas.setAttribute('aria-hidden','true');host.replaceChildren(canvas);
  if(meshKinds.has(kind)||kind==='aurora'||kind==='signature'){
   canvas.width=canvas.height=384;
   const {cleanup,wake}=animate(host,canvas,softwareMesh(canvas,kind),()=>{});
   mounts.set(host,{kind,src,canvas,cleanup,wake});return;
  }
  let painting=null,done=false,loading=false;
  const {cleanup,wake}=animate(host,canvas,()=>{
   if(loading||done)return;
   if(!cache.has(token)){
    if(src&&!painting){
     loading=true;
     photoPixels(src).catch(()=>null).then(photo=>{
      if(mounts.get(host)?.canvas!==canvas)return;
      painting=make(kind,photo);loading=false;wake();
     });
     return;
    }
    painting??=make(kind,null);
    const step=painting.next();
    if(!step.done)return true;
    if(cache.size>7)cache.clear();
    cache.set(token,step.value);
   }
   canvas.getContext('2d').drawImage(cache.get(token),0,0);
   painting=null;done=true;
  },()=>{painting=null},true);
  mounts.set(host,{kind,src,canvas,cleanup,wake});
 }
 window.BetaSignatureOrb={mount,pause};
})();
