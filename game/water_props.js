// 1.8.0 江南水乡：小物件摆放表 + 纯几何小工具（Node 测试和游戏共用，不碰 three.js）
// 模型在 assets/models/props_water/<model>.glb，尺寸 / 树冠轮廓 / 授权在 props_water_meta.json（工具/水乡精模/build_props.py 生成）。
// group 'half'：只写西半边，游戏和测试都按中心对称补另一边（(x, z) → (−x, −z)、rotY + π）。
// 规则（water.test.mjs 管）：玩区里每件要么脚印落在 onBox 那个灰盒子里，要么 high（底 ≥ 2.7 米，照片感 P6 起；原来 2.2），要么是贴地小件（高 ≤ 0.6 米），
//   要么是挂墙件 wall（贴着某个墙 / 掩体盒子面 ≤ 0.05；有一部分在 0.3–2.7 米里的离墙 ≤ 0.15）；树冠不挡设计对枪线。
// 照片感 P6：mirrorModel = 镜像到北岸那件换成别的模型（南岸 A 方红灯笼 / 红幌 → 北岸 B 方蓝印花布幌）。
// 挂墙件原点：墙面在本地 x = 0、件往 +x 伸；rotY 0 → 朝 +x，−π/2 → 朝 +z，π/2 → 朝 −z。灯笼 / 布幌是挂钩在原点、墙在本地 x = −0.345。

export const PROPS_WATER = [
  // 更真实 R1（2026-12-12）：用户不要河边那棵树了，要符合场景逻辑的小件；全是 Poly Haven 扫描（CC0）
  { model: 'crate_stack', x: -6.5, y: 0, z: -6.5, rotY: 0, scale: 1, group: 'half', onBox: 'crates' },  // 茶楼门口一摞木箱（灰盒子 crates：低掩体 1.1 米；原来是垂柳的树干柱）
  { model: 'tea_table_cn', x: -9.04, y: 0, z: -4.15, rotY: 0, scale: 1, group: 'half' },             // 茶楼外靠墙一张方茶桌 + 两只方凳（茶客坐门口喝茶）
  { model: 'stool_cn', x: -8.25, y: 0, z: -4.1, rotY: 0.25, scale: 1, group: 'half' },
  { model: 'stool_cn', x: -9.05, y: 0, z: -3.25, rotY: 1.4, scale: 1, group: 'half' },
  // 1 茶楼东面：灯笼挂在二楼两头的白墀头上（照片感 P6：P4 加了腰檐，腰檐底下到 2.7 米只剩 0.3，挂不下）；北岸那座换蓝印花布幌
  { model: 'lantern_a', mirrorModel: 'banner_blue', x: -9.155, y: 5.8, z: -8.8, rotY: 0, scale: 1, group: 'half', high: true, wall: true },
  { model: 'lantern_a', mirrorModel: 'banner_blue', x: -9.155, y: 5.8, z: -2.6, rotY: 0, scale: 1, group: 'half', high: true, wall: true },
  { model: 'pot_a', x: -9.2, y: 0, z: -7.65, rotY: 0.4, scale: 1, group: 'half' },                     // 门口两盆
  { model: 'pot_a', x: -9.2, y: 0, z: -5.35, rotY: 2.1, scale: 1, group: 'half' },
  // 茶楼南边那栋（船棚后面）临河的山面上一面红酒幌，从拱桥上看得到；北岸那栋换蓝幌
  { model: 'banner_red', mirrorModel: 'banner_blue', x: -11.155, y: 5.6, z: 4.8, rotY: 0, scale: 1, group: 'half', high: true, wall: true },
  // 2 北巷：空调外机（底 2.72，在腰檐下面）、电表箱 + 穿线管（离墙 0.135）；电线在精模里（build_water.py wires）
  { model: 'ac_unit', x: -16.0, y: 3.0, z: -14.5, rotY: -Math.PI / 2, scale: 1, group: 'half', high: true, wall: true },
  { model: 'meter_box', x: -15.55, y: 1.45, z: -14.5, rotY: -Math.PI / 2, scale: 1, group: 'half', wall: true },
  { model: 'ac_unit', x: -9.6, y: 3.0, z: -15.2, rotY: -Math.PI / 2, scale: 1, group: 'half', high: true, wall: true },
  { model: 'ac_unit', x: -17.0, y: 3.0, z: -7.6, rotY: 0, scale: 1, group: 'half', high: true, wall: true },
  { model: 'weed_scan', x: -8.6, y: 0, z: -14.97, rotY: 0, scale: 1, group: 'half' },                // 北巷墙根杂草（更真实 R1）
  { model: 'weed_scan', x: -6.2, y: 0, z: -14.97, rotY: 0, scale: 1, group: 'half' },
  { model: 'fern_scan', x: -11.7, y: 0.02, z: -15.2, rotY: -Math.PI / 2, scale: 1, group: 'half' },    // 墙根一丛
  // 3 南巷：横跨巷子的晾衣竹竿（竿 3.9 米、衣服底 2.92）、一台空调、墙根一丛蕨
  { model: 'laundry_pole', x: -13.0, y: 3.9, z: 12.0, rotY: 0, scale: 1, group: 'half', high: true },
  { model: 'basket_wicker', x: -13.7, y: 0, z: 13.8, rotY: 0.4, scale: 1, group: 'half' },           // 晾衣竿底下大水缸（灰盒子 jar）两边：西边一只竹篮、东边一只方凳（更真实 R1）
  { model: 'stool_cn', x: -11.8, y: 0, z: 13.7, rotY: 0.2, scale: 1, group: 'half' },
  { model: 'weed_scan', x: -12.6, y: 0, z: 10.22, rotY: 0, scale: 1, group: 'half' },                // 墙根杂草（更真实 R1）
  { model: 'weed_scan', x: -16.4, y: 0, z: 10.22, rotY: 0, scale: 1, group: 'half' },
  { model: 'ac_unit', x: -11.0, y: 3.0, z: 14.0, rotY: Math.PI / 2, scale: 1, group: 'half', high: true, wall: true },
  { model: 'fern_scan', x: -14.6, y: 0.02, z: 10.0, rotY: -Math.PI / 2, scale: 1, group: 'half' },
  // 4 河埠头：驳岸石缝里两丛蕨、台阶口一只木桶、一只竹篮
  { model: 'fern_scan', x: -3.5, y: -0.55, z: -10.6, rotY: 0, scale: 1, group: 'half' },
  { model: 'fern_scan', x: -3.5, y: -0.9, z: -5.15, rotY: 0.3, scale: 1, group: 'half' },
  { model: 'bucket_scan', x: -4.1, y: 0, z: -5.75, rotY: 0.7, scale: 1, group: 'half' },
  { model: 'basket_wicker', x: -4.35, y: 0, z: -6.4, rotY: 2.2, scale: 1, group: 'half' },           // 河埠头洗菜洗衣的竹篮（更真实 R1）
  // 5 驳岸沿线：石栏顶上垂下来的藤（贴着石栏 / 驳岸，离墙 ≤ 0.09；避开系船环 z −14.2 / 7.0 / 15.6）、石缝里的蕨
  { model: 'vine_drape', x: -3.5, y: 0.7, z: -16.2, rotY: 0, scale: 1, group: 'half', wall: true },
  { model: 'vine_drape', x: -3.5, y: 0.7, z: 4.0, rotY: 0, scale: 1, group: 'half', wall: true },
  { model: 'vine_drape', x: -3.5, y: 0.7, z: 8.6, rotY: 0, scale: 1, group: 'half', wall: true },
  { model: 'vine_drape', x: -3.5, y: 0.7, z: 17.0, rotY: 0, scale: 1, group: 'half', wall: true },
  { model: 'fern_scan', x: -3.5, y: -0.4, z: -17.4, rotY: -0.2, scale: 1, group: 'half' },
  { model: 'fern_scan', x: -3.5, y: -0.75, z: 5.6, rotY: 0.2, scale: 1, group: 'half' },
  { model: 'fern_scan', x: -3.5, y: -0.5, z: 14.4, rotY: 0, scale: 1, group: 'half' },
  // 图外：西头宽河近岸一棵压到水面上的大香樟（只这一棵、不镜像；1.5 倍约 14 米高，树根在 (−13, −36.6) 的空地上，树冠伸到宽河上；
  //   比图外房子高出一截，从拱桥上看得到树冠，在落日左下方逆光；不挡北寺塔和河面朝太阳的方向。第一版 1 倍放在 x −11，全被图外房子挡住）
  { model: 'camphor_a', x: -13.0, y: 0, z: -42.0, rotY: -Math.PI / 2, scale: 1.5, group: 'full' },
];

export function expandProps(P) {
  return P.flatMap((p) => p.group === 'half' ? [p, { ...p, model: p.mirrorModel ?? p.model, x: -p.x, z: -p.z, rotY: p.rotY + Math.PI }] : [p]);
}

// 本地 (x, z) 按 three.js 的 rotation.y 转、缩放、平移到世界
function toWorld(p, x, z) {
  const c = Math.cos(p.rotY), s = Math.sin(p.rotY), k = p.scale;
  return [p.x + (x * c + z * s) * k, p.z + (-x * s + z * c) * k];
}
function aabb(p, x0, z0, x1, z1, y0, y1) {
  const q = [toWorld(p, x0, z0), toWorld(p, x1, z0), toWorld(p, x1, z1), toWorld(p, x0, z1)];
  return { min: [Math.min(...q.map((v) => v[0])), y0, Math.min(...q.map((v) => v[1]))], max: [Math.max(...q.map((v) => v[0])), y1, Math.max(...q.map((v) => v[1]))] };
}

// meta.bbox（本地、已缩放到真实尺寸）→ 世界里的轴对齐包围盒
export function propWorldBox(p, meta) {
  const [x0, y0, z0, x1, y1, z1] = meta.bbox;
  return aabb(p, x0, z0, x1, z1, p.y + y0 * p.scale, p.y + y1 * p.scale);
}

// 脚印：有 meta.foot（树干）就用树干那一块，没有就是整个包围盒
export function propFootBox(p, meta) {
  if (!meta.foot) return propWorldBox(p, meta);
  const [x0, z0, x1, z1] = meta.foot;
  return aabb(p, x0, z0, x1, z1, p.y, p.y);
}

// 树冠在本地高度 y 的半径：profile = [[y, r], …]（y 递增），相邻两点线性插值，范围外 0
export function profileR(profile, y) {
  if (!profile || !profile.length || y < profile[0][0] || y > profile[profile.length - 1][0]) return 0;
  for (let i = 0; i < profile.length - 1; i++) {
    const [ya, ra] = profile[i], [yb, rb] = profile[i + 1];
    if (y >= ya && y <= yb) return yb > ya ? ra + (rb - ra) * (y - ya) / (yb - ya) : Math.max(ra, rb);
  }
  return profile[profile.length - 1][1];
}
