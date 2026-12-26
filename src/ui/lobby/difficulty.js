import { AI_STRENGTHS, applyAiProfile, profile } from "../../game/ai/profile.js";

const storageKey = "star.ai.strength";
const hints = {
  rookie: "反应较慢，适合练习发球和接球",
  amateur: "留有回位时间，试试连续对拉",
  standard: "攻守均衡，适合日常对局",
  expert: "回球更稳，试着调动对手",
  pro: "反应最快，留意每一拍的落点",
};

export function syncDifficulty() {
  const active = profile.aiStrengthId;
  const name = AI_STRENGTHS[active].name;
  document.getElementById("levelName").textContent = name;
  document.getElementById("resultDifficulty").textContent = name;
  document.getElementById("pauseDifficulty").textContent = "AI · " + name;
  for (const button of document.querySelectorAll("#difficultyList button")) {
    button.setAttribute("aria-pressed", String(button.dataset.level === active));
  }
}

export function initDifficulty() {
  const list = document.getElementById("difficultyList");
  for (const [id, level] of Object.entries(AI_STRENGTHS)) {
    const button = document.createElement("button");
    button.dataset.level = id;
    button.append(level.name);
    const hint = document.createElement("small");
    hint.textContent = hints[id];
    button.append(hint);
    button.onclick = () => {
      applyAiProfile(profile.aiStyleId, id);
      try {
        localStorage.setItem(storageKey, id);
      } catch {
        // Private browsing can restrict storage. Keep the choice for this session.
      }
      document.getElementById("lobbyDialog").close();
    };
    list.append(button);
  }
  // The training panel has loaded the active style and its weights by this point.
  let saved;
  try {
    saved = localStorage.getItem(storageKey);
  } catch {
    // Keep the game's default strength.
  }
  if (saved && Object.hasOwn(AI_STRENGTHS, saved)) applyAiProfile(profile.aiStyleId, saved);
  else applyAiProfile(profile.aiStyleId, "standard");
}
