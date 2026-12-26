import { profile } from "./profile.js";
import { motionConfig } from "../config/defaults.js";
import { gameState } from "../state.js";

// Scripted drills own their shot selection and positioning.
export function rookieMatch() {
  return profile.aiStrengthId === "rookie" && !gameState.scenario;
}

function totalPoints() {
  return gameState.scoreYou + gameState.scoreCpu;
}
function diffLevel() {
  return 1 + Math.floor((totalPoints() + Math.floor(gameState.rally / 2)) / 3);
}
function aiSpeedNow() {
  return motionConfig.params.aiSpeed;
} // 跑位对等：删局内+8%移速成长，AI 不再越打腿越快；难度成长只剩失误率一侧
function aiErrorNow() {
  return (
    Math.max(3, motionConfig.params.aiError - totalPoints() * 0.5) + Math.max(0, gameState.rally - 18) * 1.0
  );
} // 长回合疲劳失误来得更晚，多拍先打内容

export { aiErrorNow, aiSpeedNow, diffLevel };
