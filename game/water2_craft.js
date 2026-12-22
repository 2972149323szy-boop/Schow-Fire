import { replacesShell } from './water2_core.js';
// 可玩区木作与石作，坐标以墙外皮为零，局部 +Z 朝街。只合批外观，不改碰撞和子弹判定。
export function buildCraft(T,kit,layout,materials,prop,proxy=kit){
  const {WOOD:oak,STONE:stone,CAP:cap,TILE:tile,PLASTER:lime,glass}=materials;
  const dark=[.46,.47,.49], pale=[1.32,1.28,1.19], red=[1.78,.83,.59];
  const pi=Math.PI;
  function face(x,z,angle,target=kit){
    const parent=new T.Matrix4().makeRotationY(angle).setPosition(x,0,z);
    function put(m,u,y,v,w,h,d,color=null,rx=0,rz=0){
      return target.box(m,u,y,v,w,h,d,{parent,color,rx,rz,long:m===oak});
    }
    const lamp=(u,y,v,s)=>{
      const p=new T.Vector3(u,y,v).applyMatrix4(parent);
      prop('lantern_a',p.x,y,p.z,angle-pi/2,s);
    };
    function board(text,y,v,w,h){
      // 牌匾和灯笼跨两个精度级别保留。
      const put=face(x,z,angle).put;
      put(oak,0,y,v,w+.1,h+.09,.09,dark);
      const mat=lettering(T,text);
      const g=put(mat,0,y,v+.051,w,h,.016);
      if(g){
        const uv=g.attributes.uv;
        for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/w,uv.getY(i)/h);
      }
    }
    function eave(len,y,depth){
      put(oak,0,y-.12,.12,len,.23,.24);
      put(tile,0,y+.05,depth*.47,len+.25,.11,depth+.18,null,.26);
      put(oak,0,y-.09-depth*.13,depth-.08,len+.16,.085,.11,dark);
      const n=Math.ceil(len/.37);
      for(let j=0;j<n;j++){
        const x=len*((j+.5)/n-.5);
        put(oak,x,y-.082,depth*.52,.07,.085,depth,null,.26);
        put(tile,x,y+.126,depth*.48,.081,.065,depth+.24,dark,.26);
      }
      for(const s of [-1,1]){
        put(oak,s*(len*.5-.25),y-.3,.24,.118,.112,.67,null,-.68);
        put(tile,s*len*.5,y+.15,depth*.46,.13,.13,depth+.28,null,.24);
      }
    }
    // 三段式窗格，上下绦环板，中间留透光面。
    function panel(u,y,w,h){
      put(oak,u,y,.041,w,h,.094,dark);
      put(glass,u,y,.096,w-.15,h-.18,.032);
      for(const t of [-1,1]){
        put(oak,u+t*(w*.5-.054),y,.124,.092,h,.088);
        put(oak,u,y+t*(h*.5-.055),.13,w,.094,.09);
        put(oak,u,y+t*(h*.5-.3),.14,w-.11,.046,.064);
      }
      const n=Math.max(4,Math.round(w/.2));
      for(let i=1;i<n;i++)put(oak,u+(w-.16)*(i/n-.5),y,.139,i===n/2?.064:.032,h-.16,.05);
      put(cap,u,y-h*.5-.053,.094,w+.19,.099,.31);
    }
    function doorway(len,word,large){
      for(const s of [-1,1]){
        const u=s*(len*.5+.104);
        put(oak,u,1.55,.049,.21,3.1,.151,red);
        put(cap,u,.24,.09,.21,.48,.28);
        put(cap,u,.51,.081,.218,.066,.21,pale);
        put(oak,u,2.88,.12,.21,.26,.31);
        put(oak,u,3.2,.27,.19,.14,.64);
        if(word) lamp(u,3.18,.51,.72);
      }
      put(oak,0,3.09,.093,len+.68,.18,.2,red);
      if(large) {
        if(!word)return;
        put(lime,0,4.02,.012,len,.91,.052);
        put(oak,0,4.48,.12,len+.43,.17,.25);
        if(word)board(word,3.54,.226,1.88,.593);
        eave(len+1,4.15,.91);
      }else{
        put(lime,0,3.62,0,len+.93,.56,.41);
        eave(len+1.27,3.95,.8);
        if(word)board(word,3.512,.265,1.68,.48);
      }
    }
    function blind(u,y,w,drop){
      const cane=[2.53,2.19,1.37];
      put(oak,u,y-drop/2,.238,w,drop,.024,cane);
      const n=Math.round(drop/.049);
      for(let j=1;j<=n;j++)put(oak,u,y-drop*j/n,.253,w,.012,.012,dark);
      for(const dir of [-1,1])put(oak,u+dir*w*.356,y-drop/2,.266,.023,drop,.014);
      put(oak,u,y-drop,.25,w+.062,.086,.096,cane);
      put(oak,u,y,.144,w+.06,.069,.32);
    }
    return {put,board,lamp,eave,panel,doorway,blind};
  }
  for (const b of layout.boxes){
    const [x,y,z]=b.min,[X,Y,Z]=b.max,w=X-x,d=Z-z,cx=(x+X)/2,cz=(z+Z)/2;
    const len=Math.max(w,d),depth=Math.min(w,d),rot=w>d?0:pi/2;
    const target=replacesShell(b)?proxy:kit;
    const local=face(cx,cz,rot,target);
    const side=(a,batch=target)=>face(cx+Math.sin(a)*depth/2,cz+Math.cos(a)*depth/2,a,batch);
    if(b.tag==='gardenwall'||b.tag==='screenwall'||b.tag==='screen'){
      for(const s of [-1,1]){
        local.put(tile,0,Y+.11,s*.19,len+.27,.12,.55,dark,s*.35);
        local.put(cap,0,Y-.126,s*.2,len+.12,.086,.22);
        local.put(cap,0,.51,s*.2,len,.097,.15);
      }
      local.put(tile,0,Y+.227,0,len+.38,.13,.18);
      if(b.tag!=='gardenwall')for(const a of [rot,rot+pi]){
        const f=side(a);
        f.put(cap,0,1.88,.041,len-.34,2.11,.101,dark);
        f.put(lime,0,1.88,.095,len-.52,1.93,.033);
        // 斜方漏窗配回字纹边框。
        f.put(oak,0,1.88,.131,1.05,1.05,.071,dark,0,pi/4);
        f.put(glass,0,1.88,.17,.93,.93,.028,null,0,pi/4);
        for(let j=-3;j<=3;j++){
          const l=1.32-Math.abs(j)*.32;
          f.put(oak,j*.16,1.88,.194,.032,l,.033);
          f.put(oak,0,1.88+j*.16,.194,l,.032,.034);
        }
      }
    }
    if(b.tag==='lintel'&&y===3){
      const yard=Y<4, main=w>d&&Math.abs(cz)>9&&Math.abs(cx)>16;
      const orientation=yard?-Math.sign(cx)*pi/2:w>d?(cz>0?pi:0):-Math.sign(cx)*pi/2;
      const tea=Math.abs(Math.abs(cx)-11.2)<.1;
      const title=yard?(cx<0?'听雨巷':'枕河巷'):main?(cx<0?'望月堂':'清晖堂'):tea?(cx<0?'松风茶楼':'云水茶楼'):'';
      side(orientation,title?proxy:kit).doorway(len,title,!yard);
      side(orientation+pi,yard?proxy:kit).doorway(len,'',!yard);
      if(yard)side(orientation+pi).board(title,3.512,.265,1.68,.48);
      if(Y>7.5)for(const a of [orientation,orientation+pi]){
        const f=side(a);
        f.put(tile,0,Y,.02,len,.181,.21);
        if(main)f.panel(0,5.9,2.26,1.81);
      }
    }
    if((b.tag==='mansion'||b.tag==='teahouse')&&y===0){
      for(const a of [rot,rot+pi]){
        const f=side(a);
        f.put(oak,0,3.87,.054,len,.26,.158);
        f.put(cap,0,.54,.03,len,.108,.13);
        for(const s of [-1,1]) f.put(oak,s*(len/2-.085),Y/2,.043,.16,Y,.118);
        if(len>3.96&&len<16){
          const n=Math.ceil(len/3.25);
          const outerHall=b.tag==='mansion'&&Math.abs(cz)===9.6&&Math.cos(a)*cz<0;
          const teaShelf=b.tag==='teahouse'&&w>d&&Math.cos(a)*cz>0;
          const windows=outerHall||teaShelf?side(a,proxy):f;
          for(let j=0;j<n;j++)windows.panel(len*((j+.5)/n-.5),1.91,len/n*.66,1.48);
        }
      }
    }
    if(b.tag==='teafloor'&&w>4){
      const f=face(11.4*Math.sign(cx),6.5*Math.sign(cx),-Math.sign(cx)*pi/2);
      f.put(oak,0,5.018,0,7.29,.11,.17);
      for(const u of [-2.48,-.7,1.04,2.52]){
        f.put(oak,u,4.46,.043,.074,.94,.072);
        f.put(oak,u,5.016,.042,.112,.181,.13);
      }
    }
    if(b.tag==='house'){
      for(const a of [rot,rot+pi]){
        const f=side(a);
        f.eave(len,3.41,.75);
        f.put(cap,0,.33,.034,len,.66,.092);
        for(const s of [-1,1])f.put(oak,s*(len*.5-.106),3.17,.08,.16,6.35,.15);
      }
      for(const a of [rot-pi/2,rot+pi/2]){
        const f=face(cx+Math.sin(a)*len/2,cz+Math.cos(a)*len/2,a,target);
        f.put(cap,0,.33,.04,depth,.66,.11);
        if(depth<4) f.panel(0,4.72,1.22,1.35);
      }
    }
    if(b.tag==='roof'&&y<4){
      for(const s of [-1,1]){
        local.put(oak,0,y-.235,s*(depth/2-.38),len,.13,.27,dark);
        local.put(oak,0,y-.067,s*depth*.26,len,.13,.16);
      }
      for(let i=0,n=Math.ceil(len/.51);i<n;i++){
        local.put(oak,((i+.5)/n-.5)*len,y-.118,0,.099,.218,depth);
      }
    }
    if(b.tag==='column'){
      const f=face(cx,cz,0,target);
      f.put(cap,0,.47,0,.42,.085,.42,pale);
      for(const s of [-1,1]){
        f.put(oak,s*.288,3.404,0,.79,.128,.16,null,0,s*.72);
        f.put(oak,s*.22,3.526,0,.59,.084,.29,red);
      }
      f.put(oak,0,3.117,0,.37,.18,.37);
    }
    if(b.tag==='curb'||b.tag==='balustrade'||b.tag==='bankEdge'){
      const edge=b.tag==='bankEdge', h=edge ? .85 : Y;
      const m=b.surf==='wood'?oak:cap;
      if(!edge)local.put(m,0,h-.048,0,len,.112,depth+.07,pale);
      const n=Math.ceil(len/(edge?2.5:2.18));
      for(let i=0;i<=n;i++){
        const u=(i/n-.5)*(len-(edge?0:.19));
        if(!edge)local.put(m,u,h-(h-y)*.5,0,.177,h-y,depth+.067);
        local.put(m,u,h+(edge?.19:.018),0,edge?.31:.214,.073,edge?.31:depth+.09,pale);
      }
    }
    if(b.tag==='teastairs'||b.tag==='gallerystairs'){
      const up=b.tag==='teastairs'?Math.sign(cz):-Math.sign(cz);
      const f=face(cx,cz,0);
      f.put(oak,0,Y-.041,-up*(d/2-.026),w,.082,.092,pale);
      f.put(oak,0,Y-.122,-up*d/2,w,.046,.038,dark);
    }
    if(b.tag==='archsteps'){
      const tread=face(cx,cz,pi/2);
      const front=-Math.sign(cx);
      for(let j=-1;j<=1;j++){
        tread.put(cap,j*1.333,Y-.069,front*.318,1.324,.138,.154,j===0?pale:null);
        tread.put(cap,j*1.333,Y-.25,front*.373,1.324,.213,.046,j===0?[.85,.84,.8]:[.68,.68,.64]);
      }
      for(const s of [-1,1]){
        // 逐皮石砌桥肩，同一皮的块缝相互错开。
        for(let k=0;k<Math.round(Y/.4);k++){
          const odd=k%2, offset=odd*.32;
          const h=k*.4+.2;
          const c=(k+Math.round(Math.abs(cx)*4))%3;
          const tint=[.73+.09*c,.735+.086*c,.71+.083*c];
          const f=face(cx,2*s,0);
          f.put(cap,-offset/2,h,s*.026,.738-offset,.384,.078,tint);
          if(odd) f.put(cap,.375-offset/2,h,s*.027,offset-.012,.384,.078,tint);
        }
      }
      // 阶面收边，侧墙按坡度做分段石带，最高点始终贴着原始台阶。
      for(const s of [-1,1]){
        const u=face(cx,2*s,0);
        u.put(cap,0,Y-.117,.029*s,.744,.162,.17,pale);
        if(Y>.4)u.put(cap,0,Y-.409,.081*s,.838,.22,.124,null,0,-Math.sign(cx)*.49);
      }
    }
    if(b.tag==='archdeck'){
      for(const a of [0,pi]){
        const f=face(0,2.122*Math.cos(a),a);
        f.put(cap,0,3.91,0,7.12,.16,.26,pale);
        f.put(cap,0,4.56,0,2.36,.76,.202,dark);
        f.board('映溪桥',4.56,.127,2.1,.558);
        for(const s of [-1,1])for(const u of [1.38,3.36]){
          f.put(cap,u*s,4.49,0,.234,1.12,.23);
          f.put(cap,u*s,5.055,0,.297,.113,.28,pale);
        }
      }
    }
    if(['vat','well','stonetable','cart'].includes(b.tag)){
      const m=b.tag==='cart'?oak:cap;
      for(const h of [.1,.92,1.045])local.put(m,0,h,0,len+.074,.107,depth+.071,h===.92?dark:pale);
      if(b.tag==='cart')for(const s of [-1,1])for(const t of [-1,1])
        local.put(oak,s*(len/2-.052),.52,t*depth/2,.09,.93,.068,dark);
    }
  }
  // 两侧河街各自的廊店、角窗与灯色，装饰不跨入门洞。
  for(const s of [1,-1]){
    const a=s===1?0:pi;
    const shop=face(-15.5*s,-20*s,a,proxy);
    for(const u of [-4.67,4.67])shop.lamp(u,3.07,.47,.77);
    shop.board(s===1?'吴门绣坊':'江南书局',2.886,.23,1.77,.46);
    shop.blind(-4.125,5.92,2.26,s>0?1.23:.55);
    shop.blind(-1.375,5.92,2.26,s>0?.72:1.42);
    shop.blind(4.125,2.77,2.17,s>0?.49:.92);
    const inner=face(-22.8*s,-3*s,a);
    inner.blind(-2.533,2.76,2.03,.77);
    inner.blind(0,2.76,2.03,1.24);
    const tea=face(-11*s,-6*s,a+pi/2);
    tea.eave(8,7.11,.94);
    const south=face(-15*s,-2*s,a);
    south.eave(8,4.04,.76);
    for(const u of [-3.22,2.75])south.lamp(u,3.45,.48,.92);
    const creeper=(x,y,z,rot,k)=>prop('bank_trailing',s*x,y,s*z,a+rot,k);
    creeper(-27.21,3.64,-4.84,-pi/2,.76);
    creeper(-26.34,3.65,6.42,pi/2,.78);
    creeper(-31.44,3.56,5.05,pi,.52);
    creeper(-32.02,3.56,-5.1,0,.45);
    creeper(-19.18,4.27,1.54,pi,.81);
    creeper(-16.92,4.26,8.43,0,.72);
    creeper(-12.27,4.06,-15.83,pi,.97);
    creeper(-8.38,4.06,-15.84,pi,.49);
    creeper(-17.94,3.4,-19.26,0,.57);
    creeper(-21.29,4.12,26.47,0,.95);
    creeper(-12,4.12,26.47,0,.6);
    const court=face(-17.5*s,9.8*s,a);
    court.eave(3.67,4.21,.75);
    court.blind(0,6.87,2.37,.68);
    creeper(-16.42,4.24,10.46,0,.49);
    creeper(-13.82,4.04,-1.23,0,.65);
    creeper(-18.14,4.12,-1.38,0,.42);
    creeper(-3.49,.646,-6.8,pi/2,.48);
    creeper(-3.49,.646,9.41,pi/2,.61);
    creeper(-3.49,.646,-10.65,pi/2,.38);
    // 低矮的窗下花槽，由上沿承托，避免叶丛悬在墙外。
    const walk=face(-17.5*s,21.4*s,a);
    for(const u of [-6,0,6]){
      walk.put(oak,u,1.04,.157,2.17,.19,.3);
      walk.put(oak,u,1.13,.16,2.22,.041,.33,dark);
      for(const sign of [-1,1])walk.put(oak,u+sign*.74,.89,.087,.115,.25,.18);
      if(u!==6)creeper(-17.5+u,1.16,21.69,0,u===0?.39:.33);
    }
    for(const [x,z,r,k] of [[-26.19,8.64,1,1.22],[-31.94,-5.06,.2,.93],
        [-20.62,2.84,1.6,1.08],[-7.65,10.12,-2,1.1],[-12.16,-10.32,1.2,.92]])
      prop('pot_a',x*s,0,z*s,r+a,k);
    const hall=face(-17.5*s,9.4*s,a+pi);
    hall.eave(19,7.32,.88);
    for(const u of [-7.58,7.58]) hall.lamp(u,3.74,.34,.88);
    for(const [x,z,k] of [[-26.52,-1.95,1.26],[-18.28,9.14,.87],
        [-8.17,9.09,1.29],[-8.11,21.67,1.24],[-29.7,9.49,1.05],[-13.31,-10.18,1.07],
        [-10.85,-8.25,.84],[-30.23,-5.26,1.07],[-16.36,21.61,1.05]]){
      prop('fern_scan',s*x,.008,s*z,x*1.2,k);
      prop('weed_scan',s*(x+.31),0,s*z,z*.52,.87*k);
    }
    for(const [x,z,k] of [[-20.35,-20,.67],[-13.87,-20,.86],[-11.03,-20,.54]])
      prop('vine_drape',s*x,-.02,s*z,a-pi/2,k);
  }
}

function lettering(T,text){
  const m=new T.MeshStandardMaterial({color:0xffffff,roughness:.72});
  if(typeof document==='undefined')return m;
  const canvas=document.createElement('canvas');
  canvas.width=768;canvas.height=224;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle=text==='映溪桥'?'#54504a':'#382822';
  ctx.fillRect(0,0,768,224);
  ctx.strokeStyle='#b5935a';
  ctx.lineWidth=5;
  ctx.strokeRect(10,10,748,204);
  ctx.lineWidth=2;
  ctx.strokeRect(18,18,732,188);
  ctx.font='bold 152px STKaiti, KaiTi, "Songti SC", SimSun, serif';
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.shadowBlur=4;ctx.shadowColor='#170e06';ctx.shadowOffsetY=6;
  ctx.fillStyle='#f0cb86';
  [...text].forEach((c,i)=>ctx.fillText(c,384+(i-(text.length-1)/2)*(text.length===3?206:163),121));
  m.map=new T.CanvasTexture(canvas);
  m.map.colorSpace=T.SRGBColorSpace;
  return m;
}
