import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Keep Electron packaging dependencies out of a normal npm ci and out of the APK.
const tools = fileURLToPath(new URL("../platforms/desktop/", import.meta.url));
if (!existsSync(new URL("../platforms/desktop/node_modules/@electron/packager/package.json", import.meta.url))) {
  if (!process.env.npm_execpath) throw new Error("请使用 npm run build:desktop 初始化桌面工具");
  execFileSync(process.execPath, [process.env.npm_execpath, "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
    { cwd: tools, stdio: "inherit" });
}
await import("../platforms/desktop/build.mjs");
