// 双塔精模的贴花图集（1.7.0）：格子表由 工具/地图精模/build_site.py 生成（site_decals_data.js：每格位置、种类、文字），
// 这里按种类用 canvas 现画——红漆轴线号、一米线标高、楼层号、墨线、控制点、水渍、锈流、潮湿印、安全标志、横幅。
// 中文字用玩家电脑上的系统字体（苹方 / 冬青黑 / 微软雅黑），不打包字体文件。
import { DECAL_ATLAS } from './site_decals_data.js';

const FONT = '"PingFang SC","Hiragino Sans GB","Heiti SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const RED = '#c3241c';

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

function fitFont(g, text, weight, size, maxW) {
  let s = size;
  do { g.font = `${weight} ${s}px ${FONT}`; s -= 2; } while (g.measureText(text).width > maxW && s > 8);
  return s + 2;
}

// 喷漆字：一层糊开的飞漆 + 一层实的，往下几道流挂，再掉几块漆
function spray(g, text, x, y, size, color, r, { drips = 3, blur = 0.7, maxW = 1e4 } = {}) {
  fitFont(g, text, 900, size, maxW);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
  g.filter = 'blur(4px)'; g.globalAlpha = 0.28; g.fillText(text, x, y);
  g.filter = `blur(${blur}px)`; g.globalAlpha = 0.93; g.fillText(text, x, y);
  g.filter = 'none';
  const w = g.measureText(text).width;
  g.strokeStyle = color; g.lineCap = 'round';
  for (let i = 0; i < drips; i++) {
    const dx = x - w / 2 + r() * w, len = size * (0.15 + 0.5 * r());
    g.globalAlpha = 0.55 + 0.3 * r(); g.lineWidth = 1 + r() * 1.6;
    g.beginPath(); g.moveTo(dx, y + size * 0.3); g.lineTo(dx + (r() - 0.5) * 1.5, y + size * 0.3 + len); g.stroke();
  }
  g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 40; i++) { g.globalAlpha = 0.3 + 0.5 * r(); g.beginPath(); g.arc(x - w / 2 + r() * w, y - size / 2 + r() * size, 0.6 + r() * 2.2, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
}

// 竖向流痕：从顶往下，越往下越淡；两边羽化掉，看不出方框
function streaks(g, w, h, r, n, col, wmin, wmax, a0, a1, top = 0) {
  g.filter = 'blur(2.5px)';
  for (let i = 0; i < n; i++) {
    const x = w * (0.08 + 0.84 * r()), ww = wmin + r() * (wmax - wmin), len = h * (0.2 + 0.8 * r() ** 0.8);
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, `rgba(${col},${a0 + (a1 - a0) * r()})`); gr.addColorStop(0.6, `rgba(${col},${0.5 * a0})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(x, top, ww, len);
  }
  g.filter = 'none';
  if (top > 0) { const gr = g.createLinearGradient(0, 0, 0, top * 3); gr.addColorStop(0, `rgba(${col},${a1})`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.fillRect(0, 0, w, top * 3); }
  g.globalCompositeOperation = 'destination-in';
  const m = g.createLinearGradient(0, 0, w, 0); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.2, '#000'); m.addColorStop(0.8, '#000'); m.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = m; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
}

// ---------- 安全标志（GB 2894 的样式：上面图形、下面文字条）----------
function triangle(g, cx, cy, s) { g.beginPath(); g.moveTo(cx, cy - s * 0.58); g.lineTo(cx + s * 0.5, cy + s * 0.29); g.lineTo(cx - s * 0.5, cy + s * 0.29); g.closePath(); }
function person(g, x, y, k, pose) {   // 简笔小人（线宽随 k），pose: stand / fall
  g.lineWidth = 6 * k; g.lineCap = 'round'; g.lineJoin = 'round';
  const L = (pts) => { g.beginPath(); g.moveTo(pts[0][0] * k + x, pts[0][1] * k + y); for (const p of pts.slice(1)) g.lineTo(p[0] * k + x, p[1] * k + y); g.stroke(); };
  if (pose === 'fall') {
    g.beginPath(); g.arc(x + 14 * k, y + 14 * k, 6 * k, 0, 7); g.fill();
    L([[6, 6], [-8, -6]]); L([[2, 2], [16, -4], [24, -14]]); L([[0, 0], [-6, 12], [2, 22]]); L([[-8, -6], [-22, -2]]); L([[-8, -6], [-14, -20]]);
  } else {
    g.beginPath(); g.arc(x, y - 22 * k, 7 * k, 0, 7); g.fill();
    L([[0, -14], [0, 10]]); L([[-14, -2], [0, -10], [14, -2]]); L([[0, 10], [-9, 30]]); L([[0, 10], [9, 30]]);
  }
}
const PICT = {
  fall(g, cx, cy, s) {
    g.fillStyle = g.strokeStyle = '#111';
    g.lineWidth = s * 0.035; g.beginPath(); g.moveTo(cx - s * 0.24, cy + s * 0.02); g.lineTo(cx - s * 0.02, cy + s * 0.02); g.lineTo(cx - s * 0.02, cy + s * 0.2); g.stroke();
    person(g, cx + s * 0.08, cy + s * 0.04, s / 190, 'fall');
  },
  excl(g, cx, cy, s) {
    g.fillStyle = '#111'; g.font = `900 ${s * 0.42}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', cx, cy + s * 0.03);
  },
  helmet(g, cx, cy, s) {
    g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(cx, cy + s * 0.04, s * 0.2, s * 0.17, 0, Math.PI, 0); g.closePath(); g.fill();
    g.beginPath(); g.roundRect(cx - s * 0.26, cy + s * 0.03, s * 0.52, s * 0.05, s * 0.02); g.fill();
    g.strokeStyle = '#1b5fae'; g.lineWidth = s * 0.018; g.beginPath(); g.moveTo(cx, cy - s * 0.12); g.lineTo(cx, cy + s * 0.02); g.stroke();
  },
  belt(g, cx, cy, s) {
    g.fillStyle = g.strokeStyle = '#fff'; person(g, cx, cy + s * 0.02, s / 230, 'stand');
    g.lineWidth = s * 0.02; g.beginPath(); g.moveTo(cx - s * 0.06, cy - s * 0.05); g.lineTo(cx + s * 0.05, cy + s * 0.06); g.moveTo(cx + s * 0.06, cy - s * 0.05); g.lineTo(cx - s * 0.05, cy + s * 0.06); g.stroke();
    g.beginPath(); g.moveTo(cx + s * 0.02, cy - s * 0.06); g.quadraticCurveTo(cx + s * 0.2, cy - s * 0.12, cx + s * 0.18, cy - s * 0.26); g.stroke();
    g.beginPath(); g.arc(cx + s * 0.18, cy - s * 0.27, s * 0.025, 0, 7); g.stroke();
  },
  throw(g, cx, cy, s) {
    g.fillStyle = g.strokeStyle = '#111'; g.lineCap = 'round'; g.lineWidth = s * 0.05;
    g.beginPath(); g.moveTo(cx - s * 0.2, cy + s * 0.2); g.lineTo(cx - s * 0.04, cy + s * 0.0); g.lineTo(cx + s * 0.02, cy - s * 0.06); g.stroke();
    g.save(); g.translate(cx + s * 0.13, cy - s * 0.15); g.rotate(0.5); g.fillRect(-s * 0.05, -s * 0.035, s * 0.1, s * 0.07); g.restore();
    g.lineWidth = s * 0.012; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(cx + s * (0.02 + i * 0.02), cy - s * (0.12 + i * 0.03)); g.lineTo(cx + s * (0.07 + i * 0.02), cy - s * (0.16 + i * 0.03)); g.stroke(); }
  },
};
function drawSign(g, w, h, c) {
  const sub = c.sub, ph = h * 0.27;
  g.fillStyle = '#f4f4f0'; g.fillRect(-3, -3, w + 6, h + 6);
  g.strokeStyle = '#b8b8b2'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
  const cx = w / 2, cy = (h - ph) / 2 + 2, s = Math.min(w, h - ph) * 0.92;
  if (sub === 'warn') {
    triangle(g, cx, cy + s * 0.05, s * 0.86); g.fillStyle = '#111'; g.fill();
    triangle(g, cx, cy + s * 0.07, s * 0.68); g.fillStyle = '#f2c200'; g.fill();
    PICT[c.pict](g, cx, cy + s * 0.12, s * 0.72);
  } else if (sub === 'must') {
    g.fillStyle = '#1b5fae'; g.beginPath(); g.arc(cx, cy, s * 0.4, 0, 7); g.fill();
    PICT[c.pict](g, cx, cy, s);
  } else {
    PICT[c.pict](g, cx, cy, s);
    g.strokeStyle = '#c8161d'; g.lineWidth = s * 0.07; g.beginPath(); g.arc(cx, cy, s * 0.36, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(cx - s * 0.25, cy - s * 0.25); g.lineTo(cx + s * 0.25, cy + s * 0.25); g.stroke();
  }
  const bg = sub === 'warn' ? '#f2c200' : sub === 'must' ? '#1b5fae' : '#c8161d', fg = sub === 'warn' ? '#111' : '#fff';
  g.fillStyle = bg; g.fillRect(0, h - ph, w, ph + 3);
  g.fillStyle = fg; fitFont(g, c.text, 800, ph * 0.62, w * 0.88); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(c.text, w / 2, h - ph / 2 + 1);
}

const PAINT = {
  axis(g, w, h, c, r) { spray(g, c.text, w / 2, h / 2, h * 0.7, RED, r, { maxW: w * 0.92 }); },
  level(g, w, h, c, r) {
    g.fillStyle = RED; g.globalAlpha = 0.92;
    g.beginPath(); g.moveTo(4, h * 0.3); g.lineTo(34, h * 0.3); g.lineTo(19, h - 3); g.closePath(); g.fill();
    g.globalAlpha = 1; spray(g, c.text, w * 0.56, h * 0.48, h * 0.62, RED, r, { drips: 1, blur: 0.4, maxW: w * 0.82 });
  },
  floor(g, w, h, c, r) { spray(g, c.text, w / 2, h / 2, h * 0.82, RED, r, { drips: 5, maxW: w * 0.95 }); },
  redline(g, w, h) { g.fillStyle = RED; g.globalAlpha = 0.9; g.fillRect(0, h * 0.2, w, h * 0.6); g.globalAlpha = 1; },
  ink(g, w, h) { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(20,20,22,0)'); gr.addColorStop(0.5, 'rgba(20,20,22,0.7)'); gr.addColorStop(1, 'rgba(20,20,22,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); },
  mark(g, w, h) {
    g.strokeStyle = RED; g.lineWidth = 6; g.globalAlpha = 0.9;
    g.beginPath(); g.arc(w / 2, h / 2, w * 0.33, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(w * 0.08, h / 2); g.lineTo(w * 0.92, h / 2); g.moveTo(w / 2, h * 0.08); g.lineTo(w / 2, h * 0.92); g.stroke();
    g.fillStyle = RED; g.beginPath(); g.arc(w / 2, h / 2, 5, 0, 7); g.fill(); g.globalAlpha = 1;
  },
  stain(g, w, h, c, r) { streaks(g, w, h, r, 90, '40,36,31', 2, 18, 0.06, 0.32, 10); },
  rust(g, w, h, c, r) {
    const rr = rng(1000 + (c.seed || 0) * 7); streaks(g, w, h, rr, 26, '128,60,22', 2, 9, 0.18, 0.55);
    streaks(g, w, h, rr, 8, '90,40,15', 1, 4, 0.2, 0.5);
  },
  damp(g, w, h, c, r) {
    const rr = rng(77 + (c.seed || 0) * 13);
    for (let i = 0; i < 46; i++) {
      const a = rr() * Math.PI * 2, d = rr() ** 0.6 * w * 0.33, x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d * 0.8, rad = 18 + rr() * 90;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(26,26,24,0.16)'); gr.addColorStop(1, 'rgba(26,26,24,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  },
  sign(g, w, h, c) { drawSign(g, w, h, c); },
  banner(g, w, h, c, r) {
    g.fillStyle = '#b3121a'; g.fillRect(-3, -3, w + 6, h + 6);
    for (let i = 0; i < 9; i++) {   // 布的褶皱：几道斜向明暗
      const x = r() * w, gr = g.createLinearGradient(x - 40, 0, x + 40, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, r() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.07)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - 40, 0, 80, h);
    }
    g.fillStyle = '#fff'; fitFont(g, c.text, 900, h * 0.6, w * 0.9); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(c.text, w / 2, h / 2 + 2);
    g.fillStyle = '#e8e8e8'; for (const x of [12, w - 12]) for (const y of [12, h - 12]) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  },
};

export function paintDecalAtlas() {
  const S = DECAL_ATLAS.size;
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  for (const [id, c] of Object.entries(DECAL_ATLAS.cells)) {
    const opaque = c.kind === 'sign' || c.kind === 'banner', e = opaque ? 3 : 0;   // 不透明的往外多涂 3 像素：远处 mipmap 不会把边吃掉
    g.save(); g.beginPath(); g.rect(c.x - e, c.y - e, c.w + 2 * e, c.h + 2 * e); g.clip(); g.translate(c.x, c.y);
    (PAINT[c.kind] || (() => {}))(g, c.w, c.h, c, rng(hash(id)));
    g.restore();
  }
  return cv;
}
