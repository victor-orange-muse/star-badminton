import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { launchBrowser } from "../support/browser.js";

test("打包后的独立窗口 · 离线开局、键盘发球、建房、浏览器加入、关房", { timeout: 90000 }, async t => {
  const profile = mkdtempSync(join(tmpdir(), "star-window-"));
  const windows = process.platform === "win32";
  const arch = windows ? "x64" : process.arch;
  const executablePath = resolve("dist/desktop", "StarBadminton-" + process.platform + "-" + arch,
    windows ? "StarBadminton.exe" : "StarBadminton.app/Contents/MacOS/StarBadminton");
  const app = await electron.launch({
    executablePath, timeout: 25000,
    args: ["--loopback-only", "--user-data-dir=" + profile, "--mute-audio", "--enable-unsafe-swiftshader"]
  });
  t.after(async () => {
    await app.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  });
  const host = await app.firstWindow();
  host.setDefaultTimeout(12000);
  const errors = [];
  host.on("pageerror", error => errors.push(error.message));
  await host.waitForFunction(() => window.__gameTest?.frameTiming().frames > 1);
  assert.equal(host.url(), "star://game/index.html");
  assert.deepEqual(await host.evaluate(() => [typeof require, typeof process, typeof StarDesktop]),
    ["undefined", "undefined", "object"]);
  mkdirSync("test-results/app", { recursive: true });
  await host.screenshot({ path:"test-results/app/lobby.png" });
  // On macOS the DOM changes before the native Space transition finishes.
  // Wait for the window event so a second click is delivered to the resized UI.
  const window = await app.browserWindow(host);
  for (const enter of [true, false]) {
    const event = enter ? "enter-full-screen" : "leave-full-screen";
    if (!windows) await window.evaluate((win, event) => {
      win.fullscreenTransition = new Promise(resolve => win.once(event, () => resolve(true)));
    }, event);
    await host.click("#lobbyScreen");
    await host.waitForFunction(enter => !!document.fullscreenElement === enter, enter);
    if (!windows) assert.equal(await window.evaluate(win => Promise.race([
      win.fullscreenTransition, new Promise(resolve => setTimeout(() => resolve(false), 5000)),
    ])), true, event);
  }
  await host.click("#startBtn");
  await host.waitForFunction(() => __gameTest.getState().state === "serveWait");
  await host.keyboard.press("j");
  await host.waitForFunction(() => __gameTest.getState().state === "rally");
  await host.screenshot({ path:"test-results/app/rally.png" });
  await host.click("#courtHome");
  await host.click("#confirmLeave");
  await host.click("#openLan");
  await host.click("#lanCreate");
  await host.waitForSelector("#lanQr");
  const url = await host.textContent("#lanUrl");
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/r\/[A-Za-z0-9_-]{16}$/);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const guest = await browser.newPage({viewport:{width:844,height:390}, hasTouch:true});
  guest.on("pageerror", error => errors.push(error.message));
  guest.setDefaultTimeout(12000);
  await guest.goto(url);
  for (const page of [host, guest]) {
    await page.waitForFunction(() => document.getElementById("lanStatus").textContent.includes("ms"));
  }
  assert.equal(await guest.isVisible("#lanCreate"), false);
  await host.click("#lanReady");
  await guest.tap("#lanReady");
  try {
    await Promise.all([host, guest].map(p => p.waitForSelector("#lanCourt")));
  } catch (error) {
    for (const page of [host, guest]) {
      console.error(await page.evaluate(() => ({
        visibility: document.visibilityState, role: location.protocol, peers: document.getElementById("lanPeers").textContent,
        status: document.getElementById("lanStatus").textContent, state: __gameTest.getState().state,
      })));
    }
    console.error(errors);
    throw error;
  }
  await host.keyboard.press("k");
  await guest.waitForFunction(() => __gameTest.getState().state === "rally");
  await guest.waitForFunction(() => __gameTest.getState().scoreCpu === 1);
  assert.equal(await host.textContent("#lanScore"), "1 : 0");
  await host.click("#lanExit");
  await host.waitForSelector("#openLan");
  await assert.rejects(fetch(url));
  assert.deepEqual(errors, []);
});
