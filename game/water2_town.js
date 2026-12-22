import { streetLife } from './water2_life.js';
import { roofCourses } from './water2_tiles.js';
import { loadCore, replacesShell } from './water2_core.js';
import { buildCraft } from './water2_craft.js';
import { finishAlleys } from './water2_finish.js';
import { streetLight } from './water2_weather.js';
// 水乡 V2，复用项目 water/ 贴图和静态几何合批。外河只作景观，不进可走水域。
export function createTown(THREE, pbr, baseKit, proxy=baseKit) {
  // 场外景物不参加玩家物理，只保存合批前近水部分的包围盒，用于遮挡水花。
  const waterside=[],kit=Object.create(baseKit);
  let sampling=false;
  kit.box=(...args)=>{
    const g=baseKit.box(...args),bb=g?.boundingBox;
    if(sampling && bb && bb.min.y<2.5 && bb.max.y> -1.6)waterside.push(bb);
    return g;
  };
  const paper=new THREE.MeshStandardMaterial({color:0xffdea5,roughness:.79});
  const fallback=[];
  const mat = (name, size, color = 0xffffff) => new THREE.MeshStandardMaterial({
    ...pbr('water/' + name, {rx:1/size, ry:1/size}), color, roughness:1, vertexColors:true
  });
  const plaster = mat('plaster',4), wood = mat('wood_dark',2.5), stone = mat('granite',3);
  const tile = mat('tile',2), paving = mat('slab',3);
  const cap = mat('granite_step',2.8);
  const glass = new THREE.MeshStandardMaterial({color:0x44382e,roughness:0.25});
  const firedClay=mat('granite_step',1.1,0x8c8e91);
  const materials={CLAY:firedClay,PLASTER:plaster,WOOD:wood,STONE:stone,TILE:tile,PAVING:paving,CAP:cap};
  const core=load=>loadCore(THREE,load,{...materials,glass,paper});
  // Blender 导出米制 UV，复用场景已有贴图，保留模型里的顶点色和湿痕。
  const streetMaps = {
    bank_plaster:plaster, bank_plaster_base:mat('plaster_base',3.6),
    bank_wharf:mat('wharf',2.5,0xffd1a6), bank_wood_dark:wood, bank_granite:stone,
    bank_tile:tile, bank_slab:paving
  };
  function dressStreet(mesh) {
    const m=mesh.material, source=streetMaps[m.name];
    if(!source) return;
    for (const key of ['map','normalMap','roughnessMap']) m[key]=source[key];
    m.color.copy(source.color);
    if (m.name === "bank_wood_dark") m.color.multiplyScalar(1.52);
    if (m.name === "bank_wharf") m.color.multiplyScalar(1.32);
    m.roughness=1;
  }
  // 西河埠的近景泊船独立取得弧长 UV，不改动其余船实例的几何和材质。
  function mooredBoat(root) {
    root.traverse(o=>{
      if (!o.isMesh) return;
      const m=o.material=o.material.clone();
      const g=o.geometry=o.geometry.clone();
      const pos=g.attributes.position, uv=new Float32Array(2*pos.count);
      const shade=new Float32Array(3*pos.count);
      const hood=m.name==='prop_canopy';
      for(let i=0;i<pos.count;i++) {
        const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
        uv[2*i]=x;
        uv[2*i+1]=hood?1.15*Math.atan2((y-.45)/1.42,z):y+z*.26;
        const k=hood?1:THREE.MathUtils.smoothstep(y,.02,.49)*.55+.45;
        shade.set([k,k,k],3*i);
      }
      g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
      g.setAttribute('color',new THREE.BufferAttribute(shade,3));
      m.vertexColors=true;
      const src=hood?streetMaps.bank_wood_dark:streetMaps.bank_wharf;
      for (const t of ['map','roughnessMap','normalMap']) m[t]=src[t];
      m.normalScale.setScalar(hood ? .26 : .52);
      m.roughness=hood ? .88 : .71;
      // 户外旧竹褪色发黄，乌篷保留烟黑色。用亮度承接木纹，免去底图重复染色。
      const palette={prop_canopy:0x5d646a,prop_bamboo:0xfed598,prop_oak:0xc89667,prop_elm:0x98765c};
      m.color.setHex(palette[m.name] || 0xaf8662);
      const bamboo=m.name==='prop_bamboo';
      m.customProgramCacheKey=()=>bamboo?'quayReeds':'quayShell';
      m.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
          vec3 plank=texture2D(map,vMapUv).rgb;
          float relief=dot(plank,vec3(.2126,.7152,.0722));
          diffuseColor.rgb*=vec3(${bamboo?'.25':'.047'}+relief*.71);
        `);
      };
    });
  }
  const props = [], shore=[];
  function prop(model,x,y,z,rotY,scale,group='full') {
    const entry={model,x,y,z,rotY,scale,group};
    props.push(entry);
    return entry;
  }
  prop('pot_a',-30.3,0,5.1,0,1.25,'half');
  prop('pot_a',-26.5,0,21.7,1,1.35,'half');
  prop('banner_red',-10.69,5.8,-8.6,0,1,'half');
  prop('vine_drape',-3.5,0.7,6,0,1,'half');
  prop('vine_drape',-3.5,0.7,-9,0,1,'half');
  // 外河在主场景参与反射；x 正向避开独立靶场。接缝在原远景古城以内。
  const water = [{x0:-180,x1:-36,z0:-150,z1:150},{x0:36,x1:120,z0:-150,z1:150},
    {x0:-36,x1:36,z0:-150,z1:-26},{x0:-36,x1:36,z0:26,z1:150}];
  function surface(b) {
    if (b.tag==='archstone') return stone;
    if (b.tag==='lintel'&&b.max[1]>=5) return plaster;
    if (b.tag==='archsteps'||b.tag==='flatbridge'||b.tag==='archdeck') return cap;
    if (b.surf==='wood') return wood;
    if (b.kind==='core') return plaster;
    return b.tag==='paving' ? paving : stone;
  }
  // 局部 +Z 朝河。每幢房子分别定开间、檐高、退距。
  function facade(x,z,yaw,target=kit) {
    const parent = new THREE.Matrix4().makeRotationY(yaw).setPosition(x,0,z);
    const box = (m,u,y,v,w,h,d,rx=0,color=null) => target.box(m,u,y,v,w,h,d,{parent,rx,color});
    function gable(w,d,y,join=0) {
      const half=d/2+0.52, pitch=0.37;
      for(const s of [-1,1]) {
        const reach=s===join?half-.49:half;
        const height=y+half*.18+(half-reach)*.194, depth=reach/Math.cos(pitch);
        const close=target===kit && y<4.3 && w>12 && Math.abs(z)<27;
        box(close?firedClay:tile,0,height,s*reach/2,w+.54,.18,depth,s*pitch);
        if(close && target.add){
          const {g,tones}=roofCourses(THREE,w+.54,depth);
          const placed=target.add(g,firedClay,0,height+.09*Math.cos(pitch),
            s*(reach/2+.09*Math.sin(pitch)),pitch,s===1?0:Math.PI,0,null,parent);
          placed.getAttribute('color').array.set(tones);
        }
        box(wood,0,y-0.13,s*(reach-0.1),w+0.48,0.19,0.15);
      }
      if(y<4.3 && w>12 && Math.abs(z)<27){
        box(firedClay,0,y+half*.38+.045,0,w+.72,.25,.32);
        box(firedClay,0,y+half*.38+.191,0,w+.84,.083,.38);
      }else box(stone,0,y+half*0.38,0,w+0.8,0.26,0.3);
      for(let i=0;i<6;i++) box(plaster,0,y+i*half*0.06,0,w,half*0.065,d*(1-i/6));
    }
    function windows(w,h,v) {
      const n=Math.max(2,Math.floor(w/2.25)), bay=w/n;
      for(let i=0;i<n;i++) {
        const u=(i+0.5)*bay-w/2;
        box(wood,u,h,v,bay*0.78,1.82,0.16);
        box(glass,u,h,v+0.09,bay*0.68,1.6,0.05);
        for(let j=-2;j<=2;j++) box(wood,u+j*bay*0.12,h,v+0.14,0.045,1.6,0.08);
        for(const a of [-0.5,0.45]) box(wood,u,h+a,v+0.14,bay*0.7,0.055,0.08);
        box(wood,u,h-0.93,v+0.08,bay*0.9,0.1,0.35);
      }
    }
    function home(w,h,k) {
      const d=7;
      box(stone,0,-0.98,0,w,2.5,d+0.5);
      box(plaster,0,h/2,0,w,h,d,0,[1,0.98-k*0.025,0.92-k*0.02]);
      box(stone,0,0.36,3.55,w,0.6,0.22);
      windows(w,1.85,3.55);
      if(h>5) {
        windows(w,h-1.5,3.55);
        box(tile,0,3.35,3.98,w+0.35,0.16,1.35,0.23);
        box(wood,0,3.12,4.45,w+0.3,0.15,0.14);
      }
      for(const s of [-1,1]) box(wood,s*(w/2-0.12),h/2,3.62,0.18,h,0.22);
      gable(w,d,h);
      // 临河的侧墙留小花窗，外挑窗楣和山墙压顶打破沿河重复的实墙。
      for(const side of [-1,1]){
        const end=side*(w/2+.04);
        const head=h>5?h-1.57:2.26;
        const center=k%2 ? -.58 : .74;
        box(wood,end,head,center,.13,1.58,1.91);
        box(glass,end+side*.09,head,center,.08,1.31,1.62);
        for(let i=-2;i<=2;i++) box(wood,end+side*.15,head,center+.29*i,.09,1.33,.07);
        box(wood,end+side*.15,head-.22,center,.09,.075,1.66);
        box(stone,end,head-.81,center,.51,.12,2.1);
        box(tile,end,head+.87,center,.84,.15,2.31);
        if(k===2 || k===0){
          for(let j=0;j<3;j++){
            const level=h+.4+.56*j,span=d+.42-2.23*j;
            box(plaster,end,level-.06,0,.28,.81,span,0,[.76,.75,.71]);
            box(tile,end,level+.35,0,.44,.13,span+.29);
          }
        }
      }
    }
    return {home,gable,windows,box};
  }
  // 以游戏坐标描述河岸。北接古城，南通宽河，东侧分汊，西岸是园林。
  // 岸底压到水线以下，连续驳岸上再放房子，避免房子像独立的盒子浮在水上。
  function banks() {
    const land=(x,z,X,Z,h=0.06)=>{
      shore.push([x,z,X,Z]);
      const u=(x+X)/2, v=(z+Z)/2;
      kit.box(stone,u,(h-2.6)/2,v,X-x,h+2.6,Z-z);
      kit.box(paving,u,h+0.04,v,X-x,0.08,Z-z);
    };
    // 天际线下留出深浅不同的树带与屋脊，和远景层的简模衔接。
    const tree=(x,z,scale)=>{
      const high = Math.abs(Math.round(x+z*1.7))%3===0;
      const near=Math.abs(x)<74 && Math.abs(z)<55;
      const model=near ? ((x+z)%2 ? 'bank_elm':'bank_elm_split') : (high?'bank_high':'bank_camphor');
      prop(model,x,0.1,z,x*0.9+z,near ? scale*.91 : scale);
    };
    const boat=(x,z,rot,scale=1,moored=false)=>props.push({model:'wupeng',x,y:-1.6,z,rotY:rot,scale,group:'full',moored});
    function steps(x,z,angle,w=3.4) {
      const f=facade(x,z,angle);
      for(let j=0;j<10;j++) f.box(stone,0,-0.04-j*0.19,0.18+j*0.37,w,0.25,0.4);
    }
    function wall(x,z,a,len,h) {
      const f=facade(x,z,a);
      f.box(plaster,0,h/2,0,len,h,0.44);
      f.box(stone,0,0.35,0,len+0.04,0.65,0.5);
      f.box(tile,0,h,0,len+0.17,0.18,0.78);
      for(let t=-len/2;t<=len/2;t+=5) f.box(plaster,t,h/2,0,0.42,h,0.63);
    }
    function pier(x,z,a,len,w) {
      const f=facade(x,z,a);
      const n=Math.ceil(len/0.29);
      for(let i=0;i<n;i++) f.box(wood,0,-0.56,len*(i+0.5)/n,w,0.18,len/n-0.018);
      for(const s of [-1,1]){
        f.box(wood,s*w*0.4,-0.78,len/2,0.17,0.3,len);
        for(let t=0.3;t<len;t+=2.1) f.box(wood,s*w*0.46,-0.98,t,0.18,2.24,0.18);
      }
      for(let i=0;i<3;i++) f.box(wood,0,-0.09-i*0.18,i*0.35,w,0.19,0.37);
    }
    // 场外根系落在实体岸上。柳枝朝河垂，灌丛和蕨类在树下、院墙脚呈小片分布。
    const willow=(x,z,k,rot)=>prop('bank_willow',x,.13,z,rot,k);
    function thicket(x,z,angle,k){
      const dx=Math.cos(angle),dz=-Math.sin(angle);
      for(const [offset,size] of [[-1.7,.56],[0,1],[1.85,.78]]) {
        const u=x+offset*k*dx,v=z+offset*k*dz;
        prop('bank_shrub',u,.075,v,angle+offset*2.4,k*size);
        prop('fern_scan',u+.39*dz,.13,v-.39*dx,angle+offset,1.64*k);
      }
    }
    // 北寺塔的视线沿河心留出。两侧河埠随河道收窄，远处接原版古城。
    land(-106,-149,-11,-38); land(10,-145,103,-42);
    land(-11,-148,-6,-67); land(6,-145,10,-86);
    for(const [x,z,w,h,k] of [[-42,-47,9,6.7,0],
        [16,-46,8,4.3,1],[30,-46,12,6.3,0],[41,-48,9,4.1,3]])
      facade(x,z,0).home(w,h,k);
    for(const [x,z,w,h] of [[-15,-52,8,6.6],[-15,-60,7,4.2],[-10,-73,9,5.4],
        [14,-57,11,6.2],[16,-72,12,4.1],[10,-93,12,5.7]])
      facade(x,z,-Math.sign(x)*Math.PI/2).home(w,h,2);
    for(const x of [27.4,32.6])
      prop('lantern_a',x,3.1,-41.65,-Math.PI/2,0.95);
    // 西河埠：退进民居、巷口和挑廊，位置与 build_water2_street.py 共用一个原点。
    const quay=(model,x,y,z,yaw=0,scale=1)=>prop(model,x-23,y,z-38,yaw,scale);
    quay('west_quay',0,0,0);
    for (const x of [1.74,4.51,7.49,10.26]) quay('lantern_a',x,3.07,.25,-Math.PI/2,.79).quayLamp=true;
    quay('banner_blue',10.68,3.16,.36,-Math.PI/2,1.34);
    quay('tea_table_cn',3.11,.24,-.76,0,1.2);
    quay('stool_cn',2.21,.24,-.77,.03,1);
    quay('stool_cn',4.01,.24,-.66,-.29,1);
    quay('bucket_scan',-2.72,.24,-.3,.37,1.16);
    quay('basket_wicker',-3.31,.24,-.47,-.36,1.38);
    for(const x of [-9.1,-8.43,-5.67,.94,8.1]) quay('pot_a',x,.24,-.63,x,1.16);
    for(const [x,size] of [[-10.7,1.5],[-6.7,.88],[1.68,.83],[8,1.35],[9.12,.78]]) {
      quay('fern_scan',x,.25,-.11,1.2*x,size*1.66);
    }
    for(const x of [-10,-9.74,-7,-6.36,-2.53,1.56,2.42,7,9.6,10.3])
      quay('weed_scan',x,.25,-.16,1.7*x,1.33);
    prop('vine_drape',26,0.14,-42,-Math.PI/2,1.4);
    wall(-7,-113,Math.PI/2,55,2.2);
    wall(7,-121,-Math.PI/2,40,2.2);
    willow(-39.7,-39.3,1.11,2.85);
    willow(12.4,-44.2,.86,-1.23);
    thicket(-39.9,-39.5,0,1.08); thicket(12.7,-43.4,0,.71);
    tree(-51,-48,1.26); tree(-46,-53,1.43);
    tree(-9,-120,1.03); tree(16,-114,1.16);
    steps(12,-42,0,2.8);
    wall(24,-43,0,5,2.2);
    prop('bank_courtyard',-35,.1,-41,0,1.07); tree(23,-46,0.92); tree(13,-68,1.15); tree(-12,-82,1.28);
    boat(-17.1,-35.84,0.055,1.08,true); boat(7.7,-56,1.52);
    tree(-48,-43,1.1); tree(-61,-56,1.55);
    facade(-54,-44,0).home(10,4.6,2);
    // 一座远处的低平石桥。桥面低于玩家眼高，塔身留在河道尽端。
    kit.box(stone,0,0.43,-81,23,0.55,3.5);
    for(const x of [-4,4]) kit.box(stone,x,-0.94,-81,0.68,2.5,3.6);
    for(let x=-10;x<=10;x+=2) kit.box(stone,x,1.1,-79.3,0.18,0.9,0.18);
    kit.box(stone,0,1.42,-79.3,21,0.16,0.2);

    // 西园：两层树冠、曲折的院墙和架在水上的亭子。
    land(-111,-38,-49,34); land(-55,-19,-46,1);
    wall(-55,13,Math.PI/2,25,2.8); wall(-51,-19,Math.PI/2,23,2.1);
    wall(-58,24,0,16,2.6);
    for(const t of [[-52,23,1.3],[-54,7,1.4],[-59,1,1.65],
        [-49,-12,1.25],[-53,-23,1.3],[-55,-27,0.82],[-64,29,1.2]]) tree(...t);
    const pavilion=facade(-48,7,Math.PI/2);
    pavilion.box(wood,0,0,0,8,0.34,7);
    for(const s of [-1,1]) {
      for(const t of [-3.45,0,3.45]) {
        pavilion.box(wood,t,0.97,s*2.9,0.25,5.86,0.25);
        pavilion.box(stone,t,-1.1,s*2.9,0.46,2.3,0.46);
      }
      pavilion.box(wood,0,3.57,s*2.9,8,0.36,0.33);
      pavilion.box(wood,s*3.45,0.81,0,0.16,0.16,6);
      prop('lantern_a',-44.8,3.33,7+s*3.1,0,0.95);
    }
    pavilion.gable(8.5,7.8,3.85);
    // 坐凳、扶手和细格栏杆，亭后用漏窗打断白墙。
    for(const s of [-1,1]){
      pavilion.box(wood,s*3.23,0.58,0,0.57,0.13,5.7);
      for(let i=-7;i<=7;i++) pavilion.box(wood,s*3.45,0.96,i*0.35,0.09,0.72,0.065);
      pavilion.box(wood,s*3.45,1.34,0,0.14,0.12,6.0);
      pavilion.box(wood,0,3.18,s*2.89,7,0.09,0.08);
      for(let i=-14;i<=14;i++) pavilion.box(wood,i*0.235,3.36,s*2.89,0.055,0.29,0.1);
    }
    for(const t of [-17,-8,3,16,21]){
      const f=facade(t<0?-50.74:-54.74,t,Math.PI/2);
      f.box(wood,0,1.46,0,1.6,1.04,0.1);
      f.box(glass,0,1.46,0.04,1.48,0.93,0.055);
      for(let i=-3;i<=3;i++) f.box(plaster,0.19*i,1.46,0.1,0.05,0.92,0.08);
      f.box(plaster,0,1.46,0.1,1.45,0.055,0.08);
    }
    facade(-61,-35,0).home(12,5.9,2);
    facade(-53,-34,Math.PI/2).home(7,4.8,1);
    wall(-52,-35,Math.PI/2,7,2.3);
    willow(-47.8,-6.2,1.04,.42);
    willow(-50.6,17.5,1.12,-1.7);
    thicket(-48,-5.6,Math.PI/2,1.07);
    thicket(-49.85,18.4,Math.PI/2,.92);
    thicket(-50.05,1,Math.PI/2,.81);
    thicket(-49.25,-11.9,Math.PI/2,.98);
    wall(-64,1,Math.PI/2,12,2.3);
    facade(-70,.5,Math.PI/2).home(11,5.8,2);
    for (const z of [-13.2,-7.45,.1,15.8,20.4])
      prop('bank_trailing',z>2||z< -10?-48.96:-45.98,.15,z,Math.PI/2,.68);
    tree(-63,-9,1.52); tree(-68,-4,1.19);
    tree(-53,-32,1.14); tree(-61,-26,1.38);
    steps(-49,13,Math.PI/2); pier(-49,26,Math.PI/2,5.5,2.3);
    boat(-43,23,1.38);

    // 东岸：在码头后方分出一条东西向的支河，沿河能看到第二排房子。
    land(52,-42,112,-8); land(57,5,112,32);
    land(76,-8,110,-4); land(88,1,112,5);
    facade(58,-27,-Math.PI/2).home(10,6.2,1);
    facade(56,-15,-Math.PI/2).home(9,4.4,3);
    facade(66,-12,0).home(10,6.2,0);
    facade(69,9,Math.PI).home(11,4.4,0);
    facade(83,9,Math.PI).home(9,6.6,1);
    facade(63,22,-Math.PI/2).home(14,4.6,3);
    willow(53.25,-23,.93,-.17); willow(58.2,16,1.04,2.36);
    thicket(53.1,-23,Math.PI/2,.72); thicket(58.5,17,Math.PI/2,.9);
    tree(75,23,1.41); tree(71,28,1.24); tree(81,-19,1.1);
    tree(60,10,1.1); tree(71,-18,1.5); tree(54,-36,1.6);
    steps(52,-19,-Math.PI/2); pier(52,-10,-Math.PI/2,7.6,2.2);
    pier(57,12,-Math.PI/2,9,3); boat(46,-14,1.25,1.14); boat(51,9,0.1);
    boat(68,-3,-0.12,0.87);
    prop('banner_blue',52.15,3.6,-13,Math.PI,1.2);
    for (const [x,z] of [[52.9,-10],[53.5,-10.8],[58,11]]) {
      prop('basket_wicker',x,0.14,z,0,1.1);
    }
    prop('pot_a',52.6,-0.05,-13.1,0,1.3);
    // 南面开阔水域，保留东方之门和国金中心的轮廓，不在主视线填满房屋。
    land(-152,94,-7,139); land(9,94,118,136);
    land(-101,34,-71,60); land(81,32,116,68);
    for(const [x,z,s] of [[-76,40,1.35],[-80,49,1.58],[-83,57,1.1],[85,44,1.55],[88,55,1.1]]) tree(x,z,s);
    for(const [x,z,w,h] of [[-91,105,13,6.7],[-77,100,11,4.2],[-65,99,12,6.6],
        [-49,104,13,5.7],[-35,99,11,4.3],[-23,98,12,6.8],[22,105,12,5.9],
        [44,99,13,6.7],[57,101,10,4.2],[73,99,13,5.6],[89,100,12,6.4],[103,107,11,4.1]]) {
      const f=facade(x,z,Math.PI);
      f.home(w,h,Math.abs(x)%4);
      // 河埠一侧的山墙收高，压住两侧瓦垄。
      if (h>5 && Math.abs(x)%2!==0) {
        const side=Math.sign(x)*(w/2-.12);
        for(let i=0;i<3;i++) {
          const y=h+i*.56+.22, span=7.5-2*i;
          f.box(plaster,side,y,0,.34,.72,span);
          f.box(tile,side,y+.36,0,.49,.15,span+.22);
        }
      }
    }
    for(const [x,z,r] of [[-90,96,1.5],[-73,96,1.1],[-55,96,1.34],[-44,98,0.8],[-29,98,1.4],
        [-15,96,0.8],[14,96,0.8],[21,97,0.83],[30,97,1.1],[36,98,1.3],[63,96,1.36],
        [82,99,1.5],[94,96,1.45],[109,97,1.1]]) tree(x,z,r);
    // 河口在桥外向右折，里岸的瓦屋遮住远景层地面和水面交界。
    land(-12,140,26,150);
    land(-7,123,-3,140);
    wall(-4,126,Math.PI/2,6,1.45);
    wall(-6,123,Math.PI,4,1.45);
    facade(2,145,Math.PI).home(13,4.15,3);
    facade(-13,129,Math.PI/2).home(11,6.65,1);
    facade(14,120,-Math.PI/2).home(12,4.1,2);
    facade(26,118,Math.PI).home(14,7.6,3);
    facade(-37,114,Math.PI).home(15,7.35,2);
    wall(-8,121,Math.PI/2,21,1.8);
    wall(10,121,-Math.PI/2,21,1.65);
    wall(13,95,Math.PI,7.6,1.9);
    wall(-13,95,Math.PI,11.4,2.25);
    steps(18.5,94,Math.PI,3.2);
    pier(-23,94,Math.PI,5,2.3);
    boat(-19,91,-.31,.93);
    for(const [x,z,r] of [[-12,98,.74],[-19,108,1.48],[12,108,1.01],
        [29,112,1.64],[14,143,.56],[-30,123,1.32],[-51,117,1.62],[44,113,1.28]]) tree(x,z,r);

    // 小码头、檐廊和后排屋面切开白墙，给主河另一侧留下几处退进。
    for(const [x,w,h] of [[-57,9,2.64],[-35,10,2.83],[35,7.6,2.48],[56,11,2.9]]){
      const f=facade(x,94.8,Math.PI);
      f.box(wood,0,.12,1,w,.28,2.4);
      f.box(wood,0,h-.18,1.86,w,.22,.22);
      f.box(tile,0,h+.1,1.23,w+.6,.19,3.12,.22);
      for(let i=-2;i<=2;i++){
        f.box(wood,i*(w-.6)/4,(h-2.1)/2,1.86,.18,h+2.1,.2);
        f.box(stone,i*(w-.6)/4,-.8,1.86,.27,1.55,.29);
      }
    }
    wall(-62,95,Math.PI,18,2.36);
    wall(72,95,Math.PI,22,1.91);
    wall(35,97,Math.PI,11,1.96);
    facade(-58,120,Math.PI).home(12,6.1,1);
    facade(56,118,Math.PI/2).home(11,6.4,2);
    willow(-30,95.4,1.27,-.33); willow(33.7,96,1.12,2.55);
    thicket(-29.7,95.25,0,1.1); thicket(31.2,95.4,0,1.18);
    // 低层街坊沿河后退，在古城瓦脊和园区天际线之间显出树梢。
    for(const [x,z,k] of [[-19,137,1.5],[-16,143,1.05],[20,144,1.1],[22,134,1.53],
      [-32,142,1.46],[-13.5,145,.81],[31,138,1.29]]) tree(x,z,k);
    tree(-2.7,149,.65); tree(4.7,149,.57);
    // 远岸石拱桥只参与主场景静态合批和水面倒影，不改变对战边界。
    const cx=1, cz=108;
    const deck=u=>3.52-.015*u*u;
    const soffit=u=>-1.2+4.02*Math.sqrt(Math.max(0,1-u*u/49));
    for(let j=-26;j<26;j++){
      const u=(j+.5)*.5, y=deck(u), bottom=soffit(u);
      kit.box(stone,cx+u,(y+bottom)/2,cz,.502,y-bottom,3.36);
      kit.box(cap,cx+u,y,cz,.52,.19,3.6,{rz:Math.atan(-.030*u)});
    }
    for(const side of [-1,1]){
      for(let i=0;i<6;i++)
        kit.box(stone,cx+side*(13.2+i*.37),.42-i*.09,cz,.4,1.15-i*.18,3.48);
      for(let j=0;j<35;j++){
        const a=(j+.5)*Math.PI/35, x=Math.cos(a), y=Math.sin(a);
        const len=Math.hypot(7*y,4.02*x)*Math.PI/35;
        kit.box(cap,cx+7*x,-1.2+4.02*y,cz+side*1.7,len*.98,.57,.22,
          {rz:Math.atan2(-4.02*x,7*y),color:j%3?[1.2,1.15,1.1]:[.91,.9,.86]});
      }
      for(let j=-8;j<=8;j++){
        const u=j*1.6, y=deck(u), z=cz+side*1.58;
        kit.box(cap,cx+u,y+.44,z,.24,1.15,.26);
        kit.box(cap,cx+u,y+1.05,z,.34,.19,.34);
        if(j<8) for(const h of [.32,.82])
          kit.box(stone,cx+u+.8,deck(u+.8)+h,z,1.67*Math.hypot(1,.030*(u+.8)),.16,.21,
            {rz:Math.atan(-.030*(u+.8))});
      }
    }
    steps(62,32,Math.PI); pier(71,32,Math.PI,6.5,2.5);
    facade(81,27,Math.PI).home(14,6.5,2);
    facade(91,39,-Math.PI/2).home(11,4.5,1);
    facade(-57,29,Math.PI).home(10,5.7,0);
    tree(73,29,1.1); tree(-50,31,1.22);
    boat(18,49,-0.24,1.22); boat(-32,71,0.08,1.05);
  }
  let weather;
  function build(layout) {
    sampling=true;
    banks();
    sampling=false;
    // 西河埠独立模型的十级石阶。
    for(let j=0;j<10;j++){
      const y=.11-j*.184,z=-38+.29+j*.39;
      waterside.push(new THREE.Box3(new THREE.Vector3(-25.22,y-.11,z-.21),new THREE.Vector3(-22.44,y+.11,z+.21)));
    }
    for(const b of layout.boxes) {
      const [x,y,z]=b.min,[X,Y,Z]=b.max,w=X-x,d=Z-z;
      const target=replacesShell(b)?proxy:kit;
      const f=facade((X+x)/2,(Z+z)/2,0,target);
      if (b.tag==='paving') {
        // 让原来混凝土块般的临水侧面有压顶、石砌驳岸与贴水湿痕。
        const stoneFace = (cx,cz,angle,len) => {
          const side=facade(cx,cz,angle);
          side.box(stone,0,-0.97,0,len,1.9,0.05);
          side.box(stone,0,-1.54,0.025,len,0.55,0.02,0,[0.42,0.5,0.37]);
          side.box(stone,0,-0.12,0.06,len,0.23,0.15);
        };
        if(Math.abs(x)===3.5) stoneFace(x,(z+Z)/2,-Math.PI/2,d);
        if(Math.abs(X)===3.5) stoneFace(X,(z+Z)/2,Math.PI/2,d);
        if(z===20) stoneFace((x+X)/2,z,Math.PI,w);
        if(Z===-20) stoneFace((x+X)/2,Z,0,w);
        if(z===-15 || z===-26) stoneFace((x+X)/2,z,Math.PI,w);
        if(Z===15 || Z===26) stoneFace((x+X)/2,Z,0,w);
      }
      if(b.tag==='archdeck') {
        // 弧形券石，沿椭圆切线排列，两面均可见
        for (let i=0;i<25;i++) {
          const a=Math.PI*(i+0.5)/25, u=Math.cos(a), v=Math.sin(a);
          const len=Math.hypot(3.5*v,1.85*u)*Math.PI/25;
          for (const sign of [-1,1]) kit.box(cap,3.5*u,1.64+1.85*v,2.06*sign,len*.975,0.45,0.18,
            {rz:Math.atan2(-1.85*u,3.5*v),color:i%3?[1.32,1.28,1.19]:[1.12,1.1,1.03]});
        }
      }
      if(b.tag==='house') {
        if(d>w) facade((X+x)/2,(Z+z)/2,Math.PI/2).gable(d,w,Y);
        else f.gable(w,d,Y);
        for(const a of [0,Math.PI]) {
          const face=facade((X+x)/2,(Z+z)/2,a,target);
          face.windows(w,4.96,d/2);
          face.windows(w,1.8,d/2);
        }
      }
      if(b.tag==='roof') {
        if(d>w) facade((X+x)/2,(Z+z)/2,Math.PI/2).gable(d,w,Y);
        else f.gable(w,d,Y,y<4&&w>12?-Math.sign(z):0);
        if(y<4) for(const sign of [-1,1]) f.box(wood,0,y-0.13,sign*(d/2-0.35),w,0.26,0.2);
      }
      if(['gardenwall','screenwall','screen','mansion','teahouse'].includes(b.tag)) {
        if(y<1) f.box(stone,0,0.26,0,w+0.08,0.52,d+0.08);
        if(Y!==5) f.box(tile,0,Y,0,w+0.25,0.19,d+0.25);
        if(Math.max(w,d)>4 && Y>7.5 && y<.1) {
          for(const a of (w>d?[0,Math.PI]:[Math.PI/2,-Math.PI/2]))
            facade((X+x)/2,(Z+z)/2,a).windows(Math.max(w,d),5.9,Math.min(w,d)/2);
        }
      }
      if(b.tag==='column') {
        f.box(stone,0,0.22,0,0.45,0.44,0.45);
        f.box(wood,0,3.65,0,0.86,0.22,0.48);
        if(Math.abs(z)>14) {
          prop('lantern_a',(X+x)/2,3.74,(Z+z)/2-Math.sign(z)*0.61,0,0.86);
          f.box(wood,0,3.77,-Math.sign(z)*0.38,0.1,0.12,0.86);
        }
      }
      if(b.tag==='mansion' && w>16) {
        const sign=Math.sign(z), outside=facade((X+x)/2,Z*0.5+z*0.5,sign>0?0:Math.PI);
        for(const u of [-6,0,6]) {
          outside.box(wood,u,1.92,0.23,2.1,1.45,0.15);
          outside.box(glass,u,1.92,0.33,1.93,1.3,0.08);
          for(let j=-4;j<=4;j++) outside.box(wood,u+j*0.2,1.92,0.41,0.06,1.32,0.06);
          outside.box(stone,u,1.17,0.35,2.35,0.12,0.4);
        }
      }
      if(b.tag==='bankEdge') {
        const edge=facade((X+x)/2,(Z+z)/2,w>d?0:Math.PI/2),len=Math.max(w,d);
        edge.box(stone,0,0.13,0,len,0.26,0.4);
        edge.box(stone,0,0.78,0,len,0.14,0.22);
        for(let i=0,n=Math.ceil(len/2.5);i<=n;i++) edge.box(stone,(i/n-0.5)*len,0.52,0,0.27,1.04,0.27);
      }
    }
    // 只在门洞外侧实墙和码头石缝植入藤蔓，不侵入门洞或玩家瞄准高度。
    for (const side of [-1,1]){
      const a=side>0?-Math.PI/2:Math.PI/2;
      prop('bank_climber',-27.04*side,0,4.75*side,a,1.01);
      prop('bank_climber',-27.04*side,0,-5.13*side,a,.94);
      for (const z of [-5.14,-4.63,4.52,5.07]){
        prop('fern_scan',-27.15*side,.04,z*side,a+z,1.48);
        prop('weed_scan',-27.22*side,.02,z*side,a-z,1.27);
      }
      for(const x of [-20.1,-18.9,-13.7,-8.4]){
        prop('bank_trailing',side*x,.08,-19.93*side,side>0?0:Math.PI,.36);
      }
    }
    buildCraft(THREE,kit,layout,{...materials,glass},prop,proxy);
    if(kit.add)streetLife(THREE,kit,materials,prop);
    kit.flush();
    weather=streetLight(THREE,props,Object.values(materials),glass);
    finishAlleys(THREE,layout,materials,streetMaps.bank_plaster_base.map,props);
  }
  // 挡雨图在 GLB 下载前生成。分段覆盖屋坡，巷口与台阶上方仍露天。
  const quayRoofs=[];
  for (const [x,y,z,w,d] of [[6,6.79,-3.52,10.35,9.61],[-6.42,3.91,-4.27,8.62,7.89],[-.56,7.39,-10.9,7.28,6.1]]) {
    for(let i=0;i<8;i++){
      const h=y+.21*d*Math.pow(1-Math.abs((i+.5)/4-1),1.46);
      const low=z-38-d/2+d*i/8;
      quayRoofs.push(new THREE.Box3(new THREE.Vector3(x-23-w/2,0,low),new THREE.Vector3(x-23+w/2,h,low+d/8)));
    }
  }
  return {water,shore,waterside,surface,build,props,dressStreet,mooredBoat,quayRoofs,core,proxy,fallback,replacesShell,
    weather(w){
      weather(w);
      const k=.28+(w.lamps??0)*1.43;
      paper.emissive.setRGB(k,k*.46,k*.13);
    }
  };
}
