// 1.8.0 水乡远景层（任务 5）：和 farview.js 的 createFarView 同名同义 —— 自己一套场景 / 相机，每帧先画进 farRT，当主场景背景
// （game.js 的 renderFar；主场景自己的天空球关掉，这里用同一个天空材质画一个 6 公里的天空球）。
// 模型 water_far.glb（工具/水乡精模/build_far.py 搭）：节点 beisi 北寺塔 / gate 东方之门 / ifs 苏州国金中心（地标，进 landmarkGroup）、
// towers 园区高楼 / oldcity 古城屋顶 + 地面 + 接着往外走的河。GLB 不带材质，网格名 = 节点名_材质名，这里按材质名配。
// 光跟天气走：夕阳从西边低低地照过来，东边高楼朝西的立面被照成暖色；雾和主场景同色、远端用 farFogN / farFogF
import { oldCitySurface } from './water2_oldcity.js';
import { parkMaterial } from './water2_park.js';
import * as THREE from 'three';
import { FAR_WATER, FAR_WATER2 } from './water_data.js';

const SKY_R = 6000;                      // 天空球半径（相机 far 8000 ≥ 1.2 × 半径）
const BAY = 3.2, FLOOR = 4.0, CELLS = 8; // 玻璃幕墙窗格：一格 = 一开间 × 一层；贴图 8 × 8 格，每格反光略不同

// 玻璃幕墙贴图：玻璃本色每格略有深浅（反射的天不一样），竖梃细、层间窗槛墙那道横带宽
function glassTexture(renderer) {
  const N = 32, c = document.createElement('canvas'); c.width = c.height = N * CELLS;
  const g = c.getContext('2d');
  let s = 12345; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const k = 0.8 + 0.35 * rnd();   // 玻璃偏暗：顺光的西立面被夕阳照成暖色，但还是比身后的天暗，轮廓认得出
    g.fillStyle = `rgb(${Math.round(92 * k)},${Math.round(104 * k)},${Math.round(118 * k)})`;
    g.fillRect(i * N, j * N, N, N);
    g.fillStyle = 'rgb(46,48,52)';
    g.fillRect(i * N, j * N, 2, N);                 // 竖梃
    g.fillRect(i * N, j * N + N - 7, N, 7);         // 窗槛墙 + 楼板
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / (BAY * CELLS), 1 / (FLOOR * CELLS));   // UV 是米
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

function makeMaterials(renderer, owned) {
  const glassMap = glassTexture(renderer); owned.tex.add(glassMap);
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...o });
  const M = {
    stone: std(0x8a8578), brick: std(0xc9a47e), dark: std(0x241612), wood: std(0x6b2c1e, { roughness: 0.8 }),
    tile: std(0x3c3d42, { roughness: 0.75 }), metal: std(0x55565c, { metalness: 0.6, roughness: 0.4 }),
    glass: std(0xffffff, { map: glassMap, metalness: 0.5, roughness: 0.2, envMapIntensity: 0.6 }),
    plaster: std(0xd9d3c6, { roughness: 0.95 }), concrete: std(0xb5b2aa), tree: std(0x3f4d2e, { roughness: 1 }),
    ground: std(0x77716a, { roughness: 1 }), water: std(0x34452f, { roughness: 0.12, envMapIntensity: 1.3 }),
  };
  for (const k in M) { M[k].name = 'fw_' + k; owned.mat.add(M[k]); }
  return M;
}

export function createWaterFarView({ renderer, mainCamera, loader, skyMaterial, park = false, url = 'assets/models/landmarks/water_far.glb' }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(mainCamera.fov, mainCamera.aspect, 5, 8000);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 48, 24), skyMaterial);
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
  scene.fog = new THREE.Fog(0xc79a92, 300, 6000);
  const hemi = new THREE.HemisphereLight(0xb7a3c4, 0x6e5a4e, 1.35);
  const sun = new THREE.DirectionalLight(0xff9a5c, 2.6);
  scene.add(hemi, sun, sun.target);
  const landmarkGroup = new THREE.Group(); landmarkGroup.name = 'landmarks'; scene.add(landmarkGroup);
  const cityGroup = new THREE.Group(); cityGroup.name = 'city'; scene.add(cityGroup);
  const owned = { geo: new Set(), mat: new Set(), tex: new Set() };
  const M = makeMaterials(renderer, owned);
  const trees = [];
  let quality = 'hi', drawCalls = 0;
  const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _sc = new THREE.Vector3(), _fr = new THREE.Frustum(), _m = new THREE.Matrix4(), _s = new THREE.Sphere();

  if (park) {
    M.plaster.color.set(0xa8a59b);
    M.tree.color.set(0x4a5c3e);
    M.park = parkMaterial(skyMaterial.uniforms);
    owned.mat.add(M.park);
  }
  const load = (path) => new Promise((res, rej) => loader.load(path, res, undefined, rej));
  const district = park ? load('assets/models/landmarks/park_v2.glb').catch(e => {
    console.warn('园区地标加载失败，沿用原水乡远景', e);
    return null;
  }) : null;
  const ready = Promise.all([load(url), district]).then(([gltf, update]) => {
    const extra = update?.scene.children || [];
    const replaced = new Set(extra.map(n => n.name));
    for (const node of [...gltf.scene.children, ...extra]) {
      if (node.parent === gltf.scene && replaced.has(node.name)) {
        node.traverse(o => {
          if (!o.isMesh) return;
          o.geometry.dispose();
          for (const mt of [].concat(o.material)) mt.dispose();
        });
        continue;
      }
      node.traverse((o) => {
        if (!o.isMesh) return;
        const key = o.name.slice(o.name.indexOf('_') + 1);
        for (const mt of [].concat(o.material)) mt.dispose();
        o.material = M[key] || M.concrete;
        if(park && node.name==='oldcity' && ['plaster','tile','concrete'].includes(key)){
          o.material=oldCitySurface(THREE,o.geometry,o.material,key,M.park.uniforms.uDusk);
          owned.mat.add(o.material);
        }
        o.castShadow = o.receiveShadow = false;
        owned.geo.add(o.geometry);
        if (key === 'tree') trees.push(o);
      });
      const l = (park ? FAR_WATER2 : FAR_WATER).landmarks.find((x) => x.id === node.name);
      if (l) { node.position.set(l.x, FAR_WATER.streetY, l.z); node.userData.lm = l; landmarkGroup.add(node); }
      else cityGroup.add(node);
    }
    // 预热：所有网格（连低画质藏起来的树）不做视锥剔除、在 1×1 的图里画一遍，几何体和着色器一次传到显卡 ——
    // 第一次转身看到东边高楼 / 倒影里第一次出现北寺塔时不卡一下，显存用量也不随看过哪些方向变
    const warm = new THREE.WebGLRenderTarget(1, 1), keep = [];
    scene.traverse((o) => { if (o.isMesh) { keep.push([o, o.frustumCulled, o.visible]); o.frustumCulled = false; o.visible = true; } });
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(warm); renderer.render(scene, camera); renderer.setRenderTarget(prev);
    for (const [o, f, v] of keep) { o.frustumCulled = f; o.visible = v; }
    warm.dispose();
    setQuality(quality);
  }).catch((e) => { console.warn('水乡远景加载失败', e); });

  function sync() {
    mainCamera.updateMatrixWorld();
    mainCamera.matrixWorld.decompose(_p, _q, _sc);
    camera.position.copy(_p); camera.quaternion.copy(_q);
    if (camera.fov !== mainCamera.fov || camera.aspect !== mainCamera.aspect || camera.zoom !== mainCamera.zoom) {
      camera.fov = mainCamera.fov; camera.aspect = mainCamera.aspect; camera.zoom = mainCamera.zoom; camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    sky.position.copy(camera.position);
  }
  function render(r, target = null) {
    const prev = r.getRenderTarget(), nu = r.shadowMap.needsUpdate, ac = r.autoClear;
    r.shadowMap.needsUpdate = false;                 // 远景不投影子；别把主场景这一帧的影子更新用掉
    r.setRenderTarget(target); r.autoClear = false; r.clear(true, true, false);
    r.render(scene, camera);
    drawCalls = r.info.render.calls;
    r.setRenderTarget(prev); r.autoClear = ac; r.shadowMap.needsUpdate = nu;
  }
  // 河面倒影用（water_surface.js 的 far）：从给定相机（倒影的镜像相机：位置、朝向、视场照它，近远裁剪面用自己的 5–8000 米）
  // 把远景画进 target；画完相机放回原位，drawCalls 只记主画面那次
  const _kp = new THREE.Vector3(), _kq = new THREE.Quaternion();
  function renderView(r, target, cam) {
    _kp.copy(camera.position); _kq.copy(camera.quaternion);
    const f0 = camera.fov, a0 = camera.aspect, z0 = camera.zoom, dc = drawCalls;
    camera.position.copy(cam.position); camera.quaternion.copy(cam.quaternion);
    camera.fov = cam.fov; camera.aspect = cam.aspect; camera.zoom = cam.zoom; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    sky.position.copy(camera.position);
    render(r, target);
    camera.position.copy(_kp); camera.quaternion.copy(_kq);
    camera.fov = f0; camera.aspect = a0; camera.zoom = z0; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    sky.position.copy(camera.position); drawCalls = dc;
  }
  function applyWeather(W, env) {
    hemi.color.set(W.hemiSky); hemi.groundColor.set(W.hemiGnd); hemi.intensity = W.hemiI * (W.farHemiK ?? 1);
    sun.color.set(W.sunCol); sun.intensity = W.sunI * (W.farSunK ?? 1);
    sun.position.set(W.sun[0], W.sun[1], W.sun[2]).multiplyScalar(1000); sun.target.position.set(0, 0, 0);
    scene.fog.color.set(W.fog); scene.fog.near = W.farFogN ?? W.fogN; scene.fog.far = W.farFogF ?? W.fogF;
    // 照片感 P4：空气透视补丁打上以后（game.js 的 aerialPatch），雾块按 near = 起点、far = 起点 + 1/密度 解读；远景层用 farAerial
    if (W.farAerial && THREE.ShaderChunk.fog_fragment.includes('AERIAL')) { scene.fog.near = W.farAerial.start; scene.fog.far = W.farAerial.start + 1 / W.farAerial.density; }
    // 白天的水乡 V2 需要河口到园区的空气透视。晚霞仍走原有 farAerial。
    if (W.id === 'skyday') { scene.fog.near = 110; scene.fog.far = 4900; }
    if (M.park) {
      const u = M.park.uniforms;
      u.uDusk.value = W.id === 'afterglow' ? 1 : 0;
      u.uMist.value.copy(scene.fog.color);
      // 地标退至分离的两片城区后，保留约 5 km 处湖东剪影；古城雾密度沿用原值。
      const far = {skyday:8950, afterglow:8500, mist:5900, drizzle:6500};
      u.uRange.value.set(scene.fog.near, far[W.id] ?? scene.fog.far);
    }
    scene.environment = env || null;
  }
  function setQuality(q) {
    quality = q === 'lo' || q === 'mid' ? q : 'hi';
    for (const t of trees) t.visible = quality !== 'lo';     // 低画质不画古城里的树
  }
  function stats() {
    _fr.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let vis = 0;
    for (const n of landmarkGroup.children) { const l = n.userData.lm; _s.center.set(l.x, FAR_WATER.streetY + l.height / 2, l.z); _s.radius = l.height * 0.6; if (_fr.intersectsSphere(_s)) vis++; }
    return { drawCalls, landmarks3d: landmarkGroup.children.length, visibleLandmarks: vis };
  }
  function dispose() {
    for (const g of owned.geo) g.dispose(); for (const m of owned.mat) m.dispose(); for (const t of owned.tex) t.dispose();
    sky.geometry.dispose(); scene.clear(); trees.length = 0;
  }
  return { scene, camera, ready, sync, render, renderView, applyWeather, setQuality, stats, dispose, landmarkGroup, cityGroup, skyRadius: SKY_R };
}
