import { createVenue, decodeVenue } from "./venue.js";
import { impactOf } from "../impact.js";
import { buildStrikes } from "./strike.js";

// Audio variations use their own sequence, independent of the rally simulation.
let noiseState = 1739;
function sample() {
  noiseState = (Math.imul(1664525, noiseState) + 1013904223) >>> 0;
  return noiseState / 4294967296;
}
let contactBus, room, playStrike, loading;
export let venue = null;
function prepareVenue() {
  if (!audioCtx || !soundSettings.soundOn || !soundSettings.arenaLive || loading || !soundSettings.bank) return;
  loading = decodeVenue(audioCtx, soundSettings.bank).then(buffer => {
    venue = createVenue(audioCtx, master, contactBus, buffer);
  }).catch(() => {
    // Unsupported MP3 decoders keep the original point and shoe effects.
    console.warn("球馆采样不可用，已保留基础音效");
  });
}
export function syncMaster() {
  if (!master) return;
  if (!soundSettings.soundOn || !soundSettings.arenaLive) venue?.quiet();
  else prepareVenue();
  master.gain.setTargetAtTime(soundSettings.soundOn ? 0.84 : 0, audioCtx.currentTime, 0.006);
  room.gain.setTargetAtTime(soundSettings.arenaLive ? 0.34 : 0, audioCtx.currentTime, 0.018);
}

// Early side-wall reflections and a short diffuse tail. The dry hit stays immediate.
function buildCourt(ac) {
  contactBus = ac.createGain();
  contactBus.connect(master);
  playStrike = buildStrikes(ac, contactBus);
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

/* ============ 音效：Web Audio 原创合成 ============ */
var audioCtx = null;
var master = null;
const soundSettings = {};
soundSettings.soundOn = true;
function ensureAudio() {
  if (!soundSettings.soundOn) return null;
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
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
// One disposable mix per forward playback. A seek closes even delayed echoes.
// No live hit event, haptic, or gameplay random number is consumed here.
let replayMix;
export function endReplaySound() {
  if (!replayMix) return;
  const now = audioCtx.currentTime;
  replayMix.out.gain.setTargetAtTime(0, now, 0.004);
  for (const source of replayMix.audience) source.stop(now + 0.025);
  replayMix = null;
}
export function startReplaySound() {
  endReplaySound();
  if (document.hidden || !soundSettings.replaySound) return;
  const ac = ensureAudio();
  if (!ac || !playStrike) return;
  const bus = ac.createGain(), out = ac.createGain();
  out.gain.value = 0.84;
  bus.connect(out).connect(master);
  const damp = ac.createBiquadFilter();
  damp.frequency.value = 3100;
  bus.connect(damp);
  for (const [lag, level] of [[0.084, 0.24], [0.163, 0.105]]) {
    const delay = ac.createDelay(0.2), send = ac.createGain();
    delay.delayTime.value = lag;
    send.gain.value = level;
    damp.connect(delay).connect(send).connect(out);
  }
  const audience = [];
  const crowd = soundSettings.arenaLive && venue ? soundSettings.crowdLevel : 0;
  if (crowd) audience.push(venue.replayAudience(out, crowd));
  replayMix = { bus, out, audience, crowd };
}
export function replayContact(s, speed) {
  if (!replayMix || !s.hitter) return;
  const feel = impactOf({ ...s, speedKmh: s.speed });
  playStrike(feel, s.frames[0][6], 0.5, { bus: replayMix.bus, rate: 0.64 + 0.36 * speed });
}
export function replayReaction(inside) {
  if (!replayMix?.crowd) return;
  const { audience, out, crowd } = replayMix;
  audience.push(venue.replayAudience(out, crowd, inside ? "claps" : "sigh"));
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
// The resolved shot is shared with the HUD. Training uses this same audio path.
function sfxHit(shot) {
  if (!soundSettings.soundOn || document.hidden || !Number.isFinite(shot.fromX)) return;
  if (ensureAudio() && playStrike) playStrike(impactOf(shot), shot.fromX, sample());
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
    if (venue?.active) return;
    noiseBurst(0.07, "bandpass", 2600 + 800 * sample(), 6, 0.07, 1900);
  },
  pointWin: function () {
    if (venue?.active) return;
    tone(659, 0.14, "square", 0.09);
    tone(988, 0.22, "square", 0.09, null, 0.11);
  },
  pointLose: function () {
    if (venue?.active) return;
    tone(392, 0.2, "triangle", 0.14, 262);
  },
};

export { SFX, ensureAudio, sfxHit, soundSettings, tone };
