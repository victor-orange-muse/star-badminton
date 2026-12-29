// Deterministic matched inputs for comparing two offline builds, no game edits.
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const { setupGroundAudit } = require("./ground392.cjs");

function sampleDepth() {
  const api = __gameTest;
  const groups = {};
  const key = (type, key) => window.dispatchEvent(new KeyboardEvent(type, {key}));
  const test = (id, fraction, hold, direction, seed) => {
    Math.random = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);
    api.scenario(id);
    api.setPaused(false);
    api.step(api.getState().shot.dur * fraction - hold);
    key("keydown","k");
    if (direction) key("keydown",direction);
    api.step(hold);
    key("keyup","k");
    if (direction) key("keyup",direction);
    for(let i=0;i<250 && motionAudit.gameState.shot?.hitter==="cpu";i++) api.step(.008);
    const s=api.getState().shot;
    const group=[id,fraction,hold,direction||"-",s?.hitter==="you"?s.variant||s.type:"miss"].join("/");
    const row=groups[group]??={n:0,bad:0,depth:[],height:[],speed:[]};
    row.n++;
    if(s?.hitter!=="you" || s.fault) {row.bad++;return}
    row.depth.push(s.actualDepth);
    row.height.push(s.netZ);
    row.speed.push(s.speedKmh);
  };
  for(const [id,t,dir] of [["flat-clear",.52,""],["flat-clear",.52,"ArrowUp"],
      ["flat-clear",.74,""],["net-shot",.58,""],["net-shot",.75,""],["net-shot",.75,"ArrowUp"]])
    for(const hold of [.03,.21])for(let seed=1;seed<=32;seed++) test(id,t,hold,dir,seed);
  return groups;
}
async function run(files){
  const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try{
    let reference;
    for (const file of files) {
      const p=await b.newPage({offline:true});
      await p.addInitScript(setupGroundAudit);
      await p.goto(pathToFileURL(file).href);
      await p.evaluate(()=>{document.querySelector("#startBtn").click();__gameTest.start()});
      const groups=await p.evaluate(sampleDepth);
      await p.close();
      if(reference) {require("node:assert/strict").deepEqual(groups,reference); console.log(file,"identical");continue}
      reference=groups;
      const stats=a=>{let b=[...a].sort((x,y)=>x-y);return [0,.5,1].map(q=>b[Math.floor((b.length-1)*q)]?.toFixed(3)).join("/")};
      console.log("feed/time/hold/aim/result  attempts/faults  min/median(max index rounded down)/max: depth m, net height m, speed km/h");
      for(const [k,r] of Object.entries(groups)) console.log(k,r.n+"/"+r.bad,stats(r.depth),stats(r.height),stats(r.speed));
    }
  }finally{await b.close()}
}
if(require.main===module)run(process.argv.length>2?process.argv.slice(2):["index.html"]);
