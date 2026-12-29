import { entrants, field, placement, stages } from "../../game/tour.js";
import { AI_STYLES, AI_STRENGTHS } from "../../game/ai/profile.js";
import { gameState } from "../../game/state.js";
import { WIN_SCORE } from "../../game/config/defaults.js";

const get = id => document.getElementById(id);
const tips = {
  pureRally: "前后场交替调动，等对方回球变浅再进攻",
  netAttack: "挑球尽量送到底线，减少对方网前扑杀的机会",
  counter: "先用吊球拉开空当，杀球后注意跟进",
  speedPress: "来不及回位时，用高远球争取时间",
  rallyAttack: "留意后场突击，回中后准备接杀",
};

// Both losing semifinalists share the same placement. They never play a bronze match.
export function awards(tour) {
  const finalists = field(tour, 2);
  const champion = field(tour, 3)[0];
  const silver = finalists.find(id => id !== champion);
  const semis = field(tour, 1).filter(id => !finalists.includes(id));
  const [a, b] = tour.rounds[2][0];
  return { champion, silver, semis, winningScore: Math.max(a, b), losingScore: Math.min(a, b) };
}

export function initCeremony() {
  const dialog = get("tourShow");
  const skip = get("skipShow");
  const progress = get("showTimer");
  let timer, restorePause;

  function dismiss() {
    clearTimeout(timer);
    if (restorePause !== undefined) {
      gameState.paused = restorePause;
      restorePause = undefined;
    }
    dialog.close();
  }
  skip.onclick = dismiss;
  dialog.oncancel = event => {
    event.preventDefault();
    dismiss();
  };
  dialog.onkeyup = event => event.stopPropagation();
  dialog.onkeydown = event => {
    event.stopPropagation();
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) dismiss();
    }
  };

  function show(mode, heading, hint, duration = 0) {
    dialog.dataset.mode = mode;
    get("showHeading").textContent = heading;
    get("showHint").textContent = hint;
    skip.textContent = mode === "intro" ? "跳过" : "返回签表";
    dialog.showModal();
    dialog.scrollTop = 0;
    if (duration) {
      progress.style.animationDuration = duration + "ms";
      timer = setTimeout(dismiss, duration);
    }
  }

  function intro(tour) {
    if (tour.checkpoint) return;
    const stage = stages[tour.rounds.length];
    const rival = entrants[field(tour)[1]];
    get("showRival").textContent = rival.name;
    get("showStyle").textContent = AI_STYLES[rival.style].name;
    get("showScheme").textContent = get("schemeName").textContent + "模式";
    get("showLevel").textContent = AI_STRENGTHS[tour.level].name + "组  ·  抢 " + WIN_SCORE + " 分";
    restorePause = gameState.paused;
    gameState.paused = true;
    show("intro", "星星国际公开赛　" + stage, tips[rival.style], 3800);
  }

  function ceremony(tour) {
    const { champion, silver, semis, winningScore, losingScore } = awards(tour);
    get("showChampion").textContent = champion === 0 ? "你夺冠了！" : "冠军　" + entrants[champion].name;
    get("showSilver").textContent = "亚军　" + entrants[silver].name;
    get("showScore").textContent = "决赛　" + winningScore + " ∶ " + losingScore;
    get("showSemi").textContent = "四强　" + semis.map(id => entrants[id].name).join("、");
    show("awards", "星星国际公开赛　颁奖典礼",
      "你的成绩　" + placement(tour) + "　·　累计夺冠 " + tour.titles + " 次", 6000);
  }

  function roster(tour) {
    const grid = get("showRoster");
    grid.replaceChildren();
    const upcoming = tour.rounds.length < stages.length ? field(tour)[1] : null;
    const winners = tour.rounds.map((_, i) => field(tour, i + 1));
    for (const id of tour.draw) {
      const { name, style } = entrants[id];
      const row = document.createElement("article");
      const title = document.createElement("h3");
      const tag = document.createElement("span");
      const desc = document.createElement("p");
      if (id === upcoming) {
        row.className = "upcoming";
        title.textContent = name + " · 本轮对手";
      } else {
        const out = winners.findIndex(players => !players.includes(id));
        const status = out >= 0 ? ["八强", "四强", "亚军"][out]
          : winners.length === stages.length ? "冠军" : winners.length ? "晋级" + stages[winners.length] : "";
        title.textContent = status ? name + " · " + status : name;
      }
      tag.textContent = id === 0 ? get("schemeName").textContent : AI_STYLES[style].name;
      desc.textContent = id === 0 ? "先得 " + WIN_SCORE + " 分获胜，连胜三场夺冠" : tips[style];
      row.append(title, tag, desc);
      grid.append(row);
    }
    show("roster", "参赛选手", AI_STRENGTHS[tour.level].name + "组　·　应对建议");
  }

  return { intro, ceremony, roster };
}
