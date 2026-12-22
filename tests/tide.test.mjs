import test from 'node:test';
import assert from 'node:assert/strict';
import {createTide} from '../game/tide_preview.js';

// 仅读取独立试验模块，使用受控时间，不依赖真实帧率。
test('双方授权、静默窗口、重新开火、断开和入镜', t => {
  let now = 0, visible = false;
  const arrow = {style:{}};
  const el = {style:{}, append(){}, querySelector(){return arrow},
    classList: {add(){visible=false},remove(){visible=true}}};
  global.document = {createElement:()=>el, querySelector:()=>el, getElementById:()=>el};
  t.after(()=>{delete global.document});
  t.mock.method(performance,'now',()=>now);
  const hint=createTide(), me={pos:{x:-20,y:0,z:0},yaw:-Math.PI/2};
  const step=(ms,peer=true,inView=false,active=true)=>{
    now=ms;hint.peer(peer);hint.tick(active,me,()=>inView);return visible;
  };
  assert.equal(step(0,false),false);
  assert.equal(step(14000,false),false);
  assert.equal(step(15000),false);
  assert.equal(step(26999),false);
  assert.equal(step(27000),true);
  assert.equal(arrow.style.transform,'rotate(0rad)');
  hint.restart();
  assert.equal(visible,false);
  step(28000);
  assert.equal(step(40000,true,true),false);
  assert.equal(step(41100),false);
  step(42000,true,false,false);
  step(43000);
  assert.equal(step(55000),true);
  assert.equal(step(61000),false);
  assert.equal(step(75000),false);
  hint.restart();
  step(76000);
  assert.equal(step(88000),true);
  now+=1200;
  hint.tick(true,me,()=>false);
  assert.equal(visible,false);
});
