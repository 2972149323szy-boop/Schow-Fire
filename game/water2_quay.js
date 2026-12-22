// 西河埠临水材质。使用米制世界坐标，合批及河面镜像时保持纹理位置不变。
// 原有水乡的噪声和基础返潮函数由 game.js 的 grimeHook 注入。
const FINISH = {
  bank_plaster:'LIMEWASH',bank_plaster_base:'LIMEWASH',bank_granite:'STONE',
  bank_slab:'STONE',bank_wood_dark:'TIMBER',bank_wharf:'TIMBER',bank_tile:'ROOF',
  bank_glass:'SCREEN',bank_lime:'PAPER',bank_ivy:'LEAF'
};
const MODE = {LIMEWASH:1,STONE:4,TIMBER:6,ROOF:5};
// gr=2 时会染上水线，因此无基础做旧的曲面走独立分支。
// 同一套参数供主镜头、镜面、后加载的资产和切换画质时重编译的材质共用。
export function quayLight(THREE) {
  const sky={value:new THREE.Vector3(1,0,0)}, direction={value:new THREE.Vector3(0,1,0)};
  // 四盏灯笼共用一份独立的绢面，不影响城内其它灯笼。
  let silk,street,lamps=0;
  function lightSilk() {
    if (street) street.emissive.setRGB(.35+2.21*lamps,.042+.48*lamps,.014+.068*lamps);
    if (!silk) return;
    const on=sky.value.z+.74*sky.value.y;
    silk.emissive.setRGB(.22+1.65*on,.021+.233*on,.006+.025*on);
  }
  return {
    lantern(root,quay=true) {
      root.traverse(o=>{
        if (!o.isMesh || o.material.name!=='prop_silk_red') return;
        if (!quay) {
          street=o.material;
          street.userData.quayWet=true;
          lightSilk();
          return;
        }
        if (!silk) {
          silk=o.material.clone();
          silk.userData.quayWet=true;
          lightSilk();
        }
        o.material=silk;
      });
    },
    update(w) {
      lamps=w.lamps??0;
      const sun=direction.value.fromArray(w.sun).normalize();
      const high=THREE.MathUtils.smoothstep(sun.y,.22,.72);
      sky.value.set(Math.min(1,w.sunI/2.6),w.drizzle ? .6 : w.wet?1:0,w.id==='mist' ? .22 : (1-high)*(w.rain?0:1));
      lightSilk();
    },
    attach(sh) {
      sh.uniforms.qSky=sky;
      sh.uniforms.qDir=direction;
      sh.fragmentShader='uniform vec3 qSky, qDir;\n'+sh.fragmentShader;
    }
  };
}
// 用世界坐标计算同一阵风，合批前后和镜像内的柳梢相位保持一致。
export function finishCanopy(mesh,light,time,T) {
  const m=mesh.material;
  const willow=m.name==='prop_leaf_willow';
  m.alphaTest=willow ? .32 : .36;
  m.userData.quayWet=true;
  m.customProgramCacheKey=()=>willow?'quay-willow':'quay-leaf';
  function bend(sh){
    sh.uniforms.bankTime=time;
    sh.vertexShader='uniform float bankTime; varying vec3 leafPos;\n'+sh.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 anchor=(modelMatrix*vec4(position,1.)).xyz;
      float gust=sin(dot(anchor.xz,vec2(.37,.23))+bankTime*1.36)
               +.34*sin(anchor.z*1.7+bankTime*2.16+anchor.y*.94);
      // 叶片 UV.y 从挂点的 0 到叶尖的 1。树干不参加形变。
      float shift=gust*${willow?'uv.y*uv.y*.145':'smoothstep(.2,3.,anchor.y)*.027'};
      transformed+=vec3(shift,.02*abs(shift),.39*shift)*mat3(modelMatrix);
      leafPos=anchor;
    `);
  }
  // 与接收阴影的地面共用同一时刻。柳条摆幅大，单独同步它的深度通道。
  if(willow){
    const depth=new T.MeshDepthMaterial({map:m.map,alphaTest:m.alphaTest,side:T.DoubleSide,depthPacking:T.RGBADepthPacking});
    depth.customProgramCacheKey=()=>'willow-shadow';
    depth.onBeforeCompile=bend;
    mesh.customDepthMaterial=depth;
  }
  m.onBeforeCompile=sh=>{
    light.attach(sh);
    bend(sh);
    sh.fragmentShader='varying vec3 leafPos;\n'+sh.fragmentShader.replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      vec3 toSun=normalize(mat3(viewMatrix)*qDir);
      float back=pow(max(dot(-normalize(vViewPosition),toSun),0.),3.);
      float rim=.45+.55*abs(dot(normal,toSun));
      float top=smoothstep(1.,8.8,leafPos.y);
      vec3 through=mix(vec3(1.21,1.09,.64),vec3(1.62,1.02,.42),qSky.z);
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*through*(.41+.31*top+rim*qSky.x*(.55+back*1.64));
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=mix(.82,.58,qSky.y);
      float chlorophyll=dot(diffuseColor.rgb,vec3(.22,.69,.09));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.68,.85,.72)*chlorophyll,.27);
      float spray=sin(dot(leafPos,vec3(1.61,.73,.67)))*.12;
      diffuseColor.rgb*=mix(vec3(1.15,.97,1.06),vec3(.98,.82,.95),qSky.y)
        *(.85+.26*smoothstep(.4,7.,leafPos.y)+spray);
    `);
  };
}
export function finishQuay(m, grimeHook, light) {
  const type=FINISH[m.name];
  if (!type) return;
  const mode=MODE[type];
  m.userData.quayWet=true;
  m.customProgramCacheKey=()=>'quay05-'+type;
  m.onBeforeCompile=sh=>{
    light.attach(sh);
    if (mode) grimeHook(sh,mode);
    else {
      sh.vertexShader='varying vec3 vWp;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz;');
      sh.fragmentShader='varying vec3 vWp;\n'+sh.fragmentShader;
    }
    sh.defines={...sh.defines,['QUAY_'+type]:1};
    sh.fragmentShader=sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n'+weather)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n'+finish)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n'+bounce);
  };
}
const weather=`
  vec3 qp=vWp+vec3(23.,0.,38.);
  float qh=qp.y, qs=qp.x+qp.z;
  // 挑廊下留干，靠水的水平表面最先湿，檐下深处只有漫射补光。
  float shelter=smoothstep(.65,1.46,qp.x)*(1.-smoothstep(10.5,11.32,qp.x))
    *(1.-smoothstep(-.5,.56,qp.z))*(1.-smoothstep(6.37,6.85,qh));
  float wetQ=qSky.y*(1.-.93*shelter);
  #ifdef QUAY_LIMEWASH
    vec2 uvQ=vec2(qs,qh);
    float freckles=gFbm(uvQ*13.1);
    float run=gFbm(uvQ*vec2(6.8,0.71));
    float stain=gFbm(uvQ*vec2(1.2,2.7)+14.2)*0.68+freckles*.32;
    float splash=1.-smoothstep(.18,1.48,qh-.67*(run-.45));
    float drip=1.-smoothstep(.015,.29,abs(qh-3.83));
    float crest=1.-smoothstep(.06,.52,abs(3.92-qh));
    float wall=1.-smoothstep(.55,.93,abs(vNw.y));
    float flake=smoothstep(.56,.66,stain+.19*splash+.075*run-.135);
    float coarse=smoothstep(.33,.67,run);
    float blotch=wall*clamp(.56*splash+.31*drip+.16*coarse+.17*crest,0.,1.);
    diffuseColor.rgb*=mix(vec3(1.04,1.015,.96),vec3(.49,.44,.38),blotch);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.226,.192,.15)*(.65+freckles),flake*wall*.69);
    diffuseColor.rgb*=1.-.18*coarse*(.32+drip+.54*splash);
    // 墙皮剥落只在飞溅带和檐下漏水处集中，保留大片白灰。
    float broken=.55*stain+.29*freckles+.16*run+.14*splash+.065*drip;
    float loss=smoothstep(.661,.723,broken)*wall;
    float flakeEdge=smoothstep(.648,.669,broken)*(1.-loss)*wall;
    diffuseColor.rgb*=1.-.23*flakeEdge;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.185,.149,.112)*(.47+freckles),loss*.82);
    diffuseColor.rgb*=1.-wetQ*(.13+.3*splash+.15*coarse);
  #elif defined(QUAY_STONE)
    vec2 uvQ=vec2(qs+0.26*qp.z,qh);
    float chip=gFbm(uvQ*14.);
    float edge=gFbm(uvQ*vec2(1.5,3.4))*.6+chip*.4;
    float soaked=1.-smoothstep(-1.38,-.55,qh+.51*(edge-.5));
    float moss=smoothstep(.44,.64,edge+.15*soaked)*(.21+.77*soaked);
    float salt=1.-smoothstep(.03,.16,abs(qh+1.09+(edge-.5)*.49));
    diffuseColor.rgb*=mix(vec3(1.04,1.,.95),vec3(.52,.62,.54),soaked);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.052,.079,.023)*(.48+chip),moss*.78);
    diffuseColor.rgb+=vec3(.036,.031,.021)*salt;
    float tread=smoothstep(.75,.97,vNw.y)*(1.-smoothstep(.14,1.21,abs(qp.x+.83)))*step(0.,qp.z);
    diffuseColor.rgb*=1.+.25*tread;
    // 固定花盆与桌凳的落地阴影，小件自身由游戏实时投影。
    float shadeQ=0.;
    for(int i=0;i<5;i++){
      float rootX=i==0?-9.1:i==1?-8.43:i==2?-5.67:i==3 ? .94 : 8.1;
      vec2 delta=qp.xz-vec2(rootX,-.63);
      shadeQ+=exp(-dot(delta,delta)*11.);
    }
    diffuseColor.rgb*=1.-.6*shadeQ*step(.17,qh);
  #elif defined(QUAY_TIMBER)
    float grain=gFbm(vec2(qs*19.,qh*1.8));
    float silver=gFbm(vec2(qs*3.8,qh*.71)+6.5);
    float exposed=smoothstep(.37,.65,.36*grain+.64*silver);
    float base=1.-smoothstep(.22,1.05,qh+(grain-.5)*.25);
    vec3 oldColour=vec3(.125,.092,.062)*(.5+grain);
    diffuseColor.rgb=mix(diffuseColor.rgb,oldColour,.35*exposed);
    diffuseColor.rgb*=vec3(1.13,1.04,.94)*(1.-.45*base);
  #elif defined(QUAY_ROOF)
    float patina=gFbm(qp.xz*2.15);
    diffuseColor.rgb*=vec3(1.08,1.055,.96)*(.68+.59*patina);
  #endif
`;
const finish=`
  #ifdef QUAY_STONE
    roughnessFactor=mix(roughnessFactor,.34+.16*chip,soaked*.91);
    roughnessFactor*=1.-.22*tread;
  #elif defined(QUAY_TIMBER)
    roughnessFactor=mix(.49,.91,exposed);
  #endif
  #if defined(QUAY_STONE) || defined(QUAY_ROOF) || defined(QUAY_TIMBER)
    float waterFilm=wetQ*mix(.48,1.,smoothstep(.1,.9,vNw.y));
    diffuseColor.rgb*=1.-waterFilm*.41;
    roughnessFactor=mix(roughnessFactor,.27,waterFilm*.89);
  #endif
`;
// 只加到漫反射部分。木廊受石板反光，水线附近有衰减的蓝绿色反光。
const bounce=`
  float porch=smoothstep(.35,1.3,qp.x)*(1.-smoothstep(10.35,11.25,qp.x))
    *smoothstep(-2.3,-1.7,qp.z)*(1.-smoothstep(.17,.93,qp.z));
  float river=exp(-.63*max(0.,qh+1.3))*smoothstep(-1.2,.32,qp.z);
  vec3 qlight=vec3(.37,.275,.185)*porch+vec3(.085,.215,.178)*river;
  qlight*=mix(vec3(1.),vec3(1.24,.88,.57),qSky.z)*(.4+.6*qSky.x);
  reflectedLight.indirectDiffuse+=diffuseColor.rgb*qlight;
  #ifdef QUAY_TIMBER
    // 灯笼照亮相邻的柱子、梁底，避免额外实时光源及投影。
    float lampX=min(abs(abs(qp.x-6.)-1.49),abs(abs(qp.x-6.)-4.26));
    vec3 delta=vec3(lampX,qh-2.75,qp.z-.25);
    reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.22,.33,.078)*
        (qSky.z+.74*qSky.y)*exp(-2.4*dot(delta,delta));
  #endif
  #if defined(QUAY_SCREEN) || defined(QUAY_PAPER)
    // 仅茶楼窗内有暖光，布幌与晾衣不发光。
    float screen=porch*smoothstep(.92,1.41,qh)*(1.-smoothstep(6.04,6.44,qh));
    float bright=.71+.29*cos(qp.x*2.2+floor(qh/3.)*2.7);
    float frames=1.-.24*smoothstep(.35,.5,abs(fract(qp.x*2.45)-.5));
    float lightQ=.56+qSky.z*.84+qSky.y*.54;
    float inside=1.-smoothstep(.57,.79,abs(qp.x-6.));
    float backing=mix(.48,.93,smoothstep(3.3,4.,qh));
    totalEmissiveRadiance+=screen*bright*frames*lightQ*vec3(.196,.097,.034)*mix(1.,backing,inside);
    #ifdef QUAY_PAPER
      float pendant=inside*smoothstep(5.3,5.37,qh)*(1.-smoothstep(5.75,5.81,qh));
      totalEmissiveRadiance+=pendant*vec3(1.25,.58,.17)*(.21+.69*qSky.z+.54*qSky.y);
    #endif
  #elif defined(QUAY_LEAF)
    reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.35,.42,.14)*(.55+.45*qSky.x);
  #endif
`;
