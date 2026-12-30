import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { rotate, flightView, decodeFlight } from "../src/lan/view.js";
import { measureTrajectory, trajectoryPoint } from "../src/game/physics/trajectory.js";
import { parseControl } from "../src/lan/protocol.ts";
import { addresses, openRoom } from "../platforms/desktop/room.cjs";
import { launchBrowser } from "./support/browser.js";
import { playMatch } from "./support/lanMatch.js";

test("LAN · reject duplicate, stale, unbounded and forged state messages", () => {
  const m = {type:"input",at:10,n:4,x:-1,y:1,key:"j",turn:1};
  assert.deepEqual(parseControl(JSON.stringify(m),3),m);
  for (const change of [{scoreYou:7},{n:3},{x:2},{y:null},{type:"state"},{key:"serve"},{turn:1.5}])
    assert.equal(parseControl(JSON.stringify({...m,...change}),3),undefined);
  assert.equal(parseControl("{",0),undefined);
});

test("LAN · mirrored trajectory, velocity and landing align with host",()=>{
  const s=measureTrajectory({type:"clear",fromX:-.6,fromY:-5.4,fromZ:2.5,toX:.85,toY:6.38,
    apexTarget:6,durTarget:1.85,quality:"good",hitter:"cpu"});
  const view=decodeFlight(flightView(s));
  assert.equal(view.hitter,"you");
  for(const t of [0,.13,.25,.68,1]){
    const a=rotate(trajectoryPoint(s,t)), b=trajectoryPoint(view,t);
    for(const k of ["x","y","z","vx","vy","vz"]) assert.ok(Math.abs(a[k]-b[k])<.05,k);
  }
});

test("LAN · desktop offers only private IPv4 addresses and releases the page on stop", async t => {
  assert.deepEqual(addresses({
    wifi: [{address:"10.0.0.7"}, {address:"192.168.1.3"}, {address:"10.0.0.7"}],
    local: [{address:"127.0.0.1", internal:true}, {address:"::1"}, {address:"172.16.0.9", internal:true}],
    other: [{address:"172.31.1.9"}, {address:"172.32.1.9"}, {address:"0.0.0.0"}],
  }), ["10.0.0.7", "192.168.1.3", "172.31.1.9"]);
  const page = readFileSync("index.html");
  const room = await openRoom("127.0.0.1", page, () => {});
  t.after(room.stop);
  assert.deepEqual(Buffer.from(await (await fetch(room.url)).arrayBuffer()), page);
  room.stop();
  room.stop();
  await assert.rejects(fetch(room.url));
});

test("LAN · web-only users never see create, closing a pending desktop room cancels it", async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const p = await browser.newPage();
  await p.goto(pathToFileURL("index.html").href);
  for(let i=0;i<2;i++){
    await p.click("#openLan");
    assert.match(await p.textContent("#lanStatus"), /客户端/);
    assert.equal(await p.isVisible("#lanCreate"),false);
    await p.click("#lanClose");
  }
  await p.addInitScript(() => {
    window.stopped = 0;
    window.StarDesktop = {
      addresses: async () => ["192.168.1.5", "192.168.1.6"],
      create: index => new Promise(resolve => { window.finish = resolve; window.chosen = index; }),
      stop: () => window.stopped++,
    };
  });
  await p.reload();
  await p.click("#openLan");
  await p.selectOption("#lanIp", "1");
  await p.click("#lanCreate");
  assert.equal(await p.isDisabled("#lanCreate"), true);
  await p.click("#lanClose");
  await p.evaluate(() => finish("http://192.168.1.6/r/0123456789abcdef"));
  assert.deepEqual(await p.evaluate(() => [stopped, chosen]), [1, 1]);
  assert.equal(await p.isVisible("#lanRoom"),false);
  await p.click("#openLan");
  await p.waitForSelector("#lanCreate");
  assert.equal(await p.isVisible("#lanQr"),false);
  assert.equal(await p.textContent("#lanUrl"),"");
});

test("LAN · desktop HTTP/WS, QR and both browsers", {timeout:120000}, async t => {
  const out = "test-results/desktop-lan";
  mkdirSync(out,{recursive:true});
  const {promise:closed, resolve:finish} = Promise.withResolvers();
  let receive;
  const room = await openRoom("127.0.0.1", readFileSync("index.html"), message => receive(message));
  t.after(room.stop);
  await playMatch(t, {
    url: room.url, out, closed,
    async attach(host, packets) {
      receive = line => host.evaluate(line => window.receive(line), line).catch(() => {});
      await host.exposeFunction("toNative", line => {
        if (line === null) { room.stop(); finish(); return; }
        const packet = JSON.parse(line);
        if (packet.type === "state") packets.push(packet);
        room.send(line);
      });
      await host.addInitScript(url => {
        window.StarDesktop = {
          addresses: async () => ["127.0.0.1"],
          create: async (_, receive) => { window.receive = receive; return url; },
          send: packet => toNative(packet),
          stop: () => toNative(null),
        };
      }, room.url);
    },
  });
});
