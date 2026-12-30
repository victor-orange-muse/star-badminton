import { replay37 } from "./replay.js";
import { initMotion38 } from "../../render/studio38.js";
import { initKeyLayout } from "../settings/keyLayout.js";
import { gameState } from "../../game/state.js";
import { setCamOpen } from "../settings/camera.js";

export function initPause(clearMovement) {
  const menu = document.getElementById("battleMenu");
  let wasPaused = false;
  initKeyLayout(menu);
  initMotion38();
  const hot = document.getElementById("toggleHot");
  hot.onclick = () => hot.setAttribute("aria-expanded", String(hot.getAttribute("aria-expanded") !== "true"));
  document.addEventListener("visibilitychange", () => {
    if (
      !gameState.lan && document.hidden &&
      !gameState.paused &&
      !document.querySelector("dialog[open]") &&
      ["serveWait", "rally", "pointEnd"].includes(gameState.state)
    ) {
      document.getElementById("battlePause").click();
    }
  });

  const get = (id) => document.getElementById(id);
  const tabs = menu.querySelectorAll("[data-tab]");
  function select(tab) {
    for (const button of tabs)
      button.setAttribute("aria-pressed", String(button.dataset.tab === tab));
    for (const panel of menu.querySelectorAll("[data-pane]")) panel.hidden = panel.dataset.pane !== tab;
    get("camPanel").hidden = tab !== "match";
    menu.scrollTop = 0;
  }
  for (const button of tabs) button.onclick = () => select(button.dataset.tab);
  function open(lobby, tab) {
    wasPaused = gameState.paused;
    gameState.paused = true;
    clearMovement();
    menu.classList.toggle("from-lobby", lobby);
    menu.classList.toggle("training", !lobby && !!gameState.scenario);
    get("menuTitle").textContent = lobby ? "游戏设置" : gameState.scenario ? "训练暂停" : "比赛暂停";
    get("resumeBattle").textContent = lobby ? "完成" : "继续比赛";
    get("pauseHome").textContent = get("courtHome").closest(".hud").classList.contains("report-practice") ? "返回战报" : "返回大厅";
    get("pauseReplay").disabled = !replay37.hasRecent();
    select(tab);
    menu.showModal();
    menu.scrollTop = 0;
  }
  get("openSettings").onclick = get("openScheme").onclick = () => open(true, "controls");
  get("battlePause").onclick = () => open(false, "match");
  get("pauseHome").onclick = () => {
    resume();
    get("courtHome").click();
  };

  document.getElementById("openView").onclick = () => {
    document.getElementById("battlePause").click();
    setCamOpen(true);
  };

  function resume() {
    setCamOpen(false);
    menu.close();
    gameState.paused = wasPaused;
  }

  document.getElementById("resumeBattle").onclick = resume;
  menu.oncancel = (event) => {
    event.preventDefault();
    if (menu.classList.contains("viewing")) document.getElementById("cancelView").click();
    else if (menu.classList.contains("editing")) document.getElementById("cancelKeys").click();
    else resume();
  };
  // Restore the original pause state before another dialog captures it.
  menu.addEventListener(
    "click",
    (event) => {
      if (event.target.closest("#restartBtn, #lab button:not(#bet32)")) resume();
    },
    true,
  );
}
