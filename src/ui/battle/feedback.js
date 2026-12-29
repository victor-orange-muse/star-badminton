import { WIN_SCORE } from "../../game/config/defaults.js";
import { gameState, trail } from "../../game/state.js";
import { onMatchEvent } from "../../game/events.js";
import { reducedMotion } from "../../render/state.js";
import { el } from "../components/elements.js";

const hud = document.querySelector(".hud");

export function initFeedback() {
  for (const [id, key, label] of [
    ["speedBtn", "speedOn", "初速仪表"],
    ["trailBtn", "trailOn", "飞行拖尾"],
    ["shuttleBtn", "shuttleAssist", "球体增强"],
    ["landingBtn", "landingOn", "落点预判"],
  ]) {
    const button = document.getElementById(id);
    const storage = "star.visual." + key;
    function sync() {
      const enabled = gameState[key];
      button.classList.toggle("on", enabled);
      button.setAttribute("aria-pressed", String(enabled));
      button.textContent = label;
      if (id === "speedBtn") document.getElementById("speedPanel").hidden = !enabled;
    }
    try {
      gameState[key] = localStorage.getItem(storage) !== "false";
    } catch {
      /* use defaults */
    }
    sync();
    button.onclick = () => {
      gameState[key] = !gameState[key];
      if (!gameState.trailOn) trail.length = 0;
      sync();
      try {
        localStorage.setItem(storage, String(gameState[key]));
      } catch {
        /* session only */
      }
    };
  }
  onMatchEvent("point", ({ winner }) => {
    if (reducedMotion) return;
    const score = winner === "you" ? el.scoreYou : el.scoreCpu;
    score.animate?.(
      [{ transform: "scale(1)" }, { transform: "scale(1.45)", color: "#fff" }, { transform: "scale(1)" }],
      { duration: 440 },
    );
  });
}

export function updateFeedback() {
  const { scoreYou, scoreCpu, server, scenario } = gameState;
  const high = Math.max(scoreYou, scoreCpu);
  const matchPoint = !scenario && high === WIN_SCORE - 1;
  const label = scenario
    ? "练习模式"
    : high >= WIN_SCORE ? "本局结束"
    : matchPoint
      ? scoreYou === scoreCpu
        ? "双赛点"
        : scoreYou > scoreCpu
          ? "我方赛点"
          : "AI 赛点"
      : hud.dataset.round || "抢 " + WIN_SCORE + " 分";
  if (el.matchGoal.textContent !== label) el.matchGoal.textContent = label;
  el.matchGoal.classList.toggle("match-point", matchPoint);
  const serving = !scenario && high < WIN_SCORE ? server : "";
  if (hud.dataset.server !== serving) hud.dataset.server = serving;
}
