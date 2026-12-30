import test from "node:test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { mkdirSync } from "node:fs";
import { playMatch } from "../support/lanMatch.js";

test("LAN · Android Java HTTP/WS, QR and both browsers", {timeout:120000}, async t => {
  const out = "test-results/lan";
  mkdirSync(out, {recursive:true});
  execFileSync("javac", ["-encoding", "UTF-8", "-d", out, "android/src/LanServer.java", "tests/lan/ServerHarness.java"]);
  const java = spawn("java", ["-cp", out, "io.github.victororangemuse.starbadminton.ServerHarness"]);
  java.stderr.pipe(process.stderr);
  t.after(() => java.kill());
  const lines = createInterface({input:java.stdout});
  const closed = once(java, "exit");
  const [url] = await Promise.race([once(lines, "line"), closed.then(() => { throw Error("Java room stopped before startup"); })]);
  await playMatch(t, {
    url, out, closed,
    async attach(host, packets) {
      await host.exposeFunction("toNative", line => {
        if (line === null) { java.stdin.end(); return; }
        const msg = JSON.parse(line);
        if (msg.type === "state") packets.push(msg);
        java.stdin.write(line + "\n");
      });
      await host.addInitScript(url => {
        window.queue = [];
        window.StarRoom = {
          addresses: () => "127.0.0.1", create: () => url, poll: () => queue.shift(),
          send: line => toNative(line), stop: () => toNative(null),
        };
      }, url);
      lines.on("line", line => host.evaluate(line => {queue.push(line); starRoomPending();}, line).catch(() => {}));
    },
  });
});
