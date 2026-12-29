import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import audit from "../tools/backhand-rally.cjs";

test("真实按键后撤反手、跨步、卸力到下一拍，变帧、掉帧、重复绘制和暂停", {timeout:240000}, async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,
    channel:process.env.EDGE_PATH?undefined:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try{
    let baseline;
    for(const options of [{hz:120},{hz:30},{hz:60},{hz:144},{skip:true},
        {repeat:true,pause:true},{drill:true},{watch:true}]){
      const page=await audit.start(browser,"index.html");
      const result=await page.evaluate(audit.rally,{feed:audit.cases[2],...options});
      await page.close();
      if(options.watch){
        assert.ok(result.frames.some(f=>f.phase==="cross"));
        assert.ok(!result.frames.some(f=>f.phase==="contact"));
        assert.equal(result.hits.length,0);
        continue;
      }
      const m=audit.metrics(result);
      assert.equal(result.hits[0].stroke,"反手");
      assert.deepEqual(result.hits.slice(0,3).map(h=>h.type),["drop","net","push"]);
      assert.deepEqual(m.phases.filter(Boolean),["open","cross","reach","contact","brake","return"]);
      assert.equal(m.miss,0);
      assert.ok(m.minFloor>-.003);
      assert.ok(m.clearance.head.m>.15 && m.clearance.thorax.m>.16);
      assert.ok(m.clearance.knee.m>.14 && m.clearance.ankle.m>.17);
      assert.ok(m.speeds.sweetSpot<45 && m.speeds["palm.bat"]<16);
      assert.ok(m.speeds["ankle.bat"]<12 && m.speeds["ankle.free"]<12);
      assert.ok(m.slip<5);
      if(options.drill)continue;
      baseline??=result;
      assert.deepEqual(result.log,baseline.log);
      if(options.repeat){
        for(const [n,frame] of result.frames.entries()){
          if(frame.phase)assert.deepEqual(frame.body.joints,baseline.frames[n].body.joints);
        }
      }
    }
  }finally{await browser.close()}
});
