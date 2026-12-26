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
      document.hidden &&
      !gameState.paused &&
      !document.querySelector("dialog[open]") &&
      ["serveWait", "rally", "pointEnd"].includes(gameState.state)
    ) {
      document.getElementById("battlePause").click();
    }
  });

  document.getElementById("battlePause").onclick = () => {
    wasPaused = gameState.paused;
    gameState.paused = true;
    clearMovement();
    menu.showModal();
    menu.scrollTop = 0;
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
