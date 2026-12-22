import {splashUniforms,impactWaves,waterStrikes,waterContact} from './water2_splash.js';
import { riverField, shoreWaves, riverColor } from './water2_river.js';
// 1.8.0 江南水乡河面（计划任务 4）：平面倒影 + 程序生成的细波纹 + 太阳那头的碎金光带，按画质分三档。
// 不透明、偏绿偏浑、看不见底；倒影用菲涅尔混进去（正对着看几乎全是水色，贴着水面看几乎全是倒影）。
// 倒影 = 把主镜头沿水面镜像到水下，画一遍主场景进一张图（斜裁剪面把水面以下的东西切掉），水面着色时按世界坐标投影去取。
// 倒影这一遍：天空球强制打开、scene.background 置空（远景层贴在背景上，进不了倒影 —— 已知取舍），
// 图层 NO_REFL 的东西不画（粒子、弹孔、弹道、手雷轨迹点、狙击反光这类）。
import * as THREE from 'three';
import { townSky } from './water2_weather.js';

export const NO_REFL = 3;

// ---- 外观参数（都在这里调）----
export const WATER_LOOK = {
  body: 0x3e5a46,        // 水体本色（sRGB）：照片感 P4 改翡翠绿（原 0x34452f 浑绿）；还是要暗 —— 读起来像一面暗镜子，倒影才显得出来
  bodyAmb: 0.65,         // 水体 × 天光（W.hemiSky × W.hemiI）
  bodySun: 0.4,          // 水体 × 阳光（× 太阳高度的正弦）
  f0: 0.02,              // 正对着看的反射率（水 ≈ 0.02）
  reflGain: 0.9,         // 倒影亮度（浑水吃掉一点）
  distort: 0.022,        // 波纹把倒影推开多少（倒影图的 uv 比例 × 坡度）
  slope: 0.08,           // 细波纹坡度的标准差（≈ 弧度）。Cox–Munk 实测微风水面 0.07–0.09；太阳 5° 时光带横向宽 ≈ 坡度 / 6（弧度），0.08 ≈ 2°
  slopeX: 1.0,           // 横过河道（x 方向）的坡度再乘这个（< 1 = 风顺着河道吹，波纹主要沿河走）
  glitterK: 90,          // 碎金光带里单个光点的锐度（等价于 pow 指数；越大光点越碎越小、远处平均越暗）。照片感 P4：空气透视把几百米外的光带和两侧往雾色拉平，150 → 90（光点大一点、软一点）
  glitterGain: 22,       // 光带亮度（× 阳光颜色 × 强度 × 菲涅尔）：太阳比天亮得多，光带要明显压过旁边天空的倒影（照片感 P2：木头调亮后两侧倒影亮了，16 → 22）
  glitterMax: 8,         // 光带亮度上限（线性，进色调映射之前），防止泛光糊屏
  // 低画质没有倒影图：河道里（|x| ≤ bankX）反射方向朝岸走，在岸上 bankH 米以下碰到的是岸墙 / 房子，用墙色代替天空（亮度和高画质接近）
  bankX: 3.5, bankH: 7.6, stoneH: 1.6, wall: 0xc2c2bf, stone: 0x807f7a, wallLit: 0.32,   // 照片感 P2/P3：wall / stone 跟着精模新反照率（白墙 sRGB 0.76、条石 0.5）；P4：墙改光照贴图照亮后倒影里暗了，0.55 → 0.32（低画质河面比高画质亮 41% → 量账本）
  clipBias: 0.003,
  res: { hi: 0.5, mid: 0.25, lo: 0 },   // 倒影分辨率 = 画面（绘图缓冲）× 这个；0 = 不画倒影，只用天空照片 + 天色
};

const VERT = /* glsl */`
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// 细波纹：8 道不同方向、波长 2.3 米 → 0.14 米的正弦波叠加（只要坡度）。一个像素盖住的世界尺寸比波长的 1/3 还大，这道波就淡出，
// 淡掉的那部分坡度方差加进光带的“粗糙度”（光斑变宽变暗，远处不闪烁、整体亮度不变）
const FRAG = /* glsl */`
uniform sampler2D tRefl; uniform mat4 uReflMat; uniform float uUseRefl;
uniform sampler2D uSkyTex; uniform float uSkyYaw; uniform float uSkyGain; uniform float uHaze; uniform vec3 uHazeCol;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uBody; uniform float uTime;
uniform vec3 uWallCol; uniform vec3 uStoneCol; uniform vec3 uBank;
uniform float uF0; uniform float uReflGain; uniform float uDistort; uniform float uSlope; uniform float uSlopeX; uniform float uGK; uniform float uGGain; uniform float uGMax;
varying vec3 vW;
#include <fog_pars_fragment>

#ifdef WEST_QUAY
${townSky}
${splashUniforms}
uniform float uRain;
uniform sampler2D uRiver,uBed;
// 每格一个偏心落点。相位错开，波前在格边之前消失。
vec2 rainRing(vec2 p, float time) {
  vec2 cell=floor(p);
  vec3 a=fract(cell.xyx*vec3(.1031,.11369,.13787));
  a+=dot(a,a.yzx+19.19);
  vec3 h=fract((a.xxy+a.yzz)*a.zyx);
  vec2 offset=fract(p)-.5-.32*(h.xy-.5);
  float d=length(offset), t=fract(time+h.z);
  float front=d-.31*t;
  float band=1.-smoothstep(.0,.089,abs(front));
  return offset/max(d,.002)*sin(75.*front)*band*(1.-smoothstep(.1,.95,t));
}
// 从河面沿太阳方向投射到几段实际建筑的临水面，遮住背光屋檐下的光带。
float roofShade(vec3 b,float z,float x,float span,float height) {
  float travel=(b.z-z)/max(-uSunDir.z,.001);
  vec2 hit=b.xy+travel*uSunDir.xy;
  return (1.-smoothstep(span-.22,span+.22,abs(hit.x-x)))*
    (1.-smoothstep(height-.34,height+.34,hit.y))*step(0.,travel);
}
#endif
float gFade(float wl, float px) { return clamp((wl / px - 3.0) / 3.0, 0.0, 1.0); }
// 每道波按它自己方向上的像素跨度淡出（贴着水面看时，沿视线方向的波先淡掉，横向的波还在）；淡掉的坡度方差按 x / z 分开记
void wave(vec2 p, vec2 d, float wl, float a, float sp, inout vec2 g, inout vec2 lost) {
  float u = dot(p, d);
  float f = gFade(wl, max(fwidth(u), 1e-4)), k = 6.2831853 / wl;
  float ph = (u - uTime * sp) * k;
  float s = a * uSlope;
  g += d * (s * f * cos(ph));
  lost += d * d * (0.5 * s * s * (1.0 - f * f));
}
void main() {
  vec2 p = vW.xz;
  vec2 g = vec2(0.0), lost = vec2(0.0);
  wave(p, vec2( 0.80,  0.60), 2.30, 0.60, 0.55, g, lost);
  wave(p, vec2(-0.60,  0.80), 1.70, 0.55, 0.48, g, lost);
  wave(p, vec2( 0.95, -0.31), 1.10, 0.50, 0.41, g, lost);
  wave(p, vec2(-0.20, -0.98), 0.73, 0.48, 0.34, g, lost);
  wave(p, vec2( 0.55,  0.83), 0.47, 0.45, 0.27, g, lost);
  wave(p, vec2(-0.90,  0.44), 0.31, 0.42, 0.22, g, lost);
  wave(p, vec2( 0.31, -0.95), 0.21, 0.40, 0.18, g, lost);
  wave(p, vec2(-0.71, -0.71), 0.14, 0.38, 0.15, g, lost);
  #ifdef WEST_QUAY
    vec2 bank=p+vec2(23.,38.);
    float reach=(1.-smoothstep(11.,15.,abs(bank.x)))*(1.-smoothstep(8.,12.,bank.y))*smoothstep(-.4,0.,bank.y);
    vec2 hull=(bank-vec2(5.9,2.16))/vec2(3.86,1.04);
    float boatShade=1.-smoothstep(.68,1.38,length(hull));
    float spread=length(fwidth(p));
    float gust=.5+.5*sin(bank.x*.83+bank.y*1.52-uTime*.64+sin(bank.y*2.9+.39*uTime));
    float chop=mix(1.,.72+.56*gust+.26*uRain-.29*boatShade,reach);
    g*=chop;
    lost*=chop*chop;
    wave(p, vec2(.42,-.9075),.113,reach*.34,.125,g,lost);
    wave(p, vec2(.983,.184),.085,reach*.31,.11,g,lost);
    ${shoreWaves}
    if(reach>0.){
      float d=length(hull*vec2(1.84,1.));
      vec2 n=hull*vec2(.46,1.);
      g+=reach*.031*n/max(length(n),.01)*sin(21.*d-3.2*uTime)*
        exp(-1.7*max(d-1.,0.))*gFade(.25,max(spread,.0001));
    }
    if(uRain>.0){
        vec2 ripples=rainRing(p*2.1,uTime*1.45)+rainRing(p*2.7+3.17,uTime*1.81);
        g+=.22*ripples*uRain*(1.-smoothstep(.019,.074,spread));
    }
  #endif
  #ifdef WEST_QUAY
    ${impactWaves}
  #endif
  g.x *= uSlopeX; lost.x *= uSlopeX * uSlopeX;
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 V = normalize(cameraPosition - vW);
  float cosT = clamp(dot(N, V), 0.0, 1.0);
  float F = uF0 + (1.0 - uF0) * pow(1.0 - cosT, 5.0);
  vec3 R = reflect(-V, N);

  vec3 refl;
  if (uUseRefl > 0.5) {
    vec4 rc = uReflMat * vec4(vW, 1.0);
    vec2 shift=g*uDistort;
    #ifdef WEST_QUAY
      shift*=1.52+.66*gust+.48*uRain+.73*wake+.32*shoal;
    #endif
    refl = texture2D(tRefl, rc.xy / rc.w + shift).rgb;
  } else {   // 低画质：按反射方向直接查天空照片（和天空球同一套映射、同一道地平线雾）
    vec3 d = normalize(vec3(R.x, abs(R.y), R.z));
    vec2 uv = vec2(fract((atan(d.z, d.x) + uSkyYaw) * 0.15915494 + 0.5), asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
    #ifdef WEST_QUAY
      refl=townDome(uSkyTex,uv,d,uSkyGain);
    #else
      refl = texture2D(uSkyTex, uv).rgb * uSkyGain;
    #endif
    float h = 1.0 - smoothstep(-0.03, 0.06 + uHaze * 0.3, d.y);
    refl = mix(refl, uHazeCol, h * uHaze);
    float rh = length(R.xz);
    #ifdef WEST_QUAY
    // 低画质省去镜面通道。V2 在桥口汇入横河，不能把两岸无限延长成直线。
    float shore=1.-smoothstep(17.,26.,abs(vW.z));
    float crossDist=max(0.,uBank.x-sign(R.x)*vW.x)/max(abs(R.x),.001);
    float hitHeight=crossDist*max(R.y,0.);
    float wall=1.-smoothstep(uBank.y*.6,uBank.y*1.35,hitHeight);
    float beside=1.-smoothstep(uBank.x-.4,uBank.x+.4,abs(vW.x));
    vec3 bankColor=mix(uStoneCol,uWallCol,smoothstep(.7,2.4,hitHeight));
    refl=mix(refl,bankColor,wall*beside*shore*.82);
    #else
    if (abs(vW.x) < uBank.x && abs(R.x) > 1e-3 && rh > 1e-3) {
      float dist = (sign(R.x) * uBank.x - vW.x) / (R.x / rh);   // 水平方向走到岸边的距离
      float hb = dist * R.y / rh;                               // 走到岸边时反射线离水面多高
      if (hb < uBank.y) refl = hb < uBank.z ? uStoneCol : uWallCol;
    }
    #endif
  }
  vec3 col = mix(uBody, refl * uReflGain, F);

  // 碎金光带：在“坡度空间”里算 —— 要把太阳反射进眼睛需要的坡度（半程向量）和这一点实际坡度差多少。
  // 光点本身的锐度 s0 = 1 / (2√K)（等价于 pow(dot(R, sun), K)）；远处淡掉的细纹按 x / z 各自加宽光斑、按面积降低亮度（能量守恒）→
  // 贴着水面往远看，光带拉长成一竖条而不会横向糊开
  vec3 Hh = normalize(V + uSunDir);
  float glit = 0.0;
  if (Hh.y > 0.05 && uSunDir.y > -0.02) {
    vec2 dd = -Hh.xz / Hh.y - g;
    float s0 = 0.25 / uGK;
    vec2 sg = vec2(s0) + lost;
    glit = exp(-0.5 * (dd.x * dd.x / sg.x + dd.y * dd.y / sg.y)) * (s0 / sqrt(sg.x * sg.y));
  }
  #ifdef WEST_QUAY
    ${riverColor}
    if (uSunDir.z<-.01 && reach>0.) {
      vec3 b=vec3(bank.x,vW.y,bank.y);
      float shade=max(roofShade(b,.9,6.,5.2,6.79),roofShade(b,-.32,-6.42,4.31,3.91));
      shade=max(shade,roofShade(b,-7.85,-.56,3.64,7.39));
      glit*=1.-reach*shade;
    }
    glit*=1.-reach*uRain*.96;
    // 水线附近的悬浮物仅影响水体散射，保留掠射角的天空倒影。
    float silt=exp(-.41*max(bank.y,0.))*(.46+.34*gust+.2*sin(2.4*bank.x+bank.y));
    col+=uBody*reach*(1.-F)*(vec3(.25,.07,-.23)*silt+vec3(-.14,-.09,-.15));
  #endif
  col += min(uSunCol * (uGGain * F * glit), vec3(uGMax));

  #ifdef WEST_QUAY
    // 西岸墙根和泊船吃掉一部分天空反射，限定在本段外河。
    float bankMask=(1.-smoothstep(10.8,13.,abs(bank.x)))*smoothstep(-.25,.1,bank.y);
    float stepShade=(1.-smoothstep(1.31,1.91,abs(bank.x+.83)))*(1.-smoothstep(3.44,4.47,bank.y));
    float fall=bankMask*max(max(stepShade,.9*boatShade),exp(-1.3*max(bank.y,0.)));
    col*=mix(vec3(1.),vec3(.34,.44,.39),fall*.80);
  #endif
  #ifdef WEST_QUAY
    col=mix(col,vec3(.83,.94,.89)*(.72+.22*min(1.,uSunCol.r)),min(.87,froth));
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/**
 * @param {{ renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
 *   rects: {x0:number,x1:number,z0:number,z1:number}[], y: number, quality: 'hi'|'mid'|'lo',
 *   sky?: THREE.Object3D, skyU?: object }} o
 *   sky / skyU：天空球和它的 uniforms（倒影这一遍要打开天空球；低画质按反射方向查同一张天空照片）
 */
export function createWaterSurface({ renderer, scene, camera, rects, y, westQuay = false, town=null, layout=null, body = WATER_LOOK.body, quality = 'hi', sky = null, skyU = null, far = null }) {
  // 网格：每块矩形两个三角形，本地 y = 0，mesh.position.y = 水面高度
  const pos = [], idx = [];
  for (const r of rects) {
    const b = pos.length / 3;
    pos.push(r.x0, 0, r.z0, r.x1, 0, r.z0, r.x1, 0, r.z1, r.x0, 0, r.z1);
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeBoundingSphere(); geo.computeBoundingBox();

  const L = WATER_LOOK;
  const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    tRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uUseRefl: { value: 1 },
    uSkyTex: { value: null }, uSkyYaw: { value: 0 }, uSkyGain: { value: 1 }, uHaze: { value: 0.3 }, uHazeCol: { value: new THREE.Color(0x888888) },
    uSunDir: { value: new THREE.Vector3(0, 0.1, -1).normalize() }, uSunCol: { value: new THREE.Color(3, 2, 1) }, uBody: { value: new THREE.Color(0.02, 0.03, 0.02) },
    uWallCol: { value: new THREE.Color(0.3, 0.3, 0.3) }, uStoneCol: { value: new THREE.Color(0.15, 0.15, 0.15) }, uBank: { value: new THREE.Vector3(L.bankX, L.bankH, L.stoneH) },
    uTime: { value: 0 }, uF0: { value: L.f0 }, uReflGain: { value: L.reflGain }, uDistort: { value: L.distort }, uSlope: { value: L.slope }, uSlopeX: { value: L.slopeX },
    uGK: { value: L.glitterK }, uGGain: { value: L.glitterGain }, uGMax: { value: L.glitterMax },
  }]);
  if (skyU) { u.uSkyTex = skyU.uTex; u.uSkyYaw = skyU.uSkyYaw; u.uSkyGain = skyU.uGain; u.uHaze = skyU.uHaze; if (skyU.fogColor) u.uHazeCol = skyU.fogColor; }   // 同一个 uniform 对象：天气一换自动跟上
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, fog: true });
  const strikes=westQuay ? waterStrikes(THREE,scene,NO_REFL) : null;
  let strikeQuality=quality;
  if (westQuay) {
    Object.assign(u,strikes.uniforms);
    mat.defines.WEST_QUAY=1;
    u.uRiver={value:riverField(THREE,layout,town.shore,town.props)};
    const bed=new THREE.TextureLoader().load('assets/tex/water/bed_diff.jpg');
    bed.wrapS=bed.wrapT=THREE.RepeatWrapping;
    bed.colorSpace=THREE.SRGBColorSpace;
    u.uBed={value:bed};
    u.uRain={value:0};
    u.uTownSky=skyU?.uTownSky??{value:0};
    u.uTownSun=u.uSunDir;
  }
  mat.name = 'water_surface';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'water_surface'; mesh.position.y = y;
  mesh.userData.noRoof = true; mesh.userData.noMerge = true;
  scene.add(mesh); mesh.updateMatrixWorld(true);

  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true });
  rt.texture.generateMipmaps = false; rt.texture.name = 'water_refl';
  u.tRefl.value = rt.texture;
  const rcam = new THREE.PerspectiveCamera();
  const boxes = rects.map((r) => new THREE.Box3(new THREE.Vector3(r.x0, y - 0.1, r.z0), new THREE.Vector3(r.x1, y + 0.1, r.z1)));
  const _sz = new THREE.Vector2(), _cp = new THREE.Vector3(), _la = new THREE.Vector3(), _rot = new THREE.Matrix4(), _pm = new THREE.Matrix4();
  const _fr = new THREE.Frustum(), _pl = new THREE.Plane(), _clip = new THREE.Vector4(), _q = new THREE.Vector4(), UP = new THREE.Vector3(0, 1, 0);
  const sunDir = new THREE.Vector3(), cA = new THREE.Color(), cB = new THREE.Color();
  let scale = 0, t = 0, passes = 0, fov = null;

  function setQuality(q) {
    strikeQuality=q;
    scale = L.res[q] ?? L.res.hi;
    u.uUseRefl.value = scale > 0 ? 1 : 0;
    if (!scale) rt.setSize(1, 1);
  }
  setQuality(quality);

  // Reuse the last projection for a still camera. Moving or aiming refreshes immediately.
  const lastPos=new THREE.Vector3(),lastTurn=new THREE.Quaternion(),lastProjection=new THREE.Matrix4();
  let lastTime=-1, lastWeather;
  function renderReflection(weather) {
    passes = 0;
    // 倒影镜头每帧跟着主镜头（视场、近远裁剪面），即使这一帧不用画
    camera.updateMatrixWorld();
    _cp.setFromMatrixPosition(camera.matrixWorld);
    _rot.extractRotation(camera.matrixWorld);
    _la.set(0, 0, -1).applyMatrix4(_rot).add(_cp);
    rcam.position.set(_cp.x, 2 * y - _cp.y, _cp.z);
    rcam.up.set(0, 1, 0).applyMatrix4(_rot); rcam.up.y = -rcam.up.y;
    rcam.lookAt(_la.x, 2 * y - _la.y, _la.z);
    rcam.fov = camera.fov; rcam.aspect = camera.aspect; rcam.near = camera.near; rcam.far = camera.far;
    rcam.updateMatrixWorld();
    rcam.projectionMatrix.copy(camera.projectionMatrix);
    fov = rcam.fov;
    if (!scale) return;
    renderer.getDrawingBufferSize(_sz);
    const w = Math.max(1, Math.round(_sz.x * scale)), h = Math.max(1, Math.round(_sz.y * scale));
    if (rt.width !== w || rt.height !== h) {rt.setSize(w,h);lastTime=-1;}
    if (_cp.y <= y + 0.02 || !mesh.visible) return;
    _fr.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (!boxes.some((b) => _fr.intersectsBox(b))) return;   // 这一帧看不到水：不画
    // Keep the matching reflection projection until refresh. Water normals,
    // impact ripples and aiming still update on every displayed frame.
    if (westQuay && lastWeather===weather && t-lastTime<.045 &&
        camera.projectionMatrix.equals(lastProjection) &&
        lastPos.distanceToSquared(_cp)<.15**2 &&
        Math.abs(lastTurn.dot(camera.quaternion))>.99985) return;
    lastTime=t;
    lastWeather=weather;
    lastPos.copy(_cp);
    lastTurn.copy(camera.quaternion);
    lastProjection.copy(camera.projectionMatrix);
    u.uReflMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(rcam.projectionMatrix).multiply(rcam.matrixWorldInverse);
    // 斜裁剪近平面 = 水面（水面以下的河底、岸墙、人的小腿不进倒影）
    _pl.setFromNormalAndCoplanarPoint(UP, _la.set(0, y, 0)).applyMatrix4(rcam.matrixWorldInverse);
    _clip.set(_pl.normal.x, _pl.normal.y, _pl.normal.z, _pl.constant);
    const e = rcam.projectionMatrix.elements;
    _q.set((Math.sign(_clip.x) + e[8]) / e[0], (Math.sign(_clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    _clip.multiplyScalar(2 / _clip.dot(_q));
    e[2] = _clip.x; e[6] = _clip.y; e[10] = _clip.z + 1 - L.clipBias; e[14] = _clip.w;
    rcam.projectionMatrixInverse.copy(rcam.projectionMatrix).invert();
    rcam.layers.mask = camera.layers.mask & ~(1 << NO_REFL);

    // 有远景层（任务 5）：远景（天空、古城屋顶、北寺塔、东边高楼）先从镜像相机画进倒影，主场景清掉深度再叠上去；没有就主场景自己开天空球
    const keepRT = renderer.getRenderTarget(), keepBg = scene.background, keepSky = sky ? sky.visible : true, keepAC = renderer.autoClear;
    mesh.visible = false; scene.background = null; if (sky) sky.visible = !far;
    try {
      if (far) far.renderView(renderer, rt, rcam);
      renderer.setRenderTarget(rt); renderer.autoClear = false;
      if (far) renderer.clearDepth(); else renderer.clear();
      renderer.render(scene, rcam);
      passes = 1;
    } finally {
      renderer.autoClear = keepAC;
      renderer.setRenderTarget(keepRT); mesh.visible = true; scene.background = keepBg; if (sky) sky.visible = keepSky;
    }
  }

  function update(dt, W) {
    strikes?.update(dt||0,W,strikeQuality);
    t += dt || 0; u.uTime.value = t;
    if (W) {
      if (westQuay) {
        u.uRain.value=W.drizzle ? .63 : W.rain?1:0;
        u.uSlope.value=L.slope*(W.ripple??1);
        u.uGGain.value=L.glitterGain*(W.glitter??1);
        u.uGMax.value=W.skyKind===3 ? 1.25 : L.glitterMax;
      }
      sunDir.fromArray(W.sun || [0.476, 0.809, 0.346]).normalize(); u.uSunDir.value.copy(sunDir);
      u.uSunCol.value.set(W.sunCol ?? 0xffffff).multiplyScalar(W.sunI ?? 1);
      cA.set(W.hemiSky ?? 0xffffff).multiplyScalar((W.hemiI ?? 0.5) * L.bodyAmb);
      cB.copy(u.uSunCol.value).multiplyScalar(Math.max(sunDir.y, 0) * L.bodySun);
      u.uBody.value.set(body).multiply(cA.add(cB));
      if (westQuay && W.skyKind) u.uBody.value.lerp(cA.set(W.fog),W.drizzle ? .046 : .017);
      cA.set(W.hemiSky ?? 0xffffff).multiplyScalar((W.hemiI ?? 0.5) * L.wallLit);   // 岸墙大多背光：只算天光
      u.uWallCol.value.set(L.wall).multiply(cA); u.uStoneCol.value.set(L.stone).multiply(cA);
    }
    renderReflection(W?.id);
  }

  return {
    mesh, update, setQuality, strikes,
    contact: (o,d,limit)=>waterContact(o,d,limit,rects),
    stats: () => ({ contacts:strikes?.uniforms.uContacts.value||0, reflRes: scale ? [rt.width, rt.height] : null, fov, passes }),
    dispose() { strikes?.dispose(); scene.remove(mesh); u.uRiver?.value.dispose(); u.uBed?.value.dispose(); geo.dispose(); mat.dispose(); rt.dispose(); },
  };
}
