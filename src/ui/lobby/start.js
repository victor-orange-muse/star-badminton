import { ensureAudio, soundSettings } from "../../audio/sound.js";
import { launchScenario } from "../../dev/scenarios.js";
import { clearAtkInput } from "../../game/actions.js";
import { resetPositions, startMatch } from "../../game/match.js";
import { resetStep36 } from "../../game/movement.js";
import { gameState, input, player } from "../../game/state.js";
import { resetPointers } from "../../input/controls.js";
import { clear26, resetTouchStep } from "../../input/shotPad.js";
import { arrows26 } from "../../input/axis.js";
import { initBattleScreen, enterBattleScreen, leaveBattleScreen } from "../../platform/battleScreen.js";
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

function initStart() {
  initPause(clearMovement);
  initBattleScreen();
  const dialog = get("lobbyDialog");
  const open = (id, title) => {
    for (const panel of dialog.querySelectorAll("section")) panel.hidden = panel.id !== id;
    get("lobbyDialogTitle").textContent = title;
    dialog.showModal();
  };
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
  for (const id of ["startBtn", "againBtn", "restartBtn"]) {
    get(id).onclick = () => {
      ensureAudio();
      clearMovement();
      startMatch();
      if (id === "startBtn") enterBattleScreen();
      window.scrollTo(0, 0);
    };
  }
  for (const button of dialog.querySelectorAll("[data-practice]")) {
    button.onclick = () => {
      const id = button.dataset.practice;
      dialog.close();
      ensureAudio();
      clearMovement();
      gameState.paused = false;
      setCamOpen(false);
      document
        .querySelectorAll("[data-drill]")
        .forEach((b) => b.classList.toggle("active", b.dataset.drill === id));
      launchScenario(id);
      enterBattleScreen();
      get("feedback").textContent = button.querySelector("small").textContent;
      get("numbers").textContent = "";
      window.scrollTo(0, 0);
    };
  }
  let resume = false;
  get("courtHome").onclick = () => {
    if (gameState.scenario || gameState.state === "over") return returnHome();
    clearMovement();
    resume = !gameState.paused;
    gameState.paused = true;
    open("leaveMatch", "返回大厅？");
  };
  get("resultHome").onclick = returnHome;
  get("confirmLeave").onclick = () => {
    resume = false;
    dialog.close();
    returnHome();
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
        if (
          dialog.open || get("battleMenu").open ||
          (!get("menuOverlay").hidden && (event.key !== " " || get("menuOverlay").contains(event.target)))
        ) {
          event.stopImmediatePropagation();
        }
      },
      true,
    );
  }
}
export { initStart };
