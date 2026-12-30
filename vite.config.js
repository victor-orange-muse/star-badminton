import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const source = (name) => new URL("./src/" + name, import.meta.url);
const read = (name) => readFileSync(source(name), "utf8");

// Dev and the offline release share the same markup, styles, Three.js and trainer.
function include(file, parents = []) {
  if (parents.includes(file)) throw new Error("Circular page include: " + file);
  const text = read(file);
  if (!file.endsWith(".html")) return text;
  return text.replace(/<!-- include ([\w./-]+) -->/g, (_, name) => include(name, [...parents, file]));
}

function page(scripts) {
  return include("page.html")
    .replace(
      "<!-- three -->",
      () =>
        '<script src="data:application/javascript;base64,' +
        readFileSync(source("vendor/three.iife.js")).toString("base64") +
        '"></script>',
    )
    .replace("<!-- game -->", () => scripts);
}

export default defineConfig({
  plugins: [
    {
      name: "star-offline-page",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url.split("?")[0];
          if (path !== "/" && path !== "/index.html") return next();
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(
            page(
              '<script type="module" src="/@vite/client"></script><script type="module" src="/src/main.js"></script>',
            ),
          );
        });
        server.watcher.on("change", (file) => {
          if (/\.(css|html|py|svg)$/.test(file)) server.ws.send({ type: "full-reload" });
        });
      },
      writeBundle(_, bundle) {
        const entry = Object.values(bundle).find((item) => item.type === "chunk" && item.isEntry);
        if (!entry || Object.keys(bundle).length !== 1) this.error("Expected one self-contained game bundle");
        const js = entry.code.replace(/<\/script/gi, "<\\/script");
        const output = page("<script>\n" + js + "\n</script>");
        writeFileSync(new URL("./index.html", import.meta.url), output);
        writeFileSync(new URL("./dist/index.html", import.meta.url), output);
      },
    },
  ],
  build: {
    // Rebuilding the web game must never remove a previously packaged app.
    emptyOutDir: false,
    lib: {
      entry: fileURLToPath(source("main.js")),
      formats: ["iife"],
      name: "StarBadminton",
      fileName: () => "game.js",
    },
    minify: false,
    target: "es2020",
  },
});
