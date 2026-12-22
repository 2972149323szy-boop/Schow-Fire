// 只供水乡 V2 场外景观使用。以水面的时间轴采样，不用帧计数或独立定时器。
import {boatPhase} from './water2_river.js';

export function hullMotion(t,phase,moored,k){
  const amp=k*(moored ? .75 : 1);
  return {
    lift:amp*(.037*Math.sin(t*1.64+phase)+.012*Math.sin(2.72*t+phase)),
    pitch:amp*.009*Math.sin(1.32*t+phase+.91),
    roll:amp*(.035*Math.sin(1.91*t+phase)+.009*Math.sin(3.04*t)),
    sway:amp*.062*Math.sin(t*.85+phase)
  };
}

export function bankMotion(T,scene){
  const boats=[],clothTime={value:0}, breeze={value:1};
  let leaves;
  function register(o,p){
    if(p.model==='wupeng'){
      o.traverse(child=>{if(child.isMesh)child.userData.noMerge=true;});
      boats.push({o,p,phase:boatPhase(p.x,p.z)});
    }
    // 大树跨两岸合批会让整片林子始终在视锥里。按单棵树剔除，几何和材质仍共享。
    if(p.model.startsWith('bank_elm')){
      o.traverse(child=>{if(child.isMesh)child.userData.noMerge=true;});
      return;
    }
    if(!p.model.startsWith('banner_'))return;
    o.traverse(child=>{
      if(!child.isMesh||!child.material.name.includes('cloth_banner'))return;
      // 布面在局部 Y 轴下垂，横梁、支架保持静止。
      child.userData.noMerge=true;
      const m=child.material;
      m.userData.quayWet=true;
      m.customProgramCacheKey=()=>'water2-fabric';
      m.onBeforeCompile=sh=>{
        sh.uniforms.clothTime=clothTime;
        sh.uniforms.breeze=breeze;
        sh.vertexShader='uniform float clothTime,breeze;\n'+sh.vertexShader.replace('#include <begin_vertex>',`
          #include <begin_vertex>
          float drop=clamp((-position.y-.055)/1.1,0.,1.);
          float t=clothTime*2.+modelMatrix[3].x*.25;
          float billow=sin(t-3.4*drop)+.37*sin(2.14*t-6.8*drop+position.z*5.);
          float lift=drop*drop*breeze;
          transformed.x+=lift*(.105+.091*billow);
          transformed.y+=lift*(.021+.021*billow);
          transformed.z+=lift*.063*sin(t*.75+position.z);
        `);
      };
    });
  }
  // 叶片有中脊，不用面向镜头的精灵图。垂柳近河一侧落叶会漂到水面，随后随流移出。
  function scatter(props){
    const seeds=[];
    for(const p of props){
      if(p.model!=='bank_willow')continue;
      const sx=Math.abs(p.x)>45?-Math.sign(p.x):0;
      const sz=sx?0:-Math.sign(p.z);
      for(let i=0;i<12;i++){
        const a=boatPhase(p.x+i,p.z-i);
        const lateral=2.85*Math.sin(a),reach=2.65+.68*Math.cos(a*3);
        seeds.push({x:p.x+sx*reach+sz*lateral,z:p.z+sz*reach-sx*lateral,
          sx,sz,a,y:4.3+p.scale*1.45,period:10+i*.63,size:.093+.047*Math.cos(a)});
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,-.12,.06,.21,1,0,0,.14,.05,-.19,0,.16,0],3));
    g.setIndex([0,1,4,1,2,4,2,3,4,3,0,4]);g.computeVertexNormals();
    const mat=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.76});
    const group=new T.InstancedMesh(g,mat,seeds.length);
    group.name='willow_fall';group.userData.noRoof=true;
    group.frustumCulled=false;
    group.instanceMatrix.setUsage(T.DynamicDrawUsage);
    seeds.forEach(({a},i)=>group.setColorAt(i,new T.Color().setHSL(.186+.041*Math.sin(a),.46,.35+.1*Math.cos(a))));
    scene.add(group);
    leaves={seeds,group,dummy:new T.Object3D()};
  }
  function update(t,w,q){
    clothTime.value=t;
    const k=breeze.value=w?.drizzle?1.17:w?.id==='mist' ? .58 : 1;
    for(const {o,p,phase} of boats){
      const {lift,roll,pitch,sway}=hullMotion(t,phase,p.moored,k);
      o.position.set(p.x+sway*Math.sin(p.rotY),p.y+lift,p.z+sway*Math.cos(p.rotY));
      o.rotation.set(roll,p.rotY,pitch,'YXZ');
      o.updateMatrix();o.updateMatrixWorld(true);
    }
    if(!leaves)return;
    const {group,seeds,dummy}=leaves;
    group.visible=q!=='lo';
    if(!group.visible)return;
    let count=0;
    for(const {x,z,sx,sz,a,y,period,size} of seeds){
      const age=(t+a*3)%period;
      if(age>8.4)continue;
      const fall=Math.min(1,age/5.2), drift=Math.max(0,age-5.2);
      const side=.48*Math.sin(fall*16+a)+drift*.21;
      const wind=k*(.74*fall+.22*Math.sin(fall*8+a)+.13*drift);
      dummy.position.set(x+sx*wind+sz*side,y-(y+1.57)*fall+.15*Math.sin(fall*19)*(1-fall),z+sz*wind-sx*side);
      dummy.rotation.set(fall<1 ? .87*Math.sin(3*age+a):.03,a+age*.83,fall<1?Math.sin(4*age+a):.01);
      dummy.scale.setScalar(size*Math.min(1,age*2,(8.4-age)*1.7));
      dummy.updateMatrix();group.setMatrixAt(count,dummy.matrix);
      count++;
    }
    group.count=count;
    group.instanceMatrix.needsUpdate=true;
  }
  function blocksWater(origin,dir,limit){
    const ray=new T.Raycaster(origin,dir,0,limit);
    return boats.some(({o})=>ray.intersectObject(o,true).length>0);
  }
  return {register,scatter,update,blocksWater};
}
