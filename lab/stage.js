const T=THREE,V=(...v)=>new T.Vector3(...v);
const colors=["#95b4ff","#65ecc4"];
const $=id=>document.getElementById(id);

function court(scene) {
  const bg=document.createElement("canvas");
  bg.width=1024;bg.height=1024;
  const g=bg.getContext("2d");
  const grad=g.createRadialGradient(512,474,0,512,500,630);
  grad.addColorStop(0,"#1c3546");grad.addColorStop(1,"#101e2d");
  g.fillStyle=grad;g.fillRect(0,0,1024,1024);
  g.translate(512,512);g.scale(80,80);
  function line(x,z,x1,z1,color,width){
    g.beginPath();g.moveTo(x,z);g.lineTo(x1,z1);g.lineWidth=width;g.strokeStyle=color;g.stroke();
  }
  for(let n=-12;n<=12;n++){
    const c=n%2?"#274153":"#315061";
    line(n*.5,-6.4,n*.5,6.4,c,.009);line(-6.4,n*.5,6.4,n*.5,c,.009);
  }
  const chalk="#91c6cd8a";
  for(const x of [-3.05,-2.59,2.59,3.05])line(x,-3.35,x,3.35,chalk,.035);
  for(const z of [-3.35,-1.37,2.59,3.35])line(-3.05,z,3.05,z,chalk,.035);
  line(0,-1.37,0,3.35,"#94bccc5c",.026);
  for(let x=-3;x<=3;x+=.25)line(x,-.065,x,.065,"#719aaa8a",.014);
  const texture=new T.CanvasTexture(bg);texture.colorSpace=T.SRGBColorSpace;
  const plane=new T.Mesh(new T.PlaneGeometry(12.8,12.8),new T.MeshBasicMaterial({map:texture}));
  plane.rotation.x=-Math.PI/2;plane.position.z=3.35;scene.add(plane);
}

function shadowTexture(){
  const c=document.createElement("canvas");c.width=c.height=64;
  const ctx=c.getContext("2d"),g=ctx.createRadialGradient(32,32,3,32,32,32);
  g.addColorStop(0,"#020d1bed");g.addColorStop(1,"#020d1b00");
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
  return new T.CanvasTexture(c);
}
export function stage(models){
  const renderer=new T.WebGLRenderer({canvas:$("court"),antialias:true,alpha:true});
  const cam=new T.OrthographicCamera(-2,2,2,-2,.05,35);
  const overlay=$("overlay"),g=overlay.getContext("2d"),el=$("views");
  const shadow=shadowTexture();
  const views=models.map((m,i)=>{
    const scene=new T.Scene();
    const key=new T.DirectionalLight(0xfff0d8,2.4);
    key.position.set(4,6,4);
    const rim=new T.DirectionalLight(0xb9e6ff,1.9);
    rim.position.set(-2,4,-5);
    scene.add(m.root,key,rim,new T.HemisphereLight(0xf5faff,0x99acd0,1.74));
    scene.background=new T.Color(i?0x142c37:0x15283a);
    scene.fog=new T.Fog(scene.background,9,14);
    court(scene);
    const shadows=m.limbs.map(()=>{
      const s=new T.Mesh(new T.PlaneGeometry(.44,.7),new T.MeshBasicMaterial({
        map:shadow,transparent:true,depthWrite:false}));
      s.rotation.x=-Math.PI/2;scene.add(s);return s;
    });
    return {m,scene,shadows};
  });
  const opt={yaw:.21,pitch:.194,zoom:1,lock:false,guide:true,bones:0,force:true};
  let w,h,dpr;
  function resize(){
    w=el.clientWidth;h=el.clientHeight;dpr=Math.min(devicePixelRatio,2);
    renderer.setPixelRatio(dpr);renderer.setSize(w,h,false);
    overlay.width=w*dpr;overlay.height=h*dpr;
    g.setTransform(dpr,0,0,dpr,0,0);
  }
  resize();
  function line(a,b,color,lw=1){
    g.strokeStyle=color;g.lineWidth=lw;
    g.beginPath();g.moveTo(...a);g.lineTo(...b);g.stroke();
  }
  function dot(p,r,color){
    g.beginPath();g.arc(...p,r,0,2*Math.PI);g.fillStyle=color;g.fill();
  }
  function arrow(pa,pb){
    const a=Math.atan2(pb[1]-pa[1],pb[0]-pa[0]);
    line(pa,pb,"#ffd176",2.8);
    for(const turn of [-.53,.53])line(pb,[pb[0]-8*Math.cos(a+turn),pb[1]-8*Math.sin(a+turn)],"#ffd176",2.5);
  }
  function draw(f){
    g.clearRect(0,0,w,h);
    const aspect=.5*w/h, half=Math.max(opt.lock?1.5+Math.abs(Math.sin(opt.pitch))*3.5:1.32,(opt.lock?4.52:opt.span||1.29)/aspect)/opt.zoom;
    cam.top=half;cam.bottom=-half;cam.left=-half*aspect;cam.right=-cam.left;cam.updateProjectionMatrix();
    const focus=opt.focus||V(opt.lock?0:f.x,.94,opt.lock?3.53:f.z);
    renderer.setScissorTest(true);
    views.forEach(({m,scene,shadows},idx)=>{
      const yaw=opt.yaw+(opt.dual&&!idx?Math.PI/2:0);
      cam.position.set(Math.sin(yaw)*Math.cos(opt.pitch),Math.sin(opt.pitch),Math.cos(yaw)*Math.cos(opt.pitch))
        .multiplyScalar(9).add(focus);
      cam.lookAt(focus);cam.updateMatrixWorld(true);
      const sample=f.pair[idx],base=idx*w/2;
      const proj=v=>{
        const n=v.clone().applyMatrix4(m.root.matrixWorld).project(cam);
        return [base+(n.x+1)*w/4,(1-n.y)*h/2];
      };
      const tint=colors[idx];
      m.bodyG.visible=opt.bones!==2;
      sample.feet.forEach(({pos,on},i)=>{
        if(opt.focus)shadows[i].position.copy(pos).applyMatrix4(m.root.matrixWorld).setY(.009);
        else shadows[i].position.set(f.x-pos.x,.009,f.z-pos.z);
        shadows[i].material.opacity=on ? .74 : .22;
      });
      renderer.setScissor(base,0,w/2,h);renderer.setViewport(base,0,w/2,h);
      renderer.render(scene,cam);
      g.save();g.beginPath();g.rect(base,0,w/2,h);g.clip();
      if(opt.annotate)opt.annotate({g,proj,sample,idx,dot,line,tint});
      if(opt.bones){
        const inv=m.root.matrixWorld.clone().invert();
        for(const b of m.rig.mesh.skeleton.bones){
          const p=proj(b.position.clone().applyMatrix4(b.parent.matrixWorld).applyMatrix4(inv));
          if(b.parent.isBone){
            const end=b.parent.getWorldPosition(V()).applyMatrix4(inv);
            line(p,proj(end),"#0d2036aa",5);
            line(p,proj(end),tint,2.4);
          }
          dot(p,3,"#f2fffe");
        }
      }
      const {com,feet}=sample;
      if(opt.guide){
        const p=proj(com),q=proj(com.clone().setY(.015));
        g.setLineDash([4,4]);line(p,q,tint,1.6);g.setLineDash([]);
        dot(q,4.5,tint);dot(p,8,"#081727ab");dot(p,5.5,tint);dot(p,2.25,"white");
      }
      feet.forEach(({pos,on},i)=>{
        if(!on)return;
        const center=pos.clone().setY(.022);
        const from=proj(center);
        if(opt.guide){
          g.strokeStyle=tint;g.lineWidth=2;g.beginPath();
          for(let j=0;j<=28;j++){
            const a=j*Math.PI/14;
            const p=proj(center.clone().add(V(.16*Math.cos(a),0,.205*Math.sin(a))));
            if(j)g.lineTo(...p);else g.moveTo(...p);
          }
          g.stroke();
        }
        if(opt.force && idx===1 && f.load.normal>0){
          const share=i?1-f.load.share:f.load.share;
          if(share<.025)return;
          const push=V(f.load.acc.x*.037,1,f.load.acc.z*.037).normalize();
          const tip=center.clone().addScaledVector(push,.14+.32*Math.sqrt(share*f.load.normal));
          arrow(from,proj(tip));
        }
      });
      g.restore();
    });
  }
  return {draw,resize,opt};
}
