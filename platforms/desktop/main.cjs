const { app, BrowserWindow, Menu, protocol, session } = require("electron");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { randomBytes } = require("node:crypto");
const { addresses, openRoom } = require("./room.cjs");

const entry = "star://game/index.html";
const page = readFileSync(join(__dirname, "index.html"));
protocol.registerSchemesAsPrivileged([{ scheme: "star", privileges: { standard: true, secure: true } }]);

function attachRoom(contents) {
  let choices = [], active;
  const trusted = event => event.senderFrame === contents.mainFrame && event.senderFrame?.url === entry;
  function stop() {
    active?.room?.stop();
    active = undefined;
  }

  contents.ipc.handle("room:addresses", event => {
    if (!trusted(event)) return [];
    // Optional local-only mode for testing two clients without exposing a LAN port.
    return choices = process.argv.includes("--loopback-only") ? ["127.0.0.1"] : addresses();
  });
  contents.ipc.handle("room:create", async (event, id, index) => {
    if (!trusted(event) || !Number.isSafeInteger(id) || !Number.isInteger(index) || !choices[index]) return "";
    stop();
    const request = active = { id };
    try {
      const room = await openRoom(choices[index], page, packet => {
        if (active === request && !contents.isDestroyed()) contents.send("room:packet", id, packet);
      });
      if (active !== request) { room.stop(); return ""; }
      request.room = room;
      return room.url;
    } catch {
      if (active === request) stop();
      return "";
    }
  });
  contents.ipc.on("room:send", (event, id, packet) => {
    if (trusted(event) && active?.id === id) active?.room?.send(packet);
  });
  contents.ipc.on("room:stop", (event, id) => {
    if (trusted(event) && active?.id === id) stop();
  });
  contents.on("did-start-loading", stop);
  contents.on("render-process-gone", stop);
  contents.once("destroyed", stop);
}

function launch() {
  const win = new BrowserWindow({
    title: "星星羽毛球", width: 1280, height: 760, minWidth: 800, minHeight: 480,
    backgroundColor: "#0b203b", show: false, autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"), sandbox: true,
      contextIsolation: true, nodeIntegration: false, webviewTag: false,
    },
  });
  const contents = win.webContents;
  attachRoom(contents);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", event => event.preventDefault());
  contents.on("will-attach-webview", event => event.preventDefault());
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.isAutoRepeat) return;
    if (input.key === "F11" || (input.key === "Enter" && input.alt)) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });
  win.once("ready-to-show", () => win.show());
  win.loadURL(entry);
}

app.whenReady().then(() => {
  // macOS relies on a native menu for Cmd+Q and copying the invitation link.
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([
    { label: app.name, submenu: [{ role: "hide" }, { role: "quit" }] },
    { label: "编辑", submenu: [{ role: "copy" }, { role: "selectAll" }] },
    { label: "窗口", submenu: [{ role: "minimize" }, { role: "close" }] },
  ]) : null);
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => {
    done(permission === "fullscreen");
  });
  protocol.handle("star", req => {
    if (req.url !== entry) return new Response(null, { status: 404 });
    // Only the packaged scripts run with the native bridge. Guests receive the
    // original offline HTML in a regular browser, never a privileged window.
    const nonce = randomBytes(16).toString("base64");
    const html = page.toString("utf8").replace(/<script(?=>| src=)/g, '<script nonce="' + nonce + '"');
    return new Response(html, { headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; script-src 'nonce-" + nonce +
        "'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src data:; base-uri 'none'; frame-ancestors 'none'",
    }});
  });
  launch();
});
app.on("window-all-closed", () => app.quit());
