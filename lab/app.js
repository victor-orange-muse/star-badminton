import {reversal} from "./events.js";
import {createSession,commands,drills,HZ} from "./session.js";
import {stage} from "./stage.js";
import {defaults} from "./dynamics.js";
const $=id=>document.getElementById(id);
const number=(x,d=1)=>x.toFixed(d);
const attr=(el,val)=>el.setAttribute("aria-pressed",String(val));
const params={...defaults},sim=createSession();
let view;
try{view=stage(sim.models)}catch(e){
  $("error").hidden=false;$("error").textContent="无法启动 3D 画面，请在支持 WebGL 的浏览器中打开，并开启硬件加速。";
  throw e;
}
const {opt}=view;
let id=0,frames=[],index=0,playing=true,loop=true,carry=0,last=0;
let live=false,tail=0,pad="",held=new Set(),pre=[],seed=null;
const names=["前","左","后","右"];
const keys=()=>[..."wasd"].filter(k=>held.has(k)||pad.includes(k)).join("");
const caption=k=>k?k.toUpperCase()+" · "+[...k].map(c=>names["wasd".indexOf(c)]).join(""):"松键";
const button=(root,text,fn)=>{
  const b=document.createElement("button");b.textContent=text;b.onclick=fn;$(root).append(b);return b;
};
function stopInput(){
  held.clear();pad="";tail=0;
  $("stick").style.transform="";
  live=false;
}
function play(value){
  playing=value;carry=0;
  $("play").textContent=live?"结束录制":playing?"暂停":"播放";
}
function draw(){
  const f=frames[index];if(!f)return;
  sim.show(f);view.draw(f);
  $("seek").value=index;
  $("frame").textContent=(index+1)+" / "+frames.length+" 帧";
  $("span").textContent=caption(f.keys)+"　"+number(index/HZ,2)+" s";
  $("state").textContent=f.state;
  $("speedVal").innerHTML=number(Math.hypot(f.vx,f.vz),2)+" <small>m/s</small>";
  $("offset").innerHTML=number(Math.hypot(f.pair[1].hip.x,f.pair[1].hip.z)*100)+" <small>cm</small>";
  $("reaction").textContent=number(f.load.normal,2)+" × 体重";
  const load=f.load.contacts&&f.load.normal>.005;
  const right=load?Math.round(f.load.share*100):0,left=load?100-right:0;
  $("loadL").style.width=left+"%";$("loadR").style.width=right+"%";
  $("percent").children[0].textContent="左脚 "+left+"%";
  $("percent").children[1].textContent="右脚 "+right+"%";
  const [r,l]=f.pair[1].feet;
  $("steps").textContent="左脚"+l.phase+"　·　右脚"+r.phase;
  $("comSpeed").textContent=number(f.vertical,2)+" m/s";
  $("ribAngle").textContent=number(f.ribAngle,1)+"°";
  $("armAngle").textContent=number(f.armAngle,1)+"°";
  $("knees").textContent="左 "+Math.round(l.knee)+"°　右 "+Math.round(r.knee)+"°";
  f.pair.forEach((sample,i)=>{
    const [r,l]=sample.feet;
    const label=r.on?(l.on?"双脚触地":"右脚触地"):l.on?"左脚触地":"腾空";
    $(i?"b":"a").innerHTML="<b>"+number(sample.com.y*100)+" cm</b> "+label;
  });
  document.querySelectorAll("kbd").forEach(k=>k.classList.toggle("down",f.keys.includes(k.textContent.toLowerCase())));
}
function graph(){
  const canvas=$("plot"),g=canvas.getContext("2d");
  const w=canvas.width=canvas.clientWidth*2,h=canvas.height=canvas.clientHeight*2;
  let min=1,max=0;
  for(const f of frames)for(const b of f.pair){
    min=Math.min(min,b.com.y);max=Math.max(max,b.com.y);
  }
  const range=Math.max(.09,max-min+.03),top=(min+max+range)/2;
  const x=i=>i*(w-4)/Math.max(1,frames.length-1)+2;
  g.lineWidth=1.5;g.strokeStyle="#243544";
  for(let y=1;y<4;y++){g.beginPath();g.moveTo(0,h*y/4);g.lineTo(w,h*y/4);g.stroke()}
  for(let i=1;i<frames.length;i++){
    if(frames[i].keys===frames[i-1].keys) continue;
    g.fillStyle="#d2e8ff47";g.fillRect(x(i),0,2,h);
  }
  ["#94b3ff","#55e3bf"].forEach((color,j)=>{
    g.strokeStyle=color;g.lineWidth=3;g.beginPath();
    frames.forEach((f,i)=>g.lineTo(x(i),(top-f.pair[j].com.y)*h/range));g.stroke();
  });
  $("seek").max=frames.length-1;
}
function seek(i){
  stopInput();play(false);index=Math.max(0,Math.min(frames.length-1,i));draw();
}
function markers(){
  $("marks").replaceChildren();
  const changes=frames.flatMap((f,i)=>i&&frames[i-1].keys!==f.keys?[i]:[]);
  const pts=changes.slice(0,5);
  button("marks","起点",()=>seek(0));
  pts.forEach((i,j)=>{
    const k=frames[i].keys;
    const title=!k?"松键":!j?"启动":j===1&&id===0?"首次反向":k.toUpperCase();
    button("marks",title+" · "+(i+1),()=>seek(i));
  });
  if(id!==drills.length){
    const firstAir=frames.findIndex(f=>!f.load.contacts);
    const landing=frames.findIndex((f,i)=>i>firstAir && f.load.contacts);
    if(firstAir>=0)button("marks","腾空 · "+(firstAir+1),()=>seek(firstAir));
    if(firstAir>=0 && landing>0)button("marks","落地 · "+(landing+1),()=>seek(landing));
  }
  const events=reversal(frames);
  if(events)for(const [key,title] of [["brace","承重"],["zero","速度过零"],["push","反蹬"],["swap","换重"]]){
    const i=events[key];
    if(i>=0)button("marks",title+" · "+(i+1),()=>seek(i)).className="event";
  }
  if(frames.length>1)for(const [key,title] of [["ribAngle","躯干峰值"],["armAngle","上肢峰值"]]){
    const i=frames.reduce((best,f,n)=>f[key]>frames[best][key]?n:best,0);
    button("marks",title+" · "+(i+1),()=>seek(i)).className="event";
  }
  button("marks","末帧",()=>seek(frames.length-1));
}
function build(seq){
  sim.start(params,seed);
  for(const f of pre)sim.advance(f.keys,params);
  frames=seq.map(k=>sim.advance(k,params));
  index=Math.min(index,frames.length-1);
  graph();markers();draw();
}
function markTab(){
  [...$("modes").children].forEach((b,i)=>attr(b,id===i));
}
function preset(n){
  stopInput();id=n;index=0;pre=[];seed=null;
  markTab();
  if(n===drills.length){build([""]);play(false)}
  else{build(commands(n));play(true)}
}
drills.forEach(({name},i)=>button("modes",name,()=>preset(i)));
button("modes","自由操控",()=>preset(drills.length));
function manual(){
  if(!live){
    const old=frames[index];
    seed=id===drills.length && old ? {x:old.x,y:old.z,vx:0,vy:0}:null;
    pre=[];sim.start(params,seed);frames=[];index=0;id=drills.length;
    markTab();live=true;play(false);$("marks").replaceChildren();
    frames.push(sim.advance(keys(),params));graph();draw();
  }
  tail=31;
}
function step(){
  if(live){
    const cmd=keys();
    if(cmd)tail=31;
    frames.push(sim.advance(cmd,params));
    if(frames.length>12*HZ)pre.push(frames.shift());
    if(pre.length>2*HZ){
      const f=pre.shift();
      seed={x:f.x,y:f.z,vx:f.vx,vy:f.vz};
    }
    index=frames.length-1;
    if(!cmd && --tail<=0){stopInput();play(false);markers()}
  }else if(playing){
    if(index+1<frames.length)index++;
    else if(loop)index=0;
    else play(false);
  }
}
function tick(t){
  const elapsed=Math.max(0,Math.min(100,t-(last||t)));last=t;
  if(playing||live){
    carry+=elapsed/1000*HZ*(live?1:parseFloat($("speed").value));
    let update=false;const recording=live;
    while(carry>=1){carry--;step();update=true}
    if(update){if(recording)graph();draw()}
  }
  requestAnimationFrame(tick);
}
function toggle(){
  if(live){stopInput();play(false);markers();return}
  if(index===frames.length-1){index=0;draw()}
  play(!playing);
}
$("play").onclick=toggle;
$("restart").onclick=()=>{seek(0);play(true)};
$("prev").onclick=()=>seek(index-1);$("next").onclick=()=>seek(index+1);
$("seek").oninput=e=>seek(+e.target.value);
$("loop").onclick=()=>{loop=!loop;attr($("loop"),loop)};
$("center").onclick=()=>preset(drills.length);
const axes=[["斜后",.34,.19],["背面",0,.13],["侧面",1.57,.14],["正面",Math.PI,.18],["俯视",0,1.34]];
function markCamera(n){[...$("camera").children].forEach((b,i)=>attr(b,i===n))}
axes.forEach(([title,yaw,pitch],i)=>button("camera",title,()=>{
  Object.assign(opt,{yaw,pitch,zoom:1});markCamera(i);draw();
}));
opt.yaw=axes[0][1];markCamera(0);
for(const k of ["lock","bones","guide","force"]){
  $(k).onclick=()=>{
    opt[k]=k==="bones"?(opt.bones+1)%3:!opt[k];
    if(k==="bones")$("bones").textContent=["骨架","叠加骨架","仅骨架"][opt.bones];
    attr($(k),!!opt[k]);draw();
  };
}
const panel=$("views");
panel.onpointerdown=e=>panel.setPointerCapture(e.pointerId);
panel.onpointermove=e=>{
  if(!panel.hasPointerCapture(e.pointerId))return;
  opt.yaw-=e.movementX*.012;opt.pitch=Math.min(1.45,Math.max(.025,opt.pitch+e.movementY*.009));markCamera(-1);draw();
};
panel.onwheel=e=>{
  e.preventDefault();opt.zoom=Math.min(2.5,Math.max(.58,opt.zoom*Math.exp(-e.deltaY*.001)));draw();
};
let queued=false;
function refresh(){
  if(queued)return;
  if(live){stopInput();markers()}
  play(false);
  queued=true;requestAnimationFrame(()=>{
    queued=false;
    if(live) return;
    build(frames.map(f=>f.keys));
  });
}
function selectPlan(key){
  if($(key).getAttribute("aria-pressed")==="true")return;
  stopInput();play(false);
  params.modern=key!=="old";
  params.linked=key==="linked";
  for(const name of ["old","modern","linked"])attr($(name),key===name);
  $("version").textContent=$(key).textContent;
  build(frames.map(f=>f.keys));
}
for(const name of ["old","modern","linked"])$(name).onclick=()=>selectPlan(name);
const controls=[];
for(const [field,label,min,max] of [["inertia","躯干惯性",.45,1.6],["damping","身体阻尼",.55,1.5],["push","蹬伸强度",.55,1.45]]){
  const row=document.createElement("label");row.className="control";
  row.innerHTML='<span class="bar">'+label+'<output>1.00×</output></span><input aria-label="'+label+'" type="range" step=".05" value="1" min="'+min+'" max="'+max+'">';
  $("controls").append(row);const input=row.querySelector("input");
  const apply=()=>{params[field]=+input.value;row.querySelector("output").textContent=number(params[field],2)+"×"};
  input.oninput=()=>{apply();refresh()};
  controls.push(()=>{input.value=defaults[field];apply()});
}
$("reset").onclick=()=>{controls.forEach(fn=>fn());refresh()};
onkeydown=e=>{
  if($("info").open||e.ctrlKey||e.metaKey||e.altKey)return;
  const k=e.key.toLowerCase();
  if(["a","w","s","d"].includes(k)){
    e.preventDefault();if(!e.repeat){held.add(k);manual()}return;
  }
  if(e.target.tagName==="SELECT"||(e.target.closest(".control") && k!==" "))return;
  if([" ","arrowleft","arrowright"].includes(k)){
    e.preventDefault();
    if(k===" "){if(!e.repeat)toggle()}else seek(index+(k==="arrowleft"?-1:1));
  }
};
onkeyup=e=>held.delete(e.key.toLowerCase());
onblur=()=>{held.clear();releasePad()};
const disc=$("pad");
function updatePad(e){
  const r=disc.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;
  const len=Math.hypot(x,y),gain=.34/Math.max(.34,len);
  $("stick").style.transform="translate("+x*r.width*gain+"px,"+y*r.height*gain+"px)";
  pad=len<.1?"":(Math.abs(y)>.38*len?(y<0?"w":"s"):"")+(Math.abs(x)>.38*len?(x<0?"a":"d"):"");
  if(pad)manual();
}
function releasePad(){pad="";$("stick").style.transform=""}
disc.onpointerdown=e=>{disc.setPointerCapture(e.pointerId);updatePad(e)};
disc.onpointermove=e=>{if(disc.hasPointerCapture(e.pointerId))updatePad(e)};
disc.onlostpointercapture=releasePad;
$("help").onclick=()=>{if(live||playing)toggle();$("info").showModal()};
$("close").onclick=()=>$("info").close();
$("export").onclick=()=>{
  const header="帧,按键,逻辑X_m,逻辑Z_m,原版重心高度_m,实验重心高度_m,左膝_deg,右膝_deg,左脚接触,右脚接触,支撑估计_BW,惯性,阻尼,蹬伸,水平速度_mps,骨盆偏移_m,右脚估计_BW,左脚估计_BW,步伐版本,右脚动作,左脚动作,横向速度_mps,纵向速度_mps,重心竖直速度_mps,躯干最大转角_deg,上肢最大转角_deg";
  const rows=frames.map((f,i)=>[i+1,f.keys,f.x,f.z,...f.pair.map(p=>p.com.y),
    ...[1,0].map(j=>f.pair[1].feet[j].knee),...[1,0].map(j=>+f.pair[1].feet[j].on),
    f.load.normal,params.inertia,params.damping,params.push,Math.hypot(f.vx,f.vz),
    Math.hypot(f.pair[1].hip.x,f.pair[1].hip.z),f.load.normal*f.load.share,f.load.normal*(1-f.load.share),params.linked?"0.3":params.modern?"0.2":"0.1",...f.pair[1].feet.map(v=>v.phase),f.vx,f.vz,f.vertical,f.ribAngle,f.armAngle].map(n=>typeof n==="number"?+n.toFixed(5):n).join(","));
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob(["\ufeff"+[header,...rows].join("\r\n")],{type:"text/csv;charset=utf-8"}));
  a.download="MotionLab03-"+(drills[id]?.name||"自由移动")+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
};
preset(0);
new ResizeObserver(()=>{view.resize();graph();draw()}).observe(panel);
requestAnimationFrame(tick);
