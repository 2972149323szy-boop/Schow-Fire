// 多层寻路（纯 JS，不依赖 three，Node 里也能跑）。
//
// 每层一张网格（cell 0.5 米）：一格可走 = 脚下四个角（半径 radius）都踩在该层 y 的楼面上
//   （slab / scaffold / stair 的顶面在 [y-0.3, y+0.05]），并且脚印上方 [y+0.05, y+1.7] 内没有别的碰撞盒
//   （安全网 / nocollide 不算；带 wallTo 的护栏一直挡到 wallTo）。楼梯台阶顶高过 y+0.05，所以台阶本身不在层网格里。
// 层与层之间靠 links：
//   stair / scaffold 双向：建网格时在这两个端点之间做一次“带高度的局部搜索”，把真正踩的台阶点
//     （含平台、脚手架外圈）存成折线，navFind 把折线整段放进路径，Bot 是一级一级走上去，不是瞬移。
//   drop 单向（只能往下跳）：折线 = 起点格 → 落点格。
//   代价 = 折线长度 × 1.5。
// navFind：A*（8 方向、不切墙角，和 game.js 的 navPath 一个规矩），同层路段拉直；y 取所在层 / 台阶的高度。

const DEFAULTS = {
  cell: 0.5, radius: 0.38,   // bounds 默认取能包住所有楼面（slab / scaffold / stair）的矩形 + 1 米
  levels: [{ id: 'L1', y: -4.5 }, { id: 'L2', y: 0 }, { id: 'L3', y: 4.5 }],
};
const FLOOR_KINDS = new Set(['slab', 'scaffold', 'stair']);
const LINK_COST = 1.5, STEP = 0.45, EPS = 1e-6;
const SQ2 = Math.SQRT2;

const effMax = (b) => (b.wallTo != null ? Math.max(b.wallTo, b.max[1]) : b.max[1]);

export function levelOf(nav, y) {
  let best = 0, bd = Infinity;
  for (let k = 0; k < nav.levels.length; k++) { const d = Math.abs(nav.levels[k].y - y); if (d < bd) { bd = d; best = k; } }
  return best;
}

// 矩形网格：nx × nz 个格点，格点 (i, j) 在 (x0 + i·cell, z0 + j·cell)，下标 j·nx + i
const cellX = (nav, x) => Math.round((x - nav.x0) / nav.cell);
const cellZ = (nav, z) => Math.round((z - nav.z0) / nav.cell);
const posX = (nav, i) => nav.x0 + i * nav.cell;
const posZ = (nav, j) => nav.z0 + j * nav.cell;
const inGrid = (nav, i, j) => i >= 0 && j >= 0 && i < nav.nx && j < nav.nz;
const inBox = (b, x, z) => x >= b.min[0] - EPS && x <= b.max[0] + EPS && z >= b.min[2] - EPS && z <= b.max[2] + EPS;

/** (x, z) 所在格在第 lv 层能不能站（拉直 / 测试用，按最近格取整） */
export function navWalkable(nav, lv, x, z) {
  const i = cellX(nav, x), j = cellZ(nav, z);
  return inGrid(nav, i, j) && nav.ok[lv][j * nav.nx + i] === 1;
}

/** p 脚下的楼面高度：最高的、顶面不高过 y + 0.5 的 slab / scaffold / stair 顶；没有返回 null */
export function floorUnder(nav, p) {
  let top = -Infinity;
  for (const b of nav.floors) if (b.max[1] <= p.y + 0.5 + EPS && b.max[1] > top && inBox(b, p.x, p.z)) top = b.max[1];
  return top === -Infinity ? null : top;
}

/** p 属于哪一层：按脚下楼面高度挑（站在第 3 层楼板底下的第 2 层 y=2.25 也不会判错），脚下没楼面才按 y 取最近 */
export function levelAt(nav, p) {
  const t = floorUnder(nav, p);
  return levelOf(nav, t === null ? p.y : t);
}

/** 两点之间在第 lv 层网格上直线能不能走过去（四邻格都要可走）；skip：离起点这么近的采样不查（起点本身可能压在边上） */
function gridClear(nav, lv, ax, az, bx, bz, skip = 0) {
  const { nx, cell, x0, z0 } = nav;
  const d = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(d / 0.25));
  for (let t = 1; t <= m; t++) {
    if (t / m * d < skip) continue;
    const u = (ax + (bx - ax) * t / m - x0) / cell, v = (az + (bz - az) * t / m - z0) / cell;
    const iu = [Math.floor(u + EPS), Math.ceil(u - EPS)], jv = [Math.floor(v + EPS), Math.ceil(v - EPS)];
    for (const jj of jv) for (const ii of iu) if (!inGrid(nav, ii, jj) || !nav.ok[lv][jj * nx + ii]) return false;
  }
  return true;
}

/** 第 lv 层上离 (x, z) 最近的可走格；needClear 时还要求从 (x, z) 直线走得过去（不隔着墙）；12 圈内没有返回 null */
function snapCell(nav, lv, x, z, needClear) {
  const ok = nav.ok[lv], nx = nav.nx;
  const i0 = cellX(nav, x), j0 = cellZ(nav, z);
  for (let r = 0; r < 12; r++) {
    let best = null, bd = Infinity;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = i0 + di, j = j0 + dj;
      if (!inGrid(nav, i, j) || !ok[j * nx + i]) continue;
      const d = (posX(nav, i) - x) ** 2 + (posZ(nav, j) - z) ** 2;
      if (d >= bd) continue;
      if (needClear && !gridClear(nav, lv, x, z, posX(nav, i), posZ(nav, j), 0.6)) continue;
      bd = d; best = { level: lv, i, j };
    }
    if (best) return best;
  }
  return null;
}

/** 离 p 最近的、p 所在层上能站且直线走得过去的格子；找不到返回 null */
export function nearestFree(nav, p) {
  return snapCell(nav, levelAt(nav, p), p.x, p.z, true);
}

/** p 如果站在某条楼梯 / 脚手架折线中间（水平 <= 0.6、竖直 <= 0.6），返回 { leg, k }；站在平地（脚下楼面就是某层楼面）上不算 */
function findLeg(nav, p) {
  const t = floorUnder(nav, p);
  if (t !== null && nav.levels.some((l) => Math.abs(l.y - t) < 0.15)) return null;
  let best = null, bd = Infinity;
  for (const leg of nav.legs) for (let k = 1; k < leg.pts.length - 1; k++) {
    const q = leg.pts[k], dh = Math.hypot(q.x - p.x, q.z - p.z), dy = Math.abs(q.y - p.y);
    if (dh > 0.6 || dy > 0.6) continue;
    const d = dh * dh + dy * dy;
    if (d < bd) { bd = d; best = { leg, k }; }
  }
  return best;
}

// 8 邻格
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// 线段 a→b 有没有被实心盒子挡住（护栏按 wallTo 当实心：Bot 过不去）
function segBlocked(solids, a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (const bx of solids) {
    let t0 = 0, t1 = 1, hit = true;
    const mn = [bx.min[0], bx.min[1], bx.min[2]], mx = [bx.max[0], effMax(bx), bx.max[2]];
    for (let i = 0; i < 3 && hit; i++) {
      if (Math.abs(d[i]) < 1e-12) { if (a[i] <= mn[i] + EPS || a[i] >= mx[i] - EPS) hit = false; continue; }
      let ta = (mn[i] - a[i]) / d[i], tb = (mx[i] - a[i]) / d[i];
      if (ta > tb) [ta, tb] = [tb, ta];
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 >= t1 - EPS) hit = false;
    }
    if (hit) return true;
  }
  return false;
}

export function buildNav3d(boxes, links = [], opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const { cell, radius: r, levels } = o;
  const solids = boxes.filter((b) => b.kind !== 'net' && !b.nocollide);
  const floors = solids.filter((b) => FLOOR_KINDS.has(b.kind));
  let bd = o.bounds;
  if (!bd) {   // 包住所有楼面 + 1 米，对齐到格距
    bd = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const b of floors) { bd.x0 = Math.min(bd.x0, b.min[0]); bd.z0 = Math.min(bd.z0, b.min[2]); bd.x1 = Math.max(bd.x1, b.max[0]); bd.z1 = Math.max(bd.z1, b.max[2]); }
    if (!floors.length) bd = { x0: -1, z0: -1, x1: 1, z1: 1 };
    bd = { x0: Math.floor((bd.x0 - 1) / cell) * cell, z0: Math.floor((bd.z0 - 1) / cell) * cell, x1: Math.ceil((bd.x1 + 1) / cell) * cell, z1: Math.ceil((bd.z1 + 1) / cell) * cell };
  }
  const x0 = bd.x0, z0 = bd.z0, nx = Math.round((bd.x1 - bd.x0) / cell) + 1, nz = Math.round((bd.z1 - bd.z0) / cell) + 1, NC = nx * nz;
  const nav = { cell, radius: r, x0, z0, nx, nz, levels, ok: [], edges: new Map(), legs: [], linkCount: 0, skipped: [] };
  nav.floors = floors;

  // ---------- 每层网格 ----------
  const rc = r - 0.02; // 角点往里缩一点，贴边的楼板不误判
  for (let lv = 0; lv < levels.length; lv++) {
    const y = levels[lv].y, ok = new Uint8Array(NC);
    const fl = floors.filter((b) => b.max[1] >= y - 0.3 - EPS && b.max[1] <= y + 0.05 + EPS);
    const blockers = solids.filter((b) => effMax(b) > y + 0.05 + EPS && b.min[1] < y + 1.7 - EPS);
    // 先标“脚印里有楼面”：四个角都要踩着
    const under = (x, z) => { for (const b of fl) if (inBox(b, x, z)) return true; return false; };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = posX(nav, i), z = posZ(nav, j);
      if (under(x, z) && under(x - rc, z - rc) && under(x + rc, z - rc) && under(x - rc, z + rc) && under(x + rc, z + rc)) ok[j * nx + i] = 1;
    }
    // 再清掉脚印被盒子挡住的格子
    for (const b of blockers) {
      const i0 = Math.max(0, Math.ceil((b.min[0] - r + EPS - x0) / cell)), i1 = Math.min(nx - 1, Math.floor((b.max[0] + r - EPS - x0) / cell));
      const j0 = Math.max(0, Math.ceil((b.min[2] - r + EPS - z0) / cell)), j1 = Math.min(nz - 1, Math.floor((b.max[2] + r - EPS - z0) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) ok[j * nx + i] = 0;
    }
    nav.ok.push(ok);
  }

  // ---------- 层间连接 ----------
  const lvIndex = (id) => levels.findIndex((l) => l.id === id);
  const nodeOf = (lv, i, j) => lv * NC + j * nx + i;
  const pt = (lv, i, j) => ({ x: posX(nav, i), y: levels[lv].y, z: posZ(nav, j) });
  const plen = (a, pts) => { let s = 0, p = a; for (const q of pts) { s += Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z); p = q; } return s; };
  const addEdge = (from, to, pts, cost) => { const list = nav.edges.get(from) || []; list.push({ to, pts, cost }); nav.edges.set(from, list); };

  for (const lk of links) {
    const la = lvIndex(lk.from.level), lb = lvIndex(lk.to.level);
    if (la < 0 || lb < 0) continue;
    const fa = snapCell(nav, la, lk.from.x, lk.from.z, false);
    const fb = snapCell(nav, lb, lk.to.x, lk.to.z, false);
    if (!fa || !fb) { nav.skipped.push(lk); continue; }
    const A = pt(la, fa.i, fa.j), B = pt(lb, fb.i, fb.j);
    const na = nodeOf(la, fa.i, fa.j), nb = nodeOf(lb, fb.i, fb.j);
    if (lk.kind === 'drop') {
      // 往下跳：从洞边的 A 水平走到落点正上方（同一高度），再垂直掉到 B。两段都要不被盒子挡住（人身高 0.9 处取线）。
      const top = [B.x, A.y, B.z];
      const clear = !segBlocked(solids, [A.x, A.y + 0.9, A.z], [top[0], top[1] + 0.9, top[2]])
        && !segBlocked(solids, [top[0], top[1] + 0.9, top[2]], [B.x, B.y + 0.9, B.z]);
      if (!clear) { nav.skipped.push(lk); continue; }
      const fwd = [{ x: top[0], y: top[1], z: top[2], air: true }, B]; // air：悬在洞口上方，不是站得住的点
      addEdge(na, nb, fwd, plen(A, fwd) * LINK_COST);
      nav.linkCount++;
      continue;
    }
    // 楼梯 / 脚手架要真的能一级一级走通才连；走不通（布局里被墙挡住）就不连，免得 Bot 对着墙瞬移
    const mid = stairWalk(nav, solids, floors, A, B);
    if (!mid) { nav.skipped.push(lk); continue; }
    const fwd = [...mid, B], back = [...mid].reverse().concat([A]);
    addEdge(na, nb, fwd, plen(A, fwd) * LINK_COST);
    if (!lk.oneWay) addEdge(nb, na, back, plen(B, back) * LINK_COST);
    nav.legs.push({ na, nb, pts: [A, ...mid, B] });
    nav.linkCount++;
  }
  // 搜索用的预分配缓冲（最后两个槽是每次查询临时的“虚拟起点 / 虚拟终点”）
  const N = levels.length * NC + 2;
  nav.buf = { g: new Float32Array(N), from: new Int32Array(N), seen: new Int32Array(N), closed: new Int32Array(N), gen: 0 };
  return nav;
}

/**
 * 楼梯 / 脚手架折线：从 A 格走到 B 格，一格一格带着高度走（每步上台阶 ≤ 0.45、下台阶 ≤ 0.5），
 * 返回 A 之后到 B 之前经过的每一格（y = 脚下真实的台阶顶面高度）；走不通返回 null。
 */
function stairWalk(nav, solids, floors, A, B) {
  const { cell, radius: r } = nav;
  const pad = 3;
  const x0 = Math.min(A.x, B.x) - pad, x1 = Math.max(A.x, B.x) + pad, z0 = Math.min(A.z, B.z) - pad, z1 = Math.max(A.z, B.z) + pad;
  const inReg = (b) => b.max[0] >= x0 && b.min[0] <= x1 && b.max[2] >= z0 && b.min[2] <= z1;
  const fl = floors.filter(inReg), so = solids.filter(inReg);
  const heightAt = (x, z, hp) => {
    let h = -Infinity;
    for (const b of fl) {
      if (x < b.min[0] - EPS || x > b.max[0] + EPS || z < b.min[2] - EPS || z > b.max[2] + EPS) continue;
      const t = b.max[1];
      if (t >= hp - 0.5 - EPS && t <= hp + STEP + EPS && t > h) h = t;
    }
    if (h === -Infinity) return null;
    for (const b of so) {
      if (x + r <= b.min[0] + EPS || x - r >= b.max[0] - EPS || z + r <= b.min[2] + EPS || z - r >= b.max[2] - EPS) continue;
      if (effMax(b) > h + STEP + EPS && b.min[1] < h + 1.7 - EPS) return null;
    }
    return h;
  };
  // 状态 = (格, 高度)：同一格在不同层（比如脚手架下面的第 2 层楼面）是不同状态，
  // 只有“高度也到了目标层”才算到达，绝不会在错的层上“到达”。
  const key = (x, z, h) => `${Math.round((x - nav.x0) / cell)},${Math.round((z - nav.z0) / cell)},${Math.round(h * 100)}`;
  const best = new Map(), prev = new Map();
  const open = [{ x: A.x, z: A.z, h: A.y, g: 0 }];
  const startK = key(A.x, A.z, A.y);
  best.set(startK, 0); prev.set(startK, { h: A.y, from: null, x: A.x, z: A.z });
  let goalK = null, guard = 0;
  while (open.length && guard++ < 40000) {
    let mi = 0; for (let k = 1; k < open.length; k++) if (open[k].g < open[mi].g) mi = k;
    const c = open.splice(mi, 1)[0], ck = key(c.x, c.z, c.h);
    if (c.g > best.get(ck) + EPS) continue;
    if (Math.abs(c.x - B.x) < EPS && Math.abs(c.z - B.z) < EPS && Math.abs(c.h - B.y) < 0.3) { goalK = ck; break; }
    for (const [dx, dz] of DIRS) {
      const nx = c.x + dx * cell, nz = c.z + dz * cell;
      if (nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
      const h = heightAt(nx, nz, c.h);
      if (h === null) continue;
      if (dx && dz && (heightAt(c.x + dx * cell, c.z, c.h) === null || heightAt(c.x, c.z + dz * cell, c.h) === null)) continue;
      const g = c.g + (dx && dz ? SQ2 : 1) * cell, nk = key(nx, nz, h);
      if (g < (best.get(nk) ?? Infinity) - EPS) { best.set(nk, g); prev.set(nk, { h, from: ck, x: nx, z: nz }); open.push({ x: nx, z: nz, h, g }); }
    }
  }
  if (goalK === null) return null;
  const cells = [];
  for (let k = goalK; k !== null; k = prev.get(k).from) { const p = prev.get(k); cells.push({ x: p.x, y: p.h, z: p.z }); }
  cells.reverse();
  const out = cells.slice(1, -1);
  return out;
}

/**
 * 找路：返回从 from 出发（不含起点）到 to 所在格的折线，y 取所在层 / 台阶高度；找不到返回 null。
 * 站在楼梯 / 脚手架中间的起点 / 终点沿那条折线走到任一端；其它点吸附到“直线走得过去”的最近格子。
 * 经过 drop：一定会依次给出洞边格 A、落点正上方、落点 B。
 */
export function navFind(nav, from, to) {
  const { nx, cell, levels } = nav, nn = nx * nav.nz, NODES = levels.length * nn;
  const VS = NODES, VG = NODES + 1;
  const extra = new Map(); // 本次查询临时加的边（站在楼梯中间时）
  const addX = (a, b, pts, cost) => { const l = extra.get(a) || []; l.push({ to: b, pts, cost }); extra.set(a, l); };
  const legLen = (pts, k0, k1) => { let s = 0; const st = k1 >= k0 ? 1 : -1; for (let k = k0; k !== k1; k += st) s += Math.hypot(pts[k + st].x - pts[k].x, pts[k + st].y - pts[k].y, pts[k + st].z - pts[k].z); return s; };
  const seg = (pts, k0, k1) => { const r = [], st = k1 >= k0 ? 1 : -1; for (let k = k0; k !== k1 + st; k += st) r.push(pts[k]); return r; };

  // ----- 起点 -----
  let sId, startCell = null;
  const sl = findLeg(nav, from);
  if (sl) {
    sId = VS;
    const { leg, k } = sl, L = leg.pts;
    addX(VS, leg.na, seg(L, k, 0), legLen(L, k, 0) * LINK_COST);
    addX(VS, leg.nb, seg(L, k, L.length - 1), legLen(L, k, L.length - 1) * LINK_COST);
  } else {
    startCell = nearestFree(nav, from);
    if (!startCell) return null;
    sId = startCell.level * nn + startCell.j * nx + startCell.i;
  }
  // ----- 终点 -----
  let gId, goalCell = null, gx, gz;
  const gl = findLeg(nav, to);
  if (gl) {
    gId = VG;
    const { leg, k } = gl, L = leg.pts;
    addX(leg.na, VG, seg(L, 1, k), legLen(L, 0, k) * LINK_COST);
    addX(leg.nb, VG, seg(L, L.length - 2, k), legLen(L, L.length - 1, k) * LINK_COST);
    if (sl && sl.leg === leg) addX(VS, VG, seg(L, sl.k, k), legLen(L, sl.k, k) * LINK_COST);
    gx = L[k].x; gz = L[k].z;
  } else {
    goalCell = nearestFree(nav, to);
    if (!goalCell) return null;
    gId = goalCell.level * nn + goalCell.j * nx + goalCell.i;
    gx = posX(nav, goalCell.i); gz = posZ(nav, goalCell.j);
  }
  if (sId === gId) return [{ x: gx, y: levels[goalCell.level].y, z: gz }];

  const B = nav.buf, gen = ++B.gen;
  const h = (id) => { if (id >= NODES) return 0; const k = id % nn; return Math.hypot(posX(nav, k % nx) - gx, posZ(nav, (k / nx) | 0) - gz); };
  // 二叉堆
  const hf = [], hk = [];
  const push = (k, f) => {
    let i = hf.length; hf.push(f); hk.push(k);
    while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hf[i] = hf[p]; hk[i] = hk[p]; i = p; }
    hf[i] = f; hk[i] = k;
  };
  const pop = () => {
    const top = hk[0], lf = hf.pop(), lk = hk.pop();
    if (hf.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1; if (l >= hf.length) break;
        const m = l + 1 < hf.length && hf[l + 1] < hf[l] ? l + 1 : l;
        if (hf[m] >= lf) break;
        hf[i] = hf[m]; hk[i] = hk[m]; i = m;
      }
      hf[i] = lf; hk[i] = lk;
    }
    return top;
  };
  const via = new Map(); // 到达某节点用的是哪条层间边
  const G = (k) => (B.seen[k] === gen ? B.g[k] : Infinity);
  const relax = (k, nk, cost, edge) => {
    const ng = B.g[k] + cost;
    if (ng < G(nk)) { B.seen[nk] = gen; B.g[nk] = ng; B.from[nk] = k; if (edge) via.set(nk, edge); else via.delete(nk); push(nk, ng + h(nk)); }
  };
  B.seen[sId] = gen; B.g[sId] = 0; B.from[sId] = -1; push(sId, h(sId));
  let found = false;
  while (hf.length) {
    const k = pop();
    if (B.closed[k] === gen) continue;
    B.closed[k] = gen;
    if (k === gId) { found = true; break; }
    if (k < NODES) {
      const lv = (k / nn) | 0, ok = nav.ok[lv], kk = k - lv * nn, i = kk % nx, j = (kk / nx) | 0;
      for (let d = 0; d < 8; d++) {
        const di = DIRS[d][0], dj = DIRS[d][1], ni = i + di, nj = j + dj;
        if (!inGrid(nav, ni, nj) || !ok[nj * nx + ni]) continue;
        if (di && dj && (!ok[j * nx + ni] || !ok[nj * nx + i])) continue; // 不切墙角
        const nk = lv * nn + nj * nx + ni;
        if (B.closed[nk] === gen) continue;
        relax(k, nk, di && dj ? cell * SQ2 : cell, null);
      }
      const es = nav.edges.get(k);
      if (es) for (const e of es) if (B.closed[e.to] !== gen) relax(k, e.to, e.cost, e);
    }
    const xs = extra.get(k);
    if (xs) for (const e of xs) if (B.closed[e.to] !== gen) relax(k, e.to, e.cost, e);
  }
  if (!found) return null;

  // 回溯成节点序列
  const seq = []; for (let k = gId; k !== -1; k = B.from[k]) seq.push(k); seq.reverse();
  const cellOf = (id) => { const lv = (id / nn) | 0, kk = id - lv * nn; return { lv, x: posX(nav, kk % nx), z: posZ(nav, (kk / nx) | 0) }; };
  const out = [];
  let run = [], cur = { x: from.x, z: from.z }, first = true;
  const flush = () => {
    const isFirst = first; first = false;
    if (!run.length || (run.length < 2 && !isFirst)) { run = []; return; }
    const lv = cellOf(run[0]).lv, y = levels[lv].y;
    const pts = run.map(cellOf);
    // 第一段从原始起点出发：起点格本身也可能是第一个点（直线过不去就先走到它）
    let i = isFirst ? -1 : 0;
    while (i < pts.length - 1) {
      let jx = pts.length - 1;
      while (jx > i + 1 && !gridClear(nav, lv, cur.x, cur.z, pts[jx].x, pts[jx].z)) jx--;
      out.push({ x: pts[jx].x, y, z: pts[jx].z });
      cur = { x: pts[jx].x, z: pts[jx].z }; i = jx;
    }
    run = [];
  };
  if (seq[0] !== VS) run = [seq[0]]; else first = false;
  for (let q = 1; q < seq.length; q++) {
    const e = via.get(seq[q]);
    if (e && B.from[seq[q]] === seq[q - 1]) {
      flush();
      for (const p of e.pts) out.push(p.air ? { x: p.x, y: p.y, z: p.z, air: true } : { x: p.x, y: p.y, z: p.z });
      if (seq[q] === VG) break;
      const c = cellOf(seq[q]); cur = { x: c.x, z: c.z };
      run = [seq[q]];
    } else run.push(seq[q]);
  }
  flush();
  if (!out.length) out.push({ x: gx, y: levels[goalCell.level].y, z: gz });
  return out;
}
