import { stairBoxes, mirror, RAIL_AIR } from './map_layout.js';

const LOW = 1.1, TALL = 3.2, WALLH = 6.5, TOPW = 9;
const T = 0.4; // 墙厚

function box(x0, y0, z0, x1, y1, z1, kind, level, extra = {}) {
  return { min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], kind, level, ...extra };
}
const pt = (level, x, z) => ({ level, x, z });
const mpt = (p) => ({ level: p.level, x: -p.x, z: -p.z });

// 公共小工具：h = 半边盒子数组
function kit(h, Y) {
  return {
    floor: (x0, z0, x1, z1, y, lv, surf = 'concrete', tag, depth = 0.3) => h.push(box(x0, y - depth, z0, x1, y, z1, 'slab', lv, { surf, tag })),
    wall: (x0, z0, x1, z1, y0, y1, lv = 'L2', surf = 'concrete', tag = 'wall') => h.push(box(x0, y0, z0, x1, y1, z1, 'core', lv, { surf, tag })),
    cover: (x0, z0, x1, z1, y, ht, lv = 'L2', surf = 'wood', tag = 'crate') => h.push(box(x0, y, z0, x1, y + ht, z1, 'cover', lv, { surf, tag })),
    col: (x, z, r, y0, y1, lv = 'L2', tag = 'column', surf = 'wood') => h.push(box(x - r, y0, z - r, x + r, y1, z + r, 'column', lv, { surf, tag })),
    rail: (x0, z0, x1, z1, y, lv, tag = 'balustrade', surf = 'concrete') => h.push(box(x0, y, z0, x1, y + 1.0, z1, 'rail', lv, { airRel: RAIL_AIR, surf, tag })),
    stairs: (x0, z0, x1, z1, y0, y1, axis, lv, tag = 'steps', surf = 'concrete') => { for (const s of stairBoxes(x0, z0, x1, z1, y0, y1, axis)) h.push({ ...s, kind: 'stair', level: lv, surf, tag }); },
    deco: (x0, y0, z0, x1, y1, z1, tag, lv = 'L2') => h.push(box(x0, y0, z0, x1, y1, z1, 'net', lv, { nocollide: true, tag })), // 只有外观：水面、瓦檐
    Y,
  };
}

function finish(self, half, linksHalf, spawnA, spawnZone, bounds, levels, extra = {}) {
  const boxes = [...self, ...half, ...half.map(mirror)];
  const mp = (p) => [-p[0], p[1], -p[2]];
  const mr = (r) => ({ ...r, x0: -r.x1, z0: -r.z1, x1: -r.x0, z1: -r.z0 });
  const links = [...linksHalf, ...linksHalf.map((k) => ({ ...k, from: mpt(k.from), to: mpt(k.to) }))];
  const towers = [{ id: 'A', x0: bounds.x0, z0: bounds.z0, x1: 0, z1: bounds.z1 }, { id: 'B', x0: 0, z0: bounds.z0, x1: bounds.x1, z1: bounds.z1 }];
  return {
    boxes, links, spawns: { A: spawnA.map((p) => [...p]), B: spawnA.map(mp) },
    holes: [], mezz: [], bounds: { ...bounds }, towers,
    spawnZones: { A: { ...spawnZone }, B: { ...mr(spawnZone), y: spawnZone.y } },
    frontZones: [], laneMids: extra.laneMids || {}, levels, cn: extra.cn,
    ...(extra.water ? { water: extra.water.map((r) => ({ ...r })) } : {}),   // 能蹚的水面（矩形，整图坐标，已含对称件）；正式水乡不带这个字段
  };
}

// 外圈：四面高墙（白墙灰瓦的院墙外观），挡人一直挡到 TOPW
// gapX = [x0, x1]（1.8.0 水乡）：z 两头的围墙在这一段换成“水栅”——照旧拦人（进碰撞、寻路），但 airRel 0 让子弹和视线整段穿过，
// 顺着河道往两头看的视线保持开阔（设计 6.2）；精模里搭成看得见缝的栅栏。
function perimeter(h, B, K, gapX = null) {
  K.wall(B.x0 - T, B.z0 - T, B.x0, B.z1 + T, -3, TOPW, 'L2', 'concrete', 'outer');
  for (const [za, zb] of [[B.z0 - T, B.z0], [B.z1, B.z1 + T]]) {
    if (!gapX) { K.wall(B.x0, za, 0, zb, -3, TOPW, 'L2', 'concrete', 'outer'); continue; }
    K.wall(B.x0, za, gapX[0], zb, -3, TOPW, 'L2', 'concrete', 'outer');
    h.push(box(gapX[0], -3, za, gapX[1], TOPW, zb, 'core', 'L2', { surf: 'wood', tag: 'watergate', airRel: 0 }));
    if (gapX[1] < 0) K.wall(gapX[1], za, 0, zb, -3, TOPW, 'L2', 'concrete', 'outer');
  }
}

// =====================================================================
export function buildWater2() {
  const B = { x0:-36, x1:36, z0:-26, z1:26 };
  const D = -2, U = 4, CX = 3.5;
  const levels = [{id:'L1',y:D},{id:'L2',y:0},{id:'L3',y:U}];
  const self = [], h = [], K = kit(h);
  // 外河在可玩区外。低石栏负责可见边界，水栅沿用原来的越界限制。
  perimeter(h, B, K, [-CX, 0]);
  for (const b of h) if (b.tag === 'outer') {
    b.tag = 'bankEdge'; b.airRel = 3.85;
  }
  self.push(box(-CX, -2.3, -26, CX, D, 26, 'slab', 'L1', { surf:'concrete', tag:'riverbed' }));
  self.push(box(-CX, -1.65, -26, CX, -1.6, 26, 'net', 'L1', { nocollide:true, tag:'water' }));
  for (const z of [-14,14]) self.push(box(-CX,-0.15,z-2,CX,0,z+2,'slab','L2',{surf:'concrete',tag:'flatbridge'}));
  K.stairs(-11,-2,-CX,2,0,U,'x','L2','archsteps','concrete');
  self.push(box(-CX,U-0.6,-2,CX,U,2,'slab','L3',{surf:'concrete',tag:'archdeck'}));
  // 桥洞用同一组拱腹高度生成石砌面和碰撞，河床最小净空 3.5 米。
  for (let i=0;i<14;i++) {
    const x = -CX+i*0.25;
    const base = 1.5+1.85*Math.sqrt(1-(x/CX)**2);
    K.wall(x,-2,x+0.25,2,base,U-0.6,'L3','concrete','archstone');
  }
  for (const z of [-2.12,2]) K.rail(-CX,z,0,z+0.12,U,'L3');
  const CN = { x0:-22, x1:-CX, z0:-20, z1:-15 };
  const floor = (x,z,X,Z) => K.floor(x,z,X,Z,0,'L2','concrete','paving',2.3);
  floor(-36,-26,-22,-15); floor(-22,-26,-CX,-20); floor(-36,-15,-CX,26);
  K.floor(-22,-20,-CX,-15,D,'L1','concrete','canalbed');
  K.deco(-22,-1.65,-20,-CX,-1.6,-15,'water','L1');
  K.stairs(-11,-17,-15,-15,D,0,'x','L1','canalsteps','concrete');
  K.stairs(-CX,17,-1.5,22,D,0,'z','L1','watersteps','concrete');
  const wall = (x,z,X,Z,t='gardenwall',top=3.4,base=0) =>
    K.wall(x,z,X,Z,base,top,'L2',t==='lintel'||t==='roof'?'wood':'concrete',t);
  const roof = (x,z,X,Z,y=3.9) => wall(x,z,X,Z,'roof',y+0.24,y);
  const post = (x,z) => K.col(x,z,0.14,0,3.9,'L2','column','wood');
  // 北岸保留两端的上岸通道，檐廊内侧不摆箱筐。
  wall(-21,-22.8,-10,-20,'house',6.4);
  wall(-26.6,-10,-19,-3,'house',6.4);
  roof(-22,-15.4,-4,-9.9);
  for (const x of [-21,-16,-10,-5]) post(x,-14.7);
  for (const [a,b] of [[-22,-15.8],[-13.6,-11.2],[-6,-4]]) K.rail(a,-15,b,-14.9,0,'L2');
  for (const [a,b] of [[-12,-2.1],[2.1,12],[16,21]]) K.cover(-3.8,a,-CX,b,0,0.7,'L2','concrete','curb');
  // 茶楼，楼板下净空 3.7 米
  wall(-19,-10,-18.6,-2,'teahouse',7.8);
  wall(-18.6,-2.4,-11,-2,'teahouse',7.8);
  wall(-18.6,-10,-15.4,-9.6,'teahouse',7.8);
  wall(-12.6,-10,-11,-9.6,'teahouse',7.8);
  wall(-15.4,-10,-12.6,-9.6,'lintel',7.8,3);
  wall(-11.4,-9.6,-11,-8,'teahouse',5);
  wall(-11.4,-5,-11,-2.4,'teahouse',5);
  wall(-11.4,-8,-11,-5,'lintel',5,3);
  wall(-11.4,-9.6,-11,-2.4,'teahouse',7.8,7);
  K.floor(-16,-9.6,-11.4,-2.4,U,'L3','wood','teafloor');
  K.floor(-18.6,-9.6,-16,-9,U,'L3','wood','teafloor');
  K.stairs(-18.6,-4,-16,-9,0,U,'z','L2','teastairs','wood');
  roof(-19,-10,-11,-2,7.8);
  // 出生院，照壁距门 3.2 米，外侧留 3 米绕行。
  for (const s of [-1,1]) {
    wall(-27,1.6*s,-26.6,9.4*s);
    wall(-36,9*s,-33,9.4*s); wall(-30,9*s,-27,9.4*s);
    wall(-33,5.4*s,-30,5.8*s,'screenwall');
  }
  wall(-27,-1.6,-26.6,1.6,'lintel',3.4,3);
  K.cover(-32,-0.7,-30.8,0.7,0,LOW,'L2','concrete','well');
  // 广场小亭
  roof(-21,2,-15,8);
  for(const x of [-20.5,-15.5]) for(const z of [2.5,7.5]) post(x,z);
  K.cover(-18.6,4.4,-17.4,5.6,0,LOW,'L2','concrete','stonetable');
  K.cover(-12,6,-10.6,8,0,LOW,'L2','wood','cart');
  K.cover(-24,5,-22.8,6.2,0,LOW,'L2','concrete','vat');
  // 宅院：门厅、天井、走马楼、大厅
  const house = (x,z,X,Z) => wall(x,z,X,Z,'mansion',7.8);
  const lintel = (x,z,X,Z) => wall(x,z,X,Z,'lintel',7.8,3);
  house(-27,9.4,-19,9.8); lintel(-19,9.4,-16,9.8); house(-16,9.4,-8,9.8);
  house(-27,21,-8,21.4);
  for(const [x,a,b] of [[-27,15.5,18.5],[-22,10.5,13.5],[-14,12,18],[-8.4,12.5,15.5]]) {
    house(x,9.8,x+T,a); lintel(x,a,x+T,b); house(x,b,x+T,21);
  }
  roof(-27,9.4,-21.6,21.4,7.8); roof(-21.6,18,-14,21.4,7.8); roof(-14,9.4,-8,21.4,7.8);
  K.stairs(-21.6,14,-19,18,0,U,'z','L2','gallerystairs','wood');
  K.floor(-21.6,18,-14,21,U,'L3','wood','gallery');
  K.rail(-19,18,-14,18.1,U,'L3','balustrade','wood');
  wall(-11.4,12.6,-11,15.4,'screen');
  // 南檐廊：柱内净宽 4.06 米
  roof(-27,21.4,-8,26);
  for (const x of [-26,-21,-16,-11,-8.5]) post(x,25.6);
  const stair = (from,to) => ({kind:'stair',from,to,oneWay:false});
  const linksHalf = [
    stair(pt('L2',-11.6,0),pt('L3',-2.8,0)),
    stair(pt('L1',-10.4,-16),pt('L2',-15,-14.3)),
    stair(pt('L1',-2.5,16.5),pt('L2',-4.2,22.3)),
    stair(pt('L2',-17.3,-3.4),pt('L3',-16.5,-9.1)),
    stair(pt('L2',-20,13.4),pt('L3',-20,18.7))
  ];
  const spawnA = [[-31,0,-4.7],[-31,0,4.7],[-28,0,-6],[-28,0,6]];
  const water = [{x0:-CX,x1:CX,z0:-26,z1:26},CN,{x0:CX,x1:22,z0:15,z1:20}];
  return finish(self,h,linksHalf,spawnA,{x0:-36,z0:-9,x1:-27,z1:9,y:0},B,levels,{
    cn:{name:'江南水乡 v2',id:'water2',U,D},water,
    laneMids:{north:[-13,0,-12],arch:[0,U,0],river:[0,D,-5],canal:[-15,D,-18],gallery:[-17,U,19],alley:[-15,0,23.6]}
  });
}

export const CN_MAPS = {water2:{name:'苏州 · 江南水乡',build:buildWater2}};
export function buildCnMap(id) { const m = CN_MAPS[id]; return m ? m.build() : null; }
