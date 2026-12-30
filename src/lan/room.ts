import { joinId, parseControl, type GuestMessage, type PlayerInput } from "./protocol.ts";
import { bindRoomExit, roomHost } from "../platform/roomHost.ts";
import { ensureAudio } from "../audio/sound.js";
import { court } from "./court.js";
import { createButton, hideInvitation, ip, panel, peers, readyButton, resetPanel,
  show, showAddresses, showInvitation } from "./roomPanel.ts";

const net = document.getElementById("lanNet")!;
const guestPath = location.protocol === "http:" && /^\/r\/[A-Za-z0-9_-]{16}$/.test(location.pathname);
const host = guestPath ? undefined : roomHost();
const now = () => performance.now();
const reconnectMs = 20000;
let generation = 0;
let room: Session | undefined;

interface Session {
  guest: boolean;
  connected: boolean;
  ready: boolean;
  other: boolean;
  playing: boolean;
  n: number;
  last: number;
  ping: number;
  seen: number;
  deadline: number;
  rtt: number | null;
  probe: number | null;
  offset: number;
  start: number;
  sync: number;
  label: number;
  ws?: WebSocket;
}

function session(guest: boolean): Session {
  return room = {
    guest, connected: false, ready: false, other: false, playing: false, n: 0, last: 0,
    ping: 0, seen: now(), deadline: 0, rtt: null, probe: null, offset: 0, start: 0, sync: 0, label: 0,
  };
}

function leave(reason?: string) {
  generation++;
  const r = room;
  if (!r && !panel.open) return false;
  if (r?.guest) {
    send({type: "leave"});
    r.ws?.close();
  } else if (r) host?.stop();
  room = undefined;
  if (r?.playing) court.end();
  resetPanel();
  if (reason) show(reason, "退出后可重新创建房间，或扫描新的房间码。");
  return true;
}

async function open() {
  leave();
  if (guestPath) return connect(session(true));
  if (!host) {
    show("用安卓或电脑客户端创建房间", "连接房主热点或同一 Wi-Fi，扫码或在浏览器地址栏输入房主显示的完整网址。");
    return;
  }

  // The user can close the panel or rescan while the desktop process enumerates IPs.
  const request = generation;
  show("正在检测局域网…", "请连接 Wi-Fi 或手机热点。");
  const ips = await host.addresses().catch(() => []);
  if (generation === request) showAddresses(ips);
}

async function create() {
  if (!host || room) return;
  const index = ip.selectedIndex;
  if (index < 0) return open();
  createButton.disabled = ip.disabled = true;
  const r = session(false);
  const url = await host.create(index, packet => {
    if (room === r) incoming(r, packet);
  }).catch(() => "");
  if (room !== r) return; // stop() already invalidated the pending request
  if (!url) {
    host.stop();
    room = undefined;
    createButton.disabled = ip.disabled = false;
    show("本地服务启动失败", "请检查网络地址和局域网访问权限后重试。");
    return;
  }
  showInvitation(url);
}

function send(message: GuestMessage) {
  const r = room;
  if (r?.ws?.readyState === WebSocket.OPEN)
    r.ws.send(JSON.stringify({n: ++r.n, at: now() + r.offset, ...message}));
}

function publish(fields: object) {
  host?.send(JSON.stringify(fields));
}

function connect(r: Session) {
  show("正在连接房主…", "请保持 Wi-Fi 连接，建议横屏使用。");
  r.deadline = now() + reconnectMs;
  const id = joinId();
  function dial() {
    if (room !== r) return;
    const ws = r.ws = new WebSocket("ws://" + location.host + location.pathname + "/ws/" + id);
    ws.onopen = () => {
      if (room !== r) return ws.close();
      r.seen = now();
      r.deadline = 0;
      r.connected = true;
      r.ping = now();
      send({type: "ping", at: r.ping});
    };
    ws.onclose = () => {
      if (room !== r) return;
      lost(r);
      setTimeout(dial, 800);
    };
    ws.onmessage = event => {
      if (room !== r || !r.connected) return;
      const m = JSON.parse(event.data);
      r.seen = now();
      if (m.type === "pong") {
        if (m.echo !== r.ping) return;
        const sample = now() - m.echo;
        send({type: "ack", at: m.host});
        r.rtt = Math.round(sample);
        r.offset = m.host + sample / 2 - now();
      } else if (m.type === "lobby") {
        r.other = m.host;
        // A lobby update may already be in flight when the guest presses Ready.
        // Readiness is one-way until disconnect or leaving the room.
        r.ready ||= m.guest;
        r.start = m.start;
      } else if (m.type === "state") {
        start(r);
        court.receive(m, now() + r.offset);
      }
    };
  }
  dial();
}

function lost(r: Session) {
  if (r.connected) {
    r.connected = r.ready = r.other = false;
    r.start = 0;
    r.rtt = null;
    court.reset();
  }
  if (!r.deadline) r.deadline = now() + reconnectMs;
}

function incoming(r: Session, raw: string) {
  if (raw === "gone") return lost(r);
  if (raw === "joined") {
    hideInvitation();
    if (r.connected) lost(r);
    r.connected = true;
    r.deadline = r.last = r.sync = 0;
    r.seen = now();
    r.probe = null;
    court.resync();
    return;
  }
  const m = parseControl(raw, r.last);
  if (!m || !r.connected) return;
  r.last = m.n;
  r.seen = now();
  if (m.type === "leave") return leave("好友已退出房间");
  if (m.type === "ping") {
    r.probe = now();
    publish({type: "pong", host: r.probe, echo: m.at});
  }
  if (m.type === "ack" && m.at === r.probe) r.rtt = Math.round(now() - r.probe);
  if (m.type === "ready" && !r.playing) { r.other = true; r.sync = 0; }
  if (m.type === "input" && r.playing && Math.abs(now() - m.at) < 750)
    court.remote(m, Math.min(80, (r.rtt || 0) / 2 + 17, Math.max(0, now() - m.at)));
}

function start(r: Session) {
  if (r.playing) return;
  r.playing = true;
  panel.close();
  court.begin(r.guest, (fields: PlayerInput) => send({type: "input", ...fields}));
}

function label(r: Session) {
  const connection = r.connected ? "已连接" + (r.rtt == null ? "" : " · " + r.rtt + " ms") : "重连中";
  net.textContent = connection;
  if (r.playing && r.connected) return;
  if (!r.connected) {
    if (r.deadline) {
      readyButton.hidden = peers.hidden = true;
      show("等待重新连接 · " + Math.ceil((r.deadline - now()) / 1000) + " 秒",
        "请留在原页面。若房间已满或关闭，请向房主索取新房间码。");
    }
    return;
  }
  const count = Math.ceil((r.start - now() - r.offset) / 1000);
  show(r.start ? "比赛即将开始 · " + Math.max(1, count) : connection,
    "横屏操作，左侧摇杆移动，右侧点按出拍。电脑用 WASD 移动，J 长发 / 后场，K 短发 / 网前，L 进攻。");
  peers.hidden = readyButton.hidden = false;
  peers.textContent = "我 · " + (r.ready ? "已准备" : "未准备") + "　　 好友 · " + (r.other ? "已准备" : "未准备");
  readyButton.disabled = r.ready;
  readyButton.textContent = r.ready ? "已准备" : "准备";
}

export function lanFrame(dt: number) {
  const r = room;
  if (!r) return false;
  const time = now();
  if (r.deadline && time > r.deadline) {
    leave("连接超时，房间已关闭或已满");
    return false;
  }
  if (r.connected && time - r.seen > 4500) {
    r.ws?.close();
    lost(r);
  }
  if (r.connected && r.guest && time - r.ping > 400) {
    r.ping = time;
    send({type: "ping", at: r.ping});
  }
  if (r.connected && !r.guest && !r.playing) {
    if (r.ready && r.other && !r.start) { r.start = time + 3000; r.sync = 0; }
    if (r.start && time >= r.start) start(r);
    else if (time >= r.sync) {
      publish({type: "lobby", host: r.ready, guest: r.other, start: r.start});
      r.sync = time + 200;
    }
  }
  if (r.playing && r.connected) {
    if (panel.open) panel.close();
    if (time - r.seen >= 600) {
      court.reset();
      net.textContent = "网络中断 · 暂停";
      return true;
    }
    court.frame(dt, time, r.offset, publish);
  }
  if (!r.label || time >= r.label) { label(r); r.label = time + 120; }
  return r.playing;
}

export function initRoom() {
  bindRoomExit(() => leave());
  document.getElementById("openLan")!.onclick = open;
  document.getElementById("lanClose")!.onclick = document.getElementById("lanExit")!.onclick = () => leave();
  panel.oncancel = event => { event.preventDefault(); leave(); };
  createButton.onclick = create;
  readyButton.onclick = () => {
    if (!room?.connected || room.ready) return;
    ensureAudio();
    readyButton.disabled = room.ready = true;
    room.sync = 0;
    if (room.guest) send({type: "ready"});
  };
  window.addEventListener("pagehide", event => {
    if (room?.guest && !event.persisted) room.ws?.close();
    else if (!room?.guest) leave();
  });
  if (guestPath) open();
}
