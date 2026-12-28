const {chromium}=require('playwright'), path=require('path');
const assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try{
 const page=await browser.newPage({offline:true});
 await page.addScriptTag({path:path.resolve("src/vendor/three.iife.js")});
 const code=require("esbuild").buildSync({stdin:{resolveDir:__dirname,contents:`
 import {createSession} from "./session.js";
 import {simulate} from "./turn.js";
 import {seekPose39,replayRig39} from "../src/render/pose39.js";
 const {models}=createSession();
 const bones=models[1].rig.mesh.skeleton.bones;
 const rigs=models.map(m=>{const map=new Map();m.root.traverse(n=>map.set(n,n));return replayRig39(m,map)});
 window.run=p=>simulate(bones,p);
 window.readback=f=>{seekPose39(rigs,f.pose,f.pose,0,new THREE.Vector3());return rigs[1].links};
 `},bundle:true,format:"iife",write:false}).outputFiles[0].text;
 await page.addScriptTag({content:code});
 const report=await page.evaluate(()=>{
 const worst={};
 function check(k,v,f,p){
  if(!Number.isFinite(v))throw Error(k+" invalid at "+f);
  if(!worst[k]||worst[k][0]<v)worst[k]=[v,f,p];
 }
 const base=run({});
 for(const distance of [1.72,1.93,2.10])for(const height of [.70,1.02,1.34])for(const timing of [-4,0,4]){
 const p={distance,height,timing},seq=run(p);
 const q=()=>new THREE.Quaternion(),leg=x=>x.pair[1].feet;
 seq.forEach((frame,i)=>{
 const r=frame.pair[1],f=i+1;
 if(i===51)check("miss",r.gap,f,p);
 for(const [k,a] of r.feet.entries()){
  check("yaw",a.angle,f,p);check("penetration",-a.floor,f,p);
  check("knee",a.knee,f,p);
  if(i&&a.on&&leg(seq[i-1])[k].on){
    const ref=k===1?leg(seq[f>=17&&f<=91?16:f>91?103:0])[1]:
      leg(seq[f<=18?0:f>=91?90:50+p.timing])[0];
    check("pin",Math.hypot(a.toe.x-ref.toe.x,a.toe.z-ref.toe.z),f,p)
  }
  if(i)check("kneeStep",a.mid.distanceTo(leg(seq[i-1])[k].mid),f,p);
 }
 check("knees", -r.feet[0].mid.distanceTo(r.feet[1].mid),f,p);
 const links=readback(frame);
 if(!r.feet.some(a=>a.on))throw Error("lost support "+f);
 const get=name=>links.find(l=>l.node.name===name).p;
 const part=(a,b,from=0)=>Array.from({length:9},(_,j)=>get(a).clone().lerp(get(b),from+(1-from)*j/8));
 const clearance=(a,b)=>Math.sqrt(Math.min(...a.flatMap(v=>b.map(w=>w.distanceToSquared(v)))));
 const legs=["bat","free"].map(s=>[...part("hip."+s,"knee."+s,.3),...part("knee."+s,"ankle."+s),...part("ankle."+s,"toe."+s)]);
 const rod=part("palm.bat","sweetSpot"),core=part("pelvis","shoulderLine");
 check("legProximity",-clearance(...legs),f,p);
 check("shaftProximity",-clearance(rod,[...core,get("head"),...legs.flat()]),f,p);
 check("armProximity",-clearance(part("elbow.bat","palm.bat"),core),f,p);
 check("kneeFloor",-Math.min(...r.feet.map(v=>v.mid.y)),f,p);
 for(const s of ["bat","free"]){
   for(const [a,b,len] of [["hip","knee",.44],["knee","ankle",.44],["upper","elbow",.335],["elbow","palm",.335]]){
     check("length",Math.abs(get(a+"."+s).distanceTo(get(b+"."+s))-len),f,p);
   }
 }
 for(const n of links){
   if(i){
    let j=frame.pose.length/2+10+4*links.indexOf(n);
    const angle=q().fromArray(frame.pose,j).normalize().angleTo(q().fromArray(seq[i-1].pose,j).normalize())*180/Math.PI;
    check(n.node.name.split('.')[0],angle,f,p)
   }
   if(n.node.name==='sweetSpot')check("err",r.tip.distanceTo(n.p),f,p)
 }
 })
 }
 return {worst,old:base[28].pair[0].feet[0].angle,now:base[28].pair[1].feet[0].angle}
 });
 console.log(report.old,report.now);
 for(const [k,[v,i,p]] of Object.entries(report.worst))console.log(k,v.toFixed(5),i,p.distance,p.height,p.timing)
 assert.ok(report.old>145&&report.old<155&&report.now<20);
 for(const [key,max] of Object.entries({pin:.001,err:1e-5,miss:.005,length:1e-5,penetration:.002,
   knee:145,kneeStep:.14,hip:17,ankle:17,palm:35,yaw:20,kneeFloor:-.09,legProximity:-.15,shaftProximity:-.15,armProximity:-.17})){
   assert.ok(report.worst[key][0]<max,key+" "+report.worst[key]);
 }
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto(require("url").pathToFileURL(path.resolve(process.argv[2]||"../HumanMotionLab04.html")).href);
 page.setDefaultTimeout(5000);
 const click=name=>page.getByRole("button",{name,exact:true}).click();
 assert.match(await page.locator("#frame").innerText(),/F29 /);
 await click("转身");await page.waitForFunction(()=>+document.querySelector("#seek").value>19);
 await click("暂停");await click("双角度");await click("俯视");await click("骨架");
 await click("低点");assert.match(await page.locator("#frame").innerText(),/F52 /);
 await page.locator("#timing").press("End");await page.locator("#distance").press("End");
 assert.equal(await page.locator("#timingOut").innerText(),"F55");
 assert.match(await page.locator("#steps").innerText(),/0.0 cm/);
 await click("问题帧 29");await page.keyboard.press("ArrowRight");
 assert.match(await page.locator("#frame").innerText(),/F30 /);
 const [file]=await Promise.all([page.waitForEvent("download"),click("导出本组数据 CSV")]);
 const rows=require("fs").readFileSync(await file.path(),"utf8").trim().split("\n");
 assert.equal(rows.length,106);assert.match(rows[52],/^52,0,0.7,2.1,55,/);
 await page.setViewportSize({width:390,height:844});
 await click("复位");await click("怎么看");await click("关闭");
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 console.log("27 combinations, 2835 frames, replay and offline UI passed");
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
