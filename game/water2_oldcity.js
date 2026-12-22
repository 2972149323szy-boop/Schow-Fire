// V2 专用。给远景合批里的每面墙算真实檐高，山墙三角面留白。
// 不拆原来的三个批次，原水乡与北寺塔继续使用原材质。
export function oldCitySurface(T,geometry,source,key,dusk){
  const m=source.clone();
  m.name='water2_distant_'+key;
  const tile=key==='tile', slab=key==='concrete';
  const pos=geometry.getAttribute('position'), index=geometry.index;
  const eaves=new Float32Array(pos.count);
  if(!tile){
    for(let i=0;i<(index?.count??pos.count);i+=3){
      const a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2;
      const lo=Math.min(pos.getY(a),pos.getY(b),pos.getY(c));
      const hi=Math.max(pos.getY(a),pos.getY(b),pos.getY(c));
      if(lo>.1)continue;
      eaves[a]=eaves[b]=eaves[c]=hi;
    }
  }
  geometry.setAttribute('eaveHeight',new T.BufferAttribute(eaves,1));
  m.customProgramCacheKey=()=>m.name;
  m.onBeforeCompile=sh=>{
    const vary='varying vec3 blockPoint; varying float lintel;\n';
    sh.vertexShader=vary+'attribute float eaveHeight;\n'+sh.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      blockPoint=position;
      lintel=eaveHeight;
    `);
    sh.uniforms.atDusk=dusk;
    sh.fragmentShader=vary+'uniform float atDusk;\n'+sh.fragmentShader
      .replace('#include <color_fragment>','#include <color_fragment>\n'+(tile?tiles:slab?apartments:homes))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n'+
        (tile?'':'totalEmissiveRadiance+=vec3(.52,.232,.06)*atDusk*lit;'));
  };
  return m;
}

const openings=/*glsl*/`
  vec2 unit=vec2(blockPoint.x+blockPoint.z,blockPoint.y);
  vec2 pane=unit/bay;
  vec2 sizePx=max(fwidth(pane),vec2(.001));
  vec2 frame=abs(fract(pane)-.5);
  vec2 maskPane=1.-smoothstep(border-sizePx*.5,border+sizePx*.5,frame);
  float sash=maskPane.x*maskPane.y*smoothstep(.15,.32,lintel-blockPoint.y);
  float randomBay=fract(sin(dot(floor(pane),vec2(44.85,16.33)))*3498.51);
  float lit=sash*smoothstep(.71,.89,randomBay);
`;
const homes=/*glsl*/`
  vec2 bay=vec2(2.41,max(2.8,lintel*.5)), border=vec2(.355,.273);
  ${openings}
  float mullion=(1.-smoothstep(.024,.027+sizePx.x,frame.x))*min(1.,.045/sizePx.x);
  float beam=1.-smoothstep(.021,.045+sizePx.y,.5-frame.y);
  float damp=1.-smoothstep(.1,1.64,unit.y);
  float shade=1.-smoothstep(.0,1.27,lintel-unit.y);
  diffuseColor.rgb*=1.-.26*damp-.47*shade*step(.1,lintel);
  vec3 timber=vec3(.066,.045,.037)*(.77+randomBay*.73);
  float windows=sash*(1.-.25*mullion)*smoothstep(.09,.23,randomBay);
  diffuseColor.rgb=mix(diffuseColor.rgb,timber,max(windows,.78*beam*step(.1,lintel)));
`;
const apartments=/*glsl*/`
  vec2 bay=vec2(4.3,3.25),border=vec2(.32,.271);
  ${openings}
  diffuseColor.rgb*=.92-.53*sash;
  lit*=.5;
`;
const tiles=/*glsl*/`
  float row=blockPoint.y*8.;
  float pixel=max(.005,fwidth(row));
  float lip=(1.-smoothstep(.043,.083+pixel,fract(row)))*min(1.,.15/pixel);
  diffuseColor.rgb*=vec3(.85,.88,.93)*(.94+.135*sin(blockPoint.x*.32+blockPoint.z*.46)-.4*lip);
`;
