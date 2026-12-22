// 水面弹着只影响表现。射线先受已有弹道终点限制，场外另检驳岸、码头和船身。
// 外河不能用于蹚水，故不修改 water_rules 的可行走水域。
import { WATER_Y } from './water_data.js';

const CAP=16, LIFE=1.34;
export function waterContact(o,d,limit,rects){
  if(!(o.y>WATER_Y && d.y<0 && limit>0))return null;
  const t=(WATER_Y-o.y)/d.y;
  if(t>limit+.00001)return null;
  const x=o.x+t*d.x,z=o.z+t*d.z;
  if(!rects.some(r=>x>=r.x0 && x<=r.x1 && z>=r.z0 && z<=r.z1))return null;
  return {x,y:WATER_Y,z,t};
}

export function sprayProfile(weapon,dy){
  const force=weapon==='sniper'?1.26:
    ['pistol','pistol9','uzi','vector','smg'].includes(weapon) ? .78 : 1;
  const vertical=Math.max(0,Math.min(1,-dy));
  return {force,rise:force*(.55+.61*vertical),drift:force*(1-vertical)*1.27};
}

// 平面波包由落点和年龄决定。直接扰动河水法线，倒影、高光和泡沫使用同一个波前。
export const splashUniforms=`
  uniform vec4 uContact[${CAP}];
  uniform int uContacts;
`;
export const impactWaves=`
  float froth=0.;
  float resolvedRing=1.-smoothstep(.055,.35,length(fwidth(p)));
  for(int j=0;j<${CAP};++j){
    if(j>=uContacts)break;
    vec4 hit=uContact[j];
    vec2 rel=p-hit.xy;
    float r2=dot(rel,rel);
    if(r2>4.)continue;
    float r=sqrt(r2+.00001),age=hit.z;
    float radius=hit.w*(.046+1.57*age/(1.+.46*age));
    float chop=sin(23.*p.x+17.*p.y+age*4.)*sin(32.*p.y-12.*p.x);
    float front=radius-r+.018*chop+.01*sin(43.*p.x-age*3.);
    float alive=(1.-smoothstep(.14,1.34,age))*hit.w;
    float packet=smoothstep(-.072,.006,front)*(1.-smoothstep(.07,.41,front));
    float swell=packet*cos(46.*front-6.*age)*alive;
    g+=rel/r*(.203*swell*resolvedRing);
    float pit=exp(-r2*83.)*(1.-smoothstep(.035,.19,age));
    g-=rel*pit*3.;
    froth+=alive*(.84*pit+(.14+.12*chop)*pow(max(0.,swell),2.)+
           .35*(1.-smoothstep(.035,.24,r))*(1.-smoothstep(.16,.58,age)));
  }
`;

// 同一个实例网格包含不规则空心水冠、向上回弹的水柱和两簇独立水珠。
function sprayGeometry(T,lean){
  const pos=[],kind=[],indices=[];
  function point(x,y,z,type,a,b){
    pos.push(x,y,z);kind.push(type,a,b);
  }
  function rows(n,m,add){
    const off=pos.length/3;
    for(let i=0;i<=m;i++)for(let j=0;j<n;j++){
      add(i/m,j*2*Math.PI/n,j);
      if(!i)continue;
      const a=off+(i-1)*n+j,b=a-j+(j+1)%n;
      indices.push(a,b,a+n,b,b+n,a+n);
    }
  }
  for(let type=0;type<2;type++)rows(lean?13:26,lean?5:10,(v,a,j)=>{
    point(Math.cos(a),v,Math.sin(a),type,a,j);
  });
  const count=lean?20:76;
  for(let j=0;j<count;j++){
    const a=j*2.39996,seed=.5+.5*Math.sin(4.13*j+.4);
    rows(5,3,(v,b)=>point(Math.cos(b)*Math.sin(v*Math.PI),Math.cos(v*Math.PI),
      Math.sin(b)*Math.sin(v*Math.PI),j%3===0?2:3,a,seed));
  }
  const g=new T.InstancedBufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('kind',new T.Float32BufferAttribute(kind,3));
  for(const name of ['strike','flow'])g.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(CAP*4),4).setUsage(T.DynamicDrawUsage));
  g.instanceCount=0;
  return g;
}
const vertexShader=/* glsl */`
  attribute vec3 kind;
  attribute vec4 strike,flow;
  varying float opacity,shine;
  void main(){
    float time=strike.z,energy=strike.w,seed=flow.w;
    vec2 skew=flow.xy;
    float rise=flow.z;
    float a=kind.y+seed;
    float jitter=.5+.5*sin(kind.y*13.6+seed);
    vec3 q=vec3(0.);
    if(kind.x<1.5){
      bool crown=kind.x<.5;
      float t=max(.0,time-(crown ? .0 : .026));
      float duration=crown ? .32 : .46;
      float h=position.y;
      float tip=sin(a*7.+3.*seed)+.54*sin(a*11.+2.5);
      float radius=crown ? (.043+.96*t)*(1.+h*(.42+.12*tip)) :
                (.032+.064*sin(3.14159*min(1.,t/duration)))*(1.-.46*h+.22*tip*h);
      float ragged=.5+.5*sin(a*9.+h*17.-t*19.)*cos(h*14.+seed*4.);
      if(!crown)radius*=.63+.88*ragged;
      float peak=crown ? (2.94*t-9.5*t*t) : (5.86*t-12.91*t*t);
      q.y=h*max(0.,peak)*rise*(1.+tip*(crown ? .39 : .31)*h);
      q.xz=position.xz*radius*energy+skew*t*(.27+.62*h);
      if(!crown)q.xz+=.029*h*vec2(cos(12.*h+seed),sin(16.*h+seed));
      opacity=(crown ? .52 : .78)*(1.-smoothstep(.37,1.,t/duration))*(.69+.27*jitter);
      if(!crown)opacity*=1.-smoothstep(.19,.99,h)*(.68+.55*ragged);
      shine=.56+.32*h+.17*tip+.37*ragged;
    }else{
      float k=kind.z;
      float t=max(0.,time-.027*k);
      bool tall=kind.x<2.5;
      float speed=(tall ? .052+.45*k : .75+1.76*k)*sqrt(energy);
      float vy=(tall?3.15+1.79*jitter:1.34+2.46*jitter)*sqrt(rise);
      vec2 lateral=vec2(cos(a),sin(a))*speed+skew*(.53+.65*jitter);
      float travel=t/(1.+.64*t);
      float y=vy*travel-4.905*t*t;
      float size=(.005+.011*k)*energy*(tall ? 1.31 : 1.);
      q=vec3(position.x*size,y+position.y*size,position.z*size);
      q.xz+=lateral*travel;
      q+=position.y*.009*vec3(lateral.x,vy-9.81*t,lateral.y)/(1.+t*4.);
      opacity=.88*smoothstep(.0,.045,y)*(1.-smoothstep(.56,.89,t));
      shine=.98+.68*position.y+.54*jitter;
    }
    vec3 world=vec3(strike.x,${WATER_Y+.009},strike.y)+q;
    vec4 mv=modelViewMatrix*vec4(world,1.);
    opacity*=1.-smoothstep(35.,85.,-mv.z);
    gl_Position=projectionMatrix*mv;
  }
`;
const fragmentShader=/* glsl */`
  uniform vec3 dayLight;
  varying float opacity,shine;
  void main(){
    if(opacity<.012)discard;
    gl_FragColor=vec4(dayLight*max(.16,shine),opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function waterStrikes(T,scene,layer){
  const contacts=Array.from({length:CAP},()=>new T.Vector4());
  const uniforms={uContact:{value:contacts},uContacts:{value:0}};
  const sunset=new T.Color(.95,.68,.43),light={value:new T.Color()};
  const mat=new T.ShaderMaterial({vertexShader,fragmentShader,uniforms:{dayLight:light},
    transparent:true,side:T.DoubleSide,depthWrite:false,forceSinglePass:true});
  const full=sprayGeometry(T,false),small=sprayGeometry(T,true);
  const mesh=new T.Mesh(full,mat);
  mesh.name='water_strikes';mesh.layers.set(layer);mesh.frustumCulled=false;
  mesh.userData.noRoof=true;mesh.visible=false;mesh.renderOrder=3;scene.add(mesh);
  const hits=[];
  function hit(p,dir,weapon){
    const {force,rise,drift}=sprayProfile(weapon,dir.y);
    if(hits.length===CAP)hits.shift();
    hits.push({x:p.x,z:p.z,t:0,force,rise,dx:dir.x*drift,dz:dir.z*drift,
      seed:Math.sin(p.x*35.7+p.z*17.2)*3.1});
    return force;
  }
  function update(dt,w,quality){
    const g=mesh.geometry=quality==='lo'?small:full;
    const {strike,flow}=g.attributes;
    let count=0,active=0;
    for(const h of hits)h.t+=dt;
    while(hits.length && hits[0].t>=LIFE)hits.shift();
    for(const h of hits){
      contacts[count].set(h.x,h.z,h.t,h.force);
      if(h.t<.9){
        strike.setXYZW(active,h.x,h.z,h.t,h.force);
        flow.setXYZW(active,h.dx,h.dz,h.rise,h.seed);
        active++;
      }
      count++;
    }
    uniforms.uContacts.value=count;
    g.instanceCount=active;
    mesh.visible=active>0;
    if(!mesh.visible)return;
    strike.needsUpdate=flow.needsUpdate=true;
    light.value.setRGB(.93,1.08,1.11).lerp(sunset,w?.skyKind===3 ? .72 : 0);
    if(w?.drizzle)light.value.multiplyScalar(.78);
  }
  function clear(){hits.length=0;mesh.visible=false;uniforms.uContacts.value=0;}
  function dispose(){clear();scene.remove(mesh);mat.dispose();full.dispose();small.dispose();}
  return {hit,update,clear,dispose,uniforms};
}
