// HK 416 A7 • BURNER animation on r4m's mesh. See HK416-CREDITS.txt.
// Keep slot 7 timing and ballistics. Each of these ranges starts and ends at a neutral hold.
import * as T from 'three';
import {mergeGeometries} from './vendor/jsm/utils/BufferGeometryUtils.js';
const V=(...a)=>new T.Vector3(...a);
// The authored lens centre is y=159.334, rear pane z=77.215. The mount straddles the rail.
const scale=.294, forward=.066, axisHeight=.032 + (159.334-24.8)*scale*.001;
const rear=forward-.001*77.215*scale;
export function hkView(){
 return {gun:'HK416_receiver',bone:'ARMA_043',drawTime:.42,scale:1/2.4079,
  camOff:V(-.023,-.109,.118),ads:V(),flash:.04,adsEye:true,
  hip:{p:[.03,-.012,.139],r:[.03,.167,-.072]},
  still:['Scene',240/30],anims:{},inspectTime:4.2,
  slice:{fps:30,full:true,clips:{draw:[[9,52]],inspect:[[68,239]],reload:[[250,428]],reloadFull:[[450,649]],shoot:[[661,675]]}},
  irons:{node:'ARMA_043',rear:[axisHeight,rear,0],front:[axisHeight,.098,0],eye:.142},
  adsCut:'rear',adsCutOff:-.078,hk:true,
  lens:{deg:2.85},matTune:{mats:['HK416_receiver'],color:[.83,.86,.88],rough:[.21,.64]}
 };
}
function sideModule(vm){
 // Local axes across, up, back. Dimensions in model millimetres.
 const root=new T.Group();root.name='SF Handguard';
 root.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V(0,0,-1),V(1,0,0),V(0,-1,0)));
 root.scale.setScalar(.001);root.position.set(.065,.065,0);vm.gunBone.add(root);
 const groups=new Map();
 let sideMount=false;
 function add(mat,g,x,y,z,axis='z'){
  if(axis==='x')g.rotateY(Math.PI/2);
  if(axis==='y')g.rotateX(-Math.PI/2);
  g.translate(x,y,z);
  if(sideMount)g.translate(0,53,0).rotateZ(Math.PI/2).translate(0,-65,-27);
  if(!groups.has(mat))groups.set(mat,[]);
  groups.get(mat).push(g.index?g.toNonIndexed():g);
 }
 const oxide=0x363a3f,alloy=0x70747a,rubber=0x17191c,body=0x292d32;
 function turned(mat,x,y,z,profile,axis='z',n=48){
  const geo=new T.LatheGeometry(profile.map(([h,r])=>new T.Vector2(r,h)),n);
  add(mat,geo.rotateX(Math.PI/2),x,y,z,axis);
 }
 function knob(mat,x,y,z,r,h,axis='z',n=32){
  turned(mat,x,y,z,[[0,0],[0,r*.89],[h*.14,r],[h*.83,r],[h,r*.89],[h,0]],axis,n);
 }
 function block(mat,x,y,z,w,h,d,b=.6){
  const a=w*.5,c=h*.5,m=new T.Shape();
  m.moveTo(-a+b,-c);for(const [u,v] of [[a-b,-c],[a,-c+b],[a,c-b],[a-b,c],[-a+b,c],[-a,c-b],[-a,-c+b]])m.lineTo(u,v);
  m.closePath();
  add(mat,new T.ExtrudeGeometry(m,{depth:d,bevelThickness:.22,bevelSize:.2,bevelSegments:1}),x,y,z-d/2);
 }
 // Compact accessory on the far section of the handguard. No beam or gameplay effect.
 sideMount=true;
 block(oxide,0,-29,-229,24,8,60,1.3);
 block(body,0,-21,-228,34,13,61,2.8);block(oxide,-6,-14,-224,14,2,28,1);
 knob(oxide,11,-19,-266,7.3,72);knob(rubber,11,-19,-195,6.6,4);
 knob(alloy,11,-19,-191,4.25,.6);knob(body,11,-19,-190.5,3.2,.6);
 knob(rubber,-7,-13,-229,5.2,2.1,'y',14);
 for(const z of [-249,-211])knob(alloy,-13,-15,z,1.65,1,'y',6);
 sideMount=false;
 // Pressure pad and cable lie against the rail, below the optical window.
 block(rubber,0,-31,-207,15,4,53,1.2);
 for(let i=0;i<9;i++)block(oxide,0,-28.8,-224+i*4,12,1,1,.21);
 const cord=new T.CatmullRomCurve3([V(-34,-54,-217),V(-32,-53,-202),V(-22,-43,-179),V(-11,-33,-170),V(0,-31,-175),V(0,-31,-182)]);
 add(rubber,new T.TubeGeometry(cord,20,1.45,8,false),0,0,0);
 for(const [color,geos] of groups){
  const m=new T.MeshStandardMaterial({color,metalness:color===rubber?.12:.82,roughness:color===rubber?.54:color===alloy?.27:.33,side:T.DoubleSide});
  m.name='HK416_trim';const mesh=new T.Mesh(mergeGeometries(geos),m);mesh.frustumCulled=false;root.add(mesh);
 }
}

// The glass is view dependent. Fade the coating on axis, never darken the target.
function coatedGlass(){
 return new T.ShaderMaterial({
  uniforms:{aim:{value:0}}, transparent:true, side:T.DoubleSide, depthWrite:false,
  vertexShader:`
    varying vec3 eye, n; varying vec2 pane;
    void main(){
      vec4 p=modelViewMatrix*vec4(position,1.);
      eye=-p.xyz; n=normalMatrix*normal;
      pane=(position.xz-vec2(0.,1.59334))/vec2(.61,.473);
      gl_Position=projectionMatrix*p;
    }`,
  fragmentShader:`
    uniform float aim;
    varying vec3 eye,n; varying vec2 pane;
    void main(){
      vec3 v=normalize(eye);
      float d=abs(dot(v,normalize(n)));
      float angle=1.-smoothstep(.82,1.,d);
      float glint=smoothstep(.56,.95,reflect(-v,normalize(n)).y);
      float sweep=smoothstep(-.26,.79,pane.y+.38*pane.x+v.x*.85);
      vec3 film=mix(vec3(.022,.075,.12),vec3(.15,.31,.36),sweep);
      film=mix(film,vec3(.62,.33,.15),smoothstep(.58,1.04,pane.y-.26*pane.x+v.x*.58)*angle);
      film*=1.-.33*smoothstep(.53,1.,length(pane));
      film=mix(film,vec3(.95,.71,.43),glint*.48);
      gl_FragColor=vec4(film,mix(.093+.205*angle+.1*glint,.021,aim));
      #include <colorspace_fragment>
    }`
 });
}

// Use angular coordinates for a consistent, open-centred sight picture in every resolution.
function hologram(){
 return new T.ShaderMaterial({
  uniforms:{opacity:{value:0}},transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
  vertexShader:`
    varying vec2 p;
    void main(){
      p=uv*2.-1.;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader:`
    varying vec2 p;
    uniform float opacity;
    void main(){
      float r=length(p),w=max(fwidth(r)*.68,.009);
      float dotMask=1.-smoothstep(.087-w,.087+w,r);
      float gap=min(abs(p.x),abs(p.y));
      float ring=(1.-smoothstep(.019-w,.019+w,abs(r-.636)))*smoothstep(.07,.11,gap);
      float post=(1.-smoothstep(.018,.018+w,gap))*smoothstep(.55,.59,r)*(1.-smoothstep(.79,.84,r));
      float halo=.28*exp(-r*r*59.);
      float a=max(dotMask+halo,max(.73*ring,.88*post));
      gl_FragColor=vec4(1.,.11+.15*dotMask,.04,opacity*min(1.,a));
    }`
 });
}

// One atlas for all three rubber keys. The planes follow the slope of the rear panel.
function keyMarks(model){
 const c=document.createElement('canvas');c.width=768;c.height=256;
 const ctx=c.getContext('2d');ctx.strokeStyle=ctx.fillStyle='#e4dfd1';ctx.lineWidth=16;ctx.lineJoin='round';
 for(const i of [0,2]){
  const x=128+i*256,dy=i===0?1:-1;
  ctx.beginPath();ctx.moveTo(x-68,128-48*dy);ctx.lineTo(x,128+48*dy);
  ctx.lineTo(x+68,128-48*dy);ctx.stroke();
 }
 ctx.font='bold 124px sans-serif';ctx.textAlign='center';ctx.fillText('NV',384,172);
 const pieces=[];
 for(const [i,x,y,z,w] of [[0,-33,58.4,145.7,19],[1,0,82.3,141.55,20],[2,33,58.4,145.7,19]]){
  const g=new T.PlaneGeometry(w,w);
  const uv=g.attributes.uv;
  for(let k=0;k<uv.count;k++)uv.setX(k,(uv.getX(k)+i)/3);
  pieces.push(g.rotateX(-.168).translate(x,y,z));
 }
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
 const paint=new T.MeshBasicMaterial({map,transparent:true,opacity:.73,depthWrite:false});
 paint.name='HK416_ink';
 const keys=new T.Mesh(mergeGeometries(pieces),paint);
 keys.frustumCulled=false;model.add(keys);
}

export function hkSight(vm,optic){
 sideModule(vm);
 const mount=new T.Group();
 mount.name='HK416 Holographic';
 mount.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(V(0,0,-1),V(1,0,0),V(0,-1,0)));
 mount.position.set(axisHeight,forward,0);
 mount.scale.setScalar(.001);
 vm.gunBone.add(mount);
 const model=new T.Group();
 model.scale.setScalar(scale);
 model.position.y=-159.334*scale;
 model.add(optic); mount.add(model);keyMarks(model);
 optic.traverse(o=>{
  if(!o.isMesh)return;
  o.frustumCulled=false;
  if(o.material.name==='Lens'){
   o.material=coatedGlass();o.material.name='HK416_lens';o.renderOrder=1;
   vm.sightGlass=o;
  }else{
   const m=o.material;
   m.name='HK416_holo';
   m.color.setRGB(1.87,1.88,1.91);m.roughness=.75;m.metalness=.56;
   m.normalScale.setScalar(1.04);m.aoMapIntensity=.65;
  }
 });
 const mark=new T.Mesh(new T.PlaneGeometry(1,1),hologram());
 mark.position.z=77.215*scale;mark.renderOrder=999;mark.frustumCulled=false;mark.visible=false;
 mount.add(mark);vm.reticle=mark;
}
