// 1.8.0 江南水乡：蹚水和水面弹着的纯规则（不碰 three.js，Node 测试直接跑）
import { WATER_Y, RIVER } from './water_data.js';

export const WADE_K = 0.6;          // 齐小腿深的水里走 / 跑都只有岸上的 60%
const FULL_DEPTH = 0.15;            // 水没过脚面 15 厘米就是满减速，中间线性

const inRect = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
let AREAS = null;   // null = 只认 RIVER.inner（正式水乡）；测试图（水乡 v2 灰盒子）用 setWaterAreas 挂自己的几块水面
const inRiver = (x, z) => (AREAS ? AREAS.some((r) => inRect(r, x, z)) : inRect(RIVER.inner, x, z));

// 换一组能进的水面（矩形 {x0, x1, z0, z1}，整图坐标）；null / 空 = 回到只有 RIVER.inner
export function setWaterAreas(list) {
  AREAS = list && list.length ? list.map((r) => ({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 })) : null;
}

// 能进的河道里返回水面高度，岸上 / 出图返回 null（图外的远岸河面只能看，不算）
export function waterSurfaceAt(x, z) { return inRiver(x, z) ? WATER_Y : null; }

// 脚底在水面以下多深；不在河里、脚在水面以上（平桥上、拱桥上）= 0
export function wadeDepth(x, z, feetY) {
  const s = waterSurfaceAt(x, z);
  return s === null ? 0 : Math.max(0, s - feetY);
}

// 速度系数：没水 1，≥ 15 厘米 WADE_K，中间线性
export function wadeK(depth) {
  if (!(depth > 0)) return 1;
  return depth >= FULL_DEPTH ? WADE_K : 1 - (1 - WADE_K) * (depth / FULL_DEPTH);
}

// 射线 o + t·d（d 单位向量）从水面上方往下穿过水面、交点在河道里、t ≤ maxD 时返回交点；否则 null
export function crossWater(o, d, maxD) {
  const [ox, oy, oz] = o, [dx, dy, dz] = d;
  if (!(oy > WATER_Y) || !(dy < 0)) return null;
  const t = (WATER_Y - oy) / dy;
  if (t > maxD) return null;
  const x = ox + dx * t, z = oz + dz * t;
  return inRiver(x, z) ? { t, x, y: WATER_Y, z } : null;
}
