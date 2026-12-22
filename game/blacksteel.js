export function mount(d,m){
 const T=d.THREE,v=d.FP.vms[1],sc=v.scene.getObjectByName('scope'),bolt=m.getObjectByName('Bolt');
 const vec=(...p)=>new T.Vector3(...p);
 v.scene.getObjectByName('sniper').traverse(o=>{if(o.isMesh&&o.material.name)o.visible=false});
 m.scale.setScalar(100);m.rotation.y=Math.PI;m.position.set(0,-10.1,-2.4);
 m.traverse(o=>{if(o.isMesh){o.frustumCulled=false;o.material.envMapIntensity=.6;}});
 sc.add(m);sc.updateWorldMatrix(true,true);
 const mag=m.getObjectByName('magaz_Riflemagazine_0') || m.children[0].children.find(o=>o.name.startsWith('magaz'));
 const magTrack=v.scene.getObjectByName('mag');
 if(mag && magTrack)magTrack.attach(mag);
// Optics use the same view-relative radiance as the game. Micrograin is UV-anchored.
d.vmLook();
const seen=new Set();
m.traverse(o=>{
 if(!o.isMesh)return;
 const mat=o.material;
 if(seen.has(mat))return;
 seen.add(mat);
 const baseCompile=mat.onBeforeCompile;
 const which=mat.name;
 const lens=which==='LensCoat', steel=which==='SteelSlide';
 if(lens)mat.envMapIntensity=.59;
 if(steel)mat.envMapIntensity=1.27;
 if(mat.normalMap)mat.normalScale.setScalar(.84);
 if(mat.aoMap)mat.aoMapIntensity=.78;
 const key=mat.customProgramCacheKey();
 mat.customProgramCacheKey=()=>key+'_m200_v2_'+(lens?'optic':mat.normalMap?(steel?'steel':'finish'):'solid');
 mat.onBeforeCompile=sh=>{
  baseCompile.call(mat,sh);
  if(!lens){
   sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>',`
    // Let polished surfaces retain sky colour without tinting all the dark parts.
    outgoingLight=mix(outgoingLight,vec3(dot(outgoingLight,vec3(.2126,.7152,.0722))),.25);
    outgoingLight+=diffuseColor.rgb*.041;
    // Broad sky and sharp horizon reflected only by smooth metal. Same rotation as the PMREM.
    float polish=smoothstep(.53,.94,metalnessFactor)*(1.-smoothstep(.19,.405,roughnessFactor));
    vec3 sight=normalize(vViewPosition);
    vec3 reflected=inverseTransformDirection(reflect(-sight,normal),uVmEnvView);
    float h=dot(reflected,normalize(vec3(.13,1.,.18)));
    float glossWidth=.022+roughnessFactor*.23+fwidth(h)*.45;
    float strip=exp(-pow(abs(h-.43)/glossWidth,2.));
    float sky=exp(-pow(abs(h-.54)*3.3,2.));
    float glancing=pow(1.-clamp(dot(normal,sight),0.,1.),3.);
    outgoingLight*=1.-.36*polish*exp(-pow(abs(h-.10)*6.,2.));
    outgoingLight+=polish*(.56+glancing)*(1.42*strip+.22*sky)*(diffuseColor.rgb+.045)*vec3(1.12,1.08,1.04);
    #include <opaque_fragment>`);
  }
  if(lens){
   sh.vertexShader='varying vec2 lensPx;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nlensPx=(position.xy-vec2(.00054,.10006))/.01945;');
   sh.fragmentShader='varying vec2 lensPx;\n'+sh.fragmentShader.replace('#include <opaque_fragment>',`
     float rr=clamp(length(lensPx),0.,1.);
     vec3 sight=normalize(vViewPosition);
     float facing=max(0.,dot(normal,sight));
     float rim=pow(1.-facing,1.3);
     vec3 film=mix(vec3(.001,.003,.006),vec3(.016,.009,.026),smoothstep(.2,.92,rr));
     float arc=exp(-pow(abs(lensPx.y-.46+sight.x*.53+rr*.21)*4.2,2.));
     outgoingLight=outgoingLight*(.46+rim)+film*(.55+rim)+vec3(.009,.024,.027)*arc;
     #ifdef ENVMAP_TYPE_CUBE_UV
       vec3 ray=reflect(-sight,normalize(normal+vec3(lensPx*.52,0.)));
       vec3 panorama=textureCubeUV(envMap,inverseTransformDirection(ray,uVmEnvView),.137).rgb;
       outgoingLight+=panorama*vec3(.115,.198,.22)*(.65+rim);
     #endif
     float ghost=length(lensPx+vec2(.08,.19)-sight.xy*.48);
     outgoingLight+=vec3(.08,.043,.019)*exp(-pow(abs(ghost-.77)*13.,2.))*smoothstep(.26,.86,lensPx.y+.42);
     outgoingLight*=1.-.88*smoothstep(.68,1.,rr);
     #include <opaque_fragment>`);
  } else if(mat.normalMap){
   sh.fragmentShader=sh.fragmentShader.replace('#include <normal_fragment_maps>',`
     #include <normal_fragment_maps>
     vec2 mp=vNormalMapUv*vec2(${steel?'720.,170.':'850.,850.'});
     float abrasion=texture2D(normalMap,mp*.011).r-.5;
     float grit=fract(52.982*fract(dot(floor(mp),vec2(.06711,.00583))))-.5;
     float atten=1.-smoothstep(.24,1.4,max(fwidth(mp.x),fwidth(mp.y)));
     float wear=smoothstep(.16,.39,length(texture2D(normalMap,vNormalMapUv).rg-.5));
     roughnessFactor=clamp(roughnessFactor+abrasion*.14+grit*.066*atten-.05*wear,.108,.72);
     diffuseColor.rgb*=1.+.42*abrasion+grit*.12*atten+wear*.40;
   `);
  }
 };
 mat.needsUpdate=true;
});

 const muzzle=v.gunBone.worldToLocal(m.localToWorld(vec(0,.034,-.875)));
 v.flash.position.copy(muzzle);v.flame?.position.copy(muzzle);v.smokeL.copy(muzzle);
 const step=(x,a,b)=>{let h=T.MathUtils.clamp((x-a)/(b-a),0,1);return h*h*(3-2*h)};
 const env=(x,a,b,c,e)=>step(x,a,b)*(1-step(x,c,e));
 // ReloadFull reuses the bolt sequence starting at frame 12 after 55 frames of reload.
 const phase=()=>v.overlay && (v.overlay.ins || v.overlay.a===v.actions.reloadFull)?Math.max(0,v.overlay.a.time-43/30):v.actions.shoot.time;
 // The longer M200 needs a shallower final tilt to keep the cropped glove rig below frame.
 const keys=d.VM_INS[1].keys;
 keys[5]=[3.0,-.035,-.030,.015,.042,-.105,-.135,0];
 keys[6]=[3.5,-.031,-.026,.015,.04,-.11,-.11,0];
 const hooks={};
 hooks.pose=()=>{
  if(d.FP.shownNow!==1)return;
  const x=phase(), work=env(x,.32,.76,1.39,1.85)*(v.overlay?.ins?.keys ? .16:1);
  const lift=env(x,.65,.80,1.39,1.55),pull=env(x,.8,1.01,1.21,1.405);
  bolt.rotation.z=lift*1.02;bolt.position.z=.147+.126*pull;
  const r=d.FP.root;
  r.position.z-=.035*(1-d.me.adsT);
  r.position.x-=.128*work;
  r.position.y+=(.015*work-.012*pull);
  r.position.x+=.01*pull;
  r.rotateZ(.27*work+.034*pull);
  r.position.z-=.032*work-.009*pull;
 };
 // The original AWM hand is skinned directly on the sniper. Offset the
 // wrist just for this draw, then return the pose to the animation mixer.
 const wrist=v.scene.getObjectByName('R_wrist_027'), rest=vec();
 let shifted=false;
 hooks.restoreGrip=()=>{
  if(shifted){wrist.position.copy(rest);wrist.updateWorldMatrix(true,true);shifted=false;}
 };
 hooks.preview=()=>{
  if(d.FP.shownNow!==1)return;
  const x=phase();
  sc.updateWorldMatrix(true,true);
  const pos=(p)=>sc.worldToLocal(p.clone());
  const hand=pos(bolt.localToWorld(vec(.065,-.040,0)));
  const grip=env(x,.445,.644,1.55,1.77);
  if(wrist && grip>0){
   const middle=v.scene.getObjectByName('R_middle2_037'),thumb=v.scene.getObjectByName('R_thumb_031');
   const center=pos(middle.getWorldPosition(vec())).lerp(pos(thumb.getWorldPosition(vec())),.48);
   center.z-=1.6;
   const offset=sc.localToWorld(hand.clone()).sub(sc.localToWorld(center)).multiplyScalar(grip);
   rest.copy(wrist.position);shifted=true;
   wrist.position.copy(wrist.parent.worldToLocal(wrist.getWorldPosition(vec()).add(offset)));
   wrist.updateWorldMatrix(true,true);
  }

 };
 return hooks;
}
export function detail(d){
 const T=d.THREE,V=(...v)=>new T.Vector3(...v), pi=Math.PI;
 const counts={};
 // Linear reflectance, finish roughness, and strength of the reflected sky edge.
 const profiles={
  ak74m:[1,.94,.48],
  HK416_receiver:[1.05,.88,.89],
  UZI:[.83,.62,.92],'UZI Magazine and Bullet':[.83,.76,.6],
  slot_3:[.98,.62,1.03],slot_2:[1.04,.57,1.12],Slot_1:[1.12,.83,.39],
  MainBody:[.46,1.03,.4],Slide:[.52,.95,.54],Magazine:[.47,.94,.42]
 };
 const styled=new Set();
 function finish(o,profile){
  const mat=o.material,name=mat.name;
  if(styled.has(mat))return;
  const [tint,rough,power]=profile;
  styled.add(mat);
  const base=mat.onBeforeCompile,key=mat.customProgramCacheKey();
  const sight=name==='Slide';
  mat.customProgramCacheKey=()=>key+'-workshop3-'+name;
  mat.onBeforeCompile=sh=>{
   base.call(mat,sh);
   sh.uniforms.ddMetal={value:V(tint,rough,power)};
   if(sight){
    sh.vertexShader='attribute float sightMask; varying float ironMask;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nironMask=sightMask;');
    sh.fragmentShader='varying float ironMask;\n'+sh.fragmentShader;
   }
   // Run after existing PBR wear and normal detail. Keep polymer and wood separate.
   sh.fragmentShader='uniform vec3 ddMetal;\n'+sh.fragmentShader.replace('#include <lights_physical_fragment>',`
    float polished=smoothstep(.23,.92,metalnessFactor);
    diffuseColor.rgb*=mix(1.,ddMetal.x,polished);
    roughnessFactor=mix(roughnessFactor,max(.115,roughnessFactor*ddMetal.y),polished);
    ${sight?`if(ironMask>.5){ diffuseColor.rgb=vec3(.037,.039,.043); roughnessFactor=.42;metalnessFactor=.74;polished=0.; }`:''}
    #include <lights_physical_fragment>`).replace('#include <opaque_fragment>',`
     vec3 eyeRay=normalize(vViewPosition);
     vec3 rayDD=inverseTransformDirection(reflect(-eyeRay,normal),uVmEnvView);
     float hDD=dot(rayDD, normalize(vec3(.13,1.,.18)));
     float widthDD=.026+roughnessFactor*.215+fwidth(hDD)*.5;
     float glintDD=exp(-pow(abs(hDD-.43)/widthDD,2.));
     float fresDD=pow(1.-clamp(dot(normal,eyeRay),0.,1.),3.);
     float coatDD=ddMetal.z*polished*(1.-smoothstep(.18,.52,roughnessFactor));
     outgoingLight*=1.-.32*coatDD*exp(-pow(abs(hDD-.09)*6.,2.));
     outgoingLight+=coatDD*(.58+fresDD)*(1.36*glintDD+.19*exp(-pow(abs(hDD-.58)*3.6,2.)))*(diffuseColor.rgb+.037);
     #include <opaque_fragment>`);
  };
  mat.needsUpdate=true;
 }
 d.vmLook();
 for(const i of [0,7,3,8,4]){
  const v=d.FP.vms[i],b=v.gunBone;
  v.scene.updateWorldMatrix(true,true);
  const unit=.001/Math.abs(b.getWorldScale(V()).x);
  let slide;
  v.scene.traverse(o=>{
   if(!o.isMesh||!Object.hasOwn(profiles,o.material.name))return;
   if(o.material.name==='Slide'){
    slide=o;
    // Vertex runs measured on the two irons of the local animated Slide mesh in neutral pose.
    const g=o.geometry,mask=new Float32Array(g.attributes.position.count);
    if(mask.length!==6737)throw Error('Pistol geometry changed, remeasure sight mask.');
    for(const [lo,hi] of [[2601, 2604], [2605, 2606], [2615, 2616], [2617, 2619], [2621, 2622], [2629, 2633], [4072, 4078], [4079, 4082], [4083, 4084], [4085, 4090], [4091, 4167], [4251, 4252], [4254, 4257], [4259, 4267], [4283, 4285], [6268, 6269], [6270, 6277], [6279, 6280], [6284, 6293], [6301, 6309], [6311, 6313], [6314, 6315], [6317, 6319], [6323, 6326], [6331, 6358], [6734, 6735], [6736, 6737]])mask.fill(1,lo,hi);
    g.setAttribute('sightMask',new T.BufferAttribute(mask,1));
   }
   finish(o,profiles[o.material.name]);
  });
  if(i===7)continue; // HK416 has a dedicated optic and accessory set.
  // Revolved and fluted parts batched per gun. Millimetres, local to animated receiver.
  const positions=[],colors=[],faces=[],root=new T.Group();
  root.name='DD precision '+i;root.scale.setScalar(unit);b.add(root);
  const steel=0x9e9a92,oxide=0x35373a,black=0x15171a,nickel=0xc5bba8,brass=0xdfa044;
  function basis(axis){
   const z=V(...axis).normalize(),y=Math.abs(z.y)>.94?V(0,0,1):V(0,1,0),x=y.clone().cross(z).normalize();
   return [x,z.clone().cross(x),z];
  }
  function turn(p,axis,profile,color,n=40,flute=0){
   const [x,y,z]=basis(axis),rgb=new T.Color(color);
   let prev;
   for(const [height,r] of profile){
    const row=[];
    for(let j=0;j<n;j++){
     const a=2*pi*j/n,rad=r+(flute&&j%4<2?flute:0);
     const pt=V(...p).addScaledVector(x,rad*Math.cos(a)).addScaledVector(y,rad*Math.sin(a)).addScaledVector(z,height);
     row.push(positions.length/3);positions.push(...pt.toArray());colors.push(...rgb.toArray());
    }
    if(prev)for(let j=0;j<n;j++){
     const t=(j+1)%n;faces.push(prev[j],prev[t],row[t],prev[j],row[t],row[j]);
    }
    prev=row;
   }
  }
  function captive(p,axis,r,shell=steel){
   turn(p,axis,[[-.55,r],[.11,r],[.27,r*.9],[.29,.8*r]],black,28);
   turn(p,axis,[[.18,r*.84],[.44,r*.84],[.63,r*.72],[.63,.35*r]],shell,28);
   turn(p,axis,[[.65,r*.42],[.68,.36*r],[.68,0]],black,6);
  }
  function label(p,normal,right,width,height,txt,ink='#d8d1bb',size=72){
   const canvas=document.createElement('canvas');
   canvas.width=768;canvas.height=128;
   const ctx=canvas.getContext('2d');ctx.fillStyle=ink;ctx.font='600 '+size+'px Menlo,monospace';
   ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(txt,384,65,750);
   const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;
   const o=new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshStandardMaterial({map:tex,transparent:true,depthWrite:false,roughness:.52,metalness:.28,polygonOffset:true,polygonOffsetFactor:-1}));
   const z=V(...normal).normalize(),x=V(...right).normalize(),y=z.clone().cross(x).normalize();
   o.position.set(...p);o.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z));o.frustumCulled=false;
   root.add(o);
  }
  const side=[1,0,0],up=[0,1,0],toward=[0,0,-1];
  if(i===0){
   for(const y of [58,151])captive([34.32,y,20],side,3.1,brass);
   label([34.62,105,20],side,up,75,10,'D D   /   0 7   •   4 7','#3c250e',77);
  }
  if(i===3){
   const p=[0,133.43,-16.72];
   turn(p,toward,[[-1,12.55],[.4,12.85],[1.1,12.31],[1.12,10.14],[.52,9.82],[-.52,9.82]],oxide,80);
   turn(p,toward,[[1.12,11.92],[1.16,11.66]],steel,72);
   turn(p,toward,[[-2.25,13.12],[-.4,13.12]],black,112,.26);
   turn(p,toward,[[.72,10.0],[.92,10.13]],steel,72);
   const dial=[13.43,133.43,12.4];
   turn(dial,side,[[-1.8,6],[.8,6],[1.35,5.55]],oxide,80,.32);
   turn(dial,side,[[1.31,5.7],[1.6,5.38],[1.6,0]],steel);
   captive([15.02,133.43,12.4],side,4.93,oxide);
   const top=[0,153.6,-3.54];
   turn(top,up,[[-1.85,6.05],[.42,6.1],[.83,5.8]],oxide,92,.3);
   turn(top,up,[[.81,5.93],[.99,5.75],[1.,5.42]],steel,64);
   turn(top,up,[[.95,5.46],[1.,0]],oxide,64);
   const glass=new T.Mesh(new T.CircleGeometry(9.73,60),new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    vertexShader:'varying vec2 q; varying vec3 eye; void main(){q=uv*2.-1.;vec4 p=modelViewMatrix*vec4(position,1.);eye=-p.xyz;gl_Position=projectionMatrix*p;}',
    fragmentShader:`varying vec2 q;varying vec3 eye;void main(){
     float r=length(q);float arc=exp(-pow(abs(q.y-.55+.42*normalize(eye).x+r*.23)*4.8,2.));
     gl_FragColor=vec4(mix(vec3(.046,.12,.19),vec3(.22,.51,.59),arc),smoothstep(.32,.98,r)*(.19+.23*arc));
     #include <colorspace_fragment>
    }`
   }));glass.position.set(0,133.43,-16.67);glass.frustumCulled=false;root.add(glass);
  }
  if(i===8){
   for(const z of [-112,-67,-26])captive([.3,31.82,z],up,2.72,steel);
   const p=[-5.96,44.01,-143.54];
   turn(p,[-1,0,0],[[-.28,4.68],[.12,4.69],[.38,4.38],[.38,4.02]],steel,48);
   turn(p,[-1,0,0],[[-.8,4.8],[.09,4.8]],oxide,72,.16);
   
  }
  if(i===4){
   for(const x of [-7.4,5.65]){
    const p=[x,1.02,-118.24];
    turn(p,toward,[[-.48,1.87],[.4,1.88],[.54,1.53],[.54,0]],black,24);
    turn(p,toward,[[.55,1.22],[.61,1.18],[.61,0]],nickel,24);
    const dot=new T.Mesh(new T.CircleGeometry(1.03,24),new T.MeshBasicMaterial({color:0xf9eade,side:T.DoubleSide}));
    dot.position.set(x,1.02,-118.92);dot.frustumCulled=false;root.add(dot);
   }
   if(slide){
    const anchor=v.scene.getObjectByName('Charging_Handle_0727');
    if(anchor){b.updateWorldMatrix(true,true);anchor.attach(root)}
   }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(faces);g.computeVertexNormals();
  const hardware=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,metalness:.84,roughness:.23,side:T.DoubleSide}));
  hardware.frustumCulled=false;root.add(hardware);
  counts[i]=[faces.length/3,root.parent.name];
 }
 d.vmLook();
 return counts;
}
