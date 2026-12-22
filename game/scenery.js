// =====================================================================
// 船外的风景：货轮靠在左舷（-x）的码头上，后面是集装箱港区，再往后是挪威峡湾式的群山。
// 右舷（+x）保持开阔大海，夕阳落在那边。全部在空气墙外面，只是看的，不参与碰撞。
// =====================================================================
import * as THREE from 'three';
import { mergeGeometries } from './vendor/jsm/utils/BufferGeometryUtils.js';

const V3 = THREE.Vector3;
const QX = -16.4;     // 码头岸壁（朝船的那一面）
const QY = -3.0;      // 码头地面高度（主甲板 y=0，水面 y=-6.5）
const WATER = -6.5;
const LAND_X = -265;  // 港区陆地的最远边
const LAND_Z0 = -430, LAND_Z1 = 400;

// ---------- 小工具 ----------
let seed = 20261117;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rr = (a, b) => a + (b - a) * rnd();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// 2D 梯度噪声（Perlin），给山的形状用
const PERM = new Uint8Array(512);
{ const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]; }
function perlin(x, y) {
  const X = Math.floor(x), Y = Math.floor(y), xf = x - X, yf = y - Y;
  const g = (h, dx, dy) => { switch (h & 7) { case 0: return dx + dy; case 1: return -dx + dy; case 2: return dx - dy; case 3: return -dx - dy; case 4: return dx; case 5: return -dx; case 6: return dy; default: return -dy; } };
  const a = PERM[(X & 255) + PERM[Y & 255]], b = PERM[((X + 1) & 255) + PERM[Y & 255]];
  const c = PERM[(X & 255) + PERM[(Y + 1) & 255]], d = PERM[((X + 1) & 255) + PERM[(Y + 1) & 255]];
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const x1 = g(a, xf, yf) + u * (g(b, xf - 1, yf) - g(a, xf, yf));
  const x2 = g(c, xf, yf - 1) + u * (g(d, xf - 1, yf - 1) - g(c, xf, yf - 1));
  return x1 + v * (x2 - x1); // 约 -1..1
}
function fbm(x, y, oct) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * perlin(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
function ridged(x, y, oct) { // 山脊：1-|n| 的平方叠加，尖锐的脊线
  let s = 0, a = 0.5, f = 1, w = 1;
  for (let i = 0; i < oct; i++) { let n = 1 - Math.abs(perlin(x * f + i * 17.3, y * f - i * 9.1)); n *= n * w; w = clamp(n * 1.6, 0, 1); s += n * a; f *= 2.1; a *= 0.52; }
  return s; // 约 0..1
}

// 用一段线段生成一根方钢（起点 a、终点 b、截面 tw × td）
const _up = new V3(0, 1, 0);
function seg(a, b, tw, td = tw) {
  const d = new V3().subVectors(b, a), len = d.length();
  const g = new THREE.BoxGeometry(tw, len, td);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, d.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(new V3().addVectors(a, b).multiplyScalar(0.5), q, new V3(1, 1, 1)));
  return g;
}
function box(w, h, d, x, y, z) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }
function cyl(r0, r1, h, x, y, z, n = 12) { const g = new THREE.CylinderGeometry(r0, r1, h, n); g.translate(x, y, z); return g; }
// 合并时去掉不需要的属性，保证能合并
function clean(g) { const o = g.index ? g : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv'].includes(k)) o.deleteAttribute(k); return o; }
const merge = (list) => mergeGeometries(list.map(clean), false);

// 画布贴图
function canvasTex(w, h, draw, srgb = true, aniso = 8) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
  return t;
}
function blot(g, w, h, n, color, r0, r1) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = rr(r0, r1), gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
function speck(g, w, h, n, a, cols, s = 2) { for (let i = 0; i < n; i++) { g.globalAlpha = rnd() * a; g.fillStyle = cols[i % cols.length]; const k = rnd() * s + 0.5; g.fillRect(rnd() * w, rnd() * h, k, k); } g.globalAlpha = 1; }

// 世界坐标平铺的水平面
function groundPlane(x0, x1, z0, z1, y, tile) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
  return g;
}

export function createScenery({ scene, maxAniso = 8, sunDir, scanDetail = (m) => m }) {
  // Megascans 扫描贴图（Fab 标准许可）：码头混凝土、远山岩壁
  const msLoader = new THREE.TextureLoader();
  const msTex = (name, rep = 1, srgb = false) => { const t = msLoader.load(`assets/tex/${name}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = maxAniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const root = new THREE.Group(); root.name = 'scenery';
  scene.add(root);
  const wetMats = [];
  const std = (o) => { const m = new THREE.MeshStandardMaterial(o); wetMats.push(m); return m; };
  const addMesh = (geo, mat, { cast = false, recv = true } = {}) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = recv; m.userData.noRoof = true; root.add(m); return m;
  };
  // 灯光点（码头灯、窗户、吊机航空障碍灯）：一个点精灵系统，黄昏/雨/雾时亮
  const lightPts = { pos: [], col: [], size: [], blink: [] };
  const addLight = (x, y, z, col, size, blink = 0) => { lightPts.pos.push(x, y, z); lightPts.col.push(col.r, col.g, col.b); lightPts.size.push(size); lightPts.blink.push(blink); };
  const warm = new THREE.Color(1.0, 0.72, 0.38), sodium = new THREE.Color(1.0, 0.62, 0.28), white = new THREE.Color(0.95, 0.92, 0.85), red = new THREE.Color(1, 0.12, 0.08);

  // =================================================================
  // 近景：码头
  // =================================================================
  const concreteTex = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#8e8a83'; g.fillRect(0, 0, w, h);
    blot(g, w, h, 60, 'rgba(60,58,54,.18)', 40, 160);
    blot(g, w, h, 50, 'rgba(170,166,158,.18)', 30, 120);
    blot(g, w, h, 18, 'rgba(30,28,25,.35)', 10, 50);          // 油渍
    blot(g, w, h, 30, 'rgba(110,80,50,.15)', 10, 40);          // 锈水印
    g.strokeStyle = 'rgba(45,43,40,.75)'; g.lineWidth = 3;      // 4×4 块混凝土板的伸缩缝
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.stroke(); g.beginPath(); g.moveTo(0, i * h / 4); g.lineTo(w, i * h / 4); g.stroke(); }
    g.strokeStyle = 'rgba(40,38,35,.45)'; g.lineWidth = 1;      // 细裂缝
    for (let i = 0; i < 40; i++) { let x = rnd() * w, y = rnd() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rr(-25, 25); y += rr(-25, 25); g.lineTo(x, y); } g.stroke(); }
    g.fillStyle = 'rgba(25,25,25,.25)'; for (let i = 0; i < 8; i++) g.fillRect(rnd() * w, rnd() * h, rr(80, 260), rr(3, 6)); // 轮胎印
    speck(g, w, h, 30000, 0.22, ['#000', '#fff', '#6a6560'], 2);
  }, true, maxAniso);
  // 大尺度的伸缩缝、油渍、轮胎印还是程序画的（24 米一张）；细节换成 Megascans「Industrial Concrete Floor」实拍：颜色起伏、凹凸、粗糙度（2 米一张）
  const concrete = scanDetail(std({ map: concreteTex, normalMap: msTex('ms_concrete_nor', 12), roughnessMap: msTex('ms_concrete_rough', 12), normalScale: new THREE.Vector2(1.2, 1.2), roughness: 1, metalness: 0, color: 0xffffff }), 'ms_concrete_diff', { s: 2, amt: 0.85, keep: 1 });
  // 码头地面（离船近的一大块）
  addMesh(groundPlane(LAND_X, QX, LAND_Z0, LAND_Z1, QY, 24), concrete);
  // 岸壁：朝船的那面墙，水线附近有一圈黑绿色的海藻和潮痕
  const wallTex = canvasTex(512, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#7d7a74'); gr.addColorStop(0.45, '#6d6a64'); gr.addColorStop(0.62, '#3e3d36'); gr.addColorStop(0.72, '#1f2a20'); gr.addColorStop(1, '#141a15');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(30,30,28,.5)'; for (let x = 0; x < w; x += 128) g.fillRect(x, 0, 3, h); // 分段缝
    for (let i = 0; i < 160; i++) { g.globalAlpha = rnd() * 0.35; g.fillStyle = '#2a2418'; const x = rnd() * w; g.fillRect(x, rr(10, 120), rr(1, 3), rr(20, 90)); } // 往下流的水痕
    g.globalAlpha = 1; speck(g, w, h, 6000, 0.25, ['#000', '#9a9a90'], 2);
  }, true, maxAniso);
  const wallMat = scanDetail(std({ map: wallTex, roughness: 0.95 }), 'ms_concrete_diff', { s: 2, amt: 0.7, keep: 1 });
  {
    const g = new THREE.PlaneGeometry(LAND_Z1 - LAND_Z0, QY - (WATER - 4));
    g.rotateY(Math.PI / 2); g.translate(QX, (QY + WATER - 4) / 2, (LAND_Z0 + LAND_Z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getZ(i) / 16, (p.getY(i) - (WATER - 4)) / (QY - (WATER - 4)));
    addMesh(g, wallMat);
    // 码头另外三条边（从远处看港区是一块完整的陆地）
    const edge = (x0, z0, x1, z1) => { const s = seg(new V3(x0, (QY + WATER - 4) / 2, z0), new V3(x1, (QY + WATER - 4) / 2, z1), 0.5); return s; };
    void edge;
    const sideG = merge([box(0.5, QY - WATER + 4, LAND_Z1 - LAND_Z0, LAND_X, (QY + WATER - 4) / 2, (LAND_Z0 + LAND_Z1) / 2),
      box(QX - LAND_X, QY - WATER + 4, 0.5, (QX + LAND_X) / 2, (QY + WATER - 4) / 2, LAND_Z0), box(QX - LAND_X, QY - WATER + 4, 0.5, (QX + LAND_X) / 2, (QY + WATER - 4) / 2, LAND_Z1)]);
    addMesh(sideG, wallMat);
  }
  // 岸边护轮坎（黄黑相间）
  const copeTex = canvasTex(256, 32, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#1c1c1c' : '#c9a227'; g.fillRect(i * 32, 0, 32, h); } speck(g, w, h, 600, 0.3, ['#000', '#fff']); }, true, maxAniso);
  copeTex.repeat.set((LAND_Z1 - LAND_Z0) / 8, 1);
  addMesh(box(0.35, 0.3, LAND_Z1 - LAND_Z0, QX - 0.25, QY + 0.15, (LAND_Z0 + LAND_Z1) / 2), std({ map: copeTex, roughness: 0.8 }));
  // 橡胶护舷（立着的黑色圆筒）、系缆桩
  const rubber = std({ color: 0x1a1a1a, roughness: 0.85 });
  const iron = std({ color: 0x2b2d2f, roughness: 0.55, metalness: 0.6 });
  {
    const fz = []; for (let z = LAND_Z0 + 10; z < LAND_Z1 - 5; z += 16) fz.push(z);
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.8, 0.8, 3.4, 16), rubber, fz.length);
    const m = new THREE.Matrix4();
    fz.forEach((z, i) => { m.makeTranslation(QX + 0.75, -5.0, z); im.setMatrixAt(i, m); });
    im.receiveShadow = true; im.userData.noRoof = true; root.add(im);
    const bg = merge([cyl(0.32, 0.38, 0.75, 0, 0.375, 0, 14), cyl(0.5, 0.5, 0.14, 0, 0.82, 0, 14), box(1.2, 0.08, 1.2, 0, 0.04, 0)]);
    const bz = []; for (let z = LAND_Z0 + 18; z < LAND_Z1 - 5; z += 22) bz.push(z);
    const bm = new THREE.InstancedMesh(bg, iron, bz.length);
    bz.forEach((z, i) => { m.makeTranslation(QX - 1.4, QY, z); bm.setMatrixAt(i, m); });
    bm.castShadow = true; bm.receiveShadow = true; bm.userData.noRoof = true; root.add(bm);
  }
  // 缆绳：从船舷拉到系缆桩（船头缆、横缆、倒缆、船尾缆），自然下垂
  const ropeMat = std({ color: 0xc9bd8a, roughness: 0.9 });
  {
    const bollardAt = (z) => Math.round((z - LAND_Z0 - 18) / 22) * 22 + LAND_Z0 + 18;
    const lines = [[-7.8, 3.0, 88, 118], [-12.5, 2.4, 70, 84], [-14.2, 0.9, 52, 58], [-14.2, 0.9, 32, -6],
      [-14.2, 0.9, -34, 8], [-14.2, 0.9, -58, -64], [-13.4, 2.6, -90, -100], [-12.6, 2.6, -95, -128]];
    const geos = [];
    for (const [sx, sy, sz, bzRaw] of lines) {
      const a = new V3(sx, sy, sz), b = new V3(QX - 1.4, QY + 0.7, bollardAt(bzRaw));
      const len = a.distanceTo(b), sag = 0.035 * len, pts = [];
      for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new V3().lerpVectors(a, b, t).add(new V3(0, -sag * 4 * t * (1 - t), 0))); }
      geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.05, 6, false));
    }
    addMesh(merge(geos), ropeMat, { cast: true });
  }
  // 舷梯：从船中后部的舷边斜着搭到码头上
  {
    const steel = std({ color: 0x9aa0a4, roughness: 0.5, metalness: 0.7 });
    const top = new V3(-14.9, 0.2, -66), bot = new V3(-19.6, QY + 0.05, -79);
    const dir = new V3().subVectors(bot, top), side = new V3(-dir.z, 0, dir.x).normalize().multiplyScalar(0.48);
    const g = [seg(top, bot, 0.9, 0.12)];
    for (const s of [1, -1]) {
      const o = side.clone().multiplyScalar(s);
      g.push(seg(top.clone().add(o).add(new V3(0, 1, 0)), bot.clone().add(o).add(new V3(0, 1, 0)), 0.05));
      for (let i = 0; i <= 6; i++) { const p = new V3().lerpVectors(top, bot, i / 6).add(o); g.push(seg(p, p.clone().add(new V3(0, 1, 0)), 0.04)); }
    }
    addMesh(merge(g), steel, { cast: true });
  }
  // 地面标线：吊机轨道、车道黄线、白色虚线
  {
    const railMat = std({ color: 0x3a3632, roughness: 0.4, metalness: 0.8 });
    const g = []; for (const x of [-19.5, -49.5]) for (const o of [-0.4, 0.4]) g.push(box(0.12, 0.08, LAND_Z1 - LAND_Z0, x + o, QY + 0.04, (LAND_Z0 + LAND_Z1) / 2));
    addMesh(merge(g), railMat);
    const yellow = std({ color: 0xc9a227, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    const yl = []; for (const x of [-21.5, -47.5, -56]) yl.push(groundPlane(x - 0.12, x + 0.12, LAND_Z0, LAND_Z1, QY + 0.012, 10));
    for (const x of [-27, -33, -39]) for (let z = LAND_Z0; z < LAND_Z1; z += 9) yl.push(groundPlane(x - 0.08, x + 0.08, z, z + 4.5, QY + 0.012, 10));
    addMesh(merge(yl), yellow);
  }
  // 码头高杆灯
  {
    const pole = std({ color: 0x8c9196, roughness: 0.5, metalness: 0.6 });
    const g = [];
    for (const x of [-60, -145, -228]) for (let z = LAND_Z0 + 40; z < LAND_Z1; z += 95) {
      g.push(cyl(0.25, 0.45, 32, x, QY + 16, z, 8), box(3.2, 0.5, 1.6, x, QY + 32.2, z));
      for (const o of [-1.1, 0, 1.1]) addLight(x + o, QY + 31.8, z, sodium, 7);
    }
    addMesh(merge(g), pole);
  }

  // =================================================================
  // 中景：岸桥（集装箱起重机），吊臂收起
  // =================================================================
  function makeCrane() {
    const body = [], white = [], dark = [];
    const L1 = -19.5, L2 = -49.5, W = 8.5, TOP = QY + 38, GZ = 4;
    for (const x of [L1, L2]) for (const s of [-1, 1]) {
      body.push(seg(new V3(x, QY + 1.6, s * W), new V3(x, TOP, s * W), 1.6));
      dark.push(box(2.2, 1.6, 4.6, x, QY + 0.8, s * W));                               // 行走台车
    }
    for (const s of [-1, 1]) {
      body.push(seg(new V3(L1, QY + 13, s * W), new V3(L2, QY + 13, s * W), 1.3));       // 下横梁
      body.push(seg(new V3(L1, TOP, s * W), new V3(L2, TOP, s * W), 1.7));               // 上横梁
      body.push(seg(new V3(L1, QY + 13, s * W), new V3(L2 + 6, TOP - 1, s * W), 0.8));    // 斜撑
    }
    for (const x of [L1, L2]) body.push(seg(new V3(x, TOP, -W), new V3(x, TOP, W), 1.7));
    // 主梁（往陆地一侧伸出的后伸臂）
    for (const s of [-1, 1]) {
      white.push(seg(new V3(L1, TOP + 2, s * GZ), new V3(-90, TOP + 2, s * GZ), 2.0, 2.6));
      for (const x of [L1, L2]) white.push(seg(new V3(x, TOP + 0.8, s * W), new V3(x, TOP + 0.8, s * GZ), 1.2));
    }
    for (let x = L1; x >= -88; x -= 10) white.push(seg(new V3(x, TOP + 2, -GZ), new V3(x, TOP + 2, GZ), 0.6));
    // 机房
    white.push(box(16, 7, 10, -66, TOP + 6.8, 0));
    dark.push(box(16.1, 1.2, 10.1, -66, TOP + 7.5, 0));
    // A 字架
    const apex = new V3(-33, TOP + 40, 0);
    for (const s of [-1, 1]) {
      body.push(seg(new V3(-24, TOP + 3, s * GZ), apex.clone().add(new V3(0, 0, s * 1.6)), 1.3));
      body.push(seg(new V3(-48, TOP + 3, s * GZ), apex.clone().add(new V3(0, 0, s * 1.6)), 1.1));
    }
    body.push(seg(apex.clone().add(new V3(0, 0, -1.6)), apex.clone().add(new V3(0, 0, 1.6)), 1.2));
    // 吊臂：从海侧铰点往上翘 78°（收起状态）
    const ang = 78 * Math.PI / 180, BL = 60, hinge = new V3(L1, TOP + 2, 0);
    const tip = hinge.clone().add(new V3(Math.cos(ang) * BL, Math.sin(ang) * BL, 0));
    for (const s of [-1, 1]) white.push(seg(hinge.clone().add(new V3(0, 0, s * GZ)), tip.clone().add(new V3(0, 0, s * (GZ - 1))), 1.8, 2.2));
    for (let i = 1; i <= 6; i++) { const p = hinge.clone().lerp(tip, i / 6.5); white.push(seg(p.clone().add(new V3(0, 0, -GZ)), p.clone().add(new V3(0, 0, GZ)), 0.5)); }
    // 拉索
    for (const t of [0.55, 1]) { const p = hinge.clone().lerp(tip, t); for (const s of [-1, 1]) dark.push(seg(apex, p.clone().add(new V3(0, 0, s * (GZ - 1))), 0.14)); }
    for (const s of [-1, 1]) dark.push(seg(apex, new V3(-90, TOP + 3, s * GZ), 0.14));
    // 小车和司机室（停在后伸臂上）
    white.push(box(6, 3, 9, -72, TOP - 0.2, 0)); dark.push(box(3, 2.6, 3, -70, TOP - 3.3, 1.5));
    // 爬梯和平台的暗色细节
    for (const s of [-1, 1]) dark.push(box(2.4, 0.2, 2.4, L2, QY + 13 + 0.75, s * (W + 1.2)));
    return { body: merge(body), white: merge(white), dark: merge(dark), tip, apex };
  }
  const crane = makeCrane();
  const craneRed = std({ color: 0xa83a2a, roughness: 0.6, metalness: 0.35 });
  const craneWhite = std({ color: 0xd9d7cf, roughness: 0.55, metalness: 0.3 });
  const craneDark = std({ color: 0x25282b, roughness: 0.6, metalness: 0.5 });
  for (const cz of [-205, -80, 48, 128, 240]) {
    for (const [g, m] of [[crane.body, craneRed], [crane.white, craneWhite], [crane.dark, craneDark]]) {
      const mesh = addMesh(g, m, { cast: Math.abs(cz) < 100 });
      mesh.position.z = cz;
    }
    addLight(crane.tip.x, crane.tip.y + 1, cz, red, 3.2, 1);        // 吊臂顶的航空障碍灯（一直闪）
    addLight(crane.apex.x, crane.apex.y + 1, cz, red, 2.6, 1);
    for (const x of [-30, -45, -60, -75]) addLight(x, QY + 38.6, cz, white, 4);  // 主梁下的照明灯
  }

  // =================================================================
  // 中景：集装箱堆场（实例化，一次画完几千个箱子）
  // =================================================================
  {
    const ribTex = canvasTex(512, 128, (g, w, h) => {
      g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 10) { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, 0, 4, h); g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(x + 5, 0, 2, h); }
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 7, w, 7); g.fillRect(0, 0, 6, h); g.fillRect(w - 6, 0, 6, h);
      blot(g, w, h, 20, 'rgba(90,50,20,.25)', 5, 25); speck(g, w, h, 2000, 0.2, ['#000', '#fff'], 2);
    }, true, maxAniso);
    const boxMat = std({ map: ribTex, roughness: 0.75, metalness: 0.35 });
    const palette = [0x948d82, 0x75848c, 0x8c6b5c, 0x7b8471, 0xa9a69d, 0xc4c1b8]; // 和船上的集装箱同一套低饱和配色
    const slots = [];
    const blocks = [[-74, 10], [-110, 10], [-146, 10], [-182, 8]];
    for (const [bx, rows] of blocks) {
      for (let zb = LAND_Z0 + 30; zb < LAND_Z1 - 30; zb += 8 * 12.8 + 18) {     // 每 8 个箱位一段，中间留路
        for (let k = 0; k < 8; k++) {
          const z = zb + k * 12.8;
          if (z > LAND_Z1 - 25) break;
          for (let r = 0; r < rows; r++) {
            const x = bx - r * 2.75;
            const n = clamp(Math.round(2.6 + 2.2 * fbm(x * 0.02, z * 0.015, 3) * 2 + rr(-1, 1)), 0, 5);
            for (let t = 0; t < n; t++) slots.push([x, QY + 1.3 + t * 2.6, z]);
          }
        }
      }
    }
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(2.44, 2.6, 12.2), boxMat, slots.length);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    slots.forEach(([x, y, z], i) => {
      m.makeTranslation(x, y, z); im.setMatrixAt(i, m);
      c.set(palette[(rnd() * palette.length) | 0]).multiplyScalar(rr(0.88, 1.05)); im.setColorAt(i, c);
    });
    im.receiveShadow = true; im.userData.noRoof = true; root.add(im);
    // 场桥（轮胎式龙门吊）
    const rtgMat = std({ color: 0xd2a32a, roughness: 0.6, metalness: 0.4 });
    const g = [];
    for (const [bx, rows] of blocks.slice(0, 3)) {
      for (const z of [rr(-250, -120), rr(-60, 60), rr(120, 260)]) {
        const x0 = bx + 2.5, x1 = bx - rows * 2.75 - 0.5, H = 19;
        for (const xx of [x0, x1]) for (const s of [-1, 1]) g.push(seg(new V3(xx, QY + 1, z + s * 3.5), new V3(xx, QY + H, z + s * 3.5), 0.7));
        for (const s of [-1, 1]) g.push(seg(new V3(x0, QY + H, z + s * 3.5), new V3(x1, QY + H, z + s * 3.5), 1.2));
        g.push(box(4, 2.2, 6, (x0 + x1) / 2, QY + H - 1.5, z));
        addLight((x0 + x1) / 2, QY + H - 3, z, white, 3);
      }
    }
    addMesh(merge(g), rtgMat);
  }

  // =================================================================
  // 中景：仓库、办公楼、港口控制塔
  // =================================================================
  {
    const shedTex = canvasTex(512, 256, (g, w, h) => {
      g.fillStyle = '#9fa9ad'; g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(x, 0, 3, h); }
      for (const dx of [60, 200, 340]) { g.fillStyle = '#5c6366'; g.fillRect(dx, h * 0.35, 90, h * 0.65); for (let y = h * 0.35; y < h; y += 6) { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(dx, y, 90, 2); } }
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, h - 10, w, 10);
      blot(g, w, h, 25, 'rgba(80,60,40,.18)', 10, 40); speck(g, w, h, 3000, 0.2, ['#000', '#fff'], 2);
    }, true, maxAniso);
    const shedMat = std({ map: shedTex, roughness: 0.6, metalness: 0.4 });
    const roofMat = std({ color: 0x474d52, roughness: 0.7, metalness: 0.3 });
    const walls = [], roofs = [];
    for (const [x, z, len] of [[-228, -300, 110], [-228, -165, 120], [-232, 70, 120], [-228, 215, 110], [-205, -40, 60]]) {
      const w = 38, h = 13;
      const g = new THREE.BoxGeometry(w, h, len); g.translate(x, QY + h / 2, z);
      const uv = g.attributes.uv, p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const nx = Math.abs(g.attributes.normal.getX(i)); uv.setX(i, uv.getX(i) * (nx > 0.5 ? len : w) / 34); }
      walls.push(g);
      const r = new THREE.CylinderGeometry(w * 0.72, w * 0.72, len, 3, 1, false); // 三角柱当双坡屋顶
      r.rotateX(Math.PI / 2); r.rotateZ(Math.PI); r.scale(1, 0.18, 1); r.translate(x, QY + h + w * 0.72 * 0.18 * 0.5 - 0.2, z);
      roofs.push(r);
      for (let k = -len / 2 + 10; k < len / 2; k += 22) addLight(x + w / 2 + 0.6, QY + h - 1.5, z + k, sodium, 3.5);
    }
    addMesh(merge(walls), shedMat); addMesh(merge(roofs), roofMat);
    // 办公楼：一排窗户，黄昏亮灯
    const winTex = canvasTex(256, 512, (g, w, h) => {
      g.fillStyle = '#c9c4ba'; g.fillRect(0, 0, w, h);
      for (let y = 20; y < h; y += 64) for (let x = 12; x < w; x += 40) { g.fillStyle = '#2a3440'; g.fillRect(x, y, 28, 34); }
      speck(g, w, h, 1500, 0.15, ['#000'], 2);
    }, true, maxAniso);
    const winEm = canvasTex(256, 512, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      for (let y = 20; y < h; y += 64) for (let x = 12; x < w; x += 40) if (rnd() < 0.6) { g.fillStyle = rnd() < 0.7 ? '#ffd9a0' : '#d8e4ff'; g.fillRect(x, y, 28, 34); }
    }, true, maxAniso);
    const officeMat = std({ map: winTex, emissiveMap: winEm, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 });
    officeMat.userData.lit = 1.6;
    const og = []; for (const [x, z, h] of [[-200, 140, 24], [-240, -40, 18], [-195, -230, 15]]) { const g = new THREE.BoxGeometry(18, h, 30); g.translate(x, QY + h / 2, z); og.push(g); }
    addMesh(merge(og), officeMat);
    // 控制塔
    const tg = [cyl(2.2, 2.8, 40, -175, QY + 20, 40, 12), cyl(5.5, 4.2, 5, -175, QY + 42.5, 40, 12), cyl(5.8, 5.8, 0.6, -175, QY + 45.3, 40, 12)];
    addMesh(merge(tg), craneWhite);
    const glass = new THREE.MeshStandardMaterial({ color: 0x1c2630, roughness: 0.15, metalness: 0.8, emissive: 0xffc890, emissiveIntensity: 0 });
    glass.userData.lit = 0.6; wetMats.push(glass);
    addMesh(cyl(5.3, 4.4, 3.2, -175, QY + 42.6, 40, 12), glass);
    officeMat.userData.isLit = glass.userData.isLit = true;
    addLight(-175, QY + 47, 40, red, 3, 1);
  }

  // =================================================================
  // 远景：峡湾群山（极坐标网格：从左舷绕到船头船尾两端，右舷留给大海）
  // =================================================================
  const TH0 = 70 * Math.PI / 180, TH1 = 290 * Math.PI / 180, R_OUT = 1265;
  const shoreR = (th) => {
    const back = Math.cos(th - Math.PI);                      // 1 = 正左舷，0 = 船头/船尾方向
    return 800 + (1 - back) * 150 + 60 * fbm(th * 3.1, 0.7, 3);
  };
  const VILLAGES = [[150, 2.2], [214, 1.6], [118, 1.2]];      // [方位角(度), 规模]
  function mtnHeight(r, th) {
    const x = r * Math.cos(th), z = r * Math.sin(th);
    const r0 = shoreR(th), d = r - r0;
    if (d < 0) return WATER - 20 + d * 0.2;
    const rise = 1 - Math.exp(-d / 75);                       // 峡湾的岩壁：离岸很快就陡起来
    const ends = sstep(TH0, TH0 + 0.5, th) * sstep(TH1, TH1 - 0.5, th);
    const peak = 170 + 330 * ridged(x / 520 + 3.7, z / 520 - 1.3, 6);
    let h = WATER - 4 + peak * rise * (0.3 + 0.7 * ends) + 16 * fbm(x / 70, z / 70, 4) * rise;
    // 山脚的小平台：放村子
    for (const [deg, s] of VILLAGES) {
      const k = Math.exp(-((((th * 180 / Math.PI) - deg) / (5 * s)) ** 2)) * (1 - sstep(40, 120, d));
      h = h * (1 - k) + (WATER + 3 + d * 0.06) * k;
    }
    return h;
  }
  let mtnMesh, mtnProfile;
  {
    const NT = 420, NR = 120;
    const pos = new Float32Array((NT + 1) * (NR + 1) * 3), col = new Float32Array((NT + 1) * (NR + 1) * 3), idx = [];
    for (let i = 0; i <= NT; i++) {
      const th = TH0 + (TH1 - TH0) * i / NT, r0 = shoreR(th) - 60;
      for (let j = 0; j <= NR; j++) {
        const t = j / NR, r = r0 + (R_OUT - r0) * (t * t * 0.35 + t * 0.65);   // 靠岸处更密
        const k = (i * (NR + 1) + j) * 3;
        pos[k] = r * Math.cos(th); pos[k + 1] = mtnHeight(r, th); pos[k + 2] = r * Math.sin(th);
      }
    }
    for (let i = 0; i < NT; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + 1, c = a + NR + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    // 按高度和坡度上色：水边深色岩石 → 低处针叶林 → 裸岩 → 雪
    const nrm = g.attributes.normal;
    const cF = new THREE.Color(0x1d2a1c), cT = new THREE.Color(0x4a4d34), cR = new THREE.Color(0x58575a), cR2 = new THREE.Color(0x3c3c3f), cS = new THREE.Color(0xe9eef3), cShore = new THREE.Color(0x2a2724), tmp = new THREE.Color();
    for (let v = 0; v < pos.length / 3; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], ny = nrm.getY(v);
      const n1 = fbm(x / 60, z / 60, 3), n2 = fbm(x / 230 + 9, z / 230, 3);
      tmp.copy(cR).lerp(cR2, clamp(0.5 + n1, 0, 1));
      const forest = (1 - sstep(110 + 50 * n2, 210 + 50 * n2, y)) * sstep(0.28, 0.5, ny + 0.2 * n1) * sstep(WATER + 4, WATER + 14, y);
      tmp.lerp(cF, forest * 0.92);
      const tundra = sstep(130, 190, y) * (1 - sstep(250, 300, y)) * sstep(0.6, 0.85, ny);
      tmp.lerp(cT, tundra * 0.5);
      const snowLine = 290 + 45 * n2 + 25 * n1;
      const snow = sstep(snowLine, snowLine + 40, y) * sstep(0.5, 0.78, ny + 0.15 * n1);
      tmp.lerp(cS, snow);
      tmp.lerp(cShore, 1 - sstep(WATER + 1, WATER + 8, y));
      col[v * 3] = tmp.r; col[v * 3 + 1] = tmp.g; col[v * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    mtnMesh = new THREE.Mesh(g, null);
    // 从原点看过去、每个方位上山顶的仰角（海面倒影用）
    const BINS = 512, prof = new Float32Array(BINS);
    for (let v = 0; v < pos.length / 3; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const a = Math.atan2(z, x), b = Math.floor((a / (2 * Math.PI) + 0.5) * BINS) % BINS;
      const te = (y - WATER) / Math.hypot(x, z);
      if (te > prof[b]) prof[b] = te;
    }
    const data = new Uint8Array(BINS * 4);
    for (let b = 0; b < BINS; b++) { const s = Math.max(prof[b], prof[(b + 1) % BINS], prof[(b + BINS - 1) % BINS]); data[b * 4] = clamp(Math.round(s / 1.5 * 255), 0, 255); data[b * 4 + 3] = 255; }
    mtnProfile = new THREE.DataTexture(data, BINS, 1, THREE.RGBAFormat); mtnProfile.wrapS = THREE.RepeatWrapping; mtnProfile.magFilter = THREE.LinearFilter; mtnProfile.needsUpdate = true;
  }
  // 远景的空气透视：越远越偏向天边的雾色，迎着太阳的方向带一点暖色散射
  const farUniforms = {
    uSun: { value: sunDir }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uSunI: { value: 3 },
    uAmb: { value: new THREE.Color(0.3, 0.32, 0.36) }, uHaze: { value: new THREE.Color(0.75, 0.8, 0.86) }, uK: { value: 0.0006 },
    uInsc: { value: new THREE.Color(1, 0.8, 0.6) }, uWet: { value: 0 }, uLitK: { value: 0.4 }, uMist: { value: 0 },
    uRock: { value: msTex('ms_rock_diff') }, uRockN: { value: msTex('ms_rock_nor') },
  };
  const FAR_HAZE = `
    uniform vec3 uHaze; uniform float uK; uniform vec3 uInsc; uniform vec3 uSun; uniform float uMist;
    vec3 farHaze(vec3 col, vec3 wp){
      vec3 v = wp - cameraPosition; float d = length(v);
      float f = 1.0 - exp(-d * uK * mix(1.0, 0.72, smoothstep(0.0, 450.0, wp.y)));   // 高处空气稀，山顶比山脚清楚一点（浓雾里照样全吞掉）
      f = max(f, uMist * exp(-max(wp.y + 6.5, 0.0) / 70.0) * smoothstep(300.0, 700.0, d));   // 贴着水面的一层薄雾，山脚不会生硬地从海里冒出来
      float s = pow(max(dot(v / d, normalize(uSun)), 0.0), 6.0);
      return mix(col, uHaze + uInsc * s * 0.35, clamp(f, 0.0, 1.0));
    }`;
  const mtnMat = new THREE.ShaderMaterial({
    uniforms: farUniforms, fog: false, vertexColors: true,
    vertexShader: `
      varying vec3 vW; varying vec3 vN; varying vec3 vC;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vC = color; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform vec3 uSunCol; uniform float uSunI; uniform vec3 uAmb; uniform float uWet; uniform float uLitK;
      uniform sampler2D uRock; uniform sampler2D uRockN;
      varying vec3 vW; varying vec3 vN; varying vec3 vC;
      ${FAR_HAZE}
      float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        vec3 N = normalize(vN);
        // Megascans「Icelandic Rock Cliff」：三向投影，120 米和 35 米两种尺度（山在 800 米开外），明暗 + 法线；森林和积雪少加
        vec3 rW = abs(N); rW /= rW.x + rW.y + rW.z;
        vec3 rkA = texture2D(uRock, vW.zy / 120.0).rgb * rW.x + texture2D(uRock, vW.xz / 120.0).rgb * rW.y + texture2D(uRock, vW.xy / 120.0).rgb * rW.z;
        vec3 rkB = texture2D(uRock, vW.zy / 35.0 + 0.3).rgb * rW.x + texture2D(uRock, vW.xz / 35.0 + 0.3).rgb * rW.y + texture2D(uRock, vW.xy / 35.0 + 0.3).rgb * rW.z;
        float rockL = clamp(dot(rkA * 0.6 + rkB * 0.4, vec3(0.299, 0.587, 0.114)) / 0.335, 0.0, 2.0);
        vec3 tnx = texture2D(uRockN, vW.zy / 120.0).xyz * 2.0 - 1.0, tny = texture2D(uRockN, vW.xz / 120.0).xyz * 2.0 - 1.0, tnz = texture2D(uRockN, vW.xy / 120.0).xyz * 2.0 - 1.0;
        float rockK = (1.0 - smoothstep(0.0, 0.04, vC.g - vC.r) * 0.6) * (1.0 - smoothstep(0.75, 0.9, vC.b));
        N = normalize(N + (rW.x * vec3(0.0, tnx.y, tnx.x) + rW.y * vec3(tny.x, 0.0, tny.y) + rW.z * vec3(tnz.x, tnz.y, 0.0)) * 0.8 * rockK);
        // 岩石的细碎明暗、雪沟（越近越明显）
        float n = vn(vW * 0.08) * 0.6 + vn(vW * 0.31) * 0.4;
        vec3 alb = vC * (0.78 + 0.44 * n);
        float snowy = smoothstep(0.75, 0.9, vC.b);
        alb = mix(alb, vC * (0.9 + 0.1 * n) * vec3(0.92, 0.95, 1.0), snowy * step(0.55, n));
        alb *= mix(1.0, rockL, 0.8 * rockK);
        alb *= 1.0 - uWet * 0.3;
        float dl = max(dot(N, normalize(uSun)), 0.0);
        float wrap = max(dot(N, normalize(uSun)) * 0.5 + 0.5, 0.0);
        vec3 lit = uSunCol * uSunI * (dl * 0.85 + wrap * 0.05) + uAmb * (0.6 + 0.4 * N.y);
        vec3 col = alb * lit * uLitK;
        gl_FragColor = vec4(farHaze(col, vW), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mtnMesh.material = mtnMat; mtnMesh.userData.noRoof = true; mtnMesh.frustumCulled = false;
  root.add(mtnMesh);

  // 山脚的挪威小木屋（红、白、赭黄），黄昏窗户亮灯
  {
    const house = merge([box(1, 1, 1, 0, 0.5, 0), (() => { const r = new THREE.CylinderGeometry(0.72, 0.72, 1.04, 3); r.rotateX(Math.PI / 2); r.rotateZ(Math.PI); r.scale(1, 0.62, 1); r.translate(0, 1.0 + 0.72 * 0.62 * 0.5 - 0.06, 0); return r; })()]);
    const houseMat = new THREE.ShaderMaterial({
      uniforms: farUniforms, fog: false, vertexColors: false,
      vertexShader: `
        varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vRoof;
        void main(){ vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vC = instanceColor; vRoof = step(0.3, normal.y); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform vec3 uSunCol; uniform float uSunI; uniform vec3 uAmb;
        varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vRoof;
        ${FAR_HAZE}
        void main(){
          vec3 N = normalize(vN);
          vec3 alb = mix(vC, vec3(0.08, 0.08, 0.09), vRoof);
          vec3 col = alb * (uSunCol * uSunI * max(dot(N, normalize(uSun)), 0.0) * 0.85 + uAmb * (0.6 + 0.4 * N.y)) * 0.32;
          gl_FragColor = vec4(farHaze(col, vW), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const spots = [];
    const cols = [0x7e2418, 0x8d2b1d, 0xe6e1d6, 0xd9d3c4, 0xc08e34, 0x9a3a26];
    for (const [deg, s] of VILLAGES) {
      const n = Math.round(26 * s);
      for (let i = 0; i < n; i++) {
        const th = (deg + rr(-4.5, 4.5) * s) * Math.PI / 180, r = shoreR(th) + rr(8, 60);
        const y = mtnHeight(r, th);
        if (y < WATER + 1 || y > WATER + 22) continue;
        spots.push([r * Math.cos(th), y, r * Math.sin(th), rr(7, 13), rr(5, 7), rr(9, 18), cols[(rnd() * cols.length) | 0], th]);
      }
    }
    const im = new THREE.InstancedMesh(house, houseMat, spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    spots.forEach(([x, y, z, w, h, d, cc, th], i) => {
      q.setFromAxisAngle(_up, -th + rr(-0.3, 0.3));
      m.compose(new V3(x, y - 0.5, z), q, new V3(w, h, d)); im.setMatrixAt(i, m);
      im.setColorAt(i, c.set(cc));
      if (rnd() < 0.75) addLight(x, y + h * 0.45, z, warm, 2.4);
    });
    im.userData.noRoof = true; im.frustumCulled = false; root.add(im);
  }

  // ---------- 灯光点精灵 ----------
  const lightUniforms = { uOn: { value: 0 }, uTime: { value: 0 }, uScale: { value: 600 }, uK: farUniforms.uK, uHaze: farUniforms.uHaze };
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lightPts.pos, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(lightPts.col, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(lightPts.size, 1));
    g.setAttribute('aBlink', new THREE.Float32BufferAttribute(lightPts.blink, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: lightUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: `
        uniform float uOn; uniform float uTime; uniform float uScale; uniform float uK;
        attribute vec3 aCol; attribute float aSize; attribute float aBlink; varying vec3 vC; varying float vA;
        void main(){
          vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
          float d = -mv.z;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(d, 1.0), 2.0, 40.0);
          float blink = aBlink > 0.5 ? step(0.55, fract(uTime * 0.75 + position.z * 0.013)) : 1.0;
          float on = aBlink > 0.5 ? max(uOn, 0.55) : uOn;           // 航空障碍灯白天也亮（淡一点）
          vA = on * blink * exp(-d * uK * 0.8) * clamp(aSize * uScale / max(d, 1.0) / 2.0, 0.35, 1.0);
          vC = aCol;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA;
        void main(){ float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, r); a = a * a + smoothstep(0.18, 0.0, r);
          gl_FragColor = vec4(vC * a * vA * 1.4, 1.0); }`,
    });
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 6; pts.userData.noRoof = true;
    root.add(pts);
  }

  // =================================================================
  // 天气：远景的雾、光照、灯
  // =================================================================
  const FAR = { clear: { k: 0.00015, mist: 0.45, insc: 0xffe6c0, tint: 0x7d95b3, tk: 0.6 }, dusk: { k: 0.00045, mist: 0.5, insc: 0xff8a4a, tint: 0x8f86a8, tk: 0.55 }, fog: { k: 0.011, mist: 0, insc: 0xffffff }, rain: { k: 0.0036, mist: 0.3, insc: 0xc8d0da } };
  const litMats = wetMats.filter((m) => m.userData.lit);
  function applyWeather(W, lampsOn) {
    const f = FAR[W.id] || FAR.clear;
    farUniforms.uSunCol.value.set(W.sunCol); farUniforms.uSunI.value = W.sunI;
    farUniforms.uAmb.value.set(W.hemiSky).multiplyScalar(W.hemiI * 1.15).lerp(new THREE.Color(W.fog), 0.3);
    farUniforms.uHaze.value.set(W.fog);
    if (f.tint) farUniforms.uHaze.value.lerp(new THREE.Color(f.tint), f.tk); // 远山偏冷的蓝（黄昏是蓝紫），迎光面才显得暖
    farUniforms.uK.value = f.k; farUniforms.uMist.value = f.mist; farUniforms.uInsc.value.set(f.insc);
    farUniforms.uWet.value = W.wet ? 1 : 0;
    lightUniforms.uOn.value = lampsOn;
    for (const m of litMats) m.emissiveIntensity = lampsOn * m.userData.lit;
    // 海面倒影里的山：暗色岩石 + 雾色（按 1 公里处的雾浓度混）
    const hz = 1 - Math.exp(-900 * f.k);
    mtnRefl.copy(new THREE.Color(0x30322f).multiplyScalar(0.25 + 0.2 * W.sunI)).lerp(farUniforms.uHaze.value, hz);
    mtnReflTop.copy(new THREE.Color(0xc8ccd2).multiply(new THREE.Color(W.sunCol)).multiplyScalar(0.25 + 0.12 * W.sunI)).lerp(farUniforms.uHaze.value, hz);
  }
  const mtnRefl = new THREE.Color(), mtnReflTop = new THREE.Color();
  function update(elapsed, camera, renderer) {
    lightUniforms.uTime.value = elapsed;
    lightUniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)) * 0.12;
  }
  // 低画质：港区物体不再投影子（影子贴图要把吊机再画一遍，最费）
  const casters = []; root.traverse((o) => { if (o.castShadow) casters.push(o); });
  function setQuality(q) { for (const o of casters) o.castShadow = q !== 'lo'; }
  return { root, wetMats, applyWeather, update, setQuality, mtnProfile, mtnRefl, mtnReflTop, QX, QY };
}
