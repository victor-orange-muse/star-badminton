const fs=require('fs'),{chromium}=require('playwright');
(async()=>{let b=await chromium.launch({executablePath:process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--enable-unsafe-swiftshader']});try{let p=await b.newPage();p.on("pageerror",e=>console.log(e.message.slice(0,180)));p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160))});for(let ver of (process.argv.length>2?process.argv.slice(2):["index.html"])){
const file=fs.existsSync(ver)?ver:'Star'+ver+'.html';
const html=fs.readFileSync(file,'utf8');
if(html.includes('__installMotionAudit')){

  const probe=`<script>window.__installMotionAudit=({gameState, view3, player, animateStar3, draw})=>{
    window.track374=()=>{const model=view3.starYou;animateStar3(model,player,true,.01);model.root.updateMatrixWorld(true);return [player.x,player.y,...model.limbs.flatMap(l=>{let a=l.shoe.getWorldPosition(new THREE.Vector3());return [a.x,a.z]})]};
    window.d373=()=>({lock:player.jumpLock,ext:player.step372,px:player.x,shot:gameState.shot?.toX});
    window.resume=()=>gameState.paused=false;window.freeze=()=>{gameState.paused=true;draw()};
  }</script>`;
  await p.setContent(html.replace('<head>',()=>'<head>'+probe));
}else{
await p.setContent(html.replace('window.__gameTest = {', 'window.track374=()=>{animateStar3(starYou,player,true,.01);starYou.root.updateMatrixWorld(true);return [player.x,player.y,...starYou.limbs.flatMap(l=>{let a=l.shoe.getWorldPosition(new THREE.Vector3());return [a.x,a.z]})]};window.d373=()=>({lock:player.jumpLock,ext:player.step372,px:player.x,shot:shot?.toX});window.resume=()=>paused=false;window.freeze=()=>{paused=true;draw()};window.__gameTest = {'));
}
await p.waitForTimeout(200);
console.log(ver,await p.evaluate(()=>{
 let g=__gameTest;g.start();
 const key=window.key=(k,d=true)=>{
   if(window.__installMotionAudit && k==='x') k='k';
   document.body.dispatchEvent(new KeyboardEvent(d?'keydown':'keyup',{key:k,code:k==='Shift'?'ShiftLeft':'Key'+k.toUpperCase(),bubbles:true}));
 };
 const jump=(x,y)=>{g.scenario('deep-clear');if(x)key(x);key('Shift');g.step(.096);key('Shift',false);if(x!==y){if(x)key(x,false);if(y)key(y)}key('Shift');key('Shift',false);const lock=d373().lock;if(y)key(y,false);return lock&&[lock.kind,lock.amp,+(lock.airSp*lock.dur).toFixed(2)]};
 let j=[jump('d','d'),jump('d','a'),jump('d',null),jump(null,'d')];
 let srv=[];for(let side of ['you','cpu']){let n=0;for(let i=0;i<32;i++){g.forceServe(i%2,i%2,side);g.serve('short');if(side==='cpu'){g.step(.32);key('x');g.step(.055);key('x',false)}for(let k=0;k<160&&g.getState().shot?.hitter===side;k++)g.step(.01);
 if(g.getState().shot?.hitter&&g.getState().shot.hitter!==side)n++}srv.push(n)}
 return {j,srv}
}));
console.log(await p.evaluate(()=>{
let g=__gameTest,report={};
for(let [id,delay] of [['wing373',.21],['dive373',.16]])for(let action of ['hold','release','reverse']){
 g.scenario(id);g.step(.9);key('x');g.step(.044);key('x',false);g.step(.156+delay);key('d');
 for(let i=0;i<150&&g.getState().shot?.hitter==='cpu';i++)g.step(.005);
 if(action!=='hold')key('d',false);if(action==='reverse')key('a');
 let root=track374(),dur=id==='wing373'?.1:.3,drift=0;
 for(let i=0;i<Math.round(dur*100);i++){g.step(.01);let p=track374();for(let k of [2,4])drift=Math.max(drift,Math.hypot(p[k]-root[k],p[k+1]-root[k+1]))}
 let x=track374()[0];g.step(.3);report[id+action]=[d373().ext?.name,+(x-root[0]).toFixed(3),+drift.toFixed(3),+(track374()[0]-root[0]).toFixed(3)];
 key('d',false);key('a',false)
}return report
}));await p.goto('about:blank')}}finally{await b.close()}})().catch(e=>{console.error(e.stack.slice(0,500));process.exitCode=1})
