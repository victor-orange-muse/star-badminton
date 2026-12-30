import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { preview } from "vite";
import { launchBrowser } from "../support/browser.js";

async function pageFor(t, touch = false) {
  const browser = await launchBrowser();
  const errors = [];
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: touch, hasTouch: touch, reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => { if (response.status() >= 400) errors.push(response.url()); });
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  return page;
}

async function checkPlayback(page) {
  await page.waitForFunction(() => {
    const video = document.querySelector("#reel");
    return !video.paused && video.currentTime > .12 && video.videoWidth === 1280;
  });
  await page.click('[data-time="8.9"]');
  await page.waitForFunction(() => {
    const video = document.querySelector("#reel");
    return video.currentTime >= 8.9 && document.querySelector('button[aria-current="true"]')?.dataset.time === "8.9";
  });
  await page.click('[data-time="3.9"]');
  await page.waitForFunction(() => {
    const video = document.querySelector("#reel");
    return video.currentTime >= 3.9 && video.currentTime < 6;
  });
}

test("官网在 Pages 项目子目录预览，资源留在本站，下载文件与离线游戏一致", { timeout: 35000 }, async t => {
  const base = "/star-badminton/";
  const server = await preview({
    configFile: false, appType: "mpa", base, build: { outDir: "dist/site" }, logLevel: "error",
    preview: { host: "127.0.0.1", port: 0, open: false },
  });
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.httpServer.address().port + base;
  const page = await pageFor(t);
  const requests = [];
  page.on("request", req => { if (/^https?:/.test(req.url())) requests.push(req.url()); });
  await page.goto(url);
  assert.equal(await page.title(), "星星羽毛球 · STAR BADMINTON");
  assert.ok(!requests.some(req => req.endsWith(".mp4")), "no video fetch on first paint");
  for (const [width, height] of [[1440,900], [1366,768], [1024,768], [768,1024], [390,844], [320,568], [844,390]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => {
      const start = document.querySelector("#start").getBoundingClientRect();
      const watch = document.querySelector("[data-watch]").getBoundingClientRect();
      return document.documentElement.scrollWidth === innerWidth && start.left > 0 &&
        watch.right <= innerWidth && watch.left >= start.right && start.bottom <= innerHeight &&
        document.fonts.check("900 60px StarSC", "星星羽毛球");
    }), "Hero controls at " + width + "x" + height);
  }
  await page.focus(".menu");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("href")), "#home");
  await page.keyboard.press("Escape");
  assert.equal(await page.getAttribute(".menu", "aria-expanded"), "false");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click("[data-watch]");
  await checkPlayback(page);
  await page.click('nav [href="#home"]');
  await page.waitForFunction(() => document.querySelector("video").paused);
  const download = page.waitForEvent("download");
  await page.click(".download");
  const file = await download;
  assert.equal(file.suggestedFilename(), "StarBadminton.html");
  assert.deepEqual(readFileSync(await file.path()), readFileSync("index.html"));
  await page.click("#start");
  await page.waitForSelector("#startBtn");
  assert.equal(page.url(), url + "play/index.html");
  assert.ok(requests.every(req => req.startsWith(url)));
});

test("触屏导航、玩法切换和操作指南都可离线使用", { timeout: 35000 }, async t => {
  const page = await pageFor(t, true);
  await page.context().setOffline(true);
  await page.goto(pathToFileURL("dist/site/index.html").href);
  await page.tap(".menu");
  await page.tap('#navigation [href="#modes"]');
  assert.equal(await page.getAttribute(".menu", "aria-expanded"), "false");
  for (const scene of ["training", "tour", "singles"]) {
    await page.tap("[data-scene=" + scene + "]");
    assert.ok(await page.isVisible("[data-view=" + scene + "]"));
    assert.equal(await page.locator("[data-view]:visible").count(), 1);
    await page.locator("[data-view=" + scene + "]").evaluate(img => img.decode());
  }
  assert.ok(await page.isVisible("#mobile"));
  await page.tap("[data-device=computer]");
  assert.ok(await page.isVisible("#computer"));
  await page.tap("[data-device=mobile]");
  assert.ok(await page.isVisible("#mobile"));
  await page.tap(".big-play");
  await checkPlayback(page);
  await page.tap(".back");
  await page.tap("#start");
  await page.waitForSelector("#startBtn");
  await page.setViewportSize({width:844,height:390});
  await page.tap("#startBtn");
  await page.waitForFunction(() => __gameTest.getState().state === "serveWait");
});

test("源页面和打包后的页面都指向同一份单机游戏", () => {
  assert.deepEqual(readFileSync("dist/site/play/index.html"), readFileSync("index.html"));
  const entry = readFileSync("website/index.html", "utf8");
  assert.equal(readFileSync("dist/site/index.html", "utf8"),
    entry.replaceAll('href="../index.html"', 'href="./play/index.html"'));
  assert.doesNotMatch(entry, /房间码|创建房间|跨网匹配/);
});
