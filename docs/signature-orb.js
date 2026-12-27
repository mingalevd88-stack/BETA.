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
 // Rounded lips turn each silver sheet back into the hollow interior.
 // Longitude is shared by adjoining sheets so the cuts follow one another.
 function liquidMesh(kind){
  const variant=Number(kind.slice(7)||1);
  const rows=24,cols=64,section=surface(rows,cols),drop=surface(10,12);
  const cuts=[null,[-1.57,-.82,-.27,1.57],[-1.57,-.73,.02,1.57],[-1.57,-.44,.55,1.57],[-1.57,-.29,.20,1.57]][variant];
  const tilt=[0,.31,.12,.51,1.02][variant];
  const beads=variant===2?[[.12,.34,.046],[.19,.31,.02],[-.45,.49,.054],[-.53,.43,.022],[-.10,.39,.021],[-.59,.21,.036],[-.43,-.41,.04]]:variant===1?[[.29,.54,.067]]:[];
  const data=new Float32Array(section.triangles.length*3+beads.length*drop.triangles.length);
  return t=>{
   const ca=cos(tilt),sa=sin(tilt);
   for(let part=0;part<3;part++){
    for(let i=0;i<cols;i++){
     const a=tau*i/cols,u=a+.34*t,front=sin(a),side=cos(a);
     const fold=.5+.5*sin(u-variant+t*.32);
     // A shallow crescent, a broken meniscus, a deep cup and a twisted
     // vertical fold. Adjacent sides share the same moving boundary.
     const wave=variant===1?.132*cos(2*u):
      variant===2?.095*sin(3*u)+.07*cos(5*u+.4*t):
      variant===3?.17*cos(2*u-.5)+.035*sin(5*u):.14*sin(2*u+.27*t);
     const twist=variant===4?.082*cos(3*u):.049*sin(2*u+variant);
     // Keep the opening through the back of the first fold aligned.
     const gap=variant===1?.024+.112*front*front*(1+.28*sin(2*u+t)):
      (.014+(variant===2?.085:.055)*(1+sin(2*u+t)))*(.25+.75*front*front);
     const hollow=variant===2?.29*max(0,cos(u-.73))**10:0;
     const lo=part?cuts[part]+wave+(part===1?-twist:twist+hollow)+gap:-1.5707;
     const hi=part===2?1.5707:cuts[part+1]+wave+(part===0?-twist:twist)-gap;
     for(let j=0;j<=rows;j++){
      const v=j/rows,angle=v*Math.PI,lip=sin(angle);
      const lat=mix(lo,hi,.5-.5*cos(angle))+.037*sin(2*u+t+part)*lip;
      const bend=.5+.5*cos(lat*5+2*u+.7*t);
      const dent=variant===2?.066*bend*bend+.014*sin(5*u+lat*7+t):.012*bend;
      const turn=(part===0&&v<.5||part===2&&v>.5)?0:(1-lip)**3;
      const cup=variant===3&&part===1?.31*lip*lip*(.66+.34*cos(2*u-3.2)):0;
      const rolled=part===1&&variant!==3?.043*lip*lip*(1-fold):0;
      const radius=.765-turn*(.093+.08*fold)-dent*cos(lat)**2-cup+rolled;
      const x=radius*cos(lat)*side,y=radius*sin(lat),z=radius*cos(lat)*front;
      section.point(j*cols+i,ca*x-sa*y,sa*x+ca*y,z);
     }
    }
    data.set(section.finish(),part*section.triangles.length);
   }
   let offset=3*section.triangles.length;
   for(const [x,y,r] of beads){
    const z=sqrt((variant===1?.766:.74)**2-x*x-y*y)+.03*sin(1.2*t+15*x);
    for(let j=0;j<=10;j++)for(let i=0;i<12;i++){
     const a=tau*i/12,b=(j/10-.5)*3.1415;
     drop.point(j*12+i,x+r*cos(a)*cos(b),y+r*sin(b),z+r*sin(a)*cos(b));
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
    float silver=.023+.13*rim+.34*sky;
    silver+=(.29+.57*smoothstep(.45,1.,top))*smoothstep(.29,.36,top)+.88*smoothstep(.56,1.,lower);
    silver+=.48*smoothstep(.62,.95,-d.z)*(.24+.76*abs(d.y));
    silver+=.78*card(d.z+.83,.009,.043)+.56*card(d.y+.73-.19*d.x,.008,.036)*smoothstep(.23,.7,-d.z);
    silver+=.88*card(d.x-.77+.19*d.y,.014,.059)*smoothstep(.07,.74,-d.z);
    silver+=.5*card(d.z+.34,.012,.032)*smoothstep(.15,.72,d.y)+.5*rim*sky;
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
  const liquid=kind.startsWith('mercury'),flow=liquid?liquidMesh(kind):null;
  const stone=liquid?null:rings?ringMesh(kind==='signature'):glassMesh(kind);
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
     const silver=.023+.13*rim+.34*sky+(.29+.57*smooth(.45,1,top))*smooth(.29,.36,top)+.88*smooth(.56,1,lower)+
      .48*smooth(.62,.95,-dz)*(.24+.76*abs(dy))+.78*smooth(.052,.009,abs(dz+.83))+
      .56*smooth(.044,.008,abs(dy+.73-.19*dx))*smooth(.23,.7,-dz)+
      .88*smooth(.073,.014,abs(dx-.77+.19*dy))*smooth(.07,.74,-dz)+
      .5*smooth(.044,.012,abs(dz+.34))*smooth(.15,.72,dy)+.5*rim*sky;
     const glint=smooth(.037,.008,abs(dy+.51-.28*dx))*smooth(.25,.73,-dz);
     pixels[p]=214*silver+117*glint;pixels[p+1]=222*silver+54*glint;pixels[p+2]=255*silver+26*glint;pixels[p+3]=255;
    }
   }
   g.putImageData(frame,0,0);
  };
 }

 // The software renderer evaluates the same object-space cuts, tilted
 // orbits and light sheets with fewer samples and no GPU dependency.
 function softwareOptics(canvas,[family,v]){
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
  function vortex(x,y,z,t){
   x-=.04*sin(v*4)*z;y-=(v===3?.03:-.14)*z;
   const r=sqrt(x*x+y*y),phi=atan2(y,x);
   const curl=phi*(v%2?1:-1)+(v===1?2.55:v===3?1.72:2.04)*Math.log(.075+r)+.58*z-t*.36+(v===2?1.26:0);
   const flow=2*curl+.25*sin(3*phi+t+5*r);
   const w=sin(flow)+.17*sin(5*curl+7*r-t)+.07*cos(11*curl-14*r)+.12*sin(curl*8+9*z)+.046*cos(29*x+11*y+3*flow);
   const strands=sin(13*w+r*9+1.9*sin(5*curl+10*r));
   const knots=(.5+.5*sin(3*curl+12*r))**4;
   const hot=(.5+.5*cos(flow+.16+strands*.15))**12*exp(-18*(r-(v===3?.53:.19))**2);
   const line=exp(-abs(w)*21)+.32*exp(-abs(w+.21)*32);
   let light=(.23+.83*knots)*(.12+.3*strands*strands+1.55*line)*exp(-abs(w)*1.9)+
    .18*(.5+.5*strands)**14*knots+.48*exp(-abs(w+.17)*15)*smooth(.44,.72,r)+.49*exp(-abs(.43+w)*7)*knots;
   const sx=x-(v===1?.39:v===2?.6:v===3?-.53:.59),sy=y-(v===1?.91:v===2?.56:v===3?.28:.27);
   const spot=sqrt(sx*sx+sy*sy);
   light+=.85*exp(-10*spot)+.26*exp(-5*spot);
   const core=v===3?0:exp(-12*r),spark=light*light*.42+hot*hot*.56+core*1.32;
   const lum=.026+.17*(1-z)**2+light+hot*.97+core*2,f=smooth(-.45,.45,sin(curl+r));
   red=.013+.88*spark+lum*(v===1?.19:v===2?.33+.67*f:v===3?.007:.63);
   green=.019+.91*spark+lum*(v===1?.39:v===2?.14-.08*f:v===3?.8:.12);
   blue=.046+spark+lum*(v===2?1-.33*f:1);
  }
  // Sample all nine wave profiles once per frame. The surface still
  // displaces the lookup in depth, without per-pixel trigonometry.
  const wave=family==='pulse'?new Float32Array(1025*18):null;
  function prepareWave(t){
   const f=v===1?-1.14:v===2?1.12:v===3?.85:1.36;
   for(let k=-4;k<=4;k++){
    const offset=.0483*k*sin(t*.29),amp=.25+.053*sin(t*1.3+k);
    const focus=v===1?abs(k):abs(abs(k)-2),power=.16+.89*exp(-focus*2);
    for(let i=0;i<=1024;i++){
     const u=(i-512)/448+offset;
     const phase=f*2.64*u+.34*k+t*.77+(v===1?3.21:v===2?2.74:v===3?-.84:.2);
     const j=i*18+(k+4)*2;
     wave[j]=amp*sin(phase)+.07*cos(phase*1.8+k*.46)+.147*k+.023*k*k*sin(phase+.31*k);
     if(v===2)wave[j]=.162*k+.21*sin(3.8*u+.83*k+.82*t)-.06*cos(2*u+t*.86);
     if(v===3)wave[j]=.134*k+.22*sin((1.13+1.12*k)*u+.36*k-1.15+.81*t);
     wave[j+1]=power*(.65+.29*cos(phase*1.53+t*.52));
    }
   }
  }
  function pulse(x,y,z){
   red=.006;green=.011;blue=.028;
   let i=Math.round((x+.1*z)*448+512)*18;
   for(let k=-4;k<=4;k++,i+=2){
    const d=y-wave[i]*(.28+.83*z);
    if(abs(d)>.64)continue;
    const crest=exp(-abs(d)*62),fold=exp(-abs(d)*5.55)*(d>0?.96:.12);
    const power=wave[i+1]*(1+.26*z);
    const light=power*(.085*exp(-abs(d)*3)+.96*fold+crest*.67),spark=power*crest*crest*.46;
    const s=k===0?.5:k>0?1:0;
    red+=spark+light*(v===1?.005:v===2?1-.98*s:v===3?.02+.98*s:.08+.73*s);
    green+=.88*spark+light*(v===1?.68+.32*s:v===2?.08+.6*s:v===3?.76-.21*s:.19-.10*s);
    blue+=spark+light*(v===1?.78+.12*s:v===2?.68+.32*s:v===3?.83-.64*s:1);
   }
  }
  const cutDirection=[0,.64,.66,-.69,-1.18][v];
  const planes=Array.from({length:6},()=>new Float32Array(6));
  function position(t){
   for(let j=0;j<6;j++){
    const data=planes[j];
    if(family==='signature'){
     const a=(v===1?[-.12,.63,.91,1.95,-.22,1.42]:[-.31,.35,.68,1.92,-.37,1.33])[j];
     const dip=(v===1?[.45,.36,.55,.69,.57,.42]:[.34,.79,.31,.61,.58,.4])[j];
     const nx=sin(a)*sqrt(1-dip*dip),ny=cos(a)*sqrt(1-dip*dip);
     const angle=atan2(-nx*cos(.22*t)-dip*sin(.22*t),ny);
     data.set([sin(angle),cos(angle),dip*cos(.22*t)-nx*sin(.22*t),[.949,.90,.87,.82,.72,.58][j]]);
    }else if(family==='crystal'){
     const a=cutDirection+.18*sin(v+j*6)+floor(j*.52)*1.22;
     const b=.19*t+.21*j*v;
     data.set([sin(a),cos(a),sin(b),cos(b),.24*sin(j*7+v)]);
    }
   }
  }
  function signature(x,y,z,t){
   const r=sqrt(x*x+y*y),h=sqrt(max(0,.23-r*r));
   const fire=sqrt((x-.045*sin(t))**2+(y+(v===1?.39:-.005))**2);
   const soft=.31*smooth(.76,1,abs(y))+.026*r+.09*exp(-abs(r-.91)*36);
   const lit=.29*exp(-3*fire),top=pow(max(0,.22*x-.85*y+.47*z),9);
   red=.011+lit+.57*soft+.38*top;green=.007+.46*lit+.6*soft+.39*top;blue=.025+.12*lit+.82*soft+.52*top;
   if(r<.48){
    const hot=.06+.59*exp(-13*h)+.88*exp(-abs(r-.47)*81);
    const cool=.5*smooth(.16,.44,y)*smooth(.15,.3,h)+.26*smooth(.25,.45,y+.12*h)+.18*exp(-32*h);
    const glint=.47*exp(-abs(h-.25-.4*x-.14*y)*60.);
    const key=pow(max(0,(-.44*x+.77*y+.46*h)/.48),12);
    red=red*.22+hot+cool+glint+.48*key;
    green=green*.22+hot*.5+cool*1.07+.58*glint+.52*key;
    blue=blue*.22+hot*.18+cool*1.32+.31*glint+.78*key;
   }
   const ring=exp(-abs(r-.77)*51)*smooth(.31,.67,abs(y)),sky=smooth(.49,.90,y)*smooth(.12,.78,z);
   const rim=.47*exp(-abs(r-.46)*50);
   red+=.46*ring+.33*sky+rim;green+=.43*ring+.45*sky+.46*rim;blue+=.65*ring+.64*sky+.12*rim;
   for(let j=5;j>=0;j--){
    const a=planes[j],u=a[1]*x+a[0]*y,b=a[1]*y-a[0]*x,k=max(.028,abs(a[2]));
    const m=b/k,l=sqrt(u*u+m*m),d=(l-a[3])*max(.035,l)/max(.035,sqrt(u*u+m*m/(k*k)));
    if(abs(d)>.12)continue;
    const w=j===0?.055:j===1?.021:.006,near=b*a[2]<=0?1:r<.47?.21:.73;
    const mask=near*(1-smooth(w,w+.011,abs(d))),lamp=.52+.46*sin(j+u*6+b*4+t*.44);
    const edge=exp(-abs(d+w*.55)*150)+exp(-abs(d-w*.8)*180);
    const light=(.045+lamp*.21+edge*(.42+lamp*1.52))*mask+(.028+.78*lamp**12)*exp(-abs(d)*50)*near;
    red=red*(1-mask)+.87*light;green=green*(1-mask)+(j<2?.74:.5)*light;blue=blue*(1-mask)+(j<2?.80:.33)*light;
   }
   const gold=(v===2?.22:.02)*exp(-2*fire)+.9*exp(-5*fire)+1.2*exp(-13*fire);
   const glow=1.4*exp(-128*fire*fire);
   red+=gold+glow;green+=.46*gold+.91*glow;blue+=.12*gold+.63*glow;
  }
  let cutCos=1,cutSin=0;
  function slabMask(d,w){
   return smooth(-.006,.006,d+w)*(1-smooth(-.006,.006,d-w));
  }
  function bevelLight(d){
   return smooth(-.008,.008,d)*(1-smooth(.02,.24,d));
  }
  function crystal(x,y,z){
   const f=.69*z-sqrt(1-.69*.69*(1-z*z)),chord=2*(.69*z-f),rim=(1-z)**1.3;
   red=.02;green=.042;blue=.09;
   for(let j=0;j<5;j++){
    const a=planes[j],step=chord*(.03+j*.206);
    const tx=x*(1+f*step),ty=y*(1+f*step),tz=z+step*(z*f-.69);
    const rx=tx*a[3]+tz*a[2],rz=tz*a[3]-tx*a[2];
    const qx=rx*a[1]+ty*a[0],qy=ty*a[1]-rx*a[0],along=qy+.14*rz;
    const side=fract((qx+.16*qy+a[4]*rz+.35*j+.28*v)/1.37)*1.37-.685;
    const end=fract((along+side*.5+j*.73)/1.83)*1.83-.915;
    const cut=max(abs(side)-.48,abs(end)-.79),face=side+.36*end+.32*rz;
    const glare=face>.18?smooth(.18,.59,face)*(.49+.52*sin(j*12+v+along*3)):0;
    const lit=cut<.065?smooth(.03,.48,abs(face-.08))*(.53+.46*cos(4*along+j)):0;
    const weight=.91-.18*j,blend=weight*mix(.18,.82,smooth(-.008,.008,-cut));
    const plane=(cut<0?.025+.62*lit+.74*glare:.024)*(side<-.21+.32*end?.22:1)+(side>.4-.32*end?.5*(.5+.5*cos(7*side+along+3*v+j)):0);
    const edge=abs(cut)<.055?weight*(.18+.49*lit)*exp(-abs(cut)*106):0,flash=side-.29*end+.09*rz+.04*j;
    const band=(j===0||j===2)?(.02+.54*smooth(.05,.81,along)+.36*rim)*(1-smooth(.048,.24,flash)):0;
    const prism=.014+.097*rim;
    red=mix(red,plane*.7,blend)+edge+band*smooth(0,.012,flash-prism);
    green=mix(green,plane*.78,blend)+.56*edge+band*smooth(0,.012,flash);
    blue=mix(blue,plane,blend)+.22*edge+band*smooth(0,.012,flash+prism);
   }
   const across=cutCos*x+cutSin*y,along=cutCos*y-cutSin*x;
   const intercept=v===1?.14:v===2?-.18:v===3?.26:-.27;
   const plane=across+.18*along+.17*z-intercept,width=.33+.14*along;
   const shift=.075+(1-z)**2;
   const pane=.037+1.19*abs(along-.16*plane)**3+.51*smooth(.05,.58,plane+.21*along);
   const bevel=abs(along+.26*across)-.71+.16*across-.18*z;
   const light=smooth(.18,.83,abs(plane-.16*along)),power=.12+.78*light;
   const key=smooth(.66,.95,abs(y))*(.08+.33*light);
   const edge=exp(-abs(abs(plane)-width)*170)*.75,tip=exp(-abs(bevel)*130);
   red=mix(red*1.14,pane*.66,.58*slabMask(plane+.086*shift,width))+edge+.96*tip+.64*key+power*bevelLight(bevel+.037*(1.18-z));
   green=mix(green*1.14,pane*.78,.58*slabMask(plane,width))+.59*edge+.61*tip+.76*key+power*bevelLight(bevel);
   blue=mix(blue*1.14,pane,.58*slabMask(plane-.067*shift,width))+.14*edge+.26*tip+key+power*bevelLight(bevel-.048*(1.18-z));
   const streak=plane+(v===2?-.17:.20)*along+(v===2?-.35:.17);
   const flux=smooth(-.37,.61,(v===1?-1:1)*along+.33*z)*(1-smooth(0,.39,streak));
   red+=.78*flux*smooth(-.009,.009,streak+.058*(1.13-z));
   green+=.87*flux*smooth(-.009,.009,streak);
   blue+=flux*smooth(-.009,.009,streak-.052*(1.13-z));
  }
  function custom(x,y,z,t){
   const a=x*cos(.21*t)+z*sin(.21*t),b=z*cos(.21*t)-x*sin(.21*t);
   if(v===4){
    const u=atan2(a,b),w=asin(y),sy=5.1*(w*cos(.56)-u*sin(.56));
    const dx=fract(5.1*(u*cos(.56)+w*sin(.56))+.5*floor(sy))-.5,dy=fract(sy)-.5;
    const nx=x+.93*dx,ny=y+.93*dy,scale=1/sqrt(nx*nx+ny*ny+z*z);
    const l=max(0,(-.48*nx+.85*ny+.3*z)*scale*.98),m=max(0,(.77*nx-.85*ny+.15*z)*scale*.865);
    const edge=exp(-abs(.47-sqrt(dx*dx+dy*dy))*25),spark=1.7*(l**35+m**44);
    red=.072+.047*x+.28*l**6+m**7+.17*edge+.91*spark;
    green=.017+.44*l**6+.04*m**7+.08*edge+.83*spark;
    blue=.155+l**6+.76*m**7+.27*edge+spark;
    return;
   }
   const wave=sin(a*5+sin(4*y))+cos(4*y+b*3)+.48*sin(a*8-y*6+b*4);
   const h=v===1?wave+.21*sin(7*a+11*y+4*b):y*6+sin(4*a+b*2)+.57*wave+.15*sin(a*11+y*6);
   const lines=1-smooth(.012,.24,abs(fract(h*(v===1?3.2:2.25))-.5));
   const gloss=.12+.88*abs(sin(wave*1.19+b*1.8))**5;
   if(v===1){
    const l=(.028+lines*.78)*gloss;red=.013+.71*l;green=.017+.78*l;blue=.029+.92*l;
   }else{
    const crest=exp(-abs(h+.13*sin(a*15))*1.65),l=lines*(.13+.74*gloss)+crest*1.14;
    red=.065+.51*l+.96*crest*(.29+lines);green=.01+.045*l+.7*crest*(.29+lines);blue=.16+l+crest*(.29+lines);
   }
  }
  const shade={vortex,pulse,signature,crystal,custom}[family];
  return t=>{
   if(wave)prepareWave(t);
   else position(t);
   if(family==='crystal'){
    const angle=cutDirection+.19*t;
    cutCos=cos(angle);cutSin=sin(angle);
   }
   for(let i=0;i<count;i++){
    shade(cx[i],cy[i],cz[i],t);
    const p=indices[i],shine=keys[i];
    pixels[p]=255*(red+.52*shine);pixels[p+1]=255*(green+.67*shine);pixels[p+2]=255*(blue+.94*shine);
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

 // Original panorama for the Custom photo example. Keep this illustration
 // out of localStorage, separate from the user's JPEG and its mapping.
 let landscape;
 function sunset(){
  if(landscape)return landscape;
  const cv=document.createElement('canvas');cv.width=1024;cv.height=512;
  const g=cv.getContext('2d');
  const gradient=g.createLinearGradient(0,0,0,512);
  for(const [at,tint] of [[0,'#142453'],[.29,'#477dc8'],[.4,'#f68f86'],[.49,'#ffd57a'],[.54,'#e96253'],[1,'#080d21']])gradient.addColorStop(at,tint);
  g.fillStyle=gradient;g.fillRect(0,0,1024,512);
  let seed=37;
  function random(){return (seed=seed*16807%2147483647)/2147483647}
  function polygon(fill,points){
   g.fillStyle=fill;g.beginPath();for(const p of points)g.lineTo(...p);g.closePath();g.fill();
  }
  for(let i=0;i<36;i++){
   const x=random()*1024,y=113+random()*117;
   polygon('#ffbbb272',[[x,y],[x+28,y-8],[x+37,y-5],[x+43,y-10],[x+86,y]]);
  }
  g.fillStyle='#fff7b7';g.beginPath();g.arc(603,244,15,0,tau);g.fill();
  for(const [layer,tint] of ['#785486','#483f77','#252c52','#12182c'].entries()){
   const points=[[0,512]];
   for(let x=0;x<=1024;x+=4){
    const peak=max(0,1-abs(x-428)/107);
    const y=258+23*layer-peak*(layer===2?129:56)-32*sin(x*.034+layer)-11*sin(.097*x)-10*random();
    points.push([x,y]);
   }
   polygon(tint,[...points,[1024,512]]);
   if(layer===2)polygon('#59446a',[[428,points[108][1]],[486,275],[440,236],[449,234]]);
  }
  const river=(w,color)=>{
   const left=[],right=[];
   for(let i=0;i<219;i++){
    const x=524+(.39*i+10)*sin(i*.044),width=w*(1+i*.073);
    left.push([x-width,294+i]);right.push([x+width,294+i]);
   }
   polygon(color,left.concat(right.reverse()));
  };
  river(4,'#f18872');river(3.5,'#3d5279');river(1.6,'#68799a');
  landscape=cv.toDataURL('image/jpeg',.94);return landscape;
 }
 // Each family compiles only its own optical model. All positions below
 // are in units of the glass envelope's radius, with +z toward the viewer.
 const optics={
  vortex:`
 vec3 field(vec3 p,float v,float t){
   vec2 a=p.xy-vec2(.04*sin(v*4.),v==3.?.03:-.14)*p.z;
   float r=length(a),phi=atan(a.y,a.x+.00001);
   float direction=v==2.||v==4.?-1.:1.;
   float curl=phi*direction+(v==1.?2.55:v==3.?1.72:2.04)*log(.075+r)+.58*p.z-t*.36;
   curl+=v==2.?1.26:0.;
   float flow=2.*curl+.25*sin(3.*phi+t+r*5.);
   float w=sin(flow)+.17*sin(5.*curl+7.*r-t)+.07*cos(11.*curl-14.*r);
   w+=.12*sin(curl*8.+9.*p.z)+.046*cos(29.*p.x+11.*p.y+3.*flow)+.023*sin(47.*p.y-19.*p.x);
   float strands=sin(13.*w+r*9.+1.9*sin(5.*curl+10.*r));
   float dust=sin(37.*a.x+flow)*sin(43.*a.y+r*19.);
   float hot=pow(.5+.5*cos(flow+.16+strands*.15),12.)*exp(-18.*pow(abs(r-(v==3.?.53:.19)),2.));
   float knots=pow(.5+.5*sin(3.*curl+12.*r),4.);
   float line=exp(-abs(w)*21.)+.32*exp(-abs(w+.21)*32.);
   float light=(.23+.83*knots)*(.12+.30*strands*strands+1.55*line)*exp(-abs(w)*1.9);
   light+=.18*pow(.5+.5*strands,14.)*knots+.14*pow(max(0.,dust),16.);
   light+=exp(-abs(strands-.35)*8.)*.21*knots+.49*exp(-abs(.43+w)*7.)*knots;
   light+=.3*exp(-abs(w-.47)*10.)*smoothstep(.46,1.,p.y);
   light+=.48*exp(-abs(w+.17)*15.)*smoothstep(.44,.72,r)+.28*exp(-abs(w-.82)*17.)*knots;
   float flare=exp(-12.*abs(w+.37))*smoothstep(.14,.54,r);
   light+=flare*(.25+.65*knots);
   vec2 focus=v==1.?vec2(.39,.91):v==2.?vec2(.6,.56):v==3.?vec2(-.53,.28):vec2(.59,.27);
   float spot=length(a-focus);
   light+=.85*exp(-10.*spot)+.26*exp(-5.*spot);
   float core=v==3.?0.:exp(-12.*r);
   vec3 tint=v==1.?vec3(.19,.39,1.):v==2.?mix(vec3(.33,.14,1.),vec3(1.,.06,.67),smoothstep(-.45,.45,sin(curl+r))):v==3.?vec3(.007,.80,1.):vec3(.63,.12,1.);
   float ring=pow(1.-p.z,2.);
   return vec3(.013,.019,.046)+tint*(.026+.17*ring+light+hot*.97+core*2.)
    +vec3(.88,.91,1.)*(light*light*.42+hot*hot*.56+core*1.32);
 }`,
  pulse:`
 vec3 field(vec3 p,float v,float t){
   vec3 c=vec3(.006,.011,.028);
   for(int i=0;i<9;i++){
    float k=float(i)-4.,depth=k*.21;
    float x=p.x+.23*depth*sin(t*.29)+p.z*.1;
    float f=v==1.?-1.14:v==2.?1.12:v==3.?.85:1.36;
    float phase=f*2.64*x+.34*k+t*.77+(v==1.?3.21:v==2.?2.74:v==3.?-.84:.2);
    float amp=.25+.053*sin(t*1.3+k);
    float center=amp*sin(phase)+.07*cos(phase*1.8+k*.46)+.147*k+.023*k*k*sin(phase+.31*k);
    if(v==2.)center=.162*k+.21*sin(3.8*x+.83*k+.82*t)-.06*cos(2.*x+t*.86);
    if(v==3.)center=.134*k+.22*sin((1.13+1.12*k)*x+.36*k-1.15+.81*t);
    float d=p.y-center*(.28+.83*p.z)+.034*sin(5.*p.z+k+v);
    float crest=exp(-abs(d)*62.),fold=exp(-abs(d)*5.55)*(d>0.?.96:.12);
    float focus=v==1.?abs(k):min(abs(k-2.),abs(k+2.));
    float power=(.16+.89*exp(-focus*2.))* (.65+.29*cos(phase*1.53+t*.52)+.18*p.z);
    vec3 a=v==1.?vec3(0.,.68,.78):v==2.?vec3(1.,.08,.68):v==3.?vec3(.02,.76,.83):vec3(.08,.19,1.);
    vec3 b=v==1.?vec3(.005,1.,.90):v==2.?vec3(.02,.68,1.):v==3.?vec3(1.,.55,.19):vec3(.81,.09,1.);
    vec3 color=mix(a,b,smoothstep(-1.,1.,k));
    c+=power*(color*(.085*exp(-abs(d)*3.)+.96*fold+crest*.67)+vec3(.96,.88,1.)*crest*crest*.46);
   }
   vec3 glass=v==1.?vec3(.0,.78,.97):v==2.?vec3(.61,.23,.94):v==3.?vec3(.97,.53,.25):vec3(.65,.16,1.);
   return c+glass*(.24*exp(-15.*p.z)+.074*exp(-abs(p.z-.37)*42.)+.051*pow(1.-p.z,2.));
 }`,
  crystal:`
 // Refract the view across the front and back boundaries, then intersect
 // differently cut planes along that chord. Offset the spectral edges.
 vec3 field(vec3 p,float v,float t){
   vec3 ray=refract(vec3(0.,0.,-1.),p,.69);
   vec3 exitP=p-2.*dot(p,ray)*ray;
   vec3 col=vec3(.02,.042,.09);
   float rot0=v==1.?.64:v==2.?.66:v==3.?-.69:-1.18;
   for(int j=0;j<5;j++){
    float k=float(j);
    vec3 q=mix(p,exitP,.03+k*.206);
    q.xz=rot(.19*t+.21*k*v)*q.xz;
    q.xy=rot(rot0+.18*sin(v+k*6.)+floor(k*.52)*1.22)*q.xy;
    // Parallel cut planes clipped by oblique end facets.
    float slope=.24*sin(k*7.+v);
    float across=q.x+.16*q.y+slope*q.z;
    float along=q.y+.14*q.z;
    float side=mod(across+.35*k+.28*v,1.37)-.685;
    float end=mod(along+side*.5+k*.73,1.83)-.915;
    float cut=max(abs(side)-.48,abs(end)-.79);
    float face=side+.36*end+.32*q.z;
    float dispersion=.003+.031*(1.-p.z)+.007*abs(face);
    float glare=smoothstep(.18,.59,face)*(.49+.52*sin(k*12.+v+along*3.));
    float lit=smoothstep(.03,.48,abs(face-.08))*(.53+.46*cos(4.*along+k));
    vec3 band=smoothstep(vec3(-.009),vec3(.009),vec3(-cut)+dispersion*vec3(-1.,-.15,.76));
    vec3 shine=vec3(.7,.78,1.)*(.025+lit*.62+glare*.74);
    float slopeLight=.5+.5*cos(7.*side+along+3.*v+k);
    vec3 plane=mix(vec3(.008,.018,.046),shine,band);
    if(side<-.21+.32*end)plane*=.22;
    if(side>.4-.32*end)plane+=vec3(.43,.49,.68)*slopeLight;
    vec3 edge=exp(-abs(vec3(cut)+vec3(.008,.0,-.012))*vec3(141.,131.,105.));
    float rim=pow(1.-p.z,1.3);
    float weight=.91-.18*k;
    col=mix(col,plane,weight*mix(.18,.82,smoothstep(-.008,.008,-cut)));
    vec3 spectrum=vec3(band.g-band.r,.18*(band.b-band.r),band.b-band.g);
    float bright=pow(lit,3.)*smoothstep(-.23,.37,side);
    col+=weight*(edge*vec3(.97,.56,.22)*(.12+.37*lit)+spectrum*(.15+.61*glare+2.27*rim));
    col+=vec3(.86,.93,1.)*bright*.19;
    col+=vec3(1.,.64,.19)*exp(-abs(side+.22-.32*end)*132.)*(.25+.53*rim);
    float diagonal=side-.21*end+.16;
    vec3 streak=smoothstep(vec3(-.005),vec3(.005),vec3(diagonal)+vec3(.048,.005,-.035)*(.18+rim));
    col+=streak*(1.-smoothstep(.0,.24,diagonal))*(.03+.65*rim+.53*glare)*weight;
    if(j==0||j==2){
      float facet=side-.29*end+.09*q.z;
      float line=facet+.04*k;
      float fringe=.014+.097*rim;
      vec3 flash=smoothstep(vec3(.0),vec3(.012),vec3(line)+fringe*vec3(1.,.0,-1.));
      col+=flash.bgr*(1.-smoothstep(.048,.24,line))*(.02+.54*smoothstep(.05,.81,along)+.36*rim);
    }
   }
   // A broad tilted cleavage plane. Refraction separates the three
   // wavelengths most strongly near grazing incidence and at the tips.
   vec2 cut=rot(rot0+.19*t)*p.xy;
   float rim=1.-p.z;
   float intercept=v==1.?.14:v==2.?-.18:v==3.?.26:-.27;
   float plane=cut.x+.18*cut.y+.17*p.z-intercept;
   float width=.33+.14*cut.y;
   vec3 band=vec3(plane)+vec3(.086,.0,-.067)*(.075+rim*rim);
   vec3 mask=smoothstep(vec3(-.006),vec3(.006),band+width)*(1.-smoothstep(vec3(-.006),vec3(.006),band-width));
   float lamp=pow(abs(cut.y-.16*plane),3.);
   vec3 pane=vec3(.66,.78,1.)*(.037+1.19*lamp+.51*smoothstep(.05,.58,plane+.21*cut.y));
   col=mix(col*1.14,pane,mask*.58);
   col+=vec3(1.,.59,.14)*exp(-abs(abs(plane)-width)*170.)*.75;
   // A long reflected strip clipped by the opposite face.
   float streak=plane+(v==2.?-.17:.20)*cut.y+(v==2.?-.35:.17);
   float flux=smoothstep(-.37,.61,(v==1.?-1.:1.)*cut.y+.33*p.z);
   vec3 split=vec3(streak)+vec3(.058,.0,-.052)*(.13+rim);
   col+=vec3(.78,.87,1.)*flux*smoothstep(vec3(-.009),vec3(.009),split)*(1.-smoothstep(.0,.39,streak));
   // Two bevels on the far side catch the light through the slab.
   float bevel=abs(cut.y+.26*cut.x)-.71+.16*cut.x-.18*p.z;
   float light=smoothstep(.18,.83,abs(plane-.16*cut.y));
   vec3 edge=vec3(bevel)+vec3(.037,.0,-.048)*(.18+rim);
   col+=(.12+.78*light)*smoothstep(vec3(-.008),vec3(.008),edge)*(1.-smoothstep(vec3(.02),vec3(.24),edge));
   col+=exp(-abs(bevel)*130.)*vec3(.96,.61,.26);
   col+=vec3(.64,.76,1.)*smoothstep(.66,.95,abs(p.y))*(.08+.33*light);
   return col;
 }`,
  signature:`
 // Project an orbit's two axes and recover its pupil depth. The back arc
 // remains visible through glass but is attenuated behind the inner globe.
 vec3 field(vec3 p,float v,float t){
   float r=length(p.xy),h=sqrt(max(0.,.23-r*r));
   vec3 gold=vec3(1.,.46,.12);
   vec2 focus=vec2(.045*sin(t),v==1.?-.39:.005);
   float fire=length(p.xy-focus);
   vec3 c=vec3(.011,.007,.025)+gold*.29*exp(-3.*fire);
   c+=vec3(.57,.6,.82)*(.31*smoothstep(.76,1.,abs(p.y))+.026*r+.09*exp(-abs(r-.91)*36.));
   c+=vec3(.38,.39,.52)*pow(max(0.,dot(p,vec3(.22,-.85,.47))),9.);
   if(r<.48){
    c*=.22;
    float glint=exp(-abs(h-.25-.4*p.x-.14*p.y)*60.);
    c+=vec3(.98,.58,.31)*glint*.47;
    c+=vec3(.48,.52,.78)*pow(max(0.,dot(vec3(p.xy,h),vec3(-.44,.77,.46))/.48),12.);
    c+=vec3(.89,.54,.34)*exp(-abs(r-.47)*81.)+vec3(.5,.53,.74)*smoothstep(.16,.44,p.y)*smoothstep(.15,.3,h);
    c+=vec3(.51,.58,.75)*(.49*smoothstep(.25,.45,p.y+.12*h)+.33*exp(-32.*h));
    c+=gold*(.06+.59*exp(-13.*h));
   }
   c+=vec3(.52,.58,.86)*exp(-abs(r-.975)*63.);
   c+=vec3(.46,.43,.65)*exp(-abs(r-.77)*51.)*smoothstep(.31,.67,abs(p.y));
   c+=vec3(.33,.45,.64)*smoothstep(.49,.90,p.y)*smoothstep(.12,.78,p.z);
   c+=gold*.47*exp(-abs(r-.46)*50.);
   for(int j=5;j>=0;j--){
    float k=float(j),spin=t*.22;
    float a=(j==0?-.12:j==1?.63:j==2?.91:j==3?1.95:j==4?-.22:1.42);
    if(v==2.)a=j==0?-.31:j==1?.35:j==2?.68:j==3?1.92:j==4?-.37:1.33;
    float dip=j==0?.45:j==1?.36:j==2?.55:j==3?.64:j==4?.57:.42;
    if(v==2.)dip=j==0?.34:j==1?.79:j==2?.31:j==3?.61:j==4?.58:.4;
    float rad=j==0?.949:j==1?.90:j==2?.87:j==3?.82:j==4?.72:.58;
    vec3 n=vec3(sin(a),cos(a),0.)*sqrt(1.-dip*dip);n.z=dip;
    n.xz=rot(spin)*n.xz;
    vec2 q=rot(atan(-n.x,n.y))*p.xy;
    float ratio=max(.028,abs(n.z));
    vec2 u=vec2(q.x,q.y/ratio);
    float d=(length(u)-rad)*max(.035,length(u))/max(.035,length(vec2(u.x,u.y/ratio)));
    float nearArc=step(0.,-q.y*n.z);
    float w=j==0?.055:j==1?.021:.006;
    float mask=1.-smoothstep(w,w+.011,abs(d));
    float l=clamp(.52+.46*sin(k+q.x*6.+q.y*4.+spin*2.),.0,1.);
    float occ=mix(r<.47?.21:.73,1.,nearArc);
    vec3 metal=mix(vec3(.89,.44,.22),vec3(.83,.85,1.),j<2?.73:.13);
    float edge=exp(-abs(d+w*.55)*150.)+exp(-abs(d-w*.8)*180.);
    c=mix(c,metal*(.045+l*.21+edge*(.42+l*1.52)),mask*occ);
    c+=metal*(.028+.78*pow(l,12.))*exp(-abs(d)*50.)*occ;
   }
   c+=gold*(v==2.?.22:.02)*exp(-2.*fire);
   c+=gold*(.9*exp(-5.*fire)+1.2*exp(-13.*fire))+vec3(1.,.91,.63)*1.4*exp(-128.*fire*fire);
   return c;
 }`,
  custom:`
 vec3 field(vec3 p,float v,float t){
   vec3 q=p;q.xz=rot(.21*t)*q.xz;
   vec2 uv=vec2(atan(q.x,q.z),asin(clamp(q.y,-1.,1.)));
   if(v==4.){
    vec2 cell=rot(.56)*uv*vec2(5.1,5.1);
    cell.x+=.5*mod(floor(cell.y),2.);
    vec2 b=fract(cell)-.5;
    vec3 n=normalize(p+vec3(b*.93,0.));
    float a=exp(-abs(.47-length(b))*25.);
    float l=max(0.,dot(n,normalize(vec3(-.48,.85,.3))));
    float m=max(0.,dot(n,normalize(vec3(.77,-.85,.15))));
    vec3 col=mix(vec3(.026,.029,.16),vec3(.12,.004,.15),.5+.5*p.x);
    col+=vec3(.28,.44,1.)*(pow(l,6.)+.18*a)+vec3(1.,.04,.76)*(pow(m,7.)+.12*a);
    return col+vec3(.91,.83,1.)*(pow(l,35.)+pow(m,44.))*1.7;
   }
   float z=sin(q.x*5.+sin(4.*q.y))+cos(4.*q.y+q.z*3.)+.48*sin(q.x*8.-q.y*6.+q.z*4.);
   float h=v==1.?z+.21*sin(7.*q.x+11.*q.y+4.*q.z):q.y*6.+sin(4.*q.x+q.z*2.)+.57*z+.15*sin(q.x*11.+q.y*6.);
   float f=abs(fract(h*(v==1.?3.2:2.25))-.5);
   float lines=1.-smoothstep(.012,.24,f);
   float crest=exp(-abs(h+.13*sin(q.x*15.))*1.65);
   float gloss=.12+.88*pow(abs(sin(z*1.19+q.z*1.8)),5.);
   if(v==1.)return vec3(.013,.017,.029)+vec3(.71,.78,.92)*(.028+lines*.78)*gloss;
   return vec3(.065,.01,.16)+vec3(.51,.045,1.)*(lines*(.13+.74*gloss)+crest*1.14)+vec3(.96,.7,1.)*crest*(.29+lines);
 }`
 };
 function opticalShader(family){
  return `
 precision highp float;
 uniform vec2 resolution;
 uniform float time,variant;
 mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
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
   color+=mix(tint,vec3(.64,.73,.93),.51)*fresnel;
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
   let render,hp,tex=null;
   if(mesh)render=prepareMesh(gl,program,kind);
   else{
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
   const loc=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
   const res=gl.getUniformLocation(program,'resolution'),tm=gl.getUniformLocation(program,'time');hp=gl.getUniformLocation(program,'hasPhoto');
   if(optical)gl.uniform1f(gl.getUniformLocation(program,'variant'),optical[1]);
   else gl.uniform1i(gl.getUniformLocation(program,'material'),Math.max(0,kinds.indexOf(kind)));
   if(kind==='custom')gl.uniform1i(gl.getUniformLocation(program,'mapping'),uvMode(host));
   gl.uniform1i(hp,0);
   if(!optical){
   tex=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   gl.uniform1i(gl.getUniformLocation(program,'photo'),0);
   }
   render=time=>{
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
   if(kind==='custom'&&src){const image=new Image();image.onload=()=>{if(mounts.get(host)?.wake!==wake)return;gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);const limit=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));const scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));let source=image;if(scale<1){source=document.createElement('canvas');source.width=Math.max(1,Math.floor(image.naturalWidth*scale));source.height=Math.max(1,Math.floor(image.naturalHeight*scale));const ctx=source.getContext('2d');if(!ctx)return;ctx.drawImage(image,0,0,source.width,source.height)}gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);if(gl.getError()===gl.NO_ERROR){gl.uniform1i(hp,1);wake()}};image.src=src}
   canvas.addEventListener('webglcontextlost',lost,{once:true});
   return true;
 }

 // Keep the original equirectangular UV as default. The extra modes
 // transform the sampling coordinates and never write into the photo.
 function photoSphere(canvas,photo,uv){
  const g=canvas.getContext('2d'),frame=g.createImageData(N,N),d=frame.data;
  const radius=N*.447,stride=N*N;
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
  if(kind==='custom3'){kind='custom';src=sunset()}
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
   const {cleanup,wake}=animate(host,canvas,optical?softwareOptics(canvas,optical):softwareMesh(canvas,kind.replace(/Classic$/,'')),()=>{});
   mounts.set(host,{kind,src,canvas,cleanup,wake,uv:kind==='custom'?uvMode(host):0});return;
  }
  if(kind==='custom'&&src){
   let texture;
   const {cleanup,wake}=animate(host,canvas,t=>texture?.(t),()=>{texture=null});
   mounts.set(host,{kind,src,canvas,cleanup,wake,uv});
   photoPixels(src).then(photo=>{
    if(mounts.get(host)?.canvas!==canvas)return;
    texture=photoSphere(canvas,photo,uv);wake();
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
