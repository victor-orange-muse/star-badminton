import { gameState } from "../../game/state.js";
import { setCamOpen } from "../settings/camera.js";

export function initPause(clearMovement) {
  const menu = document.getElementById("battleMenu");
  let wasPaused = false;

  document.getElementById("battlePause").onclick = () => {
    wasPaused = gameState.paused;
    gameState.paused = true;
    clearMovement();
    menu.showModal();
    menu.scrollTop = 0;
  };

  function resume() {
    setCamOpen(false);
    menu.close();
    gameState.paused = wasPaused;
  }

  document.getElementById("resumeBattle").onclick = resume;
  menu.oncancel = (event) => {
    event.preventDefault();
    resume();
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
