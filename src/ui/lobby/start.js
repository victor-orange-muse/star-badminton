import { ensureAudio } from "../../audio/sound.js";
import { startMatch } from "../../game/match.js";

/* ============ 按钮与面板 ============ */

function initStart() {
  document.getElementById("startBtn").addEventListener("click", function () {
    ensureAudio();
    startMatch();
  });
  document.getElementById("againBtn").addEventListener("click", function () {
    ensureAudio();
    startMatch();
  });
  document.getElementById("restartBtn").addEventListener("click", function () {
    ensureAudio();
    startMatch();
  });
}
export { initStart };
