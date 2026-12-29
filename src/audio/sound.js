// Audio variations use their own sequence, independent of the rally simulation.
let noiseState = 1739;
function sample() {
  noiseState = (Math.imul(1664525, noiseState) + 1013904223) >>> 0;
  return noiseState / 4294967296;
}
let contactBus, room;
export function syncMaster() {
  if (!master) return;
  master.gain.setTargetAtTime(soundSettings.soundOn ? 0.84 : 0, audioCtx.currentTime, 0.006);
  room.gain.setTargetAtTime(soundSettings.arenaLive ? 0.34 : 0, audioCtx.currentTime, 0.018);
}

// Early side-wall reflections and a short diffuse tail. The dry hit stays immediate.
function buildCourt(ac) {
  contactBus = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain();
  contactBus.connect(master);
  const damp = ac.createBiquadFilter();
  damp.type = "lowpass";
  damp.frequency.value = 4600;
  room = ac.createGain();
  contactBus.connect(damp);
  room.connect(master);
  for (const [lag, level, pan] of [[0.031,0.51,-0.67],[0.047,0.42,0.71],[0.083,0.27,-0.26]]) {
    const tap = ac.createDelay(0.2), send = ac.createGain(), tail = ac.createGain();
    tap.delayTime.value = lag;
    send.gain.value = level;
    tail.gain.value = 0.31;
    damp.connect(tap);
    tap.connect(tail).connect(tap);
    tap.connect(send);
    if (ac.createStereoPanner) {
      const side = ac.createStereoPanner();
      side.pan.value = pan;
      send.connect(side).connect(room);
    } else send.connect(room);
  }
  syncMaster();
}

export function seatHit(x, kmh, type, quality, far) {
  const ac = ensureAudio();
  if (!ac || !contactBus || !Number.isFinite(x) || !Number.isFinite(kmh)) return;
  const power = Math.min(1, kmh / 380);
  if (contactBus.pan) contactBus.pan.setTargetAtTime(Math.max(-0.56, Math.min(0.56, x * 0.17)), ac.currentTime, 0.003);
  // Cork impact and two short string-bed resonances. Off-centre contacts decay sooner.
  const clean = quality === "perfect", thin = quality === "weak";
  const energy = (0.032 + 0.089 * power) * (far ? 0.76 : 1) * (thin ? 0.52 : clean ? 1.18 : 1);
  const ring = (type === "net" || type === "drop" ? 865 : 1080) + power * 212;
  tone(ring, thin ? 0.033 : 0.071, "sine", energy, ring * 0.97, 0, contactBus);
  tone(ring * 1.61, clean ? 0.088 : 0.038, "sine", energy * 0.55, ring * 1.57, 0.002, contactBus);
}

/* ============ 音效：Web Audio 原创合成 ============ */
var audioCtx = null;
var master = null;
const soundSettings = {};
soundSettings.soundOn = true;
var lastSfxAt = 0;
function ensureAudio() {
  if (!soundSettings.soundOn) return null;
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var comp = audioCtx.createDynamicsCompressor();
      master = audioCtx.createGain();
      buildCourt(audioCtx);
      master.connect(comp);
      comp.connect(audioCtx.destination);
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  } catch (e) {
    return null;
  }
}
function noiseBurst(dur, filterType, freq, q, vol, sweepTo) {
  var ac = ensureAudio();
  if (!ac) return;
  var n = Math.max(1, Math.floor(ac.sampleRate * dur));
  var buf = ac.createBuffer(1, n, ac.sampleRate),
    d = buf.getChannelData(0);
  for (var i = 0; i < n; i++) d[i] = (sample() * 2 - 1) * Math.pow(1 - i / n, 1.6);
  var src = ac.createBufferSource();
  src.buffer = buf;
  var f = ac.createBiquadFilter();
  f.type = filterType;
  f.frequency.setValueAtTime(freq, ac.currentTime);
  f.Q.value = q || 0.8;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(60, sweepTo), ac.currentTime + dur);
  var g = ac.createGain();
  g.gain.setValueAtTime(vol, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  src.connect(f);
  f.connect(g);
  g.connect(contactBus);
  src.start();
}
function tone(freq, dur, type, vol, slideTo, delay, destination) {
  var ac = ensureAudio();
  if (!ac) return;
  var t0 = ac.currentTime + (delay || 0);
  var o = ac.createOscillator(),
    g = ac.createGain();
  o.type = type || "sine";
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g);
  g.connect(destination || master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}
function sfxHit(type, quality, smashClass) {
  var now = performance.now();
  if (now - lastSfxAt < 45) return;
  lastSfxAt = now;
  var perfect = quality === "perfect",
    weak = quality === "weak";
  if (type === "smash" || type === "netKill") {
    var heavy = smashClass === "heavy";
    noiseBurst(0.16, "bandpass", heavy ? 2600 : 2100, 0.7, heavy ? 0.85 : 0.6, 500); // 破空
    noiseBurst(0.07, "highpass", 1800, 0.6, heavy ? 0.9 : 0.65); // 拍面爆点
    tone(heavy ? 150 : 185, 0.12, "sine", heavy ? 0.55 : 0.4, 70); // 砰
  } else if (
    type === "clear" ||
    type === "lift" ||
    type === "flatClear" ||
    type === "push" ||
    type === "drive"
  ) {
    noiseBurst(0.22, "bandpass", weak ? 900 : 1400, 0.8, weak ? 0.22 : 0.34, 2600); // 长弧破空上扬
    noiseBurst(0.06, "highpass", weak ? 1100 : 2000, 0.6, weak ? 0.3 : 0.5);
    tone(weak ? 240 : 330, 0.1, "triangle", weak ? 0.22 : 0.34, 150);
    if (perfect) tone(1320, 0.14, "sine", 0.12);
  } else if (type === "drop" || type === "net") {
    noiseBurst(0.04, "bandpass", 2800, 1.4, weak ? 0.1 : 0.17, 1500); // 轻切，明显比高远/杀球轻
    tone(640, 0.05, "sine", 0.09, 460);
  } else if (type === "serveShort") {
    noiseBurst(0.04, "bandpass", 2600, 1.2, 0.16, 1400);
    tone(560, 0.06, "sine", 0.12, 420);
  } else if (type === "serveFlick" || type === "serve") {
    noiseBurst(0.18, "bandpass", 1200, 0.8, 0.3, 2400);
    noiseBurst(0.05, "highpass", 1700, 0.6, 0.35);
    tone(300, 0.09, "triangle", 0.25, 180);
  }
}
var SFX = {
  whiff: function () {
    noiseBurst(0.18, "bandpass", 900, 1.4, 0.22, 260);
  },
  net: function () {
    noiseBurst(0.12, "bandpass", 700, 2.5, 0.3, 320);
    tone(210, 0.14, "triangle", 0.2, 140);
  },
  land: function ({ strength, first }) {
    const gain = (0.11 + 0.2 * strength) * (first === "feather" ? 0.5 : 1);
    tone(175 + 65 * strength, 0.073, "sine", gain, 96);
    tone(940 + 490 * strength, 0.021, "triangle", gain * 0.46, 350);
  },
  groundTap: function ({ feather, strength }) {
    tone(feather ? 1380 : 414, 0.035, "triangle", (feather ? 0.048 : 0.085) * strength, 214);
  },
  squeak: function () {
    noiseBurst(0.07, "bandpass", 2600 + 800 * sample(), 6, 0.07, 1900);
  },
  pointWin: function () {
    tone(659, 0.14, "square", 0.09);
    tone(988, 0.22, "square", 0.09, null, 0.11);
  },
  pointLose: function () {
    tone(392, 0.2, "triangle", 0.14, 262);
  },
};

export { SFX, ensureAudio, sfxHit, soundSettings, tone };
