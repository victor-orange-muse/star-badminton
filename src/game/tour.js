import { WIN_SCORE } from "./config/defaults.js";
import { AI_STRENGTHS } from "./ai/profile.js";

export const stages = ["八强赛", "半决赛", "决赛"];
export const entrants = [
  { name: "你" },
  { name: "林澈", style: "pureRally" },
  { name: "江越", style: "netAttack" },
  { name: "陆遥", style: "counter" },
  { name: "周骁", style: "speedPress" },
  { name: "许星河", style: "rallyAttack" },
  { name: "陈放", style: "netAttack" },
  { name: "苏沐", style: "counter" },
];

// Player always occupies the top lane. Shuffle opponents once per entry.
export function newTour(level, titles = 0, random = Math.random) {
  const draw = entrants.map((_, i) => i);
  for (let i = draw.length - 1; i > 1; i--) {
    const j = 1 + Math.floor(random() * i);
    [draw[i], draw[j]] = [draw[j], draw[i]];
  }
  return { level, titles, draw, rounds: [], checkpoint: null };
}

export function field(tour, round = tour.rounds.length) {
  if (!round) return tour.draw;
  const scores = tour.rounds[round - 1];
  if (!scores) return [];
  const previous = field(tour, round - 1);
  return scores.map(([a, b], i) => previous[2 * i + Number(b > a)]);
}

export function placement(tour) {
  const loss = tour.rounds.findIndex((scores) => scores[0][0] < scores[0][1]);
  return loss >= 0 ? ["八强", "四强", "亚军"][loss] : "冠军";
}

const score = (n) => Number.isInteger(n) && n >= 0 && n <= WIN_SCORE;
const complete = (pair) => Array.isArray(pair) && pair.length === 2 && pair.every(score) &&
  pair[0] !== pair[1] && Math.max(...pair) === WIN_SCORE;

export function finishRound(tour, you, cpu, random = Math.random) {
  if (tour.rounds.length === stages.length || !complete([you, cpu])) return;
  // Only off-court pairings are simulated. Settle the rest of the draw on elimination.
  do {
    const players = field(tour);
    const scores = [];
    for (let i = 0; i < players.length; i += 2) {
      if (players[i] === 0) scores.push([you, cpu]);
      else {
        const loser = Math.floor(random() * WIN_SCORE);
        scores.push(random() < 0.5 ? [WIN_SCORE, loser] : [loser, WIN_SCORE]);
      }
    }
    tour.rounds.push(scores);
  } while (you < cpu && tour.rounds.length < stages.length);
  if (tour.rounds.length === stages.length && you > cpu) tour.titles++;
  tour.checkpoint = null;
}

function validReport(report) {
  if (!report || !Array.isArray(report.points) || !report.points.length ||
      !Number.isInteger(report.longest) || report.longest < 0) return false;
  for (const side of [report.you, report.cpu]) {
    if (!side || !["shots", "fastest", "smashes", "faults"].every(k => Number.isInteger(side[k]) && side[k] >= 0))
      return false;
  }
  let you = 0, cpu = 0;
  for (const p of report.points) {
    if (p?.winner === "you") you++;
    else if (p?.winner === "cpu") cpu++;
    else return false;
    if (p.you !== you || p.cpu !== cpu || !Number.isInteger(p.strokes) || typeof p.reason !== "string" ||
        (p.lastShot != null && typeof p.lastShot !== "string")) return false;
  }
  return Math.max(you, cpu) < WIN_SCORE;
}

export function validTour(t) {
  if (!t || !Object.hasOwn(AI_STRENGTHS, t.level) || !Number.isSafeInteger(t.titles) || t.titles < 0 ||
      !Array.isArray(t.draw) || t.draw.length !== entrants.length || t.draw[0] !== 0 ||
      new Set(t.draw).size !== entrants.length || !t.draw.every(i => Number.isInteger(i) && entrants[i]) ||
      !Array.isArray(t.rounds) || t.rounds.length > stages.length) return false;
  for (const [i, scores] of t.rounds.entries()) {
    if (!Array.isArray(scores) || scores.length !== entrants.length / 2 ** (i + 1) || !scores.every(complete)) return false;
  }
  const finished = t.rounds.length === stages.length;
  if (!finished && field(t)[0] !== 0) return false;
  return t.checkpoint === null || (!finished && validReport(t.checkpoint));
}
