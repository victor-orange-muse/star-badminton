import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { launchBrowser } from "./support/browser.js";

const gameUrl = new URL("../index.html", import.meta.url).href;

// Headless Chrome can report fullscreenEnabled but deny every native request.
// The packaged-window test exercises the actual Electron implementation.
function emulateFullscreen() {
  let active = null;
  Object.defineProperties(document, {
    fullscreenEnabled: {get: () => true},
    fullscreenElement: {get: () => active},
  });
  function update(element) {
    active = element;
    document.dispatchEvent(new Event("fullscreenchange"));
  }
  Element.prototype.requestFullscreen = async function () { update(this); };
  document.exitFullscreen = async () => update(null);
}

test("电脑大厅全屏、三种球场主题和小窗口均可点选，触屏保留自动全屏", async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: {width:1280, height:728} });
  p.setDefaultTimeout(10000);
  await p.addInitScript(emulateFullscreen);
  await p.goto(gameUrl);
  await p.click("#lobbyScreen");
  await p.waitForSelector('#lobbyScreen[aria-pressed="true"]');
  await p.click("#startBtn");
  await p.waitForSelector('#battleScreen[aria-pressed="true"]');
  await p.click("#battleScreen");
  await p.waitForSelector('#battleScreen[aria-pressed="false"]');
  for (const [width, height] of [[1280,728], [1024,640], [960,540], [800,448]]) {
    await p.setViewportSize({width, height});
    for (const theme of ["A","B","C"]) {
      await p.evaluate(theme => document.querySelector('[data-theme="' + theme + '"]').click(), theme);
      for (const expanded of [false, true]) {
        if (theme !== "A" && expanded) continue;
        const blocked = await p.evaluate(async expanded => {
          const toggle = document.getElementById("toggleHot");
          if (toggle.getAttribute("aria-expanded") !== String(expanded)) toggle.click();
          await new Promise(requestAnimationFrame);
          const result = [];
          const buttons = document.querySelectorAll("#battleScreen, #openView, #battlePause, #courtHome, .A #toggleHot");
          for (const button of buttons) {
            const {x,y,width,height} = button.getBoundingClientRect();
            for (const f of [.15,.5,.85]) {
              const hit = document.elementFromPoint(x+width*f,y+height/2);
              if (!button.contains(hit)) result.push([button.id, hit?.id || hit?.tagName]);
            }
          }
          return result;
        }, expanded);
        assert.deepEqual(blocked, [], JSON.stringify({theme,width,expanded}));
      }
    }
  }
  await p.setViewportSize({width:760,height:480});
  await p.waitForSelector("#battleScreen", {state:"hidden"});
  await p.close();

  const mobile = await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  await mobile.addInitScript(emulateFullscreen);
  await mobile.goto(gameUrl);
  assert.equal(await mobile.isVisible("#lobbyScreen"),false);
  await mobile.tap("#startBtn");
  await mobile.waitForSelector('#battleScreen[aria-pressed="true"]', {timeout:6000});
  await mobile.tap("#courtHome");
  await mobile.tap("#confirmLeave");
  await mobile.waitForFunction(() => !document.fullscreenElement, null, {timeout:6000});
});

test("新的一局清空 AI 对上局球路的记忆", async t => {
  const server = await createServer({server:{host:"127.0.0.1", port:0, hmr:false}, logLevel:"error"});
  t.after(() => server.close());
  await server.listen();
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const p = await browser.newPage();
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForFunction(() => !!window.__gameTest);
  assert.equal(await p.evaluate(async () => {
    const {aiTactic} = await import("/src/game/state.js");
    __gameTest.start();
    Object.assign(aiTactic, {prevLane:-1,prevLand:5,prevFlight:1.5});
    __gameTest.start();
    return [aiTactic.prevLane, aiTactic.prevLand, aiTactic.prevFlight].every(value => value === undefined);
  }), true);
});
