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
 function* make(kind){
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
   const dust=kind==='nebula'&&Math.sin(nx*917+ny*673)*Math.sin(nx*431-ny*129)>.982?45:0;
   for(let k=0;k<3;k++){
    const t=clamp(refl*m.shine+highlight*.48);
    let val=mix(m.deep[k],m.base[k],.22+.48*light);
    val=mix(val,m.light[k],t*.9)+m.light[k]*(rim*.26+f*.08)+dust;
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
 const meshKinds=new Set(['mercury','mercury2','mercury3','mercury4','obsidian','obsidian2','obsidian3','obsidian4']);
 const tau=2*Math.PI;
 const {sin,cos,sqrt,abs,max,min}=Math;
 function surface(rows,cols,closed=false){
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
    const u=j?p-cols*7:closed?p+(rows-1)*cols*7:p;
    const d=j===rows?(closed?p-(rows-1)*cols*7:p):p+cols*7;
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

 // Obsidian. Clip the tangent plane at each seed against every other
 // bisector, then project the shared polygon boundaries back onto the sphere.
 // The top, broken lip and recessed hot seam use separate vertex normals.
 const glassData=new Map();
 const stones={
  obsidian: [72,44,1.23,-.065,-.72,.165],
  obsidian2:[76,44,2.35,-.010,-.555,.107],
  obsidian3:[54,44,.46,-.18,-.72,.24],
  obsidian4:[40,44,1.92,.16,-.398,.194]
 };
 function glassMesh(kind){
  if(glassData.has(kind))return glassData.get(kind);
  let [seed,count,power,hx,hy,spread]=stones[kind];
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const add=(a,b,t)=>[a[0]+b[0]*t,a[1]+b[1]*t,a[2]+b[2]*t];
  const norm=a=>{const r=1/sqrt(dot(a,a));return [a[0]*r,a[1]*r,a[2]*r]};
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const lerp=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
  const sites=[],data=[];
  const ember=kind==='obsidian4';
  if(ember)sites.push(norm([-.055,-.08,1]));
  for(let i=0;sites.length<count&&i<1500;i++){
   const y=2*rand()-1,a=tau*rand(),k=sqrt(1-y*y),p=[cos(a)*k,y,sin(a)*k];
   if(sites.every(c=>dot(c,p)<(ember&&c===sites[0] ? .84 : .964)))sites.push(p);
  }
  // The stored scalar is signed: negative in shadow, positive at hot
  // seams. The fourth stone has a wider patch of reflected firelight.
  const bounce=([x,y,z])=>z>0 ? (ember ? .37 : .023*power)*
   Math.exp(-((x-hx)**2+(y-hy)**2)/(ember ? .065 : .016)) : 0;
  const fire=p=>{
   const [x,y,z]=p;
   const hot=Math.exp(-((x-hx)**2+(y-hy)**2+(.78-z)**2*.25)/(spread*spread));
   const vein=.5+.5*sin(13*x+3*z+sin(y*18))*cos(9*z-5*y);
   const spark=max(0,sin(19*x+8*y)*cos(23*z-18*y));
   return .006+power*(.14*vein**6+hot*(.46+1.06*vein+.63*spark)+.21*spark**4);
  };
  const vertex=(p,r,n,h)=>[p[0]*r,p[1]*r,p[2]*r,...n,h];
  for(const site of sites){
   const u=norm(cross(abs(site[1])<.8?[0,1,0]:[1,0,0],site)),v=cross(site,u);
   const point=(x,y)=>add(add(site,u,x),v,y);
   let poly=[point(-2,-2),point(2,-2),point(2,2),point(-2,2)];
   for(const other of sites){
    if(other===site)continue;
    const plane=add(site,other,-1),clipped=[];
    let a=poly[poly.length-1],da=dot(a,plane);
    for(const b of poly){
     const db=dot(b,plane);
     if((da>=0)!==(db>=0))clipped.push(lerp(a,b,da/(da-db)));
     if(db>=0)clipped.push(b);
     a=b;da=db;
    }
    poly=clipped;
   }
   const corners=poly.map(norm),border=[];
   for(let j=0;j<corners.length;j++){
    const a=corners[j],b=corners[(j+1)%corners.length];
    const pieces=Math.ceil(sqrt(max(0,2-2*dot(a,b)))/.073);
    for(let k=0;k<pieces;k++){
     const q=norm(lerp(a,b,k/pieces)),[x,y,z]=q;
     border.push(norm([x+.016*sin(22*y+13*z)+.004*sin(87*y),y+.017*sin(24*x-11*z),z+.012*sin(21*y-24*x)]));
    }
   }
   // A conchoidal flake has an off-axis low point, a gently curved floor
   // and an abrupt step on the impact side. Leave broad intact faces too.
   const basin=ember&&site===sites[0],deep=rand()<.31||basin;
   const depth=deep ? .079+.054*rand() : .015+.022*rand();
   const axis=rand()*tau,tangent=add(add([0,0,0],u,cos(axis)),v,sin(axis));
   const root=norm(add(site,tangent,deep ? .046 : .016));
   const tilt=norm(add(root,tangent,deep ? .10 : .086));
   const r=.771-depth,shade=basin ? -.035 : deep ? -.42 : 0;
   const center=vertex(root,r,tilt,shade+bounce(root));
   const rings=border.map(p=>{
    const dist=sqrt(max(.001,2-2*dot(p,root)));
    const [x,y,z]=p;
    const chip=max(0,sin(14*x+7*y-6*z)*sin(7*x-17*y+8*z));
    const lip=.774-.029*chip-.006*abs(sin(58*x-13*z));
    const run=add(p,root,-1),impact=.5+.5*dot(run,tangent)/dist;
    const cut=min(.32,(.006+.012*rand()+.027*chip)/dist);
    const edge=norm(lerp(p,root,cut));
    const span=deep ? .19+.27*impact : .28;
    const mid=norm(lerp(edge,root,span));
    const bend=deep ? -.7 : .44;
    const n=norm(lerp(tilt,mid,bend));
    const radius=lip-.008*rand(),heat=fire(p);
    const floor=min(radius-.004,r+(deep ? .65 : .21)*(2-2*dot(mid,root))-.04*dot(mid,tangent));
    const wall=norm(add(edge,run,-(radius-floor)/max(.016,.72*dist*span)/dist));
    const bevel=norm(add(add(edge,run,(.53+.80*rand())/dist),tangent,.40*sin(97*x+41*y)));
    const low=shade*.62+bounce(mid);
    const top=deep ? norm(lerp(wall,edge,.27)) : norm(lerp(tilt,edge,bend));
    // Split normals at the step and lip without leaving a gap in the mesh.
    return [center,vertex(mid,floor,n,low),vertex(mid,floor,deep?wall:n,low),
     vertex(edge,radius,top,heat*heat*.062+bounce(edge)),
     vertex(edge,radius,bevel,heat*.082),vertex(norm(lerp(p,root,cut*.38)),radius-.009,bevel,heat),
     vertex(p,lip-.042,p,heat*1.65)];
   });
   for(let j=0;j<rings.length;j++){
    const a=rings[j],b=rings[(j+1)%rings.length];
    data.push(...center,...a[1],...b[1]);
    for(const k of [2,4,5])data.push(...a[k],...a[k+1],...b[k+1],...a[k],...b[k+1],...b[k]);
   }
  }
  const result=new Float32Array(data);
  glassData.set(kind,result);
  return result;
 }
 // Mercury is assembled from closed pools and a swept tube with a real
 // opening. All surfaces share one depth buffer, including the small beads.
 function liquidMesh(kind){
  const v=Number(kind.slice(7)||1);
  // Pool centre, semi-axes, roll and bow in its local frame.
  const pools=[
   [[.055,.372,.19,.842,.594,.68,-.30,.056],
    [-.21,-.311,.005,.819,.245,.617,-.198,.207],
    [.24,-.66,-.1,.64,.24,.52,.48,.14]],
   [[-.17,.49,.16,.942,.635,.69,-.013,.02],
    [.21,-.113,-.27,.712,.322,.43,-.13,.196],
    [-.06,-.721,-.01,.744,.24,.47,.14,.105]],
   [[.04,.70,-.1,.72,.27,.52,.14,-.06],
    [.19,-.154,-.22,.797,.445,.61,.57,.11],
    [.27,-.56,-.1,.68,.315,.51,.63,.16]],
   [[-.386,.42,.125,.786,.505,.56,.76,.02],
    [-.502,-.333,.012,.531,.272,.53,-.85,.179],
    [.51,-.273,-.134,.747,.416,.59,.986,.13]]
  ][v-1];
  // Centre and axes of each loop, inclination, cross section and depth.
  const loops=[
   [[.02,-.645,.278,.824,.202,.35,.086,.165]],
   [[.01,-.401,.382,.834,.408,.15,.103,.201],[.58,.34,.547,.284,.217,-.62,.081,.15]],
   [[-.04,.036,.407,.937,.567,.538,.122,.198],[-.39,.105,.28,.57,.155,.95,.063,.13]],
   [[.402,-.015,.367,.913,.367,1.012,.139,.208]]
  ][v-1];
  // The far return is visible through the front opening as the view turns.
  loops.push([0,0,-.167,.992,.991,.07,.139,.235]);
  const beads=v===2?[[-.46,.62,.079],[-.54,.505,.049],[-.19,.27,.032],[.14,.45,.057],[.226,.408,.029],[-.21,.76,.029],[-.62,.22,.039]]:
   v===1?[[.382,.70,.069]]:v===4?[[-.52,.635,.057]]:[[-.62,-.355,.071]];
  // Positive values select the overhead or side diffuser. Negative
  // values are the fraction of light blocked by adjacent pools.
  const lighting=[[1,-.19,-.19],[1,-.82,-.19],[1,0,0],[2,-.19,-.56]][v-1];
  const pool=surface(19,44),tube=surface(14,72,true),drop=surface(8,12);
  const data=new Float32Array(pool.triangles.length*pools.length+tube.triangles.length*loops.length+drop.triangles.length*beads.length);
  let next;
  function append(grid){data.set(grid.finish(),next);next+=grid.triangles.length}
  function put(grid,index,x,y,z,cap=0){
   // A soft spherical constraint preserves curvature where a lobe
   // meets the envelope, without flattening the entire meniscus.
   const r=sqrt(x*x+y*y+z*z),d=r-.962;
   const k=.793*(1-.5*(d+sqrt(d*d+.006))/max(.01,r));
   grid.point(index,x*k,y*k,z*k,cap);
  }
  return t=>{
   next=0;
   const flow=sin(t*.81),tide=sin(t*.57);
   for(let k=0;k<pools.length;k++){
    const [cx,cy,cz,rx,ry,rz,roll,bow]=pools[k],c=cos(roll+.054*flow),s=sin(roll+.054*flow);
    for(let j=0;j<=19;j++){
     const b=(j/19-.5)*3.1415,cb=cos(b),h=sin(b);
     for(let i=0;i<44;i++){
      const a=tau*i/44,u=cb*cos(a),w=cb*sin(a);
      const ripple=v===2?.048*sin(5*a+3*h+.6*t)*cb*cb:.022*sin(3*a+2*h+t*.5)*cb*cb;
      const x=rx*u,y=ry*h+bow*u*u+ripple+.038*flow*u;
      const hollow=v===2&&k===0?.45*Math.exp(-((u-.78)**2+(h+.22)**2)*8):0;
      put(pool,j*44+i,cx+c*x-s*y,cy+s*x+c*y+.025*tide*(k-1),cz+rz*w-hollow+.045*flow*u,lighting[k]);
     }
    }
    append(pool);
   }
   for(const [cx,cy,cz,rx,ry,roll,rw,rh] of loops){
    const c=cos(roll-.05*tide),s=sin(roll-.05*tide);
    for(let i=0;i<72;i++){
     const a=tau*i/72,u=cos(a),w=sin(a);
     const fold=sin(3*a+.76*t+v),wave=sin(2*a-.45*t);
     const width=rw*(1+.28*fold+.21*wave);
     const bow=cz<0?0:v===1?.18*u*u:v===2?.033*fold+.037*sin(5*a+.55*t):v===3?.085*wave:-.073*wave+.065*u*u;
     const depth=cz<0?cz+.104*wave:cz+(v===3?-.16:.28)*w+.13*wave+.073*flow*u;
     for(let j=0;j<=14;j++){
      const b=tau*j/14,edge=width*cos(b);
      const x=(rx+edge)*u,y=(ry+edge)*w+bow;
      put(tube,j*72+i,cx+c*x-s*y,cy+s*x+c*y,depth+rh*sin(b),cz<0?-.16:v===4?-.18+.18*u:0);
     }
    }
    append(tube);
   }
   for(const [x,y,r] of beads){
    const z=sqrt(.98-x*x-y*y)+.044+.019*sin(t*1.1+5*x);
    for(let j=0;j<=8;j++)for(let i=0;i<12;i++){
     const a=tau*i/12,b=(j/8-.5)*3.1415;
     put(drop,j*12+i,x+r*cos(a)*cos(b),y+r*sin(b),z+r*sin(a)*cos(b));
    }
    append(drop);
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
  uniform bool liquid,ember;
  float card(float x,float edge,float blur){return 1.-smoothstep(edge,edge+blur,abs(x));}
  void main(){
   vec3 n=normalize(N);
   vec3 d=reflect(vec3(0.,0.,-1.),n);
   float rim=pow(1.-abs(n.z),3.);
   float sky=smoothstep(-.1,.85,d.y);
   float a=card(d.x+.48+.23*d.y,.15,.045)*card(d.y-.36,.4,.06)*smoothstep(-.3,.1,d.z);
   float b=card(d.x-.69,.032,.035)*card(d.y-.17,.48,.12);
   float c=card(d.y-.81+.14*d.x,.04,.05)*smoothstep(-.8,.2,d.z);
   float floorLight=card(d.y+.67-.15*d.x,.06,.12)*smoothstep(-.75,.4,d.z);
   float light=1.1*a+.84*b+.65*c+.32*floorLight;
   vec3 color;
   if(liquid){
    // Large diffusers, a dark flag and thin return lights in reflection space.
    float top=dot(d,vec3(.32,.79,.52));
    float lower=dot(d,vec3(-.62,-.69,.37));
    float silver=.027+.08*rim+.21*sky;
    silver+=(.22+.82*smoothstep(.38,1.,top))*smoothstep(.21,.26,top)+.97*smoothstep(.55,1.,lower);
    silver+=.30*smoothstep(.62,.95,-d.z)*(.24+.76*abs(d.y));
    silver+=.78*card(d.z+.83,.009,.043)+.56*card(d.y+.73-.19*d.x,.008,.036)*smoothstep(.23,.7,-d.z);
    silver+=.88*card(d.x-.77+.19*d.y,.014,.059)*smoothstep(.07,.74,-d.z);
    silver+=.5*card(d.z+.34,.012,.032)*smoothstep(.15,.72,d.y)+.5*rim*sky;
    if(warmth>.5){
     float box=dot(d,vec3(.32,.71,.63));
     silver=.035+.19*sky+.22*rim+(.31+.62*smoothstep(.03,1.,box))*smoothstep(-.27,-.21,box)+.87*card(d.z+.61,.012,.048);
    }
    // The upright pool sees the left diffuser. Partially occluded
    // inner walls see the slim strip lights but less of the overhead.
    if(warmth>1.5){
     float left=dot(d,vec3(-.396,.40,.82));
     silver=.047+.12*sky+.20*rim+(.42+.74*smoothstep(.07,1.,left))*smoothstep(-.24,-.18,left)+.75*card(d.z+.64,.01,.037);
    }
    if(warmth<0.)silver=silver*(1.+warmth)+.62*card(d.x-.74,.015,.045)*smoothstep(.38,.74,-d.z);
    float glint=card(d.y+.51-.28*d.x,.008,.029)*smoothstep(.25,.73,-d.z);
    color=vec3(.84,.87,1.)*silver+vec3(.46,.21,.10)*glint;
   }else{
    // A dark studio with two cold softboxes and narrow strips. Reflected
    // directions rotate with each plate, while the embers stay in its seam.
    float h=max(0.,warmth);
    float cap=card(d.y-.77+.18*d.x,.15,.19)*smoothstep(-.5,.36,d.z);
    float strip=card(d.y-.94-.19*d.x,.011,.066)*smoothstep(-.58,.05,d.z);
    float side=card(d.x+.84-.16*d.y,.016,.066)*smoothstep(.05,.45,d.y);
    float glint=card(d.y-.63-.36*d.x,.008,.046)*smoothstep(-.15,.45,d.x);
    float facet=card(d.y+.24+.41*d.x,.024,.096)*smoothstep(-.55,.42,-d.z);
    float gloss=.15*facet+.64*glint+.026+.117*rim+.031*sky+.20*cap+.62*strip+.58*side;
    gloss+=.19*light*smoothstep(.0,.82,d.y)+.53*rim*sky;
    gloss+=.38*card(d.z+.97,.008,.019)*smoothstep(-.72,.95,n.y);
    gloss+=1.1*card(n.z-.33,.009,.043)*smoothstep(-.3,.76,n.y)+.088*floorLight;
    gloss+=.21*card(d.z+.86,.013,.082)*smoothstep(-.9,.56,n.y)+.165*card(d.z+.52,.02,.085)*smoothstep(-1.,.5,n.y);
    gloss*=1.-smoothstep(.015,.28,warmth);
    if(ember)gloss=gloss*(.44+.54*rim)+.022;
    gloss*=1.+min(0.,warmth);
    gloss+=.093*smoothstep(.0,.5,-warmth)*(.6+.4*d.y);
    color=vec3(.77,.83,1.)*gloss+vec3(1.23*h,.25*h*h,.12*h);
   }
   gl_FragColor=vec4(color,1.);
  }`;

 function prepareMesh(gl,program,kind){
  const liquid=kind.startsWith('mercury'),flow=liquid?liquidMesh(kind):null;
  const stone=liquid?null:glassMesh(kind);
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
  if(stone)gl.uniform1i(gl.getUniformLocation(program,'ember'),+(kind==='obsidian4'));
  return time=>{
   const data=liquid?flow(time):null;
   if(liquid)gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
   gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
   gl.uniform1f(angle,liquid?.47*sin(time*.45):time*.21);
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
  const liquid=kind.startsWith('mercury'),flow=liquid?liquidMesh(kind):null;
  const stone=liquid?null:rings?ringMesh(kind==='signature'):glassMesh(kind);
  const g=canvas.getContext('2d'),size=canvas.width,scale=size/2.15;
  const frame=g.createImageData(size,size),pixels=frame.data,depth=new Float32Array(size*size);
  const tri=new Float32Array(21);
  return t=>{
   const data=liquid?flow(t):stone,angle=liquid?.47*sin(t*.45):t*.21,c=cos(angle),s=sin(angle);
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
    // Obsidian is a closed shell. Match WebGL culling in Y-down coordinates.
    if(!liquid&&!rings&&det>0)continue;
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
     const light=(dz>-.3&&abs(dx+.48+.23*dy)<.18&&abs(dy-.36)<.45?1:0)+
      .85*smooth(.08,.03,abs(dx-.69))+.6*smooth(.09,.03,abs(dy-.81+.14*dx));
     const rim=(1-abs(nz)*sqrt(inv))**3,heat=w*tri[6]+u*tri[13]+v*tri[20];
     const m=rings ? .055+.64*smooth(.04,.44,abs(dy+.31*dx+.08*dz))+.23*max(0,dy)+light+.27*rim : 0;
     const p=index*4;
     if(rings){
      const core=heat<-.5,gold=kind==='aurora';
      pixels[p]=m*(core?90:245);pixels[p+1]=m*(core?182:gold?190:247);pixels[p+2]=m*(gold?95:255);pixels[p+3]=255;
      continue;
     }
     if(!liquid){
      const cap=smooth(.34,.15,abs(dy-.77+.18*dx))*smooth(-.5,.36,dz);
      const strip=smooth(.077,.011,abs(dy-.94-.19*dx))*smooth(-.58,.05,dz);
      const side=smooth(.082,.016,abs(dx+.84-.16*dy))*smooth(.05,.45,dy);
      const sky=smooth(-.1,.85,dy);
      const floorLight=smooth(.18,.06,abs(dy+.67-.15*dx))*smooth(-.75,.4,dz);
      const glint=smooth(.054,.008,abs(dy-.63-.36*dx))*smooth(-.15,.45,dx);
      const facet=smooth(.12,.024,abs(dy+.24+.41*dx))*smooth(-.55,.42,-dz);
      let shine=(.15*facet+.64*glint+.026+.117*rim+.031*sky+.20*cap+.62*strip+.58*side+
        .18*light*smooth(0,.82,dy)+.53*rim*sky+
        .38*smooth(.027,.008,abs(dz+.97))*smooth(-.72,.95,ny*sqrt(inv))+1.1*smooth(.052,.009,abs(nz*sqrt(inv)-.33))*smooth(-.3,.76,ny*sqrt(inv))+.088*floorLight+
        .21*smooth(.095,.013,abs(dz+.86))*smooth(-.9,.56,ny*sqrt(inv))+.165*smooth(.105,.02,abs(dz+.52))*smooth(-1,.5,ny*sqrt(inv)))*(1-smooth(.015,.28,heat));
      if(kind==='obsidian4')shine=shine*(.44+.54*rim)+.022;
      shine*=1+min(0,heat);
      shine+=.093*smooth(0,.5,-heat)*(.6+.4*dy);
      const h=max(0,heat);
      pixels[p]=196*shine+314*h;pixels[p+1]=212*shine+64*h*h;
      pixels[p+2]=255*shine+31*h;pixels[p+3]=255;continue;
     }
     const sky=smooth(-.1,.85,dy),top=.32*dx+.79*dy+.52*dz,lower=-.62*dx-.69*dy+.37*dz;
     let silver=.027+.08*rim+.21*sky+(.22+.82*smooth(.38,1,top))*smooth(.21,.26,top)+.97*smooth(.55,1,lower)+
      .30*smooth(.62,.95,-dz)*(.24+.76*abs(dy))+.78*smooth(.052,.009,abs(dz+.83))+
      .56*smooth(.044,.008,abs(dy+.73-.19*dx))*smooth(.23,.7,-dz)+
      .88*smooth(.073,.014,abs(dx-.77+.19*dy))*smooth(.07,.74,-dz)+
      .5*smooth(.044,.012,abs(dz+.34))*smooth(.15,.72,dy)+.5*rim*sky;
     if(heat>.5){
      const box=.32*dx+.71*dy+.63*dz;
      silver=.035+.19*sky+.22*rim+(.31+.62*smooth(.03,1,box))*smooth(-.27,-.21,box)+.87*smooth(.06,.012,abs(dz+.61));
     }
     if(heat>1.5){
      const left=-.396*dx+.40*dy+.82*dz;
      silver=.047+.12*sky+.20*rim+(.42+.74*smooth(.07,1,left))*smooth(-.24,-.18,left)+.75*smooth(.047,.01,abs(dz+.64));
     }
     if(heat<0)silver=silver*(1+heat)+.62*smooth(.06,.015,abs(dx-.74))*smooth(.38,.74,-dz);
     const glint=smooth(.037,.008,abs(dy+.51-.28*dx))*smooth(.25,.73,-dz);
     pixels[p]=214*silver+117*glint;pixels[p+1]=222*silver+54*glint;pixels[p+2]=255*silver+26*glint;pixels[p+3]=255;
    }
   }
   g.putImageData(frame,0,0);
  };
 }

 // The software renderer evaluates the same object-space cuts, tilted
 // orbits and light sheets with fewer samples and no GPU dependency.
 function softwareOptics(canvas,[family,v],wake){
  const g=canvas.getContext('2d'),size=canvas.width,frame=g.createImageData(size,size),pixels=frame.data;
  const R=size*(family==='signature'?.758:.77)/2.15;
  const {exp,pow,atan2,floor,asin}=Math;
  const fract=x=>x-floor(x);
  const opticalGlass=family!=='custom';
  const cx=new Float32Array(size*size),cy=new Float32Array(cx.length),cz=new Float32Array(cx.length);
  const keys=new Float32Array(cx.length),indices=new Int32Array(cx.length);
  let count=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const a=(x+.5-size*.5)/R,b=(size*.5-y-.5)/R,r=a*a+b*b;
   if(r>=1)continue;
   const z=sqrt(1-r),i=y*size+x;
   cx[count]=a;cy[count]=b;cz[count]=z;indices[count]=i*4;
   keys[count]=.18*(1-z)**2+.41*(1-z)**6+.28*pow(max(0,-.34*a+.83*b+.44*z),19)+
    .32*pow(max(0,.31*a+.89*b+.332*z),52)+.38*exp(-abs(z-.195)*17)*smooth(.57,.89,b)+.2*exp(-abs(z-.14)*24);
   pixels[i*4+3]=255*clamp((1-r)*size/3)*(opticalGlass?1-(family==='crystal'?.17:.065)*z:1);
   count++;
  }
  let red=0,green=0,blue=0;
  let table=null,W,H;
  function setField(image){
   const cv=document.createElement('canvas');
   W=cv.width=image.width;H=cv.height=image.height;
   const ctx=cv.getContext('2d');ctx.drawImage(image,0,0);
   table=ctx.getImageData(0,0,W,H).data;
  }
  // Bilinear sampling uses scalar accumulators to avoid allocating per ray.
  let lr,lg,lb;
  function lookup(u,w){
   const a=floor(u),b=floor(w),i=4*(a+b*W),k=i+4*W;
   const x=u-a,y=w-b;
   lr=mix(mix(table[i],table[i+4],x),mix(table[k],table[k+4],x),y)/255;
   lg=mix(mix(table[i+1],table[i+5],x),mix(table[k+1],table[k+5],x),y)/255;
   lb=mix(mix(table[i+2],table[i+6],x),mix(table[k+2],table[k+6],x),y)/255;
  }
  function layer(j,x,y,power){
   const u=(j&1)*W*.5+clamp((1+x)*W*.25-.5,0,W*.5-1.001);
   const w=(j>>1)*H*.5+clamp((1+y)*H*.25-.5,0,H*.5-1.001);
   lookup(u,w);
   red+=lr*lr*power;green+=lg*lg*power;blue+=lb*lb*power;
  }
  const planes=Array.from({length:6},()=>new Float32Array(4));
  let c,s,cyaw,syaw,cpitch,spitch,turn,surge;
  function position(t){
   if(family==='crystal'){
    [cyaw,syaw]=rotateCuts(v,t,planes);
   }else if(family==='pulse'){
    const yaw=.34*sin(.67*t),pitch=.16*sin(.82*t);
    cyaw=cos(yaw);syaw=sin(yaw);cpitch=cos(pitch);spitch=sin(pitch);surge=.135*sin(.77*t);
   }else if(family==='vortex'){
    turn=.22*sin(.84*t);surge=.081*sin(t*.67);
   }else if(family==='custom'){
    c=cos(.32*t);s=sin(.32*t);
   }else{
    for(let j=0;j<6;j++){
     const data=planes[j];
     orbit(v,j,t,data);
    }
   }
  }
  function signature(x,y,z,t){
   const r=sqrt(x*x+y*y),h=sqrt(max(0,.23-r*r));
   const fire=sqrt((x-.045*sin(t))**2+(y+(v===1?.39:-.005))**2);
   const soft=.08*smooth(.76,1,abs(y))+.026*r+.09*exp(-abs(r-.91)*36);
   const lit=.13*exp(-3*fire),top=pow(max(0,.22*x-.85*y+.47*z),9);
   red=.011+lit+.57*soft+.38*top;green=.007+.46*lit+.6*soft+.39*top;blue=.025+.12*lit+.82*soft+.52*top;
   if(r<.48){
    const ar=red,ag=green,ab=blue;
    const dx=2*x*h/.23,dy=2*y*h/.23,dz=2*h*h/.23-1;
    const strip=.65*max(0,-.68*dx+.6*dy+.41*dz)**7;
    const glimmer=1.14*exp(-r*50)+.14*exp(-min(abs(x-.74*y),abs(x+.92*y))*132)+.28*exp(-abs(y)*97);
    const hot=.05+.23*exp(-13*h)+.38*exp(-abs(r-.47)*81);
    const cool=.29*smooth(.16,.44,y)*smooth(.15,.3,h)+.16*smooth(.25,.45,y+.12*h)+.18*exp(-32*h);
    const glint=.47*exp(-abs(h-.25-.4*x-.14*y)*60.);
    const key=pow(max(0,(-.44*x+.77*y+.46*h)/.48),12);
    red=red*.22+hot+cool+glint+.48*key;
    green=green*.22+hot*.5+cool*1.07+.58*glint+.52*key;
    blue=blue*.22+hot*.18+cool*1.32+.31*glint+.78*key;
    red+=.68*strip+glimmer;green+=.76*strip+.46*glimmer;blue+=strip+.12*glimmer;
    const fade=smooth(.466,.48,r);
    red=mix(red,ar,fade);green=mix(green,ag,fade);blue=mix(blue,ab,fade);
   }
   const ring=exp(-abs(r-.77)*51)*smooth(.31,.67,abs(y)),sky=smooth(.49,.90,y)*smooth(.12,.78,z);
   const rim=.27*exp(-abs(r-.46)*50);
   red+=.46*ring+.33*sky+rim;green+=.43*ring+.45*sky+.46*rim;blue+=.65*ring+.64*sky+.12*rim;
   for(let j=5;j>=0;j--){
    const a=planes[j],u=a[1]*x+a[0]*y,b=a[1]*y-a[0]*x,k=max(.028,abs(a[2]));
    const m=b/k,l=sqrt(u*u+m*m),d=(l-a[3])*max(.035,l)/max(.035,sqrt(u*u+m*m/(k*k)));
    if(abs(d)>.12)continue;
    const w=j===0?.039:j===1?.011:.004,near=b*a[2]<=0?1:r<.47?.21:.73;
    const mask=near*(1-smooth(w,w+.011,abs(d)))*(v===2&&j>0?.63:1),lamp=.44+.42*sin(j+u*6+b*4+t*.44+.88)+.22*abs(u);
    const edge=exp(-abs(d+w*.55)*150)+exp(-abs(d-w*.8)*180);
    const light=(.045+lamp*.21+edge*(.24+lamp*1.12)+(exp(-abs(u+.69)*13)+exp(-abs(u-.62)*11))*(j===0?.65:.04))*mask+(.018+.62*lamp**12)*exp(-abs(d)*50)*near;
    red=red*(1-mask)+.87*light;green=green*(1-mask)+(j<2?.74:.5)*light;blue=blue*(1-mask)+(j<2?.80:.33)*light;
   }
   const gold=(v===2?.18:.01)*exp(-2*fire)+1.04*exp(-5*fire)+1.2*exp(-13*fire);
   const glow=1.4*exp(-128*fire*fire);
   const sideLight=exp(-abs(abs(x)-.463)*27-abs(y)*15)*(v===1?1.26:.53);
   red+=sideLight;green+=sideLight*.7;blue+=sideLight*.41;
   const crown=.56*max(0,-.15*x+.915*y+.372*z)**29;
   const low=exp(-abs(r-.93)*62)*smooth(.42,.84,-y);
   red+=.78*crown+.38*low;green+=.77*crown+.41*low;blue+=.96*crown+.61*low;
   const upper=sqrt((x+.04)**2+(y-.453)**2);
   const flare=exp(-abs(y+(v===1?.39:-.005))*67-abs(x)*4);
   const sun=v===1?.94*exp(-14*upper)+.57*flare:.26*flare;
   const gleam=.74*exp(-200*upper*upper)*(v===1?1:.06)+.92*flare;
   red+=sun+gleam;green+=.46*sun+.98*gleam;blue+=.12*sun+.85*gleam;
   red+=gold+glow;green+=.46*gold+.91*glow;blue+=.12*gold+.63*glow;
  }
  function crystal(x,y,z){
   const ox=cyaw*x,oz=-syaw*x,dx=.16*ox+syaw,dy=.16*y,dz=cyaw+.16*oz;
   for(let j=0;j<4;j++){
    const f=planes[j],u=f[0],w=f[1];
    const d=(f[3]-oz+f[2]*(u*ox+w*y))/(dz-f[2]*(dx*u+dy*w));
    const a=ox+d*dx,b=y+d*dy;
    const across=a*u+b*w,along=b*u-a*w;
    layer(j,across/1.26,along/1.26,1);
    const edge=abs(across+.16*along-.31);
    if(edge<.04&&across*across+along*along<.8836){
     const line=.14*exp(-144*edge);red+=.62*line;green+=.78*line;blue+=line;
    }
   }
  }
  function vortex(x,y,z,t){
   const r=sqrt(x*x+y*y),a=atan2(y,x);
   const phase=a+(v%2?1:-1)*(1.94*Math.log(.11+r)-t*(.39+.29*z))-.12*sin(t)*sin(3*a+8*r);
   const offset=surge*sin(2*a+5*r)*r;
   for(let j=0;j<4;j++){
    const depth=(j-1.5)*.55*z,theta=phase-depth*turn;
    layer(j,fract(.5+theta/tau)*2-1,2*(r+offset*depth)-1,1.01+.12*sin(2*theta+j+1.48*t));
   }
   const eye=sqrt((x-.024*sin(t)*z)**2+(y-(v===3?.02:-.11)*z)**2);
   const glow=exp(-eye*22)*(v===3?.055:.25);
   red+=.79*glow;green+=.82*glow;blue+=glow;
  }
  function pulse(x,y,z,t){
   for(let j=0;j<4;j++){
    const depth=(j-1.5)*.58*z,u=x*cyaw+depth*syaw;
    const w=y*cpitch+spitch*(depth*cyaw-x*syaw);
    const mid=v===1?.37*sin(2.56*u-.43):v===2?-.22*sin(3.94*u):v===3?.18*sin(2.8*u):.27*cos(3.5*u-.8);
    const ripple=surge*sin(4.2*u-1.6*t+.57*j)*z;
    layer(j,u/1.08,(w-.54*mid+ripple)/1.4,1.03+.14*sin(j*1.84+2.1*t+3*u));
   }
  }
  function custom(x,y,z){
   const u=clamp((.5+atan2(c*x+s*z,c*z-s*x)/tau)*W-.5,0,W-2.01);
   const w=clamp((.5+asin(y)/Math.PI)*H-.5,0,H-2.01);
   lookup(u,w);
   const a=lr,b=lg,h=lb,k=v===4?2.1:1.34;
   lookup(u+1,w);const dx=(lb-h)*k;
   lookup(u,w+1);const dy=(lb-h)*k;
   const r=sqrt(x*x+z*z)||.001;
   const nx=x-(dx*z-dy*x*y)/r,ny=y-dy*r,nz=z+(dx*x+dy*y*z)/r;
   const inv=1/sqrt(1+dx*dx+dy*dy);
   const spec=.51*max(0,(-.41*nx+.78*ny+.47*nz)*inv)**28;
   const fill=(v===1?.06:.5)*max(0,(.67*nx-.61*ny+.42*nz)*inv)**26;
   const light=.87+.24*nz*inv;
   red=a*light+.79*spec+.92*fill;green=b*light+.83*spec+.29*fill;blue=h*light+spec+.85*fill;
  }
  const shade={vortex,pulse,signature,crystal,custom}[family];
  const dispose=family==='signature'?()=>{}:readField([family,v],image=>{setField(image);wake()});
  const render=t=>{
   if(family!=='signature'&&!table)return;
   position(t);
   for(let i=0;i<count;i++){
    red=.018;green=.024;blue=.046;
    shade(cx[i],cy[i],cz[i],t);
    const p=indices[i],shine=keys[i]*(family==='signature'?.47:.21);
    pixels[p]=255*(red+.52*shine);pixels[p+1]=255*(green+.67*shine);pixels[p+2]=255*(blue+.94*shine);
   }
   g.putImageData(frame,0,0);
  };
  return {render,dispose};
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

 // Each optical table is baked in material coordinates by qa/bake-materials.html.
 // Resolve against this script (the studio and player have different base URLs).
 const fieldRoot=new URL('orb-fields/',document.currentScript?.src||document.baseURI);
 const fieldURL=([name,v])=>new URL(name+v+'.webp',fieldRoot).href;
 function readField(optical,ready){
  const image=new Image();
  image.onload=()=>ready(image);
  // A disconnected first visit can miss one table before the offline
  // install finishes. Never leave an empty canvas or change the saved ID.
  image.onerror=()=>{
   const proxy=document.createElement('canvas');proxy.width=proxy.height=48;
   const ctx=proxy.getContext('2d');
   for(let j=0;j<4;j++){
    const x=24*(j%2),y=24*(j>>1);
    const glow=ctx.createRadialGradient(x+12,y+8,0,x+12,y+8,15);
    glow.addColorStop(0,'#878fc4');glow.addColorStop(1,'#121728');
    ctx.fillStyle=glow;ctx.fillRect(x,y,24,24);
   }
   ready(proxy);
  };
  image.src=fieldURL(optical);
  return ()=>{image.onload=image.onerror=null};
 }
 // Plane normal, axial ratio and radius of each glass or metal orbit.
 const orbits=[
  [[-.026,.425,.945],[.09,.337,.936],[-.788,.47,.914],[.886,.55,.934],[-.23,.755,.849],[1.27,.48,.82]],
  [[-.28,.345,.941],[.48,.596,.929],[-.686,.436,.91],[.967,.574,.899],[-.075,.725,.835],[.265,.425,.94]]
 ];
 function orbit(v,j,t,out){
  const [a,dip,radius]=orbits[v-1][j],spin=.22*t;
  const nx=sin(a)*sqrt(1-dip*dip),ny=cos(a)*sqrt(1-dip*dip);
  const angle=Math.atan2(-nx*cos(spin)-dip*sin(spin),ny);
  out.set([sin(angle),cos(angle),dip*cos(spin)-nx*sin(spin),radius]);
 }
 const facetRoll=[0,.61,.78,-.62,-1.13];
 const faceSlope=[.59,-.40,-.68,.29],faceDepth=[.38,-.23,-.36,.14];
 function rotateCuts(v,t,planes){
  const yaw=.315*sin(t*.59),c=cos(yaw),s=sin(yaw);
  for(let i=0;i<4;i++){
   const a=facetRoll[v]+[0,1.31,-.23,2.32][i]+.17*t;
   planes[i].set([cos(a),sin(a),faceSlope[i],faceDepth[i]]);
  }
  return [c,s];
 }
 // The scalar and shader paths intersect the same four oblique faces.
 // The paraxial ray inside the glass follows (x,y)*(1+.16*z).
 const optics={
  crystal:`
 uniform vec4 face[4];
 uniform vec2 yaw;
 vec3 field(vec3 p,float v,float t){
  vec3 col=vec3(.018,.024,.047);
  vec3 origin=vec3(p.x*yaw.x,p.y,-p.x*yaw.y);
  vec3 dir=vec3(.16*origin.x+yaw.y,.16*p.y,yaw.x+.16*origin.z);
  for(int j=0;j<4;j++){
   vec4 f=face[j];
   vec3 normal=vec3(-f.z*f.xy,1.);
   float z=(f.w-dot(origin,normal))/dot(dir,normal);
   vec3 hit=origin+z*dir;
   vec2 uv=vec2(dot(hit.xy,f.xy),dot(hit.xy,vec2(-f.y,f.x)));
   vec2 split=f.xy*(.004+.026*(1.-p.z)+.014*abs(yaw.y));
   vec3 c=layer(j,uv/1.26);
   c.r=mix(c.r,layer(j,(uv+split)/1.26).r,.59);
   c.b=mix(c.b,layer(j,(uv-split)/1.26).b,.59);
   float flash=pow(max(0.,dot(normalize(normal),normalize(vec3(.48-yaw.y,.2,1.)))),42.);
   float edge=abs(uv.x+.16*uv.y-.31);
   col+=c*(.95+.27*flash)+vec3(.62,.78,1.)*(.14+flash)*exp(-edge*144.)*step(0.,.94-length(uv));
  }
  return col;
 }`,
  vortex:`
 vec3 field(vec3 p,float v,float t){
  float spin=mod(v,2.)>.5?1.:-1.;
  float r=length(p.xy),a=atan(p.y,p.x+.00001);
  float phase=a+spin*(1.94*log(.11+r)-t*(.39+.29*p.z));
  vec3 col=vec3(.018,.024,.046);
  for(int j=0;j<4;j++){
   float depth=(float(j)-1.5)*.55*p.z;
   float theta=phase-.22*depth*sin(.84*t)-.12*sin(t)*sin(3.*a+8.*r);
   float radial=r+.081*depth*sin(t*.67)*sin(2.*a+5.*r)*r;
   float power=1.01+.12*sin(2.*theta+float(j)+1.48*t);
   col+=power*layer(j,vec2(fract(.5+theta/6.283185)*2.-1.,2.*radial-1.));
  }
  float eye=length(p.xy-vec2(.024*sin(t),v==3.?.02:-.11)*p.z);
  return col+vec3(.79,.82,1.)*exp(-eye*22.)*(v==3.?.055:.25);
 }`,
  pulse:`
 vec3 field(vec3 p,float v,float t){
  vec3 col=vec3(.018,.024,.046);
  for(int j=0;j<4;j++){
   float k=float(j),depth=(k-1.5)*.58*p.z;
   vec3 pos=vec3(p.xy,depth);
   pos.xz=rot(.34*sin(.67*t))*pos.xz;
   pos.yz=rot(.16*sin(.82*t))*pos.yz;
   float x=pos.x;
   float mid=v==1.?.37*sin(2.56*x-.43):v==2.?-.22*sin(3.94*x):v==3.?.18*sin(2.8*x):.27*cos(3.5*x-.8);
   float ripple=.135*sin(4.2*x-1.6*t+.57*k)*sin(.77*t)*p.z;
   vec2 uv=vec2(x/1.08,(pos.y-.54*mid+ripple)/1.4);
   col+=layer(j,uv)*(1.03+.14*sin(k*1.84+2.1*t+3.*x));
  }
  return col;
 }`,
  signature:`
 uniform vec4 orbits[6];
 // Project an orbit's two axes and recover its pupil depth. The back arc
 // remains visible through glass but is attenuated behind the inner globe.
 vec3 field(vec3 p,float v,float t){
   float r=length(p.xy),h=sqrt(max(0.,.23-r*r));
   vec3 gold=vec3(1.,.46,.12);
   vec2 focus=vec2(.045*sin(t),v==1.?-.39:.005);
   float fire=length(p.xy-focus);
   vec3 c=vec3(.011,.007,.025)+gold*.13*exp(-3.*fire);
   c+=vec3(.57,.6,.82)*(.08*smoothstep(.76,1.,abs(p.y))+.026*r+.09*exp(-abs(r-.91)*36.));
   c+=vec3(.24,.23,.28)*pow(max(0.,dot(p,vec3(.22,-.85,.47))),9.);
   if(r<.48){
    vec3 back=c;
    c*=.22;
    vec3 pupil=normalize(vec3(p.xy,h));
    vec3 mirror=reflect(vec3(0.,0.,-1.),pupil);
    float strip=pow(max(0.,dot(mirror,vec3(-.68,.6,.41))),7.);
    float centre=exp(-length(p.xy)*50.);
    float spokes=exp(-min(abs(p.x-.74*p.y),abs(p.x+.92*p.y))*132.);
    c+=vec3(.68,.76,1.)*strip*.65;
    c+=gold*(centre*1.14+.14*spokes+.28*exp(-abs(p.y)*97.));

    float glint=exp(-abs(h-.25-.4*p.x-.14*p.y)*60.);
    c+=vec3(.98,.58,.31)*glint*.47;
    c+=vec3(.32,.38,.52)*pow(max(0.,dot(vec3(p.xy,h),vec3(-.44,.77,.46))/.48),12.);
    c+=vec3(.38,.24,.14)*exp(-abs(r-.47)*81.)+vec3(.29,.32,.46)*smoothstep(.16,.44,p.y)*smoothstep(.15,.3,h);
    c+=vec3(.32,.34,.49)*(.49*smoothstep(.25,.45,p.y+.12*h)+.33*exp(-32.*h));
    c+=gold*(.05+.23*exp(-13.*h));
    c=mix(c,back,smoothstep(.466,.48,r));
   }
   c+=vec3(.09,.12,.19)*exp(-abs(r-.975)*63.);
   c+=vec3(.46,.43,.65)*exp(-abs(r-.77)*51.)*smoothstep(.31,.67,abs(p.y));
   c+=vec3(.33,.45,.64)*smoothstep(.49,.90,p.y)*smoothstep(.12,.78,p.z);
   c+=gold*.27*exp(-abs(r-.46)*50.);
   for(int j=5;j>=0;j--){
    float k=float(j),spin=t*.22;
    vec4 ellipse=orbits[j];
    float rad=ellipse.w;
    vec2 q=vec2(dot(p.xy,ellipse.yx),dot(p.xy,vec2(-ellipse.x,ellipse.y)));
    float ratio=max(.028,abs(ellipse.z));
    vec2 u=vec2(q.x,q.y/ratio);
    float d=(length(u)-rad)*max(.035,length(u))/max(.035,length(vec2(u.x,u.y/ratio)));
    float nearArc=step(0.,-q.y*ellipse.z);
    float w=j==0?.039:j==1?.011:.004;
    float mask=1.-smoothstep(w,w+.011,abs(d));
    float l=clamp(.44+.42*sin(k+q.x*6.+q.y*4.+spin*2.+.88)+.22*abs(q.x),.0,1.);
    float occ=mix(r<.47?.21:.73,1.,nearArc);
    vec3 metal=mix(vec3(.89,.44,.22),vec3(.83,.85,1.),v==1.?(j<3?.84:.28):(j==0?.58:.14));
    float edge=exp(-abs(d+w*.55)*150.)+exp(-abs(d-w*.8)*180.);
    float glint=exp(-abs(q.x+.69)*13.)+exp(-abs(q.x-.62)*11.);
    c=mix(c,metal*(.045+l*.21+edge*(.24+l*1.12)+glint*(j==0?.65:.04)),mask*occ*(v==2.&&j>0?.63:1.));
    c+=metal*(.018+.62*pow(l,12.))*exp(-abs(d)*50.)*occ;
   }
   c+=gold*(v==2.?.18:.01)*exp(-2.*fire);
   float sideLight=exp(-abs(abs(p.x)-.463)*27.-abs(p.y)*15.);
   c+=vec3(1.,.7,.41)*sideLight*(v==1.?1.26:.53);
   float crown=pow(max(0.,dot(p,vec3(-.15,.915,.372))),29.);
   c+=vec3(.78,.77,.96)*.56*crown;
   c+=vec3(.38,.41,.61)*exp(-abs(r-.93)*62.)*smoothstep(.42,.84,-p.y);
   float upper=length(p.xy-vec2(-.04,.453));
   float flare=exp(-abs(p.y-focus.y)*67.-abs(p.x)*4.);
   c+=gold*(v==1.?.94*exp(-14.*upper)+.57*flare:.26*flare);
   c+=vec3(1.,.98,.85)*(.74*exp(-200.*upper*upper)*(v==1.?1.:.06)+.92*flare);
   c+=gold*(1.04*exp(-5.*fire)+1.2*exp(-13.*fire))+vec3(1.,.91,.63)*1.4*exp(-128.*fire*fire);
   return c;
 }`,
  custom:`
 vec3 field(vec3 p,float v,float t){
   vec3 q=p;q.xz=rot(.32*t)*q.xz;
   vec2 uv=.5+vec2(atan(q.x,q.z)/6.283185,asin(clamp(q.y,-1.,1.))/3.141593);
   vec3 albedo=texture2D(table,uv).rgb;
   float h=albedo.b;
   vec2 slope=vec2(texture2D(table,uv+vec2(.003125,0.)).b,texture2D(table,uv+vec2(0.,.00446)).b)-h;
   vec3 tangent=normalize(vec3(p.z,0.,-p.x)+vec3(.00001,0.,0.));
   vec3 n=normalize(p-(slope.x*tangent+slope.y*cross(p,tangent))*(v==4.?2.1:1.34));
   float spec=pow(max(0.,dot(n,vec3(-.41,.78,.47))),28.);
   float fill=pow(max(0.,dot(n,vec3(.67,-.61,.42))),26.);
   return albedo*(.87+.24*n.z)+vec3(.79,.83,1.)*spec*.51+vec3(.92,.29,.85)*fill*(v==1.?.06:.5);
 }`
 };
 function opticalShader(family){
  return `
 precision highp float;
 uniform vec2 resolution;
 uniform float time,variant;
 mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
 uniform sampler2D table;
 vec3 layer(int j,vec2 q){
  vec2 cell=vec2(mod(float(j),2.),floor(float(j)*.5));
  vec3 emission=texture2D(table,cell*.5+clamp(q*.25+.25,.0025,.4975)).rgb;
  return emission*emission;
 }
 ${optics[family]}
 void main(){
   vec2 pos=(gl_FragCoord.xy*2.-resolution)*1.075/resolution.y;
   float radius=${family==='signature'?'.758':'.77'};
   vec2 q=pos/radius;
   float r2=dot(q,q);
   if(r2>1.){gl_FragColor=vec4(0.);return;}
   vec3 p=vec3(q,sqrt(1.-r2));
   vec3 color=field(p,variant,time);
   float rim=pow(1.-p.z,2.);
   vec3 tint=normalize(color+vec3(.016,.026,.053));
   float key=pow(max(0.,dot(p,vec3(-.34,.83,.44))),19.);
   float gleam=pow(max(0.,dot(p,vec3(.31,.89,.332))),52.);
   float arc=exp(-abs(p.z-.195)*17.)*smoothstep(.57,.89,p.y);
   float fresnel=.18*rim+.41*pow(rim,3.)+.28*key+.32*gleam+.38*arc+.22*exp(-abs(p.z-.14)*24.)+.28*exp(-abs(p.z-.27)*13.)*smoothstep(.65,1.,p.y);
   color+=mix(tint,vec3(.64,.73,.93),.51)*fresnel*${family==='signature'?'.47':'.21'};
   float alpha=smoothstep(0.,3./resolution.y,1.-r2);
   float transmission=${family==='custom'?'0.':family==='crystal'?'.17':'.065'};
   gl_FragColor=vec4(min(color,vec3(1.)),alpha*(1.-transmission*p.z));
 }`;
 }
 function opticalKind(kind){
  if(kind==='signature'||kind==='aurora')return ['signature',kind==='signature'?1:2];
  const match=/^(vortex|pulse|crystal|custom)([1-4]?)$/.exec(kind);
  if(match&&kind!=='custom'&&kind!=='custom3')return [match[1],Number(match[2]||1)];
 }
 const fragment = `
 precision highp float;
 uniform vec2 resolution;
 uniform float time;
 uniform int material;
 uniform sampler2D photo;
 uniform bool hasPhoto;
 uniform int mapping;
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
     vec3 q=vec3(uv/.77,sqrt(max(0.,1.-dot(uv,uv)/(.77*.77))));
     q.xz=rot(spin)*q.xz;
     vec2 st=vec2(.5+atan(q.x,q.z)/6.283185,.5+asin(clamp(q.y,-1.,1.))/3.141593);
     if(mapping==1)st=vec2(asin(clamp(q.x,-1.,1.))/3.141593+.5,st.y);
     if(mapping==2)st.x=1.-st.x;
     vec3 image=texture2D(photo,st).rgb;
     float edge=pow(1.-sqrt(max(0.,1.-dot(uv,uv)/(.77*.77))),2.);
     gl_FragColor=vec4(image*(1.-.31*edge)+vec3(.44,.58,.85)*edge+vec3(.83,.89,1.)*pow(max(0.,dot(vec3(uv/.77,1.-sqrt(edge)),vec3(-.37,.81,.45))),27.)*.26,1.);
     return;
   }
   col+=vec3(.018,.022,.035)*fr;
   col=pow(max(col/(1.+col),vec3(0.)),vec3(.55));
   gl_FragColor=vec4(col,1.);
 }
`;
 const kinds=['mercury','obsidian','crystal','nebula','auroraClassic','custom','signatureClassic'];
 function mountGPU(host,kind,src,recycled){
   const canvas=recycled||document.createElement('canvas');
   canvas.className='sig-orb-canvas';canvas.setAttribute('aria-hidden','true');
   const mesh=meshKinds.has(kind),optical=opticalKind(kind);
   const gl=canvas.getContext('webgl',{alpha:true,antialias:mesh&&devicePixelRatio<1.6,premultipliedAlpha:false,preserveDrawingBuffer:false});
   if(!gl||gl.isContextLost())return false;
   function shader(type,source){const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){const error=gl.getShaderInfoLog(sh);gl.deleteShader(sh);throw Error(error)}return sh}
   let program;
   try{
     const vs=shader(gl.VERTEX_SHADER,mesh?meshVertex:'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}'),fs=shader(gl.FRAGMENT_SHADER,mesh?meshFragment:optical?opticalShader(optical[0]):fragment);
     program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
     gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
   }catch(error){console.warn(error.message);gl.getExtension('WEBGL_lose_context')?.loseContext();return false}
   gl.useProgram(program);
   const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
   const field=optical&&optical[0]!=='signature';
   let render,hp,tex=null,detach,loaded=!field;
   if(mesh)render=prepareMesh(gl,program,kind);
   else{
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
   const loc=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
   const res=gl.getUniformLocation(program,'resolution'),tm=gl.getUniformLocation(program,'time');hp=gl.getUniformLocation(program,'hasPhoto');
   if(optical)gl.uniform1f(gl.getUniformLocation(program,'variant'),optical[1]);
   else gl.uniform1i(gl.getUniformLocation(program,'material'),Math.max(0,kinds.indexOf(kind)));
   if(kind==='custom')gl.uniform1i(gl.getUniformLocation(program,'mapping'),uvMode(host));
   gl.uniform1i(hp,0);
   if(!optical||field){
   tex=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   gl.uniform1i(gl.getUniformLocation(program,field?'table':'photo'),0);
   }
   const rings=optical?.[0]==='signature'?orbits[0].map((_,j)=>gl.getUniformLocation(program,'orbits['+j+']')):null;
   const ellipse=rings&&new Float32Array(4);
   const facets=optical?.[0]==='crystal'?Array.from({length:4},()=>new Float32Array(4)):null;
   const cuts=facets?.map((_,i)=>gl.getUniformLocation(program,'face['+i+']'));
   const yaw=facets&&gl.getUniformLocation(program,'yaw');
   render=time=>{
    if(!loaded)return;
    if(rings)for(let j=0;j<6;j++){
     orbit(optical[1],j,time,ellipse);
     gl.uniform4fv(rings[j],ellipse);
    }
    if(facets){
     gl.uniform2fv(yaw,rotateCuts(optical[1],time,facets));
     for(let j=0;j<4;j++)gl.uniform4fv(cuts[j],facets[j]);
    }
    gl.uniform2f(res,gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.uniform1f(tm,time);gl.drawArrays(gl.TRIANGLES,0,3);
   };
   }
   const limit=min(640,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
   let quality=1,slow=0,fast=0;
   if(!recycled)host.replaceChildren(canvas);
   host.dataset.orbRenderer='webgl';
   let recycling=false;
   function lost(event){
    event.preventDefault();
    if(canvas.isConnected&&mounts.get(host)?.canvas===canvas){cleanup();mount(host,kind,src,true)}
   }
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
    canvas.removeEventListener('webglcontextlost',lost);
    detach?.();
    if(tex)gl.deleteTexture(tex);
    gl.useProgram(null);
    gl.deleteBuffer(buffer);gl.deleteProgram(program);
    if(!recycling)gl.getExtension('WEBGL_lose_context')?.loseContext();
    else if(mesh)gl.disable(gl.CULL_FACE);
   });
   // In WebKit even explicitly lost contexts can count against the limit
   // until GC. Reuse the surface within the same antialias/depth pipeline.
   function recycle(){recycling=true;cleanup();return canvas}
   mounts.set(host,{kind,src,canvas,cleanup,wake,recycle,uv:kind==='custom'?uvMode(host):0});
   if(field)detach=readField(optical,image=>{
    gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    loaded=true;wake();
   });
   if(kind==='custom'&&src){const image=new Image();image.onload=()=>{if(mounts.get(host)?.wake!==wake)return;gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);const limit=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));const scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));let source=image;if(scale<1){source=document.createElement('canvas');source.width=Math.max(1,Math.floor(image.naturalWidth*scale));source.height=Math.max(1,Math.floor(image.naturalHeight*scale));const ctx=source.getContext('2d');if(!ctx)return;ctx.drawImage(image,0,0,source.width,source.height)}gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);if(gl.getError()===gl.NO_ERROR){gl.uniform1i(hp,1);wake()}};image.src=src}
   canvas.addEventListener('webglcontextlost',lost,{once:true});
   return true;
 }

 // Keep the original equirectangular UV as default. The extra modes
 // transform the sampling coordinates and never write into the photo.
 function photoSphere(canvas,photo,uv,example){
  const g=canvas.getContext('2d'),frame=g.createImageData(N,N),d=frame.data;
  const radius=N*(example?.77/2.15:.447),stride=N*N;
  const angles=new Float32Array(stride),edges=new Float32Array(stride),rows=[];
  for(let i=0;i<N;i++){
   const y=(i+.5-N/2)/radius;
   if(abs(y)>=1)continue;
   const latitude=Math.round((.5+Math.asin(y)/Math.PI)*1023);
   const h=sqrt(1-y*y),start=Math.ceil(N/2-h*radius-.5),end=N-start;
   rows.push({start,end,i,latitude,h});
   for(let j=start;j<end;j++){
    const x=(j+.5-N/2)/radius,z=sqrt(max(0,1-x*x-y*y)),p=i*N+j;
    angles[p]=Math.atan2(x,z);edges[p]=(1-z)**2;
    d[4*p+3]=255*clamp(z*z*radius*.5+.5);
   }
  }
  return t=>{
   const spin=t*.23;
   for(const {start,end,i,latitude,h} of rows)for(let j=start;j<end;j++){
    const p=i*N+j,edge=edges[p],a=angles[p]+spin;
    const u=uv===1?.5+Math.asin(h*sin(a))/Math.PI:.5+(uv===2?-a:a)/tau;
    const ix=4*(1024*latitude+Math.round((u-Math.floor(u))*1023));
    d[4*p]=photo[ix]*(1-.31*edge)+112*edge;
    d[4*p+1]=photo[ix+1]*(1-.31*edge)+148*edge;
    d[4*p+2]=photo[ix+2]*(1-.31*edge)+217*edge;
   }
   g.putImageData(frame,0,0);
  };
 }
 function uvMode(host){return host.dataset.orbUv==='wide'?1:host.dataset.orbUv==='mirror'?2:0}
 function mount(host,kind,src,forceCPU=false){
  if(!host)return;
  const selected=kind;
  if(kind==='custom3'){kind='custom';src=fieldURL(['custom',3])}
  src=kind==='custom'?(src||''):'';
  const previous=mounts.get(host);
  const uv=kind==='custom'?uvMode(host):0;
  if(!forceCPU&&previous?.uv===uv&&previous?.kind===kind&&previous.src===src&&previous.canvas.parentNode===host){previous.wake?.();return}
  const recycled=!forceCPU&&kind!=='original'&&previous?.recycle&&previous.canvas.parentNode===host&&
   meshKinds.has(kind)===meshKinds.has(previous.kind) ? previous.recycle() : null;
  if(!recycled)previous?.cleanup();
  if(kind==='original'){if(previous?.canvas.parentNode===host)previous.canvas.remove();delete host.dataset.sigOrb;delete host.dataset.orbRenderer;return}
  const token=kind+'|'+uv+'|'+src;
  host.dataset.sigOrb=selected+'|'+uv;if(!forceCPU&&mountGPU(host,kind,src,recycled))return;host.dataset.orbRenderer='cpu-fallback';const canvas=document.createElement('canvas');canvas.className='sig-orb-canvas';canvas.width=canvas.height=N;canvas.setAttribute('aria-hidden','true');host.replaceChildren(canvas);
  const optical=opticalKind(kind);
  if(optical||meshKinds.has(kind)||kind==='auroraClassic'||kind==='signatureClassic'){
   canvas.width=canvas.height=384;
   const model=optical?softwareOptics(canvas,optical,()=>wake()):null;
   const {cleanup,wake}=animate(host,canvas,model?.render||softwareMesh(canvas,kind.replace(/Classic$/,'')),model?.dispose||(()=>{}));
   mounts.set(host,{kind,src,canvas,cleanup,wake,uv:kind==='custom'?uvMode(host):0});return;
  }
  if(kind==='custom'&&src){
   let texture;
   const {cleanup,wake}=animate(host,canvas,t=>texture?.(t),()=>{texture=null});
   mounts.set(host,{kind,src,canvas,cleanup,wake,uv});
   photoPixels(src).then(photo=>{
    if(mounts.get(host)?.canvas!==canvas)return;
    texture=photoSphere(canvas,photo,uv,selected==='custom3');wake();
   }).catch(()=>{if(mounts.get(host)?.canvas===canvas)mount(host,'custom','',true)});
   return;
  }
  let painting=null,done=false;
  const {cleanup,wake}=animate(host,canvas,()=>{
   if(done)return;
   if(!cache.has(token)){
    painting??=make(kind);
    const step=painting.next();
    if(!step.done)return true;
    if(cache.size>7)cache.clear();
    cache.set(token,step.value);
   }
   canvas.getContext('2d').drawImage(cache.get(token),0,0);
   painting=null;done=true;
  },()=>{painting=null},true);
  mounts.set(host,{kind,src,canvas,cleanup,wake,uv:kind==='custom'?uvMode(host):0});
 }
 window.BetaSignatureOrb={mount,pause};
})();
