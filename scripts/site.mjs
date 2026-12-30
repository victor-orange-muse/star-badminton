import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// Use only relative URLs. The same bundle can be opened from disk or mounted
// at a Pages project path such as /star-badminton/.
const root = fileURLToPath(new URL("../", import.meta.url));
const out = join(root, "dist/site");
const website = join(root, "website");
mkdirSync(join(out, "play"), { recursive: true });
mkdirSync(join(out, "assets"), { recursive: true });

const html = readFileSync(join(website, "index.html"), "utf8");
writeFileSync(join(out, "index.html"), html.replaceAll('href="../index.html"', 'href="./play/index.html"'));
copyFileSync(join(root, "dist/index.html"), join(out, "play/index.html"));
writeFileSync(join(out, ".nojekyll"), "");

const assets = readdirSync(join(website, "assets"), { withFileTypes: true })
  .filter(entry => entry.isFile() && !entry.name.startsWith("."))
  .map(entry => "assets/" + entry.name);
const files = ["site.css", "site.js", ...assets];
for (const file of files) copyFileSync(join(website, file), join(out, file));
files.push("index.html", "play/index.html", ".nojekyll");
console.log("静态官网 dist/site/index.html");

const name = "StarBadminton-Site.zip";
const staged = join(root, "dist", process.pid + "-" + name);
try {
  if (process.platform === "win32") execFileSync("tar.exe", ["-a", "-cf", staged, ...files], { cwd: out });
  else execFileSync("zip", ["-q", staged, ...files], { cwd: out });
  renameSync(staged, join(root, "dist", name));
  console.log("官网压缩包 dist/" + name);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  console.warn("系统未提供 ZIP 工具，保留未压缩的官网目录。");
}
