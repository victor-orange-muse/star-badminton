// Included only by the offline rally comparison. No data leaves this page.
const answers=[],options=["A 更自然","B 更自然","差不多","两版都有问题"];
document.title="星星羽毛球 · 反手实战盲测";
$("h1").textContent="反手过渡　·　实战盲测";
$("header a").remove();
const status=document.createElement("span");
$("header").append(status);
const row=document.createElement("div");
row.className="bar";
$("aside").prepend(row);
$("aside p").textContent="先按原速看完后撤、触球、回位和下一拍。每组独立随机排列，五组都选完再揭晓。拖拽旋转，滚轮缩放，空格暂停，方向键逐帧。";
$("aside small").textContent="同一场地坐标与按键，模拟 240 Hz，每两步采样一次。绿点是实战球的位置。画面只显示近端球员，固定球场可看脚是否滑动。选择只在当前页面保留，刷新会重置。";
const reveal=btn("header","揭晓结果",()=>{
 if(answers.filter(Boolean).length!==packs[0].data.length)return;
 const result=packs[0].data.map((c,n)=>(n+1)+" 组选"+answers[n]+"（候选 "+c.candidate+"）");
 const wins=packs[0].data.filter((c,n)=>answers[n]===c.candidate+" 更自然").length;
 $("#hint").textContent=result.join("　")+"　候选胜出 "+wins+" / "+result.length;
 row.hidden=true;row.style.display="none";reveal.hidden=true;
});
function refresh(){
 const done=answers.filter(Boolean).length;
 status.textContent="已评 "+done+" / "+packs[0].data.length;
 reveal.disabled=done!==packs[0].data.length;
 reveal.style.opacity=reveal.disabled?.45:1;
 [...row.children].forEach((b,j)=>b.classList.toggle("active",options[j]===answers[mode]));
}
for(const s of options){
 const b=document.createElement("button");
 b.textContent=s;
 b.onclick=()=>{answers[mode]=s;refresh()};
 row.append(b);
}
function selectPair(k){
 const a=clip();
 const tags=document.querySelectorAll(".tag");
 for(const [i,letter] of ["A","B"].entries()){
   tags[i].textContent=letter+"　·　第 "+(k+1)+" 组";
   tags[i].style.color="#eafbff";
 }
 refresh();
 for(const [label,j] of [["后撤",24],["转背",a.lead-29],["反手触球",a.lead],["收步",a.lead+28],["下一拍",a.next]])
   btn("#marks",label,()=>seek(j));
 seek(0);pause(true);
}
packs[0].data.forEach((_,k)=>btn("#modes","第 "+(k+1)+" 组",()=>choose(k)));
choose(0);
