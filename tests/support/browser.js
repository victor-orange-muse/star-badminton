import { existsSync } from "node:fs";
import { chromium } from "playwright";

// Use the full pinned Chromium in headless mode. The headless shell cannot
// resize a fullscreen window in the touch/rotation tests. macOS system Chrome
// helpers can also inherit the driver's pipes after the last page is closed.
export function launchBrowser() {
  const bundled = chromium.executablePath();
  const fallback = !process.env.CI && process.platform !== "darwin" && [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ].find(existsSync);
  const executablePath = process.env.EDGE_PATH || (existsSync(bundled) ? bundled : fallback || undefined);
  return chromium.launch({ executablePath, args: ["--enable-unsafe-swiftshader", "--mute-audio"] });
}
