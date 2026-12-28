// Deterministic reach-window probe. No swing or auto jump is requested.
const {setupGroundAudit}=require("./ground392.cjs");
function probe({boost=false,delay=.46,hz=120}={}) {
  const {player:p,gameState:g,ball,view3:v}=motionAudit;
  const api=window.__gameTest, render=v.renderer3.render;
  v.renderer3.render=()=>{};
  let t=100;
  api.start();advanceGround(t);api.scenario("flat-clear");
  const feed=g.shot;
  api.setPlayer(feed.pred.x,2.6);
  const send=(key,down)=>window.dispatchEvent(new KeyboardEvent(down?"keydown":"keyup",
      {key,code:key==="s"?"KeyS":"ShiftLeft"}));
  const trace={boost,delay,peak:0,first:null,atHigh:null};
  try {
    for(let i=0;i<2*hz;i++) {
      if(i===Math.round(delay*hz)){send("s",true);if(boost)send("Shift",true)}
      advanceGround(t+=1000/hz);
      if(g.shot!==feed || g.state!=="rally")break;
      trace.peak=Math.max(trace.peak,+p.vy.toFixed(2));
      if(ball.y<1 || ball.z>2.72)continue;
      const gap=+(p.y-ball.y).toFixed(2);
      trace.atHigh??=gap;
      if(Math.abs(gap)<.48 && ball.z>0){trace.first=+ball.z.toFixed(2);break}
    }
    return trace;
  } finally {send("s",false);send("Shift",false);v.renderer3.render=render}
}
module.exports={setupGroundAudit,probe};
if(require.main===module)(async()=>{
  const browser=await require("playwright").chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    for(const file of process.argv.slice(2)){
      const page=await browser.newPage();
      await page.addInitScript(setupGroundAudit);
      await page.goto(require("url").pathToFileURL(require("path").resolve(file)).href);
      await page.click("#startBtn");
      const result=[];
      for(const delay of [.3,.4,.5,.6])for(const boost of [false,true])
        result.push(await page.evaluate(probe,{boost,delay}));
      console.log(file);console.table(result);await page.close();
    }
  }finally{await browser.close()}
})();
