import { entrants, field, finishRound, newTour, placement, stages, validTour } from "../../game/tour.js";
import { AI_STYLES, AI_STRENGTHS, applyAiProfile, profile } from "../../game/ai/profile.js";
import { initCeremony } from "./ceremony.js";
import { replay37 } from "../battle/replay.js";
import { WIN_SCORE } from "../../game/config/defaults.js";
import { onMatchEvent } from "../../game/events.js";

const key = "star.open.v1";
const get = id => document.getElementById(id);

function renderDraw(tour) {
  const draw = get("tourDraw");
  draw.replaceChildren();
  stages.forEach((stage, round) => {
    const lane = document.createElement("section");
    const heading = document.createElement("h4");
    heading.textContent = stage;
    lane.append(heading);
    const players = field(tour, round);
    const scores = tour.rounds[round];
    for (let i = 0; i < entrants.length / 2 ** round; i += 2) {
      const slot = document.createElement("div");
      const match = document.createElement("div");
      match.className = "tour-match";
      const pair = scores?.[i / 2];
      if (players[i] === 0 && !pair) {
        match.classList.add("current");
        match.setAttribute("aria-current", "step");
      }
      for (const side of [0, 1]) {
        const id = players[i + side];
        const row = document.createElement("div");
        row.textContent = entrants[id]?.name ?? "待定";
        if (id === 0) row.classList.add("me");
        if (id == null) row.classList.add("unknown");
        if (pair || (tour.checkpoint && !scores && players[i] === 0)) {
          const n = document.createElement("b");
          const point = tour.checkpoint?.points.at(-1);
          n.textContent = pair ? pair[side] : side ? point.cpu : point.you;
          row.append(n);
          if (pair?.[side] === WIN_SCORE) row.classList.add("won");
        }
        match.append(row);
      }
      slot.append(match);
      lane.append(slot);
    }
    draw.append(lane);
  });
}

export function initTour(report, play, home) {
  const dialog = get("tour");
  const show = initCeremony();
  const confirm = get("tourConfirm");
  const hud = get("courtOpponent").closest(".hud");
  const leaveText = get("leaveMatch").querySelector("p");
  const originalText = leaveText.textContent;
  // Retain one best exchange per stage in this session, never serialize motion frames.
  const reel = [];
  get("tourReel").onclick = () => replay37.playReel(reel);
  let tour = null, draft = null, active = null, stored = true, titles = 0;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (validTour(saved)) tour = saved;
    if (Number.isSafeInteger(saved?.titles) && saved.titles >= 0) titles = saved.titles;
  } catch { stored = false; }

  function badge() {
    get("tourBadge").textContent = !tour ? "报名" : tour.rounds.length === stages.length
      ? placement(tour) : tour.checkpoint || tour.rounds.length ? "继续" : "已报名";
  }
  badge();

  function save() {
    badge();
    try {
      localStorage.setItem(key, JSON.stringify(tour || { titles }));
      stored = true;
    } catch { stored = false; }
  }

  function render() {
    const t = draft || tour;
    const round = t.rounds.length;
    const done = round === stages.length;
    const opponent = entrants[field(t)[done ? 0 : 1]];
    const point = t.checkpoint?.points.at(-1);
    const difficulty = AI_STRENGTHS[t.level].name;
    dialog.classList.toggle("champion", done && placement(t) === "冠军");
    get("tourTitles").textContent = "夺冠 " + t.titles + " 次";
    get("tourStage").textContent = done ? "本届" + placement(t) : stages[round] + "　·　" + difficulty;
    get("tourRival").textContent = done ? (opponent === entrants[0] ? "恭喜夺冠！" : "冠军　" + opponent.name)
      : "你　VS　" + opponent.name;
    get("tourInfo").textContent = done ? difficulty + "组　·　" + tourWins(t) + " 胜"
      : AI_STYLES[opponent.style].name + "　·　" + (point ? point.you + " ∶ " + point.cpu : "抢 " + WIN_SCORE + " 分");
    get("tourPlay").textContent = done ? "下一届" : point ? "继续比赛" : draft ? "报名参赛" : "开始" + stages[round];
    get("tourMedals").hidden = !done;
    get("tourReel").hidden = !!draft || !reel.length;
    get("tourReel").textContent = "▷ 本届集锦 · " + reel.length;
    get("tourRetire").hidden = done || !!draft;
    get("tourNote").textContent = !stored ? "本机存储不可用，进度仅在本次游戏内保留。"
      : draft ? "8 人单败淘汰 · 连胜 3 场夺冠 · 报名后锁定大厅难度"
      : done ? "本届赛事已结束 · 其他场次由系统模拟" : "每分自动保存 · 退出后从下一分继续";
    renderDraw(t);
  }

  function tourWins(t) {
    return t.rounds.filter((_, i) => field(t, i + 1)[0] === 0).length;
  }
  function open() {
    draft = tour ? null : newTour(profile.aiStrengthId, titles);
    confirm.hidden = true;
    render();
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  get("openTour").onclick = open;
  get("tourPlayers").onclick = () => show.roster(draft || tour);
  get("tourMedals").onclick = () => show.ceremony(tour);
  get("tourClose").onclick = () => dialog.close();
  get("tourRetire").onclick = () => {
    confirm.hidden = false;
    get("tourKeep").focus();
  };
  dialog.oncancel = event => {
    if (!confirm.hidden) {
      event.preventDefault();
      confirm.hidden = true;
    }
  };
  get("tourKeep").onclick = () => { confirm.hidden = true; };
  get("tourReset").onclick = () => {
    // Preserve earned titles and replace only the unfinished entry.
    titles = tour.titles;
    tour = null;
    reel.length = 0;
    draft = newTour(profile.aiStrengthId, titles);
    save();
    confirm.hidden = true;
    render();
  };

  get("tourPlay").onclick = () => {
    if (!confirm.hidden) return;
    if (draft) {
      reel.length = 0;
      tour = draft;
      draft = null;
      save();
    } else if (tour.rounds.length === stages.length) {
      draft = newTour(profile.aiStrengthId, tour.titles);
      render();
      return;
    }
    const opponent = entrants[field(tour)[1]];
    active = { style: profile.aiStyleId, level: profile.aiStrengthId, round: tour.rounds.length };
    applyAiProfile(opponent.style, tour.level);
    hud.dataset.round = stages[active.round];
    get("courtOpponent").textContent = get("resultOpponent").textContent = opponent.name;
    get("restartBtn").disabled = true;
    document.querySelector('#battleMenu [data-tab="lab"]').hidden = true;
    dialog.close();
    play(tour.checkpoint);
    show.intro(tour);
    // match:start cleared the previous match. Restore only completed statistics.
    if (tour.checkpoint) Object.assign(report, structuredClone(tour.checkpoint));
    updateLeave();
  };

  function updateLeave() {
    leaveText.textContent = stored ? "已打完的分数会保留，回来后从下一分继续。" : "存储不可用，关闭游戏后进度会丢失。";
  }
  onMatchEvent("point", ({ you, cpu }) => {
    if (!active || active.round !== tour.rounds.length) return;
    // Commit the result before the end-of-match animation, even if the app is closed.
    if (Math.max(you, cpu) === WIN_SCORE) {
      const best = replay37.featured();
      if (best) {
        reel.push({ ...best, stage: stages[active.round] });
        while (reel.reduce((sum, item) => sum + item.size, 0) > 12 * 1024 * 1024) {
          const weakest = reel.reduce((a, b) => a.moment.score <= b.moment.score ? a : b);
          reel.splice(reel.indexOf(weakest), 1);
        }
      }
      finishRound(tour, you, cpu);
    } else tour.checkpoint = structuredClone(report);
    save();
    updateLeave();
  });
  onMatchEvent("match:end", () => {
    if (!active) return;
    const done = tour.rounds.length === stages.length;
    get("overTitle").textContent = done ? "本届" + placement(tour) : "晋级" + stages[tour.rounds.length];
    get("againBtn").textContent = done ? "赛事结算" : "查看签表";
    get("adBtn").hidden = true;
  });

  function leave() {
    if (!active) return;
    applyAiProfile(active.style, active.level);
    active = null;
    delete hud.dataset.round;
    get("courtOpponent").textContent = get("resultOpponent").textContent = "星云 AI";
    get("againBtn").textContent = "再来一局";
    get("restartBtn").disabled = false;
    document.querySelector('#battleMenu [data-tab="lab"]').hidden = false;
    leaveText.textContent = originalText;
  }
  return {
    leave,
    afterMatch() {
      if (!active) return false;
      home();
      open();
      if (tour.rounds.length === stages.length) show.ceremony(tour);
      return true;
    },
  };
}
