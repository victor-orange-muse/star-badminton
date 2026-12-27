import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import pace from "../tools/pace395.cjs";
import motion from "../tools/transition395.cjs";

test("过渡球与反手的实战骨架、持拍镜像及平高追球速度", {timeout:90000}, async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,
    channel:process.env.EDGE_PATH?undefined:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try{
    const p=await browser.newPage(),errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.addInitScript(pace.setupGroundAudit);
    await p.goto(new URL("../index.html",import.meta.url).href);
    await p.click("#startBtn");
    const slow=await p.evaluate(pace.probe,{delay:.4});
    const fast=await p.evaluate(pace.probe,{delay:.4,boost:true});
    assert.ok(slow.peak>4.8 && slow.peak<5 && fast.peak>8.3);
    assert.ok(fast.atHigh>slow.atHigh+.75 && fast.first>2.5);
    // Real trajectory, contact classifier and return code, no scripted
    // hand choice. Only the initial stance and time of release are set.
    const actual=await p.evaluate(()=>{
      const {gameState:g,player,view3,ball,tryPlayerHit,animateStar3}=motionAudit;
      const api=window.__gameTest,m=view3.starYou;
      const pos=n=>n.getWorldPosition(new THREE.Vector3());
      const results=[];
      let clock=100;
      api.start();advanceGround(clock);
      for(const [id,x,y,h] of [["backhand",-.87,4.93,1.78],["backhand",-1.82,6.09,2.36],
        ["net-shot",-.26,1.51,.59],["lift-out",-.7,1.65,.67],["net-shot",1.35,1.5,.67]]){
        api.scenario(id);api.setPlayer(x,y);
        const feed=g.shot;
        for(let j=0;j<310;j++) {
          advanceGround(clock+=1000/120);
          if(g.shot!==feed || g.state!=="rally")break;
          if(ball.y<=0 || ball.z>=h)continue;
          if(!tryPlayerHit("z",.47,{zMode:"long"}))break;
          animateStar3(m,player,true,0);
          m.root.updateMatrixWorld(true);
          const tip=pos(m.root.getObjectByName("sweetSpot"));
          const [arm,free]=m.rig.sides;
          const axis=pos(arm.upper.node).sub(pos(free.upper.node));
          results.push({hand:player.stroke30,shot:g.shot.type,
            yaw:Math.abs(Math.atan2(axis.z,axis.x))*180/Math.PI,
            miss:tip.distanceTo(new THREE.Vector3(ball.x,ball.z,ball.y))});
          break;
        }
      }
      return results;
    });
    assert.deepEqual(actual.map(s=>s.hand),["反手","正手","正手","反手挡接","反手挡接"]);
    assert.deepEqual(actual.map(s=>s.shot),["clear","clear","lift","lift","lift"]);
    assert.ok(actual[0].yaw>140 && actual.slice(1).every(s=>s.yaw<125),JSON.stringify(actual));
    assert.ok(actual.every(s=>s.miss<.035),JSON.stringify(actual));
    for(const hz of [30,60,100,120,144]) {
      const read=mirror=>p.evaluate(motion.sampleTransition,{hz,mirror,extra:true});
      const right=await read(false),left=await read(true);
      for(const [i,clip] of right.entries()){
        const f=clip.metrics[clip.lead],other=left[i].metrics[clip.lead];
        const context=hz+" "+clip.name+" "+JSON.stringify(f);
        assert.ok(f.miss<.025 && other.miss<.025,context);
        for(const k of ["feet","elbow","yaw","hip"])assert.ok(Math.abs(f[k]-other[k])<.001,context);
        if(i===5)assert.ok(f.elbow<110,context);
        else assert.ok(f.elbow>115 && f.elbow<179,context);
        if(i>=6 && i<=9){
          for(const pose of [f,other])assert.ok(pose.face<20 && pose.rod<0 && pose.rod>-.19,context);
        }
        if(i<3)assert.ok(clip.metrics[clip.lead+Math.round(.08*hz)].elbow>125,context);
        if(i===2)assert.ok(clip.metrics.slice(0,clip.lead).some(q=>q.rod<-.1),context);
        if(i>=10){
          const ready=clip.lead-Math.round(.15*hz);
          const ref=right[i-4].metrics[ready];
          assert.ok(Math.abs(clip.metrics[ready].face-ref.face)<.01 && f.face>35,context);
        }
        if(i===2)assert.ok(f.yaw>140,context);
        if(i===1 || i===4)assert.ok(f.yaw<126,context);
        if(i===3 || i===4)assert.ok(f.feet>1.34 && f.hip<.21,context);
        for(const [j,s] of clip.metrics.entries()){
          if(!j)continue;
          const last=clip.metrics[j-1];
          assert.ok(Math.abs(s.yaw-last.yaw)<4000/hz,context+" turn "+j);
          const d=Math.hypot(...s.tip.map((x,k)=>x-last.tip[k]));
          assert.ok(d<57/hz,context+" tip "+j+" "+d);
        }
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
});
