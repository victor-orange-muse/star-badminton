// Read only the uninterrupted score history. A restored game has points but
// no saved poses. A restart, score correction or revive may have neither.
export function scoreStory(points, { winner, you, cpu }, goal) {
  const home = winner === "you";
  const own = home ? you : cpu, other = home ? cpu : you;
  const final = own === goal, tied = own === other;
  let run = 0, deficit = Math.max(0, other - own + 1), saved = 0;
  let a = you, b = cpu, trailing = true;
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i];
    if (p.you !== a || p.cpu !== b) break;
    if (p.winner !== winner) trailing = false;
    if (trailing) run++;
    if (p.winner === "you") a--; else b--;
    if (a < 0 || b < 0 || Math.max(a,b) >= goal) break;
    const behind = home ? b - a : a - b;
    deficit = Math.max(deficit, behind);
    if (p.winner === winner && (home ? b : a) === goal - 1 && behind > 0) saved++;
  }
  const saving = !final && other === goal - 1;
  const decider = saving && tied;
  const level = !final && own === goal - 1 && !tied;
  const swing = own === other + 1 && run >= 2 && other > 0;
  const comeback = final && deficit >= 2;
  const team = home ? "我方" : "对手";
  const saves = saved > 1 ? "连救 " + saved + " 个赛点" : "挽救赛点";
  let title = team + "得分";
  if (final) title = comeback ? team + "逆转获胜" : home ? "本局获胜" : "本局告负";
  else if (saving) title = team + saves;
  else if (level) title = team + "赛点";
  else if (swing) title = team + "反超";
  else if (tied) title = home ? "追平比分" : "对手追平";
  else if (run >= 3) title = team + "连得 " + run + " 分";
  const phase = final ? "终场" : decider ? "双赛点" : saving ? "追分" : level ? "赛点" : "第 " + (you+cpu) + " 分";
  return { title, phase, final, tied, decider, level, saving, swing, comeback, run, saved };
}

// Only count attacks that were actually returned. A smash trajectory alone
// says nothing about who wins. Reset each exchange on the serve.
export function createRally() {
  let count, server, attack, dives, last, blocks, counter, replies, start;
  function reset() {
    count = dives = replies = 0;
    last = server = attack = counter = null;
    blocks = { you:0, cpu:0 };
    start = null;
  }
  reset();
  function hit(hitter, type, time, diving) {
    if (type.startsWith("serve")) {
      reset();
      server = hitter;
    }
    start ??= time;
    if (diving) dives++;
    const power = type === "smash" || type === "netKill";
    if (attack && attack !== hitter) {
      blocks[hitter]++;
      replies++;
      if (power || type === "drive") counter = hitter;
    }
    attack = power ? hitter : null;
    last = type;
    count++;
  }
  function finish(winner, time) {
    return { count, last, server, dives, replies, blocks:blocks[winner], counter:counter === winner,
      seconds:start == null ? 0 : Math.max(0,time-start) };
  }
  return {reset, hit, finish};
}

export function pointMoment(goal, points, score, rally, base, line, compact) {
  const story = scoreStory(points, score, goal);
  const { final, decider, saving, level, swing, run, tied, comeback } = story;
  const { count, dives, blocks, counter, replies, last, seconds, server } = rally;
  const { fault, winner } = score;
  const near = !!line?.near;
  const power = !fault && (last === "smash" || last === "netKill");
  const long = count >= 12 || (count >= 7 && seconds >= 12);
  const epic = count >= 20 || (long && (dives || replies >= 3));
  const rescue = dives > 0 || blocks >= 2;
  const turn = counter && blocks > 0 && !fault;
  const drama = decider || saving || swing || (tied && run >= 2) || run >= 3;
  const reaction = final ? "roar" : (long || rescue || turn || decider || (drama && count > 1 && !fault))
    ? "cheer" : base.reaction;
  const energy = final ? 1 : Math.min(0.98, base.energy + (drama ? 0.14 : 0) +
    (rescue ? 0.09 : 0) + (near ? 0.06 : 0) + (turn ? 0.08 : 0));
  const standard = final ? 1.25 : 1.05;
  // A short unreturned serve goes straight to the recap. On a contested
  // finish, let the stands answer before the highlights take over.
  let hold = fault && count <= 3 ? 0.92 : standard;
  if (count >= 3 && (power || turn)) hold = 1.42;
  // A run of unreturned serves merits recognition on the score ribbon,
  // but no extra wait between short points unless a match point was saved.
  if (saving || (count > 1 && (drama || level))) hold = Math.max(hold, decider ? 1.78 : 1.34);
  if (rescue || near) hold = Math.max(hold, near ? 1.78 : 1.62);
  if (long) hold = Math.max(hold, epic ? 2.22 : 1.91);
  if (final) hold = count <= 2 && !near && !comeback ? standard :
    epic || comeback ? 3.12 : long || rescue || Math.min(score.you,score.cpu) === goal - 1 ? 2.75 : 2.16;
  if (compact) hold = standard;

  const ruling = fault ? (winner === "you" ? "对手" : "我方") + (fault === "net" ? "下网" : "出界")
    : near && line.painted ? "压线得分" : last === "smash" ? "杀球得分" :
      last === "netKill" ? "网前扑杀" : "界内落地";
  const note = final && story.saved ? "挽救 " + story.saved + " 个赛点" :
    blocks >= 2 ? "接住 " + blocks + " 次扣杀" : turn ? "防守反击" :
    dives ? "鱼跃救险" : long ? "多拍攻防" :
    !saving && (tied || swing || level || final) && run >= 3 ? "连得 " + run + " 分" :
    !final && server && server !== winner ? "换发球" : "";
  const delay = near ? 0.23 : fault && final ? 0.17 : 0.095;
  return { ...story, ruling, note, count, reaction, energy, hold, delay, near,
    extended:hold > standard, key:level || saving };
}
