const by=id=>document.getElementById("m"+id);
const format=(v,k=1,unit="")=>Number.isFinite(v)?v.toFixed(k)+unit:"—";
const cm=v=>format(v*100,1," cm");
const links=[
  ["head","shoulderLine","thorax","lumbar","pelvis"],
  ...["bat","free"].flatMap(s=>[
    ["shoulderLine","upper."+s,"elbow."+s,"palm."+s],
    ["pelvis","hip."+s,"knee."+s,"ankle."+s,"toe."+s]
  ])
];

function pose(actor,prev,angle) {
  // Use the current root for both drawings. Following each frame's hips
  // separately would hide the very drift we are investigating.
  const [x,,z]=actor.root;
  const project=([a,b,c])=>{
    const h=a-x,d=c-z;
    const coords=angle===2?[180+82*h,136+82*d]:
      [180+81*(angle===1?d:h),249-81*b];
    return coords.map(n=>n.toFixed(2));
  };
  const dot=(p,r,color)=>{
    const [x,y]=project(p);
    return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+color+'"/>';
  };
  const path=(ps,stroke,w,fill="none")=>'<polyline points="'+ps.map(project).join(" ")+
    '" stroke="'+stroke+'" stroke-width="'+w+'" fill="'+fill+'" stroke-linejoin="round" stroke-linecap="round"/>';
  let svg="";
  if(angle===2 && actor.hull.length) svg+=path([...actor.hull,actor.hull[0]],"#37bb98",1,"#205246");
  if(angle!==2)svg+=path([[x-2,0,z-2],[x+2,0,z+2]],"#476580",1);
  for(const a of [prev,actor]){
    if(!a)continue;
    const j=a.joints,current=a===actor,c=current?"#6de6ce":"#536780",r=current?"#ffca61":c;
    for(const chain of links){
      const ps=chain.map(k=>j[k]);
      svg+=path(ps,c,current?4:2);
      for(const p of ps)svg+=dot(p,current?3.2:2,c);
    }
    svg+=dot(j.head,8,c)+path([j["palm.bat"],j.sweetSpot],r,3)+dot(j.sweetSpot,5,r);
  }
  svg+=dot(actor.com,3.5,"#fff");
  by("Pose").innerHTML=svg;
}

export function initMotionViewer(stream,studio,demo=false) {
  const dialog=document.getElementById("motion400");
  const slider=by("Slider");
  let rows=[],side="you",flags=[],clip;
  function show(index) {
    if(!rows.length)return;
    slider.value=Math.min(rows.length-1,Math.max(0,index));
    const i=+slider.value,f=rows[i],a=f[side],m=a.metrics;
    pose(a,m?rows[i-1]?.[side]:null,+by("Angle").value);
    by("Prev").disabled=i===0;
    by("Next").disabled=i===rows.length-1;
    by("Alert").textContent=a.flags.join(" · ")||"当前帧无提示";
    by("Alert").classList.toggle("warn",!!a.flags.length);
    const offset=f.t-a.hitTime;
    const hit=offset>=0 && offset<.6 && a.stroke ? " · "+a.stroke+" +"+format(offset*1000,0," ms"):"";
    by("Frame").textContent="帧 "+(i+1)+" / "+rows.length+"　"+format(f.t-rows[0].t,3," s")+hit;
    const name={fastDrop:"软压",slowDrop:"慢吊",chopDrop:"快吊／劈吊",farBlock:"挡远网",net:"放网"}[f.shot?.variant];
    if(name && Number.isFinite(f.shot.depth))by("Frame").textContent+=" · "+name+" 预计落深 "+format(f.shot.depth,2," m");
    const data=[["帧间隔",format(m?.dt*1000,1," ms")],["持拍手位移",cm(m?.grip)],
      ["骨盆位移",cm(m?.hip)],["拍心速度",format(m?.tipSpeed,1," m/s")],
      ["承重脚位移",a.feet.some(f=>f.on)?cm(m?.slip):"—"],
      ["支撑余量",a.margin==null?"—":cm(a.margin)],
      ["持拍侧鞋底",cm(a.feet[0].floor)],["另一侧鞋底",cm(a.feet[1].floor)]];
    by("Measures").innerHTML=data.map(([k,v])=>"<div>"+k+"<b>"+v+"</b></div>").join("");
    by("Chain").textContent=a.hand+"手持拍 · 肩 / 肘 / 手速度　"+
      ["upper.bat","elbow.bat","palm.bat"].map(k=>format(m?.speed[k])).join(" / ")+" m/s";
  }
  function load() {
    side=by("Side").value;
    rows=demo?clip.frames:stream.frames();
    flags=rows.flatMap((f,i)=>f[side].flags.length?[i]:[]);
    by("Arm").disabled=!studio.enabled && !stream.enabled;
    by("Arm").setAttribute("aria-pressed",String(stream.enabled));
    by("Arm").textContent=stream.enabled?"停止记录":"开启记录";
    by("Review").hidden=!rows.length;
    by("Clear").disabled=by("Save").disabled=!rows.length;
    by("Flag").disabled=!flags.length;
    by("Info").textContent=(demo?"固定测试 · 120 帧/秒 · 触球在第 "+(clip.lead+1)+" 帧":
      !studio.enabled?"请先在画面设置切换至 Studio 人偶。":
      stream.enabled?"记录中 · 保留最近一分末段，最多 8 秒或 900 帧。":"记录已关闭。")+
      (rows.length?"　"+rows.length+" 帧，"+flags.length+" 帧需复核。":
      "开启后返回球场打一个回合，再暂停打开此页。");
    slider.max=Math.max(0,rows.length-1);
    show(flags[0]??rows.length-1);
  }
  by("Arm").onclick=()=>{
    stream.enabled=!stream.enabled;
    if(stream.enabled)stream.clear();
    load();
  };
  by("Side").onchange=load;
  by("Angle").onchange=slider.oninput=()=>show(+slider.value);
  by("Prev").onclick=()=>show(+slider.value-1);
  by("Next").onclick=()=>show(+slider.value+1);
  by("Flag").onclick=()=>show(flags.find(i=>i>+slider.value)??flags[0]);
  by("Peak").onclick=()=>show(rows.reduce((best,f,i)=>
    (f[side].metrics?.grip??0)>(rows[best][side].metrics?.grip??0)?i:best,0));
  by("Clear").onclick=()=>{stream.clear();load()};
  by("Save").onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify({version:clip?.version||"40.2",demo,units:"m,s; Y up",frames:rows})],
      {type:"application/json"}));
    const a=document.createElement("a");
    a.download="Star"+(clip?.version||"40.2").replace(".","")+"-"+(demo?"sample":"rally")+".json";
    a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  if(demo) {
    for(const id of ["Arm","Clear","Side","Close"])by(id).hidden=true;
    const select=document.createElement("select");
    select.setAttribute("aria-label","版本与动作");
    stream.samples.forEach(({name,version},i)=>select.add(new Option("V"+version+" · "+name,i)));
    const button=(label,act)=>{
      const b=document.createElement("button");
      b.textContent=label;b.onclick=act;by("Angle").before(b);
    };
    by("Angle").before(select);
    button("触球",()=>show(clip.lead));
    const height=f=>Math.max(...f.you.feet.map(x=>x.floor));
    button("脚最高",()=>show(rows.reduce((i,f,j)=>height(f)>height(rows[i])?j:i,0)));
    select.onchange=()=>{
      const next=stream.samples[+select.value];
      const i=clip?.name===next.name?+slider.value:next.lead;
      clip=next;load();show(i);
    };
    select.onchange();dialog.show();
  } else {
    by("Close").onclick=()=>dialog.close();
    document.getElementById("motionCheck").onclick=()=>{load();dialog.showModal()};
    dialog.addEventListener("close",()=>{rows=[]});
  }
}
