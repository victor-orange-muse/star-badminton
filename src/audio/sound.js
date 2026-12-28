import { rand } from "../game/math.js";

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
      master.gain.value = 0.9;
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
  for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 1.6);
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
  g.connect(master);
  src.start();
}
function tone(freq, dur, type, vol, slideTo, delay) {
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
  g.connect(master);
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
    noiseBurst(0.07, "bandpass", rand(2600, 3400), 6, 0.07, 1900);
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
