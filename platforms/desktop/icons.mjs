// Re-export the Android vector for desktop when the original artwork changes.
import { readFileSync, writeFileSync } from "node:fs";
import { launchBrowser } from "../../tests/support/browser.js";

const original = new URL("../../android/res/drawable/star_open.xml", import.meta.url);
const paths = Array.from(readFileSync(original, "utf8").matchAll(/android:fillColor="([^"]+)" android:pathData="([^"]+)"/g),
  ([, color, data]) => ({ color, data }));
const browser = await launchBrowser();
const images = new Map();
try {
  const page = await browser.newPage({ offline: true });
  for (const size of [16, 32, 48, 64, 128, 256, 512, 1024]) {
    const png = await page.evaluate(({ size, paths }) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.scale(size / 108, size / 108);
      for (const {color, data} of paths) {
        ctx.fillStyle = color;
        ctx.fill(new Path2D(data));
      }
      return canvas.toDataURL().split(",")[1];
    }, { size, paths });
    images.set(size, Buffer.from(png, "base64"));
  }
} finally { await browser.close(); }

const sizes = [16, 32, 48, 64, 128, 256];
const directory = Buffer.alloc(6 + sizes.length * 16);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
for (const [i, size] of sizes.entries()) {
  const at = 6 + i * 16;
  directory[at] = directory[at + 1] = size % 256;
  directory.writeUInt16LE(1, at + 4);
  directory.writeUInt16LE(32, at + 6);
  directory.writeUInt32LE(images.get(size).length, at + 8);
  directory.writeUInt32LE(offset, at + 12);
  offset += images.get(size).length;
}
writeFileSync(new URL("./icon.ico", import.meta.url), Buffer.concat([directory, ...sizes.map(size => images.get(size))]));

function block(tag, data) {
  const head = Buffer.alloc(8);
  head.write(tag);
  head.writeUInt32BE(8 + data.length, 4);
  return Buffer.concat([head, data]);
}
const types = { icp4:16, icp5:32, icp6:64, ic07:128, ic08:256, ic09:512, ic10:1024 };
writeFileSync(new URL("./icon.icns", import.meta.url),
  block("icns", Buffer.concat(Object.entries(types).map(([tag, size]) => block(tag, images.get(size))))));
