import { alleyBounce, bounceLight } from './water2_bounce.js';
// 仅用于 V2。每格 6.25 cm。在合批前以布局烘一张图，避免增加逐灯阴影或屏幕空间滤镜。
// R 墙根接触，G 大尺度遮蔽，B 廊下避雨，A 河边湿润。边缘留白给图外重复取样。
export function alleyMask(T,layout) {
  const scale=16,w=80*scale,h=60*scale,data=new Uint8Array(w*h*4);
  for(const {min:[x,y,z],max:[X,Y,Z],tag,kind} of layout.boxes){
    const roof=tag==='roof'||tag==='gallery'||tag==='teafloor';
    const shore=tag==='water';
    if(!roof&&!shore&&(y>.12||Y<.15||tag==='bankEdge'||tag==='watergate'||kind==='net')) continue;
    const r=roof ? .73 : shore ? 1.2 : 2;
    const limit=kind==='column' ? .52 : Y<1.5 ? .62 : 1;
    const left=Math.max(0,Math.floor((x-r)*scale+w/2)),right=Math.min(w,Math.ceil((X+r)*scale+w/2));
    const top=Math.max(0,Math.floor((z-r)*scale+h/2)),end=Math.min(h,Math.ceil((Z+r)*scale+h/2));
    for(let j=top;j<end;j++) for(let i=left;i<right;i++){
      const u=(i+.5-w/2)/scale,v=(j+.5-h/2)/scale,k=(i+j*w)*4;
      const a=Math.max(x-u,u-X,0),b=Math.max(z-v,v-Z,0),d=Math.sqrt(a*a+b*b);
      if(d>=r)continue;
      if(roof||shore){
        const off=k+(roof?2:3);
        data[off]=Math.max(data[off],255*(1-d/r)**2);
      }else{
        data[k]=Math.max(data[k],255*Math.exp(-d*6.7));
        data[k+1]=Math.max(data[k+1],255*limit*(1-d/r)**2);
      }
    }
  }
  const result=new T.DataTexture(data,w,h);
  result.magFilter=result.minFilter=T.LinearFilter;
  result.needsUpdate=true;
  return result;
}

// 与湿膜和暖窗共享 vLane 世界坐标。反射相机和主相机取到相同的斑驳和分缝。
// 在建图时按街面、一层、二层三个高度估算可见天空。只调间接光，直射继续走真实阴影。
// RGB 分别记录三个高度被建筑遮挡的比例，A 是树冠、树根和林下植被的近场遮蔽。
export function townExposure(T,layout,props) {
  const w=384,h=512,n=w*h, pixels=new Uint8Array(n*4);
  const idxX=x=>Math.round(2*x+192), idxZ=z=>Math.round(2*z+192);
  const height=new Float32Array(n);
  for(const {min:[x,y,z],max:[X,Y,Z],kind,tag} of layout.boxes){
    if(Y<.35 || kind==='net' || tag==='watergate' || tag==='water')continue;
    const i0=idxX(x), i1=Math.max(i0+1,idxX(X)), j0=idxZ(z), j1=Math.max(j0+1,idxZ(Z));
    for(let j=j0;j<j1;j++) for(let i=i0;i<i1;i++){
      const k=j*w+i;
      height[k]=Math.max(height[k],Y);
    }
  }
  // 较远处只考虑古镇植被。主战区每半米沿 12 个方向搜索最高遮挡角。
  const rays=Array.from({length:12},(_,i)=>{
    const a=i*Math.PI/6;
    return [1,2,3,5,8,12,18,26].map(d=>[Math.round(Math.sin(a)*d)*w+Math.round(Math.cos(a)*d),d*d*.25]);
  });
  for(let j=114;j<270;j++)for(let i=100;i<284;i++){
    const k=j*w+i;
    for(let c=0;c<3;c++){
      const y=[.18,2.7,5.6][c];
      let sum=0;
      for(const ray of rays){
        let blocked=0;
        for(const [offset,d2] of ray){
          const rise=height[k+offset]-y;
          if(rise>0)blocked=Math.max(blocked,rise*rise/(d2+rise*rise));
          if(blocked>.96)break;
        }
        sum+=blocked;
      }
      pixels[k*4+c]=Math.round(255*sum/rays.length);
    }
  }
  for(const p of props){
    if(!/^bank_(willow|elm|elm_split|high|camphor|shrub|courtyard)$/.test(p.model))continue;
    const x=idxX(p.x),z=idxZ(p.z), radius=p.scale*(p.model==='bank_shrub'?3:9);
    for(let j=Math.floor(z-radius);j<=z+radius;j++)for(let i=Math.floor(x-radius);i<=x+radius;i++){
      if(i<0||j<0||i>=w||j>=h)continue;
      const d2=((i-x)**2+(j-z)**2)/(radius*radius), k=(j*w+i)*4+3;
      const shade=145*Math.max(0,1-d2)**2+110*Math.exp(-d2*24);
      pixels[k]=Math.min(255,pixels[k]+shade);
    }
  }
  const map=new T.DataTexture(pixels,w,h);
  map.minFilter=map.magFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}

export function finishAlleys(T,layout,materials,patina,props=[]){
  const exposure=townExposure(T,layout,props);
  const mask=alleyMask(T,layout);
  const indirect=alleyBounce(T,layout);
  for(const [key,m] of Object.entries(materials)){
    const light=m.onBeforeCompile,cache=m.customProgramCacheKey();
    m.customProgramCacheKey=()=>cache+'-'+key;
    m.onBeforeCompile=shader=>{
      light(shader);
      shader.uniforms.indirectMap={value:indirect};
      shader.uniforms.skyAccess={value:exposure};
      shader.uniforms.alleyMask={value:mask};
      shader.uniforms.oldLime={value:patina};
      shader.defines={...shader.defines,TOWN_ALLEY:1,['LANE_'+key]:1};
      shader.fragmentShader='uniform sampler2D alleyMask, oldLime, skyAccess, indirectMap;\n'+shader.fragmentShader
        .replace('#include <color_fragment>','#include <color_fragment>\n'+age)
        .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+relief)
        .replace('#include <aomap_fragment>','#include <aomap_fragment>\n'+occlusion);
    };
  }
}
const age=/* glsl */`
  vec4 lane=texture2D(alleyMask,vLane.xz/vec2(80.,60.)+.5);
  float ground=1.-smoothstep(.06,.45,abs(vLane.y));
  float run=vLane.x+vLane.z;
  vec2 face=vec2(run,vLane.y);
  vec2 grain=mix(face,vLane.xz,vLaneUp);
  float pits=texture2D(oldLime,grain*.267).g;
  float patches=texture2D(oldLime,grain*.087+vec2(.13,.42)).g;
  float wear=smoothstep(.13,.43,pits+.31*patches);
  float rings=1.-smoothstep(.01,.34,vLane.y+1.51+.23*(pits-.24));
  float foot=1.-smoothstep(.06,1.13,vLane.y+.55*(patches-.25));
  float skin=0.;
  #ifdef LANE_PLASTER
    float drip=texture2D(oldLime,face*vec2(.51,.047)).g;
    float tide=texture2D(oldLime,vec2(run*.094,.66)).g;
    float splash=(1.-smoothstep(.36,1.46,vLane.y+.97*(drip-.25)+pits-.23))*(.29+1.93*tide);
    float wash=(1.-wear)*(.19+splash*.78)+splash*.29+.18*(1.-smoothstep(.1,.23,drip));
    diffuseColor.rgb*=vec3(1.02,.987,.916)*(1.-min(.85,wash*.64));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.105,.122,.062),.3*splash*(1.-wear));
    // 失灰处露出青砖。细颗粒负责蚀边，大片潮斑的边界由原墙面贴图决定。
    float powder=texture2D(oldLime,face*1.67).g;
    float crack=.56*pits+.33*patches+.24*powder+.19*drip;
    float rot=.49-crack+.099*min(1.,splash)+.041*foot;
    float bare=smoothstep(.335,.364,rot)*(1.-vLaneUp);
    float rimLoss=smoothstep(.313,.332,rot)*(1.-bare)*(1.-vLaneUp);
    vec2 course=(face+.012*(powder-.25))/vec2(.335,.091);
    vec2 pixels=max(fwidth(course),vec2(.001));
    course.x+=.5*floor(course.y);
    vec2 lines=1.-smoothstep(vec2(.003),pixels+vec2(.014,.043),.5-abs(fract(course)-.5));
    lines*=min(vec2(1.),vec2(.025,.081)/pixels);
    float grout=max(lines.x,lines.y);
    vec3 brick=vec3(.147,.133,.113)*(.5+powder*1.45)+grout*.069;
    diffuseColor.rgb=mix(diffuseColor.rgb,brick,bare*.88);
    diffuseColor.rgb*=1.-rimLoss*.36;
    skin=.004*powder-.009*bare-.004*grout*bare;
  #endif
  #if defined(LANE_STONE) || defined(LANE_CAP)
    float moss=clamp(.62*foot*(1.-wear)+.38*rings,0.,1.);
    diffuseColor.rgb*=vec3(1.02,.99,.945)*(.84+.28*wear)*(1.-.47*rings);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.048,.068,.023),moss*.82);
  #endif
  #ifdef LANE_CAP
    // 压顶石沿长轴拼接，竖向分缝贯通到外侧。
    float blockU=(run+.035*(wear-.5))/1.34;
    float widthU=max(.001,fwidth(blockU));
    float slot=(1.-smoothstep(.002,.009+widthU,abs(fract(blockU)-.5)))*min(1.,.011/widthU);
    diffuseColor.rgb*=1.-.51*slot;
    skin=-.005*slot;
  #endif
  #ifdef LANE_STONE
    // 沿用花岗岩原图的实际灰缝，避免在相邻石块上叠出另一套砌缝。
    float crevice=(1.-smoothstep(.037,.117,diffuseColor.g))*(1.-vLaneUp);
    float growth=crevice*(1.-smoothstep(-1.35,.09,vLane.y))*(1.-wear);
    diffuseColor.rgb*=1.-.23*crevice;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.035,.052,.014),growth*.7);
    skin=-.006*crevice;
  #endif
  #ifdef LANE_TILE
    float mineral=smoothstep(.35,.54,pits)*smoothstep(.21,.34,patches);
    diffuseColor.rgb*=.91+.25*wear;
    diffuseColor.rgb+=vec3(.044,.042,.029)*mineral;
  #endif
  #ifdef LANE_WOOD
    diffuseColor.rgb=mix(diffuseColor.rgb*vec3(1.19,1.04,.86),vec3(.129,.085,.047),.39*(1.-wear));
    diffuseColor.rgb*=1.-.36*foot;
  #endif
  #ifdef LANE_PAVING
    // 错缝青石，沿宅院留暗边。分缝用像素足迹淡出，远端不会形成摩尔纹。
    vec2 p=vLane.xz/vec2(1.19,.51);
    vec2 aa=max(fwidth(p),vec2(.0001));
    p.x+=floor(p.y)*.5;
    vec2 rim=.5-abs(fract(p)-.5);
    vec2 edge=1.-smoothstep(vec2(0.),vec2(.009,.021)+aa,rim);
    edge*=min(vec2(1.),vec2(.009,.021)/aa);
    float joint=max(edge.x,edge.y);
    skin=-.006*joint;
    float block=fract(sin(dot(floor(p),vec2(14.21,53.36)))*3141.9);
    float stain=clamp(lane.g*.78+lane.a*.64+.37*(1.-wear),0.,1.);
    diffuseColor.rgb*=mix(vec3(.82,.86,.87),vec3(1.11,1.07,.97),block)
      *(.86+.52*patches)*(1.-.53*joint)*(1.-.35*stain);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.048,.068,.024),stain*(1.-wear)*.6);
  #endif
`;
// 将灰缝、脱落边沿的毫米级高度变化转为切平面梯度，远处淡出。
const relief=/* glsl */`
  #if defined(LANE_PLASTER) || defined(LANE_STONE) || defined(LANE_CAP) || defined(LANE_PAVING)
    vec3 dxLane=dFdx(-vViewPosition), dyLane=dFdy(-vViewPosition);
    vec3 rightLane=cross(dyLane,normal), upLane=cross(normal,dxLane);
    float areaLane=dot(dxLane,rightLane);
    vec3 changeLane=dFdx(skin)*rightLane+dFdy(skin)*upLane;
    float nearLane=1.-smoothstep(5.,19.,length(vViewPosition));
    normal=normalize(normal-nearLane*sign(areaLane)*changeLane/max(abs(areaLane),.0000001));
  #endif
`;
const occlusion=/* glsl */`
  float contact=vLaneUp*ground*(.56*lane.r+.23*lane.g);
  float baseShade=(1.-vLaneUp)*exp(-4.7*abs(vLane.y))*.46;
  float shelter=lane.b*(1.-smoothstep(3.55,4.1,vLane.y));
  vec4 horizon=texture2D(skyAccess,(vLane.xz+96.)/vec2(192.,256.));
  float blocked=mix(horizon.r,horizon.g,smoothstep(.18,2.7,vLane.y));
  blocked=mix(blocked,horizon.b,smoothstep(2.7,5.6,vLane.y))*(1.-smoothstep(5.6,8.,vLane.y));
  float underTree=horizon.a*(1.-smoothstep(.2,4.3,vLane.y));
  float skyLight=(1.-.46*blocked)*(1.-.52*underTree);
  float nearFloor=exp(-.73*abs(vLane.y));
  float bounce=(.064+.16*nearFloor)*blocked*(1.-.67*vLaneUp);
  vec3 warmStone=vec3(1.,.79,.53)*bounce;
  vec3 river=vec3(.036,.117,.101)*exp(-abs(vLane.y+1.5)*1.18);
  reflectedLight.indirectDiffuse*=vec3(1.05,1.,.925)*(1.-contact-baseShade)*skyLight;
  reflectedLight.indirectSpecular*=(1.-contact)*skyLight;
  reflectedLight.indirectDiffuse+=diffuseColor.rgb*(warmStone+river
      +vec3(.13,.109,.081)*shelter*(1.-.42*blocked)
      +vec3(.047,.083,.022)*underTree);
  ${bounceLight}
`;
