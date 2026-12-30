import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const suite = process.argv[2] || "web";
const web = readdirSync("tests").filter(name => name.endsWith(".test.js")).sort().map(name => "tests/" + name);
const android = "tests/lan/android.test.js";
const suites = { web, lan: ["tests/lan.test.js"], android: [android], all: [...web, android] };
if (!Object.hasOwn(suites, suite)) throw new Error("Unknown suite " + suite);

// An unconstrained run launches a browser per core and can exhaust WebGL resources.
const { error, status } = spawnSync(process.execPath, [
  "--test", "--test-concurrency=" + (process.env.TEST_CONCURRENCY || "3"), ...suites[suite],
], { stdio: "inherit" });
if (error) throw error;
process.exitCode = status ?? 1;
