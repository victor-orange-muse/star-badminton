import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import audit from "../tools/elastic394.cjs";

test("横向先跨再垫，斜后退交叉，左右持拍及不同帧率一致", {timeout:90000},async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,
    channel:process.env.EDGE_PATH?undefined:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try{
    const p=await browser.newPage();
    const errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.addInitScript(audit.setupGroundAudit);
    await p.goto(new URL("../index.html",import.meta.url).href);
    await p.click("#startBtn");
    for(const hz of [30,60,120,144])for(const mirror of [false,true]){
      const side=mirror?"a":"d";
      const run=async(dir,opts={})=>(await p.evaluate(audit.measure,{hz,dir,mirror,...opts})).filter(f=>f.i>=0);
      const rows=await run(side);
      const air=rows.findIndex(f=>f.feet.every(v=>!v.on));
      const lead=rows.findIndex((f,j)=>j>air&&f.feet[0].on);
      const gather=rows.findIndex((f,j)=>j>lead&&f.feet[1].on);
      const info=JSON.stringify({hz,mirror,air,lead,gather});
      assert.ok(air>0 && lead>air && gather>lead,info);
      assert.ok(rows[air].span>rows[0].span+.18,info);
      assert.ok((rows[lead].feet[0].x-rows[lead].game[0])*(mirror?-1:1)>.35,info);
      assert.ok(Math.abs(rows[lead].feet[1].x-rows[air].feet[1].x)>.28,info);
      assert.ok(!rows.some(f=>f.kind==="cross"),info);
      const rear=await run("s"+side);
      assert.ok(rear.some(f=>f.kind==="cross" && f.feet[1].z-f.feet[0].z>.25 &&
        f.span*Math.cos(f.yaw)+(f.feet[1].z-f.feet[0].z)*Math.sin(f.yaw)<-.05),info);
      const tap=await run("s"+side,{hold:.05});
      assert.ok(!tap.some(f=>f.kind==="cross"),info);
      const cut=await run("s"+side,{reverse:true});
      for(const seq of [rows,rear,cut,tap]){
        let flight=0;
        const anchors=[null,null];
        for(const [j,f] of seq.entries()){
          flight=f.feet.some(v=>v.on)?0:flight+1;
          assert.ok(flight<=Math.ceil(hz*.18),info);
          assert.ok(Math.hypot(f.span,f.feet[0].z-f.feet[1].z)>.14,info);
          if(j)assert.ok(Math.abs(f.hip-seq[j-1].hip)<.055*60/hz,info);
          f.feet.forEach((foot,i)=>{
            if(!foot.on){anchors[i]=null;return}
            anchors[i]??=foot;
            assert.ok(Math.hypot(foot.tx-anchors[i].tx,foot.tz-anchors[i].tz)<.01,info);
          });
        }
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
});
