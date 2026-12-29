import { onMatchEvent } from "../../game/events.js";
import { replay37 } from "../battle/replay.js";
import { initReport } from "./report.js";
import { WIN_SCORE } from "../../game/config/defaults.js";
import { beginServe } from "../../game/match.js";
import { gameState } from "../../game/state.js";
import { burst } from "../../render/effects.js";
import { showBanner, updateHud } from "../battle/hud.js";
import { el } from "../components/elements.js";

function showGameOver() {
  var won = gameState.scoreYou >= WIN_SCORE;
  var adBtn = document.getElementById("adBtn"),
    adNote = document.getElementById("adNote");
  if (!won && !gameState.revived) {
    adBtn.textContent = "模拟广告复活（占位）";
    adBtn.hidden = false;
    adNote.textContent = "占位：正式版看激励视频后以 6:6 复活续打";
  } else if (won) {
    adBtn.textContent = "模拟广告加分（占位）";
    adBtn.hidden = false;
    adNote.textContent =
      "占位：正式版看激励视频后结算额外奖励" +
      (gameState.bonusStars ? "（已领 " + gameState.bonusStars + " 颗星）" : "");
  } else {
    adBtn.hidden = true;
    adNote.textContent = "复活次数已用完";
  }
  el.overOverlay.hidden = false;
}

var adBusy = false;

function initResult(report) {
  const renderReport = initReport(report);
  onMatchEvent("match:end", (score) => {
    renderReport(score);
    showGameOver();
    // The report is ready underneath the modal, including for immediate skips.
    replay37.playMatchHighlight(score);
  });
  document.getElementById("adBtn").addEventListener("click", function () {
    if (adBusy) return;
    adBusy = true;
    var adBtn = this,
      adNote = document.getElementById("adNote");
    var won = gameState.scoreYou >= WIN_SCORE,
      n = 3;
    adBtn.disabled = true;
    adNote.textContent = "模拟广告播放中… " + n + "（未接真实广告）";
    var iv = setInterval(function () {
      n--;
      if (n > 0) {
        adNote.textContent = "模拟广告播放中… " + n + "（未接真实广告）";
        return;
      }
      clearInterval(iv);
      adBusy = false;
      adBtn.disabled = false;
      if (!won && !gameState.revived) {
        gameState.revived = true;
        gameState.scoreYou = WIN_SCORE - 1;
        gameState.scoreCpu = Math.min(gameState.scoreCpu, WIN_SCORE - 1);
        gameState.server = "you";
        el.overOverlay.hidden = true;
        showBanner("复活！6:6 决胜", "#8dffb0");
        beginServe();
        updateHud();
      } else if (won) {
        gameState.bonusStars++;
        adNote.textContent =
          "占位结算：+1 颗星（共 " + gameState.bonusStars + " 颗）。正式版这里发真实奖励。";
        burst(0, 0, 2.2, "#ffd23f", 24, 260);
      }
    }, 650);
  });
}
export { initResult };
