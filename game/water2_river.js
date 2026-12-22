// 水乡 V2 近水场。每格 12.5 cm，覆盖主河、支河和有码头的外河。
// R 到岸距离，G 到船壳距离，B 船身摇动相位，A 被桥面遮挡的天光比例。
export function riverField(T,layout,land,props) {
  const w=1280,h=1280,s=8,ox=80,oz=52;
  const pixels=new Uint8Array(w*h*4);
  for(let k=0;k<pixels.length;k+=4) pixels[k]=pixels[k+1]=255;
  function stamp(x,z,X,Z,margin,write) {
    const left=Math.max(0,Math.floor((x+ox-margin)*s)),right=Math.min(w,(X+ox+margin)*s);
    const top=Math.max(0,Math.floor((z+oz-margin)*s)),bottom=Math.min(h,(Z+oz+margin)*s);
    for(let j=top;j<bottom;j++)for(let i=left;i<right;i++){
      const u=(i+.5)/s-ox,v=(j+.5)/s-oz;
      const dx=Math.max(0,x-u,u-X),dz=Math.max(0,z-v,v-Z);
      write(4*(j*w+i),Math.sqrt(dx*dx+dz*dz),u,v);
    }
  }
  const edge=(k,d)=>{pixels[k]=Math.min(pixels[k],Math.round(d*255/4));};
  const shade=(k,d)=>{pixels[k+3]=Math.max(pixels[k+3],236*Math.exp(-d*d*.89));};
  for(const b of layout.boxes){
    const [x,,z]=b.min,[X,,Z]=b.max;
    if(b.tag==='paving'||((b.tag==='canalsteps'||b.tag==='watersteps')&&b.max[1]>-1.6))
      stamp(x,z,X,Z,4,edge);
    if(b.tag==='archdeck'||b.tag==='flatbridge')stamp(x,z,X,Z,3,shade);
  }
  for(const [x,z,X,Z] of land)stamp(x,z,X,Z,4,edge);
  stamp(-10,-82.75,10,-79.25,3,shade);
  stamp(-6,106.3,8,109.7,3,shade);
  for(const boat of props){
    if(boat.model!=='wupeng')continue;
    const {x,z,rotY,scale}=boat,c=Math.cos(rotY),s=Math.sin(rotY);
    const phase=boatPhase(x,z);
    stamp(x,z,x,z,3.7*scale+3.5,(k,d,u,v)=>{
      const a=((u-x)*c-(v-z)*s)/scale,b=((u-x)*s+(v-z)*c)/scale;
      const halfWidth=.94*Math.sqrt(Math.max(0,1-a*a/11.56));
      const hull=Math.hypot(Math.max(0,Math.abs(a)-3.4),Math.max(0,Math.abs(b)-halfWidth))*scale;
      if(hull*85<pixels[k+1]){
        pixels[k+1]=Math.round(hull*85);
        pixels[k+2]=Math.round(phase*255/(2*Math.PI));
      }
    });
  }
  const field=new T.DataTexture(pixels,w,h);
  field.minFilter=field.magFilter=T.LinearFilter;
  field.needsUpdate=true;
  return field;
}
export function boatPhase(x,z){
  const t=Math.sin(x*.49+z*1.26)*73.17;
  return (t-Math.floor(t))*2*Math.PI;
}

// 距离场在河口连续，沿岸反射的小波与主流斜交。坡度和倒影共用同一个法线。
export const shoreWaves=/* glsl */`
    vec2 fieldUV=(p+vec2(80.,52.))/160.;
    vec4 river=texture2D(uRiver,fieldUV);
    vec2 border=min(fieldUV,1.-fieldUV);
    river=mix(vec4(1.,1.,0.,0.),river,smoothstep(0.,.018,min(border.x,border.y)));
    vec2 dist=river.rg*vec2(4.,3.);
    vec2 across=(texture2D(uRiver,fieldUV+vec2(1./1280.,0.)).rg-
                 texture2D(uRiver,fieldUV-vec2(1./1280.,0.)).rg)*vec2(16.,12.);
    vec2 along=(texture2D(uRiver,fieldUV+vec2(0.,1./1280.)).rg-
                texture2D(uRiver,fieldUV-vec2(0.,1./1280.)).rg)*vec2(16.,12.);
    float shoal=1.-smoothstep(.15,3.4,dist.x);
    float phase=river.b*6.283185;
    float heave=sin(1.64*uTime+phase);
    float edge=exp(-dist.x*1.8);
    float current=sin(p.x*.83-p.y*.45+sin(.76*p.y-uTime*.54)+uTime*.29);
    float roll=sin(15.*dist.x+1.3*current-2.56*uTime);
    float wash=sin(17.*dist.y-3.28*uTime+phase*2.+.3*current);
    float wetHull=1.-smoothstep(.0,.56,dist.y+.045*heave);
    float wake=exp(-1.32*dist.y)*(1.-smoothstep(1.8,2.9,dist.y));
    float resolved=gFade(.52,max(spread,.0001));
    g*=.84+.18*current-.21*river.a;
    g+=resolved*(vec2(across.x,along.x)*roll*shoal*.046+
                 vec2(across.y,along.y)*wash*wake*.091);
    wave(p,vec2(.21,.978),.124,.21+.21*shoal,.167,g,lost);
    wave(p,vec2(.926,-.377),.178,.22+.14*current,.184,g,lost);
`;

// 按折射方向找河床。主河、支河实测深 0.4 m，场外河床渐深；不改游戏物理。
export const riverColor=/* glsl */`
    float channel=1.-smoothstep(25.5,28.,abs(p.y));
    channel*=1.-smoothstep(22.,24.,abs(p.x));
    float depth=mix(.54+2.2*smoothstep(.0,3.6,dist.x),.4,channel);
    vec3 refracted=refract(-V,N,.751);
    vec2 foot=p+refracted.xz*depth/max(.32,-refracted.y);
    vec3 bed=texture2D(uBed,foot*.47).rgb;
    float grit=texture2D(uBed,foot*.133+vec2(.18,.37)).g;
    float distanceInWater=depth/max(.27,-refracted.y);
    float clearView=exp(-1.68*distanceInWater)*smoothstep(.05,.73,cosT);
    vec3 sediment=bed*vec3(.62,.72,.47)*(.53+grit);
    float stain=.64+.42*grit+.083*current;
    vec3 pool=mix(uBody*vec3(.67,.85,.83),uBody*vec3(1.16,1.1,.91),shoal)*stain;
    vec3 through=mix(pool,sediment+pool*.38,clearView);
    float light=1.-.66*river.a;
    through*=light*(1.-.49*edge)*(1.-.75*wetHull);
    float reflectance=F+(1.-F)*(.107+.046*uRain);
    col=mix(through,refl*uReflGain,reflectance);
    col*=1.-.33*edge-.28*wetHull;
    glit*=light*(1.-wetHull)*(1.-.64*edge);
    float crest=pow(max(0.,wash),6.)*wake*(1.-wetHull);
    col+=vec3(.07,.095,.087)*crest*resolved*(1.-F)*light;
`;
