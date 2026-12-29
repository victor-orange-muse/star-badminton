import { onMatchEvent } from "../../game/events.js";
import { drawReview, lineReview } from "../../render/lineReview.js";
import { replay37 } from "./replay.js";
import { createAudience } from "../../audio/reactions.js";
import { gameState, ball, player, cpu as opponent } from "../../game/state.js";
import { WIN_SCORE } from "../../game/config/defaults.js";
import { motionPreference, reducedMotion, view3 } from "../../render/state.js";
import { proj } from "../../render/camera.js";
import { reactCrowd } from "../../render/environment/crowd.js";
import { readPreference, savePreference } from "../settings/preferences.js";
import { impactOf } from "../../impact.js";
import { soundSettings, syncMaster, venue } from "../../audio/sound.js";
import { callScore, canAnnounce, canPulse, pulse, stopCall } from "./call.js";

const get = id => document.getElementById(id);
const settings = {};
const audience = createAudience(WIN_SCORE);
let crowdLevel = 0.8;
let openingUntil = 0;
let introKey = "";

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
  venue.setPhase(playing ? state : "", crowdLevel);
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
let strokes = 0, pointAt = -1, tagUntil = 0, cheer = 0;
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
  pointAt = -1;
  view3.nearLine = false;
  get("lineLive").hidden = true;
  get("pointSlate").hidden = true;
  document.body.classList.remove("point-live");
  if (!keepCall) stopCall();
}

function reset(keepCall = false) {
  hidePoint(keepCall);
  strokes = tagUntil = cheer = clearAfter = 0;
  get("contactTag").hidden = true;
  document.body.classList.remove("ball-high");
}

function hit({ hitter, type }) {
  get("airIntro").hidden = true;
  const s = gameState.shot;
  if (!s) return;
  if (type.startsWith("serve")) reset();
  strokes++;
  const power = type === "smash" || type === "netKill";
  if (gameState.paused || document.hidden) return;
  syncVenue();
  const reaction = audience.hit(s, gameState.lastContact, gameState.timeNow, gameState.scoreYou, gameState.scoreCpu);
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

function point({ winner, you, cpu, fault }) {
  const home = winner === "you";
  const finale = audience.point({ you, cpu, fault });
  syncVenue();
  venue?.point(finale, settings.scoreVoice && canAnnounce());
  const first = home ? you : cpu, second = home ? cpu : you;
  const final = first === WIN_SCORE;
  const shot = gameState.lastShot;
  const title = final ? (home ? "本局获胜" : "本局告负")
    : first === second && first === WIN_SCORE - 1 ? "双赛点"
    : first === second ? (home ? "追平比分" : "对手追平")
    : first === WIN_SCORE - 1 ? (home ? "我方赛点" : "对手赛点")
    : home ? "我方得分" : "对手得分";
  const ruling = fault ? (home ? "对手" : "我方") + (fault === "net" ? "下网" : "出界")
    : shot?.type === "smash" ? "杀球得分" : shot?.type === "netKill" ? "网前扑杀" : "界内落地";
  const slate = get("pointSlate");
  const call = lineReview(replay37.latest());
  view3.nearLine = !!call?.near;
  if (call?.near) {
    const card = get("lineLive");
    card.classList.toggle("on-left", call.x > 0.4);
    drawReview(card, call);
  }
  const key = first === WIN_SCORE - 1 || second === WIN_SCORE - 1;
  slate.dataset.stage = final ? "final" : key ? "key" : "point";
  get("airPhase").textContent = final ? "终场" : key ? "赛点" : "第 " + (you + cpu) + " 分";
  get("airPhase").hidden = !view3.broadcast;
  pointAt = gameState.timeNow;
  cheer = finale.reaction === "sigh" ? 0.05 : finale.energy;
  get("pointTitle").textContent = title;
  get("pointScore").textContent = you + " ∶ " + cpu;
  get("pointDetail").textContent = ruling + (strokes ? " · " + strokes + " 拍" : "");
  slate.dataset.side = winner;
  slate.hidden = false;
  document.body.classList.add("point-live");
  if (!gameState.paused && !document.hidden && settings.scoreVoice && soundSettings.soundOn)
    callScore(first, second);
}

export function initLive() {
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
  get("battlePause").addEventListener("click", stopCall);
  checkOutput();
  onMatchEvent("match:start", () => {
    openingUntil = gameState.timeNow + 2.4;
    introKey = "";
    reset();
    audience.reset();
    venue?.quiet();
  });
  onMatchEvent("shot", hit);
  onMatchEvent("point", point);
  onMatchEvent("match:end", () => { hidePoint(); venue?.quiet(2.65); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { stopCall(); venue?.quiet(); }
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
  get("lineLive").hidden = !(live && !paused && view3.broadcast && view3.nearLine &&
    pointAt >= 0 && timeNow - pointAt >= 0.08 && (state === "pointEnd" || state === "over"));
  const rally = live && state === "rally";
  if (state === "over" && lastState !== "over" && live) get("serveTip").textContent = "";
  if (!live || state === "serveWait") {
    // The point ribbon lasts 1.05 s. Let a slow local voice finish during
    // serve preparation, but stop it immediately on serve, pause or exit.
    if (lastState !== state || pointAt >= 0) reset(live && state === "serveWait");
    if (!live) stopCall();
  }
  if (paused || !soundSettings.soundOn) stopCall();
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
  const celebrate = live && settings.arenaLive && !reducedMotion && pointAt >= 0 &&
    (state === "pointEnd" || state === "over");
  const age = celebrate ? timeNow - pointAt : -1;
  reactCrowd(view3.arena?.crowdMesh, age, cheer);
  const light = view3.arena?.ribbonLight;
  if (light) {
    light.age.value = age >= 0 && age < 1 ? age : -1;
    light.home.value = gameState.server === "you";
  }
}
