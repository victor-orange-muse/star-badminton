import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, cpSync, createReadStream, existsSync, mkdtempSync, openSync, closeSync,
  readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { packager } from "@electron/packager";
import { extractFile } from "@electron/asar";
import { Zip, ZipDeflate } from "fflate";

const { values } = parseArgs({ options: {
  platform: { type: "string", default: process.platform },
  arch: { type: "string" },
  run: { type: "boolean", default: false },
}});
const { platform, run } = values;
const arch = values.arch ?? (platform === "win32" ? "x64" : process.arch);
if (!["darwin", "win32"].includes(platform) || !["arm64", "x64"].includes(arch))
  throw new Error("桌面版支持 darwin 或 win32，架构为 arm64 或 x64");
if (platform === "darwin" && process.platform !== "darwin") throw new Error("请在 macOS 上构建 Mac 版");
if (run && platform !== process.platform) throw new Error("只能启动当前系统对应的版本");

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const dist = join(root, "dist");
const name = "StarBadminton";
const { version } = JSON.parse(readFileSync(join(root, "package.json")));
const { config } = JSON.parse(readFileSync(join(here, "package.json")));
const require = createRequire(import.meta.url);

// Write the portable Windows bundle a chunk at a time, including all runtime files.
async function archive(dir, dest) {
  const fd = openSync(dest, "w");
  try {
    const zip = new Zip((err, data) => {
      if (err) throw err;
      writeSync(fd, data);
    });
    async function add(folder, prefix) {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) await add(path, prefix + entry.name + "/");
        else {
          const file = new ZipDeflate(prefix + entry.name, { level: 5 });
          zip.add(file);
          for await (const chunk of createReadStream(path)) file.push(chunk);
          file.push(new Uint8Array(), true);
        }
      }
    }
    await add(dir, name + "/");
    zip.end();
  } finally { closeSync(fd); }
}

// Stage only the offline game, the sandboxed shell and the WebSocket runtime.
// The repository, test tools, saved credentials and old APKs are never packaged.
const stage = mkdtempSync(join(tmpdir(), "star-desktop-"));
let dir;
try {
  copyFileSync(join(dist, "index.html"), join(stage, "index.html"));
  for (const file of ["main.cjs", "preload.cjs", "room.cjs"]) copyFileSync(join(here, file), join(stage, file));
  const ws = dirname(require.resolve("ws/package.json"));
  cpSync(ws, join(stage, "node_modules/ws"), { recursive: true });
  writeFileSync(join(stage, "package.json"), JSON.stringify({ name: "star-badminton", author: "Star Badminton", productName: name,
    version, main: "main.cjs", dependencies: { ws: require("ws/package.json").version } }));
  [dir] = await packager({
    dir: stage, out: join(dist, "desktop"), name, platform, arch,
    appBundleId: "io.github.victororangemuse.starbadminton", appVersion: version,
    electronVersion: config.electron, electronZipDir: process.env.ELECTRON_ZIP_DIR,
    overwrite: true, asar: true, prune: false,
    icon: join(here, platform === "darwin" ? "icon.icns" : "icon.ico"),
    extendInfo: { NSLocalNetworkUsageDescription: "在同一 Wi-Fi 或热点下创建羽毛球对战房间，供好友扫码加入。" },
  });
} finally { rmSync(stage, { recursive: true, force: true }); }

const mac = platform === "darwin";
const app = join(dir, name + ".app");
const exe = mac ? join(app, "Contents/MacOS", name) : join(dir, name + ".exe");
if (!existsSync(exe)) throw new Error("未生成桌面可执行文件");
const asar = mac ? join(app, "Contents/Resources/app.asar") : join(dir, "resources/app.asar");
if (!extractFile(asar, "index.html").equals(readFileSync(join(dist, "index.html"))))
  throw new Error("桌面包内的网页版本不一致");
if (mac) {
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
}
if (run) {
  const child = spawn(exe, [], {stdio:"inherit"});
  child.on("exit", code => { process.exitCode = code ?? 1; });
} else {
  const target = join(dist, name + (mac ? "-macOS-" + arch + ".dmg" : "-Windows-" + arch + ".zip"));
  if (mac) {
    const shortcut = join(dir, "Applications");
    symlinkSync("/Applications", shortcut);
    try {
      execFileSync("hdiutil", ["create", "-ov", "-format", "UDZO", "-volname", name, "-srcfolder", dir, target],
        { stdio: "inherit" });
    } finally { unlinkSync(shortcut); }
  } else await archive(dir, target);
  console.log(target);
}
