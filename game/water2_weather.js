// V2 复用项目里的 CC0 全景。方位角依水乡罗盘，镜面和主镜头共用太阳方向。
import { bearingToDir } from './water_data.js';

export const townWeatherIds = ['skyday','mist','drizzle','afterglow'];
export function townIndex(list, id) {
  return list.findIndex(w=>w.id===(townWeatherIds.includes(id)?id:'skyday'));
}
export function townPresets() {
  function preset(az, el, u, weather) {
    return {
      only:'water2',day:true,sun:bearingToDir(az,el),skyYaw:2*Math.PI*(u-.5)-az*Math.PI/180,
      deep:0x243831,scatter:0x365050,spec:.5,specCol:0xffeed8,chop:.6,
      shadowExt:76,fill:.04,fillIn:.13,dimIn:.43,dimOut:.19,
      vmHemi:1.5,vmSunI:1.25,vmSunCol:0xffeed6,vmEnv:.92,vmRim:.82,
      sat:.95,tint:[1,1,1],vig:.12,aoI:3.3,contrast:1.035,bloom:.068,
      ...weather
    };
  }
  return [
    // 晨光来自园区方向。主雾以米计，独立的地标层保留城市剪影。
    preset(83,10,.601,{
      id:'mist',name:'清晨薄雾',sky:'sky_afternoon.jpg',skyGain:.76,skyKind:1,
      sunCol:0xffd7a1,sunI:1.58,hemiSky:0xe1e5eb,hemiGnd:0x9d907e,hemiI:1.44,
      fog:0xbfc9c8,fogN:4,fogF:109,farFogN:-2460,farFogF:2770,haze:.55,exp:1.04,
      farSunK:.72,farHemiK:.84,lamps:.22,ripple:.59,glitter:.23,sat:.89
    }),
    preset(113,44,.587,{
      id:'drizzle',name:'江南细雨',sky:'sky_overcast.jpg',skyGain:.79,skyKind:2,
      sunCol:0xedeff1,sunI:.46,hemiSky:0xd9e2e2,hemiGnd:0x918b7c,hemiI:1.82,
      fog:0xaab7b8,fogN:9,fogF:142,farFogN:-1720,farFogF:3440,haze:.67,exp:1.11,
      rain:true,wet:true,drizzle:true,lamps:.58,ripple:.88,glitter:.014,
      vmSunI:.67,vmSunCol:0xdfe8ea,sat:.84,aoI:2.9
    }),
    // the_sky_is_on_fire 的亮云中心在 U≈.655。独立压低天空和碎金，不压暗巷道。
    preset(266,6.8,.655,{
      id:'afterglow',name:'水乡晚霞',sky:'sky_sunset.jpg',skyGain:.63,skyKind:3,
      sunCol:0xffaf70,sunI:1.67,hemiSky:0xd1c9d9,hemiGnd:0xb38a70,hemiI:1.36,
      fog:0xc79c8e,fogN:31,fogF:338,farFogN:-230,farFogF:4750,haze:.155,exp:1.025,
      farSunK:.84,lamps:1,ripple:.78,glitter:.078,
      vmSunCol:0xffbf8b,vmHemi:1.28,vmEnv:.81,vmRim:1.02,contrast:1.052
    })
  ];
}

// 背景与低画质水面使用同一个天空函数。日轮在天球上，接受屋顶、远景的深度遮挡。
export const townSky = /* glsl */`
uniform float uTownSky;
uniform vec3 uTownSun;
vec3 townDome(sampler2D photo,vec2 uv,vec3 d,float gain){
  if(uTownSky==1.) {
    // 将原始 19.5 度云层亮区平滑移到东侧晨光的高度，保持地平线连续。
    float lift=max(uv.y-.5,0.);
    uv.y+=.0528*min(1.,lift*18.)*(1.-smoothstep(.06,.49,lift));
  }
  vec3 c=texture2D(photo,uv).rgb*gain;
  float alt=max(0.,d.y), r=length(d-uTownSun);
  if(uTownSky==1.) {
    float low=exp(-alt*3.6);
    c=mix(c*vec3(.96,1.06,1.04),vec3(.66,.72,.72),.23+.24*low);
    float glow=exp(-2.6*r);
    c=mix(c,vec3(1.35,.84,.45),glow*.78)+vec3(.45,.28,.14)*exp(-15.*r);
  }else if(uTownSky==2.){
    // 天空原片的经度接缝，跨缝两侧逐渐混合。
    float seam=min(uv.x,1.-uv.x);
    if(seam<.012) c=mix(c,texture2D(photo,vec2(1.-uv.x,uv.y)).rgb*gain,.5*(1.-smoothstep(0.,.012,seam)));
    float lum=dot(c,vec3(.21,.72,.07));
    c=mix(vec3(lum),c,.53)*vec3(.95,1.04,1.03);
  }else if(uTownSky==3.){
    float belt=exp(-alt*4.);
    c*=mix(vec3(.77,.84,1.03),vec3(1.19,.82,.68),belt);
    c=c/(1.+.48*c);
    c+=vec3(.4,.105,.025)*exp(-5.4*r)+vec3(.6,.23,.046)*exp(-31.*r);
    float disk=1.-smoothstep(.0074,.0094,r);
    c+=vec3(4.9,2.4,.75)*disk;
  }
  return c;
}
`;

// 只在 V2 加载页安装。仍使用 Three 的 fogNear / fogFar，短视距时贴水的雾更浓。
// 从视空间恢复世界高度，桥面和河底的倒影镜头也取同一层雾。
export function installTownFog(C) {
  const decl='\n#ifdef USE_FOG\nvarying float vBankY;\n#endif\n';
  C.fog_pars_vertex+=decl;
  C.fog_pars_fragment+=decl;
  C.fog_vertex+='\n#ifdef USE_FOG\nvBankY=cameraPosition.y+(vec4(mvPosition.xyz,0.)*viewMatrix).y;\n#endif\n';
  // 主场景的雾随距离逐渐饱和，避免近岸墙脚比远处屋顶更早消失。
  // 数公里外的独立远景层继续按原来的裁剪范围计算。
  C.fog_fragment=C.fog_fragment.replace('float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',`
    float fogFactor=smoothstep(fogNear,fogFar,vFogDepth);
    if(fogFar<180.){
      float path=max(0.,vFogDepth-fogNear)/(fogFar-fogNear);
      float layer=(1.-smoothstep(-1.7,5.6,vBankY))*(1.-smoothstep(100.,180.,fogFar));
      float depth=path*(.63+path*.81+layer*.94);
      fogFactor=1.-exp(-depth);
    }`);
}

// 每盏廊灯在 XZ 平面烘一份衰减。几何合批后只采一次纹理，不为每根柱子再画阴影。
export function streetLight(THREE,props,opaque,glass) {
  const W=320,H=240, scale=4;
  const pixels=new Uint8Array(W*H);
  for (const p of props) {
    if (p.model!=='lantern_a'||p.quayLamp) continue;
    const x=p.x*scale+W/2,z=p.z*scale+H/2;
    for(let j=Math.max(0,Math.floor(z-20));j<Math.min(H,z+20);j++){
      for(let i=Math.max(0,Math.floor(x-20));i<Math.min(W,x+20);i++){
        const d2=((j+.5-z)**2+(i+.5-x)**2)/(scale*scale);
        pixels[j*W+i]=Math.min(255,pixels[j*W+i]+Math.round(250*Math.exp(-d2*.27)));
      }
    }
  }
  const tex=new THREE.DataTexture(pixels,W,H,THREE.RedFormat);
  tex.magFilter=tex.minFilter=THREE.LinearFilter;
  tex.needsUpdate=true;
  const amount={value:0}, rain={value:0};
  for(const m of [...opaque,glass]){
    const isGlass=m===glass;
    m.userData.quayWet=true;
    m.customProgramCacheKey=()=>isGlass?'town-screen':'town-walk';
    m.onBeforeCompile=sh=>{
      sh.uniforms.uLanterns={value:tex};
      sh.uniforms.uEvening=amount;
      sh.uniforms.uDrizzle=rain;
      sh.vertexShader='varying vec3 vLane; varying float vLaneUp;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvLaneUp=abs((mat3(modelMatrix)*objectNormal).y); vLane=(modelMatrix*vec4(transformed,1.)).xyz;');
      sh.fragmentShader='varying vec3 vLane; varying float vLaneUp; uniform sampler2D uLanterns; uniform float uEvening,uDrizzle;\n'+sh.fragmentShader;
      if (isGlass) {
        sh.fragmentShader=sh.fragmentShader.replace('#include <aomap_fragment>',`
          #include <aomap_fragment>
          // 按开间分配明暗，窗棂由实际木构遮挡。
          float room=fract(sin(floor((vLane.x+vLane.z)*.21)*2.37+floor(vLane.y/3.)*5.73)*57.31);
          float pane=fract(sin(floor((vLane.x+vLane.z)*2.71)*1.63+floor(vLane.y/3.)*3.45)*92.3);
          vec3 sight=normalize(vViewPosition);
          float grazing=pow(1.-abs(dot(normal,sight)),3.);
          totalEmissiveRadiance+=vec3(.027,.048,.058)*(.27+.73*pane+grazing)*(1.-.88*uEvening);
          float curtain=.74+.19*sin(2.76*(vLane.x+vLane.z))+.07*cos(vLane.y*4.);
          totalEmissiveRadiance+=uEvening*vec3(.94,.388,.119)*curtain*(.59+.41*pane)*(.024+.94*smoothstep(.28,.86,room));
        `);
      }else{
        sh.fragmentShader=sh.fragmentShader.replace('#include <roughnessmap_fragment>',`
          #include <roughnessmap_fragment>
          vec2 laneUV=vLane.xz/vec2(80.,60.)+.5;
          float lamp=texture2D(uLanterns,laneUV).r;
          float floorN=vLaneUp;
          #ifdef TOWN_ALLEY
            float exposed=1.-lane.b*(1.-smoothstep(3.35,4.1,vLane.y));
          #else
            float exposed=1.-smoothstep(.03,.35,lamp);
          #endif
          float ripples=.58+.25*sin(vLane.x*4.3+sin(vLane.z*2.7))+.15*cos(5.6*vLane.z);
          float film=uDrizzle*(.23+floorN*.79*ripples*exposed);
          // 钟形灯影周围的湿石反光更散，露天积水沿石纹断开。
          float damp=uDrizzle*floorN*exposed*smoothstep(.31,.81,ripples+(roughnessFactor-.65)*.36);
          diffuseColor.rgb*=1.-.49*film;
          roughnessFactor=mix(roughnessFactor,.16,min(1.,film+.19*damp));
        `).replace('#include <aomap_fragment>',`
          #include <aomap_fragment>
          float height=1.-smoothstep(3.6,4.25,vLane.y);
          float pool=lamp*height*(.81+.66*smoothstep(.4,3.1,vLane.y));
          reflectedLight.indirectDiffuse+=uEvening*pool*diffuseColor.rgb*vec3(1.26,.51,.135);
        `);
      }
    };
  }
  return w=>{amount.value=w.lamps??0;rain.value=w.drizzle?1:0;};
}
