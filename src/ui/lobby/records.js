import { onMatchEvent } from "../../game/events.js";
import { AI_STRENGTHS, profile } from "../../game/ai/profile.js";

const key = "star.matches.v1";
const byId = (id) => document.getElementById(id);
const valid = (entry) => entry && Number.isInteger(entry.you) && Number.isInteger(entry.cpu)
  && Number.isFinite(entry.time) && Math.abs(entry.time) <= 8.64e15
  && Object.hasOwn(AI_STRENGTHS, entry.level);

export function initRecords(open) {
  let entries = [];
  let stored = true;
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(data)) entries = data.filter(valid).slice(0, 20);
  } catch { stored = false; }
  onMatchEvent("match:end", ({ you, cpu }) => {
    entries.unshift({ you, cpu, level: profile.aiStrengthId, time: Date.now() });
    entries.length = Math.min(entries.length, 20);
    try {
      localStorage.setItem(key, JSON.stringify(entries));
      stored = true;
    } catch { stored = false; }
  });

  byId("openRecords").onclick = () => {
    const wins = entries.filter(({ you, cpu }) => you > cpu).length;
    const count = entries.length;
    byId("recordStats").textContent = count
      ? count + " 场   ·   " + wins + " 胜   ·   " + (count - wins) + " 负"
      : "还没有比赛记录";
    byId("recordNote").textContent = !stored ? "本机存储不可用，仅显示本次记录。" :
      count ? "本机最近 20 场单打 · 训练不计入" : "完成一场七分制单打后，比分会出现在这里。";
    const list = byId("recordList");
    list.replaceChildren();
    const format = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    for (const { you, cpu, level, time } of entries) {
      const row = document.createElement("li");
      row.className = you > cpu ? "win" : "loss";
      for (const value of [you > cpu ? "胜" : "负", you + " ∶ " + cpu, AI_STRENGTHS[level].name, format.format(time)]) {
        const span = document.createElement("span");
        span.textContent = value;
        row.append(span);
      }
      list.append(row);
    }
    open("records", "我的战绩");
  };
}
