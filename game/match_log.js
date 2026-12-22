// 2026-12-12 对局记录器：试玩（先是水乡 v2 灰盒子）时每次击杀 / 被杀记一行，攒够了拿来看“人都死在哪、从哪被打、出生后几秒就死”。
// 纯逻辑（不碰 DOM / three.js），Node 测试直接跑；存哪儿（localStorage + Electron 里另存一份 matchlog.json）由 game.js 管。
export const MATCH_LOG_MAX = 2000;   // 最多留最近 2000 条（一条约 200 字节，localStorage 放得下）

const r1 = (v) => Math.round(v * 10) / 10;
const pos = (p) => (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) ? p.map(r1) : null);
const num = (v) => (Number.isFinite(v) ? r1(v) : null);

// 一行记录。kp / vp：凶手 / 死者脚下的位置 [x, y, z]；kSince / vSince：两人各自出生后几秒
export function killEntry({ map = '', mode = '', t = 0, killer = '', victim = '', kp, vp, weapon = '', head = false, kSince, vSince } = {}) {
  const a = pos(kp), b = pos(vp);
  const dist = a && b ? r1(Math.hypot(kp[0] - vp[0], kp[1] - vp[1], kp[2] - vp[2])) : null;
  return { t, map, mode, killer, victim, kp: a, vp: b, dist, weapon, head: !!head, kSince: num(kSince), vSince: num(vSince) };
}

// 追加一条，返回新数组（不改原来的）；超过 max 丢最旧的
export function logKill(log, info, max = MATCH_LOG_MAX) {
  const out = [...(Array.isArray(log) ? log : []), killEntry(info)];
  return out.length > max ? out.slice(out.length - max) : out;
}
