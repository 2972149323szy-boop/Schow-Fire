export const MAP_DEFS = {water2:{id:'water2',name:'苏州 · 江南水乡',halfW:36,halfL:26,compassOff:270,online:true,range:true}};
export function resolveMap(){return MAP_DEFS.water2;}
export function compassHeading(off, yaw) {
  return (((-yaw * 180 / Math.PI + off) % 360) + 360) % 360;
}
