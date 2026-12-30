// Transport for a single match. The renderer (not this process) decides every point.
const { randomBytes } = require("node:crypto");
const { createServer } = require("node:http");
const { isIPv4 } = require("node:net");
const { networkInterfaces } = require("node:os");
const { WebSocketServer, WebSocket } = require("ws");

function isPrivate(ip) {
  return isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}

function addresses(interfaces = networkInterfaces()) {
  const found = new Set();
  for (const entries of Object.values(interfaces)) {
    for (const { address, internal } of entries || []) {
      if (!internal && isPrivate(address)) found.add(address);
    }
  }
  return [...found];
}

// Loopback is only used by the test fixture. The renderer can only pick an
// index into the main process's last list, never a bind address, port or file.
async function openRoom(ip, page, receive) {
  if (!isPrivate(ip) && ip !== "127.0.0.1") throw new Error("Expected a private IPv4 address");
  const path = "/r/" + randomBytes(12).toString("base64url");
  let host, owner, peer, closed = false;
  const sockets = new Set();
  const server = createServer({
    maxHeaderSize: 8192, requestTimeout: 5000, headersTimeout: 5000, connectionsCheckingInterval: 1000,
  }, (req, res) => {
    if (req.method !== "GET" || req.headers.host !== host || req.url !== path) {
      return res.writeHead(404, { Connection: "close" }).end();
    }
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": page.length,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      Connection: "close",
    });
    res.end(page);
  });
  server.maxConnections = 4;
  server.on("connection", socket => {
    const local = ip === "127.0.0.1" && socket.remoteAddress === ip;
    if (closed || (!local && !isPrivate(socket.remoteAddress))) return socket.destroy();
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.setTimeout(6500, () => socket.destroy());
  });

  const ws = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false });
  server.on("upgrade", (req, socket, head) => {
    const seat = req.url.slice(-32);
    if (closed || peer || (owner && seat !== owner) || !/^[a-f0-9]{32}$/.test(seat) ||
        req.url !== path + "/ws/" + seat || req.headers.host !== host ||
        req.headers.origin !== "http://" + host || req.headers["sec-websocket-version"] !== "13") {
      return socket.destroy();
    }
    ws.handleUpgrade(req, socket, head, client => {
      owner = seat;
      peer = client;
      let since = Date.now(), count = 0;
      client.on("message", (bytes, binary) => {
        if (Date.now() - since >= 1000) { since = Date.now(); count = 0; }
        if (binary || bytes[0] !== 123 || ++count > 120) return client.terminate();
        if (client === peer && !closed) receive(bytes.toString("utf8"));
      });
      client.on("error", () => client.terminate());
      client.on("close", () => {
        if (peer !== client) return;
        peer = undefined;
        if (!closed) receive("gone");
      });
      receive("joined");
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, ip, () => {
      server.off("error", reject);
      host = ip + ":" + server.address().port;
      resolve();
    });
  });
  function stop() {
    if (closed) return;
    closed = true;
    peer?.terminate();
    ws.close();
    server.close();
    for (const socket of sockets) socket.destroy();
  }
  server.on("error", () => { stop(); receive("gone"); });
  return {
    url: "http://" + host + path,
    stop,
    send(packet) {
      if (closed || peer?.readyState !== WebSocket.OPEN || typeof packet !== "string") return;
      if (Buffer.byteLength(packet) > 65535 || peer.bufferedAmount > 256 * 1024) return peer.terminate();
      peer.send(packet);
    },
  };
}

module.exports = { addresses, openRoom };
