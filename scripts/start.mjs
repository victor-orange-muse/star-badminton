import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

// On first checkout, install just the shared toolchain. Later starts are offline.
if (!existsSync("node_modules")) {
  execFileSync(process.execPath, [process.env.npm_execpath, "ci", "--no-audit", "--no-fund"], { stdio: "inherit" });
}
const { createServer } = await import("vite");
const server = await createServer({ server: { host: "127.0.0.1", open: !process.argv.includes("--no-open") } });
await server.listen();
server.printUrls();
server.bindCLIShortcuts({ print: true });
