import {hkView,hkSight} from './hk416.js';
import { gearSurfaces } from './gear_hits.js';
import {mount,detail} from './blacksteel.js';
let blackSteel;
import { bankMotion } from './water2_motion.js';
// 甲板对决 Schow Fire —— 原创货轮甲板地图 1v1
import * as THREE from 'three';
import { ridge } from './ridge.js';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from './vendor/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from './vendor/jsm/utils/BufferGeometryUtils.js';
import { EffectComposer } from './vendor/jsm/postprocessing/EffectComposer.js';
import { Pass } from './vendor/jsm/postprocessing/Pass.js';
import { ShaderPass } from './vendor/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from './vendor/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from './vendor/jsm/postprocessing/SMAAPass.js';
import { N8AOPass } from './vendor/n8ao.js';
import { createScenery } from './scenery.js';
import { airAboveWorld, RAIL_H as LAYOUT_RAIL_H } from './map_layout.js';
import { buildCnMap, CN_MAPS } from './map_cn.js'; // 1.7.4 测试地图（审核用）：中国风三版灰盒子；1.8.0 水乡正式地图也用它的 buildWater
import { resolveMap, compassHeading } from './map_select.js';
import { SUNSET, bearingToDir, SLICE, WATER_Y, RIVER, FAR_WATER, FAR_WATER2, GRIME } from './water_data.js';
import { createWaterSurface, NO_REFL } from './water_surface.js';
import { finishQuay, finishCanopy, quayLight } from './water2_quay.js';
import { townPresets, townWeatherIds, townIndex, townSky, installTownFog } from './water2_weather.js';
import { createTown } from './water2_town.js';
import { createWaterFarView } from './farview_water.js';
import { wadeDepth, wadeK, crossWater, setWaterAreas } from './water_rules.js';
import { logKill } from './match_log.js';
import { PROPS_WATER, expandProps } from './water_props.js';
import { buildNav3d, navFind, levelAt, navWalkable } from './nav3d.js';
import { SKYDAY, LANDMARKS, STREET_Y as SKYDAY_STREET_Y } from './farview_data.js';
import { createFarView, createTowerBodies } from './farview.js';
import { paintDecalAtlas } from './site_decals.js';
const tide = new URLSearchParams(location.search).get('tide') === '1'
  ? (await import('./tide_preview.js')).createTide() : null;
(function () {
'use strict';
const $ = (id) => document.getElementById(id);
// 性能：整场景更新矩阵时跳过隐藏的东西（没选中的 6 把第一人称枪、没用到的角色模型……几千个节点）。
// 只在“从场景根开始”的更新里跳过；直接对某个物体调 updateMatrixWorld 的地方照旧全算
let _umwSkipHidden = false;
THREE.Object3D.prototype.updateMatrixWorld = function (force) {
  if (this.matrixAutoUpdate) this.updateMatrix();
  if (this.matrixWorldNeedsUpdate || force) {
    if (this.parent === null) this.matrixWorld.copy(this.matrix);
    else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    this.matrixWorldNeedsUpdate = false; force = true;
  }
  const ch = this.children;
  for (let i = 0, l = ch.length; i < l; i++) {
    const c = ch[i];
    if (_umwSkipHidden && c.visible === false) continue;
    if (c.matrixWorldAutoUpdate === true || force === true) c.updateMatrixWorld(force);
  }
};
function umwVisible(o) { const was = _umwSkipHidden; _umwSkipHidden = true; try { o.updateMatrixWorld(true); } finally { _umwSkipHidden = was; } }
THREE.Scene.prototype.updateMatrixWorld = function (force) {
  const was = _umwSkipHidden; _umwSkipHidden = true;
  try { THREE.Object3D.prototype.updateMatrixWorld.call(this, force); } finally { _umwSkipHidden = was; }
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const V3 = THREE.Vector3;

// =====================================================================
// 设置
// =====================================================================
const settings = { name: '', sens: 1.0, vol: 0.7, amb: 0.8, enemyHL: true, hq: true, wx: 'rand', pack: 0, packs: null, fov: 75, vmFov: 65, adsSens: 1, showFps: false, compass: true, camShake: 1, aimMode: 'hold', crouchMode: 'hold', sprintMode: 'hold', quality: null, qAuto: false, goal: 15, ch: null, seenKeys: false, regen: true, bot: 'normal', char: 'def', botChar: 'rand' };
// aimMode：'hold' = 按住左键自动开镜并开火（松开退出）；'toggle' = 左键腰射，右键切换开镜
try { Object.assign(settings, JSON.parse(localStorage.getItem('dd_settings') || '{}')); } catch (e) {}
if (!settings.name) settings.name = '玩家' + ((Math.random() * 900 + 100) | 0);
if (!(settings.charV >= 1)) { settings.char = 'def'; settings.charV = 1; } // 1.7.5：默认角色换成保卫者（用户点名 1 号模型）；只在第一次打开新版时换一次，之后你在军械库选什么就是什么
// 准星默认值（和原来的绿色十字一样）
const CH_DEF = { color: '#5dff7a', len: 9, thick: 2, gap: 3, dot: true, dyn: true, outline: false, style: 'cross' };
settings.ch = Object.assign({}, CH_DEF, settings.ch || {});
if (![10, 15, 20].includes(+settings.goal)) settings.goal = 15;
settings.goal = +settings.goal;
if (!['easy', 'normal', 'hard', 'target'].includes(settings.bot)) settings.bot = 'normal';
function saveSettings() { try { localStorage.setItem('dd_settings', JSON.stringify(settings)); } catch (e) {} }

// 先到多少杀获胜：G.goal（主菜单选 10 / 15 / 20，联机以房主为准）
const TAG_TIME = 0.27;
const hitSlow = damage => clamp(damage / 90, 0.18, 0.48);
const RESPAWN_TIME = 3;   // 复活秒数
const PROTECT_TIME = 1.5; // 出生保护（自己开火、挥刀、扔雷就提前结束）
const REGEN_DELAY = 5, REGEN_RATE = 15; // 脱战回血：5 秒没挨打，之后每秒回 15 点
const EYE = 1.62, EYE_CROUCH = 1.05;
const H_STAND = 1.8, H_CROUCH = 1.2, RADIUS = 0.32;
// 跳跃（使命召唤式：起跳干脆、落得快，不飘；空中能转向，冲刺 / 滑铲起跳保留速度）
const GRAVITY = 23, GRAVITY_FALL = 31, JUMP_V = 8.1;   // 上升慢一点、下落快一点：跳 1.4 米，滞空约 0.65 秒
const AIR_ACCEL = 9, AIR_DRAG = 0.35;                 // 空中变向的力度；松开方向键时几乎不减速
const JUMP_BUFFER = 0.14, COYOTE = 0.1;              // 落地前 0.14 秒按跳也算；走出边缘 0.1 秒内还能跳
const MANTLE_UP = 1.1, MANTLE_REACH = 1.75, MANTLE_T = 0.3; // 攀爬：边沿比脚高 ≤1.1 米、比起跳点高 ≤1.75 米（翻不上 2.6 米的集装箱）

// =====================================================================
// 渲染器 / 场景
// =====================================================================
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.autoClear = false;
$('game').appendChild(renderer.domElement);
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
scene.matrixAutoUpdate = false; scene.matrixWorldAutoUpdate = false; // 场景根不动；矩阵在 renderMain 里每帧统一算一次
scene.fog = new THREE.Fog(0xc9d6e2, 80, 420);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 1500);
camera.layers.enable(NO_REFL);   // 1.8.0：粒子、弹孔、弹道这些放在 NO_REFL 图层，主镜头照画，水面倒影那一遍不画
const noRefl = (o) => { o.layers.set(NO_REFL); return o; };
camera.rotation.order = 'YXZ';
scene.add(camera);
// 远景层（天际线：farview.js；1.8.0 水乡：farview_water.js）：自己一套场景 / 相机，每帧先画进 farRT，再当主场景背景（见 renderMain）。在用到它的函数之前先声明
let farView = null, farRT = null, towerBodies = null;
let waterSurf = null, _waterDt = 0, _waterErr = 0;   // 1.8.0 水乡河面（water_surface.js）：开机建、常驻；每帧在主渲染前画倒影

// 第一人称武器单独一层渲染，避免贴墙时枪插进墙里
const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.01, 10);
const vmHemi = new THREE.HemisphereLight(0xdfe8f0, 0x3a3328, 1.6); vmScene.add(vmHemi);
const vmSun = new THREE.DirectionalLight(0xfff0d8, 2.2);
vmSun.position.set(1, 2, 1);
vmScene.add(vmSun);
// ---- 第一人称枪械的“真实感”光照 ----
// 1) 主光方向跟着真实太阳走：转身时枪身明暗、高光位置会变；走进阴影里枪也会变暗
// 2) 枪身自阴影：手、瞄具、护木在枪上投下细小的影子
// 3) 天空反射跟着镜头转：金属件上的天光反射随视角流动，而不是一直贴着同一块天空
// 4) 轮廓光：从枪前上方打回来，勾出枪身边缘，枪不会糊进背景里
vmSun.castShadow = true;
vmSun.shadow.mapSize.set(1024, 1024);
{ const c = vmSun.shadow.camera; c.left = c.bottom = -0.42; c.right = c.top = 0.42; c.near = 0.8; c.far = 3.4; }
vmSun.shadow.bias = -0.0003; vmSun.shadow.normalBias = 0.0035; vmSun.shadow.radius = 2.5;
vmSun.target.position.set(0.08, -0.14, -0.42); vmScene.add(vmSun.target);
const vmRim = new THREE.DirectionalLight(0xd6e4ff, 0.9);
vmRim.position.set(-0.7, 1.0, -1.8); vmScene.add(vmRim);
const vmMats = new Set();
const vmEnvView = { value: new THREE.Matrix4() };
const VM_ENV_CHUNK = THREE.ShaderChunk.envmap_physical_pars_fragment.replaceAll('viewMatrix', 'uVmEnvView');
const VM_KEY = new V3(1, 2, 1).normalize(), _vq = new THREE.Quaternion(), _vd = new V3(), _vo = new V3();
const vmLight = { lit: 1, checkAt: 0, blocked: false };
function vmMatSetup(m) { // 第一次见到这个材质时：贴图开各向异性过滤、打上“反射跟镜头转”的补丁、记下干燥时的数值
  if (m.userData.vmDry || !m.isMeshStandardMaterial) return;
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'])
    if (m[k] && m[k].anisotropy !== MAX_ANISO) { m[k].anisotropy = MAX_ANISO; m[k].needsUpdate = true; }
  const F = m.userData.finish, SK = m.userData.skinMask;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uVmEnvView = vmEnvView;
    sh.fragmentShader = 'uniform mat4 uVmEnvView;\n' + sh.fragmentShader.replace('#include <envmap_physical_pars_fragment>', VM_ENV_CHUNK);
    if (F) gunFinishPatch(sh, F, !!m.map);
    if (SK) skinPatch(sh, SK);
  };
  m.customProgramCacheKey = () => (F ? 'vmenv_gf' + (F.all ? 'a' : '') + (m.map ? 'm' : '') + (F.det ? 'd' : '') : SK ? 'vmenv_sk' : 'vmenv');
  m.needsUpdate = true;
  m.userData.vmDry = { r: m.roughness, c: m.color.clone(), cloth: /arm|sleeve|glove|cloth|body|hand|skin|watch|uniform|torso/i.test(m.name) };
  vmMats.add(m);
}
// 1.8.0 手臂精修 ①皮肤透光：光照到皮肤会往里散一点、红光散得最远 → 明暗交界线柔、边上泛红，毛孔的凹凸在红光里变淡；普通材质交界线又硬又灰，看着像塑料。
// 遮罩（arms_hd_mask.jpg）：R = 皮肤，G = 指甲，B = 手套。只改皮肤像素的漫反射；皮肤的正面反射率从 0.04 降到 0.028
function skinPatch(sh, mask) {
  sh.uniforms.uSkM = { value: mask };
  const RE = THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', `
    if (gSkin > 0.01) {
      vec3 w = vec3(0.24, 0.08, 0.04) * gSkin;
      float nr = dot(normalize(mix(geometryNormal, gSkinN, 0.65)), directLight.direction), ng = dot(geometryNormal, directLight.direction);
      vec3 sk = clamp((vec3(nr, ng, ng) + w) / ((1.0 + w) * (1.0 + w * 0.6)), 0.0, 1.0);
      reflectedLight.directDiffuse += sk * directLight.color * BRDF_Lambert( material.diffuseColor );
    } else reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );`);
  sh.fragmentShader = 'uniform sampler2D uSkM;\nfloat gSkin = 0.0; vec3 gSkinN = vec3(0.0, 0.0, 1.0);\n' + sh.fragmentShader
    .replace('#include <lights_physical_pars_fragment>', RE)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  gSkin = texture2D(uSkM, vMapUv).r; gSkinN = nonPerturbedNormal;')
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.specularColor = mix(material.specularColor, vec3(0.028), gSkin);');
}
// ②网格细分一级：每个三角形切成 4 个，新顶点按两端法线往外鼓一点（Phong 细分），手指和手腕的轮廓不再是折线。骨骼权重取两端平均、留最大的 4 个
function smoothSubdivide(g, k = 0.7) {
  const P = g.attributes.position, N = g.attributes.normal, ix = g.index, n = P.count, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const id = new Map(), w = new Int32Array(n); // 同一位置的顶点（贴图接缝两边）合成一个，用平均法线算鼓起，接缝才不会裂
  const a = new V3(), b = new V3(), na = new V3(), nb = new V3(), m = new V3(), t = new V3();
  for (let i = 0; i < n; i++) { const key = [P.getX(i), P.getY(i), P.getZ(i)].map((v) => Math.round(v * 2000)).join(); if (!id.has(key)) id.set(key, id.size); w[i] = id.get(key); }
  const wn = Array.from({ length: id.size }, () => new V3()); for (let i = 0; i < n; i++) wn[w[i]].add(t.fromBufferAttribute(N, i)); wn.forEach((v) => v.normalize());
  const names = Object.keys(g.attributes), out = {}, mid = new Map(), src = [], idx = [];
  const M = (i, j) => { const key = i < j ? i * n + j : j * n + i; let v = mid.get(key); if (v === undefined) { v = n + src.length; src.push([Math.min(i, j), Math.max(i, j)]); mid.set(key, v); } return v; };
  for (let f = 0; f < ix.count; f += 3) { const A = ix.getX(f), B = ix.getX(f + 1), C = ix.getX(f + 2), x = M(A, B), y = M(B, C), z = M(C, A); idx.push(A, x, z, x, B, y, z, y, C, x, y, z); }
  for (const nm of names) { const at = g.attributes[nm], s = at.itemSize, o = nm === 'skinIndex' ? new Uint16Array((n + src.length) * s) : new Float32Array((n + src.length) * s);
    for (let i = 0; i < n; i++) for (let c = 0; c < s; c++) o[i * s + c] = at.getComponent(i, c);
    if (nm !== 'skinIndex' && nm !== 'skinWeight') src.forEach(([i, j], q) => { for (let c = 0; c < s; c++) o[(n + q) * s + c] = nm === 'tangent' && c === 3 ? at.getW(i) : (at.getComponent(i, c) + at.getComponent(j, c)) / 2; });
    out[nm] = o; }
  src.forEach(([i, j], q) => {
    const v = n + q; a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, j); na.copy(wn[w[i]]); nb.copy(wn[w[j]]); m.copy(a).add(b).multiplyScalar(0.5); t.set(0, 0, 0);
    t.addScaledVector(na, -(m.dot(na) - a.dot(na)) / 2).addScaledVector(nb, -(m.dot(nb) - b.dot(nb)) / 2).multiplyScalar(k); const mx = a.distanceTo(b) * 0.14; if (t.length() > mx) t.setLength(mx); m.add(t).toArray(out.position, v * 3);
    for (const nm of ['normal', 'tangent']) if (out[nm]) { const s = nm === 'normal' ? 3 : 4; t.fromArray(out[nm], v * s).normalize().toArray(out[nm], v * s); }
    const W = {}; for (const e of [i, j]) for (let c = 0; c < 4; c++) { const x = SW.getComponent(e, c); if (x > 0) W[SI.getComponent(e, c)] = (W[SI.getComponent(e, c)] || 0) + x; }
    const top = Object.entries(W).sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((x, y) => x + y[1], 0); top.forEach(([bi, x], c) => { out.skinIndex[v * 4 + c] = +bi; out.skinWeight[v * 4 + c] = x / sum; });
  });
  const r = new THREE.BufferGeometry(); for (const nm of names) r.setAttribute(nm, new THREE.BufferAttribute(out[nm], g.attributes[nm].itemSize)); r.setIndex(idx); return r;
}
// 手套口贴合手腕（1.8.0 手模第二轮）：原模型的手套口是个喇叭口，绑定姿势里离皮肤就有 4–9 毫米，而且整圈只跟手骨走、里面的皮肤有一部分跟前臂走——手腕一弯，口子就张开，露出一圈黑洞。
// 做法：手套口这一段沿半径往里收到离皮肤约 1 毫米（厚度、缝线、扣带保留），骨骼权重换成正下方那块皮肤的权重，怎么弯都贴着。单位是模型自己的（约 1 厘米）
const CUFF = { gap: 0.1, out: 0.26, rim: 0.15, under: 0.22, ao: 0.75, chk: {}, t0: -0.9, t1: 1.7, w0: -0.9, w1: 1.3 };
function cuffFit(g, skel, maskImg) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(maskImg, 0, 0, 1024, 1024); const px = cx.getImageData(0, 0, 1024, 1024).data;
  const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, ix = g.index, n = P.count;
  const fr = (v) => ((v % 1) + 1) % 1, at = (i, c) => px[((fr(U.getY(i)) * 1023 | 0) * 1024 + (fr(U.getX(i)) * 1023 | 0)) * 4 + c] > 127;
  const bone = (re) => { const i = skel.bones.findIndex((b) => re.test(b.name)); return i < 0 ? null : new V3().setFromMatrixPosition(skel.boneInverses[i].clone().invert()); };
  const geoN = () => { // 同一位置的顶点合在一起算的平滑法线：收紧前后各算一次，差值加到原法线上，缝线和硬边不丢
    const id = new Map(), w = new Int32Array(n), a = new V3(), b = new V3(), c = new V3(), out = [];
    for (let i = 0; i < n; i++) { const k = geoN.key[i]; if (!id.has(k)) { id.set(k, out.length); out.push(new V3()); } w[i] = id.get(k); }
    for (let f = 0; f < ix.count; f += 3) { const A = ix.getX(f), B = ix.getX(f + 1), C = ix.getX(f + 2); a.fromBufferAttribute(P, A); b.fromBufferAttribute(P, B).sub(a); c.fromBufferAttribute(P, C).sub(a); b.cross(c); for (const q of [A, B, C]) out[w[q]].add(b); }
    out.forEach((v) => v.normalize()); return (i) => out[w[i]];
  };
  geoN.key = Array.from({ length: n }, (_, i) => [P.getX(i), P.getY(i), P.getZ(i)].map((v) => Math.round(v * 2000)).join());
  const col = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3); g.setAttribute('color', col);
  const n0 = geoN(), moved = [], p = new V3(), q = new V3(), tri = new THREE.Triangle(), bc = new V3();
  for (const S of ['L', 'R']) {
    const E = bone(new RegExp('^' + S + '_elbow')), W = bone(new RegExp('^' + S + '_wrist')); if (!E || !W) continue;
    const ax = W.clone().sub(E).normalize(), T = new Float32Array(n).fill(99);
    for (let i = 0; i < n; i++) { p.fromBufferAttribute(P, i); if (p.x * W.x > 0) T[i] = p.sub(W).dot(ax); }
    const skin = [], cuff = [], ring = []; // 手腕皮肤的三角形、手套口的顶点、皮肤截面的中心线
    for (let f = 0; f < ix.count; f += 3) { const v = [ix.getX(f), ix.getX(f + 1), ix.getX(f + 2)]; if (v.every((i) => T[i] > -5 && T[i] < 3 && at(i, 0))) skin.push(v); }
    for (let i = 0; i < n; i++) { if (T[i] > -5 && T[i] < 0.3 && at(i, 0)) ring.push(i); if (T[i] < CUFF.t1 && T[i] > -5 && at(i, 2)) cuff.push(i); }
    if (!skin.length || !cuff.length || !ring.length) continue;
    const c0 = new V3(); for (const i of ring) { p.fromBufferAttribute(P, i); c0.add(p.addScaledVector(ax, -T[i])); } c0.multiplyScalar(1 / ring.length);
    const rad = (i, o) => { o.fromBufferAttribute(P, i).addScaledVector(ax, -T[i]).sub(c0); return o.normalize(); };
    const info = cuff.map((i) => { // 每个手套口顶点：离皮肤最近的点、那里的权重
      p.fromBufferAttribute(P, i); let best = 1e9, bt = null; const bp = new V3();
      for (const t of skin) { tri.a.fromBufferAttribute(P, t[0]); tri.b.fromBufferAttribute(P, t[1]); tri.c.fromBufferAttribute(P, t[2]); tri.closestPointToPoint(p, q); const d = q.distanceToSquared(p); if (d < best) { best = d; bt = t; bp.copy(q); } }
      tri.a.fromBufferAttribute(P, bt[0]); tri.b.fromBufferAttribute(P, bt[1]); tri.c.fromBufferAttribute(P, bt[2]); tri.getBarycoord(bp, bc);
      const w = {}; [bc.x, bc.y, bc.z].forEach((b, k) => { for (let c = 0; c < 4; c++) { const x = SW.getComponent(bt[k], c) * Math.max(b, 0); if (x > 0) { const j = SI.getComponent(bt[k], c); w[j] = (w[j] || 0) + x; } } });
      return { i, d: Math.sqrt(best), w, pos: p.clone(), inner: rad(i, q).dot(bp.fromBufferAttribute(N, i)) < 0 };
    });
    const lin = info.filter((x) => x.inner); // 里衬
    for (const x of info) { // 间隙取附近里衬的加权平均，内外两层挪同样多，厚度不变
      let s = 0, sw = 0; for (const y of lin) { const r2 = x.pos.distanceToSquared(y.pos); if (r2 > 2.5) continue; const w = Math.exp(-r2 / 0.25); s += w * y.d; sw += w; }
      x.g = sw > 1e-4 ? s / sw : x.d;
    }
    const ss = (a, b, v) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
    const byKey = new Map(); // 同一位置的顶点（里外两层在边缘相接、皮肤和里衬相接）挪同样多，不裂缝
    for (const x of info) {
      const i = x.i, k = 1 - ss(CUFF.t0, CUFF.t1, T[i]), kw = 1 - ss(CUFF.w0, CUFF.w1, T[i]);
      x.s = Math.max(0, Math.min(x.g - CUFF.gap, x.d - (x.inner ? CUFF.gap * 0.6 : CUFF.out))) * k; // 往里收多少。外层至少留 CUFF.out，皮肤不会从手套里顶出来
      const K = geoN.key[i], o = byKey.get(K), v = o || { s: 9, in: 0, out: 0, rim: Math.max(0, Math.min(x.g - CUFF.gap, x.d - CUFF.rim)) * k }; v.s = Math.min(v.s, x.s); v[x.inner ? 'in' : 'out'] = 1; byKey.set(K, v);
      const W2 = {}; for (let c = 0; c < 4; c++) { const v = SW.getComponent(i, c); if (v > 0) W2[SI.getComponent(i, c)] = v * (1 - kw); } for (const j in x.w) W2[j] = (W2[j] || 0) + x.w[j] * kw;
      x.W = Object.entries(W2).sort((a, b) => b[1] - a[1]).slice(0, 4);
    }
    for (let i = 0; i < n; i++) if (T[i] > -1.9 && T[i] < 3 && at(i, 0) && !byKey.has(geoN.key[i])) { p.fromBufferAttribute(P, i).addScaledVector(rad(i, q), -CUFF.under * ss(-1.9, -1.1, T[i]) * (1 - ss(-0.2, 1, T[i]))); P.setXYZ(i, p.x, p.y, p.z); } // 盖在手套下面、本来就看不见的皮肤往里收 2 毫米
    for (const v of byKey.values()) if (v.in && v.out) v.s = v.rim; // 里外两层相接的那圈就是手套口的边
    for (const x of info) x.pos.addScaledVector(rad(x.i, q), -byKey.get(geoN.key[x.i]).s);
    const edge = info.filter((x) => { const v = byKey.get(geoN.key[x.i]); return v.in && v.out; }); // 接触阴影：皮肤离手套边越近越暗，手套里衬压暗
    CUFF.chk[S] = { rim: edge.map((x) => x.i), skin }; // check_grip 用：手套口边缘的顶点、手腕皮肤的三角形（细分后编号不变）
    if (edge.length) for (let i = 0; i < n; i++) {
      if (T[i] > -5 && T[i] < 3 && at(i, 0)) { p.fromBufferAttribute(P, i); let d = 9, te = 0; for (const x of edge) { const v = x.pos.distanceToSquared(p); if (v < d) { d = v; te = T[x.i]; } } d = T[i] > te ? 0 : Math.sqrt(d); const v = 1 - 0.55 * Math.pow(1 - Math.min(1, d / CUFF.ao), 1.5); col.setXYZ(i, v, v * (0.9 + 0.1 * v), v * (0.86 + 0.14 * v)); }
    }
    for (const x of info) if (x.inner) { const v = byKey.get(geoN.key[x.i]); if (!(v.in && v.out)) col.setXYZ(x.i, 0.3, 0.3, 0.3); }
    for (const x of info) { P.setXYZ(x.i, x.pos.x, x.pos.y, x.pos.z); const sum = x.W.reduce((a, b) => a + b[1], 0); for (let c = 0; c < 4; c++) { const e = x.W[c]; SI.setComponent(x.i, c, e ? +e[0] : 0); SW.setComponent(x.i, c, e ? e[1] / sum : 0); } moved.push(x.i); }
  }
  const n1 = geoN(), keep = new Set(moved); for (let f = 0; f < ix.count; f += 3) { const v = [0, 1, 2].map((k) => ix.getX(f + k)); if (v.some((i) => keep.has(i))) v.forEach((i) => moved.push(i)); }
  for (const i of new Set(moved)) { p.fromBufferAttribute(N, i).add(n1(i)).sub(n0(i)).normalize(); N.setXYZ(i, p.x, p.y, p.z); }
  P.needsUpdate = N.needsUpdate = SI.needsUpdate = SW.needsUpdate = true;
}
// ③贴图换成 2K 精修版（工具/模型转换/hands_hd.py 按真实毫米画的毛孔、掌纹、汗毛、静脉、指甲、皮革粒面）。加载失败就用原来的 1K。想整个撤回：把 loadModels 里 handsHD(...) 那行去掉
async function handsHD(scene) {
  let mesh = null; scene.traverse((o) => { if (o.isSkinnedMesh && [].concat(o.material)[0].name === 'arms') mesh = o; }); if (!mesh) return;
  try {
    const m = mesh.material, T = await Promise.all(['color', 'orm', 'normal', 'mask'].map((k) => texLoader.loadAsync(`assets/tex/arms_hd_${k}.jpg`)));
    const put = (t, old, srgb) => { t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; t.channel = old ? old.channel : 0; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    const [c, r, n, k] = T; put(c, m.map, true); put(r, m.roughnessMap); put(n, m.normalMap); put(k, m.map);
    m.map = c; m.roughnessMap = m.metalnessMap = m.aoMap = r; m.normalMap = n; m.userData.skinMask = k; m.needsUpdate = true;
    try { const g = mesh.geometry.clone(); cuffFit(g, mesh.skeleton, k.image); mesh.geometry = g; m.vertexColors = true; } catch (e) { console.warn('手套口收紧失败，用原来的', e); } // 想撤回：去掉这一行
    mesh.geometry = smoothSubdivide(mesh.geometry);
  } catch (e) { console.warn('手臂精修贴图加载失败，用原来的', e); }
}
// 1.8.0 枪面微细节：原贴图 1K–2K，近看 1 个像素约 0.5–0.8 毫米，表面发平。叠一张程序噪声图：R = 细颗粒（磷化 / 阳极氧化 / 聚合物的麻面，约 0.4 毫米，当凹凸用）、
// G = 大块的反光不匀（油手印、擦过的地方）、B = 浮灰分布。只在第一人称、只算枪身像素；每把枪用多少见 GUN_DETAIL
let _gunDet = null;
function gunDetailTex() {
  if (_gunDet) return _gunDet;
  const N = 512, M = N - 1; let seed = 20251212; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const lat = (c) => { const g = new Float32Array(c * c); for (let i = 0; i < g.length; i++) g[i] = rnd(); return g; };
  const fbm = (c0, oct) => { // 可平铺的分形噪声，拉到 0–1
    const out = new Float32Array(N * N); let amp = 1;
    for (let o = 0, c = c0; o < oct; o++, c *= 2, amp *= 0.55) {
      const g = lat(c), k = c / N;
      for (let y = 0; y < N; y++) { const fy = y * k, y0 = fy | 0, y1 = (y0 + 1) % c, ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < N; x++) { const fx = x * k, x0 = fx | 0, x1 = (x0 + 1) % c, tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
          const a = g[y0 * c + x0], b = g[y0 * c + x1], d = g[y1 * c + x0], e = g[y1 * c + x1]; out[y * N + x] += amp * (a + (b - a) * sx + (d - a + (a - b - d + e) * sx) * sy); } }
    }
    let lo = 9, hi = -9; for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; } for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo); return out;
  };
  const w = lat(N), grain = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v += w[((y + j) & M) * N + ((x + i) & M)] * (2 - Math.abs(i)) * (2 - Math.abs(j)); grain[y * N + x] = clamp(0.5 + (v / 16 - 0.5) * 2.2, 0, 1); }
  const G = fbm(4, 6), B = fbm(3, 7), px = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { px[i * 4] = grain[i] * 255; px[i * 4 + 1] = G[i] * 255; px[i * 4 + 2] = B[i] * 255; px[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(px, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = MAX_ANISO; t.needsUpdate = true;
  return (_gunDet = t);
}
function gunFinishPatch(sh, F, hasMap) {
  const U = (v) => ({ value: v });
  Object.assign(sh.uniforms, { uGCol: U(new V3(...F.col)), uGB: U(new V3(F.base, F.lum, F.edge)), uGA: U(new V3(...F.amt)), uGR: U(new V3(...F.rough)),
    uGM: U(new THREE.Vector2(...(F.mask || [0.3, 0.6]))), uGE: U(new THREE.Vector2(...(F.edgeR || [0.22, 0.55]))), uGS: U(new THREE.Vector2(...(F.scr || [3, 0.6]))), uGScr: U(scratchRough) });
  const det = hasMap && F.det; // [贴图疏密（UV / 米）, 颗粒高度（微米）, 浮灰, 反光不匀]
  if (det) Object.assign(sh.uniforms, { uGDet: U(gunDetailTex()), uGD: U(new THREE.Vector4(1 / (det[0] * 0.07), det[1] * 1e-6, det[2], det[3])) });
  sh.fragmentShader = 'uniform vec3 uGCol, uGB, uGA, uGR; uniform vec2 uGM, uGE, uGS; uniform sampler2D uGScr;\n' + (det ? 'uniform sampler2D uGDet; uniform vec4 uGD;\n' : '') + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    float mk = ${F.all ? '1.0' : 'smoothstep(uGM.x, uGM.y, metalnessFactor)'};
    float edge = 0.0;
    #ifdef USE_NORMALMAP_TANGENTSPACE
      edge = smoothstep(uGE.x, uGE.y, length(mapN.xy / max(abs(normalScale), vec2(1e-3))));
    #endif
    float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 c = mix(diffuseColor.rgb, uGCol * clamp(uGB.x + lum * uGB.y, 0.0, 1.4), mk * uGA.x);
    diffuseColor.rgb = mix(c, uGCol * uGB.z, edge * mk * uGA.y);
    metalnessFactor = mix(metalnessFactor, 1.0, max(mk * uGA.z, edge * mk * uGA.y));
    float r = mix(roughnessFactor, roughnessFactor * uGR.x + uGR.y, mk);
    r = mix(r, uGR.z, edge * mk * uGA.y);
    ${hasMap ? 'float sc = texture2D(uGScr, vMapUv * uGS.x).g; r *= 1.0 + (sc - 0.5) * uGS.y * mk;' : ''}
    roughnessFactor = clamp(r, 0.06, 1.0);
    ${det ? `
    vec2 du = vMapUv * uGD.x;
    vec4 d0 = texture2D(uGDet, du), d1 = texture2D(uGDet, du * 0.23);
    float hx = texture2D(uGDet, du + dFdx(du)).r - d0.r, hy = texture2D(uGDet, du + dFdy(du)).r - d0.r;
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px);
    float dd = dot(px, r1);
    if (abs(dd) > 1e-14) normal = normalize(abs(dd) * normal - sign(dd) * uGD.y * (hx * r1 + hy * r2));
    roughnessFactor = clamp(roughnessFactor * (1.0 + (d1.g - 0.5) * 2.0 * uGD.w), 0.06, 1.0);
    float dust = smoothstep(0.42, 0.85, d1.b + (d0.r - 0.5) * 0.3) * uGD.z * (1.0 - edge);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.265, 0.21), dust); metalnessFactor *= 1.0 - dust; roughnessFactor = mix(roughnessFactor, 0.95, dust);` : ''}
  }`);
}
function vmLook() { // 按当前天气设置第一人称材质：反射强度；雨天枪身湿润（更光滑、颜色更深、反光更强）
  const W = wx.cur; if (!W) return;
  vmScene.traverse((o) => {
    if (!o.isMesh || o.isSprite) return;
    for (const m of [].concat(o.material)) if (m) vmMatSetup(m);
    if (!o.userData.vmShadowSet && o.material && o.material.isMeshStandardMaterial) { o.castShadow = o.receiveShadow = true; o.userData.vmShadowSet = true; }
  });
  const env = W.vmEnv || 1.15, wet = !!W.wet;
  for (const m of vmMats) {
    const d = m.userData.vmDry;
    if (d.cloth) { // 布料/手套淋湿：颜色变深、只略微光滑，不会像金属那样反光
      m.roughness = wet ? d.r * 0.95 : d.r;
      m.color.copy(d.c).multiplyScalar(wet ? 0.75 : 1);
      m.envMapIntensity = env * (wet ? 0.75 : 1);
    } else {         // 金属/塑料件淋湿：更光滑、颜色略深、反光更强（水膜）
      m.roughness = wet ? Math.max(0.1, d.r * 0.6) : d.r;
      m.color.copy(d.c).multiplyScalar(wet ? 0.85 : 1);
      m.envMapIntensity = env * (wet ? 1.35 : 1);
    }
  }
  vmRim.intensity = W.vmRim ?? 0.9; vmRim.color.set(W.vmRimCol ?? 0xd6e4ff);
}
function updateVMLight(dt) {
  if (!wx.cur) return;
  camera.updateMatrixWorld();
  vmEnvView.value.copy(camera.matrixWorldInverse);
  _vq.copy(camera.quaternion).invert();
  _vd.copy(SUN_DIR).applyQuaternion(_vq).lerp(VM_KEY, 0.35).normalize(); // 太阳在镜头坐标里的方向，掺一点固定主光，背光时枪也看得清
  vmSun.position.copy(vmSun.target.position).addScaledVector(_vd, 2);
  vmHemi.position.set(0, 1, 0).applyQuaternion(_vq); // 天光永远从“真正的上方”来：低头看地时枪的上表面仍然最亮
  if (G.running && elapsed >= vmLight.checkAt) { // 每 0.1 秒看一次：从眼睛朝太阳方向有没有被集装箱/船楼挡住
    vmLight.checkAt = elapsed + 0.1;
    vmLight.blocked = raycastWorld(_vo.copy(camera.position), SUN_DIR, 80).dist < 80;
  }
  vmLight.lit += ((vmLight.blocked ? 0.2 : 1) - vmLight.lit) * Math.min(1, dt * 5);
  vmSun.intensity = wx.cur.vmSunI * vmLight.lit;
}

// ---------- 后期光影（高画质）：环境光遮蔽 → 第一人称武器 → 泛光 → 色调映射 → 电影调色 → 抗锯齿 ----------
const post = (() => {
  try {
    const composer = new EffectComposer(renderer);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(innerWidth, innerHeight);
    // 环境光遮蔽（N8AO）：墙角、箱子缝、物体接地处自然变暗
    const ao = new N8AOPass(scene, camera, innerWidth, innerHeight);
    ao.configuration.aoRadius = 2.2;
    ao.configuration.distanceFalloff = 1.0;
    ao.configuration.intensity = 4.5;
    ao.configuration.halfRes = true;
    ao.configuration.gammaCorrection = false;
    ao.setQualityMode('Medium');
    // 不做“透明物体单独再画两遍场景”：那两遍各自还会重画一次影子，占了整帧近三分之一；透明物体（玻璃、烟）少，遮蔽差别看不出来
    ao.autoDetectTransparency = false; ao.configuration.transparencyAware = false;
    composer.addPass(ao);
    // 枪管热浪：连射后枪口上方的空气一抖一抖（屏幕空间扭曲，只在枪管发热时打开，平时不花这一遍）。
    // 1.8.0：挪到第一人称武器**之前**——枪口比瞄具、机瞄都远，热气在它们前面，只该扭后面的世界。原来枪画完再扭，开镜时红点镜 / 机瞄正好在枪口上方那一片里，
    // 镜框跟着变形（用户在 MP7 上看到的）。现在枪和镜子永远是清楚的，从镜片里看出去的景物照样微微抖。扭动也改成细碎的（原来是两个大正弦，墙边线鼓成果冻）
    const haze = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uC: { value: new THREE.Vector2(0.5, 0.3) }, uAmt: { value: 0 }, uS: { value: 1 }, uTime: { value: 0 }, uAsp: { value: innerWidth / innerHeight } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform vec2 uC; uniform float uAmt; uniform float uS; uniform float uTime; uniform float uAsp; varying vec2 vUv;
        float h2(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main(){
          vec2 d = (vUv - uC) / uS; d.x *= uAsp;
          float w = 0.02 + max(d.y, 0.0) * 0.32;
          float m = smoothstep(0.0, 0.08, d.y) * (1.0 - smoothstep(0.12, 0.3, d.y)) * exp(-d.x * d.x / (w * w)) * uAmt; // 从枪口上方一点才开始抖：贴着枪口就抖会把烟的根部抖歪
          vec2 uv = vUv;
          if (m > 0.002) {
            vec2 q = vec2(d.x * 46.0, d.y * 26.0 - uTime * 5.0);
            vec2 off = vec2(vn(q) + 0.5 * vn(q * 2.3 + 7.0), vn(q + 31.0) + 0.5 * vn(q * 2.1 + 53.0)) - 0.75;
            uv += off * vec2(1.0 / uAsp, 0.7) * 0.009 * m * uS;
          }
          gl_FragColor = texture2D(tDiffuse, uv);
        }`,
    });
    haze.enabled = false;
    composer.addPass(haze);
    // 第一人称武器叠在最上面（不吃环境光遮蔽，避免手臂发脏）
    class VMPass extends Pass {
      constructor() { super(); this.needsSwap = false; }
      render(r, writeBuffer, readBuffer) {
        const ac = r.autoClear; r.autoClear = false;
        r.setRenderTarget(readBuffer); r.clearDepth(); r.shadowMap.needsUpdate = true; r.render(vmScene, vmCam);
        r.autoClear = ac;
      }
    }
    const vm = new VMPass();
    composer.addPass(vm);
    // 泛光：只让很亮的地方（太阳反光、枪口火光）微微发光
    const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.5, 0.92);
    composer.addPass(bloom);
    bloom.separateOutput = true;
    // 电影调色：略降饱和、提对比、暗部偏青亮部偏暖、暗角、胶片颗粒
    const grade = new ShaderPass({
      uniforms: { toneMappingExposure:{value:1}, bloomMap:{value:null}, useBloom:{value:false}, tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) }, uHurt: { value: 0 }, uSat: { value: 0.8 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uVig: { value: 0.55 }, uCon: { value: 1.17 }, uShTint: { value: new THREE.Vector3(1, 1, 1) }, uHiTint: { value: new THREE.Vector3(1, 1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        #include <tonemapping_pars_fragment>
        uniform sampler2D bloomMap;
        uniform bool useBloom;
        uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; uniform float uHurt; uniform float uSat; uniform vec3 uTint; uniform float uVig; uniform float uCon; uniform vec3 uShTint; uniform vec3 uHiTint; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          if (useBloom) {
            vec4 glow = texture2D(bloomMap, vUv);
            c += glow.rgb * glow.a; // Same SRC_ALPHA, ONE blend as UnrealBloomPass.
          }
          c = sRGBTransferOETF(vec4(ACESFilmicToneMapping(c),1.)).rgb;
          c = (c - 0.5) * uCon + 0.5 - 0.012;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, uSat) * uTint;
          c *= mix(uShTint, uHiTint, smoothstep(0.15, 0.75, l));   // 照片感 P4：暗部 / 亮部分开偏色（晚霞：暗部偏紫蓝、亮部偏暖；其他天气都是 1）
          c += mix(vec3(-0.012, 0.006, 0.02), vec3(0.022, 0.008, -0.018), smoothstep(0.15, 0.85, l));
          vec2 d = vUv - 0.5; d.x *= uRes.x / uRes.y;
          float v = smoothstep(0.42, 1.05, length(d));
          c *= 1.0 - v * (uVig + uHurt * 0.4);
          c = mix(c, vec3(l * 1.1, l * 0.25, l * 0.2), v * uHurt * 0.7);
          float n = fract(sin(dot(floor(vUv * uRes) + fract(uTime * 7.31) * 113.0, vec2(12.9898, 78.233))) * 43758.5453);
          c += (n - 0.5) * 0.022;
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }`,
    });
    grade.material.toneMapped = false;
    composer.addPass(grade);
    const pr = renderer.getPixelRatio();
    const smaa = new SMAAPass(innerWidth * pr, innerHeight * pr);
    composer.addPass(smaa);
    return { composer, ao, vm, haze, bloom, grade, smaa };
  } catch (e) { console.warn('后期光影初始化失败，用普通画质', e); return null; }
})();
function renderFrame() {
  if (ARM.open && !G.running) { armRender(); return; } // 主菜单里开着仓库：只画展示台
  if (G.running && FP.ready && !warmFx.done) warmFx();
  renderMain();
  if (ARM.open) armRender();
}
// The sun's orthographic projection is fixed in world space. Camera turns do
// not move it. Invalidate on light, mode, caster motion and shadow map changes.
const sunCache = { at:-1, pos:new V3(), actor:new V3(), mode:null, visible:false };
function needSunUpdate() {
  const now=performance.now(), visible=!!op.model?.root.visible;
  const changed=!sun.shadow.map || sunCache.mode!==G.mode || !sun.position.equals(sunCache.pos)
    || visible!==sunCache.visible || (visible && op.pos.distanceToSquared(sunCache.actor)>.12**2);
  if(!changed && now-sunCache.at<48)return false;
  sunCache.at=now;
  sunCache.mode=G.mode;
  sunCache.visible=visible;
  sunCache.pos.copy(sun.position);
  sunCache.actor.copy(op.pos);
  return true;
}
function renderMain() {
  if (G.running && FP.ready) {blackSteel?.pose(); fpArmsSync();blackSteel?.preview();}
  // 每帧只算一次整棵场景的矩阵、只画一次影子（后期链里主场景会被渲染好几次，默认每次都重算重画）
  scene.updateMatrixWorld();
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = needSunUpdate();
  if (farView) renderFar();
  const vc = window.__ddVmCam; // 自动检查用：第一人称特写（换个角度看手和枪，坐标是眼睛坐标；平时没有这个变量）
  if (vc) { vmCam.position.set(...vc.p); vmCam.lookAt(...vc.l); if (vc.fov) { vmCam.fov = vc.fov; vmCam.updateProjectionMatrix(); } vmCam.updateMatrixWorld(); }
  try {
    if (waterSurf && _waterErr < 3) { try { waterSurf.update(_waterDt, wx.cur); } catch (e) { if (++_waterErr === 1) console.warn('河面倒影出错', e); } _waterDt = 0; }
    renderMainInner();
  } finally {
    blackSteel?.restoreGrip();
    renderer.shadowMap.autoUpdate = true;
    if (vc) { vmCam.position.set(0, 0, 0); vmCam.quaternion.identity(); vmCam.updateMatrixWorld(); }
  }
}
// 远景先画进一张线性 HDR 图（和画布同像素、4 倍多重采样），当主场景背景：低画质直接画、高画质 N8AO 在背景处深度 = 1 不加遮蔽，
// 色调映射 / 调色 / 泛光都和主场景一起走
const _farSz = new THREE.Vector2();
const farCache = { view:new THREE.Matrix4(), proj:new THREE.Matrix4(), at:-1 };
function renderFar() {
  renderer.getDrawingBufferSize(_farSz);
  // Render the distant skyline at a bounded resolution. Main geometry and HUD stay sharp.
  const ratio = settings.quality === 'hi' ? .84 : .72;
  _farSz.set(Math.ceil(_farSz.x*ratio), Math.ceil(_farSz.y*ratio));
  const smp = settings.quality === 'hi' ? 4 : 0;
  if (farRT && farRT.samples !== smp) { farRT.dispose(); farRT = null; }
  if (!farRT) farRT = new THREE.WebGLRenderTarget(_farSz.x, _farSz.y, { type: THREE.HalfFloatType, samples: smp });
  else if (farRT.width !== _farSz.x || farRT.height !== _farSz.y) farRT.setSize(_farSz.x, _farSz.y);
  camera.updateMatrixWorld();
  const now=performance.now();
  if(farCache.target===farRT && farCache.version===farRT.texture.version &&
     farCache.width===farRT.width && farCache.height===farRT.height &&
     farCache.weather===wx.cur && farCache.flash===wx.flash &&
     farCache.view.equals(camera.matrixWorld) && farCache.proj.equals(camera.projectionMatrix) &&
     now-farCache.at<90) return;
  farView.sync(); farView.render(renderer, farRT);
  farCache.view.copy(camera.matrixWorld);
  farCache.proj.copy(camera.projectionMatrix);
  farCache.target=farRT; farCache.version=farRT.texture.version;
  farCache.width=farRT.width; farCache.height=farRT.height;
  farCache.at=now; farCache.weather=wx.cur; farCache.flash=wx.flash;
  scene.background = farRT.texture;
}
function renderMainInner() {
  if (settings.hq && post) {
    hemi.intensity = wx.cur.hemiI * 0.67 + wx.flash * 2.2;
    post.vm.enabled = G.running;
    const grade=post.grade.uniforms;
    grade.toneMappingExposure.value=renderer.toneMappingExposure;
    grade.useBloom.value=post.bloom.enabled;
    grade.bloomMap.value=post.bloom.enabled ? post.bloom.renderTargetsHorizontal[0].texture : null;
    grade.uTime.value = elapsed;
    post.grade.uniforms.uHurt.value = G.running && me.alive ? clamp((45 - me.hp) / 45, 0, 1) : 0;
    renderer.autoClear = true;
    post.composer.render();
    renderer.autoClear = false;
    return;
  }
  hemi.intensity = wx.cur.hemiI + wx.flash * 2.2;
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(scene, camera);
  if (G.running) { renderer.clearDepth(); renderer.shadowMap.needsUpdate = true; renderer.render(vmScene, vmCam); }
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  if (post) { post.composer.setSize(innerWidth, innerHeight); post.ao.setSize(innerWidth, innerHeight); post.grade.uniforms.uRes.value.set(innerWidth, innerHeight); }
  camera.aspect = vmCam.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  vmCam.updateProjectionMatrix();
});

// ---------- 画质三档 ----------
// 高 = 全部后期 + 4096 阴影；中 = 保留调色 / 抗锯齿 / 简化的环境遮蔽，关泛光，分辨率和阴影降一档；低 = 不走后期
const dynRes = { pr: 0, slow: 0, fast: 0, holdUntil: 0 };
const QUALITY = {
  hi: { pr: 1.5, shadow: 4096, post: true, ao: 'Medium', bloom: true, name: '高' },
  mid: { pr: 1.125, shadow: 2048, post: true, ao: 'Performance', bloom: false, name: '中' },
  lo: { pr: 1, shadow: 1024, post: false, name: '低' },
};
function applyQuality(q) {
  const c = QUALITY[q] || QUALITY.hi;
  settings.quality = QUALITY[q] ? q : 'hi'; settings.hq = c.post;
  dynRes.pr = 0; dynRes.slow = dynRes.fast = 0;
  setRenderPr(Math.min(window.devicePixelRatio || 1, c.pr));
  if (post) {
    if (c.ao) { try { post.ao.setQualityMode(c.ao); } catch (e) { post.ao.setQualityMode('Low'); } }
    post.bloom.enabled = !!c.bloom;
  }
  try { if (scenery) scenery.setQuality(settings.quality); } catch (e) { /* 启动时风景还没建好 */ }
  if (farView) farView.setQuality(settings.quality);
  sunCache.mode=null; farCache.target=null;
  if (waterSurf) waterSurf.setQuality(settings.quality);
  vmSun.castShadow = settings.quality !== 'lo'; // 低画质关掉枪身自阴影
  if (sun.shadow.mapSize.x !== c.shadow) {
    sun.shadow.mapSize.set(c.shadow, c.shadow);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
}
function setRenderPr(pr) {
  renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight);
  if (post) { post.composer.setPixelRatio(pr); post.ao.setSize(innerWidth, innerHeight); }
}
// 动态分辨率：对局里持续掉到 52 帧以下，就把渲染分辨率降一档（每档 0.125 倍，最低 1 倍，界面不受影响）；
// 稳在 57 帧以上 4 秒再升回去，直到画质设定的上限。刚降过的 8 秒内不升，避免来回跳
function tickDynRes(raw) {
  if (!G.running || document.hidden || raw > 0.25 || settings.dynRes === false) return;
  const c = QUALITY[settings.quality] || QUALITY.hi, maxPr = Math.min(window.devicePixelRatio || 1, c.pr), minPr = Math.min(maxPr, settings.quality === 'hi' ? 1 : .875);
  if (!dynRes.pr) dynRes.pr = maxPr;
  if (raw > 1 / 52) { dynRes.slow += raw; dynRes.fast = 0; }
  else { dynRes.slow = Math.max(0, dynRes.slow - raw * 0.5); if (raw < 1 / 57) dynRes.fast += raw; }
  let to = 0;
  if (dynRes.slow > 1 && dynRes.pr > minPr) { to = Math.max(minPr, dynRes.pr - 0.125); dynRes.holdUntil = elapsed + 8; }
  else if (dynRes.fast > 4 && dynRes.pr < maxPr && elapsed > dynRes.holdUntil) { to = Math.min(maxPr, dynRes.pr + 0.125); dynRes.holdUntil = elapsed + 4; }
  if (to) { dynRes.pr = to; dynRes.slow = dynRes.fast = 0; setRenderPr(to); }
}
// 大厅是静态的，首次进场后才采样。只在两处画质设置显示本次结果，避免挡住交火 HUD。
const autoQ = { on: false, t: 0, n: 0 };
function qualityNote(text) {
  for (const el of document.querySelectorAll('.qualityLabel span')) el.textContent = text;
}
function startAutoQuality() {
  autoQ.on = true; autoQ.t = -1.5; autoQ.n = 0;
  qualityNote('首局自动选择，也可手动调整');
}
function tickAutoQuality(raw) {
  if (!autoQ.on || document.hidden || raw > 0.25) return; // 切到后台或偶发卡顿的那一帧不算
  autoQ.t += raw; if (autoQ.t < 0) return;
  autoQ.n++;
  if (autoQ.t < 3) return;
  const fps = autoQ.n / autoQ.t, q = settings.quality;
  if (fps < 42 && q !== 'lo') { setQuality(q === 'hi' ? 'mid' : 'lo'); autoQ.t = -1; autoQ.n = 0; return; }
  autoQ.on = false; settings.qAuto = true; saveSettings();
  qualityNote(`自动选择 · 采样约 ${Math.round(fps)} FPS`);
}
function setQuality(q, manual) {
  applyQuality(q);
  if (manual) { autoQ.on = false; settings.qAuto = true; qualityNote(''); }
  saveSettings();
  for (const id of ['inHq', 'inHq2']) { const el = $(id); if (el) el.value = settings.quality; }
}
let toastTimer = 0;
function toast(msg, ms = 5000) {
  const t = $('toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- 光照：傍晚偏暖的阳光 ----------
const SUN_DIR = new V3(0.476, 0.809, 0.346).normalize(); // 与天空照片里太阳的方向一致
const hemi = new THREE.HemisphereLight(0xd6e4f0, 0x5a5040, 0.45); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3e2, 3.2);
sun.position.copy(SUN_DIR).multiplyScalar(80);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const sc = sun.shadow.camera;
sc.left = -62; sc.right = 62; sc.top = 62; sc.bottom = -62; sc.near = 10; sc.far = 200;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(sun.target);

// =====================================================================
// 程序生成贴图
// =====================================================================
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = MAX_ANISO;
  return t;
}
function speckle(g, w, h, n, alpha, colors, size = 3) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = Math.random() * alpha;
    g.fillStyle = colors[i % colors.length];
    const s = Math.random() * size + 0.5;
    g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
  g.globalAlpha = 1;
}
function blotches(g, w, h, n, color, rmin, rmax) {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = rand(rmin, rmax);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
function streaks(g, w, h, n, color) { // 雨水锈迹往下流
  g.strokeStyle = color;
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h * 0.6;
    g.globalAlpha = Math.random() * 0.35;
    g.lineWidth = rand(1, 3);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + rand(-3, 3), y + rand(20, 120)); g.stroke();
  }
  g.globalAlpha = 1;
}
const shade = (hex, f) => {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return '#' + c.getHexString();
};

// 集装箱：长边（瓦楞）、端面（箱门）、顶面
// 低饱和、偏亮的统一配色（暖灰 / 灰蓝 / 褪色铁锈 / 灰绿 / 浅灰）：不抢眼，背光面也不会黑成一片，人站在前面看得清
const CONTAINER_COLORS = [0x948d82, 0x75848c, 0x8c6b5c, 0x7b8471, 0xa9a69d];
const BRANDS = ['NORDA', 'KAIRO', 'SEALINE', 'ATLAS', 'MERIDA', 'ORCA', 'TIDEWAY', 'BOREAL'];
function containerSideTex(hex, brand) { // 侧面：框梁和角柱已经是真模型了，贴图只管漆面、字和锈
  return canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = shade(hex, 1); g.fillRect(0, 0, w, h);
    blotches(g, w, h, 25, 'rgba(255,255,255,.05)', 30, 120); // 褪色不均
    blotches(g, w, h, 18, 'rgba(0,0,0,.07)', 40, 140);
    g.font = 'bold 64px Arial'; g.fillStyle = 'rgba(240,240,235,.85)';
    g.fillText(brand, 70, 110);
    g.font = 'bold 22px Arial'; g.fillStyle = 'rgba(240,240,235,.7)';
    g.fillText(brand.slice(0, 3) + 'U ' + ((Math.random() * 900000 + 100000) | 0) + ' ' + ((Math.random() * 9) | 0), 72, 150);
    g.font = 'bold 16px Arial'; g.fillStyle = 'rgba(240,240,235,.55)';
    g.fillText('22G1', 72, 174);
    blotches(g, w, h, 30, 'rgba(90,45,20,.35)', 6, 30);
    const gr = g.createLinearGradient(0, h * 0.75, 0, h); // 底部被溅脏
    gr.addColorStop(0, 'rgba(40,25,15,0)'); gr.addColorStop(1, 'rgba(40,25,15,.35)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    streaks(g, w, h, 120, '#4a2a14');
    speckle(g, w, h, 2500, 0.25, ['#000', '#fff', '#5a3010']);
  });
}
function containerDoorTex(hex, brand) { // 门端：门缝、铭牌、箱号；锁杆和门铰是真模型
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = shade(hex, 0.95); g.fillRect(0, 0, w, h);
    for (let x = 6; x < w; x += 21) { g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(x, 0, 9, h); } // 门板的竖向压筋
    g.fillStyle = 'rgba(15,10,8,.85)'; g.fillRect(w / 2 - 2, 0, 4, h);                              // 门缝
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(w / 2 - 5, 0, 2, h); g.fillRect(w / 2 + 3, 0, 2, h);  // 密封条
    g.font = 'bold 15px Arial'; g.fillStyle = 'rgba(240,240,235,.8)';
    g.fillText(brand.slice(0, 3) + 'U ' + ((Math.random() * 900000 + 100000) | 0), 150, 34);
    g.font = 'bold 9px Arial'; g.fillStyle = 'rgba(240,240,235,.65)';
    ['MAX GR 30480 KG', 'TARE   2230 KG', 'NET   28250 KG', 'CU.CAP 33.2 CU.M'].forEach((t, i) => g.fillText(t, 150, 150 + i * 12));
    g.fillStyle = '#b9b9b0'; g.fillRect(150, 112, 44, 26); g.strokeStyle = 'rgba(0,0,0,.5)'; g.strokeRect(150, 112, 44, 26); // 安全铭牌
    blotches(g, w, h, 12, 'rgba(90,45,20,.35)', 5, 20);
    streaks(g, w, h, 40, '#4a2a14');
    speckle(g, w, h, 800, 0.25, ['#000', '#fff']);
  });
}
function containerEndTex(hex) { // 前端墙：瓦楞靠法线贴图
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = shade(hex, 0.95); g.fillRect(0, 0, w, h);
    blotches(g, w, h, 12, 'rgba(90,45,20,.35)', 5, 20);
    blotches(g, w, h, 8, 'rgba(255,255,255,.05)', 20, 60);
    streaks(g, w, h, 40, '#4a2a14');
    speckle(g, w, h, 800, 0.25, ['#000', '#fff']);
  });
}
function containerTopTex(hex) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = shade(hex, 0.7); g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { g.fillStyle = shade(hex, 0.6); g.fillRect(0, y, w, 3); }
    blotches(g, w, h, 20, 'rgba(60,35,20,.45)', 8, 40);
    speckle(g, w, h, 1500, 0.3, ['#000', '#3a2a1a']);
  });
}
// ---------- 真实 PBR 贴图（Poly Haven, CC0） ----------
const texLoader = new THREE.TextureLoader();
function pbr(name, { rx = 1, ry = 1, channel = 0, color = true } = {}) {
  const ld = (suffix, srgb) => {
    const t = texLoader.load(`assets/tex/${name}_${suffix}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = MAX_ANISO; t.channel = channel;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const o = { normalMap: ld('nor', false), roughnessMap: ld('rough', false) };
  if (color) o.map = ld('diff', true);
  return o;
}
// 第二套 UV（按真实尺寸平铺），给法线/粗糙度贴图用；第一套 UV 留给刷字的颜色贴图
function addWorldUV1(geo, w, h, d, s) {
  const uv = geo.attributes.uv, uv1 = uv.clone();
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv1.setXY(k, uv.getX(k) * dims[f][0] / s, uv.getY(k) * dims[f][1] / s);
  }
  geo.setAttribute('uv1', uv1);
  return geo;
}
// Megascans「Scratched Painted Metal」的粗糙度：漆面上细密的划痕，用在吊机和黄色钢构上
const scratchRough = (() => { const t = texLoader.load('assets/tex/ms_scratch_rough.jpg'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; return t; })();
// 扫描细节层：程序画的颜色贴图（字、焊缝、锈水）保留，按世界坐标（三向投影，不依赖模型 UV）再乘一层 Megascans 实拍贴图的明暗起伏
// 细节贴图按原始编码读（不转线性），除以它的平均值 → 只改变明暗分布、整体亮度不变；keep=0 只用明暗，1 连颜色一起
const msDetailTex = {};
function msDetail(name) {
  if (msDetailTex[name]) return msDetailTex[name];
  const t = texLoader.load(`assets/tex/${name}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO;
  return (msDetailTex[name] = t);
}
const MS_MEAN = { ms_paint_diff: 0.57, ms_deck_diff: 0.43, ms_concrete_diff: 0.35, ms_rock_diff: 0.335 };
function scanDetail(m, name, { s = 2, amt = 0.6, keep = 0 } = {}) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSdTex = { value: msDetail(name) }; sh.uniforms.uSd = { value: new THREE.Vector4(1 / s, amt, 1 / (MS_MEAN[name] || 0.5), keep) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSdW;\nvarying vec3 vSdN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSdW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSdN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSdW;\nvarying vec3 vSdN;\nuniform sampler2D uSdTex;\nuniform vec4 uSd;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 sa = abs(vSdN); vec2 sp = sa.y > max(sa.x, sa.z) ? vSdW.xz : (sa.x > sa.z ? vSdW.zy : vSdW.xy);
        vec3 st = texture2D(uSdTex, sp * uSd.x).rgb * uSd.z;
        vec3 sd = mix(vec3(dot(st, vec3(0.299, 0.587, 0.114))), st, uSd.w);
        diffuseColor.rgb *= mix(vec3(1.0), clamp(sd, 0.0, 2.0), uSd.y); }`);
  };
  m.customProgramCacheKey = () => 'scanDetail';
  m.needsUpdate = true;
  return m;
}
// 集装箱端墙、箱门的瓦楞：Megascans「Corrugated Metal Sheet」（原图横向瓦楞，转成竖向；一张 = 宽 1 米 × 高 2 米）
const ribMaps = pbr('ms_corr', { channel: 1, color: false, rx: 2, ry: 1 });
const rustMaps1 = pbr('ms_deck', { channel: 1, color: false }); // 集装箱表面：掉漆、锈斑的凹凸（Megascans 实物扫描）
const containerMatCache = {};
// 框架零件（角柱、框梁、锁杆、门铰）共用的脏旧漆面，颜色按箱子来
const grimeTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 30, 'rgba(0,0,0,.12)', 10, 50);
  blotches(g, w, h, 40, 'rgba(110,55,20,.45)', 3, 16);
  streaks(g, w, h, 60, '#6a3a1a');
  speckle(g, w, h, 1500, 0.3, ['#000', '#7a4a2a']);
});
const rustNor0 = pbr('ms_deck', { color: false });
const frameMatCache = {};
function containerFrameMat(ci) {
  if (frameMatCache[ci]) return frameMatCache[ci];
  const hex = CONTAINER_COLORS[ci % CONTAINER_COLORS.length];
  return (frameMatCache[ci] = scanDetail(new THREE.MeshStandardMaterial({ map: grimeTex, ...rustNor0, color: new THREE.Color(hex).multiplyScalar(0.85), roughness: 0.95, metalness: 0.2, normalScale: new THREE.Vector2(0.8, 0.8) }), 'ms_deck_diff', { s: 1.5, amt: 0.5 }));
}
function containerMat(ci, len) {
  const key = ci + '_' + len;
  if (containerMatCache[key]) return containerMatCache[key];
  const hex = CONTAINER_COLORS[ci % CONTAINER_COLORS.length], brand = BRANDS[ci % BRANDS.length];
  const mk = (map, maps, ns = 1.7) => scanDetail(new THREE.MeshStandardMaterial({ map, ...maps, roughness: 1, metalness: 0.15, normalScale: new THREE.Vector2(ns, ns) }), 'ms_deck_diff', { s: 2.5, amt: 0.55 });
  return (containerMatCache[key] = {
    side: mk(containerSideTex(hex, brand), rustMaps1, 0.7), // 侧面瓦楞是真几何，法线只加锈
    door: mk(containerDoorTex(hex, brand), ribMaps, 1.2),
    end: mk(containerEndTex(hex), ribMaps),
    top: mk(containerTopTex(hex), rustMaps1),
    frame: containerFrameMat(ci),
  });
}

const deckTex = canvasTex(512, 512, (g, w, h) => { // 甲板钢板：墨绿漆 + 磨损
  g.fillStyle = '#4b5a4f'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 40, 'rgba(30,40,34,.2)', 20, 80);
  blotches(g, w, h, 40, 'rgba(120,120,105,.25)', 10, 50);
  blotches(g, w, h, 25, 'rgba(110,60,30,.3)', 5, 25);
  g.strokeStyle = 'rgba(20,25,22,.8)'; g.lineWidth = 3;
  g.strokeRect(1, 1, w - 2, h - 2);
  g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke();
  g.fillStyle = 'rgba(15,18,16,.7)';
  for (let i = 8; i < w; i += 32) { g.fillRect(i, 4, 3, 3); g.fillRect(i, h - 7, 3, 3); }
  speckle(g, w, h, 6000, 0.25, ['#000', '#9a9a8a', '#2a3a30']);
});
const deckMat = new THREE.MeshStandardMaterial({ ...pbr('ms_deck', { rx: 2, ry: 2 }), color: 0xb4b8ba, roughness: 1, metalness: 0.35 }); // 甲板：Megascans 实物扫描的旧漆钢板（掉漆、锈斑、划痕），每 1.5 米重复一次
// 甲板细节（只改画面，不影响碰撞）：灰钢板漆、：舱盖板接缝、从缝里渗出来的锈、大片污渍、两边的黄色安全线
deckMat.onBeforeCompile = (sh) => {
  sh.uniforms.uDeckNoise = { value: seaNormTex };
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vDeckW;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDeckW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vDeckW;\nuniform sampler2D uDeckNoise;')
    .replace('#include <map_fragment>', `
      #ifdef USE_MAP
      { // 打散重复：同一张扫描贴图按两种尺度、错开位置各采一次，用低频噪声在两者之间过渡，掉漆斑点不再一格一格地重复
        vec4 tA = texture2D(map, vMapUv), tB = texture2D(map, vMapUv.yx * 0.43 + vec2(0.37, 0.71));
        float bw = smoothstep(0.3, 0.7, texture2D(uDeckNoise, vDeckW.xz / 7.3 + 0.19).a);
        vec4 t = mix(tA, tB, bw);
        vec3 tc = mix(vec3(dot(t.rgb, vec3(0.333))), t.rgb, 0.75);
        diffuseColor.rgb *= mix(vec3(0.15), tc, 0.55); // 掉漆露底的深色斑块反差收一半，近看不再像一串脚印
      }
      #endif
      float deckRust = 0.0;
      { // 甲板漆从墨绿改成中性的灰钢板色（带一点点冷调）：不和迷彩、集装箱撞色，人站在上面更显眼
        float dl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(vec3(dl), diffuseColor.rgb, 0.12) * vec3(0.97, 1.0, 1.05) * 1.18;
      }
      {
        vec2 p = vDeckW.xz;
        float n1 = texture2D(uDeckNoise, p / 23.0).a, n2 = texture2D(uDeckNoise, p / 6.1 + 0.37).a, n3 = texture2D(uDeckNoise, p / 1.7 + 0.71).a;
        float inHold = step(abs(p.y), 44.0);
        // 接缝：横向每 11 米一道（z = ±5.5、±16.5…），中线一道纵缝，两侧舱口边各一道
        float seamD = mix(9.0, min(abs(mod(p.y, 11.0) - 5.5), min(abs(p.x), abs(abs(p.x) - 11.5))), inHold);
        float seam = 1.0 - smoothstep(0.015, 0.05, seamD);
        float bevel = smoothstep(0.05, 0.08, seamD) * (1.0 - smoothstep(0.08, 0.15, seamD));
        // 锈：大块斑 + 沿接缝渗出的锈
        deckRust = clamp(smoothstep(0.6, 0.82, n1 * 0.6 + n2 * 0.4) + exp(-seamD * 4.0) * smoothstep(0.35, 0.75, n2 * 0.5 + n3 * 0.5) * 0.85, 0.0, 1.0);
        vec3 rust = mix(vec3(0.20, 0.09, 0.04), vec3(0.40, 0.19, 0.07), n3);
        diffuseColor.rgb = mix(diffuseColor.rgb, rust, deckRust * 0.7);
        diffuseColor.rgb *= 0.8 + 0.32 * n1; // 低频深浅，像被踩脏、晒褪色
        float yl = (1.0 - smoothstep(0.1, 0.13, abs(abs(p.x) - 13.3))) * inHold;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.45, 0.08) * (0.7 + 0.3 * n3), yl * (1.0 - deckRust * 0.7));
        diffuseColor.rgb *= 1.0 - seam * 0.75;
        diffuseColor.rgb += bevel * 0.035;
      }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 1.0, deckRust);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - deckRust * 0.8;');
};

const paintTex = canvasTex(256, 256, (g, w, h) => { // 船舱外墙：旧白漆
  g.fillStyle = '#dcdad2'; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h);
  blotches(g, w, h, 8, 'rgba(140,130,110,.12)', 10, 40);
  streaks(g, w, h, 25, '#8a6a4a');
  speckle(g, w, h, 800, 0.12, ['#000', '#888']);
});
const paintMat = scanDetail(new THREE.MeshStandardMaterial({ map: paintTex, ...pbr('ms_paint', { color: false }), normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.85, metalness: 0.1 }), 'ms_paint_diff', { s: 2, amt: 0.7 }); // 白漆舱壁：Megascans 漆面钢板的凹凸、粗糙度和明暗

const crateTex = canvasTex(256, 256, (g, w, h) => { // 木箱
  g.fillStyle = '#8a6a42'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 32) {
    g.fillStyle = shade(0x8a6a42, rand(0.8, 1.1)); g.fillRect(0, y, w, 30);
    g.fillStyle = 'rgba(40,25,10,.6)'; g.fillRect(0, y + 30, w, 2);
  }
  g.fillStyle = '#6d5030';
  g.fillRect(0, 0, w, 22); g.fillRect(0, h - 22, w, 22); g.fillRect(0, 0, 22, h); g.fillRect(w - 22, 0, 22, h);
  g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.fillRect(-170, -11, 340, 22); g.restore();
  g.font = 'bold 22px Arial'; g.fillStyle = 'rgba(20,10,0,.55)'; g.fillText('FRAGILE', 80, 70);
  speckle(g, w, h, 1200, 0.3, ['#000', '#c9a070']);
});
const crateMat = new THREE.MeshStandardMaterial({ ...pbr('ms_wood', { rx: 0.6, ry: 0.6 }), roughness: 1, color: 0xd9c8ae }); // 木箱（底色已在贴图里调成偏黄的旧松木）：Megascans 风化木板（扫描面积 2×2 米）

const steelTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#6b7075'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 10, 'rgba(110,60,30,.35)', 5, 20);
  speckle(g, w, h, 600, 0.3, ['#000', '#aaa']);
});
const steelMat = new THREE.MeshStandardMaterial({ ...pbr('ms_paint'), color: 0xc4c8ca, roughness: 1, metalness: 0.45 }); // 钢墙、顶棚：Megascans 带焊缝的漆面钢板
const yellowMat = new THREE.MeshStandardMaterial({ color: 0xd9a51c, ...pbr('ms_deck', { color: false }), roughnessMap: scratchRough, roughness: 0.9, metalness: 0.3 });
const hullTex = canvasTex(512, 512, (g, w, h) => { // 船身：上黑下红
  g.fillStyle = '#1d1f22'; g.fillRect(0, 0, w, h * 0.55);
  g.fillStyle = '#e8e4d8'; g.fillRect(0, h * 0.55, w, 10);
  g.fillStyle = '#8c2a22'; g.fillRect(0, h * 0.55 + 10, w, h);
  streaks(g, w, h, 160, '#5a3a20');
  blotches(g, w, h, 30, 'rgba(110,60,30,.3)', 10, 40);
  speckle(g, w, h, 3000, 0.2, ['#000', '#888']);
});
const hullMat = scanDetail(new THREE.MeshStandardMaterial({ map: hullTex, normalMap: pbr('ms_deck', { color: false, rx: 3, ry: 3 }).normalMap, roughness: 0.75, metalness: 0.2 }), 'ms_deck_diff', { s: 3, amt: 0.5 });
const windowTex = canvasTex(256, 128, (g, w, h) => {
  g.fillStyle = '#d8d6cc'; g.fillRect(0, 0, w, h);
  for (let x = 16; x < w; x += 60) {
    const gr = g.createLinearGradient(0, 30, 0, 80);
    gr.addColorStop(0, '#2a3a48'); gr.addColorStop(1, '#6a8aa0');
    g.fillStyle = '#555'; g.fillRect(x - 3, 27, 46, 56);
    g.fillStyle = gr; g.fillRect(x, 30, 40, 50);
  }
  streaks(g, w, h, 30, '#6a4a2a');
});
const windowMat = new THREE.MeshStandardMaterial({ map: windowTex, roughness: 0.5, metalness: 0.2 });

// 让贴图按“世界尺寸”平铺，而不是每个面拉伸
function worldUVBox(w, h, d, s = 2) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // px nx py ny pz nz
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] / s, uv.getY(k) * dims[f][1] / s);
  }
  return geo;
}

// =====================================================================
// 地图（原创布局）
//   船尾 = 蓝方出生（z 负方向），船头 = 红方出生（z 正方向）
//   整张图中心对称：(x, z) -> (-x, -z)，两边公平
// =====================================================================
const solids = [];   // 碰撞盒 THREE.Box3
const shootables = []; // 能挡子弹的盒子（同 solids）
const MAP = { ...resolveMap() };
// 照片感 P4：空气透视（只在水乡打，页面载入时地图就定了，补丁打在任何材质编译之前）。换掉雾的四个着色器块：
// 系数 = water_data.js 的 aerialFog（d = 到相机的真实距离，起点 = fogNear，密度 = 1 / (fogFar − fogNear) —— far 设成 起点 + 1/密度，N8AO 拿 near / far 做
// smoothstep 淡出雾里的 AO，far < near 会出 NaN（天空发黑）；主场景 / 远景层各自在 applyWeather 里设）；
// 雾色朝太阳方向混 sunCol：权重 sunMix · max(dot(视线, 太阳), 0)^sunPow。自定义着色器（地面细节、海、远处的水、河面）都 include 了 fog_vertex，一起生效
let AERIAL_ON = false;
function aerialPatch(P, sd) {
  const C = THREE.ShaderChunk, sc = new THREE.Color(P.sunCol), f = (x) => (+x).toFixed(5);
  C.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying float vFogDepth;\n\tvarying vec3 vFogDir;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\tvFogDir = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n#endif';
  C.fog_pars_fragment = '#ifdef USE_FOG\n\tuniform vec3 fogColor;\n\tvarying float vFogDepth;\n\tvarying vec3 vFogDir;\n\t#ifdef FOG_EXP2\n\t\tuniform float fogDensity;\n\t#else\n\t\tuniform float fogNear;\n\t\tuniform float fogFar;\n\t#endif\n#endif';
  C.fog_fragment = `#ifdef USE_FOG
	// AERIAL（照片感 P4）
	float aerD = length( vFogDir );
	float fogFactor = aerD <= fogNear ? 0.0 : 1.0 - exp( - ( aerD - fogNear ) / max( fogFar - fogNear, 1e-3 ) );   // 密度 = 1 / (far − near)
	float aerS = ${f(P.sunMix)} * pow( max( dot( vFogDir / max( aerD, 1e-4 ), vec3( ${f(sd[0])}, ${f(sd[1])}, ${f(sd[2])} ) ), 0.0 ), ${f(P.sunPow)} );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, mix( fogColor, vec3( ${f(sc.r)}, ${f(sc.g)}, ${f(sc.b)} ), aerS ), fogFactor );
#endif`;
  AERIAL_ON = true;
}
if (MAP.id === 'water' && SUNSET.aerial) aerialPatch(SUNSET.aerial, new V3(...bearingToDir(SUNSET.sunBearingDeg, SUNSET.sunElevDeg)).normalize().toArray());
const LAYOUT_MAP = true, TEST_MAP = MAP.id;
// 1.8.0 水乡样板段：精模只盖住 SLICE（和它转 180° 的那块），其余还是灰盒子。判定 = 盒子中心落在里面（外扩 SLICE_M），
// 和 工具/水乡精模/build_water.py 的 in_slice 一模一样（两边一起改）。SLICE = null（铺满后）= 全交给精模
const WATER_SLICE = MAP.id === 'water' ? SLICE : null, SLICE_M = 0.25;
function sliceHidden(b) {
  if (!WATER_SLICE) return false;
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, S = WATER_SLICE, M = SLICE_M;
  const inR = (x, z) => x >= S.x0 - M && x <= S.x1 + M && z >= S.z0 - M && z <= S.z1 + M;
  return inR(cx, cz) || inR(-cx, -cz);
}
const LAYOUT = buildCnMap(MAP.id);
installTownFog(THREE.ShaderChunk);
const WADE = MAP.id === 'water' || !!(LAYOUT && LAYOUT.water);   // 1.8.0：蹚水 / 水面弹着在水乡生效（water_rules.js）；2026-12-12 测试图带 water 字段（水乡 v2 灰盒子）也生效
if (LAYOUT && LAYOUT.water) setWaterAreas(LAYOUT.water); // 测试图挂自己的几块水面（主河 + 两条支河）；正式水乡不带这个字段，只认 RIVER.inner
if (LAYOUT) { const b = LAYOUT.bounds; MAP.halfW = Math.max(-b.x0, b.x1); MAP.halfL = Math.max(-b.z0, b.z1); } // 双塔：halfW 对 x（110 米长边），halfL 对 z

// 对战用的掩体（集装箱、木箱、道具）：靶场模式里藏起来、去掉碰撞，离开时放回去
const ARENA = { objs: [], solids: [], hidden: false };
function setArena(on) {
  if (ARENA.hidden === !on && !(RANGE.built && RANGE.group.visible === on)) return;
  ARENA.hidden = !on;
  for (const o of ARENA.objs) o.visible = on;
  const set = new Set(ARENA.solids);
  for (let i = solids.length - 1; i >= 0; i--) if (set.has(solids[i])) solids.splice(i, 1);
  if (on) solids.push(...ARENA.solids);
  // 靶场楼板（20×70 米，x≈140）：只在靶场模式（on === false）里有网格和碰撞；主楼保持原样
  if (RANGE.built) {
    RANGE.group.visible = !on;
    if (towerBodies) towerBodies.userData.range.visible = !on;
    for (const b of RANGE.solids) { const i = solids.indexOf(b); if (on) { if (i >= 0) solids.splice(i, 1); } else if (i < 0) solids.push(b); }
  }
}
function addSolid(box, visible = true) {
  solids.push(box);
  return box;
}
function boxMesh(geo, mat, x, y, z, cast = true, recv = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = recv;
  scene.add(m);
  return m;
}
// 通用方块：(中心 x, 底部 y, 中心 z, 宽, 高, 深)
function block(x, y0, z, w, h, d, mat, uvScale = 2, collide = true, surf) {
  boxMesh(worldUVBox(w, h, d, uvScale), mat, x, y0 + h / 2, z);
  if (collide) addSolid(new THREE.Box3(new V3(x - w / 2, y0, z - d / 2), new V3(x + w / 2, y0 + h, z + d / 2))).surf = surf;
}
// ---------- 零件合并器：几百个小零件按材质合成一个网格，画面细了、绘制次数几乎不涨 ----------
// 合并后的网格不参与“整体包围盒”式的挡雨计算（会把整片甲板当成屋顶），改为每个零件各记一个盒子
const _km = new THREE.Matrix4(), _kq = new THREE.Quaternion(), _ke = new THREE.Euler(), _ks = new V3(1, 1, 1), _kp = new V3();
// 盒子 UV 按真实尺寸平铺；long = true 时每个面把长边放到 u 上（木纹顺着板子走）
function boxUV(w, h, d, s = 1, long = false, off = null) {
  const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i, a = dims[f][0], b = dims[f][1];
    let u = uv.getX(k) * a / s, v = uv.getY(k) * b / s;
    if (long && b > a) { u = uv.getY(k) * b / s; v = uv.getX(k) * a / s; }
    if (off) { u += off[0]; v += off[1]; }
    uv.setXY(k, u, v);
  }
  return geo;
}
function makeKit() {
  const buckets = new Map();
  return {
    add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, color = null, parent = null) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'uv1'].includes(k)) g.deleteAttribute(k);
      _km.compose(_kp.set(x, y, z), _kq.setFromEuler(_ke.set(rx, ry, rz, 'YXZ')), _ks);
      if (parent) _km.premultiply(parent);
      g.applyMatrix4(_km);
      const n = g.attributes.position.count, c = new Float32Array(n * 3), col = color || [1, 1, 1];
      for (let i = 0; i < n; i++) c.set(col, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      if (!g.attributes.uv1) g.setAttribute('uv1', g.attributes.uv.clone());
      let b = buckets.get(mat);
      if (!b) buckets.set(mat, (b = { geos: [], boxes: [] }));
      b.geos.push(g);
      g.computeBoundingBox(); b.boxes.push(g.boundingBox.clone());
      return g;
    },
    // 中心坐标的盒子
    box(mat, x, y, z, w, h, d, o = {}) {
      return this.add(boxUV(w, h, d, o.uv ?? 1, o.long, o.off), mat, x, y, z, o.rx || 0, o.ry || 0, o.rz || 0, o.color, o.parent);
    },
    // 圆柱，默认竖着（沿 y）
    cyl(mat, x, y, z, r, len, o = {}) {
      const g = new THREE.CylinderGeometry(o.r2 ?? r, r, len, o.seg || 8);
      const uv = g.attributes.uv, s = o.uv ?? 1;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r / s, uv.getY(i) * len / s);
      return this.add(g, mat, x, y, z, o.rx || 0, o.ry || 0, o.rz || 0, o.color, o.parent);
    },
    flush() {
      for (const [mat, b] of buckets) {
        const m = new THREE.Mesh(mergeGeometries(b.geos), mat);
        m.castShadow = !mat.userData.noCast; m.receiveShadow = true;
        if (mat.userData.depthMat) m.customDepthMaterial = mat.userData.depthMat; // 镂空的东西，影子也镂空
        m.userData.roofBoxes = b.boxes;
        scene.add(m);
      }
      buckets.clear();
    },
  };
}
const mapKit = makeKit();

// 瓦楞板：沿 x 铺开，波峰在 z = 0、波谷在 z = -depth，朝 +z。
// uv 按整面 0..1（对上侧面刷字的贴图），uv1 按 2 米一格（锈的法线贴图）
function corrugated(x0, x1, y0, y1, len, pitch = 0.278, depth = 0.036) {
  const pts = [[x0, 0]];
  const n = Math.floor((x1 - x0) / pitch), m = (x1 - x0 - n * pitch) / 2;
  for (let i = 0; i < n; i++) {
    const b = x0 + m + i * pitch;
    pts.push([b, 0], [b + 0.07, 0], [b + 0.139, -depth], [b + 0.209, -depth]);
  }
  pts.push([x1 - m, 0], [x1, 0]);
  const pos = [], nor = [], uv = [], uv1 = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
    if (l < 1e-5) continue;
    const nx = -dz / l, nz = dx / l;
    const q = [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y0, az], [bx, y1, bz], [ax, y1, az]];
    for (const [x, y, z] of q) {
      pos.push(x, y, z); nor.push(nx, 0, nz);
      uv.push(x / len + 0.5, y / CH); uv1.push(x / 2, y / 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
  return g;
}

const holeMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.9, metalness: 0.2 });
const CW = 2.44, CH = 2.6; // 集装箱宽、高
// 集装箱：按 ISO 箱的样子拼——两侧真瓦楞、四根角柱、八个角件（带锁孔）、上下框梁、
// 门端四根锁杆（带导板、锁头、把手）和门铰。碰撞盒还是原来那个整块，所有零件都在盒子里面
function container(x, y0, z, len, alongX, colorIdx) {
  const m = containerMat(colorIdx, len), F = m.frame, K = mapKit;
  const hl = len / 2, hw = CW / 2;
  const P = new THREE.Matrix4().compose(new V3(x, y0, z), new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), alongX ? 0 : Math.PI / 2), _ks);
  const o = { parent: P };
  // 箱体：门端缩进 9 厘米、前端 4 厘米，两侧退到波谷后面
  const cl = len - 0.13, cw = CW - 0.122, ch = CH - 0.008;
  const core = new THREE.Mesh(addWorldUV1(new THREE.BoxGeometry(cl, ch, cw), cl, ch, cw, 2), [m.door, m.end, m.top, F, F, F]);
  core.matrixAutoUpdate = false;
  core.matrix.copy(P).multiply(new THREE.Matrix4().makeTranslation(-0.025, ch / 2, 0));
  core.castShadow = core.receiveShadow = true;
  scene.add(core); core.updateMatrixWorld(true);
  // 两侧瓦楞板（波峰比碰撞面缩进 2 厘米）
  for (const sz of [1, -1]) K.add(corrugated(-hl + 0.16, hl - 0.16, 0.15, CH - 0.11, len), m.side, 0, 0, sz * (hw - 0.02), 0, sz > 0 ? 0 : Math.PI, 0, null, P);
  // 角柱 + 角件
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    K.box(F, sx * (hl - 0.08), CH / 2, sz * (hw - 0.08), 0.16, CH - 0.236, 0.16, o);
    for (const top of [0, 1]) {
      const cy = top ? CH - 0.059 : 0.059, cx = sx * (hl - 0.089), cz = sz * (hw - 0.081);
      K.box(F, cx, cy, cz, 0.178, 0.118, 0.162, o);
      K.box(holeMat, cx, cy, sz * (hw - 0.002), 0.1, 0.05, 0.005, o);       // 侧面锁孔
      K.box(holeMat, sx * (hl - 0.002), cy, cz, 0.005, 0.05, 0.06, o);       // 端面锁孔
      if (top) K.box(holeMat, cx, CH - 0.002, cz, 0.1, 0.005, 0.06, o);      // 顶面锁孔
    }
  }
  // 上下侧梁（比瓦楞波峰再凸出 1.5 厘米）
  for (const sz of [1, -1]) {
    K.box(F, 0, CH - 0.055, sz * (hw - 0.035), len - 0.32, 0.11, 0.06, o);
    K.box(F, 0, 0.075, sz * (hw - 0.035), len - 0.32, 0.15, 0.06, o);
  }
  // 两端的顶梁（门端是更高的门楣）和底梁
  for (const sx of [1, -1]) {
    const th = sx > 0 ? 0.2 : 0.12;
    K.box(F, sx * (hl - 0.045), CH - th / 2, 0, 0.08, th, CW - 0.32, o);
    K.box(F, sx * (hl - 0.045), 0.06, 0, 0.08, 0.12, CW - 0.32, o);
  }
  // 门端（+x）：四根锁杆
  const bx = hl - 0.045, by0 = 0.12, by1 = CH - 0.2;
  for (const bz of [-0.85, -0.27, 0.27, 0.85]) {
    K.cyl(F, bx, (by0 + by1) / 2, bz, 0.021, by1 - by0, o);
    for (const gy of [0.55, 1.45, 2.05]) K.box(F, hl - 0.07, gy, bz, 0.05, 0.05, 0.09, o); // 导板
    K.box(F, hl - 0.06, by1 - 0.03, bz, 0.06, 0.07, 0.08, o);                               // 上锁头
    K.box(F, hl - 0.06, by0 + 0.03, bz, 0.06, 0.07, 0.08, o);                               // 下锁头
    const sg = Math.sign(bz);
    K.box(F, hl - 0.03, 1.2, bz + sg * 0.1, 0.025, 0.035, 0.2, o);                          // 把手
    K.box(F, hl - 0.06, 1.2, bz + sg * 0.19, 0.05, 0.09, 0.04, o);                          // 把手卡扣
  }
  // 门铰
  for (const sz of [1, -1]) for (const hy of [0.35, 0.95, 1.55, 2.15]) K.box(F, hl - 0.065, hy, sz * (hw - 0.19), 0.05, 0.1, 0.12, o);
  addSolid(new THREE.Box3(new V3(x - (alongX ? hl : hw), y0, z - (alongX ? hw : hl)), new V3(x + (alongX ? hl : hw), y0 + CH, z + (alongX ? hw : hl)))).surf = 'hollow'; // 空心铁箱：踩上去咚咚响
}

// 木箱：内箱 + 每个面一圈框条 + 侧面斜撑，木色深浅随机，部分箱子刷了喷漆标记
const stencilTex = canvasTex(512, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center';
  const arrow = (x, y) => { g.beginPath(); g.moveTo(x, y - 34); g.lineTo(x + 18, y - 10); g.lineTo(x + 7, y - 10); g.lineTo(x + 7, y + 22); g.lineTo(x - 7, y + 22); g.lineTo(x - 7, y - 10); g.lineTo(x - 18, y - 10); g.closePath(); g.fill(); };
  // 0：朝上箭头
  arrow(98, 52); arrow(158, 52); g.font = 'bold 22px Arial'; g.fillText('THIS SIDE UP', 128, 112);
  // 1：怕湿（雨伞）
  g.lineWidth = 6; g.beginPath(); g.arc(384, 56, 30, Math.PI, 0); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(384, 56); g.lineTo(384, 88); g.arc(376, 88, 8, 0, Math.PI); g.stroke();
  for (let i = 0; i < 5; i++) g.fillRect(350 + i * 17, 8 + (i % 2) * 6, 3, 10);
  g.font = 'bold 22px Arial'; g.fillText('KEEP DRY', 384, 118);
  // 2：批号和重量
  g.font = 'bold 30px Arial'; g.fillText('LOT 27-B', 128, 172); g.font = 'bold 20px Arial'; g.fillText('NET 840 KG', 128, 204); g.fillText('No. 0' + ((Math.random() * 9000 + 1000) | 0), 128, 232);
  // 3：易碎（高脚杯）
  g.beginPath(); g.moveTo(364, 142); g.lineTo(404, 142); g.quadraticCurveTo(404, 186, 384, 190); g.quadraticCurveTo(364, 186, 364, 142); g.fill();
  g.fillRect(381, 188, 6, 26); g.fillRect(368, 212, 32, 5);
  g.font = 'bold 20px Arial'; g.fillText('FRAGILE', 450, 200);
  // 喷漆的掉色、颗粒
  g.globalCompositeOperation = 'destination-out';
  speckle(g, w, h, 5000, 0.9, ['#000'], 2);
  blotches(g, w, h, 18, 'rgba(0,0,0,.8)', 6, 22);
  g.globalCompositeOperation = 'source-over';
}, true);
const stencilMat = new THREE.MeshStandardMaterial({ map: stencilTex, alphaTest: 0.5, vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
stencilMat.userData.noCast = true;
crateMat.vertexColors = true;
const WOOD_TINTS = [[1, 1, 1], [0.9, 0.86, 0.8], [0.8, 0.82, 0.84], [1.07, 0.97, 0.84], [0.74, 0.62, 0.52], [0.96, 0.9, 0.78]];
const STENCIL_INK = [[0.07, 0.06, 0.05], [0.07, 0.06, 0.05], [0.42, 0.07, 0.05], [0.08, 0.12, 0.22]];
function crate(x, y0, z, s = 1.2) {
  addSolid(new THREE.Box3(new V3(x - s / 2, y0, z - s / 2), new V3(x + s / 2, y0 + s, z + s / 2))).surf = 'wood';
  const K = mapKit, base = WOOD_TINTS[(Math.random() * WOOD_TINTS.length) | 0], j = rand(0.93, 1.05);
  const tc = base.map((v) => v * j), tf = tc.map((v) => v * rand(0.78, 0.9));
  const h = s / 2, T = 0.025, B = 0.1, cy = y0 + h;
  K.box(crateMat, x, cy, z, s - 2 * T, s - 2 * T, s - 2 * T, { uv: 1.2, off: [Math.random() * 4, Math.random() * 4], color: tc });
  // 每个面在自己的 (u, v) 坐标里摆板子，再换算到世界坐标；三个方向的范围错开，互不重叠也不留缝
  //   z 面：u = x, v = y，都铺满；x 面：u = z 缩进 T；y 面：u = x, v = z 都缩进 T
  const faces = [['z', 1], ['z', -1], ['x', 1], ['x', -1], ['y', 1], ['y', -1]];
  const put = (ax, sg, u, v, n, du, dv, dn, rot, mat, col, uvS = 0.6) => {
    let px, py, pz, w, hh, d, rx = 0, rz = 0;
    if (ax === 'z') { px = u; py = v; pz = n; w = du; hh = dv; d = dn; rz = rot; }
    else if (ax === 'x') { px = n; py = v; pz = u; w = dn; hh = dv; d = du; rx = -rot; }
    else { px = u; py = n; pz = v; w = du; hh = dn; d = dv; }
    return K.box(mat, x + px, cy + py, z + pz, w, hh, d, { uv: uvS, long: true, rx, rz, color: col, off: [Math.random() * 3, Math.random() * 3] });
  };
  let stencils = Math.random() < 0.7 ? (Math.random() < 0.4 ? 2 : 1) : 0;
  for (const [ax, sg] of faces) {
    const um = ax === 'z' ? h : h - T, vm = ax === 'y' ? h - T : h, nc = sg * (h - T / 2);
    put(ax, sg, 0, vm - B / 2, nc, um * 2, B, T, 0, crateMat, tf);
    put(ax, sg, 0, -vm + B / 2, nc, um * 2, B, T, 0, crateMat, tf);
    put(ax, sg, um - B / 2, 0, nc, B, vm * 2 - 2 * B, T, 0, crateMat, tf);
    put(ax, sg, -um + B / 2, 0, nc, B, vm * 2 - 2 * B, T, 0, crateMat, tf);
    if (ax === 'y') continue;
    // 斜撑（比框条薄一点，嵌在框里）
    const iu = um - B, iv = vm - B, flip = Math.random() < 0.5 ? 1 : -1;
    const ang = flip * Math.atan2(iv * 2, iu * 2);
    put(ax, sg, 0, 0, sg * (h - T + 0.01), Math.hypot(iu * 2, iv * 2), B * 0.9, 0.02, ang, crateMat, tf);
    if (stencils > 0 && Math.random() < 0.5) {
      stencils--;
      // 喷在斜撑没挡住的那个三角里
      const cu = -flip * iu * 0.45, cv = iv * 0.5, cell = (Math.random() * 4) | 0, sw = 0.5 * s, sh = 0.25 * s;
      const g = new THREE.PlaneGeometry(sw, sh), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (cell % 2 + uv.getX(i)) / 2, ((cell < 2 ? 1 : 0) + uv.getY(i)) / 2);
      const nn = sg * (h - T + 0.003);
      const ry = ax === 'z' ? (sg > 0 ? 0 : Math.PI) : (sg > 0 ? Math.PI / 2 : -Math.PI / 2);
      const [px, pz] = ax === 'z' ? [cu, nn] : [nn, cu];
      K.add(g, stencilMat, x + px, cy + cv, z + pz, 0, ry, 0, STENCIL_INK[(Math.random() * STENCIL_INK.length) | 0]);
    }
  }
}

// 门式吊机：旧黄漆（晒褪色、掉漆露锈、雨水锈痕）+ 黑黄警示条；箱形梁带加劲板，腿带底板肋板和护笼爬梯，
// 小车有车轮、卷筒、电机，四根钢丝绳吊着滑轮组和吊钩。碰撞只有两条腿，和原来一样
function paintChips(g, w, h, clusters, per, rmin, rmax) { // 掉漆：成片出现（磕碰、积水的地方），外圈灰色底漆，里面露出锈
  for (let c = 0; c < clusters; c++) {
    const ox = Math.random() * w, oy = Math.random() * h, spread = rand(8, 30);
    const gr = g.createRadialGradient(ox, oy, 0, ox, oy, spread * 2.2); // 周围一圈锈晕
    gr.addColorStop(0, 'rgba(120,62,20,.35)'); gr.addColorStop(1, 'rgba(120,62,20,0)');
    g.fillStyle = gr; g.fillRect(ox - spread * 2.2, oy - spread * 2.2, spread * 4.4, spread * 4.4);
    const n = (per * rand(0.5, 1.5)) | 0;
    for (let i = 0; i < n; i++) {
      const cx = ox + rand(-spread, spread), cy = oy + rand(-spread, spread) * 0.7, r = rand(rmin, rmax), k = 7, el = rand(1, 2.2), rot = Math.random() * Math.PI;
      const poly = (sc) => {
        g.beginPath();
        for (let j = 0; j < k; j++) { const a = j / k * Math.PI * 2, rr = r * sc * rand(0.45, 1.15), px = Math.cos(a) * rr * el, py = Math.sin(a) * rr; g.lineTo(cx + px * Math.cos(rot) - py * Math.sin(rot), cy + px * Math.sin(rot) + py * Math.cos(rot)); }
        g.closePath(); g.fill();
      };
      g.fillStyle = 'rgba(150,145,128,.75)'; poly(1.3);
      g.fillStyle = Math.random() < 0.5 ? 'rgba(92,52,22,.95)' : 'rgba(120,66,26,.95)'; poly(0.8);
    }
  }
}
const gantryTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#cf9c1e'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 30, 'rgba(255,235,160,.12)', 30, 120);
  blotches(g, w, h, 30, 'rgba(110,70,10,.14)', 20, 90);
  paintChips(g, w, h, 5, 10, 1.5, 5);
  streaks(g, w, h, 160, '#5a3010');
  speckle(g, w, h, 4000, 0.25, ['#000', '#fff3c0', '#6a3a14']);
});
const hazardTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#d4a01e'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1c1c1c';
  for (let k = -w; k < 2 * w; k += 64) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 32, 0); g.lineTo(k + 32 + h, h); g.lineTo(k + h, h); g.closePath(); g.fill(); }
  paintChips(g, w, h, 3, 8, 1.5, 4);
  streaks(g, w, h, 60, '#5a3010');
  speckle(g, w, h, 2000, 0.25, ['#000', '#fff', '#6a3a14']);
});
const gantryMat = new THREE.MeshStandardMaterial({ map: gantryTex, color: 0xd6cdbb, ...pbr('ms_deck', { color: false }), roughnessMap: scratchRough, roughness: 0.85, metalness: 0.3, normalScale: new THREE.Vector2(0.7, 0.7) });
const hazardMat = new THREE.MeshStandardMaterial({ map: hazardTex, ...pbr('ms_deck', { color: false }), roughness: 0.85, metalness: 0.3, normalScale: new THREE.Vector2(0.7, 0.7) });
const machMat = new THREE.MeshStandardMaterial({ color: 0x3a3c40, ...pbr('ms_deck', { color: false }), roughness: 0.6, metalness: 0.75 });
const ropeMat = new THREE.MeshStandardMaterial({ color: 0x232425, roughness: 0.45, metalness: 0.8 });
function buildGantry() {
  const K = mapKit, G = gantryMat, Hz = hazardMat, M = machMat;
  const BY = 9, BH = 0.9, BX = 13.2;  // 主梁底高、梁高、半长
  // 两根箱形主梁
  for (const bz of [0.5, -1.5]) {
    K.box(G, 0, BY + BH - 0.03, bz, BX * 2, 0.06, 1.1, { uv: 2 });   // 上翼板
    K.box(G, 0, BY + 0.03, bz, BX * 2, 0.06, 1.1, { uv: 2 });        // 下翼板
    K.box(G, 0, BY + BH / 2, bz, BX * 2 - 0.02, BH - 0.12, 0.84, { uv: 2 }); // 腹板
    for (let x = -BX + 0.75; x < BX - 0.5; x += 1.5) for (const sz of [1, -1]) K.box(G, x, BY + BH / 2, bz + sz * 0.485, 0.05, BH - 0.12, 0.13); // 加劲板
    K.box(M, 0, BY + BH + 0.05, bz, BX * 2 - 0.2, 0.1, 0.08, { uv: 2 }); // 小车轨道
    for (const sx of [1, -1]) K.box(Hz, sx * (BX + 0.02), BY + BH / 2, bz, 0.04, BH, 1.1); // 端板警示条
  }
  for (const x of [-9, -4.5, 4.5, 9]) K.box(G, x, BY + BH / 2, -0.5, 0.25, 0.35, 0.9); // 两梁之间的连接梁
  for (const s of [1, -1]) {
    const lx = s * 12.6, lz = s * -0.5, LT = 8.3, dz = -s;
    // 端横梁托住两根主梁；再往里一根下横梁接斜撑
    K.box(G, lx, 8.65, -0.5, 1.3, 0.7, 3.3, { uv: 2 });
    for (const e of [1, -1]) K.box(Hz, lx, 8.65, -0.5 + e * 1.66, 1.3, 0.7, 0.02);
    K.box(G, lx - s * 2.5, 8.85, -0.5, 0.35, 0.3, 3.1);
    // 腿：底板 + 螺栓 + 肋板，下段刷警示条，四角角钢，每 1.6 米一道加劲环
    K.box(M, lx, 0.025, lz, 1.6, 0.05, 1.6);
    for (const [bx, bz] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) K.cyl(M, lx + bx * 0.7, 0.08, lz + bz * 0.7, 0.035, 0.06, { seg: 6 });
    const gus = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.18, 0), new THREE.Vector2(0, 0.35)]);
    for (let f = 0; f < 4; f++) {
      const a = f * Math.PI / 2, gg = new THREE.ExtrudeGeometry(gus, { depth: 0.025, bevelEnabled: false });
      gg.translate(0, 0, -0.0125);
      K.add(gg, G, lx + Math.cos(a) * 0.6, 0.05, lz - Math.sin(a) * 0.6, 0, a, 0);
    }
    K.box(Hz, lx, 0.75, lz, 1.06, 1.4, 1.06);
    K.box(G, lx, (1.45 + LT) / 2, lz, 1.04, LT - 1.45, 1.04, { uv: 2 });
    for (const cx of [1, -1]) for (const cz of [1, -1]) {
      K.box(Hz, lx + cx * 0.55, 0.75, lz + cz * 0.55, 0.1, 1.4, 0.1);
      K.box(G, lx + cx * 0.55, (1.45 + LT) / 2, lz + cz * 0.55, 0.1, LT - 1.45, 0.1, { uv: 2 });
    }
    for (let y = 2.4; y < LT - 0.4; y += 1.6) K.box(G, lx, y, lz, 1.18, 0.06, 1.18);
    // 斜撑：腿内侧 → 下横梁
    K.box(G, lx - s * 1.55, 7.75, lz, Math.hypot(1.9, 1.9), 0.22, 0.22, { rz: -s * Math.PI / 4, uv: 2 });
    // 护笼爬梯，装在背对走道楼梯的那一面
    const rz = lz + dz * 0.8;
    for (const rx of [1, -1]) {
      K.box(G, lx + rx * 0.22, (0.05 + LT) / 2, rz, 0.015, LT - 0.05, 0.065);
      for (let y = 1.2; y < LT; y += 2) K.box(G, lx + rx * 0.22, y, lz + dz * 0.7, 0.015, 0.05, 0.2); // 支脚
    }
    for (let y = 0.35; y < LT - 0.1; y += 0.3) K.cyl(G, lx, y, rz, 0.016, 0.44, { rz: Math.PI / 2, seg: 6 });
    for (let y = 2.4; y < LT; y += 1.0) {
      const hoop = new THREE.TorusGeometry(0.36, 0.012, 4, 14, Math.PI);
      K.add(hoop, G, lx, y, rz, dz > 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0);
    }
    for (const t of [0.15, 0.38, 0.62, 0.85]) {
      const a = t * Math.PI;
      K.box(G, lx + Math.cos(a) * 0.36, (2.4 + LT) / 2, rz + dz * Math.sin(a) * 0.36, 0.03, LT - 2.4, 0.012, { ry: a });
    }
    addSolid(new THREE.Box3(new V3(lx - 0.6, 0, lz - 0.6), new V3(lx + 0.6, 9, lz + 0.6)));
  }
  // 小车（x = 2）：两根端梁跨在两条轨上，四个车轮，卷筒 + 减速箱 + 电机
  const tx = 2, ty = BY + BH + 0.1;
  for (const sx of [1, -1]) {
    K.box(G, tx + sx * 0.95, ty + 0.42, -0.5, 0.36, 0.34, 3.0);
    K.box(Hz, tx + sx * 1.14, ty + 0.42, -0.5, 0.02, 0.34, 3.0);
    for (const bz of [0.5, -1.5]) K.cyl(M, tx + sx * 0.95, ty + 0.17, bz, 0.17, 0.12, { rx: Math.PI / 2, seg: 16 });
  }
  K.box(G, tx, ty + 0.63, -0.5, 2.3, 0.08, 3.0);
  K.cyl(M, tx - 0.2, ty + 1.05, -0.5, 0.36, 1.5, { rx: Math.PI / 2, seg: 20 });
  for (const e of [1, -1]) {
    K.cyl(M, tx - 0.2, ty + 1.05, -0.5 + e * 0.76, 0.45, 0.05, { rx: Math.PI / 2, seg: 20 });
    K.box(G, tx - 0.2, ty + 0.85, -0.5 + e * 0.85, 0.3, 0.45, 0.1);
  }
  K.box(G, tx - 0.2, ty + 1.0, -1.55, 0.6, 0.6, 0.4);                                     // 减速箱
  K.cyl(M, tx + 0.45, ty + 0.95, -1.55, 0.2, 0.6, { rz: Math.PI / 2, seg: 14 });         // 电机
  K.box(M, tx + 0.45, ty + 0.72, -1.55, 0.5, 0.06, 0.34);
  // 钢丝绳（从两根主梁之间的缝穿下来）+ 滑轮组 + 吊钩
  const hx = tx - 0.2, hz = -0.5, top = ty + 0.7, blk = 6.05;
  for (const rx of [0.13, -0.13]) for (const rzz of [0.05, -0.05]) K.cyl(ropeMat, hx + rx, (top + blk) / 2, hz + rzz, 0.017, top - blk, { seg: 6 });
  for (const e of [1, -1]) K.box(Hz, hx, 5.75, hz + e * 0.12, 0.62, 0.62, 0.04, { uv: 0.5 }); // 滑轮组侧板
  K.cyl(M, hx, 5.82, hz, 0.24, 0.18, { rx: Math.PI / 2, seg: 18 });
  K.cyl(M, hx, 5.75, hz, 0.05, 0.32, { rx: Math.PI / 2, seg: 8 });
  K.box(M, hx, 5.38, hz, 0.3, 0.12, 0.2);
  K.cyl(M, hx, 5.2, hz, 0.055, 0.28, { seg: 10 });
  K.add(new THREE.TorusGeometry(0.16, 0.045, 10, 20, Math.PI * 1.35), M, hx, 4.9, hz, 0, 0, Math.PI / 2);
  K.cyl(M, hx + 0.143, 4.9 - 0.073 + 0.06, hz, 0.045, 0.12, { r2: 0.018, seg: 10 });
  K.box(Hz, hx, 5.2, hz, 0.14, 0.1, 0.14, { uv: 0.5 }); // 吊钩颈部的警示色套
}

// ---------- 第二批真实感：出生舱、钢格栅、甲板小件 ----------
// 钢格栅（走道和钢梯的踏板）：镂空，透过去能看到底下
const gratingTex = canvasTex(128, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#6e7276';
  for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 4, h);          // 承载扁钢，3 厘米一根
  for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 4);         // 横杆
  g.globalCompositeOperation = 'source-atop';
  blotches(g, w, h, 14, 'rgba(110,55,20,.6)', 3, 12);
  speckle(g, w, h, 600, 0.35, ['#000', '#a0a4a8']);
  g.globalCompositeOperation = 'source-over';
});
const gratingMat = scanDetail(new THREE.MeshStandardMaterial({ map: gratingTex, roughnessMap: scratchRough, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9, metalness: 0.6 }), 'ms_deck_diff', { s: 1.2, amt: 0.6 }); // 镂空图案还是程序画的（Megascans 没有格栅），明暗和划痕用扫描贴图
gratingMat.userData.depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: gratingTex, alphaTest: 0.3 });
// 刷了漆的结构钢：深灰漆，锈点小而碎（原来的锈太大块）
const frameSteelTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#5d6266'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 20, 'rgba(255,255,255,.05)', 20, 60);
  paintChips(g, w, h, 4, 8, 1, 3);
  streaks(g, w, h, 60, '#5a3010');
  speckle(g, w, h, 1500, 0.3, ['#000', '#8a5030']);
});
const frameSteelMat = scanDetail(new THREE.MeshStandardMaterial({ map: frameSteelTex, ...pbr('ms_deck', { color: false }), roughness: 0.75, metalness: 0.5, normalScale: new THREE.Vector2(0.5, 0.5) }), 'ms_deck_diff', { s: 1.5, amt: 0.5 });

// 出生舱外墙：旧白漆钢板（每米一道竖焊缝、一半高度一道横缝，缝里渗锈，底部溅脏），贴图正好对应 3 米 × 3 米
const hutWallTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#d6d3c9'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 20, 'rgba(150,140,120,.12)', 20, 80);
  blotches(g, w, h, 10, 'rgba(255,255,255,.1)', 30, 90);
  const seams = [0, w / 3, (2 * w) / 3];
  for (const x of seams) {
    g.fillStyle = 'rgba(60,55,50,.55)'; g.fillRect(x, 0, 2, h);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + 2, 0, 1, h);
    for (let i = 0; i < 6; i++) { // 焊缝往下流的锈
      const y = rand(0, h * 0.8), l = rand(30, 140), gr = g.createLinearGradient(0, y, 0, y + l);
      gr.addColorStop(0, 'rgba(130,65,25,.55)'); gr.addColorStop(1, 'rgba(130,65,25,0)');
      g.fillStyle = gr; g.fillRect(x + rand(-3, 3), y, rand(2, 5), l);
    }
  }
  g.fillStyle = 'rgba(60,55,50,.45)'; g.fillRect(0, h / 2, w, 2);
  g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(0, h / 2 + 2, w, 1);
  const gr = g.createLinearGradient(0, h * 0.78, 0, h); // 底部被踢脏、溅水
  gr.addColorStop(0, 'rgba(70,55,40,0)'); gr.addColorStop(1, 'rgba(70,55,40,.5)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  paintChips(g, w, h, 4, 6, 1.5, 4);
  streaks(g, w, h, 60, '#7a5030');
  speckle(g, w, h, 2500, 0.15, ['#000', '#888', '#6a4a2a']);
});
const hutMat = scanDetail(new THREE.MeshStandardMaterial({ map: hutWallTex, ...pbr('ms_paint', { color: false }), roughness: 0.8, metalness: 0.15, normalScale: new THREE.Vector2(0.6, 0.6) }), 'ms_paint_diff', { s: 2, amt: 0.7 });
const doorTex = canvasTex(128, 256, (g, w, h) => { // 水密钢门：灰蓝漆，四周一圈压条
  g.fillStyle = '#6f7d86'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3; g.strokeRect(10, 10, w - 20, h - 20);
  g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1; g.strokeRect(13, 13, w - 26, h - 26);
  g.fillStyle = 'rgba(240,240,235,.8)'; g.font = 'bold 11px Arial'; g.textAlign = 'center';
  g.fillText('KEEP CLOSED', w / 2, 70); g.fillText('AT SEA', w / 2, 84);
  const gr = g.createLinearGradient(0, h * 0.8, 0, h);
  gr.addColorStop(0, 'rgba(60,40,25,0)'); gr.addColorStop(1, 'rgba(60,40,25,.45)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  paintChips(g, w, h, 3, 5, 1, 3);
  streaks(g, w, h, 30, '#5a3a1a');
  speckle(g, w, h, 700, 0.2, ['#000', '#ccc']);
});
const doorMat = scanDetail(new THREE.MeshStandardMaterial({ map: doorTex, ...pbr('ms_paint', { color: false }), roughness: 0.7, metalness: 0.3, normalScale: new THREE.Vector2(0.5, 0.5) }), 'ms_paint_diff', { s: 1.5, amt: 0.6 });
const signTexes = [1, 2].map((n) => canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = '#1d3f6e'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#e8e8e0'; g.lineWidth = 3; g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = '#f0f0e8'; g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.fillText('DECK STORE No.' + n, w / 2, 42);
  speckle(g, w, h, 300, 0.2, ['#000', '#fff']);
}));
const signMats = signTexes.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.2 }));
const hoseTex = canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#a3241c'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = '#f2f0e8'; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText('FIRE', w / 2, 60); g.fillText('HOSE', w / 2, 84);
  g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(w / 2 - 14, 150, 28, 8);
  streaks(g, w, h, 30, '#4a1a10');
  speckle(g, w, h, 600, 0.2, ['#000', '#fff']);
});
const hoseMat = new THREE.MeshStandardMaterial({ map: hoseTex, roughness: 0.55, metalness: 0.2 });
const redPipeMat = new THREE.MeshStandardMaterial({ color: 0x9c2a20, ...pbr('ms_deck', { color: false }), roughness: 0.6, metalness: 0.3, normalScale: new THREE.Vector2(0.4, 0.4) });
const greenPipeMat = new THREE.MeshStandardMaterial({ color: 0x5c6e58, ...pbr('ms_deck', { color: false }), roughness: 0.65, metalness: 0.3, normalScale: new THREE.Vector2(0.4, 0.4) });

// 出生舱（按蓝方坐标写，s = -1 时整体转 180° 到红方）。碰撞盒和原来一样：10 × 3 × 3 的舱体 + 顶棚
function buildHut(s) {
  const K = mapKit, P = new THREE.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI), o = (x = {}) => ({ parent: P, ...x });
  const Z = -32.5, ZF = -31, ZB = -34;
  addSolid(new THREE.Box3(new V3(-5, 0, s > 0 ? -34 : 31), new V3(5, 3, s > 0 ? -31 : 34)));
  K.box(hutMat, 0, 1.5, Z, 10, 3, 3, o({ uv: 3 }));
  // 顶棚四周的收边角钢 + 檐下一道滴水条
  for (const e of [1, -1]) {
    K.box(frameSteelMat, 0, 3.1, Z + e * 1.815, 10.66, 0.32, 0.03, o({ uv: 1 }));
    K.box(frameSteelMat, e * 5.315, 3.1, Z, 0.03, 0.32, 3.66, o({ uv: 1 }));
  }
  // 水密门：门框、高门槛、门扇、六个压紧把手、门铰、门把；门上方挂铭牌
  const door = (dx, face) => {
    const zf = face > 0 ? ZF : ZB, out = (d) => zf + face * d, ry = face > 0 ? 0 : Math.PI;
    for (const jx of [-0.52, 0.52]) K.box(frameSteelMat, dx + jx, 1.1, out(0.03), 0.09, 2.2, 0.06, o());
    K.box(frameSteelMat, dx, 2.16, out(0.03), 1.13, 0.09, 0.06, o());
    K.box(frameSteelMat, dx, 0.15, out(0.035), 1.13, 0.3, 0.07, o());
    K.add(new THREE.BoxGeometry(0.94, 1.8, 0.03), doorMat, dx, 1.22, out(0.02), 0, ry, 0, null, P); // 门扇贴图整张贴
    for (const [ex, ey] of [[-0.47, 0.6], [-0.47, 1.85], [0.47, 0.6], [0.47, 1.85], [0, 2.1], [0, 0.34]]) K.box(frameSteelMat, dx + ex, ey, out(0.06), ex ? 0.05 : 0.12, ex ? 0.12 : 0.05, 0.05, o());
    for (const hy of [0.55, 1.22, 1.9]) K.cyl(frameSteelMat, dx + 0.49 * face, hy, out(0.05), 0.025, 0.16, o({ seg: 8 }));
    K.box(frameSteelMat, dx - 0.3 * face, 1.15, out(0.07), 0.2, 0.035, 0.03, o());
    K.cyl(frameSteelMat, dx - 0.22 * face, 1.15, out(0.05), 0.03, 0.04, o({ rx: Math.PI / 2, seg: 10 }));
    const sg = new THREE.PlaneGeometry(0.62, 0.155);
    K.add(sg, signMats[s > 0 ? 0 : 1], dx, 2.42, out(0.012), 0, ry, 0, null, P);
  };
  door(2.2, 1); door(-1.6, -1);
  // 两端墙上的百叶通风口
  for (const e of [1, -1]) {
    const x = e * 5.02;
    K.box(frameSteelMat, x, 2.25, Z, 0.04, 0.5, 0.66, o());
    for (let i = 0; i < 6; i++) K.box(frameSteelMat, x + e * 0.03, 2.05 + i * 0.075, Z, 0.012, 0.07, 0.58, o({ rz: e * -0.6 }));
  }
  // 前墙上沿的电线管 + 管卡，一根竖下来进电柜；后墙角一根落水管
  K.cyl(greenPipeMat, 0, 2.72, ZF + 0.05, 0.025, 9.4, o({ rz: Math.PI / 2, seg: 8 }));
  for (let x = -4.5; x <= 4.5; x += 1) K.box(frameSteelMat, x, 2.72, ZF + 0.04, 0.04, 0.07, 0.08, o());
  K.cyl(greenPipeMat, -3.0, 2.0, ZF + 0.05, 0.025, 1.44, o({ seg: 8 }));
  K.cyl(greenPipeMat, 4.75, 1.55, ZB - 0.07, 0.045, 3.1, o({ seg: 10 }));
  for (const y of [0.6, 1.6, 2.6]) K.box(frameSteelMat, 4.75, y, ZB - 0.04, 0.12, 0.05, 0.08, o());
  // 右端墙上的消防水带箱（有碰撞，很薄）
  K.box(frameSteelMat, 5.11, 1.25, -33.1, 0.22, 0.72, 0.52, o());
  const hb = new THREE.PlaneGeometry(0.48, 0.68);
  K.add(hb, hoseMat, 5.225, 1.25, -33.1, 0, Math.PI / 2, 0, null, P);
  addSolid(new THREE.Box3(new V3(s > 0 ? 5 : -5.23, 0.89, s > 0 ? -33.37 : 32.83), new V3(s > 0 ? 5.23 : -5, 1.61, s > 0 ? -32.83 : 33.37))).surf = 'steel';
}

// 甲板小件：双柱系缆桩、蘑菇头通风筒、鹅颈通风管（这三样有碰撞）、舷边管路、消防栓、绑扎眼板
function buildDeckDetails() {
  const K = mapKit, M = frameSteelMat;
  for (const s of [1, -1]) {
    // 双柱系缆桩（原来是单个圆柱，人能穿过去）
    for (const z0 of [-40, -12, 18, 38]) {
      const x = s * 13.2, z = z0 * s;
      K.box(M, x, 0.03, z, 0.5, 0.06, 1.1, {});
      for (const e of [1, -1]) {
        K.cyl(M, x, 0.3, z + e * 0.3, 0.16, 0.5, { seg: 14 });
        K.cyl(M, x, 0.57, z + e * 0.3, 0.2, 0.05, { seg: 14 });
      }
      addSolid(new THREE.Box3(new V3(x - 0.2, 0, z - 0.5), new V3(x + 0.2, 0.6, z + 0.5))).surf = 'steel';
    }
    // 蘑菇头通风筒
    for (const [vx, vz] of [[13.4, -20], [13.4, -33]]) {
      const x = s * vx, z = s * vz;
      K.cyl(greenPipeMat, x, 0.3, z, 0.12, 0.6, { seg: 14 });
      K.cyl(greenPipeMat, x, 0.66, z, 0.26, 0.12, { r2: 0.14, seg: 16 });
      K.cyl(M, x, 0.6, z, 0.2, 0.03, { seg: 16 });
      K.box(M, x, 0.02, z, 0.36, 0.04, 0.36, {});
      addSolid(new THREE.Box3(new V3(x - 0.2, 0, z - 0.2), new V3(x + 0.2, 0.72, z + 0.2))).surf = 'steel';
    }
    // 鹅颈通风管（出生舱后面靠船尾栏杆）
    {
      const x = s * 9, z = s * -43, up = 0.9;
      K.cyl(greenPipeMat, x, up / 2, z, 0.1, up, { seg: 12 });
      K.add(new THREE.TorusGeometry(0.18, 0.1, 10, 14, Math.PI), greenPipeMat, x, up, z + s * 0.18, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      K.cyl(greenPipeMat, x, up - 0.12, z + s * 0.36, 0.1, 0.24, { seg: 12 });
      K.box(M, x, 0.02, z, 0.3, 0.04, 0.3, {});
      addSolid(new THREE.Box3(new V3(x - 0.15, 0, Math.min(z, z + s * 0.5) - 0.12), new V3(x + 0.15, 1.15, Math.max(z, z + s * 0.5) + 0.12))).surf = 'steel';
    }
  }
  // 舷边管路：红色消防总管 + 绿色管，贴着两侧舷墙，管卡每 2 米一个；每边两个消防栓
  for (const sx of [1, -1]) {
    const x = sx * 13.9;
    K.cyl(redPipeMat, x, 0.32, 0, 0.055, 87, { rx: Math.PI / 2, seg: 10, uv: 2 });
    K.cyl(greenPipeMat, x - sx * 0.02, 0.16, 0, 0.04, 87, { rx: Math.PI / 2, seg: 8, uv: 2 });
    for (let z = -43; z <= 43; z += 2) K.box(M, x, 0.2, z, 0.08, 0.4, 0.05, {});
    for (const hz of [-22.5, 9]) {
      const z = hz * sx;
      K.cyl(redPipeMat, x - sx * 0.12, 0.45, z, 0.045, 0.3, { rz: Math.PI / 2, seg: 10 });
      K.cyl(redPipeMat, x - sx * 0.27, 0.45, z, 0.06, 0.1, { rz: Math.PI / 2, seg: 10 });
      K.add(new THREE.TorusGeometry(0.09, 0.012, 6, 16), redPipeMat, x - sx * 0.22, 0.62, z, Math.PI / 2, 0, 0);
      K.cyl(M, x - sx * 0.22, 0.54, z, 0.012, 0.16, { seg: 6 });
    }
  }
  // 舱盖接缝两侧的绑扎眼板
  for (const z of [-38.5, -27.5, -16.5, -5.5, 5.5, 16.5, 27.5, 38.5]) for (const x of [-9, -4.5, 0, 4.5, 9]) {
    K.box(M, x, 0.01, z + 0.3, 0.14, 0.02, 0.09, {});
    K.add(new THREE.TorusGeometry(0.045, 0.011, 5, 10, Math.PI), M, x, 0.02, z + 0.3, 0, 0, 0);
  }
}

// ---------- 船尾楼、船头：在模型外面补细节（纯外观，没有碰撞，玩家也走不过去） ----------
const winFrameMat = new THREE.MeshStandardMaterial({ color: 0xc9c7c0, ...pbr('ms_deck', { color: false }), roughness: 0.6, metalness: 0.3, normalScale: new THREE.Vector2(0.3, 0.3) });
const glassDarkMat = new THREE.MeshStandardMaterial({ color: 0x1c2833, roughness: 0.08, metalness: 0.9 });
const glassLitMat = new THREE.MeshStandardMaterial({ color: 0x2a3440, roughness: 0.1, metalness: 0.6, emissive: 0xffd9a0, emissiveIntensity: 0 });
const shipLampMat = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.4, emissive: 0xffe2b0, emissiveIntensity: 0 });
glassLitMat.userData.noCast = shipLampMat.userData.noCast = true;
const extraRoof = []; // 额外的挡雨盒子（船尾楼底下的通道不下雨）
// 一扇水密门（门朝 +z 建好，再按 ry 转到位）
function wtDoor(x, y0, z, ry, sign = null) {
  const K = mapKit, P = new THREE.Matrix4().compose(new V3(x, y0, z), new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), ry), _ks), o = { parent: P };
  for (const jx of [-0.52, 0.52]) K.box(frameSteelMat, jx, 1.1, 0.03, 0.09, 2.2, 0.06, o);
  K.box(frameSteelMat, 0, 2.16, 0.03, 1.13, 0.09, 0.06, o);
  K.box(frameSteelMat, 0, 0.15, 0.035, 1.13, 0.3, 0.07, o);
  K.add(new THREE.BoxGeometry(0.94, 1.8, 0.03), doorMat, 0, 1.22, 0.02, 0, 0, 0, null, P);
  for (const [ex, ey] of [[-0.47, 0.6], [-0.47, 1.85], [0.47, 0.6], [0.47, 1.85], [0, 2.1], [0, 0.34]]) K.box(frameSteelMat, ex, ey, 0.06, ex ? 0.05 : 0.12, ex ? 0.12 : 0.05, 0.05, o);
  for (const hy of [0.55, 1.22, 1.9]) K.cyl(frameSteelMat, 0.49, hy, 0.05, 0.025, 0.16, { parent: P, seg: 8 });
  K.box(frameSteelMat, -0.3, 1.15, 0.07, 0.2, 0.035, 0.03, o);
  if (sign) K.add(new THREE.PlaneGeometry(0.62, 0.155), sign, 0, 2.42, 0.012, 0, 0, 0, null, P);
}
const shipSignTex = (txt, bg = '#1d3f6e') => new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2, map: canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#e8e8e0'; g.lineWidth = 3; g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = '#f0f0e8'; g.font = 'bold 24px Arial'; g.textAlign = 'center'; g.fillText(txt, w / 2, 41);
  speckle(g, w, h, 300, 0.2, ['#000', '#fff']);
}) });
function buildShipDetails() {
  const K = mapKit, M = frameSteelMat;
  // —— 船尾楼正面（z = -48.24，朝甲板）：整面重新包一层旧白漆钢板，开四层窗 ——
  const FZ = -48.24, Y0 = 10.32, Y1 = 23.2;
  K.box(hutMat, 0, (Y0 + Y1) / 2, FZ + 0.015, 15.9, Y1 - Y0, 0.03, { uv: 3 });
  for (let r = 0; r < 4; r++) {
    const wy = Y0 + 1.5 + r * 2.8;
    K.box(M, 0, Y0 + r * 2.8 + 0.02, FZ + 0.06, 15.9, 0.06, 0.08, { uv: 1 }); // 每层甲板一道外凸的护边
    for (const wx of [-6.5, -3.9, -1.3, 1.3, 3.9, 6.5]) {
      for (const e of [1, -1]) {
        K.box(winFrameMat, wx + e * 0.53, wy, FZ + 0.05, 0.07, 0.95, 0.07, {});
        K.box(winFrameMat, wx, wy + e * 0.44, FZ + 0.05, 1.13, 0.07, 0.07, {});
      }
      K.box(winFrameMat, wx, wy + 0.56, FZ + 0.09, 1.2, 0.04, 0.14, {}); // 窗眉（挡雨）
      K.box(winFrameMat, wx, wy, FZ + 0.05, 0.03, 0.85, 0.02, {});        // 中间窗框
      K.add(new THREE.PlaneGeometry(1.0, 0.82), Math.random() < 0.4 ? glassLitMat : glassDarkMat, wx, wy, FZ + 0.035, 0, 0, 0);
    }
  }
  // 顶上一圈栏杆
  for (let x = -7.8; x <= 7.81; x += 1.3) K.cyl(M, x, Y1 + 0.55, FZ + 0.08, 0.025, 1.1, { seg: 6 });
  for (const hy of [0.55, 1.1]) K.cyl(M, 0, Y1 + hy, FZ + 0.08, 0.03, 15.7, { rz: Math.PI / 2, seg: 6 });
  // —— 船尾楼底下的通道（x = ±6.82，顶棚 y ≈ 10.26 往后慢慢降低）：横梁、顶灯、两侧管路和门 ——
  const ceil = (z) => 10.26 + (z + 49.5) * 0.0603;
  for (let z = -49.2; z >= -84; z -= 2.6) {
    const cy = ceil(z);
    K.box(M, 0, cy - 0.2, z, 13.6, 0.45, 0.12, { uv: 1 });      // 腹板
    K.box(M, 0, cy - 0.41, z, 13.6, 0.04, 0.3, { uv: 1 });      // 下翼缘
    if (Math.round((z + 49.2) / 2.6) % 2 === 0) for (const lx of [-3.2, 3.2]) {
      K.box(M, lx, cy - 0.5, z - 0.4, 0.7, 0.08, 0.28, {});
      K.box(shipLampMat, lx, cy - 0.55, z - 0.4, 0.62, 0.03, 0.2, {});
    }
  }
  for (const sx of [1, -1]) {
    const wx = sx * 6.74;
    for (const [py, pr, mat] of [[3.2, 0.06, redPipeMat], [3.5, 0.045, greenPipeMat], [3.75, 0.03, greenPipeMat]]) K.cyl(mat, wx - sx * (pr + 0.02), py, -67, pr, 38, { rx: Math.PI / 2, seg: 10, uv: 2 });
    for (let z = -49; z >= -85; z -= 2) K.box(M, wx - sx * 0.08, 3.45, z, 0.12, 0.75, 0.05, {});
    wtDoor(sx * 6.81, 0, -55, -sx * Math.PI / 2, shipSignTex(sx > 0 ? 'ENGINE ROOM' : 'STORE'));
    wtDoor(sx * 6.81, 0, -72, -sx * Math.PI / 2);
    // 门边的消防水带箱
    K.box(M, wx - sx * 0.11, 1.25, -57.2, 0.22, 0.72, 0.52, {});
    K.add(new THREE.PlaneGeometry(0.48, 0.68), hoseMat, wx - sx * 0.225, 1.25, -57.2, 0, -sx * Math.PI / 2, 0);
  }
  extraRoof.push(new THREE.Box3(new V3(-8, -1, -87), new V3(8, 27.4, -48.24)));
  // —— 船头：防浪墙底部的排水孔、平台前墙上的两扇门、前甲板上的系缆桩 / 通风筒 / 小舱口 ——
  for (let x = -9.2; x <= 9.21; x += 1.15) K.box(holeMat, x, 2.5, 62.0, 0.42, 0.22, 0.04, {});
  K.box(M, 0, 10.42, 62.0, 20.4, 0.08, 0.14, { uv: 1 }); // 防浪墙顶的压边
  for (const sx of [1, -1]) wtDoor(sx * 3.2, 0, 61.44, Math.PI, shipSignTex(sx > 0 ? 'BOSUN STORE' : 'PAINT STORE'));
  for (const sx of [1, -1]) {
    for (const z of [48, 56]) {
      const x = sx * 10.6;
      K.box(M, x, 0.03, z, 0.5, 0.06, 1.1, {});
      for (const e of [1, -1]) { K.cyl(M, x, 0.3, z + e * 0.3, 0.16, 0.5, { seg: 14 }); K.cyl(M, x, 0.57, z + e * 0.3, 0.2, 0.05, { seg: 14 }); }
    }
    const vx = sx * 5.5, vz = 58.5;
    K.cyl(greenPipeMat, vx, 0.3, vz, 0.12, 0.6, { seg: 14 });
    K.cyl(greenPipeMat, vx, 0.66, vz, 0.26, 0.12, { r2: 0.14, seg: 16 });
    K.box(M, vx, 0.02, vz, 0.36, 0.04, 0.36, {});
  }
  K.box(M, 0, 0.18, 52, 1.3, 0.36, 1.3, {});                 // 小舱口：围板 + 盖板 + 压紧把手 + 铰链
  K.box(doorMat, 0, 0.39, 52, 1.2, 0.06, 1.2, {});
  for (const [ex, ez] of [[0.66, 0], [-0.66, 0], [0, 0.66]]) K.box(M, ex, 0.3, 52 + ez, ex ? 0.06 : 0.12, 0.12, ex ? 0.12 : 0.06, {});
  for (const ex of [-0.35, 0.35]) K.cyl(M, ex, 0.42, 52 - 0.65, 0.04, 0.2, { rz: Math.PI / 2, seg: 8 });
}

// 船模型的漆面：按世界坐标加钢板焊缝、雨水锈痕、大面积脏污和细小凹凸，红漆压低饱和度（原模型贴图太糊、太艳）
function patchShipMaterial(m) {
  if (m.userData.shipPatched) return;
  m.userData.shipPatched = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uShipNoise = { value: seaNormTex }; sh.uniforms.uShipScan = { value: msDetail('ms_paint_diff') }; sh.uniforms.uShipScan2 = { value: msDetail('ms_deck_diff') };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShipW;\nvarying vec3 vShipN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvShipW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvShipN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShipW;\nvarying vec3 vShipN;\nuniform sampler2D uShipNoise;\nuniform sampler2D uShipScan;\nuniform sampler2D uShipScan2;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec3 shAn = abs(normalize(vShipN));
      float shWall = 1.0 - smoothstep(0.55, 0.75, shAn.y);
      vec2 shP = shWall > 0.5 ? vec2(shAn.x > shAn.z ? vShipW.z : vShipW.x, vShipW.y) : vShipW.xz;
      float shN1 = texture2D(uShipNoise, shP / 9.0).a, shN2 = texture2D(uShipNoise, shP / 2.3 + 0.37).a, shN3 = texture2D(uShipNoise, shP / 1.7 + 0.71).a;
      // 红漆：压饱和度、偏一点氧化红
      float shLum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
      float shRed = smoothstep(0.06, 0.22, diffuseColor.r - max(diffuseColor.g, diffuseColor.b));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(shLum), diffuseColor.rgb, 0.62) * vec3(0.8, 0.74, 0.74), shRed);
      // 钢板焊缝：竖墙 2.4 × 2.8 米一块，甲板 1.5 × 6 米一块
      vec2 shGrid = shWall > 0.5 ? vec2(2.4, 2.8) : vec2(1.5, 6.0);
      vec2 shQ = abs(mod(shP + shGrid * 0.5, shGrid) - shGrid * 0.5);
      float shSeamD = min(shQ.x, shQ.y);
      float shSeam = (1.0 - smoothstep(0.006, 0.012 + fwidth(shSeamD) * 1.5, shSeamD)) * (1.0 - smoothstep(20.0, 55.0, length(vViewPosition))); // 抗锯齿，远处淡掉
      // 雨水锈痕（只在竖墙上，顺着往下流）
      float shStreak = texture2D(uShipNoise, vec2(shP.x * 1.3, shP.y * 0.06) + 0.13).a;
      float shRust = smoothstep(0.6, 0.85, shStreak) * shWall * (0.5 + 0.5 * shN2);
      shRust = max(shRust, smoothstep(0.7, 0.9, shN1 * 0.55 + shN3 * 0.45) * 0.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.16, 0.08) * (0.8 + 0.4 * shN3), shRust * 0.5);
      diffuseColor.rgb *= (0.84 + 0.24 * shN1) * (0.95 + 0.1 * shN3);
      diffuseColor.rgb *= 1.0 - shSeam * 0.3;
      // Megascans 实拍漆面（漆面钢板 + 锈蚀漆面钢板，两种尺度混合）：只取明暗，原模型的颜色保留
      float shS1 = dot(texture2D(uShipScan, shP / 2.4).rgb, vec3(0.299, 0.587, 0.114)) / 0.57;
      float shS2 = dot(texture2D(uShipScan2, shP / 3.7 + 0.29).rgb, vec3(0.299, 0.587, 0.114)) / 0.43;
      diffuseColor.rgb *= mix(1.0, clamp(shS1 * 0.6 + shS2 * 0.4, 0.0, 2.0), 0.6);
      float shH = shN2 * 0.5 + shN3 * 0.3;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 1.0, shRust);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
        vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
        float det = dot(dpx, r1);
        vec3 grad = sign(det) * (dFdx(shH) * r1 + dFdy(shH) * r2) * 0.12;
        normal = normalize(abs(det) * normal - grad);
      }`);
  };
  m.needsUpdate = true;
}

// 半边布局定义，之后中心对称复制一份
const HALF = {
  containers: [
    // [x, 底y, z, 长度, 沿X方向?, 颜色]
    [-6.5, 0, -20, 12.2, false, 0],      // 左侧长墙（分隔左道与中路）
    [-6.5, 0, -5.5, 6.1, false, 1],      // 左侧短墙，靠近中线
    [-6.5, CH, -5.5, 6.1, false, 3],     // 叠两层，高点
    [6.5, 0, -17, 6.1, false, 2],        // 右侧短墙
    [0, 0, -1.8, 6.1, true, 4],          // 中央横放（挡住出生点对出生点的视线）
    [-11, 0, -29, 6.1, true, 5],         // 左道靠出生的掩体
    [11.5, 0, -8, 6.1, false, 6],        // 右道中段
    [3.5, 0, -27.5, 6.1, true, 1],       // 中路前压掩体
  ],
  crates: [
    // [x, 底y, z, 尺寸]
    [-4.7, 0, -13.2, 1.0], [-4.7, 0, -14.6, 1.0], [-4.7, 1.0, -14.6, 1.0], // 上左侧长墙的台阶
    [2.6, 0, -6.0, 1.2], [-2.2, 0, -12.0, 1.2],
    [-11.3, 0, -14.6, 1.2], [-11.3, 0, -13.4, 1.2], [-11.6, 1.2, -14.0, 1.0], // 侧道木箱堆，顶上一层也是爬上舷边走道的中途入口
    [11.0, 0, -21.5, 1.2], [9.8, 0, -24, 1.2],
    [0.0, 0, -18.5, 1.2],
    [-1.5, 0, -33.0, 1.2], [8.2, 0, -31.5, 1.2],
    // 地图平衡（2026-11）：
    // ① 侧道中段的木箱堆：切断从出生点背后一路贯穿到对面的 87 米长枪线，也给侧道一个中途交火点（靠栏杆一侧留出通道）
    [-8.32, 0, -2.6, 1.2], [-8.32, 0, -1.4, 1.2], [-8.32, 1.2, -2.0, 1.2],
    [-9.0, 0, -10.5, 1.2], [-9.0, 1.2, -10.5, 1.0], // 同一条侧道靠栏杆那半边再错开放一堆，斜着的长线也切掉
    // ② 中路低掩体：1.2 米高，蹲下能躲、站起来能打
    [5.0, 0, -4.4, 1.2], [5.0, 0, -5.6, 1.2],
    // ③ 中央集装箱的台阶：一层 + 两层，双方都能从自己这边爬上中间的高点
    [-4.65, 0, -1.8, 1.0], [-3.6, 0, -1.8, 1.0], [-3.6, 1.0, -1.8, 1.0],
    // ④ 长枪线（2026-11，加了 CS5 之后用射线扫了一遍）：站着能看 50 米以上、中间没遮挡的线有 982 条，加这两堆后剩约四分之一
    [8.35, 0, -17, 1.2], [8.35, 1.2, -17, 1.2],   // 右侧短集装箱旁边、靠中路一侧：切断舷边通道一路看到对面出生区后面的线，靠栏杆那边留 3.8 米通道
    [-9.55, 0, -2.0, 1.2], [-9.55, 1.2, -2.0, 1.2], // 侧道中段木箱堆往栏杆方向加宽一格（靠栏杆还留 3 米）
  ],
};

function buildMap() {
  const L = MAP.halfL, W = MAP.halfW;
  // 甲板（船身、船尾楼、艏楼用真实货船模型，见 loadShip）
  block(0, -0.5, 0, W * 2 + 0.4, 0.5, L * 2 + 6, deckMat, 3);
  // 船头小舱（红方出生掩体，对称于蓝方的）
  // 出生区矮舱：两边各一个，中心对称
  for (const s of [1, -1]) {
    buildHut(s);                                               // 舱壁（钢板墙、水密门、百叶、管线）
    block(0, 3.0, s * -32.5, 10.6, 0.25, 3.6, steelMat, 2, true, 'steel');  // 顶棚
    crate(s * 3.6, 0, s * -35.0, 1.0);                         // 爬上舱顶
    crate(s * 4.6, 0, s * -34.4, 1.0); crate(s * 4.6, 1.0, s * -34.4, 1.0);
  }
  buildGantry(); // 横跨甲板的门式吊机（两条腿有碰撞，横梁在高处不挡人）

  // 集装箱 + 木箱（中心对称）。单独合并成一组，记下来：靶场模式里整组藏起来，甲板中间空出一条 60 米的靶道
  mapKit.flush();
  const c0 = scene.children.length, s0 = solids.length;
  for (const s of [1, -1]) {
    for (const c of HALF.containers) container(s * c[0], c[1], s * c[2], c[3], c[4], c[5] + (s < 0 ? 2 : 0));
    for (const c of HALF.crates) crate(s * c[0], c[1], s * c[2], c[3]);
  }
  mapKit.flush();
  ARENA.objs.push(...scene.children.slice(c0)); ARENA.solids.push(...solids.slice(s0));

  // 栏杆（视觉）+ 隐形空气墙（碰撞）
  const railMat = new THREE.MeshStandardMaterial({ color: 0xc8c2b0, roughness: 0.6, metalness: 0.4 });
  const railRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
    for (const hgt of [0.55, 1.1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, len), railMat);
      m.position.set((x0 + x1) / 2, hgt, (z0 + z1) / 2); m.rotation.y = ang; m.castShadow = true; scene.add(m);
    }
    const n = Math.round(len / 2);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.1, 0.07), railMat);
      p.position.set(x0 + (x1 - x0) * t, 0.55, z0 + (z1 - z0) * t); p.castShadow = true; scene.add(p);
    }
  };
  // 两侧用货船模型自带的舷墙栏杆；前后两端（通往艏楼/船尾楼的台阶口）用我们的栏杆挡住
  railRun(-W, L, W, L); railRun(-W, -L, W, -L);
  // 空气墙只拦人；栏杆高度以上子弹 / 视线直接穿过去（以前子弹会停在半空，留下悬空的弹孔）
  const wall = (x0, z0, x1, z1) => { const b = new THREE.Box3(new V3(x0, -1, z0), new V3(x1, 30, z1)); b.airAbove = 1.15; addSolid(b); };
  wall(-W - 1, -L - 1, -W + 0.05, L + 1); wall(W - 0.05, -L - 1, W + 1, L + 1);
  wall(-W - 1, L - 0.05, W + 1, L + 1); wall(-W - 1, -L - 1, W + 1, -L + 0.05);

  // 甲板上的零碎：系缆桩、通风筒、管路、眼板、舱盖线
  buildDeckDetails();
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.9 });
  for (const z of [-24, 24]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(28, 0.15), lineMat);
    m.rotation.x = -Math.PI / 2; m.position.set(0, 0.005, z); m.receiveShadow = true; scene.add(m);
  }
  buildCatwalks();
  buildShipDetails(); // 船尾楼正面的窗、通道里的横梁和灯、船头的门和小件
  mapKit.flush(); // 集装箱零件、木箱、吊机：按材质合并成少数几个网格
}

// 舷边高架走道（像货轮上集装箱之间的绑扎桥）：两边各一条，中心对称。
// 蓝方这条在左舷：出生区旁的钢梯 → 侧道最里那只集装箱顶 → 2.6 米高的走道 → 中线吊机腿旁的钢梯下来。
// 走道底下照样能走人；侧道中段那堆木箱顶上一层正好对着走道栏杆的缺口，可以从半路爬上去。
function buildCatwalks() {
  const TOP = CH, T = 0.12, X0 = -13.9, X1 = -12.5, Z0 = -27.78, Z1 = -6;
  const GAP0 = -14.65, GAP1 = -13.35;   // 栏杆缺口（对着木箱堆）
  const railMat = yellowMat, up = new V3(0, 1, 0);
  for (const s of [1, -1]) {
    // 先按蓝方坐标写，s = -1 时整体中心对称到红方
    const bx = (x0, x1, y0, y1, z0, z1, mat, o = {}) => {
      const ax = Math.min(s * x0, s * x1), bx_ = Math.max(s * x0, s * x1), az = Math.min(s * z0, s * z1), bz = Math.max(s * z0, s * z1);
      const w = bx_ - ax, h = y1 - y0, d = bz - az;
      if (mat) boxMesh(worldUVBox(w, h, d, o.uv || 2), mat, (ax + bx_) / 2, y0 + h / 2, (az + bz) / 2, o.cast ?? true, true);
      if (o.collide !== false) {
        const b = addSolid(new THREE.Box3(new V3(ax, y0, az), new V3(bx_, y1, bz)));
        if (o.surf) b.surf = o.surf;
        if (o.air != null) b.airAbove = o.air;   // 只拦人：这个高度以上子弹、视线直接穿过
        if (o.noNade) b.noNade = true;           // 手雷也不弹（栏杆是空的）
      }
    };
    const bar = (x0, y0, z0, x1, y1, z1, r) => {   // 两点之间的圆钢（只有外观）
      const a = new V3(s * x0, y0, s * z0), b = new V3(s * x1, y1, s * z1), len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), railMat);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
      m.castShadow = true; scene.add(m);
    };
    const railing = (x, y, z0, z1) => {   // 一段栏杆：立柱 + 扶手 + 中间横杆
      const n = Math.max(1, Math.round(Math.abs(z1 - z0) / 1.8));
      for (let i = 0; i <= n; i++) { const z = z0 + (z1 - z0) * i / n; bar(x, y, z, x, y + 1.1, z, 0.03); }
      bar(x, y + 1.1, z0, x, y + 1.1, z1, 0.035); bar(x, y + 0.55, z0, x, y + 0.55, z1, 0.025);
    };

    const kb = (x0, x1, y0, y1, z0, z1, mat, o = {}) => {   // 合并进 mapKit 的纯外观盒子（同样按 s 镜像）
      const ax = Math.min(s * x0, s * x1), bx_ = Math.max(s * x0, s * x1), az = Math.min(s * z0, s * z1), bz = Math.max(s * z0, s * z1);
      mapKit.box(mat, (ax + bx_) / 2, (y0 + y1) / 2, (az + bz) / 2, bx_ - ax, y1 - y0, bz - az, o);
    };
    // 走道板：碰撞还是 12 厘米厚的整板；外观是 4 厘米钢格栅 + 两侧槽钢边梁（从底下能透过格栅看到天）
    bx(X0, X1, TOP - T, TOP, Z0, Z1, null, { surf: 'steel' });
    kb(X0 + 0.05, X1 - 0.05, TOP - 0.04, TOP, Z0, Z1, gratingMat, { uv: 0.5 });
    for (const x of [X0, X1 - 0.05]) kb(x, x + 0.05, TOP - T, TOP, Z0, Z1, frameSteelMat, { uv: 1 });
    bx(X0, X0 + 0.04, TOP, TOP + 0.1, Z0, Z1, railMat, { collide: false, cast: false });
    for (const [za, zb] of [[Z0, GAP0], [GAP1, Z1]]) bx(X1 - 0.04, X1, TOP, TOP + 0.1, za, zb, railMat, { collide: false, cast: false });
    // 立柱和横梁（走道底下留 2.3 米净空，人能从下面穿过）
    for (const z of [-25.6, -19.5, -11, -6.15]) {   // 避开走道下面那两只油桶
      for (const x of [X0 + 0.07, X1 - 0.07]) bx(x - 0.07, x + 0.07, 0, TOP - T, z - 0.07, z + 0.07, railMat, { surf: 'steel' });
      bx(X0, X1, TOP - T - 0.16, TOP - T, z - 0.07, z + 0.07, railMat, { collide: false });
    }
    // 栏杆：外侧贴着船舷（本来就有空气墙），内侧留一个缺口对着木箱堆
    railing(X0 + 0.05, TOP, Z0, Z1);
    railing(X1 - 0.05, TOP, Z0, GAP0); railing(X1 - 0.05, TOP, GAP1, Z1);
    for (const [za, zb] of [[Z0, GAP0], [GAP1, Z1]]) bx(X1 - 0.1, X1, TOP, TOP + 1.15, za, zb, null, { air: TOP, noNade: true });

    // 钢梯：每级 0.4 米高（自动迈上去，不用跳）
    const stairs = (zs, ze, h0, dh, n) => {
      const dz = (ze - zs) / n;
      for (let i = 0; i < n; i++) {
        const za = zs + dz * i, zb = za + dz, h = h0 + dh * i;
        // 人走：还是一级级实心台阶（看不见、不挡子弹和手雷）；挡子弹的只有踏板本身，底下是空的
        bx(X0, X1, 0, h, za, zb, null, { surf: 'steel', air: -10, noNade: true });
        bx(X0, X1, h - 0.04, h, za, zb, null, { surf: 'steel' });
        kb(X0 + 0.05, X1 - 0.05, h - 0.04, h, za, zb, gratingMat, { uv: 0.5 });
        for (const zz of [za, zb]) kb(X0 + 0.05, X1 - 0.05, h - 0.07, h - 0.04, Math.min(zz, zz + (zb > za ? -0.04 : 0.04)) , Math.max(zz, zz + (zb > za ? -0.04 : 0.04)), frameSteelMat); // 踏板前后两根角钢托
        const zn = dh > 0 ? Math.min(za, zb) : Math.max(za, zb);   // 踏步前沿刷一道黄漆
        bx(X0, X1, h, h + 0.01, zn - 0.06 * Math.sign(dz) * (dh > 0 ? -1 : 1), zn, railMat, { collide: false, cast: false });
      }
      // 两侧斜梁（槽钢）：从最低一级的前沿连到最高一级的后沿
      {
        const zLo = dh > 0 ? zs : ze, zHi = dh > 0 ? ze : zs, hHi = Math.max(h0, h0 + dh * (n - 1));
        const a = new V3(0, -0.1, zLo), b = new V3(0, hHi - 0.1, zHi), len = a.distanceTo(b);
        const ang = Math.atan2(b.y - a.y, Math.abs(zHi - zLo)) * Math.sign(zHi - zLo) * s;
        for (const x of [X0 + 0.025, X1 - 0.025]) mapKit.box(frameSteelMat, s * x, (a.y + b.y) / 2 + 0.05, s * (zLo + zHi) / 2, 0.05, 0.24, len, { rx: -ang, uv: 1 });
      }
      // 内侧斜扶手（只有外观，想从侧面跳下去也行）
      const hLow = Math.min(h0, h0 + dh * (n - 1)), hTop = Math.max(h0, h0 + dh * (n - 1));
      const zTop = dh > 0 ? ze : zs, zLow = dh > 0 ? zs : ze;
      bar(X1 - 0.05, 1.0 + hLow, zLow, X1 - 0.05, 1.0 + hTop + 0.2, zTop, 0.035);
      bar(X1 - 0.05, hLow, zLow, X1 - 0.05, hLow + 1.0, zLow, 0.03);
    };
    stairs(-36.0, -30.22, 0.4, 0.4, 6);   // 出生区 → 集装箱顶
    stairs(Z1, -0.2, 2.2, -0.4, 6);       // 走道尽头 → 中线吊机腿旁
  }
}

// ---------- 性能：不会动的东西冻结矩阵（每帧不再重算它们的位置），去掉“透射”玻璃（会让整个场景多渲染一遍） ----------
function freezeStatic(root) {
  root.updateMatrixWorld(true);
  root.traverse((o) => { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; });
  noTransmission(root);
}
function noTransmission(root) {
  root.traverse((o) => {
    if (!o.material) return;
    for (const m of [].concat(o.material)) if (m && m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, 0.18); m.depthWrite = false; m.needsUpdate = true; }
  });
}

// 把冻结的静态网格按“材质 + 投影设置 + 是否属于靶场要藏的那组”合并：几百次绘制调用 → 几十次（CPU 提交绘制是这游戏最大的瓶颈）
// 着色器里的细节贴图都按世界坐标采样，合并（把变换烘进顶点）后外观不变
function mergeStatic() {
  const arenaSet = new Set(ARENA.objs), groups = new Map(), _b = new THREE.Box3();
  const inArena = (o) => { for (let p = o; p; p = p.parent) if (arenaSet.has(p)) return true; return false; };
  const sig = (g) => Object.keys(g.attributes).sort().map((k) => k + g.attributes[k].itemSize + (g.attributes[k].normalized ? 'n' : '')).join(',') + (g.index ? '|i' : '|n');
  scene.updateMatrixWorld();
  scene.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || Array.isArray(o.material) || o.matrixWorldAutoUpdate !== false) return;
    const m = o.material; if (!m || m.transparent || o.morphTargetInfluences || o.renderOrder || o.userData.noMerge) return;
    for (let p = o; p; p = p.parent) if (!p.visible && !arenaSet.has(p)) return;
    const g = o.geometry; if (!g || !g.attributes.position || g.morphAttributes.position) return;
    const key = [m.uuid, o.castShadow, o.receiveShadow, o.customDepthMaterial ? o.customDepthMaterial.uuid : '', inArena(o), o.frustumCulled, sig(g)].join('/');
    let gr = groups.get(key); if (!gr) groups.set(key, (gr = { mat: m, src: [] })); gr.src.push(o);
  });
  // Very large material batches spanning both banks defeat frustum culling.
  // Split only dense batches, retaining shared materials and world-space UVs.
  const batches=[];
  for(const gr of groups.values()){
    const cost=gr.src.reduce((n,m)=>n+m.geometry.attributes.position.count,0);
    if(cost<45000 || gr.src.length<3 || !gr.src[0].frustumCulled){
      batches.push(gr);
      continue;
    }
    const cells=new Map(), center=new V3();
    for(const o of gr.src){
      const geo=o.geometry;
      if(!geo.boundingBox)geo.computeBoundingBox();
      geo.boundingBox.getCenter(center).applyMatrix4(o.matrixWorld);
      const key=Math.floor(center.x/25)+','+Math.floor(center.z/25);
      let cell=cells.get(key);
      if(!cell){cell={mat:gr.mat,src:[]};cells.set(key,cell);}
      cell.src.push(o);
    }
    batches.push(...cells.values());
  }
  let before = 0, after = 0;
  for (const gr of batches) {
    before += gr.src.length; if (gr.src.length < 2) { after += gr.src.length; continue; }
    const geos = [], roofBoxes = []; let noRoof = true;
    for (const o of gr.src) {
      const g = o.geometry.clone(); for (const k of Object.keys(g.morphAttributes)) delete g.morphAttributes[k];
      g.applyMatrix4(o.matrixWorld); g.clearGroups(); geos.push(g);
      if (!o.userData.noRoof) { noRoof = false; if (o.userData.roofBoxes) for (const bb of o.userData.roofBoxes) roofBoxes.push(bb.clone().applyMatrix4(o.parent ? o.parent.matrixWorld : new THREE.Matrix4())); else roofBoxes.push(_b.setFromObject(o).clone()); }
    }
    const merged = mergeGeometries(geos); if (!merged) { after += gr.src.length; continue; }
    const s0 = gr.src[0], mm = new THREE.Mesh(merged, gr.mat);
    mm.castShadow = s0.castShadow; mm.receiveShadow = s0.receiveShadow; mm.frustumCulled = s0.frustumCulled;
    if (s0.customDepthMaterial) mm.customDepthMaterial = s0.customDepthMaterial;
    mm.userData.roofBoxes = roofBoxes; if (noRoof) mm.userData.noRoof = true;
    for (const o of gr.src) o.parent && o.parent.remove(o);
    scene.add(mm); freezeStatic(mm); after++;
    if (inArena(s0)) { ARENA.objs.push(mm); mm.visible = !ARENA.hidden; }
  }
  console.log(`[性能] 静态网格合并：${before} → ${after}`);
}

// ---------- 天空 ----------
function buildSky() {
  const geo = new THREE.SphereGeometry(1200, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: SUN_DIR } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 uSun; varying vec3 vDir;
      void main(){
        float h = vDir.y;
        vec3 top = vec3(0.24,0.45,0.72), hor = vec3(0.80,0.84,0.86), low = vec3(0.55,0.62,0.68);
        vec3 col = h > 0.0 ? mix(hor, top, pow(h, 0.55)) : mix(hor, low, clamp(-h*4.0,0.0,1.0));
        float s = max(dot(normalize(vDir), uSun), 0.0);
        col += vec3(1.0,0.85,0.6) * (pow(s, 600.0)*6.0 + pow(s, 12.0)*0.35);
        // 淡淡的云带
        float c = sin(vDir.x*9.0+sin(vDir.z*7.0))*sin(vDir.z*11.0+vDir.x*3.0);
        col = mix(col, vec3(0.95), smoothstep(0.55,0.95,c)*smoothstep(0.02,0.25,h)*0.35);
        gl_FragColor = vec4(col,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
}

// ---------- 海面：多层 Gerstner 浪 + 细碎波纹法线 + 浪尖白沫 + 船身周围的泡沫和航迹 ----------
// 细碎波纹：程序生成一张能无缝平铺的法线图（alpha 通道放高度，给泡沫当噪声用）
const seaNormTex = (() => {
  const S = 256, data = new Uint8Array(S * S * 4);
  const waves = [];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) {
    let kx = 0, ky = 0;
    while (kx === 0 && ky === 0) { kx = Math.round((rnd() - 0.5) * 26); ky = Math.round((rnd() - 0.5) * 26); }
    const k = Math.hypot(kx, ky);
    waves.push([kx, ky, 1 / Math.pow(k, 1.3), rnd() * Math.PI * 2]);
  }
  const hs = new Float32Array(S * S); let hmin = 1e9, hmax = -1e9;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let h = 0, dx = 0, dy = 0;
    for (const [kx, ky, a, ph] of waves) {
      const f = 2 * Math.PI * (kx * x + ky * y) / S + ph;
      h += a * Math.sin(f); const c = a * Math.cos(f) * 2 * Math.PI / S; dx += c * kx; dy += c * ky;
    }
    const i = y * S + x; hs[i] = h; hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
    const sc = 9, nx = -dx * sc, ny = -dy * sc, l = Math.hypot(nx, ny, 1);
    data[i * 4] = (nx / l * 0.5 + 0.5) * 255; data[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; data[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255;
  }
  for (let i = 0; i < S * S; i++) data[i * 4 + 3] = (hs[i] - hmin) / (hmax - hmin) * 255;
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8; t.needsUpdate = true;
  return t;
})();
// 七层浪：方向大致顺风、波长从 52 米到 3 米（[方向x, 方向z, 波长, 陡度]）
const SEA_WAVES = [[0.30, -0.95, 52, 0.11], [-0.25, -0.97, 31, 0.10], [0.62, -0.78, 19, 0.10], [-0.55, -0.83, 12, 0.09],
  [0.10, -0.99, 7.6, 0.08], [0.85, -0.53, 4.8, 0.07], [-0.80, -0.60, 3.1, 0.06]].map(([x, z, l, st]) => { const n = Math.hypot(x, z); return new THREE.Vector4(x / n, z / n, l, st); });
const skyYawU = { value: 0 }; // 天空照片绕竖轴转多少（弧度），天空球和海面反射共用
const seaUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
  uTime: { value: 0 }, uSun: { value: SUN_DIR },
  uDeep: { value: new THREE.Color(0x0b2a3a) }, uSkyTex: { value: null }, uSkyYaw: skyYawU, uNorm: { value: null },
  uSpec: { value: 1 }, uSunCol: { value: new THREE.Color(0xffe0b3) }, uChop: { value: 1 },
  uScatter: { value: new THREE.Color(0x0e4a48) }, uFoamCol: { value: new THREE.Color(0xe8eef2) }, uFlow: { value: 0 },
  // 靠岸：没有航迹和船头浪；左舷（码头、峡湾那边）浪小；倒影里有山
  uDock: { value: 1 }, uCalm: { value: 0.32 }, uMtn: { value: null }, uMtnOn: { value: 0 }, uMtnRefl: { value: new THREE.Color() }, uMtnReflTop: { value: new THREE.Color() },
  uW: { value: SEA_WAVES },
}]);
seaUniforms.uNorm.value = seaNormTex; seaUniforms.uW.value = SEA_WAVES;
let seaMesh = null;
function buildSea() {
  // 网格跟着镜头走：中间密（0.75 米一格）、往外越来越稀，远处一直铺到 1500 米
  const N = 280, R = 1500, pos = new Float32Array((N + 1) * (N + 1) * 3), idx = [];
  const map = (u) => Math.sign(u) * R * (0.06 * Math.abs(u) + 0.94 * Math.pow(Math.abs(u), 3));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = (j * (N + 1) + i) * 3; pos[k] = map(i / N * 2 - 1); pos[k + 1] = 0; pos[k + 2] = map(j / N * 2 - 1);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    fog: true, uniforms: seaUniforms,
    vertexShader: `
      uniform float uTime; uniform float uChop; uniform float uFlow; uniform vec4 uW[7]; uniform float uCalm;
      varying vec3 vWorld; varying vec3 vN; varying float vFold; varying float vH;
      #include <fog_pars_vertex>
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec2 p0 = wp.xz;
        vec2 q = p0 + vec2(0.0, uTime * uFlow);               // 船往前开：海水相对船往后流
        float dist = length(p0 - cameraPosition.xz);
        float calm = mix(1.0, uCalm, smoothstep(-12.0, -45.0, p0.x));   // 码头一侧是港内，浪小
        float steep = min(uChop, 1.45) * calm, amp = max(uChop / 1.45, 1.0);
        vec3 disp = vec3(0.0), T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 0.0, 1.0);
        float fold = 0.0;
        for (int i = 0; i < 7; i++) {
          vec2 D = uW[i].xy; float L = uW[i].z;
          float fade = (1.0 - smoothstep(L * 10.0, L * 30.0, dist)) * (1.0 - 0.7 * smoothstep(220.0, 700.0, dist)); // 远处的浪逐渐压平，免得闪、出条纹
          float k = 6.2831853 / L, c = sqrt(9.8 / k);
          float S = uW[i].w * steep * fade, A = S / k * amp;
          float f = k * (dot(D, q) - c * uTime);
          float sn = sin(f), cs = cos(f);
          disp += vec3(D.x * A * cs, A * sn, D.y * A * cs);
          T += vec3(-D.x * D.x * S * sn, D.x * S * cs, -D.x * D.y * S * sn);
          B += vec3(-D.x * D.y * S * sn, D.y * S * cs, -D.y * D.y * S * sn);
          fold += S * sn;
        }
        wp.xyz += disp;
        vN = normalize(cross(B, T)); vWorld = wp.xyz; vFold = fold; vH = disp.y;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 uSun; uniform vec3 uDeep; uniform float uTime; uniform float uSkyYaw; uniform sampler2D uSkyTex; uniform sampler2D uNorm;
      uniform float uSpec; uniform vec3 uSunCol; uniform float uChop; uniform vec3 uScatter; uniform vec3 uFoamCol; uniform float uFlow;
      uniform float uDock; uniform sampler2D uMtn; uniform float uMtnOn; uniform vec3 uMtnRefl; uniform vec3 uMtnReflTop;
      varying vec3 vWorld; varying vec3 vN; varying float vFold; varying float vH;
      #include <fog_pars_fragment>
      // 船身水线的大致形状（游戏坐标）：船宽 29.4 米，船尾在 z=-99，船头尖在 z=101
      float hullDist(vec2 p) {
        float z = clamp(p.y, -99.0, 101.0);
        float t = clamp((z - 59.0) / 42.0, 0.0, 1.0);
        float hw = 14.4 * (1.0 - pow(t, 1.8));
        float d = abs(p.x) - hw;
        if (p.y < -99.0) d = length(vec2(max(abs(p.x) - 13.5, 0.0), -99.0 - p.y));
        if (p.y > 101.0) d = length(vec2(p.x, p.y - 101.0));
        return d;
      }
      void main(){
        vec3 Vd = cameraPosition - vWorld; float dist = length(Vd); vec3 V = Vd / dist;
        vec2 q = vWorld.xz + vec2(0.0, uTime * uFlow);
        // 三层细波纹，越远越弱
        vec3 n1 = texture2D(uNorm, q / 26.0 + vec2(uTime * 0.011, uTime * 0.006)).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(uNorm, q / 8.3 + vec2(-uTime * 0.019, uTime * 0.015)).xyz * 2.0 - 1.0;
        vec3 n3 = texture2D(uNorm, q / 2.6 + vec2(uTime * 0.037, -uTime * 0.029)).xyz * 2.0 - 1.0;
        vec2 dn = n1.xy + n2.xy * 0.75 + n3.xy * 0.5 * (1.0 - smoothstep(15.0, 80.0, dist));
        float df = mix(0.42, 0.1, smoothstep(25.0, 500.0, dist)) * (0.75 + 0.25 * uChop);
        vec3 N = normalize(vN + vec3(dn.x, 0.0, dn.y) * df);
        float NV = max(dot(N, V), 0.0);
        float F = 0.02 + 0.98 * pow(1.0 - NV, 5.0);
        vec3 R = reflect(-V, N); R.y = max(R.y, 0.02);
        vec2 suv = vec2(fract((atan(R.z, R.x) + uSkyYaw) * 0.15915494 + 0.5), asin(clamp(R.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 refl = texture2D(uSkyTex, suv).rgb;
        // 倒影里的峡湾群山：反射方向低于这个方位上山顶的仰角，就映出山（山脚暗、雪顶亮）
        if (uMtnOn > 0.5) {
          float te = texture2D(uMtn, vec2(atan(R.z, R.x) * 0.15915494 + 0.5, 0.5)).r * 1.5;
          float rt = R.y / max(length(R.xz), 1e-3);
          float m = smoothstep(te + 0.012, te - 0.012, rt);
          refl = mix(refl, mix(uMtnRefl, uMtnReflTop, smoothstep(te * 0.55, te, rt)), m * 0.92);
        }
        // 水体颜色：深海蓝 + 浪尖透光的青绿（逆光看浪尖最明显）
        float sunAmt = clamp(uSun.y * 1.6, 0.15, 1.0);
        vec3 body = uDeep * (0.55 + 0.45 * sunAmt);
        vec2 toPt = normalize(-V.xz + 1e-4), sunH = normalize(uSun.xz + 1e-4);
        float back = pow(max(dot(toPt, sunH), 0.0), 3.0);
        float crest = clamp(vH * 0.7 + 0.25, 0.0, 1.0);
        body += uScatter * crest * (0.18 + 0.9 * back) * sunAmt * (1.0 - smoothstep(60.0, 400.0, dist));
        vec3 col = mix(body, refl, clamp(F, 0.0, 1.0));
        // 太阳反光：尖锐的闪点 + 一条宽一点的光带
        vec3 H = normalize(uSun + V);
        float nh = max(dot(N, H), 0.0);
        col += uSunCol * (pow(nh, 1400.0) * 9.0 + pow(nh, 160.0) * 0.7) * uSpec;
        // 泡沫：浪尖白沫 + 船身周围 + 船头浪 + 船尾航迹 + 开尔文尾浪
        float nz = texture2D(uNorm, q / 11.0 + vec2(uTime * 0.01, 0.0)).a, nz2 = texture2D(uNorm, q / 3.7 - vec2(0.0, uTime * 0.02)).a;
        float noise = nz * 0.6 + nz2 * 0.4;
        float sumS = 0.61 * min(uChop, 1.45);
        float whitecap = smoothstep(0.55, 0.95, vFold / sumS) * smoothstep(0.45, 0.75, noise) * (0.35 + 0.4 * max(uChop - 1.0, 0.0));
        vec2 p = vWorld.xz;
        float hd = hullDist(p);
        float bow = smoothstep(55.0, 100.0, p.y);
        float band = 2.5 + 6.0 * bow * (1.0 - uDock);
        float hullFoam = (1.0 - smoothstep(0.0, band, hd)) * smoothstep(0.42, 0.85, noise + 0.12 * (1.0 - hd / band));
        float behind = max(-99.0 - p.y, 0.0);
        float wake = step(p.y, -99.0) * (1.0 - smoothstep(6.0 + behind * 0.1, 10.0 + behind * 0.14, abs(p.x))) * exp(-behind / 110.0)
                   * smoothstep(0.5, 0.85, noise + 0.08 * exp(-behind / 30.0));
        float kel = exp(-pow((abs(p.x) - 14.5 - 0.36 * (101.0 - p.y)) / (1.5 + 0.02 * (101.0 - p.y)), 2.0)) * step(p.y, 101.0)
                  * exp(-max(101.0 - p.y, 0.0) / 260.0) * smoothstep(0.4, 0.75, noise) * 0.6;
        float foam = clamp(whitecap + hullFoam * (0.7 - 0.4 * uDock) + (wake * 0.5 + kel) * (1.0 - uDock), 0.0, 1.0) * (0.55 + 0.45 * smoothstep(0.3, 0.7, nz2)); // 泡沫本身也要有疏密，不要一整片白
        vec3 fc = uFoamCol * (0.65 + 0.35 * max(dot(N, uSun), 0.0));
        col = mix(col, fc, foam);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  seaMesh = new THREE.Mesh(geo, mat);
  seaMesh.position.y = -6.5;
  seaMesh.frustumCulled = false;
  seaMesh.userData.noRoof = true;
  scene.add(seaMesh);
}
function updateSea() {
  if (!seaMesh) return;
  seaMesh.position.x = Math.round(camera.position.x / 3) * 3;
  seaMesh.position.z = Math.round(camera.position.z / 3) * 3;
}

// =====================================================================
// 《天际线》灰盒子：map_layout.js 的每个盒子 → 合并网格（mapKit）+ 碰撞盒（addSolid）
//   材质：1 米网格画布贴图，按层不同灰度（第 1 层最暗）；掩体暖灰、楼梯 / 脚手架蓝灰、安全网半透明绿
//   护栏：看得见的 1.1 米栏杆是一块碰撞（airAbove = airAboveWorld(box)，世界 y）；
//         有 wallTo 的再往上补一块看不见的空气墙（只挡人：子弹 / 视线穿过，手雷也穿过 noNade）
//   安全网（net / nocollide）：只有外观
//   主楼所有盒子（含掩体）永久存在；靶场是 x≈140 处单独的楼板（RANGE_ORIGIN），只在靶场模式里存在
// =====================================================================
function gridTex(base, line) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = line; g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);   // 每格上、左两条线：平铺后就是 1 米网格
    g.globalAlpha = 0.3; g.fillRect(0, h / 2, w, 1); g.fillRect(w / 2, 0, 1, h); g.globalAlpha = 1; // 半米细线
  });
}
const SKY_MAT = (() => {
  const m = (base, line) => new THREE.MeshStandardMaterial({ map: gridTex(base, line), roughness: 0.92, metalness: 0, vertexColors: true });
  const net = new THREE.MeshStandardMaterial({ color: 0x3f8f4a, roughness: 0.9, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
  net.userData.noCast = true;
  return {
    L1: m('#74777a', '#55585b'), L2: m('#a2a4a6', '#7e8082'), L3: m('#bcbec0', '#97999b'),
    cover: m('#ab9c8b', '#87796a'), stair: m('#8494a4', '#64727f'),
    // 灰盒子图例（草图同色）：楼板浅灰、L3 楼板浅绿、核心筒深灰、柱灰、齐腰掩体浅黄、高掩体棕、连廊 / 楼梯蓝、脚手架橙黄、砌体墙砖红（到顶深、半截浅）
    L3slab: m('#b9d2b0', '#94ad8b'), core: m('#5f6266', '#47494d'), column: m('#8b8e91', '#6c6f72'),
    low: m('#d9cd8e', '#b3a76c'), tall: m('#8c6b4b', '#6b5038'), lane: m('#7391bb', '#56739b'), scaffold: m('#d8a543', '#b2852c'),
    brickFull: m('#8f3d30', '#6d2c22'), brickHalf: m('#c27462', '#9d5747'),
    plaster: m('#d6d1c8', '#bdb8ae'), paving: m('#8e8b84', '#77746d'),   // 1.8.0 水乡灰盒子：粉墙、石板地（接近精模的反照率，任务 2 的能见度才量得准；精模到了就藏起来）
    rail: new THREE.MeshStandardMaterial({ color: 0x8d96a0, roughness: 0.6, metalness: 0.3, vertexColors: true }),
    net,
  };
})();
const SKY_TINT = { L1: [0.78, 0.78, 0.8] };   // 第 1 层的掩体、栏杆再压暗一点（楼面本身用更暗的贴图）
const SKY_SURF = { wood: 'wood', metal: 'steel', concrete: 'concrete' }; // concrete：打不穿（penCost 不认识就是 Infinity），脚步 / 弹壳按默认；1.5.1 起弹着按混凝土（粉尘碎屑，不再是金属火星）
const SKY_LOW_PEN = 1.2;  // 掩体高 ≤ LOW(1.1) + 0.1 才能打穿
const SKY_THIN = new Set(['rebar-cage', 'props']);   // 立杆（0.05 米细钢筋）：挡人、挡手雷，子弹几乎不受影响（penK = 1）
const SKY_PEN_K = { 'masonry-half': 3 };             // 半截砌体墙（0.3 米厚）：每米消耗 3 → 打穿一堵 ≈ 0.9，跟 1 米木箱一样（齐腰掩体规矩）
const townV2 = TEST_MAP === 'water2' ? createTown(THREE, pbr, mapKit, makeKit()) : null;
const riverMotion = townV2 ? bankMotion(THREE,scene) : null;
const bankLight = townV2 ? quayLight(THREE) : null;
function skyMatOf(b) {
  if (townV2) return townV2.surface(b);
   // 盒子 → 图例材质
  const t = b.tag || '';
  if (t === 'masonry-full') return SKY_MAT.brickFull;
  if (t === 'masonry-half') return SKY_MAT.brickHalf;
  if (b.kind === 'cover') return b.max[1] - b.min[1] <= SKY_LOW_PEN && !/^hut/.test(t) ? SKY_MAT.low : SKY_MAT.tall;
  if (b.kind === 'stair' || t === 'bridge' || t === 'catwalk') return SKY_MAT.lane;
  if (b.kind === 'scaffold') return SKY_MAT.scaffold;
  if (MAP.id === 'water' && b.kind === 'core') return SKY_MAT.plaster;
  if (MAP.id === 'water' && b.kind === 'slab') return SKY_MAT.paving;
  if (b.kind === 'core') return SKY_MAT.core;
  if (b.kind === 'column') return SKY_MAT.column;
  if (b.level === 'L3') return SKY_MAT.L3slab;
  return SKY_MAT[b.level] || SKY_MAT.L2;
}
function buildSkylineBlockout(layout) {
  let K = mapKit;                               // 1.8.0：水乡样板段的盒子画进 sliceKit（单独成网格，精模载入后只藏这些）
  const sliceKit = makeKit();
  const pick = (b) => { K = WATER_SLICE && b.tag !== 'water' && sliceHidden(b) ? sliceKit : mapKit; };
  const flush = () => { mapKit.flush(); const n0 = scene.children.length; sliceKit.flush(); for (const o of scene.children.slice(n0)) o.userData.siteSlice = true; };
  const vis = (mat, x0, y0, z0, x1, y1, z1, color) => K.box(mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, { color });
  // noPen：打不穿（surf 照留，弹孔、脚步声还是木头 / 铁皮）。布局靠它们挡视线，能穿的话狙击线设计就白做了
  // ——只有齐腰的矮掩体（≤ LOW + 0.1）和细栏杆按 surf 的老规矩能打穿
  const solid = (x0, y0, z0, x1, y1, z1, surf, noPen = false) => {
    const s = addSolid(new THREE.Box3(new V3(x0, y0, z0), new V3(x1, y1, z1)));
    if (SKY_SURF[surf]) s.surf = SKY_SURF[surf];
    if (noPen) s.noPen = true;
    return s;
  };
  const rail = (b) => {
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, h = y1 - y0, tint = SKY_TINT[b.level];
    const s = solid(x0, y0, z0, x1, y1, z1, b.surf);
    const air = airAboveWorld(b);                    // 世界 y（不能直接用 airRel）
    if (air != null) s.airAbove = air;
    if (b.wallTo != null && b.wallTo > y1 + 0.01) {  // 看不见的高墙：子弹、视线、手雷都穿过，只挡人
      const w = solid(x0, y1, z0, x1, b.wallTo, z1);
      w.airAbove = y1 - 0.01; w.noNade = true;
    }
    const hs = Math.min(h, LAYOUT_RAIL_H);
    vis(townV2 ? townV2.surface(b) : SKY_MAT.rail, x0, y0, z0, x1, y0 + hs, z1, tint);
    if (h > LAYOUT_RAIL_H + 0.05) {                  // 脚手架外框这种高的：上面只画立柱 + 横杆
      const ax = x1 - x0 >= z1 - z0, a0 = ax ? x0 : z0, a1 = ax ? x1 : z1, n = Math.max(1, Math.round((a1 - a0) / 2));
      for (let i = 0; i <= n; i++) {
        const c = clamp(a0 + (a1 - a0) * i / n, a0 + 0.04, a1 - 0.04);
        if (ax) vis(SKY_MAT.rail, c - 0.04, y0 + hs, z0, c + 0.04, y1, z1, tint); else vis(SKY_MAT.rail, x0, y0 + hs, c - 0.04, x1, y1, c + 0.04, tint);
      }
      for (let y = y0 + hs + 1.1; y < y1 - 0.3; y += 1.1) vis(SKY_MAT.rail, x0, y - 0.03, z0, x1, y + 0.03, z1, tint);
      vis(SKY_MAT.rail, x0, y1 - 0.06, z0, x1, y1, z1, tint);
    }
  };
  flush();
  const covers = [];
  for (const b of layout.boxes) {
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
    pick(b);
    if (b.kind === 'cover') { covers.push(b); continue; }
    if (b.tag === 'water') { const m = (SKY_MAT.water = SKY_MAT.water || new THREE.MeshStandardMaterial({ color: 0x4f8fb0, roughness: MAP.id === 'water' ? 0.55 : 0.15, metalness: 0.1, transparent: true, opacity: 0.6, depthWrite: false })); vis(m, x0, y0, z0, x1, y1, z1); continue; } // 测试地图的水面（1.8.0 水乡：太阳贴地平线，0.15 的镜面高光加泛光把河里的人整个吃掉；任务 4 换成真水面前先磨砂一点）
    if (b.kind === 'net' || b.nocollide) { vis(SKY_MAT.net, x0, y0, z0, x1, y1, z1); continue; }
    if (townV2 && (b.tag === 'bankEdge' || b.tag === 'watergate')) {
      const edge = solid(x0,y0,z0,x1,y1,z1,b.surf);
      edge.airAbove = airAboveWorld(b);
      edge.noNade = true;
      continue;
    }
    if (b.tag === 'watergate') { vis(SKY_MAT.net, x0, y0, z0, x1, y1, z1); solid(x0, y0, z0, x1, y1, z1, b.surf).airAbove = airAboveWorld(b); continue; } // 1.8.0 水乡河道两头的水栅：拦人，子弹、视线整段穿过（airRel 0）
    if (b.kind === 'rail') { rail(b); continue; }
    if (SKY_THIN.has(b.tag)) { vis(SKY_MAT.rail, x0, y0, z0, x1, y1, z1, SKY_TINT[b.level]); solid(x0, y0, z0, x1, y1, z1, 'metal').penK = 1; continue; } // 每根 ≈ 0.05 消耗：几乎不挡子弹
    if (townV2?.replacesShell(b)) K=townV2.proxy;
    const mat = skyMatOf(b);
    vis(mat, x0, y0, z0, x1, y1, z1, b.level === 'L1' && mat !== SKY_MAT.L1 ? SKY_TINT.L1 : null);
    solid(x0, y0, z0, x1, y1, z1, b.surf, true);   // 楼板、核心筒、柱子（含板房门边立柱）、楼梯、脚手架：都打不穿
  }
  flush();
  for (const b of covers) {
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
    pick(b);
    vis(skyMatOf(b), x0, y0, z0, x1, y1, z1, SKY_TINT[b.level]);
    const low = y1 - y0 <= SKY_LOW_PEN && !/^hut/.test(b.tag || '');   // 板房顶（0.2 米厚）、墙、门楣、到顶砌体墙也打不穿
    const s = solid(x0, y0, z0, x1, y1, z1, b.surf, !low);
    if (low && SKY_PEN_K[b.tag]) s.penK = SKY_PEN_K[b.tag];
    if (/^masonry/.test(b.tag || '')) s.fx = 'block'; // 1.7.9：砌体墙（精模上是水泥砌块）——没有精模时弹着也按砌块
  }
  flush(); K = mapKit;   // 主楼掩体是永久的，不进 ARENA；靶场楼板在 x≈140，和主楼完全分开（见 RANGE_ORIGIN）
}

if (!LAYOUT_MAP) buildSea();   // 海、旧甲板只属于运输船地图
const _mapC0 = scene.children.length;
if (LAYOUT_MAP) buildSkylineBlockout(LAYOUT);
if (townV2) {
  townV2.build(LAYOUT);
  extraRoof.push(...townV2.quayRoofs);
  const first=scene.children.length;
  townV2.proxy.flush();
  townV2.fallback.push(...scene.children.slice(first));
}
else buildMap();
for (const o of scene.children.slice(_mapC0)) if (o.isMesh || o.isGroup) freezeStatic(o);
const SKY_GREY = LAYOUT_MAP ? scene.children.slice(_mapC0).filter((o) => o.isMesh) : []; // 灰盒子外观：精模载入成功就藏（还留在场景里给挡雨高度图用），失败就留着

// ---------- 《天际线》双塔精模（工具/地图精模/build_site.py 生成，设计见 specs/2026-12-01-skyline-realism-r1）----------
// 只换外观：碰撞、视线、寻路还是布局盒子。模型只有西塔这一半 + 连廊（half / self），东塔是西半克隆后绕 y 转 180°（整图中心对称）。
// 贴图（Poly Haven CC0 扫描，预处理过）在 assets/tex/site/，按网格名配材质；顶点色是 Cycles 烘的环境光遮蔽（AO），只压间接光 + 一点直射漫反射。
const SITE_CFG = {   // 金属度、没有粗糙度贴图时的粗糙度
  conc_slab: { ao: 0.45 }, conc_wall: {}, conc_col: {}, block: {}, ply: {}, timber: {}, bag: {},
  plate: { metal: 0.5, ao: 0.55 }, galv: { metal: 0.3 }, yellow: { metal: 0.1 }, steel: { metal: 0.4 }, oxide: { metal: 0.1 }, rust: { metal: 0.3 },
  container: { metal: 0.2 }, corr: { metal: 0.5 },
  stripe: { rough: 0.55, noNor: true }, net: { net: true }, glass: { color: 0x14191e, rough: 0.08, flat: true }, rubber: { color: 0x080808, rough: 0.8, flat: true },
  // 第二轮（1.7.0）：冲孔钢板围挡（核心筒钢平台挂架，跟安全网一样半透明、不投影）、湿混凝土、白色涂装、钢丝绳（不投影）、航空障碍灯
  perf: { net: true, file: 'perf_diff.png', rough: 0.5, metal: 0.35 }, wet: {}, paint: { metal: 0.15 },
  rope: { color: 0x2b2b2b, rough: 0.45, metal: 0.6, flat: true, noCast: true }, lamp: { color: 0xc8140c, rough: 0.3, flat: true },
  decal: { atlas: true, blend: true }, sign: { atlas: true, rough: 0.6 },   // 贴花图集（canvas 现画，site_decals.js）：decal 透明叠加，sign 不透明（标志牌、横幅）
};
let _siteDecalTex = null;
function siteDecalTex() {
  if (_siteDecalTex) return _siteDecalTex;
  _siteDecalTex = new THREE.CanvasTexture(paintDecalAtlas());
  _siteDecalTex.flipY = false; _siteDecalTex.colorSpace = THREE.SRGBColorSpace; _siteDecalTex.anisotropy = MAX_ANISO;
  SITE_TEX_P.push(Promise.resolve(_siteDecalTex));
  return _siteDecalTex;
}
const SITE_AO = 0.75;
const SITE_TEX_P = [];   // 贴图载入完成的 promise：loadSite 等它们，再预上传显卡 + 预编译着色器（不然开局第一眼卡一下）
function siteTex(file, srgb, dir = 'assets/tex/site/') {
  let t; SITE_TEX_P.push(new Promise((res) => { t = texLoader.load(dir + file, () => res(t), undefined, () => res(null)); }));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; t.flipY = false;   // glTF 的 UV 是上下翻过的（同 GLTFLoader）
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function siteAO(m, k = SITE_AO, gr = 0) {   // k：AO 强度；楼板、钢板桥面这类大片地面用一半（对手脚下的背景别被压暗，可见度检查出生点余量很薄）   // 顶点属性 aoc（烘好的 AO）→ 压间接光（天光、环境反射），直射漫反射压 20%：角落、缝里、掩体脚下有接触阴影
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aoc;\nvarying float vAoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAoc = aoc.r;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAoc;').replace('#include <aomap_fragment>',
      `#include <aomap_fragment>\n{ float sao = mix(1.0, vAoc, ${k.toFixed(2)}); reflectedLight.indirectDiffuse *= sao; reflectedLight.indirectSpecular *= sao; reflectedLight.directDiffuse *= mix(1.0, sao, 0.2); }`);
    grimeHook(sh, gr);
  };
  m.customProgramCacheKey = () => 'siteAO' + k + 'g' + gr;
}
// 照片感 P4：光照贴图（工具/水乡精模/kit.py 的 bake_lightmaps：晚霞的天光 + 所有反弹，不含太阳直射，存 GI / K 的 sRGB PNG，第二套 UV = uv1）。
// 间接漫反射整个换成 光照贴图 × K × GI_GAIN × 反照率（半球光、环境图的漫反射不要了；太阳直射和阴影照旧实时）；环境反射照旧按顶点 AO 压。
// 照照片感对比试验版的 siteGI 写，区别是从光照贴图取，不再是顶点色
let GI_GAIN = 3.0;   // 烘焙的间接光是物理正确的一份，游戏曝光是按原来半球光 + 环境图两份叠着调的，补回亮度。照片感 P4 和能见度一起扫：1.9 / 2.6 / 3.0 / 3.4（账本）
const GI_U = new Set();   // 每个光照贴图材质的 uGiK（调 GI_GAIN 时一起改）
const GI_WB = { value: new THREE.Vector3(1, 1, 1) }, GI_SAT = { value: 1.0 }, GI_SPOCC = { value: 0.0 };   // GI_SAT：光照贴图颜色饱和度（1 = 原样；窄院地面只看得到蓝天，单纯乘白平衡压不干净 → 先往灰拉再乘）
   // 更真实 R1：光照贴图白平衡（烘的是蓝天光，暗部 B/R 1.21 → 偏蓝；水乡 SUNSET.giWB，别的天气 1,1,1），applyWeather 里设
function siteLightmap(m, k, giK, tex, gr = 0) {
  m.lightMap = tex; m.lightMapIntensity = 0;   // 只为了拿到 USE_LIGHTMAP / vLightMapUv（uv1），three 自己那份加法关掉
  const u = { value: giK * GI_GAIN, giK }; GI_U.add(u);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGiK = u; sh.uniforms.uGiWB = GI_WB; sh.uniforms.uGiSat = GI_SAT; sh.uniforms.uSpOcc = GI_SPOCC;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aoc;\nvarying float vAoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAoc = aoc.r;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGiK;\nuniform vec3 uGiWB;\nuniform float uGiSat;\nuniform float uSpOcc;\nvarying float vAoc;').replace('#include <aomap_fragment>',
      `#include <aomap_fragment>\n{ float sao = mix(1.0, vAoc, ${k.toFixed(2)}); vec3 glm = texture2D(lightMap, vLightMapUv).rgb; float glL = dot(glm, vec3(0.2126, 0.7152, 0.0722)); glm = mix(vec3(glL), glm, uGiSat); reflectedLight.indirectDiffuse = glm * uGiWB * uGiK * material.diffuseColor; float spo = clamp(glL * 1.6, 0.0, 1.0); vec3 isp = reflectedLight.indirectSpecular; isp = mix(vec3(dot(isp, vec3(0.2126, 0.7152, 0.0722))), isp, uGiSat); reflectedLight.indirectSpecular = isp * sao * uGiWB * mix(1.0, spo * spo, uSpOcc); reflectedLight.directDiffuse *= mix(1.0, sao, 0.2); }`);
    grimeHook(sh, gr);
  };
  m.customProgramCacheKey = () => 'siteLM' + k + 'g' + gr;
}
// 更真实 R1 镜面遮挡：环境图（天空照片）是无限远、不被墙挡的，窄院地面照样反出整片蓝天 → 用光照贴图亮度（≈ 看得到多少天）压环境反射：亮度 ≥ 0.625 不压，0.3 剩 23%（SUNSET.specOcc 是强度，0 = 关）；反出来的天空也按 giSat 往灰拉
// 照片感 P5：有原因的做旧（设计补充 4.4）。按世界坐标只改反照率（条石磨亮处顺带降粗糙度），参数在 water_data.js 的 GRIME。
// 1 白墙：墙根返潮（≤ dampTop 米、压暗 ≤ dampDark，带一点青灰）+ 竖向雨痕霉斑（两样加起来封顶 15%，不分高低；檐口淌痕、漏痕这些重的交给贴花）。
//   返潮和雨痕取较重的那个，不叠乘：墙根最多暗 dampDark。只上竖着的面
// 2 驳岸条石：waterline 以下湿黑（wetDark），线上 0.25 米一条发白的水渍（mineral），贴水青苔（−1.8 到 −1.2 米）；整体 ±8% 块面深浅
// 3 条石：一块块的深浅在材质变体 slab_d / slab_l 里（build_water.py 随机分），这里只做巷子中线磨亮（wear，粗糙度 × 0.85）+ 大片 ±4% 斑驳
// 4 台阶 / 压顶石 / 茶楼方砖：同 2，朝上的面再一片片磨亮（wear）
// 5 瓦：瓦沟（反照率明显低于平均的地方）长青苔，最多盖 moss
// 6 木头（更真实 R2）：一片片褪色发灰 + 墙脚溅水 + 红褐 / 黄褐深浅；参数 woodGrey / woodLift / woodGreyTint / woodSplash
const GRIME_GLSL = `
#define G_DAMP_TOP ${GRIME.dampTop.toFixed(4)}
#define G_DAMP_DARK ${GRIME.dampDark.toFixed(4)}
#define G_STREAK ${GRIME.streakDark.toFixed(4)}
#define G_BLOT ${GRIME.blotDark.toFixed(4)}
#define G_SB_CAP 0.15
#define G_WATERLINE ${GRIME.waterline.toFixed(4)}
#define G_WET ${GRIME.wetDark.toFixed(4)}
#define G_MINERAL ${GRIME.mineral.toFixed(4)}
#define G_WEAR ${GRIME.wear.toFixed(4)}
#define G_MOSS ${GRIME.moss.toFixed(4)}
#define G_LANE0 ${GRIME.laneZ[0].toFixed(4)}
#define G_LANE1 ${GRIME.laneZ[1].toFixed(4)}
#define G_TILE_L 0.0943   // 工具/水乡精模/albedo.json 里瓦的平均线性亮度
#define G_CREEP_TOP ${GRIME.creepTop.toFixed(4)}
#define G_CREEP ${GRIME.creepDark.toFixed(4)}
#define G_LIME ${GRIME.limeVar.toFixed(4)}
#define G_WOOD_GREY ${GRIME.woodGrey.toFixed(4)}
#define G_WOOD_LIFT ${GRIME.woodLift.toFixed(4)}
#define G_WOOD_TINT vec3(${GRIME.woodGreyTint.map((v) => v.toFixed(4)).join(', ')})
#define G_WOOD_SPLASH ${GRIME.woodSplash.toFixed(4)}
float gHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y); }
float gFbm(vec2 p){ return 0.5 * gNoise(p) + 0.3 * gNoise(p * 2.13 + 7.1) + 0.2 * gNoise(p * 4.71 + 3.3); }
float gWearLane(vec3 p){   // 巷子中线两边 0.25–0.75 米渐隐；东半边按中心对称转回西半边再量
  float z = p.x < 0.0 ? p.z : -p.z;
  float d = min(abs(z - G_LANE0), abs(z - G_LANE1));
  return (1.0 - smoothstep(0.25, 0.75, d)) * (0.6 + 0.4 * gFbm(p.xz * 1.5));
}
vec3 gGrime1(vec3 c, vec3 p, vec3 n){
  float a = p.x + p.z;                                     // 沿墙坐标（朝 x 的墙 x 不变，朝 z 的墙 z 不变）
  float vert = 1.0 - smoothstep(0.4, 0.7, abs(n.y));
  // 返潮（更真实 R2）：潮线 = 大波浪 + 细碎，多数落在 1.35–1.55 米（勒脚 1.2 米上面露出一截潮印），最高 G_CREEP_TOP；
  //   1.3 米以下最重 G_DAMP_DARK，往上平滑过渡到 G_CREEP，封顶 15%。第一版用 lobe² 多数地方只比勒脚高 9 公分，截图里看不出来
  float lobe = gFbm(vec2(a * 0.55, 2.0)), wig = gNoise(vec2(a * 4.5, 7.0));
  float edge = mix(G_DAMP_TOP - 0.05, G_CREEP_TOP, smoothstep(0.25, 0.8, lobe)) + 0.06 * (wig - 0.5);
  float inD = (1.0 - smoothstep(edge - 0.04, edge, p.y)) * step(-0.3, p.y);
  float salt = smoothstep(edge - 0.01, edge + 0.01, p.y) * (1.0 - smoothstep(edge + 0.03, edge + 0.08, p.y));   // 潮线正上方一道发白的盐霜（提亮，不占 15% 压暗额度，让潮线显出来）
  float rim = smoothstep(edge - 0.12, edge - 0.04, p.y);   // 潮线那一圈盐渍略深
  float hs = smoothstep(G_DAMP_TOP - 0.25, G_DAMP_TOP, p.y);
  float dD = min(inD * (0.75 + 0.25 * gFbm(vec2(a * 2.2, p.y * 2.6) + 11.0)) * (1.0 + 0.25 * rim) * mix(G_DAMP_DARK, G_CREEP, hs), mix(G_DAMP_DARK, G_SB_CAP, hs)) * vert;
  float streak = smoothstep(0.5, 0.85, gFbm(vec2(a * 3.5, p.y * 0.22)));
  float blot = smoothstep(0.62, 0.9, gFbm(vec2(a * 0.8, p.y * 0.9) + 5.0));
  // 石灰墙深浅（更真实 R2）：大片 ± G_LIME（压暗那一半算进 15% 封顶）+ 几块补刷过的亮斑（边缘清楚）
  float lm = (gFbm(vec2(a * 0.22, p.y * 0.3) + 21.0) - 0.5) * 2.0;
  float pat = smoothstep(0.70, 0.73, gNoise(vec2(a * 0.75, p.y * 0.6) + 31.0));
  float dS = min(streak * G_STREAK + blot * G_BLOT + max(-lm, 0.0) * G_LIME, G_SB_CAP) * vert;
  c *= 1.0 + ((max(lm, 0.0) * 0.8 + pat * (1.0 - inD) * 0.7) * G_LIME + salt * 0.07) * vert;
  // 返潮偏色：W 是每个通道压暗的倍数（按亮度加权 ≈ 1，只偏色不多压）。蓝通道压得最多 = 暖灰黄的潮印；1.3 米以上那截潮印再黄一点（盐渍）。
  //   更真实 R2 修正：R1 写的 (1.03, 1.0, 0.94) 是红压得多、蓝压得少，结果其实略偏蓝（最暗处约 +1.5%），和用户“不能偏蓝”反了
  vec3 W = mix(vec3(1.0), mix(vec3(0.97, 1.0, 1.08), vec3(0.94, 1.0, 1.2), hs), dD / (dD + dS + 1e-4));
  return c * (1.0 - max(dD, dS) * W);
}
vec3 gGrime2(vec3 c, vec3 p, vec3 n){
  float a = p.x + p.z;
  float line = G_WATERLINE + 0.10 * (gFbm(vec2(a * 2.0, 1.0)) - 0.5);
  float wet = 1.0 - smoothstep(line - 0.05, line + 0.05, p.y);
  float mineral = smoothstep(line - 0.02, line + 0.04, p.y) * (1.0 - smoothstep(line + 0.12, line + 0.25, p.y)) * (0.6 + 0.4 * gFbm(vec2(a * 3.0, p.y * 8.0)));
  float algae = wet * (1.0 - smoothstep(-1.8, -1.2, p.y)) * smoothstep(0.35, 0.7, gFbm(vec2(a * 4.0, p.y * 6.0)));
  c *= 1.0 - wet * G_WET;
  c = mix(c, vec3(0.13, 0.17, 0.08), algae * 0.6);
  c *= 1.0 + mineral * G_MINERAL;
  return c * (0.92 + 0.16 * gFbm(vec2(a * 1.7, p.y * 1.7)));
}
vec3 gGrime3(vec3 c, vec3 p, vec3 n){ return c * (1.0 + gWearLane(p) * G_WEAR) * (0.96 + 0.08 * gFbm(p.xz * 0.35)); }
vec3 gGrime4(vec3 c, vec3 p, vec3 n){
  float top = smoothstep(0.7, 0.9, n.y);
  return gGrime2(c, p, n) * (1.0 + top * G_WEAR * smoothstep(0.4, 0.8, gFbm(p.xz * 1.2 + 9.0)));
}
// 6 木头（更真实 R2，参考照 09）：一片片晒褪色发灰（竖向拉长，雨水顺着冲），灰比原色亮一点、偏暖；墙脚溅水压暗；整片带一点红褐 / 黄褐深浅（不偏蓝）
vec3 gGrime6(vec3 c, vec3 p, vec3 n){
  float a = p.x + p.z;
  float vert = 1.0 - smoothstep(0.4, 0.7, abs(n.y));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float k = smoothstep(0.32, 0.72, gFbm(vec2(a * 2.6, p.y * 0.45) + 41.0)) * G_WOOD_GREY;
  c = mix(c, l * G_WOOD_LIFT * G_WOOD_TINT, k);
  c *= mix(vec3(1.0), vec3(1.06, 0.98, 0.92), gNoise(vec2(a * 1.3, p.y * 0.2) + 51.0));
  float sp = (1.0 - smoothstep(0.3 + 0.2 * gNoise(vec2(a * 3.0, 3.0)), 0.6, p.y)) * step(-0.3, p.y);
  return c * (1.0 - sp * G_WOOD_SPLASH * vert);
}
vec3 gGrime5(vec3 c, vec3 p, vec3 n){
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float m = (1.0 - smoothstep(0.45 * G_TILE_L, 0.8 * G_TILE_L, l)) * smoothstep(0.4, 0.75, gFbm(p.xz * 0.9 + 3.0)) * G_MOSS;
  return mix(c, vec3(0.06, 0.075, 0.03), m);
}
`;
function grimeHook(sh, gr) {
  if (!gr) return;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nvarying vec3 vNw;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vNw = normalize(mat3(modelMatrix) * objectNormal);');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nvarying vec3 vNw;\n' + GRIME_GLSL)
    .replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.rgb = gGrime${gr}(diffuseColor.rgb, vWp, normalize(vNw));`);
  if (gr === 3) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - 0.15 * gWearLane(vWp);');
}
function setGiGain(g) { GI_GAIN = g; for (const u of GI_U) u.value = u.giK * g; }
function siteLmTex(file, dir, key) {
  return new Promise((res) => {
    const t = texLoader.load(dir + file, () => res(t), undefined, () => res(null));
    t.channel = 1; t.colorSpace = THREE.SRGBColorSpace; t.flipY = false;   // 同 GLTFLoader：glTF 的 UV 上下翻过
    t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;            // 不要 mipmap：远处岛和岛之间 4 像素的边会糊到一起
    t.userData.lm = key;
  });
}
// 照片感 P5：乘法贴花（工具/水乡精模/build_water.py 摆，图集 kit.paint_decal_atlas 画，存线性乘数）。输出 1 − (1 − 贴图) × dark（顶点色 R → aoc），
// 乘到画面上（后期开着时画进线性的渲染目标，乘的是线性亮度）：只压暗；不投影、不写深度、不进光照贴图、不随下雨变暗（noWet）；雾里按同一个雾系数淡回白
function siteMultDecal(t) {
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.userData.noCast = true; m.userData.noWet = true; m.userData.decal = true;
  const fog = AERIAL_ON ? 'float aerD = length( vFogDir ); float fogFactor = aerD <= fogNear ? 0.0 : 1.0 - exp( - ( aerD - fogNear ) / max( fogFar - fogNear, 1e-3 ) );'
    : 'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aoc;\nvarying float vDk;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDk = aoc.r;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vDk;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = 1.0 - ( 1.0 - diffuseColor.rgb ) * vDk;')
      .replace('#include <fog_fragment>', `#ifdef USE_FOG\n${fog}\ngl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 1.0 ), fogFactor );\n#endif`);
  };
  m.customProgramCacheKey = () => 'siteDecal' + AERIAL_ON;
  return m;
}
const siteMats = {};
function siteMat(name, spec = SITE_SPECS.skyline, grp) {
  const c = spec.cfg[name] || {}, dir = spec.texDir;
  const lm = !c.mult && grp && spec.lm && spec.lm[grp];   // 贴花不挂光照贴图（&& 链的最后一项要是那个对象）
  const ck = lm ? grp + ':' + name : name;   // 有光照贴图：每组（half / east / self / full）一份材质，各挂各的图
  if (siteMats[ck]) return siteMats[ck];
  let m;
  if (c.net) {
    m = new THREE.MeshStandardMaterial({ map: siteTex(c.file || 'net_diff.png', true, dir), roughness: c.rough ?? 0.9, metalness: c.metal || 0, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.userData.noCast = true;
  } else if (c.flat) { m = new THREE.MeshStandardMaterial({ color: c.color, roughness: c.rough, metalness: c.metal || 0 }); if (c.noCast) m.userData.noCast = true; }
  else if (c.mult) m = siteMultDecal(siteTex(c.file, false, dir));
  else if (c.atlas) {
    m = new THREE.MeshStandardMaterial({ map: siteDecalTex(), roughness: c.rough ?? 0.85, metalness: 0, transparent: !!c.blend, depthWrite: !c.blend, alphaTest: c.blend ? 0 : 0.5,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.userData.noCast = true;
  }
  else {
    const tn = c.tex || name;   // c.tex：借别的键的贴图（水乡 joint 用 cobble 的，只是不压 AO）
    m = new THREE.MeshStandardMaterial({ map: siteTex(tn + '_diff.jpg', true, dir), metalness: c.metal || 0, roughness: c.rough ?? 1 });
    if (!c.noNor) { m.normalMap = siteTex(tn + '_nor.jpg', false, dir); m.roughnessMap = siteTex(tn + '_rough.jpg', false, dir); }
  }
  if (c.tint) m.color.setScalar(c.tint);   // 照片感 P5：条石一块块的深浅（slab_d / slab_l，同一张贴图）
  if (!c.net && !c.mult) { if (lm && !c.atlas) siteLightmap(m, c.ao ?? SITE_AO, lm.K, lm.tex, c.grime || 0); else siteAO(m, c.ao ?? SITE_AO, c.grime || 0); }
  m.name = 'site_' + name; if (grp) m.userData.siteGroup = grp;
  return (siteMats[ck] = m);
}
async function loadSite() {
  const spec = SITE_SPECS[MAP.id];                // 按地图取：天际线双塔 / 1.8.0 水乡
  if (!spec || TEST_MAP) return; // 测试地图：只有灰盒子
  try {
    const g = await loadGLTF(spec.url);
    const half = g.scene.getObjectByName('half'), self = g.scene.getObjectByName('self'), full = g.scene.getObjectByName('full');   // full：塔吊、贴花（两栋不一样，不克隆）
    if (!half) throw new Error('site.glb 里没有 half');
    const east = half.clone(); east.rotation.y = Math.PI; east.name = 'east';
    // 照片感 P4：有光照贴图（精模带 uv1 + half 节点 extras 有 giK）就按组挂图；东半和西半共用第二套 UV，图是 lm_east、K 是 giKEast
    spec.lm = null;
    let hasUv1 = false; half.traverse((o) => { if (o.isMesh && o.geometry.attributes.uv1) hasUv1 = true; });
    if (hasUv1 && half.userData.giK) {
      const [th, te] = await Promise.all([siteLmTex('lm_half.png', spec.texDir, 'half'), siteLmTex('lm_east.png', spec.texDir, 'east')]);
      if (th && te) {
        spec.lm = { half: { tex: th, K: half.userData.giK }, east: { tex: te, K: half.userData.giKEast || half.userData.giK } };
        for (const [g, n] of [['self', self], ['full', full]]) if (n && n.userData.giK) { const t = await siteLmTex('lm_' + g + '.png', spec.texDir, g); if (t) spec.lm[g] = { tex: t, K: n.userData.giK }; }
      } else console.warn('光照贴图没载到，退回顶点 AO');
    }
    const root = new THREE.Group(); root.name = 'site';
    root.add(half, east); if (self) root.add(self); if (full) root.add(full);
    const metas = [], keys = new Set();
    root.traverse((o) => { if (o.isMesh) metas.push(o); });
    for (const o of metas) {
      const key = o.name.replace(/^(half|self|full)_/, '').replace(/[._]\d+$/, '');
      keys.add(key);
      const geo = o.geometry;
      if (geo.attributes.color) { geo.setAttribute('aoc', geo.attributes.color); geo.deleteAttribute('color'); }
      else if (!spec.cfg[key]?.net && !(spec.cfg[key]?.mult && geo.attributes.aoc)) { const n = geo.attributes.position.count;   // 照片感 P5：东半是 half.clone()，几何体和西半共用——贴花的 aoc（每块的 dark）西半那遍已经挂好，别再填 1 盖掉
        geo.setAttribute('aoc', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); }
      let gp = o; while (gp.parent && gp.parent !== root) gp = gp.parent;
      o.material = siteMat(key, spec, gp.name);
      o.castShadow = !o.material.userData.noCast && key !== 'glass'; o.receiveShadow = true;
      if (o.material.userData.decal) o.renderOrder = -1;   // 照片感 P5：乘法贴花在透明物体里最先画（烟、水面后画，不被它乘暗）
      o.userData.roofBoxes = [];   // 挡雨高度图照旧用灰盒子（藏起来的网格还在）
    }
    const texs = await Promise.all(SITE_TEX_P);
    for (const t of texs) if (t) renderer.initTexture(t);
    scene.add(root);
    freezeStatic(root);
    try { tagSiteFx(metas, spec.fx); } catch (e) { console.warn('弹着材质标注失败（照旧按灰盒子材质）', e); }
    for (const o of SKY_GREY) if (!spec.slice || o.userData.siteSlice) o.visible = false;   // 水乡样板段：只藏精模盖住的那些
    try { renderer.compile(scene, camera); } catch (e) { console.warn('精模着色器预编译失败', e); }
    for (const m of Object.values(siteMats)) if (!m.userData.noWet) wetMats.add(m);
    setWet(!!wx.cur?.wet);
    SITE.root = root; SITE.decalTex = _siteDecalTex; SITE.spec = spec; SITE.meshKeys = [...keys];
  } catch (e) { console.warn('精模加载失败，保留灰盒子', spec.url, e); }
}
const SITE = { root: null };
// 1.7.9：弹着按看得见的材质出效果。灰盒子的 surf 只有木 / 铁 / 混凝土三种，而精模上同一个“混凝土”盒子可能是浇筑柱、水泥砌块墙、
// 一垛水泥袋；“木头”可能是覆膜板。开局一次：把精模每个三角形归到它贴着的那个碰撞盒的那一面（三角形中心在盒子里、离那一面 0.4 米内，
// 法线朝那一面），按面积投票，记在盒子上（s.fxF[面号] = 效果种类，面号同 spawnImpact：-x +x -y +y -z +z）
const SITE_FX = { conc_slab: 'concrete', conc_wall: 'concrete', conc_col: 'concrete', wet: 'concrete', block: 'block', bag: 'bag', ply: 'wood', timber: 'wood',
  plate: 'metal', galv: 'metal', yellow: 'metal', steel: 'metal', oxide: 'metal', rust: 'metal', container: 'metal', corr: 'metal', paint: 'metal', rubber: 'rubber' };
// 1.8.0 水乡精模（工具/水乡精模/build_water.py）：材质键 → 配置、弹着效果
// grime：照片感 P5 做旧模式（GRIME_GLSL 的 gGrime1–5）；tint：反照率乘数
const WATER_CFG = { plaster: { grime: 1 }, plaster_base: { grime: 1 }, tile: { grime: 5 }, ridge: {}, granite: { grime: 2 }, granite_step: { grime: 4 },
  decal: { mult: true, file: 'decal_atlas.png' },
  slab: { ao: 0.45, grime: 3 }, slab_d: { tex: 'slab', ao: 0.45, grime: 3, tint: 1 - GRIME.slabVar }, slab_l: { tex: 'slab', ao: 0.45, grime: 3, tint: 1 + GRIME.slabVar },
  cobble: { ao: 0.45 }, joint: { tex: 'cobble', ao: 0 }, wood_dark: { grime: 6 }, lattice: { grime: 6 }, wood_old: { grime: 6 }, bed: { ao: 0.45 },   // 更真实 R2：木头也做旧
  wire: { flat: true, color: 0x333333, rough: 0.5 } };   // 照片感 P6：电线（纯色，和 build_water.py MAT.wire 同色）
const WATER_FX = { plaster: 'concrete', plaster_base: 'concrete', tile: 'concrete', ridge: 'concrete', granite: 'concrete', granite_step: 'concrete', slab: 'concrete', slab_d: 'concrete', slab_l: 'concrete', cobble: 'concrete', joint: 'concrete', bed: 'concrete',
  wood_dark: 'wood', lattice: 'wood', wood_old: 'wood' };
const SITE_SPECS = {
  skyline: { url: 'assets/models/map/site.glb', texDir: 'assets/tex/site/', cfg: SITE_CFG, fx: SITE_FX, decals: true },
  water: { url: 'assets/models/map/water.glb', texDir: 'assets/tex/water/', cfg: WATER_CFG, fx: WATER_FX, slice: WATER_SLICE },
};
// 检查用：精模的网格（mergeStatic 之后会合并进场景根上，所以按材质名找）、射线
function siteMeshes() { const out = []; scene.traverse((o) => { if (o.isMesh && o.visible && o.material && String(o.material.name).startsWith('site_')) out.push(o); }); return out; }
const _siteRC = new THREE.Raycaster();
function siteRay(o, d, far, list = siteMeshes()) { _siteRC.set(o, d); _siteRC.near = 0; _siteRC.far = far; const h = _siteRC.intersectObjects(list, false); return h.length ? h[0] : null; }
function propMeshes() { const out = []; scene.traverse((o) => { if (o.isMesh && o.visible && o.material && String(o.material.name).startsWith('prop_')) out.push(o); }); return out; }   // 1.8.0 水乡小物件（材质名加了 prop_ 前缀，合并后照样找得到）
function siteRayClear(a, b) { const A = new V3(...a), D = new V3(...b).sub(A), L = D.length(); return !siteRay(A, D.normalize(), L, siteMeshes().concat(propMeshes())); }
// 灰盒子和精模对不对得上：每个盒子每个朝外的面，从面中心外 1 米（前面有别的盒子就到它跟前）往里打一条射线，打到精模的点离盒子面 ≤ tol。
// 不查：core 的顶面（精模上面是坡屋顶 / 瓦压顶）、贴着别的盒子的面、朝图外 / 地下的面
function siteFaceMatch(boxes, tol = 0.15) {
  const all = LAYOUT.boxes.filter((b) => !b.nocollide), list = siteMeshes(), bad = [];
  const treeList = list.concat(propMeshes().filter((o) => /^prop_(bark|cover)/.test(o.material.name)));   // 1.8.0：树干由小物件出，只认树皮，不认树叶；更真实 R1：掩体也可以由小物件出（材质名 cover_ 开头，比如茶楼门口那摞木箱）→ 所有盒子都用这份（树皮 / 掩体小件只摆在自己的盒子上，不会顶替别的盒子）
  const ext = [0, 1, 2].map((i) => [Math.min(...all.map((b) => b.min[i])), Math.max(...all.map((b) => b.max[i]))]);
  const inBox = (p, b) => p[0] > b.min[0] - 1e-3 && p[0] < b.max[0] + 1e-3 && p[1] > b.min[1] - 1e-3 && p[1] < b.max[1] + 1e-3 && p[2] > b.min[2] - 1e-3 && p[2] < b.max[2] + 1e-3;
  let n = 0;
  for (const b of boxes) for (let f = 0; f < 6; f++) {
    const ax = f >> 1, sg = f & 1 ? 1 : -1;
    if (b.kind === 'core' && ax === 1 && sg > 0) continue;
    if (b.tag === 'tree' && ax === 1 && sg > 0) continue;   // 树盒子顶面是树冠，不是平顶
    const c = [(b.min[0] + b.max[0]) / 2 + 0.013, (b.min[1] + b.max[1]) / 2 + 0.011, (b.min[2] + b.max[2]) / 2 + 0.017];
    c[ax] = sg > 0 ? b.max[ax] : b.min[ax];
    const out = c.slice(); out[ax] += sg * 0.05;
    if (all.some((o) => o !== b && inBox(out, o))) continue;
    // 起点：面外 1 米；前面 1 米内有别的盒子（比如柜台离墙 0.4 米）就停在那个盒子跟前
    let free = 1;
    for (const o of all) {
      if (o === b || [0, 1, 2].some((i) => i !== ax && (c[i] < o.min[i] || c[i] > o.max[i]))) continue;
      const dd = sg > 0 ? o.min[ax] - c[ax] : c[ax] - o.max[ax];
      if (dd > -1e-3 && dd - 0.02 < free) free = dd - 0.02;
    }
    if (free < 0.15) continue;
    const st = c.slice(); st[ax] += sg * free;
    if (st[0] < ext[0][0] || st[0] > ext[0][1] || st[2] < ext[2][0] || st[2] > ext[2][1] || st[1] < ext[1][0]) continue;
    n++;
    const dir = [0, 0, 0]; dir[ax] = -sg;
    const h = siteRay(new V3(...st), new V3(...dir), free + 1, treeList), err = h ? Math.abs(h.distance - free) : null;
    if (err == null || err > tol) bad.push({ tag: b.tag, kind: b.kind, min: b.min, max: b.max, face: f, err: err == null ? 'miss' : +err.toFixed(3) });
  }
  return { n, bad };
}
function tagSiteFx(metas, fx = SITE_FX) {
  const C = 4, grid = new Map(), cell = (x, z) => Math.floor(x / C) + ',' + Math.floor(z / C);
  for (const b of solids) for (let x = Math.floor((b.min.x - 0.1) / C); x <= Math.floor((b.max.x + 0.1) / C); x++) for (let z = Math.floor((b.min.z - 0.1) / C); z <= Math.floor((b.max.z + 0.1) / C); z++) {
    const k = x + ',' + z; let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(b);
  }
  const A = new V3(), B = new V3(), Cc = new V3(), e1 = new V3(), e2 = new V3(), nr = new V3(), c = new V3(), votes = new Map();
  for (const o of metas) {
    const kind = fx[o.name.replace(/^(half|self|full)_/, '').replace(/[._]\d+$/, '')]; if (!kind) continue;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count, M = o.matrixWorld;
    for (let i = 0; i < n; i += 3) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
      A.fromBufferAttribute(pos, ia).applyMatrix4(M); B.fromBufferAttribute(pos, ib).applyMatrix4(M); Cc.fromBufferAttribute(pos, ic).applyMatrix4(M);
      nr.crossVectors(e1.subVectors(B, A), e2.subVectors(Cc, A)); const area = nr.length() * 0.5; if (area < 1e-5) continue; nr.divideScalar(area * 2);
      c.copy(A).add(B).add(Cc).divideScalar(3);
      const ax = Math.abs(nr.x) >= Math.abs(nr.y) && Math.abs(nr.x) >= Math.abs(nr.z) ? 0 : Math.abs(nr.y) >= Math.abs(nr.z) ? 1 : 2, pos1 = nr.getComponent(ax) > 0, face = ax * 2 + (pos1 ? 1 : 0);
      for (const b of grid.get(cell(c.x, c.z)) || []) {
        if (c.x < b.min.x - 0.1 || c.x > b.max.x + 0.1 || c.y < b.min.y - 0.1 || c.y > b.max.y + 0.1 || c.z < b.min.z - 0.1 || c.z > b.max.z + 0.1) continue;
        const d = pos1 ? b.max.getComponent(ax) - c.getComponent(ax) : c.getComponent(ax) - b.min.getComponent(ax);
        if (d > 0.4 || d < -0.1) continue;
        let v = votes.get(b); if (!v) votes.set(b, (v = [{}, {}, {}, {}, {}, {}]));
        v[face][kind] = (v[face][kind] || 0) + area;
      }
    }
  }
  let nb = 0;
  for (const [b, v] of votes) {
    b.fxF = v.map((f) => { let best = null, ba = 0; for (const k in f) if (f[k] > ba) { ba = f[k]; best = k; } return best; });
    nb++;
  }
  SITE.fxTagged = nb;
}

// =====================================================================
// 天气系统：晴天 / 黄昏 / 海雾 / 暴雨。天空是 Poly Haven 的全景天空照片（CC0），
// 同一张图也拿来做金属、油漆表面的环境反射和海面倒影；阳光方向和照片里的太阳对齐
// =====================================================================
const WEATHERS = [
  { id: 'clear', name: '晴天', sky: 'sky.jpg', sun: [0.588, 0.809, 0], skyYaw: 0.629, sunCol: 0xfff6ea, sunI: 3.7,
    hemiSky: 0xcfe0f2, hemiGnd: 0x8a7e6a, hemiI: 1.1, fog: 0xbfd0e0, fogN: 160, fogF: 1500, haze: 0.18, exp: 1.1,
    deep: 0x07263d, scatter: 0x0b4a52, spec: 1, specCol: 0xfff0d6, chop: 1, vmHemi: 1.6, vmSunI: 2.4, vmSunCol: 0xfff3e2, vmEnv: 1.15, vmRim: 0.8, sat: 0.95, tint: [1, 1, 1], bloom: 0.2, vig: 0.2, contrast: 1.03 },
  // 黄昏太阳正在船侧（海那一侧）：两边都是侧光，谁也不逆光。skyYaw = 天空照片里太阳原来的方位角，转过来对齐
  { id: 'dusk', name: '黄昏', sky: 'sky_dusk_glow.jpg', sun: [0.991, 0.2, 0], skyYaw: 0.841, sunCol: 0xffa25a, sunI: 2.7,
    hemiSky: 0xb4b4d0, hemiGnd: 0x7a6a5a, hemiI: 1.35, fog: 0xa8999a, fogN: 120, fogF: 1100, haze: 0.45, exp: 1.32, fill: 0.3,
    deep: 0x0a1824, spec: 1.6, specCol: 0xffa060, chop: 1, vmHemi: 1.25, vmSunI: 2.0, vmSunCol: 0xffb27a, vmEnv: 0.6, vmRim: 1.0, vmRimCol: 0xffc9a0, sat: 0.88, tint: [1.03, 0.99, 0.96], bloom: 0.3, shadowExt: 78, vig: 0.22, contrast: 1.04 },
  { id: 'fog', name: '海雾', sky: 'sky_fog.jpg', sun: [0.506, 0.769, 0.39], sunCol: 0xfff2e0, sunI: 1.4,
    hemiSky: 0xd8dce4, hemiGnd: 0x7e7a72, hemiI: 1.0, fog: 0xc6c8ce, fogN: 6, fogF: 125, haze: 0.95, exp: 1.0,
    deep: 0x2a3a44, spec: 0.25, specCol: 0xffffff, chop: 1, vmHemi: 1.9, vmSunI: 1.1, vmSunCol: 0xfff4e6, vmEnv: 1.1, vmRim: 0.7, sat: 0.72, tint: [0.99, 1, 1.01], bloom: 0.18, vig: 0.22, contrast: 1.06 },
  { id: 'rain', name: '暴雨', sky: 'sky_overcast.jpg', sun: [0.5, 0.8, 0.33], sunCol: 0xd8dee6, sunI: 0.75,
    hemiSky: 0xb4bec8, hemiGnd: 0x55585a, hemiI: 1.35, fog: 0x8e959f, fogN: 12, fogF: 165, haze: 0.85, exp: 1.12, fill: 0.28,
    deep: 0x16232b, spec: 0.12, specCol: 0xffffff, chop: 2.2, vmHemi: 1.7, vmSunI: 0.8, vmSunCol: 0xdde4ee, vmEnv: 1.1, vmRim: 0.75, sat: 0.66, tint: [0.97, 1, 1.03], bloom: 0.2, rain: true, wet: true, vig: 0.22, contrast: 1.06 },
  // 天际线专用：白天晴天（冲刺 A1，用户嫌蓝调“不好看不真实”）。数值从 farview_data.js 的 SKYDAY 来，远景层 / 全景图用同一组
  // 水乡的开放式檐廊有石板反光，降低封闭塔楼专用的人物补光。
  skydayWeather(townV2 ? {...SKYDAY,fillIn:.33} : SKYDAY),
  sunsetWeather(SUNSET),
  ...(townV2 ? townPresets() : []),
];
function skydayWeather(S) {
  const az = S.sunAzimuthDeg * Math.PI / 180, el = S.sunElevDeg * Math.PI / 180;
  return { id: 'skyday', name: '晴天', sky: S.photo, only: 'skyline', day: true,
    sun: [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)],
    skyYaw: 2 * Math.PI * (S.photoSunU - 0.5) - az,   // 天空照片转到太阳在 az：着色器 u = (atan(z, x) + yaw) / 2π + 0.5，太阳方向 u 要等于照片里的 photoSunU
    sunCol: S.sunCol, sunI: S.sunI, hemiSky: S.hemiSky, hemiGnd: S.hemiGnd, hemiI: S.hemiI, fog: S.fog, fogN: S.fogN, fogF: S.fogF, farFogN: S.farFogN, farFogF: S.farFogF, haze: S.haze, exp: S.exp,
    deep: 0x07263d, scatter: 0x0b4a52, spec: 1, specCol: 0xfff0d6, chop: 1, fill: S.fill, fillIn: S.fillIn, dimOut: S.dimOut, dimIn: S.dimIn, pano: 'assets/sky/day_pano.png', skyGain: S.skyGain, farHemiK: S.farHemiK, farSunK: S.farSunK,
    vmHemi: 1.6, vmSunI: 2.4, vmSunCol: 0xfff3e2, vmEnv: 1.15, vmRim: 0.8, sat: S.sat, tint: S.tint, bloom: S.bloom, shadowExt: 78, vig: S.vig, contrast: S.contrast };
}
// 1.8.0 水乡晚霞（只属于水乡）：太阳顺河道在西头、贴着屋顶；光影照真实的来（不靠“图外房子不投影”、不把太阳抬过 8°）。
// 天空走主场景的天空球（水乡没有《天际线》那种远景层，任务 5 再加），照片过后期 ACES，靠 skyGain 补亮
function sunsetWeather(S) {
  const az = S.sunBearingDeg * Math.PI / 180;     // 罗盘方位 = atan2(z, x)，和 skydayWeather 的 az 同一个约定
  return { id: 'sunset', name: '晚霞', sky: S.photo, only: 'water', day: true,
    sun: bearingToDir(S.sunBearingDeg, S.sunElevDeg),
    skyYaw: 2 * Math.PI * (S.photoSunU - 0.5) - az,
    sunCol: S.sunCol, sunI: S.sunI, hemiSky: S.hemiSky, hemiGnd: S.hemiGnd, hemiI: S.hemiI, fog: S.fog, fogN: S.fogN, fogF: S.fogF, farFogN: S.farFogN, farFogF: S.farFogF, haze: S.haze, exp: S.exp,
    deep: 0x1a1c24, scatter: 0x3a3428, spec: 1.4, specCol: 0xffb070, chop: 0.6, fill: S.fill, fillIn: S.fillIn, dimOut: S.dimOut, dimIn: S.dimIn, skyGain: S.skyGain, farHemiK: S.farHemiK, farSunK: S.farSunK,
    vmHemi: 1.4, vmSunI: 2.0, vmSunCol: 0xffc090, vmEnv: 0.9, vmRim: 1.0, vmRimCol: 0xffc9a0, sat: S.sat, tint: S.tint, bloom: S.bloom, shadowExt: S.shadowExt, vig: S.vig, contrast: S.contrast,
    aerial: S.aerial, farAerial: S.farAerial, shadowTint: S.shadowTint, highTint: S.highTint, aoI: S.aoI, giGain: S.giGain, giWB: S.giWB, giSat: S.giSat, specOcc: S.specOcc };
}
const wx = { idx: 0, cur: WEATHERS[0], flash: 0, boltT: -1, nextBolt: 0, thunderAt: 0, rainLoop: null, covered: 0 };

// 天空球：全景照片 + 地平线附近融进雾色（大雾/暴雨时远处的海和天连成一片）
const skyUniforms = { uTownSky:{value:0}, uTownSun:{value:SUN_DIR}, uTex: { value: null }, fogColor: { value: scene.fog.color }, uHaze: { value: 0.3 }, uFlash: { value: 0 }, uSkyYaw: skyYawU, uGain: { value: 1 },
  uGrad: { value: 0 }, uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uGlowDir: { value: new V3(0, 0, 1) }, uGlowW: { value: 0.5 } }; // uGrad = 1：不用照片，按天顶 / 地平线 / 余晖三色画渐变（蓝调）
const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1300, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
  vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    ${townSky}
    uniform sampler2D uTex; uniform vec3 fogColor; uniform float uHaze; uniform float uFlash; uniform float uSkyYaw; uniform float uGain; varying vec3 vDir;
    uniform float uGrad; uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uGlow; uniform vec3 uGlowDir; uniform float uGlowW;
    void main(){
      vec3 d = normalize(vDir);
      vec3 c;
      if (uGrad > 0.5) {
        // 蓝调渐变：地平线 → 天顶，太阳那一侧地平线上一条横向的暖色余晖（线性色空间里算，颜色 uniform 已转线性）
        float up = clamp(d.y, 0.0, 1.0);
        c = mix(uHor, uTop, pow(up, 0.55));
        vec2 hd = normalize(d.xz + 1e-5), gd = normalize(uGlowDir.xz);
        float side = pow(max(dot(hd, gd), 0.0), 1.0 / max(uGlowW, 0.05) * 2.0);
        float band = exp(-max(d.y + 0.02, 0.0) * 9.0) * side;
        c = mix(c, uGlow, clamp(band, 0.0, 1.0) * 0.85);
        c = mix(c, uHor * 0.55, smoothstep(0.0, -0.25, d.y));   // 地平线以下（被远景城市挡住的地方）压暗一点
      } else {
        vec2 uv = vec2(fract((atan(d.z, d.x) + uSkyYaw) * 0.15915494 + 0.5), asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        c = townDome(uTex,uv,d,uGain);   // uGain：天际线的天空走远景层 → 后期 ACES 色调映射会把照片压暗，按天气补回来（轮船图天空不过色调映射，= 1）
      }
      c *= 1.0 + uFlash * 3.0;
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
      float h = 1.0 - smoothstep(-0.03, 0.06 + uHaze * 0.3, d.y);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * (1.0 + uFlash * 2.0), h * uHaze);
    }`,
}));
skyMesh.renderOrder = -10; skyMesh.frustumCulled = false; skyMesh.userData.noRoof = true;

// 遮挡高度图：每 0.5 米一格记录这格最高的东西有多高，雨丝/水花落到这个高度就消失（集装箱里、吊机下不下雨）
const roof = { w: 224, h: 320, x0: -56, z0: -80, cell: 0.5, data: null, tex: null }; // x ∈ [-56, 56)：包住双塔 LAYOUT.bounds（±55）；原来 ±24 只够单楼
function buildRoofMap() {
  const d = new Uint8Array(roof.w * roof.h);
  const b = new THREE.Box3();
  scene.traverse((o) => {
    if (!o.isMesh || o.userData.noRoof) return;
    for (const bb of o.userData.roofBoxes || [b.setFromObject(o)]) rasterRoof(bb);
  });
  for (const bb of extraRoof) rasterRoof(bb);
  function rasterRoof(b) {
    if (b.max.x - b.min.x > 300) return; // 海面
    const top = clamp(Math.round((b.max.y + 10) * 8), 0, 255);
    const i0 = Math.max(0, Math.floor((b.min.x - roof.x0) / roof.cell)), i1 = Math.min(roof.w - 1, Math.floor((b.max.x - roof.x0) / roof.cell));
    const j0 = Math.max(0, Math.floor((b.min.z - roof.z0) / roof.cell)), j1 = Math.min(roof.h - 1, Math.floor((b.max.z - roof.z0) / roof.cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * roof.w + i; if (top > d[k]) d[k] = top; }
  }
  roof.data = d;
  roof.tex = new THREE.DataTexture(d, roof.w, roof.h, THREE.RedFormat, THREE.UnsignedByteType);
  roof.tex.needsUpdate = true;
}
function roofAt(x, z) {
  const i = Math.floor((x - roof.x0) / roof.cell), j = Math.floor((z - roof.z0) / roof.cell);
  if (i < 0 || j < 0 || i >= roof.w || j >= roof.h) return -10;
  return roof.data[j * roof.w + i] / 8 - 10;
}
buildRoofMap();
scene.add(skyMesh);

// 雨丝：几千条短线段在镜头周围的盒子里循环下落（全在显卡里算，不占 CPU）
const RBOX = new V3(34, 24, 34);
const rainUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
  uFine:{value:0},
  uTime: { value: 0 }, uCam: { value: new V3() }, uBox: { value: RBOX.clone() }, uVel: { value: new V3(2.2, -17, 1.2) },
  uRoof: { value: null }, uRoofRect: { value: new THREE.Vector4(roof.x0, roof.z0, 1 / (roof.w * roof.cell), 1 / (roof.h * roof.cell)) },
  uFlash: { value: 0 }, uResY: { value: innerHeight },
}]);
rainUniforms.uRoof.value = roof.tex;
const ROOF_GLSL = `
  uniform sampler2D uRoof; uniform vec4 uRoofRect;
  float roofY(vec2 xz){ return texture2D(uRoof, (xz - uRoofRect.xy) * uRoofRect.zw).r * 255.0 / 8.0 - 10.0; }`;
const rainLines = (() => {
  const N = 7000, pos = new Float32Array(N * 6), end = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const x = Math.random() * RBOX.x, y = Math.random() * RBOX.y, z = Math.random() * RBOX.z;
    pos.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, uniforms: rainUniforms,
    vertexShader: `
      uniform float uFine; uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uVel;
      attribute float aEnd; varying float vA; varying float vEnd;
      ${ROOF_GLSL}
      #include <fog_pars_vertex>
      void main(){
        vec3 rel = mod(position + uVel * uTime * (0.85 + fract(position.x * 7.13) * 0.3) - uCam, uBox) - uBox * 0.5;
        vec3 p = uCam + rel;
        float hidden = max(step(p.y, roofY(p.xz)), step(p.y, -6.4));
        vec4 mvPosition = viewMatrix * vec4(p - uVel * mix(.036,.021,uFine) * aEnd, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float edge = max(abs(rel.x) / uBox.x, abs(rel.z) / uBox.z) * 2.0;
        vA = mix(1.,.44,uFine) * (1.0 - hidden) * (1.0 - smoothstep(0.65, 1.0, edge)) * (1.0 - smoothstep(0.7, 1.0, abs(rel.y) / uBox.y * 2.0)) * smoothstep(0.6, 2.0, length(rel));
        vEnd = aEnd;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uFlash; varying float vA; varying float vEnd;
      #include <fog_pars_fragment>
      void main(){
        gl_FragColor = vec4(vec3(0.72, 0.76, 0.8) * (1.0 + uFlash * 2.0), 0.5 * vA * (1.0 - vEnd * 0.85));
        #include <fog_fragment>
      }`,
  });
  const l = new THREE.LineSegments(g, m); l.frustumCulled = false; l.renderOrder = 5; l.userData.noRoof = true; l.visible = false;
  scene.add(l);
  return l;
})();
// 落地水花：在甲板/箱顶上随机位置一闪一闪的小水点
const splashes = (() => {
  const N = 2200, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) pos.set([Math.random() * RBOX.x, Math.random(), Math.random() * RBOX.z], i * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, uniforms: rainUniforms,
    vertexShader: `
      uniform float uFine;
      uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform float uResY;
      varying float vA;
      ${ROOF_GLSL}
      #include <fog_pars_vertex>
      void main(){
        float cyc = uTime * 2.6 + position.y * 17.0, k = floor(cyc), f = fract(cyc);
        vec2 jit = vec2(fract(sin(k * 12.9898 + position.x * 78.233) * 43758.5453), fract(sin(k * 39.346 + position.z * 11.135) * 24634.634)) * uBox.xz;
        vec2 rel = mod(position.xz + jit - uCam.xz, uBox.xz) - uBox.xz * 0.5;
        vec2 xz = uCam.xz + rel;
        float y = roofY(xz);
        vec4 mvPosition = viewMatrix * vec4(xz.x, y + 0.04, xz.y, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float life = clamp(f / 0.22, 0.0, 1.0);
        gl_PointSize = projectionMatrix[1][1] * uResY * 0.5 * mix(1.,.49,uFine) * (0.03 + life * 0.05) / max(-mvPosition.z, 0.5);
        vA = step(f, 0.22) * (1.0 - life) * step(-9.0, y) * (1.0 - smoothstep(10.0, 16.0, length(rel)));
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying float vA;
      #include <fog_pars_fragment>
      void main(){
        float r = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(0.75, 0.79, 0.84, vA * 0.4 * smoothstep(0.5, 0.25, r));
        #include <fog_fragment>
      }`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 5; p.userData.noRoof = true; p.visible = false;
  scene.add(p);
  return p;
})();
addEventListener('resize', () => { rainUniforms.uResY.value = innerHeight * renderer.getPixelRatio(); });
rainUniforms.uResY.value = innerHeight * renderer.getPixelRatio();

// 湿甲板：下雨时所有表面变暗、变光滑，能反射出天空
const wetMats = new Set();
function setWet(on) {
  scene.traverse((o) => {
    if (!o.isMesh || o.userData.noRoof) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && m.isMeshStandardMaterial && !m.userData.quayWet) wetMats.add(m);
  });
  for (const m of wetMats) {
    if (!m.userData.dry) m.userData.dry = { r: m.roughness, c: m.color.clone(), e: m.envMapIntensity };
    const d = m.userData.dry;
    m.roughness = on ? Math.max(0.12, d.r * (wx.cur.drizzle ? .71:.42)) : d.r;
    m.color.copy(d.c).multiplyScalar(on ? (wx.cur.drizzle ? .84:.66) : 1);
    m.envMapIntensity = on ? d.e * (wx.cur.drizzle?1.17:1.7) : d.e;
  }
}

// 船外风景：左舷码头、港区、峡湾群山（scenery.js）
let scenery = null;
if (!LAYOUT_MAP) try { // 灰盒子阶段不要船外风景（scenery 保持 null，用到的地方都有 if (scenery)）
  scenery = createScenery({ scene, maxAniso: MAX_ANISO, sunDir: SUN_DIR, scanDetail });
  for (const m of scenery.wetMats) wetMats.add(m);
  seaUniforms.uMtn.value = scenery.mtnProfile; seaUniforms.uMtnOn.value = 1;
  seaUniforms.uMtnRefl.value = scenery.mtnRefl; seaUniforms.uMtnReflTop.value = scenery.mtnReflTop;
  scenery.setQuality(settings.quality);
  freezeStatic(scenery.root);
} catch (e) { console.warn('港口风景加载失败', e); }
const skyCache = {};
function loadSky(file, cb) {
  let e = skyCache[file];
  if (e) { if (e.env) cb(e); else e.cbs.push(cb); return; }
  e = skyCache[file] = { tex: null, env: null, cbs: [cb] };
  texLoader.load('assets/tex/' + file, (t) => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; // 关掉 mipmap，避免全景图接缝处出一条细线
    const pm = new THREE.PMREMGenerator(renderer);
    e.env = pm.fromEquirectangular(t).texture; pm.dispose();
    e.tex = t;
    for (const f of e.cbs) f(e);
    e.cbs = [];
  }, undefined, () => {
    delete skyCache[file];
    failLoad(new Error('无法加载天空 ' + file));
  });
}
function pickWeather() {
  if (townV2) return townIndex(WEATHERS,settings.water2Wx);
  if (MAP.id === 'water') return WEATHERS.findIndex((w) => w.id === 'sunset'); // 1.8.0 水乡固定晚霞
  if (LAYOUT_MAP) return WEATHERS.findIndex((w) => w.id === 'skyday'); // 天际线固定白天晴天，天气菜单藏起来
  const pool = WEATHERS.filter((w) => !w.only);   // skyday 只属于天际线，轮船图的随机天气不抽它
  const i = pool.findIndex((w) => w.id === settings.wx);
  return WEATHERS.indexOf(i >= 0 ? pool[i] : pool[(Math.random() * pool.length) | 0]);
}
function applyWeather(i) {
  const W = WEATHERS[clamp(i | 0, 0, WEATHERS.length - 1)];
  wx.idx = WEATHERS.indexOf(W); wx.cur = W;
  bankLight?.update(W);
  townV2?.weather(W);
  skyUniforms.uTownSky.value=W.skyKind??0;
  SUN_DIR.set(...W.sun).normalize();
  sun.position.copy(SUN_DIR).multiplyScalar(80);
  sun.color.set(W.sunCol); sun.intensity = W.sunI;
  const ext = W.shadowExt || 62;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.updateProjectionMatrix();
  hemi.color.set(W.hemiSky); hemi.groundColor.set(W.hemiGnd);
  setGiGain(W.giGain ?? 3.0); GI_WB.value.set(...(W.giWB || [1, 1, 1])); GI_SAT.value = W.giSat ?? 1.0; GI_SPOCC.value = W.specOcc ?? 0;   // 更真实 R1：光照贴图亮度 / 白平衡跟天气走（只有水乡晚霞写了）
  scene.fog.color.set(W.fog); scene.fog.near = W.fogN; scene.fog.far = W.fogF;
  if (AERIAL_ON && W.aerial) { scene.fog.near = W.aerial.start; scene.fog.far = W.aerial.start + 1 / W.aerial.density; }   // 照片感 P4：补丁后的雾块按 near = 起点、far = 起点 + 1/密度 解读
  renderer.toneMappingExposure = W.exp;
  seaUniforms.uSun.value.copy(SUN_DIR);
  seaUniforms.uDeep.value.set(W.deep); seaUniforms.uSpec.value = W.spec; seaUniforms.uSunCol.value.set(W.specCol); seaUniforms.uChop.value = W.chop;
  seaUniforms.uScatter.value.set(W.scatter || 0x0e4a48).multiplyScalar(Math.min(1.2, W.sunI / 3.2));
  seaUniforms.uFoamCol.value.set(W.hemiSky).lerp(new THREE.Color(W.sunCol), 0.5).multiplyScalar(0.55 + 0.25 * Math.min(1.5, W.sunI / 2.5));
  ENEMY_HL.uFill.value = W.fill ?? 0.22; ENEMY_HL.uDim.value = 1;
  vmHemi.intensity = W.vmHemi; vmSun.intensity = W.vmSunI; vmSun.color.set(W.vmSunCol);
  vmLook();
  skyUniforms.uGain.value = W.skyGain ?? 1;
  skyUniforms.uHaze.value = W.haze; skyYawU.value = seaUniforms.uSkyYaw.value = W.skyYaw || 0;
  if (post) { post.grade.uniforms.uSat.value = W.sat; post.grade.uniforms.uTint.value.set(...W.tint); post.bloom.strength = W.bloom; post.grade.uniforms.uVig.value = W.vig ?? 0.55; post.grade.uniforms.uCon.value = W.contrast ?? 1.17; post.grade.uniforms.uShTint.value.set(...(W.shadowTint || [1, 1, 1])); post.grade.uniforms.uHiTint.value.set(...(W.highTint || [1, 1, 1])); post.ao.configuration.intensity = W.aoI ?? 4.5; }
  rainLines.visible = splashes.visible = !!W.rain;
  rainUniforms.uFine.value=W.drizzle?1:0;
  rainUniforms.uVel.value.set(...(W.drizzle?[.82,-8.5,.53]:[2.2,-17,1.2]));
  setWet(!!W.wet);
  updateLamps();
  if (!W.rain && wx.rainLoop) { wx.rainLoop.stop(); wx.rainLoop = null; }
  wx.flash = 0; wx.boltT = -1; wx.thunderAt = 0; wx.nextBolt = elapsed + rand(5, 12);
  skyUniforms.uGrad.value = W.grad ? 1 : 0;
  if (W.grad) {   // 渐变天空：天空球直接画；环境图（反射 / 环境光）用同一个着色器 PMREM 一次，按天气缓存
    const g = W.grad;
    skyUniforms.uTop.value.set(g.top); skyUniforms.uHor.value.set(g.hor); skyUniforms.uGlow.value.set(g.glow); skyUniforms.uGlowW.value = g.glowW;
    skyUniforms.uGlowDir.value.set(Math.cos(g.glowAz), Math.sin(g.sunEl), Math.sin(g.glowAz));
    scene.environment = gradEnv(W); vmScene.environment = vmEnvOf(W);
    if (farView) farView.applyWeather(W, scene.environment);
    if (towerBodies) towerBodies.userData.applyWeather(W);
    return;
  }
  loadSky(W.sky, (e) => {
    if (wx.cur !== W) return;
    skyUniforms.uTex.value = e.tex; seaUniforms.uSkyTex.value = e.tex;
    scene.environment = e.env; vmScene.environment = vmEnvOf(W);
    if (farView) farView.applyWeather(W, e.env);
    if (towerBodies) towerBodies.userData.applyWeather(W);
  });
}
// 1.7.7：第一人称专用的环境反射（只给 vmScene，世界里的材质、可见度检查都不受影响）。
// 天空照片的下半球是镜像的蓝天：枪身上下全反蓝灰色、没有明暗交界，金属读不出来。这里另外 PMREM 一张：
// 上半球 = 同一张天空；下半球 = 被太阳照亮的混凝土地面（脚下暗、远处亮）；地平线上一圈深色楼 / 脚手架剪影。
// 金属件转动时能看到清楚的地平线和剪影掠过，这是“金属感”的主要来源（COD 的枪也是靠周围环境的反射探针）
const vmEnvCache = {};
function vmEnvOf(W) {
  const k = W.id + ':' + (W.grad ? JSON.stringify(W.grad) : W.sky) + ':' + (W.vmGround ?? '');
  if (vmEnvCache[k]) return vmEnvCache[k];
  const gs = new THREE.Scene(), disp = [];
  const skyG = new THREE.SphereGeometry(100, 48, 24); disp.push(skyG);
  // 天空照片是普通照片（不是 HDR）：直接反射，银色金属会整片发蓝发暗。这里去掉一半饱和度、提亮一点（COD 的枪也是偏中性的环境光）
  const skyM = W.grad ? skyMesh.material : new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
    uniforms: { uTex: { value: skyUniforms.uTex.value }, uSkyYaw: { value: skyUniforms.uSkyYaw.value }, uSat: { value: W.vmSkySat ?? 0.5 }, uGain: { value: W.vmSkyGain ?? 1.35 } },
    vertexShader: skyMesh.material.vertexShader,
    fragmentShader: `uniform sampler2D uTex; uniform float uSkyYaw, uSat, uGain; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir);
        vec2 uv = vec2(fract((atan(d.z, d.x) + uSkyYaw) * 0.15915494 + 0.5), asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 c = texture2D(uTex, uv).rgb; c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat) * uGain;
        gl_FragColor = vec4(c, 1.0); }` });
  if (!W.grad) disp.push(skyM);
  gs.add(new THREE.Mesh(skyG, skyM));
  const gC = new THREE.Color(W.hemiGnd).lerp(new THREE.Color(0x9a958c), 0.5).multiplyScalar(W.vmGround ?? 0.85), hz = new THREE.Color(W.fog).multiplyScalar(0.7);
  const gG = new THREE.CircleGeometry(97, 96); gG.rotateX(-Math.PI / 2); disp.push(gG);
  { const P = gG.attributes.position, col = new Float32Array(P.count * 3), c = new THREE.Color();
    for (let i = 0; i < P.count; i++) { const r = Math.hypot(P.getX(i), P.getZ(i)) / 97; c.copy(gC).multiplyScalar(0.55 + 0.45 * r).lerp(hz, Math.pow(r, 6) * 0.6); c.toArray(col, i * 3); } // 脚下暗（自己的影子、楼板），远处亮、带一点雾色
    gG.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
  const gM = new THREE.MeshBasicMaterial({ vertexColors: true }); disp.push(gM);
  const ground = new THREE.Mesh(gG, gM); ground.position.y = -1.7; gs.add(ground);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const bG = new THREE.BoxGeometry(1, 1, 1); disp.push(bG);
  for (let i = 0; i < 48; i++) { // 地平线剪影：近处的柱子 / 脚手架（矮而宽、颜色深），远处的楼（高、偏雾色）
    const a = rnd() * Math.PI * 2, far = rnd() < 0.55, r = far ? 70 + rnd() * 20 : 28 + rnd() * 25, h = far ? 8 + rnd() * 26 : 3 + rnd() * 9, w = far ? 6 + rnd() * 10 : 2 + rnd() * 6;
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(W.fog).multiplyScalar(far ? 0.22 + rnd() * 0.12 : 0.06 + rnd() * 0.06) }); disp.push(m);
    const b = new THREE.Mesh(bG, m); b.scale.set(w, h, w * 0.6); b.position.set(Math.cos(a) * r, h / 2 - 1.7, Math.sin(a) * r); b.rotation.y = -a; gs.add(b);
  }
  const keep = [skyUniforms.uHaze.value, skyUniforms.uGain.value, skyUniforms.uFlash.value];
  skyUniforms.uHaze.value = 0; skyUniforms.uGain.value = 1; skyUniforms.uFlash.value = 0; // 和原来 fromEquirectangular 的亮度一致；不要雾带、不要闪电
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(gs, 0, 0.3, 500).texture;
  pm.dispose(); for (const x of disp) x.dispose();
  [skyUniforms.uHaze.value, skyUniforms.uGain.value, skyUniforms.uFlash.value] = keep;
  return (vmEnvCache[k] = env);
}
function gradEnv(W) {
  const k = 'grad:' + JSON.stringify(W.grad); let e = skyCache[k];   // 颜色变了（调参）就重新生成
  if (e) return e.env;
  const gs = new THREE.Scene(), m = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMesh.material);
  gs.add(m);
  const haze = skyUniforms.uHaze.value; skyUniforms.uHaze.value = 0;   // 环境图里不要地平线雾带
  const pm = new THREE.PMREMGenerator(renderer);
  e = skyCache[k] = { env: pm.fromScene(gs, 0, 1, 500).texture };
  pm.dispose(); m.geometry.dispose(); skyUniforms.uHaze.value = haze;
  return e.env;
}
// ---------- 环境音：海浪、风、海鸥、雾笛……按天气混，靠船边浪声大、钻到棚子底下变闷、爬到高处风大 ----------
// 每种天气各层的音量（再乘设置里的“环境音量”）
const AMB_MIX = {
  clear: { amb_sea: 0.42, amb_wind: 0.12, amb_gulls: 0.2, amb_gusts: 0, horn: null },
  dusk: { amb_sea: 0.38, amb_wind: 0.18, amb_gulls: 0.06, amb_gusts: 0, horn: ['shiphorn', 50, 95] },
  fog: { amb_sea: 0.3, amb_wind: 0.07, amb_gulls: 0, amb_gusts: 0, horn: ['foghorn', 28, 50] },
  rain: { amb_sea: 0.5, amb_wind: 0.2, amb_gulls: 0, amb_gusts: 0.42, horn: null },
};
const AMB = { loops: {}, nextHorn: 0, covered: 0 };
function towerEdge(x, z) { // 离所在塔楼板边（含靠空当那一边）的水平距离；不在任何一栋塔上（连廊、走道）= 0，风最大
  for (const t of LAYOUT.towers) if (x >= t.x0 && x <= t.x1 && z >= t.z0 && z <= t.z1) return Math.min(x - t.x0, t.x1 - x, z - t.z0, t.z1 - z);
  return 0;
}
function updateAmbience(dt) {
  const sky = LAYOUT_MAP; // 摩天楼：没有海、浪、海鸥、船笛、船舱闷声，只留风（越靠楼边越大）
  const mix = AMB_MIX[wx.cur.id] || AMB_MIX.clear, vol = settings.amb ?? 0.8;
  const cp = camera.position;
  const cov = roofAt(cp.x, cp.z) > cp.y + 0.2 ? 1 : 0;
  AMB.covered += (cov - AMB.covered) * Math.min(1, dt * 4);
  const edge = sky ? towerEdge(cp.x, cp.z) : Math.min(MAP.halfW - Math.abs(cp.x), MAP.halfL - Math.abs(cp.z)); // 离船边 / 塔楼板边多远
  const edgeK = clamp(1 - edge / 9, 0, 1), high = clamp((cp.y - 1.6) / 4, 0, 1);
  const tgt = {
    amb_sea: mix.amb_sea * (1 - AMB.covered * 0.6),
    amb_hold: (mix.amb_sea * 0.9) * AMB.covered,                         // 棚子底下：换成闷闷的船舱浪声
    amb_waves: 0.45 * edgeK * (wx.cur.id === 'rain' ? 1.3 : 1) * (1 - AMB.covered * 0.5),
    amb_wind: mix.amb_wind * (1 + high * 0.9) * (1 - AMB.covered * 0.5),
    amb_gusts: mix.amb_gusts * (1 + high * 0.5) * (1 - AMB.covered * 0.4),
    amb_gulls: mix.amb_gulls * (1 - AMB.covered * 0.7),
  };
  if (sky) {
    tgt.amb_sea = tgt.amb_hold = tgt.amb_waves = tgt.amb_gulls = 0;
    tgt.amb_wind = Math.max(mix.amb_wind, 0.18) * (1 + edgeK * 0.9 + high * 0.5) * (1 - AMB.covered * 0.5);
    tgt.amb_gusts = 0.12 * edgeK * (1 - AMB.covered * 0.4);
  }
  for (const k in tgt) {
    const want = tgt[k] * vol;
    let L = AMB.loops[k];
    if (!L && want > 0.001) L = AMB.loops[k] = Sound.loop(k);
    if (!L) continue;
    const g = L.gain.gain; g.value += (want - g.value) * Math.min(1, dt * 1.5);
    L.filter.frequency.value = 9000 - AMB.covered * 7000;
  }
  // 远处的雾笛 / 船笛：从海上某个方向传过来，隔几十秒一声
  if (mix.horn && vol > 0 && !sky) {
    if (!AMB.nextHorn) AMB.nextHorn = elapsed + rand(6, 14);
    if (elapsed > AMB.nextHorn) {
      const a = Math.random() * Math.PI * 2, r = rand(140, 260);
      Sound.play(mix.horn[0], { pos: new V3(cp.x + Math.cos(a) * r, 8, cp.z + Math.sin(a) * r), ref: 60, vol: 1.6 * vol, rate: rand(0.94, 1.04) });
      AMB.nextHorn = elapsed + rand(mix.horn[1], mix.horn[2]);
    }
  } else AMB.nextHorn = 0;
}
function updateWeather(dt) {
  updateAmbience(dt);
  skyMesh.position.copy(camera.position);
  if (scenery) scenery.update(elapsed, camera, renderer);
  updateSea();
  const W = wx.cur;
  if (W.rain) {
    rainUniforms.uTime.value = elapsed;
    rainUniforms.uCam.value.copy(camera.position);
    const cov = roofAt(camera.position.x, camera.position.z) > camera.position.y + 0.2 ? 1 : 0;
    wx.covered += (cov - wx.covered) * Math.min(1, dt * 5); Sound.setEnv(wx.covered);
    if (!wx.rainLoop) wx.rainLoop = Sound.loop('rain');
    if (wx.rainLoop) {
      wx.rainLoop.gain.gain.value = (W.drizzle ? .13:.42) * (1 - wx.covered * 0.45) * (0.5 + 0.5 * (settings.amb ?? 0.8) / 0.8);
      wx.rainLoop.filter.frequency.value = 4200 - wx.covered * 3300;
    }
    // 闪电：两三下快速闪光，过一两秒再传来雷声（远雷闷、近雷脆）
    if (!W.drizzle && elapsed > wx.nextBolt) { wx.boltT = 0; wx.thunderAt = elapsed + rand(0.5, 2.8); wx.nextBolt = elapsed + rand(14, 32); }
    if (wx.boltT >= 0) {
      const t = wx.boltT;
      wx.flash = t < 0.07 ? 1 : t < 0.14 ? 0.15 : t < 0.24 ? 0.75 : 0.75 * Math.exp(-(t - 0.24) * 9);
      wx.boltT += dt;
      if (t > 1) { wx.boltT = -1; wx.flash = 0; }
    }
    if (wx.thunderAt && elapsed > wx.thunderAt) {
      Sound.rr('thunder', { vol: 0.9, rate: rand(0.9, 1.05), lowpass: rand(1800, 4500) }, 'thunder');
      wx.thunderAt = 0;
    }
  } else wx.flash = 0;
  skyUniforms.uFlash.value = wx.flash * 0.5;
  rainUniforms.uFlash.value = wx.flash;
}

// 出生点 [x, y, z]：y 是出生点所在楼面的高度（复活时 y = 它 + 0.01，别写死 0）
const SPAWNS = LAYOUT_MAP
  ? { A: LAYOUT.spawns.A.map((p) => [...p]), B: LAYOUT.spawns.B.map((p) => [...p]) }
  : { A: [[-8, 0, -40], [0, 0, -40.5], [8, 0, -40], [-11.5, 0, -37], [11.5, 0, -37], [-5, 0, -37.5], [5, 0, -37.5]] }; // 旧运输船
if (!SPAWNS.B) SPAWNS.B = SPAWNS.A.map(([x, y, z]) => [-x, y, -z]);

// =====================================================================
// 声音：真实录音为主（各条来源见下方注释和使用说明的素材清单），合成的只剩界面提示音、滑铲摩擦和录音没加载好时的兜底
// =====================================================================
const SETS = { rf_h: 6, smg_h: 6, rf_tail: 0, ar_h: 2, ar_far: 2, pn9_: 3, pn9_far: 2, smg_far: 3, lowk: 2, crk: 2, cs9_: 6, cs556_: 6, cs762_: 5, whiz: 4, hit: 3, head: 3, thump: 5, hurt: 3, land: 4, clink: 5, pin: 1, click: 1, imp_metal: 6, imp_wood: 6, imp_conc: 5, xp_body: 6, xp_crack: 2, xp_far: 2, xp_debris: 3, fb: 6, ring: 1, thunder: 4, heart: 2, wade: 5, splash_in: 2, imp_water: 4 };
// 枪声定版（2026-12-13 用户逐把挑的）：每一枪 = 核心 core（爆裂 + 枪身 + 低频冲击 + 枪机，已经混好）+ 尾音 tail；远处用 far。放在 assets/sfx/gun2/。
// AK / AR-15 / UZI / 狙击：The Free Firearm Sound Library（CC0）的原始录音分层重做，脚本 工具/音效制作/mkgun.py
// MP7：Watson Wu 的 MP7A1 整梭连发原始录音（Sonniss GDC 2018），只切开、不加工，脚本 工具/音效制作/mp7raw.py；按 900 发/分钟放就是原录音。沙鹰：用户选了原来的，不在这张表里
// vol / farVol：把几把枪调到差不多响的倍数（实测）。这几把的文件没加载好时，还是放下面 GUN_RR / GUN_LAYERS 那套旧的兜底
const GUN2 = { pistol: {k:'dg', core:4, vol:1.41}, rifle: { k: 'ak', core: 5, vol: 1.12, farVol: 0.47 }, ar15: { k: 'm4', core: 5, vol: 1.11, farVol: 0.54 }, smg: { k: 'mp7', core: 6, vol: 1.39, farVol: 1.3 }, uzi: { k: 'uzi', core: 5, vol: 1.16, farVol: 0.58 }, sniper: { k: 'sn', core: 4, vol: 1.72, farVol: 0.65 } };
const GUN2_SETS = {}; for (const g of Object.values(GUN2)) { GUN2_SETS[g.k + '_s'] = g.core; GUN2_SETS[g.k + '_t'] = 2; if(g.k!=='dg') GUN2_SETS[g.k + '_f'] = 2; }
let envWet = 0.8;
const SOUND_ROLLOFF = 1.2;
const Sound = (() => {
  let ctx = null, master = null, gunBus = null, gun2Bus = null, lastTail = null, verb = null, verbIn = null;
  const buffers = {};
  function noiseBuf(len, fn) {
    const b = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = fn(i / ctx.sampleRate, Math.random() * 2 - 1);
    return b;
  }
  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = settings.vol; master.connect(ctx.destination);
    // 自己开枪的专用通道：低频加厚 → 压缩（更响但不爆音）→ 一点从船楼弹回来的回声
    gunBus = ctx.createGain();
    const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 160; shelf.gain.value = 6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 6; comp.ratio.value = 5; comp.attack.value = 0.001; comp.release.value = 0.12;
    const makeup = ctx.createGain(); makeup.gain.value = 1.7;
    gunBus.connect(shelf); shelf.connect(comp); comp.connect(makeup); makeup.connect(master);
    const echo = ctx.createDelay(0.5); echo.delayTime.value = 0.13;
    const echoLp = ctx.createBiquadFilter(); echoLp.type = 'lowpass'; echoLp.frequency.value = 1800;
    const echoG = ctx.createGain(); echoG.gain.value = 0.2;
    makeup.connect(echo); echo.connect(echoLp); echoLp.connect(echoG); echoG.connect(master);
    // 新枪声的通道：素材里已经压好、加好低频，这里只防爆音
    gun2Bus = ctx.createGain(); { const lm = ctx.createDynamicsCompressor(); lm.threshold.value = -5; lm.knee.value = 4; lm.ratio.value = 12; lm.attack.value = 0.002; lm.release.value = 0.09; gun2Bus.connect(lm); lm.connect(master); }
    // 环境尾音：枪声在甲板和船楼之间来回反射的那一下“轰——”。卷积混响，脉冲响应用指数衰减的立体声噪声生成
    // （开阔甲板约 1.4 秒；头顶有遮挡时混响更湿、更闷，见 setEnv）。所有枪声（自己的、对面的）都往这里送一点
    { const sr = ctx.sampleRate, len = Math.round(sr * 1.6), ir = ctx.createBuffer(2, len, sr);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0;
        for (let i = 0; i < len; i++) { const t = i / sr, n = Math.random() * 2 - 1; lp += (n - lp) * (0.9 - 0.75 * Math.min(1, t / 1.2)); // 越往后越闷
          const er = (t > 0.018 && t < 0.024) || (t > 0.041 + c * 0.006 && t < 0.047 + c * 0.006) || (t > 0.09 && t < 0.095) ? 2.5 : 1; // 几下早期反射（船楼、集装箱墙）
          d[i] = lp * Math.exp(-t * 4.2) * er * (t < 0.008 ? t / 0.008 : 1); } }
      verb = ctx.createConvolver(); verb.buffer = ir;
      verbIn = ctx.createGain(); verbIn.gain.value = 1;
      const vHp = ctx.createBiquadFilter(); vHp.type = 'highpass'; vHp.frequency.value = 220; // 低频不进混响，免得糊
      const vOut = ctx.createGain(); vOut.gain.value = 0.55;
      verbIn.connect(vHp); vHp.connect(verb); verb.connect(vOut); vOut.connect(master);
      const gSend = ctx.createGain(); gSend.gain.value = 0.22; makeup.connect(gSend); gSend.connect(verbIn); }
    buffers.rifle = noiseBuf(0.35, (t, n) => (n * Math.exp(-t * 22) + Math.sin(t * 2 * Math.PI * 90) * Math.exp(-t * 30) * 1.2) * 0.9);
    buffers.sniper = noiseBuf(1.2, (t, n) => (n * Math.exp(-t * 9) * 0.9 + Math.sin(t * 2 * Math.PI * 60) * Math.exp(-t * 12) * 1.4 + n * 0.25 * Math.exp(-t * 2.5)));
    // 开枪的低频冲击（胸口那一下“咚”）和高频爆裂（“啪”），叠在真实录音上面
    { let ph = 0; const sr = ctx.sampleRate; buffers.punch = noiseBuf(0.25, (t, n) => { ph += 2 * Math.PI * (48 + 110 * Math.exp(-t * 35)) / sr; return Math.tanh((Math.sin(ph) * Math.exp(-t * 14) * 1.3 + n * Math.exp(-t * 160) * 0.9) * 1.6) * 0.9; }); }
    { let prev = 0; buffers.crack = noiseBuf(0.07, (t, n) => { const d = n - prev; prev = n; return d * Math.exp(-t * 85) * 0.7; }); }
    buffers.step = noiseBuf(0.09, (t, n) => n * Math.exp(-t * 60) * 0.8);
    buffers.click = noiseBuf(0.05, (t, n) => (n * 0.5 + Math.sin(t * 2 * Math.PI * 2400)) * Math.exp(-t * 120));
    buffers.hit = noiseBuf(0.08, (t) => Math.sin(t * 2 * Math.PI * 1800) * Math.exp(-t * 50));
    buffers.head = noiseBuf(0.35, (t) => (Math.sin(t * 2 * Math.PI * 2600) + Math.sin(t * 2 * Math.PI * 3900) * 0.5) * Math.exp(-t * 12) * 0.6);
    buffers.hurt = noiseBuf(0.15, (t, n) => n * Math.exp(-t * 25) * 0.6);
    // 中弹的“噗”：低频闷击 + 一点肉感的噪声
    buffers.thump = noiseBuf(0.25, (t, n) => (Math.sin(2 * Math.PI * (70 + 60 * Math.exp(-t * 30)) * t) * 0.9 + n * 0.35 * Math.exp(-t * 60)) * Math.exp(-t * 16));
    // 子弹从耳边飞过的“咻”：带通噪声，音高从高往低扫（多普勒），前面渐强后面快速收掉
    {
      let y1 = 0, y2 = 0;
      buffers.whiz = noiseBuf(0.22, (t, n) => {
        const f = 3400 - 2200 * (t / 0.22), r = 0.985, w = 2 * Math.PI * f / ctx.sampleRate;
        const y = n * 0.12 + 2 * r * Math.cos(w) * y1 - r * r * y2; y2 = y1; y1 = y;
        const env = t < 0.09 ? Math.pow(t / 0.09, 2) : Math.exp(-(t - 0.09) * 30);
        return y * env * 0.5;
      });
    }
    // 心跳：咚-咚两下
    buffers.heart = noiseBuf(0.6, (t) => {
      const beat = (t0, a) => t > t0 ? Math.sin(2 * Math.PI * 48 * (t - t0)) * Math.exp(-(t - t0) * 22) * a : 0;
      return beat(0, 0.9) + beat(0.22, 0.6);
    });
    buffers.slide = noiseBuf(0.7, (t, n) => n * Math.min(1, t * 30) * Math.exp(-t * 3.5) * 0.5);
    // 击杀音：低频“咚”（音高往下掉）+ 金属“咔锵”（几组不谐和泛音）+ 高频余韵，最后软削波压到一起
    { let ph = 0, lp = 0; const sr = ctx.sampleRate;
      buffers.kill = noiseBuf(0.75, (t, n) => {
        const f = 40 + 120 * Math.exp(-t * 22); ph += 2 * Math.PI * f / sr;
        lp += (n - lp) * 0.35;
        const thump = Math.sin(ph) * Math.exp(-t * 8) * 1.1;
        const click = lp * Math.exp(-t * 80) * 0.9;
        const clank = (Math.sin(t * 2 * Math.PI * 1180) * 0.5 + Math.sin(t * 2 * Math.PI * 1873) * 0.35 + Math.sin(t * 2 * Math.PI * 2951) * 0.25) * Math.exp(-t * 13) * Math.min(1, t * 400);
        const shimmer = Math.sin(t * 2 * Math.PI * 4186) * Math.exp(-t * 5) * 0.08;
        return Math.tanh((thump + click + clank * 0.8 + shimmer) * 1.3) * 0.9;
      }); }
    // 爆头：清脆的高音“叮——”，带一点颤音
    buffers.headkill = noiseBuf(0.9, (t, n) => {
      const v = 1 + Math.sin(t * 2 * Math.PI * 7) * 0.003;
      const ding = (Math.sin(t * 2 * Math.PI * 2637 * v) * 0.55 + Math.sin(t * 2 * Math.PI * 3951 * v) * 0.3 + Math.sin(t * 2 * Math.PI * 5274) * 0.15) * Math.exp(-t * 5.5);
      return Math.tanh((ding * Math.min(1, t * 600) + n * Math.exp(-t * 120) * 0.5) * 1.2) * 0.75;
    });
    // 连杀：两个快速上行的音
    buffers.streak = noiseBuf(0.5, (t) => {
      const a = Math.sin(t * 2 * Math.PI * 1318.5) * Math.exp(-t * 14) * (t < 0.09 ? 1 : 0.3);
      const b = t > 0.08 ? Math.sin((t - 0.08) * 2 * Math.PI * 1975.5) * Math.exp(-(t - 0.08) * 7) : 0;
      return (a + b) * 0.45;
    });
    buffers.land = noiseBuf(0.15, (t, n) => (n * 0.6 + Math.sin(t * 2 * Math.PI * 70)) * Math.exp(-t * 30) * 0.8);
    buffers.casing = noiseBuf(0.12, (t) => (Math.sin(t * 2 * Math.PI * 5200) + Math.sin(t * 2 * Math.PI * 7300) * 0.6) * Math.exp(-t * 45) * 0.35);
    // 弹壳落在钢甲板上：黄铜管的几个不和谐泛音，弹跳 5~6 下，间隔越来越短（每个变体随机种子不同）
    const brass = (seed, f0) => {
      let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
      const hits = []; let t0 = 0, a = 1;
      for (let k = 0; k < 6; k++) { hits.push([t0, a, f0 * (1 + (rnd() - 0.5) * 0.05)]); t0 += 0.14 * Math.pow(0.62, k) + 0.008 + rnd() * 0.01; a *= 0.48 + rnd() * 0.16; }
      return noiseBuf(0.6, (t, n) => {
        let v = 0;
        for (const [ht, ha, f] of hits) {
          const d = t - ht; if (d < 0 || d > 0.22) continue;
          const w = 2 * Math.PI * f * d;
          v += ha * ((Math.sin(w) + Math.sin(w * 1.593) * 0.55 + Math.sin(w * 2.756) * 0.3) * Math.exp(-d * 34) + n * Math.exp(-d * 600) * 0.7);
        }
        return v * 0.26;
      });
    };
    for (let i = 0; i < 4; i++) buffers['casing' + i] = brass(1234 + i * 7771, 2900 + i * 260);
    // 倒计时“嘀”和开打的高音；赛点提示的两声警报
    buffers.beep = noiseBuf(0.18, (t) => Math.sin(2 * Math.PI * 880 * t) * Math.min(1, t * 400) * Math.exp(-t * 13) * 0.5);
    buffers.beepGo = noiseBuf(0.6, (t) => (Math.sin(2 * Math.PI * 1320 * t) + Math.sin(2 * Math.PI * 1760 * t) * 0.5) * Math.min(1, t * 400) * Math.exp(-t * 4.5) * 0.38);
    buffers.mp = noiseBuf(0.62, (t) => { const k = t < 0.18 ? 0 : 1, tt = t - k * 0.18, f = k ? 988 : 659; return Math.tanh(Math.sin(2 * Math.PI * f * t) * 2.2) * Math.min(1, tt * 300) * Math.exp(-tt * (k ? 4.5 : 9)) * 0.28; });
    { let b = 0; buffers.rain = noiseBuf(4, (t, n) => { b = b * 0.55 + n * 0.45; return b * 0.5 + n * 0.12 + (Math.random() < 0.004 ? n * 1.5 : 0); }); }
    { let br = 0; buffers.thunder = noiseBuf(5.5, (t, n) => { br = (br + n * 0.05) * 0.997; const env = t < 0.03 ? t / 0.03 : Math.exp(-(t - 0.03) * 0.75) * (0.75 + 0.25 * Math.sin(t * 5.3) * Math.sin(t * 2.1)); return br * 5 * env + n * Math.exp(-t * 10) * 0.5; }); }
    // 匕首挥空、刺中；手雷拉环、落地、爆炸；闪光弹爆响和耳鸣
    { let lp = 0; buffers.swish = noiseBuf(0.24, (t, n) => { const k = t / 0.24; lp += (n - lp) * (0.08 + 0.55 * k); return lp * Math.pow(Math.sin(Math.PI * k), 2) * 1.4; }); }
    buffers.stab = noiseBuf(0.3, (t, n) => Math.tanh((Math.sin(t * 2 * Math.PI * (80 + 220 * Math.exp(-t * 30))) * Math.exp(-t * 16) * 1.1 + n * Math.exp(-t * 35) * 0.7) * 1.4) * 0.85);
    { let lp = 0, ph = 0; const sr = ctx.sampleRate; buffers.boom = noiseBuf(0.6, (t, n) => { lp += (n - lp) * 0.06; ph += 2 * Math.PI * (45 + 70 * Math.exp(-t * 18)) / sr; return Math.tanh((Math.sin(ph) * Math.exp(-t * 7) * 1.2 + lp * 3 * Math.exp(-t * 9)) * 1.3) * 0.8; }); }
    buffers.pin = noiseBuf(0.3, (t) => (Math.sin(t * 2 * Math.PI * 3300) * Math.exp(-t * 45) + (t > 0.13 ? Math.sin((t - 0.13) * 2 * Math.PI * 2500) * Math.exp(-(t - 0.13) * 40) : 0)) * 0.4);
    buffers.clink = noiseBuf(0.16, (t, n) => ((Math.sin(t * 2 * Math.PI * 2900) + Math.sin(t * 2 * Math.PI * 4370) * 0.6) * Math.exp(-t * 32) * 0.45 + n * Math.exp(-t * 90) * 0.3));
    { let br = 0, ph = 0; const sr = ctx.sampleRate; buffers.explode = noiseBuf(2.6, (t, n) => { br = (br + n * 0.09) * 0.982; ph += 2 * Math.PI * (28 + 70 * Math.exp(-t * 6)) / sr; return Math.tanh((br * 3.2 * Math.exp(-t * 1.5) + Math.sin(ph) * Math.exp(-t * 2.8) * 1.3 + n * Math.exp(-t * 28) * 1.3) * 1.5) * 0.95; }); }
    buffers.flashbang = noiseBuf(1.0, (t, n) => Math.tanh((n * Math.exp(-t * 22) * 1.8 + Math.sin(t * 2 * Math.PI * 3100) * Math.exp(-t * 4) * 0.3 + Math.sin(t * 2 * Math.PI * 60) * Math.exp(-t * 10)) * 1.5) * 0.9);
    buffers.ring = noiseBuf(4, (t) => Math.sin(t * 2 * Math.PI * 3950) * (t < 0.08 ? t / 0.08 : Math.exp(-(t - 0.08) * 0.8)) * 0.32);
    buffers.bolt = noiseBuf(0.5, (t, n) => (t < 0.05 || (t > 0.3 && t < 0.36) ? n * 0.7 : 0) * Math.exp(-(t % 0.3) * 40));
    // 真实枪声录音（The Free Firearm Sound Library, CC0）：近距离 = 自己开枪，中距离 = 对手开枪
    const files = { rifle: 'rifle_near', rifle_far: 'rifle_far', sniper: 'sniper_near', sniper_far: 'sniper_far', pistol: 'pistol_near', pistol_far: 'pistol_far', headshot: 'headshot' };
    // 狙击枪声和爆头击杀音：用户用 AI 生成的音效（heavy_sniper_fire / sniper_headshot），剪掉开头静音、统一响度
    // 沙鹰：BigSoundBank（Joseph Sardin，CC0）的 .357 马格南单发做主体 + Beretta 9mm 单发的高频和尾音，加低频、软削波、回声混成
    // 脚步：Kenney Impact Sounds（CC0）的硬地脚步 + 木头低频 + 一点钢板回响，预先混成 5 个变体
    // 语音：Kenney Voiceover Pack（CC0）的男声 “Go go go! / Final round / You win / You lose / Fire in the hole!”，加了一点无线电感的 EQ
    // 环境音（Freesound，全部 CC0）：海浪 + 强风 felix.blume、船边浪花 Suhuy、船舱里的浪 craigsmith、风 magnuswaker、暴风 SignatureSoundsOrg、
    //   海鸥 Further_Roman、雨打铁皮 tosha73（加载好后盖掉合成的雨声）、雾笛 Danjocross、远处船笛 oddbro2020
    // 阵亡：Freesound 上 Paul368 的“Melee Weapon hit with male moan & body fall”（CC0）——中弹、闷哼、倒地一条
    // 击杀：Freesound 上 MadPanCake 的“Kill Sound/Impact”（CC0），金属“锵”+低频；加载好后会盖掉上面合成的 kill（加载失败就还用合成的）
    // 消音枪声（Freesound，CC0）：AR-15 = Kodack “Silenced Submachine gun” 连发里最后一枪。远处版本是同一枪滤掉高频
    // 切枪 / 拉栓音效（CC0 素材剪辑：Kenney RPG Audio 的布料、皮套、拔刀声；真栓动步枪的拉栓声；真手枪拉套筒；气枪拉机柄 + 真金属声）
    for (const n of ['rf_tail', 'smg_tail', 'sw_cloth1', 'sw_cloth2', 'sw_cloth3', 'sw_cloth4', 'sw_knife1', 'sw_knife2', 'sw_knife3', 'sw_holster1', 'sw_holster2', 'sw_latch', 'sw_clack', 'sw_bolt', 'sw_charge', 'sw_slide',
      'sup_rifle', 'sup_rifle_far', 'ar_tail',
      'r_magout1', 'r_magout2', 'r_magin1', 'r_magin2', 'r_magin3', 'p_magout', 'p_magin', 'p_slide_rel', 'bolt_up', 'bolt_back', 'bolt_fwd', 'bolt_down',
      'k_swish1', 'k_swish2', 'k_swish3', 'k_swish4', 'k_heavy1', 'k_heavy2', 'k_heavy3', 'k_draw1', 'k_draw2', 'k_draw3', 'k_hit1', 'k_hit2', 'k_hit3', 'k_wall1', 'k_wall2', 'k_wall3',
      'death', 'kill', 'vo_gogogo', 'vo_final', 'vo_win', 'vo_lose', 'vo_nade',
      'amb_sea', 'amb_hold', 'amb_waves', 'amb_wind', 'amb_gusts', 'amb_gulls', 'rain', 'foghorn', 'shiphorn'])
      fetch(`assets/sfx/${n}.ogg`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers[n] = buf; }).catch(() => {});
    // 不同地面的脚步：集装箱顶 = 靴子踩铁梯录音（Eelke / congusbongus，CC-BY 3.0）+ 空箱低频共鸣；木箱 = Kenney 木头脚步 + 木板闷响（CC0）
    for (let i = 0; i < 6; i++) fetch(`assets/sfx/st_hollow_${i}.ogg`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers['hollow' + i] = buf; }).catch(() => {});
    for (let i = 0; i < 5; i++) fetch(`assets/sfx/st_wood_${i}.ogg`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers['wood' + i] = buf; }).catch(() => {});
    // 空弹匣掉在甲板上：Kenney Impact Sounds 的小金属件撞击（CC0）+ 一次小弹跳
    for (let i = 0; i < 4; i++) fetch(`assets/sfx/mag_${i}.ogg`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers['mag' + i] = buf; }).catch(() => {});
    for (let i = 0; i < 5; i++) fetch(`assets/sfx/step_${i}.ogg`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers['step' + i] = buf; }).catch(() => {});
    // 第二阶段的真录音（编号轮换，同一种声音每次挑不同的一条）：
    //   rf_h / smg_h：AK、Carl Gustav M45 冲锋枪连发录音里切出来的单发“头”；rf_tail / smg_tail：同一把枪单发录音的尾音（The Free Firearm Sound Library，CC0）
    //   pn9_ / pn9_far：Walther PPQ 9mm 近 / 中距离单发；smg_far：M45 中距离单发；lowk：霰弹枪、莫辛纳甘录音低通出来的低频冲击；crk：.22 和 9mm 手枪录音高通出来的爆裂
    //   cs9_ / cs556_ / cs762_：BigSoundBank 9mm / 5.56 / 7.62 弹壳落水泥地（Joseph Sardin，CC0）；whiz：BigSoundBank Whoosh 升调做子弹飞过
    //   thump：BigSoundBank Punch；land：BigSoundBank Body Fall；hit / hurt / clink / click / shell / imp_metal / imp_wood：Kenney Impact Sounds（CC0）
    //   xp_body / fb4-5：OpenGameArt rubberduck “25 CC0 bang / firework SFX”；xp_crack / xp_far：BigSoundBank Explosion #1/#2、far away #1/#2；xp_debris：rubberduck “75 CC0 breaking / falling / hit”
    //   fb0-3：BigSoundBank Firecracker with wick #1–#4；ring：BigSoundBank Tinnitus；thunder：BigSoundBank Thunder #2/#3/#6/#7；heart：BigSoundBank Heartbeat #1/#2
    //   imp_conc（混凝土弹着，1.5.1）：Kenney Impact Sounds 的 impactMining（镐头砸石头），剪短 + 高通
    //   wade / splash_in / imp_water（1.8.0 水乡）：BigSoundBank “Shoes in the Water” #0690、“Splash, Big” #1519/#1521、“Splash, small” #1529/#1531–#1533（Joseph Sardin，CC0）
    //   head / pin / 部分 imp_metal：OpenGameArt BMacZero “Metal Impact Sounds”（CC0）；部分 imp_wood：OpenGameArt Independent.nu 木头撞击（CC0）
    for (const [k, n] of Object.entries(GUN2_SETS)) for (let i = 0; i < n; i++) // 枪声定版
      fetch(`assets/sfx/gun2/${k}${i}.ogg`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers[k + i] = buf; }).catch(() => {});
    for (const [k, n] of Object.entries(SETS)) for (let i = 0; i < n; i++)
      fetch(`assets/sfx/${k}${i}.ogg`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers[k + i] = buf; }).catch(() => {});
    for (const [k, f] of Object.entries(files)) {
      fetch(`assets/sfx/${f}.wav`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers[k] = buf; }).catch(() => {});
    }
  }
  function play(name, opts = {}) {
    if (ctx && !buffers[name] && name.endsWith('_far')) name = name.slice(0, -4);
    if (!ctx || !buffers[name]) return;
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    src.playbackRate.value = opts.rate || 1;
    const g = ctx.createGain(); g.gain.value = opts.vol == null ? 1 : opts.vol;
    let node = src;
    if (opts.lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.lowpass; node.connect(f); node = f; }
    node.connect(g);
    if (opts.send && verbIn) { const sg = ctx.createGain(); sg.gain.value = opts.send * envWet; g.connect(sg); sg.connect(verbIn); } // 送一点进环境混响
    if (opts.pos) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = opts.ref || 4; p.rolloffFactor = SOUND_ROLLOFF;
      p.positionX.value = opts.pos.x; p.positionY.value = opts.pos.y; p.positionZ.value = opts.pos.z;
      g.connect(p); p.connect(master);
    } else g.connect(opts.bus === 'gun' && gunBus ? gunBus : opts.bus === 'gun2' && gun2Bus ? gun2Bus : master);
    src.start(opts.delay ? ctx.currentTime + opts.delay : 0, opts.from || 0); // from：从文件的第几秒开始放
    return { src, g };
  }
  // 自己开枪：一枪核心 + 尾音。下一枪响的时候把上一枪的尾音在 0.05 秒里收掉——连发时每一枪都清楚，松手后才听到完整的尾音
  function gun2(k, vol, rate) {
    if (!rr(k + '_s', { vol, rate, bus: 'gun2', send: 0.1 })) return false;
    const now = ctx.currentTime;
    if (lastTail) { const p = lastTail.gain; p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(0.0001, now + 0.05); }
    const t = rr(k + '_t', { vol, rate, bus: 'gun2', send: 0.18 }); lastTail = t && t.g ? t.g : null;
    return true;
  }
  // 编号轮换：从 prefix0..prefixN-1 里挑一条已经加载好的（不连着重复上一条）；一条都没有就放 fallback（合成兜底）
  const lastRR = {};
  function has(prefix) { return !!(ctx && buffers[prefix + '0']); }
  function rr(prefix, opts = {}, fallback) {
    const n = SETS[prefix] || GUN2_SETS[prefix] || 0;
    if (ctx && n) {
      let i = (Math.random() * n) | 0; if (n > 1 && i === lastRR[prefix]) i = (i + 1) % n;
      for (let k = 0; k < n; k++, i = (i + 1) % n) if (buffers[prefix + i]) { lastRR[prefix] = i; return play(prefix + i, opts) || true; }
    }
    if (fallback) play(fallback, opts);
    return false;
  }
  // 弹着声：按材质挑录音，3D 定位，音量和音高随机一点
  let lastSpray=-1;
  function impact(surf, pos, force=0) {
    if (!ctx) return;
    const d = pos.distanceTo(ctx._ear || pos);
    if (surf === 'water' && force>0) {
      const delay=Math.min(.23,d/343);
      rr('imp_water',{pos,ref:5,vol:.72*force,rate:rand(1.18,1.45)/Math.sqrt(force),send:.13,delay});
      if(ctx.currentTime-lastSpray>.115){
        lastSpray=ctx.currentTime;
        rr('imp_water',{pos,ref:3.5,vol:.17*force,rate:rand(.80,.94),lowpass:2800,send:.18,delay:delay+.16});
      }
      return;
    }
    if (surf === 'water') { rr('imp_water', { pos, ref: 2.5, vol: 0.6, rate: rand(0.92, 1.12), send: 0.25, delay: Math.min(0.15, d / 343) }); return; }
    const k = surf === 'wood' ? 'imp_wood' : surf === 'concrete' ? 'imp_conc' : 'imp_metal';
    rr(k, { pos, ref: 2.5, vol: surf === 'wood' ? 0.55 : surf === 'concrete' ? 0.5 : 0.45, rate: surf === 'concrete' ? rand(1.05, 1.3) : rand(0.9, 1.12), send: 0.3, delay: Math.min(0.15, d / 343) });
  }
  // 爆炸：手雷 = 礼炮 / 爆竹录音做主体 + 10 米处真爆炸的“啪” + 低频冲击 + 远处爆炸的回荡 + 碎片落地；闪光弹 = 鞭炮炸响
  // 都按声速延迟、按距离滤掉高频，大量送进环境混响
  function explosion(pos, kind) {
    if (!ctx) return;
    const d = ctx._ear ? pos.distanceTo(ctx._ear) : 10, delay = Math.min(0.5, d / 343), lowpass = clamp(20000 - d * 250, 1800, 20000);
    if (kind === 'flash') { rr('fb', { pos, ref: 8, vol: 1.4, rate: rand(0.95, 1.05), delay, lowpass, send: 0.9 }, 'flashbang'); return; }
    if (!rr('xp_body', { pos, ref: 10, vol: 1.35, rate: rand(0.82, 0.95), delay, lowpass, send: 1.1 })) { play('explode', { pos, vol: 1.2, ref: 10 }); return; }
    rr('xp_crack', { pos, ref: 6, vol: d < 30 ? 1.0 : 0.35, rate: rand(0.9, 1.05), delay, lowpass });
    rr('lowk', { pos, ref: 12, vol: 1.3, rate: 0.5, delay });
    rr('xp_far', { pos, ref: 20, vol: d > 25 ? 1.0 : 0.5, rate: rand(0.9, 1.05), delay: delay + 0.04, send: 0.7 });
    rr('xp_debris', { pos, ref: 4, vol: 0.55, rate: rand(0.9, 1.1), delay: delay + rand(0.25, 0.45) });
  }
  // 头顶有遮挡（船舱里、集装箱夹道）：混响更湿
  function setEnv(k) { envWet = 0.8 + 0.9 * k; }
  function listener(pos, fwd) {
    if (!ctx) return;
    ctx._ear = (ctx._ear || new V3()).copy(pos);
    if (!Number.isFinite(pos.x + pos.y + pos.z + fwd.x + fwd.y + fwd.z)) return; // 坏数值别让整帧报错中断
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else { l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
  }
  // 随机挑一个脚步录音（不连着重复同一个）；录音没加载好时退回合成的
  // opts.surf：deck 甲板钢板（默认）/ hollow 集装箱顶 / steel 厚钢板舱顶 / wood 木箱
  const lastStep = {};
  function step(opts) {
    const surf = opts.surf || 'deck';
    const [pre, n, extra] = surf === 'hollow' ? ['hollow', 6, {}] : surf === 'steel' ? ['hollow', 6, { rate: (opts.rate || 1) * 1.15, vol: (opts.vol ?? 1) * 0.8 }]
      : surf === 'wood' ? ['wood', 5, {}] : surf === 'water' ? ['wade', 5, { vol: (opts.vol ?? 1) * 1.25 }] : ['step', 5, {}];
    let i = (Math.random() * n) | 0; if (i === lastStep[pre]) i = (i + 1) % n; lastStep[pre] = i;
    if (ctx && buffers[pre + i]) play(pre + i, { ...opts, ...extra });
    else if (ctx && buffers['step' + (i % 5)]) play('step' + (i % 5), opts);
    else play('step', { ...opts, vol: (opts.vol || 1) * 0.6, lowpass: Math.min(opts.lowpass || 1e5, 1800) });
  }
  // 从 prefix1..prefixN 里随机放一个
  function pick(prefix, n, opts = {}) { play(prefix + (1 + ((Math.random() * n) | 0)), opts); }
  function setVol(v) { if (master) master.gain.value = v; }
  // 循环音（雨声）：返回可以调音量和闷度的句柄
  function loop(name) {
    if (!ctx || !buffers[name]) return null;
    const src = ctx.createBufferSource(); src.buffer = buffers[name]; src.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 4000;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(master); src.start();
    return { filter, gain, stop() { try { src.stop(); } catch (e) {} gain.disconnect(); } };
  }
  return { init, play, step, pick, listener, setVol, loop, rr, gun2, has, impact, explosion, setEnv, get ear() { return ctx && ctx._ear; } };
})();

// =====================================================================
// 武器
// =====================================================================
const WEAPONS = [
  { id: 'rifle', name: '突击步枪', csHip: true, auto: true, rpm: 650, mag: 30, reserve: 90, reload: 2.2, reloadFull: 2.9,
    dmg: { head: 100, body: 31, legs: 24 }, headKillDist: 50, falloff: 0.82, spread: 0.004, hipCone: 0.036, moveSpread: 0.045, airSpread: 0.12,
    sprayGrow: 0.0035, sprayMax: 0.04, kick: 0.011, kickYaw: 0.006, adsFov: 52, speed: 5.2, sound: 'rifle',
    // 后坐弹道：前几发往上跳得多，之后左右摆；松开鼠标后准星会自动回落一部分
    rec: { up: 0.0105, upLate: 0.0068, side: 0.0045, rand: 0.0022, recover: 0.9, punch: 0.012 }, adsTime: 0.22, sprintOut: 0.23 },
  { id: 'sniper', name: '狙击步枪', auto: false, rpm: 45, mag: 5, reserve: 20, reload: 2.4, reloadFull: 3.6,
    dmg: { head: 250, body: 110, legs: 80 }, falloff: 1, spread: 0.035, scopedSpread: 0.0004, moveSpread: 0.09, airSpread: 0.25,
    sprayGrow: 0, sprayMax: 0, kick: 0.05, kickYaw: 0.0, adsFov: 26, adsFov2: 10, speed: 4.6, sound: 'sniper', scope: true, // 两档倍镜：右键开镜 → 再按右键放大 → 再按退出
    rec: { up: 0.045, upLate: 0.045, side: 0, rand: 0.006, recover: 0.8, punch: 0.05 }, adsTime: 0.08 }, // 瞬狙：开镜 0.08 秒（穿越火线式，右键点一下就进镜）
  null, // 2 已停用，保留其余武器编号
  // 冲锋枪：射速快、腰射准、跑得快，远距离伤害低
  { id: 'smg', name: 'MP7A1 冲锋枪', auto: true, rpm: 900, mag: 32, reserve: 128, reload: 2.0, reloadFull: 2.5,
    dmg: { head: 60, body: 22, legs: 18 }, falloff: 0.7, falloffDist: 20, spread: 0.005, hipCone: 0.012, hipMoveSpread: 0.005, moveSpread: 0.022, airSpread: 0.08,
    sprayGrow: 0.003, sprayMax: 0.035, kick: 0.008, kickYaw: 0.006, adsFov: 58, speed: 5.6, sound: 'smg',
    rec: { up: 0.0072, upLate: 0.0052, side: 0.0055, rand: 0.003, recover: 0.92, punch: 0.008 }, adsTime: 0.12, sprintOut: 0.16 }, // 冲锋枪开镜最快：0.12 秒（步枪 0.22）
  // 副武器：手枪
  // 副武器：大口径手枪（沙漠之鹰）——7 发，打得慢但很疼，爆头一枪死，后坐力大
  { id: 'pistol', name: '大口径手枪', auto: false, rpm: 220, mag: 7, reserve: 35, reload: 2.3, reloadFull: 2.3, secondary: true, hipFire: true, // 手枪：左键直接腰射，不自动开镜（右键照样能开镜）
    dmg: { head: 110, body: 46, legs: 34 }, headKillDist: 40, falloff: 0.75, falloffDist: 25, spread: 0.006, moveSpread: 0.028, airSpread: 0.1,
    sprayGrow: 0.012, sprayMax: 0.03, kick: 0.045, kickYaw: 0.008, adsFov: 62, speed: 5.5, sound: 'pistol',
    rec: { up: 0.042, upLate: 0.042, side: 0.008, rand: 0.007, recover: 0.92, punch: 0.04 }, adsTime: 0.16, sprintOut: 0.15 },
  // 近战：匕首（左键轻划、右键重刺，从背后捅一刀直接死）
  { id: 'knife', name: '山脊 · 战术刺刀', melee: true, auto: true, rpm: 120, mag: 0, reserve: 0, reload: 0, reloadFull: 0,
    dmg: { head: 55, body: 55, legs: 55 }, heavy: 80, range: 2.1, spread: 0, moveSpread: 0, airSpread: 0,
    sprayGrow: 0, sprayMax: 0, kick: 0, kickYaw: 0, adsFov: 75, speed: 6.0, sound: '',
    rec: { up: 0, upLate: 0, side: 0, rand: 0, recover: 1, punch: 0 }, adsTime: 0.2 },
  // 编号 6：原来的 9mm 手枪，已删除（2026-11-23）。数据留着只是为了占住编号——联机消息、击杀记录、各种按编号的表都靠它，玩家在哪里都选不到
  { id: 'pistol9', name: '9mm 手枪', auto: false, rpm: 400, mag: 13, reserve: 52, reload: 1.5, reloadFull: 1.85, secondary: true, hipFire: true,
    dmg: { head: 60, body: 26, legs: 20 }, falloff: 0.7, falloffDist: 20, spread: 0.005, moveSpread: 0.022, airSpread: 0.08,
    sprayGrow: 0.006, sprayMax: 0.02, kick: 0.018, kickYaw: 0.005, adsFov: 64, speed: 5.7, sound: 'pistol9',
    rec: { up: 0.016, upLate: 0.016, side: 0.005, rand: 0.004, recover: 0.8, punch: 0.016 }, adsTime: 0.13 },
  // 主武器：AR-15（5.56 毫米）——比突击步枪射得快、后坐小、更准，但伤害低一点：爆头近距离一枪死，身体 4 枪
  { id: 'ar15', name: 'HK416 A7', csHip: true, auto: true, rpm: 750, mag: 30, reserve: 90, reload: 2.1, reloadFull: 2.6,
    dmg: { head: 100, body: 27, legs: 21 }, headKillDist: 35, falloff: 0.78, spread: 0.0035, hipCone: 0.033, moveSpread: 0.04, airSpread: 0.11,
    sprayGrow: 0.003, sprayMax: 0.033, kick: 0.009, kickYaw: 0.005, adsFov: 42, speed: 5.3, sound: 'ar15', // 1.5.13：用户要 M4 不带消音器 → 真 AR-15 录音（工具/音效制作/mk_sfx_ar15.sh）
   
    rec: { up: 0.0085, upLate: 0.0058, side: 0.0038, rand: 0.0019, recover: 0.92, punch: 0.01 }, adsTime: 0.2, sprintOut: 0.21 },
  // ---- 1.5.13 新增（Sketchfab 带全套第一人称动作的枪，CC-BY）----
  // 8：UZI（9mm，1Matzh 的动作包）——射速最快、单发最轻、腰射最稳，远了没用
  { id: 'uzi', name: 'UZI 冲锋枪', auto: true, rpm: 950, mag: 32, reserve: 128, reload: 2.0, reloadFull: 2.9, cal: 'cs9_',
    dmg: { head: 54, body: 20, legs: 16 }, falloff: 0.65, falloffDist: 18, spread: 0.006, hipCone: 0.009, hipMoveSpread: 0.004, moveSpread: 0.02, airSpread: 0.08,
    sprayGrow: 0.0035, sprayMax: 0.04, kick: 0.008, kickYaw: 0.007, adsFov: 60, speed: 5.7, sound: 'uzi',
    rec: { up: 0.0068, upLate: 0.005, side: 0.0065, rand: 0.0035, recover: 0.92, punch: 0.008 }, adsTime: 0.12, sprintOut: 0.15 },
  // 9：原 Kriss Vector，1.7.1 删掉（用户）。数据留着只占编号（联机消息、击杀记录按编号），哪里都选不到；载入时放一份 UZI 的副本
  { id: 'vector', name: 'Vector 冲锋枪', auto: true, rpm: 1100, mag: 25, reserve: 100, reload: 2.3, reloadFull: 2.5, cal: 'cs9_',
    dmg: { head: 62, body: 24, legs: 18 }, falloff: 0.6, falloffDist: 15, spread: 0.005, hipCone: 0.026, moveSpread: 0.022, airSpread: 0.08,
    sprayGrow: 0.003, sprayMax: 0.036, kick: 0.007, kickYaw: 0.005, adsFov: 58, speed: 5.6, sound: 'vector',
    rec: { up: 0.0058, upLate: 0.0042, side: 0.0048, rand: 0.003, recover: 0.72, punch: 0.007 }, adsTime: 0.12 },
  null, // 10 retired, keep subsequent network indices stable.
];
WEAPONS[2] = WEAPONS[10] = WEAPONS[0]; // 旧客户端的废弃槽位按步枪处理
// 11 仅作旧存档和旧对手兼容，背包统一使用 5。
WEAPONS[11] = WEAPONS[5];
const PRIMARIES = [0, 1, 3, 7, 8], // 2：霰弹枪 1.5.18 删掉、9：Vector 1.7.1 删掉（用户），编号留着占位；旧存档里选了它们的背包下面自动换成默认枪
      SECONDARIES = [4], W_PISTOL = 4, W_PISTOL9 = 6;
const KNIVES = [5];
if (+settings.knife === 11) settings.knife = 5;
let W_KNIFE = KNIVES.includes(+settings.knife) ? +settings.knife : 5;
function setKnife(id) {
  if (!KNIVES.includes(id) || id === W_KNIFE) return;
  const old = W_KNIFE; W_KNIFE = id; settings.knife = id; saveSettings();
  if (G.running && me.weapon === old) { me.weapon = id; if (FP.ready) { fpStopOverlay(); FP.raise = 0.6; FP.raiseDur = 0.3; } } // 手里正拿着刀：直接换成新刀
}
// 背包：每个背包 = 主武器 + 手枪（沙鹰）+ 匕首 + 投掷物。游戏里按住 B 再按数字切换
const THROWS = { mix: { frag: 1, flash: 1, name: '手雷 + 闪光弹' }, frag: { frag: 2, flash: 0, name: '手雷 ×2' }, flash: { frag: 0, flash: 2, name: '闪光弹 ×2' } };
const DEFAULT_PACKS = [{ p: 0, s: 4, t: 'mix' }, { p: 1, s: 4, t: 'flash' }, { p: 7, s: 4, t: 'mix' }, { p: 3, s: 4, t: 'frag' }, { p: 0, s: 4, t: 'frag' }, { p: 3, s: 4, t: 'flash' }]; // 9mm 删掉后手枪都是沙鹰；旧存档里选了 9mm 的背包下面自动换成沙鹰
const PACK_N = DEFAULT_PACKS.length, SWAP_WINDOW = 8; // 复活后 8 秒内、还没开火时换背包立刻生效
if (!Array.isArray(settings.packs) || settings.packs.length !== PACK_N) settings.packs = DEFAULT_PACKS.map((x) => ({ ...x }));
settings.packs = settings.packs.map((x, i) => ({ p: PRIMARIES.includes(x && x.p) ? x.p : DEFAULT_PACKS[i].p, s: SECONDARIES.includes(x && x.s) ? x.s : W_PISTOL, t: THROWS[x && x.t] ? x.t : DEFAULT_PACKS[i].t })); // 老存档没有 s：保持原来的沙鹰
if (!(settings.pack >= 0 && settings.pack < PACK_N)) settings.pack = 0;
delete settings.primary;
const curPack = () => settings.packs[settings.pack];
const packDesc = (i) => `${WEAPONS[settings.packs[i].p].name} · ${WEAPONS[settings.packs[i].s].name} · 匕首 · ${THROWS[settings.packs[i].t].name}`;
// 投掷物（不在武器栏里，单独按键）：伤害记在这两个编号上，方便击杀提示显示名字
const W_FRAG = 16, NADE_NAMES = { 16: '手雷', 17: '闪光弹' }; // 投掷物的击杀编号（避开武器编号，9mm 手枪占了 6）

// ---------- 第一人称枪模型 ----------
function makeGunModel(kind, forViewmodel) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.45, metalness: 0.7 });
  const mid = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.5, metalness: 0.6 });
  const tan = new THREE.MeshStandardMaterial({ color: kind === 'sniper' ? 0x55603f : 0x6b5a40, roughness: 0.8 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = !forViewmodel; g.add(m); return m; };
  if (kind === 'rifle') {
    add(new THREE.BoxGeometry(0.06, 0.09, 0.42), dark, 0, 0, 0);
    add(new THREE.BoxGeometry(0.055, 0.07, 0.22), tan, 0, -0.005, -0.29);
    const bar = add(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8), dark, 0, 0.012, -0.5); bar.rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.045, 0.16, 0.07), mid, 0, -0.11, -0.04).rotation.x = 0.25;
    add(new THREE.BoxGeometry(0.04, 0.12, 0.05), dark, 0, -0.09, 0.13).rotation.x = -0.3;
    add(new THREE.BoxGeometry(0.05, 0.08, 0.22), tan, 0, -0.02, 0.3);
    add(new THREE.BoxGeometry(0.02, 0.04, 0.04), dark, 0, 0.065, -0.36);
    add(new THREE.BoxGeometry(0.03, 0.035, 0.1), dark, 0, 0.065, 0.06);
  } else {
    add(new THREE.BoxGeometry(0.06, 0.08, 0.5), tan, 0, 0, 0);
    const bar = add(new THREE.CylinderGeometry(0.014, 0.016, 0.55, 10), dark, 0, 0.02, -0.5); bar.rotation.x = Math.PI / 2;
    const sc = add(new THREE.CylinderGeometry(0.028, 0.028, 0.3, 14), dark, 0, 0.09, -0.02); sc.rotation.x = Math.PI / 2;
    const l1 = add(new THREE.CylinderGeometry(0.036, 0.03, 0.06, 14), dark, 0, 0.09, -0.19); l1.rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.03, 0.05, 0.03), mid, 0, 0.05, -0.02);
    add(new THREE.BoxGeometry(0.04, 0.12, 0.05), dark, 0, -0.09, 0.12).rotation.x = -0.3;
    add(new THREE.BoxGeometry(0.055, 0.1, 0.25), tan, 0, -0.02, 0.36);
    add(new THREE.BoxGeometry(0.035, 0.08, 0.06), dark, 0, -0.08, -0.04);
    const bolt = add(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 6), mid, 0.045, 0.03, 0.06); bolt.rotation.z = Math.PI / 2;
  }
  return g;
}

const viewmodel = new THREE.Group();
vmScene.add(viewmodel);
const vmGuns = WEAPONS.map((w) => { const m = makeGunModel(w.id, true); m.visible = false; viewmodel.add(m); return m; });
// 手臂
(function () {
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x3e4a3a, roughness: 0.9 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.8 });
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.22), sleeve); armR.position.set(0.04, -0.14, 0.24); armR.rotation.x = 0.5;
  const handR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.08), glove); handR.position.set(0.01, -0.1, 0.13);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.38), sleeve); armL.position.set(-0.1, -0.1, -0.05); armL.rotation.set(0.35, -0.5, 0);
  const handL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.08), glove); handL.position.set(-0.02, -0.05, -0.25);
  viewmodel.add(armR, handR, armL, handL);
})();
const flashTex = canvasTex(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,190,80,.9)'); gr.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
const flashMat = new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
// 枪口火焰：中间一团亮芯 + 几道长短不一的火舌，半透明叠加；每枪随机转角度、随机大小
const muzzleTex = canvasTex(128, 128, (g, w, h) => {
  g.translate(64, 64); g.globalCompositeOperation = 'lighter';
  const rays = [[0, 60], [1.15, 38], [2.2, 52], [3.3, 34], [4.3, 56], [5.35, 40]];
  for (const [a, len] of rays) {
    g.save(); g.rotate(a);
    const gr = g.createLinearGradient(0, 0, len, 0);
    gr.addColorStop(0, 'rgba(255,235,170,.9)'); gr.addColorStop(0.45, 'rgba(255,160,60,.55)'); gr.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, -7); g.quadraticCurveTo(len * 0.45, -4, len, 0); g.quadraticCurveTo(len * 0.45, 4, 0, 7); g.closePath(); g.fill();
    g.restore();
  }
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 26);
  core.addColorStop(0, 'rgba(255,252,235,1)'); core.addColorStop(0.35, 'rgba(255,205,120,.75)'); core.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = core; g.beginPath(); g.arc(0, 0, 26, 0, Math.PI * 2); g.fill();
});
const muzzleMat = new THREE.SpriteMaterial({ map: muzzleTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.78 });
// 每枪随机换一张：正面火焰（火舌根数、长短都不同）和侧面火舌（顺着枪管往前喷的长条，带分叉）
const muzzleTexes = [muzzleTex, ...[0, 1, 2].map(() => canvasTex(128, 128, (g) => {
  g.translate(64, 64); g.globalCompositeOperation = 'lighter';
  const n = 4 + ((Math.random() * 4) | 0), a0 = Math.random() * 6.28;
  for (let k = 0; k < n; k++) {
    const a = a0 + k / n * 6.28 + rand(-0.3, 0.3), len = rand(30, 62), w = rand(4, 9);
    g.save(); g.rotate(a);
    const gr = g.createLinearGradient(0, 0, len, 0);
    gr.addColorStop(0, 'rgba(255,238,180,.95)'); gr.addColorStop(0.4, 'rgba(255,165,60,.6)'); gr.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, -w); g.quadraticCurveTo(len * 0.4, -w * 0.6, len, 0); g.quadraticCurveTo(len * 0.4, w * 0.6, 0, w); g.closePath(); g.fill();
    g.restore();
  }
  const core = g.createRadialGradient(0, 0, 0, 0, 0, rand(20, 30));
  core.addColorStop(0, 'rgba(255,253,240,1)'); core.addColorStop(0.35, 'rgba(255,210,125,.8)'); core.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = core; g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.fill();
}))];
const flameTexes = [0, 1, 2].map(() => canvasTex(256, 64, (g) => {
  g.globalCompositeOperation = 'lighter';
  const lobe = (x0, len, w, y, a) => { // 一团火舌：根部白热、往前变橙变透明
    const gr = g.createLinearGradient(x0, 0, x0 + len, 0);
    gr.addColorStop(0, `rgba(255,245,210,${a})`); gr.addColorStop(0.3, `rgba(255,190,90,${a * 0.75})`); gr.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x0, 32 + y - w); g.quadraticCurveTo(x0 + len * 0.35, 32 + y - w * 1.1, x0 + len, 32 + y); g.quadraticCurveTo(x0 + len * 0.35, 32 + y + w * 1.1, x0, 32 + y + w); g.closePath(); g.fill();
  };
  lobe(0, rand(150, 240), rand(9, 13), 0, 0.95);                       // 主火舌
  for (let k = 0; k < 3; k++) lobe(rand(10, 60), rand(60, 130), rand(4, 7), rand(-12, 12), 0.6); // 分叉的小火舌
  const c = g.createRadialGradient(8, 32, 0, 8, 32, 26); c.addColorStop(0, 'rgba(255,255,240,1)'); c.addColorStop(1, 'rgba(255,170,60,0)');
  g.fillStyle = c; g.fillRect(0, 0, 40, 64);
}));
const flamePlaneGeo = new THREE.PlaneGeometry(1, 0.25).translate(0.5, 0, 0);
const vmFlash = new THREE.Sprite(muzzleMat); vmFlash.scale.set(0.22, 0.22, 1); vmFlash.visible = false;
viewmodel.add(vmFlash);
const VM_BASE = new V3(0.2, -0.2, -0.66);
viewmodel.scale.setScalar(0.85);

// =====================================================================
// 人物模型（对手 / 练习靶子）
// =====================================================================
function makeSoldier(team) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const shirt = new THREE.MeshStandardMaterial({ color: team === 'A' ? 0x3a4d63 : 0x5e3b2c, roughness: 0.9 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x2f3329, roughness: 0.95 });
  const vest = new THREE.MeshStandardMaterial({ color: 0x45483a, roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc69c7a, roughness: 0.8 });
  const band = new THREE.MeshStandardMaterial({ color: team === 'A' ? 0x3d8bff : 0xff5a36, emissive: team === 'A' ? 0x0a2a66 : 0x661a0a, roughness: 0.6 });
  const helm = new THREE.MeshStandardMaterial({ color: 0x3c4232, roughness: 0.7 });
  const boots = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
  const mk = (geo, mat, parent, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  // 腿（以髋为轴）
  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.12, 0.9, 0); legR.position.set(0.12, 0.9, 0);
  mk(new THREE.BoxGeometry(0.17, 0.85, 0.2), pants, legL, 0, -0.42, 0);
  mk(new THREE.BoxGeometry(0.18, 0.12, 0.28), boots, legL, 0, -0.84, -0.04);
  mk(new THREE.BoxGeometry(0.17, 0.85, 0.2), pants, legR, 0, -0.42, 0);
  mk(new THREE.BoxGeometry(0.18, 0.12, 0.28), boots, legR, 0, -0.84, -0.04);
  body.add(legL, legR);
  const torso = new THREE.Group(); torso.position.y = 0.9; body.add(torso);
  mk(new THREE.BoxGeometry(0.46, 0.58, 0.26), shirt, torso, 0, 0.3, 0);
  mk(new THREE.BoxGeometry(0.5, 0.42, 0.3), vest, torso, 0, 0.32, 0);
  mk(new THREE.BoxGeometry(0.47, 0.06, 0.28), band, torso, 0, 0.06, 0);
  const head = new THREE.Group(); head.position.y = 0.68; torso.add(head);
  mk(new THREE.BoxGeometry(0.22, 0.24, 0.24), skin, head, 0, 0.1, 0);
  mk(new THREE.BoxGeometry(0.27, 0.13, 0.29), helm, head, 0, 0.23, 0);
  mk(new THREE.BoxGeometry(0.2, 0.05, 0.02), new THREE.MeshStandardMaterial({ color: 0x111111 }), head, 0, 0.12, -0.125);
  // 手臂 + 枪
  const arms = new THREE.Group(); arms.position.set(0, 0.5, 0); torso.add(arms);
  const a1 = mk(new THREE.BoxGeometry(0.12, 0.12, 0.42), shirt, arms, 0.2, -0.05, -0.15); a1.rotation.y = -0.2;
  const a2 = mk(new THREE.BoxGeometry(0.12, 0.12, 0.48), shirt, arms, -0.15, -0.02, -0.25); a2.rotation.y = 0.45;
  const guns = WEAPONS.map((w) => { const gm = makeGunModel(w.id, false); gm.position.set(0.08, 0.02, -0.45); gm.visible = false; arms.add(gm); return gm; });
  const flash = new THREE.Sprite(muzzleMat); flash.scale.set(0.5, 0.5, 1); flash.visible = false; arms.add(flash);
  root.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  scene.add(root);
  return { root, body, legL, legR, torso, head, arms, guns, flash, walk: 0 };
}

// =====================================================================
// 游戏状态
// =====================================================================
const net = new DeckNet();
function tideInSight() {
  for (const height of (op.crouch ? [1.1, 0.7] : [1.6, 1.1])) {
    const pt = op.pos.clone(); pt.y += height;
    const q = pt.clone().project(camera);
    if (Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 && Math.abs(q.z) <= 1 &&
        losTo(camera.position, pt.x, pt.y, pt.z)) return true;
  }
  return false;
}
const G = {
  mode: 'none',        // 'practice' | 'online'
  running: false,
  myTeam: 'A',
  score: { me: 0, op: 0 },
  matchOver: false,
  goal: 15, freezeUntil: 0, cdN: 0, mpMe: false, mpOp: false, wantAgain: false, opAgain: false, remoteGoal: null,
  opName: '对手',
  ping: null,
};

const me = {
  pos: new V3(), vel: new V3(), yaw: 0, pitch: 0,
  onGround: false, crouch: false, crouchT: 0, alive: true, hp: 100,
  respawnAt: 0, protectUntil: 0,
  weapon: 0, primary: 0, lastWeapon: 4, switchUntil: 0, streak: 0,
  nades: { frag: 1, flash: 1 }, nadeCd: 0, charged: new Set(), _sfxTimers: [],
  ammo: WEAPONS.map((w) => ({ mag: w.mag, reserve: w.reserve })), secondary: W_PISTOL,
  reloadUntil: 0, nextShot: 0, spray: 0, ads: false, adsT: 0,
  bob: 0, stepAcc: 0, recoil: 0,
  // 手感相关
  sprint: false, sprintT: 0, sprintLock: false, sprintEndAt: 0,
  slideT: 0, slideDir: new V3(), slideCd: 0, crouchKeyPrev: false,
  recP: 0, recY: 0, burst: 0, lastShotAt: 0, punch: 0, punchV: 0, punchR: 0,
  kickZ: 0, kickZV: 0, kickR: 0, kickRV: 0,
  landDip: 0, landV: 0, prevVy: 0, camBob: 0, roll: 0,
};
const SPRINT_MUL = 1.65, SLIDE_TIME = 0.8, SLIDE_SPEED = 11, SPRINT_OUT = 0.16; // SPRINT_OUT：没写 sprintOut 的枪（狙击，保留瞬狙手感）用这个
// 冲刺停下到能开火要多久：按枪分（参照：COD MW2 的 M4 = 0.21 秒；别的枪按轻重推）
const sprintOutOf = (w) => w.sprintOut ?? SPRINT_OUT;

const op = { // 对手（网络 / 练习靶）
  present: false, model: null, team: 'B',
  pos: new V3(0, 0, 30), target: new V3(0, 0, 30), yaw: Math.PI, pitch: 0, char: 'inf',
  tYaw: Math.PI, tPitch: 0, crouch: false, alive: true, hp: 100, moving: 0, weapon: 0, scoped: false, zoomLv: 1, zoomF: 0,
  stepAcc: 0, deadT: 0, lastPos: new V3(),
};

function ensureOpModel() {
  if (op.model && op.model.team === op.team && (!op.model.real || op.model.char === op.char)) return;
  if (op.model) scene.remove(op.model.root);
  op.model = ASSETS.ready ? makeRealSoldier(op.char) : makeSoldier(op.team);
  if (op.model.real) op.model.traceGear = gearSurfaces(op.model.model);
  op.model.team = op.team;
}

// =====================================================================
// 真实 3D 模型（Sketchfab, CC-BY —— 作者见“鸣谢”）
//   fp2/ak.gltf       : 第一人称手臂 + 动画（Cransh）；枪换成 Soviet Assault Rifle（SpatialNeglect，Fab）的网格，按原来的骨骼绑好（ak47.bin）
//   fp2/sniper.gltf   : 第一人称手臂 + 栓动狙击枪 + 动画（Cransh）
//   m24.glb           : M24 狙击枪（Naudaff3D）
//   tp_rifle.glb      : 第三人称步枪 LR-300（IcaroArrigoni）
//   soldier.glb       : 士兵人物（matheofrelin3）
// =====================================================================
const gltfLoader = new GLTFLoader();
const loadGLTF = (url) => new Promise((res, rej) => gltfLoader.load(url, res, undefined, rej));
if (MAP.id === 'skyline' && !townV2) {   // 远景层：渐变天空 + 3D 地标；主场景自己的天空球关掉（被背景那张图取代）
  farView = createFarView({ renderer, mainCamera: camera, loader: gltfLoader, skyMaterial: skyMesh.material });
  skyMesh.visible = false;
  farView.applyWeather(wx.cur, scene.environment); farView.setQuality(settings.quality);
  // 全景图由 farView.applyWeather 按 W.pano 异步加载；加载完之前只有天空照片
  // 塔身下部（反目标“楼漂浮”）：两栋塔从 L1 楼板底（−4.8）、靶场楼板底往下到街面；只显示，不进 solids / 寻路 / 子弹
  towerBodies = createTowerBodies([
    ...LAYOUT.towers.map((t) => ({ x0: t.x0, x1: t.x1, z0: t.z0, z1: t.z1, top: -4.5 - 0.3, name: 'tower' + t.id })),
    { x0: 130, x1: 150, z0: -35, z1: 35, top: -0.6, name: 'range' },
  ]);
  towerBodies.userData.range.visible = false;   // 靶场楼板只在靶场模式里有（setArena 切换）
  towerBodies.userData.applyWeather(wx.cur);
  scene.add(towerBodies);
} else if (MAP.id === 'water' || townV2) {   // 1.8.0 水乡远景：北寺塔、东方之门、苏州国金中心、园区高楼、古城屋顶（towerBodies 只属于天际线）
  farView = createWaterFarView({ renderer, park: !!townV2, mainCamera: camera, loader: gltfLoader, skyMaterial: skyMesh.material });
  skyMesh.visible = false;
  farView.applyWeather(wx.cur, scene.environment); farView.setQuality(settings.quality);
}

// =====================================================================
// 甲板道具：Poly Haven 的写实扫描模型（CC0）。地图是中心对称的，道具也成对摆放（m:false 的除外）
// =====================================================================
const PROPS = [
  // [模型, x, 底y, z, 朝向, 选项]
  // 右道油桶堆
  ['Barrel_01', 12.9, 0, -14.2, 0.3], ['Barrel_02', 12.2, 0, -13.6, 0.6], ['barrel_03', 13.05, 0, -13.3, 2.0],
  // 左道油桶
  ['Barrel_02', -12.9, 0, -22.5, 1.2], ['Barrel_01', -12.8, 0, -23.5, 2.6],
  // 右道靠栏杆的旧轮胎堆
  ['old_tyre', 13.1, 0, -27, 0, { rx: Math.PI / 2 }], ['old_tyre', 13.14, 0.165, -27.05, 0.7, { rx: Math.PI / 2 }], ['old_tyre', 13.06, 0.33, -26.96, 1.6, { rx: Math.PI / 2 }],
  ['old_tyre', 12.4, 0, -27.6, 0.3, { rx: Math.PI / 2 }],
  // 出生舱背后：煤气罐、工具箱、铁架
  ['small_lpg_tank', -3.6, 0, -34.35, 0], ['small_lpg_tank', -3.1, 0, -34.45, 1.1], ['small_lpg_tank', -3.4, 0, -34.85, 2.3],
  ['metal_tool_chest', -6.1, 0, -33.2, Math.PI / 2],
  ['worn_metal_rack', 1.5, 0, -34.33, Math.PI],
  // 出生舱正面：电柜、灭火器
  ['utility_box_02', -3.2, 0, -30.77, 0],
  ['korean_fire_extinguisher_01', 5.3, 0, -31.2, -0.4],
  ['korean_fire_extinguisher_01', 12.6, 0, -1.45, 0.3],
  // 左道集装箱后的发电机、中路集装箱旁的长木箱
  ['portable_generator', -9.6, 0, -31.3, 0.2],
  ['wooden_crate_02', 2.2, 0, -25.85, 0],
  // 灯：出生舱前后墙上的壁灯；吊机横梁下的吊灯（不对称，单独摆）
  ['industrial_wall_lamp', 0, 2.3, -30.93, 0, { c: false, lamp: true }],
  ['industrial_wall_lamp', 0, 2.3, -34.07, Math.PI, { c: false, lamp: true }],
  ['hanging_industrial_lamp', 5, 7.65, 0.5, 0, { c: false, m: false, lamp: true }],
  ['hanging_industrial_lamp', -5, 7.65, -1.5, 0, { c: false, m: false, lamp: true }],
];
const propLamps = { lights: [], glass: new Set() };
function updateLamps() {
  const on = { clear: 0, dusk: 1, fog: 0.8, rain: 1 }[wx.cur.id] ?? 0.5;
  for (const m of propLamps.glass) { m.emissive.set(0xffc27a); m.emissiveIntensity = 0.4 + on * 3.5; }
  for (const l of propLamps.lights) l.intensity = on * (l.userData.hang ? 10 : 4.5);
  glassLitMat.emissiveIntensity = 0.04 + on * 1.1; shipLampMat.emissiveIntensity = 0.15 + on * 2.2;
  if (scenery) scenery.applyWeather(wx.cur, on);
}
async function loadProps() {
  const ids = [...new Set(PROPS.map((p) => p[0]))];
  const models = {};
  await Promise.all(ids.map((id) => loadGLTF(`assets/models/props/${id}/${id}.gltf`).then((g) => { models[id] = g.scene; }).catch((e) => console.warn('道具加载失败', id, e))));
  const box = new THREE.Box3();
  for (const [id, x, y, z, ry, o = {}] of PROPS) {
    if (!models[id]) continue;
    const places = o.m === false ? [[x, z, ry]] : [[x, z, ry], [-x, -z, ry + Math.PI]];
    for (const [px, pz, r] of places) {
      const obj = models[id].clone();
      obj.position.set(px, y, pz); obj.rotation.set(o.rx || 0, r, 0, 'YXZ');
      obj.traverse((c) => {
        if (!c.isMesh) return;
        c.castShadow = !o.lamp; c.receiveShadow = true;
        for (const m of Array.isArray(c.material) ? c.material : [c.material]) {
          if (m.map) m.map.anisotropy = MAX_ANISO;
          if (o.lamp && /glass/i.test(m.name)) propLamps.glass.add(m);
        }
      });
      scene.add(obj);
      obj.updateMatrixWorld(true);
      box.setFromObject(obj);
      // 放在地上：模型原点不一定在底部，按包围盒对齐到给定高度
      obj.position.y += y - box.min.y; obj.updateMatrixWorld(true);
      box.setFromObject(obj);
      freezeStatic(obj);
      if (o.c !== false) { const sb = addSolid(box.clone()); sb.surf = /wood|crate|pallet/i.test(id) ? 'wood' : 'steel'; if (!o.lamp) ARENA.solids.push(sb); }
      if (!o.lamp) { ARENA.objs.push(obj); if (ARENA.hidden) { obj.visible = false; const i = solids.lastIndexOf(ARENA.solids[ARENA.solids.length - 1]); if (o.c !== false && i >= 0) solids.splice(i, 1); } }
      if (o.lamp) {
        const l = new THREE.PointLight(0xffc27a, 0, 11, 2);
        box.getCenter(l.position); l.position.y = box.min.y + (id.startsWith('hanging') ? 0.1 : 0.2);
        if (!id.startsWith('hanging')) l.position.add(new V3(Math.sin(r), 0, Math.cos(r)).multiplyScalar(0.9));
        l.userData.hang = id.startsWith('hanging');
        scene.add(l); propLamps.lights.push(l);
      }
    }
  }
  updateLamps();
  // 道具也挡雨、下雨时也要湿
  buildRoofMap(); rainUniforms.uRoof.value = roof.tex;
  setWet(!!wx.cur.wet);
}
const propsReady = LAYOUT_MAP ? Promise.resolve() : loadProps(); // 甲板道具（油桶、发电机、灯）只属于运输船

// ---------- 船身：真实货船模型（"Cargo ship" by hungry_drifter, CC BY 4.0） ----------
// 模型已在 Blender 里处理过：删掉了货舱区的舱盖和吊机，换算成游戏坐标（主甲板 y=0，船头朝 +z）
async function loadShip() {
  try {
    const g = await loadGLTF('assets/models/ship/ship.glb');
    const ship = g.scene;
    ship.position.y = -0.03; // 比我们的甲板低一点点，避免两层甲板闪烁
    ship.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      o.userData.noRoof = true; // 整条船的包围盒太大，不算进挡雨高度图
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.map) m.map.anisotropy = MAX_ANISO;
        m.envMapIntensity = 1.0;
        // 模型原作把整条船标成金属、还烘了很重的环境遮蔽：背光面会发黑。刷漆的钢板按非金属算，遮蔽交给 N8AO
        m.metalness = 0.3; m.aoMapIntensity = 0.35;
        patchShipMaterial(m);
      }
    });
    scene.add(ship);
    freezeStatic(ship);
    shipModel.obj = ship;
  } catch (e) { console.warn('货船模型加载失败', e); }
}
const shipModel = { obj: null };
const shipReady = LAYOUT_MAP ? Promise.resolve() : loadShip(); // 灰盒子阶段不加载货船模型（shipModel.obj 保持 null）
const siteReady = loadSite();
// 1.8.0 水乡小物件（垂柳、灯笼、盆栽…）：摆放表在 water_props.js，尺寸 / 投影 / 授权在 props_water_meta.json（工具/水乡精模/build_props.py 生成）
const WPROPS = { root: null, count: 0 };
async function loadWaterProps() {
  if (!townV2 && (MAP.id !== 'water' || TEST_MAP)) return;
  try {
    const dir = 'assets/models/props_water/', meta = await fetch(dir + 'props_water_meta.json').then((r) => r.json());
    const list = expandProps(townV2 ? townV2.props : PROPS_WATER), names = [...new Set(list.map((p) => p.model))];
    const src = Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await loadGLTF(dir + n + '.glb')).scene])));
    const canopyDepth = new WeakMap();
    for (const n of names) src[n].traverse((o) => {
      if (!o.isMesh) return;
      if (townV2 && n === 'west_quay') {
        townV2.dressStreet(o);
        finishQuay(o.material, grimeHook, bankLight);
      }
      if (townV2 && n.startsWith("bank_") && o.material.name.startsWith("prop_leaf")) {
        finishCanopy(o, bankLight, seaUniforms.uTime, THREE);
        if (o.customDepthMaterial) canopyDepth.set(o.material, o.customDepthMaterial);
      }
      for (const m of [].concat(o.material)) if (!String(m.name).startsWith('prop_')) m.name = 'prop_' + m.name;   // 克隆共用材质，改一次就行
      o.castShadow = !!meta[n]?.cast; o.receiveShadow = true;
    });
    const root = new THREE.Group(); root.name = 'water_props';
    for (const p of list) {
      if (!src[p.model]) continue;
      const o = src[p.model].clone(); o.name = 'prop_' + p.model;
      o.position.set(p.x, p.y, p.z); o.rotation.y = p.rotY; o.scale.setScalar(p.scale);
      if (townV2 && p.model==='bank_willow') o.traverse(mesh=>{
        if (canopyDepth.has(mesh.material)) mesh.customDepthMaterial=canopyDepth.get(mesh.material);
      });
      if (townV2 && p.model==='lantern_a') bankLight.lantern(o,p.quayLamp);
      if (townV2 && p.moored) townV2.mooredBoat(o);
      riverMotion?.register(o,p);
      root.add(o); WPROPS.count++;
    }
    scene.add(root); freezeStatic(root); WPROPS.root = root;
    riverMotion?.scatter(list);
    try { renderer.compile(scene, camera); } catch (e) { console.warn('小物件着色器预编译失败', e); }
  } catch (e) { console.warn('水乡小物件加载失败', e); }
}
async function loadTownCore(){
  if(!townV2)return;
  try {
    const root=await townV2.core(loadGLTF);
    freezeStatic(root);
    scene.add(root);
    for(const mesh of townV2.fallback)mesh.visible=false;
    WPROPS.core=true;
    renderer.shadowMap.needsUpdate=true;
  } catch(error){
    console.warn('水乡核心建筑保留基础外观',error);
  }
}
const wpropsReady = Promise.all([loadWaterProps(),loadTownCore()]);
// 1.8.0 水乡河面：开机就建（主菜单背景也是这张图，不建的话菜单里是灰盒子的半透明水），整个会话常驻；建好后藏掉灰盒子那块水
if (MAP.id === 'water' || townV2) {
  try {
    waterSurf = createWaterSurface({ renderer, scene, camera, westQuay: !!townV2, town: townV2, layout: LAYOUT, body: townV2 ? 0x344c49 : undefined, rects: townV2 ? [...LAYOUT.water, ...townV2.water] : [RIVER.inner, ...RIVER.outer], y: WATER_Y, quality: settings.quality, sky: skyMesh, skyU: skyUniforms, far: farView });
    scene.traverse((o) => { if (o.isMesh && SKY_MAT.water && o.material === SKY_MAT.water) { o.visible = false; o.userData.waterReplaced = true; } });   // 白模河水换成河面倒影
  } catch (e) { console.warn('河面建立失败，保留灰盒子水面', e); waterSurf = null; }
}
const sceneReady = Promise.all([propsReady, shipReady, siteReady, wpropsReady]).then(() => { try { mergeStatic(); } catch (e) { console.warn('静态合并失败', e); } });
const ASSETS = { ready: false };
const _v1 = new V3(), _v2 = new V3(), _v3 = new V3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

function findBone(root, part) {
  let f = null;
  root.traverse((o) => { if (!f && (o.isBone || o.type === 'Object3D') && o.name.includes(part)) f = o; });
  return f;
}
// 让骨骼转向：使它的 child 点（世界坐标）指向 target
function aimBone(bone, childWorld, target) {
  const bp = bone.getWorldPosition(_v1);
  const cur = _v2.copy(childWorld).sub(bp).normalize();
  const des = _v3.copy(target).sub(bp).normalize();
  if (cur.lengthSq() < 1e-8 || des.lengthSq() < 1e-8) return;
  const dq = _q1.setFromUnitVectors(cur, des);
  const wq = bone.getWorldQuaternion(_q2);
  wq.premultiply(dq);
  const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(pq.multiply(wq));
  bone.updateMatrixWorld(true);
}
// 绕世界轴旋转骨骼
function rotateBoneWorld(bone, axis, angle) {
  const dq = _q1.setFromAxisAngle(axis, angle);
  const wq = bone.getWorldQuaternion(_q2).premultiply(dq);
  const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(pq.multiply(wq));
  bone.updateMatrixWorld(true);
}
// 两骨骼 IK（上臂-前臂-手 / 大腿-小腿-脚）
function twoBoneIK(upper, lower, end, target, pole) {
  const a = upper.getWorldPosition(new V3()), b = lower.getWorldPosition(new V3()), c = end.getWorldPosition(new V3());
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
  const toT = target.clone().sub(a);
  const d = clamp(toT.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.002);
  const dir = toT.normalize();
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const pd = pole.clone().sub(a);
  pd.addScaledVector(dir, -pd.dot(dir)).normalize();
  const elbow = a.clone().addScaledVector(dir, cosA * l1).addScaledVector(pd, Math.sqrt(1 - cosA * cosA) * l1);
  aimBone(upper, b, elbow);
  aimBone(lower, lower.children.length ? end.getWorldPosition(new V3()) : c, target);
}

// Mixamo 动作名（文件名）
const TP_ANIMS = {
  idle: 'idle', walk_f: 'walk_f', walk_b: 'walk_b', walk_l: 'walk_l', walk_r: 'walk_r',
  run_f: 'run_f', run_b: 'run_b', run_l: 'run_l', run_r: 'run_r',
  crouch_idle: 'crouch_idle', crouch_f: 'crouch_f', crouch_b: 'crouch_b', crouch_l: 'crouch_l', crouch_r: 'crouch_r',
  jump: 'jump_loop', death_f: 'death_f', death_b: 'death_b',
};
const boneKey = (n) => n.replace(/^.*?(?=Hips|Spine|Neck|Head|Left|Right)/, '').replace(/_\d+$/, '');
// Reallusion Character Creator 骨骼（CC_Base_L_Upperarm_050 这种）→ 统一叫法（1.7.5 保卫者 / 潜伏者）。
// Pelvis（臀部和大腿之间）、扭转骨、ShareBone、脸部骨、挂包骨不映射，跟着父骨骼走；CC 手指只有 1–3 节，没有 Mixamo 的指尖第 4 节
const CC_TRUNK = { Hip: 'Hips', Waist: 'Spine', Spine01: 'Spine1', Spine02: 'Spine2', NeckTwist01: 'Neck', Head: 'Head' };
const CC_LIMB = { Clavicle: 'Shoulder', Upperarm: 'Arm', Forearm: 'ForeArm', Hand: 'Hand', Thigh: 'UpLeg', Calf: 'Leg', Foot: 'Foot', ToeBase: 'ToeBase' };
const CC_FING = { Thumb: 'Thumb', Index: 'Index', Mid: 'Middle', Ring: 'Ring', Pinky: 'Pinky' };
const ccKey = (n) => {
  const s = n.replace(/^.*?CC_Base_/, '').replace(/_\d+$/, '');
  if (CC_TRUNK[s]) return CC_TRUNK[s];
  const m = s.match(/^([LR])_(Clavicle|Upperarm|Forearm|Hand|Thigh|Calf|Foot|ToeBase|Thumb|Index|Mid|Ring|Pinky)(\d?)$/);
  if (!m) return n;
  const S = m[1] === 'L' ? 'Left' : 'Right';
  if (!m[3]) return CC_LIMB[m[2]] ? S + CC_LIMB[m[2]] : n;
  return CC_FING[m[2]] ? S + 'Hand' + CC_FING[m[2]] + m[3] : n;
};
// ---------- 角色：只换外观（第三人称身体 + 第一人称手臂），判定框所有角色一样 ----------
// 角色表。credit 写进说明书；skin：第一人称手臂用到的材质（null = 用枪模型原来的手臂）
const CHARS = [
  // 1.7.5：DanlyVostok “Soldier Full Tactical Gear (LowPolyGameReady)”（CC BY 4.0），用户点名的 1 号模型。头盔减面（2.65 万 → 6600 面）、贴图转 JPEG（工具/模型转换/pack_char_glb.mjs）。
  // 同一个模型两套颜色分成两个阵营：保卫者 = 海军蓝；潜伏者 = 林地迷彩 + 狼棕护具（skin：按材质名换基础色贴图，工具/模型转换/camo_skin.py 生成）。side：阵营，练习对手默认穿对面阵营
  { id: 'def', name: '保卫者', desc: '写实 · 全套战术装备 · 海军蓝', file: 'assets/models/chars/gear.glb', key: ccKey, align: true, skin: 'assets/models/chars/gear_def/', side: 'inf' }, // 海军蓝作战服 + 深灰护具（用户 12-09 要海军蓝或深灰，选海军蓝：和潜伏者土色对比最强、在灰混凝土前更显眼）
  { id: 'inf', name: '潜伏者', desc: '写实 · 全套战术装备 · 林地迷彩', file: 'assets/models/chars/gear.glb', key: ccKey, align: true, skin: 'assets/models/chars/gear_inf/', side: 'def' },
];
const charById = (id) => CHARS.find((c) => c.id === id) || CHARS[0];
if (!CHARS.some((c) => c.id === settings.char)) settings.char = 'def'; // 存档里选的是已删掉的角色（科幻军官）：换回默认
const charScene = (c) => (c.id === 'fparms' ? ASSETS.fpArms : ASSETS.chars?.[c.id])?.scene;
// 第一人称手臂：和第三人称角色分开，所有枪和刀统一用这一套。1.7.2 起换成狙击枪（bumstrum “sniper animated”，CC-BY）自带的那双手臂（用户：“awm 的手膜比较好看”）——
// 载入狙击模型后马上复制一份没动过的场景当手臂来源（贴图、网格和狙击共用，不多占显存）。1.7.1 及以前用的是 Exactly / txyrm70 的露指手套（fp3/arms/fingerless.glb，文件留着备用）
const bumKey = (n) => { // bumstrum 骨骼名 → 统一叫法：L_arm_01 → LeftArm，L_elbow_02 → LeftForeArm，L_wrist_03 → LeftHand，L_point1_08 → LeftHandIndex1（指尖 L_point_011 不改名）
  const m = n.match(/^([LR])_(arm|elbow|wrist|thumb|point|middle|ring|pink)(\d?)_\d+$/); if (!m) return n;
  const S = m[1] === 'L' ? 'Left' : 'Right';
  if (!m[3]) { const k = { arm: 'Arm', elbow: 'ForeArm', wrist: 'Hand' }[m[2]]; return k ? S + k : n; }
  return S + 'Hand' + { thumb: 'Thumb', point: 'Index', middle: 'Middle', ring: 'Ring', pink: 'Pinky' }[m[2]] + m[3];
};
const FP_ARMS = { id: 'fparms', file: 'assets/models/fp3/sniper3/sniper3.glb', key: bumKey };
// 下一节骨骼（用来对齐静止姿势：把两边骨骼“指向下一节”的方向对上）
const KEY_CHILD = { Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head' };
const LIMB_CHILD = { Shoulder: 'Arm', Arm: 'ForeArm', ForeArm: 'Hand', Hand: 'HandMiddle1', UpLeg: 'Leg', Leg: 'Foot', Foot: 'ToeBase' };
function keyChild(k) {
  if (KEY_CHILD[k]) return KEY_CHILD[k];
  let m = k.match(/^(Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot)$/);
  if (m) return m[1] + LIMB_CHILD[m[2]];
  m = k.match(/^(.*Hand(?:Thumb|Index|Middle|Ring|Pinky))(\d)$/);
  return m ? m[1] + (+m[2] + 1) : null;
}
function keyBones(root, key) { // 统一叫法 → 骨骼（同名取第一个）
  const map = {};
  root.traverse((o) => { if (o.isBone) { const k = key(o.name); if (!map[k]) map[k] = o; } });
  return map;
}
// 把角色摆到游戏尺寸：和老士兵一样高、脚踩地面、和 Mixamo 骨骼朝同一个方向
// 换皮：复制一份场景，按材质名把基础色贴图换成 skin 目录里的同名 jpg（没有同名文件的材质照旧，共用原材质）
async function charSkin(g, dir) {
  const scene = SkeletonUtils.clone(g.scene), mats = new Map(), names = new Set();
  scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.map && m.name !== "Mark_Eye") names.add(m.name); });
  const tl = new THREE.TextureLoader();
  await Promise.all([...names].map((n) => new Promise((res) => tl.load(dir + n + '.jpg', (t) => { mats.set(n, t); res(); }, undefined, () => res()))));
  const done = new Map();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const one = (m) => {
      const t = mats.get(m.name); if (!t) return m;
      if (!done.has(m)) { const c = m.clone(), o0 = m.map; t.flipY = false; t.colorSpace = o0.colorSpace; t.wrapS = o0.wrapS; t.wrapT = o0.wrapT; t.anisotropy = o0.anisotropy; t.channel = o0.channel; c.map = t; done.set(m, c); }
      return done.get(m);
    };
    o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material);
  });
  return { scene, animations: g.animations };
}
function charFit(c) {
  if (c.fit) return c.fit;
  if (!c.file) return (c.fit = { s: 1, y: 0, yaw: 0 });
  const sc = SkeletonUtils.clone(charScene(c)); sc.updateMatrixWorld(true);
  // Preserve the previous reference height without loading an extra character.
  const box = skinnedBox(sc), s = 1.7841024113973685 / (box.max.y - box.min.y);
  const K = keyBones(sc, c.key), X = keyBones(ASSETS.xbot.scene, boneKey);
  ASSETS.xbot.scene.updateMatrixWorld(true);
  const d = K.LeftArm.getWorldPosition(new V3()).sub(K.RightArm.getWorldPosition(new V3()));
  const e = X.LeftArm.getWorldPosition(new V3()).sub(X.RightArm.getWorldPosition(new V3()));
  const yaw = c.align ? 0 : Math.atan2(e.x, e.z) - Math.atan2(d.x, d.z);
  const hp = K.Hips.getWorldPosition(new V3()); // 水平方向以臀部为中心（有的模型整套骨骼不在原点）
  return (c.fit = { s, y: -box.min.y * s, x: -hp.x * s, z: -hp.z * s, yaw });
}
function skinnedBox(root) { // 蒙皮模型的真实包围盒（按骨骼摆好的顶点算；包围盒属性对蒙皮网格不准）
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(), v = new V3();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (o.isSkinnedMesh) o.skeleton.update();
    const pos = o.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, v); box.expandByPoint(v.applyMatrix4(o.matrixWorld)); }
  });
  return box;
}
function applyFit(o, c, extraYaw = 0) {
  const f = charFit(c), r = f.yaw + extraYaw, x = f.x || 0, z = f.z || 0;
  o.scale.setScalar(f.s); o.rotation.set(0, r, 0);
  o.position.set(x * Math.cos(r) + z * Math.sin(r), f.y, -x * Math.sin(r) + z * Math.cos(r)); // 先把臀部挪到原点再转
}
function charClips(c) { // 第一次用到某个角色时才换算动作（每个角色 17 段）
  ASSETS.charClips = ASSETS.charClips || {};
  if (ASSETS.charClips[c.id]) return ASSETS.charClips[c.id];

  const out = {}, names = Object.values(TP_ANIMS);
  names.forEach((n, i) => { out[n] = retargetMixamo(ASSETS.xbot.scene, ASSETS.tpAnims[i].scene, ASSETS.tpAnims[i].animations[0], charScene(c), n, c); });
  return (ASSETS.charClips[c.id] = out);
}
// 把 Mixamo 骨骼上的动作换算到另一套骨骼（世界空间旋转差值法，不要求两边静止姿势一样）
function retargetMixamo(srcRest, srcAnimScene, clip, dstScene, name, ch = null) {
  const key = ch ? ch.key : boneKey;
  const dst = SkeletonUtils.clone(dstScene);
  dst.position.set(0, 0, 0); dst.rotation.set(0, 0, 0); dst.scale.set(1, 1, 1);
  if (ch) applyFit(dst, ch);
  dst.updateMatrixWorld(true);
  const src = srcAnimScene; src.updateMatrixWorld(true); srcRest.updateMatrixWorld(true);
  const sMap = {}, rMap = {}, dBones = [];
  src.traverse((o) => { if (o !== src) sMap[boneKey(o.name)] = o; });
  srcRest.traverse((o) => { if (o !== srcRest) rMap[boneKey(o.name)] = o; });
  dst.traverse((o) => { if (o.isBone) dBones.push(o); });
  const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion());
  const info = dBones.map((b) => {
    const k = key(b.name);
    return { b, k, s: sMap[k], restW: wq(b), restL: b.quaternion.clone(), srcRestInv: rMap[k] ? wq(rMap[k]).invert() : null, parentBone: b.parent && b.parent.isBone ? b.parent : null };
  });
  const byBone = new Map(info.map((x) => [x.b, x]));
  if (ch && ch.align) { // 原模型的姿势不是 T 字（端枪、跳舞……）：先把每节骨骼的指向和扭转都转成和 Mixamo 静止姿势一样
    const dK = {}; info.forEach((x) => { if (!dK[x.k]) dK[x.k] = x; });
    const DP = (k) => dK[k] && dK[k].b.getWorldPosition(new V3()), SP = (k) => rMap[k] && rMap[k].getWorldPosition(new V3());
    const frame = (dir, sec) => { // 主方向 + 参考方向 → 正交基
      const x = dir.clone().normalize(), z = new V3().crossVectors(x, sec).normalize(), y = new V3().crossVectors(z, x);
      return new THREE.Matrix4().makeBasis(x, y, z);
    };
    const secOf = (k, P) => { // 每节骨骼用来定扭转的参考方向
      const side = k.startsWith('Left') ? 'Left' : k.startsWith('Right') ? 'Right' : '';
      const lat = (a, b) => P('Left' + a) && P('Right' + b) && P('Left' + a).sub(P('Right' + b));
      if (k === 'Hips') return lat('UpLeg', 'UpLeg');
      if (!side) return lat('Arm', 'Arm');
      if (/UpLeg|Leg$|Foot/.test(k)) return P(side + 'ToeBase') && P(side + 'Foot') && P(side + 'ToeBase').sub(P(side + 'Foot')).add(new V3(0, 0.0001, 0));
      const i1 = P(side + 'HandIndex1'), p1 = P(side + 'HandPinky1') || P(side + 'HandRing1');
      return i1 && p1 && i1.sub(p1); // 手臂、手、手指：用手掌横向
    };
    const al = new Map();
    for (const x of info) {
      if (!x.s) continue;
      const ck = x.k === 'Hips' ? 'Spine' : keyChild(x.k);
      const dc = ck && DP(ck), sc = ck && SP(ck);
      if (!dc || !sc) continue;
      const dd = dc.sub(DP(x.k)), sd = sc.sub(SP(x.k)), ds = secOf(x.k, DP), ss = secOf(x.k, SP);
      if (dd.lengthSq() < 1e-10 || sd.lengthSq() < 1e-10) continue;
      let q;
      if (ds && ss && Math.abs(dd.clone().normalize().dot(ds.clone().normalize())) < 0.95 && Math.abs(sd.clone().normalize().dot(ss.clone().normalize())) < 0.95) {
        const m = frame(sd, ss).multiply(frame(dd, ds).invert());
        q = new THREE.Quaternion().setFromRotationMatrix(m);
      } else q = new THREE.Quaternion().setFromUnitVectors(dd.normalize(), sd.normalize());
      al.set(x, q);
    }
    for (const x of info) { // 末节（手指尖、头）没有下一节：沿用上一节的修正
      if (!x.s) continue;
      let q = al.get(x), p = x.parentBone;
      while (!q && p) { const px = byBone.get(p); q = px && al.get(px); p = p.parent && p.parent.isBone ? p.parent : null; }
      if (q) x.restW.premultiply(q);
    }
  }
  const hipsI = info.find((x) => x.k === 'Hips' && x.s);
  const sHipsRest = rMap.Hips.getWorldPosition(new V3()), dHipsRest = hipsI.b.getWorldPosition(new V3());
  const kH = dHipsRest.y / sHipsRest.y;
  const hipsParentInv = hipsI.b.parent.matrixWorld.clone().invert();
  const mixer = new THREE.AnimationMixer(src);
  const sa = mixer.clipAction(clip); sa.setLoop(THREE.LoopOnce, 1); sa.clampWhenFinished = true; sa.play(); // 采样到最后一帧时不要绕回开头
  const times = clip.tracks[0].times;
  const qv = info.map(() => []), pv = [];
  const curW = new Map();
  for (const t of times) {
    mixer.setTime(t);
    src.updateMatrixWorld(true);
    curW.clear();
    info.forEach((x, i) => {
      const pW = x.parentBone ? curW.get(x.parentBone) : x.b.parent.getWorldQuaternion(new THREE.Quaternion());
      let w;
      if (x.s && x.srcRestInv) w = wq(x.s).multiply(x.srcRestInv).multiply(x.restW);
      else w = pW.clone().multiply(x.restL);
      curW.set(x.b, w);
      const l = pW.clone().invert().multiply(w);
      qv[i].push(l.x, l.y, l.z, l.w);
    });
    pv.push(sMap.Hips.getWorldPosition(new V3()));
  }
  // Mixamo 原动作带“根运动”（人会往前走出去）。游戏里位置由网络同步决定，所以去掉水平位移：
  // 循环动作减去首尾连线（保留左右晃动），死亡动作只减去起点
  const p0 = pv[0].clone(), p1 = pv[pv.length - 1].clone(), loop = !name.startsWith('death');
  const pvf = [];
  pv.forEach((sp, i) => {
    const f = loop ? i / Math.max(1, pv.length - 1) : 0;
    const base = p0.clone().lerp(p1, f);
    const d = sp.clone().sub(sHipsRest);
    d.x = (sp.x - base.x) + (loop ? 0 : 0); d.z = sp.z - base.z;
    const p = dHipsRest.clone().add(d.multiplyScalar(kH)).applyMatrix4(hipsParentInv);
    pvf.push(p.x, p.y, p.z);
  });
  const tracks = info.map((x, i) => new THREE.QuaternionKeyframeTrack(x.b.name + '.quaternion', times, qv[i]));
  tracks.push(new THREE.VectorKeyframeTrack(hipsI.b.name + '.position', times, pvf));
  return new THREE.AnimationClip(name, clip.duration, tracks);
}

// 黄金皮肤：按 ORM 贴图的金属度（B 通道）分开——金属部分换成金色（保留原贴图的明暗、划痕），粗糙度降一些更亮；
// 金属度低的（木头护木、枪托、握把）原样不动。直接改共用的贴图，第一人称、第三人称、击杀回放用的都是同一张
function goldSkin(m) {
  const base = m.map && m.map.image, orm = m.metalnessMap && m.metalnessMap.image;
  if (!base || !orm || !base.width) return;
  const W = base.width, H = base.height;
  const cv = (img) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H); return [c, g]; };
  const [cb, gb] = cv(base), [co, go] = cv(orm);
  const B = gb.getImageData(0, 0, W, H), O = go.getImageData(0, 0, W, H), b = B.data, o = O.data;
  const GOLD = [255, 192, 82]; // sRGB 下偏暖、偏饱和的金（纯金 F0 ≈ 255,227,157；按那个调在天光下发灰像黄铜）
  for (let i = 0; i < b.length; i += 4) {
    const k = Math.min(1, Math.max(0, (o[i + 2] / 255 - 0.35) / 0.3));
    if (k === 0) { o[i + 1] = Math.max(o[i + 1], 200); continue; } // 木头：粗糙度至少 0.78，别把蓝天反射成一片淡紫（以前就这样，旁边金面一亮更显眼）
    const L = (b[i] * 0.3 + b[i + 1] * 0.59 + b[i + 2] * 0.11) / 255;
    const f = Math.min(1.1, Math.max(0.5, 0.7 + (L - 0.25) * 1.3)); // 原来越亮的地方金越亮，暗缝、划痕保留（下限抬高：弹匣原来很黑，金也不能发乌）
    for (let c = 0; c < 3; c++) b[i + c] = b[i + c] * (1 - k) + GOLD[c] * f * k;
    o[i + 1] = o[i + 1] * (1 - 0.6 * k); // 粗糙度（G）降 60%：抛光金
  }
  gb.putImageData(B, 0, 0); go.putImageData(O, 0, 0);
  const swap = (t, c) => { t.image = c; t.needsUpdate = true; };
  swap(m.map, cb);
  const ormTex = m.metalnessMap; swap(ormTex, co); if (m.roughnessMap && m.roughnessMap !== ormTex && m.roughnessMap.image === orm) swap(m.roughnessMap, co);
  m.userData.gold = true;
}
// 1.8.0 AK 弹匣（手模动作第二轮）：原模型把弹匣卡笋、卡笋销子和护圈前座这几小块绑在了弹匣骨骼上——换弹 / 检视抽出弹匣时它们跟着弹匣一起飞走。
// 改绑到枪身（两根骨骼静止时完全重合，外观不变），手里那个弹匣不画它们；手里那个弹匣的 AO 减弱：插在枪里那一截烘焙成全黑，拿出来看是一块黑影
function akMagFix(scene) {
  scene.traverse((m) => {
    if (!m.isSkinnedMesh) return;
    const g = m.geometry, B = m.skeleton.bones, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, mb = B.findIndex((b) => /^Pmag2?_\d/.test(b.name) && sw && [...Array(Math.ceil(si.count / 97))].some((_, i) => si.getX(i * 97) === B.indexOf(b) && sw.getX(i * 97) > 0.5)), pb = B.findIndex((b) => b.name.startsWith('PBody_'));
    if (mb < 0 || pb < 0 || !g.index) return;
    const P = g.attributes.position, I = g.index.array, held = /^Pmag2/.test(B[mb].name), on = (i) => si.getX(i) === mb && sw.getX(i) > 0.5;
    const key = new Map(), w = new Int32Array(P.count).fill(-1), par = [];
    for (let i = 0; i < P.count; i++) if (on(i)) { const k = Math.round(P.getX(i) * 3e5) + '_' + Math.round(P.getY(i) * 3e5) + '_' + Math.round(P.getZ(i) * 3e5); let a = key.get(k); if (a == null) { a = par.length; par.push(a); key.set(k, a); } w[i] = a; }
    const f = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    for (let t = 0; t < I.length; t += 3) { const a = w[I[t]], b = w[I[t + 1]], c = w[I[t + 2]]; if (a < 0 || b < 0 || c < 0) continue; par[f(b)] = f(a); par[f(c)] = f(a); }
    const box = new Map(), all = new THREE.Box3(), v = new V3();
    for (let i = 0; i < P.count; i++) if (w[i] >= 0) { const r = f(w[i]); v.fromBufferAttribute(P, i); all.expandByPoint(v); if (!box.has(r)) box.set(r, new THREE.Box3()); box.get(r).expandByPoint(v); }
    const gun = new Set(); for (const [r, b] of box) if (b.max.z < all.min.z + 0.05 && b.min.y > all.min.y + 0.15) gun.add(r); // 整块都在弹匣口后上方 = 枪身上的零件
    let n = 0;
    if (held) {
      const keep = []; for (let t = 0; t < I.length; t += 3) if (!gun.has(f(w[I[t]]))) keep.push(I[t], I[t + 1], I[t + 2]);
      n = (I.length - keep.length) / 3; g.setIndex(keep);
      m.material = m.material.clone(); m.material.aoMapIntensity = 0.4;
      // 弹匣口原来是空的：放三发 7.62×39（坐标 = 蒙皮绑定时的坐标，弹匣口 x ±1.7、z 18.7–28.3 厘米，+z = 弹头方向），左右错开压着
      const R = [[0, 0.0042], [0.0082, 0.0042], [0.0082, 0], [0.0072, -0.0012], [0.0072, -0.0026], [0.0085, -0.004], [0.0078, -0.05], [0.0056, -0.056], [0.0056, -0.062]];
      const cs = new THREE.LatheGeometry(R.map(([x, y]) => new THREE.Vector2(x, y)), 16), bl = new THREE.LatheGeometry([[0.0054, -0.062], [0.0053, -0.07], [0.0041, -0.079], [0.0021, -0.086], [0, -0.0885]].map(([x, y]) => new THREE.Vector2(x, y)), 16);
      const mc = new THREE.MeshStandardMaterial({ name: 'ak_round', color: 0xb98a3e, metalness: 1, roughness: 0.34, side: THREE.DoubleSide }), mt = new THREE.MeshStandardMaterial({ name: 'ak_round', color: 0xa8633a, metalness: 1, roughness: 0.3, side: THREE.DoubleSide });
      const box2 = new THREE.Group(); box2.name = 'ak_rounds'; box2.matrixAutoUpdate = false; box2.matrix.copy(m.skeleton.boneInverses[mb]);
      for (const [x, y] of [[0.0065, 0.0945], [-0.0055, 0.0845], [0.0065, 0.0735]]) for (const [ge, ma] of [[cs, mc], [bl, mt]]) { const o = new THREE.Mesh(ge, ma); o.rotation.x = -Math.PI / 2 - 0.05; o.scale.y = 0.85; o.position.set(x, y, 0.2045); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; box2.add(o); }
      B[mb].add(box2);
    } else for (let i = 0; i < P.count; i++) if (w[i] >= 0 && gun.has(f(w[i]))) { si.setXYZW(i, pb, 0, 0, 0); sw.setXYZW(i, 1, 0, 0, 0); n++; }
    m.userData.magFix = n;
  });
}
// 1.7.7 枪械表面处理（第一人称，着色器里改，不动贴图文件）。按每把枪原贴图的金属度分出金属件（mk），
//   金属件：底色换成真实金属反射率（保留原贴图明暗 → 划痕、缝还在），粗糙度压低；
//   边缘磨损：法线贴图起伏大的地方（倒角、棱、刻字）= 磨掉涂层露出亮钢、更光滑；
//   细划痕：Megascans 划痕粗糙度图叠在粗糙度上，高光里能看到一圈圈发丝划痕（COD 那种近看的细节）
//   col：金属反射率（线性）；base/lum：底色 = col × (base + 原图亮度 × lum)；edge：边缘亮度；
//   amt：[底色替换, 边缘磨损, 金属度推到 1]；rough：[粗糙度 ×, +, 边缘粗糙度]；mask：金属度判定区间；edgeR：法线起伏判定区间；scr：[划痕平铺, 强度]；all：不分金属件，整件都处理（没有金属度贴图的模型）
const GUN_FINISH = {
  // 沙鹰：银色（用户 12-09 点名）——套筒抛光、枪身缎面略粗，弹匣稍暗；握把（金属度 0）保持黑色橡胶
  deagle: { MainBody: { col: [0.86, 0.86, 0.87], base: 0.5, lum: 0.6, edge: 1.0, amt: [0.95, 0.8, 1], rough: [0.3, 0.04, 0.08], mask: [0.3, 0.6], edgeR: [0.22, 0.55], scr: [3, 0.8] },
    Slide: { col: [0.93, 0.93, 0.94], base: 0.62, lum: 0.5, edge: 1.0, amt: [0.95, 0.8, 1], rough: [0.25, 0.02, 0.06], mask: [0.3, 0.6], edgeR: [0.22, 0.55], scr: [3, 0.8] },
    Magazine: { col: [0.86, 0.86, 0.87], base: 0.52, lum: 0.6, edge: 0.95, amt: [0.9, 0.75, 1], rough: [0.35, 0.05, 0.1], mask: [0.3, 0.6], edgeR: [0.22, 0.55], scr: [3, 0.7] } },
  // 深色枪钢（磷化 / 发蓝）：反射率低（约 0.15），粗糙度压到 0.3 上下 → 暗但看得到环境反射和高光，棱边磨出亮钢
  uzi: { UZI: 'darkSteel', 'UZI Magazine and Bullet': 'darkSteel' },
  mp7: { slot_3: 'darkSteel', slot_2: 'darkSteel', Slot_1: 'darkSteel' }, // Slot_1 基本是聚合物（金属度≈0），只有零星金属件受影响
  sniper: { sniper: 'darkSteel' },
  hk416: { HK416_receiver: 'coated' },
};
const FINISH_PRESETS = {
  coated: { col: [0.55, 0.56, 0.58], base: 0.3, lum: 1, edge: 0.7, amt: [0, 0.55, 0], rough: [0.75, 0.04, 0.22], mask: [0.15, 0.4], edgeR: [0.25, 0.6], scr: [3, 0.8] },
  darkSteel: { col: [0.55, 0.56, 0.58], base: 0.22, lum: 1.5, edge: 0.75, amt: [0.9, 0.7, 0.9], rough: [0.55, 0.05, 0.18], mask: [0.3, 0.6], edgeR: [0.22, 0.55], scr: [3, 0.9] },
};
// 1.8.0 枪面微细节（见 gunDetailTex）：[贴图疏密（UV / 米，按网格量的：COD差距第二轮/密度）, 颗粒高度（微米）, 浮灰 0–1, 反光不匀 0–1]。不想要就删掉那一行
const GUN_DETAIL = {
  HK416_receiver: [0.85, 38, 0.21, 0.28], UZI: [1.6, 34, 0.24, 0.35], 'UZI Magazine and Bullet': [4.32, 40, 0.22, 0.3],
  slot_3: [2.29, 36, 0.22, 0.3], slot_2: [2.26, 36, 0.22, 0.3], Slot_1: [2.35, 48, 0.22, 0.3],
  sniper: [0.94, 45, 0.22, 0.3],
  MainBody: [2.93, 0, 0, 0.25], Slide: [3.03, 0, 0, 0.25], Magazine: [4.48, 0, 0, 0.25],
};
function tagFinish(root, gun) { // 载入时给材质挂上配置；vmMatSetup 编译时据此加着色器补丁
  const F = GUN_FINISH[gun]; if (!F) return;
  root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m && F[m.name] && !m.userData.finish) { const f = F[m.name]; m.userData.finish = { ...(typeof f === 'string' ? FINISH_PRESETS[f] : f), det: GUN_DETAIL[m.name] }; } });
}
async function loadCharacters() {
  const names = Object.values(TP_ANIMS);
  const [xbot, ...anims] = await Promise.all(['xbot', ...names].map((n) => loadGLTF(`assets/models/anim/${n}.glb`)));
  ASSETS.xbot = xbot; ASSETS.tpAnims = anims; ASSETS.chars = {};
  const charFiles = new Map(); // 同一个文件只载入一次（保卫者 / 潜伏者共用 gear.glb）
  const loadChar = (f) => { if (!charFiles.has(f)) charFiles.set(f, loadGLTF(f).then((g) => { g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g; })); return charFiles.get(f); };
  await Promise.all(CHARS.filter((c) => c.file).map(async (c) => {
    try { const g = await loadChar(c.file); ASSETS.chars[c.id] = c.skin ? await charSkin(g, c.skin) : g; }
    catch (e) { console.warn('角色模型加载失败', c.id, e); }
  }));
  for (const c of CHARS) if (!ASSETS.chars[c.id]) throw Error('角色加载失败 '+c.name);
}
async function loadModels() {
  // These assets don't depend on the weapon rig. Fetch them alongside it.
  const extras = Promise.all([
    loadCharacters(),
    loadGLTF('./M200_Black.glb'),
    loadGLTF('assets/models/fp3/mp7/mp7.glb').catch(e => console.warn('MP7 加载失败', e))
  ]);
  extras.catch(failLoad);
  const [fpAK, fpSN, m24, tpRifle, fpSMG, fpPI, fpKN, fpUZI, fpAR, fpMP7, hkOptic] = await Promise.all([
    loadGLTF('assets/models/fp2/ak.gltf'), loadGLTF('assets/models/fp3/sniper3/sniper3.glb'), // 1：狙击（1.7.1 起 bumstrum “sniper animated”，CC-BY；1.5.19 的 BURNER 版挪到 素材候选/备份_精细化/枪械调整_1.7.1/弃用模型）
    loadGLTF('assets/models/m24.glb'),
    loadGLTF('assets/models/tp_rifle.glb'),
    loadGLTF('assets/models/fp3/smg/scene.gltf'),
    loadGLTF('assets/models/fp3/deagle/scene.gltf'), ridge(loadGLTF),
    loadGLTF('assets/models/fp3/uzi/uzi.glb'), // 8：UZI（1Matzh，CC-BY）
    loadGLTF('assets/models/fp3/hk416/scene.glb'), // BURNER / r4m, CC BY 4.0
    loadGLTF('assets/models/fp3/mp7a1/mp7a1.glb'), // 3：冲锋枪 = MP7A1（TheParaziT，CC-BY；1.5.13 起替换旧拼装版）
    loadGLTF('assets/models/fp3/hk416/holo.glb'), // Karnaval, CC BY 4.0
  ]);
  await handsHD(fpSN.scene); // 1.8.0 手臂精修：2K 贴图 + 细分 + 皮肤透光（狙击自己的手臂和其他枪共用这一份）
  ASSETS.fpArms = { scene: SkeletonUtils.clone(fpSN.scene) }; // 1.7.2：第一人称手臂来源（见 FP_ARMS），趁狙击模型还没被改动先复制
  Object.assign(ASSETS, { fpAK, fpSN, m24, tpRifle, fpSMG, fpPI, fpKN, fpAR, fpUZI, fpMP7, hkOptic });
  fpAK.scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.name === 'ak74m' && !m.userData.gold) goldSkin(m); }); // 黄金 AK（用户 11-29 点名）
  try { akMagFix(fpAK.scene); } catch (e) { console.warn('AK 弹匣修正失败', e); }
  for (const [g, k] of [[fpPI, 'deagle'], [fpUZI, 'uzi'], [fpMP7, 'mp7'], [fpSN, 'sniper'], [fpAR, 'hk416']]) tagFinish(g.scene, k); // 1.7.7 枪械表面处理（GUN_FINISH）
  const [, blackModel, mp7] = await extras;
  ASSETS.mp7 = mp7;
  for (const g of [m24, tpRifle]) g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  setupViewmodel();
  const kit={THREE,FP,me,VM_INS,vmLook};
  blackSteel=mount(kit,blackModel.scene);
  blackSteel.details=detail(kit);
  FP.blackSteel=blackSteel;
  noTransmission(scene); noTransmission(vmScene);
  await siteReady;   // 双塔精模（载入失败也会 resolve，退回灰盒子）
  ASSETS.ready = true;
  if (op.model) { scene.remove(op.model.root); op.model = null; ensureOpModel(); op.model.root.visible = op.present; }
  if (ARM.open) { armBuildChars(); armShow(); }
}

// ---------- 第一人称 ----------
// 两套独立的“手臂 + 枪 + 动画”（同一作者、同一套手臂骨骼），切枪就切换显示
const VM_DEFS = [
  { gun: 'ak74m', trigger: ['Bone_R005', 'Bone_R006', 'Bone_R007'], triggerPart: ['Trigger_060', 0.24], drawTime: 0.42, drawSkip: 0.15, bone: 'Rif_059', camOff: new V3(0, -0.216, 0), ads: new V3(-0.0302, 0.027, 0.05), adsPush: 0.2, adsPitch: -0.006, flash: 0.16, // 换成旧 AK 后：机匣盖更高、更长，开镜时枪再往前推 7 厘米（不然机匣盖后端占满下半屏），枪口压 0.3° 让准星柱顶正好平齐缺口 // 开镜：x 按实测校正（原来整把枪偏左 2.8 毫米，准星缺口看着是歪的）
    hip: { p: [0.08, -0.06, -0.15], r: [0.03, 0.2, -0.04], eye: [-0.03, -0.06] }, // 腰射：枪往右下、往前推 15 厘米、枪身往左转一点（还能看到右侧面）；推太远/转太多时左前臂斜着拉到屏幕左下、袖口变很宽，像露出了大臂
    inspectTime: 3.2, inspectKeys: [[0, 0, 0, 0, 0, 0, 0, 0], [0.45, -0.03, 0.03, 0.04, 0.06, 0.22, 0.85, 0], [1.25, -0.035, 0.035, 0.045, 0.1, 0.26, 0.799, 0], [1.76, -0.02, 0.05, 0.02, 0.32, -0.2, -0.451, 0], [2.56, -0.02, 0.05, 0.02, 0.282, -0.24, -0.399, 0], [3.2, 0, 0, 0, 0, 0, 0, 0]], inspectSfx: [[0.08, 'sw_cloth', 1.05, 0.22], [1.34, 'sw_cloth', 0.95, 0.2], [2.62, 'sw_cloth', 1, 0.18]], // 1.5.10 检视（CS 式程序动作）：先往左滚、给你看右侧面 → 枪口上抬翻到另一面 → 收回；关键帧 [秒, 位移 xyz, 转 xyz, 套筒]
    // 1.8.0：AK 也按机瞄两点摆正 + 开镜后坐绕眼睛（同 AR-15 / SCAR）。枪身网格绑在 PBody_058 上（不是 Rif_059），坐标是这根骨骼本地的（米，开镜时按网格顶点量）：
    // 照门 = 缺口上沿（两肩顶）的中心，准星 = 柱顶——真 AK 的瞄准画面：柱顶和缺口上沿平齐、在缺口正中。原来静止开镜时缺口比屏幕中心高 1°、柱顶低 0.4°，准星柱整个藏在照门后面；
    // 开镜连射前后错开 2°（check_adsrec）。eye 0.3185 + adsPush 0.2 = 照门离眼睛还是原来的 52 厘米
    irons: { node: 'PBody_058', rear: [0.0011, 0.102, -0.077], front: [-0.0002, 0.6928, -0.0626], eye: 0.3185 }, adsEye: true,
    anims: { idle: 'AK_Idle', walk: 'AK_Walk', run: 'AK_Run', shoot: 'AK_Shot', reload: 'AK_Reload', reloadFull: 'AK_Reload_full', draw: 'AK_Draw' } },
  // 1：栓动狙击（1.7.1 用户嫌 BURNER 那把“模型烂、动作烂” → 换 bumstrum（DJMaesen）“sniper animated”，Sketchfab CC-BY：AWP 式栓动狙击 + 半指手套手臂，2K 贴图）。
  // 一条 30 帧/秒的整动作，作者给了帧号：开火 0–11、拉栓 12–60、换弹 61–115、收枪 116–127、掏枪 127–142、待机 143–165、枪托砸 166–195。
  // 枪的零件（枪身、瞄准镜、枪栓、弹匣）是普通节点不是骨骼，很多轨道只在少数几帧有关键帧 → 用 full 逐帧重采样再切（subclip 会把没关键帧的轨道整条丢掉）。没有检视动画：用和 AK 一样的程序检视
  { gun: 'sniper', bone: 'sniper', scale: 0.01, camOff: new V3(0, -0.2, 0.45), ads: new V3(0, 0, 0), flash: 0.22, drawTime: 0.5,
    inspectTime: 3.2, inspectKeys: [[0, 0, 0, 0, 0, 0, 0, 0], [0.45, -0.03, 0.03, 0.04, 0.06, 0.22, 0.85, 0], [1.25, -0.035, 0.035, 0.045, 0.1, 0.26, 0.799, 0], [1.76, -0.02, 0.05, 0.02, 0.32, -0.2, -0.451, 0], [2.56, -0.02, 0.05, 0.02, 0.282, -0.24, -0.399, 0], [3.2, 0, 0, 0, 0, 0, 0, 0]],
    hip: { p: [0.21, -0.05, 0.02], r: [0.06, 0.07, -0.06] }, // 腰射：枪管长（枪口在眼前 1.5 米），整把往右挪 21 厘米：枪口落在准星右下约 (5°, -3.6°)，枪管延长线过准星（偏 0.15°，check_feel awp_converge）
    irons: { node: 'scope', rear: [0, -0.071, -22.3], front: [0, -0.071, 10], eye: 0.08 }, // 开镜对瞄准镜中轴：scope 节点本地坐标（厘米；目镜、物镜方向，镜里的分划 / 镜片都在这条轴上）
    slice: { fps: 30, full: true, clips: { idle: [[143, 165]], walk: [[143, 165]], draw: [[127, 142]], shoot: [[0, 60]], reload: [[61, 115]], reloadFull: [[61, 115], [12, 60]] } }, anims: {} },
  null, // 2
  // 冲锋枪（1.5.13 起）：TheParaziT “MP7A1 Animations”（CC-BY），从原始 FBX 导出（工具/模型转换/export_fp_fbx.py，只留 8 段动作）；虚幻 Manny 骨骼，
  // 镜头挂在头骨上：待机时在 Blender (-0.014, -0.121, 1.518) → glTF (-0.014, 1.518, 0.121)。旧的 Cransh + EmKay MP7 拼装版定义存在 素材候选/备份_精细化/冲刺/新枪/旧冲锋枪VM_DEFS3.txt
  { gun: 'Slot_1', drawTime: 0.42, drawSkip: 0.15, bone: 'body', scale: 1, camOff: new V3(0.014, -1.518, -0.121), ads: new V3(0, 0, 0), flash: 0.1, hideBones: ['silencer'], adsEye: true, // adsEye（1.8.0 夜间）：开镜后坐绕眼睛，红点不被带离镜片中心（改前连射前后错开 0.43°）
    irons: { node: 'body', rear: [0, 0.1335, -0.016], front: [0, 0.1335, 0.05], eye: 0.2 }, // 开镜从自带红点镜的镜筒中心看过去（机械瞄具是折叠的）：body 骨骼静止姿势坐标（米，Blender 实测），后 / 前镜片中心——开镜校正在载入时按静止姿势算，所以和下面 lens 的坐标系不同
    lens: { node: 'body', bone: 'scope', c: [-0.0793, 1.563], r: 0.0116, z: [[0.391, 0.401], [0.457, 0.468]], dot: [0, 0.1335, 0.05], deg: 1.5 }, // dot：红点位置，和 irons 同一套（静止姿势）坐标； // 删镜片 + 放红点（游戏里 body 节点坐标实测：镜筒中心、镜片半径 0.0124、后 / 前镜片深度 0.396 / 0.463）
    hip: { p: [0.03, -0.02, 0], r: [0.02, 0.08, -0.03] },
    anims: { idle: 'MP7_idle', walk: 'MP7_walk_fwd_loop', run: 'MP7_run_loop', shoot: 'MP7_shoot', reload: 'MP7_reload', reloadFull: 'MP7_full_reload', draw: 'MP7_show', inspect: 'MP7_inspect' } },
  // 大口径手枪（沙漠之鹰）
  { gun: 'MainBody', drawTime: 0.42, bone: 'Weapon', scale: 1, camOff: new V3(0, -1.594, -0.022), ads: new V3(-0.0177, 0.027, 0.12), adsPush: 0.1, flash: 0.15, // 开镜 x 实测校正（原来偏左 3.3 毫米） drawTime: 0.75,
    hip: { p: [0.03, -0.02, 0], r: [0.02, 0.08, -0.03] }, // 手枪腰射更靠中间
    magHide: { clip: 'reload', bones: ['Magazine_0732', 'Mag_Bullet_0712'], t0: 0.12, fall: 0.3, dir: [0, 0, -1] }, // 换弹：旧弹匣松开后往下掉、消失，只剩左手的新弹匣
    matTune: { mats: ['MainBody', 'Slide', 'Magazine'], color: [0.47, 0.45, 0.43], rough: [0.32, 0.85] }, // 原贴图是亮面不锈钢，把天空反射成一片灰白：底色压暗、粗糙度整体抬高 → 深色拉丝钢
    gunScale: 1.15, gunMats: ['MainBody', 'Slide', 'Magazine', 'Bullet'], gunScaleOwn: ['Magazine_0732', 'Magazine_2_', 'Mag_Bullet'], // 原模型枪身只有 23.5 cm，真枪约 27 cm：以枪身骨骼为中心放大
    anims: { idle: 'Idle', walk: 'Walk', run: 'Run', shoot: 'Fire', reload: 'Reload', reloadFull: 'Reload_Empty', draw: 'Equip', inspect: 'Inspect' } },
  { melee: true, scale: 1, camOff: new V3(0, -1.76, -0.12), ads: new V3(), drawTime: .32, inspectTime: 2.42,
    hip: { p: [0,0,0], r: [0,0,0] },
    anims: { idle:'idle', walk:'walk', run:'run', shoot:'slash', shoot2:'backhand', heavy:'heavy', draw:'draw', inspect:'inspect' } },
  null, // 6：原 9mm 手枪（已删除），载入时复制一份沙鹰占住这个编号
  hkView(), // Slot 7 keeps the ar15 save, audio and network keys.
  // 8：UZI（1Matzh “UZI | First Person Animations (2026 Remake)”，CC-BY）：Sketchfab 转出来的 glb 蒙皮是坏的（枪飞到几百米外），
  // 改用作者原始 .blend 导出（工具/模型转换/export_fp_blend.py）。13 段动作各自独立；镜头在 (0, 1.474, 0.022)
  { gun: 'UZI', drawTime: 0.42, bone: 'UZI_Body', scale: 1, camOff: new V3(0, -1.474, -0.022), ads: new V3(0, 0, 0), flash: 0.1, adsEye: true, // adsEye（1.8.0 夜间）：同 AR-15（改前开镜连射照门准星前后错开 1.29°）
    irons: { node: 'UZI_Body', rear: [0.0079, 0.0509, -0.152], front: [0.0078, 0.049, 0.15], eye: 0.12 }, // 1.7.2：照门圈原来偏左下约 (0.5°, 0.9°)，按网格拟合的圈心挪；准星柱本来就正（两边护耳对称在 ±1.4°） // 骨骼本地坐标（米）：照门孔、准星柱顶（两边护耳中间，按网格实测）
    hip: { p: [0.03, -0.02, 0], r: [0.02, 0.08, -0.03], eye: [-0.06, -0.04] },
    anims: { idle: 'Idle', walk: 'Walk', run: 'Run', shoot: 'Fire', reload: 'Reload', reloadFull: 'Reload_Empty', draw: 'Equip', inspect: 'Inspect' } },
  // 9：Vector（barcodegames “Kriss Vector Animated (Free)”，CC-BY）：单位厘米；四段动作在一条 24 帧/秒的时间线上（换弹 1–80、开火 81–86、收枪 86–99、掏枪 100–112），按帧号切；
  // 没有空仓换弹，两种换弹都用同一段；待机取掏枪最后一帧
  { gun: 'Vector_D', bone: 'main_j_', scale: 0.01, camOff: new V3(0.054, -1.445, 0.237), // 没有镜头骨骼：按 M4 包（同一作者）里枪身骨骼相对镜头的位置推出来
    irons: { node: 'main_j_02', rear: [0, 14.45, 3.0], front: [0, 14.1, 32.5], eye: 0.12 }, // 骨骼本地坐标（厘米）：照门环中心、护圈里准星柱顶（按网格实测）
    ads: new V3(0, 0, 0), flash: 0.06,
    hip: { p: [0.07, -0.03, -0.06], r: [0.03, 0.16, -0.04], eye: [-0.17, -0.02] },
    sub: { fps: 24, clips: { draw: ['Draw', 100 / 24, 112 / 24], shoot: ['Shoot', 81 / 24, 86 / 24], reload: ['Reload', 1 / 24, 80 / 24], reloadFull: ['Reload', 1 / 24, 80 / 24] } },
    still: ['Draw', -1], anims: {} },
  null, // 10 retired
  null, // 11：旧刀槽位
];
const HIP_DEF = { p: [0.05, -0.03, 0], r: [0.03, 0.12, -0.04] }; // 腰射偏移：位置（米，右/上/后）+ 旋转（弧度，俯仰/偏航/侧倾）
const FP = { ready: false, root: new THREE.Group(), vms: [], swayX: 0, swayY: 0, raise: 0, raiseDur: 0.5, inspectT: 0, lookAX: 0, lookAY: 0, lookVX: 0, lookVY: 0, climb: 0, wall: 0, adsDir: -1, lhOff: new THREE.Vector3() };
function setupViewmodel() {
  // 编号 6（已删除的 9mm）：放一份沙鹰的副本占位。不放大枪身、不调材质——和沙鹰共用网格和材质，沙鹰那边已经处理过了
  VM_DEFS[6] = { ...VM_DEFS[4], ads: VM_DEFS[4].ads.clone(), gunScale: 0, matTune: null }; VM_ARM[6] = VM_ARM[4]; TP_GUN_SPEC[6] = TP_GUN_SPEC[4];
  const fp9 = { scene: SkeletonUtils.clone(ASSETS.fpPI.scene), animations: ASSETS.fpPI.animations };
  // 编号 9（1.7.1 删掉的 Vector）：同样放一份 UZI 的副本占位
  VM_DEFS[9] = { ...VM_DEFS[8], ads: VM_DEFS[8].ads.clone() }; VM_ARM[9] = VM_ARM[8]; TP_GUN_SPEC[9] = TP_GUN_SPEC[8];
  const fpV = { scene: SkeletonUtils.clone(ASSETS.fpUZI.scene), animations: ASSETS.fpUZI.animations };
  VM_DEFS[2] = { ...VM_DEFS[0], ads: VM_DEFS[0].ads.clone() }; VM_ARM[2] = VM_ARM[0]; TP_GUN_SPEC[2] = TP_GUN_SPEC[0];
  VM_DEFS[10] = { ...VM_DEFS[0], ads: VM_DEFS[0].ads.clone() }; VM_ARM[10] = VM_ARM[0]; TP_GUN_SPEC[10] = TP_GUN_SPEC[0];
  const retired10 = { scene: SkeletonUtils.clone(ASSETS.fpAK.scene), animations: ASSETS.fpAK.animations };
  const legacyRifle = { scene: SkeletonUtils.clone(ASSETS.fpAK.scene), animations: ASSETS.fpAK.animations };
  VM_DEFS[11] = VM_DEFS[5]; VM_ARM[11] = VM_ARM[5]; TP_GUN_SPEC[11] = TP_GUN_SPEC[5];
  const oldSlot = { scene: SkeletonUtils.clone(ASSETS.fpKN.scene), animations: ASSETS.fpKN.animations };
  FP.vms = [ASSETS.fpAK, ASSETS.fpSN, legacyRifle, ASSETS.fpMP7, ASSETS.fpPI, ASSETS.fpKN, fp9, ASSETS.fpAR, ASSETS.fpUZI, fpV, retired10, oldSlot].map((g, i) => buildVM(g, VM_DEFS[i]));
  // AK 换成写实的旧 AK（木托 + 磨旧钢，SpatialNeglect 的 Soviet Assault Rifle）；1.5.1 起金属部分套黄金皮肤、木头保留（goldSkin，载入时处理）
  vmScene.add(FP.root);
  FP.ready = true;
  setFPChar(settings.char);
  vmLook();
  viewmodel.visible = false;
}
// ---------- 第一人称手臂换成所选角色自己的手臂 ----------
// 做法：把角色模型里手臂部分的三角面单独拿出来，每帧让它的骨骼（上臂、前臂、手、每根手指）跟着枪模型里对应的骨骼走。
// 不同作者的手臂骨骼名字不一样，下面按骨骼体系列出对应关系；静止姿势差多少由“方向 + 手掌横向”两根轴算出来补上。
const FING5 = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
const CRANSH_F = { Thumb: ['020', '021', '022'], Index: ['005', '006', '007'], Middle: ['009', '010', '011'], Ring: ['013', '014', '015'], Pinky: ['017', '018', '019'] };
const VM_RIG_NAME = {
  cransh: (k, S, f, j) => f ? `Bone_${S}${CRANSH_F[f][j - 1]}_` : { Arm: `UpArm_${S}_`, ForeArm: `Forearm_${S}_`, Hand: `Hand_${S}_` }[k],
  awp: (k, S, f, j) => f ? `${S}_${{ Thumb: 'thumb', Index: 'point', Middle: 'middle', Ring: 'ring', Pinky: 'pink' }[f]}${j}_` : { Arm: `${S}_arm_`, ForeArm: `${S}_elbow_`, Hand: `${S}_wrist_` }[k],
  ue5: (k, S, f, j) => { const s = S.toLowerCase(); return f ? `${f.toLowerCase()}_0${j}_${s}_` : { Arm: `upperarm_${s}_`, ForeArm: `lowerarm_${s}_`, Hand: `hand_${s}_` }[k]; }, // 虚幻引擎标准骨骼（AR-15）
  ue5n: (k, S, f, j) => { const s = S.toLowerCase(); return f ? `${f.toLowerCase()}_0${j}_${s}` : { Arm: `upperarm_${s}`, ForeArm: `lowerarm_${s}`, Hand: `hand_${s}` }[k]; }, // 同上，骨骼名后面没有编号（爪刀，自己用 Blender 导出的）
  bcg1: (k, S, f, j) => { const s = S === 'L' ? 'Left' : 'Right'; return f ? `${s}Hand${f}${j}_1_` : { Arm: `${s}Arm1_`, ForeArm: `${s}ForeArm1_`, Hand: `${s}Hand1_` }[k]; }, // barcodegames 的 Vector（骨骼名多一个 1）
  bcg: (k, S, f, j) => { const s = S === 'L' ? 'Left' : 'Right'; return f ? `${s}Hand${f}${j}_` : { Arm: `${s}Arm_`, ForeArm: `${s}ForeArm_`, Hand: `${s}Hand_` }[k]; }, // barcodegames 的 M4 动作包（AR-15，1.5.12）
  rigify: (k, S, f, j) => f ? `DEF-${f === 'Thumb' ? 'thumb' : 'f_' + f.toLowerCase()}0${j}${S}` : { Arm: `DEF-upper_arm${S}`, ForeArm: `DEF-forearm${S}`, Hand: `DEF-hand${S}` }[k], // 自己从原始 .blend 导出的 Rigify（骨骼名没有编号后缀；DEF-upper_armL001 是子骨骼，按名字前缀找时先碰到父骨骼）
  mixamo2: (k, S, f, j) => { const s = S === 'L' ? 'Left' : 'Right'; return f ? `mixamorig2${s}Hand${f}${j}` : { Arm: `mixamorig2${s}Arm`, ForeArm: `mixamorig2${s}ForeArm`, Hand: `mixamorig2${s}Hand` }[k]; }, // 1.5.19 狙击（mixamorig2:，冒号被 three 去掉；形变链是 Arm → ForeArm → Hand，另有 IK 骨骼不用）
  mixamo: (k, S, f, j) => { const s = S === 'L' ? 'Left' : 'Right'; return f ? `mixamorig${s}Hand${f}${j}` : { Arm: `mixamorig${s}Arm`, ForeArm: `mixamorig${s}ForeArm`, Hand: `mixamorig${s}Hand` }[k]; }, // mixamo（冒号被 three 去掉：mixamorig:RightHand → mixamorigRightHand；蝴蝶刀）
  deagle: (k, S, f, j) => f ? `DEF-${f === 'Thumb' ? 'thumb' : 'f_' + f.toLowerCase()}0${j}${S}_` : { Arm: `DEF-upper_arm${S}_`, ForeArm: `DEF-forearm${S}_`, Hand: `DEF-hand${S}_` }[k],
};
// 每把枪：用哪套骨骼体系、原来手臂用的材质（换成角色手臂时藏起来）；own: true = 不换角色手臂，直接用原作自己的手
const VM_ARM = [
  { rig: 'cransh', hide: ['arms'] }, { rig: 'awp', hide: [], own: true }, null,
  { rig: 'ue5n', hide: [] }, { rig: 'deagle', hide: ['Cloths', 'Watch', 'Watch_Emission', 'Body', 'Gloves'], shift: { R: -0.025 }, pushG: { R: [0, -0.0153, -0.0076] }, hs: 0.82, // 1.7.9：push（眼睛坐标 [0, -0.016, 0.006]）换成枪身坐标里的同一段位移（待机时一模一样）：检视、换弹时枪一转，眼睛坐标里的“往下”就变了方向，右手会在握把上滑 2 厘米多
    // 1.7.9 右手大拇指（用户：从枪屁股穿进去了）：shift 把整只右手往外挪了 2.4 厘米（不让手掌陷进握把），本来贴在枪左侧的拇指被一起拖进了握把后面的凸起（beavertail）。
    // 改成真实握法：虎口卡在凸起下面，拇指从握把后面绕到枪身左侧、往前搭在左手拇指上。三节拇指的朝向写在枪身骨骼坐标里（+x 枪的左边、+y 上、+z 枪口），跟着枪动
    // two = 双手握（拇指搭在左手拇指外侧）、one = 左手不在握把上（检视、换弹时拇指贴着枪身左侧）；hand / other = 待机时右手 / 左手手骨在枪身坐标里的位置，
    // 离开超过 3 厘米开始淡出（右手离开握把就不再改拇指，左手离开就从 two 渐变到 one）
    thumb: { R: { two: [[0.94, -0.1, -0.3], [0.78, 0.1, 0.62], [0.35, 0.06, 0.93]], one: [[0.93, -0.1, -0.36], [0.58, 0.06, 0.81], [0.1, 0.02, 1]], hand: [-0.016, -0.083, -0.192], other: [0.017, -0.104, -0.183] } } }, { rig: 'ue5n', hide: [] }, null, // 6：已删除的 9mm，载入时指向沙鹰那份
  { rig: 'mixamo2', hide: [], pushG:{R:[.003,-.014,.001]} }, // HK416 uses the game gloves
  { rig: 'rigify', hide: [] }, // 8：UZI
  { rig: 'bcg1', hide: ['Hand_D', 'Glove_D'] }, // 9：Vector（和沙鹰同一作者的 Rigify；从原始 .blend 只导出了枪和形变骨骼）
  null, // 10
  { rig: 'mixamo', hide: [] }, // 11：蝴蝶刀（原作的 mixamo 手臂网格转换时已去掉）
];
const armGeoCache = new Map();
const UPPER_KEEP = 0.2;
function armGeometry(mesh, armBones, K) { // 只留三个顶点都主要绑在前臂及以下的骨骼上的三角面，并把它们对身体骨骼的权重去掉
  const g0 = mesh.geometry;
  if (armGeoCache.has(g0)) return armGeoCache.get(g0);
  const si = g0.attributes.skinIndex, sw = g0.attributes.skinWeight, bones = mesh.skeleton.bones;
  const armW = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) for (let c = 0; c < 4; c++) if (armBones.has(bones[si.getComponent(i, c)])) armW[i] += sw.getComponent(i, c);
  const idx = g0.index ? g0.index.array : Array.from({ length: g0.attributes.position.count }, (_, i) => i), keep = [];
  // 上臂只留靠手肘的一半（UPPER_KEEP）：按顶点在“肩 → 肘”这段上的位置裁
  const bindW = (b) => new V3().setFromMatrixPosition(mesh.skeleton.boneInverses[bones.indexOf(b)].clone().invert());
  const segs = ['Left', 'Right'].map((S) => { const a = K && K[S + 'Arm'], f = K && K[S + 'ForeArm'], h = K && K[S + 'Hand']; return a && f && h && [a, f, h].every((x) => bones.includes(x)) ? { a: bindW(a), e: bindW(f), w: bindW(h) } : null; }).filter(Boolean);
  const pv = new V3(), tOf = new Float32Array(si.count).fill(1);
  if (segs.length) for (let i = 0; i < si.count; i++) {
    pv.fromBufferAttribute(g0.attributes.position, i).applyMatrix4(mesh.bindMatrix);
    let best = 1e9;
    for (const S of segs) for (const [p0, p1, off] of [[S.a, S.e, 0], [S.e, S.w, 1]]) { // 上臂段 t∈[0,1]，前臂段记成 1 以上
      const d = p1.clone().sub(p0), t = clamp(pv.clone().sub(p0).dot(d) / d.lengthSq(), 0, 1), dist = p0.clone().addScaledVector(d, t).distanceToSquared(pv);
      if (dist < best) { best = dist; tOf[i] = off + t; }
    }
  }
  for (let t = 0; t + 2 < idx.length; t += 3) if (armW[idx[t]] > 0.4 && armW[idx[t + 1]] > 0.4 && armW[idx[t + 2]] > 0.4 && Math.min(tOf[idx[t]], tOf[idx[t + 1]], tOf[idx[t + 2]]) > 1 - UPPER_KEEP) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  let g = null;
  if (keep.length) {
    g = g0.clone(); g.setIndex(keep);
    const w2 = g.attributes.skinWeight; // 身体骨骼在第一人称里不动，留着权重会把顶点往身体那边拽
    for (let i = 0; i < w2.count; i++) {
      if (!(armW[i] > 0)) continue;
      for (let c = 0; c < 4; c++) if (!armBones.has(bones[si.getComponent(i, c)])) w2.setComponent(i, c, 0);
      for (let c = 0; c < 4; c++) w2.setComponent(i, c, w2.getComponent(i, c) / armW[i]);
    }
    w2.needsUpdate = true;
    g.computeBoundingSphere();
  }
  armGeoCache.set(g0, g);
  return g;
}
const _ap = new V3(), _aq = new THREE.Quaternion(), _as = new V3(), _shv = new V3();
function resampleClip(src, name, f0, f1, fps) { // 按帧重新采样每条轨道再切：subclip 会把这段里没有关键帧的骨骼整条丢掉（SCAR 的手臂只在少数几帧有关键帧 → 开火 / 掏枪时手臂回到绑定姿势、飘到枪上面）
  const times = []; for (let f = f0; f <= f1; f++) times.push((f - f0) / fps);
  const tracks = src.tracks.map((tr) => {
    const it = tr.createInterpolant(), vals = [];
    for (let f = f0; f <= f1; f++) vals.push(...it.evaluate(f / fps));
    return new tr.constructor(tr.name, times, vals);
  });
  return new THREE.AnimationClip(name, (f1 - f0) / fps, tracks);
}
function frameQ(dir, sec) { // 主方向 + 参考方向 → 旋转
  const x = dir.clone().normalize();
  let z = new V3().crossVectors(x, sec);
  if (z.lengthSq() < 1e-6 * sec.lengthSq()) z = new V3().crossVectors(x, Math.abs(x.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0));
  z.normalize(); const y = new V3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
function buildCharArms(vm, vi, ch) {
  const spec = VM_ARM[vi], rigName = VM_RIG_NAME[spec.rig];
  const model = SkeletonUtils.clone(charScene(ch));
  model.updateMatrixWorld(true); vm.scene.updateMatrixWorld(true);
  const K = keyBones(model, ch.key);
  const armBones = new Set();
  // 前臂、手，再加靠手肘的半截上臂：只要前臂的话袖子在手肘处断开，开镜 / 腰射时断口（喇叭口）会戳进画面；整条上臂（尤其肩甲）又会挡住半个画面
  for (const S of ['Left', 'Right']) if (K[S + 'Arm']) K[S + 'Arm'].traverse((o) => { if (o.isBone) armBones.add(o); });
  let tris = 0;
  model.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.isSkinnedMesh ? armGeometry(o, armBones, K) : null;
    if (!g) { o.visible = false; return; }
    o.geometry = g; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; tris += g.index.count / 3;
  });
  const vb = (pre) => { let f = null; if (pre) vm.scene.traverse((o) => { if (!f && o.isBone && o.name.startsWith(pre)) f = o; }); return f; };
  const WP = (b) => b && new V3().setFromMatrixPosition(b.matrixWorld);
  const WQ = (b) => { const q = new THREE.Quaternion(); b.matrixWorld.decompose(new V3(), q, new V3()); return q; };
  const items = [];
  for (const S of ['L', 'R']) {
    const side = S === 'L' ? 'Left' : 'Right';
    const C = (k) => K[side + k], V = (k, f, j) => vb(rigName(k, S, f, j));
    const cHand = C('Hand'), vHand = V('Hand'), cFore = C('ForeArm'), vFore = V('ForeArm'), cArm = C('Arm'), vArm = V('Arm');
    if (!cHand || !vHand || !cFore || !vFore || !cArm || !vArm) continue;
    const cI = WP(C('HandIndex1')), cP = WP(C('HandPinky1') || C('HandRing1')), vI = WP(V(0, 'Index', 1)), vP = WP(V(0, 'Pinky', 1) || V(0, 'Ring', 1));
    const cM = WP(C('HandMiddle1')), vM = WP(V(0, 'Middle', 1));
    if (!cI || !cP || !vI || !vP || !cM || !vM) continue;
    const cLat = cI.clone().sub(cP), vLat = vI.clone().sub(vP);
    const s = WP(vHand).distanceTo(WP(vFore)) / WP(cHand).distanceTo(WP(cFore)); // 上臂前臂：缩放到和枪模型的前臂一样长
    const sH = clamp(vM.distanceTo(WP(vHand)) / cM.distanceTo(WP(cHand)), s * 0.6, s * 1.6) * (spec.hs || 1); // 手掌：缩到和枪模型原来的手一样大（原来的手就是照着这把枪的握把做的）；hs = 再整体缩放（1.7.2 沙鹰：原作的手偏大，换成 AWM 手套后挡住半个画面）
    // 上臂、前臂：两边手肘都弯着就用弯曲平面定扭转，否则用手掌横向
    const bend = (a, b, c) => new V3().crossVectors(b.clone().sub(a), c.clone().sub(b));
    const cB = bend(WP(cArm), WP(cFore), WP(cHand)), vB = bend(WP(vArm), WP(vFore), WP(vHand));
    const useBend = cB.length() > 0.2 * WP(cArm).distanceTo(WP(cFore)) * WP(cFore).distanceTo(WP(cHand)) && vB.length() > 0.2 * WP(vArm).distanceTo(WP(vFore)) * WP(vFore).distanceTo(WP(vHand));
    // 手背方向（在原手骨坐标里）：手掌嵌进握把时，整只手（连手指）沿它挪出来，见 VM_ARM 的 shift
    const vNw = new V3().crossVectors(vLat, vM.clone().sub(WP(vHand))).normalize(), dorsal = vNw.transformDirection(vHand.matrixWorld.clone().invert());
    const add = (cb, vbn, cDir, vDir, cSec, vSec, pos, k = s, hand = false) => {
      if (!cb || !vbn || cDir.lengthSq() < 1e-12 || vDir.lengthSq() < 1e-12) return;
      const O = WQ(vbn).invert().multiply(frameQ(vDir, vSec)).multiply(frameQ(cDir, cSec).invert()).multiply(WQ(cb));
      const sc = new V3(); cb.matrixWorld.decompose(new V3(), new THREE.Quaternion(), sc); sc.multiplyScalar(k);
      items.push({ cb, vb: vbn, O, pos, sc, lp: cb.position.clone(), side: S, spec, sh: hand ? { b: vHand, n: dorsal, spec } : null });
    };
    add(cArm, vArm, WP(cFore).sub(WP(cArm)), WP(vFore).sub(WP(vArm)), useBend ? cB : cLat, useBend ? vB : vLat, true);
    add(cFore, vFore, WP(cHand).sub(WP(cFore)), WP(vHand).sub(WP(vFore)), useBend ? cB : cLat, useBend ? vB : vLat, true);
    add(cHand, vHand, cM.clone().sub(WP(cHand)), vM.clone().sub(WP(vHand)), cLat, vLat, true, sH, true);
    for (const f of FING5) for (const j of [1, 2, 3]) {
      const cb = C('Hand' + f + j), vbn = V(0, f, j); if (!cb || !vbn) continue;
      const cn = C('Hand' + f + (j + 1)) || cb.children.find((x) => x.isBone), vn = V(0, f, j + 1) || vbn.children.find((x) => x.isBone);
      const cp = j > 1 ? C('Hand' + f + (j - 1)) : null, vp = j > 1 ? V(0, f, j - 1) : null;
      const cDir = cn ? WP(cn).sub(WP(cb)) : cp ? WP(cb).sub(WP(cp)) : new V3(), vDir = vn ? WP(vn).sub(WP(vbn)) : vp ? WP(vbn).sub(WP(vp)) : new V3();
      const cN = new V3().crossVectors(cLat, cM.clone().sub(WP(cHand))), vN = new V3().crossVectors(vLat, vM.clone().sub(WP(vHand))); // 掌心法线（拇指用）
      // 每节手指都放在原来那只手对应关节的位置上，并按那一节的长度缩放：原来的手怎么握枪，角色的手套就怎么握
      const kF = cDir.lengthSq() > 1e-10 && vDir.lengthSq() > 1e-10 ? clamp(vDir.length() / cDir.length(), sH * 0.5, sH * 1.6) : sH;
      add(cb, vbn, cDir, vDir, f === 'Thumb' ? cN : cLat, f === 'Thumb' ? vN : vLat, true, kF, true);
    }
  }
  for (const it of items) { // 这些骨骼每帧手动给世界矩阵，不让 three.js 按父子关系重算
    const b = it.cb; b.matrixAutoUpdate = false;
    b.updateMatrixWorld = function () { for (const c of this.children) c.updateMatrixWorld(true); };
    b.updateWorldMatrix = function (up, down) { if (down) for (const c of this.children) c.updateWorldMatrix(false, true); };
  }
  // 依据各自的绑定姿态，把握持时的轴向扭转分给前臂。
  const twist = [];
  let sk = null; model.traverse((o) => { if (!sk && o.isSkinnedMesh) sk = o.skeleton; });
  const bindQ = (b) => { const i = sk ? sk.bones.indexOf(b) : -1; if (i < 0) return null; const q = new THREE.Quaternion(); sk.boneInverses[i].clone().invert().decompose(new V3(), q, new V3()); return q; };
  for (const S of ['L', 'R']) {
    const side = S === 'L' ? 'Left' : 'Right', fo = items.find((x) => x.cb === K[side + 'ForeArm']), ha = items.find((x) => x.cb === K[side + 'Hand']);
    const qf0 = fo && bindQ(fo.cb), qh0 = ha && bindQ(ha.cb);
    if (!qf0 || !qh0 || ha.cb.parent !== fo.cb) continue;
    twist.push({ fo, ha, L0i: qf0.invert().multiply(qh0).invert(), ax: ha.cb.position.clone().normalize(), last: 0, k: (spec.roll && spec.roll[S]) != null ? spec.roll[S] : ARM_ROLL.k });
  }
  let grip = null;
  if (spec.grip) { // 握护木的姿势修正（gripFix）
    grip = {};
    for (const S in spec.grip) {
      const side = S === 'L' ? 'Left' : 'Right', it = (k) => items.find((x) => x.cb === K[side + k]), f = [];
      for (const n in spec.grip[S].f) { const c = [1, 2, 3].map((j) => it('Hand' + n + j)); if (c.every(Boolean)) f.push({ it: c, r: spec.grip[S].f[n] }); }
      grip[S] = { spec: spec.grip[S], hand: it('Hand'), all: items.filter((x) => x.side === S && x.sh), f, w: 0 };
    }
  }
  model.visible = items.length > 0;
  vm.holder.add(model);
  return { model, items, tris, twist, vm, grip };
}
const _pgQ = new THREE.Quaternion();
const _twQ = new THREE.Quaternion(), _twH = new THREE.Quaternion(), _twP = new V3(), _twS = new V3();
const _gfM = new THREE.Matrix4(), _gfQ = new THREE.Quaternion(), _gfH = new THREE.Quaternion(), _gfG = new THREE.Quaternion(), _gfO = new V3(), _gfV = new V3(), _gfP = new V3(), _gfS = new V3();
const GRIP_NEAR = [0.015, 0.085]; // 手骨离待机位置 1.5 厘米内完全生效，到 10 厘米淡出到 0（手伸过去的路上手指就慢慢张开，落上护木时不会猛地一跳）
function gripFix(a) { // 只动角色手臂这一层（原动作的骨骼不碰），在前臂扭转分摊之前做
  const G = a.grip, gb = a.vm && a.vm.gunBone; if (!G || !gb) return;
  const chain = (list, o, rv, q, w, t) => { // 绕 o 转 rv·w（先按 q 换到世界方向），再平移 t
    const L = Math.hypot(rv[0], rv[1], rv[2]), an = L * w;
    _gfQ.setFromAxisAngle(L > 1e-6 ? _gfV.set(rv[0] / L, rv[1] / L, rv[2] / L).applyQuaternion(q) : _gfV.set(1, 0, 0), an);
    _gfV.copy(o).negate().applyQuaternion(_gfQ).add(o); if (t) _gfV.add(t);
    _gfM.makeRotationFromQuaternion(_gfQ).setPosition(_gfV); for (const it of list) it.cb.matrixWorld.premultiply(_gfM);
  };
  gb.matrixWorld.decompose(_gfP, _gfG, _gfS);
  for (const S in G) {
    const g = G[S]; if (!g.hand) continue;
    g.hand.cb.matrixWorld.decompose(_gfO, _gfH, _gfS);
    const d = _gfV.copy(_gfO).sub(_gfP).applyQuaternion(_gfQ.copy(_gfG).invert()).distanceTo(_gfS.fromArray(g.spec.at)), u = clamp((d - GRIP_NEAR[0]) / GRIP_NEAR[1], 0, 1), w = 1 - u * u * (3 - 2 * u);
    g.w = w; if (w <= 0) continue;
    for (const f of g.f) for (let j = 0; j < 3; j++) chain(f.it.slice(j), _gfO.setFromMatrixPosition(f.it[j].cb.matrixWorld), f.r[j], _gfH, w);
    chain(g.all, _gfO.setFromMatrixPosition(g.hand.cb.matrixWorld), g.spec.r, _gfG, w, _gfS.fromArray(g.spec.t).multiplyScalar(w).applyQuaternion(_gfG));
  }
}
const ARM_ROLL = { k: 0.7, a0: 40, a1: 100 }; // 手腕扭转 |θ| 从 a0° 到 a1° 逐渐让前臂分走 k·θ（右手一般 50° 左右，几乎不动）
function syncCharArms(a) {
  for (const it of a.items) {
    it.vb.matrixWorld.decompose(_ap, _aq, _as);
    _aq.multiply(it.O);
    if (!it.pos) _ap.copy(it.lp).applyMatrix4(it.cb.parent.matrixWorld); // 手指：位置按角色自己的手长，只跟枪模型的旋转
    const shk = it.sh && it.sh.spec.shift && it.sh.spec.shift[it.side];
    if (shk) _ap.addScaledVector(_shv.copy(it.sh.n).transformDirection(it.sh.b.matrixWorld), shk);
    const pu = it.spec && it.spec.push && it.spec.push[it.side]; // 整条胳膊（连手指）在眼睛坐标里平移 [右, 上, 后] 米：vmCam 在原点不转，世界坐标就是眼睛坐标
    if (pu) { _ap.x += pu[0]; _ap.y += pu[1]; _ap.z += pu[2]; }
    const pg = it.spec && it.spec.pushG && it.spec.pushG[it.side]; // 同上，但写在枪身骨骼坐标里（+x 枪的左边、+y 上、+z 枪口），跟着枪转
    if (it.side === 'L') _ap.add(FP.lhOff);
    if (pg && a.vm && a.vm.gunBone) _ap.add(_shv.set(pg[0], pg[1], pg[2]).applyQuaternion(a.vm.gunBone.getWorldQuaternion(_pgQ)));
    it.cb.matrixWorld.compose(_ap, _aq, it.sc);
  }
  if (a.grip) gripFix(a);
  if (a.twist) for (const T of a.twist) {
    T.fo.cb.matrixWorld.decompose(_twP, _twQ, _twS); T.ha.cb.matrixWorld.decompose(_ap, _twH, _as);
    const D = _twH.premultiply(_aq.copy(_twQ).invert()).multiply(T.L0i); // 手相对前臂（前臂坐标里），再除掉绑定时的相对姿势
    let th = 2 * Math.atan2(D.x * T.ax.x + D.y * T.ax.y + D.z * T.ax.z, D.w);
    while (th - T.last > Math.PI) th -= 2 * Math.PI; // 接近 180° 时取和上一帧连续的那一支，不跳
    while (th - T.last < -Math.PI) th += 2 * Math.PI;
    T.last = th; T.th = th;
    const deg = Math.abs(th) * 180 / Math.PI, u = clamp((deg - ARM_ROLL.a0) / (ARM_ROLL.a1 - ARM_ROLL.a0), 0, 1);
    const sh = T.k * u * u * (3 - 2 * u) * th;
    T.res = th - sh; // 留给手腕的扭转（check_feel arm_twist 用）
    if (sh === 0) continue;
    _twQ.multiply(_aq.setFromAxisAngle(T.ax, sh));
    T.fo.cb.matrixWorld.compose(_twP, _twQ, _twS);
  }
}
function setFPChar(id) {
  if (!FP.ready) return;
  const ch = ASSETS.fpArms ? FP_ARMS : charById(id), on = !!(ch.file && charScene(ch));
  FP.charNow = id;
  FP.vms.forEach((vm, vi) => {
    vm.charArms = vm.charArms || {};
    for (const a of Object.values(vm.charArms)) a.model.visible = false;
    let a = null;
    if (on && !(VM_ARM[vi] && VM_ARM[vi].own)) { try { a = vm.charArms[ch.id] || (vm.charArms[ch.id] = buildCharArms(vm, vi, ch)); } catch (e) { console.warn('角色手臂失败', ch.id, vi, e); } }
    const use = !!(a && a.items.length);
    if (a) a.model.visible = use;
    vm.armsNow = use ? a : null;
    vm.scene.traverse((o) => { if (o.isMesh && o.material && VM_ARM[vi].hide.includes(o.material.name)) o.visible = !use; });
  });
  vmLook();
}
function fpArmsSync() {
  const vm = FP.vms[FP.shownNow != null ? FP.shownNow : me.weapon];
  if (!vm || (!vm.armsNow && !vm.swapMags && !vm.swapSlide)) return;
  umwVisible(FP.root); // 只算当前这把枪（另外 6 把藏着的不算）
  if (vm.armsNow) { const sp = VM_ARM[FP.vms.indexOf(vm)]; if (sp && sp.thumb && vm.gunBone) fixThumbs(vm, sp); syncCharArms(vm.armsNow); }
  if (vm.swapMags) syncSwapMags(vm);
  if (vm.swapSlide) syncSwapSlide(vm);
}
// 1.7.9：原枪动作里的拇指骨骼（DEF-thumb01..03）每帧掰到 VM_ARM.thumb 给的方向（枪身骨骼坐标），角色手套的拇指照着原骨骼摆，于是一起改过来。
// 每节按“当前朝向 → 目标朝向”的最小转动，不加不减扭转；动作文件每帧都会重写这三根骨骼，所以不会越转越多
const _ftA = new V3(), _ftB = new V3(), _ftD = new V3(), _ftQ = new THREE.Quaternion(), _ftW = new THREE.Quaternion(), _ftP = new THREE.Quaternion(), _ftG = new THREE.Quaternion(), _ftM = new THREE.Matrix4(), _ftI = new THREE.Quaternion();
function fixThumbs(vm, spec) {
  if (!vm.thumbFix) {
    const find = (n) => { let b = null; vm.scene.traverse((o) => { if (!b && o.isBone && o.name.startsWith(n)) b = o; }); return b; }, rn = VM_RIG_NAME[spec.rig];
    vm.thumbFix = {};
    for (const S in spec.thumb) {
      const bs = [1, 2, 3].map((j) => find(rn(0, S, 'Thumb', j))), end = bs[2] && bs[2].children.find((c) => c.isBone);
      if (bs.every(Boolean) && end) vm.thumbFix[S] = { B: [...bs, end], hand: find(rn('Hand', S)), other: find(rn('Hand', S === 'R' ? 'L' : 'R')) };
    }
  }
  vm.gunBone.getWorldQuaternion(_ftG); _ftM.copy(vm.gunBone.matrixWorld).invert();
  const near = (b, ref) => { if (!b) return 1; const d = _ftA.setFromMatrixPosition(b.matrixWorld).applyMatrix4(_ftM).distanceTo(_ftD.set(ref[0], ref[1], ref[2])), u = clamp((d - 0.03) / 0.04, 0, 1); return 1 - u * u * (3 - 2 * u); };
  for (const S in vm.thumbFix) {
    const F = vm.thumbFix[S], B = F.B, T = spec.thumb[S], wH = near(F.hand, T.hand), wO = near(F.other, T.other);
    F.w = [wH, wO]; // 自动检查看
    if (wH <= 0) continue;
    for (let j = 0; j < 3; j++) {
      _ftA.setFromMatrixPosition(B[j].matrixWorld); _ftB.setFromMatrixPosition(B[j + 1].matrixWorld).sub(_ftA);
      if (_ftB.lengthSq() < 1e-12) continue;
      const a = T.one[j], b = T.two[j];
      _ftD.set(a[0] + (b[0] - a[0]) * wO, a[1] + (b[1] - a[1]) * wO, a[2] + (b[2] - a[2]) * wO).normalize().applyQuaternion(_ftG);
      _ftQ.setFromUnitVectors(_ftB.normalize(), _ftD); if (wH < 1) _ftQ.slerp(_ftI, 1 - wH);
      B[j].getWorldQuaternion(_ftW).premultiply(_ftQ);
      B[j].parent.getWorldQuaternion(_ftP);
      B[j].quaternion.copy(_ftP.invert().multiply(_ftW));
      B[j].updateMatrixWorld(true);
    }
  }
}
// ---------- 换枪身：把另一把枪的模型挂到原枪身骨骼上，动作、手臂不变 ----------
// 对齐：原枪（只看枪身骨骼带的顶点）用主成分找出枪管方向和“上”方向，新枪用自己的照门→准星、弹匣→照门；扳机对扳机。
function pcaAxes(pts) {
  const c = new V3(); for (const p of pts) c.add(p); c.multiplyScalar(1 / pts.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i] * d[j]; }
  const mul = (v) => new V3(C[0] * v.x + C[1] * v.y + C[2] * v.z, C[3] * v.x + C[4] * v.y + C[5] * v.z, C[6] * v.x + C[7] * v.y + C[8] * v.z);
  const power = (v, not) => { for (let k = 0; k < 80; k++) { v = mul(v); if (not) v.addScaledVector(not, -v.dot(not)); v.normalize(); } return v; };
  const a = power(new V3(0.3, 0.2, 1).normalize()), b = power(new V3(0.1, 1, 0.2).normalize(), a);
  return { c, a, b };
}
function swapGun(vm, sw) {
  const S = vm.scene, src = ASSETS[sw.asset];
  const body = findBone(S, sw.body), trig = findBone(S, sw.trigger);
  if (!body || !trig) return null;
  S.updateMatrixWorld(true);
  const keepB = new Set([sw.body, vm.def.bone, sw.trigger, ...(sw.pcaWith || [])]); // pcaWith：再把套筒这类细长零件算进来（沙鹰握把高，只看枪身的话主方向是斜的）
  const olds = [], pts = [], magPts = new Map((sw.mags || []).map((n) => [n, []])), v = new V3();
  S.traverse((o) => {
    if (o.isSkinnedMesh && o.material && sw.hide.includes(o.material.name)) olds.push(o);
    if (o.isSkinnedMesh && o.material && sw.hideStatic && sw.hideStatic.includes(o.material.name)) { // 同材质里钉在枪身上的那块（Benelli 侧面的备弹）藏掉，跟着装弹骨骼动的那块留着
      const b0 = o.skeleton.bones[o.geometry.attributes.skinIndex.getX(0)];
      if (b0 && b0.name.startsWith(sw.body)) { o.visible = false; o.userData.vmHidden = true; }
    }
  });
  for (const o of olds) {
    o.skeleton.update();
    const P = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, swt = o.geometry.attributes.skinWeight;
    for (let i = 0; i < P.count; i += 3) {
      let bb = -1, bw = 0; for (let k = 0; k < 4; k++) { const w = swt.getComponent(i, k); if (w > bw) { bw = w; bb = si.getComponent(i, k); } }
      const bn = o.skeleton.bones[bb] && o.skeleton.bones[bb].name;
      o.getVertexPosition(i, v); const wp = o.localToWorld(v.clone());
      if ([...keepB].some((n) => bn && bn.startsWith(n))) pts.push(wp);
      for (const [mn, arr] of magPts) if (bn && bn.startsWith(mn)) arr.push(wp);
    }
    o.visible = false; o.userData.vmHidden = true;
  }
  if (pts.length < 50) return null;
  const { a, b } = pcaAxes(pts);
  if (a.z > 0) a.negate();                 // 枪管朝前（镜头看的是 -Z）
  if (b.y < 0) b.negate();                 // 枪的“上”朝上
  const oT = new V3().setFromMatrixPosition(trig.matrixWorld);
  // 新枪
  const gun = SkeletonUtils.clone(src.scene); gun.updateMatrixWorld(true);
  const nb = (n) => { let f = null; gun.traverse((o) => { if (!f && o.name === n) f = o; }); return f && new V3().setFromMatrixPosition(f.matrixWorld); };
  let nT, fN, uN;
  if (sw.frame) { nT = new V3(...sw.frame.trig); fN = new V3(...sw.frame.fwd).normalize(); uN = new V3(...sw.frame.up).normalize(); }
  else {
    nT = nb('b_Trigger'); const nF = nb('b_Sight_Front'), nR = nb('b_Sight_Rear'), nM = nb('b_Magazine');
    fN = nF.clone().sub(nR).normalize(); uN = nR.clone().sub(nM); uN.addScaledVector(fN, -uN.dot(fN)).normalize();
  }
  if (sw.stockIn) { // 伸缩枪托收起来（伸出时两根托杆会戳进开镜画面）
    let st = null; gun.traverse((o) => { if (!st && o.name === 'b_Stock') st = o; });
    if (st) { const dl = fN.clone().transformDirection(st.parent.matrixWorld.clone().invert()); st.position.addScaledVector(dl, sw.stockIn / st.parent.getWorldScale(new V3()).x); st.updateMatrixWorld(true); }
  }
  const basis = (f, u) => { const r = new V3().crossVectors(f, u).normalize(); return new THREE.Matrix4().makeBasis(r, u, f); };
  const R = basis(a, b).multiply(basis(fN, uN).invert());
  const o3 = sw.off || [0, 0, 0], r3 = new V3().crossVectors(a, b).normalize(), off = a.clone().multiplyScalar(o3[0]).addScaledVector(b, o3[1]).addScaledVector(r3, o3[2]);
  const W = new THREE.Matrix4().makeTranslation(oT.x + off.x, oT.y + off.y, oT.z + off.z).multiply(R).multiply(new THREE.Matrix4().makeTranslation(-nT.x, -nT.y, -nT.z)).multiply(new THREE.Matrix4().makeScale(sw.k, sw.k, sw.k));
  let magSrc = null, gunBody = null;
  gun.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
    if (o.name === sw.magMesh) magSrc = o;
    else if (sw.bodyMesh ? o.name === sw.bodyMesh : o.isSkinnedMesh && (!gunBody || o.geometry.attributes.position.count > gunBody.geometry.attributes.position.count)) gunBody = o;
  });
  const magW0 = magSrc ? W.clone().multiply(magSrc.matrixWorld) : null; // 弹匣在握把里时的世界矩阵（载入时的姿势）
  if (magSrc) magSrc.parent.remove(magSrc);
  gun.matrixAutoUpdate = false;
  gun.matrix.copy(body.matrixWorld.clone().invert().multiply(W));
  body.add(gun);
  // 弹匣：在枪里时插在握把里；换弹被手拿出来时，挪到原来那个弹匣的位置（这样一直在手上）
  vm.swapMags = [];
  if (magSrc) {
    magSrc.geometry.computeBoundingBox();
    const cNew = magSrc.geometry.boundingBox.getCenter(new V3()).applyMatrix4(magW0);
    const lGrip = body.matrixWorld.clone().invert().multiply(magW0);
    for (const mn of sw.mags || []) {
      const mb = findBone(S, mn); const arr = magPts.get(mn); if (!mb || !arr || !arr.length) continue;
      const cOld = new V3(); for (const p of arr) cOld.add(p); cOld.multiplyScalar(1 / arr.length);
      const lHand = mb.matrixWorld.clone().invert().multiply(new THREE.Matrix4().makeTranslation(cOld.x - cNew.x, cOld.y - cNew.y, cOld.z - cNew.z)).multiply(magW0);
      const restRel = new V3().setFromMatrixPosition(body.matrixWorld.clone().invert().multiply(mb.matrixWorld));
      const restS = mb.getWorldScale(new V3()).x;
      const m = new THREE.Mesh(magSrc.geometry, magSrc.material); m.matrixAutoUpdate = false; m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
      m.matrix.copy(S.matrixWorld.clone().invert().multiply(magW0)); // 先放在握把里（第三人称复制枪模型时就是这个位置）
      S.add(m);
      vm.swapMags.push({ m, mb, body, lGrip, lHand, restRel, restS });
    }
  }
  if ((sw.adsCutBones || sw.adsCutBehind != null) && gunBody && gunBody.geometry.index) { // 开镜时不画眼睛正下方的零件（收起的枪托底板 / 机匣后面那截枪托）
    const o = gunBody, full = o.geometry.index, idx = full.array, keep = [], n = o.geometry.attributes.position.count, cut = new Uint8Array(n);
    if (sw.adsCutBones) {
      const cb = new Set(o.skeleton.bones.map((b, i) => (sw.adsCutBones.includes(b.name) ? i : -1)).filter((i) => i >= 0));
      const si = o.geometry.attributes.skinIndex, swt = o.geometry.attributes.skinWeight;
      for (let i = 0; i < n; i++) { let bb = -1, bw = 0; for (let k = 0; k < 4; k++) { const w = swt.getComponent(i, k); if (w > bw) { bw = w; bb = si.getComponent(i, k); } } if (cb.has(bb)) cut[i] = 1; }
    }
    if (sw.adsCutBehind != null) { // 枪自己的坐标里，沿枪管方向在这个位置之后的
      const P = o.geometry.attributes.position, q = new V3(), toGun = gun.matrixWorld.clone().invert().multiply(o.matrixWorld);
      for (let i = 0; i < n; i++) if (q.fromBufferAttribute(P, i).applyMatrix4(toGun).dot(fN) < sw.adsCutBehind) cut[i] = 1;
    }
    for (let t = 0; t < idx.length; t += 3) if (!cut[idx[t]] && !cut[idx[t + 1]] && !cut[idx[t + 2]]) keep.push(idx[t], idx[t + 1], idx[t + 2]);
    vm.adsCut = [{ o, full, cut: new THREE.BufferAttribute(n > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1) }];
  }
  if (sw.slide) { // 套筒：跟着原枪套筒骨骼相对枪身的位移一起动（开火往复、空仓挂机）
    let sn = null; gun.traverse((o) => { if (!sn && o.name === sw.slide.node) sn = o; });
    const sb = findBone(S, sw.slide.bone);
    if (sn && sb) {
      gun.updateMatrixWorld(true);
      const toGun = new THREE.Matrix3().setFromMatrix4(sn.parent.matrixWorld.clone().invert().multiply(body.matrixWorld));
      vm.swapSlide = { n: sn, b: sb, body, p0: sn.position.clone(), r0: new V3().setFromMatrixPosition(body.matrixWorld.clone().invert().multiply(sb.matrixWorld)), toGun };
    }
  }
  vm.swapGun = gun;
  if (sw.irons) vm.irons = { rear: new V3(...sw.irons.rear), front: new V3(...sw.irons.front), eye: sw.irons.eye };
  return gunBody;
}
const _sm1 = new THREE.Matrix4(), _sm2 = new THREE.Matrix4(), _sp1 = new V3(), _sp2 = new V3(), _sq1 = new THREE.Quaternion(), _sq2 = new THREE.Quaternion(), _ss1 = new V3(), _ss2 = new V3(), _sv = new V3();
function syncSwapSlide(vm) {
  const s = vm.swapSlide;
  _sm1.copy(s.body.matrixWorld).invert().multiply(s.b.matrixWorld);
  s.n.position.copy(s.p0).add(_sv.setFromMatrixPosition(_sm1).sub(s.r0).applyMatrix3(s.toGun));
  s.n.updateMatrixWorld(true);
}
function syncSwapMags(vm) {
  for (const it of vm.swapMags) {
    const sB = it.mb.getWorldScale(_sv).x / it.restS;
    it.m.visible = sB > 0.05;
    if (!it.m.visible) continue;
    _sv.setFromMatrixPosition(it.mb.matrixWorld);
    const rest = _sp1.copy(it.restRel).applyMatrix4(it.body.matrixWorld);
    const w = smooth01((_sv.distanceTo(rest) - 0.004) / 0.05); // 离开弹匣井 0.4~5.4 厘米之间：从“插在握把里”渐变到“在手上”
    _sm1.multiplyMatrices(it.body.matrixWorld, it.lGrip).decompose(_sp1, _sq1, _ss1);
    _sm2.multiplyMatrices(it.mb.matrixWorld, it.lHand).decompose(_sp2, _sq2, _ss2);
    _sp1.lerp(_sp2, w); _sq1.slerp(_sq2, w); _ss1.lerp(_ss2, w).multiplyScalar(w < 1 ? Math.min(1, sB) : 1);
    _sm1.compose(_sp1, _sq1, _ss1);
    it.m.matrix.multiplyMatrices(_sm2.copy(it.m.parent.matrixWorld).invert(), _sm1);
    it.m.matrixWorld.multiplyMatrices(it.m.parent.matrixWorld, it.m.matrix);
  }
}
const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
// 材质微调：底色乘一个颜色；粗糙度贴图（glTF 的 G 通道）重映射到 [lo, hi]
function tuneMats(root, t) {
  const done = new Map();
  root.traverse((o) => {
    const m = o.material; if (!o.isMesh || !m || !t.mats.includes(m.name) || done.has(m)) return; done.set(m, 1);
    if (t.color) m.color.setRGB(...t.color);
    const src = m.roughnessMap;
    if (t.rough && src && src.image) {
      const img = src.image, c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const id = x.getImageData(0, 0, c.width, c.height), a = id.data, [lo, hi] = t.rough;
      for (let i = 1; i < a.length; i += 4) a[i] = Math.round((lo + (hi - lo) * a[i] / 255) * 255);
      x.putImageData(id, 0, 0);
      const nt = new THREE.CanvasTexture(c);
      for (const k of ['flipY', 'wrapS', 'wrapT', 'colorSpace', 'channel', 'anisotropy']) nt[k] = src[k];
      nt.needsUpdate = true;
      if (m.metalnessMap === src) m.metalnessMap = nt;
      m.roughnessMap = nt;
    }
    m.needsUpdate = true;
  });
}
const ADS_GEO0 = new WeakMap(), _mhDir = new V3();
function buildVM(g, def) {
  // hideBones：和枪是同一块网格的零件不要（MP7A1 的消音器——和 M4 一样不带消音器，枪声也是不消音的）：去掉这些骨骼的动画轨道、骨骼缩没（第三人称克隆时一起带过去）
  if (def.hideBones) {
    for (const c of g.animations) c.tracks = c.tracks.filter((t) => !def.hideBones.includes(t.name.split('.')[0]));
    g.scene.traverse((o) => { if (o.isBone && def.hideBones.includes(o.name)) o.scale.setScalar(1e-4); });
  }
  const holder = new THREE.Group();
  holder.rotation.y = Math.PI;        // 模型朝 +Z，转成朝 -Z
  g.scene.updateMatrixWorld(true);
  // ibmRecalc：有的动作包（1Matzh 的 UZI，FBX → Sketchfab）逆绑定矩阵里多了约 7.1 倍的 FBX 单位缩放 → 枪和原作手臂飞到几百米外、放大几百倍。
  // 按文件里骨骼的静止姿势重算逆绑定矩阵（网格按它静止时摆的位置绑上去）
  if (def.ibmRecalc) g.scene.traverse((o) => { if (o.isSkinnedMesh) { o.bindMatrix.copy(o.matrixWorld); o.bindMatrixInverse.copy(o.matrixWorld).invert(); o.skeleton.calculateInverses(); } });
  const rs = def.scale ? 1 / def.scale : (findBone(g.scene, def.root || 'Root_01').getWorldScale(new V3()).x || 1);
  g.scene.scale.setScalar(1 / rs);     // 各个文件导出时缩放不同，统一成真实尺寸
  g.scene.position.copy(def.camOff);  // 让模型的“眼睛”落在镜头位置
  if (def.rigScale) { // 整套手臂 + 枪一起放大：以瞄具（开镜时在视线上的那一点）为中心，开镜对准不跑
    const q = def.rigPivot; g.scene.scale.multiplyScalar(def.rigScale); g.scene.position.sub(q).multiplyScalar(def.rigScale).add(q);
  }
  holder.add(g.scene);
  FP.root.add(holder);
  let gunMesh = null;
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    if (o.material) o.material.envMapIntensity = 0.8;
    if (o.material && o.material.name === def.gun && (!gunMesh || o.geometry.attributes.position.count > gunMesh.geometry.attributes.position.count)) gunMesh = o;
  });
  const vm = { holder, scene: g.scene, def, mixer: new THREE.AnimationMixer(g.scene), actions: {}, overlay: null };
  if (def.matTune) tuneMats(g.scene, def.matTune);
  if (def.matFix) g.scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (def.matFix[m.name]) Object.assign(m, def.matFix[m.name]); });
  if (def.irons) { const n = g.scene.getObjectByName(def.irons.node); if (n) { vm.swapGun = n; vm.irons = { rear: new V3(...def.irons.rear), front: new V3(...def.irons.front), eye: def.irons.eye }; } } // 自带机瞄的枪（不换枪身）：开镜按后照门 / 准星两点摆正
  for (const [k, n] of Object.entries(def.anims)) {
    const c = g.animations.find((a) => a.name.endsWith('|' + n) || a.name === n);
    if (c) vm.actions[k] = vm.mixer.clipAction(c);
  }
  if (def.sub) { // 从某段动画里按时间切出一段（可去掉某个骨骼的轨道，比如不让枪栓跟着动）
    for (const [k, [n, t0, t1, drop]] of Object.entries(def.sub.clips)) {
      const src = g.animations.find((a) => a.name.endsWith('|' + n) || a.name === n); if (!src) continue;
      const f0 = Math.round(t0 * def.sub.fps), f1 = Math.round(t1 * def.sub.fps);
      const c = def.sub.full ? resampleClip(src, k, f0, f1, def.sub.fps) : THREE.AnimationUtils.subclip(src, k, f0, f1, def.sub.fps);
      if (drop) c.tracks = c.tracks.filter((t) => !t.name.startsWith(drop));
      vm.actions[k] = vm.mixer.clipAction(c);
    }
  }
  if (def.cat) for (const [k, list] of Object.entries(def.cat)) { // 几段动画首尾接成一段（爪刀重击：蓄力 + 捅出）
    const cs = list.map((n) => g.animations.find((a) => a.name === n)).filter(Boolean);
    if (cs.length === list.length) vm.actions[k] = vm.mixer.clipAction(concatClips(k, cs));
  }
  if (def.slice) {
    const src = g.animations[0];
    for (const [k, segs] of Object.entries(def.slice.clips))
      vm.actions[k] = vm.mixer.clipAction(concatClips(k, segs.map(([a, b]) => {
        if (def.slice.full) return resampleClip(src, k, a, b, def.slice.fps); // full：每条轨道逐帧采样（节点动画关键帧稀疏的包）
        const c = THREE.AnimationUtils.subclip(src, k, a, b, def.slice.fps), tr = def.slice.trim && def.slice.trim[k];
        return tr ? resampleClip(c, k, tr, b - a, def.slice.fps) : c;   // trim：去掉开头几帧（轨道集合和 subclip 一样，姿势不变）
      })));
  }
  if (def.still) { // 没有待机动画：从某段动画里取一帧当静止姿势（呼吸、走路晃动用程序动作）
    const src = g.animations.find((a) => a.name.endsWith('|' + def.still[0]) || a.name === def.still[0]);
    if (src) {
      const t = def.still[1] < 0 ? src.duration - 1 / 30 : def.still[1];
      for (const k of ['idle', 'walk']) { // 只留一帧：取两帧的话，走路时（动画加速循环）会在两个姿势之间来回跳，手一直抖
        // 1.5.12：每条轨道都在 t 处采样（原来用 subclip 截一帧，那一帧没有关键帧的骨骼整条轨道被丢掉——掏枪中途开镜当场校准时，这些骨骼还停在掏枪姿势，开镜歪 50°）
        const tracks = src.tracks.map((tr) => new tr.constructor(tr.name, [0], tr.createInterpolant().evaluate(t).slice()));
        vm.actions[k] = vm.mixer.clipAction(new THREE.AnimationClip(k, 1 / 30, tracks));
      }
    }
  }
  if (def.hideMats || def.hideNodes) g.scene.traverse((o) => {
    if (o.isMesh && ((def.hideMats && o.material && def.hideMats.includes(o.material.name)) || (def.hideNodes && def.hideNodes.some((n) => { for (let q = o; q; q = q.parent) if (q.name.startsWith(n)) return true; return false; })))) { o.visible = false; o.userData.vmHidden = true; }
  });
  if (def.dropBones) g.scene.traverse((o) => { // 整块拿掉的零件（和枪是同一块网格）：主要跟着这些骨骼动的三角面直接删掉，第一人称、第三人称、仓库都看不到
    if (!o.isSkinnedMesh || !o.geometry.index) return;
    const drop = new Set(o.skeleton.bones.map((b, i) => (def.dropBones.some((n) => b.name.startsWith(n)) ? i : -1)).filter((i) => i >= 0));
    if (!drop.size) return;
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, gone = new Uint8Array(si.count);
    for (let i = 0; i < si.count; i++) { let bb = -1, bw = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bb = si.getComponent(i, k); } } gone[i] = drop.has(bb) ? 1 : 0; }
    const idx = o.geometry.index.array, keep = [];
    if (def.dropNear) { // 零件的底座之类（蒙在枪身骨骼上）：整块落在被删零件范围里（稍放大）的小块也删掉
      const pa = o.geometry.attributes.position, mn = new V3(1e9, 1e9, 1e9), mx = new V3(-1e9, -1e9, -1e9), q = new V3();
      for (let i = 0; i < si.count; i++) if (gone[i]) { q.fromBufferAttribute(pa, i); mn.min(q); mx.max(q); }
      const pad = mx.clone().sub(mn).multiplyScalar(def.dropNear.pad); mn.sub(pad); mx.add(pad);
      const nearB = new Set(o.skeleton.bones.map((b, i) => (def.dropNear.bones.some((n) => b.name.startsWith(n)) ? i : -1)).filter((i) => i >= 0));
      const dom = (i) => { let bb = -1, bw = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bb = si.getComponent(i, k); } } return bb; };
      const key = (i) => `${Math.round(pa.getX(i) * 1e4)},${Math.round(pa.getY(i) * 1e4)},${Math.round(pa.getZ(i) * 1e4)}`;
      const par = new Map(), find = (x) => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
      const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par.set(a, b); };
      for (let t = 0; t < idx.length; t += 3) { if (!nearB.has(dom(idx[t]))) continue; const ks = [key(idx[t]), key(idx[t + 1]), key(idx[t + 2])]; for (const k of ks) if (!par.has(k)) par.set(k, k); uni(ks[0], ks[1]); uni(ks[1], ks[2]); }
      const outside = new Set(); // 有任何一个顶点在范围外的连通块
      for (let t = 0; t < idx.length; t++) { const i = idx[t]; if (!nearB.has(dom(i))) continue; q.fromBufferAttribute(pa, i); if (q.x < mn.x || q.y < mn.y || q.z < mn.z || q.x > mx.x || q.y > mx.y || q.z > mx.z) outside.add(find(key(i))); }
      for (let i = 0; i < si.count; i++) if (!gone[i] && par.has(key(i)) && nearB.has(dom(i)) && !outside.has(find(key(i)))) gone[i] = 1;
    }
    for (let t = 0; t < idx.length; t += 3) if (!gone[idx[t]] && !gone[idx[t + 1]] && !gone[idx[t + 2]]) keep.push(idx[t], idx[t + 1], idx[t + 2]);
    o.geometry.setIndex(new THREE.BufferAttribute(si.count > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1));
  });
  for (const k of ['idle', 'walk', 'run']) if (vm.actions[k]) { vm.actions[k].play(); vm.actions[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  for (const [k, a] of Object.entries(vm.actions)) if (k !== 'idle' && k !== 'walk' && k !== 'run') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
  if (def.ibmFix) {
    const S = new THREE.Matrix4().makeScale(def.ibmFix.k, def.ibmFix.k, def.ibmFix.k), done = new Set();
    g.scene.traverse((o) => {
      if (!o.isSkinnedMesh || done.has(o.skeleton.boneInverses)) return;
      done.add(o.skeleton.boneInverses);
      o.skeleton.bones.forEach((b, i) => { if (def.ibmFix.bones.includes(b.name)) o.skeleton.boneInverses[i].premultiply(S); });
    });
  }
  vm.mixer.update(0.01);
  FP.root.updateMatrixWorld(true);
  if (def.melee) { // 刀：没有枪口火焰
    vm.flash = new THREE.Sprite(flashMat); vm.flash.visible = false; holder.add(vm.flash);
    return vm;
  }
  if (def.gunScale) { // 只放大枪（不放大手）：在绑定姿势空间里以枪身骨骼的位置为中心缩放顶点
    g.scene.traverse((o) => {
      if (!o.isSkinnedMesh || !def.gunMats.includes(o.material.name)) return;
      const sk = o.skeleton, bi = sk.bones.findIndex((b) => b.name.includes(def.gunScalePivot || def.bone)); // gunScalePivot：以扳机为中心放大，握把上下一起长，手还握在原来的地方
      const pivot = new V3().setFromMatrixPosition(sk.boneInverses[bi].clone().invert()); // 这个模型的网格坐标就是绑定姿势坐标
      // 弹匣这类会离开枪的零件，以它自己骨骼的位置为中心放大：以枪身为中心的话，换弹时弹匣离开枪就和手差好几厘米，悬在半空
      const own = (def.gunScaleOwn || []).map((n) => sk.bones.findIndex((b) => b.name.startsWith(n))).filter((i) => i >= 0);
      const centers = new Map(own.map((i) => [i, new V3().setFromMatrixPosition(sk.boneInverses[i].clone().invert())]));
      const P = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, v = new V3();
      for (let i = 0; i < P.count; i++) {
        let bb = -1, bw = 0; for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; bb = si.getComponent(i, c); } }
        const c0 = centers.get(bb) || pivot;
        v.fromBufferAttribute(P, i).sub(c0).multiplyScalar(def.gunScale).add(c0); P.setXYZ(i, v.x, v.y, v.z);
      }
      P.needsUpdate = true; o.geometry.computeBoundingSphere();
    });
  }
  // 自动找枪口：枪模型上最靠前（-Z 最远）的顶点（蒙皮网格要先算一次骨骼矩阵）
  g.scene.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.update(); });
  if (def.swap && ASSETS[def.swap.asset]) { const m = swapGun(vm, def.swap); if (m) { gunMesh = m; if (m.isSkinnedMesh) m.skeleton.update(); } }
  const bone = findBone(g.scene, def.bone);
  const v = new V3(), best = new V3(0, 0, 1e9);
  const pos = gunMesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    gunMesh.getVertexPosition(i, v); gunMesh.localToWorld(v);
    if (v.z < best.z) best.copy(v);
  }
  if (def.suppressor && vm.swapGun) { // 1.5.12：代码做的消音器筒（M4 动作包枪口是光的，这把枪设定是消音步枪），挂在枪身零件上；材质名跟枪身一样，第三人称也显示
    const S = def.suppressor, n = vm.swapGun, ml = n.worldToLocal(best.clone());
    const geo = new THREE.CylinderGeometry(S.r, S.r, S.len, 24, 1); geo.rotateX(Math.PI / 2); geo.translate(ml.x, ml.y, ml.z + S.len / 2 - S.back);
    const mat = new THREE.MeshStandardMaterial({ color: 0x18191b, metalness: 0.55, roughness: 0.62 }); mat.name = n.material.name;
    const sup = new THREE.Mesh(geo, mat); sup.name = 'Suppressor'; sup.frustumCulled = false; n.add(sup); vm.suppressor = sup;
    n.updateWorldMatrix(true, false); best.copy(n.localToWorld(new V3(ml.x, ml.y, ml.z + S.len - S.back))); // 枪口（火光、弹道起点）挪到消音器前端
  }
  if (def.hk) best.copy(bone.localToWorld(new V3(0,.5125,0)));
  vm.muzzleStart = best.clone();
  // 开镜校正：模型的待机姿势里枪是斜着拿的（往里拧 3~8°、枪口偏 1~2°，腰射好看），开镜时要转正。
  // 看枪身骨骼的三根轴各最接近镜头的哪根轴，算出把它们“掰正”的旋转；开镜时按开镜程度转过去
  vm.gunBone = bone;
  computeAdsFix(vm); // 先按载入时的姿势算一次；第一次真正站着待机时再按待机动画的姿势重算（见 updateViewmodel）
  const s = new THREE.Sprite(muzzleMat);
  s.scale.setScalar(def.flash * 1.35 / (bone.getWorldScale(new V3()).x || 1));
  vm.flashBase = s.scale.x;
  s.position.copy(bone.worldToLocal(best.clone().add(new V3(0, 0, -0.03))));
  s.visible = false;
  bone.add(s);
  vm.flash = s;
  vm.smokeL = bone.worldToLocal(best.clone().add(new V3(0, 0, 0.015))); // 1.8.0 停火后的细烟从枪管口里面一点点开始（火光的点在枪口前 3 厘米，从那儿起烟会和枪断开一截）
  // 侧面火舌：两片十字交叉的面片顺着枪管往前喷（斜着看也看得出火焰的长度，不再只是一个贴脸的星形）
  if (!def.noFlame) {
    const fwdL = new V3(0, 0, -1).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
    const fl = new THREE.Group(); fl.position.copy(s.position); fl.quaternion.setFromUnitVectors(new V3(1, 0, 0), fwdL);
    const fm = new THREE.MeshBasicMaterial({ map: flameTexes[0], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide, opacity: 0.9 });
    for (let k = 0; k < 2; k++) { const q = new THREE.Mesh(flamePlaneGeo, fm); q.rotation.x = k * Math.PI / 2; q.frustumCulled = false; fl.add(q); }
    fl.scale.setScalar(s.scale.x); fl.visible = false; bone.add(fl);
    vm.flame = fl; vm.flameMat = fm; vm.flameBase = s.scale.x;
  }
  vm.gunMesh = gunMesh;
  if (def.redDot) buildRedDot(vm, g, def);
  if (def.hk) hkSight(vm, ASSETS.hkOptic.scene);
  else if (def.lens) buildLens(vm, g, def.lens);
  if (def.adsCut) { // 开镜用的第二份三角面索引：去掉枪托骨骼位置往后的所有三角面（枪托、缓冲管）
    const sb = def.adsCut !== 'rear' && findBone(g.scene, def.adsCut), sp = sb ? sb.getWorldPosition(new V3()) : (vm.swapGun.updateWorldMatrix(true, false), vm.swapGun.localToWorld(vm.irons.rear.clone())), // 'rear'：以后照门为界（机械瞄具的枪）
       dir = vm.muzzleStart.clone().sub(sp).normalize(), w = new V3();
    vm.adsCut = [];
    // 有红点镜：开镜时镜子后面、导轨高度以上的东西（机匣顶部导轨、拉机柄）也不画，不然贴脸开镜时糊满下半屏；握把、扳机在视线下方，留着
    let sR = null, sO = null, sU = null;
    if (vm.redDot && def.redDot.cutRear) {
      vm.redDot.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(vm.redDot); sR = 1e9;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) sR = Math.min(sR, new V3(x, y, z).sub(sp).dot(dir));
      sO = vm.redDot.getWorldPosition(new V3()); sU = new V3(0, 1, 0).applyQuaternion(vm.redDot.getWorldQuaternion(new THREE.Quaternion()));
    }
    g.scene.traverse((o) => {
      if (!(o.isSkinnedMesh || (def.adsCutRigid && o.isMesh && o.geometry.index)) || !TP_GUN_SPEC[VM_DEFS.indexOf(def)].mats.includes(o.material.name)) return; // adsCutRigid：零件挂在骨骼下、不蒙皮的枪（M4 动作包）也裁
      const g0 = o.geometry; o.geometry = g0.clone(); ADS_GEO0.set(o.geometry, g0); // 第三人称、仓库用原来那份几何体（一直是完整的）
      const n = o.geometry.attributes.position.count, behind = new Uint8Array(n);
      const cb = def.adsCutBones && new Set(o.skeleton.bones.map((b, i) => (def.adsCutBones.some((nm) => b.name.startsWith(nm)) ? i : -1)).filter((i) => i >= 0)); // 开镜时整根骨骼上的零件也不画（拉机柄）
      const csi = o.geometry.attributes.skinIndex, csw = o.geometry.attributes.skinWeight;
      const cdom = (i) => { let bb = -1, bw = 0; for (let k = 0; k < 4; k++) { const x = csw.getComponent(i, k); if (x > bw) { bw = x; bb = csi.getComponent(i, k); } } return bb; };
      for (let i = 0; i < n; i++) { o.getVertexPosition(i, w); o.localToWorld(w); const hi = sR !== null && w.clone().sub(sO).dot(sU) > -(def.redDot.cutBelow || 0.008); behind[i] = w.sub(sp).dot(dir) < (hi ? Math.max(sR, def.adsCutOff || 0.004) : def.adsCutOff || 0.004) || (cb && cb.has(cdom(i))) ? 1 : 0; }
      const full = o.geometry.index, idx = full.array, keep = [];
      for (let t = 0; t < idx.length; t += 3) if (!behind[idx[t]] && !behind[idx[t + 1]] && !behind[idx[t + 2]]) keep.push(idx[t], idx[t + 1], idx[t + 2]);
      vm.adsCut.push({ o, full, cut: new THREE.BufferAttribute(n > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1) });
    });
  }
  return vm;
}
// 迷你红点镜（使命召唤式，Aimpoint Micro 那种圆筒 + 增高座）：用代码搭出来，挂在枪身骨骼上，跟着枪一起动。
// 位置按原模型的瞄具算：筒的中心线 = 原来放大镜的中心线（开镜时正对准星），前后放在原来全息镜的位置，底座落到导轨顶上
const _hv1 = new V3(), _hv2 = new V3();
// 1.5.3：红点用着色器按半径算透明度（贴图版在第一人称那遍里透明通道不生效，整张方片半透明），普通混合——加法混合在白天亮天上会被冲成白色看不见
function redDotMat() {
  return new THREE.ShaderMaterial({
    uniforms: { opacity: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float opacity; varying vec2 vUv; void main(){ float r = length(vUv - 0.5) * 2.0; float core = 1.0 - smoothstep(0.16, 0.24, r); float halo = 0.35 * (1.0 - smoothstep(0.2, 0.6, r)); float a = max(core, halo) * opacity; vec3 c = mix(vec3(0.85, 0.05, 0.03), vec3(1.0, 0.35, 0.28), core * (1.0 - smoothstep(0.0, 0.12, r))); if (a < 0.003) discard; gl_FragColor = vec4(c, a); }',
  });
}
function boneAxis(bone, v) { // 镜头坐标里的方向 v → 枪身骨骼局部坐标里最接近的那根轴（开镜校正后枪身骨骼的轴正对镜头的轴）
  const q = FP.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(bone.getWorldQuaternion(new THREE.Quaternion())).invert();
  const l = v.clone().applyQuaternion(q), a = [Math.abs(l.x), Math.abs(l.y), Math.abs(l.z)], i = a.indexOf(Math.max(...a));
  const o = new V3(); o.setComponent(i, Math.sign(l.getComponent(i))); return o;
}
// 枪自带的红点镜（MP7A1）：镜片是不透明贴图、开镜挡视线 → 删掉镜片三角面（主骨骼 = 镜子骨骼、在镜筒圆内、在前后镜片的深度范围内），
// 再在前镜片位置放一个红点（和自建红点镜同一套贴图，只在开镜时显示，见 updateRedDot）。坐标都是 node 骨骼本地坐标：c = 镜筒中心 [x, y]，r = 镜片半径，z = 镜片所在深度区间
function buildLens(vm, g, L) {
  const nb = g.scene.getObjectByName(L.node); if (!nb) return;
  g.scene.updateMatrixWorld(true);
  const inv = nb.matrixWorld.clone().invert(), v = new V3();
  vm.lensCut = 0;
  g.scene.traverse((o) => {
    if (!o.isSkinnedMesh || !o.geometry.index) return;
    const gm = o.geometry, names = o.skeleton.bones.map((b) => b.name), si = gm.attributes.skinIndex, sw = gm.attributes.skinWeight, n = gm.attributes.position.count;
    const glass = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const C = (at, k) => (k === 0 ? at.getX(i) : k === 1 ? at.getY(i) : k === 2 ? at.getZ(i) : at.getW(i)); // 交错存储的属性没有 getComponent
      let bb = -1, bw = 0; for (let k = 0; k < 4; k++) { const w = C(sw, k); if (w > bw) { bw = w; bb = C(si, k); } }
      if (names[bb] !== L.bone) continue;
      o.getVertexPosition(i, v); o.applyBoneTransform(i, v); v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      if (Math.hypot(v.x - L.c[0], v.y - L.c[1]) < L.r && L.z.some(([a, b]) => v.z > a && v.z < b)) glass[i] = 1;
    }
    const a = gm.index.array, keep = [];
    for (let t = 0; t < a.length; t += 3) { if (glass[a[t]] && glass[a[t + 1]] && glass[a[t + 2]]) vm.lensCut++; else keep.push(a[t], a[t + 1], a[t + 2]); }
    if (keep.length < a.length) gm.setIndex(keep);
  });
  const ret = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), redDotMat());
  ret.renderOrder = 999; ret.frustumCulled = false; ret.visible = false;
  if (L.dot) ret.position.set(...L.dot); else ret.position.set(L.c[0], L.c[1], L.z[L.z.length - 1][1]); ret.rotation.y = Math.PI; // 平面朝 -Z（朝着眼睛）
  nb.add(ret); vm.reticle = ret;
}
function buildRedDot(vm, g, def) {
  const D = def.redDot, bone = vm.gunBone, s = bone.getWorldScale(new V3()).x || 1;
  FP.root.updateMatrixWorld(true);
  const F = boneAxis(bone, new V3(0, 0, -1)), U = boneAxis(bone, new V3(0, 1, 0)), Rt = new V3().crossVectors(F, U);
  const st = { axis: [], holo: [], body: [] }, v = new V3();
  g.scene.traverse((o) => {
    if (!o.isSkinnedMesh || !D.mats.includes(o.material.name)) return;
    o.skeleton.update();
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, names = o.skeleton.bones.map((b) => b.name);
    for (let i = 0; i < si.count; i++) {
      let bb = -1, bw = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bb = si.getComponent(i, k); } }
      const nm = names[bb], key = nm.startsWith(D.axisBone) ? 'axis' : nm.startsWith(D.holoBone) ? 'holo' : nm.startsWith(D.bodyBone) ? 'body' : null;
      if (!key || (key === 'body' && i % 2)) continue;
      o.getVertexPosition(i, v); o.localToWorld(v); bone.worldToLocal(v);
      st[key].push([v.dot(F) * s, v.dot(U) * s, v.dot(Rt) * s]); // 换成米：前、上、右
    }
  });
  const mm = (a, j) => { let lo = 1e9, hi = -1e9; for (const p of a) { lo = Math.min(lo, p[j]); hi = Math.max(hi, p[j]); } return [lo, hi]; };
  const [u0a, u0b] = mm(st.axis, 1), [r0a, r0b] = mm(st.axis, 2), [fa, fb] = mm(st.holo, 0);
  const u0 = (u0a + u0b) / 2 + (D.du || 0), r0 = (r0a + r0b) / 2, fc = (fa + fb) / 2 + (D.df || 0);
  let rail = -1e9; for (const p of st.body) if (p[0] > fa && p[0] < fb && Math.abs(p[2] - r0) < 0.008) rail = Math.max(rail, p[1]);
  // 红点镜模型（Cinnamine3D 的反射式红点，CC-BY）：换成米、整长 D.len；局部 -Z 朝前、+Y 朝上，底面落在导轨顶上
  const grp = new THREE.Group(), inner = ASSETS.sightReflex.scene.clone(true);
  grp.add(inner); inner.updateMatrixWorld(true);
  const bb0 = new THREE.Box3().setFromObject(inner);
  inner.scale.setScalar(D.len / (bb0.max.z - bb0.min.z)); if (D.flip) inner.rotation.y = Math.PI;
  grp.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(inner);
  const rz = D.riser || 0; // 增高座：镜子抬高 rz 米，视线高出导轨更多，后面的机匣、导轨就落到视线下面
  inner.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y + rz, -(bb.min.z + bb.max.z) / 2);
  if (rz) {
    const mat = new THREE.MeshStandardMaterial({ name: 'reddot', color: 0x1b1d20, metalness: 0.55, roughness: 0.5 });
    const w = (bb.max.x - bb.min.x) * 0.78, l = (bb.max.z - bb.min.z) * 0.86;
    const add = (geo, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.frustumCulled = false; grp.add(m); };
    add(new THREE.BoxGeometry(w, rz * 0.78, l), rz * 0.61); // 座身
    add(new THREE.BoxGeometry(w * 1.12, rz * 0.22, l * 1.04), rz * 0.11); // 夹在导轨上的底板，略宽
    add(new THREE.BoxGeometry(w * 0.92, rz * 0.12, l * 0.94), rz * 1.0); // 顶面一圈
  }
  grp.updateMatrixWorld(true);
  let glass = null;
  inner.traverse((m) => {
    if (!m.isMesh) return;
    m.frustumCulled = false; m.castShadow = false;
    if (m.name.includes(D.glassMesh)) { // 镜片：换成一层淡淡的镀膜（原贴图上印着一个红点，会和真正的分划重影）
      glass = m; m.material = new THREE.MeshStandardMaterial({ name: 'reddot_glass', color: 0x9fe0c8, transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0.6, depthWrite: false });
    } else { m.material = m.material.clone(); m.material.name = 'reddot'; m.material.transparent = false; m.material.alphaTest = 0.5; m.material.depthWrite = true; }
  });
  const gb = new THREE.Box3().setFromObject(glass), winY = (gb.min.y + gb.max.y) / 2; // 镜片中心离导轨多高（米）
  // 放到枪身骨骼上：前后在原来全息镜的位置，左右在枪的中线，底面贴导轨
  const P = new V3().addScaledVector(F, fc / s).addScaledVector(U, rail / s).addScaledVector(Rt, r0 / s);
  grp.position.copy(P);
  grp.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(Rt, U, F.clone().negate()));
  grp.scale.setScalar(1 / s);
  bone.add(grp);
  vm.redDot = grp; vm.redDotGlass = glass; glass.geometry.computeBoundingBox();
  vm.redDotInfo = { winY: +winY.toFixed(4), fc: +fc.toFixed(3), u0: +u0.toFixed(3), rail: +rail.toFixed(3) };
}
// 开镜对准（使命召唤式贴脸开镜）：把枪摆成“完全开镜”的姿势算一遍，挪枪让镜片中心正对视线、离眼睛 D.eye 米；红点贴在镜片上
// 机瞄对准（换了枪身的枪）：开镜时把照门 → 准星这条线转到视线上，照门落在眼前 eye 米
function calibrateStill(vm) { // 用待机那一帧的骨骼姿势算开镜校正，算完把骨骼还原（这一帧画面不受影响）
  const root = vm.mixer.getRoot(), saved = [];
  root.traverse((o) => { if (o.isBone || o.isObject3D) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  const mx = new THREE.AnimationMixer(root); mx.clipAction(vm.actions.idle.getClip()).play(); mx.update(0);
  root.updateMatrixWorld(true);
  computeAdsFix(vm); vm.adsFixLive = true; alignRedDot(vm); alignIrons(vm);
  mx.stopAllAction(); mx.uncacheRoot(root);
  for (const [o, p, q, sc] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(sc); }
  root.updateMatrixWorld(true);
}
function alignIrons(vm) {
  if (!vm.irons || !vm.adsFix || !vm.swapGun) return;
  const I = vm.irons, r = FP.root, p0 = r.position.clone(), q0 = r.quaternion.clone();
  const P = new V3(0, 0, -(vm.def.adsPivot || 0.5)), R = new V3(), F = new V3();
  if (!vm.def.ads0) vm.def.ads0 = vm.def.ads.clone();
  vm.def.ads = vm.def.ads0.clone();
  const pose = () => {
    r.quaternion.copy(vm.adsFix); r.position.copy(vm.def.ads).sub(P).applyQuaternion(vm.adsFix).add(P); r.updateMatrixWorld(true);
    R.copy(I.rear); vm.swapGun.localToWorld(R); F.copy(I.front); vm.swapGun.localToWorld(F);
  };
  for (let it = 0; it < 4; it++) {
    pose();
    vm.adsFix.premultiply(new THREE.Quaternion().setFromUnitVectors(F.clone().sub(R).normalize(), new V3(0, 0, -1)));
    pose();
    vm.def.ads.add(new V3(-R.x, -R.y, -I.eye - R.z).applyQuaternion(vm.adsFix.clone().invert()));
  }
  pose();
  vm.ironInfo = { rear: R.toArray().map((x) => +x.toFixed(4)), front: F.toArray().map((x) => +x.toFixed(4)) };
  vm.ironRef = { R: r.worldToLocal(R.clone()), F: r.worldToLocal(F.clone()) }; // 1.7.2：校准那一刻 照门（后点）/ 准星（前点）在枪根坐标里的位置，开镜时每帧用它抵消待机动作的晃动（见 holdIrons）
  r.position.copy(p0); r.quaternion.copy(q0); r.updateMatrixWorld(true);
}
// 1.7.2：开镜时待机 / 走路动作让枪身骨骼轻轻晃，准星（前点 / 红点）跟着偏离画面中心 0.2–0.3°（只在校准那一帧是正的）。
// 每帧把动作带来的这点偏转绕眼睛转回去——只抵消骨骼动画相对枪根的晃动，后坐力、甩枪这些加在枪根上的程序动作不受影响
const _hiF = new V3(), _hiR = new V3(), _hiQ = new THREE.Quaternion(), _hiA = new V3(), _hiB = new V3(), _hiI = new THREE.Quaternion();
function holdIrons(vm) { // 枪根坐标里求一个刚体变换（旋转 + 平移），把现在的后点 / 前点挪回校准时的位置；开镜一半时只补一半
  const r = FP.root, H = vm.ironRef;
  r.updateMatrixWorld(true);
  _hiF.copy(vm.irons.front); vm.swapGun.localToWorld(_hiF); r.worldToLocal(_hiF);
  _hiR.copy(vm.irons.rear); vm.swapGun.localToWorld(_hiR); r.worldToLocal(_hiR);
  _hiQ.setFromUnitVectors(_hiA.copy(_hiF).sub(_hiR).normalize(), _hiB.copy(H.F).sub(H.R).normalize());
  _hiQ.slerp(_hiI.identity(), 1 - me.adsT);
  _hiA.copy(H.F).sub(_hiB.copy(_hiF).applyQuaternion(_hiQ)).multiplyScalar(me.adsT); // 平移 t = adsT·(F0 − q·F)：转完以后前点回到原位
  r.position.add(_hiA.applyQuaternion(r.quaternion));
  r.quaternion.multiply(_hiQ);
}
// 1.7.3：holdIrons 把动作晃动 100% 抵消，开镜画面太“死”。参考 COD / BF / Tarkov 的开镜呼吸：照门和准星始终连成一条过眼睛的线（相对对齐不变），
// 整个瞄具画面绕眼睛轻轻漂——保留 30% 的骨骼动作晃动 + 慢速“8 字”呼吸；站定约 0.1°，走动加到约 0.2°，再叠一点跟脚步的上下颠
const ADS_BREATH = { keep: 0.3, still: 0.09, move: 0.2, hz: 0.23 };
const _abD0 = new V3(), _abD1 = new V3(), _abQ = new THREE.Quaternion(), _abQ2 = new THREE.Quaternion(), _abI0 = new THREE.Quaternion(), _abE = new THREE.Euler(0, 0, 0, 'YXZ');
function adsBreath(vm, hs, dt) {
  const r = FP.root, B = ADS_BREATH;
  r.updateMatrixWorld(true);
  _abD0.copy(vm.irons.front); vm.swapGun.localToWorld(_abD0); _abD0.normalize(); // 眼睛在原点：动作带着的前点方向
  holdIrons(vm);
  r.updateMatrixWorld(true);
  _abD1.copy(vm.irons.front); vm.swapGun.localToWorld(_abD1); _abD1.normalize(); // 抵消后（正中）
  // 1.8.0：adsEye 的枪开镜开火时，开火动画带着枪身的那点上扬不留（全抵消，不然 AR-15 整组瞄具会被带到准星上方 0.4–0.6°）；停火后约 0.2 秒回到保留 keep
  const shot = vm.def.adsEye && vm.overlay && vm.overlay.name === 'shoot';
  FP.adsShotK = shot ? 1 : Math.max(0, (FP.adsShotK || 0) - dt * 5);
  _abQ.setFromUnitVectors(_abD1, _abD0).slerp(_abI0, 1 - B.keep * (1 - FP.adsShotK)); // 把动作晃动按 keep 比例绕眼睛转回来一部分
  FP.breathMv = (FP.breathMv || 0) + (clamp(hs / 4.5, 0, 1) - (FP.breathMv || 0)) * Math.min(1, dt * 4);
  const mv = FP.breathMv, A = (B.still + (B.move - B.still) * mv) * Math.PI / 180, t = performance.now() / 1000 * Math.PI * 2 * B.hz;
  const step = Math.abs(Math.cos(me.bob)) - 0.64; // 脚步颠（走路时）
  _abE.set((Math.sin(t) * 0.8 + Math.sin(t * 2.7 + 1.3) * 0.2) * A + step * mv * 0.05 * Math.PI / 180, (Math.sin(t * 0.5 + 0.7) * 0.7 + Math.sin(t * 1.9) * 0.15) * A, 0);
  _abQ2.setFromEuler(_abE);
  _abQ.premultiply(_abQ2).slerp(_abI0, 1 - me.adsT);
  r.quaternion.premultiply(_abQ); r.position.applyQuaternion(_abQ);
}
function alignRedDot(vm) {
  if (!vm.redDot || !vm.adsFix) return;
  const D = vm.def.redDot, r = FP.root, p0 = r.position.clone(), q0 = r.quaternion.clone(), qi = vm.adsFix.clone().invert();
  const P = new V3(0, 0, -(vm.def.adsPivot || 0.5)), c = new V3();
  if (!vm.def.ads0) vm.def.ads0 = vm.def.ads.clone();
  vm.def.ads = vm.def.ads0.clone();
  const pose = () => { // vmCam 在原点、不转：世界坐标就是眼睛坐标
    r.quaternion.copy(vm.adsFix); r.position.copy(vm.def.ads).sub(P).applyQuaternion(vm.adsFix).add(P); r.updateMatrixWorld(true);
    vm.redDotGlass.geometry.boundingBox.getCenter(c); vm.redDotGlass.localToWorld(c);
  };
  for (let it = 0; it < 3; it++) { pose(); vm.def.ads.add(new V3(-c.x, -c.y, -(D.eye || 0.15) - c.z).applyQuaternion(qi)); }
  pose();
  if (!vm.reticle) {
    const ret = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), redDotMat());
    ret.renderOrder = 999; ret.frustumCulled = false; ret.position.set(0, 0, c.z); ret.updateMatrixWorld();
    vm.redDot.attach(ret); vm.reticle = ret;
  }
  vm.redDotInfo.glass = [+c.x.toFixed(4), +c.y.toFixed(4), +c.z.toFixed(4)];
  r.position.copy(p0); r.quaternion.copy(q0); r.updateMatrixWorld(true);
}
function updateRedDot(vm) {
  const R = vm.reticle; if (!R) return;
  if (vm.sightGlass) vm.sightGlass.material.uniforms.aim.value = me.adsT;
  const k = clamp((me.adsT - 0.75) / 0.25, 0, 1);
  R.visible = k > 0 && FP.root.visible;
  if (!R.visible) return;
  R.material.uniforms.opacity.value = k;
  R.parent.updateWorldMatrix(true, false);
  if (vm.def.hk) {
    // Collimate the hologram on the view ray. Keep the sight itself free to sway.
    const mount=R.parent, pane=R.position.z;
    const origin=mount.worldToLocal(vmCam.getWorldPosition(_hv1));
    const ray=mount.worldToLocal(vmCam.getWorldDirection(_hv2).add(vmCam.position)).sub(origin);
    const t=(pane-origin.z)/ray.z;
    const x=origin.x+ray.x*t, y=origin.y+ray.y*t;
    if (!(t>0 && Math.abs(x)<13 && Math.abs(y)<10)) { R.visible=false; return; }
    R.position.set(x,y,pane);
  }
  const d = R.getWorldPosition(_hv1).distanceTo(vmCam.getWorldPosition(_hv2));
  const ps = R.parent.getWorldScale(_hv2).x || 1;
  R.scale.setScalar(2 * d * Math.tan((vm.def.redDot || vm.def.lens).deg * Math.PI / 360) / ps); // 贴图整张 = deg 度（红点本身约占三分之一）
}
function computeAdsFix(vm) {
  const qb = FP.root.quaternion.clone().invert().multiply(vm.gunBone.getWorldQuaternion(new THREE.Quaternion()));
  const R = new THREE.Matrix4().makeRotationFromQuaternion(qb), e = R.elements;
  const cols = [0, 1, 2].map((c) => new V3(e[c * 4], e[c * 4 + 1], e[c * 4 + 2]));
  const snap = cols.map((v) => { const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)], i = a.indexOf(Math.max(...a)); const o = new V3(); o.setComponent(i, Math.sign(v.getComponent(i))); return o; });
  const Rt = new THREE.Matrix4().makeBasis(snap[0], snap[1], snap[2]);
  vm.adsFix = new THREE.Quaternion().setFromRotationMatrix(Rt).multiply(qb.clone().invert());
  if (vm.def.adsPitch) vm.adsFix.premultiply(new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), vm.def.adsPitch)); // 枪身骨骼和枪管不平行的模型：再补一点俯仰
}
// 把几段动画首尾接成一段（比如空仓换弹 = 换弹匣 + 拉栓）
function concatClips(name, clips) {
  if (clips.length === 1) return clips[0];
  const byName = new Map();
  let off = 0;
  for (const c of clips) {
    for (const t of c.tracks) {
      let e = byName.get(t.name);
      if (!e) byName.set(t.name, e = { T: t.constructor, times: [], values: [] });
      for (const x of t.times) e.times.push(x + off);
      for (const v of t.values) e.values.push(v);
    }
    off += c.duration + 1 / 30;
  }
  const tracks = [...byName].map(([n, e]) => new e.T(n, e.times, e.values));
  return new THREE.AnimationClip(name, off - 1 / 30, tracks);
}
// 1.8.0 换弹节奏：有几把枪的换弹动画后面拖着一截“手已经回到枪上、什么都不动”的空尾巴，前面真正的动作反而被压得过快（AR-15 是 1.7 倍速做完再干站 0.5 秒）。
// 数 = 动作真正做完的位置（占整段的比例，按骨骼实测：手模动作第一轮/tail.mjs）；换弹总时长不变，动作铺满它
const VM_TAIL = { 3: { reload: 0.89, reloadFull: 0.9 }, 8: { reload: 0.86, reloadFull: 0.91 } };
const clipEnd = (wi, name, a) => a.getClip().duration * ((VM_TAIL[wi] && VM_TAIL[wi][name]) || 1);
// 1.8.0 换弹取景：动画里左手和弹匣大半时间在画面下沿外面的枪，换弹时整套手和枪抬高、侧过来，把弹匣井露给你看（COD 换弹都是这样拿的）。
// p = 挪多少（右 / 上 / 后，米），r = 绕枪身中部转 [枪口上抬, 枪口左偏, 往左歪]（弧度），a / b = 进入完成、开始退出的位置（占动作的比例）
// lh = 左手（整条左臂）另外挪 [右, 上, 后, 开始, 到位, 开始回, 回完]：SCAR 原动画里左手有一段悬在半空等着，让它往下伸到弹匣袋去拿新弹匣
const VM_REL = {
  0: { reload: { p: [-0.03, 0.07, 0], r: [0.08, 0.04, 0.1], a: 0.25, b: 0.74 }, reloadFull: { p: [-0.03, 0.07, 0], r: [0.08, 0.04, 0.1], a: 0.2, b: 0.8 } },
  3: { reload: { p: [-0.03, 0.065, 0], r: [0.1, 0.05, 0.12], a: 0.2, b: 0.8 }, reloadFull: { p: [-0.04, 0.085, 0.01], r: [0.14, 0.06, 0.14], a: 0.14, b: 0.84 } },
  7: { reload: { p: [-.028,.07,-.083], r: [.095,.03,.02], a:.2,b:.78 }, reloadFull: { p: [-.03,.075,-.081], r:[.08,.02,.01], a:.19,b:.82 } },
};
// 1.8.0 换弹反馈：退弹匣、插弹匣、拉栓 / 放栓那一下，枪和镜头都顿一下（和音效同一个时刻）。数 = [枪上下, 枪口, 歪, 镜头俯仰, 镜头歪]（弹簧初速度）
const REL_HIT = { magout: [-0.28, -0.5, 0.5, -0.1, 0.12], magin: [0.55, 1.15, -0.7, 0.26, -0.16], bolt: [-0.22, 0.8, 1.0, 0.2, 0.2] };
const relHitOf = (n) => (/magout/.test(n) ? REL_HIT.magout : /magin/.test(n) ? REL_HIT.magin : /bolt|charge|slide|rack/.test(n) ? REL_HIT.bolt : null);
// 1.8.0 检视（手模动作第二轮）：没有自带检视动作的四把枪（AK、狙击、AR-15、SCAR）原来只是整把枪左右各歪一下，手一直不动。
// 改成 COD 式：退出弹匣看一眼 → 推回去 → 手回护木 → 翻过来看另一侧。手和弹匣用换弹动画里真实的那一段，按 at 这张表 [检视第几秒, 换弹动画放到第几秒] 来回放（中间平滑）；
// 整把枪怎么歪还是 keys（同 inspectKeys），ev = 退 / 推弹匣的时刻（音效 + 枪和镜头顿一下）。想撤回：删掉那把枪的一行，就回到原来的 inspectKeys
// keys：[秒, 右, 上, 后, 枪口上抬, 枪口左偏, 往左歪, 套筒]；h：手离开护木的时间窗 [开始, 到位, 开始回, 回完]。狙击是拉开枪栓看一眼膛
const VM_INS = {
  0: { clip: 'reload', T: 4.1, h: [0, 0.14, 2.3, 2.5],
    at: [[0, 2.3], [0.14, 2.24], [0.5, 1.96], [0.6, 1.902], [0.601, 1.896], [0.64, 1.89], [0.98, 1.5], [1.3, 1.46], [1.6, 1.5], [1.9, 1.896], [1.901, 1.902], [2.08, 1.97], [2.5, 2.3]],
    keys: [[0, 0, 0, 0, 0, 0, 0, 0], [0.5, -0.05, 0.07, 0, 0.18, 0.06, -0.24, 0], [1.0, -0.07, 0.11, 0.01, 0.28, 0.06, -0.46, 0], [1.6, -0.07, 0.11, 0.01, 0.25, 0.02, -0.4, 0], [2.0, -0.05, 0.07, 0, 0.16, 0.08, -0.08, 0], [2.65, -0.06, 0.09, 0.02, 0.2, 0.42, 0.95, 0], [3.3, -0.06, 0.095, 0.02, 0.24, 0.48, 0.88, 0], [4.1, 0, 0, 0, 0, 0, 0, 0]],
    ev: [[0.08, 'sw_cloth', 1.05, 0.22], [0.66, 'r_magout', 1, 0.5], [1.88, 'r_magin', 1, 0.5], [2.25, 'sw_cloth', 0.95, 0.2], [3.45, 'sw_cloth', 1, 0.18]] },
  7: { clip:'inspect', T:4.2, h:[0,.1,4.05,4.2],
    at:[[0,0],[4.2,171/30]],
    keys:[[0,0,0,0,0,0,0,0],[.55,-.041,.073,-.095,.035,0,0,0],[3.6,-.041,.073,-.095,.035,0,0,0],[4.2,0,0,0,0,0,0,0]],
    ev:[[.14,'sw_cloth',1.05,.22],[1.62,'sw_cloth',.91,.16],[3.58,'sw_cloth',1,.18]] },
  1: { clip: 'reloadFull', T: 4.2, h: [0.1, 0.4, 2.9, 3.2],
    at: [[0, 1.75], [0.25, 1.85], [0.65, 2.1], [0.95, 2.3], [1.15, 2.44], [1.6, 2.5], [2.0, 2.6], [2.35, 2.85], [2.9, 3.25], [3.2, 3.4]],
    keys: [[0, 0, 0, 0, 0, 0, 0, 0], [0.6, -0.03, 0.03, 0.01, 0.1, 0.1, 0.3, 0], [1.15, -0.12, 0.07, -0.06, 0.12, 0.3, 0.55, 0], [1.9, -0.12, 0.075, -0.06, 0.14, 0.34, 0.48, 0], [2.4, -0.03, 0.04, 0.01, 0.12, 0.1, 0.2, 0], [3.0, -0.02, 0.05, 0.02, 0.25, -0.14, -0.3, 0], [3.5, -0.02, 0.05, 0.02, 0.22, -0.18, -0.27, 0], [4.2, 0, 0, 0, 0, 0, 0, 0]],
    ev: [[0.1, 'sw_cloth', 1, 0.22], [0.6, 'bolt_up', 1, 0.45], [0.8, 'bolt_back', 0.95, 0.5], [2.06, 'bolt_fwd', 0.97, 0.55], [2.3, 'bolt_down', 1, 0.45], [2.6, 'sw_cloth', 0.95, 0.2]] },
};
function insTime(at, t) { let i = 0; while (i < at.length - 2 && t > at[i + 1][0]) i++; const a = at[i], b = at[i + 1], u = clamp((t - a[0]) / Math.max(1e-4, b[0] - a[0]), 0, 1); return a[1] + (b[1] - a[1]) * u * u * (3 - 2 * u); }
function fpCancelInspect() { // 开镜、冲刺时检视马上让位（原来开镜不打断，枪会歪着开镜；MP7 / 沙鹰 / UZI 的检视连冲刺都打不断）
  if (FP.ready && FP.vms[me.weapon].def.melee) return; // 刀的花刀检视跑动时照旧不断（同 CS）
  const o = FP.ready && FP.vms[me.weapon].overlay, on = o && /^inspect/.test(o.name) && !o.cut;
  if (!on && !(FP.inspectT > 0)) return;
  if (on) { o.cut = true; o.fade = 0.16; }
  FP.inspectT = 0; clearSfx();
}
function fpPlay(name, duration, skip) {
  if (!FP.ready) return;
  const vm = FP.vms[me.weapon];
  if (vm.overlay && vm.overlay.name === 'inspectMag') { // 检视途中开火 / 换弹：手从弹匣上 0.1 秒内回来，不是一帧跳过去
    const o = vm.overlay; vm.overlay = null; if (!/^(draw|inspect)$/.test(name)) vm.insOut = { a: o.a, w: o.a.getEffectiveWeight() }; else o.a.stop();
  }
  const NI = name === 'inspect' && VM_INS[me.weapon], src = NI && vm.actions[NI.clip];
  if (src && !vm.insA) { const c = src.getClip(); vm.insA = vm.mixer.clipAction(new THREE.AnimationClip('inspectMag', c.duration, c.tracks)); vm.insA.setLoop(THREE.LoopOnce); vm.insA.clampWhenFinished = true; } // 另开一个动作（轨道共用），检视一半直接换弹时两段能互相淡化
  const na = src && vm.insA;
  if (na) {
    if (vm.overlay) vm.overlay.a.stop(); if (vm.insOut) { vm.insOut.a.stop(); vm.insOut = null; }
    const wi = me.weapon; FP.inspectT = FP.inspectDur = NI.T;
    na.reset(); na.setEffectiveTimeScale(1e-6); na.setEffectiveWeight(0); na.play(); na.time = NI.at[0][1];
    vm.overlay = { a: na, name: 'inspectMag', end: na.getClip().duration, ins: NI, tI: 0, ev: NI.ev.filter((e) => relHitOf(e[1])), evI: 0 };
    clearSfx(); playSeq(wi, NI.ev, 1, 0, () => FP.inspectT > 0 && me.weapon === wi, true);
    return na;
  }
  const a = vm.actions[name];
  if (vm.insOut && (name === 'draw' || vm.insOut.a === a)) { vm.insOut.a.stop(); vm.insOut = null; }
  if (!a) { // 这把枪没有对应动画：用程序动作代替
    if (name === 'draw') { FP.raise = 1; FP.raiseDur = duration || 0.5; }
    if (name === 'inspect') {
      FP.inspectT = FP.inspectDur = vm.def.inspectKeys ? vm.def.inspectTime : 1.8;
      if (vm.def.inspectSfx) { const wi = me.weapon; playSeq(wi, vm.def.inspectSfx, 1, 0, () => FP.inspectT > 0 && me.weapon === wi); }
    }
    return;
  }
  if (vm.overlay && vm.overlay.a !== a) vm.overlay.a.stop();
  if (vm.magRounds) vm.magRounds.visible = true;
  a.reset();
  const cd = clipEnd(me.weapon, name, a), sk = skip ? clamp(skip, 0, 0.9) : 0; // 1.8.x：skip = 从动作的这个比例处开始播（掏枪 / 掏刀跳过开头手还在画面外那段）
  a.setEffectiveTimeScale(duration ? cd * (1 - sk) / duration : 1);
  a.setEffectiveWeight(1);
  a.play();
  if (sk) a.time = cd * sk;
  vm.overlay = { a, name, end: cd, ev: ((RELOAD_SFX[me.weapon] || {})[name] || []).filter((e) => relHitOf(e[1])), evI: 0 };
  return a;
}
// 1.8.x：进对局时把所有第一人称枪 / 刀（含枪口火光）先画一遍，着色器、影子、贴图都准备好——原来每把第一次掏出来卡 0.1–0.25 秒
let _fpWarmRT = null;
function fpWarm() {
  if (!FP.ready) return;
  const vis = FP.vms.map((v) => [v.holder.visible, v.flash.visible, v.flame ? v.flame.visible : false]);
  for (const v of FP.vms) { v.holder.visible = true; v.flash.visible = true; if (v.flame) v.flame.visible = true; }
  const prev = renderer.getRenderTarget();
  try {
    renderer.compile(vmScene, vmCam);                                  // 直接画到屏幕那条路（低画质）用的着色器
    _fpWarmRT = _fpWarmRT || new THREE.WebGLRenderTarget(16, 16);
    renderer.setRenderTarget(_fpWarmRT); renderer.shadowMap.needsUpdate = true; renderer.render(vmScene, vmCam); // 后期链那条路 + 影子 + 贴图上传
  } catch (e) { console.warn('第一人称预热失败', e); }
  renderer.setRenderTarget(prev);
  FP.vms.forEach((v, i) => { v.holder.visible = vis[i][0]; v.flash.visible = vis[i][1]; if (v.flame) v.flame.visible = vis[i][2]; });
}
function fpStopOverlay() {
  const sh = FP.vms[FP.shownNow];
  for (const vm of FP.vms) if (vm.overlay) { // 1.8.0：换弹 / 检视做到一半切枪，手 0.1 秒内回到枪上（原来一帧从弹匣跳回护木，约 25 厘米）
    const o = vm.overlay; vm.overlay = null; if (vm.insOut) { vm.insOut.a.stop(); vm.insOut = null; }
    if (vm === sh && !vm.def.melee && /^(reload|inspect)/.test(o.name)) vm.insOut = { a: o.a, w: o.a.getEffectiveWeight() }; else o.a.stop();
  }
  if (FP.inspectT > 0) clearSfx(); FP.inspectT = 0; }
function fpBusy() { const vm = FP.vms[me.weapon]; return !!(vm && vm.overlay) || FP.inspectT > 0; }
// 1.7.8：第一人称枪是另一台摄像机画的（vmCam 65°，主摄像机 75° 上下、按设置变），同一个点在两边投影到屏幕上的位置不一样
// （原来直接当摄像机本地坐标用：曳光、枪口烟都从看到的枪口偏上、偏中间一点的地方出来）→ 换算成主摄像机里“屏幕上同一个点、同样远”的世界坐标
const _fmP = new V3(), _fmC = new V3();
function fpMuzzleWorld(bore) { // bore：要枪管口（细烟的起点），不给就是枪口火光那个点
  const vm = FP.vms[me.weapon], p = bore && vm.smokeL ? vm.gunBone.localToWorld(_fmP.copy(vm.smokeL)) : vm.flash.getWorldPosition(_fmP); // 第一人称场景坐标 = 摄像机本地坐标
  const dist = p.length();
  p.project(vmCam);
  if (!(p.z < 1) || dist < 1e-3) return camera.localToWorld(FP.vms[me.weapon].flash.getWorldPosition(new V3()));
  p.z = 0.5; p.unproject(camera); camera.getWorldPosition(_fmC);
  return p.sub(_fmC).normalize().multiplyScalar(dist).add(_fmC);
}
// 1.7.6 第一人称手感（第二阶段）：二阶弹簧——会稍微冲过头再回来，比原来的指数衰减有“重量”。o[key] 是位置、o[key + 'V'] 是速度；拆成 ≤ 1/120 秒的小步，帧率低也稳
function vmSpring(o, key, target, w, z, dt) {
  const kv = key + 'V'; let x = o[key] || 0, v = o[kv] || 0;
  for (let n = Math.min(12, Math.ceil(dt * 120)), h = dt / Math.max(1, n); n > 0; n--) { v += (w * w * (target - x) - 2 * z * w * v) * h; x += v * h; }
  o[key] = x; o[kv] = v; return x;
}
// 枪身后坐分层（叠在每把枪自带的开火动画上）：z / r = 原来往后撞、枪口上扬两个弹簧的倍数；y = 每枪随机左右甩、l = 随机歪（偏向右歪）；
// c = 连射时每枪把枪再抬高多少弧度、cm = 最多抬多少（停火 0.12 秒后慢慢落回）。动画每一枪都一样，这一层让每一枪都不一样
const VM_REC = {
  rifle: { z: 1, r: 1, y: 1, l: 1.6, c: 0.007, cm: 0.04 }, ar15: { z: 0.9, r: 0.9, y: 0.8, l: 1.3, c: 0.006, cm: 0.034 },
  smg: { z: 0.75, r: 0.7, y: 1.2, l: 1.2, c: 0.004, cm: 0.028 }, uzi: { z: 0.7, r: 0.65, y: 1.4, l: 1.4, c: 0.004, cm: 0.028 }, vector: { z: 0.65, r: 0.6, y: 1, l: 1, c: 0.0035, cm: 0.025 },
  pistol: { z: 1.1, r: 1.6, y: 0.8, l: 2.4, c: 0, cm: 0 }, pistol9: { z: 0.85, r: 1.2, y: 0.7, l: 1.4, c: 0, cm: 0 },
  sniper: { z: 1, r: 1, y: 0.6, l: 2, c: 0, cm: 0 },
};
// 1.8.0 开镜后坐 / 甩枪绕眼睛（VM_DEFS 里 adsEye 的枪：AR-15、SCAR）。上面这些分层原来在 FP.root 上绕枪身中部（piv：眼前 35 厘米、往下 12 厘米）转：
// 枪口一抬，转轴后面的照门往下沉、前面的准星往上翘——开镜连射时准星柱翘到准星上方挡视野（实测 AR-15 前后错开 2.4°、SCAR 4.3°，check_adsrec）。
// 开镜时改成：绕眼睛转 / 沿视线平移 / 绕视线轴歪，照门、准星和眼睛始终三点一线（用户：前后机瞄还是一条线、和准星一致，上扬是整体上扬）——
// 连射抬枪 climb 不再让枪模自己翘（上扬交给镜头 recP，子弹也跟着它走，画面是整片视野带着枪往上走）；往后撞 + 连射往回收 → 沿视线往后推；
// 随机歪 kL → 绕视线轴；每枪上扬 kickR / 左右甩 kY → 绕眼睛小幅转（kick 倍，整组瞄具一起顿一下）；甩枪 swayX / swayY → 绕眼睛（整组瞄具落后视角一点）。按 adsT 混合，腰射不变
const ADS_EYE = { kick: 0.5, move: 0.35 }; // move（1.8.0 夜间）：开镜时移动那几层绕眼睛转的倍数——绕眼睛转整片瞄具会走满角度，原样搬过来落地时瞄具会掉 3.7°，0.35 倍约和改前绕枪身中部时看着一样大
const _aeQ = new THREE.Quaternion(), _aeE = new THREE.Euler(0, 0, 0, 'YXZ'), _aeV = new V3();
// 1.8.0 夜间：开镜时走跑惯性 lagX / lagZ、落地 ldG、跳跃 jy / 空中 airK、贴墙 wk 这几层的转动也一样挪到绕眼睛（_aeM 是 updateViewmodel 算好的 [俯仰, 偏航, 歪]）——
// 改前开镜落地 / 急停时照门准星前后错开约 0.9°（AR-15）/ 1.1°（SCAR）（check_adsmove）；平移那几项不动（平移不会让前后错开）。开镜甩入 adsC 只在开镜过程中有，不动
const _aeM = [0, 0, 0];
function adsEyeRecoil(k) { // vmCam 在原点、不转：绕原点转 = 绕眼睛转，绕 z 轴 = 绕视线
  _aeE.set((me.kickR * 0.012 * ADS_EYE.kick + FP.swayY + _aeM[0] * ADS_EYE.move) * k, (FP.kY * ADS_EYE.kick + FP.swayX + _aeM[1] * ADS_EYE.move) * k, (FP.kL - FP.swayX * 0.5 + _aeM[2] * ADS_EYE.move) * k);
  _aeQ.setFromEuler(_aeE);
  FP.root.quaternion.premultiply(_aeQ); FP.root.position.applyQuaternion(_aeQ);
  FP.root.position.add(_aeV.set(0, 0, (me.kickZ * 0.03 + FP.climb * 0.12) * k).applyQuaternion(_aeQ));
}
// 1.8.0 换弹 / 掏枪 / 检视时的取景、顿挫和镜头跟随。镜头跟随：枪相对待机姿势转了多少，镜头跟着转一点点（COD 的换弹动画里镜头本来就是跟着动的）；
// 只影响画面（受设置里“镜头晃动”控制），开镜和开火时没有
const CAM_REL = { k: 0.06, max: 0.016 }; // 跟多少、最多多少弧度（0.9°）
const _rlQ = new THREE.Quaternion(), _rlQ2 = new THREE.Quaternion(), _rlE = new THREE.Euler(0, 0, 0, 'YXZ'), _rlV = new V3(), _rlP = new V3(0.08, -0.12, -0.35);
function relLayer(vm, wi, ow, IK, dt) {
  const o = vm.overlay, on = o && o.name !== 'shoot' && !vm.def.melee, t = on ? clamp(o.a.time / (o.end || 1), 0, 1) : 0;
  if (on && o.ev) while (o.evI < o.ev.length && (o.ins ? o.tI : o.a.time) >= o.ev[o.evI][0]) { // 到了退 / 插弹匣、拉栓那一刻：给弹簧一个初速度
    const h = relHitOf(o.ev[o.evI++][1]), m = VM_REC[WEAPONS[wi].id] ? VM_REC[WEAPONS[wi].id].z : 1;
    FP.rlYV = (FP.rlYV || 0) + h[0] * m; FP.rlPV = (FP.rlPV || 0) + h[1] * m; FP.rlRV = (FP.rlRV || 0) + h[2] * m; FP.cmPV = (FP.cmPV || 0) + h[3] * m; FP.cmRV = (FP.cmRV || 0) + h[4] * m;
  }
  for (const [k, hz, z] of [['rlY', 26, 0.5], ['rlP', 26, 0.42], ['rlR', 24, 0.42], ['cmP', 20, 0.5], ['cmR', 18, 0.5]]) vmSpring(FP, k, 0, hz, z, dt);
  // 取景
  let R = on && VM_REL[wi] && VM_REL[wi][o.name]; const sm = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  let e = (R ? sm(0, R.a, t) * (1 - sm(R.b, 1, t)) : 0) * (1 - me.adsT) * ow; const nk = 1 - me.adsT, R1 = R;
  if (R) { FP.rlR0 = R; FP.rlE0 = e; } else if (FP.rlE0 > 0.001) { FP.rlE0 *= Math.exp(-dt * 28); R = FP.rlR0; e = FP.rlE0; } // 换弹做到一半切枪：抬高侧过来的枪平滑摆正（原来一帧跳回，SCAR 15°）
  _rlE.set((R ? R.r[0] * e : 0) + FP.rlP * nk, R ? R.r[1] * e : 0, (R ? R.r[2] * e : 0) + FP.rlR * nk); _rlQ.setFromEuler(_rlE);
  FP.root.quaternion.premultiply(_rlQ); FP.root.position.sub(_rlP).applyQuaternion(_rlQ).add(_rlP);
  if (R) FP.root.position.addScaledVector(_rlV.fromArray(R.p), e);
  FP.root.position.y += FP.rlY * 0.5 * nk;
  const L = R1 && R1.lh; if (L) FP.lhOff.fromArray(L).multiplyScalar(sm(L[3], L[4], t) * (1 - sm(L[5], L[6], t)) * ow); else if (FP.lhOff.lengthSq() > 1e-7) FP.lhOff.multiplyScalar(Math.exp(-dt * 28)); else FP.lhOff.set(0, 0, 0);
  // 镜头
  let cx = 0, cy = 0, cz = 0; const soft = (v) => CAM_REL.max * Math.tanh(v * CAM_REL.k / CAM_REL.max);
  if (vm.gunBone && !vm.def.melee) {
    vm.gunBone.getWorldQuaternion(_rlQ); _rlQ.premultiply(_rlQ2.copy(FP.root.quaternion).invert()); // 枪身骨骼相对 FP.root 的朝向（只剩动画本身的转动）
    if (!o && me.sprintT < 0.02 && me.onGround) (vm.camRef = vm.camRef || new THREE.Quaternion()).copy(_rlQ);
    else if (on && vm.camRef) { _rlQ.multiply(_rlQ2.copy(vm.camRef).invert()); if (_rlQ.w < 0) _rlQ.set(-_rlQ.x, -_rlQ.y, -_rlQ.z, -_rlQ.w); cx = 2 * _rlQ.x * ow; cy = 2 * _rlQ.y * ow; cz = 2 * _rlQ.z * ow; }
  }
  if (IK) { cx += IK[3]; cy += IK[4]; cz += IK[5]; }
  const f = 1 - Math.exp(-dt * 8); FP.cmX = (FP.cmX || 0) + (soft(cx) - (FP.cmX || 0)) * f; FP.cmY = (FP.cmY || 0) + (soft(cy) * 0.5 - (FP.cmY || 0)) * f; FP.cmZ = (FP.cmZ || 0) + (soft(cz) - (FP.cmZ || 0)) * f;
}
// 1.8.0 枪机 / 套筒：① 打空后挂在后面（空仓挂机），一直到换弹时放栓——原来最后一发打完先合上，换弹一开始又突然跳开；
// ② 沙鹰、SCAR 的开火动画里走一个来回要 0.22 / 0.3 秒，SCAR 0.1 秒一发，连射时机柄一直挂在后面不归位：改成按真实节奏走（open = 到底、close = 归位，秒）。
// 位置直接从空仓换弹动画里取：第一帧 = 挂在后面，最后一帧 = 合上
const VM_BOLT = { 4: { bone: 'Charging_Handle', open: 0.03, close: 0.11 } };
function boltLayer(vm, wi, since) {
  const D = VM_BOLT[wi]; if (!D || vm.boltBad) return;
  if (!vm.bolt) {
    const clip = vm.actions.reloadFull && vm.actions.reloadFull.getClip(), tr = (n, k) => clip && clip.tracks.find((t) => t.name.startsWith(n) && t.name.endsWith('.' + k) && !/_end/.test(t.name));
    const T = tr(D.bone, 'position'), b = T && findBone(vm.scene, T.name.split('.')[0]); if (!b) { vm.boltBad = true; return; }
    const v = T.values, n = v.length; vm.bolt = { b, open: new V3(v[0], v[1], v[2]), shut: new V3(v[n - 3], v[n - 2], v[n - 1]) };
    const L = D.latch && tr(D.latch, 'quaternion'), lb = L && findBone(vm.scene, L.name.split('.')[0]); if (lb) vm.bolt.latch = [lb, new THREE.Quaternion().fromArray(L.values, 0), new THREE.Quaternion().fromArray(L.values, L.values.length - 4)];
  }
  const o = vm.overlay, B = vm.bolt; const empty = me.ammo[wi].mag === 0;
  if (o && (/^reload/.test(o.name) || o.name === 'charge' || (!empty && o.name !== 'shoot'))) return; // 换弹 / 拉栓 / 检视：听动画的
  if (D.close) {
    const k = since < 0 || (since >= D.close && !empty) ? 0 : since < D.open ? Math.sin(since / D.open * Math.PI / 2) : empty ? 1 : 1 - Math.pow((since - D.open) / (D.close - D.open), 1.6);
    B.b.position.lerpVectors(B.shut, B.open, k);
  } else if (empty) B.b.position.lerp(B.open, clamp(since / 0.025, 0, 1));
  else if (B.held && !o) B.b.position.copy(B.shut); // 空仓时死了 / 重新发枪：没经过换弹动画，自己合上（待机动画里没有枪机这根轨道，不会自动复位）
  if (B.latch && (empty ? since > 0.025 : B.held && !o)) B.latch[0].quaternion.copy(B.latch[empty ? 1 : 2]);
  if (empty || !o) B.held = empty;
}
// 1.8.0 扣扳机的食指：别的枪开火动画里食指都会扣（15–23°），只有 AK 的原动画里手指一动不动，用程序补。沿手指自己的弯曲方向再弯一点；
// 连射时一直扣着，停火松开。vm.def.trigger = 食指三节骨骼名的开头。restore = 动画更新前先还原（动画值没变时 three 不会重写骨骼，不还原会越弯越多）
const _tgA = new V3(), _tgB = new V3(), _tgC = new V3(), _tgQ = new THREE.Quaternion(), _tgP = new THREE.Quaternion();
function trigRestore(vm) { const T = vm.trig; if (T && T.on) { T.b[1].quaternion.copy(T.q1); T.b[2].quaternion.copy(T.q2); if (T.t) T.t.quaternion.copy(T.qt); T.on = false; } }
function trigLayer(vm, w, since, dt) {
  if (!vm.def.trigger) return;
  const T = vm.trig || (vm.trig = { b: vm.def.trigger.map((n) => findBone(vm.scene, n)), q1: new THREE.Quaternion(), q2: new THREE.Quaternion(), t: vm.def.triggerPart && findBone(vm.scene, vm.def.triggerPart[0]), qt: new THREE.Quaternion(), k: 0, on: false });
  if (T.b.some((b) => !b)) return;
  T.k += ((since < 60 / w.rpm + 0.03 && !(vm.overlay && vm.overlay.name !== 'shoot') ? 1 : 0) - T.k) * (1 - Math.exp(-dt * 45));
  if (T.k < 0.01) return;
  const [b1, b2, b3] = T.b; T.q1.copy(b2.quaternion); T.q2.copy(b3.quaternion); T.on = true;
  if (T.t) { T.qt.copy(T.t.quaternion); T.t.rotateX(vm.def.triggerPart[1] * T.k); } // 扳机本身也往后转
  b1.updateWorldMatrix(true, true);
  _tgA.setFromMatrixPosition(b1.matrixWorld); _tgB.setFromMatrixPosition(b2.matrixWorld); _tgC.setFromMatrixPosition(b3.matrixWorld);
  _tgA.subVectors(_tgB, _tgA); _tgB.subVectors(_tgC, _tgB); _tgA.cross(_tgB); if (_tgA.lengthSq() < 1e-14) return; _tgA.normalize(); // 手指弯曲的转轴
  for (const [b, deg] of [[b2, 14], [b3, 9]]) { b.parent.getWorldQuaternion(_tgP); _tgB.copy(_tgA).applyQuaternion(_tgQ.copy(_tgP).invert()); b.quaternion.premultiply(_tgQ.setFromAxisAngle(_tgB, deg * Math.PI / 180 * T.k)); b.updateWorldMatrix(false, false); }
}
const _vmF = new V3();
function updateViewmodel(dt) {
  if (me.ads) fpCancelInspect();
  // 收枪阶段还显示旧枪；收完掏新枪
  if (FP.holsterT > 0) { FP.holsterT -= dt; if (FP.holsterT <= 0) drawWeapon(); }
  const shown = FP.holsterT > 0 && FP.shown != null ? FP.shown : me.weapon;
  FP.shownNow = shown; // 1.7.2：收枪那 0.13 秒画的是旧枪，手臂同步也要跟旧枪（原来跟 me.weapon = 新枪 → 旧枪往下收、手臂停在原地）
  const w = WEAPONS[shown], vm = FP.vms[shown];
  const now = performance.now() / 1000;
  FP.vms.forEach((v, i) => { v.holder.visible = i === shown; if (i !== shown) { v.flash.visible = false; if (v.flame) v.flame.visible = false; } });
  // 动作层：待机/走路按速度混合；开火/换弹/掏枪盖在上面
  const hs = me.onGround ? Math.hypot(me.vel.x, me.vel.z) : 0;
  const walkW = clamp(hs / 3.5, 0, 1) * (1 - me.adsT * 0.85);
  let ow = 0;
  if (vm.overlay) {
    const a = vm.overlay.a, dur = vm.overlay.end || a.getClip().duration;
    if (!a.isRunning() || vm.overlay.cut || a.time >= dur - 0.0001) {
      vm.overlay.fadeT = (vm.overlay.fadeT || 0) + dt;
      ow = Math.max(0, 1 - vm.overlay.fadeT / (vm.overlay.fade || (vm.overlay.name === 'charge' ? 0.2 : 0.12)));
      if (ow <= 0) { vm.overlay.a.stop(); vm.overlay = null; }
    } else ow = 1;
    // 拉栓那段是从换弹动画中间截的，起始姿势和待机不一样：淡入，别一下跳过去
    if (vm.overlay && vm.overlay.fadeIn != null) { vm.overlay.fadeIn += dt; ow = Math.min(ow, vm.overlay.fadeIn / 0.22); }
    if (vm.overlay && vm.overlay.ins) { // 检视：按表来回放换弹动画的一段，手只在 h 那一段时间里离开护木
      const o = vm.overlay; if (FP.inspectT > 0) o.tI = (FP.inspectDur || 0) - FP.inspectT + dt;
      if (!(FP.inspectT > dt) && !o.cut) { o.cut = true; o.fade = 0.16; }
      const h = o.ins.h; ow *= smooth01((o.tI - h[0]) / (h[1] - h[0])) * (1 - smooth01((o.tI - h[2]) / (h[3] - h[2])));
      o.a.time = insTime(o.ins.at, o.tI);
      if (vm.magRounds === undefined) vm.magRounds = vm.scene.getObjectByName('ak_rounds') || null;
      if (vm.magRounds) vm.magRounds.visible = me.ammo[shown].mag > 0; // 打空了再检视：弹匣是空的
    }
  }
  const iq = vm.insOut ? (vm.insOut.w = Math.max(0, vm.insOut.w - dt / 0.1)) : 0; // 检视途中开火 / 换弹：还剩多少检视姿势
  if (vm.insOut) { if (iq > 0) vm.insOut.a.setEffectiveWeight(iq); else { vm.insOut.a.stop(); vm.insOut = null; } }
  // The HK source is a single-shot showcase. Limit its baked roll while the game adds recoil.
  if (vm.def.hk && vm.overlay?.name === 'shoot') ow *= .43 - .2 * me.adsT;
  if (vm.overlay) vm.overlay.a.setEffectiveWeight(ow * (1 - iq));
  // HK416 进入瞄准时让跑姿与偏移同步淡出，保留原冲刺状态和开火门限。
  const sprintPoseT = shown === 7 && w.id === 'ar15' ? me.sprintT * (1 - me.adsT) : me.sprintT;
  const runW = vm.actions.run ? sprintPoseT : 0; // 有冲刺动画的枪用动画，没有的用程序姿势
  vm.actions.walk.setEffectiveWeight(walkW * (1 - ow) * (1 - runW) * (1 - iq));
  vm.actions.idle.setEffectiveWeight((1 - walkW) * (1 - ow) * (1 - runW) * (1 - iq));
  vm.actions.walk.setEffectiveTimeScale(clamp(hs / 4, 0.6, 1.4));
  if (vm.actions.run) { vm.actions.run.setEffectiveWeight(runW * (1 - ow) * (1 - iq)); vm.actions.run.setEffectiveTimeScale(clamp(hs / 7, 0.8, 1.3)); }
  trigRestore(vm);
  vm.mixer.update(w.melee && now < (FP.hitStopUntil || 0) ? 0 : dt); // 1.8.x：刀砍中时动作定格一下（hit-stop）
  boltLayer(vm, shown, now - (me.lastShotAt || 0)); trigLayer(vm, w, now - (me.lastShotAt || 0), dt);
  // 换弹时旧弹匣直接掉出画面（原动画是战术换弹：旧弹匣挂在枪下、左手再拿着新弹匣，画面里同时有两个弹匣）
  const MH = vm.def.magHide;
  if (MH && vm.overlay && vm.overlay.name === MH.clip) {
    const t = vm.overlay.a.time - MH.t0;
    if (t > 0) for (const b of (vm.magHideBones = vm.magHideBones || MH.bones.map((n) => findBone(vm.scene, n)).filter(Boolean))) {
      if (t < MH.fall) b.position.addScaledVector(_mhDir.fromArray(MH.dir), 4.9 * t * t); else b.scale.setScalar(0);
    }
  }

  // 位置：开镜对准 + 后坐 + 晃动 + 程序动作（掏枪、检视）
  me.recoil = Math.max(0, me.recoil - dt * 10);
  // 甩枪（1.7.6）：按转视角的角速度，枪落后一点；弹簧跟过去，停下时略微甩过头再回正。开镜时只剩四分之一
  const idt = 1 / Math.max(dt, 1 / 240), swk = 1 - 0.75 * me.adsT;
  const ek = vm.def.adsEye && !w.scope ? me.adsT : 0, nk = 1 - ek; // 1.8.0：开镜时后坐 / 甩枪从“绕枪身中部”挪到“绕眼睛”的比例（见 adsEyeRecoil）
  FP.lookVX += (FP.lookAX * idt - FP.lookVX) * Math.min(1, dt * 30); FP.lookVY += (FP.lookAY * idt - FP.lookVY) * Math.min(1, dt * 30);
  FP.lookAX = FP.lookAY = 0;
  vmSpring(FP, 'swayX', clamp(FP.lookVX * 0.0065, -0.055, 0.055) * swk, 15, 0.5, dt);
  vmSpring(FP, 'swayY', clamp(FP.lookVY * 0.0065, -0.055, 0.055) * swk, 15, 0.5, dt);
  vmSpring(FP, 'kY', 0, 18, 0.5, dt); vmSpring(FP, 'kL', 0, 16, 0.5, dt); // 后坐层：左右甩、歪
  if (FP.climbW !== shown) { FP.climbW = shown; FP.climb = 0; } // 切枪：连射抬高不带到新枪上
  const sinceShot = now - (me.lastShotAt || 0);
  if (sinceShot > 0.12 || sinceShot < 0) FP.climb *= Math.exp(-dt * 6); // 停火 0.12 秒后慢慢落回（时钟往回跳也照常落回）
  vmSpring(FP, 'ldG', me.landDip || 0, 11, 0.4, dt); // 落地：枪比镜头晚一点点沉到底、再弹一下
  // 后坐弹簧：枪往后撞、枪口上扬，然后弹回
  // 1.5.18 拆成 ≤ 4 毫秒的小步：原来整帧一步，帧率低于约 20（阻尼 × dt > 1）时一帧就把速度吃光，盲狙那记大踢看不见
  for (let n = Math.min(40, Math.ceil(dt / 0.004)), h = dt / Math.max(1, n); n > 0; n--) {
    me.kickZV += (-320 * me.kickZ - 24 * me.kickZV) * h; me.kickZ += me.kickZV * h;
    me.kickRV += (-280 * me.kickR - 22 * me.kickRV) * h; me.kickR += me.kickRV * h;
  }
  const sp = vm.actions.run ? sprintPoseT * 0.25 : vm.def.sprintPose ? 0 : sprintPoseT; // 程序冲刺姿势的强度（手枪用自己的冲刺姿势）
  const sl = me.slideT > 0 ? Math.min(1, me.slideT * 6, (SLIDE_TIME - me.slideT) * 8) : 0;
  const strafe = me.vel.x * Math.cos(me.yaw) - me.vel.z * Math.sin(me.yaw);
  FP.raise = Math.max(0, FP.raise - dt / FP.raiseDur);
  // 收枪 / 掏枪的程序动作：dA = 枪离开的程度（1 = 收到画面外，负数 = 到位时往上冲过头一点再回来）
  let dA = 0;
  if (FP.holsterT > 0) { const h = 1 - FP.holsterT / (FP.holsterDur || HOLSTER_T), f = FP.holsterFrom || 0; dA = f + (1 - f) * h * h; }
  else if (FP.drawT != null && FP.drawT < 1) {
    FP.drawT = Math.min(1, FP.drawT + dt / (FP.drawDur || RAISE_T));
    const t = FP.drawT - 1, c1 = 1.5;
    dA = -(1 + (c1 + 1) * t * t * t + c1 * t * t) + 1; // easeOutBack 的反面
  }
  FP.lastDA = dA;
  FP.inspectT = Math.max(0, FP.inspectT - dt);
  const iKeys = VM_INS[shown] ? VM_INS[shown].keys : vm.def.inspectKeys, IK0 = iKeys && FP.inspectT > 0 ? inspectPose(iKeys, (FP.inspectDur || 1.8) - FP.inspectT) : null;
  if (IK0) { FP.ikL = IK0; FP.ikW = 1; } else if (FP.ikW > 0) FP.ikW = Math.max(0, FP.ikW - dt / 0.14); // 检视被打断：歪着的枪 0.14 秒内摆正，不是一帧跳回来
  const IK = IK0 || (FP.ikW > 0 && FP.ikL ? FP.ikL.map((v) => v * FP.ikW * FP.ikW * (3 - 2 * FP.ikW)) : null);
  const ins = FP.inspectT > 0 && !IK ? Math.sin(Math.PI * (1 - FP.inspectT / (FP.inspectDur || 1.8))) : 0;
  const SP = !vm.actions.run && vm.def.sprintPose, spP = SP ? sprintPoseT : 0;
  const kp = new V3(), kr = new V3(); // 刀的挥砍都用模型自带动画，这里不再叠加程序动作
  const p = new V3().lerp(vm.def.ads, w.scope ? me.adsT * 0.3 : me.adsT).add(kp);
  p.z += me.kickZ * 0.03 * nk;
  p.y -= me.crouchT * 0.008 + FP.raise * FP.raise * 0.25 - me.landDip * 0.05 * nk; // nk：1.8.0 夜间，adsEye 的枪开镜时落地这点平移不要（镜头本身已经在沉）
  p.y -= dA * 0.2; p.x += dA * 0.05; p.z += dA * 0.05;
  p.x -= sl * 0.03 - sp * 0.01; p.y -= sp * 0.02 + sl * 0.02;
  if (vm.actions.run) { p.x += sprintPoseT * 0.03; p.y -= sprintPoseT * 0.035; } // 冲刺动画里枪举得偏高，往右下收一点，少挡视线
  const bobK = clamp(hs / 6, 0, 1.3) * sprintPoseT;
  p.x += Math.sin(me.bob) * 0.022 * bobK; p.y += Math.abs(Math.cos(me.bob)) * 0.022 * bobK;
  const bobR = Math.sin(me.bob) * bobK; // 1.7.6：冲刺晃动带一点转动（左右摆时枪口跟着偏、歪），不只是平移
  if (w.scope) p.y -= me.adsT * 0.05;
  p.x -= ins * 0.02; p.y += ins * 0.04; p.z -= ins * 0.06;
  if (IK) { p.x += IK[0]; p.y += IK[1]; p.z += IK[2]; }
  if (SP) { p.x += SP.p[0] * spP; p.y += SP.p[1] * spP; p.z += SP.p[2] * spP; }
  // 跳跃 / 攀爬：起跳时枪被惯性往下一甩再弹回；空中枪口微微上扬、往身前收；攀爬时枪压到画面下方（手去撑边沿）
  if (me.jumpKick) { FP.jyV = (FP.jyV || 0) - 0.55; me.jumpKick = 0; }
  FP.jyV = (FP.jyV || 0) + (-180 * (FP.jy || 0) - 15 * (FP.jyV || 0)) * dt; FP.jy = (FP.jy || 0) + FP.jyV * dt;
  FP.airT = (FP.airT || 0) + ((me.onGround || me.mantle ? 0 : 1) - (FP.airT || 0)) * Math.min(1, dt * 9);
  const mk = me.mantle ? Math.sin(Math.PI * clamp(me.mantle.t / me.mantle.dur, 0, 1)) : 0;
  const airK = FP.airT * (1 - me.adsT * 0.7);
  p.y += (FP.jy * 0.06 + airK * 0.008) * nk - mk * 0.16; p.z += airK * 0.01; p.x += mk * 0.04; // nk：1.8.0 夜间，adsEye 的枪开镜时跳跃这点上下平移不要（同上）
  // 腰射姿势（使命召唤式）：枪放在画面右下，枪口往里斜指向准星，能看到枪的右侧面；开镜时逐渐回到正中
  // 走跑惯性（1.7.6）：枪跟不上身体的加速度——起步时往后坐、枪口上翘，急停时往前一冲、枪口点一下；横移时往反方向落后、歪一点。开镜时只留两成
  const fwdV = -me.vel.x * Math.sin(me.yaw) - me.vel.z * Math.cos(me.yaw);
  if (!me.alive) { FP.inX = strafe; FP.inZ = fwdV; FP.inXV = FP.inZV = 0; } // 死了 / 复活瞬移：速度一下变了不算“惯性”，别让枪猛甩一下
  vmSpring(FP, 'inX', strafe, 10, 0.5, dt); vmSpring(FP, 'inZ', fwdV, 10, 0.5, dt);
  const ink = (1 - 0.8 * me.adsT) * (vm.def.melee ? 0.5 : 1), lagX = clamp(FP.inX - strafe, -4, 4) * ink, lagZ = clamp(FP.inZ - fwdV, -4, 4) * ink;
  // 贴墙收枪（1.7.6）：准星方向一臂之内有墙，枪往回收、压低成戒备姿势（只是画面，子弹照旧从眼睛打出去）；开镜时基本不收
  const reach = vm.def.melee ? 0 : w.scope ? 1.0 : w.secondary ? 0.55 : 0.8;
  const wd = reach ? raycastWorld(camera.position, _vmF.set(0, 0, -1).applyQuaternion(camera.quaternion), reach + 0.05).dist : 9;
  vmSpring(FP, 'wall', clamp((reach - wd) / (reach * 0.5), 0, 1), 12, 0.9, dt);
  const wk = clamp(FP.wall, 0, 1.05) * (1 - 0.85 * me.adsT);
  // 开镜甩入（1.7.6）：开镜 / 收镜的过程中枪歪一下、往下走个小弧再到位（两头都是 0，开镜准星对位不受影响）
  FP.adsDir += ((me.ads ? 1 : -1) - FP.adsDir) * Math.min(1, dt * 14);
  const adsC = vm.def.melee ? 0 : Math.sin(Math.PI * clamp(me.adsLin || 0, 0, 1)) * (w.scope ? 0.5 : 1), adsD = FP.adsDir > 0 ? FP.adsDir : 0.6 * FP.adsDir; // adsD 连续变化：开镜按一下马上松开，歪的方向是慢慢反过来的，不会一帧跳过去
  p.x += (lagX * 0.003 - FP.swayX * 0.25 - wk * 0.006) * nk; // 1.8.0 夜间：开镜时这些上下左右平移也去掉（平移会让近处照门比远处准星走得多，前后错开）
  p.y += (FP.swayY * 0.25 + FP.climb * 0.1 + FP.ldG * 0.25 - lagZ * 0.0012 - wk * 0.05) * nk - adsC * 0.006 * Math.abs(adsD);
  p.z += FP.climb * 0.12 * nk - lagZ * 0.0025 + wk * 0.06;
  const HP = vm.def.hip || HIP_DEF, hk = (1 - me.adsT) * (vm.def.melee ? 0 : 1);
  p.x += HP.p[0] * hk; p.y += HP.p[1] * hk; p.z += HP.p[2] * hk;
  FP.root.position.copy(p);
  const ir = IK ? [IK[3], IK[4], IK[5]] : [0, 0, 0], sr = SP ? [SP.r[0] * spP, SP.r[1] * spP, SP.r[2] * spP] : [0, 0, 0];
  _aeM[0] = FP.jy * 0.35 + airK * 0.05 + FP.ldG * 1.2 - lagZ * 0.008 - wk * 0.55; _aeM[1] = -lagX * 0.007 + wk * 0.1; _aeM[2] = airK * 0.04 - lagX * 0.009 + wk * 0.12; // 1.8.0 夜间：移动这几层的转动（开镜时按 ek 交给 adsEyeRecoil 绕眼睛转）
  FP.root.rotation.set((me.kickR * 0.012 + FP.swayY) * nk - FP.raise * 0.5 + ins * 0.12 - sp * 0.16 + kr.x - dA * 0.55 + (FP.jy * 0.35 + airK * 0.05) * nk - mk * 0.5 + HP.r[0] * hk + ir[0] + sr[0],
    FP.swayX * nk + ins * 0.18 + sp * 0.5 + kr.y + dA * 0.3 + mk * 0.3 + HP.r[1] * hk + ir[1] + sr[1],
    -FP.swayX * 0.5 * nk + ins * 0.75 + sp * 0.3 + sl * 0.3 - strafe * 0.006 * (1 - me.adsT) + kr.z + dA * 0.6 + airK * 0.04 * nk + mk * 0.35 + HP.r[2] * hk + ir[2] + sr[2]);
  FP.root.rotation.x += (FP.climb + FP.ldG * 1.2 - lagZ * 0.008 - wk * 0.55) * nk;
  FP.root.rotation.y += (FP.kY - lagX * 0.007 + wk * 0.1) * nk - bobR * 0.03;
  FP.root.rotation.z += bobR * 0.04 + (FP.kL - lagX * 0.009 + wk * 0.12) * nk + adsC * 0.06 * adsD;
  if (vm.def.slideBone) vmSlide(vm, IK ? IK[6] : 0); // 验膛：套筒往后拉一点
  if (vm.adsCut) { const on = me.adsT > 0.35; if (vm.adsCutOn !== on) { vm.adsCutOn = on; for (const c of vm.adsCut) c.o.geometry.setIndex(on ? c.cut : c.full); } }
  // 旋转绕着枪身中部转（而不是绕着眼睛），检视/掏枪时枪不会甩到脸上
  const piv = new V3(0.08, -0.12, -0.35);
  FP.root.position.add(piv).sub(piv.applyEuler(FP.root.rotation));
  // 腰射整体挪位：绕眼睛转 [俯仰, 偏航]（弧度）。画面里整把枪平移、握法和角度看着不变，用来把枪口放到准星右下方合适的地方
  if (HP.eye && hk > 0) { const qe = new THREE.Quaternion().setFromEuler(new THREE.Euler(HP.eye[0] * hk, HP.eye[1] * hk, 0, 'YXZ')); FP.root.quaternion.premultiply(qe); FP.root.position.applyQuaternion(qe); }
  relLayer(vm, shown, ow, IK, dt);
  // 开镜时把枪转正（绕准星所在的视线转，准星不跑位）
  if (vm.gunBone && !vm.adsFixLive && me.adsT === 0 && hs < 0.1 && !vm.overlay && FP.raise === 0 && !(FP.holsterT > 0) && !(FP.drawT < 1) && FP.inspectT === 0 && me.sprintT < 0.01 && me.onGround) {
    if ((vm.idleT = (vm.idleT || 0) + dt) > 0.3) { computeAdsFix(vm); vm.adsFixLive = true; alignRedDot(vm); alignIrons(vm); }
  }
  else if (vm.gunBone && !vm.adsFixLive && me.adsT > 0 && !vm.def.adsTilt && vm.actions && vm.actions.idle) calibrateStill(vm); // 1.5.3：还没站着校准过就开镜（刚掏枪马上按右键）：临时摆成待机姿势当场校准，红点 / 准星不会歪
  if (vm.adsFix && me.adsT > 0) {
    const qf = new THREE.Quaternion().slerp(vm.adsFix, me.adsT), P = new V3(0, 0, -(vm.def.adsPivot || 0.5));
    FP.root.quaternion.premultiply(qf);
    FP.root.position.sub(P).applyQuaternion(qf).add(P);
  }
  // 机瞄开镜（使命召唤式）：整把枪沿视线往前推，机匣、护木、托枪的手都变小，准星缺口还在视线上
  if (vm.def.adsPush) FP.root.position.z -= vm.def.adsPush * me.adsT;
  if (ek > 0) adsEyeRecoil(ek); // 1.8.0：开镜后坐 / 甩枪绕眼睛（在开镜对准之后、开镜呼吸之前）
  if (vm.def.adsTilt && me.adsT > 0) vmTiltGun(vm, -vm.def.adsTilt * me.adsT);
  if (vm.ironRef && vm.adsFixLive && me.adsT > 0 && !w.scope) adsBreath(vm, hs, dt);
  // 1.7.9：腰射时的手和枪视野按设置（默认 65，跟以前一样）；开镜过渡到这把枪校准好的值（带镜的枪开镜时枪模也跟着放大一点，使命召唤的开镜手感）——
  // 瞄具、准星都是按那个值对准屏幕中心的，所以开镜时不管设置是多少都回到它
  const hipVf = clamp(+settings.vmFov || 65, 50, 80), vf = hipVf + ((vm.def.adsVmFov || 65) - hipVf) * me.adsT;
  if (Math.abs(vmCam.fov - vf) > 0.01) { vmCam.fov = vf; vmCam.updateProjectionMatrix(); }
  FP.root.visible = me.alive && !scopeReady(w);
  if (vm.def.redDot || vm.def.lens) updateRedDot(vm);
  vm.flash.visible = now < flashUntil;
  const sup = w.sound === 'sup_rifle'; // 消音器：只有很小的一点火，没有侧面火舌
  if (vm.flame) vm.flame.visible = vm.flash.visible && !sup;
  if (vm.flash.visible && vm.flashBase) {
    // 只亮两帧：第一帧最亮最大，第二帧缩小变暗（真枪口焰就是一闪，拖长了像喷火）
    const second = now - (flashUntil - FLASH_T) > 0.018;
    if (vm.flashShot !== flashUntil) { // 每一枪换一张图、一个角度和大小，开镜时火焰小一点（不挡视线）
      vm.flashShot = flashUntil;
      vm.flashK = rand(0.8, 1.2) * (1 - 0.35 * me.adsT);
      muzzleMat.map = muzzleTexes[(Math.random() * muzzleTexes.length) | 0];
      vm.flash.material.rotation = Math.random() * Math.PI * 2;
      if (vm.flame) {
        vm.flameMat.map = flameTexes[(Math.random() * flameTexes.length) | 0];
        const big = w.id === 'pistol' ? 1.35 : w.scope ? 1.4 : 1; // 沙鹰、狙击的火舌更长更粗
        vm.flame.scale.set(vm.flameBase * rand(1.0, 1.6) * big * (1 - 0.5 * me.adsT), vm.flameBase * rand(0.9, 1.3) * big, vm.flameBase * rand(0.9, 1.3) * big);
        vm.flame.children[0].rotation.x = Math.random() * Math.PI; vm.flame.children[1].rotation.x = vm.flame.children[0].rotation.x + Math.PI / 2;
      }
    }
    vm.flash.scale.setScalar(vm.flashBase * vm.flashK * (second ? 0.6 : 1));
    muzzleMat.opacity = second ? 0.45 : 0.85;
    if (vm.flameMat) vm.flameMat.opacity = second ? 0.35 : 0.9;
  }
}

// 开镜时只把枪（连同弹匣）绕握把转一个角度：整套手臂先抬头 adsTilt，枪再低头同样的角度回到水平——
// 枪还是平的，前臂相对视线往下压，不会一整截袖子挡在准星后面（9mm 手枪的模型前臂和枪管几乎在一条线上）
// 关键帧插值（缓入缓出），返回 [x, y, z, 俯仰, 偏航, 侧倾, 套筒]
function inspectPose(keys, t) {
  let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], u = clamp((t - a[0]) / Math.max(1e-4, b[0] - a[0]), 0, 1), e = u * u * (3 - 2 * u);
  const out = []; for (let k = 1; k < 8; k++) out.push(a[k] + (b[k] - a[k]) * e); return out;
}
// 套筒骨骼沿后坐方向挪一段（动画里没有这根骨骼的轨道时，以第一次见到的位置为基准，免得越挪越远）
function vmSlide(vm, amt) {
  if (!vm.slide) { let b = null; vm.scene.traverse((o) => { if (!b && o.isBone && o.name.startsWith(vm.def.slideBone)) b = o; }); vm.slide = { b, d: new V3(...vm.def.slideDir).normalize(), base: b && b.position.clone(), last: 0 }; }
  const S = vm.slide; if (!S.b) return;
  const animated = vm.mixer._actions.some((a) => a.isRunning() && a.getClip().tracks.some((t) => t.name === S.b.name + '.position'));
  if (!animated) S.b.position.copy(S.base);
  if (amt) S.b.position.addScaledVector(S.d, amt);
}
const _tq = new THREE.Quaternion(), _tq2 = new THREE.Quaternion(), _tv = new V3(), _tX = new V3(1, 0, 0);
function vmTiltGun(vm, ang) {
  if (!vm.tiltBones) {
    const find = (n) => { let b = null; vm.scene.traverse((o) => { if (!b && o.isBone && o.name.startsWith(n)) b = o; }); return b; };
    const g = find(vm.def.bone); vm.tiltBones = { g, extra: (vm.def.tiltWith || []).map(find).filter((b) => b && b.parent === g.parent) };
  }
  const { g, extra } = vm.tiltBones; if (!g) return;
  FP.root.updateMatrixWorld(true);
  g.parent.getWorldQuaternion(_tq2);
  _tq.setFromAxisAngle(_tX, ang).premultiply(_tq2.clone().invert()).multiply(_tq2); // 镜头坐标的“低头”换算到骨骼父节点坐标
  for (const b of [g, ...extra]) {
    if (b !== g) b.position.sub(g.position).applyQuaternion(_tq).add(g.position);
    b.quaternion.premultiply(_tq);
  }
}

// ---------- 第三人称：真人士兵 ----------
const GUN_GRIP = [
  { grip: new V3(0, -0.055, 0.115), fore: new V3(-0.01, 0.0, -0.13), muzzle: new V3(0, 0.06, -0.45) },   // 步枪
  { grip: new V3(0, -0.045, 0.2), fore: new V3(-0.01, -0.02, -0.06), muzzle: new V3(0, 0.02, -0.62) },    // 狙击
];
// 第三人称手里的枪：直接复用第一人称模型（同一把枪、同一套待机动作），只把第一人称的手臂藏起来。
// 摆放方式也和第一人称一样——以“眼睛”为原点，所以对手端枪的样子就是他自己屏幕上看到的样子
// scale：第一人称模型有的比真枪大（AK 模型长 1.38 m，真枪 0.94 m），第三人称按真实尺寸缩回去
// grip：右手腕在“胸口枢轴”坐标里的位置（枪会整体平移，让第一人称右手腕落在这里）；lOff：左手腕再挪一点，让手掌托住护木
const ZERO3 = new V3();
// 左手手指往掌心弯（动画里左手是张开的，握护木时要合拢）
const _cq = new THREE.Quaternion();
function curlFingers(list, amt) {
  if (!list || !amt) return;
  for (const [bone, k, ax] of list) bone.quaternion.multiply(_cq.setFromAxisAngle(ax || window.__curlAxis || CURL_AXIS, amt * k));
}
const CURL_AXIS = new V3(0, 0, 1);
const TP_GUN_SPEC = [
  { mats: ['ak74m'], hands: ['Hand_R_', 'Hand_L_'], scale: 0.68, grip: new V3(0.15, -0.08, -0.2), lOff: new V3(0, -0.025, 0.02),
    supportDir: new V3(.054,.021,-.088).normalize() },
  { mats: ['sniper'], hands: ['R_wrist_', 'L_wrist_'], scale: 0.9, // 1.7.1 新狙击是真实尺寸（全长约 1.3 米），第三人称缩到约 1.2 米
    grip: new V3(0.15, -0.08, -0.2), lOff: new V3(0, -0.01, 0.02),
    supportWrist: new V3(.051,-.073,-.447), supportDir: new V3(.081,.018,-.071).normalize() },
  null,
  { mats: ['Slot_1', 'slot_2', 'slot_3'], hands: ['hand_r', 'hand_l'], scale: 1, grip: new V3(0.15, -0.08, -0.22), lOff: new V3(0, -0.05, 0.02), rOff: new V3(0, -0.06, 0.02),
    supportWrist: new V3(.051,-.111,-.359), supportDir: new V3(.053,.024,-.091).normalize() }, // 3：MP7A1
  { mats: ['MainBody', 'Slide', 'Magazine', 'Bullet'], hideBones: ['Magazine_2_'], hands: ['DEF-handR', 'DEF-handL'], scale: 1, grip: new V3(0.1, -0.05, -0.4), lOff: new V3(-0.02, -0.02, 0.03) },
  { mats: ['RD_oxide','RD_grind','RD_honed','RD_steel','RD_ceramic','RD_grip','RD_brass','RD_etch'], hands: ['hand_r', null], scale: 1, grip: new V3(0.2, -0.3, -0.25), lGuard: new V3(-0.06, -0.22, -0.26), lCurl: 1.3 }, // 山脊
  null, // 6：已删除的 9mm，载入时指向沙鹰那份
  { mats: ['HK416_receiver','HK416_trim','HK416_rounds','HK416_holo','HK416_lens','HK416_ink'], hands: ['mixamorig2RightHand_', 'mixamorig2LeftHand_'], scale: 1, grip: new V3(.15,-.08,-.2), lOff: new V3(0,-.025,.02),
    supportWrist: new V3(.073,-.051,-.419), supportDir: new V3(.075,.016,-.079).normalize() },
  { mats: ['UZI', 'UZI Magazine and Bullet'], hands: ['DEF-handR', 'DEF-handL'], scale: 1, grip: new V3(0.12, -0.06, -0.3), lOff: new V3(-0.02, -0.02, 0.03) }, // 8：UZI
  { mats: ['Vector_D'], hands: ['RightHand1_', 'LeftHand1_'], scale: 1, grip: new V3(0.15, -0.08, -0.2), lOff: new V3(0, -0.025, 0.02) }, // 9：Vector
  null, // 10
  { mats: [], hands: [null, null], scale: 1, grip: new V3(0.2, -0.3, -0.25), lGuard: new V3(-0.06, -0.22, -0.26), lCurl: 1.3 }, // 11：蝴蝶刀
];
function makeTPGun(wi) {
  const vm = FP.vms[wi], spec = TP_GUN_SPEC[wi];
  const sc = SkeletonUtils.clone(vm.scene);
  const holder = new THREE.Group(); holder.rotation.y = Math.PI; holder.add(sc); // 和第一人称一样：模型朝 +Z，转成朝 -Z
  let flash = null;
  sc.traverse((o) => {
    if (o.isSprite) { flash = o; o.visible = false; return; }
    if (!o.isMesh) return;
    if (ADS_GEO0.has(o.geometry)) o.geometry = ADS_GEO0.get(o.geometry);
    const keep = spec.mats.includes(o.material.name) && !o.userData.vmHidden;
    o.visible = keep; o.castShadow = keep; o.receiveShadow = keep; o.frustumCulled = false;
    // 没有金属度贴图、整块标成纯金属的材质（Vector）：第一人称靠专门的反射环境撑着，放到世界里没有漫反射 → 一团黑。第三人称换一份半金属的
    if (keep && o.material.metalness > 0.9 && !o.material.metalnessMap) { o.material = o.material.clone(); o.material.metalness = 0.45; }
  });
  holder.scale.setScalar(spec.scale);
  const mixer = new THREE.AnimationMixer(sc);
  if (vm.actions.idle) {
    let clip = vm.actions.idle.getClip();
    if (spec.hideBones) { // 换弹用的备用弹匣（和枪是同一块网格）：第三人称把那根骨骼缩没
      clip = clip.clone(); clip.tracks = clip.tracks.filter((t) => !spec.hideBones.some((n) => t.name.startsWith(n)));
      sc.traverse((o) => { if (o.isBone && spec.hideBones.some((n) => o.name.startsWith(n))) o.scale.setScalar(1e-4); });
    }
    mixer.clipAction(clip).play();
  }
  mixer.update(0.01);
  // 第一人称模型在镜头后面藏了备用弹匣（换弹动画用），第三人称会飘在空中：整块网格中心在眼睛后面的就藏掉
  const tmp = new THREE.Group(); tmp.add(holder); tmp.updateMatrixWorld(true);
  const v = new V3();
  sc.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (o.isSkinnedMesh) o.skeleton.update();
    const box = new THREE.Box3(), pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) { v.fromBufferAttribute(pos, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, v); box.expandByPoint(v.applyMatrix4(o.matrixWorld)); }
    if (box.getCenter(v).z > -0.05) { o.visible = false; o.castShadow = false; }
  });
  const bone = (n) => { let b = null; if (n) sc.traverse((o) => { if (!b && o.isBone && o.name.startsWith(n)) b = o; }); return b; };
  const rHand = bone(spec.hands[0]), lHand = bone(spec.hands[1]);
  // 整把枪平移：让第一人称右手腕落到第三人称右手该在的位置
  if (rHand) { const r0 = rHand.getWorldPosition(new V3()); holder.position.copy(spec.grip).sub(r0); } // 先取位置再挪，getWorldPosition 会顺带刷新父节点
  // 枪托末端（最靠后的那圈顶点）：第三人称把它顶进右肩窝
  tmp.updateMatrixWorld(true);
  const pts = [];
  sc.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 2) { v.fromBufferAttribute(pos, i); if (o.isSkinnedMesh) o.applyBoneTransform(i, v); pts.push(v.applyMatrix4(o.matrixWorld).clone()); }
  });
  let butt = null;
  if (pts.length) {
    const zMax = Math.max(...pts.map((p) => p.z)), sel = pts.filter((p) => p.z > zMax - 0.02);
    butt = sel.reduce((a, p) => a.add(p), new V3()).divideScalar(sel.length); butt.z = zMax;
  }
  tmp.remove(holder);
  holder.visible = false;
  return { holder, sc, mixer, flash, rHand, lHand, spec, butt };
}
// ---------- 敌人识别：对手身上一圈红色轮廓光（菲涅尔边缘光），越远越亮；被墙挡住的部分本来就不画，不会透视 ----------
const ENEMY_HL = { uRim: { value: 0 }, uRimCol: { value: new THREE.Color(0xff2a1a) }, uFill: { value: 0.22 }, uDim: { value: 1 } }; // uFill：人物自身补光（按自身颜色提亮），站在阴影里也不会黑成一团
function enemyRimMat(m) {
  const n = m.clone();
  n.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = ENEMY_HL.uRim; sh.uniforms.uRimCol = ENEMY_HL.uRimCol; sh.uniforms.uFill = ENEMY_HL.uFill; sh.uniforms.uDim = ENEMY_HL.uDim;
    sh.fragmentShader = 'uniform float uRim; uniform vec3 uRimCol; uniform float uFill; uniform float uDim;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
      '#include <opaque_fragment>\n  gl_FragColor.rgb = gl_FragColor.rgb * uDim + diffuseColor.rgb * uFill;\n  { float fr = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0); gl_FragColor.rgb += uRimCol * (pow(fr, 2.6) * 1.5 + 0.05) * uRim; }');
  };
  n.customProgramCacheKey = () => 'enemyRim';
  return n;
}
// 只改第三人称衣装备份。两种配色、回放和受击检测复用同一份几何体。
const uniformShapes = new WeakMap();
function fitUniform(mesh) {
  const source = mesh.geometry, part = Number(mesh.name.split('_')[1]);
  if (!(part === 127 || (part >= 131 && part <= 149) || part === 157 || part === 159 || part === 161)) return;
  if (uniformShapes.has(source)) { mesh.geometry = uniformShapes.get(source); return; }
  const g = source.clone(), {position, skinIndex, skinWeight} = g.attributes;
  // 原始模型的绑定空间中腰带约在 y=9000，胸口约在 y=13200。
  // gear.glb 的扭转骨起点在关节中心。沿绑定姿势的骨轴加厚布料，不把袖口、膝盖纵向拉长。
  const sk = mesh.skeleton, inv = mesh.bindMatrix.clone().invert();
  const joint = name => {
    const i = sk.bones.findIndex(b => b.name.includes(name + '_'));
    if (i<0) return null;
    return new V3().setFromMatrixPosition(sk.boneInverses[i].clone().invert()).applyMatrix4(inv);
  };
  const segments = {};
  for (const side of ['L','R']) {
    for (const [start,end,amount] of [['Upperarm','ForearmTwist01',.245],['Forearm','Hand',.22],
      ['Thigh','CalfTwist01',.105],['Calf','Foot',.09]]) {
      const k = side + '_' + start, a = joint(k+'Twist01'), tip = joint(side+'_'+end);
      if (!a || !tip || tip.distanceToSquared(a)<1e-6) return;
      const axis = tip.sub(a);
      segments[k] = {a,axis,amount};
    }
  }
  const bones = sk.bones.map(b => segments[b.name.match(/[LR]_(Upperarm|Forearm|Thigh|Calf)/)?.[0]]);
  const p = new V3(), delta = new V3(), radial = new V3();
  for (let i=0; i<position.count; i++) {
    p.fromBufferAttribute(position,i);
    delta.set(0,0,0);
    let core = 1;
    for (let j=0; j<4; j++) {
      const seg = bones[skinIndex.getComponent(i,j)], w = skinWeight.getComponent(i,j);
      if (!seg || !w) continue;
      core -= w;
      const {a,axis,amount} = seg;
      radial.subVectors(p,a);
      const t = clamp(radial.dot(axis)/axis.lengthSq(),0,1);
      radial.addScaledVector(axis,-t);
      delta.addScaledVector(radial,w*amount);
    }
    const chest = ease3((p.y-9000)/4200);
    delta.x += p.x*core*(.045+.045*chest);
    delta.z += p.z*core*(.035+.03*chest);
    p.add(delta);
    position.setXYZ(i,p.x,p.y,p.z);
  }
  g.computeBoundingBox(); g.computeBoundingSphere();
  uniformShapes.set(source,g);
  mesh.geometry = g;
}
function makeRealSoldier(charId = 'inf', rim = true) {
  const ch = charById(charId);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const model = SkeletonUtils.clone(charScene(ch));
  applyFit(model, ch, Math.PI);
  body.add(model);
  model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (rim) o.material = Array.isArray(o.material) ? o.material.map(enemyRimMat) : enemyRimMat(o.material); } });
  const K = keyBones(model, ch.key);
  if (ch.file) { // 模型里有些小配件（臂章、头灯）不是蒙皮的，不跟骨骼走：挂到离它最近的那根骨头上
    model.updateMatrixWorld(true);
    const segs = [];
    model.traverse((o) => { if (o.isBone) for (const c of o.children) if (c.isBone) segs.push([o, o.getWorldPosition(new V3()), c.getWorldPosition(new V3())]); });
    const loose = [];
    model.traverse((o) => { if (!o.isMesh || o.isSkinnedMesh) return; let p = o.parent; while (p && !p.isBone) p = p.parent; if (!p) loose.push(o); });
    const ab = new V3(), cp = new V3();
    for (const o of loose) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const c = o.geometry.boundingBox.getCenter(new V3()).applyMatrix4(o.matrixWorld);
      let best = null, bd = Infinity;
      for (const [bn, a, b] of segs) {
        ab.subVectors(b, a); const t = clamp(cp.subVectors(c, a).dot(ab) / Math.max(ab.lengthSq(), 1e-8), 0, 1);
        const dd = cp.copy(a).addScaledVector(ab, t).distanceToSquared(c);
        if (dd < bd) { bd = dd; best = bn; }
      }
      if (best) best.attach(o);
    }
  }
  const bones = {
    hips: K.Hips, spine: K.Spine, spine1: K.Spine1, spine2: K.Spine2, neck: K.Neck, head: K.Head,
    lClav: K.LeftShoulder, rClav: K.RightShoulder,
    lArm: K.LeftArm, lFore: K.LeftForeArm, lHand: K.LeftHand,
    rArm: K.RightArm, rFore: K.RightForeArm, rHand: K.RightHand,
    lPalm: K.LeftHandMiddle1, rPalm: K.RightHandMiddle1,
    lKnuckle: K.LeftHandMiddle2, rKnuckle: K.RightHandMiddle2,
    lUp: K.LeftUpLeg, lLeg: K.LeftLeg, lFoot: K.LeftFoot,
    rUp: K.RightUpLeg, rLeg: K.RightLeg, rFoot: K.RightFoot,
  };
  const clips = charClips(ch);
  model.traverse(o => { if (o.isSkinnedMesh) fitUniform(o); });
  bones.spine1.position.multiplyScalar(1.08);
  bones.spine2.position.multiplyScalar(1.08);
  for (const side of ['l', 'r']) {
    bones[side + 'Arm'].position.multiplyScalar(1.125);
    bones[side + 'Fore'].position.multiplyScalar(1.11);
    bones[side + 'Hand'].position.multiplyScalar(1.17);
    bones[side + 'Leg'].position.multiplyScalar(1.035);
    bones[side + 'Foot'].position.multiplyScalar(1.035);
  }
  const footRest = [bones.lFoot, bones.rFoot].map(foot => foot.getWorldQuaternion(new THREE.Quaternion()));
  const fitY = model.position.y;
  const all = []; model.traverse((o) => { if (o.isBone) all.push([o, o.quaternion.clone()]); });
  // 握着的枪：挂在肩膀高度的枢轴上，随抬头低头转动
  const pivot = new THREE.Group(); pivot.position.set(0, 1.4, 0); body.add(pivot);
  const rifle = ASSETS.tpRifle.scene.clone(); rifle.position.set(0.16, -0.03, -0.39);
  const sniperW = new THREE.Group(); const sn = ASSETS.m24.scene.clone(); sn.rotation.y = Math.PI / 2; sniperW.add(sn); sniperW.position.set(0.16, -0.02, -0.5);
  pivot.add(rifle, sniperW);
  const flash = new THREE.Sprite(muzzleMat); flash.scale.set(0.5, 0.5, 1); flash.visible = false; pivot.add(flash);
  const tpGuns = FP.ready ? FP.vms.map((_, i) => makeTPGun(i)) : null;
  if (tpGuns) { rifle.visible = sniperW.visible = false; for (const g of tpGuns) pivot.add(g.holder); }
  scene.add(root);
  const mixer = new THREE.AnimationMixer(model), acts = {};
  for (const [k, n] of Object.entries(TP_ANIMS)) {
    const a = mixer.clipAction(clips[n]);
    a.enabled = true; a.setEffectiveWeight(0); a.play();
    if (k.startsWith('death')) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    else if (k !== 'idle' && k !== 'crouch_idle' && k !== 'jump') a.paused = true; // 步态动作由程序按移动距离推进
    acts[k] = a;
  }
  const lFingers = [];
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (const j of [1, 2, 3]) { const bn = K['LeftHand' + f + j]; if (bn) lFingers.push([bn, j === 1 ? 0.7 : 1]); }
  if (ch.file) { // 每套骨骼手指弯曲的轴不一样：按手掌的朝向算出来（往拇指那一侧弯）
    model.updateMatrixWorld(true);
    const P = (k) => K[k] && K[k].getWorldPosition(new V3());
    const h = P('LeftHand'), i1 = P('LeftHandIndex1'), p1 = P('LeftHandPinky1') || P('LeftHandRing1'), t1 = P('LeftHandThumb1'), m1 = P('LeftHandMiddle1');
    if (h && i1 && p1 && t1 && m1) {
      const dir = m1.clone().sub(h).normalize(), lat = i1.clone().sub(p1).normalize();
      let n = new V3().crossVectors(lat, dir).normalize();
      if (t1.clone().sub(h).dot(n) < 0) n.negate(); // 掌心朝拇指那边
      const axW = new V3().crossVectors(dir, n).normalize(); // 绕这个轴转，指尖往掌心走
      for (const it of lFingers) { const q = it[0].getWorldQuaternion(new THREE.Quaternion()).invert(); it[2] = axW.clone().applyQuaternion(q); }
    }
  }
  // 头的“正前方”在头骨自己坐标里是哪个方向（模型刚载入时人朝 -Z），站姿修正时用来把头转正
  model.updateMatrixWorld(true);
  const headInv = K.Head?.getWorldQuaternion(new THREE.Quaternion()).invert();
  const headFwd = headInv ? new V3(0, 0, -1).applyQuaternion(headInv) : null;
  const headUp = headInv ? new V3(0, 1, 0).applyQuaternion(headInv) : null;
  return { real: true, char: ch.id, headFwd, headUp, footRest, fitY, root, body, model, bones, all, pivot, guns: [rifle, sniperW], tpGuns, lFingers, flash, phase: 0, mixer, acts, vel: new V3(), air: 0, crouchW: 0, deathPlayed: null };
}
// 站着不动时的腿：双脚放到固定的战术站位（左脚在前、与肩同宽），髋部抬到双腿接近伸直，再用 IK 算腿。
// w = 待机动作的权重：走动时 w→0，回到动作原来的腿。脚掌朝向保持动作里的样子。
const STANCE_FEET = { l: [-0.175, -0.135], r: [0.18, 0.16], hips: [0.005, 0.048] }; // 身体坐标：x 右、z 后（米）
// 1.7.6 原地转身：站着转视角时上半身先转，下半身（root）不动；扭过 start（约 46°）或扭着停了 settleT 秒才转胯、脚一步一步挪过去；
// 一下甩过 max（约 66°）时下半身被拖着走。走动 / 跳 / 蹲时下半身很快跟上（走路动作本来就是相对面朝方向的）。
const TURN = { max: 1.15, start: 0.8, settle: 0.22, settleT: 0.6, speed: 7, minSpeed: 0.9, step: 0.085, stepT: 0.17, lift: 0.07 };
const UP3 = new V3(0, 1, 0);
// 1.7.6 起步 / 急停 / 变向时上身往加速度方向倾（起跑前倾、急停后仰、左右急转身子跟着歪），弹簧带一点回弹
function accelLean(m, dt, o) {
  if (!(dt > 0)) return;
  const b = m.bones, chain = [b.spine, b.spine1].filter(Boolean);
  const pv = m.prevVel || (m.prevVel = m.vel.clone());
  const acc = m.vel.clone().sub(pv).divideScalar(dt); pv.copy(m.vel); acc.y = 0;
  if (acc.length() > 20) acc.setLength(20);
  const tgt = o.alive && m.air < 0.5 ? acc.multiplyScalar(0.011 * (o.crouch ? 0.5 : 1)) : acc.set(0, 0, 0); // 每 m/s² 约 0.6°
  const lp = m.leanP || (m.leanP = new V3()), lv = m.leanV || (m.leanV = new V3()), w = 13, z = 0.55;
  lv.addScaledVector(tgt.sub(lp).multiplyScalar(w * w).addScaledVector(lv, -2 * z * w), Math.min(dt, 0.05)); lp.addScaledVector(lv, Math.min(dt, 0.05));
  if (lp.length() > 0.14) lp.setLength(0.14);
  const ang = lp.length(); if (ang < 1e-3 || !chain.length) return;
  const ax = new V3().crossVectors(UP3, lp).normalize();
  for (const bn of chain) rotateBoneWorld(bn, ax, ang / chain.length);
}
function turnInPlace(m, dt, o) {
  const lag = !!m.tpGuns && o.alive && (o === op || o === KC.g);
  const sp = Math.hypot(m.vel.x, m.vel.z);
  if (!lag || m.legYaw == null || o.pos.distanceToSquared(o.lastPos) > 4) { m.legYaw = o.yaw; m.turning = false; m.settleT = 0; }
  else {
    let d = angDiff(m.legYaw, o.yaw);
    if (sp > 0.5 || m.air > 0.3 || o.crouch) { m.legYaw += d * (1 - Math.exp(-dt * 12)); m.turning = false; m.settleT = 0; }
    else {
      if (Math.abs(d) > TURN.max) { m.legYaw = o.yaw - Math.sign(d) * TURN.max; d = Math.sign(d) * TURN.max; } // 甩得太猛：下半身被拖着转
      m.settleT = Math.abs(d) > TURN.settle ? m.settleT + dt : 0;
      if (Math.abs(d) > TURN.start || m.settleT > TURN.settleT) m.turning = true;
      if (m.turning) {
        let st = d * (1 - Math.exp(-dt * TURN.speed)) + Math.sign(d) * dt * TURN.minSpeed;
        if (Math.abs(st) > Math.abs(d)) st = d;
        m.legYaw += st;
        if (Math.abs(angDiff(m.legYaw, o.yaw)) < 0.02) { m.turning = false; m.settleT = 0; }
      }
    }
  }
  m.legYaw = angDiff(0, m.legYaw);
  m.root.rotation.y = m.legYaw;
  m.twist = angDiff(m.legYaw, o.yaw);
  (m.aimQ || (m.aimQ = new THREE.Quaternion())).setFromAxisAngle(UP3, o.yaw); // 上半身 / 枪朝的方向
  m.pivot.rotation.order = 'YXZ'; m.pivot.rotation.set(o.pitch || 0, m.twist, 0);
}
function legFix(m, w, dt = 0) {
  const b = m.bones;
  if (w < 0.01 || !b.hips || !b.lUp || !b.lLeg || !b.lFoot || !b.rUp || !b.rLeg || !b.rFoot) { m.feet = null; return; }
  const R = m.root, P = (bn) => bn.getWorldPosition(new V3()), rootY = R.getWorldPosition(new V3()).y;
  const lA = P(b.lFoot), rA = P(b.rFoot);
  const ankle = 0.164;
  { // 髋部朝向：两侧大腿根的连线转到“右边往后约 15°”，原动作侧身侧得太多
    const upW = new V3(0, 1, 0), pl = P(b.rUp).sub(P(b.lUp)); pl.y = 0;
    if (pl.lengthSq() > 1e-6) {
      pl.normalize();
      const want = new V3(1, 0, 0).applyQuaternion(R.quaternion).applyAxisAngle(upW, -0.26);
      rotateBoneWorld(b.hips, upW, Math.atan2(new V3().crossVectors(pl, want).y, pl.dot(want)) * w);
    }
  }
  const at = (xz) => R.localToWorld(new V3(xz[0], 0, xz[1])).setY(rootY + ankle);
  // 1.7.6 落脚：脚踩住地上的点不动（不再跟着身体原地滑着转）；离该站的位置超过 step 才抬脚迈一步，一次只迈一只
  const ry = R.rotation.y, want = { l: at(STANCE_FEET.l), r: at(STANCE_FEET.r) };
  let F = m.feet;
  if (!F || w < 0.5) F = m.feet = { l: { p: want.l.clone(), s: -1, y: ry, lift: 0 }, r: { p: want.r.clone(), s: -1, y: ry, lift: 0 } };
  if (F.l.s < 0 && F.r.s < 0 && dt > 0) {
    const el = F.l.p.distanceTo(want.l), er = F.r.p.distanceTo(want.r), k = el >= er ? 'l' : 'r';
    if (Math.max(el, er) > TURN.step) { const f = F[k]; f.s = 0; f.from = f.p.clone(); f.y0 = f.y; }
  }
  for (const k of ['l', 'r']) {
    const f = F[k];
    if (f.s >= 0) {
      f.s = Math.min(1, f.s + dt / TURN.stepT); const e = f.s * f.s * (3 - 2 * f.s);
      f.p.copy(f.from).lerp(want[k], e); f.lift = Math.sin(Math.PI * f.s) * TURN.lift; f.y = f.y0 + angDiff(f.y0, ry) * e;
      if (f.s >= 1) { f.s = -1; f.lift = 0; f.y = ry; }
    }
    f.p.y = rootY + ankle; // 贴地（上下楼时跟着走）
  }
  const tgt = { l: F.l.p.clone().setY(rootY + ankle + F.l.lift), r: F.r.p.clone().setY(rootY + ankle + F.r.lift) };
  const H = P(b.hips), hc = at(STANCE_FEET.hips), um = P(b.lUp).lerp(P(b.rUp), 0.5), dx = hc.x - um.x, dz = hc.z - um.z; // 用两侧大腿根的中点对位（有的骨架髋骨不在骨盆中心）
  // 给膝盖留出缓冲，左右脚都够得到地面。
  let dy = Infinity;
  for (const [up, leg, foot, t] of [[b.lUp, b.lLeg, b.lFoot, tgt.l], [b.rUp, b.rLeg, b.rFoot, tgt.r]]) {
    const u = P(up), Li = u.distanceTo(P(leg)) + P(leg).distanceTo(P(foot));
    const h = Math.hypot(u.x + dx - t.x, u.z + dz - t.z);
    dy = Math.min(dy, t.y + Math.sqrt(Math.max(0.01, (Li * 0.977) ** 2 - h * h)) - u.y);
  }
  const d = new V3(dx, dy, dz).multiplyScalar(w);
  b.hips.position.copy(b.hips.parent.worldToLocal(H.add(d))); b.hips.updateMatrixWorld(true);
  const fwd = new V3(0, 0, -1).applyQuaternion(R.quaternion), right = new V3(1, 0, 0).applyQuaternion(R.quaternion);
  for (const [up, leg, foot, clipPos, k, side] of [[b.lUp, b.lLeg, b.lFoot, lA, 'l', -1], [b.rUp, b.rLeg, b.rFoot, rA, 'r', 1]]) {
    const q = foot.getWorldQuaternion(new THREE.Quaternion()), t = clipPos.clone().lerp(tgt[k], w);
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(UP3, angDiff(ry, F[k].y) * w)); // 踩住的脚掌朝向也不跟着身体转
    // 膝盖朝前、略微外开（不沿用动作里内扣的膝盖）
    const pole = P(leg).lerp(P(up).add(t).multiplyScalar(0.5).addScaledVector(fwd, 0.8).addScaledVector(right, side * 0.15), w);
    twoBoneIK(up, leg, foot, t, pole);
    foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q)); foot.updateMatrixWorld(true);
  }
}
// 蹲姿的原地片段单膝跪地，移动片段却是半站。用同一髋高和交替支撑的短步过渡。
function crouchStep(m, speed) {
  const w = m.crouchW * (1 - m.air);
  if (w < .005) return;
  const b = m.bones, root = m.root;
  const right = new V3(1, 0, 0).applyQuaternion(root.quaternion);
  const fwd = new V3(0, 0, -1).applyQuaternion(root.quaternion);
  const move = clamp(speed / 1.1, 0, 1);
  const dir = m.vel.clone().setY(0).normalize().multiplyScalar(move);
  const P = bone => bone.getWorldPosition(new V3());
  const feet = [P(b.lFoot), P(b.rFoot)];
  const h = root.localToWorld(new V3(.018 * Math.sin(m.phase * Math.PI * 2) * move,
    .462 + .012 * Math.cos(m.phase * Math.PI * 4) * move, .115));
  b.hips.position.copy(b.hips.parent.worldToLocal(P(b.hips).lerp(h, w)));
  b.hips.updateMatrixWorld(true);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1, prefix = i ? 'r' : 'l';
    const upper = b[prefix+'Up'], knee = b[prefix+'Leg'], foot = b[prefix+'Foot'];
    const phase = (m.phase + i * .5) % 1;
    const swing = Math.max(0, 2 * phase - 1);
    const along = phase < .5 ? .25 - phase : -.25 + .5 * ease3(swing);
    const goal = root.localToWorld(new V3(side * .205, .13 + .075 * move * Math.sin(Math.PI * swing), side * .14))
      .addScaledVector(dir, along * 1.1);
    // 横移的收脚不能越过身体中线；向外迈步时也别拉成劈叉。
    const spread = goal.clone().sub(root.position).dot(right) * side;
    goal.addScaledVector(right, side * (clamp(spread, .092, .37) - spread));
    const pole = P(upper).addScaledVector(fwd, .62).addScaledVector(right, side * .36);
    const flat = root.quaternion.clone().multiply(m.footRest[i]);
    const q = foot.getWorldQuaternion(new THREE.Quaternion()).slerp(flat, w);
    twoBoneIK(upper, knee, foot, feet[i].lerp(goal, w), pole);
    foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
    foot.updateMatrixWorld(true);
  }
}
// 站姿修正：Mixamo 的持枪待机是侧身、后仰的，改成 CS:GO 式举枪戒备——
// 脊柱扶正（只略微前倾）、胸口转到左肩在前约 20°、头转回正前方并微微低下贴腮。走、跑、蹲时也一样（下半身照播动作）。
function stanceFix(m, o) {
  const b = m.bones; if (!b.spine || !b.spine2 || !b.neck || !b.lArm || !b.rArm) return;
  const wpn = WEAPONS[o.weapon] || WEAPONS[0];
  const pace = clamp(Math.hypot(m.vel.x, m.vel.z) / 6, 0, 1) * (1 - m.air);
  const ready = m.readyDrop ?? (o.scoped ? 0 : 1);
  const blade = wpn.melee ? .25 : wpn.secondary ? .12 : .465 - .025*ready + .045*pace;
  const lean = (wpn.secondary ? .17 : .235 - .06*ready) + pace * .13 + m.crouchW * .11;
  const aq = m.aimQ || m.root.quaternion; // 1.7.6：上半身对准瞄准方向（原地转身时下半身可能还没转过来）
  const up = new V3(0, 1, 0), fwd = new V3(0, 0, -1).applyQuaternion(aq), right = new V3(1, 0, 0).applyQuaternion(aq);
  const chain = [b.spine, b.spine1, b.spine2].filter(Boolean);
  // 1) 扶正：腰到脖子这条线对准“竖直、略往前倾”
  const cur = b.neck.getWorldPosition(new V3()).sub(b.spine.getWorldPosition(new V3())).normalize();
  const want = up.clone().multiplyScalar(Math.cos(lean)).addScaledVector(fwd, Math.sin(lean));
  const ax = new V3().crossVectors(cur, want), sn = ax.length();
  if (sn > 1e-4) { const ang = Math.atan2(sn, cur.dot(want)); ax.divideScalar(sn); for (const bn of chain) rotateBoneWorld(bn, ax, ang / chain.length); }
  // 2) 胸口朝向：两肩连线转到“右肩往后 blade 弧度”
  const sh = b.rArm.getWorldPosition(new V3()).sub(b.lArm.getWorldPosition(new V3()));
  const bank = Math.asin(clamp(sh.y / Math.max(sh.length(), .001), -1, 1));
  sh.y = 0;
  if (sh.lengthSq() > 1e-6) {
    sh.normalize();
    const wantSh = right.clone().applyAxisAngle(up, -blade);
    const yaw = Math.atan2(new V3().crossVectors(sh, wantSh).y, sh.dot(wantSh));
    for (const bn of chain) rotateBoneWorld(bn, up, yaw / chain.length);
    // 抑制蹲走片段里随跨步左右翻肩的动作，保留一部分自然起伏。
    rotateBoneWorld(b.spine1, fwd, bank * (.32 + .4 * m.crouchW));
  }
  // 放松时肩峰低于颈根，抵肩时右锁骨抬起。保留原片段的前伸和跑动起伏。
  if (!wpn.secondary && !wpn.melee) {
    const neckY = b.neck.getWorldPosition(new V3()).y;
    for (const s of ['l','r']) {
      const clav = b[s+'Clav'], shoulder = b[s+'Arm'].getWorldPosition(new V3());
      if (!clav) continue;
      const goal = shoulder.clone();
      const drop = s==='l' ? .061+.019*ready : .028+.041*ready;
      goal.y += (neckY-drop+pace*.009-goal.y)*.84;
      if (s==='l') goal.addScaledVector(fwd,.014*ready);
      aimBone(clav,shoulder,goal);
    }
  }
  // 3) 头：转回正前方，再低一点（长枪贴腮）
  if (m.headFwd && b.head) {
    const hf = m.headFwd.clone().applyQuaternion(b.head.getWorldQuaternion(new THREE.Quaternion()));
    const flat = hf.clone(); flat.y = 0;
    if (flat.lengthSq() > 1e-6) {
      flat.normalize();
      const yaw = Math.atan2(new V3().crossVectors(flat, fwd).y, flat.dot(fwd));
      rotateBoneWorld(b.neck, up, yaw * 0.5); rotateBoneWorld(b.head, up, yaw * 0.5);
    }
    const long = !wpn.secondary && !wpn.melee;
    if (long) rotateBoneWorld(b.neck, right, -.12+.095*ready);
    const hf3 = m.headFwd.clone().applyQuaternion(b.head.getWorldQuaternion(new THREE.Quaternion()));
    const tilt = Math.asin(clamp(hf3.y, -1, 1)) + (long ? 0.075 : 0.05);
    rotateBoneWorld(b.head, right, -tilt);
  }
}
// 1.7.6 对手的动作（o.act = { k: 'reload' | 'reloadFull' | 'draw' | 'throw', t0: 开始时刻（秒，performance.now），dur, w: 哪把武器 }）
// 实时联机按收包时钟，慢放按每帧 dt 累加。换了武器 / 死了就作废。
// 动作全是程序做的（试过直接播第一人称的换弹 / 掏枪动画：放到第三人称里枪口乱翻、左手乱飘，不像）。
function liveActTime(act, now) {
  const e = Math.max(0, now - act.t0);
  // 冲刺打断后只剩收手，约 120 ms 内抬回枪。
  if (act.cut == null || e <= act.cut) return e;
  return Math.max(e, act.cut + (act.dur - act.cut) * (e - act.cut) / 0.12);
}
function tpAct(m, o, dt) {
  let act = o.act && o.alive && o.act.w === o.weapon ? o.act : null;
  if (!act) { m.actSeen = null; m.actE = 0; return null; }
  let under = -1;
  if (o === op && G.mode === 'online') {
    const now = performance.now() / 1000;
    // 投掷覆盖双手，但本地换弹并未暂停。按原起点衔接，不重播已经过去的部分。
    if (act.reload) {
      if (now >= act.t0 + act.dur) act = o.act = act.reload;
      else under = liveActTime(act.reload, now) / act.reload.dur;
    }
    m.actE = liveActTime(act, now);
  } else if (act !== m.actSeen) m.actE = Math.max(0, performance.now() / 1000 - act.t0);
  else m.actE += dt;
  m.actSeen = act;
  return m.actE < act.dur ? { k: act.k, f: m.actE / act.dur, dur: act.dur, q: !!act.quick, under } : null;
}
const bump = (f, a, b) => (f <= a || f >= b ? 0 : Math.sin(Math.PI * (f - a) / (b - a))); // a–b 之间鼓起来的包
const ease3 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
function keyPath(K, f) { // K = [[f, V3], ...] 按 f 升序；段内缓入缓出
  for (let i = 0; i < K.length - 1; i++) if (f <= K[i + 1][0]) return K[i][1].clone().lerp(K[i + 1][1], ease3((f - K[i][0]) / Math.max(1e-4, K[i + 1][0] - K[i][0])));
  return K[K.length - 1][1].clone();
}
const tpMagGeo = new THREE.BoxGeometry(0.032, 0.16, 0.07), tpMagMat = new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.55, metalness: 0.4 });
// 1.7.6：CC 骨骼（1 号保卫者 / 潜伏者）的扭转骨。这个模型大臂、小臂骨头自己不挂皮肤，整条胳膊的皮肤都挂在扭转骨上（大臂：肩头 01、中段 02；小臂：肘部 01、中段到手腕 02）。
// 原来没人驱动扭转骨，它们死跟着大臂 / 小臂：动作和 IK 把小臂绕自身转了上百度（端枪时左小臂约 -107°），手肘那圈皮肤就和大臂错开，拧成麻花。
// 每帧按绑定姿势量出这一节绕自身轴转了多少（τ）、远端那一节（手）又转了多少（e），扭转骨按位置在两者之间过渡：靠近上一节的那头抵消 τ，越往远端越跟远端走
const TWIST_F = { fore: [0.2, 0.7], up: [0.35, 0.8] }, _twistQ = new THREE.Quaternion(), _twistM = new THREE.Matrix4(), _twistP = new V3(), _twistS = new V3();
const twAngle = (q, ax) => { let a = 2 * Math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w); if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI; return a; };
function twistFix(m) {
  if (m.twistBones === undefined) {
    m.twistBones = [];
    let sk = null; m.root.traverse((o) => { if (!sk && o.isSkinnedMesh && o.skeleton && o.skeleton.bones.some((bn) => /CC_Base_L_ForearmTwist01/.test(bn.name))) sk = o.skeleton; });
    const bindQ = (bn) => { const k = sk ? sk.bones.indexOf(bn) : -1; if (k < 0) return null; _twistM.copy(sk.boneInverses[k]).invert().decompose(_twistP, _twistQ, _twistS); return _twistQ.clone(); };
    const find = (re) => { let r = null; m.root.traverse((o) => { if (!r && o.isBone && re.test(o.name)) r = o; }); return r; };
    for (const S of ['L', 'R']) {
      const up = m.bones[S === 'L' ? 'lArm' : 'rArm'], fore = m.bones[S === 'L' ? 'lFore' : 'rFore'], hand = m.bones[S === 'L' ? 'lHand' : 'rHand'];
      const tw = { up: [find(new RegExp('CC_Base_' + S + '_UpperarmTwist01')), find(new RegExp('CC_Base_' + S + '_UpperarmTwist02'))], fore: [find(new RegExp('CC_Base_' + S + '_ForearmTwist01')), find(new RegExp('CC_Base_' + S + '_ForearmTwist02'))] };
      if (!sk || !up || !fore || !hand || !up.parent || !tw.up[0] || !tw.fore[0]) continue;
      // 大臂、小臂骨头不挂皮肤，模型里它们的绑定矩阵是空的（只有缩放）：用各自第一根扭转骨的绑定姿势反推（扭转骨静止时和本节的相对旋转 = 文件里的原值，第一次进来时还没被改过）
      const bindOf = (bn) => bn === up ? (bindQ(tw.up[0]) || null)?.multiply(tw.up[0].quaternion.clone().invert()) : bn === fore ? (bindQ(tw.fore[0]) || null)?.multiply(tw.fore[0].quaternion.clone().invert()) : bindQ(bn);
      const rel = (pa, ch) => { const a = bindOf(pa), c = bindOf(ch); return a && c ? a.invert().multiply(c) : null; }; // 绑定姿势下 ch 相对 pa 的局部旋转
      for (const [kind, bone, end] of [['up', up, fore], ['fore', fore, hand]]) {
        const [t1, t2] = tw[kind];
        if (!t1 || !t2 || t1.parent !== bone || t2.parent !== t1 || end.parent !== bone || end.position.lengthSq() < 1e-8) continue;
        const bL = rel(bone.parent, bone), eL = rel(bone, end), r1 = t1.quaternion.clone(), r2 = t2.quaternion.clone();
        if (!bL || !eL) continue;
        const ax = end.position.clone().normalize(); // 这一节的轴（指向下一节），本节坐标
        m.twistBones.push({ kind, bone, end, t1, t2, ax, bInv: bL.clone().invert(), eInv: eL.clone().invert(), axE: ax.clone().applyQuaternion(eL.clone().invert()),
          ax2: ax.clone().applyQuaternion(r1.clone().invert()), r1, r2, f: TWIST_F[kind] });
      }
    }
  }
  for (const T of m.twistBones) {
    const tau = twAngle(_twistQ.copy(T.bInv).multiply(T.bone.quaternion), T.ax);                    // 这一节相对绑定姿势绕自身轴转了多少
    const e = T.kind === 'fore' ? twAngle(_twistQ.copy(T.eInv).multiply(T.end.quaternion), T.axE) : 0; // 小臂：手又转了多少；大臂：远端就是本节
    const a1 = -tau + (tau + e) * T.f[0], a2 = -tau + (tau + e) * T.f[1];
    T.t1.quaternion.setFromAxisAngle(T.ax, a1).multiply(T.r1);
    T.t2.quaternion.setFromAxisAngle(T.ax2, a2 - a1).multiply(T.r2);
  }
}
// 1.7.6 跳跃分段：在不在空中改成脚底往下探（原来看上下速度，跳到最高点速度≈0 时人会在半空中变回站姿）；
// 空中：起跳时腿还伸着，往上走时收腿，往下掉时腿伸出去找地面；落地：按落下的速度屈膝缓冲（髋往下沉、上身前倾，脚踩住原地），弹簧回来
const _jpP = new V3();
function jumpState(m, dt, o, vRaw) {
  const live = o === op || o === KC.g;
  const gnd = !live ? true : (o === op && G.mode !== 'online') ? o.onGround !== false : !!collides(_jpP.copy(o.pos).setY(o.pos.y - 0.12), 0.1);
  const J = m.jp || (m.jp = { air: false, t: 0, vyMin: 0, land: 0, landV: 0 });
  if (!gnd && !J.air) { J.air = true; J.t = 0; J.vyMin = 0; }
  else if (gnd && J.air) {
    J.air = false;
    const imp = -J.vyMin; // 落下的速度（米/秒）
    if (J.t > 0.15 || imp > 2.5) J.landV -= clamp(imp / 9, 0.3, 1.25) * 1.6;
  }
  if (J.air) { J.t += dt; J.vyMin = Math.min(J.vyMin, vRaw.y); }
  vmSpring(J, 'land', 0, 13, 0.42, dt); // land < 0 = 往下压（米）
  if (J.land < -0.22) { J.land = -0.22; J.landV = Math.max(0, J.landV); }
  return J.air && J.t > 0.06; // 走下小台阶那种几帧的离地不算跳
}
function airLegs(m, o, dt) {
  const J = m.jp, b = m.bones; if (!J || !b.lUp || !b.rUp || !b.lLeg || !b.rLeg) return;
  J.tuck = (J.tuck || 0) + ((J.air && J.t > 0.06 ? ease3(J.t / 0.28) * (1 - 0.75 * clamp(-m.vel.y / 6, 0, 1)) : 0) - (J.tuck || 0)) * Math.min(1, dt * 14);
  const k = J.tuck; if (k < 0.01) return;
  const rightW = new V3(1, 0, 0).applyQuaternion(m.root.quaternion);
  rotateBoneWorld(b.lUp, rightW, -0.75 * k); rotateBoneWorld(b.lLeg, rightW, 1.15 * k); // 前腿收得多
  rotateBoneWorld(b.rUp, rightW, -0.35 * k); rotateBoneWorld(b.rLeg, rightW, 0.95 * k);
  if (b.spine) rotateBoneWorld(b.spine, rightW, -0.1 * k);
}
function landFix(m) {
  const J = m.jp, b = m.bones, d = J ? -J.land : 0;
  if (d < 0.004 || !b.hips || !b.lUp || !b.lLeg || !b.lFoot || !b.rUp || !b.rLeg || !b.rFoot) return;
  const P = (bn) => bn.getWorldPosition(new V3()), R = m.root;
  const fwd = new V3(0, 0, -1).applyQuaternion(R.quaternion), rightW = new V3(1, 0, 0).applyQuaternion(R.quaternion);
  const feet = [[b.lUp, b.lLeg, b.lFoot, -1], [b.rUp, b.rLeg, b.rFoot, 1]].map(([up, leg, foot, sd]) => [up, leg, foot, sd, P(foot), foot.getWorldQuaternion(new THREE.Quaternion())]);
  const H = P(b.hips).addScaledVector(UP3, -d).addScaledVector(fwd, -d * 0.25); // 髋往下沉、稍微往后坐
  b.hips.position.copy(b.hips.parent.worldToLocal(H)); b.hips.updateMatrixWorld(true);
  for (const [up, leg, foot, sd, f0, q0] of feet) {
    const pole = P(leg).addScaledVector(fwd, 0.6).addScaledVector(rightW, sd * 0.12);
    twoBoneIK(up, leg, foot, f0, pole);
    foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q0)); foot.updateMatrixWorld(true);
  }
  if (b.spine) rotateBoneWorld(b.spine, rightW, -d * 1.7); // 上身前倾
  if (b.head) rotateBoneWorld(b.head, rightW, d * 1.2);   // 眼睛还看着前面
}
// 在动画的支撑阶段锁住落脚位置。位置相对人物原点、方向为世界轴，转身时脚掌不会跟着根节点横扫。
function plantStride(m, o, dt, speed) {
  const delta = o.pos.clone().sub(o.lastPos).setY(0);
  if (dt <= 0 || dt > .09 || delta.lengthSq() > 1 || m.air > .1 || m.crouchW > .12 || m.turning) {
    m.plants = null;
    return;
  }
  if (speed > .32) m.settle = .22;
  else m.settle = Math.max(0, (m.settle || 0) - dt);
  if (!m.settle) { m.plants = null; return; }
  const b = m.bones, base = m.root.position;
  const legs = m.plants || (m.plants = {});
  for (const side of ['l','r']) {
    const upper = b[side+'Up'], knee = b[side+'Leg'], foot = b[side+'Foot'];
    const clip = foot.getWorldPosition(new V3()).sub(base);
    const state = legs[side] || (legs[side] = { p:clip.clone(), hold:false, lift:0 });
    const prev = state.p.clone().sub(delta);
    const error = Math.hypot(prev.x-clip.x, prev.z-clip.z);
    const stopping = speed < 1.1;
    if (state.hold && (clip.y > .196 || error > (stopping ? .07 : .145))) {
      state.hold = false;
      state.lift = .12;
    }
    const goal = clip.clone();
    if (state.lift > 0) {
      state.lift = Math.max(0, state.lift - dt);
      goal.y = Math.max(goal.y, .157 + .069 * Math.sin(Math.PI * state.lift / .12));
    } else if (!state.hold && clip.y < .176 && error < .12) {
      state.hold = true;
      prev.copy(clip);
    }
    if (state.hold) {
      goal.x = prev.x; goal.z = prev.z;
      goal.y = clamp(clip.y, .145, .166);
    } else {
      // 急停和反向跨步时先抬脚，再收回到站位，限制相邻帧的脚掌横移。
      const limit = dt * (stopping ? 2.9 : Math.min(12, 4.5 + speed * 1.55));
      if (error > limit) {
        goal.x = prev.x + (clip.x-prev.x) * limit/error;
        goal.z = prev.z + (clip.z-prev.z) * limit/error;
        goal.y = Math.max(goal.y, .19);
      }
    }
    if (goal.distanceToSquared(clip) > .000001) {
      const q = foot.getWorldQuaternion(new THREE.Quaternion());
      const pole = knee.getWorldPosition(new V3()).addScaledVector(new V3(0,0,-1).applyQuaternion(m.root.quaternion),.16);
      twoBoneIK(upper,knee,foot,goal.add(base),pole);
      foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
      foot.updateMatrixWorld(true);
    }
    foot.getWorldPosition(state.p).sub(base);
  }
}
function poseRealSoldier(m, dt, o = op) {
  poseSoldierBody(m, dt, o);
  twistFix(m);
  m.poseId = (m.poseId || 0) + 1;
}
function poseSoldierBody(m, dt, o) {
  const b = m.bones, A = m.acts;
  // 1) 从位置变化算出对手的移动方向和速度（相对他面朝的方向）
  const v = o.pos.clone().sub(o.lastPos).divideScalar(Math.max(dt, 1e-3));
  if (o.pos.distanceToSquared(o.lastPos) > 4) {
    m.vel.set(0, 0, 0); m.prevVel?.set(0, 0, 0); m.feet = null;
    m.leanP?.set(0, 0, 0); m.leanV?.set(0, 0, 0);
  } else m.vel.lerp(v, 1 - Math.exp(-dt * (v.dot(m.vel) <= 0 ? 18 : 12)));
  turnInPlace(m, dt, o);
  const ly = m.legYaw; // 走路动作相对下半身朝向
  const fwd = new V3(-Math.sin(ly), 0, -Math.cos(ly)), right = new V3(Math.cos(ly), 0, -Math.sin(ly));
  const vf = m.vel.dot(fwd), vr = m.vel.dot(right), sp = Math.hypot(vf, vr);
  const inAir = jumpState(m, dt, o, v); // 1.7.6：脚底往下探，跳到最高点也还算在空中
  m.air += ((inAir ? 1 : 0) - m.air) * (1 - Math.exp(-dt * (inAir ? 12 : 20)));
  // 联机姿态已在位置快照中插值，避免再做一次延迟平滑。
  if (o === op && G.mode === 'online' && o.poseCrouch != null) m.crouchW = o.poseCrouch;
  else m.crouchW += ((o.crouch ? 1 : 0) - m.crouchW) * (1 - Math.exp(-dt * 10));
  // 2) 各动作权重
  const W = {};
  for (const k in A) W[k] = 0;
  if (!o.alive) {
    m.plants = null; m.settle = 0; m.readyDrop = null;
    if (!m.deathPlayed) {
      // 往被打的方向倒：正面中枪向后仰倒，背后中枪向前扑；再顺着子弹方向滑一小段
      const lh = o.lastHit, nowS = performance.now() / 1000;
      if (lh && nowS - lh.t < 2) {
        const opF = new V3(-Math.sin(o.yaw), 0, -Math.cos(o.yaw));
        m.deathPlayed = lh.dir.dot(opF) < 0.2 ? 'death_b' : 'death_f';
        m.deathVel = lh.dir.clone().multiplyScalar((lh.part === 'head' ? 1.4 : 1.8) * Math.min(lh.power, 1.6));
      } else { m.deathPlayed = Math.random() < 0.6 ? 'death_b' : 'death_f'; m.deathVel = null; }
      m.deathOff = new V3();
      A[m.deathPlayed].reset().setEffectiveTimeScale(1.3).play(); // 稍快一点，倒得更干脆
    }
    if (m.deathVel) { // 滑行：碰到箱子就停
      const step = m.deathVel.clone().multiplyScalar(dt), np = o.pos.clone().add(m.deathOff).add(step);
      np.y += 0.2; if (!collides(np, 0.6)) m.deathOff.add(step); else m.deathVel.set(0, 0, 0);
      m.deathVel.multiplyScalar(Math.exp(-dt * 6));
      m.root.position.copy(o.pos).add(m.deathOff);
    }
    W[m.deathPlayed] = 1;
  } else {
    m.deathPlayed = null;
    const ang = Math.atan2(vr, vf);
    const dirs = { f: Math.max(0, Math.cos(ang)), r: Math.max(0, Math.cos(ang - Math.PI / 2)), b: Math.max(0, Math.cos(ang - Math.PI)), l: Math.max(0, Math.cos(ang + Math.PI / 2)) };
    const dsum = dirs.f + dirs.r + dirs.b + dirs.l || 1;
    const moveW = clamp((sp - 0.2) / 1.2, 0, 1), runW = clamp((sp - 3.0) / 1.4, 0, 1);
    const ground = 1 - m.air, cw = m.crouchW;
    W.idle = (1 - moveW) * (1 - cw) * ground;
    W.crouch_idle = (1 - moveW) * cw * ground;
    for (const d of 'frbl') {
      const dw = dirs[d] / dsum * moveW * ground;
      W['walk_' + d] = dw * (1 - runW) * (1 - cw);
      W['run_' + d] = dw * runW * (1 - cw);
      W['crouch_' + d] = dw * cw;
    }
    W.jump = m.air;
    // 步态：按走过的距离推进，脚步不打滑
    const cycle = (1.78 + runW * .52) * (1 - cw) + 1.1 * cw;
    const travel = Math.hypot(v.x, v.z) * dt;
    if (travel < 1) m.phase = (m.phase + travel * ground / cycle) % 1;
    for (const d of 'frbl') for (const p of ['walk_', 'run_', 'crouch_']) { const a = A[p + d]; a.time = m.phase * a.getClip().duration; }
  }
  for (const k in A) A[k].setEffectiveWeight(W[k]);
  m.mixer.update(dt);
  // 重定向的走跑片段把靴底压进了地面。只对贴地走跑补偿，待机和蹲姿由脚部 IK 定位。
  m.model.position.y = m.fitY + .056 * (W.walk_f + W.walk_b + W.walk_l + W.walk_r +
    W.run_f + W.run_b + W.run_l + W.run_r);
  umwVisible(m.root);
  if (m.lastW !== o.weapon) { // 1.7.6：换了武器就播掏枪
    // 联机由有序消息驱动，不能在渲染帧按武器变化猜掏枪，否则会盖掉同帧开始的换弹。
    if (m.lastW != null && o.alive && m.tpGuns && ((o === op && G.mode !== 'online') || o === KC.g || o === ARM.state)) {
      const vm = FP.vms[o.weapon];
      o.act = { k: 'draw', t0: performance.now() / 1000, dur: (vm && vm.def.drawTime) || RAISE_T + 0.08, w: o.weapon };
    }
    m.lastW = o.weapon;
  }
  if (m.tpGuns) m.tpGuns.forEach((g, i) => (g.holder.visible = o.alive && i === o.weapon));
  else m.guns.forEach((g, i) => (g.visible = o.alive && i === (WEAPONS[o.weapon] && WEAPONS[o.weapon].scope ? 1 : 0)));
  if (!o.alive) { if (m.nade) m.nade.visible = false; if (m.mag) m.mag.visible = false; return; }
  if (m.tpGuns) {
    legFix(m, W.idle || 0, dt);
    crouchStep(m, sp);
    plantStride(m, o, dt, sp);
    stanceFix(m, o); accelLean(m, dt, o); airLegs(m, o, dt); landFix(m);
  }
  // 3) 上身随视角俯仰
  const rightW = new V3(1, 0, 0).applyQuaternion(m.aimQ || m.root.quaternion);
  rotateBoneWorld(b.spine2, rightW, o.pitch * 0.35);
  rotateBoneWorld(b.head, rightW, o.pitch * 0.45);
  // 受击：0.05 秒内缩到位，然后 ~0.3 秒弹回
  const fl = o.flinch;
  if (fl) {
    const e = performance.now() / 1000 - fl.t;
    if (e > 0.6) o.flinch = null;
    else {
      const k = e < 0.05 ? e / 0.05 : Math.exp(-(e - 0.05) * 9);
      rotateBoneWorld(b.spine1, fl.axis, fl.amt * 0.4 * k);
      rotateBoneWorld(b.spine2, fl.axis, fl.amt * 0.6 * k);
      rotateBoneWorld(b.head, fl.axis, fl.head * k);
      if (fl.twist) { const up = new V3(0, 1, 0); rotateBoneWorld(b.spine1, up, -fl.twist * 0.45 * k); rotateBoneWorld(b.spine2, up, -fl.twist * 0.55 * k); } // 中弹那一侧往后拧
      if (fl.leg && b[fl.leg + 'Up']) rotateBoneWorld(b[fl.leg + 'Up'], rightW, -0.45 * k * Math.min(1.4, fl.amt / 0.1)); // 腿中弹：那条腿一软往后撤
      m.pivot.rotation.x = o.pitch + 0.22 * k * (fl.amt / 0.26); // 枪口跟着一抖
    }
  }
  const rPole = b.rArm.getWorldPosition(new V3()).add(rightW.clone().multiplyScalar(0.5)).add(new V3(0, -0.6, 0));
  const lPole = b.lArm.getWorldPosition(new V3()).add(rightW.clone().multiplyScalar(-0.4)).add(new V3(0, -0.7, 0));
  if (m.tpGuns) {
    // 4) 枪跟着胸口走，双手抓到第一人称手腕的位置（左手再往下挪一点托住护木）
    const tg = m.tpGuns[o.weapon] || m.tpGuns[0], wpn = WEAPONS[o.weapon] || WEAPONS[0];
    const upW = new V3(0, 1, 0), fwdW = new V3(0, 0, -1).applyQuaternion(m.aimQ || m.root.quaternion);
    const st = tpAct(m, o, dt), thr = st && st.k === 'throw' ? st.f : -1, dr = st && st.k === 'draw' ? st.f : -1;
    const hold = thr >= 0 ? ease3(thr / 0.12) * (1 - ease3((thr - 0.85) / 0.15)) : 0;
    const rl = st && st.k.startsWith('reload') ? st.f : thr >= 0 && hold < 1 && st.under < 1 ? st.under : -1;
    // 换弹：枪口压低、枪身往右滚（弹匣口朝左手），整把枪收到胸前，低头看着换；掏枪：从低姿戒备（枪托还在肩上、枪口朝下）抬上来
    const rEnv = rl >= 0 ? ease3(rl / 0.12) * ease3((1 - rl) / 0.16) * (1 - hold) : 0, low = Math.max(0.3 * rEnv, dr >= 0 ? 1.05 * (1 - ease3(dr / 0.8)) : 0);
    if (rEnv > 0) { rotateBoneWorld(b.spine2, rightW, -0.06 * rEnv); rotateBoneWorld(b.head, rightW, -0.35 * rEnv); }
    { // 1.7.6 开枪时身体也吃后坐：肩膀被顶得往后一仰、右肩往后一拧，约 0.3 秒回位（枪的顿挫在下面，双手跟着枪）
      const bk = performance.now() / 1000 - (o.kickAt ?? -9);
      if (bk >= 0 && bk < 0.32 && !wpn.melee) {
        const k = bk < 0.035 ? bk / 0.035 : Math.exp(-(bk - 0.035) * 11), amt = (wpn.scope ? 0.11 : wpn.secondary ? 0.05 : 0.045) * k;
        rotateBoneWorld(b.spine1, rightW, amt * 0.4); rotateBoneWorld(b.spine2, rightW, amt * 0.6); rotateBoneWorld(b.spine2, upW, -amt * 0.45);
        if (b.head) rotateBoneWorld(b.head, rightW, -amt * 0.5); // 头稳住，还看着前面
      }
    }
    // 平时低持，跑动再压低枪口。开镜随肩抬起，收到开火事件当帧就与弹道对齐。
    const shotAge = performance.now()/1000 - (o.kickAt ?? -9);
    const longGun = !wpn.secondary && !wpn.melee;
    const drop = o.scoped || shotAge < .32 ? 0 : 1;
    if (m.readyDrop == null || shotAge < .12) m.readyDrop = drop;
    m.readyDrop += (drop - m.readyDrop) * (1 - Math.exp(-dt * (drop ? 9 : 22)));
    const carry = longGun ? m.readyDrop * (1 - hold) : 0;
    const stride = ease3((sp - 1.8) / 4.5);
    m.pivot.rotation.x -= Math.max(low, carry * (.19 + stride * .25));
    m.pivot.rotation.z = -.55 * rEnv - carry * stride * .13 * (1 - rEnv);
    const rA = b.rArm.getWorldPosition(new V3()), lA = b.lArm.getWorldPosition(new V3());
    if (tg.butt && !wpn.secondary && !wpn.melee) { // 长枪：枪托顶进右肩窝（肩关节往胸口里一点、往前一点）
      const pocket = rA.clone().lerp(lA, wpn.scope ? .28 : .25).addScaledVector(upW, -.002 - carry * (.051 + .015 * stride)).addScaledVector(fwdW, wpn.scope ? .045 : .065);
      m.pivot.position.copy(m.body.worldToLocal(pocket)).sub(tg.butt.clone().applyEuler(m.pivot.rotation));
    } else if (wpn.secondary) { // 手枪：双手往正前方伸出去，握把在胸口前 45 厘米、略低于肩
      const front = rA.clone().lerp(lA, 0.5).addScaledVector(fwdW, 0.45).addScaledVector(upW, -0.05);
      m.pivot.position.copy(m.body.worldToLocal(front)).sub(tg.spec.grip.clone().applyEuler(m.pivot.rotation));
    } else {
      const chest = m.body.worldToLocal(b.spine2.getWorldPosition(new V3()));
      m.pivot.position.set(0, chest.y + 0.14, chest.z * 0.5).applyAxisAngle(UP3, m.twist || 0);
    }
    if (rEnv > 0 || (dr >= 0 && wpn.secondary)) { // 换弹时枪收到胸前；手枪掏枪时从腰边抬起来
      const dk = dr >= 0 && wpn.secondary ? 1 - ease3(dr / 0.7) : 0;
      const wp = m.body.localToWorld(m.pivot.position.clone()).addScaledVector(rightW, -0.05 * rEnv - 0.05 * dk).addScaledVector(upW, -0.05 * rEnv - 0.32 * dk).addScaledVector(fwdW, -0.03 * rEnv - 0.25 * dk);
      m.pivot.position.copy(m.body.worldToLocal(wp));
    }
    // 1.5.10 开枪后坐：枪往后顶、略往上跳，0.14 秒弹回（双手 IK 跟着枪走，手臂一起动），远处也看得出对手在开火
    { const kt0 = performance.now() / 1000 - (o.kickAt ?? -9), kw = WEAPONS[o.weapon] || WEAPONS[0];
      const kt = o.kickSeen !== o.kickAt && kt0 >= 0 ? 0 : kt0; o.kickSeen = o.kickAt; // 1.7.4：开枪后第一帧一定画满顿挫（低帧率时 0.14 秒里可能只剩一两帧，峰值被跳过、远处看不出对手在开火）
      if (kt >= 0 && kt < 0.14 && !kw.melee) {
        const amp = (kw.scope ? 0.09 : 0.05) * Math.pow(1 - kt / 0.14, 2);
        const wp = m.body.localToWorld(m.pivot.position.clone()).addScaledVector(fwdW, -amp).addScaledVector(upW, amp * 0.35);
        m.pivot.position.copy(m.body.worldToLocal(wp));
      } }
    // 手肘：右肘往外、往下；左肘垂在护木下面（CS:GO 式举枪）
    rPole.copy(rA).addScaledVector(rightW, 0.35).addScaledVector(upW, -0.45).addScaledVector(fwdW, -0.15);
    lPole.copy(lA).addScaledVector(rightW, -0.12).addScaledVector(upW, -0.6).addScaledVector(fwdW, 0.1);
    if (longGun) {
      rPole.addScaledVector(rightW, -.055*carry).addScaledVector(fwdW,-.04);
      lPole.addScaledVector(rightW,-.045-.02*carry).addScaledVector(fwdW,-.085);
    }
    tg.mixer.update(dt);
    umwVisible(m.pivot);
    let rT = tg.rHand ? m.pivot.localToWorld(m.pivot.worldToLocal(tg.rHand.getWorldPosition(new V3())).add(tg.spec.rOff || ZERO3)) : null;
    const lt = tg.lHand ? m.pivot.worldToLocal(tg.lHand.getWorldPosition(new V3())).add(tg.spec.lOff) : tg.spec.lGuard.clone();
    // 第三人称腕点与枪体一起运动。第一人称动画原点 lt 仍用作换弹时的弹匣参考。
    let lT = m.pivot.localToWorld((tg.spec.supportWrist || lt).clone());
    if (m.nade) m.nade.visible = false;
    if (m.mag) m.mag.visible = false;
    if (rl >= 0 && rT) { // 换弹左手：抓住弹匣 → 往下拔出来扔掉 → 去胸前弹匣包拿新的 → 从下往上插进去 → 托一下 → 回到护木
      const PL = (v) => m.pivot.localToWorld(v.clone());
      const well = wpn.secondary ? m.pivot.worldToLocal(rT.clone()).add(new V3(0, -0.07, 0.01)) : lt.clone().add(new V3(0, -0.035, 0.14));
      const magB = well.clone().add(new V3(0, wpn.secondary ? -0.06 : -0.13, 0));
      const pouch = b.spine1.getWorldPosition(new V3()).addScaledVector(fwdW, 0.2).addScaledVector(upW, -0.06).addScaledVector(rightW, -0.06);
      lT = keyPath([[0, lT], [0.12, PL(magB)], [0.24, PL(magB.clone().add(new V3(-0.06, -0.2, 0.02)))], [0.42, pouch], [0.58, PL(magB.clone().add(new V3(0, -0.07, 0)))],
        [0.68, PL(magB)], [0.74, PL(magB.clone().add(new V3(0, 0.02, 0)))], [0.88, lT.clone()], [1, lT.clone()]], rl);
      if (thr < 0 && ((rl > 0.12 && rl < 0.24) || (rl > 0.42 && rl < 0.66))) { // 投掷时手里不画弹匣
        if (!m.mag) { m.mag = new THREE.Mesh(tpMagGeo, tpMagMat); m.mag.castShadow = true; m.root.add(m.mag); }
        m.mag.visible = true; m.mag.scale.setScalar(wpn.secondary ? 0.6 : 1);
      }
    }
    if (dr >= 0 && wpn.secondary) lT.lerp(b.lArm.getWorldPosition(new V3()).addScaledVector(upW, -0.48).addScaledVector(fwdW, 0.1), 1 - ease3((dr - 0.35) / 0.4)); // 手枪：左手最后才合上来
    if (thr >= 0) { // 1.7.6 扔雷（CS 式右手过肩扔）：枪收起，右手引到脑后 → 往前上方甩出 → 顺势往下收；左手往前伸着找方向；上身先往后拧再往前转
      // quick：机器人 / 联机对手的雷是“松手那一刻”才知道的，引手压到很短（真雷已经飞出去了，手里不再画雷）
      const R = st.q ? 0.2 : 0.38, wind = ease3(thr / R) * (1 - ease3((thr - R) / 0.14)), fol = ease3((thr - R) / 0.14) * (1 - ease3((thr - R - 0.24) / 0.33));
      const chain = [b.spine, b.spine1, b.spine2].filter(Boolean), tw = -0.38 * wind + 0.3 * fol;
      for (const bn of chain) rotateBoneWorld(bn, upW, tw / chain.length);
      tg.holder.visible = thr < 0.07 || thr > 0.93;
      const rA2 = b.rArm.getWorldPosition(new V3()), lA2 = b.lArm.getWorldPosition(new V3());
      const back = rA2.clone().addScaledVector(upW, 0.2).addScaledVector(fwdW, -0.22).addScaledVector(rightW, 0.06);
      const out = rA2.clone().addScaledVector(upW, -0.3).addScaledVector(fwdW, 0.45).addScaledVector(rightW, -0.18);
      const rr = back.clone().lerp(out, ease3((thr - R) / 0.2)); if (rT) rT.lerp(rr, hold); else rT = rr;
      const lf = lA2.clone().addScaledVector(fwdW, 0.42).addScaledVector(upW, 0.02).addScaledVector(rightW, 0.05).lerp(lA2.clone().addScaledVector(fwdW, 0.12).addScaledVector(upW, -0.2), ease3((thr - R) / 0.2));
      lT.lerp(lf, hold);
      rPole.lerp(rA2.clone().addScaledVector(rightW, 0.45).addScaledVector(upW, 0.1).addScaledVector(fwdW, -0.2), wind);
      if (!st.q && thr > 0.06 && thr < R + 0.1) { // 手里的雷（甩出去那一刻就没了）。挂在人物身上：人物不画了它也跟着不画
        if (!m.nade) { m.nade = new THREE.Mesh(fragGeo, fragMat); m.nade.castShadow = true; m.root.add(m.nade); }
        m.nade.visible = true;
      }
    }
    if (rT) twoBoneIK(b.rArm, b.rFore, b.rHand, rT, rPole);
    if (m.nade && m.nade.visible) { m.root.updateMatrixWorld(); m.nade.position.copy(m.root.worldToLocal(b.rHand.getWorldPosition(new V3()).addScaledVector(fwdW, 0.06))); }
    curlFingers(m.lFingers, thr >= 0 ? 0.6 * (1 - bump(thr, 0.05, 0.95)) : tg.spec.lCurl ?? 0.6);
    twoBoneIK(b.lArm, b.lFore, b.lHand, lT, lPole);
    // 换弹和投掷时随左手离枪释放腕部约束，回到护木时再逐渐合拢。
    const onGuard = (1-hold) * (rl < 0 ? 1 : 1-ease3(rl/.12)*(1-ease3((rl-.82)/.12)));
    if (longGun && b.lPalm && onGuard>0) {
      const wrist = b.lHand.getWorldPosition(new V3()), palm = b.lPalm.getWorldPosition(new V3());
      const line = wrist.clone().sub(b.lFore.getWorldPosition(new V3())).normalize();
      const grip = palm.clone().sub(wrist).normalize();
      // 在枪的局部空间对齐护木或前握把，避免压枪时手掌悬空。
      if (tg.spec.supportDir) grip.copy(tg.spec.supportDir).transformDirection(m.pivot.matrixWorld);
      const bend = line.angleTo(grip);
      const limit = tg.spec.supportWrist ? .74 : .4;
      if (bend > limit) grip.lerp(line,1-limit/bend);
      if (onGuard<1) grip.normalize().lerp(palm.clone().sub(wrist).normalize(),1-onGuard);
      aimBone(b.lHand,palm,wrist.add(grip));
    }
    if (m.mag && m.mag.visible) { // 弹匣跟着左手，朝向和枪一致（竖着、弹匣口朝上）
      m.root.updateMatrixWorld();
      m.mag.position.copy(m.root.worldToLocal(b.lHand.getWorldPosition(new V3()).addScaledVector(upW, 0.03)));
      m.mag.quaternion.copy(m.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(m.pivot.getWorldQuaternion(new THREE.Quaternion())));
    }
    return;
  }
  // 4) 枪跟着胸口走，双手抓住枪
  const chest = m.body.worldToLocal(b.spine2.getWorldPosition(new V3()));
  m.pivot.position.set(0, chest.y + 0.14, chest.z * 0.5);
  umwVisible(m.pivot);
  const gi = WEAPONS[o.weapon] && WEAPONS[o.weapon].scope ? 1 : 0, gun = m.guns[gi], gp = GUN_GRIP[gi];
  umwVisible(gun);
  const grip = gun.localToWorld(gp.grip.clone()), fore = gun.localToWorld(gp.fore.clone());
  twoBoneIK(b.rArm, b.rFore, b.rHand, grip, rPole);
  twoBoneIK(b.lArm, b.lFore, b.lHand, fore, lPole);
}

// =====================================================================
// 物理 / 碰撞
// =====================================================================
const _pbox = new THREE.Box3();
function playerBox(pos, height, out = _pbox) {
  out.min.set(pos.x - RADIUS, pos.y, pos.z - RADIUS);
  out.max.set(pos.x + RADIUS, pos.y + height, pos.z + RADIUS);
  return out;
}
function collides(pos, height) {
  const b = playerBox(pos, height);
  for (const s of solids) if (b.intersectsBox(s)) return s;
  return null;
}
function moveAxis(axis, amount, height, ent = me) { // ent：玩家或练习机器人（op），带 pos / onGround
  if (amount === 0) return false;
  const pos = ent.pos;
  pos[axis] += amount;
  const hit = collides(pos, height);
  if (!hit) return false;
  // 自动上小台阶（< 0.45m）
  if (axis !== 'y' && ent.onGround) {
    const stepUp = hit.max.y - pos.y;
    if (stepUp > 0 && stepUp <= 0.45) {
      const oldY = pos.y;
      pos.y = hit.max.y + 0.001;
      if (!collides(pos, height)) return false;
      pos.y = oldY;
    }
  }
  if (amount > 0) pos[axis] = (axis === 'y' ? hit.min.y - height : hit.min[axis] - RADIUS) - 0.001;
  else pos[axis] = (axis === 'y' ? hit.max.y : hit.max[axis] + RADIUS) + 0.001;
  return true;
}
function curHeight() { return me.crouch ? H_CROUCH : H_STAND; }

// =====================================================================
// 输入
// =====================================================================
const keys = {};
const packDigit = code => /^Digit[1-6]$/.test(code);
let mouseDown = false, locked = false;
function releaseCombatInput() {
  for (const k in keys) keys[k] = false;
  mouseUpGame(0);
  if (!G.running) return;
  // 只撤销还没执行的输入。已经发射的子弹、投掷物、挥刀和移动惯性照常结算。
  me.fireQueued = false; me.fireBuf = 0; me.pendingBlade = null;
  me.jumpAt = -9; me.sprintLock = false; me.sprintTog = false;
  me.nadeHold = null; nadePvHide();
  $('board').classList.add('hidden');
}
addEventListener('keydown', (e) => {
  if (deploying) return;
  if (G.running && e.code === 'F11' && window.deckNative) {
    e.preventDefault(); if (!e.repeat) window.deckNative.toggleFullscreen();
    return;
  }
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  if (G.running && G.matchOver && e.code !== 'F11') {
    handleResultKey(e);
    return;
  }
  // 菜单键交给原生控件或仓库。不要在按钮和下拉框里截走 Tab、方向键和空格。
  if (!G.running || ARM.open || !$('menu').classList.contains('hidden')) return;
  // 背包编号认实体数字行，优先于切枪、投掷等战斗改键。长按不重复选包。
  if ((keys.KeyB || !me.alive) && packDigit(e.code)) {
    e.preventDefault();
    if (!e.repeat) choosePack(Number(e.code.slice(5)) - 1);
    return;
  }
  if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow') || e.code.startsWith('Alt')) e.preventDefault();
  const code = mapCode(e.code); if (code === null) return; // 改键：把玩家按的键翻译成默认键，下面的判断都按默认键写
  if (e.repeat && !keys[code]) return; // 返回时仍按着的键，松开再按才生效
  keys[code] = true;
  if (code === 'KeyH') {
    if (!e.repeat && me.alive) toggleKeyHint(!keyHintOn || $('keyhint').classList.contains('quick'));
    return;
  }
  if (keyHintOn && !e.repeat) toggleKeyHint(false);
  if (code === 'Tab') { e.preventDefault(); $('board').classList.remove('hidden'); }
  if ((code === 'ShiftLeft' || code === 'ShiftRight') && settings.sprintMode === 'toggle') me.sprintLock = false; // 切换式冲刺：重新按 Shift 就能再跑
  if (code === 'KeyR') startReload();
  if (code === 'KeyF' && me.alive && FP.ready && !fpBusy() && !me.ads && performance.now() / 1000 > me.reloadUntil) fpPlay('inspect', FP.vms[me.weapon].def.inspectTime);
  if (!keys.KeyB && me.alive && /^Digit[1-3]$/.test(code)) {
    const n = +code.slice(5);
    if (n === 1) switchWeapon(me.primary);
    else if (n === 2) switchWeapon(me.secondary);
    else if (n === 3) switchWeapon(W_KNIFE);
  }
  if (code === 'Space' && KC.on) kcStop();
  if (code === 'Space' && !e.repeat) me.jumpAt = performance.now() / 1000; // 跳跃缓冲：记下按键时刻
  if (G.mode === 'range') {
    if ((code === 'Enter' || code === 'NumpadEnter') && !e.repeat) rangeDrillStart();
    if (code === 'Backspace') { e.preventDefault(); rangeClearHoles(); }
    if (code === 'KeyZ' && !e.repeat) rangeCycle(-1);
    if (code === 'KeyX' && !e.repeat) rangeCycle(1);
  }
  if (code === 'KeyQ') switchWeapon(me.lastWeapon);
  if (code === 'KeyG' && !e.repeat) nadeHoldStart('frag');
  if (code === 'KeyT' && !e.repeat) nadeHoldStart('flash');
});
addEventListener('keyup', (e) => {
  const code = mapCode(e.code); if (code === null) return;
  keys[code] = false;
  if (code === 'Tab') $('board').classList.add('hidden');
  if (code === 'ShiftLeft' || code === 'ShiftRight') me.sprintLock = false;
  if (code === 'KeyG') nadeHoldEnd('frag');
  if (code === 'KeyT') nadeHoldEnd('flash');
});
// 滚轮切枪（CS 式）：往下 = 下一把（主 → 副 → 刀 → 主），往上 = 上一把；触控板一次滑动会连发很多个滚轮事件，0.15 秒内只认一次；靶场里 = Z / X 换枪
let wheelAt = 0;
function wheelSwitch(dir) {
  const now = performance.now();
  if (!G.running || !me.alive || now - wheelAt < 150 || !dir) return;
  wheelAt = now;
  if (G.mode === 'range') { rangeCycle(dir > 0 ? 1 : -1); return; }
  const slots = [me.primary, me.secondary, W_KNIFE].filter((w, i, a) => w != null && WEAPONS[w] && a.indexOf(w) === i);
  const k = slots.indexOf(me.weapon);
  switchWeapon(slots[((k < 0 ? 0 : k + (dir > 0 ? 1 : -1)) + slots.length) % slots.length]);
}
addEventListener('wheel', (e) => { if (locked && G.running && Math.abs(e.deltaY) > 0.5) { e.preventDefault(); wheelSwitch(Math.sign(e.deltaY)); } }, { passive: false });
renderer.domElement.addEventListener('mousedown', (e) => {
  if (!G.running) return;
  if (deploying) return;
  if (!locked) { if (!G.matchOver) requestLock(); return; }
  mouseDownGame(e.button);
});
function mouseDownGame(button) {
  if (keyHintOn && (button === 0 || button === 2)) toggleKeyHint(false);
  if (button === 0) {
    mouseDown = true; if (me.sprint) stopSprint(true);
    const w = WEAPONS[me.weapon];
    if (settings.aimMode === 'hold' && !w.melee && !w.hipFire && !w.scope && !me.ads && canAds()) { // 狙击枪左键永远直接开枪（瞬狙），不自动开镜
      me.ads = true; me.holdAds = true; fpCancelCharge(); // 按下立刻开火，开镜过程中越来越准（狙击枪也一样，镜没开好时打不准）
    }
    tryFire(true);
  }
  if (button === 2) { if (WEAPONS[me.weapon].melee) knifeAttack(true); else { toggleAds(); me.holdAds = false; } }
}
addEventListener('mouseup', (e) => mouseUpGame(e.button));
function mouseUpGame(button) {
  if (button !== 0) return;
  mouseDown = false;
  // 左键自动开镜：松手就退出瞄准
  if (me.holdAds) { me.ads = false; me.holdAds = false; }
}
// 每帧：按住左键时（比如拉完栓、换完弹）重新开镜（狙击除外）
function updateHoldAds() {
  const w = WEAPONS[me.weapon];
  if (settings.aimMode === 'hold' && mouseDown && me.holdAds && !me.ads && !me.sprint && !w.melee && !w.scope && canAds()) me.ads = true;
  if (w.melee) me.holdAds = false;
}
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (!locked || !G.running) return;
  lookBy(e.movementX, e.movementY);
});
// 记住后坐期间玩家自己把视角转了多少（弧度，带正负号）。和后坐反方向的才算压枪：最多记到后坐那么多再多 1°，同方向的（往上跟目标）几乎不记，免得把后面的压枪抵掉
function recoilComp(comp, rec, d) {
  if (!rec) return 0;
  const s = Math.sign(rec);
  return s * clamp(s * ((comp || 0) + d), -Math.abs(rec) - 0.02, 0.01);
}
// 鼠标动了多少（像素）→ 转视角；自动检查也走这里
function lookBy(mx, my) {
  const zoomScale = me.ads ? adsLookScale(adsFovOf(WEAPONS[me.weapon]), settings.fov, settings.adsSens) : 1;
  const k = 0.0022 * settings.sens * zoomScale;
  me.yaw -= mx * k;
  me.pitch = clamp(me.pitch - my * k, -1.5, 1.5);
  me.compP = recoilComp(me.compP, me.recP, -my * k); me.compY = recoilComp(me.compY, me.recY, -mx * k); // 1.8.0：自己压枪压掉了多少（见 updateCamera 的后坐回落）
  FP.lookAX += mx * k; FP.lookAY += my * k; // 1.7.6：只记这一帧视角转了多少弧度，甩枪在 updateViewmodel 里按角速度 + 弹簧算
  if (SC.k > 0) { SC.vx -= mx * 1.4; SC.vy -= my * 1.4; } // 狙击镜：转得快时镜筒“跟不上”，边上露出月牙阴影
}
function requestLock() {
  Sound.init();
  try {
    const p = renderer.domElement.requestPointerLock({ unadjustedMovement: true });
    p?.catch(() => renderer.domElement.requestPointerLock())?.catch(() => {
      if (G.running && !locked) setStatus('点击画面开始');
    });
  } catch { if (G.running && !locked) setStatus('点击画面开始'); }
}
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (!locked && G.running && !G.matchOver) showPause(); // 结算时放出鼠标点按钮，不弹暂停菜单
  if (locked) hidePause();
});
window.addEventListener('blur', releaseCombatInput);

// =====================================================================
// 射击
// =====================================================================
const ray = new THREE.Ray();
const _tmp = new V3(), _tmp2 = new V3(), _tmp3 = new V3(), _tmp4 = new V3();
function opHitboxes() {
  const h = op.crouch ? H_CROUCH : H_STAND, p = op.pos;
  const headY = p.y + h - 0.14;
  return {
    head: { center: new V3(p.x, headY, p.z), r: 0.17 },
    body: new THREE.Box3(new V3(p.x - 0.27, p.y + h * 0.5, p.z - 0.27), new V3(p.x + 0.27, headY - 0.14, p.z + 0.27)),
    legs: new THREE.Box3(new V3(p.x - 0.22, p.y, p.z - 0.22), new V3(p.x + 0.22, p.y + h * 0.5, p.z + 0.22)),
  };
}
function raycastWorld(origin, dir, maxD = 400) {
  ray.set(origin, dir);
  let best = maxD, normal = null;
  for (const s of solids) {
    const hp = ray.intersectBox(s, _tmp);
    if (hp) {
      if (s.airAbove != null && hp.y > s.airAbove) continue;
      const d = hp.distanceTo(origin);
      if (d < best && d > 0.0001) { best = d; normal = s; }
    }
  }
  return { dist: best, box: normal };
}
// ---------- 子弹穿透（CS 式）：木箱、集装箱薄铁皮、细钢管能打穿，伤害打折；厚钢板、船楼、甲板打不穿 ----------
// 每把枪的穿透力；每穿过一样东西扣“消耗”，扣光就停。伤害倍数 = 1 - 0.75 × 消耗 / 穿透力
const PEN_POWER = { rifle: 1.6, sniper: 2.2, smg: 1.0, pistol: 1.4, pistol9: 0.9, ar15: 1.4, uzi: 0.9, vector: 1.0 };
function penCost(box, len) {
  if (box.noPen) return Infinity;                // 灰盒子里挡视线的东西（高掩体、板房、楼梯……）一律打不穿
  if (box.penK) return box.penK * len;           // 灰盒子半截砌体墙：按厚度算（见 SKY_PEN_K）
  if (box.surf === 'wood') return 0.9 * len;     // 木箱：按打穿的厚度算（1 米木箱 ≈ 0.9）
  if (box.surf === 'hollow') return 1.0;         // 集装箱：两层瓦楞铁皮，里面是空的，跟打穿多宽无关
  if (box.surf === 'steel') return 8 * len;      // 钢件：栏杆立柱、细管子能穿，油桶、舱顶这种厚的穿不了
  return Infinity;                               // 船体、船楼、甲板、边界
}
function rayBoxT(o, d, b) { // 射线和盒子的进入 / 离开距离（slab 法）
  let t0 = -Infinity, t1 = Infinity;
  for (const a of ['x', 'y', 'z']) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < b.min[a] || o[a] > b.max[a]) return null; continue; }
    let ta = (b.min[a] - o[a]) / d[a], tb = (b.max[a] - o[a]) / d[a];
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t1 > 0.0001 ? [Math.max(t0, 0), t1] : null;
}
// 返回：子弹停在哪（stop）、打到 maxD 处时剩下的伤害倍数（mult）、穿过的每一段（segs：进/出距离）
function traceShot(origin, dir, power, maxD) {
  const hits = [];
  for (const s of solids) {
    const t = rayBoxT(origin, dir, s);
    if (!t || t[0] >= maxD) continue;
    if (s.airAbove != null && origin.y + dir.y * t[0] > s.airAbove) continue;
    hits.push([t[0], t[1], s]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  let cost = 0; const segs = [];
  for (const [t0, t1, s] of hits) {
    const c = penCost(s, Math.min(t1, maxD) - t0);
    if (!power || cost + c >= power) return { stop: t0, mult: 0, segs, box: s };
    cost += c; segs.push([t0, Math.min(t1, maxD)]);
  }
  return { stop: maxD, mult: power ? 1 - 0.75 * cost / power : 1, segs, box: null };
}
// ---------- 骨骼命中框：头、躯干、四肢各一根胶囊，绑在对手模型的骨骼上，跟着动作走（蹲、侧身、跑步摆臂都对得上）----------
// 部位：头 = head；躯干、手臂 = body（CS 的算法，手臂不减伤）；大腿、小腿 = legs
const HITCAPS = [ // [起点骨骼, 终点骨骼, 半径, 部位]
  ['hips', 'spine2', 0.17, 'body'], ['spine2', 'neck', 0.16, 'body'],
  ['lArm', 'lFore', 0.07, 'body'], ['lFore', 'lHand', 0.06, 'body'], ['rArm', 'rFore', 0.07, 'body'], ['rFore', 'rHand', 0.06, 'body'],
  // gear.glb 的 Hand 在腕关节。沿手掌补到中指根部，避开指尖外的枪身。
  ['lHand', 'lPalm', 0.032, 'body'], ['rHand', 'rPalm', 0.032, 'body'],
  // 托枪时手指绕护木弯曲，只沿第一指节补一小段，避免把整段手腕判定加粗。
  ['lPalm', 'lKnuckle', 0.024, 'body'], ['rPalm', 'rKnuckle', 0.024, 'body'],
  ['lUp', 'lLeg', 0.1, 'legs'], ['lLeg', 'lFoot', 0.075, 'legs'], ['rUp', 'rLeg', 0.1, 'legs'], ['rLeg', 'rFoot', 0.075, 'legs'],
];
const HEAD_R = 0.125, HEAD_LEN = 0.11; // gear.glb 头盔顶距头骨原点约 0.234 米
const _hcA = new V3(), _hcB = new V3(), _hcC = new V3(), _hcBA = new V3(), _hcOA = new V3(), _hcOC = new V3();
function rayCapsule(o, d, a, b, r) { // 射线和胶囊的最近交点距离（d 已归一化），没打中返回 -1（iq 的解析解）
  const ba = _hcBA.subVectors(b, a), oa = _hcOA.subVectors(o, a);
  const baba = ba.dot(ba), bard = ba.dot(d), baoa = ba.dot(oa), rdoa = d.dot(oa), oaoa = oa.dot(oa);
  const A = baba - bard * bard, B = baba * rdoa - baoa * bard, C = baba * oaoa - baoa * baoa - r * r * baba;
  if (A > 1e-9) {
    const h = B * B - A * C;
    if (h < 0) return -1;
    const t = (-B - Math.sqrt(h)) / A, y = baoa + t * bard;
    if (y > 0 && y < baba) return t >= 0 ? t : -1;
    const oc = _hcOC.copy(y <= 0 ? oa : _hcOC.subVectors(o, b));
    const b2 = d.dot(oc), c2 = oc.dot(oc) - r * r, h2 = b2 * b2 - c2;
    if (h2 > 0) { const t2 = -b2 - Math.sqrt(h2); return t2 >= 0 ? t2 : -1; }
    return -1;
  }
  // 射线和胶囊轴平行：只看两端的球
  let best = -1;
  for (const c of [a, b]) { const oc = _hcOC.subVectors(o, c), b2 = d.dot(oc), h2 = b2 * b2 - (oc.dot(oc) - r * r); if (h2 > 0) { const t2 = -b2 - Math.sqrt(h2); if (t2 >= 0 && (best < 0 || t2 < best)) best = t2; } }
  return best;
}
// 当前帧对手的胶囊（世界坐标）；模型还没换成真人模型时返回 null，退回老的盒子判定
function opCapsules(m = op.model) {
  if (!m || !m.real || !m.bones || !m.bones.head || !m.bones.neck) return null;
  const B = m.bones, P = (k) => B[k] && new V3().setFromMatrixPosition(B[k].matrixWorld), out = [];
  for (const [ka, kb, r, part] of HITCAPS) { const a = P(ka), b = P(kb); if (a && b) out.push({ a, b, r, part }); }
  // 贴腮时颈部斜向前伸，头盔仍随头骨转动。用同帧骨矩阵和共用模型的面罩、盔顶位置。
  const hd = P('head'), up = m.headUp.clone().transformDirection(B.head.matrixWorld);
  const fwd = m.headFwd.clone().transformDirection(B.head.matrixWorld);
  out.push({ a: hd.clone().addScaledVector(up, 0.025).addScaledVector(fwd, 0.015),
    b: hd.addScaledVector(up, HEAD_LEN).addScaledVector(fwd, -0.015), r: HEAD_R, part: 'head' });
  return out;
}
// 调试：把命中框画出来（手感实验室里的开关）
const hitDbg = { on: false, mesh: null };
function updateHitDebug() {
  const caps = hitDbg.on && op.present && op.alive ? opCapsules() : null;
  const surface = op.model?.traceGear;
  if (surface) {
    surface.showDebug(!!caps);
    if (caps) caps.splice(0, caps.length - 1);
  }
  if (!caps) { if (hitDbg.mesh) hitDbg.mesh.visible = false; return; }
  const SEG = 14, perCap = SEG * 2 * 2 * 2 + 4 * 2; // 两个圈 + 四条边
  if (!hitDbg.mesh) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * perCap * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16 * perCap * 3), 3));
    hitDbg.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 }));
    hitDbg.mesh.frustumCulled = false; hitDbg.mesh.renderOrder = 999; scene.add(hitDbg.mesh);
  }
  const pos = hitDbg.mesh.geometry.attributes.position, col = hitDbg.mesh.geometry.attributes.color; let n = 0;
  const C = { head: [1, 0.25, 0.25], body: [1, 0.85, 0.2], legs: [0.3, 0.8, 1] }, ax = new V3(), u = new V3(), v = new V3(), p = new V3(), q = new V3();
  const put = (a, c) => { pos.setXYZ(n, a.x, a.y, a.z); col.setXYZ(n, c[0], c[1], c[2]); n++; };
  for (const cp of caps) {
    ax.subVectors(cp.b, cp.a).normalize(); u.set(1, 0, 0); if (Math.abs(ax.x) > 0.9) u.set(0, 1, 0); u.cross(ax).normalize(); v.crossVectors(ax, u);
    for (const e of [cp.a, cp.b]) for (let i = 0; i < SEG; i++) {
      const a0 = i / SEG * Math.PI * 2, a1 = (i + 1) / SEG * Math.PI * 2;
      put(p.copy(e).addScaledVector(u, Math.cos(a0) * cp.r).addScaledVector(v, Math.sin(a0) * cp.r), C[cp.part]);
      put(q.copy(e).addScaledVector(u, Math.cos(a1) * cp.r).addScaledVector(v, Math.sin(a1) * cp.r), C[cp.part]);
    }
    for (let i = 0; i < 4; i++) { const a0 = i / 4 * Math.PI * 2; const off = p.set(0, 0, 0).addScaledVector(u, Math.cos(a0) * cp.r).addScaledVector(v, Math.sin(a0) * cp.r); put(q.copy(cp.a).add(off), C[cp.part]); put(q.copy(cp.b).add(off), C[cp.part]); }
  }
  hitDbg.mesh.geometry.setDrawRange(0, n); pos.needsUpdate = col.needsUpdate = true; hitDbg.mesh.visible = true;
}
function raycastOp(origin, dir) {
  if (!op.present || !op.alive) return null;
  const caps = opCapsules();
  if (caps) {
    ray.set(origin, dir);
    if (!ray.intersectsSphere(new THREE.Sphere(_hcC.set(op.pos.x, op.pos.y + 0.9, op.pos.z), 1.6))) return null; // 粗筛
    let best = null;
    if (op.model.traceGear) {
      const h = caps[caps.length - 1], t = rayCapsule(origin, dir, h.a, h.b, h.r);
      return op.model.traceGear(ray, op.model.poseId, t >= 0);
    }
    for (const c of caps) { const t = rayCapsule(origin, dir, c.a, c.b, c.r); if (t >= 0 && (!best || t < best.dist)) best = { dist: t, part: c.part }; }
    return best;
  }
  ray.set(origin, dir);
  const hb = opHitboxes();
  let best = null;
  const sphere = new THREE.Sphere(hb.head.center, hb.head.r);
  const test = (pt, part) => { if (pt) { const d = pt.distanceTo(origin); if (!best || d < best.dist) best = { dist: d, part }; } };
  test(ray.intersectSphere(sphere, new V3()), 'head');
  test(ray.intersectBox(hb.body, new V3()), 'body');
  test(ray.intersectBox(hb.legs, new V3()), 'legs');
  return best;
}

// 瞬狙：镜开到这个程度就算“开好镜”——画面切进镜内、散布用 scopedSpread 都只看这个函数
const SCOPE_SHOW = 0.85;
function scopeReady(w) { return !!(w.scope && me.ads && me.adsT >= SCOPE_SHOW); }
function currentSpread() {
  const w = WEAPONS[me.weapon];
  const hs = Math.hypot(me.vel.x, me.vel.z);
  // a：开镜程度（0 腰射 → 1 完全开镜），开镜过程中精度逐渐变好
  const a = w.noAds ? 0.6 : w.csHip ? Math.max(0.6, me.ads ? me.adsT : 0) : me.ads ? me.adsT : Math.min(me.adsT, 0.5);
  // csHip（1.7.1 AK / AR-15）：开镜找回来了，腰射保持 1.5.18 的 CS 式首发准（六成），开镜再往上收到完全准
  const L = (hip, ads) => hip + (ads - hip) * a;
  let s;
  if (w.scope) s = scopeReady(w) ? w.scopedSpread : w.spread + (w.scopedSpread - w.spread) * a * a; // 狙击：镜开到一半已经准不少，完全开好才是真准
  else s = w.spread * L(1, 0.3) + me.spray * L(1, 0.3);
  // 移动散布（CS 式）：速度降到最高速三成以下就算“站稳”，急停（松键或反向键）一下就准，不用等完全停住
  // （三成速度以上线性增加，任何速度下都不比原来差，开镜扫射这种使命召唤打法照样能用）
  const mv = clamp((hs / w.speed - 0.3) / 0.7, 0, 1);
  // 冲锋枪已有独立腰射散布，只叠加小幅移动惩罚。完全开镜时沿用原来的移动精度。
  if (w.hipMoveSpread != null) s += mv * L(w.hipMoveSpread, w.moveSpread * 0.3);
  else s += w.moveSpread * mv * (w.scope ? (scopeReady(w) ? 1.2 : 1) : L(1, 0.3));
  if (me.slideT > 0) s += w.scope ? 0.06 : 0.02;
  if (!me.onGround) s += w.airSpread;
  else {
    // 首发精准：站稳、上一串已经停了，第一枪的散布大幅收紧（狙击腰射不吃这个）
    const now = performance.now() / 1000;
    if (!(w.scope && !scopeReady(w)) && mv === 0 && now - (me.lastShotAt || 0) > 60 / w.rpm * 2.5) s *= L(0.55, 0.3);
    if (me.crouch) s *= 0.6;
  }
  // 冲锋枪腰射的基础散布随开镜收紧，步枪沿用 csHip。
  if (w.hipCone && !w.noAds && !w.csHip) s += w.hipCone * (1 - me.adsT) * (me.crouch ? 0.85 : 1);
  return s * FEEL.spread;
}

const _aimQ = new THREE.Quaternion(), _aimE = new THREE.Euler();
const FIRE_BUF = 0.15; // 半自动点击缓冲窗口（秒）
const SWITCH_BUF = 0.2; // 1.8.x：切到手枪的最后这么多秒里点的那一下，记下来到能用时自动出手
function tryFire(clicked) {
  if (!G.running || !me.alive || G.matchOver || frozen() || me.mantle) return;
  const now = performance.now() / 1000;
  const w = WEAPONS[me.weapon], a = me.ammo[me.weapon];
  const readyAt = Math.max(me.switchUntil, me.nextShot);
  if (clicked && !w.melee && now < me.switchUntil && now >= me.reloadUntil &&
      readyAt - now <= (w.secondary ? SWITCH_BUF : me.switchUntil === me.drawReadyAt ? 0.12 : 0)) {
    me.fireBuf = readyAt; me.fireBufW = me.weapon;
    return;
  }
  if (w.melee) { knifeAttack(false, clicked); return; }
  // 半自动点击缓冲（Apex / 无畏契约式）：冷却快结束前 FIRE_BUF 秒内点的那一下不吞掉，记下来到点自动打出——
  // 手枪连点、狙击拉栓刚好提前一点点按，不会“点了没反应”；换弹 / 切枪中的点击不缓冲
  if (clicked && !w.auto && now < me.nextShot && me.nextShot - now <= FIRE_BUF && now >= me.reloadUntil && now >= me.switchUntil) { me.fireBuf = me.nextShot; me.fireBufW = me.weapon; return; }
  if (now < me.nextShot || now < me.reloadUntil || now < me.switchUntil) return;
  if (me.sprint || now < me.sprintEndAt + sprintOutOf(w)) { if (clicked) me.fireQueued = true; return; } // 冲刺中不能开枪，停下后要先抬枪
  if (!w.auto && !clicked) return;
  if (a.mag <= 0) { Sound.rr('click', { vol: 0.5 }, 'click'); if (a.reserve > 0) startReload(); me.nextShot = now + 0.25; return; }
  a.mag--;
  // 射速和帧数脱钩：按住连射时下一发从“该开枪的时刻”往后排，而不是从这一帧往后排，帧数低也打得出标称射速
  const iv = 60 / w.rpm;
  me.nextShot = (!clicked && w.auto && now - me.nextShot < 0.25) ? me.nextShot + iv : now + iv; // 卡了一下（0.25 秒内）也把欠的子弹补上，一帧最多补 3 发
  // 按下即判定：鼠标事件里开的枪用此刻的视角（上一帧之后的鼠标移动也算上），不等下一帧
  { const shk = clamp(settings.camShake ?? 1, 0, 1); camera.rotation.set(clamp(me.pitch + me.recP, -1.55, 1.55) + me.punch * shk, me.yaw + me.recY, (me.roll + me.punchR) * shk); }
  camera.updateMatrixWorld();
  STATS.shots++; wstat(me.weapon).shots++; me.usedSinceSpawn = true; me.protectUntil = 0;

  const origin = camera.getWorldPosition(new V3());
  // 真实弹道和画面晃动分开：子弹只走“瞄准方向”（视角 + 后坐弹道 recP/recY），镜头顿挫 punch / 歪头 punchR 只是画面，不影响落点
  const aimQ = _aimQ.setFromEuler(_aimE.set(clamp(me.pitch + me.recP, -1.55, 1.55), me.yaw + me.recY, me.roll, 'YXZ'));
  const fwd0 = new V3(0, 0, -1).applyQuaternion(aimQ);
  const right = new V3(1, 0, 0).applyQuaternion(aimQ), up = new V3(0, 1, 0).applyQuaternion(aimQ);
  const sp = currentSpread();
  const muzzle = FP.ready ? fpMuzzleWorld() : vmMuzzleWorld();
  // 每发只有一条弹道，保留靶场和对局的共用结算。
  const n = 1, rank = { legs: 1, body: 2, head: 3 };
  let total = 0, bestPart = null, bestPt = null, end = null, pen = false, rT = null;
  const power = PEN_POWER[w.id] || 0;
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * sp;
    const dir = fwd0.clone().addScaledVector(right, Math.cos(ang) * r).addScaledVector(up, Math.sin(ang) * r).normalize();
    const oHit = G.mode === 'range' ? rangeRay(origin, dir) : raycastOp(origin, dir);
    const tr = traceShot(origin, dir, power, oHit ? oHit.dist : 400);
    let d = tr.stop;
    const wet=townV2 ? shotWater(origin,dir,d,me.weapon) : null;
    if (i < 3) for (const [t0, t1] of tr.segs) { // 穿过去的东西：两面都留弹孔
      if(wet && t0>=wet.distanceTo(origin))break;
      spawnImpact(origin.clone().addScaledVector(dir, t0), dir);
      spawnImpact(origin.clone().addScaledVector(dir, t1), dir.clone().negate());
    }
    if (oHit && tr.mult > 0) {
      d = oHit.dist;
      if (oHit.t) { if (rT && rT !== oHit.t) continue; rT = oHit.t; if (i < 3) spawnImpact(origin.clone().addScaledVector(dir, d), dir, { surf: 'metal' }); } // 靶场：打在假人上冒火星；霰弹枪一枪只算打中的第一个靶子
      else if (i < 3 && !opShielded()) spawnBlood(origin.clone().addScaledVector(dir, d), dir, oHit.part, i === 0);
      total += Math.max(1, Math.round(dmgAt(w, oHit.part, oHit.dist) * tr.mult));
      if (tr.segs.length) pen = true;
      if (!bestPart || rank[oHit.part] > rank[bestPart]) { bestPart = oHit.part; bestPt = origin.clone().addScaledVector(dir, d); }
    } else if (tr.box && !wet) impactOrWater(origin, dir, tr.stop);
    const e = wet || origin.clone().addScaledVector(dir, d);
    if (i === 0) end = e;
    if (i < 4) spawnTracer(muzzle, e);
  }
  // 靶场：开枪就收起成绩面板，再结算命中
  if (G.mode === 'range') { RANGE.shots++; if (!RANGE.drill) $('rangeRes').classList.add('hidden'); if (bestPart) rangeHit(rT, Math.round(total), bestPart, me.weapon, pen); else rangeHudUpdate(); }
  else if (bestPart) {
    if (!opShielded()) opFlinch(fwd0, bestPart, n > 1 ? 1.3 : w.scope ? 1.6 : 1, bestPt);
    onHitOpponent(Math.round(total), bestPart, me.weapon, pen);
  }
  FP.inspectT = 0;
  fpPlay('shoot', w.scope ? 60 / w.rpm : me.weapon === 7 ? .154 : 0);
  gunSound(me.weapon);
  if (G.mode === 'practice') botHeard(me.pos, true); // 枪声：机器人知道你大概在哪
  if (G.mode === 'online') net.send({ t: 'f', round: duel.round, o: [muzzle.x, muzzle.y, muzzle.z], e: [end.x, end.y, end.z], w: me.weapon });

  // 后坐力（使命召唤式）：准星按固定弹道上跳 + 左右摆，松手后自动回落一部分；镜头有一下“顿挫”
  if (now - me.lastShotAt > 60 / w.rpm * 2.5) me.burst = 0;
  if (!me.recP) me.compP = 0; if (!me.recY) me.compY = 0;
  me.burst++; me.lastShotAt = now; tide?.restart();
  // 开镜后坐力明显更小：枪口上跳、左右摆、镜头顿挫、枪身后撞都打折
  // 狙击枪例外：开镜打也是一记重踢——镜里的画面明显往上一扬，再慢慢落回来
  const adsK = me.ads ? me.adsT : 0, adsCut = w.scope ? 0 : adsK;
  const R = w.rec, ctrl = (me.crouch && me.onGround ? 0.68 : 1) * (1 - 0.45 * adsCut); // 蹲着后坐小三成
  const kUp = (me.burst <= 4 ? R.up : R.upLate) * ctrl;
  const side = (Math.sin(me.burst * 0.55) * R.side + (Math.random() - 0.5) * 2 * R.rand) * ctrl;
  if (w.scope) me.recPend = (me.recPend || 0) + kUp; else me.recP += kUp; // 狙击：上扬分几帧扬上去（约 0.1 秒），不是一帧瞬移
  me.recY -= side;
  me.punchV += R.punch * 60 * (1 - 0.75 * adsCut);           // 镜头顿挫（会弹回来）；1.8.0：开镜从留 4 成压到 2.5 成（COD 开镜几乎只有视野整体上扬，镜头不怎么抖）
  me.punchR = (Math.random() - 0.5) * R.punch * 1.5;
  const VR = VM_REC[w.id] || VM_REC.rifle; // 1.7.6：每把枪的枪身后坐分层不一样（见 VM_REC）
  me.kickZV += (w.scope ? 2.2 : 1.6) * VR.z * (1 - 0.55 * adsK);  // 枪往后撞
  me.kickRV += (w.scope ? 9 : 5) * VR.r * (1 - 0.6 * adsK);      // 枪口上扬
  FP.kYV = (FP.kYV || 0) + (Math.random() - 0.5) * 0.7 * VR.y * (1 - 0.7 * adsK); // 每枪随机左右甩
  FP.kLV = (FP.kLV || 0) - (Math.random() - 0.3) * 0.6 * VR.l * (1 - 0.7 * adsK); // 每枪随机歪，偏向右歪
  FP.climb = Math.min(VR.cm, FP.climb + VR.c * (1 - 0.5 * adsK));                 // 连射越打枪越往上走
  if (w.scope && adsK < 0.5) me.kickRV += 270; // 1.5.18 盲狙（不开镜）：原来枪口只扬 0.2° 看不出来 → 加一记大踢，约 0.07 秒扬到 6° 左右再弹回（用户：盲狙后坐应该有枪口上扬）
  me.spray = Math.min(w.sprayMax, me.spray + w.sprayGrow * (1 - 0.4 * adsK) * (me.crouch && me.onGround ? 0.75 : 1));
  me.recoil = 1;
  muzzleLight(muzzle, muzzleK(w));
  ejectCasing(w.scope, me.weapon);
  // 枪管发热：连射越多、狙击这种大威力的，停火后冒的烟越久
  me.heat = Math.min(2.6, (me.heat || 0) + (w.scope ? 1.1 : WEAPONS[me.weapon].secondary ? 0.3 : 0.17));
  if (!(me.ads && w.scope)) muzzleGas(muzzle, w); // 1.8.0：枪口喷出的薄雾（往前、往两侧散开）
  vmFlash.visible = true; flashUntil = now + FLASH_T;
  if (w.scope) {
    if (me.ads) { SC.vy += 900; SC.vx += rand(-200, 200); } // 开枪：镜筒往下一顿
    if (me.ads && me.zoomLv === 2) me.resumeZoomAt = now + 60 / w.rpm + 1.5; // 二档开的枪：拉完栓马上再开镜，直接回到二档
    me.ads = false; // 开枪即退镜（瞬狙：打完立刻回到肩上，拉栓）
    // 开枪动画（2.03 秒）按 60/rpm 秒播完：抬栓 0.69、拉栓 0.81、推栓 1.22、压栓 1.45（动画时间）
    const wi = me.weapon, act = FP.ready && FP.vms[wi].actions.shoot;
    clearSfx(); playSeq(wi, BOLT_SEQ(...(w.boltSeq || [0.69, 0.81, 1.22, 1.45])), (60 / w.rpm) / (act ? act.getClip().duration : 2.03), 0);
  }
  if (a.mag === 0 && a.reserve > 0) setTimeout(startReload, w.scope ? 900 : 200);
}
let flashUntil = 0; const FLASH_T = 0.04;

function vmMuzzleWorld() {
  // 用摄像机前方略偏右下近似枪口位置（世界坐标，用来画弹道）
  const p = camera.getWorldPosition(new V3());
  const q = camera.quaternion;
  return p.add(new V3(0.18, -0.15, -0.9).applyQuaternion(q));
}

function stopSprint(fireIntent) {
  if (!me.sprint) return;
  me.sprint = false; me.sprintTog = false;
  me.sprintEndAt = performance.now() / 1000;
  if (fireIntent) me.sprintLock = true; // 松开 Shift 之前不再自动冲刺
}
// 枪口火光把周围照亮一下（世界里一盏、手臂上一盏）
// 1.7.8：每枪随机亮度和色温（橙 → 淡黄）、指数衰减（开枪后第一帧最亮，约 0.09 秒灭，连射时一闪一闪）；
// 世界灯放到枪口前 0.4 米，照亮前面的墙和地面（太阳底下看不太出来，阴影里、室内很明显）；对手开枪也有一盏（opMuzzleLight）
const muzzleLt = new THREE.PointLight(0xffb366, 0, 12, 2); scene.add(muzzleLt);
const vmMuzzleLt = new THREE.PointLight(0xffb366, 0, 2.4, 2); vmScene.add(vmMuzzleLt);
const opMuzzleLt = new THREE.PointLight(0xffb366, 0, 12, 2); scene.add(opMuzzleLt);
const MZ_COL = [new THREE.Color(0xffa04a), new THREE.Color(0xffd6a0)], MZ_TAU = 0.024, MZ_END = 0.09;
const MZ = { me: { t: 9, k: 0, cap: 90 }, op: { t: 9, k: 0, cap: 90 } };
function muzzleK(w) { return w.sound === 'sup_rifle' ? 0.25 : w.scope ? 1.6 : w.id === 'pistol' ? 1.25 : 1; } // 消音器很暗；狙击、沙鹰更亮
// 灯离墙太近会把墙打成一片白（点光源按距离平方衰减，0.3 米处是 3 米处的 100 倍）→ 按“照到最近那面墙上有多亮”封顶：
// 前方最近的墙面最多比正午阳光亮一点（亮度 ≤ 6 × 距离²），脚下地面 ≤ 20 × 距离²；几米外的墙不受影响
const MZ_DOWN = new V3(0, -1, 0);
function mzCap(lp, rFront) { return Math.min(6 * rFront * rFront, 20 * raycastWorld(lp, MZ_DOWN, 3).dist ** 2); }
function muzzleLight(worldPos, k) {
  // 第一人称枪画在最上面，躲在矮墙、箱子后面时枪口在世界里其实已经伸进掩体：先从眼睛往灯那里打一条线，
  // 灯在墙里（或离墙不到 0.3 米）就拉回到墙前 0.3 米，不然灯在墙里会照亮墙另一边（1.7.7 之前贴着掩体开枪还会把墙打成一片白）
  const cp = camera.getWorldPosition(new V3()), lp = worldPos.clone().addScaledVector(camera.getWorldDirection(new V3()), 0.4);
  const to = lp.clone().sub(cp), L = to.length(); to.normalize();
  const h = raycastWorld(cp, to, L + 3).dist;
  let rf = h - L;
  if (h <= L + 0.3) { const nl = Math.max(0.1, h - 0.3); lp.copy(cp).addScaledVector(to, nl); rf = h - nl; }
  MZ.me.cap = mzCap(lp, Math.max(0.05, rf));
  muzzleLt.position.copy(lp);
  if (FP.ready) vmMuzzleLt.position.copy(FP.vms[me.weapon].flash.getWorldPosition(new V3())).add(new V3(0, 0.03, 0.05)); // 稍微往上、往回一点：照到枪身顶面和握枪的手
  MZ.me.t = 0; MZ.me.k = k * rand(0.75, 1.2);
  muzzleLt.color.copy(MZ_COL[0]).lerp(MZ_COL[1], Math.random()); vmMuzzleLt.color.copy(muzzleLt.color);
}
function opMuzzleLight(p, wi) {
  const w = WEAPONS[wi]; if (!w || w.melee) return;
  const dc = camera.getWorldPosition(new V3()).sub(p), dl = dc.length(); // 对手贴着墙角开枪：枪口往我这边最近的墙面也封顶
  opMuzzleLt.position.copy(p); MZ.op.t = 0; MZ.op.k = muzzleK(w) * rand(0.75, 1.2);
  MZ.op.cap = mzCap(p, dl > 0.01 ? Math.max(0.05, raycastWorld(p, dc.divideScalar(dl), 3).dist) : 3);
  opMuzzleLt.color.copy(MZ_COL[0]).lerp(MZ_COL[1], Math.random());
}
function updateMuzzleLights(dt) {
  const f = (s) => { s.t += dt; return s.t < MZ_END ? s.k * Math.exp(-s.t / MZ_TAU) : 0; };
  const a = f(MZ.me), b = f(MZ.op);
  muzzleLt.intensity = Math.min(a * 60, MZ.me.cap); vmMuzzleLt.intensity = a * 4; opMuzzleLt.intensity = Math.min(b * 60, MZ.op.cap);
}
// 抛弹壳（第一人称）
const casingGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.024, 8);
const casingMat = new THREE.MeshStandardMaterial({ color: 0xc9a043, metalness: 1, roughness: 0.3 });
const casings = [];
function ejectCasing(bolt, wi) {
  if (!FP.ready) return;
  const go = () => {
    if (!FP.ready || !me.alive) return;
    const f = FP.vms[me.weapon].flash.getWorldPosition(new V3());
    const m = new THREE.Mesh(casingGeo, casingMat);
    m.scale.setScalar(bolt ? 1.5 : 1);
    m.position.copy(f).add(new V3(0.0, 0.02, bolt ? 0.62 : 0.45));
    m.rotation.set(Math.random() * 3, 0, Math.PI / 2);
    m.userData = { v: new V3(rand(1.1, 1.7), rand(0.9, 1.4), rand(0.1, 0.4)), s: new V3(rand(-20, 20), rand(-20, 20), rand(-20, 20)), t: 0.7 };
    vmScene.add(m); casings.push(m);
    setTimeout(() => casingSound(wi), rand(380, 520));
  };
  if (bolt) setTimeout(go, 560); else go();
}
// 弹壳落地的声音：从右后方脚边传来（3D 定位），按脚下地面换音色
function casingSound(wi) {
  if (!me.alive) return;
  const sy = Math.sin(me.yaw), cy = Math.cos(me.yaw), side = rand(0.6, 1.1), back = rand(0.05, 0.35);
  const p = new V3(me.pos.x + cy * side + sy * back, me.pos.y + 0.05, me.pos.z - sy * side + cy * back);
  const surf = me.surf || 'deck';
  const o = { vol: 0.45, rate: (WEAPONS[wi].scope ? 0.78 : wi === W_PISTOL ? 1.1 : wi === W_PISTOL9 ? 1.25 : 1) * rand(0.94, 1.06), pos: p, ref: 1.2 };
  if (surf === 'wood') { o.lowpass = 2200; o.rate *= 0.82; o.vol *= 0.8; }
  else if (surf === 'hollow') o.rate *= 0.93;
  // 弹壳：按口径挑录音（9mm 手枪 / 冲锋枪、5.56 的 AR-15、7.62 的突击步枪和狙击）
  const cal = WEAPONS[wi].cal || (wi === W_PISTOL || wi === W_PISTOL9 || WEAPONS[wi].id === 'smg' ? 'cs9_' : WEAPONS[wi].id === 'ar15' ? 'cs556_' : 'cs762_');
  if (!Sound.rr(cal, { ...o, vol: o.vol * 1.1, rate: o.rate / (WEAPONS[wi].scope ? 0.82 : wi === W_PISTOL ? 1.05 : wi === W_PISTOL9 ? 1.12 : 1) })) Sound.play('casing' + ((Math.random() * 4) | 0), o);
}
// 换弹时空弹匣掉在脚前
function magDrop(wi) {
  const sy = Math.sin(me.yaw), cy = Math.cos(me.yaw);
  const p = new V3(me.pos.x - sy * 0.3 - cy * 0.15, me.pos.y + 0.02, me.pos.z - cy * 0.3 + sy * 0.15);
  const surf = me.surf || 'deck';
  const o = { vol: 0.6, rate: (wi === W_PISTOL ? 1.25 : wi === W_PISTOL9 ? 1.4 : WEAPONS[wi].scope ? 1.06 : 1) * rand(0.95, 1.05), pos: p, ref: 1.5 };
  if (surf === 'wood') { o.lowpass = 1500; o.rate *= 0.85; o.vol *= 0.85; }
  else if (surf === 'hollow') { o.rate *= 0.92; o.vol *= 1.15; }
  Sound.play('mag' + ((Math.random() * 4) | 0), o);
}
// 停火后枪口飘的余烟
// 1.7.8 是每秒 11–40 缕小烟片往上堆，叠起来是一根又浓又白、越冒越粗、四秒才停的“水蒸气柱”（用户：不真实）。
// 1.8.0 重做成写实 FPS 的样子：一条**连着的**细烟（见 TRL）——出枪口时只有枪管粗、很直，往上飘开始打卷、变宽变淡；枪一动，烟跟着拖出弧线；1 秒上下就断
function updateBarrelSmoke(dt) {
  updateWisps(dt); updateShards(SPK, dt); updateShards(CHP, dt); updateHaze(dt);
  me.heat = Math.max(0, (me.heat || 0) - dt * 0.55);
  const w = WEAPONS[me.weapon], now = performance.now() / 1000, since = now - (me.lastShotAt || 0);
  if (since < 0.05) { me.smk = Math.min(1, 0.22 + me.heat * 0.42); me.smkW = me.weapon; } // 打得越多，停火后的烟越浓、冒得越久
  let a = 0;
  if (me.smkW === me.weapon && me.alive && FP.ready && !w.melee && !(me.ads && w.scope) && !me.sprint && since > 0.07) a = (me.smk || 0) * Math.max(0, 1 - since / (0.9 + 1.2 * (me.smk || 0))) ** 1.5 * (w.sound === 'sup_rifle' ? 0.8 : 1);
  updateTrail(dt, a > 0.02 ? fpMuzzleWorld(true) : null, a);
  updateGas(dt);
}
// 枪管热浪：枪口在屏幕上的位置（第一人称场景坐标 → vmCam 投影）喂给后期的扭曲 pass；越烫越抖，开镜减弱，开镜狙击不画
const _hzP = new V3();
function updateHaze(dt) {
  const H = post && post.haze; if (!H) return;
  const w = WEAPONS[me.weapon];
  const tgt = settings.hq && G.running && me.alive && FP.ready && !w.melee && !(me.ads && w.scope) ? clamp((me.heat - 0.45) / 1.35, 0, 1) * (me.ads ? 0.6 : 1) : 0;
  H.amt = (H.amt || 0) + (tgt - (H.amt || 0)) * Math.min(1, dt * 4);
  H.enabled = H.amt > 0.01;
  if (!H.enabled) return;
  const p = FP.vms[me.weapon].flash.getWorldPosition(_hzP), dist = p.distanceTo(vmCam.position);
  p.project(vmCam);
  if (p.z > 1 || Math.abs(p.x) > 1.3 || Math.abs(p.y) > 1.3) { H.enabled = false; return; }
  const u = H.uniforms;
  u.uC.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5); u.uS.value = clamp(0.8 / Math.max(0.3, dist), 0.35, 1.6);
  u.uAmt.value = H.amt; u.uTime.value = elapsed; u.uAsp.value = innerWidth / innerHeight;
}
function updateCasings(dt) {
  for (let i = casings.length - 1; i >= 0; i--) {
    const c = casings[i], u = c.userData;
    u.t -= dt; u.v.y -= 9.8 * dt;
    c.position.addScaledVector(u.v, dt);
    c.rotation.x += u.s.x * dt; c.rotation.y += u.s.y * dt; c.rotation.z += u.s.z * dt;
    if (u.t <= 0) { vmScene.remove(c); casings.splice(i, 1); }
  }
  updateMuzzleLights(dt);
}

function startReload() {
  const w = WEAPONS[me.weapon], a = me.ammo[me.weapon];
  const now = performance.now() / 1000;
  if (!me.alive || a.mag >= w.mag || a.reserve <= 0 || now < me.reloadUntil) return;
  if (me.sprint) stopSprint(false);
  me.ads = false; clearTimeout(me._chargeTimer);
  if (G.mode === 'practice') botHearReload(now + (a.mag === 0 ? w.reloadFull : w.reload));
  const dur = a.mag === 0 ? w.reloadFull : w.reload;
  FP.inspectT = 0;
  me.reloadUntil = now + dur;
  const wi = me.weapon, kind = a.mag === 0 ? 'reloadFull' : 'reload';
  fpPlay(kind, dur);
  reloadSfx(wi, kind, dur);
  sendWeaponAct(kind, dur);
  // 1.8.0（COD）：弹匣插好（空仓：放栓 / 拉栓完）子弹就到账，后面手回到枪上那截可以用冲刺或切枪打断；原来要等整段播完，差 0.1 秒被打断就白换
  me.reloaded = false;
  me._reloadTimer = setTimeout(() => {
    if (me.weapon !== wi || !me.alive) return;
    const need = w.mag - a.mag, take = Math.min(need, a.reserve);
    a.mag += take; a.reserve -= take; me.reloaded = true;
  }, reloadInAt(wi, kind, dur) * 1000);
}
function reloadInAt(wi, kind, dur) { // 子弹到账的时刻（秒）：最后一个关键动作（插弹匣 / 放栓）之后 0.08 秒
  const ev = ((RELOAD_SFX[wi] || {})[kind] || []).filter((e) => /magin|bolt|charge|slide|rack/.test(e[1])), act = FP.ready && FP.vms[wi] && FP.vms[wi].actions[kind];
  return ev.length && act ? Math.min(dur, ev[ev.length - 1][0] * dur / clipEnd(wi, kind, act) + 0.08) : dur;
}
function cutReload(now) { // 弹匣已经插好，剩下的收尾动作不做了，直接去跑
  sendWeaponAct('cut');
  me.reloadUntil = now; const vm = FP.ready && FP.vms[me.weapon], o = vm && vm.overlay;
  if (o && /^reload/.test(o.name)) { o.cut = true; o.fade = 0.2; } // 动作和取景一起 0.2 秒淡出
}
// ---------- 换弹音效：按各把枪换弹动画里卸弹匣、插弹匣、拉机柄的时刻（动画时间，秒）放真实录音 ----------
// 时刻是从骨骼动画里量出来的；动画按换弹时长缩放，所以实际时刻 = 动画时刻 × 换弹时长 / 动画长度
const SFX_POOL = { r_magout: 2, r_magin: 3, sw_cloth: 4, k_swish: 4, k_heavy: 3, k_draw: 3, k_hit: 3, k_wall: 3 };
function sfx(name, opts) { if (SFX_POOL[name]) Sound.pick(name, SFX_POOL[name], opts); else Sound.play(name, opts); }
const BOLT_SEQ = (up, back, fwd, down) => [[up, 'bolt_up', 1, 0.5], [back, 'bolt_back', 1, 0.6], [fwd, 'bolt_fwd', 1, 0.6], [down, 'bolt_down', 1, 0.5]];
// 1.8.0：换弹表里的时刻 = 画面上那一下真正发生的时刻（弹匣离开 / 插到底、机柄拉到底、枪机撞上），按弹匣和手的骨骼逐 0.05 秒重新量过（手模动作第一轮/mag2.mjs、mag3.mjs、uz.mjs）。
// 音效文件自己还有起手：[最响那一下在文件第几秒, 从文件第几秒开始放]，播的时候提前这么多，最响那一下正好落在画面那一刻。
// 改前（秒）：插弹匣的声音 AR-15 早 0.32（空仓早 0.44）、沙鹰早 0.19、UZI 晚 0.32；拉栓的声音 AK 晚 0.24、UZI 晚 0.63
const SFX_LEAD = { r_magout: [0.08, 0], r_magin: [0.11, 0], p_magout: [0.06, 0], p_magin: [0.14, 0], p_slide_rel: [0.07, 0], sw_charge: [0.26, 0], sw_bolt: [0.08, 0.4] };
const RELOAD_SFX = {
  0: { reload: [[0.35, 'sw_cloth', 1, 0.3], [1.16, 'r_magout'], [1.9, 'r_magin']],
       reloadFull: [[1.16, 'r_magout'], [1.9, 'r_magin'], [2.62, 'sw_charge']] },
  1: { reload: [[0.4, 'r_magout', 1.1], [1.21, 'r_magin', 1.08]],
       reloadFull: [[0.43, 'r_magout', 1.1], [1.21, 'r_magin', 1.08], ...BOLT_SEQ(2.07, 2.2, 2.63, 2.83)] }, // 1.7.1 新狙击：弹匣第 74 帧松开、97 帧插好；空仓接拉栓（第 20–46 帧）
  3: { reload: [[0.1, 'sw_cloth', 1, 0.25], [0.37, 'r_magout', 1.12], [1.39, 'r_magin', 1.12]], // MP7A1：按弹匣骨骼实测
       reloadFull: [[0.1, 'sw_cloth', 1, 0.25], [0.32, 'r_magout', 1.12], [1.07, 'r_magin', 1.12], [1.74, 'sw_charge', 1.08]] },
  4: { reload: [[0.15, 'p_magout'], [0.5, 'sw_cloth', 1, 0.25], [2.08, 'p_magin'], [2.75, 'sw_cloth', 1, 0.25]],
       reloadFull: [[0.33, 'p_magout'], [1.42, 'p_magin'], [2.27, 'p_slide_rel']] },
  // HK416 source frames 284/399 and 473/590/620, played at the game's reload duration.
  7: { reload: [[.21,'sw_cloth',1,.22],[34/30,'r_magout',1.05],[149/30,'r_magin',1.05]],
       reloadFull: [[23/30,'r_magout',1.05],[140/30,'r_magin',1.05],[170/30,'sw_bolt',1,.6]] },
  8: { reload: [[0.1, 'sw_cloth', 1, 0.25], [0.32, 'r_magout', 1.2], [1.06, 'r_magin', 1.2]],
       reloadFull: [[0.32, 'r_magout', 1.2], [1.31, 'r_magin', 1.2], [2.08, 'sw_charge', 1.15]] },
  9: { reload: [[0.1, 'sw_cloth', 1, 0.25], [0.9, 'r_magout', 1.1], [2.0, 'r_magin', 1.1], [2.8, 'sw_charge', 1.1]],
       reloadFull: [[0.1, 'sw_cloth', 1, 0.25], [0.9, 'r_magout', 1.1], [2.0, 'r_magin', 1.1], [2.8, 'sw_charge', 1.1]] },
};
function playSeq(wi, seq, scale, offset, alive, lead) { // lead：时刻是画面时刻，按 SFX_LEAD 提前放
  for (const [t, name, rate = 1, vol = 0.55] of seq) {
    const L = lead && SFX_LEAD[name], ms = L ? Math.max(0, (t - offset) * scale - L[0] / rate) * 1000 : (t - offset) * scale * 1000; if (ms < -20) continue;
    me._sfxTimers.push(setTimeout(() => { if (me.weapon === wi && me.alive && (!alive || alive())) sfx(name, { vol, rate: rate * rand(0.96, 1.04), from: L ? L[1] : 0 }); }, Math.max(0, ms)));
  }
}
function clearSfx() { for (const t of me._sfxTimers) clearTimeout(t); me._sfxTimers.length = 0; }
function reloadSfx(wi, kind, dur) {
  clearSfx();
  const ev = (RELOAD_SFX[wi] || {})[kind]; if (!ev) return;
  const vm = FP.ready ? FP.vms[wi] : null, act = vm && vm.actions[kind];
  const clipDur = act ? clipEnd(wi, kind, act) : ev[ev.length - 1][0] + 0.5;
  playSeq(wi, ev, dur / clipDur, 0, () => performance.now() / 1000 < me.reloadUntil + 0.05, true);
  // 退弹匣后大约半秒，弹匣落地
  const mo = ev.find((e) => /magout/.test(e[1]));
  if (mo) me._sfxTimers.push(setTimeout(() => { if (me.weapon === wi && me.alive && performance.now() / 1000 < me.reloadUntil + 0.05) magDrop(wi); }, (mo[0] * dur / clipDur + 0.5) * 1000));
}
// ---------- 切枪：先把手上的枪收走，再掏新枪；每条命第一次掏出某把枪时拉一下栓 ----------
const HOLSTER_T = 0.13, RAISE_T = 0.42, KNIFE_READY = 0.25; // 1.8.x：掏刀 0.25 秒能划（原来和枪一样 0.55）
const drawDelay = wi => wi === W_KNIFE ? KNIFE_READY : HOLSTER_T + RAISE_T;
function sendWeaponAct(k, d) {
  if (G.mode === 'online') net.send({ t: 'act', round: duel.round, life: duel.life, k, w: me.weapon, d });
}
// 拉栓 / 上膛：从模型自带动画里截一段（换弹动画结尾或狙击开枪后的拉栓），at = 拉动那一下在动画里的时间，配音效
const CHARGE = {
  0: { clip: 'reloadFull', from: 2.15, at: 2.62, speed: 1.15, snd: 'sw_charge' },          // 步枪：手从上面绕过去拉机柄
  1: { clip: 'shoot', from: 0.6, speed: 1.1, seq: BOLT_SEQ(0.69, 0.81, 1.22, 1.45) },                // 狙击：抬栓、拉栓、推栓、压栓
  3: { clip: 'reloadFull', from: 1.45, at: 1.74, speed: 1.1, snd: 'sw_charge', rate: 1.08 }, // 冲锋枪（MP7A1）：拉枪尾的机柄
  4: { clip: 'reloadFull', from: 1.95, at: 2.24, speed: 1.1, snd: 'p_slide_rel' },           // 手枪：拉套筒
  8: { clip: 'reloadFull', from: 1.65, at: 2.08, speed: 1.15, snd: 'sw_charge', rate: 1.15 },  // UZI：拉顶盖上的机柄
};
function switchWeapon(i) {
  if (i === 2 || i === 10) i = 0;
  if (i === 11) i = W_KNIFE;
  if (i === me.weapon || !me.alive) return;
  if (me.weapon === W_KNIFE) cancelMelee();
  clearTimeout(me._reloadTimer); clearTimeout(me._drawTimer); clearTimeout(me._chargeTimer);
  me.reloadUntil = 0; clearSfx();
  // 冷却随这把枪保留，切副武器无需等狙击拉栓，切回来也不能跳过拉栓。
  if (!WEAPONS[me.weapon].melee) me.ammo[me.weapon].readyAt = me.nextShot;
  me.nextShot = me.ammo[i]?.readyAt || 0;
  me.lastWeapon = me.weapon;
  me.weapon = i; me.heat = 0;
  me.ads = false;
  me.spray = 0;
  const toKnife = i === W_KNIFE;
  me.drawReadyAt = me.switchUntil = performance.now() / 1000 + drawDelay(i);
  sendWeaponAct('draw');
  me.fireQueued = false; me.fireBuf = 0;
  if (FP.ready) {
    fpStopOverlay();
    FP.holsterFrom = Math.max(0, FP.lastDA || 0);
    FP.holsterT = FP.holsterDur = toKnife ? .06 : HOLSTER_T;
  } else drawWeapon();
  Sound.pick('sw_holster', 2, { vol: 0.28, rate: rand(0.95, 1.08) });
}
function drawWeapon() {
  FP.shown = me.weapon; FP.holsterT = 0;
  const wi = me.weapon, first = !me.charged.has(wi);
  me.charged.add(wi);
  const vm = FP.ready ? FP.vms[wi] : null;

  // 枪：drawSkip 跳过开头空画面；drawTime 0.42 = 收完枪后正好在能开枪那一刻到位（AK、M4、SCAR、MP7、UZI、沙鹰；狙击保留 0.5）
  if (vm && vm.actions.draw) { FP.drawT = vm.def.drawSwing ? 0 : 1; if (vm.def.drawSwing) FP.drawDur = vm.def.drawSwing; fpPlay('draw', vm.def.drawTime || RAISE_T + 0.08, vm.def.drawSkip); } // 有自带掏枪动作的
  else { FP.drawT = 0; FP.drawDur = RAISE_T; }                                  // 其它：程序动作（侧着翻进来、到位时晃一下）
  if (wi === W_KNIFE) {
    sfx('k_draw', { vol: .46, rate: rand(1.04, 1.1) });
    me._drawTimer = setTimeout(() => {
      if (me.weapon !== wi || !me.alive || !G.running) return;
      Sound.pick('sw_cloth', 4, { vol: .26, rate: 1.14 });
      Sound.play('sw_clack', { vol: .135, rate: 1.42 });
    }, 133);
  }
  else {
    Sound.pick('sw_cloth', 4, { vol: 0.32, rate: rand(0.92, 1.1) });
    me._drawTimer = setTimeout(() => { if (me.weapon === wi) Sound.play('sw_clack', { vol: 0.38, rate: rand(0.95, 1.1) * (WEAPONS[wi].secondary ? 1.25 : 1) }); }, RAISE_T * 780);
  }
  if (first && CHARGE[wi] && FP.ready) me._chargeTimer = setTimeout(() => fpCharge(wi), (vm && vm.actions.draw && vm.def.drawTime || RAISE_T) * 850);
}
function fpCharge(wi) {
  const c = CHARGE[wi], vm = FP.vms[wi], now = performance.now() / 1000;
  if (!c || !vm || me.weapon !== wi || !me.alive || me.ads || me.sprint || now < me.reloadUntil) return;
  const a = vm.actions[c.clip]; if (!a) return;
  if (vm.overlay && vm.overlay.a !== a) vm.overlay.a.stop();
  a.reset(); a.setEffectiveTimeScale(c.speed); a.setEffectiveWeight(0); a.play(); a.time = c.from;
  const ov = vm.overlay = { a, name: 'charge', fadeIn: 0, end: clipEnd(wi, c.clip, a), ev: c.seq ? [] : [[c.at, c.snd]], evI: 0 }; // end / ev：不等动画尾巴；拉到底那一下枪和镜头顿一下
  playSeq(wi, c.seq || [[c.at, c.snd, c.rate || 1, 0.6]], 1 / c.speed, c.from, () => vm.overlay === ov, !c.seq);
}
// 拉栓是纯动作：开枪、开镜、换弹、冲刺都会立刻打断它（不耽误打架）
function fpCancelCharge() {
  clearTimeout(me._chargeTimer);
  if (!FP.ready) return;
  const vm = FP.vms[me.weapon];
  if (vm && vm.overlay && vm.overlay.name === 'charge') vm.overlay.a.paused = true; // 暂停后在 updateViewmodel 里淡出
}
function canAds() {
  if (WEAPONS[me.weapon].noAds) return false; // 1.5.18 步枪不开镜（用户要 CS 式）；1.7.1 用户要回 AK 和 M4 的开镜，1.7.2 SCAR-H 也开镜了——现在没有枪用 noAds
  const now = performance.now() / 1000;
  if (!me.alive || G.matchOver || now < me.reloadUntil || now < me.switchUntil) return false;
  if (WEAPONS[me.weapon].scope && now < me.nextShot) return false;
  return true;
}
function toggleAds() {
  if (!me.ads && !canAds()) return;
  if (me.ads && !me.alive) return;
  if (me.sprint) stopSprint(true);
  // 狙击：开着一档镜再按右键 → 切到二档；二档再按才退出
  if (me.ads && WEAPONS[me.weapon].adsFov2 && me.zoomLv !== 2) { me.zoomLv = 2; Sound.rr('click', { vol: 0.35, rate: 0.75 }, 'click'); return; }
  me.ads = !me.ads;
  if (me.ads) fpCancelCharge();
}

// ---------- 弹道、弹孔 ----------
const fx = [];
// 曳光：一道发光的短光条从枪口按子弹速度飞向落点（不再是一根瞬间出现的细线），
// 光条始终侧对镜头（绕自身轴转向摄像机），远处也看得见；头亮尾暗
const tracerTex = canvasTex(128, 16, (g) => {
  const gr = g.createLinearGradient(0, 0, 128, 0);
  gr.addColorStop(0, 'rgba(255,170,60,0)'); gr.addColorStop(0.7, 'rgba(255,215,140,.55)'); gr.addColorStop(0.97, 'rgba(255,250,225,1)'); gr.addColorStop(1, 'rgba(255,250,225,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 16);
  const v = g.createLinearGradient(0, 0, 0, 16); v.addColorStop(0, 'rgba(0,0,0,1)'); v.addColorStop(0.5, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = v; g.fillRect(0, 0, 128, 16);
});
const tracerMat = new THREE.MeshBasicMaterial({ map: tracerTex, color: new THREE.Color(3, 2.3, 1.5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }); // 颜色超过 1：够亮，泛光会把它晕开
const tracerGeo = new THREE.PlaneGeometry(1, 1).translate(-0.5, 0, 0); // 原点在光条的头上
const TRACER_SPEED = 420; // 米/秒（比真子弹慢，肉眼才看得到飞行）
const _trM = new THREE.Matrix4(), _trS = new V3(), _trN = new V3(), _trC = new V3();
function spawnTracer(a, b, w = 0.022) {
  const dist = a.distanceTo(b); if (dist < 0.5) return;
  const m = new THREE.Mesh(tracerGeo, tracerMat); m.frustumCulled = false; m.matrixAutoUpdate = false;
  scene.add(noRefl(m));
  const life = dist / TRACER_SPEED + 0.03;
  fx.push({ obj: m, life, max: life, kind: 'tracer', a: a.clone(), dir: b.clone().sub(a).divideScalar(dist), dist, w, len: Math.min(5, 1.2 + dist * 0.12) });
  updateTracer(fx[fx.length - 1]);
}
function updateTracer(f) {
  const t = Math.min(f.dist, (f.max - f.life) * TRACER_SPEED + 0.6), len = Math.min(f.len, t);
  const head = _trC.copy(f.a).addScaledVector(f.dir, t);
  _trN.subVectors(camera.position, head); // 光条绕自身轴转向镜头
  _trS.crossVectors(f.dir, _trN); if (_trS.lengthSq() < 1e-10) _trS.set(0, 1, 0).cross(f.dir); _trS.normalize(); _trN.crossVectors(_trS, f.dir).normalize();
  const wd = Math.max(f.w, camera.position.distanceTo(head) * 0.004); // 宽度跟距离成正比：远近看起来都是两三个像素粗
  _trM.makeBasis(_trT.copy(f.dir).multiplyScalar(len), _trS.multiplyScalar(wd), _trN);
  _trM.setPosition(head);
  f.obj.matrix.copy(_trM); f.obj.matrixWorldNeedsUpdate = true;
  f.obj.visible = t > 0.3;
}
const _trT = new V3();
// 开局时把弹着、曳光、枪口火舌这些特效的着色器先编译一遍（在镜头前摆一份、画一帧再拿掉），
// 不然第一次开枪那一下要现编着色器，会卡掉几十毫秒、连射少打几发
function warmFx() {
  warmFx.done = true;
  const fwd = new V3(0, 0, -1).applyQuaternion(camera.quaternion), p = camera.position.clone().addScaledVector(fwd, 3), tmp = [];
  const add = (o) => { o.position.copy(p); o.scale.setScalar(0.001); o.frustumCulled = false; scene.add(o); tmp.push(o); };
  add(new THREE.Mesh(tracerGeo, tracerMat)); add(new THREE.Sprite(emberMat)); add(new THREE.Sprite(chipMat)); add(new THREE.Sprite(sparkMat));
  for (const k in bulletHoleMat) add(new THREE.Mesh(flamePlaneGeo, bulletHoleMat[k]));
  add(new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0 })));
  const fls = FP.vms.filter((v) => v.flame && v.holder.visible);
  fls.forEach((v) => { v.flame.visible = true; v.flame.scale.multiplyScalar(0.001); });
  const hz0 = !!(post && post.haze.enabled), wsE = [DST].filter((S) => !S.list.length); // 粉尘：画一缕透明的；热浪 pass 开一帧；枪口烟（薄雾、细烟）各画一片透明的
  const gasE = !GAS.list.length, trlE = !TRL.pts.length;
  if (gasE) { GAS.P.set([p.x, p.y, p.z, 0.001], 0); GAS.D.set([0, 0, 0, 0], 0); GAS.geo.instanceCount = 1; for (const k of ['iP', 'iD']) GAS.geo.attributes[k].needsUpdate = true; }
  if (trlE) { TRL.pos.fill(p.x, 0, 12); TRL.geo.attributes.position.needsUpdate = true; TRL.geo.setDrawRange(0, 6); }
  for (const S of wsE) { S.pos.set([p.x, p.y, p.z], 0); S.D.set([0.001, 0, 0, 0], 0); S.C.set([0, 0, 0], 0); S.geo.setDrawRange(0, 1); for (const k of ['position', 'aD', 'aC']) S.geo.attributes[k].needsUpdate = true; }
  const shE = [SPK, CHP].filter((S) => !S.list.length); // 火星 / 碎屑：各画一片透明的
  for (const S of shE) { S.H.set([p.x, p.y, p.z], 0); S.T.set([p.x, p.y + 0.001, p.z], 0); S.C.set([0, 0, 0, 0], 0); S.W[0] = 0.001; S.geo.instanceCount = 1; for (const k of ['iH', 'iT', 'iC', 'iW']) S.geo.attributes[k].needsUpdate = true; }
  if (post) { post.haze.uniforms.uAmt.value = 0; post.haze.enabled = true; }
  try { renderMain(); } finally {
    for (const S of wsE) S.geo.setDrawRange(0, 0);
    if (gasE) GAS.geo.instanceCount = 0;
    if (trlE) TRL.geo.setDrawRange(0, 0);
    for (const S of shE) S.geo.instanceCount = 0;
    if (post) post.haze.enabled = hz0;
    fls.forEach((v) => { v.flame.visible = false; v.flame.scale.multiplyScalar(1000); });
    tmp.forEach((o) => scene.remove(o));
  }
}
const decalTex = canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.35, 'rgba(20,15,10,.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});
const decalMat = new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
const sparkMat = new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
// ---- 分材质弹着：金属 = 火星四溅 + 一圈刮亮的漆；木头 = 木屑 + 黄土色粉尘 + 毛边弹孔 ----
const holeTex = (wood, conc) => canvasTex(64, 64, (g) => {
  g.translate(32, 32);
  if (conc) { // 混凝土：崩掉一块的浅色坑（不规则多边形）+ 几道放射裂纹 + 深色洞
    g.fillStyle = 'rgba(215,212,204,.8)'; g.beginPath();
    for (let k = 0; k < 11; k++) { const a = k / 11 * 6.28, r = 10 + Math.random() * 9; k ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(r, 0); }
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(40,38,35,.55)'; g.lineWidth = 1.2;
    for (let k = 0; k < 5; k++) { const a = Math.random() * 6.28, r = 14 + Math.random() * 14; g.beginPath(); g.moveTo(Math.cos(a) * 6, Math.sin(a) * 6); g.lineTo(Math.cos(a + 0.2) * r * 0.6, Math.sin(a + 0.2) * r * 0.6); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke(); }
  } else if (wood) { // 木头：浅色的撕裂毛边（几道长短不一的木刺）+ 深色洞
    g.fillStyle = 'rgba(205,170,120,.75)';
    for (let k = 0; k < 9; k++) { g.save(); g.rotate(k / 9 * 6.28 + Math.random() * 0.5); g.beginPath(); g.moveTo(-3, 0); g.lineTo(0, 9 + Math.random() * 16); g.lineTo(3, 0); g.fill(); g.restore(); }
  } else { // 金属：漆被刮掉的一圈亮边 + 外圈一点熏黑
    const gr = g.createRadialGradient(0, 0, 4, 0, 0, 20);
    gr.addColorStop(0, 'rgba(200,200,195,.9)'); gr.addColorStop(0.45, 'rgba(120,118,112,.55)'); gr.addColorStop(0.7, 'rgba(25,22,20,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 20, 0, 6.28); g.fill();
  }
  const c = g.createRadialGradient(0, 0, 0, 0, 0, wood ? 9 : conc ? 6 : 7);
  c.addColorStop(0, 'rgba(0,0,0,1)'); c.addColorStop(0.7, 'rgba(10,8,6,.95)'); c.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = c; g.beginPath(); g.arc(0, 0, wood ? 9 : conc ? 6 : 7, 0, 6.28); g.fill();
});
const bulletHoleMat = {
  metal: new THREE.MeshBasicMaterial({ map: holeTex(false), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
  wood: new THREE.MeshBasicMaterial({ map: holeTex(true), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
  concrete: new THREE.MeshBasicMaterial({ map: holeTex(false, true), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
};
const concChipMat = new THREE.SpriteMaterial({ map: chipTex0(), color: 0x9c988f, transparent: true, depthWrite: false });
function chipTex0() { return canvasTex(16, 16, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(3, 4); g.lineTo(12, 2); g.lineTo(14, 11); g.lineTo(6, 14); g.fill(); }); } // 混凝土碎块：不规则四边形
const chipTex = canvasTex(16, 16, (g) => { g.fillStyle = '#fff'; g.fillRect(5, 2, 6, 12); });
const chipMat = new THREE.SpriteMaterial({ map: chipTex, color: 0x8a6a45, transparent: true, depthWrite: false });
const emberMat = new THREE.SpriteMaterial({ map: flashTex, color: 0xffb050, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
const decals = [], _vDown = new V3(0, -1, 0);
const decalGeo = new THREE.PlaneGeometry(1, 1); // 1.5.3：弹孔 / 血迹共用一块单位平面按尺寸缩放（以前每发 new 一个、移除时不 dispose，长局几何体每分钟涨 100+）
const impSnd = { t: 0 };
function spawnImpact(p, dir, opts = {}) {
  if (opts.fx === 'water') { waterFx(p, 0, opts.quiet); return; }   // 1.8.0：打在河面上——溅水、涟漪、水声，不留弹孔、不出烟尘
  // 找出撞到的是盒子的哪个面，用来摆弹孔方向；顺便知道打到的是什么材质
  let best = null, bd = 1e9, box = null, bf = 0;
  for (const s of solids) {
    if (!s.containsPoint(_tmp2.copy(p).addScaledVector(dir, 0.01))) continue;
    const faces = [[Math.abs(p.x - s.min.x), new V3(-1, 0, 0)], [Math.abs(p.x - s.max.x), new V3(1, 0, 0)],
      [Math.abs(p.y - s.min.y), new V3(0, -1, 0)], [Math.abs(p.y - s.max.y), new V3(0, 1, 0)],
      [Math.abs(p.z - s.min.z), new V3(0, 0, -1)], [Math.abs(p.z - s.max.z), new V3(0, 0, 1)]];
    for (let fi = 0; fi < 6; fi++) if (faces[fi][0] < bd) { bd = faces[fi][0]; best = faces[fi][1]; box = s; bf = fi; }
  }
  // 1.7.9：效果种类——精模上那一面贴的是什么（见 tagSiteFx）；没有精模（测试地图、中国风地图、精模没载入）按灰盒子材质，红砖墙标的是砌块
  const fxk = opts.fx || (box && ((bd < 0.05 && box.fxF && box.fxF[bf]) || box.fx)) || (box && box.surf === 'wood' ? 'wood' : box && box.surf === 'concrete' ? 'concrete' : 'metal');
  const surf = opts.surf || (fxk === 'wood' ? 'wood' : fxk === 'metal' ? 'metal' : 'concrete'), wood = surf === 'wood', conc = surf === 'concrete'; // surf：弹孔、弹着声（录音只有木 / 铁 / 混凝土三类）
  const block = fxk === 'block', bag = fxk === 'bag', soft = fxk === 'rubber';
  const n = best && bd < 0.05 ? best : dir.clone().negate();
  if (best && bd < 0.05 && p.y < 25) {
    let sz = wood ? rand(0.1, 0.13) : conc ? rand(0.09, 0.12) : rand(0.065, 0.085);
    const m = new THREE.Mesh(decalGeo, (bag && bulletHoleMat.metal) || bulletHoleMat[surf] || decalMat); if (bag) sz *= 0.8; m.scale.set(sz, sz, 1); // 水泥袋：纸上一个小黑洞
    m.position.copy(p).addScaledVector(best, 0.005);
    m.lookAt(_tmp.copy(m.position).add(best)); m.rotateZ(Math.random() * 6.28);
    scene.add(noRefl(m));
    decals.push(m);
    if (decals.length > (G.mode === 'range' ? 300 : 80)) scene.remove(decals.shift()); // 靶场多留一些，看得出整串弹道
  }
  // 反弹方向：入射方向按法线镜像，再往法线那边掰一点
  const refl = dir.clone().addScaledVector(n, -2 * dir.dot(n)).lerp(n, 0.35).normalize();
  const far = camera.position.distanceToSquared(p) > 60 * 60, cnt = far ? 0.4 : 1;
  if (opts.light) { // 爆炸里的碎片：只要一点火星
    const s = new THREE.Sprite(sparkMat); s.position.copy(p); s.scale.set(0.25, 0.25, 1); scene.add(noRefl(s));
    fx.push({ obj: s, life: 0.08, max: 0.08, kind: 'spark' });
    return;
  }
  // 1.7.9：碎渣 / 火星落到哪一层地面（从弹着点往下打一条线）；粉尘、碎渣的亮度看弹着点在不在太阳底下
  const p0 = p.clone().addScaledVector(n, 0.03), fd = raycastWorld(_tmp4.copy(p0).setY(p0.y + 0.02), _vDown, 8).dist, floor = fd < 8 ? p0.y + 0.02 - fd + 0.004 : -1e9;
  const lit = sunLitAt(p0), jit = (sx, sy0, sy1) => new V3(rand(-sx, sx), rand(sy0, sy1), rand(-sx, sx));
  if (bag) {
    // 水泥袋：牛皮纸一破，整股水泥粉“噗”地喷出来（大、慢、发灰），带出几片纸屑在空中飘
    for (let k = 0; k < (far ? 1 : 3); k++) emitDust(p0, n.clone().multiplyScalar(rand(1.4, 2.6)).add(jit(0.5, 0, 0.5)), rand(0.8, 1.2), 0.08, rand(0.45, 0.65), 0.75,
      { drag: 4, buoy: -0.12, tint: [0.86, 0.85, 0.82], lit, sunK: 0.35, fade: 1.1, rise: 0.04 });
    for (let k = 0; k < (far ? 1 : 2); k++) emitDust(p0.clone().addScaledVector(n, 0.12), n.clone().multiplyScalar(rand(0.25, 0.45)).add(jit(0.15, -0.15, -0.02)), rand(2.2, 3), 0.2, rand(0.9, 1.3), 0.35,
      { drag: 1.2, buoy: -0.1, sw: 0.05, sf: 1.3, rv: rand(-0.25, 0.25), tint: [0.84, 0.83, 0.8], lit, sunK: 0.35, fade: 1.5, rise: 0.12 });
    for (let k = 0; k < Math.round(rand(2, 4) * cnt); k++) { const w = rand(0.012, 0.02); // 纸屑：大片、轻，翻着慢慢飘下来
      emitShard(CHP, p0, refl.clone().multiplyScalar(rand(1, 2.5)).add(jit(0.8, 0.2, 0.8)), { life: rand(1.4, 2.2), w, len: w * 1.2, spin: rand(6, 12), col: [0.82, 0.7, 0.5], floor, bounce: 0, drag: 3.5, g: 3, lit }); }
  } else if (conc || block || soft) {
    // 混凝土：粉尘先一股顺着法线喷出来（快、很快减速），再一团慢慢散开、往下沉；白天亮背景下也要看得见，颜色偏亮
    // 水泥砌块（加气块那种，软、多孔）：粉尘更多更白、块更大更碎，不擦火星；橡胶：只一点深色碎末
    const dc = block ? [1.04, 1.03, 1.0] : soft ? [0.35, 0.34, 0.33] : [1.0, 0.97, 0.91], dk = block ? 1.3 : soft ? 0.5 : 1;
    for (let k = 0; k < (far ? 1 : soft ? 1 : 3); k++) emitDust(p0, n.clone().multiplyScalar(rand(2.2, 4)).add(jit(0.6, -0.2, 0.5)), rand(0.45, 0.75) * dk, 0.05, rand(0.32, 0.5) * dk, 0.6,
      { drag: 5, buoy: -0.1, tint: dc, lit, sunK: 0.35, fade: 1.2, rise: 0.04 });
    if (!soft) for (let k = 0; k < (far ? 1 : block ? 3 : 2); k++) emitDust(p0.clone().addScaledVector(n, 0.1), n.clone().multiplyScalar(rand(0.3, 0.6)).add(jit(0.15, -0.12, 0)), rand(1.6, 2.4) * dk, 0.15, rand(0.8, 1.1) * dk, 0.3,
      { drag: 1.4, buoy: -0.06, sw: 0.05, sf: 1.5, rv: rand(-0.3, 0.3), tint: dc, lit, sunK: 0.35, fade: 1.6, rise: 0.15 });
    for (let k = 0; k < Math.round(rand(8, 12) * cnt * (soft ? 0.4 : 1)); k++) { const w = rand(0.007, 0.016) * (block ? 1.4 : 1); // 渣：小、硬，顺着反弹方向崩出去，落地弹一下
      const col = soft ? [0.12, 0.12, 0.12] : block ? (Math.random() < 0.6 ? [0.82, 0.81, 0.78] : [0.68, 0.67, 0.64]) : Math.random() < 0.5 ? [0.66, 0.64, 0.6] : [0.48, 0.47, 0.44];
      emitShard(CHP, p0, refl.clone().multiplyScalar(rand(2, 6) * (block ? 0.8 : 1)).add(jit(1.5, -0.3, 1.5)), { life: rand(0.9, 1.5), w, len: w * 0.7, spin: rand(15, 35), col, floor, bounce: block ? 0.2 : 0.35, drag: 0.8, lit }); }
    // 混凝土、砌块不出火星（1.5.1 用户反馈过：打楼板冒金属火星不对）
  } else if (wood) {
    for (let k = 0; k < Math.round(rand(10, 14) * cnt); k++) { // 木刺：细长、浅色（木头里面的颜色），翻着飞出去，落地弹一下；几根大的
      const big = k < 3, L = big ? rand(0.05, 0.08) : rand(0.02, 0.045);
      emitShard(CHP, p0, refl.clone().multiplyScalar(rand(1.5, 4.5) * (big ? 0.7 : 1)).add(jit(1.2, 0, 1.6)), { life: rand(1.0, 1.6), w: big ? rand(0.008, 0.011) : rand(0.005, 0.008), len: L, spin: rand(10, 24), col: Math.random() < 0.65 ? [0.86, 0.68, 0.44] : [0.58, 0.42, 0.25], floor, bounce: 0.25, drag: 1.5, lit });
    }
    // 木屑粉：比混凝土少得多、小、偏黄，很快落下
    for (let k = 0; k < (far ? 1 : 2); k++) emitDust(p0, n.clone().multiplyScalar(rand(1.2, 2.2)).add(jit(0.4, 0, 0.4)), rand(0.4, 0.6), 0.03, rand(0.16, 0.24), 0.32,
      { drag: 5, buoy: -0.15, tint: [0.95, 0.78, 0.55], lit, sunK: 0.35, fade: 1.3, rise: 0.05 });
  } else {
    const fl = new THREE.Sprite(sparkMat); fl.position.copy(p).addScaledVector(n, 0.02); fl.scale.set(0.22, 0.22, 1); scene.add(noRefl(fl)); // 一下白亮的撞击闪光
    fx.push({ obj: fl, life: 0.05, max: 0.05, kind: 'spark' });
    for (let k = 0; k < Math.round(rand(10, 16) * cnt); k++) // 火星：顺着反弹方向喷出去，拖着亮尾巴，落地还能再蹦一下
      emitShard(SPK, p.clone().addScaledVector(n, 0.01), refl.clone().multiplyScalar(rand(4, 11)).add(jit(2, -0.5, 2)), { life: rand(0.22, 0.55), w: rand(0.007, 0.011), trail: rand(0.018, 0.03), heat: rand(0.85, 1), g: 9.8, drag: 1.8, floor, bounce: 0.45 });
    for (let k = 0; k < Math.round(3 * cnt); k++) // 几颗慢的、往下掉的
      emitShard(SPK, p.clone().addScaledVector(n, 0.01), refl.clone().multiplyScalar(rand(1, 3)).add(jit(0.8, 0, 1)), { life: rand(0.5, 0.9), w: 0.006, trail: 0.02, heat: 0.7, g: 9.8, drag: 1, floor, bounce: 0.4 });
    emitDust(p0, n.clone().multiplyScalar(rand(0.8, 1.4)).add(jit(0.2, 0.05, 0.25)), rand(0.5, 0.8), 0.04, rand(0.2, 0.3), 0.3,
      { drag: 4, buoy: 0.05, tint: [0.78, 0.77, 0.75], lit, sunK: 0.3, fade: 1.3, rise: 0.05 });
  }
  // 弹着声：按材质挑录音，3D 定位；连射时别叠太多
  const now = performance.now();
  if (!opts.quiet && now - impSnd.t > 45 && !far) { impSnd.t = now; Sound.impact(surf, p); }
}
// ---- 1.8.0 水乡：水面弹着 / 下水水花 ----
// V2 允许弹着出现在非步行水域，不改射线伤害、穿透或玩家碰撞。
function shotWater(o,dir,dist,wi){
  if(!waterSurf?.strikes)return null;
  const c=waterSurf.contact(o,dir,dist);
  if(!c)return null;
  if(Math.abs(c.x)>36 || Math.abs(c.z)>26){
    const ray=new THREE.Ray(o,dir),tmp=new V3();
    if(townV2.waterside.some(b=>ray.intersectBox(b,tmp) && tmp.distanceToSquared(o)<=c.t*c.t)
       || riverMotion.blocksWater(o,dir,c.t))return null;
  }
  const p=new V3(c.x,c.y,c.z);
  const force=waterSurf.strikes.hit(p,dir,WEAPONS[wi]?.id);
  WFX.water++;
  if(camera.position.distanceToSquared(p)<85*85)Sound.impact('water',p,force);
  return p;
}
// 子弹从 o 沿 dir 走 dist 米打到东西：落点在河面以下（打进河里）就换成河面那一点溅水，否则照旧
function impactOrWater(o, dir, dist, opts) {
  if (WADE && !townV2) { const c = crossWater([o.x, o.y, o.z], [dir.x, dir.y, dir.z], dist); if (c) { spawnImpact(new V3(c.x, c.y, c.z), dir, { fx: 'water' }); return; } }
  spawnImpact(o.clone().addScaledVector(dir, dist), dir, opts);
}
const WFX = { water: 0, splash: 0 };   // 累计次数（__dd.impFx 用）
let rippleGeo = null;
function waterRipple(p, r0, r1, life, a) {
  if (!rippleGeo) rippleGeo = new THREE.RingGeometry(0.94, 1, 56).rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({ color: 0xece6dc, transparent: true, opacity: a, depthWrite: false }));
  m.position.set(p.x, p.y + 0.012, p.z); m.scale.setScalar(r0); m.renderOrder = 2; scene.add(noRefl(m));
  fx.push({ obj: m, life, max: life, kind: 'ripple', r0, r1, a });
}
// big = 0：子弹打水（一柱细水 + 一圈水珠 + 一道涟漪）；big > 0：人下水（0–1 = 轻轻走下去到跳下来）
function waterFx(p, big, quiet) {
  const far = camera.position.distanceToSquared(p) > 60 * 60, cnt = far ? 0.4 : 1, lit = sunLitAt(p), k = big > 0 ? 0.6 + big : 0;
  const drop = (vx, vy, vz, w) => emitShard(CHP, p, new V3(vx, vy, vz), { life: rand(0.45, 0.85) * (big > 0 ? 1.2 : 1), w, trail: rand(0.03, 0.05), g: 9.8, drag: 0.6, floor: p.y - 0.05, bounce: 0, col: [0.88, 0.9, 0.92], lit });
  const nCol = Math.round((big > 0 ? 10 * k : 8) * cnt), nRing = Math.round((big > 0 ? 20 * k : 14) * cnt);
  for (let i = 0; i < nCol; i++) drop(rand(-0.3, 0.3), rand(2.4, 4.4) * (big > 0 ? 0.8 + 0.4 * k : 1), rand(-0.3, 0.3), rand(0.014, 0.024));   // 正中往上蹿的一柱
  for (let i = 0; i < nRing; i++) { const a = Math.random() * 6.28, h = rand(0.8, 1.8) * (big > 0 ? 1 + k : 1);   // 一圈往外翻的水珠（皇冠）
    drop(Math.cos(a) * h, rand(1.2, 2.6) * (big > 0 ? 0.8 + 0.5 * k : 1), Math.sin(a) * h, rand(0.01, 0.018)); }
  // 白色水雾：一根往上蹿的细高水柱 + 贴水面散开的一圈（精灵，不进粉尘池）；背光处暗一点
  const sc = big > 0 ? 0.8 + 0.8 * k : 1, col = new THREE.Color(0xf2ece4).multiplyScalar(0.55 + 0.45 * lit);
  const spray = (v, s0, s1, ar, life, a) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: bloodTex, color: col, transparent: true, depthWrite: false, opacity: a }));
    sp.position.set(p.x, p.y + 0.05, p.z); sp.material.rotation = rand(-0.2, 0.2); scene.add(noRefl(sp)); fx.push({ obj: sp, life, max: life, kind: 'spray', v, s0, s1, ar, a, fl: p.y + 0.02 }); };
  spray(new V3(rand(-0.2, 0.2), rand(2.6, 3.4) * sc, rand(-0.2, 0.2)), 0.08 * sc, 0.32 * sc, 2.4, 0.5 * (big > 0 ? 1.3 : 1), 0.9);
  for (let i = 0; i < (far ? 1 : big > 0 ? 4 : 2); i++) spray(new V3(rand(-0.6, 0.6) * sc, rand(0.5, 1.0) * sc, rand(-0.6, 0.6) * sc), 0.12 * sc, 0.6 * sc, 0.45, rand(0.4, 0.6) * (big > 0 ? 1.3 : 1), 0.42);
  if (big > 0) { waterRipple(p, 0.25, 1.1 + 0.8 * k, 1.4, 0.26); waterRipple(p, 0.1, 0.6 + 0.4 * k, 1.0, 0.2); WFX.splash++;
    if (!quiet) Sound.rr('splash_in', { pos: p, ref: 4, vol: clamp(0.2 + 0.6 * big, 0.2, 0.85), rate: rand(0.92, 1.06), send: 0.3 }); return; }
  waterRipple(p, 0.04, 0.55, 0.9, 0.24); WFX.water++;
  const now = performance.now();
  if (!quiet && now - impSnd.t > 45 && !far) { impSnd.t = now; Sound.impact('water', p); }
}
// ---- 命中对手：血雾 + 飞溅的血滴 + 身后墙上的血迹（爆头更大） ----
const bloodTex = canvasTex(64, 64, (g) => {
  for (let k = 0; k < 9; k++) { // 几团不规则的斑块叠在一起，比一个圆更像雾
    const x = 32 + (Math.random() - 0.5) * 22, y = 32 + (Math.random() - 0.5) * 22, r = 10 + Math.random() * 12;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
});
const splatTex = canvasTex(128, 128, (g) => {
  g.fillStyle = 'rgba(255,255,255,.9)';
  for (let k = 0; k < 26; k++) { // 中心一团 + 往外甩的点
    const a = Math.random() * Math.PI * 2, dd = k < 8 ? Math.random() * 14 : 14 + Math.random() * 44, r = k < 8 ? 9 + Math.random() * 10 : 1.5 + Math.random() * 4;
    g.beginPath(); g.arc(64 + Math.cos(a) * dd, 64 + Math.sin(a) * dd, r, 0, Math.PI * 2); g.fill();
  }
});
const splatMat = new THREE.MeshBasicMaterial({ map: splatTex, color: 0x5a0606, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, opacity: 0.85 });
const dropMat = new THREE.SpriteMaterial({ map: bloodTex, color: 0x7a0808, transparent: true, depthWrite: false });
function boxFaceAt(p, dir) {
  let best = null, bd = 1e9;
  for (const s of solids) {
    if (!s.containsPoint(_tmp2.copy(p).addScaledVector(dir, 0.01))) continue;
    const faces = [[Math.abs(p.x - s.min.x), new V3(-1, 0, 0)], [Math.abs(p.x - s.max.x), new V3(1, 0, 0)],
      [Math.abs(p.y - s.min.y), new V3(0, -1, 0)], [Math.abs(p.y - s.max.y), new V3(0, 1, 0)],
      [Math.abs(p.z - s.min.z), new V3(0, 0, -1)], [Math.abs(p.z - s.max.z), new V3(0, 0, 1)]];
    for (const [d, n] of faces) if (d < bd) { bd = d; best = n; }
  }
  return best && bd < 0.05 ? best : null;
}
function spawnBlood(p, dir, part, main) {
  const head = part === 'head', big = head ? 1.6 : part === 'legs' ? 0.7 : 1;
  // 血雾：开枪的人看到的是入口那一侧，所以大部分往回（朝开枪方向）喷，一团从背后穿出去
  p = p.clone().addScaledVector(dir, -0.06); // 稍微挪到身体外面，别被模型挡住
  for (let k = 0; k < (main ? 4 : 1); k++) {
    const exit = main && k === 3;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: bloodTex, color: k === 0 ? 0xb31212 : 0x7a0707, transparent: true, depthWrite: false, opacity: 0.95 }));
    sp.position.copy(p); if (exit) sp.position.addScaledVector(dir, 0.35); sp.material.rotation = Math.random() * 6.28;
    scene.add(noRefl(sp));
    const v = dir.clone().multiplyScalar((exit ? rand(1.2, 2) : -rand(0.2, 0.9)) * big).add(new V3(rand(-0.4, 0.4), rand(0, 0.5), rand(-0.4, 0.4)));
    fx.push({ obj: sp, life: 0.45 + k * 0.06, max: 0.45 + k * 0.06, kind: 'blood', v, s0: 0.15 * big, s1: (0.5 + k * 0.1) * big });
  }
  // 血滴：几颗小点甩出去往下掉
  if (main) for (let k = 0; k < (head ? 10 : 6); k++) {
    const sp = new THREE.Sprite(dropMat); sp.position.copy(p); const sc = rand(0.025, 0.05); sp.scale.set(sc, sc, 1);
    scene.add(noRefl(sp));
    const v = dir.clone().multiplyScalar(k % 2 ? rand(1.5, 4) : -rand(0.5, 2)).add(new V3(rand(-1.2, 1.2), rand(0, 1.8), rand(-1.2, 1.2)));
    fx.push({ obj: sp, life: rand(0.35, 0.6), max: 0.6, kind: 'drop', v });
  }
  // 身后 2.2 米内有墙/箱子：留一块血迹
  if (main && part !== 'legs') {
    const wh = raycastWorld(p, dir);
    if (wh.box && wh.dist < 2.2) {
      const q = p.clone().addScaledVector(dir, wh.dist), n = boxFaceAt(q, dir);
      if (n) {
        const sz = (head ? 0.75 : 0.5) * (1 - wh.dist / 3.5);
        const m = new THREE.Mesh(decalGeo, splatMat); m.scale.set(sz, sz, 1);
        m.position.copy(q).addScaledVector(n, 0.006);
        m.lookAt(_tmp.copy(m.position).add(n)); m.rotateZ(Math.random() * 6.28);
        scene.add(noRefl(m)); decals.push(m);
        if (decals.length > 80) scene.remove(decals.shift());
      }
    }
  }
}
// 受击：对手上身顺着子弹方向一缩、头一甩（爆头更明显），死的时候往被打的方向倒
function opFlinch(dir, part, power = 1, pt = null) {
  const h = new V3(dir.x, 0, dir.z); if (h.lengthSq() < 1e-6) h.set(0, 0, -1); h.normalize();
  const now = performance.now() / 1000;
  // 打在身体哪一侧：右半边中弹往右后拧、左半边往左后拧（hr = 子弹方向的右手边）
  const hr = new V3(-h.z, 0, h.x);
  const side = pt ? clamp(pt.clone().sub(op.pos).dot(hr) / 0.22, -1, 1) : (Math.random() - 0.5);
  // 同一时间连着挨打：叠加但封顶，不会被打成麻花
  const prev = op.flinch && now - op.flinch.t < 0.25 ? op.flinch : null, stack = prev ? Math.min(1.5, (prev.stack || 1) + 0.25) : 1;
  op.lastHit = { t: now, dir: h, part, power };
  op.flinch = { t: now, stack, part, axis: new V3(0, 1, 0).cross(h).normalize(),
    amt: (part === 'head' ? 0.2 : part === 'legs' ? 0.1 : 0.26) * power * stack,
    head: (part === 'head' ? 0.55 : 0.15) * power * stack,
    twist: (part === 'legs' ? 0.12 : 0.32) * side * power * stack,
    leg: part === 'legs' ? (side >= 0 ? 'r' : 'l') : null };
}

function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.life -= dt;
    if (f.kind === 'blood') {
      const t = 1 - f.life / f.max, k = f.s0 + (f.s1 - f.s0) * (1 - (1 - t) * (1 - t));
      f.obj.scale.set(k, k, 1); f.obj.material.opacity = 0.95 * (1 - t) * (1 - t);
      f.obj.position.addScaledVector(f.v, dt); f.v.multiplyScalar(Math.exp(-dt * 5)); f.v.y -= dt * 0.6;
    }
    if (f.kind === 'drop') { f.v.y -= 9.8 * dt; f.obj.position.addScaledVector(f.v, dt); if (f.obj.position.y < 0.02) f.life = 0; }
    if (f.kind === 'tracer') updateTracer(f);
    if (f.kind === 'spark') { const k = 0.1 + 0.3 * (f.life / f.max); f.obj.scale.set(k, k, 1); }
    if (f.kind === 'spray') { const t = 1 - Math.max(0, f.life) / f.max, k = f.s0 + (f.s1 - f.s0) * (1 - (1 - t) * (1 - t)); f.obj.scale.set(k, k * f.ar, 1); f.obj.material.opacity = f.a * Math.pow(1 - t, 1.6);
      f.v.multiplyScalar(Math.exp(-dt * 2)); f.v.y -= dt * 7; f.obj.position.addScaledVector(f.v, dt); if (f.obj.position.y < f.fl) f.obj.position.y = f.fl; }
    if (f.kind === 'ripple') { const t = 1 - Math.max(0, f.life) / f.max; f.obj.scale.setScalar(f.r0 + (f.r1 - f.r0) * (1 - (1 - t) * (1 - t))); f.obj.material.opacity = f.a * Math.pow(1 - t, 1.5); }
    if (f.kind === 'debris' || f.kind === 'ember') {
      f.v.y -= f.g * dt; f.v.multiplyScalar(Math.exp(-dt * f.drag)); f.obj.position.addScaledVector(f.v, dt);
      if (f.kind === 'ember') { const k = f.s0 * (0.4 + 0.6 * f.life / f.max); f.obj.scale.set(k, k, 1); }
      else if (f.obj.position.y < 0.01) { f.obj.position.y = 0.01; f.v.set(0, 0, 0); }
    }
    if (f.life <= 0) { scene.remove(f.obj); if (f.kind === 'blood' || f.kind === 'ripple' || f.kind === 'spray') f.obj.material.dispose(); fx.splice(i, 1); }
  }
}

// =====================================================================
// 伤害 / 死亡 / 计分
// =====================================================================
// 本条命的伤害往来（阵亡面板显示：你打了对方多少、几次，对方打了你多少、几次；复活清零）
const LIFE = { given: 0, givenN: 0, taken: 0, takenN: 0 };
function confirmHit(dmg, part, wi, pen, currentLife = true) {
  if (wi < WEAPONS.length) { STATS.hits++; if (part === 'head') STATS.heads++; }
  { const ws = wstat(wi); if (wi < WEAPONS.length) { ws.hits++; if (part === 'head') ws.heads++; } }
  STATS.dmg += Math.min(dmg, 100);
  // 上一条命的确认仍计入本局和原武器，别在复活后补播命中反馈。
  if (!currentLife) return;
  LIFE.given += Math.min(dmg, 100); LIFE.givenN++;
  showHitmarker(part === 'head', pen);
  Sound.rr(part === 'head' ? 'head' : 'hit', { vol: part === 'head' ? 0.75 : 0.6 }, part === 'head' ? 'head' : 'hit'); // 和命中标记同一帧响
}
// 对方快照只控制预播放的血花和受击动作，伤害始终由受击端确认。
function opShielded() {
  return G.mode === 'online' && performance.now() < duel.shieldUntil;
}
function trackHit(dmg, part, wi, pen = false, backstab = false) {
  const id = ++duel.sent;
  duel.pending.set(id, { dmg, part, wi, pen, backstab, life: duel.life, target: duel.target });
  duel.pending.delete(id - 129);
  return id;
}
function onHitOpponent(dmg, part, wi = me.weapon, pen = false, backstab = false) {
  if (G.mode === 'online') {
    if (!net.connected || duel.closing || !duel.target) return;
    const id = trackHit(dmg, part, wi, pen, backstab);
    net.send({ t: 'hit', round: duel.round, life: duel.target, id, d: dmg, p: part, w: wi, from: [me.pos.x, me.pos.y, me.pos.z], hp: Math.ceil(me.hp), pen: pen ? 1 : 0 });
  } else if (G.mode === 'practice') {
    if (performance.now() / 1000 < (op.protectUntil || 0)) return;
    confirmHit(Math.min(dmg, op.hp), part, wi, pen);
    op.hp -= dmg; op.hurtAt = performance.now() / 1000;
    op.tagUntil = op.hurtAt + TAG_TIME; op.tagK = hitSlow(dmg); // 机器人中弹也会被拖慢
    botHurt();
    if (op.hp <= 0) {
      op.alive = false; op.deadT = 0;
      G.score.me++;
      onKill(part === 'head', pen, wi);
      addKill(settings.name, botLabel(), wi, part === 'head', true);
      setTimeout(() => { respawnBot(); }, 2500);
      checkMatch();
    }
  }
}
// 双方各自确认自己送出的分数。可靠有序通道上，final 排在本端所有 die 之后。
let duel;
function resetDuel(round = 1) {
  tide?.restart();
  op.act = null;
  duel = { round, pending: new Map(), life: 0, target: 0, sent: 0, received: 0, dead: 0, closing: false, confirmed: false, awaitingPeer: false, resumeInvite: false };
}
resetDuel();
// 从最近一次双方均存活开始，到首次确认伤害为止。按本端观测记录。
function noteContact() {
  tide?.restart();
  if (G.mode === 'online' && duel.contactMs == null && duel.readyAt)
    duel.contactMs = Math.round(performance.now() - duel.readyAt);
}
function sendFinal() {
  net.send({ t: 'final', round: duel.round, conceded: G.score.op });
}
function receiveHit(m) {
  if (m.life !== duel.life || !Number.isSafeInteger(m.id) || m.id <= duel.received ||
      !Number.isFinite(m.d) || m.d <= 0 || duel.closing || frozen()) return;
  duel.received = m.id;
  if (!me.alive || G.matchOver) return;
  if (performance.now() / 1000 < me.protectUntil) {
    net.send({ t: 'hitAck', round: duel.round, id: m.id, damage: 0, blocked: 'spawn' });
    return;
  }
  takeDamage(m, m.id);
}
function checkMatch() {
  if (G.matchOver) return;
  const g = G.goal;
  if (G.score.me >= g || G.score.op >= g) {
    if (G.mode === 'online') {
      if (!duel.closing) {
        duel.closing = true;
        sendFinal();
      }
      if (!duel.confirmed) return;
    }
    G.matchOver = true;
    const win = G.score.me > G.score.op;
    centerMsg('', '', 0); hideCountdown(); $('mpBan').className = ''; toggleKeyHint(false);
    showResults(win);
    if (document.pointerLockElement) document.exitPointerLock(); // 放出鼠标，好点结算界面的按钮
    return;
  }
  if (G.score.me === g - 1 && !G.mpMe) { G.mpMe = true; matchPoint(true); }
  else if (G.score.op === g - 1 && !G.mpOp) { G.mpOp = true; matchPoint(false); }
}
// 赛点横幅：只在第一次到达赛点时出现
let mpTimer = 0;
function matchPoint(mine) {
  const b = $('mpBan');
  b.querySelector('b').textContent = mine ? '赛 点' : '对手赛点';
  b.querySelector('small').textContent = mine ? '再拿 1 杀就赢了' : '再被击杀 1 次就输了';
  b.className = ''; void b.offsetWidth; b.className = 'show ' + (mine ? 'me' : 'op');
  Sound.play('mp', { vol: 0.6 }); setTimeout(() => Sound.play('vo_final', { vol: 0.8 }), 650); // “Final round”
  clearTimeout(mpTimer); mpTimer = setTimeout(() => { b.className = ''; }, 2800);
}
// 开局倒计时 3、2、1：期间不能移动 / 开火，能转头
function frozen() { return (G.mode === 'online' && (duel.closing || duel.awaitingPeer || !!duel.entry)) || G.freezeUntil > 0 && performance.now() / 1000 < G.freezeUntil; }
// 首局握手时可能还在大厅，setupMatch 也早于首帧。只在两边都能操作后倒数一次。
function syncEntry(message) {
  const entry = duel.entry;
  if (!entry || !net.connected) return;
  const now = performance.now();
  if (message) entry.peerAt ??= now;
  if (!G.running || deploying || G.mode !== 'online') return;
  if (entry.sentAt == null) {
    entry.sentAt = now;
    net.send({ t: 'cd', round: 1, waitMs: now - (entry.peerAt ?? now) });
    if (entry.peerAt == null) centerMsg('等待对手进入', '双方就绪后开始倒计时', 0);
  }
  if (entry.peerAt == null) return;
  // 先就绪的一方减去对端等候时间后取半程；两条 cd 在途中交错时各取本地间隔的一半。
  // 只传时间差，不要求两机对时。旧端没有 waitMs，按原倒数处理。
  const elapsed = entry.peerAt - entry.sentAt;
  const wait = message?.t === 'cd' ? message.waitMs : null;
  const offsetMs = Number.isFinite(wait) && wait >= 0 && wait <= elapsed
    ? Math.min(120, (elapsed - wait) / 2) : 0;
  duel.entry = null;
  op.present = true;
  op.model.root.visible = true;
  // 等人时间不占用出生换装窗口，也不计入首条命的时长。
  me.spawnAt = op.spawnAt = (now - offsetMs) / 1000;
  centerMsg('', '', 0);
  startCountdown('对手已进入', offsetMs);
}
function startCountdown(label, offsetMs = 0) {
  G.freezeUntil = (performance.now() - offsetMs) / 1000 + 3; G.cdN = -1; G.cdLabel = label || '';
  me.vel.x = me.vel.z = 0;
}
function updateCountdown() {
  if (!G.freezeUntil) return;
  const n = Math.ceil(G.freezeUntil - performance.now() / 1000);
  if (n === G.cdN) return;
  G.cdN = n;
  if (n > 0) { cdShow(String(n), (!locked ? '点击画面开始 · ' : G.cdLabel ? G.cdLabel + ' · ' : '') + '先到 ' + G.goal + ' 杀获胜'); if ($('cSmall').textContent === '点击画面开始') $('cSmall').textContent = ''; Sound.play('beep', { vol: 0.5 }); }
  else { G.freezeUntil = 0; cdShow('开打！', ''); Sound.play('beepGo', { vol: 0.3 }); Sound.play('vo_gogogo', { vol: 0.85 }); setTimeout(() => { if (!G.freezeUntil) hideCountdown(); }, 900); }
}
function cdShow(big, small) {
  const c = $('cdown'); c.querySelector('b').textContent = big; c.querySelector('small').textContent = small;
  c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop', 'on');
}
function hideCountdown() { $('cdown').classList.remove('on', 'pop'); }
// 跨局清掉飞行中的投掷物和残留闪光。模型材质共享，烟雾材质逐个释放。
function clearRoundEffects() {
  me.nadeHold = null; nadePvHide();
  for (const n of nades) scene.remove(n.mesh);
  nades.length = 0;
  for (const s of smoke) { scene.remove(s.sp); s.sp.material.dispose(); }
  smoke.length = 0;
  boomLt.intensity = 0;
  G.blind = 0; $('blind').style.opacity = '0';
  G.deathInfo = null;
  rangeClearHoles();
}
function newMatch() {
  clearRoundEffects();
  G.score.me = G.score.op = 0;
  G.matchOver = false; G.mpMe = G.mpOp = false;
  me.streak = 0;
  resetStats(); $('results').classList.add('hidden');
  respawnMe();
  if (G.mode === 'practice') respawnBot();
}
// 结算界面“再来一局”：练习模式直接开；联机要两边都点
function updateRematchUI() {
  const online = G.mode === 'online', reconnecting = online && net.reconnecting;
  const btn = $('btnAgain');
  btn.disabled = online && (!net.connected || G.wantAgain);
  btn.textContent = reconnecting ? '重连中…' : online && G.wantAgain ? '等待对手…' : '再来一局';
  $('rNote').textContent = !online ? '按 Enter 再来一局'
    : reconnecting ? '正在自动重连，最多等 20 秒。再战选择会保留。'
    : !net.connected ? '对手已离开'
    : G.wantAgain ? '已发出邀请，对手点了「再来一局」就开始'
    : G.opAgain ? '对手想再来一局！点「再来一局」马上开始'
    : '两边都点「再来一局」就开下一局（Enter 也行）';
}
function wantRematch() {
  if (!G.matchOver) return;
  if (G.mode !== 'online' || !net.connected) { if (G.mode === 'online') return; rematch(); return; }
  if (G.wantAgain) return;
  G.wantAgain = true; net.send({ t: 'again', round: duel.round });
  if (G.opAgain) rematch();
  else updateRematchUI();
}
function rematch() {
  G.wantAgain = G.opAgain = false;
  if (G.mode === 'online') {
    resetDuel(duel.round + 1);
    // 同意消息可能在断线时丢失。看到对手新一局的出生或状态后再倒数。
    duel.awaitingPeer = true;
    G.freezeUntil = 0;
  }
  newMatch();
  if (G.mode !== 'online') startCountdown();
  requestLock();
}
// 出生朝向：从出生点眼睛高度往 64 个方向打射线，挑最空的那个（板房里就是朝门口）。
// 16 个方向不够：门在板房角上、紧贴楼边，只有斜着 5–10° 的那条线能从门里穿出去，粗了就挑到墙角（对角线 8.5 米）。
// 这里看不见的空气墙也算挡（不然会挑到隔着楼边栏杆朝楼外看天）；差不多空的里面偏向朝楼中心
// 双塔：只在“朝对方塔 ±45°”里挑 —— 出生区往东 7–10 米就是核心筒，不限制的话最空的方向是斜着隔栏杆看城市（最终审查 I1）
const _syRay = new THREE.Ray(), _syHit = new V3();
function spawnYaw(x, y, z) {
  const eye = new V3(x, y + 1.6, z), dir = new V3();
  const sky = LAYOUT_MAP, toC = sky ? Math.atan2(Math.sign(x) || 1, 0) : Math.atan2(x, z); // 前方 = (-sin yaw, 0, -cos yaw)
  let best = toC, bestScore = -Infinity;
  for (let i = 0; i < 64; i++) {
    const yaw = i / 64 * Math.PI * 2 - Math.PI;
    const da = Math.abs(Math.atan2(Math.sin(yaw - toC), Math.cos(yaw - toC)));
    if (sky && da > Math.PI / 4 + 1e-6) continue;
    dir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _syRay.set(eye, dir);
    let d = 40;
    for (const s of solids) { const hp = _syRay.intersectBox(s, _syHit); if (hp) d = Math.min(d, hp.distanceTo(eye)); }
    const score = Math.min(d, 20) - da * 0.5;
    if (score > bestScore) { bestScore = score; best = yaw; }
  }
  return best;
}
function respawnMe(anywhere = false) {
  cancelMelee();
  if (FP.ready && FP.charNow !== settings.char) { // 仓库里换了角色：复活时生效，并告诉对手
    setFPChar(settings.char);
    if (G.mode === 'online' && net.connected) net.send({ t: 'name', n: settings.name, gv: GAME_VER, pv: NET_PROTO, ch: settings.char });
  }
  // 开局在自己那头；阵亡后的复活在两头共 8 个出生点里挑（两头都算），对手压到你家门口也蹲不到你
  // 互杀时双方都会远离同一处尸体，可能落在同一个点。按阵营分院，
  // 也覆盖刚收到 spawn、尚未收到新位置的短窗口。
  const split = G.mode === 'online' && (!op.alive || performance.now() / 1000 - op.spawnAt < 0.5);
  // 首局对手还没有可用位置。双方使用同一对镜像出生点，避免按上一局位置选点。
  const firstEntry = G.mode === 'online' && duel.entry && !anywhere;
  const list = firstEntry ? SPAWNS[G.myTeam].slice(0, 1)
    : anywhere && op.present && !split ? SPAWNS.A.concat(SPAWNS.B) : SPAWNS[G.myTeam];
  let best = list[0], bestD = -Infinity;
  // 选出生点：先排除对手现在能直接看到的（免得一复活就被狙），剩下的里挑离他最远的
  const opEye = op.present && op.alive ? new V3(op.pos.x, op.pos.y + (op.crouch ? 1.1 : 1.6), op.pos.z) : null;
  const seenByOp = (s) => {
    if (!opEye) return false;
    for (const h of [1.6, 1.0]) { // 头和腰，任何一个露出来都算被看到
      const to = new V3(s[0], s[1] + h, s[2]).sub(opEye), dist = to.length();
      if (raycastWorld(opEye, to.divideScalar(dist), dist).dist >= dist - 0.3) return true;
    }
    return false;
  };
  for (const s of list) {
    const d = (op.present ? Math.hypot(s[0] - op.pos.x, s[2] - op.pos.z) : Math.random()) - (seenByOp(s) ? 1000 : 0);
    if (d > bestD) { bestD = d; best = s; }
  }
  me.pos.set(best[0] + (firstEntry ? 0 : rand(-0.5, 0.5)), best[1] + 0.01, best[2]);
  me.vel.set(0, 0, 0);
  me.yaw = spawnYaw(me.pos.x, best[1], me.pos.z); // 朝最空的方向（板房门口），差不多的话偏向地图中心
  if (G.mode === 'range') { me.pos.set(RANGE_ORIGIN.x, 0.01, RANGE_ORIGIN.z + RANGE_LINE - 1.5); me.yaw = Math.PI; } // 靶场：站在射击线后面，面朝靶道
  me.pitch = 0; me.hurtAt = 0;
  clearReplay();
  if (G.running && G.mode !== 'range' && ASSETS.ready) prepareReplayActor();
  LIFE.given = LIFE.givenN = LIFE.taken = LIFE.takenN = 0;
  me.hp = 100; me.alive = true; me.crouch = false; me.mantle = null; me.jumpAt = -9;
  me.compP = me.compY = 0;
  me.ammo = WEAPONS.map((w) => ({ mag: w.mag, reserve: w.reserve }));
  me.reloadUntil = 0; me.spray = 0; me.ads = false; me.adsLin = 0; me.recPend = 0;
  // 出生：拿这条命选的主武器，手雷闪光各一颗
  clearTimeout(me._reloadTimer);
  me.spawnAt = performance.now() / 1000; me.usedSinceSpawn = false;
  applyPack();
  me.protectUntil = performance.now() / 1000 + PROTECT_TIME;
  if (G.mode === 'online') net.send({ t: 'spawn', round: duel.round, life: ++duel.life });
}


// ---------- 新武器的枪声：复用真实录音，换音高区分 ----------
const GUN_SFX = { rifle: ['rifle', 1, 0.5], sniper: ['sniper', 1, 0.5], smg: ['rifle', 1.16, 0.42], pistol: ['pistol', 1, 0.5], pistol9: ['pistol', 1.25, 0.4], sup_rifle: ['sup_rifle', 1, 0.62], ar15: ['rifle', 1.06, 0.5], uzi: ['rifle', 1.25, 0.4], vector: ['rifle', 1.08, 0.42] }; // 沙鹰：自己的一段真枪录音（.357 马格南 + 9mm 叠层）
// 自己开枪时叠加的层：[录音音量倍数, 低频冲击音量, 冲击音高, 高频爆裂音量]
const GUN_LAYERS = { rifle: [1.9, 0.8, 1, 0.35], sniper: [1.15, 0.5, 0.8, 0.5], smg: [1.9, 0.55, 1.15, 0.3], pistol: [1.2, 0.7, 1.15, 0.45], pistol9: [1.25, 0.45, 1.45, 0.55], sup_rifle: [1, 0.35, 1.1, 0], ar15: [1.9, 0.7, 1.08, 0.42], uzi: [1.9, 0.5, 1.2, 0.32], vector: [1.9, 0.62, 1.05, 0.28] }; // 消音枪：只补一点低频，不加爆裂 // 沙鹰录音本身已经够脆，合成层只补一点胸口的“咚”和爆裂
// 分层 + 轮换：步枪、冲锋枪 = 连发录音里切出来的单发“头”（每枪换一条）+ 同一把枪的单发尾音；9mm 手枪 = 三条单发轮换
// 自己开枪再叠两层真录音：低频冲击（霰弹枪 / 莫辛纳甘录音低通）和高频爆裂（.22 / 9mm 手枪录音高通），都进枪声总线和环境混响
const GUN_RR = { rifle: { head: 'rf_h', tail: 'rf_tail', tailK: 1 }, ar15: { head: 'ar_h', tail: 'ar_tail', tailK: 1, far: 'ar_far' }, uzi: { head: 'smg_h', tail: 'smg_tail', tailK: 0.85, far: 'smg_far', rate: 1.1 }, vector: { head: 'smg_h', tail: 'smg_tail', tailK: 1, far: 'smg_far', rate: 0.92 }, smg: { head: 'smg_h', tail: 'smg_tail', tailK: 1, far: 'smg_far' }, pistol9: { full: 'pn9_', far: 'pn9_far' } };
// 远处的枪声参数：声速延迟（34 米晚 0.1 秒，子弹先到、枪声后到）、空气吸收高频、远处混响占比增加。
// 1.5.8：中间隔着墙 / 楼板（耳朵到枪口、耳朵到枪口上方 1 米两条线都被挡）→ 闷（低通 1200）、小一点、混响多一点，听得出“在楼里 / 在墙后”
function farGunOpts(pos, ear) {
  const d = ear && pos ? ear.distanceTo(pos) : 10;
  let blocked = false;
  if (ear && pos && d > 1) {
    const hid = (h) => { const to = _tmp3.set(pos.x, pos.y + h, pos.z).sub(ear), dist = to.length(); return raycastWorld(ear.clone(), to.divideScalar(dist), dist).dist < dist - 0.5; };
    blocked = hid(0) && hid(1);
  }
  const o = { pos, vol: 1.15, ref: 8, delay: Math.min(0.6, d / 343), lowpass: clamp(20000 - d * 220, 2800, 20000), send: 0.6 + Math.min(0.8, d / 60) };
  if (blocked) { o.lowpass = Math.min(o.lowpass, 1200); o.vol *= 0.7; o.send += 0.35; }
  // 混响从定位节点之前分流。按开火时的距离补同一条逆距离衰减曲线，避免远处尾音盖住方向。
  if (d > o.ref) o.send *= o.ref / (o.ref + SOUND_ROLLOFF * (d - o.ref));
  return { o, blocked };
}
function gunSound(wi, far, pos) {
  const w = WEAPONS[wi]; if (!w || !w.sound) return;
  const [buf, rate, vol] = GUN_SFX[w.sound] || GUN_SFX.rifle;
  const N2 = far && w.sound==='pistol' ? null : GUN2[w.sound], R = GUN_RR[w.sound], r = rate * rand(0.97, 1.03), rr = rand(0.98, 1.02);
  if (N2 && Sound.has(N2.k + '_s')) {
    if (!far && Sound.gun2(N2.k, N2.vol || 1, rr)) return;
    if (far) { const { o } = farGunOpts(pos, Sound.ear); if (Sound.rr(N2.k + '_f', { ...o, rate: rr, vol: o.vol * (N2.farVol || 1) })) return; }
  }
  if (far) {
    const { o } = farGunOpts(pos, Sound.ear);
    if (!(R && R.far && Sound.rr(R.far, { ...o, rate: rr * (R.rate || 1), vol: 1.3 * o.vol / 1.15 }))) Sound.play(buf + '_far', { ...o, rate: r });
    return;
  }
  const [kRec, kPunch, pRate, kCrack] = GUN_LAYERS[w.sound] || GUN_LAYERS.rifle;
  if (R && R.head && Sound.has(R.head)) { // 头 + 尾
    Sound.rr(R.head, { vol: vol * kRec * 0.95, rate: rr * (R.rate || 1), bus: 'gun' }); // R.rate：同一套录音换音高区分枪（UZI 尖一点、Vector 闷一点）
    Sound.play(R.tail, { vol: vol * kRec * R.tailK, rate: rr * (R.rate || 1), bus: 'gun' });
  } else if (R && R.full && Sound.has(R.full)) Sound.rr(R.full, { vol: vol * kRec * 1.25, rate: rr, bus: 'gun' });
  else Sound.play(buf, { vol: vol * kRec, rate: r, bus: 'gun' });
  Sound.rr('lowk', { vol: kPunch * 1.1, rate: pRate * rand(0.95, 1.05), bus: 'gun' }, 'punch');
  if (kCrack) Sound.rr('crk', { vol: kCrack * 1.2, rate: rand(0.92, 1.08), bus: 'gun' }, 'crack');
  if (w.id === 'pistol') Sound.rr('crk', { vol: 0.35, rate: rand(1.2, 1.35), bus: 'gun' }, 'crack'); // 再叠一点更尖的爆裂
}
// 距离衰减：有结束距离的武器在 falloffDist~falloffEnd 之间线性降到 falloff 倍；其它枪超过 falloffDist 打折
function dmgAt(w, part, dist) {
  if (part === 'head' && w.headKillDist && dist <= w.headKillDist) return Math.max(w.dmg.head, 100); // 中近距离爆头一枪死（突击步枪 50 米、沙鹰 40 米内）
  let d = w.dmg[part];
  if (w.falloffEnd) d *= 1 - clamp((dist - w.falloffDist) / (w.falloffEnd - w.falloffDist), 0, 1) * (1 - w.falloff);
  else if (w.falloff < 1 && dist > (w.falloffDist || 30)) d *= w.falloff;
  return Math.max(1, Math.round(d));
}

// ---------- 战绩统计（结算界面用） ----------
const STATS = { shots: 0, hits: 0, heads: 0, kills: 0, deaths: 0, best: 0, dmg: 0 };
// 每把武器的表现（结算界面“武器表现”）：开火 / 命中 / 爆头 / 击杀；键 = 武器编号（投掷物用 16 / 17）
const WSTATS = {};
const wstat = (wi) => WSTATS[wi] || (WSTATS[wi] = { shots: 0, hits: 0, heads: 0, kills: 0 });
function resetStats() { for (const k in STATS) STATS[k] = 0; for (const k in WSTATS) delete WSTATS[k]; }

// ---------- 匕首 ----------
// 左键轻划（55）、右键重刺（80）；从背后捅直接死。动作用程序做：轻划从右上往左下一挥，重刺先收后刺
// 切刀期间只记一次按键。挥刀可以中断，已产生的命中不会被撤销。
function cancelMelee() {
  clearTimeout(me.slashTimer); clearTimeout(me.slashSound);
  me.pendingBlade = null; FP.hitStopUntil = 0;
  if (me.nextShot === me.bladeEnd) me.nextShot = 0;
  me.bladeEnd = 0; me.lastSlash = -10;
}
function knifeAttack(heavy, clicked = true) {
  const now = performance.now() / 1000;
  if (!G.running || me.weapon !== W_KNIFE || !me.alive || G.matchOver || frozen() || me.mantle) return;
  const ready = Math.max(me.switchUntil || 0, me.nextShot || 0);
  if (now < ready) {
    if (clicked && ready - now <= (now < me.switchUntil ? KNIFE_READY + .001 : .105))
      me.pendingBlade = { heavy, ready };
    return;
  }
  me.pendingBlade = null;
  if (me.sprint) stopSprint(true);
  if (!heavy) {
    me.knifeIdx = now - (me.lastSlash || -10) < .88 ? 1 - (me.knifeIdx || 0) : 0;
    me.lastSlash = now;
  }
  me.nextShot = me.bladeEnd = now + (heavy ? 1 : .5);
  if (FP.ready) {
    FP.inspectT = 0;
    fpPlay(heavy ? 'heavy' : me.knifeIdx ? 'shoot2' : 'shoot');
  }
  STATS.shots++; wstat(me.weapon).shots++; me.usedSinceSpawn = true; me.protectUntil = 0;
  me.slashSound = setTimeout(() => sfx(heavy ? 'k_heavy' : 'k_swish', { vol: heavy ? .58 : .47, rate: rand(.96, 1.05) }), heavy ? 105 : 22);
  me.slashTimer = setTimeout(() => {
    if (G.running && me.weapon === W_KNIFE) meleeHit(heavy);
  }, heavy ? 200 : 80);
}
function meleeHit(heavy) {
  if (!me.alive || G.matchOver || frozen()) return;
  const w = WEAPONS[W_KNIFE];
  const origin = camera.getWorldPosition(new V3());
  const fwd = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
  if (!meleeHitOp(heavy, w, origin, fwd) && raycastWorld(origin, fwd).dist < Math.min(w.range, 1.7)) { // 没砍到人但刀碰到墙/箱子：金属“叮”
    sfx('k_wall', { vol: 0.55, rate: rand(0.93, 1.07) });
    me.punchV += 0.15;
  }
}
function meleeHitOp(heavy, w, origin, fwd) {
  if (!op.present || !op.alive) return false;
  const chest = op.pos.clone().add(new V3(0, (op.crouch ? H_CROUCH : H_STAND) * 0.62, 0));
  const to = chest.clone().sub(origin), dist = to.length();
  if (dist > w.range + 0.35) return false;
  to.normalize();
  if (fwd.dot(to) < (dist < 1 ? 0.55 : 0.8)) return false;      // 要大致对准
  if (raycastWorld(origin, to).dist < dist - 0.35) return false; // 中间有墙
  if (G.mode === 'practice' && performance.now() / 1000 < op.protectUntil) return true;
  const opF = new V3(-Math.sin(op.yaw), 0, -Math.cos(op.yaw));
  const back = opF.dot(new V3(to.x, 0, to.z).normalize()) > 0.35; // 我在他背后：他面朝的方向和我刺过去的方向一致
  const dmg = back ? 200 : heavy ? w.heavy : w.dmg.body;
  if (!opShielded()) {
    Sound.play('stab', { vol: 0.8, rate: rand(0.95, 1.05) });
    me.punchV += heavy ? 0.5 : 0.3;
    FP.hitStopUntil = performance.now() / 1000 + (heavy || back ? 0.07 : 0.05); // 1.8.x：砍中顿一下（只停刀的动作，游戏照常走）
    sfx('k_hit', { vol: 0.7, rate: rand(0.92, 1.05) });
    spawnBlood(origin.clone().addScaledVector(to, Math.max(0.3, dist - 0.2)), to, 'body', true);
    opFlinch(to, 'body', heavy || back ? 1.4 : 1);
  }
  onHitOpponent(dmg, 'body', W_KNIFE, false, back);
  if (back && G.mode === 'practice') centerMsg('背刺！', '', 700);
  return true;
}
// ---------- 投掷物：手雷 / 闪光弹 ----------
// 两边用同样的起点和速度、固定步长模拟，所以落点一致；伤害由被炸的一方自己算（和中弹一样）
const nades = [];
const NADE_R = 0.06, NADE_STEP = 1 / 120;
const fragGeo = new THREE.SphereGeometry(0.045, 12, 10), fragMat = new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.6, metalness: 0.3 });
const flashGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.11, 12), flashMatN = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.35, metalness: 0.7 });
// 出手位置和初速度（扔的时候和轨迹预览共用，保证预览和真扔一模一样）
function nadeLaunch() {
  const q = camera.quaternion;
  const fwd = new V3(0, 0, -1).applyQuaternion(q), right = new V3(1, 0, 0).applyQuaternion(q);
  const p = camera.getWorldPosition(new V3()).addScaledVector(fwd, 0.35).addScaledVector(right, 0.12).add(new V3(0, -0.08, 0));
  if (raycastWorld(camera.getWorldPosition(new V3()), fwd).dist < 0.5) p.copy(camera.getWorldPosition(new V3())); // 贴墙时别扔进墙里
  const v = fwd.clone().multiplyScalar(15).add(new V3(0, 3.2, 0)).addScaledVector(new V3(me.vel.x, 0, me.vel.z), 0.5);
  return { p, v };
}
// 1.5.12 投掷轨迹预览（CS / 无畏契约式）：按住 G / T 超过 0.12 秒显示抛物线和爆点（按真实物理步进模拟，含反弹），松开才扔；轻点照旧秒扔
const NADE_PV_MAX = 420;
const nadePv = (() => {
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NADE_PV_MAX * 3), 3));
  // 点状弧线：固定像素大小的圆点、白芯深边（亮天和浅色地面上都看得清；WebGL 的线永远 1 像素太细）
  const dotTex = canvasTex(32, 32, (g) => { g.fillStyle = 'rgba(20,20,20,.75)'; g.beginPath(); g.arc(16, 16, 15, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(16, 16, 10, 0, 7); g.fill(); });
  const line = new THREE.Points(geo, new THREE.PointsMaterial({ map: dotTex, size: 7 * Math.min(devicePixelRatio || 1, 2), sizeAttenuation: false, transparent: true, opacity: 0.95, depthWrite: false, alphaTest: 0.05 }));
  line.frustumCulled = false; line.visible = false; line.renderOrder = 4;
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5a40, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  mark.visible = false; mark.renderOrder = 4;
  scene.add(noRefl(line), noRefl(mark));
  return { line, mark, n: 0, t: 0 };
})();
function canThrowNade(kind) {
  const now = performance.now() / 1000;
  return G.running && me.alive && !G.matchOver && !frozen() && now >= (me.nadeCd || 0) && (me.nades[kind] || 0) > 0;
}
function nadeHoldStart(kind) { if (!me.nadeHold && canThrowNade(kind)) me.nadeHold = { kind, t0: performance.now() / 1000 }; }
function nadeHoldEnd(kind) {
  const h = me.nadeHold; if (!h || h.kind !== kind) return;
  me.nadeHold = null; nadePvHide();
  throwNade(kind);
}
function nadePvHide() { nadePv.line.visible = nadePv.mark.visible = false; }
function updateNadePreview() {
  const h = me.nadeHold;
  if (h && !canThrowNade(h.kind)) { me.nadeHold = null; } // 阵亡 / 结束 / 被冻结：取消
  if (!me.nadeHold || performance.now() / 1000 - me.nadeHold.t0 < 0.12) { nadePvHide(); return; }
  const { p, v } = nadeLaunch();
  const n = { kind: h.kind, pos: p, vel: v, clinkAt: Infinity }; // clinkAt = ∞：模拟时不出弹地声
  const fuse = h.kind === 'frag' ? 2.6 : 1.6, steps = Math.round(fuse / NADE_STEP), every = 6; // 每 0.05 秒一个点，越往后点越疏（速度大）
  const arr = nadePv.line.geometry.attributes.position.array; let k = 0;
  arr[k * 3] = p.x; arr[k * 3 + 1] = p.y; arr[k * 3 + 2] = p.z; k++;
  for (let i = 1; i <= steps; i++) {
    nadeStep(n, NADE_STEP);
    if (i % every === 0 || i === steps) { arr[k * 3] = n.pos.x; arr[k * 3 + 1] = n.pos.y; arr[k * 3 + 2] = n.pos.z; k++; }
    if (n.pos.y < NADE_KILL_Y) break;
  }
  nadePv.n = k;
  nadePv.line.geometry.setDrawRange(0, k); nadePv.line.geometry.attributes.position.needsUpdate = true;
  nadePv.line.material.color.set(h.kind === 'frag' ? 0xffc29a : 0xbfe4ff);
  nadePv.line.visible = true;
  nadePv.mark.position.set(n.pos.x, n.pos.y - NADE_R + 0.02, n.pos.z);
  nadePv.mark.material.color.set(h.kind === 'frag' ? 0xff5a40 : 0xffffff);
  nadePv.mark.visible = n.pos.y >= NADE_KILL_Y;
}
const NADE_RECOVERY = 0.45;
function throwNade(kind) {
  const now = performance.now() / 1000;
  if (!G.running || !me.alive || G.matchOver || frozen() || now < (me.nadeCd || 0) || (me.nades[kind] || 0) <= 0) return;
  if (me.sprint) stopSprint(true);
  tide?.restart();
  me.nades[kind]--; me.nadeCd = now + 0.9; me.ads = false; me.usedSinceSpawn = true; me.protectUntil = 0;
  const { p, v } = nadeLaunch();
  spawnNade(kind, p, v, 'me');
  Sound.play('vo_nade', { vol: 0.45, rate: rand(0.98, 1.03) }); // “Fire in the hole!”
  fpCancelCharge();
  me.switchUntil = Math.max(me.switchUntil, now + NADE_RECOVERY);
  FP.raise = 1; FP.raiseDur = 0.55;
  Sound.rr('pin', { vol: 0.5 }, 'pin');
  if (G.mode === 'online') {
    const id = kind === 'frag' ? trackHit(100, 'body', W_FRAG) : undefined;
    net.send({ t: 'nade', round: duel.round, id, k: kind, p: p.toArray().map((x) => +x.toFixed(4)), v: v.toArray().map((x) => +x.toFixed(4)) });
  }
}
function spawnNade(kind, p, v, owner, hitId) {
  const mesh = new THREE.Mesh(kind === 'frag' ? fragGeo : flashGeo, kind === 'frag' ? fragMat : flashMatN);
  mesh.castShadow = true; mesh.position.copy(p); scene.add(mesh);
  const path = kind === 'frag' && owner === 'op' ? [p.x, p.z] : null;
  nades.push({ kind, mesh, pos: p.clone(), vel: v.clone(), fuse: kind === 'frag' ? 2.6 : 1.6, owner, hitId, path, steps: 0, acc: 0, clinkAt: 0 });
}
function nadeStep(n, h) {
  n.vel.y -= 9.8 * h;
  const prev = n.pos.clone();
  n.pos.addScaledVector(n.vel, h);
  for (const b of solids) {
    if (b.noNade) continue;
    if (n.pos.x < b.min.x - NADE_R || n.pos.x > b.max.x + NADE_R || n.pos.y < b.min.y - NADE_R || n.pos.y > b.max.y + NADE_R || n.pos.z < b.min.z - NADE_R || n.pos.z > b.max.z + NADE_R) continue;
    // 从哪个方向撞进来的就把那个方向的速度反弹
    let hit = false;
    for (const ax of ['y', 'x', 'z']) {
      if (prev[ax] < b.min[ax] - NADE_R || prev[ax] > b.max[ax] + NADE_R) {
        n.pos[ax] = prev[ax]; n.vel[ax] *= -0.38; hit = true;
        for (const o of ['x', 'y', 'z']) if (o !== ax) n.vel[o] *= 0.72;
        break;
      }
    }
    if (!hit) { n.pos.copy(prev); n.vel.multiplyScalar(-0.3); }
    const sp = n.vel.length();
    if (sp > 1.5 && elapsed > n.clinkAt) { Sound.rr('clink', { pos: n.pos, vol: Math.min(1, sp / 8), ref: 3, rate: n.kind === 'frag' ? 1 : 1.3 }, 'clink'); n.clinkAt = elapsed + 0.12; }
  }
}
const NADE_KILL_Y = LAYOUT_MAP ? -10.5 : -30; // 双塔：L1（-4.5）往下 6 米再没有任何楼面；从连廊掉下去约 1.5 秒就删，赶在 2.6 秒引信之前
let booms = 0; // 爆炸次数（检查脚本用）
function updateNades(dt) {
  for (let i = nades.length - 1; i >= 0; i--) {
    const n = nades[i];
    n.acc += dt;
    while (n.acc >= NADE_STEP) {
      n.acc -= NADE_STEP; nadeStep(n, NADE_STEP); n.fuse -= NADE_STEP;
      if (n.path && ++n.steps % 6 === 0) n.path.push(n.pos.x, n.pos.z);
    }
    n.mesh.position.copy(n.pos);
    const sp = n.vel.length();
    n.mesh.rotation.x += sp * dt * 3; n.mesh.rotation.z += sp * dt * 2;
    if (n.pos.y < NADE_KILL_Y) { scene.remove(n.mesh); nades.splice(i, 1); continue; } // 掉出地图了：不爆炸直接删（第 1 层地面在 -4.5，别在落地前删掉）
    if (n.fuse <= 0) { scene.remove(n.mesh); nades.splice(i, 1); n.kind === 'frag' ? explodeFrag(n) : explodeFlash(n); }
  }
  // 爆炸效果衰减
  boomLt.intensity = Math.max(0, boomLt.intensity - dt * 900);
  for (let i = smoke.length - 1; i >= 0; i--) {
    const s = smoke[i]; s.t += dt;
    const k = s.t / s.life;
    s.sp.position.addScaledVector(s.v, dt); s.v.multiplyScalar(Math.exp(-dt * 1.5)); s.v.y += dt * 0.3;
    s.sp.scale.setScalar(s.s0 + k * s.s1);
    s.sp.material.opacity = s.a * (s.fire ? Math.max(0, 1 - k * 3) : (k < 0.1 ? k / 0.1 : 1 - k));
    if (k >= 1) { scene.remove(s.sp); s.sp.material.dispose(); smoke.splice(i, 1); }
  }
  G.blind = Math.max(0, (G.blind || 0) - dt);
  $('blind').style.opacity = clamp(G.blind / 1.1, 0, 1).toFixed(3);
}
const boomLt = new THREE.PointLight(0xffb060, 0, 22, 2); scene.add(boomLt);
const smokeTex = canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});
const smoke = [];
// 1.7.8 烟丝：4 种噪声烟丝纹理（2×2 拼一张）、每缕随机转角度；一个 Points 画完（最多 192 缕、一次绘制）。
// 颜色按当前天气的天光 + 阳光算（夜里、阴天不会发白发亮），刚冒出来时被枪口火光映成暖色
const wispTex = canvasTex(256, 256, (g) => {
  const img = g.createImageData(256, 256), D = img.data;
  const hsh = (x, y, sd) => { const n = Math.sin(x * 127.1 + y * 311.7 + sd * 74.7) * 43758.5453; return n - Math.floor(n); };
  const vn = (x, y, sd) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hsh(xi, yi, sd), b = hsh(xi + 1, yi, sd), c = hsh(xi, yi + 1, sd), d = hsh(xi + 1, yi + 1, sd);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const fbm = (x, y, sd) => { let f = 0, a = 0.5; for (let o = 0; o < 4; o++) { f += a * vn(x, y, sd + o * 13); x *= 2.03; y *= 2.03; a *= 0.5; } return f; };
  for (let t = 0; t < 4; t++) {
    const ox = (t & 1) * 128, oy = (t >> 1) * 128;
    for (let y = 0; y < 128; y++) {
      const v = (y - 64) / 64;
      const bend = (fbm(v * 1.6 + 3, t * 2.1, t) - 0.5) * 1.1 + Math.sin(v * (2 + t) + t) * 0.18; // 烟丝左右弯
      const wd = 0.16 + 0.26 * (1 - Math.abs(v)) * (0.5 + 0.9 * fbm(v * 2.2, t, t + 5));           // 粗细忽宽忽窄
      for (let x = 0; x < 128; x++) {
        const u = (x - 64) / 64;
        const core = Math.exp(-((u - bend) ** 2) / (wd * wd));
        const env = Math.max(0, 1 - v * v) ** 1.5 * Math.max(0, 1 - u * u);
        const det = 0.55 + 0.65 * fbm(u * 3 + 7, v * 4 - t, t + 9);
        const i = ((oy + y) * 256 + ox + x) * 4; D[i] = D[i + 1] = D[i + 2] = 255; D[i + 3] = Math.min(1, core * env * det * 1.2) * 255;
      }
    }
  }
  g.putImageData(img, 0, 0);
}, false);
// 烟丝系统（1.7.8 给枪口余烟做的，1.7.9 起弹着粉尘用它；1.8.0 起枪口烟换成下面的 GAS / TRL）：一个 THREE.Points 画一整类，每缕一个点，带大小、不透明度、转角、纹理号 + 火光映色、颜色。
// 颜色在 CPU 上按光照算好：天光 + 阳光 × sunK × lit（lit：这一缕在不在太阳底下；不给就跟第一人称的 vmLight.lit 走）× 材质色 tint
function makeWisps(N, depthTest, order) {
  const pos = new Float32Array(N * 3), D = new Float32Array(N * 4), C = new Float32Array(N * 3), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aD', new THREE.BufferAttribute(D, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aC', new THREE.BufferAttribute(C, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: wispTex }, uWarm: { value: new THREE.Color(1.0, 0.5, 0.18) }, uScale: { value: 800 } },
    vertexShader: `attribute vec4 aD; attribute vec3 aC; uniform float uScale; varying vec4 vD; varying vec3 vC;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aD.x * uScale / max(0.05, -mv.z); vD = aD; vC = aC; }`,
    fragmentShader: `uniform sampler2D uTex; uniform vec3 uWarm; varying vec4 vD; varying vec3 vC;
      void main(){
        vec2 p = gl_PointCoord - 0.5; float c = cos(vD.z), s = sin(vD.z);
        p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) * 1.414 + 0.5;
        if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) discard;
        float tile = floor(vD.w);
        float a = texture2D(uTex, (p + vec2(mod(tile, 2.0), floor(tile * 0.5))) * 0.5).a * vD.y;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vC + uWarm * fract(vD.w) * 3.0, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, depthTest,
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = order; scene.add(noRefl(pts));
  return { N, pos, D, C, geo, mat, pts, list: [] };
}
// 弹着粉尘（1.7.9）：在世界里，要被墙挡住
const DST = makeWisps(320, true, 9);
const _wc = new THREE.Color(), _wh = new THREE.Color(), _wsz = new THREE.Vector2();
function emitWispTo(S, p, v, life, s0, s1, a, o = {}) {
  if (S.list.length >= S.N) S.list.shift();
  S.list.push({ p: p.clone(), v, t: 0, life, s0, s1, a, rot: Math.random() * 6.283, rv: o.rv ?? rand(-0.6, 0.6), tile: (Math.random() * 4) | 0, ph: Math.random() * 6.283,
    sw: o.sw || 0, sf: o.sf || 3, drag: o.drag ?? 0.5, buoy: o.buoy ?? 0.15, warm: o.warm || 0, tint: o.tint || null, lit: o.lit, sunK: o.sunK ?? 0.2, fade: o.fade || 1.5, rise: o.rise || 0.08 });
}
function emitDust(p, v, life, s0, s1, a, o) { emitWispTo(DST, p, v, life, s0, s1, a, o); }
function updateWispSys(S, dt) {
  const L = S.list;
  for (let i = L.length - 1; i >= 0; i--) { L[i].t += dt; if (L[i].t >= L[i].life) L.splice(i, 1); }
  let n = 0;
  for (const q of L) {
    const k = q.t / q.life;
    q.v.multiplyScalar(Math.exp(-dt * q.drag)); q.v.y += q.buoy * dt;
    q.p.addScaledVector(q.v, dt);
    if (q.sw) { q.p.x += Math.sin(q.t * q.sf + q.ph) * q.sw * dt; q.p.z += Math.cos(q.t * q.sf * 0.77 + q.ph) * q.sw * dt; } // 左右打卷
    q.rot += q.rv * dt;
    S.pos[n * 3] = q.p.x; S.pos[n * 3 + 1] = q.p.y; S.pos[n * 3 + 2] = q.p.z;
    S.D[n * 4] = q.s0 + (q.s1 - q.s0) * Math.sqrt(k);
    S.D[n * 4 + 1] = q.a * Math.min(1, k / q.rise) * (1 - k) ** q.fade;
    S.D[n * 4 + 2] = q.rot;
    S.D[n * 4 + 3] = q.tile + Math.min(0.999, q.warm * Math.exp(-q.t / 0.05));
    _wc.copy(sun.color).multiplyScalar(sun.intensity * q.sunK * (q.lit ?? vmLight.lit)).add(_wh); // 比周围被天光照的墙面略亮一点（热气 / 粉尘散射），不然灰烟在灰墙前看不见
    if (q.tint) _wc.r *= q.tint[0], _wc.g *= q.tint[1], _wc.b *= q.tint[2];
    S.C[n * 3] = _wc.r; S.C[n * 3 + 1] = _wc.g; S.C[n * 3 + 2] = _wc.b;
    n++;
  }
  S.geo.setDrawRange(0, n);
  if (!n) return;
  for (const k of ['position', 'aD', 'aC']) S.geo.attributes[k].needsUpdate = true;
  S.mat.uniforms.uScale.value = _wsz.y * 0.5 / Math.tan(camera.fov * Math.PI / 360) / 1.414;
}
function updateWisps(dt) {
  _wh.copy(hemi.color).multiplyScalar(hemi.intensity * 0.95); renderer.getDrawingBufferSize(_wsz);
  updateWispSys(DST, dt);
}
// ---- 1.8.0 枪口烟重做：两样东西，都按 COD 的样子
// GAS = 开枪喷出来的薄雾：每枪两三片很软很淡的气团，往前、往两侧冲出去，半米内就慢下来、散开、被噪声一点点蚀掉；单片看不出边，连射叠成一层薄雾
// TRL = 停火后的细烟：一条连着的带子，四股拧在一起。每个点从枪口出来后自己飘，卷曲跟着那一小段烟走、越往上幅度越大（所以看得出在流动，不是贴图在闪）
// 都不做深度测试——第一人称枪总是画在世界最上面（贴着矮墙、箱子时枪看上去“穿过”掩体），烟要跟着看到的枪口走，不然从掩体后面开枪烟会被挡在掩体里；
// 烟只在摄像机两米以内，不会透过远处的墙。枪画在世界后面，所以烟和热浪一样永远在瞄具前面，不会糊在镜子上
const smokeNoise = (() => { // 可以无缝平铺的分形噪声 256×256：R、G 两张互不相关，拉满到 0–1
  const N = 256, d = new Uint8Array(N * N * 4);
  for (let ch = 0; ch < 2; ch++) {
    const f = new Float32Array(N * N); let lo = 9, hi = -9;
    for (let c = 4, amp = 1; c <= 64; c *= 2, amp *= 0.55) {
      const L = new Float32Array(c * c); for (let i = 0; i < c * c; i++) L[i] = Math.random();
      for (let y = 0; y < N; y++) { const gy = y / N * c, y0 = gy | 0, fy = gy - y0, v = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % c;
        for (let x = 0; x < N; x++) { const gx = x / N * c, x0 = gx | 0, fx = gx - x0, u = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % c;
          const a = L[y0 * c + x0], b = L[y0 * c + x1], e = L[y1 * c + x0], g = L[y1 * c + x1];
          f[y * N + x] += amp * (a + (b - a) * u + (e - a) * v + (a - b - e + g) * u * v); } }
    }
    for (const q of f) { if (q < lo) lo = q; if (q > hi) hi = q; }
    for (let i = 0; i < N * N; i++) d[i * 4 + ch] = 255 * (f[i] - lo) / (hi - lo);
  }
  for (let i = 0; i < N * N; i++) d[i * 4 + 3] = 255;
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
})();
const smkU = { uN: { value: smokeNoise }, uCol: { value: new THREE.Color(1, 1, 1) }, uWarm: { value: new THREE.Color(1.0, 0.55, 0.24) }, uAds: { value: 0 }, uAsp: { value: 1 } };
// 开镜时准星附近的烟变淡（COD 也怕烟挡瞄准：越靠屏幕正中越淡，两侧的薄雾照常）
const SMK_CLEAR = 'uniform float uAds; uniform float uAsp; float clr(vec4 q, float k){ vec2 n = q.xy / q.w * vec2(uAsp, 1.0); return 1.0 - k * uAds * (1.0 - smoothstep(0.06, 0.5, length(n))); }';
const GAS = (() => {
  const N = 72, geo = new THREE.InstancedBufferGeometry(), P = new Float32Array(N * 4), D = new Float32Array(N * 4), O = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, arr, n] of [['iP', P, 4], ['iD', D, 4], ['iO', O, 3]]) geo.setAttribute(k, new THREE.InstancedBufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage));
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({ uniforms: smkU, transparent: true, depthWrite: false, depthTest: false,
    vertexShader: `attribute vec4 iP; attribute vec4 iD; attribute vec3 iO; varying vec2 vP; varying vec4 vD; varying vec3 vO; varying vec4 vQ;
      void main(){ vec4 mv = modelViewMatrix * vec4(iP.xyz, 1.0); float z = -mv.z; mv.xy += position.xy * iP.w; gl_Position = projectionMatrix * mv; vQ = gl_Position;
        vP = position.xy; vD = iD; vD.x *= smoothstep(0.12, 0.5, z); vO = iO; }`, // 走过去贴到脸上的那几片淡掉，不然一整屏白一下
    fragmentShader: `uniform sampler2D uN; uniform vec3 uCol; uniform vec3 uWarm; varying vec2 vP; varying vec4 vD; varying vec3 vO; varying vec4 vQ; ${SMK_CLEAR}
      void main(){
        float r = length(vP); if (r > 1.0) discard;
        float c = cos(vD.y), s = sin(vD.y); vec2 q = vec2(c * vP.x - s * vP.y, s * vP.x + c * vP.y) * 0.2 + vO.xy;
        vec2 w = texture2D(uN, q * 0.8 + vO.yx).rg - 0.5;                                   // 用噪声把噪声推歪：边缘是卷的，不是圆的
        float n = texture2D(uN, q + w * 0.16).r * 0.66 + texture2D(uN, q * 2.4 - w * 0.22 + 0.37).g * 0.34;
        float body = 1.0 - smoothstep(0.05, 0.95, r + (n - 0.5) * 0.7); body *= 1.0 - smoothstep(0.75, 1.0, r);
        float a = body * smoothstep(vD.z, vD.z + 0.5, n + 0.22 * body) * vD.x * clr(vQ, 0.8); // vD.z = 蚀掉多少：越老破洞越多，最后散成丝
        if (a < 0.003) discard;
        gl_FragColor = vec4(uCol * (0.86 + 0.2 * smoothstep(-0.8, 0.8, vP.y + (n - 0.5))) + uWarm * vD.w, a); // 上面被天光照亮一点，下面暗一点：有体积
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 10; scene.add(noRefl(m));
  return { N, geo, P, D, O, list: [] };
})();
const _gU = new V3(0, 1, 0);
function gasPuff(p, v, life, s0, s1, a, drag, warm) {
  if (GAS.list.length >= GAS.N) GAS.list.shift();
  GAS.list.push({ p, v, t: 0, life, s0, s1, a, drag, warm, rot: Math.random() * 6.283, rv: rand(-0.5, 0.5), ox: Math.random(), oy: Math.random() });
}
function muzzleGas(mz, w) {
  const fw = camera.getWorldDirection(new V3()), rt = new V3().crossVectors(fw, _gU).normalize(), big = w.scope || w.id === 'pistol' ? 1.55 : 1;
  // 射速越快每枪越淡（不然 900 发的 MP7 比 AK 浓一倍）；消音器把大半气体兜住了
  const k = clamp((60 / w.rpm) / 0.1, 0.62, 1.25) * big * (w.sound === 'sup_rifle' ? 0.5 : 1), sz = (big > 1 ? 1.3 : 1) * rand(0.9, 1.15), G0 = GAS.sd = -(GAS.sd || 1);
  // 往前冲的一股：快、短，刚出来被火光映暖
  gasPuff(mz.clone().addScaledVector(fw, 0.05), fw.clone().multiplyScalar(rand(4, 5.5)).addScaledVector(rt, rand(-0.5, 0.5)).addScaledVector(_gU, rand(-0.1, 0.5)), rand(0.34, 0.5), 0.035, 0.24 * sz, 0.17 * k, 7, w.sound === 'sup_rifle' ? 0.1 : 0.55);
  // 往一侧散开的薄雾：左右轮着来，慢，留得久一点
  for (let j = 0; j < (big > 1 ? 2 : 1); j++) { const sd = j ? -G0 : G0;
    gasPuff(mz.clone().addScaledVector(fw, 0.1), fw.clone().multiplyScalar(rand(1.6, 3)).addScaledVector(rt, sd * rand(1, 2.2)).addScaledVector(_gU, rand(-0.5, 0.35)), rand(0.75, 1.2), 0.05, rand(0.34, 0.46) * sz, 0.13 * k, 4.6, 0.12); }
}
function updateGas(dt) {
  const L = GAS.list;
  for (let i = L.length - 1; i >= 0; i--) { L[i].t += dt; if (L[i].t >= L[i].life) L.splice(i, 1); }
  GAS.geo.instanceCount = L.length;
  if (!L.length && !TRL.n) return;
  smkU.uCol.value.copy(sun.color).multiplyScalar(sun.intensity * 0.15 * vmLight.lit).add(_wc.copy(hemi.color).multiplyScalar(hemi.intensity * 0.74)); // 天光 + 一点阳光：夜里、阴天、影子里不会发白
  smkU.uAds.value = me.ads || me.adsT > 0 ? me.adsT : 0; smkU.uAsp.value = camera.aspect;
  let n = 0;
  for (const q of L) {
    const k = q.t / q.life; q.v.multiplyScalar(Math.exp(-dt * q.drag)); q.v.y += 0.22 * dt; q.p.addScaledVector(q.v, dt); q.p.x += 0.05 * dt;
    GAS.P.set([q.p.x, q.p.y, q.p.z, q.s0 + (q.s1 - q.s0) * (1 - (1 - k) ** 2.4)], n * 4);       // 冲出来那一下胀得最快
    GAS.D.set([q.a * Math.min(1, q.t / 0.025) * (1 - k) ** 1.25, q.rot + q.rv * q.t, 0.02 + 0.5 * k, q.warm * Math.exp(-q.t / 0.04)], n * 4);
    GAS.O.set([q.ox, q.oy, 0], n * 3); n++;
  }
  for (const k of ['iP', 'iD', 'iO']) GAS.geo.attributes[k].needsUpdate = true;
}
const TRL = (() => {
  const N = 132, S = 4, V = N * S * 2, geo = new THREE.BufferGeometry(); // 最多 132 节 × 四股
  const pos = new Float32Array(V * 3), T = new Float32Array(V * 3), A = new Float32Array(V * 4), B = new Float32Array(V * 2), idx = [];
  for (let s = 0; s < S; s++) for (let i = 0; i < N - 1; i++) { const a = (s * N + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  for (const [k, arr, n] of [['position', pos, 3], ['aT', T, 3], ['aA', A, 4], ['aB', B, 2]]) geo.setAttribute(k, new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx); geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({ uniforms: smkU, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 aT; attribute vec4 aA; attribute vec2 aB; varying vec4 vA; varying vec2 vB; varying vec4 vQ;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 c = cross(mat3(modelViewMatrix) * aT, normalize(mv.xyz)); float L = length(c);
        mv.xyz += c / max(L, 0.15) * aA.x * aA.y; gl_Position = projectionMatrix * mv; vQ = gl_Position; vA = aA; vA.z *= smoothstep(0.1, 0.4, -mv.z); vB = aB; }`,
    fragmentShader: `uniform sampler2D uN; uniform vec3 uCol; varying vec4 vA; varying vec2 vB; varying vec4 vQ; ${SMK_CLEAR}
      void main(){ // vA：横向 -1~1、半宽、不透明度、沿烟的坐标（跟着那一段烟走）；vB：年纪 0~1、第几股
        float x = vA.x, g = vB.x, o = vB.y * 0.37;
        float n = texture2D(uN, vec2(vA.w * 0.75 + o, x * 0.06 + o * 1.7)).r;                // 慢的：烟芯左右游移、一段浓一段淡
        float u = x + (n - 0.5) * (0.5 + 1.1 * g);
        float m = texture2D(uN, vec2(vA.w * 0.9 - o, u * (0.16 + 0.3 * g) + o)).g;           // 细丝：横着密、顺着长，所以是一根根拉长的丝，不是斑点
        float f = texture2D(uN, vec2(vA.w * 1.7 + o, u * 0.55 - o)).r;
        float a = exp(-u * u * mix(4.5, 2.6, g)) * (1.0 - x * x) * mix(1.0, smoothstep(0.22, 0.8, m * 0.62 + f * 0.38) * 1.7, smoothstep(0.02, 0.3, g)) * (0.55 + 0.9 * n); // 越往上越散成丝
        a *= vA.z * clr(vQ, 0.45); if (a < 0.003) discard;
        gl_FragColor = vec4(uCol, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 11; scene.add(noRefl(m));
  return { N, S, geo, pos, T, A, B, pts: [], n: 0, s: 0, acc: 0 };
})();
const TRL_LIFE = 1.5, TRL_W = [0.034, 0.06, 0.026, 0.046], TRL_A = [0.8, 0.45, 0.66, 0.48], _tF = new V3(), _tP = Array.from({ length: TRL.N }, () => new V3());
let _c0 = 0, _c1 = 0;
function trlCurl(s, k) { // 第 k 股在“沿烟坐标 s”处往哪边卷（几个不成倍数的正弦叠起来，看不出重复）
  _c0 = Math.sin(s * 9.5 + k * 2.1) * 0.6 + Math.sin(s * 17.3 + k * 4.7 + 1.3) * 0.34 + Math.sin(s * 4.1 + k) * 0.5;
  _c1 = Math.cos(s * 10.7 + k * 3.1 + 0.6) * 0.6 + Math.sin(s * 19.1 + k * 1.7) * 0.28;
}
// mz = 枪口现在在哪（null = 这一帧不冒烟）；a = 烟有多浓。点每 1/60 秒出一个，最后一个点一直粘在枪口上
function updateTrail(dt, mz, a) {
  const L = TRL.pts;
  TRL.s += dt;
  for (const q of L) { q.t += dt; const e = Math.exp(-dt * 2.6); q.v.x *= e; q.v.z *= e; q.v.y += (q.up - q.v.y) * (1 - e); q.p.addScaledVector(q.v, dt); q.p.x += 0.045 * dt; q.p.z += 0.02 * dt; }
  while (L.length && L[0].t >= TRL_LIFE) L.shift();
  if (mz) {
    TRL.acc += dt;
    const last = L[L.length - 1], jump = last && last.live && last.p.distanceTo(mz) > 0.6; // 重生、换枪：枪口瞬移，别拉出一条横线
    if (jump) last.live = false;
    if (!last || !last.live || jump || TRL.acc >= 1 / 75) {
      if (last && last.live && !jump) { last.p.copy(mz); last.a = a; last.live = false; }
      TRL.acc = 0; camera.getWorldDirection(_tF);
      L.push({ p: mz.clone(), v: _tF.clone().multiplyScalar(0.22).add(_tP[0].set(me.vel.x * 0.35, 0.12, me.vel.z * 0.35)), t: 0, s: TRL.s, a, up: 0.36, live: true, cut: !last || jump || last.gone });
      if (L.length > TRL.N) L.shift();
    } else { last.p.copy(mz); last.t = 0; last.s = TRL.s; last.a = a; }
  } else if (L.length) { L[L.length - 1].live = false; L[L.length - 1].gone = true; }
  const n = TRL.n = L.length;
  TRL.geo.setDrawRange(0, 0);
  if (n < 2) return;
  for (let k = 0; k < TRL.S; k++) {
    for (let i = 0; i < n; i++) { // 卷曲：幅度跟着年纪长，相位钉在那一段烟上
      const q = L[i], g = q.t / TRL_LIFE, am = 0.105 * Math.max(0, g - 0.05) ** 1.2 * (k ? 0.8 + k * 0.2 : 0.9); trlCurl(q.s, k);
      _tP[i].set(q.p.x + _c0 * am, q.p.y + _c1 * am * 0.75, q.p.z + (_c1 * 0.5 - _c0 * 0.4) * am);
    }
    for (let i = 0; i < TRL.N; i++) {
      const j = Math.min(i, n - 1), q = L[j], g = Math.min(1, q.t / TRL_LIFE), o = (k * TRL.N + i) * 2, P = _tP[j], a0 = _tP[Math.max(0, j - 1)], a1 = _tP[Math.min(n - 1, j + 1)];
      const tx = a1.x - a0.x, ty = a1.y - a0.y, tz = a1.z - a0.z, len = Math.hypot(tx, ty, tz) || 1e-4;
      const hw = (k ? 0.0032 : 0.0048) + TRL_W[k] * g ** 0.8; // 出来时和枪管差不多细（半宽 5 毫米）
      let al = i >= n ? 0 : q.a * TRL_A[k] * (0.0105 / (hw + 0.0055)) ** 0.45 * (1 - g) ** 1.35 * Math.min(1, 0.022 / len); // 变宽 = 变淡；枪甩得快、烟被拉长也变淡
      if (q.cut || (L[j + 1] && L[j + 1].cut) || i === 0) al = 0;
      for (let h = 0; h < 2; h++) { const v = o + h;
        TRL.pos[v * 3] = P.x; TRL.pos[v * 3 + 1] = P.y; TRL.pos[v * 3 + 2] = P.z; TRL.T[v * 3] = tx / len; TRL.T[v * 3 + 1] = ty / len; TRL.T[v * 3 + 2] = tz / len;
        TRL.A[v * 4] = h ? 1 : -1; TRL.A[v * 4 + 1] = hw; TRL.A[v * 4 + 2] = al; TRL.A[v * 4 + 3] = q.s; TRL.B[v * 2] = g; TRL.B[v * 2 + 1] = k; }
    }
  }
  for (const k of ['position', 'aT', 'aA', 'aB']) TRL.geo.attributes[k].needsUpdate = true;
  TRL.geo.setDrawRange(0, Infinity);
}
// 太阳照不照得到这一点（往太阳方向打一条线，8 米内有遮挡就算在影子里）：弹着粉尘的亮度用
const _sunDir = new V3(), _sunP = new V3();
function sunLitAt(p) { _sunDir.copy(sun.position).sub(sun.target.position).normalize(); return raycastWorld(_sunP.copy(p).addScaledVector(_sunDir, 0.05), _sunDir, 8).dist < 8 ? 0.15 : 1; }
// ---- 1.7.9 弹着碎片：火星（加色、带拖尾）、碎屑（木刺、混凝土渣，按光照着色、在空中翻滚）。每类一批实例，一次画完；
// 每片是一条“尾 → 头”的屏幕空间带子：火星的尾巴 = 往回 trail 秒的位置（越快拖得越长），碎屑的尾巴 = 绕一根随机轴转的一小段（看着在翻）。
// 落到地上（生成时往下打一条线找到那一层的地面）弹一下再停住——原来的碎渣只认 y = 0，楼上打墙碎渣会穿过楼板一直掉
function makeShards(N, additive, tail) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); // x：0 尾 → 1 头；y：带子两边
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const H = new Float32Array(N * 3), T = new Float32Array(N * 3), C = new Float32Array(N * 4), W = new Float32Array(N);
  for (const [k, arr, sz] of [['iH', H, 3], ['iT', T, 3], ['iC', C, 4], ['iW', W, 1]]) geo.setAttribute(k, new THREE.InstancedBufferAttribute(arr, sz).setUsage(THREE.DynamicDrawUsage));
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uAsp: { value: 1 }, uTail: { value: tail } },
    vertexShader: `attribute vec3 iH; attribute vec3 iT; attribute vec4 iC; attribute float iW; uniform float uAsp; varying vec4 vC; varying vec2 vU;
      void main(){
        vec4 h = projectionMatrix * modelViewMatrix * vec4(iH, 1.0), t = projectionMatrix * modelViewMatrix * vec4(iT, 1.0);
        if (h.w < 0.02 || t.w < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec2 d = h.xy / h.w - t.xy / t.w; d.x *= uAsp; float L = length(d);
        vec2 dir = L > 1e-6 ? d / L : vec2(1.0, 0.0), nr = vec2(-dir.y, dir.x);
        vec4 c = mix(t, h, position.x);
        float wc = iW * projectionMatrix[1][1]; // 宽（米）→ 裁剪空间：NDC 宽 = iW·P11 / w，乘回 w
        c.xy += vec2(nr.x / uAsp, nr.y) * position.y * wc * 0.5 + vec2(dir.x / uAsp, dir.y) * (position.x - 0.5) * wc; // 两头各多出半个宽：圆头
        gl_Position = c; vC = iC; vU = position.xy;
      }`,
    fragmentShader: `uniform float uTail; varying vec4 vC; varying vec2 vU;
      void main(){
        float a = vC.a * (1.0 - vU.y * vU.y) * mix(uTail, 1.0, vU.x);
        if (a < 0.003) discard;
        gl_FragColor = vec4(vC.rgb, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 8; scene.add(noRefl(mesh));
  return { N, H, T, C, W, geo, mat, mesh, list: [], additive };
}
const SPK = makeShards(384, true, 0.05), CHP = makeShards(320, false, 1);
function emitShard(S, p, v, o) {
  if (S.list.length >= S.N) S.list.shift();
  const ax = o.len ? new V3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize() : null;
  S.list.push({ p: p.clone(), v, t: 0, life: o.life, w: o.w, len: o.len || 0, trail: o.trail || 0, g: o.g ?? 9.8, drag: o.drag ?? 1, floor: o.floor ?? -1e9, bounce: o.bounce ?? 0.3,
    col: o.col, heat: o.heat || 0, spin: o.spin || 0, ax, bx: ax && new V3().crossVectors(ax, Math.abs(ax.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0)).normalize(), ang: Math.random() * 6.28, lit: o.lit ?? 1, rest: false });
}
const _shT = new V3(), _shC = new THREE.Color();
function updateShards(S, dt) {
  const L = S.list;
  for (let i = L.length - 1; i >= 0; i--) { L[i].t += dt; if (L[i].t >= L[i].life) L.splice(i, 1); }
  let n = 0;
  for (const q of L) {
    const k = q.t / q.life;
    if (!q.rest) {
      q.v.multiplyScalar(Math.exp(-dt * q.drag)); q.v.y -= q.g * dt; q.p.addScaledVector(q.v, dt); q.ang += q.spin * dt;
      if (q.p.y < q.floor) { // 落地：快的弹一下（水平速度打个折），慢了就停住
        q.p.y = q.floor;
        if (-q.v.y > 0.9 && q.bounce > 0) { q.v.y = -q.v.y * q.bounce; q.v.x *= 0.55; q.v.z *= 0.55; q.spin *= 0.5; } else { q.v.set(0, 0, 0); q.rest = true; }
      }
    }
    S.H[n * 3] = q.p.x; S.H[n * 3 + 1] = q.p.y; S.H[n * 3 + 2] = q.p.z;
    if (q.trail) _shT.copy(q.p).addScaledVector(q.v, -q.trail);
    else if (q.ax) _shT.copy(q.p).addScaledVector(q.ax, -q.len * Math.cos(q.ang)).addScaledVector(q.bx, -q.len * Math.sin(q.ang));
    else _shT.copy(q.p);
    S.T[n * 3] = _shT.x; S.T[n * 3 + 1] = _shT.y; S.T[n * 3 + 2] = _shT.z;
    S.W[n] = q.w;
    let a;
    if (q.heat) { // 火星：白热 → 橙 → 暗红（比画面亮很多，高画质时泛光能吃到）
      const h = q.heat * (1 - k);
      _shC.setRGB(1.6 + 6 * h * h, 0.5 + 3.6 * h * h * h, 0.08 + 1.8 * h ** 4);
      a = (1 - k * k) * (q.rest ? 0.6 : 1);
    } else { // 碎屑：材质色 × 光照（天光 + 阳光 × 在不在太阳底下）
      _shC.copy(sun.color).multiplyScalar(sun.intensity * 0.3 * q.lit).add(_wh.clone().multiplyScalar(0.4));
      _shC.r *= q.col[0]; _shC.g *= q.col[1]; _shC.b *= q.col[2];
      a = k < 0.75 ? 1 : (1 - k) / 0.25;
    }
    S.C[n * 4] = _shC.r; S.C[n * 4 + 1] = _shC.g; S.C[n * 4 + 2] = _shC.b; S.C[n * 4 + 3] = a;
    n++;
  }
  S.geo.instanceCount = n;
  if (!n) return;
  for (const k of ['iH', 'iT', 'iC', 'iW']) S.geo.attributes[k].needsUpdate = true;
  S.mat.uniforms.uAsp.value = innerWidth / innerHeight;
}
function puff(p, color, s0, s1, life, a, v, fire) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color, transparent: true, depthWrite: false, opacity: 0, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending }));
  sp.position.copy(p); scene.add(noRefl(sp));
  smoke.push({ sp, t: 0, life, s0, s1, a, v, fire });
}
// 我到爆点之间有没有遮挡（看胸口和头两个点，有一个能看到就算）
function exposure(p, target) {
  for (const dy of [1.0, 1.5]) {
    const t = target.clone().add(new V3(0, dy, 0)), d = t.distanceTo(p);
    if (raycastWorld(p, t.clone().sub(p).normalize(), d).dist >= d - 0.05) return true;
  }
  return false;
}
function explodeFrag(n) {
  booms++;
  const p = n.pos.clone().add(new V3(0, 0.08, 0));
  boomLt.position.copy(p).add(new V3(0, 0.5, 0)); boomLt.intensity = 260;
  for (let i = 0; i < 5; i++) puff(p, 0xffc070, 0.6, 2.4, 0.35, 0.9, new V3(rand(-2, 2), rand(1, 4), rand(-2, 2)), true);
  for (let i = 0; i < 12; i++) puff(p.clone().add(new V3(rand(-0.4, 0.4), rand(0, 0.5), rand(-0.4, 0.4))), 0x4a4640, 0.8, rand(2.5, 4), rand(2.2, 3.4), 0.55, new V3(rand(-1.6, 1.6), rand(0.6, 2.2), rand(-1.6, 1.6)));
  for (let i = 0; i < 10; i++) spawnImpact(p.clone(), new V3(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize(), { light: true, quiet: true });
  Sound.explosion(p, 'frag');
  const dMe = me.pos.distanceTo(p);
  me.punchV += clamp(1.6 - dMe * 0.08, 0, 1.6); // 震屏
  // 炸到自己（不管是谁扔的，由自己结算）
  const R = 6.5;
  if (me.alive && dMe < R && exposure(p, me.pos)) {
    const dmg = Math.round(135 * Math.pow(1 - dMe / R, 1.15));
    if (dmg > 0) takeDamage({ d: dmg, p: 'body', w: W_FRAG, from: [p.x, p.y, p.z], self: n.owner === 'me', path: n.path }, n.hitId);
  }
  // 练习模式：炸靶子
  if (n.owner === 'me' && G.mode === 'practice' && op.alive) {
    const dOp = op.pos.distanceTo(p);
    if (dOp < R && exposure(p, op.pos)) opFlinch(op.pos.clone().sub(p).setY(0.3).normalize(), 'body', 1.8), onHitOpponent(Math.round(135 * Math.pow(1 - dOp / R, 1.15)), 'body', W_FRAG);
  }
}
function explodeFlash(n) {
  booms++;
  const p = n.pos.clone().add(new V3(0, 0.05, 0));
  boomLt.position.copy(p); boomLt.intensity = 400; boomLt.color.set(0xffffff);
  setTimeout(() => boomLt.color.set(0xffb060), 120);
  puff(p, 0xffffff, 0.5, 3, 0.25, 1, new V3(), true);
  Sound.explosion(p, 'flash');
  // 练习模式：机器人也会被闪（看着闪光弹、离得近的闪得久）
  if (G.mode === 'practice' && botLv() && op.alive && n.owner !== 'op') { // Bot 自己扔的闪光弹：扔完扭头，不闪自己
    const e = botEye(new V3()), dB = e.distanceTo(p);
    if (dB < 28 && losTo(e, p.x, p.y, p.z)) {
      const f = new V3(-Math.sin(op.yaw), 0, -Math.cos(op.yaw)).dot(p.clone().sub(e).setY(0).normalize());
      const kb = clamp(1.25 - dB / 22, 0, 1) * (f > 0.4 ? 1 : f > -0.2 ? 0.55 : 0.25);
      if (kb > 0.05) { bot.blindUntil = performance.now() / 1000 + 0.3 + kb * 3; bot.seeing = false; }
    }
  }
  if (!me.alive) return;
  const eye = camera.getWorldPosition(new V3()), d = eye.distanceTo(p);
  if (d > 30) return;
  if (raycastWorld(p, eye.clone().sub(p).normalize(), d).dist < d - 0.1) return; // 隔着墙闪不到
  const facing = new V3(0, 0, -1).applyQuaternion(camera.quaternion).dot(p.clone().sub(eye).normalize());
  const k = clamp(1.25 - d / 24, 0, 1) * (facing > 0.4 ? 1 : facing > -0.2 ? 0.55 : 0.25);
  if (k <= 0.05) return;
  G.blind = Math.max(G.blind || 0, 0.4 + k * 3.4);
  Sound.rr('ring', { vol: 0.35 * k + 0.1 }, 'ring');
}

// ---------- 受伤 / 阵亡（中弹、被炸都走这里） ----------
function takeDamage(m, hitId) {
  const now = performance.now() / 1000;
  if (!me.alive || G.matchOver || (G.mode === 'online' && duel.closing) || now < me.protectUntil) return;
  // 手雷可能晚于后续子弹爆炸。只按本端实际扣血确认，回执排在死亡和结算之前。
  if (G.mode === 'online' && !m.self && Number.isSafeInteger(hitId) && hitId > 0) {
    noteContact();
    net.send({ t: 'hitAck', round: duel.round, id: hitId, damage: Math.min(me.hp, m.d), hp: Math.ceil(Math.max(0, me.hp - m.d)) });
  }
  if (keyHintOn) toggleKeyHint(false);
  if (!m.self) { LIFE.taken += Math.min(m.d, me.hp); LIFE.takenN++; }
  me.hp = Math.max(0, me.hp - m.d); me.hurtAt = now;
  if (me.hp > 0) { Sound.rr('hurt', { vol: 0.5 }, 'hurt'); Sound.rr('thump', { vol: clamp(m.d / 40, 0.45, 1.2) }, 'thump'); }
  else Sound.play('death', { vol: 0.95 }); // 阵亡：真录音（中弹 + 闷哼 + 倒地），不再和普通中弹一个声
  flashDamage(m.from, m.d);
  // 镜头被子弹“推”一下：伤害越高越狠，从哪边打来就往另一边歪
  const hk = clamp(m.d / 35, 0.35, 1.5);
  me.punchV += 2.4 * hk;
  if (m.from) me.punchR += Math.sin(relAngle(m.from[0], m.from[2])) * 0.05 * hk; // 右边打来，头往左歪
  if (m.p === 'head' && me.hp > 0) Sound.rr('ring', { vol: 0.08, lowpass: 5000 }, 'ring'); // 爆头没死：耳鸣一下
  // 保留短促的中弹阻力，连续命中刷新恢复时间。
  me.tagK = hitSlow(m.d); me.tagUntil = now + TAG_TIME;
  if (me.onGround && me.slideT <= 0) { const k = 1 - me.tagK * 0.6; me.vel.x *= k; me.vel.z *= k; }
  // 保留受击方向的镜头反馈，弹道只上抬，不再随机横推。
  const fl = hk * (me.ads ? 1 : 0.4) * (WEAPONS[me.weapon].scope && me.ads ? 1.6 : 1);
  me.recP += 0.007 * fl;
  if (me.ads && WEAPONS[me.weapon].scope) { SC.vy += 700 * hk; SC.vx += rand(-500, 500) * hk; }
  if (me.hp > 0) return;
  cancelMelee();
  me.alive = false; me.streak = 0;
  me.respawnAt = now + RESPAWN_TIME;
  me.ads = false;
  STATS.deaths++;
  const wn = WEAPONS[m.w] ? WEAPONS[m.w].name : (NADE_NAMES[m.w] || '');
  if (m.self) {
    G.deathInfo = { self: true, wn };
    addKill(settings.name, settings.name, m.w, false, false);
    if (G.mode === 'online') net.send({ t: 'die', round: duel.round, life: duel.life, p: 'body', w: m.w, self: true });
  } else {
    const blast = m.w === W_FRAG && m.from ? me.pos.distanceTo(new V3(...m.from)) : null;
    const dist = m.from && blast == null ? Math.round(Math.hypot(m.from[0] - me.pos.x, m.from[2] - me.pos.z)) : null;
    recordKill(true, G.mode === 'practice' ? posOf(op) : m.from, posOf(me), m.w, m.p === 'head', op.spawnAt ? now - op.spawnAt : null, now - (me.spawnAt || now)); // 练习：凶手 = 人机脚下；联机：对方发来的位置
    G.deathInfo = { killer: G.mode === 'practice' ? botLabel() : G.opName, wn, head: m.p === 'head', dist, blast, hp: m.hp, pen: !!m.pen, dmg: { ...LIFE } };
    G.score.op++;
    addKill(G.opName, settings.name, m.w, m.p === 'head', false);
    if (G.mode === 'online') net.send({ t: 'die', round: duel.round, life: duel.life, p: m.p, w: m.w });
    if (G.score.op < G.goal) kcStart(m);
  }
  checkMatch();
}

// ---------- 脱战回血：REGEN_DELAY 秒没挨打就慢慢回满（主菜单可关，联机以房主为准）----------
function updateRegen(dt) {
  if (!G.regen || frozen() || G.matchOver) return;
  const now = performance.now() / 1000;
  if (me.alive && me.hp < 100 && now - (me.hurtAt || 0) > REGEN_DELAY) me.hp = Math.min(100, me.hp + REGEN_RATE * dt);
  if (G.mode === 'practice' && op.alive && op.hp < 100 && now - (op.hurtAt || 0) > REGEN_DELAY) op.hp = Math.min(100, op.hp + REGEN_RATE * dt);
}

// ---------- 击杀回放：阵亡后用对手的眼睛重看最后 2.6 秒（空格跳过）----------
// 一直在录：每帧记下对手（画面上看到的位置和朝向）和自己的位置；对手开的枪也记下来，回放时重画弹道
const KC = { buf: [], shots: [], on: false, t: 0, tEnd: 0, hold: 0, model: null, g: null, hit: null, nextShot: 0, rec: 0 };
const KC_KEEP = 4, KC_WIN = 2.6;
// 回放从对手眼里看见的是本端角色。按本条命已经生效的外观准备，
// 不让首次致命命中同步复制骨架和整套枪。两种外观按需各建一次。
const replayActors = new Map();
function prepareReplayActor() {
  const id = charById(FP.charNow || settings.char).id;
  if (KC.model?.char === id) return;
  let model = replayActors.get(id);
  if (!model) {
    model = makeRealSoldier(id);
    model.root.visible = false;
    scene.remove(model.root);
    replayActors.set(id, model);
  }
  KC.model = model;
  KC.g = { pos: new V3(), lastPos: new V3(), yaw: 0, pitch: 0, crouch: false, alive: true, weapon: 0, lastHit: null, flinch: null };
}
function kcSample(t) {
  const b = KC.buf; let i = 1;
  while (i < b.length - 1 && b[i].t < t) i++;
  const a = b[i - 1], c = b[i], f = clamp((t - a.t) / Math.max(1e-4, c.t - a.t), 0, 1);
  const L = (x, y) => x + (y - x) * f, LA = (x, y) => x + wrapA(y - x) * f;
  return {
    o: { x: L(a.o[0], c.o[0]), y: L(a.o[1], c.o[1]), z: L(a.o[2], c.o[2]), yaw: LA(a.o[3], c.o[3]), pitch: L(a.o[4], c.o[4]), cr: f < 0.5 ? a.o[5] : c.o[5] },
    m: { x: L(a.m[0], c.m[0]), y: L(a.m[1], c.m[1]), z: L(a.m[2], c.m[2]), yaw: LA(a.m[3], c.m[3]), pitch: L(a.m[4], c.m[4]), cr: f < 0.5 ? a.m[5] : c.m[5], w: c.m[6] },
  };
}
function blastDistance(d) {
  return d < 1 ? '不足 1 米' : d.toFixed(1) + ' 米';
}
// 只画本机实际模拟的末段轨迹。俯视图以阵亡时朝向为上，不读取投雷人的实时位置。
function drawBlast(m) {
  const ctx = $('blastMark').querySelector('canvas').getContext('2d');
  const d = G.deathInfo.blast;
  const radius = Math.max(3, Math.ceil(d + .5)), scale = 80 / radius;
  const red = '#ff8062', gold = '#ffd16c', blue = '#88e4ff';
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, 388, 196);
  ctx.save();
  ctx.translate(100, 98);
  const circle = r => { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); };
  ctx.strokeStyle = '#ffffff33'; ctx.lineWidth = 1;
  for (let i = 1; i <= radius; i++) { circle(i * scale); ctx.stroke(); }
  ctx.clip();
  ctx.beginPath(); ctx.moveTo(-80, 0); ctx.lineTo(80, 0); ctx.moveTo(0, -80); ctx.lineTo(0, 80); ctx.stroke();
  ctx.save();
  ctx.rotate(me.yaw);
  ctx.beginPath();
  for (let i = 0; i < m.path.length; i += 2)
    ctx.lineTo((m.path[i] - me.pos.x) * scale, (m.path[i+1] - me.pos.z) * scale);
  const x = (m.from[0] - me.pos.x) * scale, z = (m.from[2] - me.pos.z) * scale;
  ctx.lineTo(x, z); ctx.lineWidth = 3; ctx.strokeStyle = gold; ctx.setLineDash([5, 3]); ctx.stroke();
  ctx.setLineDash([]); ctx.translate(x, z);
  circle(10); ctx.strokeStyle = red; ctx.stroke(); ctx.fillStyle = '#ff68474d'; ctx.fill();
  ctx.restore();
  ctx.fillStyle = blue; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(-6, 6); ctx.lineTo(6, 6); ctx.fill();
  ctx.restore();
  const label = (text, y, color, size) => {
    ctx.font = 'bold ' + size + 'px sans-serif'; ctx.fillStyle = color; ctx.fillText(text, 202, y);
  };
  label('距爆点 ' + blastDistance(d), 43, '#ffffff', 20);
  label('▲  你的位置与朝向', 82, blue, 15);
  label('◯  爆点', 109, red, 15);
  label('┄  手雷轨迹', 136, gold, 15);
  label('俯视图 · 每圈 1 米', 169, '#b7c2cf', 13);
}
function showReplay(blast) {
  KC.on = true; KC.blast = blast;
  $('kcView').hidden = blast; $('kcBlast').hidden = $('blastMark').hidden = !blast;
  $('kcam').classList.remove('hidden'); document.body.classList.add('kc');
  $('kcSkip').textContent = keyName(bindOf('jump')) + ' 跳过';
}
function kcStart(m) {
  if (m.w === W_FRAG) {
    if (m.path && m.from) { drawBlast(m); showReplay(true); }
    return;
  }
  KC.shots = KC.shots.filter((s) => s.t > elapsed - KC_KEEP);
  const b = KC.buf;
  if (!op.present || !ASSETS.ready || b.length < 10 || b[b.length - 1].t - b[0].t < 0.8) return;
  KC.tEnd = b[b.length - 1].t; KC.t = Math.max(b[0].t, KC.tEnd - KC_WIN); KC.hold = 0;
  KC.nextShot = KC.shots.findIndex((s) => s.t >= KC.t); if (KC.nextShot < 0) KC.nextShot = KC.shots.length;
  prepareReplayActor();
  const s = kcSample(KC.t), g = KC.g;
  g.pos.set(s.m.x, s.m.y, s.m.z); g.lastPos.copy(g.pos); g.alive = true; g.lastHit = null; g.flinch = null;
  KC.hit = { part: m.p, from: m.from };
  showReplay(false); scene.add(KC.model.root); KC.model.root.visible = true;
  $('kcName').textContent = G.mode === 'practice' ? botLabel() : (G.opName || '对手');
}
function clearReplay() {
  kcStop();
  KC.buf.length = KC.shots.length = 0;
  KC.nextShot = KC.rec = 0;
  KC.hit = null;
}
function kcStop() {
  if (!KC.on) return;
  KC.on = KC.blast = false;
  if (KC.model) { KC.model.root.visible = false; scene.remove(KC.model.root); }
  $('kcam').classList.add('hidden'); document.body.classList.remove('kc');
}
function kcTick(dt) {
  if (!KC.on) {
    // 录制：活着、对手在场时，最多每秒 40 帧
    // 弹道与姿态保留同一段历史；播放时不可移动 shots 下标。
    while (KC.shots.length && KC.shots[0].t < elapsed - KC_KEEP) KC.shots.shift();
    KC.rec += dt;
    if (!me.alive || !op.present || KC.rec < 0.025) return;
    KC.rec = 0;
    KC.buf.push({ t: elapsed, o: [op.pos.x, op.pos.y, op.pos.z, op.yaw, op.pitch, !!op.crouch], m: [me.pos.x, me.pos.y, me.pos.z, me.yaw, me.pitch, me.crouch, me.weapon] });
    while (KC.buf.length && KC.buf[0].t < elapsed - KC_KEEP) KC.buf.shift();
    return;
  }
  if (me.alive || G.matchOver) { kcStop(); return; }
  if (KC.blast) {
    if (op.model) op.model.root.visible = false;
    return;
  }
  if (KC.t < KC.tEnd) KC.t = Math.min(KC.tEnd, KC.t + dt); else KC.hold += dt;
  const s = kcSample(KC.t), g = KC.g, mdl = KC.model;
  // 镜头 = 对手的眼睛
  camera.position.set(s.o.x, s.o.y + (s.o.cr ? EYE_CROUCH : EYE), s.o.z);
  camera.rotation.set(clamp(s.o.pitch, -1.55, 1.55), s.o.yaw, 0);
  if (Math.abs(camera.fov - settings.fov) > 0.01) { camera.fov = settings.fov; camera.updateProjectionMatrix(); }
  if (op.model) op.model.root.visible = false;
  // 他开的枪：到点重画弹道
  while (KC.nextShot < KC.shots.length && KC.shots[KC.nextShot].t <= KC.t) { const sh = KC.shots[KC.nextShot++]; spawnTracer(sh.o, sh.e); }
  // 回放里的“我”：用同一套人物动作；到阵亡那一刻按中弹方向倒下
  g.pos.set(s.m.x, s.m.y, s.m.z); g.yaw = s.m.yaw; g.pitch = s.m.pitch; g.crouch = s.m.cr; g.weapon = s.m.w;
  if (KC.t >= KC.tEnd && g.alive) {
    g.alive = false;
    const dir = g.pos.clone().sub(new V3(s.o.x, s.o.y, s.o.z)).setY(0).normalize();
    g.lastHit = { t: performance.now() / 1000, dir, part: KC.hit.part, power: 1.2 };
  }
  mdl.root.position.copy(g.pos); mdl.root.rotation.y = g.yaw; mdl.pivot.rotation.x = g.pitch;
  poseRealSoldier(mdl, dt, g);
  g.lastPos.copy(g.pos);
  if (KC.hold > 0.5) kcStop();
}

// 仅在阵亡或迟到的命中确认换了快照时刷新，回放和跳过后的面板共用。
let shownDeath = null;
function renderDeathInfo(di) {
  $('dKiller').innerHTML = di.self ? `被自己的<b>${esc(di.wn)}</b>炸死了`
    : `被 <b>${esc(di.killer || '对手')}</b> 用 <b>${esc(di.wn || '')}</b>${di.pen ? ' <b>隔墙</b>' : ''}${di.head ? ' <b>爆头</b>' : ''} 击杀` +
      (di.blast != null ? ` · 距爆点${blastDistance(di.blast)}` : di.dist != null ? ` · 距离 ${di.dist} 米` : '') + (di.hp != null ? ` · 对方剩余 <b>${Math.ceil(di.hp)}</b> 血` : '')
      + (di.dmg ? `<div class="dx">伤害往来：你 → 对方 <i>${Math.round(di.dmg.given)}</i>（${di.dmg.givenN} 次） · 对方 → 你 <i>${Math.round(di.dmg.taken)}</i>（${di.dmg.takenN} 次）</div>` : '');
}
function updateDeathBox(now) {
  const box = $('deathbox');
  const show = G.running && !me.alive && !G.matchOver;
  box.classList.toggle('hidden', !show);
  if (!show) return;
  if (shownDeath !== G.deathInfo) {
    shownDeath = G.deathInfo;
    renderDeathInfo(shownDeath || {});
  }
  const countdown = `${Math.max(0, me.respawnAt - now).toFixed(1)} 秒后复活`;
  if ($('dRespawn').textContent !== countdown) $('dRespawn').textContent = countdown;
  const key = settings.pack + '|' + settings.packs.map((p) => p.p + p.t).join();
  if (box.dataset.k !== key) {
    box.dataset.k = key;
    $('dPick').innerHTML = '<div style="width:100%;opacity:.8;margin-bottom:4px">按数字键选择复活后的背包</div>' +
      settings.packs.map((pk, i) => `<span class="${settings.pack === i ? 'on' : ''}" title="${packDesc(i)}">${i + 1} ${WEAPONS[pk.p].name} · ${THROWS[pk.t].name}</span>`).join('');
  }
}
// ---------- 结算界面 ----------
// 仅明细区改变尺寸时检查。包括小窗缩放和再战提示换行。
new ResizeObserver(() => {
  const list = $('rDetails');
  $('results').querySelector('.resultHead').classList.toggle('scrollable', list.scrollHeight > list.clientHeight);
}).observe($('rDetails'));
function handleResultKey(e) {
  const again = $('btnAgain'), lobby = $('btnLobby'), focus = document.activeElement;
  if (e.code === 'Tab') {
    e.preventDefault();
    const toLobby = again.disabled || focus === again || (focus !== lobby && e.shiftKey);
    (toLobby ? lobby : again).focus({ preventScroll: true });
  } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    e.preventDefault();
    if (!e.repeat) (focus === lobby ? lobby : again).click();
  } else if (['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.code)) {
    e.preventDefault();
    const list = $('rDetails');
    if (e.code === 'Home' || e.code === 'End') list.scrollTop = e.code === 'Home' ? 0 : list.scrollHeight;
    else list.scrollTop += (e.code.endsWith('Up') ? -1 : 1) * (e.code.startsWith('Page') ? list.clientHeight * .85 : 40);
  }
}
function showResults(win, unresolved = false) {
  // 联机菜单和仓库不暂停计分。对局结束时把显示和键盘焦点一并交回结算页。
  releaseCombatInput();
  if (ARM.open) closeArmory();
  hidePause();
  const acc = STATS.shots ? Math.round(STATS.hits / STATS.shots * 100) : 0;
  const hs = STATS.hits ? Math.round(STATS.heads / STATS.hits * 100) : 0;
  const kd = (STATS.kills / Math.max(1, STATS.deaths)).toFixed(2);
  const draw = G.score.me === G.score.op;
  if (!draw && !unresolved) Sound.play(win ? 'vo_win' : 'vo_lose', { vol: 0.85 });
  $('rTitle').textContent = draw ? '平 局' : win ? '胜 利' : '惜 败'; $('rTitle').className = 'rt ' + (draw ? '' : win ? 'win' : 'lose');
  $('rScore').textContent = `${G.score.me} : ${G.score.op}`;
  const cell = (v, l) => `<div><b>${v}</b><small>${l}</small></div>`;
  $('rGrid').innerHTML = cell(STATS.kills, '击杀') + cell(STATS.deaths, '阵亡') + cell(kd, 'K/D') +
    cell(acc + '%', '命中率') + cell(hs + '%', '爆头率') + cell(STATS.best, '最高连杀') +
    cell(STATS.dmg, '总伤害') + cell(STATS.shots, '开火次数') + cell(STATS.hits, '命中次数');
  // 个人纪录（存 localStorage，跨局）：单局击杀、最高连杀、命中率（≥20 发才算）、单局伤害；打破就在格子上标“新纪录”
  let rec = {}; try { rec = JSON.parse(localStorage.getItem('dd_records') || '{}') || {}; } catch (e) {}
  const cur = { kills: STATS.kills, best: STATS.best, acc: STATS.shots >= 20 ? acc : 0, dmg: STATS.dmg }, broke = {};
  for (const k in cur) if (cur[k] > 0 && cur[k] > (rec[k] || 0)) { if (rec[k] > 0) broke[k] = true; rec[k] = cur[k]; } // 第一次只记下基线，不标“新纪录”
  const saveRec = Object.keys(cur).some((k) => rec[k] === cur[k] && cur[k] > 0);
  if (saveRec) try { localStorage.setItem('dd_records', JSON.stringify(rec)); } catch (e) {}
  const cells = $('rGrid').children, map = { 0: 'kills', 3: 'acc', 5: 'best', 6: 'dmg' };
  for (const i in map) if (broke[map[i]] && cells[i]) cells[i].insertAdjacentHTML('beforeend', '<em class="nr">新纪录</em>');
  // 武器表现：用过的武器一行一把（按击杀、再按开火排）
  const rows = Object.entries(WSTATS).filter(([, v]) => v.shots || v.kills).sort((a, b) => b[1].kills - a[1].kills || b[1].shots - a[1].shots);
  const wn = (wi) => (WEAPONS[wi] ? WEAPONS[wi].name : NADE_NAMES[wi] || '');
  $('rWeap').innerHTML = rows.length ? '<div class="rwh">武器表现</div><table><tr><th></th><th>击杀</th><th>命中率</th><th>爆头</th></tr>' +
    rows.slice(0, 5).map(([wi, v]) => `<tr><td>${esc(wn(+wi))}</td><td>${v.kills}</td><td>${+wi < WEAPONS.length && !WEAPONS[+wi].melee && v.shots ? Math.round(v.hits / v.shots * 100) + '%' : '—'}</td><td>${v.heads}</td></tr>`).join('') + '</table>' : '';
  updateRematchUI();
  $('board').classList.add('hidden');
  $('results').classList.remove('hidden');
  $('rDetails').scrollTop = 0;
  $('results').focus({ preventScroll: true });
}
// ---------- 帧率 ----------
const fpsMeter = { n: 0, t: 0 };
function updateFps(dt) {
  fpsMeter.n++; fpsMeter.t += dt;
  if (fpsMeter.t >= 0.5) { $('fps').textContent = Math.round(fpsMeter.n / fpsMeter.t) + ' FPS'; fpsMeter.n = 0; fpsMeter.t = 0; }
}

// ---------- 练习模式的对手：机器人（会找掩体、会探头开枪）/ 只会横移的靶子 ----------
// settings.bot：'easy' | 'normal' | 'hard' | 'target'（老的移动靶，不还手）
// 难度只改“人”的水平（反应、准度、走位、会不会躲），枪的伤害和玩家完全一样
const BOT_LV = {
  //        反应秒   瞄准误差(弧度)  爆头率   连发(发)  停顿(秒)      横移概率  蹲概率  躲掩体  残血线  移速   武器（主武器编号，随机抽）  听脚步距离  大致位置误差
  easy:   { name: '简单', react: 0.75, err: 0.05,  head: 0.06, burst: [2, 4], pause: [0.55, 1.0], strafe: 0.2, crouch: 0.05, cover: 0.15, low: 35, speed: 0.78, weapons: [0, 0, 3, 7, 8], hear: 14, sense: 11 },
  normal: { name: '普通', react: 0.45, err: 0.026, head: 0.16, burst: [3, 6], pause: [0.32, 0.65], strafe: 0.6, crouch: 0.15, cover: 0.5, low: 45, speed: 0.92, weapons: [0, 0, 3, 1, 7, 8], hear: 22, sense: 7 },
  hard:   { name: '困难', react: 0.26, err: 0.014, head: 0.3,  burst: [4, 9], pause: [0.16, 0.38], strafe: 1, crouch: 0.3, cover: 0.85, low: 55, speed: 1, weapons: [0, 3, 1, 0, 7, 8], hear: 32, sense: 4.5 },
};
const botLv = () => BOT_LV[settings.bot] || null;
function pickBotChar() { // 练习对手的外观：指定的，或者每局随机一个（尽量不和自己撞衫）
  if (settings.botChar !== 'rand' && CHARS.some((c) => c.id === settings.botChar)) return settings.botChar;
  const me0 = charById(settings.char);
  if (me0.side && CHARS.some((c) => c.id === me0.side && c.file)) return me0.side; // 1.7.5：你是保卫者，对手就是潜伏者（反过来也一样）
  const pool = CHARS.filter((c) => c.id !== settings.char && !c.trial); // 1.7.4：试用角色不进随机（默认体验不变），要看就在设置里指定
  return pool[Math.floor(Math.random() * pool.length)].id;
}
const botLabel = () => botLv() ? '机器人 · ' + botLv().name : '训练靶';
const bot = { t: 0, base: new V3(), dirT: 0, dir: 1, mode: 'hunt', path: [], pathAt: 0, goal: new V3(), lastSeen: new V3(), lastSeenAt: -99, seeing: false, spotAt: 0,
  sense: new V3(), senseAt: -99, alertAt: -99, nextShot: 0, burstLeft: 0, burstN: 0, mag: 30, reloadUntil: 0, scopeAt: 0, strafeT: 0, strafeDir: 1, crouchT: 0,
  coverAt: 0, blindUntil: 0, stuckT: 0, stuckPos: new V3(), lastHurtAt: -99, hurtCheck: false, lastGood: new V3() };

// ---- 寻路：三层（nav3d.js）——每层 0.5 米一格，层与层之间走楼梯 / 脚手架折线，楼板洞只能往下跳 ----
// 路径点 {x, y, z, air?}：y 是那一点脚下的真实高度（台阶顶 / 楼面）；air = 洞口正上方，走过去就自然掉下去
let NAV3 = null;
function ensureNav() { if (!NAV3) NAV3 = buildNav3d(LAYOUT.boxes, LAYOUT.links, LAYOUT.levels ? { bounds: LAYOUT.bounds, levels: LAYOUT.levels } : { bounds: LAYOUT.bounds }); return NAV3; } // 测试地图各层高度自己定（levels）
const navLv = (p) => levelAt(ensureNav(), p);
const navOkAt = (lv, x, z) => navWalkable(ensureNav(), lv, x, z);
// “大概位置”：在 p 附近 ±err 随机一点，但要落在 p 那一层能站的地方（知道你在几楼）；试几次不行就用 p 本身
function senseNear(p, err, out) {
  const nav = ensureNav(), lv = levelAt(nav, p);
  for (let k = 0; k < 8; k++, err *= 0.7) {
    const x = p.x + rand(-err, err), z = p.z + rand(-err, err);
    if (navWalkable(nav, lv, x, z)) return out.set(x, nav.levels[lv].y, z);
  }
  return out.set(p.x, p.y, p.z);
}

// ---- 看得见 / 听得见 ----
const botEye = (o = _tmp2) => o.set(op.pos.x, op.pos.y + (op.crouch ? 1.05 : 1.6), op.pos.z);
function losTo(from, x, y, z) { const to = _tmp3.set(x, y, z).sub(from), d = to.length(); return raycastWorld(from, to.divideScalar(d), d).dist >= d - 0.05; }
// 你开着狙击镜、镜头大致对着 Bot（±30°，和 D3 对手反光同一个算法）时，你的镜片在它眼里反光：0 = 没有，1 = 正对
function myGlintTo(e) {
  if (!me.alive || !scopeReady(WEAPONS[me.weapon])) return 0;
  const fx = -Math.sin(me.yaw) * Math.cos(me.pitch), fy = Math.sin(me.pitch), fz = -Math.cos(me.yaw) * Math.cos(me.pitch);
  const c = camera.position, dx = e.x - c.x, dy = e.y - c.y, dz = e.z - c.z, dist = Math.hypot(dx, dy, dz) || 1;
  return Math.pow(clamp(((fx * dx + fy * dy + fz * dz) / dist - 0.866) / 0.134, 0, 1), 1.5);
}
function botCanSee(now) {
  bot.glintK = 0;
  if (!me.alive || now < bot.blindUntil) return false;
  const e = botEye(new V3()), dx = me.pos.x - e.x, dz = me.pos.z - e.z, dist = Math.hypot(dx, dz);
  // 镜片反光很显眼：Bot 视野外（只要不是正背后）、更远（140 米）也能注意到你，发现后反应也快一些（updateBot 里 ×0.75）
  const gk = myGlintTo(e); bot.glintK = gk;
  if (dist > (gk > 0.05 ? 140 : 95)) return false;
  // 视野：正面 150°；刚挨过打 / 刚听到动静时会转头找，算 360°
  if (dist > 4 && now - bot.alertAt > 1.2 && now - bot.lastSeenAt > 1.5) {
    const fx = -Math.sin(op.yaw), fz = -Math.cos(op.yaw);
    if ((fx * dx + fz * dz) / dist < Math.cos((gk > 0.05 ? 160 : 75) * Math.PI / 180)) return false;
  }
  const h = curHeight();
  return losTo(e, me.pos.x, me.pos.y + h - 0.15, me.pos.z) || losTo(e, me.pos.x, me.pos.y + h * 0.55, me.pos.z);
}
// D5 听到你换弹就压上来（CS 里“听到换弹声就拉出去”）：在它听脚步的距离内（简单 14 / 普通 22 / 困难 32 米，隔墙也算），
// 知道你在哪、从掩体里出来、换弹这段时间移速 ×1.15 直奔你；难度越低越不一定反应（30% / 70% / 100%）
const BOT_PUSH = { easy: 0.3, normal: 0.7, hard: 1 };
function botHearReload(until) {
  const lv = botLv(); if (!lv || !op.alive || !me.alive) return;
  const d = Math.hypot(me.pos.x - op.pos.x, me.pos.y - op.pos.y, me.pos.z - op.pos.z);
  if (d > lv.hear || Math.random() >= (BOT_PUSH[settings.bot] || 0)) return;
  const now = performance.now() / 1000, err = lv.sense * 0.3;
  bot.sense.set(me.pos.x + rand(-err, err), me.pos.y, me.pos.z + rand(-err, err)); bot.senseAt = now; bot.alertAt = now;
  bot.pushUntil = until;
  if (bot.mode === 'cover' && op.hp >= 40 && !bot.reloadUntil) { bot.mode = 'hunt'; op.crouch = false; bot.pathAt = -99; }
}
function botHeard(p, strong) { // 玩家开枪 / 跑步的声音：知道大概在哪
  const lv = botLv(); if (G.mode !== 'practice' || !lv || !op.alive) return;
  const d = Math.hypot(p.x - op.pos.x, p.y - op.pos.y, p.z - op.pos.z);
  if (d > (strong ? 70 : lv.hear)) return;
  const err = strong ? lv.sense * 0.4 : lv.sense * 0.7;
  senseNear(p, err, bot.sense); bot.senseAt = performance.now() / 1000;
  if (d < 30) bot.alertAt = bot.senseAt;
}

// ---- 移动：和玩家同一套碰撞（moveAxis：撞墙沿墙滑、自动上 ≤0.45 米的台阶），有重力，走出楼板洞会掉下去 ----
const BOT_H = 1.7; // 碰撞高度：和寻路网格的净空（脚下 0.05~1.7 米）一致
function botStep(dx, dz, dist) { // 往 (dx, dz) 方向走 dist 米；返回实际水平位移
  const l = Math.hypot(dx, dz); if (l < 1e-5 || dist <= 0) return 0;
  const x0 = op.pos.x, z0 = op.pos.z, n = Math.ceil(dist / 0.2);
  for (let i = 0; i < n; i++) { moveAxis('x', dx / l * dist / n, BOT_H, op); moveAxis('z', dz / l * dist / n, BOT_H, op); }
  return Math.hypot(op.pos.x - x0, op.pos.z - z0);
}
function botGravity(dt) { // 同玩家：上升 GRAVITY、下落 GRAVITY_FALL，分步防穿；贴地往下探 5 厘米
  const was = op.onGround;
  op.vy = (op.vy || 0) - (op.vy > 0 ? GRAVITY : GRAVITY_FALL) * dt;
  const n = Math.ceil(Math.abs(op.vy) * dt / 0.2) || 1;
  for (let i = 0; i < n; i++) {
    const vy = op.vy * dt / n;
    if (moveAxis('y', vy, BOT_H, op)) { if (vy < 0) op.onGround = true; op.vy = 0; break; }
    else if (vy < 0) op.onGround = false;
  }
  if ((op.onGround || was) && op.vy <= 0) {
    op.pos.y -= 0.05;
    const g = collides(op.pos, BOT_H);
    op.pos.y += 0.05;
    if (g) { op.onGround = true; op.vy = 0; if (g.max.y + 0.001 < op.pos.y) op.pos.y = g.max.y + 0.001; }
    else op.onGround = false;
  }
  if (op.pos.y < -20) respawnBot(); // 兜底：掉出地图
}
function botFollow(dt, speed) { // 沿路径走；到点 = 水平 < 0.4 且高差 < 1；返回是否到了终点
  // air 点（洞口 / 落点上方悬空的点）：bot 已经掉到它下面 0.5 米以上就算过了，不用再站到它正下方
  while (bot.path.length) {
    const q = bot.path[0];
    if ((Math.hypot(q.x - op.pos.x, q.z - op.pos.z) < 0.4 && Math.abs(q.y - op.pos.y) < 1) || (q.air && op.pos.y < q.y - 0.5)) bot.path.shift();
    else break;
  }
  if (!bot.path.length) return true;
  const p = bot.path[0];
  const moved = botStep(p.x - op.pos.x, p.z - op.pos.z, speed * dt);
  return moved === 0 && bot.path.length === 1 && op.onGround;
}
function botGoTo(x, y, z, now, force) {
  if (!op.onGround) return; // 空中（正往洞下掉）不重算，force 也一样：落地后 hunt 每帧都会再叫，cover 由 botStartCover 落地后再开
  if (!force && now - bot.pathAt < 0.8 && Math.hypot(bot.goal.x - x, bot.goal.z - z) < 2 && Math.abs(bot.goal.y - y) < 1) return;
  bot.goal.set(x, y, z); bot.pathAt = now;
  const path = navFind(ensureNav(), op.pos, bot.goal);
  if (path) { bot.path = path; return; }
  // 找不到路（起点 / 终点附近 6 米没有能站的格子，或者不连通）：先退回最后站稳的地方，0.8 秒后再试
  bot.path = bot.lastGood.distanceTo(op.pos) > 0.5 ? [{ x: bot.lastGood.x, y: bot.lastGood.y, z: bot.lastGood.z }] : [];
}
// 找掩体：附近玩家看不见的格子（头和腰都挡住），越近越好、别往玩家那边跑
function botFindCover() {
  const eye = camera.getWorldPosition(new V3());
  const lv = navLv(op.pos), y = ensureNav().levels[lv].y; // 只在自己这一层找
  let best = null, bestS = Infinity;
  for (let n = 0; n < 70; n++) {
    const a = Math.random() * Math.PI * 2, r = rand(2, 13);
    const x = op.pos.x + Math.cos(a) * r, z = op.pos.z + Math.sin(a) * r;
    if (!navOkAt(lv, x, z)) continue;
    if (losTo(eye, x, y + 1.55, z) || losTo(eye, x, y + 0.9, z)) continue;
    const toMe = Math.hypot(me.pos.x - x, me.pos.z - z), cur = Math.hypot(me.pos.x - op.pos.x, me.pos.z - op.pos.z);
    const s = r + (toMe < cur - 3 ? 8 : 0) + (toMe < 5 ? 20 : 0);
    if (s < bestS) { bestS = s; best = [x, y, z]; }
  }
  return best;
}

function respawnBot() {
  const lv = botLv();
  // 开局在自己那头；之后在两头共 8 个出生点里挑：玩家看不见的里面离玩家最远的
  const list = G.score.me + G.score.op > 0 ? SPAWNS.A.concat(SPAWNS.B) : SPAWNS[op.team];
  const eye = me.alive ? new V3(me.pos.x, me.pos.y + 1.6, me.pos.z) : null;
  let best = list[0], bestD = -Infinity;
  for (const s of list) {
    const seen = eye && (losTo(eye, s[0], s[1] + 1.6, s[2]) || losTo(eye, s[0], s[1] + 1.0, s[2]));
    const d = Math.hypot(s[0] - me.pos.x, s[2] - me.pos.z) - (seen ? 1000 : 0) + Math.random() * 6;
    if (d > bestD) { bestD = d; best = s; }
  }
  if (!lv) { // 训练靶：天际线上在对方这头的出生点里随机一个；旧货船图用固定的几个点
    const opts = LAYOUT_MAP ? SPAWNS[op.team] : [[-10, 0, 20], [0, 0, 22], [10, 0, 18], [-3, 0, 8], [11, 0, 33.5], [-11, 0, 26]];
    best = opts[(Math.random() * opts.length) | 0];
  }
  op.pos.set(best[0] + (lv ? rand(-0.4, 0.4) : 0), best[1] + 0.01, best[2]); op.target.copy(op.pos);
  op.vy = 0; op.onGround = true; bot.lastGood.copy(op.pos);
  op.alive = true; op.hp = 100; op.crouch = false; op.scoped = false; op.spawnAt = performance.now() / 1000; // spawnAt：对局记录器算“出生后几秒”
  op.yaw = op.tYaw = spawnYaw(op.pos.x, best[1], op.pos.z); op.tPitch = 0; // 同玩家：朝最空的方向
  op.protectUntil = performance.now() / 1000 + (lv ? PROTECT_TIME : 0.5);
  bot.base.copy(op.pos);
  op.weapon = lv ? lv.weapons[(Math.random() * lv.weapons.length) | 0] : 0;
  Object.assign(bot, { nades: { frag: 1, flash: 1 }, nadeCd: 0, mode: 'hunt', path: [], pathAt: -99, seeing: false, lastSeenAt: -99, senseAt: -99, alertAt: -99, nextShot: 0, burstLeft: 0, burstN: 0,
    mag: WEAPONS[op.weapon].mag, reloadUntil: 0, scopeAt: 0, strafeT: 0, crouchT: 0, blindUntil: 0, stuckT: 0, lastHurtAt: -99, hurtCheck: false });
}
// 机器人挨打（onHitOpponent 里调用）：知道你在哪；残血时按难度决定要不要找掩体
// D4 Bot 扔雷：你刚躲进掩体（0.8–6 秒前还看得见、现在看不见）、离它 7–26 米时，往你最后出现的地方扔手雷 / 闪光弹逼你出来。
// 出手角度试 6 个（4–60°），每个按平地抛物线算初速度、再用真实手雷物理（nadeStep，含反弹）模拟到引信结束，挑落点最近的；差 > 4 米就不扔。
const BOT_NADE = { easy: 0.04, normal: 0.08, hard: 0.15 }; // 每 0.5 秒判断一次扔的概率（躲着的 5 秒里约 34% / 57% / 80% 会挨一颗）
function botTryNade(now, lv, force) {
  if (!op.alive || !op.onGround || !me.alive || bot.seeing || now < (bot.nadeCd || 0)) return false;
  const ns = bot.nades || (bot.nades = { frag: 1, flash: 1 });
  if (ns.frag <= 0 && ns.flash <= 0) return false;
  const since = now - bot.lastSeenAt;
  if (since < 0.8 || since > 6) return false;
  if (!force) { if (now - (bot.nadeEvalAt || 0) < 0.5) return false; bot.nadeEvalAt = now; if (Math.random() >= (BOT_NADE[settings.bot] || 0)) return false; }
  const e = botEye(new V3()), T = bot.lastSeen.clone();
  const err = lv.sense * 0.12; T.x += rand(-err, err); T.z += rand(-err, err);
  const dx = T.x - e.x, dz = T.z - e.z, d = Math.hypot(dx, dz);
  if (d < 7 || d > 26) { bot.nadeWhy = 'dist ' + d.toFixed(1); return false; }
  const kind = ns.frag > 0 && (ns.flash <= 0 || Math.random() < 0.65) ? 'frag' : 'flash';
  const fuse = kind === 'frag' ? 2.6 : 1.6, ux = dx / d, uz = dz / d;
  const p0 = e.clone().add(new V3(ux * 0.4, -0.1, uz * 0.4));
  if (raycastWorld(e, new V3(ux, 0, uz)).dist < 0.6) { bot.nadeWhy = 'wall'; return false; } // 脸贴着墙：不扔
  let best = null;
  for (const deg of [4, 12, 20, 32, 45, 60]) { // 室内层高只有 3–4 米：低平的扔法（贴地滚过去）也要试
    const th = deg * Math.PI / 180, h = T.y + 0.1 - p0.y, c = Math.cos(th), den = 2 * c * c * (d * Math.tan(th) - h);
    if (den <= 0) continue;
    const sp = Math.sqrt(9.8 * d * d / den);
    if (!(sp < 20)) continue;
    const n = { kind, pos: p0.clone(), vel: new V3(ux * sp * c, sp * Math.sin(th), uz * sp * c), clinkAt: Infinity };
    for (let t = 0; t < fuse; t += NADE_STEP) { nadeStep(n, NADE_STEP); if (n.pos.y < NADE_KILL_Y) break; }
    const miss = Math.hypot(n.pos.x - bot.lastSeen.x, n.pos.z - bot.lastSeen.z) + Math.abs(n.pos.y - bot.lastSeen.y) * 2;
    if (n.pos.y >= NADE_KILL_Y && (!best || miss < best.miss)) best = { miss, v: new V3(ux * sp * c, sp * Math.sin(th), uz * sp * c), end: n.pos.clone() };
  }
  bot.nadeWhy = best ? 'miss ' + best.miss.toFixed(1) : 'noarc';
  if (!best || best.miss > 4) return false;
  ns[kind]--; bot.nadeCd = now + 5; bot.lastNade = { kind, end: best.end, miss: best.miss };
  spawnNade(kind, p0, best.v, 'op');
  op.act = { k: 'throw', t0: now, dur: 0.55, w: op.weapon, quick: true }; // 1.7.6 第三人称扔雷动作
  Sound.play('vo_nade', { vol: 0.7, pos: e, ref: 6, rate: rand(0.9, 0.96) }); // 对手喊“Fire in the hole”——听得到就有反应时间
  Sound.rr('pin', { vol: 0.5, pos: e, ref: 3 }, 'pin');
  op.tYaw = op.yaw = Math.atan2(-ux, -uz);
  return true;
}
function botHurt() {
  const lv = botLv(); if (!lv) return;
  const now = performance.now() / 1000;
  bot.alertAt = now; bot.lastHurtAt = now;
  bot.lastSeen.copy(me.pos); bot.sense.copy(me.pos); bot.senseAt = now;
  if (op.hp > 0 && op.hp < lv.low && bot.mode !== 'cover' && Math.random() < lv.cover) botStartCover(now);
}
function botStartCover(now) {
  if (!op.onGround) return; // 正往下掉：先不躲（落地后挨打 / 换弹会再判断）
  const c = botFindCover();
  if (!c) return;
  bot.mode = 'cover'; bot.coverAt = now; op.scoped = false;
  op.crouch = false; bot.crouchT = 0;
  botGoTo(c[0], c[1], c[2], now, true);
}
function botReload(now) {
  const w = WEAPONS[op.weapon];
  bot.reloadUntil = now + (w.reloadFull || w.reload) * 1.05; op.scoped = false;
  op.act = { k: w.reloadFull ? 'reloadFull' : 'reload', t0: now, dur: (w.reloadFull || w.reload) * 1.05, w: op.weapon }; // 1.7.6 第三人称换弹动作
  sfx('r_magout', { pos: op.pos.clone().add(new V3(0, 1.2, 0)), vol: 0.5, ref: 3 });
  const lv = botLv();
  if (bot.seeing && bot.mode !== 'cover' && Math.random() < lv.cover) botStartCover(now);
}

// ---- 开枪：从机器人眼睛往瞄准点打一条射线，带误差；打到你走 takeDamage（和联机挨打同一条路）----
function meHitboxes() {
  const h = curHeight(), p = me.pos, headY = p.y + h - 0.14;
  return {
    head: new THREE.Sphere(new V3(p.x, headY, p.z), 0.17),
    body: new THREE.Box3(new V3(p.x - 0.27, p.y + h * 0.5, p.z - 0.27), new V3(p.x + 0.27, headY - 0.14, p.z + 0.27)),
    legs: new THREE.Box3(new V3(p.x - 0.22, p.y, p.z - 0.22), new V3(p.x + 0.22, p.y + h * 0.5, p.z + 0.22)),
  };
}
function raycastMe(origin, dir) {
  ray.set(origin, dir);
  const hb = meHitboxes(); let best = null;
  const test = (pt, part) => { if (pt) { const d = pt.distanceTo(origin); if (!best || d < best.dist) best = { dist: d, part }; } };
  test(ray.intersectSphere(hb.head, new V3()), 'head');
  test(ray.intersectBox(hb.body, new V3()), 'body');
  test(ray.intersectBox(hb.legs, new V3()), 'legs');
  return best;
}
// 狙击镜反光（1.5.10）：对手拿狙击枪开着镜、镜头大致对着你（±30°）时，镜片位置闪一点亮光——给被瞄的人一个反应机会。
// 越正对越亮；按距离放大（远处也看得见一个亮点），被墙挡住时深度测试自然遮掉；击杀回放里不显示
const glintTex = canvasTex(128, 128, (g) => {
  let gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,250,230,.85)'); gr.addColorStop(0.35, 'rgba(255,230,180,.2)'); gr.addColorStop(1, 'rgba(255,220,160,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  for (const [w, h] of [[128, 3], [3, 70]]) { // 横长竖短的两道星芒
    const lg = g.createLinearGradient(64 - w / 2, 64 - h / 2, 64 + w / 2, 64 + h / 2);
    lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.5, 'rgba(255,255,255,.9)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg; g.fillRect(64 - w / 2, 64 - h / 2, w, h);
  }
});
let glintSpr = null;
function updateGlint() {
  const w = WEAPONS[op.weapon];
  const on = G.running && op.alive && op.scoped && w && w.scope && !KC.on && me.alive;
  let k = 0;
  if (on) {
    const ey = op.pos.y + (op.crouch ? 1.15 : 1.6), fx = -Math.sin(op.yaw) * Math.cos(op.pitch), fy = Math.sin(op.pitch), fz = -Math.cos(op.yaw) * Math.cos(op.pitch);
    const cam = camera.position, dx = cam.x - op.pos.x, dy = cam.y - ey, dz = cam.z - op.pos.z, dist = Math.hypot(dx, dy, dz) || 1;
    const a = (fx * dx + fy * dy + fz * dz) / dist;
    k = Math.pow(clamp((a - 0.866) / 0.134, 0, 1), 1.5);
    if (k > 0.02) {
      if (!glintSpr) { glintSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, color: new THREE.Color(5, 4.5, 3.6), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); glintSpr.renderOrder = 5; scene.add(noRefl(glintSpr)); }
      glintSpr.position.set(op.pos.x + fx * 0.32, ey - 0.02 + fy * 0.32, op.pos.z + fz * 0.32); // 镜片在眼睛前 30 厘米左右
      const sc = clamp(dist * 0.03, 0.45, 3.5) * (0.55 + 0.45 * k) * (0.9 + 0.1 * Math.sin(performance.now() / 70));
      glintSpr.scale.set(sc, sc, 1);
      glintSpr.material.opacity = Math.min(1, 0.25 + 0.85 * k);
    }
  }
  if (glintSpr) glintSpr.visible = k > 0.02;
}
// 对手开枪的画面和声音（联机收到 'f' 和机器人开枪共用）
function opShotFx(o, e, wi, hitMe) {
  const dn=e.clone().sub(o),dl=dn.length();
  dn.divideScalar(dl||1);
  const wet=townV2 && !hitMe ? shotWater(o,dn,dl,wi) : null;
  if(wet)e=wet;
  spawnTracer(o, e);
  if (me.alive && !G.matchOver && !KC.on) KC.shots.push({ t: elapsed, o, e });
  gunSound(wi, true, o);
  if (!hitMe) { bulletWhiz(o, e, wi); if (!wet && (!townV2 || dl<399)) impactOrWater(o,dn,dl); }
  op.flashUntil = performance.now() / 1000 + 0.05; opMuzzleLight(o, wi);
  op.kickAt = performance.now() / 1000; // 第三人称枪身后坐（poseRealSoldier）
  if (op.model && !op.model.tpGuns) op.model.flash.visible = true;
}
function botFire(now, lv) {
  const w = WEAPONS[op.weapon];
  const eye = botEye(new V3());
  const h = curHeight();
  const head = Math.random() < lv.head;
  const aim = new V3(me.pos.x, me.pos.y + (head ? h - 0.14 : h * 0.66), me.pos.z);
  const dist = aim.distanceTo(eye);
  // 误差：刚发现你时手还没稳（前 1.5 秒逐渐变准），自己在走、你在跑、连发越多越不准；蹲着更稳
  let e = lv.err * (1 + 1.2 * clamp(1 - (now - bot.spotAt) / 1.5, 0, 1));
  if (op.moving > 0.5) e *= w.scope ? 3 : 1.5;
  const mySpeed = Math.hypot(me.vel.x, me.vel.z);
  if (mySpeed > 3) e *= 1 + 0.12 * (mySpeed - 3);
  if (!me.onGround) e *= 1.3;
  if (w.auto) e *= 1 + 0.07 * bot.burstN;
  if (op.crouch) e *= 0.8;
  if (w.scope) e *= 0.6;
  const fwd = aim.clone().sub(eye).normalize();
  const right = new V3(0, 1, 0).cross(fwd).normalize(), up = fwd.clone().cross(right);
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
  const base = fwd.clone().addScaledVector(right, gauss() * e).addScaledVector(up, gauss() * e).normalize();
  const n = 1, rank = { legs: 1, body: 2, head: 3 }, sp = 0;
  let total = 0, bestPart = null, end = null, hitMe = false;
  const muzzle = eye.clone().addScaledVector(fwd, 0.7).addScaledVector(right, 0.12).add(new V3(0, -0.12, 0));
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * sp;
    const dir = base.clone().addScaledVector(right, Math.cos(ang) * r).addScaledVector(up, Math.sin(ang) * r).normalize();
    const wHit = raycastWorld(eye, dir), mHit = me.alive ? raycastMe(eye, dir) : null;
    let d = wHit.dist;
    if (mHit && mHit.dist < wHit.dist) { d = mHit.dist; total += dmgAt(w, mHit.part, mHit.dist); if (!bestPart || rank[mHit.part] > rank[bestPart]) bestPart = mHit.part; }
    if (i === 0) { end = eye.clone().addScaledVector(dir, Math.min(d, 400)); hitMe = !!(mHit && mHit.dist < wHit.dist); }
    else if (i < 3 && !(mHit && mHit.dist < wHit.dist) && wHit.box) impactOrWater(eye, dir, wHit.dist);
  }
  opShotFx(muzzle, end, op.weapon, hitMe);
  op.protectUntil = 0;
  bot.mag--; bot.burstN++;
  if (bestPart) takeDamage({ d: Math.round(total), p: bestPart, w: op.weapon, from: [eye.x, eye.y, eye.z] });
  void dist;
}

function updateBot(dt) {
  const lv = botLv();
  if (!lv) { updateTargetBot(dt); return; }
  if (!op.alive) { op.moving = 0; return; }
  const now = performance.now() / 1000;
  if (frozen() || G.matchOver) { op.moving = 0; op.target.copy(op.pos); return; }
  ensureNav();
  const w = WEAPONS[op.weapon];
  const before = op.pos.clone();

  // 看见了吗
  const see = botCanSee(now);
  if (see) {
    if (!bot.seeing) { bot.spotAt = now; bot.burstLeft = 0; bot.nextShot = Math.max(bot.nextShot, now + lv.react * rand(0.8, 1.25) * (now - bot.alertAt < 1.5 ? 0.6 : 1) * (bot.glintK > 0.05 ? 0.75 : 1) + (w.scope ? 0.35 : 0)); }
    bot.lastSeen.copy(me.pos); bot.lastSeenAt = now;
  }
  bot.seeing = see;
  // 你在附近跑：听得见
  if (me.alive && Math.hypot(me.vel.x, me.vel.z) > 3.6 && !me.crouch && me.onGround && now - bot.senseAt > 0.7) botHeard(me.pos, false);
  // 一直大概知道你在哪个方向（练习要有压力）：每几秒更新一次“感觉”
  if (now - bot.senseAt > rand(3.5, 6)) { senseNear(me.pos, lv.sense, bot.sense); bot.senseAt = now; }

  // 换弹
  if (bot.reloadUntil && now >= bot.reloadUntil) { bot.reloadUntil = 0; bot.mag = w.mag; }
  const reloading = bot.reloadUntil > 0;
  if (!reloading && bot.mag <= 0) botReload(now);

  let speed = w.speed * lv.speed * (op.crouch ? 0.45 : 1), moved = 0, lookX = null, lookZ = null;
  if (now < (op.tagUntil || 0)) speed *= 1 - op.tagK * Math.pow((op.tagUntil - now) / TAG_TIME, 0.7);
  if (now < (bot.pushUntil || 0) && !see) speed *= 1.15; // 听到你换弹：快步压上来
  if (WADE) speed *= wadeK(wadeDepth(op.pos.x, op.pos.z, op.pos.y)); // 1.8.0：人机蹚水一样慢
  const dMe = Math.hypot(me.pos.x - op.pos.x, me.pos.z - op.pos.z);

  if (bot.mode === 'cover') {
    // 躲进掩体：跑到位后蹲着等换完弹 / 回点血，再出去找你
    const arrived = botFollow(dt, speed * 1.1);
    moved = before.distanceTo(op.pos);
    if (arrived) { op.crouch = Math.random() < 0.02 ? !op.crouch : op.crouch || lv.crouch > 0.1; }
    const ready = !bot.reloadUntil && (op.hp >= 75 || !G.regen || now - bot.coverAt > 6);
    if ((arrived && ready && now - bot.coverAt > 1.2) || now - bot.coverAt > 9) { bot.mode = 'hunt'; op.crouch = false; bot.pathAt = -99; }
    if (see && dMe < 6) bot.mode = 'fight'; // 被追脸了：打
    lookX = bot.lastSeen.x; lookZ = bot.lastSeen.z;
  } else if (see) {
    bot.mode = 'fight';
    lookX = me.pos.x; lookZ = me.pos.z;
    // 走位：狙击站定开镜，其他左右横移（ADAD）+ 偶尔蹲
    if (w.scope) { op.crouch = bot.crouchT > now; }
    else {
      if (now > bot.strafeT) {
        bot.strafeT = now + rand(0.35, 1.1); bot.strafeDir = Math.random() < 0.5 ? -1 : 1;
        bot.strafing = Math.random() < lv.strafe;
        if (Math.random() < lv.crouch) bot.crouchT = now + rand(0.6, 1.6);
      }
      op.crouch = now < bot.crouchT;
      if (bot.strafing) {
        const px = -(me.pos.z - op.pos.z) / dMe, pz = (me.pos.x - op.pos.x) / dMe;
        const sl = navLv(op.pos), okDir = (k) => navOkAt(sl, op.pos.x + px * k * 0.6, op.pos.z + pz * k * 0.6); // 横移别走出楼板 / 掉下楼梯
        if (!okDir(bot.strafeDir)) bot.strafeDir *= -1;
        if (okDir(bot.strafeDir)) botStep(px * bot.strafeDir, pz * bot.strafeDir, speed * 0.85 * dt);
      }
    }
    moved = before.distanceTo(op.pos);
    // 开枪
    const aimOk = Math.abs(angDiff(op.yaw, Math.atan2(-(me.pos.x - op.pos.x), -(me.pos.z - op.pos.z)))) < 0.25;
    if (w.scope) { if (!op.scoped && !reloading && now >= bot.nextShot - 0.5) { op.scoped = true; bot.scopeAt = now; } }
    if (!reloading && bot.mag > 0 && now >= bot.nextShot && aimOk && me.alive && (!w.scope || (op.scoped && now - bot.scopeAt > 0.45))) {
      botFire(now, lv);
      if (w.scope) { op.scoped = false; bot.nextShot = now + 60 / w.rpm + rand(0.1, 0.4); }
      else if (w.auto) {
        if (bot.burstLeft <= 0) bot.burstLeft = Math.round(rand(lv.burst[0], lv.burst[1]));
        bot.burstLeft--;
        bot.nextShot = now + 60 / w.rpm * rand(1, 1.12);
        if (bot.burstLeft <= 0) { bot.nextShot = now + rand(lv.pause[0], lv.pause[1]) * (dMe > 25 ? 1.4 : 1); bot.burstN = 0; }
      } else bot.nextShot = now + 60 / w.rpm * rand(1.15, 1.7);
    }
  } else {
    // 找你：刚丢了视野就去最后看见的地方，不然按感觉的方向走
    op.scoped = false;
    if (bot.mode === 'fight') { bot.mode = 'hunt'; bot.pathAt = -99; op.crouch = false; }
    const recent = now - bot.lastSeenAt < 5, pushing = now < (bot.pushUntil || 0);
    const g = recent && !pushing ? bot.lastSeen : bot.sense, gx = g.x, gz = g.z;
    botGoTo(gx, g.y, gz, now);
    const arrived = botFollow(dt, speed);
    moved = before.distanceTo(op.pos);
    if (arrived || (!bot.path.length && now - bot.pathAt > 0.5)) { bot.senseAt = -99; if (recent) bot.lastSeenAt = -99; }
    if (bot.path.length) { lookX = bot.path[0].x; lookZ = bot.path[0].z; }
    if (recent && Math.hypot(gx - op.pos.x, gz - op.pos.z) < 14) { lookX = gx; lookZ = gz; } // 快到了：枪口先对着你可能出来的地方
    if (bot.mode !== 'cover') botTryNade(now, lv);
  }
  botGravity(dt);
  if (WADE) { const wd = wadeDepth(op.pos.x, op.pos.z, op.pos.y); if (wd > 0.05 && (bot.wadePrev || 0) <= 0.05 && now - (bot.splashAt || -9) > 0.4) { bot.splashAt = now; waterFx(new V3(op.pos.x, WATER_Y, op.pos.z), clamp(0.15 + moved / Math.max(dt, 1e-4) * 0.03, 0.15, 0.6)); } bot.wadePrev = wd; }
  if (op.onGround && navOkAt(navLv(op.pos), op.pos.x, op.pos.z)) bot.lastGood.copy(op.pos); // 最后一个“站在网格上”的位置：找不到路时退回这里
  // 卡住了：重新找路（正在往下掉不算）
  if (bot.path.length && op.onGround && moved < speed * dt * 0.15) { bot.stuckT += dt; if (bot.stuckT > 0.6) { bot.stuckT = 0; bot.pathAt = -99; botStep(rand(-1, 1), rand(-1, 1), 0.3); } } else bot.stuckT = 0;

  // 朝向和枪口高低（转身有速度上限，难度越高转得越快）
  if (lookX != null && Math.hypot(lookX - op.pos.x, lookZ - op.pos.z) > 0.3) op.tYaw = op.yaw + angDiff(op.yaw, Math.atan2(-(lookX - op.pos.x), -(lookZ - op.pos.z)));
  const turn = (settings.bot === 'hard' ? 9 : settings.bot === 'normal' ? 6.5 : 4.5) * dt;
  op.yaw += clamp(angDiff(op.yaw, op.tYaw), -turn, turn); op.tYaw = op.yaw;
  if (bot.seeing) { const e = botEye(new V3()); op.tPitch = Math.atan2(me.pos.y + curHeight() * 0.7 - e.y, Math.max(0.5, dMe)); } else op.tPitch *= 0.9;
  op.target.copy(op.pos);
  op.moving = moved / Math.max(dt, 1e-4);
}
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
// 老的移动靶：左右横移 + 偶尔蹲，不还手
function updateTargetBot(dt) {
  if (!op.alive) return;
  bot.t += dt;
  bot.dirT -= dt;
  if (bot.dirT <= 0) { bot.dir = Math.random() < 0.5 ? -1 : 1; bot.dirT = rand(0.6, 1.8); op.crouch = Math.random() < 0.2; }
  const nx = op.pos.x + bot.dir * 3.2 * dt;
  const test = new V3(nx, 0, op.pos.z);
  const b = new THREE.Box3(new V3(nx - RADIUS, op.pos.y + 0.05, op.pos.z - RADIUS), new V3(nx + RADIUS, op.pos.y + 1.7, op.pos.z + RADIUS));
  let blocked = Math.abs(nx - bot.base.x) > 4;
  for (const s of solids) if (b.intersectsBox(s)) { blocked = true; break; }
  if (blocked) { bot.dir *= -1; bot.dirT = rand(0.6, 1.8); } else op.pos.x = test.x;
  botGravity(dt);
  op.target.copy(op.pos);
  op.moving = 3.2;
  op.tYaw = Math.atan2(-(me.pos.x - op.pos.x), -(me.pos.z - op.pos.z));
}

// =====================================================================
// 网络消息
// =====================================================================
// 联机版本号：武器表、网络消息有改动就加 1。两边不一样时提醒（旧版不发版本号，当成 0）
const GAME_VER = '1.7.10', NET_PROTO = 5; // 水乡双端结算、局号和生命编号
function checkOpVersion(m) {
  const pv = +m.pv || 0; G.opVer = m.gv || '旧版';
  if (pv !== NET_PROTO || m.gv !== GAME_VER) { // 协议版本不同一律断开，不存在“连着但不一致”的状态
    const msg = `对方版本不同（你 ${GAME_VER} / 协议 ${NET_PROTO}，对方 ${G.opVer} / 协议 ${pv}），无法同局，请双方更新到同一版本`;
    leaveGame();
    $('errMain').textContent = msg;
    return;
  }
  updatePauseInfo();
}
net.onOpen = (resumed) => {
  if (resumed) { // 掉线后 20 秒内重连上：分数和对局都接着来
    op.present = !duel.entry; ensureOpModel(); op.model.root.visible = op.present;
    net.send({ t: 'name', n: settings.name, gv: GAME_VER, pv: NET_PROTO, ch: settings.char });
    if (net.isHost || (net.peerInfo && !net.peerInfo.isHost && G.myTeam === 'A')) { net.send({ t: 'wx', w: wx.idx }); net.send({ t: 'cfg', goal: G.goal, rg: G.regen }); }
    // 再战刚换局时重发上一局的同意。已换局的对端会按局号忽略。
    if (duel.awaitingPeer) net.send({ t: 'again', round: duel.round - 1 });
    duel.resumeInvite = G.matchOver && G.wantAgain && duel.confirmed;
    net.send({ t: 'resumeScore', round: duel.round, conceded: G.score.op });
    if (duel.closing) sendFinal();
    if (G.wantAgain) net.send({ t: 'again', round: duel.round });
    if (G.matchOver) updateRematchUI();
    else if (duel.entry) syncEntry();
    else if (duel.awaitingPeer) centerMsg('等待对手进入', '双方就绪后开始倒计时', 0);
    else centerMsg('重新连上了', '比分保留，继续！', 1800);
    updatePauseInfo();
    return;
  }
  resetDuel();
  duel.entry = {};
  clearRoundEffects();
  // 两边都不是房主（例如都连到云服务器中转）时，用随机数决定阵营
  if (!net.isHost && net.peerInfo && !net.peerInfo.isHost) {
    G.myTeam = net.rid < net.peerInfo.rid ? 'A' : 'B';
    op.team = G.myTeam === 'A' ? 'B' : 'A';
  }
  op.present = false;
  op.alive = true;
  ensureOpModel();
  op.model.root.visible = false;
  G.opVer = null;
  net.send({ t: 'name', n: settings.name, gv: GAME_VER, pv: NET_PROTO, ch: settings.char });
  // 天气由房主决定，发给对手，两边看到的一样
  // 获胜杀数也由房主决定
  if (net.isHost || (net.peerInfo && !net.peerInfo.isHost && G.myTeam === 'A')) { net.send({ t: 'wx', w: wx.idx }); G.goal = settings.goal; G.remoteGoal = null; $('goal').textContent = G.goal; G.regen = settings.regen; G.remoteRegen = null; net.send({ t: 'cfg', goal: G.goal, rg: G.regen }); }
  G.score.me = G.score.op = 0; G.matchOver = false; G.mpMe = G.mpOp = false; G.wantAgain = G.opAgain = false;
  resetStats(); $('results').classList.add('hidden');
  // 已先入场的房主结束热身。仍在大厅的玩家由 setupMatch 负责首次出生。
  if (G.running) { respawnMe(); syncEntry(); }
  updatePauseInfo();
};
net.onClose = () => {
  duel.entry = null;
  op.present = false;
  if (duel.closing && !G.matchOver) {
    G.matchOver = true;
    showResults(false, true);
    $('rTitle').textContent = '对手离线 · 结果未确认';
    $('rTitle').className = 'rt unconfirmed';
  }
  if (G.matchOver) { G.wantAgain = G.opAgain = false; updateRematchUI(); }
  if (op.model) op.model.root.visible = false;
  if (!G.matchOver) centerMsg(net.isHost ? '对手已离开' : '连接已断开', net.isHost ? '房间还开着，等待对手重新加入…' : '可以按 Esc 退出到主菜单', 4000);
  updatePauseInfo();
};
net.onReconnecting = () => {
  if (!G.matchOver && (duel.entry || G.freezeUntil > performance.now() / 1000)) {
    if (duel.round === 1) duel.entry = {};
    else duel.awaitingPeer = true;
    G.freezeUntil = 0;
    hideCountdown();
  }
  if (G.matchOver) updateRematchUI();
  else centerMsg(net.isHost ? '对手掉线了' : '网络断开了', '正在自动重连，最多等 20 秒…', 4000);
  updatePauseInfo();
};
net.onStatus = (s) => setStatus(s);
function showOpDraw(w) {
  op.weapon = w;
  op.act = { k: 'draw', t0: performance.now() / 1000, dur: drawDelay(w), w };
}
net.onMessage = (m) => {
  // 旧协议 5 客户端进了下一局后只补发比分。仅同一对手重连的首次比分可补齐已发出的邀请。
  if (m.t === 'resumeScore' && duel.resumeInvite) {
    duel.resumeInvite = false;
    if (G.matchOver && G.wantAgain && m.round === duel.round + 1 && m.conceded === 0) rematch();
  }
  if (m.round != null && m.round !== duel.round) return;
  // 旧协议 5 的房主若先于访客进入地图，可能只发状态。s 仅在加载完成后发送。
  if (duel.entry && (m.t === 'cd' || (m.t === 's' && m.round === 1 && m.life > 0))) syncEntry(m);
  if (duel.awaitingPeer && m.round === duel.round && (m.t === 'spawn' || m.t === 's') && m.life > 0) {
    duel.awaitingPeer = false;
    centerMsg('', '', 0);
    startCountdown();
  }
  if (tide && (m.t === 'f' || m.t === 'nade')) tide.restart();
  switch (m.t) {
    case 'resumeScore':
    case 'final':
      if (!G.running || G.matchOver || !Number.isInteger(m.conceded) || m.conceded < 0 || m.conceded > G.goal) break;
      if (m.t === 'final') {
        if (Math.max(m.conceded, G.score.op) < G.goal) break;
        duel.confirmed = true;
      }
      G.score.me = Math.max(G.score.me, m.conceded);
      checkMatch();
      break;
    case 's':
      tide?.peer(m.tide === 1);
      duel.target = Math.max(duel.target, m.life || 0);
      op.target.set(m.x, m.y, m.z); op.tYaw = m.yw; op.tPitch = m.pt;
      if (!op.alive && m.a) { op.alive = true; op.pos.copy(op.target); op.snaps.length = 0; }
      if (m.ts != null) pushSnap(m);
      else { op.crouch = !!m.c; op.moving = m.m; op.poseCrouch = null; }
      // 兼容只发状态、不发 draw 的旧协议 5。武器未变时保留已经收到的动作。
      if (op.weapon !== (WEAPONS[m.w] ? m.w : 0)) showOpDraw(WEAPONS[m.w] ? m.w : 0);
      duel.shieldUntil = m.shield ? performance.now() + Math.min(PROTECT_TIME * 1000, m.shield) : 0;
      op.scoped = !!m.sc;
      op.alive = !!m.a;
      break;
    case 'wx':
      if (townV2) {
        if (!net.isHost) applyWeather(townIndex(WEATHERS,WEATHERS[m.w]?.id));
      } else applyWeather(LAYOUT_MAP ? pickWeather() : m.w);
      updatePauseInfo(); break;
    case 'name': G.opName = String(m.n || '对手').slice(0, 12); updateNames(); checkOpVersion(m);
      op.char = CHARS.some((c) => c.id === m.ch) ? m.ch : 'inf';
      if (op.model) { const vis = op.model.root.visible; ensureOpModel(); op.model.root.visible = vis; }
      break;
    case 'cfg': { const g = +m.goal; if ([10, 15, 20].includes(g)) { G.goal = G.remoteGoal = g; $('goal').textContent = g; } if (m.rg != null) G.regen = G.remoteRegen = !!m.rg; break; }
    case 'again':
      if (!G.matchOver || G.opAgain || m.round !== duel.round) break;
      G.opAgain = true;
      if (G.wantAgain) rematch();
      else { updateRematchUI(); Sound.play('beep', { vol: 0.4 }); }
      break;
    case 'f': {
      if (op.act?.w === m.w) op.act = null; // 抖动可压缩收包间隔，开火帧必须已持枪
      opShotFx(new V3(...m.o), new V3(...m.e), WEAPONS[m.w] ? m.w : 0, false); // 对手版本更新、发来不认识的武器时按步枪处理，别卡死
      break;
    }
    case 'hitAck': {
      const shot = duel.pending.get(m.id);
      if (shot && m.blocked === 'spawn' && m.damage === 0) {
        duel.pending.delete(m.id);
        if (shot.life === duel.life && shot.target === duel.target && me.alive && op.alive && !G.matchOver)
          duel.blockUntil = performance.now() + 480;
        break;
      }
      if (!shot || G.matchOver || !Number.isFinite(m.damage) || !(m.damage > 0 && m.damage <= shot.dmg)) break;
      duel.pending.delete(m.id);
      const currentLife = shot.life === duel.life;
      if (currentLife) { duel.blockUntil = 0; noteContact(); }
      confirmHit(m.damage, shot.part, shot.wi, shot.pen, currentLife);
      if (shot.backstab && currentLife && shot.target === duel.target && me.alive) centerMsg('背刺！', '', 700);
      if (currentLife && !me.alive && G.deathInfo?.dmg) {
        // 只用对端确认的余血。旧端未携带时隐藏，避免从开枪快照重复扣血。
        const hp = shot.target === duel.target && Number.isInteger(m.hp) && m.hp >= 0 && m.hp <= 100 ? m.hp : null;
        G.deathInfo = { ...G.deathInfo, hp, dmg: { ...LIFE } };
      }
      break;
    }
    case 'hit': receiveHit(m); break;
    case 'nade': {
      spawnNade(m.k, new V3(...m.p), new V3(...m.v), 'op', m.id);
      const t0 = performance.now() / 1000, a = op.act?.reload || op.act;
      const reload = a && a.w === op.weapon && a.k.startsWith('reload') && liveActTime(a, t0) < a.dur ? a : null;
      op.act = { k: 'throw', t0, dur: NADE_RECOVERY, w: op.weapon, quick: true, reload };
      break;
    }
    case 'act': {
      if (!Number.isInteger(m.w) || !WEAPONS[m.w] || (m.life != null && m.life !== duel.target)) break;
      if (m.k === 'draw') showOpDraw(m.w);
      else if (m.k === 'cut') {
        const a = op.act?.reload || op.act;
        if (a && a.w === m.w && a.k.startsWith('reload') && a.cut == null)
          a.cut = clamp(performance.now() / 1000 - a.t0, 0, a.dur);
      } else if (m.k === 'reload' || m.k === 'reloadFull') {
        op.weapon = m.w;
        const reload = { k: m.k, t0: performance.now() / 1000, dur: clamp(+m.d || 2, 0.3, 6), w: m.w };
        const a = op.act;
        if (a?.k === 'throw' && a.w === m.w && reload.t0 < a.t0 + a.dur) a.reload = reload;
        else op.act = reload;
      }
      break;
    }
    case 'die':
      if (G.matchOver || !Number.isSafeInteger(m.life) || m.life <= duel.dead) break;
      duel.dead = m.life;
      op.alive = false; op.deadT = 0;
      if (m.self) { addKill(G.opName, G.opName, m.w, false, false); break; } // 对手被自己的手雷炸死：不算分
      G.score.me++;
      onKill(m.p === 'head', false, m.w);
      addKill(settings.name, G.opName, m.w, m.p === 'head', true);
      checkMatch();
      break;
    case 'spawn':
      if (!(m.life > duel.target)) break;
      op.act = null;
      duel.target = m.life; op.alive = true; op.hp = 100; op.deadT = 0; op.spawnAt = performance.now() / 1000;
      op.snaps.length = 0; op.poseCrouch = null; op.crouch = false; op.moving = 0;
      break;
    case 'pi': net.send({ t: 'po', ts: m.ts }); break;
    case 'po': G.ping = Math.round(performance.now() - m.ts); break;
  }
};
let sendAcc = 0, pingAcc = 0;
function netTick(dt) {
  tide?.tick(G.mode === 'online' && net.connected && me.alive && op.present && op.alive &&
    !G.matchOver && !frozen(), me, tideInSight);
  if (G.mode !== 'online' || !net.connected) return;
  if (!me.alive || !op.alive || frozen()) duel.readyAt = 0;
  else if (!duel.readyAt) {
    duel.readyAt = performance.now();
    duel.contactMs = null;
    duel.maxFrameMs = 0;
  }
  sendAcc += dt; pingAcc += dt;
  if (sendAcc >= 1 / 30) {
    sendAcc = 0;
    net.send({ t: 's', tide: tide ? 1 : undefined, round: duel.round, life: duel.life, ts: Math.round(performance.now()), x: +me.pos.x.toFixed(3), y: +me.pos.y.toFixed(3), z: +me.pos.z.toFixed(3),
      shield: Math.max(0, Math.ceil(me.protectUntil * 1000 - performance.now())) || undefined,
      yw: +me.yaw.toFixed(3), pt: +me.pitch.toFixed(3), c: me.crouch ? 1 : 0, ct: Math.round(me.crouchT * 100), a: me.alive ? 1 : 0,
      m: +Math.hypot(me.vel.x, me.vel.z).toFixed(2), w: me.weapon, sc: me.ads ? 1 : 0 });
  }
  if (pingAcc >= 2) { pingAcc = 0; net.send({ t: 'pi', ts: performance.now() }); }
}

// =====================================================================
// HUD
// =====================================================================
let centerTimer = null;
function centerMsg(big, small, ms, packNotice = false) {
  $('center').classList.toggle('packNotice', packNotice);
  $('cBig').textContent = big; $('cSmall').textContent = small || '';
  clearTimeout(centerTimer);
  if (ms) centerTimer = setTimeout(() => { $('center').classList.remove('packNotice'); $('cBig').textContent = ''; $('cSmall').textContent = ''; }, ms);
}
function setStatus(s) { $('status').textContent = s; $('status').style.display = s ? '' : 'none'; }
const STREAK_NAMES = ['', '', '双杀', '三连杀', '四连杀', '五连杀', '势不可挡', '无人能挡', '超神'];
let killPopTimer = 0;
// 2026-12-12 对局记录器：每次击杀 / 被杀记一行（localStorage dd_matchlog；安装版另存 用户数据目录/matchlog.json），试玩完拿来看人都死在哪、从哪被打
let MLOG = (() => { try { const v = JSON.parse(localStorage.getItem('dd_matchlog') || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } })(), mlogSaveT = 0;
function recordKill(meDied, kp, vp, wi, head, kSince, vSince) {
  const W = WEAPONS[wi];
  MLOG = logKill(MLOG, { map: TEST_MAP || MAP.id, mode: G.mode, t: Date.now(), killer: meDied ? 'op' : 'me', victim: meDied ? 'me' : 'op', kp, vp,
    weapon: W ? W.name : (NADE_NAMES[wi] || ''), head, kSince, vSince });
  if (G.mode === 'online') Object.assign(MLOG.at(-1), {
    round: duel.round, pingMs: G.ping, contactMs: duel.contactMs ?? null, maxFrameMs: duel.maxFrameMs ?? null
  });
  try { localStorage.setItem('dd_matchlog', JSON.stringify(MLOG)); } catch (e) { /* 存满了就只留内存里的 */ }
  clearTimeout(mlogSaveT); // 安装版：停 1.5 秒没有新击杀再写文件，连杀时不反复写盘
  mlogSaveT = setTimeout(() => { const n = window.deckNative; if (n && n.saveMatchLog) n.saveMatchLog(JSON.stringify(MLOG)).catch(() => {}); }, 1500);
}
const posOf = (o) => (o && o.pos ? [o.pos.x, o.pos.y, o.pos.z] : null);
function onKill(head, pen = false, wi = me.weapon) {
  { const now = performance.now() / 1000; recordKill(false, posOf(me), posOf(op), wi, head, now - (me.spawnAt || now), op.spawnAt ? now - op.spawnAt : null); }
  me.streak = (me.streak || 0) + 1;
  if (wi != null) wstat(wi).kills++;
  STATS.kills++; STATS.best = Math.max(STATS.best, me.streak);
  showHitmarker('kill');
  Sound.play('kill', { vol: 0.75 });
  if (head) Sound.play('headshot', { vol: 0.9 }); // 爆头击杀音（用户 AI 生成的 sniper_headshot）
  if (me.streak >= 2) setTimeout(() => Sound.play('streak', { vol: 0.5, rate: 1 + Math.min(me.streak - 2, 5) * 0.06 }), 180);
  const k = $('killpop');
  k.className = head ? 'hs' : '';
  $('kpTxt').textContent = (pen ? '穿墙' : '') + (head ? '爆头击杀' : '击杀');
  $('kpSub').textContent = me.streak >= 2 ? STREAK_NAMES[Math.min(me.streak, STREAK_NAMES.length - 1)] + (me.streak > 8 ? ' ×' + me.streak : '') : '';
  void k.offsetWidth; // 重新触发动画
  k.classList.add('show');
  clearTimeout(killPopTimer);
  killPopTimer = setTimeout(() => k.classList.remove('show'), 1800);
  me.punchV += 0.35; // 镜头轻轻一震
}
function showHitmarker(kind, pen = false) {
  const h = $('hitmarker');
  h.className = (kind === 'kill' ? 'kill' : kind ? 'head' : '') + (pen ? ' pen' : '');
  // 同一帧出现：先放大一点再缩回原大（爆头 / 击杀更大），然后淡掉
  const s0 = kind === 'kill' ? 1.9 : kind ? 1.55 : 1.3, s1 = kind === 'kill' ? 1.45 : 1;
  h.style.transition = 'none'; h.style.opacity = 1; h.style.transform = `scale(${s0})`;
  void h.offsetWidth;
  h.style.transition = `transform .09s ease-out, opacity .25s ${kind === 'kill' ? '.18s' : '.06s'}`; h.style.transform = `scale(${s1})`; h.style.opacity = 0;
}
function flashDamage(from, dmg = 30) {
  const d = $('dmg');
  d.style.transition = 'none'; d.style.opacity = clamp(0.45 + dmg / 60, 0.5, 1);
  requestAnimationFrame(() => { d.style.transition = 'opacity .6s'; d.style.opacity = 0; });
  if (from) { // 每次中弹一个红弧，指向开枪的人；转头时红弧跟着转，1.6 秒淡掉
    const el = document.createElement('div');
    el.style.setProperty('--s', clamp(0.8 + dmg / 80, 0.9, 1.6));
    $('dmgdir').appendChild(el);
    dmgInds.push({ el, from: new V3(from[0], 0, from[2]), t: performance.now() / 1000, a: clamp(0.6 + dmg / 50, 0.7, 1) });
    if (dmgInds.length > 4) dmgInds.shift().el.remove();
  }
}
const dmgInds = [];
// 某个点相对我视线的角度：0 = 正前方，正数 = 顺时针（右边），±π = 正后方
function relAngle(x, z) {
  const dx = x - me.pos.x, dz = z - me.pos.z, sy = Math.sin(me.yaw), cy = Math.cos(me.yaw);
  return Math.atan2(dx * cy - dz * sy, -dx * sy - dz * cy);
}
let heartT = 0, dmgHudT = 0;
function updateDamageHud(now) {
  const dt = Math.min(0.1, now - (dmgHudT || now)); dmgHudT = now;
  for (let i = dmgInds.length - 1; i >= 0; i--) {
    const di = dmgInds[i], age = now - di.t;
    if (age > 1.6 || !G.running) { di.el.remove(); dmgInds.splice(i, 1); continue; }
    di.el.style.transform = `rotate(${relAngle(di.from.x, di.from.z)}rad) scale(var(--s))`;
    di.el.style.opacity = di.a * (age < 0.9 ? 1 : 1 - (age - 0.9) / 0.7);
  }
  // 低血量：心跳 + 画面边缘发暗发红、颜色变淡（越少越明显）
  const low = G.running && me.alive && me.hp < 35 ? 1 - me.hp / 35 : 0;
  const lh = $('lowhp');
  if (low > 0) {
    heartT -= dt;
    const period = 0.95 - low * 0.35;
    if (heartT <= 0) { heartT = period; Sound.rr('heart', { vol: 0.25 + low * 0.35 }, 'heart'); lh.style.transition = 'none'; lh.style.opacity = 0.55 + low * 0.45; requestAnimationFrame(() => { lh.style.transition = `opacity ${period}s ease-out`; lh.style.opacity = 0.3 + low * 0.3; }); }
  } else if (lh.style.opacity !== '0') { lh.style.transition = 'opacity .4s'; lh.style.opacity = 0; heartT = 0; }
  const sat = low > 0 ? 1 - low * 0.55 : 1;
  if (renderer.domElement._sat !== sat) { renderer.domElement._sat = sat; renderer.domElement.style.filter = sat < 1 ? `saturate(${sat.toFixed(2)})` : ''; }
}
// 对手开枪：子弹从我耳边擦过（1.6 米内）就“咻”一声，从擦过的那一侧传来
function bulletWhiz(o, e, w) {
  if (!me.alive) return;
  const ear = camera.getWorldPosition(new V3()), seg = e.clone().sub(o), L = seg.length();
  if (L < 1) return;
  const t = clamp(ear.clone().sub(o).dot(seg) / (L * L), 0, 1);
  if (t <= 0.02 || t >= 0.999) return; // 子弹没飞到我这儿（打在我前面的墙上）
  const cp = o.clone().addScaledVector(seg, t), d = cp.distanceTo(ear);
  if (d > 1.6 || o.distanceTo(ear) < 3) return;
  const pos = cp.clone().add(cp.clone().sub(ear).normalize().multiplyScalar(0.5));
  Sound.rr('whiz', { pos, ref: 1, vol: (1.6 - d) / 1.6 * (WEAPONS[w] && WEAPONS[w].scope ? 2.2 : 1.4), rate: WEAPONS[w] && WEAPONS[w].scope ? 0.85 : rand(0.95, 1.1) }, 'whiz');
}
function addKill(killer, victim, w, head, mine) {
  const div = document.createElement('div');
  const wn = WEAPONS[w] ? WEAPONS[w].name : (NADE_NAMES[w] || '');
  div.innerHTML = `<span style="color:${mine ? 'var(--blue)' : 'var(--red)'}">${esc(killer)}</span> [${wn}${head ? ' · <span class="hs">爆头</span>' : ''}] <span style="color:${mine ? 'var(--red)' : 'var(--blue)'}">${esc(victim)}</span>`;
  $('killfeed').prepend(div);
  setTimeout(() => div.remove(), 5000);
  if (mine) centerMsg(head ? '爆头！' : '击杀', '', 900);
}
// ---------- 背包 ----------
function applyPack() {
  const pk = curPack(), now = performance.now() / 1000;
  // 投掷预览属于旧装备。更换后须重新按键，松开旧按键不能消耗新背包的投掷物。
  me.nadeHold = null; nadePvHide();
  clearTimeout(me._reloadTimer);
  me.primary = pk.p; me.secondary = pk.s;
  me.ammo[pk.p] = { mag: WEAPONS[pk.p].mag, reserve: WEAPONS[pk.p].reserve };
  me.ammo[pk.s] = { mag: WEAPONS[pk.s].mag, reserve: WEAPONS[pk.s].reserve };
  me.nades = { frag: THROWS[pk.t].frag, flash: THROWS[pk.t].flash };
  me.weapon = me.primary; me.lastWeapon = me.secondary;
  me.ads = false; me.reloadUntil = 0; me.nadeCd = 0; me.nextShot = 0; me.spray = 0;
  me.fireQueued = false; me.fireBuf = 0;
  me.switchUntil = now + RAISE_T;
  clearTimeout(me._chargeTimer); clearTimeout(me._drawTimer);
  me.charged = new Set();
  if (FP.ready) fpStopOverlay();
  drawWeapon();
}
function canSwapNow() {
  return me.alive && !G.matchOver && !me.usedSinceSpawn &&
    (!!duel.entry || performance.now() / 1000 - (me.spawnAt || 0) < SWAP_WINDOW);
}
function choosePack(i) {
  if (i < 0 || i >= PACK_N) return;
  const same = i === settings.pack;
  settings.pack = i; saveSettings(); refreshPackEditors();
  Sound.rr('click', { vol: 0.4, rate: 0.8 }, 'click');
  if (!G.running) return;
  if (canSwapNow()) { if (!same || me.weapon !== me.primary || me.primary !== curPack().p || me.secondary !== curPack().s) applyPack(); centerMsg(`背包 ${i + 1}`, packDesc(i), 1300, true); }
  else if (me.alive) centerMsg(`已选背包 ${i + 1}`, '下次复活生效', 1500, true);
}
// 主菜单 / 暂停菜单里的背包编辑器（两处共用同一份设置）
function buildPackEditor(el) {
  if (!el) return;
  el.innerHTML = '';
  for (let i = 0; i < PACK_N; i++) {
    const row = document.createElement('div'); row.className = 'pk'; row.dataset.i = i;
    row.innerHTML = `<button title="设为当前背包">${i + 1}</button>
      <select class="pp">${PRIMARIES.map((w) => `<option value="${w}">${WEAPONS[w].name}</option>`).join('')}</select>
      <select class="ps">${SECONDARIES.map((w) => `<option value="${w}">${WEAPONS[w].name}</option>`).join('')}</select>
      <span class="fix">匕首</span>
      <select class="pt">${Object.entries(THROWS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</select>`;
    row.querySelector('button').onclick = () => choosePack(i);
    row.querySelector('.pp').onchange = (e) => { settings.packs[i].p = +e.target.value; packEdited(i); };
    row.querySelector('.ps').onchange = (e) => { settings.packs[i].s = +e.target.value; packEdited(i); };
    row.querySelector('.pt').onchange = (e) => { settings.packs[i].t = e.target.value; packEdited(i); };
    el.appendChild(row);
  }
}
function packEdited(i) {
  saveSettings(); refreshPackEditors();
  if (G.running && i === settings.pack && canSwapNow()) applyPack();
}
function refreshPackEditors() {
  for (const id of ['packEd3']) {
    const el = $(id); if (!el) continue;
    el.querySelectorAll('.pk').forEach((row) => {
      const i = +row.dataset.i;
      row.classList.toggle('on', i === settings.pack);
      row.querySelector('.pp').value = settings.packs[i].p;
      row.querySelector('.ps').value = settings.packs[i].s;
      row.querySelector('.pt').value = settings.packs[i].t;
    });
  }
  const box = $('deathbox'); if (box) box.dataset.k = '';
  lastPacksKey = '';
  refreshArmoryLines();
}
// =====================================================================
// 仓库（物品格子 + 背包栏，布局参考端游的个人仓库）：
// 上面按类别分页；左边物品卡片（3D 缩略图、名字、稀有度色条）；右边大展示台 + 属性 + 装备按钮；
// 下面是当前背包的 4 个槽位和 6 套背包切换，卡片可以直接拖进槽位
// 3D 展示台和缩略图都用主渲染器画（不另开 WebGL，贴图、环境光共用）
// =====================================================================
const W_DESC = {
  0: '黄金 AK。站稳后首发准，50 米内直接命中头部可一枪击杀。连射时先上跳，再左右摆动。',
  1: '身体一枪 110 伤害，爆头必死。两档倍镜，不开镜很飘。',
  3: '4.6 毫米，每分钟 900 发。近身可以边走边打，隔街用红点镜短点射。超过 20 米伤害降低。',
  4: '7 发大口径，爆头一枪死，后坐力大。',
  5: '左键轻划、右键重刺，从背后捅一刀直接死。',
  6: '13 发，射得快、后坐小、换弹快。',
  7: '5.56 毫米，配备 1 倍全息镜。射速快，连射稳定，单发伤害略低于黄金 AK。',
  8: '9 毫米，每分钟 950 发。适合巷口移动腰射，连射时注意左右摆动。超过 18 米伤害降低。',
  9: '.45 口径，每分钟 1100 发，近距离融化速度最快；弹匣只有 25 发，15 米外伤害掉得多。',

};
const RAR = { gold: ['传说', '#f2b134'], purple: ['史诗', '#b26cff'], blue: ['稀有', '#3f9bff'], green: ['精良', '#47c46b'], gray: ['普通', '#9aa4ad'] };
const CAT_NAME = { p: '主武器', s: '副武器', m: '近战', t: '投掷物', c: '角色' };
const W_RAR = { 0: 'gold', 1: 'purple', 7: 'blue', 8: 'green', 9: 'blue', 4: 'blue', 5: 'blue', 11: 'purple', 2: 'green', 3: 'green', 6: 'gray' };
const W_CLASS = { 0: '突击步枪', 1: '栓动狙击', 3: '冲锋枪', 4: '大口径手枪', 5: '战术刺刀', 6: '9mm 手枪', 7: '卡宾枪', 8: '冲锋枪', 9: '冲锋枪', 11: '战术刺刀' };
const THROW_DESC = { mix: '手雷和闪光弹各一个：一个炸人，一个开路。', frag: '两颗手雷：2.6 秒引信，爆炸半径内伤害很高。', flash: '两颗闪光弹：1.6 秒引信，看着它的人会白屏几秒。' };
function armItems() {
  const out = [];
  for (const i of [0, 7, 1, 3, 8]) out.push({ key: 'g' + i, k: 'gun', id: i, cat: 'p', name: WEAPONS[i].name, rar: W_RAR[i] });
  for (const i of [4]) out.push({ key: 'g' + i, k: 'gun', id: i, cat: 's', name: WEAPONS[i].name, rar: W_RAR[i] });
  for (const i of KNIVES) out.push({ key: 'g' + i, k: 'gun', id: i, cat: 'm', name: WEAPONS[i].name, rar: W_RAR[i] });
  for (const t of Object.keys(THROWS)) out.push({ key: 't' + t, k: 'throw', id: t, cat: 't', name: THROWS[t].name, rar: 'gray' });
  for (const c of CHARS) out.push({ key: 'c' + c.id, k: 'char', id: c.id, cat: 'c', name: c.name, rar: c.id === 'swat' ? 'purple' : 'blue' });
  return out;
}
const ARM = { open: false, cat: 'all', sel: null, back: null, rot: 0.6, drag: null, idleT: 0, t: 0, scene: null, cam: null, models: {}, guns: {}, throws: {}, state: null, cur: null, thumbs: {}, thumbQ: [], dragItem: null };
const armItem = (key) => armItems().find((x) => x.key === key);
function armEquipped(it) { // 这件东西现在在当前背包里吗
  const pk = curPack();
  if (it.k === 'gun') return it.id === pk.p || it.id === pk.s || it.id === W_KNIFE;
  if (it.k === 'throw') return it.id === pk.t;
  return it.id === settings.char;
}
function wepStats(i) {
  const w = WEAPONS[i];
  if (w.melee) return [['伤害', 0.5, `轻 ${w.dmg.body} · 重 ${w.heavy}`], ['射速', 0.15, '—'], ['后坐力', 0, '无'], ['射程', 0.03, w.range + ' 米'], ['机动性', w.speed / 6, w.speed.toFixed(1) + ' 米/秒'], ['穿透力', 0, '无']];
  const recoil = Math.min(1, (w.rec.up + w.rec.side) / 0.05);
  const range = Math.max(0.08, (w.falloff ?? 1) * Math.min(1, (w.falloffDist || 40) / 40));
  const pen = PEN_POWER[w.id] || 0;
  return [
    ['伤害', Math.min(1, w.dmg.body / 110), `身体 ${w.dmg.body} · 头 ${w.dmg.head}`],
    ['射速', Math.min(1, w.rpm / 900), w.rpm + ' 发/分'],
    ['后坐力', recoil, recoil < 0.34 ? '小' : recoil < 0.67 ? '中' : '大'],
    ['射程', range, range > 0.8 ? '远' : range > 0.4 ? '中' : '近'],
    ['机动性', w.speed / 6, w.speed.toFixed(1) + ' 米/秒'],
    ['弹匣', Math.min(1, w.mag / 32), `${w.mag} / ${w.reserve}`],
  ];
}
function armSetup() {
  if (ARM.scene) return;
  const s = ARM.scene = new THREE.Scene();
  ARM.cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  ARM.tcam = new THREE.PerspectiveCamera(30, 1.6, 0.02, 50);
  const bg = document.createElement('canvas'); bg.width = 4; bg.height = 256;
  const bx = bg.getContext('2d'), bgr = bx.createLinearGradient(0, 0, 0, 256);
  bgr.addColorStop(0, '#2b3743'); bgr.addColorStop(0.62, '#141b22'); bgr.addColorStop(1, '#0c1116');
  bx.fillStyle = bgr; bx.fillRect(0, 0, 4, 256);
  s.background = new THREE.CanvasTexture(bg); s.background.colorSpace = THREE.SRGBColorSpace;
  s.add(new THREE.HemisphereLight(0xdfe8f2, 0x3a3128, 0.8));
  const key = new THREE.DirectionalLight(0xfff1dd, 2.2); key.position.set(-2.5, 4, -3.5); s.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 2.4); rim.position.set(3, 2.5, 3.5); s.add(rim);
  const sc = document.createElement('canvas'); sc.width = sc.height = 128;
  const g = sc.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  ARM.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
  ARM.shadow.rotation.x = -Math.PI / 2; ARM.shadow.position.y = 0.004; s.add(ARM.shadow);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.06, 0.06, 64), new THREE.MeshStandardMaterial({ color: 0x2a323b, roughness: 0.5, metalness: 0.5 }));
  disc.position.y = -0.03; s.add(disc);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.03, 0.008, 6, 96), new THREE.MeshBasicMaterial({ color: 0xf2b134 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.001; s.add(ring);
  ARM.deco = [ARM.shadow, disc, ring];
}
function armChar(id) {
  if (!ARM.models[id]) { const m = makeRealSoldier(id, false); scene.remove(m.root); ARM.models[id] = m; }
  return ARM.models[id];
}
function armGun(i) { // 武器单独摆在展示台上：取第三人称那把枪，居中，按最长边定大小
  if (ARM.guns[i]) return ARM.guns[i];
  // 武器架和缩略图直接展示刀面，避免把第一人称握姿的倾角叠加到转台。
  const blade = WEAPONS[i].melee && FP.vms[i].scene.getObjectByName('RidgeBlade');
  if (blade) {
    const item = blade.clone(), pivot = new THREE.Group(), wrap = new THREE.Group();
    item.position.set(0,0,0); item.quaternion.identity(); item.scale.setScalar(1);
    const bounds = new THREE.Box3().setFromObject(item);
    item.position.sub(bounds.getCenter(new V3()));
    pivot.add(item); pivot.scale.setScalar(.81 / bounds.getSize(new V3()).x);
    pivot.rotation.set(Math.PI, -Math.PI/2, .39, 'YZX');
    wrap.add(pivot); wrap.position.y = .85;
    return (ARM.guns[i] = { wrap });
  }
  const g = makeTPGun(i); g.holder.visible = true;
  const grp = new THREE.Group(); grp.add(g.holder); grp.updateMatrixWorld(true);
  const box = new THREE.Box3(), v = new V3();
  g.sc.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (o.isSkinnedMesh) o.skeleton.update();
    const pos = o.geometry.attributes.position;
    for (let k = 0; k < pos.count; k += 2) { v.fromBufferAttribute(pos, k); if (o.isSkinnedMesh) o.applyBoneTransform(k, v); box.expandByPoint(v.applyMatrix4(o.matrixWorld)); }
  });
  const size = box.getSize(new V3());
  g.holder.position.sub(box.getCenter(new V3()));
  const len = WEAPONS[i].melee ? 0.7 : WEAPONS[i].secondary ? 0.55 : 0.95; // 手枪、刀摆小一点，大小关系看着才对
  grp.scale.setScalar(len / Math.max(size.x, size.y, size.z, 0.01));
  const wrap = new THREE.Group(); wrap.add(grp); wrap.position.y = 0.95;
  return (ARM.guns[i] = { wrap });
}
// 投掷物：和游戏里扔出去的同一个外形（手雷 = 球 + 保险握片 + 拉环，闪光弹 = 圆筒），放大 4 倍摆上展示台
function armThrow(t) {
  if (ARM.throws[t]) return ARM.throws[t];
  const frag = () => {
    const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.045, 40, 28), fragMat));
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.022, 12), flashMatN); top.position.y = 0.05; g.add(top);
    const spoon = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.075, 0.004), flashMatN); spoon.position.set(0.034, 0.025, 0); spoon.rotation.z = -0.35; g.add(spoon);
    const pin = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0022, 6, 20), flashMatN); pin.position.set(-0.02, 0.058, 0); pin.rotation.y = Math.PI / 2; g.add(pin);
    return g;
  };
  const flash = () => {
    const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.11, 40), flashMatN));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0285, 0.0285, 0.03, 16), fragMat); g.add(band);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.02, 12), flashMatN); top.position.y = 0.065; g.add(top);
    const spoon = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.08, 0.004), flashMatN); spoon.position.set(0.03, 0.03, 0); spoon.rotation.z = -0.2; g.add(spoon);
    return g;
  };
  const parts = t === 'mix' ? [frag(), flash()] : t === 'frag' ? [frag(), frag()] : [flash(), flash()];
  const grp = new THREE.Group();
  parts.forEach((p, i) => { p.position.x = (i - 0.5) * 0.09; p.rotation.y = i * 0.8; grp.add(p); });
  grp.scale.setScalar(2.4);
  const wrap = new THREE.Group(); wrap.add(grp); wrap.position.y = 0.95;
  return (ARM.throws[t] = { wrap });
}
function armObj(it) { return it.k === 'gun' ? armGun(it.id).wrap : it.k === 'throw' ? armThrow(it.id).wrap : armChar(it.id).root; }
function armShow() {
  armSetup();
  for (const o of [...ARM.scene.children]) if (o.userData.arItem) ARM.scene.remove(o);
  ARM.cur = null;
  const it = ARM.sel;
  if (ASSETS.ready && FP.ready && it) {
    if (it.k === 'char') {
      const m = armChar(it.id); m.root.userData.arItem = true; m.root.position.set(0, 0, 0); m.root.visible = true; ARM.scene.add(m.root);
      ARM.state = { pos: new V3(), lastPos: new V3(), yaw: 0, pitch: 0, alive: true, crouch: false, weapon: curPack().p, zoomF: 0 };
      ARM.cur = { kind: 'char', m };
    } else {
      const w = armObj(it); w.userData.arItem = true; w.visible = true; ARM.scene.add(w);
      ARM.cur = { kind: 'gun', w };
    }
  }
  ARM.shadow.visible = !!it && it.k === 'char';
  armInfo();
}
function armInfo() {
  const loading = !(ASSETS.ready && FP.ready), it = ARM.sel;
  if (!it) return;
  const [rn, rc] = RAR[it.rar];
  $('arTName').textContent = it.name;
  $('arRar').textContent = rn; $('arRar').style.background = rc;
  $('arStage').style.setProperty('--rar', rc);
  let sub = '', stats = '', desc = '';
  if (it.k === 'gun') {
    sub = (WEAPONS[it.id].melee ? '近战（每个背包都带）' : CAT_NAME[it.cat]) + ' · ' + W_CLASS[it.id];
    stats = wepStats(it.id).map(([k, x, t]) => `<div class="stRow"><span>${k}</span><div class="stBar"><i style="width:${Math.round(clamp(x, 0, 1) * 100)}%"></i></div><em>${t}</em></div>`).join('');
    desc = W_DESC[it.id] || '';
  } else if (it.k === 'throw') { sub = '投掷物 · G 扔手雷、T 扔闪光弹'; desc = THROW_DESC[it.id]; }
  else { const c = charById(it.id); sub = '角色 · 只改外观，判定体型一样'; desc = c.desc + '。第一人称手臂也会换成这个角色的。'; }
  $('arTSub').textContent = loading ? '模型加载中…' : sub;
  $('arStats').innerHTML = stats + `<div class="stDesc">${desc}</div>`;
  $('arBotRow').classList.toggle('hidden', it.k !== 'char');
  const eq = armEquipped(it), btn = $('arEquip');
  btn.disabled = eq; btn.textContent = eq ? (it.id === W_KNIFE && it.k === 'gun' ? '每个背包都带' : '已装备') : it.k === 'char' ? '使用这个角色' : it.cat === 'm' ? '换成这把（所有背包）' : `装备到背包 ${settings.pack + 1}`;
  $('arNote').textContent = G.running ? '对局中修改的角色和背包：下次复活生效（刚复活 8 秒内没开火的话立刻生效）' : '把卡片拖到下面的槽位也能装备';
}
// 左边的物品格子
function armBuildGrid() {
  const items = armItems().filter((x) => ARM.cat === 'all' || x.cat === ARM.cat);
  $('arGrid').innerHTML = items.map((it) => {
    const [rn, rc] = RAR[it.rar];
    return `<div class="arCard" draggable="true" data-key="${it.key}" style="--rar:${rc}">
      <div class="cTh">${ARM.thumbs[it.key] ? `<img src="${ARM.thumbs[it.key]}">` : '<i class="cLoad"></i>'}</div>
      <div class="cNm">${esc(it.name)}</div><div class="cTy">${CAT_NAME[it.cat]}<em>${rn}</em></div><span class="cEq">已装备</span></div>`;
  }).join('');
  $('arGrid').querySelectorAll('.arCard').forEach((el) => {
    el.onclick = () => armSelect(el.dataset.key);
    el.ondblclick = () => armEquip(armItem(el.dataset.key));
    el.ondragstart = (e) => { ARM.dragItem = armItem(el.dataset.key); e.dataTransfer.setData('text/plain', el.dataset.key); e.dataTransfer.effectAllowed = 'copy'; armHiSlots(); };
    el.ondragend = () => { ARM.dragItem = null; armHiSlots(); };
  });
  armMarkGrid();
}
function armMarkGrid() {
  $('arGrid').querySelectorAll('.arCard').forEach((el) => {
    const it = armItem(el.dataset.key);
    el.classList.toggle('on', !!ARM.sel && ARM.sel.key === it.key);
    el.classList.toggle('eq', armEquipped(it));
  });
}
function armSelect(key) {
  const it = armItem(key); if (!it) return;
  if (!ARM.sel || ARM.sel.key !== key) { ARM.sel = it; ARM.idleT = 0; ARM.rot = it.k === 'char' ? 0.6 : 0.35; armShow(); }
  armMarkGrid();
}
// 下面的背包栏：6 套背包切换 + 当前背包 4 个槽位 + 当前角色
const SLOT_DEF = [['p', '主武器'], ['s', '副武器'], ['m', '近战'], ['t', '投掷物'], ['c', '角色']];
function armSlotItem(c) { const pk = curPack(); return armItem(c === 'p' ? 'g' + pk.p : c === 's' ? 'g' + pk.s : c === 'm' ? 'g' + W_KNIFE : c === 't' ? 't' + pk.t : 'c' + settings.char); }
function armBuildBar() {
  $('arPacks').innerHTML = '<div class="bLab">背包</div>' + settings.packs.map((pk, i) => `<button data-i="${i}" title="${esc(packDesc(i))}"><b>${i + 1}</b><small>${esc(WEAPONS[pk.p].name)}</small></button>`).join('');
  $('arPacks').querySelectorAll('button').forEach((b) => { b.onclick = () => { choosePack(+b.dataset.i); armRefresh(); }; });
  $('arSlots').innerHTML = SLOT_DEF.map(([c, lab]) => `<div class="arSlot${c === 'c' ? ' ch' : ''}" data-c="${c}"><div class="sLab">${lab}</div><div class="sTh"></div><div class="sNm"></div></div>`).join('');
  $('arSlots').querySelectorAll('.arSlot').forEach((el) => {
    const c = el.dataset.c;
    el.onclick = () => { const it = armSlotItem(c); if (it) { armSetCat(c); armSelect(it.key); } };
    el.ondragover = (e) => { if (ARM.dragItem && ARM.dragItem.cat === c) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; el.classList.add('over'); } };
    el.ondragleave = () => el.classList.remove('over');
    el.ondrop = (e) => { e.preventDefault(); el.classList.remove('over'); const it = armItem(e.dataTransfer.getData('text/plain')) || ARM.dragItem; if (it && it.cat === c) armEquip(it); ARM.dragItem = null; armHiSlots(); };
  });
  armFillBar();
}
function armFillBar() {
  $('arPacks').querySelectorAll('button').forEach((b) => { const i = +b.dataset.i; b.classList.toggle('on', i === settings.pack); b.querySelector('small').textContent = WEAPONS[settings.packs[i].p].name; b.title = packDesc(i); });
  $('arSlots').querySelectorAll('.arSlot').forEach((el) => {
    const it = armSlotItem(el.dataset.c); if (!it) return;
    el.style.setProperty('--rar', RAR[it.rar][1]);
    el.querySelector('.sNm').textContent = it.name;
    const th = ARM.thumbs[it.key]; el.querySelector('.sTh').innerHTML = th ? `<img src="${th}">` : '';
  });
}
function armHiSlots() { $('arSlots').querySelectorAll('.arSlot').forEach((el) => el.classList.toggle('can', !!ARM.dragItem && ARM.dragItem.cat === el.dataset.c)); }
function armEquip(it) {
  if (!it || armEquipped(it)) return;
  if (it.k === 'char') {
    settings.char = it.id; saveSettings();
    if (!G.running) setFPChar(it.id); // 对局中：等下次复活再换（respawnMe 里处理）
    refreshArmoryLines();
  } else {
    const pk = settings.packs[settings.pack];
    if (it.cat === 'm') { setKnife(it.id); Sound.rr('click', { vol: 0.45, rate: 0.85 }, 'click'); armRefresh(); return; }
    if (it.cat === 'p') pk.p = it.id; else if (it.cat === 's') pk.s = it.id; else if (it.cat === 't') pk.t = it.id; else return;
    packEdited(settings.pack);
    if (ARM.cur && ARM.cur.kind === 'char') ARM.state.weapon = curPack().p;
  }
  Sound.rr('click', { vol: 0.45, rate: 0.85 }, 'click');
  armRefresh();
}
function armRefresh() { if (!ARM.open) return; armFillBar(); armMarkGrid(); armInfo(); }
function armSetCat(c) {
  ARM.cat = c;
  $('arTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === c));
  armBuildGrid();
}
// 缩略图：每帧画一张，画在主画布左下角（被仓库界面盖着看不见），马上拷到 2D 画布存成图片
function armQueueThumbs() { for (const it of armItems()) if (!ARM.thumbs[it.key] && !ARM.thumbQ.includes(it.key)) ARM.thumbQ.push(it.key); }
function armThumbStep() {
  if (!ARM.thumbQ.length || !(ASSETS.ready && FP.ready)) return;
  const key = ARM.thumbQ.shift(), it = armItem(key); if (!it) return;
  const obj = armObj(it), hidden = [];
  for (const o of ARM.scene.children) if (o.visible && !o.isLight) { o.visible = false; hidden.push(o); }
  const parent = obj.parent, pr = obj.rotation.y, pv = obj.visible; ARM.scene.add(obj); obj.visible = true;
  const cam = ARM.tcam;
  if (it.k === 'char') {
    const m = armChar(it.id); m.root.rotation.y = 0.5;
    poseRealSoldier(m, 0.016, { pos: new V3(), lastPos: new V3(), yaw: 0.5, pitch: 0, alive: true, crouch: false, weapon: curPack().p, zoomF: 0 });
    cam.position.set(0, 1.42, -2.5); cam.lookAt(0, 1.24, 0);
  } else {
    obj.rotation.y = it.k === 'throw' ? 0.35 : Math.PI / 2;
    const d = it.k === 'throw' ? 0.95 : WEAPONS[it.id] && (WEAPONS[it.id].secondary || WEAPONS[it.id].melee) ? 1.2 : 1.75;
    const cy = it.k === 'gun' && WEAPONS[it.id].melee ? .85 : .95;
    cam.position.set(0, cy + .04, -d); cam.lookAt(0, cy, 0);
  }
  const pxr = renderer.getPixelRatio(), W = 240, H = 150;
  cam.aspect = W / H; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  ARM.scene.environment = scene.environment;
  const ex = renderer.toneMappingExposure, ac = renderer.autoClear;
  renderer.setRenderTarget(null); renderer.setViewport(0, 0, W, H); renderer.setScissor(0, 0, W, H); renderer.setScissorTest(true);
  renderer.toneMappingExposure = 1; renderer.autoClear = true;
  const envV = vmEnvView.value.clone(); vmEnvView.value.copy(cam.matrixWorldInverse);
  renderer.render(ARM.scene, cam);
  vmEnvView.value.copy(envV);
  const cv = document.createElement('canvas'); cv.width = W * 1.5; cv.height = H * 1.5;
  const src = renderer.domElement;
  cv.getContext('2d').drawImage(src, 0, src.height - H * pxr, W * pxr, H * pxr, 0, 0, cv.width, cv.height);
  ARM.thumbs[key] = cv.toDataURL('image/jpeg', 0.88);
  renderer.toneMappingExposure = ex; renderer.autoClear = ac; renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
  obj.rotation.y = pr; obj.visible = pv; if (parent) parent.add(obj); else ARM.scene.remove(obj);
  for (const o of hidden) o.visible = true;
  const card = $('arGrid').querySelector(`.arCard[data-key="${key}"] .cTh`); if (card) card.innerHTML = `<img src="${ARM.thumbs[key]}">`;
  armFillBar();
}
function openArmory(tab) {
  ARM.back = $('menu').classList.contains('hidden') ? null : panels.find((p) => !$(p).classList.contains('hidden')) || null;
  ARM.open = true; ARM.t = 0;
  $('armory').classList.remove('hidden'); $('menu').classList.add('hidden'); document.body.classList.add('armOpen');
  $('inBotChar').innerHTML = `<option value="rand">默认（对面阵营）</option>` + CHARS.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
  $('inBotChar').value = CHARS.some((c) => c.id === settings.botChar) ? settings.botChar : 'rand';
  armSetCat(tab === 'char' ? 'c' : tab === 'pack' ? 'all' : ARM.cat);
  armBuildBar();
  ARM.sel = null; armSelect(tab === 'char' ? 'c' + settings.char : 'g' + curPack().p);
  armQueueThumbs();
}
function closeArmory() {
  if (!ARM.open) return;
  ARM.open = false; $('armory').classList.add('hidden'); document.body.classList.remove('armOpen');
  if (ARM.scene) for (const o of [...ARM.scene.children]) if (o.userData.arItem) ARM.scene.remove(o);
  ARM.cur = null; ARM.dragItem = null;
  if (ARM.back) showPanel(ARM.back);
  else if (G.running && !locked) showPause();
}
function armBuildChars() { if (ARM.open) { armBuildGrid(); armShow(); armQueueThumbs(); } } // 角色模型加载完以后刷新
function armRender() {
  const now = performance.now(), dt = ARM.t ? Math.min(0.05, (now - ARM.t) / 1000) : 0.016; ARM.t = now;
  const r = $('arStage').getBoundingClientRect();
  if (r.width < 4 || r.height < 4 || !ARM.scene) return;
  armThumbStep();
  if (!ARM.drag) { ARM.idleT += dt; if (ARM.idleT > 2.5) ARM.rot += dt * 0.3; } // 放着不动就慢慢转
  const c = ARM.cur;
  if (c && c.kind === 'char') {
    const o = ARM.state; o.yaw = ARM.rot; c.m.root.rotation.y = ARM.rot; o.lastPos.copy(o.pos);
    poseRealSoldier(c.m, dt, o);
    ARM.cam.position.set(0, 1.05, -5.3); ARM.cam.lookAt(0, 0.86, 0);
  } else {
    if (c) c.w.rotation.y = ARM.rot + Math.PI / 2;
    const th = ARM.sel && ARM.sel.k === 'throw'; // 枪往左下偏一点，别被右上角的属性面板挡住
    ARM.cam.position.set(th ? -0.12 : -0.28, 1.14, th ? -1.5 : -2.75); ARM.cam.lookAt(th ? -0.12 : -0.28, 0.86, 0);
  }
  ARM.cam.aspect = r.width / r.height; ARM.cam.updateProjectionMatrix();
  ARM.scene.environment = scene.environment;
  const x = r.left, y = innerHeight - r.bottom;
  const ex = renderer.toneMappingExposure, cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(), ac = renderer.autoClear;
  renderer.setRenderTarget(null);
  renderer.setViewport(x, y, r.width, r.height); renderer.setScissor(x, y, r.width, r.height); renderer.setScissorTest(true);
  renderer.toneMappingExposure = 1; renderer.setClearColor(0x141b22, 1); renderer.autoClear = true;
  // 枪的材质打了“反射跟第一人称镜头走”的补丁：展示台上要换成展示台镜头，否则金属反射是歪的、发闷
  ARM.cam.updateMatrixWorld(); const envV = vmEnvView.value.clone(); vmEnvView.value.copy(ARM.cam.matrixWorldInverse);
  renderer.render(ARM.scene, ARM.cam);
  vmEnvView.value.copy(envV);
  renderer.toneMappingExposure = ex; renderer.setClearColor(cc, ca); renderer.autoClear = ac;
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
}
function refreshArmoryLines() {
  const pk = curPack();
  document.querySelectorAll('.arCur').forEach((el) => {
    el.innerHTML = `角色：<b>${esc(charById(settings.char).name)}</b><br>当前背包：<b>${settings.pack + 1} 号</b> ${WEAPONS[pk.p].name} · ${WEAPONS[pk.s].name} · ${THROWS[pk.t].name}`;
  });
  armRefresh();
}
function initArmory() {
  $('btnArmory').onclick = () => openArmory();
  $('btnArmory2').onclick = () => openArmory();
  $('arClose').onclick = closeArmory;
  $('arTabs').innerHTML = [['all', '全部'], ['p', '主武器'], ['s', '副武器'], ['m', '近战'], ['t', '投掷物'], ['c', '角色']].map(([c, n]) => `<button data-c="${c}">${n}</button>`).join('');
  $('arTabs').querySelectorAll('button').forEach((b) => { b.onclick = () => armSetCat(b.dataset.c); });
  $('arEquip').onclick = () => armEquip(ARM.sel);
  $('inBotChar').addEventListener('change', (e) => { settings.botChar = e.target.value; saveSettings(); });
  const st = $('arStage');
  st.addEventListener('pointerdown', (e) => { if (e.target.closest('button, select')) return; ARM.drag = { x: e.clientX }; ARM.idleT = 0; st.setPointerCapture(e.pointerId); });
  st.addEventListener('pointermove', (e) => { if (!ARM.drag) return; ARM.rot += (e.clientX - ARM.drag.x) * 0.012; ARM.drag.x = e.clientX; });
  const up = () => { ARM.drag = null; ARM.idleT = 0; };
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  addEventListener('keydown', (e) => {
    if (!ARM.open || e.target.matches('input, select')) return;
    if (e.code === 'Escape') { e.preventDefault(); closeArmory(); }
    if (!e.repeat && packDigit(e.code)) { choosePack(Number(e.code.slice(5)) - 1); armRefresh(); }
  });
  refreshArmoryLines();
}
// 按住 B 时的背包面板
let lastPacksKey = '';
function updatePacksOverlay() {
  const show = G.running && !!keys.KeyB && !G.matchOver;
  $('packs').classList.toggle('hidden', !show);
  if (!show) return;
  const can = canSwapNow();
  const key = settings.pack + '|' + can + '|' + me.alive;
  if (key === lastPacksKey) return;
  lastPacksKey = key;
  $('packs').innerHTML = `<h3>选择背包</h3><div class="ph">按数字 1–6 · ${!me.alive ? '复活时生效' : can ? '现在换立刻生效' : '已经开过火或超过 8 秒，下次复活生效'}</div>` +
    settings.packs.map((pk, i) => `<div class="row2 ${i === settings.pack ? 'on' : ''}"><kbd>${i + 1}</kbd><b>${WEAPONS[pk.p].name}</b><span>手枪 · 匕首 · ${THROWS[pk.t].name}</span></div>`).join('');
}
// 开镜灵敏度：按视场的 tan 比例缩（屏幕中心附近准星扫过目标的速度和腰射一样），再乘设置里的开镜倍率。
// 1.5.0 之前是线性比例 adsFov / fov：步枪 52° 时偏快约 9%，狙击 10° 时偏快约 17%
function adsLookScale(adsFov, hipFov, mult = 1) { return Math.tan(adsFov * Math.PI / 360) / Math.tan(hipFov * Math.PI / 360) * mult; }
function adsFovOf(w) { const f = w.adsFov2 ? w.adsFov + (w.adsFov2 - w.adsFov) * (me.zoomF || 0) : w.adsFov; return Math.min(f, settings.fov - 4); }
// 倍镜放大倍数（相对不开镜的视野），显示在镜里
function zoomMag(fov) { return Math.tan(settings.fov * Math.PI / 360) / Math.tan(fov * Math.PI / 360); }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function updateNames() {
  $('nameMe').textContent = settings.name; $('bMe').textContent = settings.name;
  const on = G.mode === 'practice' ? botLabel() : G.opName;
  $('nameOp').textContent = on; $('bOp').textContent = on;
}
let lastHud = '';
// ---------- 狙击镜画面（使命召唤式）----------
// 画在一张全屏 2D 画布上：镜筒外黑边、镜片里的暗角、转动 / 走路 / 开枪时镜筒跟不上露出的月牙阴影（只是画面，不影响弹道）、
// 镜片边缘色散和反光、#4 式分划（细十字 + 三根粗柱 + 下方测距刻度）、中心红点。开镜时黑边从外往里收（像把眼睛凑到目镜上）
const SC = { k: 0, ox: 0, oy: 0, vx: 0, vy: 0, w: 0, h: 0, lv: 1, pulse: 0 };
function updateScope(dt) {
  const w = WEAPONS[me.weapon], cv = $('scopeCv');
  const k = w.scope && me.ads && me.alive && !KC.on ? clamp((me.adsT - 0.5) / 0.5, 0, 1) : 0;
  SC.k = k;
  $('scope').style.display = k > 0 ? 'block' : 'none';
  if (k <= 0) { SC.ox = SC.oy = SC.vx = SC.vy = 0; return; }
  const dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d'), R0 = H * 0.47;
  // 月牙阴影：弹簧把镜筒拉回正中；走路时跟着步子晃，站着有一点点呼吸起伏
  const hs = me.onGround ? Math.hypot(me.vel.x, me.vel.z) : 0, t = performance.now() / 1000;
  const tx = Math.sin(me.bob) * R0 * 0.035 * clamp(hs / 3, 0, 1) + Math.sin(t * 0.8) * R0 * 0.006;
  const ty = Math.abs(Math.cos(me.bob)) * R0 * 0.03 * clamp(hs / 3, 0, 1) + Math.sin(t * 1.3) * R0 * 0.005 + (me.onGround ? 0 : R0 * 0.05);
  SC.vx += (-200 * (SC.ox - tx) - 20 * SC.vx) * dt; SC.vy += (-200 * (SC.oy - ty) - 20 * SC.vy) * dt;
  SC.ox = clamp(SC.ox + SC.vx * dt * dpr, -R0 * 0.16, R0 * 0.16); SC.oy = clamp(SC.oy + SC.vy * dt * dpr, -R0 * 0.16, R0 * 0.16);
  if (me.zoomLv !== SC.lv) { SC.lv = me.zoomLv; SC.pulse = 1; }
  SC.pulse = Math.max(0, SC.pulse - dt * 12);
  const cx = W / 2, cy = H / 2;
  const R = R0 * (1 + (1 - k) * (1 - k) * 1.2);      // 开镜：黑边从外往里收
  const lx = cx + SC.ox * 0.35, ly = cy + SC.oy * 0.35; // 镜片（目镜）中心：比阴影动得少
  g.clearRect(0, 0, W, H);
  g.save();
  // 1. 镜筒外面全黑
  g.fillStyle = `rgba(0,0,0,${0.35 + 0.65 * k})`;
  g.beginPath(); g.rect(0, 0, W, H); g.arc(lx, ly, R, 0, Math.PI * 2, true); g.fill();
  // 2. 镜片里：边缘暗角 + 偏移的月牙阴影（阴影圆心往反方向多走一点）
  g.beginPath(); g.arc(lx, ly, R, 0, Math.PI * 2); g.clip();
  const sx = cx + SC.ox * 1.6, sy = cy + SC.oy * 1.6;
  let gr = g.createRadialGradient(sx, sy, R * 0.72, sx, sy, R * 1.04);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.28)'); gr.addColorStop(0.85, 'rgba(0,0,0,0.8)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // 镜片镀膜：边上一圈很淡的青绿色，中间透明
  gr = g.createRadialGradient(lx, ly, R * 0.5, lx, ly, R);
  gr.addColorStop(0, 'rgba(30,60,70,0)'); gr.addColorStop(1, 'rgba(30,70,80,0.18)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // 镜片反光：左上一道很淡的弧形高光
  g.strokeStyle = 'rgba(255,255,255,0.045)'; g.lineWidth = R * 0.09; g.lineCap = 'round';
  g.beginPath(); g.arc(lx, ly, R * 0.82, Math.PI * 1.08, Math.PI * 1.38); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.03)'; g.lineWidth = R * 0.03;
  g.beginPath(); g.arc(lx, ly, R * 0.7, Math.PI * 1.12, Math.PI * 1.3); g.stroke();
  // 切倍率时一下轻微的暗闪（手感反馈，不挡视线）
  if (SC.pulse > 0) { g.fillStyle = `rgba(0,0,0,${0.18 * SC.pulse})`; g.fillRect(0, 0, W, H); }
  g.restore();
  // 3. 镜片边缘：色散（红蓝错开一像素）+ 金属内壁的细亮边
  g.lineWidth = 2 * dpr;
  g.strokeStyle = 'rgba(255,70,40,0.22)'; g.beginPath(); g.arc(lx + dpr, ly, R - 2 * dpr, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(40,140,255,0.22)'; g.beginPath(); g.arc(lx - dpr, ly, R - 2 * dpr, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(200,210,220,0.10)'; g.lineWidth = 1.5 * dpr; g.beginPath(); g.arc(lx, ly, R + 1.5 * dpr, Math.PI * 0.9, Math.PI * 1.6); g.stroke();
  // 4. 分划（固定在屏幕正中 = 子弹真正打的地方）：细十字 + 左右下三根粗柱 + 下方测距刻度 + 中心红点
  const a = k * k, thin = Math.max(1, 1.1 * dpr), post = R0 * 0.026, gapPost = R0 * 0.4;
  g.save();
  g.beginPath(); g.arc(lx, ly, R, 0, Math.PI * 2); g.clip();
  g.globalAlpha = a;
  g.fillStyle = 'rgba(0,0,0,0.92)';
  g.fillRect(cx - gapPost, cy - thin / 2, gapPost * 2, thin);          // 细横线
  g.fillRect(cx - thin / 2, cy - gapPost, thin, gapPost * 2);          // 细竖线
  const L = R0 * 1.3;
  g.fillRect(cx - L, cy - post / 2, L - gapPost, post);                // 左粗柱
  g.fillRect(cx + gapPost, cy - post / 2, L - gapPost, post);          // 右粗柱
  g.fillRect(cx - post / 2, cy + gapPost, post, L - gapPost);          // 下粗柱
  for (const e of [[cx - gapPost, cy, -1, 0], [cx + gapPost, cy, 1, 0], [cx, cy + gapPost, 0, 1]]) { // 粗柱的尖头（收成楔形）
    g.beginPath();
    if (e[3]) { g.moveTo(e[0] - post / 2, e[1]); g.lineTo(e[0], e[1] - post * 1.2); g.lineTo(e[0] + post / 2, e[1]); }
    else { g.moveTo(e[0], e[1] - post / 2); g.lineTo(e[0] - e[2] * post * 1.2, e[1]); g.lineTo(e[0], e[1] + post / 2); }
    g.fill();
  }
  for (let i = 1; i <= 4; i++) { const y = cy + i * R0 * 0.07, hw = R0 * (0.035 - i * 0.005); g.fillRect(cx - hw, y - thin / 2, hw * 2, thin); } // 下方刻度（越往下越短）
  for (let i = 1; i <= 3; i++) for (const sgn of [-1, 1]) { const x = cx + sgn * i * R0 * 0.1; g.fillRect(x - thin / 2, cy - R0 * 0.012, thin, R0 * 0.024); } // 横向刻度
  g.shadowColor = 'rgba(255,40,20,0.9)'; g.shadowBlur = 6 * dpr;
  g.fillStyle = 'rgba(255,45,30,0.95)'; g.beginPath(); g.arc(cx, cy, 1.6 * dpr, 0, Math.PI * 2); g.fill();
  g.restore();
  // 倍率字
  const zt = $('scopeZoom');
  zt.style.opacity = k > 0.95 ? 1 : 0;
  zt.style.transform = `translate(calc(-50% + ${SC.ox * 0.35 / dpr}px), ${SC.oy * 0.35 / dpr}px)`;
  const z = zoomMag(adsFovOf(w)).toFixed(1) + '×' + (me.zoomLv === 2 ? '' : '  · 右键放大');
  if (zt.textContent !== z) zt.textContent = z;
}

// G1 方位条（使命召唤 / Apex 式）：屏幕上方 ±50° 的刻度带，北 = −z（和远景数据一致）；《天际线》里正对哪栋地标（±4°）就在条上写它的名字和真实高度
const compass = {
  landmarks: townV2 ? FAR_WATER2.landmarks :
    MAP.id === 'water' ? FAR_WATER.landmarks : MAP.id === 'skyline' ? LANDMARKS.filter((l) => l.layer === '3d') : [], streetY: (townV2 || MAP.id === 'water') ? FAR_WATER.streetY : SKYDAY_STREET_Y, state: { heading: 0, label: '' }, last: '',
  update(force) {
    const el = $('compass'); if (!el) return;
    const on = settings.compass !== false && G.running && G.mode !== 'range' && me.alive;
    el.classList.toggle('hidden', !on); if (!on) return;
    const hd = ((-me.yaw * 180 / Math.PI) % 360 + 360) % 360;
    // 准星真的落在楼身上才写名字：水平差 < 楼的半角宽（按 35 米半宽和距离算）+ 0.5°，俯仰在楼脚和楼顶之间，且视线没被墙 / 掩体挡住
    let best = null, bd = 1e9;
    if (farView) {
      const eye = camera.position, pd = me.pitch * 180 / Math.PI;
      for (const l of this.landmarks) {
        const dx = l.x - eye.x, dz = l.z - eye.z, dist = Math.hypot(dx, dz), b = Math.atan2(dx, -dz) * 180 / Math.PI;
        const dd = Math.abs(((b - hd + 540) % 360) - 180), tol = Math.atan2(35 * (l.sxz || 1), dist) * 180 / Math.PI + 0.5;
        const e0 = Math.atan2(this.streetY - eye.y, dist) * 180 / Math.PI, e1 = Math.atan2(this.streetY + l.height - eye.y, dist) * 180 / Math.PI;
        if (dd < tol && pd > e0 && pd < e1 + 0.3 && dd / tol < bd) { bd = dd / tol; best = l; }
      }
      if (best) { const dir = new V3(); camera.getWorldDirection(dir); if (raycastWorld(camera.position, dir, 400).dist < 400) best = null; }
    }
    const label = best ? best.name + ' ' + best.height + ' m' : '';
    const hdD = compassHeading(MAP.compassOff, me.yaw);   // 画出来的方位：上面地标匹配在世界方向（hd）里算，刻度按这张图的罗盘读（1.8.0 水乡 −z = 西）
    this.state.heading = hdD; this.state.label = label;
    const key = hdD.toFixed(1) + label + innerWidth; if (!force && key === this.last) return; this.last = key;
    const cv = $('compassCv'), dpr = Math.min(2, devicePixelRatio || 1), W = 440, H = 40;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const span = 50, px = W / 2 / span, NAMES = { 0: '北', 45: '东北', 90: '东', 135: '东南', 180: '南', 225: '西南', 270: '西', 315: '西北' };
    const grad = g.createLinearGradient(0, 0, W, 0); grad.addColorStop(0, 'rgba(14,18,22,0)'); grad.addColorStop(0.2, 'rgba(14,18,22,.45)'); grad.addColorStop(0.8, 'rgba(14,18,22,.45)'); grad.addColorStop(1, 'rgba(14,18,22,0)');
    g.fillStyle = grad; g.fillRect(0, 2, W, 20);
    g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 3;
    for (let a = Math.ceil((hdD - span) / 5) * 5; a <= hdD + span; a += 5) {
      const x = W / 2 + (a - hdD) * px, n = ((a % 360) + 360) % 360, fade = 1 - Math.abs(a - hdD) / span;
      g.globalAlpha = Math.max(0, Math.min(1, fade * 1.6));
      g.fillStyle = '#e8edf2';
      if (NAMES[n] !== undefined) { g.font = '600 13px system-ui, sans-serif'; g.fillStyle = n === 0 ? '#ff6a5a' : '#ffffff'; g.fillText(NAMES[n], x, 17); }
      else if (n % 15 === 0) { g.font = '11px system-ui, sans-serif'; g.fillText(String(n), x, 16); }
      else g.fillRect(x - 0.5, 9, 1, 6);
    }
    g.globalAlpha = 1; g.fillStyle = '#f2b134'; g.beginPath(); g.moveTo(W / 2 - 5, 0); g.lineTo(W / 2 + 5, 0); g.lineTo(W / 2, 6); g.fill(); // 中间的小三角
    if (label) { g.font = '12px system-ui, sans-serif'; g.fillStyle = '#f2b134'; g.fillText(label, W / 2, 36); }
  },
};
function updateHud() {
  compass.update();
  const w = WEAPONS[me.weapon], a = me.ammo[me.weapon];
  const now = performance.now() / 1000;
  const live = G.mode === 'online' && me.alive && !G.matchOver && !frozen();
  const guard = $('spawnShield'), block = $('shieldBlock');
  const protecting = live && now < me.protectUntil;
  const blocked = live && op.alive && now * 1000 < duel.blockUntil;
  if (guard.hidden === protecting) guard.hidden = !protecting;
  if (block.hidden === blocked) block.hidden = !blocked;
  const reloading = now < me.reloadUntil;
  const key = [me.hp, a.mag, a.reserve, me.weapon, reloading, G.score.me, G.score.op, G.ping, me.nades.frag, me.nades.flash].join('|');
  if (key !== lastHud) {
    lastHud = key;
    $('hp').textContent = Math.ceil(me.hp);
    $('hpbar').firstElementChild.style.width = me.hp + '%';
    $('hpbar').firstElementChild.style.background = me.hp < 30 ? '#ff5040' : '';
    $('wname').textContent = w.name + (reloading ? ' · 换弹中' : '');
    $('ammo').innerHTML = w.melee ? '<small>左键划 · 右键刺</small>' : `${a.mag} <small>/ ${a.reserve}</small>`;
    $('ammo').style.color = !w.melee && a.mag <= Math.ceil(w.mag * 0.2) ? '#ff7a6a' : '';
    $('nades').innerHTML = `<span style="opacity:${me.nades.frag ? 1 : 0.35}">${keyName(bindOf('frag'))} 手雷 ×${me.nades.frag}</span> · <span style="opacity:${me.nades.flash ? 1 : 0.35}">${keyName(bindOf('flash'))} 闪光 ×${me.nades.flash}</span>`;
    $('scMe').textContent = G.score.me; $('scOp').textContent = G.score.op;
    $('bMeK').textContent = G.score.me; $('bMeD').textContent = G.score.op;
    $('bOpK').textContent = G.score.op; $('bOpD').textContent = G.score.me;
    $('bPing').textContent = G.mode === 'online' && G.ping != null ? G.ping + 'ms' : '-';
  }
  // 准星随扩散张开
  const ch = $('crosshair');
  // 准星一直在：腰射是四根线，张开程度 = 子弹实际散布（换算成屏幕像素，有上限）；开镜后变成固定的小点；狙击开镜用镜里的十字
  const holoOn = FP.ready && FP.vms[me.weapon] && FP.vms[me.weapon].reticle && me.adsT > 0.8; // 红点镜开好了：用镜里的红点，不再画准星
  ch.style.display = me.alive && !w.scope && !holoOn ? '' : 'none'; // 狙击：不开镜时没有准星（盲狙靠感觉），开镜用镜里的十字
  ch.style.opacity = 1 - me.sprintT * 0.85;
  const aimed = me.ads && me.adsT > 0.5;
  const spreadPx = currentSpread() / Math.tan(camera.fov * Math.PI / 360) * (innerHeight / 2);
  const C = settings.ch;
  const target = C.dyn ? clamp(C.gap + spreadPx, C.gap, 64) : C.gap;
  G.chGap = G.chGap == null ? target : G.chGap + (target - G.chGap) * 0.4;
  const gap = Math.round(G.chGap);
  const cs = ch.children;
  cs[0].style.top = -(gap + C.len) + 'px'; cs[1].style.top = gap + 'px';
  cs[2].style.left = -(gap + C.len) + 'px'; cs[3].style.left = gap + 'px';
  for (let i = 0; i < 4; i++) cs[i].style.display = w.scope || w.melee || aimed ? 'none' : '';
  ch.classList.toggle('aimed', aimed);
  // 死亡 / 等待提示
  updateDeathBox(now);
  updateDamageHud(now);
  updatePacksOverlay();
  if (!locked && $('menu').classList.contains('hidden') && me.alive && !G.matchOver && !$('cBig').textContent && !$('cdown').classList.contains('on')) $('cSmall').textContent = '点击画面开始';
  else if (locked && $('cSmall').textContent === '点击画面开始') $('cSmall').textContent = '';
  if (G.mode === 'online' && net.reconnecting) setStatus('连接断了，正在自动重连…');
  else if (G.mode === 'online' && !net.connected) setStatus(net.isHost ? `等待对手加入… 房间：${G.roomLabel || ''}` : '对手不在线');
  else if (G.mode === 'online') setStatus(G.ping != null ? `延迟 ${G.ping}ms` : '');
  else if (G.mode === 'range') setStatus('靶场 · Esc 返回');
  else if (G.mode === 'practice') setStatus(botLv() ? '练习模式 · ' + botLabel() + ' · Esc 返回' : '练习模式 · 打移动靶 · Esc 返回');
}

// =====================================================================
// 主循环
// =====================================================================
const clock = new THREE.Clock();
let elapsed = 0;
// ---------- 攀爬（翻越矮箱子、爬上边沿）----------
function tryMantle(now) {
  if (now - (me.mantleEnd || 0) < 0.25) return;
  const fx = -Math.sin(me.yaw), fz_ = -Math.cos(me.yaw);
  const px = me.pos.x + fx * 0.45, pz = me.pos.z + fz_ * 0.45;
  const b = new THREE.Box3(new V3(px - RADIUS, me.pos.y + 0.05, pz - RADIUS), new V3(px + RADIUS, me.pos.y + curHeight(), pz + RADIUS));
  let top = -Infinity;
  for (const s of solids) if (b.intersectsBox(s)) { if (s.airAbove != null) return; top = Math.max(top, s.max.y); }
  if (top === -Infinity) return;
  const up = top - me.pos.y;
  if (up < 0.3 || up > MANTLE_UP || top - (me.jumpFromY ?? me.pos.y) > MANTLE_REACH) return;
  // 上面要站得下（站不下就蹲着上去），路径上方也不能被挡
  const to = new V3(px, top + 0.002, pz);
  let crouchUp = false;
  if (collides(to, H_STAND)) { if (collides(to, H_CROUCH)) return; crouchUp = true; }
  if (collides(new V3(me.pos.x, top + 0.002, me.pos.z), H_CROUCH)) return;
  me.mantle = { t: 0, from: me.pos.clone(), to, crouch: crouchUp, dur: MANTLE_T * (0.75 + 0.25 * up / MANTLE_UP) };
  me.vel.set(0, 0, 0); me.ads = false; stopSprint(false);
  sfx('sw_cloth', { vol: 0.5, rate: rand(1.1, 1.25) });
  Sound.step({ surf: 'steel', vol: 0.35, rate: rand(0.9, 1.0) });
}
function updateMantle(dt) {
  const m = me.mantle;
  m.t += dt;
  const k = clamp(m.t / m.dur, 0, 1);
  // 先往上提（快），再往前送：手撑上去的感觉
  const ky = 1 - Math.pow(1 - clamp(k / 0.7, 0, 1), 2), kh = clamp((k - 0.35) / 0.65, 0, 1);
  const kh2 = kh * kh * (3 - 2 * kh);
  me.pos.set(m.from.x + (m.to.x - m.from.x) * kh2, m.from.y + (m.to.y - m.from.y) * ky, m.from.z + (m.to.z - m.from.z) * kh2);
  if (m.crouch) me.crouch = true;
  if (k >= 1) {
    me.pos.copy(m.to); me.onGround = true; me.vel.set(-Math.sin(me.yaw) * 2.5, 0, -Math.cos(me.yaw) * 2.5);
    me.mantle = null; me.mantleEnd = performance.now() / 1000; me.groundAt = me.mantleEnd; me.jumpFromY = me.pos.y;
    me.landV -= 0.25;
    Sound.step({ surf: surfaceAt(me.pos), vol: 0.4, rate: rand(0.85, 0.95) });
  }
}
let lastStepSurf = null;   // 最近一步脚步的地面（__dd.lastStepSurf，检查用）
function updatePlayer(dt) {
  const now = performance.now() / 1000;
  if (!me.alive) {
    if (now >= me.respawnAt && !G.matchOver && !(G.mode === 'online' && duel.closing)) { respawnMe(true); centerMsg('', '', 1); }
    return;
  }
  const w = WEAPONS[me.weapon];
  const fz = frozen() || G.matchOver; // 倒计时 / 结算时不能走动（可以转头看）
  const fwd = fz ? 0 : (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const str = fz ? 0 : (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const walk = !!(keys.AltLeft || keys.AltRight); // 静步
  const crouchHeld = !!(keys.ControlLeft || keys.KeyC || keys.ControlRight);
  const crouchPressed = crouchHeld && !me.crouchKeyPrev; me.crouchKeyPrev = crouchHeld;
  // 蹲 / 冲刺的“切换”模式（设置里选）：按一下蹲下、再按一下站起；按一下开始冲刺，松开 W / 开枪 / 开镜 / 换弹就停
  if (settings.crouchMode === 'toggle') { if (crouchPressed && !me.sprint) me.crouchTog = !me.crouchTog; if (me.sprint || !me.alive) me.crouchTog = false; } else me.crouchTog = false;
  const crouchKey = settings.crouchMode === 'toggle' ? !!me.crouchTog : crouchHeld;
  const sprintHeld = !!(keys.ShiftLeft || keys.ShiftRight);
  if (settings.sprintMode === 'toggle') { if (sprintHeld && !me.sprintKeyPrev) me.sprintTog = true; if (fwd <= 0 || crouchHeld || fz) me.sprintTog = false; } else me.sprintTog = false;
  me.sprintKeyPrev = sprintHeld;
  // 冲刺：按住 Shift 往前跑；开枪、开镜、换弹、后退都会打断
  const wantSprint = !fz && (settings.sprintMode === 'toggle' ? !!me.sprintTog : sprintHeld) && !me.sprintLock && fwd > 0 && me.slideT <= 0 && !crouchKey && (now >= me.reloadUntil || me.reloaded); // 1.8.x：切枪 / 掏刀不打断冲刺（原来还要 now >= me.switchUntil）
  // 滑铲：冲刺中按蹲（要在“松开冲刺”判断之前，否则按蹲那一下冲刺已经被取消了）
  if (crouchPressed && me.sprint && me.onGround && now > me.slideCd) {
    me.slideT = SLIDE_TIME; me.slideCd = now + 1.1;
    const hv = Math.hypot(me.vel.x, me.vel.z);
    me.slideDir.set(hv > 0.5 ? me.vel.x / hv : -Math.sin(me.yaw), 0, hv > 0.5 ? me.vel.z / hv : -Math.cos(me.yaw));
    stopSprint(false); me.sprintEndAt = now - 1; // 滑铲中可以直接开枪
    Sound.play('slide', { vol: 0.55 });
  }
  if (wantSprint && !me.sprint && me.onGround) { if (now < me.reloadUntil) cutReload(now); me.sprint = true; me.ads = false; fpCancelInspect(); fpCancelCharge(); }
  else if (!wantSprint && me.sprint) stopSprint(false);
  // 蹲
  const wantCrouch = crouchKey || me.slideT > 0;
  if (wantCrouch !== me.crouch) {
    if (wantCrouch) me.crouch = true;
    else { me.crouch = false; if (collides(me.pos, H_STAND)) me.crouch = true; } // 头顶有东西就站不起来
  }
  me.crouchT += ((me.crouch ? 1 : 0) - me.crouchT) * Math.min(1, dt * 12);
  // 抬枪速度跟着这把枪的“冲刺转开火”走：能开火那一刻枪正好基本举平（剩一成），不会枪还斜着子弹就出去了
  const spOut = 2.2 / sprintOutOf(w);
  me.sprintT += ((me.sprint ? 1 : 0) - me.sprintT) * (1 - Math.exp(-dt * (me.sprint ? 9 : spOut)));

  // 移动
  let speed = w.speed * FEEL.spd * (me.crouch ? 0.45 : walk ? 0.5 : 1) * (me.ads ? (w.scope ? 0.55 : 0.75) : 1);
  if (me.sprint) speed = w.speed * SPRINT_MUL;
  if (now < (me.tagUntil || 0)) speed *= 1 - me.tagK * Math.pow((me.tagUntil - now) / TAG_TIME, 0.7); // 中弹减速，慢慢恢复
  if (WADE) speed *= wadeK(wadeDepth(me.pos.x, me.pos.z, me.pos.y)); // 1.8.0：河里蹚水，走 / 跑 / 冲刺都慢
  const sinY = Math.sin(me.yaw), cosY = Math.cos(me.yaw);
  let wx = -sinY * fwd + cosY * str, wz = -cosY * fwd - sinY * str;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }
  if (me.slideT > 0) {
    me.slideT -= dt;
    const k = clamp(1 - me.slideT / SLIDE_TIME, 0, 1);
    const sv = SLIDE_SPEED + (w.speed * 0.45 - SLIDE_SPEED) * (1 - (1 - k) * (1 - k));
    if (len > 0) { me.slideDir.x += (wx - me.slideDir.x) * dt * 1.5; me.slideDir.z += (wz - me.slideDir.z) * dt * 1.5; me.slideDir.normalize(); }
    me.vel.x = me.slideDir.x * sv; me.vel.z = me.slideDir.z * sv;
    if (now - (me.jumpAt || -9) < JUMP_BUFFER && me.onGround) me.slideT = 0; // 滑铲中跳起 = 取消滑铲（速度带到空中）
    if (me.slideT <= 0 && !crouchKey) me.crouch = !!collides(me.pos, H_STAND);
  } else {
    if (me.onGround) {
      const accel = len > 0 ? FEEL.acc : FEEL.dec; // 起步快、停得更快（手感实验室可调）
      me.vel.x += (wx * speed - me.vel.x) * Math.min(1, accel * dt);
      me.vel.z += (wz * speed - me.vel.z) * Math.min(1, accel * dt);
    } else {
      // 空中：按方向键能明显变向，但速度上限取“起跳时的速度”和“现在该有的速度”里大的那个，冲刺跳、滑铲跳不会被拖慢
      const hv = Math.hypot(me.vel.x, me.vel.z), cap = Math.max(speed, Math.min(hv, SLIDE_SPEED));
      if (len > 0) {
        me.vel.x += (wx * cap - me.vel.x) * Math.min(1, AIR_ACCEL * dt);
        me.vel.z += (wz * cap - me.vel.z) * Math.min(1, AIR_ACCEL * dt);
      } else { const k = Math.exp(-AIR_DRAG * dt); me.vel.x *= k; me.vel.z *= k; }
    }
  }
  if (me.onGround) { me.groundAt = now; me.jumpFromY = me.pos.y; }
  // 起跳：落地前提前按也算（缓冲），刚走出边缘也还能跳（土狼时间）
  if (!fz && !me.mantle && now - (me.jumpAt || -9) < JUMP_BUFFER && (me.onGround || (now - (me.groundAt || -9) < COYOTE && me.vel.y <= 0))) {
    me.vel.y = JUMP_V; me.onGround = false; me.jumpAt = -9; me.groundAt = -9;
    me.jumpKick = 1; // 第一人称：枪先往下一沉再跟上
    if (me.crouch && !crouchKey) me.crouch = !!collides(me.pos, H_STAND);
    Sound.step({ surf: me.surf, vol: 0.22, rate: rand(1.05, 1.15) });
  }
  me.vel.y -= (me.vel.y > 0 ? GRAVITY : GRAVITY_FALL) * dt;
  if (me.mantle) { updateMantle(dt); return; }
  const wasGround = me.onGround, fallV = me.vel.y;
  if (me.pendingBlade && now >= me.pendingBlade.ready) {
    const cmd = me.pendingBlade; me.pendingBlade = null;
    if (now - cmd.ready < .12) knifeAttack(cmd.heavy, false);
  }
  if (me.fireQueued && now >= me.sprintEndAt + sprintOutOf(w)) { me.fireQueued = false; tryFire(true); }
  if (me.fireBuf && now >= me.fireBuf) { const ok = me.fireBufW === me.weapon && now - me.fireBuf < 0.1; me.fireBuf = 0; if (ok) tryFire(true); }

  const h = curHeight();
  // 分步移动，防止高速穿模
  const steps = Math.ceil(Math.max(Math.abs(me.vel.x), Math.abs(me.vel.z), Math.abs(me.vel.y)) * dt / 0.2) || 1;
  for (let i = 0; i < steps; i++) {
    if (moveAxis('x', me.vel.x * dt / steps, h)) me.vel.x = 0;
    if (moveAxis('z', me.vel.z * dt / steps, h)) me.vel.z = 0;
    const vy = me.vel.y * dt / steps;
    const hitY = moveAxis('y', vy, h);
    if (hitY) { if (vy < 0) me.onGround = true; me.vel.y = 0; }
    else if (vy < 0) me.onGround = false;
  }
  // 攀爬：在空中顶着往前、前面的东西边沿够得着，就翻上去
  if (!me.onGround && fwd > 0 && !fz) tryMantle(now);
  if (me.mantle) return;
  // 贴地 / 离地检测：上一帧在地上、这帧没往上跳，就往下探 5 厘米
  // （帧率高时每帧下落量比落地留的 1 毫米间隙还小，不探的话会一帧在地上一帧在空中，散布忽大忽小）
  if ((me.onGround || wasGround) && me.vel.y <= 0) {
    me.pos.y -= 0.05;
    const g = collides(me.pos, h);
    me.pos.y += 0.05;
    if (g) { me.onGround = true; me.vel.y = 0; me.surf = g.surf || 'deck'; if (g.max.y + 0.001 < me.pos.y) me.pos.y = g.max.y + 0.001; }
    else me.onGround = false;
  }
  if (WADE) { // 1.8.0：脚在水里 → 脚步换蹚水声；从没水到有水（走下河埠头、从桥上跳下来）溅一下
    const wd = wadeDepth(me.pos.x, me.pos.z, me.pos.y);
    if (wd > 0.05) { if (me.onGround) me.surf = 'water'; if ((me.wadePrev || 0) <= 0.05 && now - (me.splashAt || -9) > 0.4) { me.splashAt = now; waterFx(new V3(me.pos.x, WATER_Y, me.pos.z), clamp(0.15 + Math.max(-fallV, 0) * 0.09 + Math.hypot(me.vel.x, me.vel.z) * 0.03, 0.15, 1)); } }
    me.wadePrev = wd;
  }
  if (me.pos.y < -20) respawnMe();
  if (!wasGround && me.onGround && fallV < -3) { // 落地：镜头往下一沉
    me.landV -= Math.min(0.9, -fallV * 0.06);
    FP.jyV = (FP.jyV || 0) - Math.min(0.9, -fallV * 0.07); // 枪落地也往下一顿
    Sound.step({ surf: me.surf, vol: Math.min(0.75, -fallV * 0.07) * (me.surf === 'hollow' ? 1.3 : 1), rate: rand(0.78, 0.86) }); Sound.rr('land', { vol: Math.min(0.4, -fallV * 0.03), rate: rand(0.9, 1.05) }, 'land');
  }

  // 脚步声
  const hs = Math.hypot(me.vel.x, me.vel.z);
  if (me.onGround && hs > 1) {
    // 1.7.6：镜头 / 枪的上下颠和脚步声对齐——bob 走 π = 一步（步长照旧 2.3 米、冲刺 2.6 米），脚步声在镜头快到最低点（脚落地）时响
    const ph0 = Math.floor((me.bob - 2.2) / Math.PI);
    me.bob += dt * hs * Math.PI / (me.sprint ? 2.6 : 2.3);
    if (Math.floor((me.bob - 2.2) / Math.PI) !== ph0) { lastStepSurf = me.surf; if (!walk && !me.crouch) Sound.step({ surf: me.surf, vol: me.sprint ? 0.42 : 0.3, rate: me.sprint ? rand(0.9, 1.0) : rand(0.95, 1.06) }); }
  }

  // 连射扩散恢复
  if (!mouseDown || !w.auto) me.spray = Math.max(0, me.spray - dt * 0.12);
  if (mouseDown && w.auto) for (let k = 0; k < 3; k++) { const n0 = STATS.shots; tryFire(false); if (STATS.shots === n0) break; } // 一帧里该开几枪就开几枪（最多 3）
}

// ---- 对手位置缓冲插值：收到的状态先存起来，画面统一往回看 ~90ms，在两帧之间平滑插值 ----
// 这样网络抖动、包到得忽快忽慢时对手也不会一顿一顿或抽搐
// 30 Hz 状态流。稳定时留约 1.6 个包，抖动时回到原有 90 ms 预算。
const INTERP_MIN = 55, INTERP_MAX = 90;
let interpDelay = INTERP_MAX, interpTarget = INTERP_MAX, lastSampleTs = -Infinity;
op.snaps = []; op.clockOff = null;
function pushSnap(m) {
  const now = performance.now(), d = now - m.ts; // 本地时间 - 对方时间 = 时钟差 + 单程延迟
  if (op.clockOff != null && Math.abs(d - op.clockOff) > 1500) { op.clockOff = null; op.snaps.length = 0; } // 对方重开了游戏（时钟从头算）
  // 取“最近的最小值”作为时钟差：最小的那个包最接近真实延迟；慢慢往上漂，跟得上时钟漂移/线路变化
  if (op.clockOff == null || d < op.clockOff) op.clockOff = d; else op.clockOff += (d - op.clockOff) * 0.01;
  const sn = op.snaps, last = sn[sn.length - 1];
  if (last && m.ts <= last.ts) return; // 乱序包丢掉
  if (last && Math.hypot(m.x - last.x, m.z - last.z) > 4) sn.length = 0; // 瞬移（复活/传送）：不要从旧位置滑过去
  if (!sn.length) {
    lastSampleTs = -Infinity; interpDelay = interpTarget = INTERP_MAX;
  } else {
    // 到包间隔加上前一包排队时间。尖峰立即提高目标，稳定后每包回落 1 ms。
    const gap = now - op.clockOff - last.ts;
    interpTarget = clamp(Math.max(gap + 5, interpTarget - 1), INTERP_MIN, INTERP_MAX);
    // 限制播放速度变化，避免增加缓冲时人物倒退。
    interpDelay += clamp(interpTarget - interpDelay, -1, Math.min(4, (m.ts - last.ts) * 0.1));
  }
  // ct 是当前视角实际完成的蹲起百分比。旧协议 5 对端只发 c 时，按包间隔估算。
  const goal = m.c ? 1 : 0;
  const ct = Number.isFinite(m.ct) ? clamp(m.ct / 100, 0, 1)
    : sn.length ? goal + (last.ct - goal) * Math.exp(-0.013 * (m.ts - last.ts)) : goal;
  const snap = { ts: m.ts, x: m.x, y: m.y, z: m.z, yw: m.yw, pt: m.pt, c: !!m.c, ct, speed: m.m };
  if (!sn.length) samplePose(snap, snap, 0);
  sn.push(snap);
  if (sn.length > 40) sn.shift();
}
function samplePose(a, b, f) {
  // 迟包时只允许位置短暂外推，不猜测新的姿态或步速。
  const k = clamp(f, 0, 1);
  op.crouch = k < 1 ? a.c : b.c;
  op.poseCrouch = a.ct + (b.ct - a.ct) * k;
  op.moving = a.speed + (b.speed - a.speed) * k;
}
const wrapA = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
// 返回 true 表示已经用缓冲把 op.pos/yaw/pitch 摆好了
function sampleSnaps() {
  const sn = op.snaps;
  if (G.mode !== 'online' || sn.length < 2 || op.clockOff == null) return false;
  const t = Math.max(lastSampleTs, performance.now() - op.clockOff - interpDelay); lastSampleTs = t; // 换算成对方时钟上的“渲染时刻”
  let a = sn[0], b = sn[1];
  if (t <= a.ts) { op.pos.set(a.x, a.y, a.z); op.yaw = a.yw; op.pitch = a.pt; samplePose(a, a, 0); return true; }
  let i = 1;
  while (i < sn.length - 1 && sn[i].ts < t) i++;
  a = sn[i - 1]; b = sn[i];
  let f = (t - a.ts) / Math.max(1, b.ts - a.ts);
  samplePose(a, b, f);
  f = Math.min(f, 1 + Math.min(1, 100 / Math.max(1, b.ts - a.ts))); // 包没到：最多往前外推 100ms，然后停住
  op.pos.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
  op.yaw = a.yw + wrapA(b.yw - a.yw) * Math.min(f, 1.5);
  op.pitch = a.pt + (b.pt - a.pt) * Math.min(f, 1.5);
  while (sn.length > 2 && sn[1].ts < t - 200) sn.shift();
  return true;
}

function surfaceAt(p) {
  if (WADE && wadeDepth(p.x, p.z, p.y) > 0.05) return 'water';
  if (p.y < 0.15) return 'deck';
  let best = null;
  for (const s of solids) {
    if (Math.abs(s.max.y - p.y) > 0.15 || p.x < s.min.x - 0.3 || p.x > s.max.x + 0.3 || p.z < s.min.z - 0.3 || p.z > s.max.z + 0.3) continue;
    if (!best || s.max.y > best.max.y) best = s;
  }
  return (best && best.surf) || 'deck';
}
function opStepSound(vol, rate) {
  // 脚和头两条线都被挡住才算“隔着东西”（站在箱顶上、我在下面时脚被挡住但声音能直接传过来）
  const ear = camera.getWorldPosition(_tmp4);
  const hidden = (h) => { const to = _tmp3.set(op.pos.x, op.pos.y + h, op.pos.z).sub(ear), dist = to.length(); return dist > 0.5 && raycastWorld(ear, to.divideScalar(dist)).dist < dist - 0.4; };
  const blocked = hidden(0.3) && hidden(1.5);
  Sound.step({ pos: op.pos, surf: surfaceAt(op.pos), vol: vol * (blocked ? 0.75 : 1), ref: 3, rate, lowpass: blocked ? 900 : undefined });
}

// 敌人识别：看得见（视线没被挡）时头顶出一个红色倒三角 + 名字（使命召唤式），同时身上的红色轮廓光变亮
const EH = { a: 0 };
function updateEnemyMark(dt) {
  const tag = $('enemyTag');
  if (!op.present || !op.model) {
    if (EH.a) tag.style.opacity = 0;
    EH.a = 0;
    return;
  }
  const on = settings.enemyHL !== false && op.alive && op.model.root.visible && !KC.on && !G.matchOver;
  const eye = camera.getWorldPosition(new V3());
  const cw = op.model.crouchW ?? (op.crouch ? 1 : 0);
  const bone = op.model.bones;
  const height = H_STAND + (H_CROUCH - H_STAND) * cw;
  const head = bone?.head ? bone.head.getWorldPosition(new V3()).addScaledVector(UP3, HEAD_LEN * 0.5)
    : new V3(op.pos.x, op.pos.y + height - 0.1, op.pos.z);
  const chest = bone?.spine2 ? bone.spine2.getWorldPosition(new V3())
    : new V3(op.pos.x, op.pos.y + 1.1 - 0.4 * cw, op.pos.z);
  const dist = head.distanceTo(eye);
  // 只淡入。完全遮挡时立即隐藏，不能让名牌在墙后继续跟随对手。
  // 横向跟随角色根节点，避免走路时跟着头左右晃。蹲走时名牌留在头部判定上方。
  const tagY = Math.max(op.pos.y + height + 0.28, head.y + HEAD_LEN * 0.5 + HEAD_R + 0.15);
  const p = new V3(op.pos.x, tagY, op.pos.z).project(camera);
  const inView = p.z >= -1 && p.z <= 1 && Math.abs(p.x) <= 1.1 && Math.abs(p.y) <= 1.1;
  const vis = (point) => {
    const dir = point.sub(eye), len = dir.length();
    return len > 0 && raycastWorld(eye, dir.divideScalar(len), len).dist >= len - 0.05;
  };
  const visible = on && inView && (vis(head) || vis(chest));
  EH.a = visible ? EH.a + (1 - EH.a) * Math.min(1, dt * 12) : 0;
  // 轮廓光：近处淡一点（本来就看得清），远处和雾天、雨天、黄昏更亮（蓝调按亮天调过光，跟晴天一样不加：红轮廓会把室外压暗的剪影又提亮，账本 Task 4）
  opLight(dt);
  const wxK = { fog: 0.35, rain: 0.3, dusk: 0.15 }[wx.cur.id] || 0;
  ENEMY_HL.uRim.value = settings.enemyHL === false ? 0 : (0.25 + 0.55 * clamp((dist - 8) / 40, 0, 1) + wxK) * (0.45 + 0.55 * EH.a);
  // 头顶标记
  if (EH.a < 0.02) { tag.style.opacity = 0; return; }
  tag.style.opacity = EH.a.toFixed(2);
  tag.style.transform = `translate(${((p.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - p.y) / 2 * innerHeight).toFixed(1)}px) translate(-50%, -100%) scale(${clamp(1.15 - dist / 120, 0.75, 1.1).toFixed(2)})`;
  const nm = G.mode === 'practice' ? botLabel() : G.opName || '对手';
  if (tag.dataset.n !== nm) { tag.dataset.n = nm; tag.querySelector('span').textContent = nm; }
}
function updateOpponent(dt) {
  if (window.__ddSlow) dt *= window.__ddSlow; // 自动检查用：对手慢放截帧（平时没有这个变量）
  if (!op.present || !op.model) return;
  const m = op.model;
  const k = 1 - Math.exp(-dt * 16);
  if (!sampleSnaps()) { // 老版本对手（不带时间戳）或练习模式：沿用原来的追赶式平滑
    if (op.target.distanceTo(op.pos) > 6) op.pos.copy(op.target); else op.pos.lerp(op.target, k);
    let dy = op.tYaw - op.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    op.yaw += dy * k;
    op.pitch += (op.tPitch - op.pitch) * k;
  }
  m.root.position.copy(op.pos);
  m.root.rotation.y = op.yaw;
  const cr = op.crouch ? 1 : 0;
  if (m.real) {
    m.pivot.rotation.x = op.pitch;
    const flashOn = performance.now() / 1000 < (op.flashUntil || 0);
    if (m.tpGuns) { m.flash.visible = false; m.tpGuns.forEach((g, i) => { if (g.flash) g.flash.visible = flashOn && i === op.weapon; }); }
    else { const gi = WEAPONS[op.weapon] && WEAPONS[op.weapon].scope ? 1 : 0; m.flash.position.copy(GUN_GRIP[gi].muzzle).add(m.guns[gi].position); m.flash.visible = flashOn; }
    if (!op.alive) op.deadT = Math.min(1, op.deadT + dt / 4); else op.deadT = 0; // 倒地后躺 4 秒再消失
    m.root.visible = op.alive || op.deadT < 1;
    if (m.root.visible) poseRealSoldier(m, dt);
    updateGlint();
  } else {
  m.body.position.y += ((-0.6 * cr) - m.body.position.y) * k;
  const moving = op.moving > 0.5;
  if (moving) m.walk += dt * op.moving * 2.2;
  const swing = moving ? Math.sin(m.walk) * 0.6 : 0;
  m.legL.rotation.x = swing - cr * 1.45; m.legR.rotation.x = -swing + cr * 0.9;
  m.arms.rotation.x = op.pitch;
  m.head.rotation.x = op.pitch * 0.6;
  const gi = WEAPONS[op.weapon] && WEAPONS[op.weapon].scope ? 1 : 0;
  m.guns.forEach((g, i) => (g.visible = i === gi));
  m.flash.position.set(0.08, 0.04, gi ? -1.05 : -0.85);
  if (m.flash.visible && performance.now() / 1000 > (op.flashUntil || 0)) m.flash.visible = false;
  // 死亡倒地
  if (!op.alive) { op.deadT = Math.min(1, op.deadT + dt * 3); } else op.deadT = 0;
  m.body.rotation.x = -op.deadT * Math.PI / 2;
  m.root.visible = op.alive || op.deadT < 1;
  }
  // 对手脚步声（静步/蹲走没声音）：按他脚下踩的东西换声音；隔着集装箱/墙听起来发闷
  const vyRaw = (op.pos.y - op.lastPos.y) / Math.max(dt, 1 / 120);
  if (Math.abs(vyRaw) > 25) op.vyS = 0; // 瞬移（复活）不算
  else op.vyS = (op.vyS || 0) + (vyRaw - (op.vyS || 0)) * (1 - Math.exp(-Math.max(dt, 1 / 120) * 14));
  const vy = op.vyS;
  if (G.mode === 'online' && op.alive) {
    if (op.moving > 3.4 && !op.crouch && Math.abs(vy) < 1.5) {
      op.stepAcc += dt * op.moving;
      if (op.stepAcc > 2.3) { op.stepAcc = 0; opStepSound(1.5, rand(0.9, 1.04)); }
    }
    // 落地：从高处跳下来“咚”一声（这个蹲着也有）
    if (vy < -3) op.fallV = Math.min(op.fallV || 0, vy);
    else if (op.fallV && vy > -0.8) { if (op.fallV < -3.5) opStepSound(Math.min(2.6, -op.fallV * 0.35), rand(0.78, 0.86)); op.fallV = 0; }
  }
  op.lastPos.copy(op.pos);
}

function updateCamera(dt) {
  const w = WEAPONS[me.weapon];
  const now = performance.now() / 1000;
  if (me.recPend) { const tk = me.recPend * Math.min(1, dt * 22); me.recP += tk; me.recPend -= tk; if (Math.abs(me.recPend) < 1e-5) me.recPend = 0; } // 狙击的上扬：快速扬上去、越到顶越慢
  // 后坐回落：停火后准星自动往回落（只回落可恢复的那部分）；狙击先扬到顶停一下再落
  // 1.8.0（往 COD 靠）：回得更快、几乎全回；但你自己压枪压掉的那部分不再往回拉——原来不管压没压，一律往下回 6 成多，枪压得越平，停火后准星越往下掉（实测 AK / AR-15 掉 3°）
  if (now - me.lastShotAt > (w.scope ? 0.24 : 0.1)) {
    const r = w.scope ? Math.min(1, dt * 7) : 1 - Math.exp(-dt * 10);
    const left = (rec, comp) => w.rec.recover * (w.scope || !rec ? 1 : clamp(1 + (comp || 0) / rec, 0, 1)); // 该往回拉的比例：压掉多少就少拉多少
    const fp = left(me.recP, me.compP), fy = left(me.recY, me.compY);
    me.pitch = clamp(me.pitch + me.recP * r * (1 - fp), -1.5, 1.5); me.recP -= me.recP * r;
    me.yaw += me.recY * r * (1 - fy); me.recY -= me.recY * r;
    me.compP = (me.compP || 0) * (1 - r); me.compY = (me.compY || 0) * (1 - r);
    if (Math.abs(me.recP) < 1e-5) { me.pitch += me.recP; me.recP = me.compP = 0; } if (Math.abs(me.recY) < 1e-5) { me.yaw += me.recY; me.recY = me.compY = 0; }
  }
  // 顿挫 / 落地 弹簧
  me.punchV += (-260 * me.punch - 22 * me.punchV) * dt; me.punch += me.punchV * dt;
  me.punchR *= Math.exp(-dt * 14);
  me.landV += (-170 * me.landDip - 16 * me.landV) * dt; me.landDip += me.landV * dt;
  // 走路 / 冲刺时镜头上下晃
  const hs = me.onGround && me.slideT <= 0 ? Math.hypot(me.vel.x, me.vel.z) : 0;
  const bobAmp = clamp(hs / 5, 0, 1.4) * (0.006 + me.sprintT * 0.016) * (1 - me.adsT * 0.8);
  me.camBob += (Math.sin(me.bob * 2) * bobAmp - me.camBob) * Math.min(1, dt * 20);
  const strafe = me.vel.x * Math.cos(me.yaw) - me.vel.z * Math.sin(me.yaw);
  const rollT = -strafe * 0.0035 + (me.slideT > 0 ? 0.06 : 0) + Math.cos(me.bob) * bobAmp * 0.6;
  me.roll += (rollT - me.roll) * Math.min(1, dt * 8);
  const eye = EYE + (EYE_CROUCH - EYE) * me.crouchT - (me.slideT > 0 ? 0.12 : 0);
  const shk = clamp(settings.camShake ?? 1, 0, 1); // C1：设置里的“镜头晃动”（晕 3D 调小）；只影响画面，子弹走瞄准方向不受影响
  camera.position.set(me.pos.x, me.pos.y + eye + (me.camBob + me.landDip * 0.12) * shk, me.pos.z);
  const ck = shk * (1 - me.adsT); // 换弹 / 掏枪 / 检视时镜头跟着动作轻微晃（relLayer）
  camera.rotation.set(clamp(me.pitch + me.recP, -1.55, 1.55) + me.punch * shk + ((FP.cmX || 0) + (FP.cmP || 0)) * ck, me.yaw + me.recY + (FP.cmY || 0) * ck, (me.roll + me.punchR) * shk + ((FP.cmZ || 0) + (FP.cmR || 0)) * ck);
  if (!me.alive) { camera.position.y = me.pos.y + 0.4; camera.rotation.z = 0.4; }
  // 开镜：按武器的开镜时间匀速推进，再做缓入缓出
  updateHoldAds();
  if (me.ads && !me.wasAds) { me.zoomLv = performance.now() / 1000 < (me.resumeZoomAt || 0) ? 2 : 1; me.zoomF = me.zoomLv - 1; } // 重新开镜从一档开始（二档刚开过枪的话直接回二档）
  me.wasAds = me.ads;
  me.zoomF = (me.zoomF || 0) + ((me.zoomLv === 2 ? 1 : 0) - (me.zoomF || 0)) * Math.min(1, dt * 60); // 一档↔二档：约 30 毫秒切完，几乎没有延迟
  me.adsLin = clamp((me.adsLin || 0) + (me.ads ? 1 : -1) * dt / w.adsTime, 0, 1);
  me.adsT = me.adsLin * me.adsLin * (3 - 2 * me.adsLin);
  const baseFov = settings.fov;
  const targetFov = baseFov + (adsFovOf(w) - baseFov) * me.adsT + 7 * me.sprintT * (1 - me.adsT) + (me.slideT > 0 ? 5 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.01) { camera.fov = targetFov; camera.updateProjectionMatrix(); }

  Sound.listener(camera.position, new V3(0, 0, -1).applyQuaternion(camera.quaternion));
  updateCasings(dt);
  if (FP.ready) { updateViewmodel(dt); return; }
  // 第一人称枪（模型没加载完时的简易版）
  vmGuns.forEach((g, i) => (g.visible = i === me.weapon));
  const bobAmt = me.onGround ? clamp(hs / 5, 0, 1) : 0.2;
  me.recoil = Math.max(0, me.recoil - dt * 10);
  const adsPos = new V3(0, -0.1, -0.5);
  const p = VM_BASE.clone().lerp(adsPos, w.scope ? 0 : me.adsT);
  p.x += Math.sin(me.bob) * 0.012 * bobAmt;
  p.y += Math.abs(Math.cos(me.bob)) * 0.01 * bobAmt - me.crouchT * 0.01;
  p.z += me.recoil * 0.05;
  let rotX = me.recoil * 0.08, dip = 0;
  if (now < me.reloadUntil) { const t = 1 - (me.reloadUntil - now) / w.reload; dip = Math.sin(t * Math.PI) * 0.35; }
  if (now < me.switchUntil) dip = Math.max(dip, (me.switchUntil - now) / 0.55 * 0.6);
  p.y -= dip * 0.4;
  viewmodel.position.copy(p);
  viewmodel.rotation.set(rotX - dip, 0.05 * (1 - me.adsT), dip * 0.4);
  viewmodel.visible = me.alive && !scopeReady(w);
  vmFlash.position.set(0, 0.015, w.scope ? -0.8 : -0.66);
  if (vmFlash.visible && now > flashUntil) vmFlash.visible = false;
  vmFlash.material.rotation = Math.random() * 6;
}

let lastFrameAt = 0;
function loop() {
  requestAnimationFrame(loop);
  frame(true);
}
// 窗口被遮挡/最小化时浏览器会暂停 requestAnimationFrame，用定时器兜底，保证联机同步不中断
setInterval(() => { if (performance.now() - lastFrameAt > 120) frame(false); }, 50);
function frame(draw) {
  lastFrameAt = performance.now();
  const raw = clock.getDelta(), dt = Math.min(raw, 0.05);
  if (deploying) return;
  if (!G.running && !window.__ddCam) {
    if (draw && ARM.open) armRender();
    return;
  }
  elapsed += dt; _waterDt += dt;
  if (draw && G.running) { tickAutoQuality(raw); tickDynRes(raw); }
  seaUniforms.uTime.value = elapsed;
  if(draw)riverMotion?.update(elapsed,wx.cur,settings.quality);
  if (G.running) {
    updateCountdown();
    updatePlayer(dt);
    if (G.mode === 'practice') updateBot(dt);
    else if (G.mode === 'range') updateRange(dt);
    updateRegen(dt);
    updateOpponent(dt);
    if (hitDbg.on || (hitDbg.mesh && hitDbg.mesh.visible)) updateHitDebug();
    updateCamera(dt);
    kcTick(dt);
    updateScope(dt);
    // 等对手插值、镜头和回放更新完，再投影这一帧的名牌。
    if (draw) updateEnemyMark(dt);
    if (G.mode === 'online' && duel.readyAt && draw)
      duel.maxFrameMs = Math.max(duel.maxFrameMs, Math.round(raw * 1000));
    netTick(dt);
    updateFx(dt);
    updateBarrelSmoke(dt);
    updateNades(dt);
    updateNadePreview();
    updateHud();
  }
  if (draw && window.__ddCam) { camera.position.set(...window.__ddCam.p); camera.lookAt(...window.__ddCam.l); FP.root.visible = false; }
  updateWeather(dt);
  if (settings.showFps && draw) updateFps(dt);
  if (!draw) return;
  updateVMLight(dt);
  renderFrame();
}

// =====================================================================
// 菜单逻辑
// =====================================================================
const panels = ['pMain', 'pWait', 'pPause', 'pNet'];
function showPanel(id) {
  $('menu').classList.toggle('hidden', !id);
  for (const p of panels) $(p).classList.toggle('hidden', p !== id);
}
// =====================================================================
// 靶场：甲板中间的掩体全部撤掉，变成一条 60 米的靶道
//   · 左边 10 米处一面弹痕墙（练压枪：打一梭子看弹道，Backspace 清空）
//   · 右边 10 / 15 / 20 / 30 / 40 / 50 米各一个假人靶，判定框和真人完全一样，打倒后 1.2 秒再立起来
//   · Enter：反应练习——30 个靶子一个一个随机弹出（后一半会横移），统计击杀用时、命中率、爆头率
//   · Z / X：换上一把 / 下一把枪（所有枪都能试），子弹和投掷物无限
// =====================================================================
const RANGE_ORIGIN = new V3(140, 0, 0); // 靶场楼板中心（20×70 米，x ∈ [130,150]，z ∈ [-35,35]，顶面 y = 0），只在靶场模式里存在，不属于 LAYOUT / 寻路
const RANGE = { solids: [], built: false, group: null, wall: null, wallSolid: null, dummies: [], drill: null, nums: [], shots: 0, hits: 0, heads: 0, best: null };
const RANGE_LINE = -24;                 // 射击线（z；靶子在 RANGE_LINE + d）
const RANGE_SPOTS = [[-2, 10], [-7, 15], [1, 20], [-4.5, 30], [3, 40], [-8, 50]]; // [x, 离射击线多远]（面朝靶道时 -x 在右手边）
const dummyMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd2, roughness: 0.55, metalness: 0.1 });
const dummyHeadMat = new THREE.MeshStandardMaterial({ color: 0xe0773a, roughness: 0.5, metalness: 0.05 });
const dummyStandMat = new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.6, metalness: 0.6 });
function makeDummy() {
  const root = new THREE.Group(), pivot = new THREE.Group(); root.add(pivot);
  const h = H_STAND, headY = h - 0.14, mats = [dummyMat.clone(), dummyHeadMat.clone()];
  const add = (geo, mat, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = true; m.receiveShadow = true; pivot.add(m); return m; };
  const leg = new THREE.CapsuleGeometry(0.085, h * 0.5 - 0.2, 4, 10);
  add(leg, mats[0], -0.11, h * 0.25 + 0.03, 0); add(leg, mats[0], 0.11, h * 0.25 + 0.03, 0);
  add(new THREE.CapsuleGeometry(0.2, headY - 0.14 - h * 0.5 - 0.3, 4, 12), mats[0], 0, (h * 0.5 + headY - 0.14) / 2 + 0.02, 0).scale.set(1.15, 1, 0.75); // 躯干
  const arm = new THREE.CapsuleGeometry(0.06, 0.55, 4, 8);
  add(arm, mats[0], -0.3, 1.12, 0, 0, 0.12); add(arm, mats[0], 0.3, 1.12, 0, 0, -0.12);
  add(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), mats[0], 0, headY - 0.17, 0); // 脖子
  add(new THREE.SphereGeometry(0.15, 20, 14), mats[1], 0, headY, 0).scale.set(1, 1.12, 1);
  // 底座（不跟着倒）
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 20), dummyStandMat); base.position.y = 0.03; base.receiveShadow = true; root.add(base);
  return { root, pivot, mats, pos: new V3(), base: new V3(), hp: 100, state: 'up', t: 0, fall: 0, flash: 0, strafe: 0, phase: 0 };
}
function buildRange() {
  if (RANGE.built) return;
  RANGE.built = true;
  const g = RANGE.group = new THREE.Group(); scene.add(g);
  // 弹痕墙：6 × 3.2 米的钢板，25 厘米一格的网格 + 中间红点（离地 1.5 米）+ 两圈参考环
  const W = 6, Hh = 3.2, cx = RANGE_ORIGIN.x + 6.5, z = RANGE_LINE + 10; // +x：面朝靶道时在左手边
  const tex = canvasTex(1200, 640, (c, w, hh) => {
    const k = w / W;
    c.fillStyle = '#3b4146'; c.fillRect(0, 0, w, hh);
    for (let i = 0; i <= W * 4; i++) { c.fillStyle = i % 4 ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.22)'; c.fillRect(i * k / 4 - 1, 0, 2, hh); }
    for (let i = 0; i <= Hh * 4; i++) { c.fillStyle = i % 4 ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.22)'; c.fillRect(0, hh - i * k / 4 - 1, w, 2); }
    const ax = w / 2, ay = hh - 1.5 * k;
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 3;
    for (const r of [0.25, 0.5]) { c.beginPath(); c.arc(ax, ay, r * k, 0, Math.PI * 2); c.stroke(); }
    c.fillStyle = '#ff3b2e'; c.beginPath(); c.arc(ax, ay, 0.045 * k, 0, Math.PI * 2); c.fill();
    c.font = 'bold 34px Arial'; c.fillStyle = 'rgba(255,255,255,.5)'; c.fillText('10 m · 压枪练习 · Backspace 清空弹痕', 24, 50);
  });
  const plate = new THREE.Mesh(new THREE.BoxGeometry(W, Hh, 0.2), [dummyStandMat, dummyStandMat, dummyStandMat, dummyStandMat, dummyStandMat, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, metalness: 0.25 })]);
  // BoxGeometry 第 5 个面是 +z、第 6 个是 -z（朝射击线）
  plate.position.set(cx, Hh / 2, z); plate.castShadow = plate.receiveShadow = true; g.add(plate);
  for (const dx of [-W / 2 - 0.08, W / 2 + 0.08]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, Hh + 0.2, 0.3), dummyStandMat); p.position.set(cx + dx, (Hh + 0.2) / 2, z + 0.05); p.castShadow = true; g.add(p); }
  RANGE.wallSolid = new THREE.Box3(new V3(cx - W / 2 - 0.15, 0, z - 0.1), new V3(cx + W / 2 + 0.15, Hh + 0.2, z + 0.2)); // 没有 surf：子弹打不穿
  // 楼板：顶面 y = 0，灰盒子网格贴图；四周 1.2 米矮墙（外观）+ 加高的碰撞墙，防止走出去掉下去
  const O = RANGE_ORIGIN, SX = 20, SZ = 70;
  const gt = gridTex('#a2a4a6', '#7e8082'); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(SX, SZ);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(SX, SZ), new THREE.MeshStandardMaterial({ map: gt, roughness: 0.92, metalness: 0 }));
  top.rotation.x = -Math.PI / 2; top.position.set(O.x, 0, O.z); top.receiveShadow = true; g.add(top);
  const body = new THREE.Mesh(new THREE.BoxGeometry(SX, 1, SZ), new THREE.MeshStandardMaterial({ color: 0x74777a, roughness: 0.95 }));
  body.position.set(O.x, -0.505, O.z); g.add(body);
  const parMat = new THREE.MeshStandardMaterial({ color: 0x8e9194, roughness: 0.9 });
  const wall = (x0, z0, x1, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 1.2, z1 - z0), parMat); m.position.set((x0 + x1) / 2, 0.6, (z0 + z1) / 2); m.castShadow = m.receiveShadow = true; g.add(m);
    RANGE.solids.push(new THREE.Box3(new V3(x0, 0, z0), new V3(x1, 4, z1)));
  };
  wall(O.x - SX / 2, O.z - SZ / 2, O.x + SX / 2, O.z - SZ / 2 + 0.3); wall(O.x - SX / 2, O.z + SZ / 2 - 0.3, O.x + SX / 2, O.z + SZ / 2);
  wall(O.x - SX / 2, O.z - SZ / 2, O.x - SX / 2 + 0.3, O.z + SZ / 2); wall(O.x + SX / 2 - 0.3, O.z - SZ / 2, O.x + SX / 2, O.z + SZ / 2);
  RANGE.solids.push(new THREE.Box3(new V3(O.x - SX / 2, -1, O.z - SZ / 2), new V3(O.x + SX / 2, 0, O.z + SZ / 2)), RANGE.wallSolid);
  // 假人靶
  for (const [x, d] of RANGE_SPOTS) {
    const t = makeDummy(); t.base.set(RANGE_ORIGIN.x + x, 0, RANGE_ORIGIN.z + RANGE_LINE + d); t.pos.copy(t.base); t.dist = d;
    t.root.position.copy(t.pos); t.root.rotation.y = Math.PI; g.add(t.root); RANGE.dummies.push(t);
    // 地上的距离牌
    const lab = canvasTex(256, 96, (c, w, hh) => { c.fillStyle = 'rgba(20,24,28,.85)'; c.fillRect(0, 0, w, hh); c.fillStyle = '#f2b134'; c.font = 'bold 60px Arial'; c.textAlign = 'center'; c.fillText(d + ' m', w / 2, 70); });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.3), new THREE.MeshBasicMaterial({ map: lab, transparent: true }));
    sign.rotation.x = -Math.PI / 2; sign.rotation.z = Math.PI; sign.position.set(RANGE_ORIGIN.x + x, 0.01, RANGE_ORIGIN.z + RANGE_LINE + d - 0.7); g.add(sign);
  }
  RANGE.drillDummy = makeDummy(); RANGE.drillDummy.root.rotation.y = Math.PI; RANGE.drillDummy.root.visible = false; g.add(RANGE.drillDummy.root);
  try { RANGE.best = JSON.parse(localStorage.getItem('dd_range_best') || 'null'); } catch (e) { RANGE.best = null; }
}
function rangeEnter() {
  buildRange();
  setArena(false);   // 显示靶场楼板并加入碰撞
  for (const t of RANGE.dummies) { t.state = 'up'; t.hp = 100; t.fall = 0; t.root.visible = true; }
  RANGE.drill = null; RANGE.drillDummy.root.visible = false;
  RANGE.shots = RANGE.hits = RANGE.heads = 0;
  rangeClearHoles();
  $('rangeHud').classList.remove('hidden'); $('rangeRes').classList.add('hidden');
  rangeHudUpdate();
}
function rangeExit() {
  if (!RANGE.built) return;
  RANGE.drill = null;
  for (const n of RANGE.nums) n.el.remove(); RANGE.nums.length = 0;
  rangeClearHoles();
  setArena(true);   // 藏起靶场楼板并移除碰撞
  $('rangeHud').classList.add('hidden'); $('rangeRes').classList.add('hidden');
}
function rangeClearHoles() { for (const d of decals) scene.remove(d); decals.length = 0; }
// 当前能打的靶子（站着的）
function rangeTargets() { const a = RANGE.dummies.filter((t) => t.state === 'up' && t.root.visible); if (RANGE.drill && RANGE.drillDummy.state === 'up') a.push(RANGE.drillDummy); return a; }
function rangeRay(origin, dir) {
  ray.set(origin, dir);
  let best = null;
  const h = H_STAND;
  for (const t of rangeTargets()) {
    const p = t.pos, headY = p.y + h - 0.14;
    const test = (pt, part) => { if (pt) { const d = pt.distanceTo(origin); if (!best || d < best.dist) best = { dist: d, part, t }; } };
    test(ray.intersectSphere(new THREE.Sphere(new V3(p.x, headY, p.z), 0.17), new V3()), 'head');
    test(ray.intersectBox(new THREE.Box3(new V3(p.x - 0.27, p.y + h * 0.5, p.z - 0.27), new V3(p.x + 0.27, headY - 0.14, p.z + 0.27)), new V3()), 'body');
    test(ray.intersectBox(new THREE.Box3(new V3(p.x - 0.22, p.y, p.z - 0.22), new V3(p.x + 0.22, p.y + h * 0.5, p.z + 0.22)), new V3()), 'legs');
  }
  return best;
}
function rangeHit(t, dmg, part, wi, pen) {
  RANGE.hits++; if (part === 'head') RANGE.heads++;
  t.hp -= dmg; t.flash = 1;
  showHitmarker(part === 'head', pen);
  Sound.rr(part === 'head' ? 'head' : 'hit', { vol: part === 'head' ? 0.75 : 0.6 }, part === 'head' ? 'head' : 'hit'); // 和命中标记同一帧响
  rangeNum(t, dmg, part);
  if (t.hp <= 0) {
    t.state = 'down'; t.t = 0;
    showHitmarker('kill'); Sound.play('kill', { vol: 0.6 });
    if (part === 'head') Sound.play('headshot', { vol: 0.7 });
    if (RANGE.drill && t === RANGE.drillDummy) rangeDrillKill(part === 'head');
  }
  rangeHudUpdate();
}
// 飘出来的伤害数字（爆头黄色）
function rangeNum(t, dmg, part) {
  const el = document.createElement('div'); el.className = 'rnum' + (part === 'head' ? ' h' : '');
  el.textContent = dmg; $('rangeNums').appendChild(el);
  RANGE.nums.push({ el, p: new V3(t.pos.x + rand(-0.15, 0.15), t.pos.y + (part === 'head' ? 1.9 : part === 'body' ? 1.4 : 0.8), t.pos.z), t: 0 });
  if (RANGE.nums.length > 14) RANGE.nums.shift().el.remove();
}
function rangeDrillStart() {
  if (RANGE.drill) { rangeDrillEnd(true); return; }
  $('rangeRes').classList.add('hidden');
  for (const t of RANGE.dummies) { t.state = 'down'; t.t = 0; }
  RANGE.drill = { n: 0, total: 30, times: [], heads: 0, missed: 0, shots0: RANGE.shots, hits0: RANGE.hits, wait: 1.2, live: false };
  centerMsg('反应练习', '30 个靶子随机弹出，越快打倒越好 · 再按 Enter 结束', 1600);
}
function rangeDrillNext() {
  const D = RANGE.drill, t = RANGE.drillDummy;
  if (D.n >= D.total) { rangeDrillEnd(false); return; }
  D.n++;
  let x, d;
  for (let k = 0; k < 20; k++) { d = rand(8, 45); x = rand(-9, 8.5); if (!(Math.abs(d - 10) < 1.6 && x > 2)) break; } // 别刷在弹痕墙后面
  t.base.set(RANGE_ORIGIN.x + x, 0, RANGE_ORIGIN.z + RANGE_LINE + d); t.pos.copy(t.base); t.hp = 100; t.state = 'up'; t.fall = 1; t.t = 0; t.flash = 0;
  t.strafe = D.n > D.total / 2 ? rand(1.2, 2.6) * (Math.random() < 0.5 ? -1 : 1) : 0; t.phase = Math.random() * 6;
  t.root.visible = true; t.root.position.copy(t.pos);
  D.live = true; D.upAt = null; D.timeout = 3.2;
  Sound.play('sw_clack', { vol: 0.35, pos: t.pos.clone(), ref: 6 });
}
function rangeDrillKill(head) {
  const D = RANGE.drill; if (!D || !D.live) return;
  D.live = false; D.times.push(D.upAt == null ? 0 : performance.now() / 1000 - D.upAt); if (head) D.heads++;
  D.wait = rand(0.45, 1.1);
}
function rangeDrillEnd(aborted) {
  const D = RANGE.drill; RANGE.drill = null;
  RANGE.drillDummy.state = 'down'; rangeHudUpdate();
  for (const t of RANGE.dummies) { t.state = 'down'; t.t = 0.6; } // 0.6 秒后静态靶陆续立起来
  if (!D || aborted && D.times.length === 0) { centerMsg('', '', 0); return; }
  const n = D.times.length, avg = n ? D.times.reduce((a, b) => a + b, 0) / n : 0, fast = n ? Math.min(...D.times) : 0;
  const shots = RANGE.shots - D.shots0, hits = RANGE.hits - D.hits0;
  const res = { avg, fast, n, total: D.n, missed: D.missed, acc: shots ? hits / shots : 0, hs: n ? D.heads / n : 0 };
  const isBest = !aborted && n >= D.total * 0.6 && (!RANGE.best || avg < RANGE.best.avg);
  if (isBest) { RANGE.best = { avg, hs: res.hs, acc: res.acc }; try { localStorage.setItem('dd_range_best', JSON.stringify(RANGE.best)); } catch (e) {} }
  const f = (v) => v.toFixed(2) + ' 秒', pc = (v) => Math.round(v * 100) + '%';
  $('rangeRes').innerHTML = `<div class="rt">${aborted ? '反应练习（中途结束）' : '反应练习完成'}${isBest ? ' <b>新纪录！</b>' : ''}</div>
    <div class="rg"><div><b>${n ? f(avg) : '-'}</b><span>平均击杀用时</span></div><div><b>${n ? f(fast) : '-'}</b><span>最快</span></div>
    <div><b>${n} / ${D.n}</b><span>打倒 / 出现</span></div><div><b>${pc(res.acc)}</b><span>命中率</span></div><div><b>${pc(res.hs)}</b><span>爆头击杀</span></div>
    <div><b>${RANGE.best ? f(RANGE.best.avg) : '-'}</b><span>最好成绩</span></div></div>
    <div class="rn">按 Enter 再来一次 · 3 秒没打倒算漏掉 · 后一半的靶子会横着走</div>`;
  $('rangeRes').classList.remove('hidden');
  clearTimeout(RANGE.resTimer); RANGE.resTimer = setTimeout(() => $('rangeRes').classList.add('hidden'), 8000);
}
function rangeHudUpdate() {
  const w = WEAPONS[me.weapon] || WEAPONS[0];
  const acc = RANGE.shots ? Math.round(RANGE.hits / RANGE.shots * 100) + '%' : '-';
  const D = RANGE.drill;
  $('rangeHud').innerHTML = `<div class="rh1">靶场 · <b>${esc(w.name)}</b>${D ? ` · 反应练习 <b>${D.n} / ${D.total}</b>` : ''}</div>
    <div class="rh2">开枪 ${RANGE.shots} · 命中率 ${acc} · 爆头 ${RANGE.heads}</div>
    <div class="rh3"><kbd>Z</kbd><kbd>X</kbd> 换枪 · <kbd>Enter</kbd> ${D ? '结束练习' : '反应练习'} · <kbd>Backspace</kbd> 清空弹痕 · <kbd>Esc</kbd> 菜单</div>`;
}
// 所有能开火的枪按顺序轮换（主武器换主武器槽，手枪换副武器槽）
const RANGE_GUNS = [0, 7, 1, 3, 8, 4];
function rangeCycle(step) {
  const i = RANGE_GUNS.indexOf(me.weapon);
  const wi = RANGE_GUNS[(i + step + RANGE_GUNS.length) % RANGE_GUNS.length];
  if (WEAPONS[wi].secondary) me.secondary = wi; else me.primary = wi;
  switchWeapon(wi);
  setTimeout(rangeHudUpdate, 0);
}
function updateRange(dt) {
  if (!RANGE.built) return;
  // 子弹、投掷物无限
  for (let i = 0; i < me.ammo.length; i++) if (me.ammo[i].reserve < WEAPONS[i].reserve) me.ammo[i].reserve = WEAPONS[i].reserve;
  if (me.nades) { me.nades.frag = Math.max(me.nades.frag, 1); me.nades.flash = Math.max(me.nades.flash, 1); }
  const all = RANGE.dummies.concat(RANGE.drill || RANGE.drillDummy.root.visible ? [RANGE.drillDummy] : []);
  for (const t of all) {
    t.t += dt;
    if (t.state === 'down') {
      t.fall = Math.min(1, t.fall + dt * 5);
      if (t === RANGE.drillDummy) { if (t.fall >= 1 && t.t > 0.5 && !RANGE.drill) t.root.visible = false; }
      else if (!RANGE.drill && t.t > 1.2) { t.state = 'up'; t.hp = 100; } // 静态靶：打倒 1.2 秒后立起来
    } else t.fall = Math.max(0, t.fall - dt * 4.5);
    if (t.strafe) { t.pos.x = clamp(t.base.x + Math.sin(t.t * Math.abs(t.strafe) / 1.6 + t.phase) * 2.6, RANGE_ORIGIN.x - 9, RANGE_ORIGIN.x + 9); }
    t.root.position.copy(t.pos);
    t.pivot.rotation.x = -t.fall * Math.PI / 2 * 0.96; // 往后倒（远离射击线）
    t.flash = Math.max(0, t.flash - dt * 7);
    for (const m of t.mats) { m.emissive.setRGB(t.flash * 0.9, t.flash * 0.25, t.flash * 0.1); }
  }
  // 反应练习的节奏
  const D = RANGE.drill;
  if (D) {
    const t = RANGE.drillDummy;
    if (D.live) {
      if (D.upAt == null && t.fall < 0.15) D.upAt = performance.now() / 1000; // 完全立起来才开始计时
      if (D.upAt != null && performance.now() / 1000 - D.upAt > D.timeout) { D.live = false; D.missed++; t.state = 'down'; t.t = 0; D.wait = 0.6; rangeHudUpdate(); }
    } else if ((D.wait -= dt) <= 0) { rangeDrillNext(); rangeHudUpdate(); }
  }
  // 伤害数字往上飘、淡出
  for (let i = RANGE.nums.length - 1; i >= 0; i--) {
    const n = RANGE.nums[i]; n.t += dt;
    if (n.t > 0.9) { n.el.remove(); RANGE.nums.splice(i, 1); continue; }
    const v = n.p.clone(); v.y += n.t * 0.5; v.project(camera);
    if (v.z > 1) { n.el.style.opacity = 0; continue; }
    n.el.style.transform = `translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -50%) scale(${1 + Math.max(0, 0.25 - n.t)})`;
    n.el.style.opacity = n.t < 0.6 ? 1 : 1 - (n.t - 0.6) / 0.3;
  }
}

// 1.8.0：水乡只有练习模式——联机（开房 / 加入 / 直连）、靶场按钮灰掉并提示。busy(false)、网络检测结束都会把按钮全打开，所以那两处再锁一遍；
// startGame 也挡一道（不靠按钮状态）
let deploying = false;
const nextPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
function stageLoad(name, fraction) {
  $('deployStatus').textContent = name;
  $('deployBar').style.transform = 'scaleX(' + fraction + ')';
}
function failLoad(error) {
  console.error(error);
  $('deploy').hidden = false;
  $('deployRetry').hidden = false;
  stageLoad('场景未能载入，请重新加载', 0);
}
async function startGame(mode, team) {
  if (deploying || G.running || !$('deployRetry').hidden) return;
  deploying = true;
  $('deployMode').textContent = mode === 'range' ? 'TRAINING   /   靶场' : mode === 'practice' ? 'SUZHOU   /   练习模式' : 'SUZHOU   /   双人对战';
  $('deployName').textContent = mode === 'range' ? '射击训练场' : MAP.name;
  $('deploy').hidden = false;
  $('menu').inert = true;
  try {
    stageLoad('正在载入街巷与河道', .18);
    await nextPaint();
    await sceneReady;
    stageLoad('正在准备角色与枪械', .46);
    await modelsReady;
    stageLoad('正在准备光照与倒影', .72);
    await assetsReady;
    await nextPaint();
    setupMatch(mode, team);
    await new Promise(resolve => loadSky(wx.cur.sky, resolve));
    stageLoad('正在准备第一人称视角', .88);
    await nextPaint();
    updateCamera(0.016);
    updateVMLight(.016);
    renderFrame();
    performance.mark('match-drawn');
    stageLoad('准备就绪', 1);
    await nextPaint();
    performance.mark('match-visible');
    clock.getDelta();
    $('menu').inert = false;
    $('deploy').hidden = true;
    deploying = false;
    showPanel(null);
    if (document.hasFocus() && navigator.userActivation.isActive) requestLock();
    finishEntry(mode);
  } catch (error) { failLoad(error); }
}
function setupMatch(mode, team) {
  sunCache.mode=null;
  G.mode = mode; G.myTeam = team; G.running = true;
  me.streak = 0;
  if (mode === 'range') applyWeather(pickWeather()); // 靶场：天际线跟主图一样用蓝调（设计 §5.4），轮船图固定晴天
  else if (mode === 'practice' || net.isHost) {
    applyWeather(pickWeather());
    if (mode === 'online' && net.connected) net.send({ t: 'wx', w: wx.idx }); // 对手先连进来、房主后点进入时补发
  }
  G.score.me = G.score.op = 0; G.matchOver = false; G.ping = null;
  G.goal = mode === 'online' && G.remoteGoal ? G.remoteGoal : settings.goal;
  G.regen = mode === 'online' && G.remoteRegen != null ? G.remoteRegen : settings.regen;
  G.mpMe = G.mpOp = false; G.wantAgain = G.opAgain = false; G.freezeUntil = 0; hideCountdown();
  resetStats(); $('results').classList.add('hidden');
  clearRoundEffects();
  op.team = team === 'A' ? 'B' : 'A';
  if (mode === 'practice') op.char = pickBotChar();
  ensureOpModel();
  op.snaps.length = 0; op.clockOff = null; op.poseCrouch = null;
  if (mode === 'practice') { op.present = true; G.opName = botLabel(); bot.lastSeen.set(0, 0, 0); respawnBot(); op.model.root.visible = true; }
  else if (mode === 'range') { op.present = false; op.alive = false; op.model.root.visible = false; }
  else { G.opName = G.opName === botLabel() ? '对手' : G.opName; op.present = net.connected && !duel.entry; op.model.root.visible = op.present; }
  $('goal').textContent = G.goal;
  $('hud').classList.remove('hidden');
  $('score').style.display = mode === 'range' ? 'none' : '';
  if (mode === 'range') rangeEnter(); else rangeExit();
  updateNames();
  respawnMe();
}
function finishEntry(mode) {
  if (mode === 'practice') startCountdown();
  else if (mode === 'range') centerMsg('靶场', '左边弹痕墙练压枪 · 右边 10~50 米的靶子 · Enter 开始反应练习', 2600);
  else if (net.connected) syncEntry();
  if (!settings.seenKeys) toggleKeyHint(true, true);
}
function leaveGame() {
  if (duel.entry) centerMsg('', '', 0);
  duel.entry = null;
  waterSurf?.strikes?.clear();
  cancelMelee();
  if (glintSpr) glintSpr.visible = false;
  clearRoundEffects();
  clearReplay();
  if (G.mode === 'range') rangeExit();
  G.running = false; G.mode = 'none';
  _waterDt = 0;
  updateDamageHud(performance.now()/1000);
  G.freezeUntil = 0; hideCountdown(); G.wantAgain = G.opAgain = false; G.remoteGoal = null; G.matchOver = false;
  $('results').classList.add('hidden'); toggleKeyHint(false);
  net.close();
  op.present = false;
  if (op.model) op.model.root.visible = false;
  $('hud').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  showPanel('pMain');
}
// 首次只提示基本操作，主动查看时展开完整键位。
let keyHintOn = false;
function toggleKeyHint(on, quick = false) {
  keyHintOn = on;
  const panel = $('keyhint');
  panel.classList.toggle('quick', on && quick);
  panel.classList.toggle('on', on);
  if (!keyHintOn && G.running && !settings.seenKeys) { settings.seenKeys = true; saveSettings(); }
}
function showPause() {
  releaseCombatInput();
  $('pauseNotice').textContent = G.mode === 'range' ? '靶场计时继续' : '对局不会暂停，你仍会受到伤害';
  updatePauseInfo(); buildFeelLab(); showPanel('pPause');
  $('pPause').scrollTop = 0;
}
// ---------- 手感实验室：暂停菜单里实时调参（只在练习 / 靶场；联机时藏起来，免得两边手感不一样）----------
// 改的是本次运行里的数值，不存档；调满意了点“复制数值”，把那段文字发给我就能写进游戏
const FEEL = { acc: 13, dec: 17, spd: 1, spread: 1 };
const FEEL_DEF = { ...FEEL };
const WEAP_DEF = WEAPONS.map((w) => ({ rpm: w.rpm, spread: w.spread, adsTime: w.adsTime, sprintOut: w.sprintOut, rec: w.rec ? { ...w.rec } : null }));
function buildFeelLab() {
  const box = $('feelLab'), ed = $('feelEd'); if (!box || !ed) return;
  box.classList.toggle('hidden', G.mode === 'online');
  if (G.mode === 'online') return;
  const wi = me.weapon, w = WEAPONS[wi], D = WEAP_DEF[wi];
  ed.innerHTML = '';
  const row = (label, get, set, min, max, step, fmt = (v) => v) => {
    const r = document.createElement('div'); r.className = 'fl';
    const id = 'fl_' + label.replace(/\W/g, '') + ed.children.length;
    r.innerHTML = `<label for="${id}">${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}"><output></output>`;
    const inp = r.querySelector('input'), out = r.querySelector('output');
    inp.value = get(); out.textContent = fmt(+inp.value);
    inp.addEventListener('input', () => { set(+inp.value); out.textContent = fmt(+inp.value); });
    ed.appendChild(r);
  };
  const h = (t) => { const e = document.createElement('h4'); e.textContent = t; ed.appendChild(e); };
  const pct = (v) => Math.round(v * 100) + '%';
  if (!w.melee) {
    h('当前武器：' + (W_CLASS[wi] || w.name || ''));
    row('射速（发/分）', () => w.rpm, (v) => { w.rpm = v; }, Math.round(D.rpm * 0.5), Math.round(D.rpm * 1.5), 5);
    if (w.scope) {
      row('盲狙散布', () => w.spread, (v) => { w.spread = v; }, 0.01, 0.13, 0.005, (v) => v.toFixed(3));
      row('开镜时间', () => w.adsTime, (v) => { w.adsTime = v; }, 0.04, 0.3, 0.01, (v) => v.toFixed(2) + ' 秒');
    }
    if (!w.scope) row('冲刺后多久能开火', () => w.sprintOut ?? SPRINT_OUT, (v) => { w.sprintOut = v; }, 0.06, 0.4, 0.01, (v) => v.toFixed(2) + ' 秒');
    if (w.rec && D.rec) {
      row('上跳', () => w.rec.up / D.rec.up, (v) => { w.rec.up = D.rec.up * v; w.rec.upLate = D.rec.upLate * v; }, 0, 2.5, 0.05, pct);
      row('左右摆', () => w.rec.side / D.rec.side, (v) => { w.rec.side = D.rec.side * v; w.rec.rand = D.rec.rand * v; }, 0, 2.5, 0.05, pct);
      row('松手回落', () => w.rec.recover, (v) => { w.rec.recover = v; }, 0, 1, 0.01, pct);
      row('镜头顿挫', () => w.rec.punch / D.rec.punch, (v) => { w.rec.punch = D.rec.punch * v; }, 0, 3, 0.05, pct);
    }
  }
  h('全部武器');
  row('散布', () => FEEL.spread, (v) => { FEEL.spread = v; }, 0.3, 2, 0.05, pct);
  h('移动');
  row('移动速度', () => FEEL.spd, (v) => { FEEL.spd = v; }, 0.8, 1.25, 0.01, pct);
  row('起步加速', () => FEEL.acc, (v) => { FEEL.acc = v; }, 5, 30, 0.5);
  row('松键刹车', () => FEEL.dec, (v) => { FEEL.dec = v; }, 5, 30, 0.5);
  const dbg = document.createElement('label'); dbg.className = 'chk'; dbg.innerHTML = '<input type="checkbox" id="flHit"> 显示对手命中框（黄 = 身体，红 = 头，蓝 = 腿）';
  ed.appendChild(dbg); const cb = dbg.querySelector('input'); cb.checked = hitDbg.on; cb.addEventListener('change', () => { hitDbg.on = cb.checked; });
  const btns = document.createElement('div'); btns.className = 'flBtns';
  btns.innerHTML = '<button id="flCopy">复制数值</button><button id="flReset">恢复默认</button>';
  ed.appendChild(btns);
  btns.querySelector('#flCopy').addEventListener('click', () => {
    const changed = {};
    WEAPONS.forEach((x, i) => { const d0 = WEAP_DEF[i]; if (!x.rec || !d0.rec) return; const c = {}; if (x.rpm !== d0.rpm) c.rpm = x.rpm; if (x.sprintOut !== d0.sprintOut) c.冲刺后开火 = x.sprintOut; if (x.scope) { if (x.spread !== d0.spread) c.盲狙散布 = x.spread; if (x.adsTime !== d0.adsTime) c.开镜时间 = x.adsTime; } for (const k in x.rec) if (Math.abs(x.rec[k] - d0.rec[k]) > 1e-9) c[k] = +x.rec[k].toFixed(5); if (Object.keys(c).length) changed[W_CLASS[i] || x.id] = c; });
    for (const k in FEEL) if (FEEL[k] !== FEEL_DEF[k]) (changed['移动 / 散布'] = changed['移动 / 散布'] || {})[k] = FEEL[k];
    const txt = 'Schow Fire 手感数值：' + JSON.stringify(changed);
    const done = () => toast('已复制，发给我就能写进游戏', 3000);
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(done).catch(() => { toast(txt, 12000); });
  });
  btns.querySelector('#flReset').addEventListener('click', () => {
    Object.assign(FEEL, FEEL_DEF);
    WEAPONS.forEach((x, i) => { x.rpm = WEAP_DEF[i].rpm; x.sprintOut = WEAP_DEF[i].sprintOut; if (x.scope) { x.spread = WEAP_DEF[i].spread; x.adsTime = WEAP_DEF[i].adsTime; } if (x.rec && WEAP_DEF[i].rec) Object.assign(x.rec, WEAP_DEF[i].rec); });
    buildFeelLab(); $('feelLab').open = true;
  });
}
function hidePause() {
  cancelKbCapture();
  if (G.running) showPanel(null);
}
function updatePauseInfo() {
  let s = '';
  if (G.mode === 'practice') s = '练习模式 · ' + botLabel();
  else if (G.mode === 'range') s = '靶场 · Z / X 换枪 · Enter 反应练习';
  else if (G.mode === 'online') {
    s = net.mode === 'peer' ? (net.isHost ? `房间码：<b style="color:var(--accent);font-size:20px;letter-spacing:3px">${G.roomLabel}</b>` : '已通过房间码加入') : (net.isHost ? '直连房间：' + G.roomLabel : '直连');
    s += ' · ' + (net.connected ? `对手：${esc(G.opName)}` : net.reconnecting ? '对手掉线，正在重连…' : '对手不在线');
  }
  if (s) s += ' · 天气：' + wx.cur.name;
  if (G.mode === 'online') s += ' · 版本 ' + GAME_VER;
  $('pauseInfo').innerHTML = s;
}

// ---------- 改键（1.5.16）----------
// settings.binds = { 动作: 键码 }，只存改过的；按键事件进来先翻译成该动作的默认键（mapCode），原来按默认键写的判断全都不用改
const BIND_DEF = [
  ['fwd', '前进', 'KeyW'], ['back', '后退', 'KeyS'], ['left', '左移', 'KeyA'], ['right', '右移', 'KeyD'],
  ['jump', '跳', 'Space'], ['crouch', '蹲', 'ControlLeft'], ['sprint', '冲刺', 'ShiftLeft'], ['walk', '静步', 'AltLeft'],
  ['reload', '换弹', 'KeyR'], ['inspect', '检视武器', 'KeyF'], ['last', '切回上一把', 'KeyQ'],
  ['frag', '手雷（按住看轨迹）', 'KeyG'], ['flash', '闪光弹（按住看轨迹）', 'KeyT'], ['w1', '主武器', 'Digit1'], ['w2', '手枪', 'Digit2'], ['w3', '刀', 'Digit3'], ['board', '计分板', 'Tab'],
  ['help', '操作说明', 'KeyH'], ['packs', '背包（按住再按数字 1–6）', 'KeyB'],
];
// 旧存档可能已把 H 分给别的动作。沿用原绑定，让说明键接手空出的默认键。
if (!settings.binds?.help && Object.values(settings.binds || {}).includes('KeyH')) {
  const used = new Set(BIND_DEF.map(([a,,key]) => settings.binds[a] || key));
  const vacant = BIND_DEF.find(([a,,key]) => settings.binds[a] === 'KeyH' && !used.has(key))
    || BIND_DEF.find(([,,key]) => !used.has(key));
  if (vacant) settings.binds.help = vacant[2];
}
// 旧版允许将 B 挪给其他操作。保留原操作，背包优先接手空出的键，避开背包编号。
if (!settings.binds?.packs && Object.values(settings.binds || {}).includes('KeyB')) {
  const used = new Set(BIND_DEF.map(([a,,key]) => settings.binds[a] || key));
  const free = key => !packDigit(key) && !used.has(key);
  const old = BIND_DEF.find(([a]) => settings.binds[a] === 'KeyB');
  // 数字键不能当组合键。优先 P，再按字母顺序找空位，保留蹲和靶场的 C、Z、X。
  settings.binds.packs = old && free(old[2]) ? old[2] :
    Array.from('PABCDEFGHIJKLMNOPQRSTUVWXYZ', c => 'Key' + c).find(k => free(k) && !['KeyC','KeyZ','KeyX'].includes(k));
}
const BIND_ALIAS = { crouch: ['KeyC', 'ControlRight'], sprint: ['ShiftRight'], walk: ['AltRight'] }; // 默认的第二个键：动作改了键就一起失效
const BIND_NO = new Set(['Escape', 'F11', 'MetaLeft', 'MetaRight']);
let KEY_REMAP = {};
function bindOf(a) { const b = settings.binds && settings.binds[a]; return b || BIND_DEF.find((x) => x[0] === a)[2]; }
function rebuildRemap() {
  const m = {};
  for (const [a, , def] of BIND_DEF) if (bindOf(a) !== def) { m[def] = null; for (const k of BIND_ALIAS[a] || []) m[k] = null; }
  for (const [a, , def] of BIND_DEF) { const k = bindOf(a); if (k !== def) m[k] = def; }
  KEY_REMAP = m;
  lastHud = ''; // 投掷物栏也显示键名，改键后下一帧就要刷新。
}
const mapCode = (c) => (c in KEY_REMAP ? KEY_REMAP[c] : c);
function keyName(c) {
  if (!c) return '—';
  const N = { Space: '空格', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', AltLeft: '左 Alt', AltRight: '右 Alt', Tab: 'Tab', CapsLock: 'Caps', Enter: 'Enter', Backspace: '退格',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' };
  if (N[c]) return N[c];
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (/^Numpad/.test(c)) return '小键盘 ' + c.slice(6);
  return c;
}
let kbCapture = null; // 只允许当前有焦点的改键按钮接收下一次按键。
function cancelKbCapture() {
  if (!kbCapture) return;
  kbCapture = null;
  syncKbEditors();
}
window.addEventListener('blur', cancelKbCapture);
function buildKbEditor(box) {
  if (!box) return;
  box.classList.add('kbEd');
  box.innerHTML = `<div class="kbGrid">${BIND_DEF.map(([a, n]) => `<span>${n}</span><button type="button" data-a="${a}"></button>`).join('')}</div>
    <p class="kbTip">点按钮后按新键，再点一次或按 Esc 取消。按键冲突时自动互换。鼠标、Esc、F11 和 Command 键不可绑定。</p>
    <button type="button" class="kbReset">恢复默认按键</button>`;
  box.addEventListener('focusout', (e) => {
    if (e.target === kbCapture) cancelKbCapture();
  });
  box.addEventListener('click', (e) => {
    const bt = e.target.closest('button'); if (!bt) return;
    if (bt.classList.contains('kbReset')) { kbCapture = null; settings.binds = {}; rebuildRemap(); saveSettings(); syncKbEditors(); return; }
    if (!bt.dataset.a) return;
    if (bt === kbCapture) { cancelKbCapture(); return; }
    bt.focus({ preventScroll: true });
    kbCapture = bt; syncKbEditors();
  });
}
addEventListener('keydown', (e) => {
  if (!kbCapture) return;
  // 对话框关闭、面板隐藏和失焦事件可能错开。不要吞掉房间码或其他控件的首键。
  if (e.target !== kbCapture || document.activeElement !== kbCapture || !kbCapture.getClientRects().length) {
    cancelKbCapture();
    return;
  }
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  const a = kbCapture.dataset.a;
  if ((a === 'packs' && packDigit(e.code)) || (e.code === bindOf('packs') && packDigit(bindOf(a)))) {
    kbCapture.textContent = a === 'packs' ? '请避开 1–6' : '先改背包键';
    kbCapture.setAttribute('aria-label', kbCapture.textContent + '，背包键不能使用数字 1 到 6，请换键或按 Esc 取消');
    return;
  }
  kbCapture = null;
  if (e.code && !BIND_NO.has(e.code)) {
    const old = bindOf(a), other = BIND_DEF.find((x) => x[0] !== a && bindOf(x[0]) === e.code);
    const nb = Object.assign({}, settings.binds || {});
    nb[a] = e.code; if (other) nb[other[0]] = old; // 撞键：互换
    for (const [x, , def] of BIND_DEF) if (nb[x] === def) delete nb[x];
    settings.binds = nb; rebuildRemap(); saveSettings();
  }
  syncKbEditors();
}, true); // 捕获阶段：抢在游戏按键之前，按新键时不会顺手换弹 / 扔雷
function syncKbEditors() {
  $('dPick').dataset.hint = '数字键切换 · 按住 ' + keyName(bindOf('packs')) + ' 查看全部';
  // 大厅帮助与实战按键说明共用映射，保留默认的 WASD 简写。
  document.querySelectorAll('#keyhint kbd[data-b], #guide kbd[data-b]').forEach((k) => {
    if (k.dataset.def == null) k.dataset.def = k.textContent;
    const acts = k.dataset.b.split(','), def = acts.every((a) => bindOf(a) === BIND_DEF.find((x) => x[0] === a)[2]);
    k.textContent = def ? k.dataset.def : acts.map((a) => keyName(bindOf(a))).join(' / ');
    // C 和右侧修饰键也可以单独分配给别的动作。
    const aliases = BIND_ALIAS[acts[0]];
    if (def && aliases && aliases.some(code => mapCode(code) !== code)) {
      const primary = bindOf(acts[0]), right = primary.replace('Left', 'Right');
      const label = mapCode(right) === right ? keyName(primary).replace('左 ', '') : keyName(primary);
      k.textContent = label + (acts[0] === 'crouch' && mapCode('KeyC') === 'KeyC' ? ' / C' : '');
    }
  });
  document.querySelectorAll('.kbEd button[data-a]').forEach((b) => {
    const a = b.dataset.a, wait = kbCapture === b;
    b.textContent = wait ? '按新键…' : keyName(bindOf(a));
    b.setAttribute('aria-label', b.previousElementSibling.textContent + '，' + b.textContent);
    b.classList.toggle('wait', !!wait); b.classList.toggle('changed', !wait && bindOf(a) !== BIND_DEF.find((x) => x[0] === a)[2]);
  });
}

// ---------- 准星自定义 ----------
const CH_COLORS = ['#5dff7a', '#00e5ff', '#ffe14d', '#ff4fd8', '#ff3b3b', '#ffffff'];
function applyCh() {
  const C = settings.ch, r = document.documentElement.style;
  r.setProperty('--chc', C.color); r.setProperty('--chl', C.len + 'px'); r.setProperty('--cht', C.thick + 'px');
  r.setProperty('--chh', Math.floor(C.thick / 2) + 'px'); r.setProperty('--chg', C.gap + 'px');
  r.setProperty('--cho', C.outline ? '0 0 0 1px rgba(0,0,0,.9)' : '0 0 2px #000');
  document.querySelectorAll('.chx').forEach((el) => {
    el.classList.toggle('nodot', !C.dot);
    el.classList.remove('st-cross', 'st-t', 'st-dot'); el.classList.add('st-' + C.style);
  });
  G.chGap = null;
}
function buildChEditor(box) {
  box.classList.add('chEd');
  box.innerHTML = `<div class="chPrev"><div class="chx"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="dot"></i></div></div>
    <div class="chSw">${CH_COLORS.map((c) => `<button type="button" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}<input type="color" data-k="color" title="自定义颜色"></div>
    <label>样式</label><select data-k="style"><option value="cross">十字</option><option value="t">T 字（去掉上面那根）</option><option value="dot">只要中心点</option></select>
    <label>长度 <span data-v="len"></span></label><input type="range" data-k="len" min="2" max="20" step="1">
    <label>粗细 <span data-v="thick"></span></label><input type="range" data-k="thick" min="1" max="5" step="1">
    <label>中心间距 <span data-v="gap"></span></label><input type="range" data-k="gap" min="0" max="14" step="1">
    <label class="chk"><input type="checkbox" data-k="dot"> 中心点</label>
    <label class="chk"><input type="checkbox" data-k="dyn"> 动态准星（移动、连射时张开，显示真实散布）</label>
    <label class="chk"><input type="checkbox" data-k="outline"> 黑色描边（亮的背景下更清楚）</label>
    <button type="button" class="chReset">恢复默认</button>`;
  box.addEventListener('input', (e) => {
    const el = e.target, k = el.dataset && el.dataset.k; if (!k) return;
    settings.ch[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
    chChanged();
  });
  box.addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.c) { settings.ch.color = t.dataset.c; chChanged(); }
    else if (t.classList.contains('chReset')) { settings.ch = { ...CH_DEF }; chChanged(); }
  });
}
function chChanged() { saveSettings(); applyCh(); syncChEditors(); }
function syncChEditors() {
  const C = settings.ch;
  document.querySelectorAll('.chEd').forEach((box) => {
    box.querySelectorAll('[data-k]').forEach((el) => { const v = C[el.dataset.k]; if (el.type === 'checkbox') el.checked = !!v; else el.value = v; });
    box.querySelectorAll('[data-v]').forEach((s) => { s.textContent = C[s.dataset.v] + 'px'; });
    box.querySelectorAll('[data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c.toLowerCase() === String(C.color).toLowerCase()));
  });
}
// 灵敏度换算：CS2 每计数 0.022°，无畏契约 0.07°；cm800 = 800 DPI 鼠标转 360° 要移动的厘米数
function sensEquiv(sens) {
  const rad = 0.0022 * sens;
  return { cs: rad / (0.022 * Math.PI / 180), val: rad / (0.07 * Math.PI / 180), cm800: (2 * Math.PI / rad) / 800 * 2.54 };
}
function initMenu() {
  $('inName').value = settings.name;
  $('inName').addEventListener('input', () => { settings.name = $('inName').value.trim().slice(0, 12) || '玩家'; saveSettings(); });
  // 灵敏度：本游戏每个鼠标计数转 0.0022 × sens 弧度；旁边显示 CS2 等效值和 800 DPI 下转一圈要多少厘米，也能直接填 CS2 灵敏度换算过来
  const syncSens = (v, from) => {
    settings.sens = clamp(+v, 0.03, 4); saveSettings();
    $('inSens').value = $('inSens2').value = settings.sens;
    const e = sensEquiv(settings.sens);
    $('sensVal').textContent = $('sensVal2').textContent = `${settings.sens.toFixed(2)}（≈ CS2 ${e.cs.toFixed(2)} · 800 DPI 转一圈 ${e.cm800.toFixed(0)} cm）`;
    for (const id of ['inCS', 'inCS2']) if ($(id) && $(id) !== from) $(id).value = e.cs.toFixed(2);
  };
  syncSens(settings.sens);
  $('inSens').addEventListener('input', (e) => syncSens(e.target.value));
  $('inSens2').addEventListener('input', (e) => syncSens(e.target.value));
  for (const id of ['inCS', 'inCS2']) if ($(id)) $(id).addEventListener('change', (e) => { const cs = parseFloat(e.target.value); if (cs > 0) syncSens(cs / 5.72958, e.target); });
  // 画质：老版本存的是 hq true/false，换算成三档；第一次打开时自动测帧率选档
  const q0 = QUALITY[settings.quality] ? settings.quality : settings.hq === false ? 'lo' : 'mid';
  if (settings.hq === false && !settings.quality) settings.qAuto = true; // 之前手动选过低画质，就不再自动测
  setQuality(q0);
  if (!settings.qAuto) startAutoQuality();
  $('inHq').addEventListener('change', (e) => setQuality(e.target.value, true));
  $('inHq2').addEventListener('change', (e) => setQuality(e.target.value, true));
  $('inGoal').value = String(settings.goal);
  $('inGoal').addEventListener('change', (e) => { settings.goal = +e.target.value; saveSettings(); });
  $('inBot').value = settings.bot;
  $('inBot').addEventListener('change', (e) => { settings.bot = e.target.value; saveSettings(); });
  $('inRegen').value = settings.regen ? 'on' : 'off';
  $('inRegen').addEventListener('change', (e) => { settings.regen = e.target.value === 'on'; saveSettings(); });
  buildChEditor($('chEd')); buildChEditor($('chEd2')); applyCh(); syncChEditors();
  buildKbEditor($('kbEd')); buildKbEditor($('kbEd2')); rebuildRemap(); syncKbEditors();
  $('btnAgain').addEventListener('click', wantRematch);
  $('btnLobby').addEventListener('click', leaveGame);
  const wxSelect=$('inWx'), wxSetting=townV2?'water2Wx':'wx';
  if (townV2) {
    wxSelect.replaceChildren(...townWeatherIds.map(id=>new Option(WEATHERS[townIndex(WEATHERS,id)].name,id)));
    wxSelect.value=WEATHERS[pickWeather()].id;
  } else {
    wxSelect.value=WEATHERS.some(w=>w.id===settings.wx)?settings.wx:'rand';
    if (LAYOUT_MAP) {
      wxSelect.classList.add('hidden');
      wxSelect.previousElementSibling?.classList.add('hidden');
    }
  }
  wxSelect.addEventListener('change',e=>{
    settings[wxSetting]=e.target.value;
    saveSettings();
    if (!G.running) applyWeather(pickWeather());
  });
  applyWeather(pickWeather());
  // 主武器、视野、开镜灵敏度、帧率显示
  initArmory(); refreshPackEditors();
  const syncFov = (v) => { settings.fov = +v; saveSettings(); $('inFov').value = $('inFov2').value = v; $('fovVal').textContent = $('fovVal2').textContent = v + '°'; };
  syncFov(settings.fov);
  $('inFov').addEventListener('input', (e) => syncFov(e.target.value));
  $('inFov2').addEventListener('input', (e) => syncFov(e.target.value));
  const syncVmFov = (v) => { settings.vmFov = clamp(Math.round(+v) || 65, 50, 80); saveSettings(); for (const k of ['inVmFov', 'inVmFov2']) if ($(k)) $(k).value = settings.vmFov; for (const k of ['vmFovVal', 'vmFovVal2']) if ($(k)) $(k).textContent = settings.vmFov + '°' + (settings.vmFov === 65 ? '（默认）' : ''); };
  syncVmFov(settings.vmFov ?? 65);
  for (const k of ['inVmFov', 'inVmFov2']) if ($(k)) $(k).addEventListener('input', (e) => syncVmFov(e.target.value));
  const syncShk = (v) => { settings.camShake = clamp(+v, 0, 1); saveSettings(); $('inShk').value = $('inShk2').value = settings.camShake; $('shkVal').textContent = $('shkVal2').textContent = Math.round(settings.camShake * 100) + '%'; };
  syncShk(settings.camShake ?? 1);
  $('inShk').addEventListener('input', (e) => syncShk(e.target.value));

  for(const btn of document.querySelectorAll('#pMain [data-open]'))
    btn.onclick=()=>$(btn.dataset.open).showModal();
  for(const btn of document.querySelectorAll('#pMain [data-close]'))
    btn.onclick=()=>btn.closest('dialog').close();
  for(const id of ['btnNet','btnHostDirect'])
    $(id).addEventListener('click',()=>$('network').close());
  if (TEST_MAP && !townV2) { const tag = document.createElement('div'); tag.textContent = '测试地图（审核用）：' + CN_MAPS[TEST_MAP].name + ' · 灰盒子'; tag.style.cssText = 'position:fixed;left:50%;bottom:6px;transform:translateX(-50%);z-index:50;font:12px sans-serif;color:#fff;background:rgba(180,60,40,.8);padding:3px 10px;border-radius:4px;pointer-events:none'; document.body.appendChild(tag); }
  $('inShk2').addEventListener('input', (e) => syncShk(e.target.value));
  const syncAds = (v) => { settings.adsSens = +v; saveSettings(); $('inAds').value = $('inAds2').value = v; $('adsVal').textContent = $('adsVal2').textContent = (+v).toFixed(2) + '×'; };
  syncAds(settings.adsSens);
  $('inAds').addEventListener('input', (e) => syncAds(e.target.value));
  $('inAds2').addEventListener('input', (e) => syncAds(e.target.value));
  const syncAim = (v) => { settings.aimMode = v === 'toggle' ? 'toggle' : 'hold'; saveSettings(); $('inAim').value = $('inAim2').value = settings.aimMode; };
  syncAim(settings.aimMode);
  $('inAim').addEventListener('change', (e) => syncAim(e.target.value));
  $('inAim2').addEventListener('change', (e) => syncAim(e.target.value));
  const syncTog = (k, ids, v) => { settings[k] = v === 'toggle' ? 'toggle' : 'hold'; saveSettings(); for (const id of ids) $(id).value = settings[k]; };
  for (const [k, ids] of [['crouchMode', ['inCrouch', 'inCrouch2']], ['sprintMode', ['inSprint', 'inSprint2']]]) {
    syncTog(k, ids, settings[k]);
    for (const id of ids) $(id).addEventListener('change', (e) => syncTog(k, ids, e.target.value));
  }
  const syncCmp = (v) => { settings.compass = v; saveSettings(); $('inCmp').checked = $('inCmp2').checked = v; compass.update(true); };
  syncCmp(settings.compass !== false);
  $('inCmp').addEventListener('change', (e) => syncCmp(e.target.checked));
  $('inCmp2').addEventListener('change', (e) => syncCmp(e.target.checked));
  const syncFps = (v) => { settings.showFps = v; saveSettings(); $('inFps').checked = $('inFps2').checked = v; $('fps').classList.toggle('hidden', !v); };
  syncFps(!!settings.showFps);
  $('inFps').addEventListener('change', (e) => syncFps(e.target.checked));
  $('inFps2').addEventListener('change', (e) => syncFps(e.target.checked));
  const syncEH = (v) => { settings.enemyHL = v; saveSettings(); $('inEH').checked = $('inEH2').checked = v; };
  syncEH(settings.enemyHL !== false);
  $('inEH').addEventListener('change', (e) => syncEH(e.target.checked));
  $('inEH2').addEventListener('change', (e) => syncEH(e.target.checked));
  $('inVol').value = settings.vol;
  $('inVol').addEventListener('input', (e) => { settings.vol = +e.target.value; Sound.setVol(settings.vol); saveSettings(); });
  $('inAmb').value = settings.amb ?? 0.8;
  $('inAmb').addEventListener('input', (e) => { settings.amb = +e.target.value; saveSettings(); });
  const roomInput = $('inCode');
  // 完整匹配单个邀请。输入框不能先截取前五位，否则长文本可能变成另一个有效房号。
  const readRoomCode = () => {
    const text = roomInput.value.trim().replace(/^(?:Schow\s+Fire\s*)?房间码\s*[:：]\s*/i, '');
    return /^[a-zA-Z0-9ａ-ｚＡ-Ｚ０-９]{5}$/.test(text) ? text.normalize('NFKC').toUpperCase() : '';
  };
  roomInput.addEventListener('input', e => {
    err();
    if (!e.isComposing && e.data?.length > 1) {
      const code = readRoomCode();
      if (code) roomInput.value = code;
    }
  });
  roomInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && !e.repeat) $('btnJoin').click();
  });
  $('inIP').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && !e.repeat) {
      e.preventDefault();
      $('btnJoinDirect').click();
    }
  });
  if (!window.deckNative) $('btnHostDirect').title = '网页版不能开直连房间，请用安装版';

  const err = m => {
    roomInput.removeAttribute('aria-invalid');
    $('errMain').textContent = m || '';
  };
  const retryCode = (message, invalid = false) => {
    err(message);
    if (invalid) roomInput.setAttribute('aria-invalid', 'true');
    roomInput.focus();
    roomInput.select();
  };
  const stage = (m) => ($('stMain').textContent = m || '');
  net.onStage = m => {
    if (net.mode === 'peer' && !net.isHost && !net.connected) stage(m);
    if (net.mode === 'direct' && joiningDirect) directStatus(m);
  };
  net.onPaths = () => { const el = $('wPaths'); if (el) el.innerHTML = net.pathText(); };
  const busy = b => {
    roomInput.readOnly = b;
    document.querySelectorAll('#pMain button').forEach(x => (x.disabled = b));
  };

  $('btnPractice').onclick = () => { Sound.init(); err(); startGame('practice', 'A'); };
  $('btnRange').onclick = () => { Sound.init(); err(); startGame('range', 'A'); };

  $('btnHost').onclick = async () => {
    Sound.init(); err(); busy(true);
    $('btnHost').textContent = '创建中…';
    try {
      const code = await net.hostPeer();
      G.roomLabel = code;
      $('wTitle').textContent = '房间已创建';
      $('wBody').innerHTML = `<div class="hint">把房间码发给朋友，在大厅粘贴后按回车加入。</div>
        <div style="display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap">
          <div class="code" id="wCode">${esc(code)}</div>
          <button id="btnCopyCode" style="min-width:112px" aria-live="polite">复制房间码</button>
        </div>
        <div class="hint" id="wPaths" style="margin:6px 0">${net.pathText()}</div>
        <div class="hint">你可以先进地图。双方就位后自动开战。<br>超过 20 秒仍连不上，双方可在大厅打开“网络检测与直连”。</div>`;
      const copy = $('btnCopyCode');
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(code);
          copy.textContent = '已复制';
        } catch {
          if (!copy.isConnected || $('pWait').classList.contains('hidden')) return;
          window.getSelection().selectAllChildren($('wCode'));
          copy.textContent = '复制房间码';
          $('errWait').textContent = '房间码已选中，请按 ⌘C 或 Ctrl+C 复制。';
          return;
        }
        if (copy.isConnected) {
          $('errWait').textContent = '';
          const selection = window.getSelection();
          if ($('wCode').contains(selection.anchorNode)) selection.removeAllRanges();
        }
      };
      $('errWait').textContent = '';
      $('btnEnter').textContent = '进入地图';
      $('btnEnter').onclick = () => startGame('online', 'A');
      showPanel('pWait');
    } catch (e) { err('创建失败：' + e.message); net.close(); }
    busy(false); $('btnHost').textContent = '创建房间';
  };

  $('btnJoin').onclick = async () => {
    const code = readRoomCode();
    if (!code) return retryCode('请只填一个房间码，共 5 位字母或数字', true);
    if (!DeckNet.isRoomCode(code)) return retryCode('房间码不含 0、1、I、L、O，请核对', true);
    roomInput.value = code;
    roomInput.blur();
    Sound.init(); err();
    busy(true); $('btnJoin').textContent = '连接中…';
    stage('正在连接…');
    try {
      await net.joinPeer(code);
      G.roomLabel = code;
      startGame('online', 'B');
    } catch (e) { net.close(); retryCode(e.message); }
    stage(''); busy(false); $('btnJoin').textContent = '加入';
  };

  $('btnHostDirect').onclick = async () => {
    Sound.init(); err();
    if (!window.deckNative) { err('网页版不能开直连房间，请用安装版（让朋友开房，你来直连也可以）。'); return; }
    busy(true);
    try {
      const r = await net.hostDirect();
      const big = (a, note) => `<div style="font-size:19px;font-weight:800;color:var(--accent);user-select:text;word-break:break-all">${esc(a)} <span style="font-size:12px;opacity:.6;font-weight:400">${esc(note)}</span></div>`;
      const sec = (title, html) => `<div class="hint" style="margin:12px 0 2px">${title}</div>${html}`;
      let body = '<div class="hint">按下面的顺序挑一个地址发给朋友，他填进主菜单的“直连”：</div>';
      if (r.v6.length) body += sec('① IPv6 公网（两边都有 IPv6 就能直接连，最省事）', r.v6.map((x) => big(x.address, x.name)).join(''));
      if (r.upnp && r.upnp.mapped && r.upnp.public) body += sec('② 公网 IPv4（已在路由器上自动打开 7788 端口，退出游戏会关掉）', big(r.upnp.external, ''));
      if (r.vlan.length) body += sec('③ 虚拟局域网（ZeroTier / Radmin / 蒲公英等，两边要在同一个网络里）', r.vlan.map((x) => big(x.address, x.name)).join(''));
      if (r.lan.length) body += sec((r.vlan.length ? '④' : '③') + ' 同一个 Wi-Fi / 局域网', r.lan.map((x) => big(x.address, x.name)).join(''));
      if (!r.v6.length && !(r.upnp && r.upnp.mapped && r.upnp.public) && !r.vlan.length) body += '<div class="hint" style="margin-top:10px;color:#ffb37a">没有 IPv6，路由器也没法自动开端口：不在同一个 Wi-Fi 的话，需要两边装同一个虚拟局域网（例如 ZeroTier）。</div>';
      body += '<div class="hint" style="margin-top:10px">Windows 弹出防火墙提示请点“允许访问”。IPv6 连不上时，多半是对方光猫 / 路由器默认挡住了外面连进来的连接。</div>';
      G.roomLabel = [...r.v6, ...r.vlan, ...r.lan].map((x) => x.address)[0] || '本机';
      $('wTitle').textContent = '直连房间已开';
      $('wBody').innerHTML = body;
      $('btnEnter').onclick = () => startGame('online', 'A');
      showPanel('pWait');
    } catch (e) { err(e.message); net.close(); }
    busy(false);
  };

  const network = $('network'), address = $('inIP'), back = network.querySelector('[data-close]');
  let joiningDirect = false;
  function directStatus(message, failed = false) {
    $('directStatus').textContent = message;
    $('directStatus').style.color = failed ? '#ffb19f' : '';
    if (failed) { address.focus(); address.select(); }
  }
  address.addEventListener('input', () => directStatus(''));
  function cancelDirect() {
    if (joiningDirect) { joiningDirect = false; net.close(); }
    directStatus('');
  }
  network.addEventListener('cancel', cancelDirect);
  back.addEventListener('click', cancelDirect);
  $('btnJoinDirect').onclick = async () => {
    const ip = address.value.trim();
    if (!ip) return directStatus('请填写对方的直连地址。', true);
    if (!DeckNet.parseAddr(ip).host) return directStatus('请检查地址格式。端口应为 1 到 65535 的数字。', true);
    Sound.init(); err();
    joiningDirect = true;
    busy(true); back.disabled = false;
    address.readOnly = true;
    $('btnJoinDirect').textContent = '连接中…';
    directStatus('正在连接，按 Esc 或返回可取消。');
    try {
      await net.joinDirect(ip, { waitForPeer: true });
      directStatus('');
      network.close();
      G.roomLabel = ip;
      // 无房主的独立中转已在 onOpen 按双方编号分配阵营。
      startGame('online', net.peerInfo.isHost ? 'B' : G.myTeam);
    } catch (e) {
      if (joiningDirect && network.open) directStatus(e.message, true);
    } finally {
      joiningDirect = false;
      busy(false); address.readOnly = false;
      $('btnJoinDirect').textContent = '直连';
    }
  };

  $('btnCancel').onclick = () => { net.close(); $('errWait').textContent = ''; showPanel('pMain'); };
  $('btnNet').onclick = async () => {
    showPanel('pNet');
    const icon = { ok: '<b style="color:#7ee787">✓</b>', warn: '<b style="color:#ffb37a">!</b>', bad: '<b style="color:#ff8a7a">✗</b>' };
    const render = (items) => { $('netList').innerHTML = items.map((x) => `<div style="margin:6px 0">${icon[x.st]} ${esc(x.txt)}</div>`).join(''); };
    $('netVerdict').textContent = '检测中，大约 10 秒…'; $('netList').innerHTML = ''; $('btnNetCopy').disabled = $('btnNetAgain').disabled = true;
    const r = await DeckNet.diagnose(render).catch((e) => ({ items: [], verdict: '检测出错：' + e.message }));
    render(r.items); $('netVerdict').textContent = r.verdict;
    $('btnNetCopy').disabled = $('btnNetAgain').disabled = false;
    $('btnNetCopy').onclick = () => {
      const t = 'Schow Fire 网络检测\n' + r.items.map((x) => (x.st === 'ok' ? '✓ ' : x.st === 'warn' ? '! ' : '✗ ') + x.txt).join('\n') + '\n结论：' + r.verdict;
      navigator.clipboard.writeText(t).then(() => { $('btnNetCopy').textContent = '已复制'; setTimeout(() => ($('btnNetCopy').textContent = '复制结果'), 1500); }, () => {});
    };
  };
  $('btnNetAgain').onclick = () => $('btnNet').click();
  $('btnNetBack').onclick = () => showPanel('pMain');
  $('btnResume').onclick = () => requestLock();
  $('btnLeave').onclick = () => leaveGame();
}

initMenu();
setStatus('');
// One shared promise for lobby preload, rematches and direct joins.
const modelsReady = loadModels().then(async () => {
  performance.mark('actors-ready');
  await nextPaint();
  fpWarm();
  performance.mark('weapons-warm');
});
// One hidden pass prepares scene programs and uploads textures ahead of spawning.
const townReady = Promise.all([sceneReady, farView.ready, new Promise(resolve => loadSky(wx.cur.sky,resolve))]).then(async () => {
  performance.mark('town-ready');
  await nextPaint();
  if (!ARM.open) {
    camera.position.set(0,1.6,-14);
    camera.lookAt(-2.6,2.25,-24);
    renderMain();
  }
  performance.mark('town-warm');
});
const assetsReady = Promise.all([modelsReady,townReady]);
assetsReady.catch(failLoad);
loop();

// 调试用（测试时在控制台可以看状态）
// ---------- 检查用：对手轮廓和背景的亮度对比（“看得清人”，精细化 ① 任务 1） ----------
// 相机放在 camPos 看向站在 opPos 的对手胸口；同一时刻各画一次“有对手 / 没对手”，差异超过阈值的像素 = 对手轮廓，
// 轮廓外扩 6 像素的一圈 = 背景。亮度按最终输出的 sRGB：L = 0.2126R + 0.7152G + 0.0722B（0–1）；c = |lOp − lBg| / (lBg + 0.05)
function readFrame() {
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return { w, h, px };
}
// 对手室内 / 室外分开打光（只有设了 dimOut 的天气）：dimOut / dimIn = 室外 / 室内把人本身的光照压暗的倍数，fill / fillIn = 按自身颜色补光。
// 白天（skyday）背景几乎处处比人亮：压暗人 = 轮廓更清楚；L1 房间背景暗，就靠室内补光把人提得比房间亮：室外背景亮，把人压暗一点（剪影更清楚）、不补光；
// 头顶有楼板（L1 房间、塔里）时背景暗，人不压暗、按自身颜色补光提亮。其它天气 uDim 恒为 1、uFill = W.fill，和以前一样
function opLightTarget() {
  const W = wx.cur;
  if (W.dimOut == null) return [W.fill ?? 0.22, 1];
  const indoor = roofAt(op.pos.x, op.pos.z) > op.pos.y + 2;
  return indoor ? [W.fillIn ?? W.fill ?? 0.22, W.dimIn ?? 1] : [W.fill ?? 0.22, W.dimOut];
}
function opLight(dt, snap) {
  const [f, dm] = opLightTarget(), k = snap ? 1 : Math.min(1, dt * 6);   // 进出门口 ≈ 0.3 秒过渡，不跳
  ENEMY_HL.uFill.value += (f - ENEMY_HL.uFill.value) * k;
  ENEMY_HL.uDim.value += (dm - ENEMY_HL.uDim.value) * k;
}

async function measureContrast(camPos, opPos) {
  ensureOpModel();
  const m = op.model, fpVis = FP.root.visible, opVis = m.root.visible;
  const place = () => {
    op.pos.set(...opPos); op.target.set(...opPos); op.crouch = false;
    op.yaw = op.tYaw = Math.atan2(camPos[0] - opPos[0], camPos[2] - opPos[2]) + Math.PI;
    m.root.position.copy(op.pos); m.root.rotation.y = op.yaw;
    window.__ddCam = { p: camPos, l: [opPos[0], opPos[1] + 1.2, opPos[2]] };
  };
  for (let i = 0; i < 4; i++) { place(); await new Promise((r) => requestAnimationFrame(r)); }   // 等几帧：姿势、影子、动态分辨率落定
  place(); opLight(0, true);
  camera.position.set(...camPos); camera.lookAt(opPos[0], opPos[1] + 1.2, opPos[2]); camera.updateMatrixWorld();
  FP.root.visible = false;
  m.root.visible = true; renderMain(); const A = readFrame();
  // 第二张：对手不上色也不写深度，但照样投影子 —— 两张图只差对手本身，影子不算进轮廓
  const saved = [];
  m.root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) for (const mt of [].concat(o.material)) { saved.push([mt, mt.colorWrite, mt.depthWrite]); mt.colorWrite = false; mt.depthWrite = false; } });
  renderMain(); const B = readFrame();
  for (const [mt, cw, dw] of saved) { mt.colorWrite = cw; mt.depthWrite = dw; }
  m.root.visible = opVis; FP.root.visible = fpVis; window.__ddCam = null;
  const { w, h } = A, mask = new Uint8Array(w * h);
  let x0 = w, x1 = -1, y0 = h, y1 = -1, n = 0, sOp = 0;
  const lum = (p, i) => (0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]) / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, i = k * 4;
    const d = Math.max(Math.abs(A.px[i] - B.px[i]), Math.abs(A.px[i + 1] - B.px[i + 1]), Math.abs(A.px[i + 2] - B.px[i + 2]));
    if (d > 12) { mask[k] = 1; n++; sOp += lum(A.px, i); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (!n) return { c: 0, lOp: 0, lBg: 0, px: 0 };
  const R = 6; let nb = 0, sBg = 0;
  for (let y = Math.max(0, y0 - R); y <= Math.min(h - 1, y1 + R); y++) for (let x = Math.max(0, x0 - R); x <= Math.min(w - 1, x1 + R); x++) {
    const k = y * w + x; if (mask[k]) continue;
    let near = false;
    for (let dy = -R; dy <= R && !near; dy += 2) for (let dx = -R; dx <= R; dx += 2) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && mask[yy * w + xx]) { near = true; break; } }
    if (near) { nb++; sBg += lum(B.px, k * 4); }
  }
  const lOp = sOp / n, lBg = nb ? sBg / nb : 0;
  return { c: +(Math.abs(lOp - lBg) / (lBg + 0.05)).toFixed(4), lOp: +lOp.toFixed(4), lBg: +lBg.toFixed(4), px: n };
}
// 1.8.0：从当前相机看远景地标 id，沿高度 0.2–1.0 取 5 个点：在画面 [−0.95, 0.95] 里、且没被主场景挡住（碰撞盒 raycastWorld + 精模 + 看得见的灰盒子）的比例。
// 用视空间判断前后、投影只看 x / y（IFS 在 2.1 公里外，比主相机 far 1500 远，投影 z 没意义）
function landmarkVisibleFrac(id) {
  const water = townV2 || MAP.id === 'water', l = (townV2 ? FAR_WATER2.landmarks : water ? FAR_WATER.landmarks : LANDMARKS).find((o) => o.id === id);
  if (!l) return 0;
  const y0 = water ? FAR_WATER.streetY : SKYDAY_STREET_Y;
  camera.updateMatrixWorld();
  const list = siteMeshes().concat(propMeshes(), SKY_GREY.filter((o) => o.visible)), eye = camera.position;
  let ok = 0;
  for (let i = 0; i < 5; i++) {
    const p = new V3(l.x, y0 + l.height * (0.2 + 0.2 * i), l.z), v = p.clone().applyMatrix4(camera.matrixWorldInverse);
    if (v.z >= 0) continue;
    v.applyMatrix4(camera.projectionMatrix);
    if (Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95) continue;
    const d = p.sub(eye).normalize();
    if (raycastWorld(eye, d, 600).dist < 600 || siteRay(eye, d, 600, list)) continue;
    ok++;
  }
  return ok / 5;
}
window.__dd = { CUFF, VM_INS, fpCancelInspect, VM_BOLT, fpCharge, RELOAD_SFX, VM_REL, VM_TAIL, REL_HIT, CAM_REL, reloadInAt, startReload, lookBy, muzzleFx: () => ({ gas: GAS.list.length, trail: TRL.n }), get AERIAL_ON() { return AERIAL_ON; }, setGiGain, GI_WB, GI_SAT, GI_SPOCC, get GI_GAIN() { return GI_GAIN; }, MAP, LAYOUT_MAP, landmarkVisibleFrac, FAR_WATER: townV2 ? FAR_WATER2 : FAR_WATER, WPROPS, wpropsReady, propMeshes, siteRay, get waterSurface() { return waterSurf; }, NO_REFL, sliceHidden, siteFaceMatch, siteRayClear, siteMeshes, impFx: () => ({ dust: DST.list.length, chip: CHP.list.length, spark: SPK.list.length, water: WFX.water, splash: WFX.splash }), get lastStepSurf() { return lastStepSurf; }, wadeDepth, waterFx, GUN2, GUN2_SETS, TEST_MAP, CN_MAPS, PRIMARIES, armItems, RANGE_GUNS, rebuildRemap, mapCode, bindOf, keyName, setKnife, get W_KNIFE() { return W_KNIFE; }, KNIVES, botTryNade, myGlintTo, botCanSee, botEye, nadeHoldStart, nadeHoldEnd, nadePreview: () => nadePv, sensEquiv, updateGlint, glint: () => glintSpr, wheelSwitch, opShotFx, fpPlay, WSTATS, farGunOpts, LIFE, onHitOpponent, respawnMe, get farRT() { return farRT; }, compass, adsLookScale, spawnImpact, get decalsN() { return decals.length; }, spawnTracer, fx, opFlinch, gunSound, showHitmarker, showPause, FEEL, dynRes, hitDbg, opCapsules, rayCapsule, raycastOp, opHitboxes, draw: () => frame(true), RANGE, vmCam, ARM, openArmory, AMB, poseRealSoldier, setFPChar, CHARS, makeRealSoldier, charClips, ensureOpModel, keyBones, charFit, SC, vmLight, vmSun, vmRim, vmHemi, vmMats, vmLook, vmScene, updatePlayer, keys, updateBot, botFire, botHurt, get NAV3() { return NAV3; }, ensureNav, navFind, BOT_LV, solids, SPAWNS, MAP, ASSETS, THREE, onKill, Sound, wx, applyWeather, propsReady, siteReady, SITE, SKY_GREY, collides, G, me, op, net, startGame, WEAPONS, fire: tryFire, switchWeapon, FP, bot, knifeAttack, choosePack, canSwapNow, throwNade, nades, STATS, showResults, takeDamage, settings, spawnNade, shipModel, scene, camera, mouseDownGame, mouseUpGame, currentSpread, scopeReady, CHARGE, tickAutoQuality, tickDynRes, setRenderPr, setQuality, autoQ, checkMatch, wantRematch, toggleKeyHint, casingSound, magDrop, startCountdown, frozen, leaveGame, smoke, renderer, sun, post, startReload, get scenery() { return scenery; }, seaUniforms, LAYOUT, traceShot, PEN_POWER, spawnYaw, raycastWorld, checkOpVersion, NET_PROTO, GAME_VER, get booms() { return booms; }, towerEdge, resetNav: () => { NAV3 = null; }, measureContrast, WEATHERS, skyUniforms, ENEMY_HL, roofAt, opLightTarget, get farView() { return farView; }, get towerBodies() { return towerBodies; }, renderMain, readFrame };
})();
