// 《天际线》灰盒子布局数据（纯数据，不依赖 three，Node 里也能跑测试）。
//
// 坐标：x 向东（长轴），z 向南（俯视图北 = -z），y 向上，单位米。
// 三层楼面顶：L1 = -4.5，L2 = 0（主战场），L3 = +4.5（每栋塔靠空当一角的半层楼板）。
// 双塔（设计 2026-11-28 §5）：西塔 = 蓝方 A，楼板 x ∈ [-52, -12]、z ∈ [-20, 20]；东塔 = 红方 B，x ∈ [12, 52]；
// 中间 24 米空当，二楼一座钢连廊（z ∈ [-3, 3]），一楼南北两条脚手架走道。整图包围 x ∈ [-55, 55]、z ∈ [-23, 23]。
// 整张图中心对称 (x, y, z) → (-x, y, -z)：这里只写西塔这一半（+ 北走道），最后统一 mirror 出另一半。
//
// 盒子字段：
//   min / max   世界坐标（AABB）
//   kind        slab 楼板 | core 核心筒 | column 柱 | cover 掩体 | stair 楼梯 | rail 护栏 | scaffold 脚手架 | net 安全网
//   level       主要属于哪一层（寻路 / 渲染分组用）
//   airRel      （护栏）相对盒子底的高度：从 min.y + airRel（= min.y + 1.15）往上，子弹和视线直接穿过。
//               这是“相对值”。game.js 里 Box3.airAbove 要的是“世界 y”，建碰撞时一定用 airAboveWorld(box) 换算，
//               不要把 airRel 直接塞给 airAbove。各层护栏的世界 y：L1 = -3.35，L2 = 1.15，L3 = 5.65。
//   wallTo      （外圈护栏 / 脚手架外框）挡人的碰撞一直延伸到这个世界 y，防止跳过栏杆掉楼；外观仍按 min/max 画 1.1 米栏杆。
//   nocollide   （安全网）只做外观，不进碰撞。
//   surf        concrete | metal | wood：弹孔、脚步声用。
//   tag         外观提示（formwork 模板堆、rebar 钢筋捆、canopy 防护棚、landing 平台、frame 脚手架外框 …），任务 6 装修用。

export const LEVEL_Y = { L1: -4.5, L2: 0, L3: 4.5 };
export const SLAB_T = 0.3;

export const RAIL_H = 1.1, RAIL_AIR = 1.15, RAIL_T = 0.1;
export const STORY = 4.5;
const MAX_RISE = 0.42;     // 比 moveAxis 的 0.45 上限留一点余量（浮点误差）
const MIN_TREAD = 0.28;
const CEIL = STORY - SLAB_T; // 一层里能用的净高 4.2

// 掩体高度档（按 game.js 的攀爬规矩挑的，见 layout_scan.mjs）：
//   LOW 1.1   齐腰：能翻、能隔着打。
//   TALL 3.2  一人多高：从地面（差 3.2）和矮掩体顶（差 2.1）都扒不上去（攀爬上限：比起跳点高 1.75）。
//             在第 3 层高点底下，顶上只剩 1.0 米净空，蹲都蹲不下，也站不上去。
//   WALL 4.4  加高的料垛：对面高点（眼高 6.1）往我方纵深看的长线从 TALL 顶上掠过，加高到 4.4 挡住。
//             只能放在高点跳不到的地方（第 3 层楼面 4.5，跳下来能落到 4.4 的顶上）：N1 隔着高点西沿的模板墙，S1 / S2 离高点 15 米以上。
//   PILE 6.6  大料堆：比第 3 层楼面高 2.1，从高点和楼梯上都够不着。
//             高点东沿跳下口（见 COVER_L3）四周 8 米内的掩体都用它：从口子跳下来落不到任何高台顶上。
//   不用 2.6：矮掩体顶起跳就能扒上去（差 1.5），会变成能站人的高台。
const LOW = 1.1, TALL = 3.2, WALL = 4.4, PILE = 6.6;

const levelOf = (y) => (y < -2 ? 'L1' : y < 2.25 ? 'L2' : 'L3');

function box(x0, y0, z0, x1, y1, z1, kind, level, extra = {}) {
  return {
    min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
    max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
    kind, level, ...extra,
  };
}

/** 中心对称：(x, z) → (-x, -z)，y 不变。其它字段原样带过去。 */
export function mirror(b) {
  return { ...b, min: [-b.max[0], b.min[1], -b.max[2]], max: [-b.min[0], b.max[1], -b.min[2]] };
}

/** game.js 里 Box3.airAbove 要的世界 y（= min.y + airRel）；没有 airRel 返回 null。 */
export function airAboveWorld(b) {
  return b.airRel == null ? null : b.min[1] + b.airRel;
}

/**
 * 台阶：沿 axis 从 (x0|z0) 走到 (x1|z1)，楼面从 y0 升到 y1（x1<x0 就是沿 -x 往上）。
 * 另一个方向的宽度取 [min(z0,z1), max(z0,z1)]（axis='x'）或 [min(x0,x1), max(x0,x1)]（axis='z'）。
 * 每级是实心块：从 min(y0,y1) 一直到这一级的顶面，脚下没有缝。每级抬升 ≤ 0.42，最后一级顶面 = y1。
 */
export function stairBoxes(x0, z0, x1, z1, y0, y1, axis) {
  const a0 = axis === 'x' ? x0 : z0, a1 = axis === 'x' ? x1 : z1;
  const c0 = axis === 'x' ? Math.min(z0, z1) : Math.min(x0, x1);
  const c1 = axis === 'x' ? Math.max(z0, z1) : Math.max(x0, x1);
  const rise = y1 - y0, run = a1 - a0;
  const n = Math.max(1, Math.ceil(Math.abs(rise) / MAX_RISE - 1e-9));
  if (Math.abs(run) / n < MIN_TREAD - 1e-9) throw new Error(`stairBoxes: 踏面 ${(Math.abs(run) / n).toFixed(3)} < ${MIN_TREAD}`);
  const bottom = Math.min(y0, y1);
  const out = [];
  for (let i = 0; i < n; i++) {
    const s0 = a0 + run * i / n, s1 = i === n - 1 ? a1 : a0 + run * (i + 1) / n;
    const top = i === n - 1 ? y1 : y0 + rise * (i + 1) / n;
    const b = axis === 'x'
      ? box(s0, bottom, c0, s1, top, c1, 'stair', levelOf(bottom), { surf: 'metal' })
      : box(c0, bottom, s0, c1, top, s1, 'stair', levelOf(bottom), { surf: 'metal' });
    out.push(b);
  }
  return out;
}

/**
 * 矩形相减：base 减去 cuts，返回不重叠的矩形 [x0,z0,x1,z1]。
 * 按网格切开 → 每行取最长连续段 → 相邻行同一段合并。结果与方向无关，cuts 中心对称时结果也中心对称。
 */
export function subtractRects(base, cuts) {
  const xs = new Set([base[0], base[2]]), zs = new Set([base[1], base[3]]);
  for (const c of cuts) {
    for (const x of [c[0], c[2]]) if (x > base[0] && x < base[2]) xs.add(x);
    for (const z of [c[1], c[3]]) if (z > base[1] && z < base[3]) zs.add(z);
  }
  const X = [...xs].sort((a, b) => a - b), Z = [...zs].sort((a, b) => a - b);
  const filled = (x, z) => !cuts.some((c) => x > c[0] && x < c[2] && z > c[1] && z < c[3]);
  const out = [];
  let open = new Map(); // "xa,xb" -> rect
  for (let j = 0; j < Z.length - 1; j++) {
    const zc = (Z[j] + Z[j + 1]) / 2, runs = [];
    let start = null;
    for (let i = 0; i < X.length - 1; i++) {
      const f = filled((X[i] + X[i + 1]) / 2, zc);
      if (f && start === null) start = X[i];
      if (!f && start !== null) { runs.push([start, X[i]]); start = null; }
    }
    if (start !== null) runs.push([start, X[X.length - 1]]);
    const next = new Map();
    for (const [xa, xb] of runs) {
      const key = `${xa},${xb}`, r = open.get(key);
      if (r) { r[3] = Z[j + 1]; next.set(key, r); open.delete(key); } else next.set(key, [xa, Z[j], xb, Z[j + 1]]);
    }
    for (const r of open.values()) out.push(r);
    open = next;
  }
  for (const r of open.values()) out.push(r);
  return out;
}

/**
 * 线段 a→b 有没有被实心盒子挡住（Node 离线检查用，和 game.js 的射线一个规矩）：
 * 安全网、nocollide 不挡；有 airRel 的盒子，射线进入点高于 airAboveWorld（min.y + airRel）就当没有。
 */
export function segmentClear(boxes, a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (const bx of boxes) {
    if (bx.kind === 'net' || bx.nocollide) continue;
    let t0 = 0, t1 = 1, ok = true;
    for (let i = 0; i < 3 && ok; i++) {
      if (Math.abs(d[i]) < 1e-12) { if (a[i] <= bx.min[i] || a[i] >= bx.max[i]) ok = false; continue; }
      let ta = (bx.min[i] - a[i]) / d[i], tb = (bx.max[i] - a[i]) / d[i];
      if (ta > tb) [ta, tb] = [tb, ta];
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 >= t1) ok = false;
    }
    if (!ok) continue;
    const air = airAboveWorld(bx);
    if (air != null && a[1] + d[1] * t0 > air) continue;
    return false;
  }
  return true;
}

// =====================================================================
