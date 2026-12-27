// node lab/build.cjs && node lab/check.cjs
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const html=path.resolve(process.argv[2]||"../HumanMotionLab01.html");

async function checkMechanics(page){
  // Reuse the release vendor bundle. The audit entry is never shipped.
  await page.addScriptTag({path:path.resolve("src/vendor/three.iife.js")});
  const code=require("esbuild").buildSync({
    stdin:{resolveDir:__dirname,contents:`
      import {createSession, commands, drills} from "./session.js";
      import {defaults} from "./dynamics.js";
      window.check={createSession,commands,drills,defaults};
    `},bundle:true,format:"iife",write:false
  }).outputFiles[0].text;
  await page.addScriptTag({content:code});
  const report=await page.evaluate(()=>{
    const {createSession,commands,drills,defaults}=window.check;
    const sim=createSession();
    const run=(seq,p)=>{
      sim.start(p);
      return seq.map(cmd=>sim.advance(cmd,p));
    };
    const invariant=(pass,n)=>{if(!pass) throw Error(n)};
    const results=[];
    for(const [id,drill] of drills.entries()){
      const seq=commands(id);
      const frames=run(seq,defaults);
      let drift=0,air=0,hip=0,peak=0;
      for(const [i,f] of frames.entries()){
        const {load,pair,pose}=f;
        invariant(pose.every(Number.isFinite),"invalid joint pose");
        invariant(load.normal>=0 && load.normal<=4 && load.share>=0 && load.share<=1,"load range");
        if(!load.contacts){air++;invariant(load.normal===0,"airborne reaction")}
        if(!i)continue;
        const old=frames[i-1];
        hip=Math.max(hip,Math.abs(pair[1].hip.y-old.pair[1].hip.y));
        for(let j=0;j<2;j++){
          const foot=pair[1].feet[j],prev=old.pair[1].feet[j];
          const d=new THREE.Vector3(f.x-old.x,0,f.z-old.z);
          peak=Math.max(peak,d.clone().sub(foot.pos).add(prev.pos).length());
          if(foot.on && prev.on)drift=Math.max(drift,d.sub(foot.toe).add(prev.toe).setY(0).length());
        }
      }
      const extra={air,hip,peak,drift};
      invariant(drift<.01 && hip<.045 && peak<.27,drill.name+JSON.stringify(extra));
      const variant=run(seq,{inertia:1.5,damping:.7,push:1.3});
      let response=0;
      for(const [i,f] of variant.entries()){
        const ref=frames[i];
        invariant(f.x===ref.x && f.z===ref.z && f.vx===ref.vx && f.vz===ref.vz,"control path");
        invariant(f.pair[0].com.distanceTo(ref.pair[0].com)<1e-8,"baseline changed");
        response=Math.max(response,f.pair[1].com.distanceTo(ref.pair[1].com));
      }
      invariant(response>.001,"controls ineffective");
      const check=run(seq,defaults);
      invariant(check.every((f,i)=>f.pose.every((v,k)=>Math.abs(v-frames[i].pose[k])<1e-6)),"repeat drift");
      for(const i of [seq.length-1,1,Math.floor(seq.length/2)]){
        sim.show(frames[i]);
        for(const [j,m] of sim.models.entries()){
          const pt=m.rig.pelvis.node.getWorldPosition(new THREE.Vector3());
          m.root.worldToLocal(pt);
          invariant(pt.distanceTo(frames[i].pair[j].hip)<1e-5,"pose seeking");
        }
      }
      results.push({drill:drill.name,frames:frames.length,air,drift,hip,peak,response});
    }
    // Repeated reversals, boundary hits and short taps outside presets.
    let seed=377;
    const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const input=["","a","d","w","s","aw","wd","as","ds"];
    const seq=[];
    while(seq.length<1200) seq.push(...Array(2+Math.floor(rand()*34)).fill(input[Math.floor(rand()*input.length)]));
    for(const [inertia,damping,push] of [[.45,1.5,.55],[1.6,.55,1.45]]){
      const test=run(seq,{inertia,damping,push});
      invariant(test.every(f=>f.pose.every(Number.isFinite) && f.load.normal>=0 &&
        f.load.normal<=4 && f.pair[1].com.length()<1.6),"stress stability");
    }
    return results;
  });
  console.table(report);
}
async function checkPage(page){
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(pathToFileURL(html).href);
  const click=id=>page.locator("#"+id).click();
  await page.locator("#marks button").nth(2).click();
  const frame=()=>page.locator("#frame").innerText();
  assert.match(await frame(),/^34 \/ 125/);
  await click("prev");assert.match(await frame(),/^33 /);
  await page.keyboard.press("ArrowRight");assert.match(await frame(),/^34 /);
  await click("bones");await click("bones");
  await click("lock");await click("force");await click("guide");
  await page.locator("#camera button").nth(2).click();
  await page.locator(".control input").first().fill("1.4");
  assert.match(await frame(),/^34 /);
  await click("reset");
  await click("center");
  await page.keyboard.down("d");
  await page.waitForFunction(()=>parseFloat(document.querySelector("#speedVal").textContent)>3);
  await page.keyboard.up("d");
  await page.waitForFunction(()=>document.querySelector("#play").textContent==="播放");
  assert.match(await page.locator("#speedVal").innerText(),/^0.00/);
  const [file]=await Promise.all([page.waitForEvent("download"),click("export")]);
  const csv=fs.readFileSync(await file.path(),"utf8");
  assert.ok(csv.includes(",d,") && csv.split("\n").length>30);
  await page.setViewportSize({width:390,height:844});
  const pad=await page.locator("#pad").boundingBox();
  await page.mouse.move(pad.x+pad.width*.12,pad.y+pad.height/2);
  await page.mouse.down();
  await page.waitForFunction(()=>document.querySelector("#span").textContent.includes("A"));
  await page.mouse.up();
  await click("help");await click("close");
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log("Offline UI, seek, playback, export, keyboard and touch pad OK");
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,
    channel:process.env.EDGE_PATH?undefined:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    const p=await browser.newPage({offline:true});
    await checkMechanics(p);
    await checkPage(p);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});