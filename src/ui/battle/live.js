import { pointPortrait, servePortrait } from "../../render/portrait.js";
import { onMatchEvent } from "../../game/events.js";
import { drawReview, lineReview } from "../../render/lineReview.js";
import { replay37 } from "./replay.js";
import { createRally, pointMoment } from "./moments.js";
import { createAudience } from "../../audio/reactions.js";
import { gameState, ball, player, cpu as opponent } from "../../game/state.js";
import { WIN_SCORE } from "../../game/config/defaults.js";
import { motionPreference, reducedMotion, view3 } from "../../render/state.js";
import { proj } from "../../render/camera.js";
import { reactCrowd } from "../../render/environment/crowd.js";
import { readPreference, savePreference } from "../settings/preferences.js";
import { impactOf } from "../../impact.js";
import { soundSettings, syncMaster, venue } from "../../audio/sound.js";
import { callScore, canAnnounce, canPulse, pulse, stopCall } from "../../platform/courtOutput.ts";

const get = id => document.getElementById(id);
const settings = {};
const audience = createAudience(WIN_SCORE);
let crowdLevel = 0.8;
let openingUntil = 0;
let introKey = "";
let story, serve, serveAt, skipPortrait = false;

function directBreak() {
  const { state, serveInfo, timeNow, stateTimer } = gameState;
  if (state === "serveWait" && serve !== serveInfo) {
    serve = serveInfo;
    serveAt = timeNow;
  }
  if (gameState.scenario || skipPortrait || reducedMotion || !view3.broadcast ||
      !view3.liveLens || !view3.matchLens || !settings.dynamicBreaks) return null;
  if (state === "serveWait") return servePortrait(gameState, timeNow - serveAt, WIN_SCORE);
  if (state === "pointEnd" || state === "over") return pointPortrait(story, stateTimer);
  return null;
}

function airServe() {
  const { state, paused, scenario, scoreYou, scoreCpu, timeNow, server } = gameState;
  const card = get("airIntro");
  const key = Math.max(scoreYou, scoreCpu) === WIN_SCORE - 1;
  const opening = scoreYou + scoreCpu === 0 && timeNow < openingUntil && !document.querySelector(".hud").dataset.round;
  if (!view3.broadcast || paused || scenario || state !== "serveWait" || (!opening && !key)) {
    card.hidden = true;
    introKey = "";
    return;
  }
  const opponent = get("courtOpponent").textContent;
  const identity = [scoreYou, scoreCpu, server, opponent].join("/");
  if (identity === introKey) return;
  introKey = identity;
  card.hidden = false;
  card.classList.toggle("decider", key);
  get("airStage").textContent = key
    ? (scoreYou === scoreCpu ? "双赛点" : scoreYou > scoreCpu ? "我方赛点" : "对手赛点") +
      "    /    " + (server === "you" ? "我方发球" : "对手发球")
    : "星星公开赛    /    单打  ·  抢 " + WIN_SCORE + " 分";
  get("airHome").textContent = key ? scoreYou : "你";
  get("airAway").textContent = key ? scoreCpu : opponent;
  card.querySelector("i").textContent = key ? "∶" : "VS";
}

function syncVenue() {
  if (!venue) return;
  const { state, scenario, paused, stateTimer } = gameState;
  const playing = soundSettings.soundOn && settings.arenaLive && !document.hidden &&
    !scenario && !paused && state !== "menu" && (state !== "over" || stateTimer > 0);
  const { scoreYou, scoreCpu } = gameState;
  const tension = Math.max(scoreYou, scoreCpu) === WIN_SCORE - 1
    ? (scoreYou === scoreCpu ? 1 : 0.72) : Math.max(carry * 0.55, scoreYou === scoreCpu && scoreYou > 2 ? 0.4 : 0);
  venue.setPhase(playing ? state : "", crowdLevel, state === "serveWait" ? tension : 0);
}

function initCrowdLevel() {
  const slider = get("crowdLevel"), label = get("crowdValue");
  const key = "star.options.crowdLevel";
  try {
    const saved = localStorage.getItem(key);
    if (saved != null && Number.isFinite(+saved)) slider.value = saved;
  } catch {}
  function apply() {
    crowdLevel = slider.valueAsNumber / 100;
    soundSettings.crowdLevel = crowdLevel;
    label.textContent = slider.value + "%";
    syncVenue();
  }
  slider.oninput = () => {
    apply();
    try { localStorage.setItem(key, slider.value); } catch {}
  };
  apply();
}
const rallyLog = createRally();
let report, wave, pendingCall;
let carry = 0;
let pointAt = -1, tagUntil = 0;
function section(x) {
  return Math.abs(x) < 0.38 ? 0 : Math.sign(x);
}
let initialized = false, lastState, clearAfter = 0;

function option(id, label, fallback, apply) {
  const button = get(id);
  settings[id] = readPreference(id, fallback);
  function sync() {
    const on = settings[id];
    button.textContent = label;
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
    apply?.(on);
  }
  button.onclick = () => {
    settings[id] = !settings[id];
    savePreference(id, settings[id]);
    sync();
  };
  sync();
}

function hidePoint(keepCall = false) {
  story = null;
  pointAt = -1;
  pendingCall = null;
  wave = null;
  view3.nearLine = false;
  get("lineLive").hidden = true;
  get("pointSlate").hidden = true;
  document.body.classList.remove("point-live");
  if (!keepCall) stopCall();
}

function reset(keepCall = false) {
  hidePoint(keepCall);
  rallyLog.reset();
  tagUntil = clearAfter = 0;
  get("contactTag").hidden = true;
  document.body.classList.remove("ball-high");
}

function hit({ hitter, type }) {
  get("airIntro").hidden = true;
  const s = gameState.shot;
  if (!s) return;
  if (type.startsWith("serve")) {
    reset();
    skipPortrait = false;
    const previous = report.points.at(-1);
    if (!previous || previous.you !== gameState.scoreYou || previous.cpu !== gameState.scoreCpu) carry = 0;
  }
  rallyLog.hit(hitter, type, gameState.timeNow, gameState.lastContact?.ext372?.diving);
  const power = type === "smash" || type === "netKill";
  if (gameState.paused || document.hidden) return;
  syncVenue();
  const reaction = audience.hit(s, gameState.lastContact, gameState.timeNow, gameState.scoreYou, gameState.scoreCpu, carry);
  reaction.side = section(s.fromX);
  if (reaction.reaction) {
    wave = { at:gameState.timeNow, delay:0.10, side:reaction.side,
      duration:0.82, energy:0.22 + reaction.pressure * 0.35, kind:"rally" };
  }
  venue?.hit(reaction);
  const feel = impactOf(s);
  if (hitter === "you") {
    if (settings.touchPulse && !reducedMotion) pulse(feel.ms, feel.amplitude);
    if (!type.startsWith("serve") && settings.focusMode) {
      const tag = get("contactTag");
      tag.dataset.grade = s.quality;
      const grade = feel.weak ? "勉强" : feel.clean ? "完美" : "好球";
      tag.textContent = feel.label + " · " + grade;
      tagUntil = gameState.timeNow + 0.52;
    }
  }
  if (view3.impactFx && !reducedMotion && power && !get("speedPanel").hidden)
    get("spNow").animate?.([{ transform:"scale(1.17)", color:"#ffda74" }, { transform:"scale(1)" }], {duration:240});
}

function point(score) {
  const { winner, you, cpu } = score;
  const home = winner === "you";
  const call = lineReview(replay37.latest());
  const finish = rallyLog.finish(winner, gameState.timeNow);
  const m = pointMoment(WIN_SCORE, report.points, score, finish, audience.point(score), call, !settings.dynamicBreaks);
  // The match clock owns the break. Never change the rally, scoring or the next serve.
  gameState.pointHold = m.hold;
  story = { ...m, winner, fault: score.fault };
  skipPortrait = false;
  carry = m.saving || m.swing ? 1 : m.run >= 3 || m.reaction === "cheer" ? 0.65 : carry * 0.25;
  syncVenue();
  const first = home ? you : cpu, second = home ? cpu : you;
  const announce = !gameState.paused && !document.hidden && settings.scoreVoice &&
    canAnnounce() && soundSettings.soundOn;
  const side = section(call?.x ?? ball.x);
  const voiceAt = m.near ? 0.32 : m.extended || m.final ? 0.24 : 0;
  venue?.point({ ...m, side, voiceAt }, announce);
  const slate = get("pointSlate");
  view3.nearLine = !!call?.near;
  if (call?.near) {
    const card = get("lineLive");
    card.classList.toggle("on-left", call.x > 0.4);
    drawReview(card, call);
  }
  slate.dataset.stage = m.final ? "final" : m.key ? "key" : "point";
  get("airPhase").textContent = m.phase;
  get("airPhase").hidden = !view3.broadcast;
  pointAt = gameState.timeNow;
  wave = { at:pointAt, side, delay:m.delay, duration:m.hold, energy:m.energy, kind:m.reaction };
  const note = view3.broadcast && m.note ? m.note + " · " : "";
  get("pointTitle").textContent = m.title;
  get("pointScore").textContent = you + " ∶ " + cpu;
  get("pointContext").textContent = note;
  get("pointRuling").textContent = m.ruling + (m.count ? " · " + m.count + " 拍" : "");
  const skip = get("skipBreak");
  skip.hidden = !m.extended;
  skip.setAttribute("aria-label", m.final ? "跳过终场停留" : "提前进入下一分");
  slate.dataset.side = winner;
  slate.hidden = false;
  document.body.classList.add("point-live");
  pendingCall = null;
  if (announce) {
    if (voiceAt) pendingCall = { at:pointAt + voiceAt, first, second };
    else callScore(first, second);
  }
}

export function initLive(matchReport) {
  report = matchReport;
  option("dynamicBreaks", "分间节奏 · 自动", true, on => {
    get("dynamicBreaks").textContent = on ? "分间节奏 · 自动" : "分间节奏 · 固定";
  });
  get("skipBreak").onclick = () => {
    if (pointAt < 0 || gameState.paused || gameState.scenario || get("skipBreak").hidden ||
        !["pointEnd","over"].includes(gameState.state) || gameState.stateTimer <= 0) return;
    // Let the normal transition fire once on the next simulation step.
    skipPortrait = true;
    gameState.stateTimer = Math.min(gameState.stateTimer, 0.001);
    pendingCall = null;
    get("skipBreak").hidden = true;
  };
  initCrowdLevel();
  option("arenaLive", "球馆氛围", true, on => {
    soundSettings.arenaLive = on;
    get("crowdLevel").disabled = !on;
    syncMaster();
  });
  option("cameraLive", "正后运镜", true, on => { view3.liveLens = on && !reducedMotion; });
  option("impactFx", "触球特效", true, on => { view3.impactFx = on; });
  option("focusMode", "精简提示", true);
  option("broadcastLive", "赛事导播", true, on => { view3.broadcast = on; });
  option("replaySound", "慢放音效", true, on => { soundSettings.replaySound = on; });
  option("touchPulse", "击球震动", canPulse);
  option("scoreVoice", "裁判报分", true, on => { if (!on) stopCall(); });
  function checkOutput() {
    const reduced = reducedMotion ? "已减少动态" : "";
    view3.liveLens = settings.cameraLive && !reducedMotion;
    for (const [id, label, reason] of [
      ["touchPulse", "击球震动", canPulse ? reduced : "不支持"],
      ["impactFx", "触球特效", reduced],
      ["cameraLive", "正后运镜", reduced],
      ["scoreVoice", "裁判报分", !canAnnounce() ? "缺少本地中文语音" : soundSettings.soundOn ? "" : "比赛已静音"],
    ]) {
      const button = get(id);
      const enabled = !reason && settings[id];
      button.disabled = !!reason;
      button.textContent = reason ? label + " · " + reason : label;
      button.classList.toggle("on", enabled);
      button.setAttribute("aria-pressed", String(enabled));
    }
  }
  get("battleMenu").querySelector('[data-tab="visuals"]').addEventListener("click", checkOutput);
  window.speechSynthesis?.addEventListener("voiceschanged", checkOutput);
  window.addEventListener("courtvoicechange", checkOutput);
  motionPreference?.addEventListener?.("change", checkOutput);
  get("soundBtn").addEventListener("click", () => {
    if (!soundSettings.soundOn) stopCall();
    checkOutput();
  });
  get("battlePause").addEventListener("click", () => { pendingCall = null; stopCall(); });
  checkOutput();
  onMatchEvent("match:start", () => {
    skipPortrait = false;
    serve = null;
    openingUntil = gameState.timeNow + 2.4;
    introKey = "";
    reset();
    audience.reset();
    carry = 0;
    venue?.quiet();
  });
  onMatchEvent("shot", hit);
  onMatchEvent("point", point);
  onMatchEvent("match:end", () => { hidePoint(); venue?.quiet(2.65); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { pendingCall = null; stopCall(); venue?.quiet(); }
  });
  get("toggleHot").addEventListener("click", event => { event.currentTarget.dataset.chosen = "true"; });
  initialized = true;
}

export function updateLive() {
  if (!initialized) return;
  const { state, scenario, paused, timeNow } = gameState;
  syncVenue();
  venue?.move(player, opponent, timeNow);
  airServe();
  const live = !scenario && state !== "menu";
  view3.portrait = directBreak();
  document.body.classList.toggle("broadcast-portrait", !!view3.portrait);
  get("lineLive").hidden = !(live && !view3.portrait && !paused && view3.broadcast && view3.nearLine &&
    pointAt >= 0 && timeNow - pointAt >= 0.08 && (state === "pointEnd" || state === "over"));
  const rally = live && state === "rally";
  if (state === "over" && lastState !== "over" && live) get("serveTip").textContent = "";
  if (!live || state === "serveWait") {
    // Keep an active call through preparation, never through the serve.
    if (lastState !== state || pointAt >= 0) reset(live && state === "serveWait");
    if (!live) stopCall();
  }
  if (paused || document.hidden || !soundSettings.soundOn || !settings.scoreVoice) {
    pendingCall = null;
    stopCall();
  } else if (pendingCall && timeNow >= pendingCall.at) {
    callScore(pendingCall.first, pendingCall.second);
    pendingCall = null;
  }
  if (pointAt >= 0 && !get("skipBreak").hidden && !reducedMotion) {
    const remaining = Math.max(0, Math.ceil(40 * gameState.stateTimer / wave.duration));
    if (remaining !== wave.bar) {
      get("skipBreak").style.setProperty("--remaining", remaining / 40);
      wave.bar = remaining;
    }
  }
  const focus = live && settings.focusMode;
  view3.focus = focus;
  document.body.classList.toggle("focus-live", focus);
  const hints = get("toggleHot");
  if (!hints.dataset.chosen) {
    if (rally && focus && hints.getAttribute("aria-expanded") !== "false")
      hints.setAttribute("aria-expanded", "false");
    else if (!focus && hints.getAttribute("aria-expanded") === "false")
      hints.setAttribute("aria-expanded", "true");
  }
  lastState = state;
  const tag = get("contactTag");
  const hideTag = !focus || !rally || timeNow >= tagUntil;
  if (tag.hidden !== hideTag) tag.hidden = hideTag;
  if (rally && ball.visible && (!view3.theme || view3.theme === "B") && view3.W > view3.H) {
    const p = proj(ball.x, ball.y, ball.z);
    const arcade = view3.theme === "B";
    if (p.y < (arcade ? 99 : 72) && Math.abs(p.x - view3.W / 2) < (arcade ? 250 : Math.min(190, view3.W * 0.24)))
      clearAfter = timeNow + 0.14;
  }
  document.body.classList.toggle("ball-high", rally && timeNow < clearAfter);
  const active = live && settings.arenaLive && !reducedMotion && wave &&
    (rally || state === "pointEnd" || state === "over");
  const elapsed = active ? timeNow - wave.at : -1;
  reactCrowd(view3.arena?.crowdMesh, elapsed, wave);
  const age = active && !rally ? elapsed : -1;
  const light = view3.arena?.ribbonLight;
  if (light) {
    light.age.value = age >= 0 && age < 1 ? age : -1;
    light.home.value = gameState.server === "you";
  }
}
