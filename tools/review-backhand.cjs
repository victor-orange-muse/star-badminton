// node tools/review-backhand.cjs reference.html output.html [historical.html]
// Same gameplay clock, seed and inputs. Reload each case to isolate the AI's memory.
const {chromium}=require("playwright");
const {randomInt}=require("node:crypto");
const {writeFileSync,readFileSync}=require("node:fs");
const assert=require("node:assert/strict");
const {rally,start,cases,metrics}=require("./backhand-rally.cjs");
const [baseline,out,history]=process.argv.slice(2);
const read=f=>readFileSync(f,"utf8");
async function capture(browser,file,feed,model){
  const p=await start(browser,file);
  try{
    const run=await p.evaluate(rally,{feed,film:true});
    if(model)run.asset=await p.evaluate(()=>({
      model:motionAudit.view3.starYou.root.toJSON(),nodes:window.reviewNodes,
      soles:motionAudit.view3.starYou.limbs.map(l=>l.sole.uuid)
    }));
    return run;
  }finally{await p.close()}
}
function gameplay(r){
  return {inputs:r.keys,steps:r.log,paths:r.paths,seed:r.seed,
    hits:r.hits.map(({tip,...event})=>event)};
}
function clip(r){
  const frames=r.frames.filter(f=>f.t>=180);
  return {
    lead:frames.findIndex(f=>f.t===r.hits[0].t),next:frames.findIndex(f=>f.t===r.hits[2]?.t),
    frames:frames.map(f=>f.pose),ball:frames.map(f=>f.ball)
  };
}
function verification(r){
  return {events:r.hits,frames:r.frames.filter(f=>f.t>=180).map(f=>
    [f.t,...f.body.feet.map(foot=>foot.floor),f.body.joints])};
}
function render(packs,name){
  const html=read("tools/compare39.html")
    .replace("/*THREE*/",()=>read("src/vendor/three.iife.js"))
    .replace("/*CONTACT*/",()=>read("src/render/environment/contact.js").replaceAll("export function","function"))
    .replace("/*BLIND*/",()=>read("tools/rally-vote.js"))
    .replace("/*DATA*/",()=>JSON.stringify(packs));
  writeFileSync(name,html);
}
(async()=>{
  if(!baseline||!out)throw Error("Expected reference and output pages");
  const browser=await chromium.launch({channel:"chrome",args:["--mute-audio","--enable-unsafe-swiftshader"]});
  try{
    const checks=[],body=[],packs=[{blind:true,data:[]},{blind:true,data:[]}];
    // Balance both sides so a persistent preference for one side can't pass.
    const order=[0,0,1,1,randomInt(2)];
    for(let n=order.length-1;n>0;n--){
      const j=randomInt(n+1);
      [order[n],order[j]]=[order[j],order[n]];
    }
    for(const [index,feed] of cases.entries()){
      const ref=await capture(browser,baseline,feed,!index);
      const current=await capture(browser,"index.html",feed,false);
      if(!index)for(const pack of packs)Object.assign(pack,ref.asset);
      assert.ok(require("node:util").isDeepStrictEqual(gameplay(ref),gameplay(current)),
        "Gameplay mismatch, pair "+(index+1));
      const a=metrics(ref),b=metrics(current);
      assert.equal(b.miss,0);
      assert.ok(b.phases.includes("brake"));
      assert.deepEqual(current.hits.slice(0,3).map(h=>h.type),["drop","net","push"]);
      const side=order[index],pair=side?[ref,current]:[current,ref];
      for(const [k,run] of pair.entries())packs[k].data.push({...clip(run),candidate:side?"B":"A"});
      body.push({A:verification(pair[0]),B:verification(pair[1])});
      checks.push({feed,seed:20261224,keys:ref.keys,ref:a,current:b,events:current.hits,
        identicalSteps:ref.log.length,end:ref.log.at(-1).slice(-3)});
      console.log(index+1,"identical",ref.log.length,checks.at(-1).end,b.speeds,b.slip);
    }
    render(packs,out);
    writeFileSync(out+".json",JSON.stringify({fps:120,clock:240,groups:body},(k,v)=>
      typeof v==="number"?+v.toFixed(6):v));
    if(history){
      const past=await capture(browser,history,cases[2],false);
      checks[2].historical={metrics:metrics(past),events:past.hits};
      // Historical controls can change the third stroke. Never pool these votes.
      const old=clip(past);
      if(old.lead>=0 && old.next>=0){
        const c=packs[0].data[2].candidate==="A"?0:1;
        render([{...packs[0],data:[{...old,candidate:"B"}]},
          {...packs[1],data:[{...packs[c].data[2],candidate:"B"}]}],out+".history.html");
      }
    }
    writeFileSync(out+".report.json",JSON.stringify(checks,null,2));
  }finally{await browser.close()}
})().catch(e=>{console.error(String(e).slice(0,420));process.exitCode=1});
