// 水乡 V2。展示面朝局部 +Z，和现有木作一起静态合批。只用窗台、实墙和已有的桌面。
export function streetLife(T,kit,materials,prop){
  const {WOOD:wood}=materials;
  const pi=Math.PI;
  const glaze=materials.GLAZE=new T.MeshStandardMaterial({vertexColors:true,roughness:.31});
  const cane=materials.CANE=new T.MeshStandardMaterial({vertexColors:true,roughness:.89});
  const pale=[.68,.71,.63],jade=[.11,.27,.23],ink=[.023,.04,.048],clay=[.23,.073,.036];
  const reed=[.46,.254,.089], cord=[.16,.079,.027];
  function at(x,y,z,angle=0){
    const world=new T.Matrix4().makeRotationY(angle).setPosition(x,y,z);
    const box=(m,a,b,c,w,h,d,color,rz=0)=>kit.box(m,a,b,c,w,h,d,{parent:world,color,rz});
    const shape=(g,m,a,b,c,col,rx=0,ry=0,rz=0)=>kit.add(g,m,a,b,c,rx,ry,rz,col,world);
    const turned=(a,b,c,points,col,m=glaze)=>shape(new T.LatheGeometry(points.map(([r,h])=>new T.Vector2(r,h)),22),m,a,b,c,col);
    const rod=(a,b,c,r,len,rz=0,col=reed)=>shape(new T.CylinderGeometry(r,r,len,9),cane,a,b,c,col,0,0,rz);
    function tea(a,b,c){
      turned(a,b,c,[[.053,0],[.066,.012],[.095,.058],[.092,.09],[.061,.121],[.068,.127],[.064,.136],[.014,.145],[.019,.16],[0,.169]],clay);
      shape(new T.TorusGeometry(.052,.011,6,18),glaze,a-.094,b+.074,c,clay);
      shape(new T.CylinderGeometry(.012,.025,.114,11),glaze,a+.118,b+.093,c,clay,0,0,-.91);
      for(const [u,v] of [[.24,.012],[-.19,.026],[.106,.121]]){
        turned(a+u,b,c+v,[[.025,0],[.026,.009],[.044,.048],[.041,.051],[.037,.043],[0,.01]],pale);
        turned(a+u,b,c+v,[[.035,.039],[0,.039]],cord);
      }
    }
    function jar(a,b,c,k,col){
      turned(a,b,c,[[.096,0],[.115,.021],[.152,.154],[.161,.226],[.14,.272],[.079,.301],[.09,.334],[0,.341]].map(([r,h])=>[r*k,h*k]),col);
      rod(a,b+.35*k,c,.096*k,.023*k);
      rod(a,b+.372*k,c,.021*k,.025*k,0,cord);
    }
    function shelf(width,h){
      box(wood,0,h-.034,.17,width,.068,.34,[1.52,1.18,.96]);
      for(const s of [-1,1]){
        box(wood,s*(width*.5-.135),h-.21,.049,.074,.36,.098);
        shape(new T.CylinderGeometry(.036,.036,.357,6),wood,s*(width*.5-.135),h-.21,.172,[1.3,1,.9],.84);
      }
    }
    // 一只悬挂的竹匾。双层压圈、篾条和绕圈绑绳分开建模。
    function sieve(a,b,c,r){
      for(const dr of [0,-.022])shape(new T.TorusGeometry(r+dr,.014,6,44),cane,a,b,c,reed);
      for(let j=-12;j<=12;j++){
        const u=r*j/13,w=2*Math.sqrt((r-.013)**2-u*u);
        box(cane,a+u,b,c-.009,r*.077,w,.009,j%2?[.285,.139,.044]:[.36,.182,.062]);
        box(cane,a,b+u,c,w,r*.05,.009,j%3?reed:[.409,.203,.066]);
      }
      for(let j=0;j<10;j++){
        const t=pi*j/5;
        box(cane,a+r*Math.cos(t),b+r*Math.sin(t),c+.011,.043,.021,.019,cord,t);
      }
      rod(a,b+r+.055,c,.009,.106,0,cord);
      box(wood,a,b+r+.11,c*.5,.046,.05,c+.05);
    }
    function laundry(len,h){
      for(const sign of [-1,1])box(wood,sign*len*.49,h-.05,.25,.064,.07,.55);
      const p=new T.Vector3(0,h,.435).applyMatrix4(world);
      prop('laundry_pole',p.x,p.y,p.z,angle+pi/2,len/4);
    }
    // 布面用几何褶皱承接直射和阴影，花型按经纬线排列。
    function silk(h,width,drop,colors){
      for(const s of [-1,1])box(wood,s*(width/2-.06),h,.25,.064,.082,.57);
      rod(0,h,.46,.026,width+.31,pi*.5);
      colors.forEach((mat,i)=>{
        const step=width/colors.length;
        const g=new T.PlaneGeometry(step*.92,drop,18,14),p=g.attributes.position;
        for(let n=0;n<p.count;n++){
          const t=.5-p.getY(n)/drop, u=p.getX(n)/step;
          p.setZ(n,.028*Math.cos(19*u+i)*(.33+t)+.042*Math.sin(4*t+i)+.018*Math.sin(7*u+4*t));
          p.setY(n,p.getY(n)+t*(.038*Math.sin(11*u+i)+.12*Math.cos(i*4)));
        }
        g.computeVertexNormals();
        shape(g,mat,step*(i+.5-colors.length/2),h-drop/2,.48,[1,1,1]);
      });
    }
    function gameBoard(){
      box(wood,0,.026,0,.52,.052,.52,[3.3,2.68,1.4]);
      for(let i=-9;i<=9;i++){
        box(cane,i*.026,.053,0,.0017,.002,.47,ink);
        box(cane,0,.053,i*.026,.47,.002,.0017,ink);
      }
      for(const a of [-.397,.397]){
        turned(a,0,0,[[.056,0],[.088,.052],[.084,.091],[.079,.096],[.072,.064],[0,.057]],cord,cane);
        for(let j=0;j<34;j++){
          const t=j*2.4,r=.011*Math.sqrt(j);
          shape(new T.SphereGeometry(.011,8,5),glaze,a+r*Math.cos(t),.088-.22*r,r*Math.sin(t),a>0?ink:pale);
        }
      }
      [[6,6],[-6,-6],[6,-6],[-5,6],[-7,4],[-6,4],[-7,5],[5,3],[5,4],[4,4],[3,4],[4,3],[3,3],[2,4],[-2,6],[0,0],[-3,-5],[4,-5]].forEach(([u,v],i)=>{
        const g=new T.SphereGeometry(.0126,9,5);g.scale(1,.56,1);
        shape(g,glaze,u*.026,.061,v*.026,i%2?ink:pale);
      });
    }
    return {tea,jar,shelf,sieve,laundry,silk,gameBoard};
  }
  function print(key,base,petal){
    const m=materials[key]=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,roughness:.98});
    if(typeof document==='undefined')return m;
    const canvas=document.createElement('canvas');canvas.width=256;canvas.height=512;
    const g=canvas.getContext('2d');
    g.fillStyle=base;g.fillRect(0,0,256,512);
    g.fillStyle=petal;
    for(const x of [7,14,240,247])g.fillRect(x,0,2,512);
    for(const y of [24,31,470,478,488])g.fillRect(0,y,256,3);
    for(let j=0;j<10;j++)for(let i=0;i<5-j%2;i++){
      const u=36+46*i+23*(j%2),v=52+44*j;
      g.save();g.translate(u,v);g.rotate(j*.31);
      for(let l=0;l<6;l++){
        g.rotate(pi/3);g.beginPath();g.ellipse(0,9,2.5,5,0,0,2*pi);g.fill();
        g.fillRect(-1,16,2,2);
      }
      g.restore();
    }
    for(let i=0;i<256;i+=2){g.fillStyle='rgba(15,10,9,.075)';g.fillRect(i,0,1,512);}
    m.map=new T.CanvasTexture(canvas);m.map.colorSpace=T.SRGBColorSpace;m.map.anisotropy=4;
    return m;
  }
  const indigo=print('INDIGO','#233b58','#e4decb'), ivory=print('IVORY','#dbcca6','#7a5942'), madder=print('MADDER','#863e30','#ecc690');
  for(const s of [1,-1]){
    const a=s>0?0:pi;
    const f=at(-18*s,1.1,5*s,a);
    f.gameBoard();f.tea(.034,0,-.425);
    const tea=at(-13.62*s,4,-2.54*s,a+pi);
    tea.shelf(2.31,.88);tea.tea(.25,.88,.142);tea.jar(-.8,.88,.164,.92,jade);tea.jar(-.49,.88,.17,.69,clay);
    const lane=at(-20.61*s,0,21.4*s,a);
    lane.sieve(-.11,1.66,.099,.478);lane.sieve(.65,1.36,.116,.277);
    lane.sieve(-.89,1.21,.123,.32);
    prop('bucket_scan',-20.2*s,.01,21.67*s,.39+a,.94);
    const gate=at(-27*s,0,-3.12*s,a-pi/2);
    gate.sieve(.61,1.43,.174,.38);gate.sieve(-.12,1.23,.132,.296);
    prop('basket_wicker',-27.25*s,0,-2.55*s,a+.35,1.32);
    const back=at(-15.5*s,0,-22.8*s,a+pi);
    back.silk(2.98,2.37,1.11,s>0?[ivory,indigo,madder,indigo]:[indigo,ivory]);
    at(-16.09*s,0,21.4*s,a).laundry(2.66,3.05);
    at(-21.6*s,0,15.75*s,a+pi/2).laundry(3.35,6.14);
    const shop=at(-12.1*s,0,-20*s,a);
    shop.silk(2.77,1.64,1.62,s>0?[madder,ivory,indigo]:[indigo,ivory]);
    const cart=at(-11.3*s,1.1,7*s,a);
    cart.jar(-.36,0,-.32,1.36,clay);cart.jar(.094,0,-.26,1.23,jade);
    prop('basket_wicker',-11.5*s,1.1,7.42*s,a+.3,1.68);
  }
  at(-29.95,0,-39.54).laundry(3.14,3.18);
  const quay=at(-15.25,.24,-38.92);
  quay.jar(-.12,0,.32,1.78,clay);quay.jar(.42,0,.19,1.45,jade);
  const ledge=at(-17.05,.24,-39.62);
  ledge.shelf(1.91,.87);ledge.tea(.31,.87,.15);ledge.jar(-.58,.87,.174,.76,jade);
  at(55.46,0,-10.5,0).laundry(3.18,3.24);
}
