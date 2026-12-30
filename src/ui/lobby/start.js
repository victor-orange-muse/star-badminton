import { initTour } from "./tour.js";
import { initRecords } from "./records.js";
import { onMatchEvent } from "../../game/events.js";
import { drills } from "../result/pointArchive.js";
import { replay37 } from "../battle/replay.js";
import { updateHud } from "../battle/hud.js";
import { ensureAudio, soundSettings } from "../../audio/sound.js";
import { launchScenario } from "../../dev/scenarios.js";
import { clearAtkInput } from "../../game/actions.js";
import { resetPositions, startMatch } from "../../game/match.js";
import { resetStep36 } from "../../game/movement.js";
import { ball, gameState, input, player } from "../../game/state.js";
import { resetPointers } from "../../input/controls.js";
import { clear26, resetTouchStep } from "../../input/shotPad.js";
import { arrows26 } from "../../input/axis.js";
import { initBattleScreen, enterBattleScreen, leaveBattleScreen } from "../../platform/battleScreen.ts";
import { initPause } from "../battle/pause.js";
import { setCamOpen } from "../settings/camera.js";

const get = (id) => document.getElementById(id);

function syncSound() {
  const enabled = soundSettings.soundOn;
  get("lobbySound").setAttribute("aria-pressed", String(enabled));
  get("lobbySound").title = enabled ? "关闭音效" : "开启音效";
}

function clearMovement() {
  arrows26.clear();
  input.keys = {};
  resetPointers();
  resetTouchStep();
  resetStep36(player);
  clear26();
  clearAtkInput();
}

function returnHome() {
  leaveBattleScreen();
  replay37.clearMatch();
  clearMovement();
  resetPositions();
  Object.assign(gameState, {
    state: "menu",
    paused: false,
    scenario: null,
    shot: null,
    pendingHit: null,
    serveInfo: null,
    stateTimer: 0,
    scoreYou: 0,
    scoreCpu: 0,
    lastShot: null,
    prevShot: null,
    timeScale: 1,
  });
  document.querySelectorAll("[data-drill]").forEach((b) => b.classList.remove("active"));
  get("overOverlay").hidden = true;
  get("menuOverlay").hidden = false;
  get("menuOverlay").scrollTop = 0;
  get("tip34").hidden = true;
  setCamOpen(false);
  syncSound();
  window.scrollTo(0, 0);
}

function initStart(matchReport) {
  initPause(clearMovement);
  initBattleScreen();
  const dialog = get("lobbyDialog");
  const open = (id, title) => {
    for (const panel of dialog.querySelectorAll("section")) panel.hidden = panel.id !== id;
    get("lobbyDialogTitle").textContent = title;
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  initRecords(open);
  get("openDifficulty").onclick = () => {
    open("difficultyList", "选择 AI 难度");
    dialog.querySelector('#difficultyList [aria-pressed="true"]').focus();
  };
  get("openHelp").onclick = () => open("lobbyHelp", "玩法说明");
  get("openPractice").onclick = () => open("practiceList", "专项训练");
  get("dismissLobbyDialog").onclick = get("cancelLeave").onclick = () => dialog.close();
  syncSound();
  get("lobbySound").onclick = () => {
    get("soundBtn").click();
    syncSound();
  };
  function play(checkpoint, enter) {
    ensureAudio();
    clearMovement();
    startMatch(checkpoint);
    if (enter) enterBattleScreen();
    window.scrollTo(0, 0);
  }
  const tour = initTour(matchReport, checkpoint => play(checkpoint, true), home);
  function home() {
    tour.leave();
    returnHome();
  }
  for (const id of ["startBtn", "againBtn", "restartBtn"]) {
    get(id).onclick = () => {
      if (id === "againBtn" && tour.afterMatch()) return;
      play(null, id === "startBtn");
    };
  }
  function practice(id, hint) {
    ensureAudio();
    clearMovement();
    gameState.paused = false;
    setCamOpen(false);
    document.querySelectorAll("[data-drill]").forEach((b) => b.classList.toggle("active", b.dataset.drill === id));
    launchScenario(id);
    get("feedback").textContent = hint;
    get("numbers").textContent = "";
    window.scrollTo(0, 0);
  }
  for (const button of dialog.querySelectorAll("[data-practice]")) {
    button.onclick = () => {
      dialog.close();
      practice(button.dataset.practice, button.querySelector("small").textContent);
      enterBattleScreen();
    };
  }

  // Keep the rendered report, selection and recorded clips in place during practice.
  const back = get("courtHome");
  const report = get("overOverlay");
  let completed = null;
  function clearReturn() {
    completed = null;
    back.closest(".hud").classList.remove("report-practice");
    back.textContent = "大厅";
    back.removeAttribute("aria-label");
  }
  onMatchEvent("match:start", clearReturn);
  for (const button of [get("practicePoint"), get("practice37")]) {
    button.onclick = () => {
      const id = button.dataset.drillTarget;
      if (!drills[id] || report.hidden || gameState.state !== "over") return;
      if (get("point37").open) get("point37").close();
      const keys = [
        "scoreYou", "scoreCpu", "server", "rally", "bestRally", "lastShot", "prevShot",
        "lastPointReason", "lastVerdict", "lastReason", "lastContact", "lastServe", "timeScale",
      ];
      completed = {
        state: Object.fromEntries(keys.map((key) => [key, gameState[key]])),
        scroll: report.scrollTop,
      };
      back.closest(".hud").classList.add("report-practice");
      back.textContent = "战报";
      back.setAttribute("aria-label", "返回本局战报");
      practice(id, drills[id].hint);
    };
  }
  function returnToReport() {
    clearMovement();
    replay37.reset();
    resetPositions();
    Object.assign(gameState, completed.state, {
      state: "over", stateTimer: 0, scenario: null, shot: null, serveInfo: null,
      pendingHit: null, paused: false, stepOnce: false,
    });
    ball.visible = false;
    get("tip34").hidden = true;
    get("feedback").textContent = get("serveTip").textContent = "";
    document.querySelectorAll("[data-drill].active").forEach((b) => b.classList.remove("active"));
    updateHud();
    report.hidden = false;
    report.scrollTop = completed.scroll;
    get("pointStrip").querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    clearReturn();
  }
  let resume = false;
  back.onclick = () => {
    if (completed) return returnToReport();
    if (gameState.scenario || gameState.state === "over") return home();
    clearMovement();
    resume = !gameState.paused;
    gameState.paused = true;
    open("leaveMatch", "返回大厅？");
  };
  get("resultHome").onclick = home;
  get("confirmLeave").onclick = () => {
    resume = false;
    dialog.close();
    home();
  };
  dialog.onclose = () => {
    if (resume) gameState.paused = false;
    resume = false;
  };
  // Keep dialog keys and focused buttons out of the court's keyboard handlers.
  for (const type of ["keydown", "keyup"]) {
    window.addEventListener(
      type,
      (event) => {
        if (get("point37").open || get("tourShow").open) return;
        if (
          dialog.open || get("battleMenu").open || get("tour").open ||
          (!get("menuOverlay").hidden && (event.key !== " " || get("menuOverlay").contains(event.target)))
        ) {
          event.stopImmediatePropagation();
        }
      },
      true,
    );
  }
}
export { initStart, returnHome };
