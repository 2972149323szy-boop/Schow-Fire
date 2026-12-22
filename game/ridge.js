// RIDGE 01. All key poses are in the first-person camera frame, in cm and degrees.
// X points down the blade, Y across the grind. Solve the arms once at load time.
import * as T from 'three';
const V=T.Vector3,Q=T.Quaternion, rad=Math.PI/180;
const ready=[21.5,-14,-39.5,126,-22,11];
const guard=[-20,-19.6,-41,2,5,6];
const pose=(time,right=ready,left=guard)=>[time,...right,...left];
const clips={
  idle:[pose(0),pose(1.35,[21.7,-13.6,-39.5,125,-21,13],[-20,-19.2,-41,2,6,6]),pose(2.8)],
  walk:[pose(0),pose(.19,[18,-13,-41,123,-28,-8],[-20,-17,-40,3,4,0]),pose(.39,[20,-11,-40,119,-25,-14]),pose(.58,[21,-13,-39,115,-19,-18],[-18,-19,-45,-5,0,0]),pose(.78)],
  run:[pose(0,[16,-14,-39,149,-26,-38],[-23,-19,-36,5,-8,9]),
    pose(.16,[9,-12,-43,160,-32,-46],[-24,-22,-31,12,-12,15]),
    pose(.31,[16,-17,-38,142,-24,-28],[-20,-17,-39,0,0,5]),
    pose(.47,[22,-14,-32,127,-17,-19],[-14,-13,-44,-8,12,3]),
    pose(.62,[16,-14,-39,149,-26,-38],[-23,-19,-36,5,-8,9])],
  // 60 ms lowering the previous weapon, then 190 ms to a secure grip.
  draw:[pose(0,[28,-41,-31,167,-40,-89],[-15,-36,-33,19,-26,25]),
    pose(.046,[24,-28,-34,163,-28,-74],[-16,-26,-36,15,-16,20]),
    pose(.096,[17,-14,-39,139,-26,-48],[-19,-19,-41,6,-6,9]),
    pose(.143,[19,-11.8,-40,116,-16,21],[-20,-16.7,-44,1,2,0]),
    pose(.19,[21.4,-14.1,-39.5,124,-21,14]),
    pose(.225,[21.8,-14.5,-39.3,129,-22,8]),pose(.32)],
  slash:[pose(0),pose(.033,[24,-9,-38,104,-28,10]),
    pose(.08,[13,-7,-46,155,-43,24],[-24,-22,-36,5,-15,5]),
    pose(.157,[-5,-11,-42,191,-26,32],[-29,-30,-32,20,-15,14]),
    pose(.24,[-3,-16,-41,194,-33,34],[-25,-22,-35,9,-12,6]),
    pose(.36,[16,-14,-37,140,-29,-7]),pose(.434,[21,-13.4,-40,123,-22,16]),pose(.5)],
  backhand:[pose(0),pose(.046,[3,-12,-39,144,-26,-51],[-24,-24,-35,8,-9,0]),
    pose(.08,[8,-7,-47,136,-52,-60],[-24,-21,-35,6,-11,0]),
    pose(.16,[26,-5,-42,93,-33,-43],[-20,-17,-37,6,-4,0]),
    pose(.235,[27,-9,-37,87,-20,-22]),pose(.38,[20.5,-15,-40,129,-23,9]),pose(.5)],
  heavy:[pose(0),pose(.098,[24,-10,-29,137,-51,-33],[-14,-16,-46,-6,5,8]),
    pose(.135,[22,-9,-33,146,-63,-26],[-15,-17,-44,-2,-2,4]),
    pose(.2,[13,-11,-47,142,-51,-20],[-24,-23,-32,16,-10,4]),
    pose(.235,[12,-10.6,-48,143,-53,-21],[-25,-24,-32,18,-13,7]),
    pose(.34,[13,-11,-48,152,-57,-32],[-23,-22,-34,10,-8,2]),
    pose(.49,[22,-16,-35,140,-36,-41]),pose(.655,[21,-13,-40,122,-20,17]),pose(.81)],
  inspect:[pose(0),pose(.35,[10,-8,-32,151,-12,11],[-23,-24,-38,4,0,9]),
    pose(.82,[11,-6,-36,161,-5,31],[-22,-25,-37,1,0,7]),
    pose(1.24,[13,-7,-36,157,-9,-27],[-21,-26,-37,3,0,7]),
    pose(1.8,[12,-8,-33,146,-8,-51],[-21,-25,-37,3,0,7]),
    pose(2.13,[20,-14,-36,124,-28,-29]),pose(2.42)]
};
function sample(keys,t){
  let i=0;
  while(i+2<keys.length && keys[i+1][0]<t)i++;
  const a=keys[i],b=keys[i+1],pre=keys[i-1]||a,post=keys[i+2]||b;
  const h=b[0]-a[0],u=(t-a[0])/h;
  return a.map((v,j)=>v+(b[j]-v)*u*u*(3-2*u)+h*u*(1-u)*(
    (1-u)*(b[j]-pre[j])/(b[0]-pre[0])-u*(post[j]-v)/(post[0]-a[0])));
}
function basis(x,z){
  x.normalize();
  const y=new V().crossVectors(z,x).normalize();
  return new Q().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,new V().crossVectors(x,y)));
}
const wp=o=>o.getWorldPosition(new V()), wq=o=>o.getWorldQuaternion(new Q());
function chain(b,s){
  const a=b['upperarm_'+s],f=b['lowerarm_'+s],h=b['hand_'+s];
  const A=wp(a),F=wp(f),H=wp(h),u=F.clone().sub(A),v=H.clone().sub(F);
  const l=u.length(),r=v.length(),aq=wq(a),fq=wq(f),base=wq(a.parent).invert();
  const parentInv=a.parent.matrixWorld.clone().invert();
  return (wrist,rotation)=>{
    // The shoulder follows extension. Keep the elbow below the sightline even at full reach.
    const sign=s==='r'?1:-1;
    const back=new V(sign*.206-.44*wrist.x,-.26,.185).setLength(r);
    const end=wrist.clone().add(back);
    const elbow=end.clone().sub(A).setLength(l);
    const shoulder=end.sub(elbow).applyMatrix4(parentInv);
    const upper=new Q().setFromUnitVectors(u.clone().normalize(),elbow.clone().normalize()).multiply(aq);
    const fore=new Q().setFromUnitVectors(v.clone().normalize(),back.negate().normalize()).multiply(fq);
    return [base.clone().multiply(upper),upper.invert().multiply(fore),fore.invert().multiply(rotation),shoulder];
  };
}
export async function ridge(load){
  const path='assets/models/fp3/ridge/';
  const [model,rig]=await Promise.all([load(path+'ridge.glb'),new T.FileLoader().setResponseType('json').loadAsync(path+'grip.json')]);
  const scene=new T.Group(), eye=new T.Group(), b={};
  eye.rotation.y=Math.PI; eye.add(scene);scene.position.set(0,-1.76,-.12);
  const names=Object.keys(rig);
  for(const n of names){ b[n]=new T.Bone();b[n].name=n; }
  for(const n of names)(b[rig[n][0]]||scene).add(b[n]);
  function setRig(i){
    for(const n of names){
      const [p,q,s]=rig[n][i];b[n].position.fromArray(p);b[n].quaternion.fromArray(q);b[n].scale.fromArray(s);
    }
    eye.updateMatrixWorld(true);
  }
  setRig(2);
  const right=chain(b,'r'),left=chain(b,'l');
  const grip=new V(.104,-.157,-.488);
  const inv=basis(new V(-.976,-.215,.10),new V(.05,-.47,.88)).invert();
  const offset=wp(b.hand_r).sub(grip).applyQuaternion(inv);
  const wrist=inv.clone().multiply(wq(b.hand_r)),lh=wq(b.hand_l);
  const knife=model.scene;
  knife.name='RidgeBlade';
  brushedSteel(knife);
  knife.position.copy(grip);knife.quaternion.copy(inv).invert();
  b.hand_r.attach(knife);
  const moving=['upperarm_r','lowerarm_r','hand_r','upperarm_l','lowerarm_l','hand_l'];
  // Relax the supporting fingers separately. Each hinge follows the existing
  // finger's bend plane, so the fingertips never fan out sideways.
  const fingers=[];
  for(const [index,f] of ['index','middle','ring','pinky'].entries()){
    const a=b[f+'_01_l'],mid=b[f+'_02_l'],end=b[f+'_03_l'];
    const axis=wp(mid).sub(wp(a)).cross(wp(end).sub(wp(mid))).normalize();
    for(const [bone,amount] of [[a,-8+index*2],[mid,-13+index*3]]){
      const hinge=axis.clone().applyQuaternion(wq(bone).invert());
      fingers.push({bone,hinge,amount});moving.push(bone.name);
    }
  }
  const fixed=[];
  for(const n of names){
    const [p,q,s]=rig[n][2];
    if(!n.startsWith('upperarm_'))fixed.push(new T.VectorKeyframeTrack(n+'.position',[0],p));
    fixed.push(new T.VectorKeyframeTrack(n+'.scale',[0],s));
    if(!moving.includes(n))fixed.push(new T.QuaternionKeyframeTrack(n+'.quaternion',[0],q));
  }
  const animations=Object.entries(clips).map(([name,keys])=>{
    const duration=keys.at(-1)[0],steps=Math.ceil(duration*60);
    const times=[],shoulders=[[],[]],values=moving.map(()=>[]);
    for(let i=0;i<=steps;i++){
      const t=duration*i/steps;times.push(t);
      const [,x,y,z,az,el,roll,lx,ly,lz,rx,ry,rz]=sample(keys,t);
      const q=new Q().setFromEuler(new T.Euler(roll*rad,-el*rad,az*rad,'ZYX'));
      const r=right(offset.clone().applyQuaternion(q).add(new V(x,y,z).multiplyScalar(.01)),q.multiply(wrist));
      const l=left(new V(lx,ly,lz).multiplyScalar(.01),new Q().setFromEuler(new T.Euler(rx*rad,ry*rad,rz*rad)).multiply(lh));
      shoulders[0].push(...r.pop().toArray()); shoulders[1].push(...l.pop().toArray());
      const curl = name==='run'?12 : name==='draw'?9*(1-t/duration) :
        name==='heavy'?16*Math.sin(Math.PI*t/duration)**2 :
        name==='slash'||name==='backhand'?10*Math.sin(Math.PI*t/duration)**2 :
        name==='idle'?2*Math.sin(2*Math.PI*t/duration):0;
      const fingerQ=fingers.map(({bone,hinge,amount})=>
        bone.quaternion.clone().multiply(new Q().setFromAxisAngle(hinge,(amount+curl)*rad)));
      [...r,...l,...fingerQ].forEach((q,j)=>values[j].push(...q.toArray()));
    }
    return new T.AnimationClip(name,duration,[...fixed,
      ...shoulders.map((v,i)=>new T.VectorKeyframeTrack(moving[i*3]+'.position',times,v)),
      ...moving.map((n,j)=>new T.QuaternionKeyframeTrack(n+'.quaternion',times,values[j]))]);
  });
  setRig(1);eye.remove(scene);
  return {scene,animations};
}

// Longitudinal brushing, occasional crossing scratches and uneven polish.
// Object-space coordinates keep the texture locked to both faces during inspection.
function brushedSteel(knife) {
  const w=1024,h=512,texels=new Uint8Array(w*h*4);
  let seed=7919;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let y=0;y<h;y++){
    const brush=rand()*42;
    for(let x=0;x<w;x++){
      const u=4*(x+y*w);
      const v=166+brush+rand()*32+Math.sin(.018*x+.04*y)*16;
      texels[u]=texels[u+1]=texels[u+2]=v;texels[u+3]=255;
    }
  }
  for(let n=0;n<270;n++){
    const x=Math.floor(rand()*w),y=rand()*h,slope=rand()*.7-.35,len=3+rand()*38;
    for(let i=0;i<len;i++){
      const u=4*((x+i)%w+((Math.floor(y+slope*i)+h)%h)*w);
      texels[u]=texels[u+1]=texels[u+2]=240;
    }
  }
  const grain=new T.DataTexture(texels,w,h);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.magFilter=T.LinearFilter;grain.minFilter=T.LinearMipmapLinearFilter;
  grain.generateMipmaps=grain.needsUpdate=true;
  knife.traverse(o=>{
    if(!o.isMesh||!/^RD_(oxide|grind|honed|steel)$/.test(o.material.name))return;
    const p=o.geometry.attributes.position,uv=new Float32Array(2*p.count);
    for(let i=0;i<p.count;i++){
      uv[2*i]=p.getX(i)*5; uv[2*i+1]=p.getY(i)*21+.5;
    }
    o.geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
    const m=o.material;m.roughnessMap=m.map=grain;
    m.roughness*=1.32; m.color.multiplyScalar(1.35);
    if(m.name==='RD_oxide')m.color.setHex(0x888886);
  });
}
