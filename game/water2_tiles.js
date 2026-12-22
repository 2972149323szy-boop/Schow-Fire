// 长廊低檐在二层可俯视。保留原来的承重屋面和碰撞，瓦沿坡面铺设。
// 每坡一组几何，共用青灰陶材质。局部 +Y 为外法线，+Z 顺坡向下。
export function roofCourses(T,width,depth){
  const columns=Math.max(1,Math.round(width/.215)),rows=Math.max(1,Math.round(depth/.295));
  const step=width/columns,row=depth/rows;
  const pos=[],uv=[],tones=[],normals=[];
  // 同一筒瓦弧面用连续法线，瓦唇单独折边，避免圆瓦出现棱柱高光。
  const slopes=[0,-.38,-1.06,0,1.06,.38,0];
  const curved=slopes.map(dx=>new T.Vector3(dx,1,-.04).normalize().toArray());
  const lipNormal=[0,.24,.971];
  function quad(a,b,c,d,tone,rim=false){
    for(const v of [a,b,c,a,c,d]){
      pos.push(v[0],v[1],v[2]);
      normals.push(...(rim ? lipNormal : curved[v[3]]));
      uv.push(v[0],v[2]+v[1]*.51);
      tones.push(tone,tone*.985,tone*.95);
    }
  }
  // 中部为筒瓦，左右接浅槽；端头比上一片高，压住下排的薄边。
  const profile=[[-.5,.011],[-.246,.019],[-.17,.055],[0,.071],[.17,.055],[.246,.019],[.5,.011]];
  for(let i=0;i<columns;i++){
    const x=step*(i+.5)-width/2;
    for(let j=0;j<rows;j++){
      const seed=Math.sin(i*39.37+j*75.3+width)*11547.7;
      const k=seed-Math.floor(seed);
      const z=j*row-depth/2;
      const end=z+row+.008+.008*k;
      const lift=.007+.006*k;
      const tone=.82+.39*k;
      function at(n,front,lip=0){
        const [u,h]=profile[n];
        const chip=k<.043&&n===2 ? .031 : 0;
        return [x+u*step,h+(front?lift:0)-lip,front?end-chip:z,n];
      }
      for(let n=0;n<profile.length-1;n++){
        const a=at(n,true),b=at(n+1,true);
        quad(at(n,false),a,b,at(n+1,false),tone);
        const rim=j===rows-1 ? .079 : .021;
        quad(a,at(n,true,rim),at(n+1,true,rim),b,tone*.75,true);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  return {g,tones};
}
