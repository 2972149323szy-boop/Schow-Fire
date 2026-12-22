import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {resolveMap,MAP_DEFS} from '../game/map_select.js';
import {buildCnMap,CN_MAPS} from '../game/map_cn.js';

test('存档中的旧图不再能切换地图',()=>{
  assert.deepEqual(Object.keys(MAP_DEFS),['water2']);
  assert.deepEqual(Object.keys(CN_MAPS),['water2']);
  for(const id of ['ship','skyline','water','hutong','temple',null]){
    assert.equal(resolveMap(id).id,'water2');
    assert.equal(buildCnMap(id),null);
  }
  const map=buildCnMap('water2');
  assert.equal(map.water.length,3);
  assert.equal(map.boxes.length,279);
});
test('两阵营角色与水乡资源',()=>{
  for(const f of ['soldier.glb','chars/swat.glb','chars/tac.glb','map/site.glb','map/water.glb','ship/ship.glb'])
    assert.equal(existsSync('game/assets/models/'+f),false);
  for(const f of ['chars/gear.glb','chars/gear_def','chars/gear_inf','landmarks/park_v2.glb','landmarks/water_far.glb'])
    assert.ok(existsSync('game/assets/models/'+f));
  const js=readFileSync('game/game.js','utf8').split('const CHARS = [')[1].split('];')[0];
  assert.deepEqual([...js.matchAll(/\{ id: '([^']+)'/g)].map(m=>m[1]),['def','inf']);
});
