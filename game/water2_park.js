// 园区三组网格共用一套幕墙材质，远景和河面镜像都从本帧相机计算反射。
// build_water2_skyline.py 把立面里程写在 U，立面类别写在 V（glTF 的 V 方向反转）。
import * as THREE from 'three';

export function parkMaterial(sky) {
  return new THREE.ShaderMaterial({
    side:THREE.DoubleSide,
    uniforms:{
      uTex:sky.uTex, uGain:sky.uGain, uSkyYaw:sky.uSkyYaw,
      uDusk:{value:0}, uSunDir:sky.uTownSun,
      uMist:{value:new THREE.Color()}, uRange:{value:new THREE.Vector2()}
    },
    vertexShader:`
      varying vec3 wPos, wNormal;
      varying vec2 facade;
      varying vec3 localPos;
      void main(){
        localPos=position;
        wPos=(modelMatrix*vec4(position,1.)).xyz;
        wNormal=mat3(modelMatrix)*normal;
        facade=vec2(uv.x,1.-uv.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(wPos,1.);
      }`,
    fragmentShader:`
      varying vec3 wPos, wNormal;
      varying vec2 facade;
      varying vec3 localPos;
      uniform sampler2D uTex;
      uniform float uGain, uSkyYaw, uDusk;
      uniform vec3 uMist, uSunDir;
      uniform vec2 uRange;
      float hash(vec2 p){
        vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
        v+=dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      // 横梁和窗梃缩到亚像素时回到平均覆盖率，避免转身时出现摩尔纹。
      float band(float x,float width){
        float d=max(.002,fwidth(x));
        float line=1.-smoothstep(width-.5*d,width+.5*d,abs(fract(x+.5)-.5));
        return mix(line,2.*width,smoothstep(.32,.95,d));
      }
      void main(){
        vec3 v=normalize(wPos-cameraPosition);
        vec3 n=normalize(wNormal);
        if(dot(n,v)>0.) n=-n;
        float kind=floor(facade.y+.5);
        vec2 grid=vec2(facade.x/3.15,wPos.y/4.15);
        float cell=hash(floor(grid)+floor(wPos.z*.002));
        float room=hash(floor(grid*vec2(.25,1.)));
        float detail=1.-smoothstep(.38,1.6,length(fwidth(grid)));
        vec3 ray=reflect(v,n);
        vec2 suv=vec2(fract((atan(ray.z,ray.x)+uSkyYaw)*.159154943+.5),
                     asin(clamp(ray.y,.025,.99))*.31830989+.5);
        vec3 sky=texture2D(uTex,suv).rgb*uGain;
        float facing=clamp(dot(-v,n),0.,1.);
        float sheen=pow(1.-facing,2.);
        vec3 glass=mix(vec3(.155,.253,.345),vec3(.45,.56,.62),sheen);
        if(kind>4.5) glass*=.68+.18*(kind-5.);
        if(kind==4.){
          glass*=vec3(.69,.81,.91);
        }
        if(kind==9.) glass=vec3(.064,.091,.115);
        if(kind==3.) glass*=.36;
        if(kind==2.) glass=vec3(.33,.38,.43);
        if(kind==1.) glass=vec3(.61,.66,.69);
        float height=smoothstep(12.,295.,wPos.y);
        vec3 c=glass*(.10+min(sky,vec3(1.25))*.63)*(.68+.32*height);
        c+=vec3(.96,.72,.45)*pow(max(0.,dot(ray,uSunDir)),100.)*(.32+.32*uDusk);
        float beam=band(grid.y,.087), post=band(grid.x,.045);
        float service=band(grid.y/14.,.034);
        c*=1.-.29*beam-.11*service+detail*(.19*(cell-.5)+.1*(room-.5));
        c+=post*(.045+.055*height);
        if(kind==0. || kind==9.){
          float skyLine=smoothstep(112.,219.,wPos.y);
          float mirror=hash(floor(grid*vec2(.55,.15)));
          c*=mix(.52+.34*mirror,.98,skyLine)*(1.-.22*beam);
          if(kind==9.) c+=vec3(.095)*band(grid.y*.69,.18);
          if(wPos.y>287.) c*=.67;
        }
        if(kind==4.) c+=.09*band(grid.x*.5,.06);
        float lit=step(.69,room)*step(.44,cell)*detail;
        float edgeLight=1.-smoothstep(.03,.16,abs(fract(grid.x*.5)-.5));
        c+=uDusk*vec3(1.,.49,.17)*((1.-beam)*(1.-post)*lit*.48+.014);
        if(kind==1.) c+=uDusk*vec3(.24,.133,.076)*(.46+edgeLight*detail);
        if(kind==4.){
          float fork=4.+31.*pow(smoothstep(290.,414.,localPos.y),1.79);
          float center=1.-smoothstep(fork-2.,fork+2.,abs(localPos.x));
          c*=mix(.91,.42,center);
        }
        float fog=smoothstep(uRange.x,uRange.y,length(wPos-cameraPosition));
        if(kind==4.) fog*=mix(.74,1.,1.-smoothstep(6200.,8200.,uRange.y));
        fog+=.43*(1.-fog)*(1.-smoothstep(0.,155.,wPos.y));
        gl_FragColor=vec4(mix(c,uMist,fog),1.);
        #include <colorspace_fragment>
      }`
  });
}
