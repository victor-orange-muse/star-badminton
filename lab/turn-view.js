import {createSession} from "./session.js";
import {stage} from "./stage.js";
import {simulate,defaults,count} from "./turn.js";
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
Object.assign(opt,{guide:false,force:false,yaw:-.78,pitch:.22,focus:V(.64,.92,3.17),zoom:1.02});
const p={...defaults},bones=models[1].rig.mesh.skeleton.bones;
let seq,at=29,start=1,end=count,playing=false,last=0,loop=true,guides=true;
const angle=sample=>sample.feet[0].angle;
const drift=(sample,foot)=>Math.hypot(sample.feet[1].toe.x-foot.x,sample.feet[1].toe.z-foot.z);
const deg=v=>v.toFixed(1)+"°";
const tmp=V();
opt.annotate=({proj,sample,dot,line,g})=>{
 const goal=proj(seq[51].target);
 dot(goal,6,"#0b1d28");dot(goal,4,"#ffce66");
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
 ctx.strokeStyle="#dfbc69";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x(51),0);ctx.lineTo(x(51),h);ctx.stroke();
 for(let k=0;k<2;k++){
  ctx.beginPath();ctx.lineWidth=3;ctx.strokeStyle=k?"#62ebc6":"#91b4ff";
  seq.forEach((f,i)=>ctx.lineTo(x(i),h-6-angle(f.pair[k])/180*(h-14)));ctx.stroke()
 }
}
const captions=["左脚向外打开，准备接住重心。","看左脚前掌和髋部是否一起转动。","右膝朝向和脚尖一起转。切俯视，检查双腿有没有互相穿过。","右脚沿弧线跨出，肩膀转向后场，拍头落后于手。","看右腿落地缓冲时，手臂能否继续向外伸展。","右脚蹬回，髋部先回转。注意回程是否再次扭膝。","两脚分开，回到准备姿势。"];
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
    Math.max(1.37,Math.abs((p.distance-.64)*Math.cos(y)+.353*Math.sin(y))+.32)));
 view.draw(shown);
 $("frame").textContent="F"+(i+1)+" / "+count+"　"+((i-51)*10)+" ms";
 $("seek").value=i+1;
 $("left").textContent=opt.dual?"0.4 侧转 90°":"R3 原动作";
 shown.pair.forEach((s,k)=>{
  const el=$(k?"next":"old");el.innerHTML='<span>右膝方向偏差</span><strong>'+deg(angle(s))+'</strong>';
  el.classList.toggle("warn",angle(s)>60)
 });
 const r=f.pair[1];
 $("current").textContent=f.phase;
 $("status").textContent="F"+(i+1);
 $("info").textContent=captions[i<5?0:i<17?1:i<32?2:i<50+p.timing?3:i<=62+p.timing?4:i<90?5:6];
 $("steps").innerHTML=[
  ["骨盆转向",deg(r.yaw)],["右膝屈曲",deg(r.feet[0].knee)],["左前掌最大漂移",seq.pin+" mm"],
  ["F52 拍心偏差",(seq[51].pair[1].gap*100).toFixed(1)+" cm"]
 ].map(([l,v])=>'<div class="bar"><span>'+l+'</span><b>'+v+'</b></div>').join("");
}
function pause(on=false){
 playing=on;last=0;$("play").textContent=on?"暂停":"播放";
 if(!on){at=Math.floor(at);draw()}
}
function seek(n){at=Math.min(count,Math.max(1,Math.round(n)));pause()}
function full(){start=1;end=count;choose($("tabs").firstChild);$("range").textContent="F1 – 105";plot()}
function scrub(n){if(n<start||n>end)full();seek(n)}
const clips=[["全程",1,105],["开步",1,20],["转身",14,42],["弓步击球",33,65],["蹬回",57,105]];
for(const [label,a,b] of clips)button("tabs",label,btn=>{
 choose(btn);start=a;end=b;at=a;$("range").textContent="F"+a+" – "+b;
 $("speed").value=a===1&&b===105?"1×":"0.25×";plot();draw();pause(true)
});
function refresh(){
 seq=simulate(bones,p);
 seq.pin=(1000*Math.max(...seq.slice(16,91).map(f=>drift(f.pair[1],seq[16].pair[1].feet[1].toe)))).toFixed(2);
 $("marks").replaceChildren();
 for(const [label,n] of [["左脚支撑",17],["问题帧",29],["转背",38],["倒拍",44],["落脚",51+p.timing],["触球",52],["回身",79]]){
  const b=button("marks",label+" "+n,()=>scrub(n));if(n===29)b.classList.add("hot")
 }
 for(const [i,b] of [...$("presets").children].entries())mark(b,[.7,1.02,1.34][i]===p.height);
 for(const [key] of sliders){
  $(key).value=p[key];$(key+"Out").textContent=key==="timing"?"F"+(51+p.timing):p[key].toFixed(2)+" m"
 }
 plot();seek(at);
}
const sliders=[["height","触球高度",.70,1.34,.01],["distance","横向距离",1.72,2.10,.01],["timing","右脚落地",-4,4,1]];
for(const [key,label,min,max,step] of sliders){
 const el=document.createElement("label");el.className="control";
 el.innerHTML='<span class="bar">'+label+'<output id="'+key+'Out"></output></span><input type="range" id="'+key+'" min="'+min+'" max="'+max+'" step="'+step+'">';
 $("sliders").append(el);$(key).oninput=()=>{p[key]=+$(key).value;refresh()}
}
for(const [name,height] of [["低点",.70],["腰侧",1.02],["肩侧",1.34]])button("presets",name,()=>{p.height=height;refresh();scrub(52)});
$("reset").onclick=()=>{Object.assign(p,defaults);refresh()};
for(const [label,y,pitch] of [["斜后",-.78,.22],["侧前",.64,.17],["背面",Math.PI,.15],["俯视",0,1.53],["侧后",-1.6,.18]]){
 const b=button("camera",label,btn=>{choose(btn);opt.yaw=y;opt.pitch=pitch;opt.zoom=1.02;draw()});if(y===-.78)mark(b,true)
}
for(const [name,key] of [["双角度","dual"],["骨架","bones"],["重心","guide"],["膝脚","guides"]]){
 const b=button("layers",name,btn=>{
  if(key==="guides")guides=!guides;else opt[key]=+!opt[key];
  mark(btn,key==="guides"?guides:!!opt[key]);draw()
 });mark(b,key==="guides")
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
 const rows=[["frame","ms","height","distance","land","phase","R3_angle","new_angle","knee_flex","hips_yaw","tip_gap_m","sole_min_m","left_toe_x","left_toe_z"]];
 seq.forEach(({pair:[a,b],phase},i)=>rows.push([i+1,(i-51)*10,p.height,p.distance,51+p.timing,phase,angle(a),angle(b),b.feet[0].knee,b.yaw,b.gap,Math.min(...b.feet.map(x=>x.floor)),b.feet[1].toe.x,b.feet[1].toe.z]));
 const url=URL.createObjectURL(new Blob(["\ufeff"+rows.map(r=>r.join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download="Lab04-backhand.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)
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
refresh();full();requestAnimationFrame(tick);
