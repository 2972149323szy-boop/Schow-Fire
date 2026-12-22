// 1.8.0《江南水乡 · 苏州晚霞》的纯数据 + 纯函数（不依赖 three，Node 测试也吃）：
// 水面高度、晚霞光照参数、设计好的对枪线；后面任务再加河道几何（RIVER / SLICE）和远景摆放（FAR_WATER）。
//
// 方位约定（罗盘，和真实苏州一致，设计 6.1）：0 = 北 = 世界 +x，90 = 东 = +z，180 = 南 = −x，270 = 西 = −z（太阳那头、北寺塔）。
// 世界坐标：x / z 水平，y 向上，米；布局是 map_cn.js 的 buildWater()（河道 x ∈ [−3.5, 3.5]，河底 −2）。

/** 水面世界 y：buildWater 河底 D = −2，水面在河底上方 0.4 米 */
export const WATER_Y = -1.6;

/** 罗盘方位 + 仰角（度）→ 世界单位向量 [x, y, z]（和 game.js skydayWeather 的 az 同一个约定） */
export function bearingToDir(bearingDeg, elevDeg) {
  const b = bearingDeg * Math.PI / 180, e = elevDeg * Math.PI / 180;
  return [Math.cos(e) * Math.cos(b), Math.sin(e), Math.cos(e) * Math.sin(b)];
}

/** 世界水平方向 (dx, dz) → 罗盘方位（度，[0, 360)） */
export function bearingOf(dx, dz) {
  return ((Math.atan2(dz, dx) * 180 / Math.PI) % 360 + 360) % 360;
}

// 晚霞（火烧云，设计 1 / 6.3）：太阳顺着河道在西头（266°，比正西偏南 4°；北寺塔在偏北那一边），贴着屋顶（5°）。
// 光影照真实的来（2026-12-11 用户看样定 A2：晴天下午偏金色时分，原来 5° 晚霞嫌暗嫌怪）：太阳 19.5°，受光面暖白、背光面淡蓝灰。字段和 farview_data.js 的 SKYDAY 同名同义。
export const SUNSET = {
  sunBearingDeg: 266, sunElevDeg: 19.5,
  // 天空照片：Poly Haven「qwantani_late_afternoon」puresky（CC0），8192 原图 lanczos 缩到 4096×2048（ffmpeg -q:v 2）放 game/assets/tex/。
  // photoSunU：照片里最亮那团的中心（实测 u 0.601、仰角 19.5°，和 sunElevDeg 一致）
  photo: 'sky_afternoon.jpg', photoSunU: 0.601,
  sunCol: 0xffd6a5, sunI: 2.6,
  hemiSky: 0xb8b2a8, hemiGnd: 0x7a6c5e, hemiI: 1.35,   // 天光：暖灰（更真实 R1：原来淡蓝灰 0xa9b5c8，小物件 / 人的背光面发蓝）；地面回光：暖褐
  fog: 0xbcbab4, fogN: 120, fogF: 1500, haze: 0.3,     // 主场景雾远端 ≤ 主相机 far（1500），同 SKYDAY 的说明
  farFogN: 300, farFogF: 6000,
  exp: 1.4, bloom: 0.10, sat: 1.0, tint: [1.03, 0.99, 0.97], contrast: 1.08, vig: 0.2,   // bloom 0.28 时太阳那头的泛光把河里的人吃掉（river_sun c 0.31）；照片感 P4 民居推开后水面倒影暗了，0.15 时 river_sun 0.30–0.32，扫描 0.15/0.12/0.10/0.08 → 取 0.10
  // 对手：最后的阳光只在高处，人大多站在粉墙、石板的天光里——背景亮，把人压暗成剪影最好认（参数扫描：dimOut 0.6 → 0.22，6 个点位 1/6 → 6/6）
  // 1.8.0 任务 4（精模进来后重扫）：茶楼里是白灰墙（白模时是暗的）→ 室内补光 0.8 让人和墙一样亮（tea_window c 0.09），降到 0.25；
  // 出生口背景白墙 + 墙根石带，dimOut 0.22 时 c 0.32 < 0.327 → 0.12。扫描：dimOut 0.2 / 0.1 → spawn c 0.33 / 0.345；fillIn 0.4 / 0.2 → tea c 0.26 / 0.36
  fill: 0.04, fillIn: 0.25, dimOut: 0.12, dimIn: 0.6,
  skyGain: 1.3, farHemiK: 1.0, farSunK: 1.0,
  shadowExt: 60,                                         // 阴影相机半宽：图半宽 26 + 图外 30 米（太阳几乎顺 z，垂直方向是 x）
  // 照片感 P4：空气透视（起点 40 米、密度 0.006 → 100 米外约 0.3；朝太阳那头往太阳色偏）+ 分区调色（暗部偏紫蓝、亮部偏暖）
  aerial: { start: 40, density: 0.006, sunPow: 6, sunMix: 0.30, sunCol: 0xffd6a5 },
  // 远景层（几公里外的塔和楼）：起点 / 密度照原来的线性雾 300–6000 米在 2.5 公里处的浓度（0.39）配；太阳偏色那三项着色器里和主场景共用（aerial 的值）
  farAerial: { start: 300, density: 0.00022, sunPow: 6, sunMix: 0.55, sunCol: 0xffd6a5 },
  shadowTint: [1.02, 1.0, 0.96], highTint: [1.05, 1.0, 0.93],   // 更真实 R1：暗部原来偏紫蓝 [0.95, 0.97, 1.07]，用户 2026-12-12 不要任何地方偏蓝 → 暗部也略偏暖
  // 更真实 R1：光照贴图（天光 + 反弹）的亮度和白平衡，game.js applyWeather 读。烘的是蓝天光（暗部 B/R 1.21）→ 白平衡到中性偏暖；
  //   亮度 3.0 → 2.5 让阴影更沉、对比更强（扫描 1212_124840：3.0 / 2.4 / 2.0 对手能见度都远高于门槛，最低 0.42 vs 0.327）
  //   第二轮：洗衣院地面 / 屋檐底还偏蓝（只看得到天的地方光照贴图最蓝）→ 先把光照贴图饱和度压到 giSat，再乘温和的白平衡
  //   第三轮：饱和度几乎没用（洗衣院 +2.6）→ 蓝的是地面反出的天空（环境图不被墙挡）→ specOcc 按光照贴图亮度压环境反射
  //   第四轮：specOcc 1 洗衣院 +2.6 → +1.0 但暗部压成死黑、spawn_exit 能见度 0.31 < 0.327 → 降强度 + 反射也去饱和
  //   第五轮（1212，定稿）：暗部 B−RG 出生院 −11.3 / 南巷 −4.3 / 茶楼 −3.9 / 北巷 −1.9 / 洗衣院 +1.0（原来 +4.8～+14.1），能见度最低 spawn_exit 0.42
  giGain: 2.4, giSat: 0.35, giWB: [1.06, 1.0, 0.92], specOcc: 0.35,
  aoI: 2.0,   // N8AO 强度（别的天气 4.5）：光照贴图里已经有天光的遮挡，屏幕空间 AO 再压 4.5 就双重变暗、低画质（没后期）和高画质差 27%
};

// 设计好的对枪线（只写 half 一边，mirrorLine 补另一边）。用途：小物件 / 精模不许挡（设计 6.2），能见度点位也照它们取。
// 河道三条在 y = −0.8（河里站着的人的胸口），z 只到 ±10.5：两座平桥（板底 −0.4）之间、从拱桥底下（2.4）过，x = ±1.8 避开河埠头台阶
export const SIGHT_LINES = [
  { id: 'arch_tea', a: [-10.2, 4.6, -6.5], b: [1.0, 4.6, 0.5] },      // 西茶楼二楼长窗 ↔ 拱桥顶
  { id: 'river_c', a: [0, -0.8, -10.5], b: [0, -0.8, 10.5] },
  { id: 'river_n', a: [1.8, -0.8, -10.5], b: [1.8, -0.8, 10.5] },
  { id: 'river_s', a: [-1.8, -0.8, -10.5], b: [-1.8, -0.8, 10.5] },
  { id: 'lane_n', a: [-16.5, 1.6, -12.5], b: [-3.5, 1.6, -12.5] },    // 北巷：过街楼出口 → 北平桥口（照片感 P1 起；原来从出生区北口 x −21 开始）
  { id: 'spawn_exit', a: [-11.0, 1.6, 0.6], b: [-18.6, 1.2, -3.8] },  // 河边空地 → 出生口影壁南侧
];

/** 中心对称补另一边：[x, y, z] → [−x, y, −z] */
export function mirrorLine(l) {
  const m = (p) => [-p[0], p[1], -p[2]];
  return { id: l.id + '_m', a: m(l.a), b: m(l.b) };
}

// 河道（任务 3）：inner = buildWater 的河道（能进）；outer = 图外只能看的水面。
// 两头各：河道往外延伸 22 米（z 18 → 40），汇进一条横着的宽河（z 40 → 100，宽 60 米，东西各 150 米），对岸的低矮房子在 100 米开外。
// 这样顺河往西看，北寺塔（~275°）和最后一道阳光（266°）不会被图外的房子挡住（设计 6.2 / 6.3）。
export const RIVER = {
  inner: { x0: -3.5, x1: 3.5, z0: -18, z1: 18 },
  outer: [
    { x0: -3.5, x1: 3.5, z0: -40, z1: -18 }, { x0: -150, x1: 150, z0: -100, z1: -40 },
    { x0: -3.5, x1: 3.5, z0: 18, z1: 40 }, { x0: -150, x1: 150, z0: 40, z1: 100 },
    { x0: -3.5, x1: 3.5, z0: -130, z1: -100 }, { x0: -3.5, x1: 3.5, z0: 100, z1: 130 },   // 任务 5：远岸河口，河道穿过宽河接着走（130 米外交给远景层）
  ],
};

// 样板段（任务 3–8）：half 一侧（西岸北段 + 茶楼 + 拱桥西头 + 北平桥），原值 { x0: -21, x1: 3.5, z0: -18, z1: 2.2 }。
// 任务 9 铺满（2026-12-12 用户：“把地图里的所有精细建模都先给建好，不要留白膜”）：null = 全图交给精模，灰盒子全藏
export const SLICE = null;

// 远景（任务 5）：西边 450 米是北寺塔（河道口正对着它）；东边一两公里是园区：东方之门、苏州国金中心（IFS）和一片高楼
// （真实在五六公里外，压缩到 1–2.5 公里，罗盘里距离不显示）；别的方向是古城一片白墙黛瓦。
// x / z 世界坐标（米），方位见 bearingOf；sxz × 35 ≈ 真实半宽（罗盘判断准星有没有落在楼身上）；build_far.py 通过 export_far.mjs 读同一份数据
const _mulberry = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function eastTowers(lms) {
  const r = _mulberry(20261209), out = [];
  for (let i = 0; i < 26; i++) {
    const b = 72 + 36 * r(), d = 1000 + 1450 * r(), br = b * Math.PI / 180;
    const t = { x: +(d * Math.cos(br)).toFixed(1), z: +(d * Math.sin(br)).toFixed(1), w: +(22 + 22 * r()).toFixed(1), d: +(22 + 22 * r()).toFixed(1), h: +(80 + 170 * r()).toFixed(1) };
    if (lms.some((l) => Math.hypot(l.x - t.x, l.z - t.z) < 90)) continue;                       // 不和地标挤在一起
    if (out.some((o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 12 && Math.abs(o.z - t.z) < (o.d + t.d) / 2 + 12)) continue;   // 楼和楼之间至少 12 米
    if (lms.some((l) => Math.abs(bearingOf(l.x, l.z) - b) < 3.5 && d < Math.hypot(l.x, l.z))) t.h = Math.min(t.h, 70);   // 挡在地标前面的压矮
    out.push(t);
  }
  return out;
}
const _FAR_LM = [
  { id: 'beisi', name: '北寺塔', x: 19.6, z: -449.6, height: 76, sxz: 0.35, layer: '3d' },          // 方位 272.5°（太阳 266° 往北 6.5°）、450 米；副阶平面直径 30 米
  { id: 'gate', name: '东方之门', x: -68, z: 1298, height: 301.8, sxz: 0.95, layer: '3d' },         // 方位 93°、1.3 公里
  { id: 'ifs', name: '苏州国金中心', x: 110, z: 2097, height: 450, sxz: 0.85, layer: '3d' },        // 方位 87°、2.1 公里
];
export const FAR_WATER = {
  streetY: 0,
  landmarks: _FAR_LM,
  towers: eastTowers(_FAR_LM),
  // 古城屋顶：主场景占着的那块（keep）外面，从 r0 铺到 r1；near 以内小院落（格子 cellN 米），以外成片的大屋顶（cellF）；
  // canal = 玩区河道穿过宽河往外接着走的那条河（两头各到 zTo），river = 宽河往东西接着走（到 xTo）
  oldCity: { r0: 135, r1: 1500, near: 600, cellN: 12, cellF: 26, fill: 0.55, hN: [5, 8.5], hF: [6, 11], trees: 0.14, seed: 7,
    keep: { x0: -92, x1: 92, z0: -136, z1: 136 }, canal: { x0: -3.5, x1: 3.5, zTo: 720 }, river: { z0: 40, z1: 100, xTo: 1700 } },
};

// V2 以平江路北段为方向参照。+z 通向园区，+x 向北。两个城区之间的距离按约 0.60 缩放。
// 湖西东方之门、湖东国金中心各有自己的纵深，罗盘与远景用同一份坐标。原版 water 沿用旧数据。
export const FAR_WATER2 = { ...FAR_WATER, landmarks: _FAR_LM.map(l => {
  if (l.id === 'gate') return { ...l, x:-43, z:2570, sxz:2.61 };
  if (l.id === 'ifs') return { ...l, x:270, z:4750, sxz:1.11, name:'九龙仓苏州国金中心' };
  return l;
}) };

// 照片感 P4：空气透视系数（远处发白发暖）。d ≤ P.start 时 0，否则 1 − e^(−(d − start) · density)
export function aerialFog(d, P) { return d <= P.start ? 0 : 1 - Math.exp(-(d - P.start) * P.density); }

// 照片感 P5：有原因的做旧（game.js 的 GRIME_GLSL 读它，编译成着色器常数）。设计 4.4 / 0.3–2.7 米规矩：
//   白墙：墙根返潮（地气往上爬，最高 dampTop 米，压暗 ≤ dampDark）；竖向雨痕 streakDark、霉斑 blotDark，两样加起来封顶 15%（不分高低）；和返潮取较重的那个不叠乘。
//         檐口淌痕、屋角漏痕这些重的走贴花（build_water.py 摆，只在 2.7 米以上）
//   驳岸：waterline 上面一条发白的水渍带（涨水留下的，宽 0.25 米，提亮 mineral），下面湿黑（压暗 wetDark），贴水青苔（−1.8 到 −1.2 米）
//   条石：每块深浅 ±slabVar（三种材质变体 slab / slab_d / slab_l 随机分，着色器分不出一块块不规则的石头）；巷子中线一带磨亮 wear，粗糙度 × 0.85
//   台阶、压顶石：朝上的面一块块磨亮 wear；瓦：瓦沟（贴图最暗的地方）里长青苔，最多盖 moss
//   laneZ：半边两条巷子的中线 z（map_cn.js：北巷 −14.5..−10.5、南巷 10..14），东半边按中心对称
//   更真实 R2（2026-12-12，用户点“做墙面做旧”）：对照参考照片 05 / 09——
//     返潮：勒脚（plaster_base）本身铺到 1.2 米，原来 ≤ 1.3 米的返潮几乎全藏在勒脚里，白墙上看不出来。改成两段：1.3 米以下照旧 ≤ dampDark；
//       上沿是一条高低不齐的潮线（大波浪 + 细碎、潮线那一圈盐渍略深），最高爬到 creepTop，1.3 米以上那段按 0.3–2.7 米一般规矩压暗 ≤ creepDark（≤ 15%）
//     石灰墙：整面大片深浅不匀 ± limeVar（压暗那一半算进雨痕霉斑那 15% 的封顶里），外加几块补刷过的、边缘清楚的亮斑
//     木头（wood_dark / lattice / wood_old，原来没有做旧）：一片片晒褪色发灰（最多和暖灰混 woodGrey，灰比原色亮 woodLift 倍，色相 woodGreyTint 偏暖、不偏蓝），
//       墙脚 0.6 米以内溅水压暗 ≤ woodSplash；整片再带一点红褐 / 黄褐的深浅
//     随机雨痕 / 霉斑减轻（streakDark 0.12 → 0.09、blotDark 0.10 → 0.07）：参考照 05 上半截墙是干净的，脏集中在墙脚、窗台下；满墙没来由的斑把潮印淹掉了
export const GRIME = { dampTop: 1.3, dampDark: 0.25, streakDark: 0.09, blotDark: 0.07, waterline: -1.05, wetDark: 0.45, mineral: 0.15, slabVar: 0.12, wear: 0.08,
  moss: 0.55, laneZ: [-12.5, 12.0],
  creepTop: 1.7, creepDark: 0.12, limeVar: 0.06, woodGrey: 0.55, woodLift: 1.5, woodGreyTint: [1.04, 1.0, 0.93], woodSplash: 0.12 };
