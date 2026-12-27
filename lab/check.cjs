// node lab/build.cjs && node lab/check.cjs
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const html=path.resolve(process.argv[2]||"../HumanMotionLab03.html");

async function checkMechanics(page){
  // Reuse the release vendor bundle. The audit entry is never shipped.
  await page.addScriptTag({path:path.resolve("src/vendor/three.iife.js")});
  const code=require("esbuild").buildSync({
    stdin:{resolveDir:__dirname,contents:`
      import {createSession, commands, drills} from "./session.js";
      import {defaults} from "./dynamics.js";
      import {bears,reversal} from "./events.js";
      window.check={createSession,commands,drills,defaults,bears,reversal};
    `},bundle:true,format:"iife",write:false
  }).outputFiles[0].text;
  await page.addScriptTag({content:code});
  const report=await page.evaluate(()=>{
    const {createSession,commands,drills,defaults,bears,reversal}=window.check;
    const sim=createSession();
    const run=(seq,p)=>{
      sim.start(p);
      return seq.map(cmd=>{
        const frame=sim.advance(cmd,p);
        const rig=sim.models[1].rig;
        for(const c of rig.sides){
          for(const [a,b,size] of [[c.thigh,c.shin,.44],[c.shin,c.ankle,.44],[c.upper,c.fore,.335],[c.fore,c.wrist,.283]]){
            if(!(Math.abs(a.p.distanceTo(b.p)-size)<1e-6))throw Error("bone length changed");
          }
        }
        return frame;
      });
    };
    const invariant=(pass,n)=>{if(!pass) throw Error(n)};
    function audit(frames,strict=true){
      const anchors=[null,null],weighted=[false,false],steps=[0,0];
      let torso=0,arm=0,comDV=0,leg=0,legName='',torsoName='';
      let drift=0,sink=0,land=0,air=0,hip=0,dv=0,width=Infinity;
      for(const [i,f] of frames.entries()){
        const prev=frames[i-1],feet=f.pair[1].feet;
        if(!f.load.contacts){
          air++;
          invariant(f.load.normal===0,"load in flight");
          if(strict)invariant(prev?.load.contacts!==2,"both feet released at once");
        }
        if(i)hip=Math.max(hip,Math.abs(f.pair[1].hip.y-prev.pair[1].hip.y));
        if(i>1)dv=Math.max(dv,60*Math.abs(f.pair[1].hip.y-2*prev.pair[1].hip.y+frames[i-2].pair[1].hip.y));
        if(i){
          const bones=sim.models[1].rig.mesh.skeleton.bones;
          for(const [j,b] of bones.entries()){
            const k=f.pose.length/2+10+4*j;
            const q=frame=>new THREE.Quaternion().fromArray(frame.pose,k).normalize();
            const angle=q(f).angleTo(q(prev))*180/Math.PI;
            if(/^(pelvis|lumbar|thorax|neck|head|shoulderLine)$/.test(b.name))if(angle>torso){torso=angle;torsoName=b.name+' '+(i+1)}
            if(/^(hip|knee|ankle)/.test(b.name)&&angle>leg){leg=angle;legName=b.name+' '+(i+1)}
            if(/^(elbow|upper|clavicle|scapula|wrist|palm|racket)/.test(b.name))arm=Math.max(arm,angle);
          }
        }
        if(i>1){
          const center=frame=>frame.pair[1].com.y;
          comDV=Math.max(comDV,60*Math.abs(center(f)-2*center(prev)+center(frames[i-2])));
        }
        width=Math.min(width,feet[1].pos.x-feet[0].pos.x);
        for(const [j,foot] of feet.entries()){
          sink=Math.max(sink,-foot.sole);
          if(!foot.on){anchors[j]=null;weighted[j]=false;continue}
          const x=f.x-foot.toe.x,z=f.z-foot.toe.z;
          if(!anchors[j]){
            anchors[j]={x,z};
            if(i)land++;
          }
          if(!weighted[j] && bears(f,j)){
            if(i)steps[j]++;
            weighted[j]=true;
          }
          drift=Math.max(drift,Math.hypot(x-anchors[j].x,z-anchors[j].z));
        }
      }
      invariant(drift<.01 && sink<.002,"whole stance drift or shoe penetration "+[drift,sink]);
      if(strict)invariant(width>.19 && hip<.045,"foot separation or hip jump "+[width,hip]);
      const events=reversal(frames);
      const delta=events?.swap>=0?events.swap-events.start:"-";
      return {leg:+leg.toFixed(1),legName,torsoName,torso:+torso.toFixed(2),arm:+arm.toFixed(2),comDV:+comDV.toFixed(3),land,steps:steps.join("/"),air,delta,hipMm:+(hip*1000).toFixed(2),
        dv:+dv.toFixed(3),gapCm:+(width*100).toFixed(1),driftMm:+(drift*1000).toFixed(3),sinkMm:+(sink*1000).toFixed(3)};
    }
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
      const legacy=run(seq,{...defaults,linked:false});
      invariant(frames.every(f=>[f.ribAngle,f.armAngle,f.vertical].every(Number.isFinite)),"diagnostic not finite");
      const before=audit(legacy),after=audit(frames);
      invariant(after.torso<before.torso && after.arm<before.arm && after.leg<=before.leg,
        "joint spike regression "+drill.name);
      invariant(after.comDV<=before.comDV,"vertical velocity spike "+drill.name);
      results.push({drill:drill.name,version:"0.2",...before});
      results.push({drill:drill.name,version:"0.3",...after});
      for(const [i,f] of frames.entries()){
        const ref=legacy[i];
        invariant(ref.pair[1].feet.every((v,j)=>v.on===f.pair[1].feet[j].on),"foot timing changed");
        invariant(f.x===ref.x && f.z===ref.z && f.vx===ref.vx && f.vz===ref.vz,"plan changes path");
        invariant(f.pose.slice(0,f.pose.length/2).every((v,k)=>v===ref.pose[k]),"left rig changed");
      }
      const variant=run(seq,{...defaults,inertia:1.5,damping:.7,push:1.3});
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
      const cut=Math.floor(seq.length/2);
      const alt=run([...seq.slice(0,cut),"as","dw","w"],defaults);
      invariant(frames.slice(0,cut).every((f,i)=>f.pose.every((v,k)=>v===alt[i].pose[k])),"future input affected prefix");
    }
    const mirror=run(commands(0).map(k=>k==="d"?"a":k==="a"?"d":""),defaults);
    const base=run(commands(0),defaults);
    invariant(mirror.every((f,i)=>f.pair[1].feet.every((v,j)=>v.on===base[i].pair[1].feet[1-j].on)),"lateral mirror");
    const tap=run(["d","d",...Array(40).fill("")],defaults);
    invariant(tap.every(f=>f.load.contacts>0) && tap.at(-1).load.contacts===2,"tap should settle without flight");
    // Repeated reversals, boundary hits and short taps outside presets.
    let seed=377;
    const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const input=["","a","d","w","s","aw","wd","as","ds"];
    const seq=[];
    while(seq.length<2400) seq.push(...Array(2+Math.floor(rand()*34)).fill(input[Math.floor(rand()*input.length)]));
    for(const [inertia,damping,push] of [[.45,1.5,.55],[1.6,.55,1.45]]){
      const test=run(seq,{...defaults,inertia,damping,push});
      audit(test);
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
  await click("old");
  assert.match(await frame(),/^34 /);
  assert.match(await page.locator("#version").innerText(),/0.1/);
  await click("modern");
  assert.match(await frame(),/^34 /);
  assert.match(await page.locator("#version").innerText(),/0.2/);
  await click("linked");assert.match(await frame(),/^34 /);
  assert.match(await page.locator("#version").innerText(),/0.3/);
  assert.equal(await page.locator("#marks .event").count(),6);
  await page.locator("#marks .event").last().click();
  assert.ok(parseFloat(await page.locator("#armAngle").innerText())>5);
  await page.locator("#marks button").nth(2).click();
  await click("prev");assert.match(await frame(),/^33 /);
  await page.keyboard.press("ArrowRight");assert.match(await frame(),/^34 /);
  await click("bones");await click("bones");
  await click("lock");await click("force");await click("guide");
  await page.locator("#camera button").nth(2).click();
  await page.locator(".control input").first().fill("1.4");
  assert.match(await frame(),/^34 /);
  await click("reset");
  await page.locator("#speed").selectOption("0.25×");
  await click("play");
  await page.waitForFunction(()=>parseInt(document.querySelector("#frame").textContent)>36);
  await click("play");
  await click("center");
  await page.keyboard.down("d");
  await page.waitForFunction(()=>parseFloat(document.querySelector("#speedVal").textContent)>3);
  await page.keyboard.up("d");
  await page.waitForFunction(()=>document.querySelector("#play").textContent==="播放");
  assert.match(await page.locator("#speedVal").innerText(),/^0.00/);
  const end=await frame();
  await click("old");await click("linked");
  assert.equal(await frame(),end);
  const [file]=await Promise.all([page.waitForEvent("download"),click("export")]);
  const csv=fs.readFileSync(await file.path(),"utf8");
  assert.ok(csv.includes(",d,") && csv.includes(",0.3,") && csv.split("\n").length>30);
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