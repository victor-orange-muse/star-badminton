import jsQR from "jsqr";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "./browser.js";

// Exercise the same browser and QR flow against both production transports.
export async function playMatch(t, { url, attach, closed, out }) {
  assert.equal((await fetch(new URL("/index.html",url))).status,404);
  assert.equal((await fetch(url+"/extra")).status,404);
  const browser = await launchBrowser();
  t.after(()=>browser.close());
  const errors = [];
  const host = await browser.newPage({viewport:{width:844,height:390},hasTouch:true});
  const guest = await browser.newPage({viewport:{width:844,height:390}});
  for (const p of [host,guest]) {
    p.setDefaultTimeout(10000);
    p.on("pageerror",err=>{ errors.push(err.message); if(errors.length<3) console.error(err); });
  }
  const packets = [];
  await attach(host, packets);
  // Do not overwrite the developer's system clipboard during regression tests.
  await host.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async text => { window.copiedRoom = text; } },
    });
  });
  await host.goto(pathToFileURL("index.html").href);
  await host.tap("#openLan");
  await host.tap("#lanCreate");
  await host.waitForSelector("#lanQr");
  assert.equal(await host.textContent("#lanUrl"),url);
  assert.ok(await host.isVisible("#lanQr"));
  const rect = await host.locator("#lanQr").boundingBox();
  assert.ok(Math.abs(rect.width - rect.height) < 1, "QR must remain square on screen");
  await host.screenshot({path:out+"/room.png"});
  await host.tap("#lanCopy");
  assert.equal(await host.evaluate(() => window.copiedRoom),url);
  const qr = await host.locator("#lanQr").evaluate(c=>({
    pixels:Array.from(c.getContext("2d").getImageData(0,0,c.width,c.width).data),w:c.width
  }));
  const decoded = jsQR(Uint8ClampedArray.from(qr.pixels),qr.w,qr.w);
  assert.equal(decoded.data,url);
  await guest.addInitScript(()=>{
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(...args) {
        super(...args);
        if (!window.matchSocket || window.matchSocket.readyState===3) window.matchSocket=this;
      }
    };
  });
  const response = await guest.goto(decoded.data);
  assert.equal(response.status(),200);
  for (const p of [host,guest]) {
    await p.waitForFunction(()=>document.getElementById("lanStatus").textContent.includes("ms"));
    assert.equal(await p.isVisible("#lanQr"),false);
    assert.equal(await p.isVisible("#lanCopy"),false);
  }
  assert.equal(await guest.isVisible("#lanCreate"),false);
  assert.equal(await guest.isVisible("#lanReady"),true);
  assert.equal(await guest.evaluate(()=>new Promise(resolve=>{
    const ws=new WebSocket("ws://"+location.host+location.pathname+"/ws/"+"1".repeat(32));
    ws.onopen=()=>resolve(true);
    ws.onerror=()=>resolve(false);
  })),false);
  await guest.evaluate(()=>{
    // Invalid client state must neither start a match nor advance the sequence.
    matchSocket.send(JSON.stringify({type:"state",scoreYou:7,n:1e6,at:0}));
    matchSocket.send(JSON.stringify({type:"ready",n:1e6,at:0,scoreCpu:7}));
  });
  await host.tap("#lanReady");
  await host.waitForTimeout(300);
  assert.equal(await host.isVisible("#lanCourt"),false);
  assert.equal(await host.isEnabled("#lanReady"),false);
  assert.match(await host.textContent("#lanPeers"),/好友 · 未准备/);
  await guest.click("#lanReady");
  await guest.waitForFunction(()=>document.getElementById("lanStatus").textContent.includes("即将"));
  await Promise.all([host,guest].map(p=>p.waitForSelector("#lanCourt")));
  async function waitFor(check, limit=6000) {
    const end = Date.now()+limit;
    while (Date.now()<end) {
      if (errors.length) assert.fail(errors[0]);
      if (packets.length && check(packets.at(-1))) return packets.at(-1);
      await new Promise(r=>setTimeout(r,20));
    }
    const m = packets.at(-1);
    assert.fail("Timeout "+check+" "+JSON.stringify(m && [m.state,m.server,m.you,m.other,m.turn,m.near.x,m.near.y,m.far.x,m.far.y]));
  }
  for (const p of [host,guest]) await p.evaluate(()=>{
    window.framesStart=performance.now();
    window.measuredFrames=0;
    requestAnimationFrame(function sample(){
      measuredFrames++;
      if (!document.getElementById("lanCourt").hidden) requestAnimationFrame(sample);
    });
  });
  const first = await waitFor(m=>m.state==="serveWait");
  const read = p=>p.evaluate(()=> {
    const {scoreYou,scoreCpu,player,cpu,server}=__gameTest.getState();
    return {scoreYou,scoreCpu,player,cpu,server};
  });
  async function checkScore(m) {
    const [a,b] = await Promise.all([read(host),read(guest)]);
    assert.deepEqual([a.scoreYou,a.scoreCpu,b.scoreYou,b.scoreCpu],[m.other,m.you,m.you,m.other]);
    assert.notEqual(a.server,b.server);
    return [a,b];
  }
  const [a,b] = await checkScore(first);
  for (const k of ["x","y"]) {
    assert.equal(a.player[k],-b.cpu[k]);
    assert.equal(a.cpu[k],-b.player[k]);
  }
  await guest.keyboard.down("a");
  await waitFor(m=>m.near.x<first.near.x-.25);
  await guest.keyboard.up("a");
  await guest.keyboard.down("d");
  await waitFor(m=>m.near.x>first.near.x-.15);
  await guest.keyboard.up("d");
  await guest.screenshot({path:out+"/guest.png"});
  await host.screenshot({path:out+"/host.png"});
  await host.tap('[data-lan="k"]');
  // The bridge sees the host packet before the receiver has applied its turn.
  // A key sent with the previous turn is correctly rejected by the host.
  async function waitForServe(receiver,type) {
    await receiver.waitForFunction(type=>{
      const {state,shot}=__gameTest.getState();
      return state==="rally" && shot?.type===type && shot.hitter==="cpu";
    },type);
  }
  await waitFor(m=>m.state==="rally");
  await waitForServe(guest,"serveShort");
  await guest.keyboard.press("j");
  await waitFor(m=>m.rally>=1);
  const second = await waitFor(m=>m.state==="serveWait",9000);
  assert.equal(second.you+second.other,1);
  await guest.reload();
  await guest.waitForSelector("#lanCourt");
  await guest.waitForFunction(()=>document.getElementById("lanNet").textContent.includes("ms"));
  await checkScore(second);
  // The previous AI side must keep waiting even after its old auto-serve deadline.
  await host.waitForTimeout(1250);
  assert.equal(packets.at(-1).turn,second.turn);
  let count=1;
  let current=second;
  const times=[];
  let recovered=false;
  while (current.state!=="over") {
    const server = current.server==="you" ? guest : host;
    const receiver = server===guest ? host : guest;
    await guest.waitForFunction(()=>__gameTest.getState().state==="serveWait");
    await receiver.keyboard.press("k");
    await server.keyboard.press(count===2 ? "j" : "k");
    await waitFor(m=>m.state==="rally");
    await waitForServe(receiver,count===2 ? "serveFlick" : "serveShort");
    if (count===2) {
      const live = packets.at(-1);
      await guest.evaluate(()=>matchSocket.close());
      await host.waitForFunction(()=>document.getElementById("lanRoom").open);
      const paused = packets.at(-1);
      await host.waitForTimeout(200);
      assert.equal(packets.at(-1).seq,paused.seq);
      await waitFor(m=>m.seq>paused.seq && m.turn===live.turn && m.state==="rally");
      const fresh=packets.find(m=>m.seq>paused.seq && m.flight);
      assert.equal(fresh.flight.type,"serveFlick");
      await guest.waitForFunction(()=>__gameTest.getState().shot?.type==="serveFlick" && !document.getElementById("lanRoom").open);
      recovered = true;
    }
    if (count===1 || (count>2 && current.you===0)) {
      // Move the host with the on-screen stick, then return a guest serve.
      if (server===guest) {
        const rect = await host.locator("#lanStick").boundingBox();
        await host.mouse.move(rect.x+rect.width*.27,rect.y+rect.height/2);
        await host.mouse.down();
        await waitFor(m=>m.far.x>current.far.x+.05);
        await host.mouse.up();
      }
      await receiver.keyboard.press("j");
      await waitFor(m=>m.rally===1);
    }
    current = await waitFor(m=>m.state==="serveWait" || m.state==="over",9000);
    assert.equal(current.you+current.other,++count);
    await guest.waitForFunction(total=>{
      const s=__gameTest.getState();
      return s.scoreYou+s.scoreCpu===total;
    },count);
    await checkScore(current);
    times.push(await guest.textContent("#lanNet"));
    assert.ok(count<=13);
  }
  assert.equal(recovered,true);
  assert.equal(Math.max(current.you,current.other),7);
  assert.ok(packets.some(m=>m.flight?.type==="serveShort" && m.flight.hitter==="you"));
  await guest.screenshot({path:out+"/final.png"});
  let activeMs=0, activeIntervals=0;
  for (let i=1;i<packets.length;i++) {
    const dt=packets[i].at-packets[i-1].at;
    if(dt>500) continue;
    activeMs+=dt;
    activeIntervals++;
  }
  const hz=activeIntervals*1000/activeMs;
  assert.ok(packets.every((m,i)=>!i || m.seq===packets[i-1].seq+1));
  assert.ok(packets.every(m=>m.near.y>0 && m.far.y<0));
  assert.ok(packets.some(m=>m.flight?.hitter==="you" && !m.flight.type.startsWith("serve")));
  assert.ok(packets.some(m=>m.flight?.hitter==="cpu" && !m.flight.type.startsWith("serve")));
  console.log("LAN host FPS",await host.evaluate(()=>measuredFrames*1000/(performance.now()-framesStart)));
  console.log("LAN host score",current.other,current.you,"state Hz",hz.toFixed(1),"guest samples",times);
  await host.keyboard.press("k");
  await guest.keyboard.press("j");
  await guest.waitForTimeout(450);
  await checkScore(current);
  assert.deepEqual(errors,[]);
  await host.evaluate(()=>window.leaveStarRoom());
  await closed;
  await host.tap("#startBtn");
  await host.waitForFunction(()=>__gameTest.getState().state==="serveWait");
  await assert.rejects(()=>fetch(url));
}
