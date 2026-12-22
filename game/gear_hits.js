// gear.glb 的可受击表面。枪和挂包不参与，头部先过原头框，再核对面罩和头盔。
// 只在射线进入人物范围时更新蒙皮，同一姿态内重复取样共用结果。
import { Box3, Vector3, Matrix4, MeshBasicMaterial, SkinnedMesh, DoubleSide } from 'three';

const regions = new Map([[127,'body'], [129,'body'], [157,'body'], [159,'body'], [155,'legs'], [161,'legs'],
  [121,'head'], [125,'head']]);
const shapeCache = new WeakMap();
const debugMaterials = {};
const v = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3();
const matrix = new Matrix4();

// 按静止姿态的空间位置排列三角形，四肢弯曲时重新计算每组边界。
function shape(g) {
  if (shapeCache.has(g)) return shapeCache.get(g);
  const p = g.attributes.position, idx = g.index.array;
  if (!g.boundingBox) g.computeBoundingBox();
  const size = g.boundingBox.getSize(new Vector3()), lo = g.boundingBox.min;
  const spread = i => {
    i = (i | i << 8) & 0x0300f00f;
    i = (i | i << 4) & 0x030c30c3;
    return (i | i << 2) & 0x09249249;
  };
  const keys = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(lo).divide(size).multiplyScalar(255);
    keys[i] = spread(v.x | 0) | (spread(v.y | 0) << 1) | (spread(v.z | 0) << 2);
  }
  const order = Array.from({length: idx.length/3}, (_,i)=>3*i);
  order.sort((i,j)=>keys[idx[i]] - keys[idx[j]]);
  const tris = new Uint32Array(idx.length);
  let t=0;
  for (const i of order) { tris[t++]=idx[i]; tris[t++]=idx[i+1]; tris[t++]=idx[i+2]; }
  const data = { tris, rest: new Float32Array(3*p.count) };
  for (let i=0; i<p.count; i++) v.fromBufferAttribute(p,i).toArray(data.rest,3*i);
  shapeCache.set(g,data);
  return data;
}
function tree(start, end) {
  const n = { start, end, box: new Box3() };
  if (end-start > 72) {
    const mid = Math.floor((start+end)/6)*3;
    n.left = tree(start,mid); n.right = tree(mid,end);
  }
  return n;
}
function refit(n, tris, xyz) {
  if (n.left) {
    refit(n.left,tris,xyz); refit(n.right,tris,xyz);
    n.box.copy(n.left.box).union(n.right.box);
    return;
  }
  n.box.makeEmpty();
  for(let i=n.start;i<n.end;i++) n.box.expandByPoint(v.fromArray(xyz,3*tris[i]));
}
// 一组顶点的蒙皮结果在各影响骨骼变换后包围盒的并集外框内。
// 射线先过粗框，命中候选块才计算具体顶点。同帧的多次查询再用紧框。
function blocks(tris,rest,joints,weights,coarse=false) {
  const step=coarse ? tris.length : 288;
  const groups=[];
  for(let start=0; start<tris.length; start+=step) {
    const end=Math.min(start+step,tris.length);
    const bounds=new Map(),vertices=new Set();
    for(let i=start;i<end;i++)vertices.add(tris[i]);
    for(const id of vertices) {
      v.fromArray(rest,3*id);
      for(let j=id*4;j<id*4+4;j++)if(weights[j]>0) {
        const k=joints[j];
        if(!bounds.has(k))bounds.set(k,new Box3());
        bounds.get(k).expandByPoint(v);
      }
    }
    const influences=[];
    for(const [k,box] of bounds)influences.push({
      k:k*16,center:box.getCenter(new Vector3()),half:box.getSize(new Vector3()).multiplyScalar(.5)
    });
    groups.push({vertices:coarse?null:Uint32Array.from(vertices),influences,root:coarse?null:tree(start,end),box:new Box3(),ready:false});
  }
  return groups;
}
function update(s) {
  const {mesh,matrices:m}=s, sk=mesh.skeleton;
  for(const i of s.used)
    matrix.multiplyMatrices(sk.bones[i].matrixWorld,sk.boneInverses[i]).multiply(mesh.bindMatrix).toArray(m,i*16);
  updateBounds(s.outer,m);
  s.detailed=false;
}
function updateBounds(groups,m) {
  for(const group of groups) {
    group.ready=false;
    const box=group.box.makeEmpty();
    for(const {k,center,half} of group.influences) {
      const {x,y,z}=center;
      const X=m[k]*x+m[k+4]*y+m[k+8]*z+m[k+12];
      const Y=m[k+1]*x+m[k+5]*y+m[k+9]*z+m[k+13];
      const Z=m[k+2]*x+m[k+6]*y+m[k+10]*z+m[k+14];
      const dx=Math.abs(m[k])*half.x+Math.abs(m[k+4])*half.y+Math.abs(m[k+8])*half.z;
      const dy=Math.abs(m[k+1])*half.x+Math.abs(m[k+5])*half.y+Math.abs(m[k+9])*half.z;
      const dz=Math.abs(m[k+2])*half.x+Math.abs(m[k+6])*half.y+Math.abs(m[k+10])*half.z;
      box.expandByPoint(a.set(X-dx,Y-dy,Z-dz));
      box.expandByPoint(b.set(X+dx,Y+dy,Z+dz));
    }
    box.expandByScalar(.0001);
  }
}
function skin(s,group) {
  const {rest,xyz,matrices,joints,weights}=s;
  for(const id of group.vertices) {
    const i=3*id,j=4*id;
    const x=rest[i],y=rest[i+1],z=rest[i+2];
    let X=0,Y=0,Z=0;
    for(let h=j;h<j+4;h++) {
      const w=weights[h]; if(!w)continue;
      const k=joints[h]*16;
      X+=w*(matrices[k]*x+matrices[k+4]*y+matrices[k+8]*z+matrices[k+12]);
      Y+=w*(matrices[k+1]*x+matrices[k+5]*y+matrices[k+9]*z+matrices[k+13]);
      Z+=w*(matrices[k+2]*x+matrices[k+6]*y+matrices[k+10]*z+matrices[k+14]);
    }
    xyz[i]=X;xyz[i+1]=Y;xyz[i+2]=Z;
  }
  refit(group.root,s.tris,xyz);
  group.ready=true;
}
function trace(n, ray, tris, xyz, dist) {
  if (!ray.intersectsBox(n.box)) return dist;
  if (n.left) return trace(n.right,ray,tris,xyz,trace(n.left,ray,tris,xyz,dist));
  for(let i=n.start;i<n.end;i+=3) {
    a.fromArray(xyz,3*tris[i]); b.fromArray(xyz,3*tris[i+1]); c.fromArray(xyz,3*tris[i+2]);
    if (ray.intersectTriangle(a,b,c,false,v)) dist=Math.min(dist,ray.origin.distanceTo(v));
  }
  return dist;
}
export function gearSurfaces(model) {
  const parts=[];
  model.traverse(mesh=>{
    const part=regions.get(Number(mesh.name.split('_')[1]));
    if(!part || !mesh.isSkinnedMesh || !mesh.geometry.index || mesh.bindMode!=='attached')return;
    const attr=mesh.geometry.attributes;
    if(attr.skinWeight.normalized || attr.skinIndex.isInterleavedBufferAttribute || attr.skinWeight.isInterleavedBufferAttribute)return;
    const {tris,rest}=shape(mesh.geometry);
    const joints=attr.skinIndex.array,weights=attr.skinWeight.array;
    const groups=blocks(tris,rest,joints,weights);
    const outer=blocks(tris,rest,joints,weights,true);
    parts.push({part,mesh,tris,rest,groups,outer,joints,weights,used:[...new Set(joints)],xyz:new Float32Array(rest.length),
      matrices:new Float32Array(16*mesh.skeleton.bones.length)});
  });
  if(parts.length!==regions.size)return null;
  function intersect(ray,frame,insideHead) {
    let best=null;
    for(const s of parts) {
      if(s.part==='head' && !insideHead)continue;
      if(frame!==s.frame || frame==null) { update(s); s.frame=frame; }
      if(!ray.intersectsBox(s.outer[0].box))continue;
      if(!s.detailed) { updateBounds(s.groups,s.matrices); s.detailed=true; }
      let dist=Infinity;
      for(const group of s.groups) {
        if(!ray.intersectsBox(group.box))continue;
        if(!group.ready)skin(s,group);
        dist=trace(group.root,ray,s.tris,s.xyz,dist);
      }
      if(dist < (best?.dist ?? Infinity)) best={dist,part:s.part};
    }
    return best;
  }
  // 测试开关与实射共用表面和骨架，正常对局不创建或绘制调试网格。
  intersect.showDebug = visible => {
    for (const s of parts) {
      if (visible && !s.overlay) {
        const mat = debugMaterials[s.part] ??= new MeshBasicMaterial({
          color:s.part==='head' ? 0xff403f : s.part==='body' ? 0xffce39 : 0x359aff, side:DoubleSide,
          depthWrite:false, transparent:true, opacity:.58, toneMapped:false
        });
        const overlay = new SkinnedMesh(s.mesh.geometry,mat);
        overlay.bind(s.mesh.skeleton,s.mesh.bindMatrix);
        overlay.frustumCulled=false;
        s.mesh.add(overlay);
        s.overlay=overlay;
      }
      if (s.overlay) s.overlay.visible=visible;
    }
  };
  return intersect;
}
