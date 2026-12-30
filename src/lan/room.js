import qr from "qrcode-generator";
import { joinId, parseControl } from "./protocol.js";
import { ensureAudio } from "../audio/sound.js";
import { court } from "./court.js";

const get = id => document.getElementById(id);
const modal = get("lanRoom");
const bridge = window.StarRoom;
const guestPath = /^\/r\/[A-Za-z0-9_-]{16}$/.test(location.pathname) && location.protocol === "http:";
const now = () => performance.now();
let room;

function renderQr(url) {
  const q = qr(0, "M");
  q.addData(url);
  q.make();
  const canvas = get("lanQr"), n = q.getModuleCount(), k = 8;
  canvas.hidden = false;
  canvas.width = canvas.height = (n + 8) * k;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = "black";
  for (let row=0; row<n; row++) for (let col=0; col<n; col++)
    if (q.isDark(row,col)) ctx.fillRect((col+4)*k,(row+4)*k,k,k);
  get("lanUrl").textContent = url;
}

function show(status, help) {
  get("lanStatus").textContent = status;
  get("lanHelp").textContent = help;
  if (!modal.open) modal.showModal();
}

function leave(reason) {
  const r = room;
  if (!r && !modal.open) return false;
  if (r?.guest) {
    send("leave");
    r.ws?.close();
  } else if (r) bridge.stop();
  room = null;
  if (r?.playing) court.end();
  modal.close();
  get("lanUrl").textContent = "";
  for (const id of ["lanQr","lanIp","lanReady","lanPeers","lanCreate"]) get(id).hidden = true;
  if (reason) show(reason, "退出后可重新创建房间，或扫描新的房间码。");
  return true;
}

function session(guest) {
  return room = {guest, connected:false, ready:false, other:false, n:0, last:0,
    ping:0, seen:now(), deadline:0, rtt:null, offset:0, start:0, playing:false, sync:0};
}

function open() {
  leave();
  if (guestPath) return connect(session(true));
  if (!bridge) return show("用安卓 APP 创建房间", "连接房主热点或同一 Wi-Fi，扫码或在浏览器地址栏输入房主显示的完整网址。");
  const ips = bridge.addresses().split(",").filter(Boolean);
  const select = get("lanIp");
  select.replaceChildren(...ips.map((ip,i) => new Option(ip, i)));
  select.hidden = ips.length < 2;
  get("lanCreate").hidden = false;
  get("lanCreate").textContent = ips.length ? "创建房间" : "重新检测";
  show(ips.length ? "七分制单打" : "没有检测到局域网地址",
    "连接 Wi-Fi 或开启手机热点。请让好友接入同一网络，比赛时保持本页在前台。" +
    (ips.length > 1 ? " 请选择好友所在网络的地址。" : ""));
}

function create() {
  const index = get("lanIp").selectedIndex;
  if (index < 0) return open();
  const url = bridge.create(index);
  if (!url) return show("本地服务启动失败", "请检查热点或 Wi-Fi，退出后重试。");
  session(false);
  renderQr(url);
  get("lanCreate").hidden = get("lanIp").hidden = true;
  show("等待好友加入", "同一网络下用相机扫码，或手动输入下方完整网址。请勿公开房间码。");
}

function send(type, fields={}) {
  const r = room;
  if (r?.ws?.readyState === 1)
    r.ws.send(JSON.stringify({type,n:++r.n,at:now()+r.offset,...fields}));
}
function publish(fields) { bridge.send(JSON.stringify(fields)); }

function connect(r) {
  show("正在连接房主…", "请保持 Wi-Fi 连接，建议横屏使用。");
  r.deadline = now() + 20000;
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
      send("ping",{at:r.ping});
    };
    ws.onclose = () => {
      if (room !== r) return;
      lost(r);
      setTimeout(dial, 800);
    };
    ws.onmessage = event => {
      if (room !== r) return;
      const m = JSON.parse(event.data);
      r.seen = now();
      if (m.type === "pong") {
        if (m.echo !== r.ping) return;
        const sample = now() - m.echo;
        send("ack",{at:m.host});
        r.rtt = Math.round(sample);
        r.offset = m.host + sample/2 - now();
      } else if (m.type === "lobby") {
        r.other = m.host;
        r.ready = m.guest;
        r.start = m.start;
      } else if (m.type === "state") {
        start(r);
        court.receive(m, now()+r.offset);
      }
    };
  }
  dial();
}

function lost(r) {
  if (r.connected) {
    r.connected = r.ready = r.other = false;
    r.start = 0;
    r.rtt = null;
    court.reset();
  }
  if (!r.deadline) r.deadline = now()+20000;
}

function incoming(r, raw) {
  if (raw === "gone") return lost(r);
  if (raw === "joined") {
    if (r.connected) lost(r);
    r.connected = true;
    r.deadline = r.last = r.sync = 0;
    r.seen = now();
    r.probe = null;
    court.resync();
    return;
  }
  const m = parseControl(raw,r.last);
  if (!m || !r.connected) return;
  r.last = m.n;
  r.seen = now();
  if (m.type === "leave") return leave("好友已退出房间");
  if (m.type === "ping") {
    r.probe = now();
    publish({type:"pong",host:r.probe,echo:m.at});
  }
  if (m.type === "ack" && m.at === r.probe) r.rtt = Math.round(now()-r.probe);
  if (m.type === "ready" && !r.playing) { r.other = true; r.sync = 0; }
  if (m.type === "input" && r.playing && Math.abs(now()-m.at)<750)
    court.remote(m, Math.min(80,(r.rtt || 0)/2+17,Math.max(0,now()-m.at)));
}

function start(r) {
  if (r.playing) return;
  r.playing = true;
  modal.close();
  court.begin(r.guest, fields => send("input",fields));
}

function label(r) {
  const net = r.connected ? "已连接" + (r.rtt == null ? "" : " · " + r.rtt + " ms") : "重连中";
  get("lanNet").textContent = net;
  if (r.playing && r.connected) return;
  if (!r.connected) {
    if (r.deadline) {
      get("lanReady").hidden = get("lanPeers").hidden = true;
      show("等待重新连接 · " + Math.ceil((r.deadline-now())/1000) + " 秒",
        "请留在原页面。若房间已满或关闭，请向房主索取新房间码。");
    }
    return;
  }
  const count = Math.ceil((r.start-now()-r.offset)/1000);
  show(r.start ? "比赛即将开始 · " + Math.max(1,count) : net,
    "横屏操作，左侧摇杆移动，右侧点按出拍。电脑用 WASD 移动，J 长发 / 后场，K 短发 / 网前，L 进攻。");
  get("lanPeers").hidden = get("lanReady").hidden = false;
  get("lanPeers").textContent = "我 · " + (r.ready?"已准备":"未准备") + "　　 好友 · " + (r.other?"已准备":"未准备");
  get("lanReady").disabled = r.ready;
  get("lanReady").textContent = r.ready ? "已准备" : "准备";
}

function drain() {
  const r = room;
  if (!r || r.guest) return;
  for (let i=0;i<24 && r===room;i++) {
    const raw = bridge.poll();
    if (!raw) break;
    incoming(r,raw);
  }
  r.pollAt = now()+100;
}

export function lanFrame(dt) {
  const r = room;
  if (!r) return false;
  // Android signals new input immediately. Poll occasionally as a fallback.
  if (!r.guest && (!r.pollAt || now()>=r.pollAt)) drain();
  if (r!==room) return false;
  const time = now();
  if (r.deadline && time > r.deadline) {
    leave("连接超时，房间已关闭或已满");
    return false;
  }
  if (r.connected && time-r.seen > 4500) {
    if (r.guest) r.ws.close();
    lost(r);
  }
  if (r.connected && r.guest && time-r.ping > 400) {
    r.ping = time;
    send("ping",{at:r.ping});
  }
  if (r.connected && !r.guest && !r.playing) {
    if (r.ready && r.other && !r.start) { r.start = time + 3000; r.sync = 0; }
    if (r.start && time >= r.start) start(r);
    else if (time >= r.sync) {
      publish({type:"lobby",host:r.ready,guest:r.other,start:r.start});
      r.sync = time + 200;
    }
  }
  if (r.playing && r.connected) {
    if (modal.open) modal.close();
    if (time-r.seen>=600) {
      court.reset();
      get("lanNet").textContent = "网络中断 · 暂停";
      return true;
    }
    court.frame(dt,time,r.offset,publish);
  }
  if (!r.label || time >= r.label) { label(r); r.label = time + 120; }
  return r.playing;
}

export function initRoom() {
  window.starRoomPending = drain;
  window.leaveStarRoom = () => leave();
  get("openLan").onclick = open;
  get("lanClose").onclick = get("lanExit").onclick = () => leave();
  modal.oncancel = event => { event.preventDefault(); leave(); };
  get("lanCreate").onclick = create;
  get("lanReady").onclick = () => {
    if (!room?.connected) return;
    ensureAudio();
    room.ready = true;
    room.sync = 0;
    if (room.guest) send("ready");
  };
  window.addEventListener("pagehide", event => {
    if (room?.guest && !event.persisted) room.ws.close();
    else if (!room?.guest) leave();
  });
  if (guestPath) open();
}
