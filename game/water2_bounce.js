// 两层辐照度探针，步距 0.4 m。水平搜索到的第一面墙决定反射颜色，
// 天井、门洞和廊外地面提供天光。顶板独立记录，避免把整条廊下当成实心墙。
export function alleyBounce(T,layout){
  const w=200,h=150,n=w*h,data=new Uint8Array(n*8);
  const bands=[1.38,5.43];
  const index=(x,z)=>Math.floor(x*2.5+w/2)+w*Math.floor(z*2.5+h/2);
  const dirs=Array.from({length:12},(_,i)=>{
    const a=i*Math.PI/6;
    return [1,2,3,4,6,8,11,15,20].map(d=>[Math.round(d*Math.cos(a)),Math.round(d*Math.sin(a)),d]);
  });
  bands.forEach((y,layer)=>{
    const wall=new Uint8Array(n),ceiling=new Uint8Array(n),river=new Uint8Array(n);
    for(const b of layout.boxes){
      if(b.kind==='net'||b.tag==='bankEdge'||b.tag==='watergate'||b.max[1]<y)continue;
      const roof=b.min[1]>y;
      for(let j=Math.floor(b.min[2]*2.5+h/2);j<Math.ceil(b.max[2]*2.5+h/2);j++)
        for(let i=Math.floor(b.min[0]*2.5+w/2);i<Math.ceil(b.max[0]*2.5+w/2);i++){
          if(roof)ceiling[i+j*w]=1;
          else wall[i+j*w]=b.surf==='wood'||b.tag==='teahouse'?2:1;
        }
    }
    for(const r of layout.water)for(let z=r.z0;z<r.z1;z+=.32)for(let x=r.x0;x<r.x1;x+=.32)river[index(x,z)]=1;
    for(let j=2;j<h-2;j++)for(let i=2;i<w-2;i++){
      const k=j*w+i,base=(k+layer*n)*4;
      if(wall[k])continue;
      let sky=0,lime=0,timber=0,water=0;
      for(const path of dirs){
        let open=0;
        for(const [dx,dz,d] of path){
          if(i+dx<0 || i+dx>=w || j+dz<0 || j+dz>=h)break;
          const q=k+dx+w*dz;
          if(wall[q]){
            const energy=(.27+.73*open)/(1+.011*d*d);
            if(wall[q]===2)timber+=energy;else lime+=energy;
            break;
          }
          if(!ceiling[q])open=Math.max(open,1/(1+.025*d*d));
          if(river[q]){water+=1/(1+.033*d*d);break;}
        }
        sky+=open;
      }
      data[base]=Math.round(255*sky/12);
      data[base+1]=Math.round(255*lime/12);
      data[base+2]=Math.round(255*timber/12);
      data[base+3]=Math.round(255*water/12);
    }
  });
  const tex=new T.DataTexture(data,w,2*h);
  tex.magFilter=tex.minFilter=T.LinearFilter;tex.needsUpdate=true;
  return tex;
}
export const bounceLight=/*glsl*/`
  // 沿几何法线取房间内侧的探针，压住跨墙漏光。
  vec3 wn=normal*mat3(viewMatrix);
  vec2 coord=clamp((vLane.xz+wn.xz*.61)/vec2(80.,60.)+.5,.01,.99);
  vec2 lowerUV=coord*vec2(1.,.5);
  vec4 pools=mix(texture2D(indirectMap,lowerUV),texture2D(indirectMap,lowerUV+vec2(0.,.5)),
                 smoothstep(3.57,4.3,vLane.y));
  float inside=1.-smoothstep(.91,1.,max(abs(vLane.x)/39.,abs(vLane.z)/29.));
  float cover=max(shelter,blocked)*inside;
  vec3 paperBounce=vec3(.84,.771,.62)*pools.g;
  vec3 beamBounce=vec3(.68,.32,.125)*pools.b;
  vec3 floorBounce=mix(vec3(.55,.48,.38),vec3(1.,.52,.23),uEvening)
      *pools.r*(.25+.75*cover)*(.75-.42*wn.y);
  vec3 waterBounce=vec3(.14,.39,.326)*pools.a*(.88-.4*wn.y);
  vec3 skyTint=mix(vec3(1.,.99,.94),vec3(1.15,.68,.44),uEvening);
  vec3 fill=(floorBounce+paperBounce+beamBounce+waterBounce)*skyTint;
  fill*=inside*(1.-.74*contact)*(1.-.45*uDrizzle)*(1.-.51*uEvening);
  reflectedLight.indirectDiffuse+=diffuseColor.rgb*fill;
`;
