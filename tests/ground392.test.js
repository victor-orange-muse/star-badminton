import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import audit from "../tools/ground392.cjs";

test("实战松键、折返与上网切换时渲染鞋底和骨盆保持连续", {timeout:90000}, async () => {
  const executablePath = process.env.EDGE_PATH || [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].find(existsSync);
  const browser = await chromium.launch({executablePath, args:["--enable-unsafe-swiftshader","--mute-audio"]});
  try {
    for (const [hz,scenario] of [[60,"deep-clear"],[60,"short-high"],[30,"deep-clear"]]) {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", e=>errors.push(e.message));
      await page.addInitScript(audit.setupGroundAudit);
      await page.goto(new URL("../index.html",import.meta.url).href);
      await page.click("#startBtn");
      const result = await page.evaluate(audit.runGroundAudit,{hz,scenario});
      assert.deepEqual(errors,[]);
      assert.equal(Object.keys(result).length,8);
      for (const [name,s] of Object.entries(result)) {
        const report = [hz,scenario,name,JSON.stringify(s)].join(" ");
        assert.ok(s.frames >= hz, report);
        // These are changes between rendered samples, including swing travel.
        // Grounded toe drift is checked separately in motion384.test.js.
        assert.ok(s.sole < .26*60/hz && s.knee < .26*60/hz, report);
        assert.ok(s.hip < .08, report);
        if(scenario==="deep-clear") assert.ok(s.airFrames <= Math.ceil(.19*hz), report);
        assert.ok(s.width < 1.38 && s.clearance > .11, report);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
