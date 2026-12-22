// 《天际线》远景数据：街道高度、3D / 全景分界、蓝调光照参数、16 栋地标摆位、城市形状（海 / 江 / 山 / 楼群）。
// 游戏（farview.js）、检查（工具/自动检查/farview.test.mjs）和 Blender 全景脚本（经 工具/远景/export_data.mjs 导出的 JSON）共用这一份。
// 坐标：米，地图中心为原点，x 向东，z 向南（北 = −z），y 向上；L2 楼面 y = 0。方位角 az = atan2(z, x)：0 = 东，90 = 南，−90 = 北。
// 摆位是用 opening / 视线规则搜出来的（账本 Task 2）：出生区被核心筒和掩体围着，A 方开局视野只在北偏东 −64°~−55° 有一条缝，
// 所以“陆家嘴”四栋和身后三栋都在这条缝里；香港三栋隔着海湾在南偏西，对 B 方那条缝。

export const STREET_Y = -300;   // 街道在游戏坐标里的高度（双塔 L2 楼面离街面约 300 米）
export const FAR_R = 2000;      // 3D 近地标 / 全景图的分界半径（米）

// 冲刺 A1（2026-11-29 用户：蓝调“不适合看风景、不好看不真实”，改白天、晴天、蓝天白云）。
// 天空用 Poly Haven kloofendal_48d_partly_cloudy（CC0，game/assets/tex/sky.jpg）；照片里太阳在 u = photoSunU、高 54°，
// 游戏把照片转到太阳方位 sunAzimuthDeg（南偏西）：从双塔看东北的陆家嘴是顺光。远景层 / Blender 全景用同一组数
export const SKYDAY = {
  sunAzimuthDeg: 115, sunElevDeg: 54,
  photo: 'sky.jpg', photoSunU: 0.6001,
  sunCol: 0xfff4e4, sunI: 3.7,
  hemiSky: 0xcfe0f2, hemiGnd: 0x8a7e6a, hemiI: 1.15,
  fog: 0xc4d4e6, fogN: 400, fogF: 1500, haze: 0.16,   // 主场景雾：远端必须 ≤ 主相机 far（1500）——高画质 N8AO 按雾淡出遮蔽，背景（深度 = far）雾不满就被乘上遮蔽、远景整片发黑
  farFogN: 400, farFogF: 9000,                            // 远景层（地标 / 街区 / 全景图）自己的雾：薄薄一层，1 公里外的地标照样清楚
  exp: 1.1, bloom: 0.18, sat: 0.97, tint: [1, 1, 1], contrast: 1.04, vig: 0.18,
  fill: 0.12, fillIn: 0.8, dimOut: 0.5, dimIn: 0.6,   // 对手：白天背景几乎处处比人亮，室外人压到 0.5（不是蓝调那种 0.25 的剪影）；1.6.0 精模背景更花，室外补光 0.22 → 0.12 让人再暗一点轮廓才和 1.3.0 一样清楚；L1 房间暗，室内补光 0.8 把人提亮（可见度检查实测最低 0.85）
  skyGain: 1.5,   // 天空照片亮度补偿：远景层的天空要过后期 ACES，不补就发暗发蓝（截图对照轮船图晴天调）
  farHemiK: 1.0, farSunK: 0.9,   // 远景层自己的光 = 主场景强度 × 这两个数（蓝调时压到 0.4 / 0.35 靠窗灯；白天不用压）
};

// 地标（冲刺 A2：用户嫌太远，全部拉进 350–1000 米、全是 3D 真模型）。三簇围着双塔：
// 华东簇在东北（A 方开局视野 −64°~−26° 里，陆家嘴四栋挨着摆），华南簇在东南，粤港簇（香港三栋 + 广州塔）隔着江在西边
// layer：'3d' = FAR_R 以内，游戏里真模型；'pano' = FAR_R 以外，画进全景图。yaw：绕 y 轴转的角度（度），任务 3 看总览图后按“正面朝双塔”再调
// farDouble：凹形 / 镂空的楼（拱门、空中连廊、球体、网格塔），远级也双面画；其余远级只画正面（F3）
// color：幕墙 / 玻璃颜色覆盖（sRGB，原模型颜色不对的楼）；sxz：水平等比缩放（模型比真楼胖）；taper [楼脚, 楼顶]：水平缩放按高度线性变化（冲刺 A5：真实比例）
export const LANDMARKS = [
  { id: 'SH_jinmao',    name: '金茂大厦',         height: 421, x: 263, z: -494, yaw: 0, layer: '3d' },
  { id: 'SH_pearl',     name: '东方明珠',         height: 468, x: 372, z: -335, yaw: 0, layer: '3d', farDouble: true },
  { id: 'SH_swfc',      name: '上海环球金融中心', height: 492, x: 431, z: -552, yaw: 0, layer: '3d', sxz: 0.85, color: '#8a99ab' },   // 模型宽 69 米，真实 58 米见方；原模型饱和深蓝，真楼银灰蓝玻璃
  { id: 'SH_tower',     name: '上海中心大厦',     height: 632, x: 425, z: -736, yaw: 0, layer: '3d', taper: [0.86, 0.66] },   // 模型底 99 → 85% 高 72 米几乎不收分；真实底约 83、顶约 42：水平缩放从楼脚 0.86 线性收到楼顶 0.66
  { id: 'BJ_citic',     name: '中信大厦',         height: 528, x: 540, z: -830, yaw: 0, layer: '3d' },
  { id: 'SUZ_ifs',      name: '苏州国金中心',     height: 450, x: 404, z: -197, yaw: 0, layer: '3d' },
  { id: 'NJ_zifeng',    name: '紫峰大厦',         height: 450, x: 672, z: -672, yaw: 0, layer: '3d' },
  { id: 'HZ_gate',      name: '杭州之门',         height: 302, x: 705, z: -257, yaw: 0, layer: '3d', farDouble: true },
  { id: 'SZ_pingan',    name: '平安金融中心',     height: 599, x: 375,  z: 650,  yaw: 0, layer: '3d' },
  { id: 'TP_101',       name: '台北 101',         height: 508, x: 636,  z: 636,  yaw: 0, layer: '3d' },
  { id: 'WH_greenland', name: '武汉绿地中心',     height: 475, x: 325,  z: 893,  yaw: 0, layer: '3d' },
  { id: 'CQ_raffles',   name: '重庆来福士',       height: 350, x: 634,  z: 296,  yaw: 0, layer: '3d', farDouble: true },
  { id: 'HK_2ifc',      name: '香港国际金融中心', height: 412, x: -640, z: 113,  yaw: 0, layer: '3d', sxz: 0.84 },   // 模型宽 69 米，真实约 57
  { id: 'HK_boc',       name: '中银大厦',         height: 367, x: -560, z: 300,  yaw: 0, layer: '3d', color: '#7f93aa' },   // 原模型紫红色，真楼蓝灰玻璃
  { id: 'HK_icc',       name: '环球贸易广场',     height: 484, x: -797, z: -70,  yaw: 0, layer: '3d' },
  { id: 'GZ_tower',     name: '广州塔',           height: 600, x: -816, z: -380, yaw: 0, layer: '3d', farDouble: true },
];

// 城市：像深圳——南边是海湾（像深圳湾，对岸是“香港”三栋），北边是山，一条江从北边山里下来，
// 绕过“陆家嘴”西侧、贴着双塔西边流进海湾。zones 是楼群分区（density 0–1，楼高 hMin–hMax 米），全景图和脚下街区都按它铺
export const CITY = {
  sea: [
    [-300, 1820], [120, 2000], [160, 3200], [700, 4500], [2600, 5800], [6500, 7000], [9000, 9000], [9000, 14000],
    [-9000, 14000], [-9000, 7500], [-4200, 6200], [-2600, 5000], [-1250, 4000], [-1150, 2600], [-950, 2000],
  ],
  river: { width: 320, points: [[2000, -5600], [1500, -3400], [800, -2000], [120, -1050], [-180, -420], [-260, 300], [-380, 1000], [-480, 1600], [-520, 2100]] },
  mountains: [
    { x: -2700, z: -3700, r: 1100, h: 520 },
    { x: 300,   z: -4900, r: 1300, h: 600 },
    { x: 3400,  z: -4300, r: 1000, h: 450 },
    { x: -5000, z: -2700, r: 900,  h: 380 },
    { x: 6000,  z: -3000, r: 1100, h: 420 },
  ],
  zones: [
    { name: '外围（打底）', polygon: [[-9000, -6000], [9000, -6000], [9000, 9000], [-9000, 9000]],          density: 0.35, hMin: 30,  hMax: 120 },   // 重叠处取密度最高的分区；海、江、山上不铺
    { name: '双塔 CBD',   polygon: [[-1200, -700], [1200, -700], [1300, 700], [-1200, 900]],                 density: 0.9,  hMin: 120, hMax: 300 },
    { name: '陆家嘴',     polygon: [[150, -1300], [1300, -1400], [1300, -450], [250, -400]],               density: 1.0,  hMin: 150, hMax: 350 },
    { name: '滨海带',     polygon: [[-3500, 900], [3500, 700], [3500, 1800], [120, 1950], [-300, 1800], [-3500, 1900]], density: 0.75, hMin: 80, hMax: 220 },
    { name: '西区',       polygon: [[-4500, -2600], [-1200, -2600], [-1200, 900], [-4500, 900]],            density: 0.6,  hMin: 60,  hMax: 200 },
    { name: '东区',       polygon: [[1300, -2600], [5500, -2600], [5500, 700], [1300, 700]],                density: 0.6,  hMin: 60,  hMax: 200 },
    { name: '北部',       polygon: [[-1200, -2600], [1300, -2600], [1300, -1400], [-1200, -700]],            density: 0.7,  hMin: 80,  hMax: 240 },
    { name: '对岸（香港）', polygon: [[-5000, 1900], [-1000, 2000], [-1200, 2600], [-1300, 4000], [-2700, 5000], [-5000, 5600]], density: 0.7, hMin: 80, hMax: 300 },
    { name: '东岸',       polygon: [[350, 1900], [5500, 1800], [5500, 6000], [2700, 5600], [800, 4400], [400, 3200]], density: 0.5,  hMin: 40,  hMax: 160 },
    { name: '山脚',       polygon: [[-6500, -5200], [7000, -5200], [7000, -2600], [-6500, -2600]],           density: 0.25, hMin: 20,  hMax: 80 },
  ],
};

// ---------- 脚下街区（FAR_R 以内的陆地）：确定性生成，远景层（farview.js）和检查共用 ----------
// 路网东西 / 南北向：主干道每 400 米（x、z = ±200、±600…，宽 36 米 6 车道，可跨江），次干道在主干道中间（宽 18 米），
// 离中心 1 公里以内每个 200 米街廓再用支路（宽 10 米）切成四块。楼块按街廓切地块：越靠近塔脚地块越小（越密、越细），
// 按所在楼群分区的密度决定留不留、高度在分区 hMin–hMax 里取，并且越靠近双塔压得越矮（别挡住从塔上看地标的视线）。
// 双塔、靶场楼板（外扩 20 米，留给塔身下部）、3D 地标脚下、海、江都不放楼
export const DISTRICT = { RANGE: { x0: 130, z0: -35, x1: 150, z1: 35 }, TOWER_KEEP: 20 };
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const inPolyF = (poly, x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
function riverDistF(x, z) {
  const P = CITY.river.points; let m = Infinity;
  for (let i = 1; i < P.length; i++) {
    const [ax, az] = P[i - 1], [bx, bz] = P[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    m = Math.min(m, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return m;
}
const zoneAt = (x, z) => { let best = null; for (const zn of CITY.zones) if (inPolyF(zn.polygon, x, z) && (!best || zn.density > best.density)) best = zn; return best; };

export function genDistrict(seed = 20261128, towers = null) {
  const R = mulberry(seed), RIV = CITY.river.width / 2, G = DISTRICT.TOWER_KEEP;
  // 双塔脚印：调用方不给就用布局的固定值（map_layout 的 towers：A x[−52,−12]、B 镜像，z[−20,20]；测试里核对）
  const T = towers || [{ x0: -52, x1: -12, z0: -20, z1: 20 }, { x0: 12, x1: 52, z0: -20, z1: 20 }];
  const keep = [...T, DISTRICT.RANGE].map((t) => ({ x0: t.x0 - G, x1: t.x1 + G, z0: t.z0 - G, z1: t.z1 + G }));
  const lms = LANDMARKS.filter((l) => l.layer === '3d').map((l) => ({ x: l.x, z: l.z, r: Math.max(60, l.height * 0.12) }));
  const inKeep = (x, z, m = 0) => keep.some((k) => x > k.x0 - m && x < k.x1 + m && z > k.z0 - m && z < k.z1 + m);
  const water = (x, z, m = 0) => inPolyF(CITY.sea, x, z) || riverDistF(x, z) < RIV + m;
  const roads = [];
  // 一条东西 / 南北向的线，按 10 米采样切成“在圈里、在陆地上（主干道可以跨江）、不穿双塔 / 靶场”的连续段
  const addLine = (axis, c, w, lanes, bridge, lo = -FAR_R, hi = FAR_R) => {
    let start = null, prev = null;
    for (let s = lo; s <= hi + 1e-6; s += 10) {
      const x = axis === 'x' ? s : c, z = axis === 'x' ? c : s;
      const ok = Math.hypot(x, z) <= FAR_R - w && !inKeep(x, z, w / 2) && !lms.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + w / 2) && !(bridge ? inPolyF(CITY.sea, x, z) : water(x, z, w / 2));
      if (ok && start === null) start = s;
      if (!ok && start !== null) { if (prev - start >= 40) roads.push(seg(axis, c, start, prev, w, lanes)); start = null; }
      prev = s;
    }
    if (start !== null && prev - start >= 40) roads.push(seg(axis, c, start, prev, w, lanes));
  };
  const seg = (axis, c, a, b, w, lanes) => axis === 'x' ? { a: [a, c], b: [b, c], w, lanes } : { a: [c, a], b: [c, b], w, lanes };
  const lineW = (p) => (((p % 400) + 400) % 400 === 200 ? 36 : 18);           // ±200、±600… 主干道，其余 200 的倍数次干道
  for (let p = -1800; p <= 1800; p += 200) {
    const w = lineW(p), main = w === 36;
    addLine('x', p, w, main ? 6 : 2, main); addLine('z', p, w, main ? 6 : 2, main);
  }
  const blocks = [];
  const SIDE = 6;   // 人行道 / 退线
  const tryLot = (x0, x1, z0, z1, r) => {
    const gap = 4 + R() * 6, w = x1 - x0 - gap, d = z1 - z0 - gap;
    if (w < 12 || d < 12) return;
    const x = (x0 + x1) / 2 + (R() - 0.5) * gap * 0.6, z = (z0 + z1) / 2 + (R() - 0.5) * gap * 0.6;
    const zn = zoneAt(x, z); if (!zn) return;
    if (R() > zn.density) return;
    const cs = [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x - w / 2, z + d / 2], [x + w / 2, z + d / 2], [x, z]];
    if (cs.some(([cx, cz]) => Math.hypot(cx, cz) > FAR_R || water(cx, cz, 10) || inKeep(cx, cz))) return;
    if (lms.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + Math.hypot(w, d) / 2)) return;
    const t = Math.pow(R(), 1.6);   // 偏矮的多、高的少
    let h = zn.hMin + (zn.hMax - zn.hMin) * t;
    h = Math.min(h, 150 + r * 0.08);   // 塔脚附近压矮：中心 150 米（顶在 L2 下 150 米），2 公里外最高 310
    blocks.push({ x: +x.toFixed(1), z: +z.toFixed(1), w: +w.toFixed(1), d: +d.toFixed(1), h: +h.toFixed(1), lit: +(0.25 + R() * 0.5).toFixed(2) });
  };
  for (let gx = -2000; gx < 2000; gx += 200) for (let gz = -2000; gz < 2000; gz += 200) {
    const cx = gx + 100, cz = gz + 100, r = Math.hypot(cx, cz);
    if (r > FAR_R + 150) continue;
    // 街廓内沿：两边路宽的一半 + 人行道；1 公里内中间再切十字支路
    let X0 = gx + lineW(gx) / 2 + SIDE, X1 = gx + 200 - lineW(gx + 200) / 2 - SIDE, Z0 = gz + lineW(gz) / 2 + SIDE, Z1 = gz + 200 - lineW(gz + 200) / 2 - SIDE;
    const subs = [];
    if (r < 1000) {
      const m = 5 + SIDE;
      subs.push([X0, cx - m, Z0, cz - m], [cx + m, X1, Z0, cz - m], [X0, cx - m, cz + m, Z1], [cx + m, X1, cz + m, Z1]);
      for (const [axis, c, a, b] of [['x', cz, gx, gx + 200], ['z', cx, gz, gz + 200]]) {
        const pts = axis === 'x' ? [[a + lineW(gx) / 2, c], [b - lineW(gx + 200) / 2, c]] : [[c, a + lineW(gz) / 2], [c, b - lineW(gz + 200) / 2]];
        const ok = pts.every(([x, z]) => Math.hypot(x, z) <= FAR_R - 10 && !water(x, z, 5) && !inKeep(x, z, 5)) && ![0, 0.25, 0.5, 0.75, 1].some((f) => { const x = pts[0][0] + (pts[1][0] - pts[0][0]) * f, z = pts[0][1] + (pts[1][1] - pts[0][1]) * f; return lms.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + 5); }) && ![0.25, 0.5, 0.75].some((f) => { const x = pts[0][0] + (pts[1][0] - pts[0][0]) * f, z = pts[0][1] + (pts[1][1] - pts[0][1]) * f; return water(x, z, 5) || inKeep(x, z, 5); });
        if (ok) roads.push({ a: pts[0], b: pts[1], w: 10, lanes: 2 });
      }
    } else subs.push([X0, X1, Z0, Z1]);
    const lot = 26 + 44 * Math.min(1, r / 2000);   // 地块边长：塔脚 26 米 → 2 公里 70 米
    for (const [a0, a1, b0, b1] of subs) {
      const nx = Math.max(1, Math.round((a1 - a0) / lot)), nz = Math.max(1, Math.round((b1 - b0) / lot));
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const x0 = a0 + (a1 - a0) * i / nx, x1 = a0 + (a1 - a0) * (i + 1) / nx, z0 = b0 + (b1 - b0) * j / nz, z1 = b0 + (b1 - b0) * (j + 1) / nz;
        tryLot(x0, x1, z0, z1, r);
      }
    }
  }
  return { blocks, roads };
}
