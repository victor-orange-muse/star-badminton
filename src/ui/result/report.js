import { replay37 } from "../battle/replay.js";

const byId = (id) => document.getElementById(id);
const metrics = [
  ["fastest", "最快球速", "km/h"],
  ["shots", "总拍数", ""],
  ["smashes", "杀球次数", ""],
  ["faults", "下网 / 出界", ""],
];

function renderPoints({ points, longest }) {
  byId("longest").textContent = "最长回合 " + longest + " 拍";
  const strip = byId("pointStrip");
  strip.replaceChildren();
  // Split long games evenly so a single point never expands across a full row.
  const columns = points.length > 7 ? Math.ceil(points.length / 2) : 7;
  strip.style.setProperty("--columns", columns);
  const detail = byId("overText");
  detail.textContent = "本局暂无逐分记录";
  const featured = replay37.featured();
  const reel = replay37.matchReel();
  const play = byId("matchReel");
  play.hidden = !reel.length;
  play.textContent = "本局集锦 · " + reel.length;
  points.forEach(({ winner, you, cpu, strokes, reason, lastShot }, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = winner;
    button.textContent = i + 1;
    button.setAttribute("aria-label", "第 " + (i + 1) + " 分，" + (winner === "you" ? "你" : "AI") + "得分");
    const entry = reel.find(item => item.index === i);
    if (entry) {
      button.classList.add("reel-pick");
      button.title = "集锦 · " + entry.moment.label;
    }
    const tag = i === featured?.index ? featured.moment.label : "";
    if (tag) {
      button.classList.add("featured");
      button.title = "本局精彩 · " + tag;
      button.setAttribute("aria-label", button.getAttribute("aria-label") + "，本局精彩，" + tag);
    }
    button.setAttribute("aria-pressed", "false");
    button.onclick = () => {
      strip.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      replay37.selectPoint(i);
      detail.textContent =
        (tag ? "★ " + tag + " · " : "") + "第 " +
        (i + 1) +
        " 分　" +
        you +
        " : " +
        cpu +
        "　·　" +
        strokes +
        " 拍　·　" +
        reason +
        (lastShot ? "（" + lastShot + "）" : "");
    };
    strip.append(button);
  });
  strip.lastElementChild?.click();
}

function expandReport(expanded) {
  byId("overOverlay").classList.toggle("folded", !expanded);
  byId("toggleReport").textContent = expanded ? "收起战报" : "展开战报";
  byId("toggleReport").setAttribute("aria-expanded", String(expanded));
}

export function initReport(report) {
  byId("toggleReport").onclick = () => expandReport(byId("overOverlay").classList.contains("folded"));

  return ({ you, cpu }) => {
    expandReport(true);
    byId("overTitle").textContent = you > cpu ? "本局胜利" : "本局惜败";
    byId("homeScore").textContent = you;
    byId("awayScore").textContent = cpu;
    const rows = byId("statLines");
    rows.replaceChildren();
    for (const [key, label, unit] of metrics) {
      const row = document.createElement("div");
      const left = report.you[key],
        right = report.cpu[key];
      // Each half starts at the centre. The larger value fills its own half.
      const max = Math.max(left, right, 1);
      row.style.setProperty("--left", (left / max) * 100 + "%");
      row.style.setProperty("--right", (right / max) * 100 + "%");
      row.innerHTML = "<b></b><span></span><b></b>";
      row.firstChild.textContent = left;
      row.lastChild.textContent = right;
      row.children[1].textContent = label + (unit ? " · " + unit : "");
      rows.append(row);
    }
    renderPoints(report);
  };
}
