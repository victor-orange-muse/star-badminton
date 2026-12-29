import {createSession} from "./session.js";
import {stage} from "./stage.js";
import {simulate,settings,drills,hit,count} from "./drive.js";
import {replayRig39,seekPose39} from "../src/render/pose39.js";
const $=id=>document.getElementById(id),V=(...a)=>new THREE.Vector3(...a);
function button(area,label,fn){
 const b=document.createElement("button");b.textContent=label;b.onclick=()=>fn(b);$(area).append(b);return b;
}
const mark=(btn,val)=>btn.setAttribute("aria-pressed",String(val));
const choose=btn=>[...btn.parentElement.children].forEach(b=>mark(b,b===btn));
const {models}=createSession();
const rigs=models.map(m=>{
 const map=new Map();m.root.traverse(n=>map.set(n,n));
 m.root.position.set(0,0,3.35);m.root.rotation.set(0,0,0);
 const rig=replayRig39(m,map);rig.show(true);return rig;
});
const view=stage(models),opt=view.opt;
Object.assign(opt,{guide:true,force:false,yaw:.64,pitch:.22,focus:V(.64,.92,3.17),zoom:.88});
const p=settings("clear"),bones=models[1].rig.mesh.skeleton.bones;
let seq,at=72,start=1,end=count,playing=false,last=0,loop=true,guides=false;
const deg=v=>v.toFixed(1)+"°";
const tmp=V();
opt.annotate=({proj,sample,dot,line,g})=>{
 const goal=proj(seq[hit-1].target);
 dot(goal,6,"#0b1d28");dot(goal,4,"#ffce66");
 if(opt.guide && sample.hull.length){
  const risk=sample.future<0&&sample.feet.every(x=>x.on);
  g.beginPath();
  for(const v of sample.hull)g.lineTo(...proj(v));
  g.closePath();g.fillStyle=risk?"#ffac7122":"#67eecc1f";g.fill();
  g.strokeStyle=risk?"#ffac71":"#71d8cb";g.lineWidth=1;g.stroke();
  const future=proj(sample.projected);
  line(proj(sample.com.clone().setY(.016)),future,"#f7ffff",1.6);
  dot(future,3,"white");
 }
 if(!guides)return;
 const leg=sample.feet[0],axis=leg.bend;
 const vector=(v,col,origin)=>{
  const a=proj(origin),b=proj(origin.clone().addScaledVector(v,.26));
  line(a,b,"#0d1c29ba",5);line(a,b,col,2.5);dot(b,3,col)
 };
 vector(axis,"#ffac71",leg.mid);vector(leg.dir,"#81cdff",leg.pos);
 if(sample.feet[1].on){
   const c=proj(sample.feet[1].toe);g.strokeStyle="#70f1d0";g.lineWidth=1.6;
   g.beginPath();g.ellipse(...c,10,5,0,0,Math.PI*2);g.stroke();
 }
};
function plot(){
 const el=$("plot"),ctx=el.getContext("2d");
 el.width=el.clientWidth*2;el.height=el.clientHeight*2;
 const w=el.width,h=el.height,x=i=>i*w/(count-1);
 ctx.fillStyle="#55e3bf0d";ctx.fillRect(x(start-1),0,x(end-start),h);
 ctx.strokeStyle="#dfbc69";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x(hit-1),0);ctx.lineTo(x(hit-1),h);ctx.stroke();
 for(let k=0;k<2;k++){
  ctx.beginPath();ctx.lineWidth=3;ctx.strokeStyle=k?"#62ebc6":"#91b4ff";
  seq.forEach((f,i)=>ctx.lineTo(x(i),h-6-f.pair[k].speed/36*(h-14)));ctx.stroke()
 }
}
const captions={"卸重开步":"左脚先打开，脚底卸重，观察头顶有没有向上弹。","压低蓄力":"支撑腿屈曲，骨盆向出发侧转移。","支撑腿蹬伸":"左腿伸展，右脚离地。看髋部怎样带动上身。","跨步转体":"观察跨步时肘部上提和拍头滞后。","落脚卸力":"右脚已经落地。留意髋部继续移动的距离和屈膝缓冲。","压实蹬回":"右脚蹬地，骨盆先回转，前脚再离地。","回转收腿":"留意髋肩的先后顺序，检查回程是否扭膝。","回中站稳":"重心落回两脚之间，准备下一拍。"};
function draw(){
 const i=Math.floor(at)-1,f=seq[i],after=seq[Math.min(count-1,i+1)];
 const shown={...f,pair:f.pair.slice()};
 seekPose39(rigs,f.pose,after.pose,at-i-1,tmp);
 if(opt.dual){
   seekPose39([rigs[0]],f.pose.subarray(f.pose.length/2),after.pose.subarray(after.pose.length/2),at-i-1,tmp);
   shown.pair[0]=shown.pair[1]
 }
 models.forEach((m,k)=>{m.blob.position.z=shown.pair[k].hip.z;m.root.updateMatrixWorld(true)});
 opt.span=Math.max(...[opt.yaw,opt.yaw+(opt.dual?Math.PI/2:0)].map(y=>
    Math.max(1.37,Math.abs((f.target.x-opt.focus.x)*Math.cos(y)+.353*Math.sin(y))+.32)));
 view.draw(shown);
 $("frame").textContent="F"+(i+1)+" / "+count+"　"+((i+1-hit)*10)+" ms";
 $("seek").value=i+1;
 $("left").textContent=opt.dual?"0.5.1 侧转 90°":"R3 原动作";
 shown.pair.forEach((s,k)=>{
  const el=$(k?"next":"old");el.innerHTML='<span>拍心速度</span><strong>'+s.speed.toFixed(1)+" m/s"+'</strong>';

 });
 const r=f.pair[1];
 $("current").textContent=f.phase;
 $("status").textContent="F"+(i+1);
 $("info").textContent=captions[f.phase];
 const planted=seq[seq.land-1].pair[1],stop=seq[seq.stop-1].pair[1];
 const cm=v=>(100*v).toFixed(1)+" cm";
 $("steps").innerHTML=[
  ["骨盆高度",cm(r.hip.y)],["右膝屈曲",deg(r.feet[0].knee)],
  ["落脚时两踝间距",cm(planted.feet[0].pos.distanceTo(planted.feet[1].pos))],
  ["沿髋部左右间距",r.feet.every(x=>x.on)?cm(r.width):"换脚中"],
  ["重心到支撑边界",r.feet.every(x=>x.on)?cm(r.margin):"单脚过步"],
  ["制动距离",cm(stop.hip.clone().sub(planted.hip).setY(0).length())],
  ["F72 拍心偏差",cm(seq[hit-1].pair[1].gap)]
 ].map(([l,v])=>'<div class="bar"><span>'+l+'</span><b>'+v+'</b></div>').join("");
}
function pause(on=false){
 playing=on;last=0;$("play").textContent=on?"暂停":"播放";
 if(!on){at=Math.floor(at);draw()}
}
function seek(n){at=Math.min(count,Math.max(1,Math.round(n)));pause()}
function full(){start=1;end=count;choose($("tabs").firstChild);$("range").textContent="F1 – 145";plot()}
function scrub(n){if(n<start||n>end)full();seek(n)}
const clips=[["全程",1,count],["启动",1,45],["转身跨步",22,68],["挥拍",52,92],["落地制动",60,106],["蹬回",80,count]];
for(const [label,a,b] of clips)button("tabs",label,btn=>{
 choose(btn);start=a;end=b;at=a;$("range").textContent="F"+a+" – "+b;
 $("speed").value=a===1&&b===count?"1×":"0.25×";plot();draw();pause(true)
});
function refresh(){
 seq=simulate(bones,p);
 $("marks").replaceChildren();
 for(const [label,n] of [["压低",19],["蹬伸",34],["倒拍",63],["落脚",seq.land],["触球",hit],["卸力",seq.stop],["蹬回",seq.lift],["回身",111]].sort((a,b)=>a[1]-b[1])){
  const b=button("marks",label+" "+n,()=>scrub(n));if(n===hit)b.classList.add("hot")
 }
 for(const [i,b] of [...$("presets").children].entries())mark(b,drills[p.mode].h[i]===p.height);
 for(const key of ["height","distance","timing","pace"]){
  $(key).value=p[key];$(key+"Out").textContent=key==="timing"?"F"+seq.land:p[key].toFixed(2)+(key==="pace"?" ×":" m")
 }
 plot();seek(at);
}
function load(mode){
 Object.assign(p,settings(mode));const {h,d}=drills[mode];
 opt.focus=V(mode==="fore"?-.55:.60,mode==="clear"?1.12:1.02,3.16);
 $("sliders").replaceChildren();$("presets").replaceChildren();
 for(const [i,n] of (mode==="clear"?["偏低","标准","高点"]:["低点","腰侧","肩侧"]).entries())
   button("presets",n,()=>{p.height=h[i];refresh();scrub(hit)});
 for(const [key,label,min,max,step] of [["pace","冲入强度",.65,1.35,.05],["height","触球高度",h[0],h[2],.01],["distance","横向距离",d[0],d[2],.01],["timing","右脚落地",-4,4,1]]){
  const el=document.createElement("label");el.className="control";
  el.innerHTML='<span class="bar">'+label+'<output id="'+key+'Out"></output></span><input type="range" id="'+key+'" min="'+min+'" max="'+max+'" step="'+step+'">';
  $("sliders").append(el);$(key).oninput=()=>{p[key]=+$(key).value;refresh()}
 }
 refresh()
}
for(const [mode,drill] of Object.entries(drills)){
 const b=button("modes",drill.name,btn=>{choose(btn);load(mode)});
 mark(b,p.mode===mode)
}
$("reset").onclick=()=>load(p.mode);
for(const [label,y,pitch] of [["斜后",-.78,.22],["侧前",.64,.17],["背面",Math.PI,.15],["俯视",0,1.53],["侧后",-1.6,.18]]){
 const b=button("camera",label,btn=>{choose(btn);opt.yaw=y;opt.pitch=pitch;opt.zoom=.88;draw()});if(y===.64)mark(b,true)
}
for(const [name,key] of [["双角度","dual"],["骨架","bones"],["重心","guide"],["膝脚","guides"]]){
 const b=button("layers",name,btn=>{
  if(key==="guides")guides=!guides;else opt[key]=+!opt[key];
  mark(btn,key==="guides"?guides:!!opt[key]);draw()
 });mark(b,key==="guide")
}
$("play").onclick=()=>pause(!playing);
$("prev").onclick=()=>scrub(Math.floor(at)-1);$("forward").onclick=()=>scrub(Math.floor(at)+1);
$("restart").onclick=()=>{full();at=1;pause(true)};
$("seek").oninput=e=>scrub(+e.target.value);
$("loop").onclick=()=>{loop=!loop;mark($("loop"),loop)};
$("help").onclick=()=>{pause();$("helpBox").showModal()};$("close").onclick=()=>$("helpBox").close();
window.onkeydown=e=>{
 if($("helpBox").open||e.target.matches("select,input")||e.ctrlKey||e.altKey)return;
 const move={ArrowLeft:-1,ArrowRight:1}[e.key];
 if(move||e.code==="Space"){e.preventDefault();if(move)scrub(Math.floor(at)+move);else pause(!playing)}
};
const box=$("views");
box.onpointerdown=e=>box.setPointerCapture(e.pointerId);
box.onpointermove=e=>{
 if(!box.hasPointerCapture(e.pointerId))return;
 opt.yaw-=e.movementX*.009;opt.pitch=Math.max(-.26,Math.min(1.56,opt.pitch+e.movementY*.008));
 for(const b of $("camera").children)mark(b,false);draw()
};
box.onwheel=e=>{e.preventDefault();opt.zoom=Math.min(2.7,Math.max(.56,opt.zoom*Math.exp(-.001*e.deltaY)));draw()};
$("export").onclick=()=>{
 const rows=[["frame","ms","mode","pace","height","distance","land","phase","R3_speed","new_speed","knee_flex","hip_y","hip_speed","tip_gap_m","com_x","com_y","com_z","lateral_width","support_margin","margin_60ms"]];
 seq.forEach(({pair:[a,b],phase},i)=>rows.push([i+1,(i+1-hit)*10,p.mode,p.pace,p.height,p.distance,seq.land,phase,a.speed,b.speed,b.feet[0].knee,b.hip.y,b.travel,b.gap,...b.com.toArray(),b.width,b.margin,b.future]));
 const url=URL.createObjectURL(new Blob(["\ufeff"+rows.map(r=>r.join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download="Lab05-"+p.mode+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)
};
function tick(now){
 if(playing){
  at+=Math.min(100,last?now-last:0)*parseFloat($("speed").value)/10;last=now;
  if(at>end){if(loop)at=start;else{at=end;pause()}}
  draw()
 }
 requestAnimationFrame(tick)
}
window.onresize=()=>{view.resize();plot();draw()};
load(p.mode);full();requestAnimationFrame(tick);
