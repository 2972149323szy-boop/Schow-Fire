// 《天际线》远景层：自己一套场景 + 相机（near 5 / far 8000），每帧跟主相机同步后先画进一张图，
// game.js 把这张图当主场景的背景（scene.background）——这样低画质直接画、高画质 N8AO 读到的深度在背景处是 1，
// 环境光遮蔽不作用于远景，色调映射 / 调色 / 泛光和主场景走同一条后期链。
// 这里只管：天空球（任务 4 的渐变）+ 全景带（任务 7，Blender 渲的 2 公里外城市，叠在渐变上）、FAR_R 以内的 3D 地标（近 / 远两级 LOD，夜景窗户灯光）、远景自己的光和雾。
import * as THREE from 'three';
import { LANDMARKS, STREET_Y, CITY, FAR_R, genDistrict } from './farview_data.js';

const SKY_R = 6000;                                  // 天空球半径：比最远的 3D 东西（≈2 km）远得多，相机 far 8000 ≥ 1.2 × 半径
const NEAR_D = { lo: 0, mid: 450, hi: 600 };          // 离相机多少米以内用近 LOD（lo 一律远 LOD）；开镜时按视场放大（审查 I1）。1.5.0 地标拉到 350–1000 米后 hi 从 1600 降到 600：16 栋全用近级要多 0.5 ms，600 米外远级肉眼差不多、开镜照样换近级。1.5.16 mid 1000→450：原来 mid 比 hi 还多画近级，中画质三角形反而比高画质多（98 万 vs 83 万）
const LOD_REF_FOV = 70;                              // 视场 ≥ 70° 时用 NEAR_D 原值；更窄时近级距离 × tan(35°) / tan(fov / 2)
const FAR_CLIP = FAR_R + 30;                         // 3D 地面 / 水 / 路画到这里为止，再往外是全景图（多 30 米压住全景最下沿，不露缝）
const PANO_LAT = [-12, 12];                          // 全景图的纬度范围（度），和 工具/远景/build_city.py、bluehour_pano.json 一致
const PANO_GAIN = 1.0;                               // 全景图的亮度倍数 = day_pano.json 的 gain（白天不用压档；蓝调版是 2.8571）

// 3D 地面类材质在 FAR_CLIP 外丢掉（几何体是世界坐标，transformed.xz 就是水平位置）
function clipFar(mat) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    prev.call(mat, s, r);
    s.vertexShader = 'varying vec2 vFarXZ;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFarXZ = transformed.xz;');
    s.fragmentShader = 'varying vec2 vFarXZ;\n' + s.fragmentShader.replace('void main() {', 'void main() {\n  if (length(vFarXZ) > ' + FAR_CLIP.toFixed(1) + ') discard;');
  };
  mat.customProgramCacheKey = () => key() + '-farclip';
  return mat;
}

// 色温（开尔文）→ 线性 RGB（Tanner Helland 近似，够画窗户灯色）
function kelvinRGB(k) {
  const t = k / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  const c = (v) => Math.min(255, Math.max(0, v)) / 255;
  return new THREE.Color().setRGB(c(r), c(g), c(b), THREE.SRGBColorSpace);
}

// 幕墙：竖直面上按世界坐标切窗格（宽 3 米、层高 4.2 米），每格随机亮 / 不亮（比例 uLit），色温因楼而异；
// 远到一格不够两个像素时，渐变成这面墙的平均亮度，避免摩尔纹闪烁
function windowMaterial(src, { lit, kelvin, seed, glass, instanced }) {
  const m = new THREE.MeshStandardMaterial({
    color: src.color.clone().multiplyScalar(glass ? 0.55 : 0.7), roughness: glass ? 0.18 : 0.42, metalness: glass ? 0.85 : 0.55,
    envMapIntensity: 0.9, side: THREE.DoubleSide,
  });
  const u = { uLit: { value: lit }, uWinCol: { value: kelvinRGB(kelvin) }, uSeed: { value: seed }, uWinI: { value: 2.2 }, uDay: { value: 0 }, uDayWin: { value: glass ? 0.35 : 1 } };
  m.userData.win = u;
  if (instanced) m.defines = { WIN_INST: '' };   // 街区：亮灯比例 / 随机种子按实例（aLit）给
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n#ifdef WIN_INST\nattribute vec2 aLit; varying vec2 vLit;\n#endif\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      `#include <worldpos_vertex>
  #ifdef WIN_INST
    vLit = aLit; vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
  #else
    vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);
  #endif`);
    sh.fragmentShader = 'uniform float uLit; uniform vec3 uWinCol; uniform float uSeed; uniform float uWinI; uniform float uDay; uniform float uDayWin; varying vec3 vWP; varying vec3 vWN;\n#ifdef WIN_INST\nvarying vec2 vLit;\n#endif\n' +
      sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float lit = uLit, seed = uSeed;
    #ifdef WIN_INST
      lit = vLit.x; seed = vLit.y;
    #endif
    vec3 n = normalize(vWN);
    float vert = smoothstep(0.2, 0.5, 1.0 - abs(n.y));                   // 墙面开窗；减面后很多面是斜的（法线偏 60° 以内照样开），只有楼顶 / 底面不开
    vec2 cell = vec2((abs(n.x) > abs(n.z) ? vWP.z : vWP.x) / 3.0, vWP.y / 4.2);
    vec2 id = floor(cell), f = fract(cell);
    float h = fract(sin(dot(id + seed, vec2(12.9898, 78.233))) * 43758.5453);
    float row = fract(sin(id.y * 7.13 + seed * 3.1) * 9137.53);             // 整层偏亮 / 偏暗，像有的楼层下班了
    float on = step(h, lit * mix(0.8, 1.2, row));
    float win = step(0.12, f.x) * step(f.x, 0.88) * step(0.22, f.y) * step(f.y, 0.82);
    vec3 pat = uWinCol * mix(0.6, 1.3, fract(h * 91.7)) * win * on;
    vec3 avg = uWinCol * 0.42 * lit;                                          // 窗格面积 ≈ 0.42
    float aa = clamp(1.5 - max(fwidth(cell.x), fwidth(cell.y)) * 5.0, 0.0, 1.0);   // 一格 ≤ 3.3 像素开始淡、≤ 2 像素全换成平均亮度
    totalEmissiveRadiance += mix(avg, pat, aa) * vert * uWinI;
    // 白天（uDay = 1）：窗灯关掉，窗格换成深色、光滑、偏金属的玻璃，反射天空环境图；窗框 / 楼板线留原色。远了同样换成平均值
    float wm = mix(0.42, win, aa) * vert * uDay * uDayWin;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.07, 0.1), wm);
    roughnessFactor = mix(roughnessFactor, 0.05, wm);
    metalnessFactor = mix(metalnessFactor, 0.92, wm);
  }`);
  };
  m.customProgramCacheKey = () => (instanced ? 'farwin-i' : 'farwin');
  return m;
}

// 白天 / 夜里切换一个窗户材质：白天窗灯强度 0、窗格变玻璃；夜里恢复建材质时的窗灯强度
function winWeather(m, day) {
  const u = m.userData.win; if (!u) return;
  if (u.base == null) u.base = u.uWinI.value;
  u.uWinI.value = day ? 0 : u.base; u.uDay.value = day ? 1 : 0;
  if (u.env0 == null) u.env0 = m.envMapIntensity;
  m.envMapIntensity = day ? u.env0 * 1.9 : u.env0;   // 白天玻璃多反射一点天空（后期 ACES 会压暗反射）
}
// 地标金属件：白天少一点金属感、多一点漫反射（不然在晴天里发黑）
function metalWeather(m, day) {
  if (m.userData.m0 == null) m.userData.m0 = [m.metalness, m.roughness, m.envMapIntensity];
  const [mt, rg, ev] = m.userData.m0;
  m.metalness = day ? 0.25 : mt; m.roughness = day ? 0.6 : rg; m.envMapIntensity = day ? 1.3 : ev;
}

// ---------- 脚下街区：地面、海、江、路（路灯）、楼块（实例化 + 窗户灯）、车灯（实例化，着色器里沿路跑）----------
function ribbon(points, width, y) {   // 折线 → 等宽带子（江）
  const pos = [], idx = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    pos.push(p[0] - dz * width / 2, y, p[1] + dx * width / 2, p[0] + dz * width / 2, y, p[1] - dx * width / 2);
    if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function buildDistrict(owned) {
  const group = new THREE.Group(); group.name = 'district';
  const D = genDistrict(), Y = STREET_Y;
  const dayU = { uNight: { value: 1 }, uDay: { value: 0 } };   // 路：夜里钠灯，白天车道线
  const add = (geo, mat, name) => { owned.geo.add(geo); owned.mat.add(mat); const m = new THREE.Mesh(geo, mat); m.name = name; m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m); return m; };
  // 地面（FAR_CLIP 圆，外面交给全景图）、海、江：海和江偏蓝、光滑，反射天空环境图；海 / 江 / 路在 FAR_CLIP 外丢掉
  const ground = new THREE.CircleGeometry(FAR_CLIP, 96).rotateX(-Math.PI / 2).translate(0, Y - 0.5, 0);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x5a5c64, roughness: 0.95, metalness: 0, emissive: 0x806040, emissiveIntensity: 0.5 });
  add(ground, groundMat, 'ground');   // 街面：路灯 / 橱窗溢出来的一层暖光
  const sh = new THREE.Shape(CITY.sea.map(([x, z]) => new THREE.Vector2(x, -z)));
  const water = new THREE.MeshStandardMaterial({ color: 0x1a3040, roughness: 0.08, metalness: 0, envMapIntensity: 1.5, emissive: 0x1e3a55, emissiveIntensity: 1, side: THREE.DoubleSide }); clipFar(water);   // 水是电介质：正上方看反射很弱，靠一层深蓝（倒映的暮色 + 两岸灯）
  add(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2).translate(0, Y + 0.2, 0), water, 'sea');
  add(ribbon(CITY.river.points, CITY.river.width, Y + 0.2), water, 'river');
  // 路：一整块合并的网格；aRd = (横向 0–1, 沿路米数)，着色器在两边每 30 米点一盏钠灯
  {
    const pos = [], rd = [], idx = [];
    for (const r of D.roads) {
      const ax = r.a[0], az = r.a[1], bx = r.b[0], bz = r.b[1], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, px = -uz * r.w / 2, pz = ux * r.w / 2, k = pos.length / 3;
      pos.push(ax + px, Y + 0.4, az + pz, ax - px, Y + 0.4, az - pz, bx + px, Y + 0.4, bz + pz, bx - px, Y + 0.4, bz - pz);
      rd.push(0, 0, 1, 0, 0, L, 1, L);
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aRd', new THREE.Float32BufferAttribute(rd, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: 0x2c2d31, roughness: 0.85, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.uNight = dayU.uNight; s.uniforms.uDay = dayU.uDay;
      s.vertexShader = 'attribute vec2 aRd; varying vec2 vRd;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRd = aRd;');
      s.fragmentShader = 'uniform float uNight; uniform float uDay; varying vec2 vRd;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    // 白天：中线虚线 + 两边白实线（太远了换成平均值，不闪）
    float aaD = clamp(1.5 - fwidth(vRd.y / 12.0) * 5.0, 0.0, 1.0);
    float mid = step(abs(vRd.x - 0.5), 0.015) * mix(0.5, step(fract(vRd.y / 12.0), 0.5), aaD);
    float side = step(abs(abs(vRd.x - 0.5) - 0.44), 0.012);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.74, 0.7), max(mid, side) * uDay * aaD);
    float edge = max(smoothstep(0.14, 0.0, vRd.x), smoothstep(0.86, 1.0, vRd.x));
    float lamp = smoothstep(0.2, 0.0, abs(fract(vRd.y / 30.0) - 0.5) * 2.0 - 0.8);
    float aa = clamp(1.5 - fwidth(vRd.y / 30.0) * 5.0, 0.0, 1.0);
    vec3 sodium = vec3(1.0, 0.55, 0.22);
    totalEmissiveRadiance += sodium * (0.08 + mix(0.12, edge * lamp * 2.5, aa)) * uNight;   // 路面本身被路灯照出一层暖光；远了换成平均值；白天关
  }`);
    };
    m.customProgramCacheKey = () => 'farroad';
    clipFar(m);
    add(g, m, 'roads');
  }
  // 楼块：一个实例化网格，盒子底在 0；aLit = (亮灯比例, 随机种子)
  {
    const N = D.blocks.length, geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const mat = windowMaterial({ color: new THREE.Color(0xd8d8d8) }, { lit: 0.5, kelvin: 3900, seed: 0, instanced: true });   // 底色 × 每栋的 instanceColor
    mat.userData.win.uWinI.value = 1.8;
    const im = new THREE.InstancedMesh(geo, mat, N); im.name = 'blocks';
    const lit = new Float32Array(N * 2), M = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
    // 楼的颜色：浅灰混凝土 / 米色石材 / 蓝灰玻璃幕墙 / 白色 / 深灰，按楼号确定（夜里整体压暗成原来的 0x4a5262 那种深色）
    const PAL = [[0.62, 0.62, 0.6], [0.7, 0.64, 0.55], [0.42, 0.5, 0.6], [0.8, 0.8, 0.78], [0.36, 0.38, 0.42], [0.55, 0.58, 0.6]];
    const col = new THREE.Color(), dayCol = new Float32Array(N * 3);
    D.blocks.forEach((b, i) => {
      M.compose(P.set(b.x, Y, b.z), q, S.set(b.w, b.h, b.d)); im.setMatrixAt(i, M); lit[i * 2] = b.lit; lit[i * 2 + 1] = (i * 7.77) % 997;
      const c = PAL[(i * 2654435761 >>> 0) % PAL.length], v = 0.9 + ((i * 40503) % 97) / 97 * 0.2;
      dayCol.set([c[0] * v, c[1] * v, c[2] * v], i * 3); im.setColorAt(i, col.setRGB(c[0] * v, c[1] * v, c[2] * v));
    });
    im.userData.dayCol = dayCol; im.instanceColor.needsUpdate = true; group.userData.blockMesh = im;
    geo.setAttribute('aLit', new THREE.InstancedBufferAttribute(lit, 2));
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
    owned.geo.add(geo); owned.mat.add(mat); group.add(im);
  }
  // 车灯：主干道 / 次干道每条车道一串，一个方向白（车头）、一个方向红（车尾）；位置在着色器里按时间沿路滑动
  const carU = { uTime: { value: 0 } };
  {
    const A = [], B = [], P = [], C = [];
    let seed = 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const r of D.roads) {
      if (r.w < 18) continue;   // 支路不跑车
      const ax = r.a[0], az = r.a[1], bx = r.b[0], bz = r.b[1], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let k = 0; k < r.lanes; k++) {
        const fwd = k < r.lanes / 2, off = (k - (r.lanes - 1) / 2) * 3.4, ox = -uz * off, oz = ux * off;
        const gap = r.lanes >= 6 ? 26 + rnd() * 30 : 50 + rnd() * 60, n = Math.max(1, Math.floor(L / gap)), sp = (9 + rnd() * 7) / L;
        for (let j = 0; j < n; j++) {
          const s = [ax + ox, Y + 1.0, az + oz], e = [bx + ox, Y + 1.0, bz + oz];
          A.push(...(fwd ? s : e)); B.push(...(fwd ? e : s)); P.push((j + rnd() * 0.6) / n, sp);
          if (fwd) C.push(3.2, 3.0, 2.6); else C.push(3.0, 0.25, 0.15);
        }
      }
    }
    const N = P.length / 2, geo = new THREE.BoxGeometry(4.6, 1.5, 2.0).translate(0, 0.25, 0);   // 车身：长轴 x，沿路方向转（着色器里）
    geo.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 3));
    geo.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 3));
    geo.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(P), 2));
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = carU.uTime;
      s.vertexShader = 'attribute vec3 aA; attribute vec3 aB; attribute vec2 aP; uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  { vec2 dir = normalize(aB.xz - aA.xz + 1e-4); transformed.xz = vec2(transformed.x * dir.x - transformed.z * dir.y, transformed.x * dir.y + transformed.z * dir.x); }\n  transformed += mix(aA, aB, fract(aP.x + uTime * aP.y));');
    };
    mat.customProgramCacheKey = () => 'farcar';
    const im = new THREE.InstancedMesh(geo, mat, N); im.name = 'cars'; im.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < N; i++) im.setColorAt(i, col.setRGB(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]));
    im.instanceColor.needsUpdate = true;
    // 白天车漆颜色（白 / 银 / 黑 / 灰 / 红 / 蓝，白银黑最多）；夜里用上面的车灯色。MeshBasic 不受光，白天按 0.75 的亮度近似受光
    const PAINT = [[0.8, 0.8, 0.8], [0.8, 0.8, 0.8], [0.55, 0.56, 0.58], [0.55, 0.56, 0.58], [0.06, 0.06, 0.07], [0.06, 0.06, 0.07], [0.3, 0.31, 0.33], [0.55, 0.08, 0.06], [0.1, 0.2, 0.45], [0.75, 0.7, 0.6]];
    const nightCol = im.instanceColor.array.slice(), dayCol = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const c = PAINT[(i * 7919) % PAINT.length]; dayCol.set(c, i * 3); }
    im.userData.nightCol = nightCol; im.userData.dayCol = dayCol;
    owned.geo.add(geo); owned.mat.add(mat); group.add(im);
    group.userData.cars = N;
  }
  group.userData.blocks = D.blocks.length; group.userData.roads = D.roads.length;
  // 白天 / 夜里：窗户、路灯、地面暖光、水面自发光、车（车漆 / 车灯）、楼的颜色
  const setDay = (day) => {
    dayU.uNight.value = day ? 0 : 1; dayU.uDay.value = day ? 1 : 0;
    groundMat.color.set(day ? 0x8c8c86 : 0x5a5c64); groundMat.emissiveIntensity = day ? 0 : 0.5;
    water.color.set(day ? 0x2a5468 : 0x1a3040); water.emissiveIntensity = day ? 0.12 : 1; water.roughness = day ? 0.12 : 0.08;
    const cars = group.getObjectByName('cars'); cars.instanceColor.array.set(day ? cars.userData.dayCol : cars.userData.nightCol); cars.instanceColor.needsUpdate = true;
    const bm = group.userData.blockMesh; winWeather(bm.material, day);
    bm.material.color.set(0xd8d8d8).multiplyScalar(day ? 0.88 : 0.7);   // 白天楼身提亮 1/4（1.5.0：楼顶太暗、和 2 公里外全景交界差 20%）
    const a = bm.instanceColor.array, dc = bm.userData.dayCol; for (let i = 0; i < a.length; i++) a[i] = day ? dc[i] : dc[i] * 0.45; bm.instanceColor.needsUpdate = true;
  };
  return { group, carU, setDay };
}

// 塔身下部（主场景里显示，不进碰撞 / 寻路）：每栋从楼板底往下到街面——深色幕墙（窗户灯）+ 每 4.2 米一圈楼板边 + 四角柱
export function createTowerBodies(rects, { streetY = STREET_Y } = {}) {
  const group = new THREE.Group(); group.name = 'towerBodies';
  const facade = windowMaterial({ color: new THREE.Color(0x5a6272) }, { lit: 0.42, kelvin: 4100, seed: 11.3 });
  facade.userData.win.uWinI.value = 1.6;
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.8, side: THREE.DoubleSide });
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
  for (const r of rects) {
    const g = new THREE.Group(); g.name = r.name || 'body';
    const w = r.x1 - r.x0, d = r.z1 - r.z0, h = r.top - streetY, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const core = new THREE.Mesh(new THREE.BoxGeometry(w - 0.8, h, d - 0.8), facade); core.position.set(cx, streetY + h / 2, cz); g.add(core);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(1.4, h, 1.4), concrete); c.position.set(cx + sx * (w / 2 - 0.5), streetY + h / 2, cz + sz * (d / 2 - 0.5)); g.add(c);
    }
    // 楼板边：每栋自己一个实例化网格、挂在自己的组里（靶场那栋整组藏起来时楼板边跟着藏，不会悬空——审查 C1）
    const ys = []; for (let y = r.top - 4.5; y > streetY + 2; y -= 4.5) ys.push(y);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.35, 1), concrete, ys.length); im.name = 'slabEdges';
    ys.forEach((y, i) => { M.compose(P.set(cx, y, cz), q, S.set(w + 0.4, 1, d + 0.4)); im.setMatrixAt(i, M); });
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); g.add(im);
    group.add(g);
    if (r.name) group.userData[r.name] = g;
  }
  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.userData.noRoof = true; } });
  group.userData.applyWeather = (W) => { winWeather(facade, !!W.day); facade.color.set(W.day ? 0x8a929e : 0x5a6272).multiplyScalar(0.7); };
  return group;
}

export function createFarView({ renderer, mainCamera, loader, skyMaterial, base = 'assets/models/landmarks/' }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(mainCamera.fov, mainCamera.aspect, 5, 8000);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 48, 24), skyMaterial);
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
  // 全景带（任务 7）：纬度 PANO_LAT 一圈球带，比天空球略小、透明叠在渐变天空上；有深度测试，FAR_R 内的 3D 地标 / 街区挡在它前面。
  // u = atan2(z, x) / 2π + 0.5（0.5 = 正东），v = (纬度 − 下限) / 范围；接缝处用两种 u 里导数小的那个取 mip，免得出一条竖线
  const panoU = { uPano: { value: null }, uLat: { value: new THREE.Vector2(...PANO_LAT) }, uGain: { value: PANO_GAIN } };
  const panoMat = new THREE.ShaderMaterial({
    uniforms: panoU, side: THREE.BackSide, transparent: true, premultipliedAlpha: true, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uPano; uniform vec2 uLat; uniform float uGain; varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float v = (degrees(asin(clamp(d.y, -1.0, 1.0))) - uLat.x) / (uLat.y - uLat.x);
  if (v < 0.0 || v > 1.0) discard;
  float u = atan(d.z, d.x) * 0.15915494 + 0.5, u2 = fract(u + 0.5);
  vec2 dx = vec2(dFdx(u), dFdx(v)), dy = vec2(dFdy(u), dFdy(v));
  vec2 dx2 = vec2(dFdx(u2), dFdx(v)), dy2 = vec2(dFdy(u2), dFdy(v));
  if (abs(dx2.x) + abs(dy2.x) < abs(dx.x) + abs(dy.x)) { dx = dx2; dy = dy2; }
  vec4 c = textureGrad(uPano, vec2(u, v), dx, dy);
  if (c.a < 0.004) discard;
  gl_FragColor = vec4(c.rgb * uGain, c.a);   // 纹理按预乘 alpha 上传、混合也是预乘：楼的边缘不发黑
}` });
  const toRad = Math.PI / 180;
  const band = new THREE.Mesh(new THREE.SphereGeometry(SKY_R * 0.98, 256, 8, 0, Math.PI * 2, (90 - PANO_LAT[1]) * toRad, (PANO_LAT[1] - PANO_LAT[0]) * toRad), panoMat);
  band.frustumCulled = false; band.renderOrder = -9; band.visible = false; scene.add(band);
  let panoAllowed = true;   // 当前天气要不要全景（只有蓝调有，W.pano）
  scene.fog = new THREE.Fog(0x8a90b0, 300, 6000);
  const hemi = new THREE.HemisphereLight(0x9fb4e0, 0x0c0a10, 1.5);
  const sun = new THREE.DirectionalLight(0xffb070, 1);
  scene.add(hemi, sun, sun.target);
  const landmarkGroup = new THREE.Group(); landmarkGroup.name = 'landmarks'; scene.add(landmarkGroup);
  const lods = [], owned = { geo: new Set(), mat: new Set() };
  const { group: districtGroup, carU, setDay } = buildDistrict(owned); scene.add(districtGroup);
  let isDay = false;
  let quality = 'hi', drawCalls = 0;
  const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _fr = new THREE.Frustum(), _m = new THREE.Matrix4(), _s = new THREE.Sphere(), _sc = new THREE.Vector3();

  const load = (url) => new Promise((res, rej) => loader.load(url, res, undefined, rej));
  const prep = (root, mats) => {
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = false;
      owned.geo.add(o.geometry);
      const n = o.material.name || '';
      o.material = n.startsWith('lm_light') ? mats.light : n.startsWith('lm_glass') ? mats.glass : mats.metal;
    });
    return root;
  };
  // F3：远级模型有 2–88% 的外墙三角形朝内（SketchUp 导出、绕序乱），只画正面会只剩骨架。按楼轴把立面翻成朝外、水平面翻成朝上，
  // 改成非索引 + 平面法线（600 米外看不出平滑和平面的差别），之后就能只画正面，省一半光栅化
  function orientOutward(root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), M = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh) return;
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.deleteAttribute('normal');
      const P = g.attributes.position, mw = o.matrixWorld;
      for (let t = 0; t < P.count; t += 3) {
        A.fromBufferAttribute(P, t).applyMatrix4(mw); B.fromBufferAttribute(P, t + 1).applyMatrix4(mw); C.fromBufferAttribute(P, t + 2).applyMatrix4(mw);
        N.subVectors(B, A).cross(M.subVectors(C, A)); const ar = N.length(); if (ar < 1e-9) continue;
        M.addVectors(A, B).add(C).divideScalar(3);
        const flip = Math.hypot(N.x, N.z) / ar >= 0.5 ? N.x * (M.x - cx) + N.z * (M.z - cz) < 0 : N.y < 0;
        if (flip) { const x = P.getX(t + 1), y = P.getY(t + 1), z = P.getZ(t + 1); P.setXYZ(t + 1, P.getX(t + 2), P.getY(t + 2), P.getZ(t + 2)); P.setXYZ(t + 2, x, y, z); }
      }
      g.computeVertexNormals(); o.geometry.dispose(); o.geometry = g;
    });
  }
  // 水平缩放：楼脚在原点、+Y 向上；sxz 整体，taper 按 y / 高度 从楼脚值线性到楼顶值。法线按缩放的逆转置近似修正
  function shapeLandmark(root, l) {
    root.updateMatrixWorld(true);
    const v = new THREE.Vector3(), n = new THREE.Vector3(), inv = new THREE.Matrix4(), nm = new THREE.Matrix3(), ninv = new THREE.Matrix3();
    const k = (y) => (l.sxz || 1) * (l.taper ? l.taper[0] + (l.taper[1] - l.taper[0]) * Math.min(1, Math.max(0, y / l.height)) : 1);
    root.traverse((o) => {
      if (!o.isMesh) return;
      const P = o.geometry.attributes.position, N = o.geometry.attributes.normal;
      inv.copy(o.matrixWorld).invert(); nm.getNormalMatrix(o.matrixWorld); ninv.copy(nm).invert();
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); const s = k(v.y);
        if (N) { n.fromBufferAttribute(N, i).applyMatrix3(nm); n.x /= s; n.z /= s; n.normalize().applyMatrix3(ninv).normalize(); N.setXYZ(i, n.x, n.y, n.z); }
        v.x *= s; v.z *= s; v.applyMatrix4(inv); P.setXYZ(i, v.x, v.y, v.z);
      }
      P.needsUpdate = true; if (N) N.needsUpdate = true; o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
    });
  }
  const ready = Promise.all(LANDMARKS.filter((l) => l.layer === '3d').map(async (l, i) => {
    try {
      const [near, far] = await Promise.all([load(base + l.id + '_near.glb'), load(base + l.id + '_far.glb')]);
      let src = { light: null, glass: null, metal: null };
      near.scene.traverse((o) => { if (o.isMesh) { const n = o.material.name || ''; const k = n.startsWith('lm_light') ? 'light' : n.startsWith('lm_glass') ? 'glass' : 'metal'; src[k] = src[k] || o.material; } });
      const ex = (src.light && src.light.userData) || {};
      if (l.color) { const c = new THREE.Color(l.color); src = { ...src, light: { color: c.clone(), userData: ex }, glass: { color: c.clone() } }; }   // 冲刺 A5：原模型颜色不对（中银紫红、环球金融中心饱和蓝）→ 换成真楼的蓝灰
      const lit = ex.lit ?? 0.5, kelvin = ex.kelvin ?? 4200, seed = i * 17.31 + 3.7;
      const gray = { color: new THREE.Color(0.5, 0.52, 0.56) };
      const mkMats = (side) => {
        const m = {
          light: windowMaterial(src.light || gray, { lit, kelvin, seed }),
          glass: windowMaterial(src.glass || gray, { lit: lit * 0.6, kelvin, seed: seed + 1, glass: true }),
          metal: new THREE.MeshStandardMaterial({ color: (src.metal || gray).color.clone().multiplyScalar(0.8), roughness: 0.5, metalness: 0.5, envMapIntensity: 0.8, side: THREE.DoubleSide }),
        };
        for (const k in m) { m[k].side = side; owned.mat.add(m[k]); }
        m.metal.userData.lmMetal = true;
        winWeather(m.light, isDay); winWeather(m.glass, isDay); metalWeather(m.metal, isDay);
        m.light.userData.win.uDayWin.value = 0.6;   // 地标自己有窗格造型，白天的程序窗格淡一点
        return m;
      };
      // 近级双面（有的模型有反面，比如金茂塔尖，只画正面会镂空）；远级只画正面，省一半光栅化（1.5.0：16 栋地标拉近后约省 0.3 ms，600 米外看不出反面缺口）
      if (!l.farDouble) orientOutward(far.scene);   // F3：远级朝内的立面翻成朝外 → 只画正面
      const mats = mkMats(THREE.DoubleSide), farMats = mkMats(l.farDouble ? THREE.DoubleSide : THREE.FrontSide);   // 1.5.2：远级也改回双面——紫峰 / 金茂 / 中银等模型 40–88% 的外墙三角形朝内，只画正面时远看只剩骨架（以后按楼轴修正绕序后再改回 FrontSide 省 0.3 ms）
      near.scene.traverse((o) => { if (o.isMesh) for (const mt of [].concat(o.material)) mt.dispose(); });   // 原材质（只取了颜色和 extras）
      far.scene.traverse((o) => { if (o.isMesh) for (const mt of [].concat(o.material)) mt.dispose(); });
      if (l.sxz || l.taper) for (const sc of [near.scene, far.scene]) shapeLandmark(sc, l);   // 冲刺 A5：按真实比例收胖瘦 / 收分
      const lod = new THREE.LOD(); lod.name = l.id;
      lod.addLevel(prep(near.scene, mats), 0, 0.05);
      lod.addLevel(prep(far.scene, farMats), NEAR_D[quality], 0.05);   // 距离由 applyLodDist 按视场再定
      lod.position.set(l.x, STREET_Y, l.z); lod.rotation.y = (l.yaw || 0) * Math.PI / 180;
      lod.userData.lm = l;
      landmarkGroup.add(lod); lods.push(lod); applyLodDist();
    } catch (e) { console.warn('远景地标加载失败', l.id, e); }
  })).then(() => {});

  function sync() {
    mainCamera.updateMatrixWorld();
    mainCamera.matrixWorld.decompose(_p, _q, _sc);
    camera.position.copy(_p); camera.quaternion.copy(_q);
    if (camera.fov !== mainCamera.fov || camera.aspect !== mainCamera.aspect || camera.zoom !== mainCamera.zoom) {
      camera.fov = mainCamera.fov; camera.aspect = mainCamera.aspect; camera.zoom = mainCamera.zoom; camera.updateProjectionMatrix();
      applyLodDist();
    }
    camera.updateMatrixWorld();
    sky.position.copy(camera.position); band.position.copy(camera.position);
  }
  function render(r, target = null) {
    const prev = r.getRenderTarget(), nu = r.shadowMap.needsUpdate, ac = r.autoClear;
    r.shadowMap.needsUpdate = false;                 // 远景不投影子；别把主场景这一帧的影子更新用掉
    carU.uTime.value = performance.now() / 1000;
    r.setRenderTarget(target); r.autoClear = false; r.clear(true, true, false);
    r.render(scene, camera);
    drawCalls = r.info.render.calls;
    r.setRenderTarget(prev); r.autoClear = ac; r.shadowMap.needsUpdate = nu;
  }
  // 远景用自己的光：同一组方向 / 颜色，强度压低（远处楼要暗下来，靠窗户灯亮），雾和主场景同色
  function applyWeather(W, env) {
    hemi.color.set(W.hemiSky); hemi.groundColor.set(W.hemiGnd); hemi.intensity = W.hemiI * (W.farHemiK ?? 0.4);
    sun.color.set(W.sunCol); sun.intensity = W.sunI * (W.farSunK ?? 0.35);
    isDay = !!W.day; setDay(isDay);
    for (const m of owned.mat) { if (m.userData.win && m !== districtGroup.userData.blockMesh.material) winWeather(m, isDay); if (m.userData.lmMetal) metalWeather(m, isDay); }
    sun.position.set(W.sun[0], W.sun[1], W.sun[2]).multiplyScalar(1000); sun.target.position.set(0, 0, 0);
    scene.fog.color.set(W.fog); scene.fog.near = W.farFogN ?? W.fogN; scene.fog.far = W.farFogF ?? W.fogF;
    scene.environment = env || null;
    panoAllowed = !!W.pano; band.visible = panoAllowed && !!panoU.uPano.value;
    if (W.pano && W.pano !== panoUrl) loadPano(W.pano);   // 天气要的全景图还没加载（或换了一张）就去加载
  }
  function setPano(tex) { panoU.uPano.value = tex || null; band.visible = panoAllowed && !!tex; }
  // 异步加载全景图；失败 / 没加载完就一直是渐变天空
  let panoTex = null, panoUrl = null;
  function loadPano(url) {
    panoUrl = url;
    return new Promise((res) => new THREE.TextureLoader().load(url, (t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true;
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      if (panoTex) panoTex.dispose();
      panoTex = t; setPano(t); res(t);
    }, undefined, (e) => { console.warn('全景图加载失败', url, e); res(null); }));
  }
  // LOD 只按距离 / zoom 选级，开镜改的是 fov：窄视场时把近级距离放大，2 公里内的地标开镜照样是近级（lo 画质不变，一律远级）
  function applyLodDist() {
    const k = Math.max(1, Math.tan(LOD_REF_FOV * Math.PI / 360) / Math.tan(camera.fov * Math.PI / 360));
    for (const lod of lods) lod.levels[1].distance = NEAR_D[quality] * k;
  }
  function setQuality(q) {
    quality = NEAR_D[q] != null ? q : 'hi';
    applyLodDist();
  }
  function stats() {
    _fr.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let vis = 0;
    for (const lod of lods) { const l = lod.userData.lm; _s.center.set(l.x, STREET_Y + l.height / 2, l.z); _s.radius = l.height * 0.6; if (_fr.intersectsSphere(_s)) vis++; }
    return { drawCalls, landmarks3d: lods.length, visibleLandmarks: vis, pano: band.visible };
  }
  function dispose() {
    for (const g of owned.geo) g.dispose(); for (const m of owned.mat) m.dispose();
    sky.geometry.dispose(); band.geometry.dispose(); panoMat.dispose(); if (panoTex) panoTex.dispose(); panoTex = null; scene.clear(); lods.length = 0;
  }
  return { scene, camera, ready, sync, render, setPano, loadPano, get pano() { return panoU.uPano.value; }, setQuality, stats, dispose, applyWeather, landmarkGroup, districtGroup, skyRadius: SKY_R };
}
