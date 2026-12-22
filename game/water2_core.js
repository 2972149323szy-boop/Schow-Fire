// 对照 build_water2_core.py。各建筑的局部原点在门心、临水墙外皮或亭心。
// 两岸共用网格，牌匾仍由街巷系统按阵营单独绘制。
export const coreBuildings=[
  ['core_shop',-15.5,-20,0],
  ['core_tea',-11,-6.5,0],
  ['core_pavilion',-18,5,0],
  ['core_gate',-27,0,-Math.PI/2],
  ['core_hall',-17.5,9.4,Math.PI]
];
export function replacesShell(b){
  const x=Math.abs((b.min[0]+b.max[0])/2),z=Math.abs((b.min[2]+b.max[2])/2);
  return (b.tag==='house'&&z>19) ||
    (b.tag==='roof'&&x===18&&z===5) ||
    (b.tag==='column'&&z<9);
}

// 待五套建筑均可用再一起切换。碰撞、挡雨盒和子弹材质始终沿用 map_cn 布局。
export async function loadCore(T,load,materials){
  const group=new T.Group();
  group.name='water2_core';
  const shared=new Map();
  const light=materials.paper;
  const sources=await Promise.all(coreBuildings.map(([name])=>load('assets/models/props_water/'+name+'.glb')));
  for(const [i,{scene}] of sources.entries()){
    const [name,x,z,a]=coreBuildings[i];
    scene.traverse(node=>{
      if(!node.isMesh)return;
      const key=node.material.name.replace(/^core_/,'');
      if(!node.geometry.attributes.color||!node.geometry.attributes.uv)throw Error(name+' 缺少顶点色或 UV');
      if(!shared.has(key)){
        const src=materials[key];
        const m=src ? src.clone() : node.material;
        if(src){
          m.onBeforeCompile=src.onBeforeCompile;
          m.customProgramCacheKey=src.customProgramCacheKey;
          // 纸灯在切换天气时更新，保留同一发光颜色。
          if(src===light)m.emissive=light.emissive;
        }
        // 窗纸透光与檐下石板漫反射，避免逆光面发黑。
        if(key==='glass')m.emissive.setRGB(.048,.031,.015);
        if(key==='WOOD')m.color.multiplyScalar(1.31);
        if(key==='fabric')m.emissive.setRGB(.021,.011,.004);
        m.vertexColors=true;
        m.name='prop_core_'+key;
        // 瓦坡底板和室内外薄木饰面双面受光。
        m.side=T.DoubleSide;
        m.userData.quayWet=true;
        shared.set(key,m);
      }
      node.material=shared.get(key);
      node.castShadow=key!=='paper';
      node.receiveShadow=true;
      node.userData.noRoof=true;
    });
    for(const sign of [1,-1]){
      const o=scene.clone();
      o.name=name;
      o.position.set(sign*x,0,sign*z);
      o.rotation.y=a+(sign===1?0:Math.PI);
      group.add(o);
    }
  }
  return group;
}
