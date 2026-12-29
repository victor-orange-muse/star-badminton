// Spectators react to a completed return. A predicted smash winner or predicted
// net fault is never used as a cue. All times passed here are match seconds.
export function createAudience(winScore) {
  let last, strokes, attacks, rescues, returns, lastGasp, pressure, nextRise;
  function reset() {
    last = "";
    strokes = attacks = rescues = returns = pressure = 0;
    lastGasp = -Infinity;
    nextRise = 14;
  }
  reset();

  function hit(shot, contact, time, you, cpu, carry = 0) {
    const serve = shot.type.startsWith("serve");
    if (serve) reset();
    const key = Math.max(you, cpu) === winScore - 1;
    const attack = shot.type === "smash" || shot.type === "netKill";
    const defended = last === "smash" || last === "netKill";
    const dive = !!contact?.ext372?.diving;
    const scramble = dive || (shot.fromZ < 0.55 && (defended || contact?.ext372?.effort > 0.72));
    const counter = defended && (attack || shot.type === "drive");
    const netExchange = shot.type === "net" && last === "net";
    last = shot.type;
    strokes++;
    if (attack) attacks++;
    if (defended) returns++;
    if (scramble || counter) rescues++;
    // Leave the serve exposed. Response to the last point carries over
    // only once a return has set the next rally in motion.
    pressure = Math.min(1, Math.max(0, strokes - 2) * 0.057 +
      carry * Math.min(1, (strokes - 1) / 3) * 0.13 +
      attacks * 0.074 + rescues * 0.13 + returns * 0.042 +
      (key ? (you === cpu ? 0.16 : 0.11) : you === cpu && you >= 3 ? 0.055 : 0));
    let reaction = null;
    if (time - lastGasp > 1.75 && !serve) {
      if (scramble) reaction = dive ? "gasp" : "catch";
      else if (counter && attacks >= 2) reaction = "surprise";
      else if (defended && returns === 2) reaction = "catch";
      else if (defended && returns === 3) reaction = "rise";
      else if (strokes >= 10 && pressure > 0.85 && (netExchange || defended)) reaction = "rise";
      else if (strokes >= nextRise && time - lastGasp > 4 && pressure >= 0.72) reaction = "rise";
      if (reaction) {
        lastGasp = time;
        nextRise = Math.max(nextRise, strokes + 9);
      }
    }
    return { serve, pressure, reaction };
  }

  function point({ you, cpu, fault }) {
    const final = Math.max(you, cpu) === winScore;
    const tied = you === cpu;
    const key = Math.max(you, cpu) === winScore - 1;
    const big = strokes >= 9 || rescues >= 2 || attacks >= 3;
    // The stands applaud either side. A routine miss never gets the winner's roar.
    let reaction = "claps";
    if (final) reaction = "roar";
    else if (fault && !big) reaction = "sigh";
    else if (big || (key && tied) || (last === "smash" && (key || rescues))) reaction = "cheer";
    const energy = final ? 1 : Math.min(0.96, 0.26 + pressure * 0.55 +
      (tied ? 0.1 : 0) + (key ? 0.12 : 0) + (reaction === "cheer" ? 0.17 : 0));
    return { reaction, energy };
  }
  return { hit, point, reset };
}

// Integrate distance rather than playing a random shoe sound on a keypress.
// Sampled after movement for both athletes. Ignore teleports and airborne travel.
export function createFootwork() {
  let x, y, time, inAir, fastAt, vx, vy, last, distance;
  function reset() { time = undefined; }
  function read(actor, now) {
    const dt = now - time;
    if (dt === 0) return null;
    const air = actor.jumpT >= 0;
    const dx = actor.x - x, dy = actor.y - y, d = Math.hypot(dx, dy);
    const landed = inAir && !air;
    x = actor.x;
    y = actor.y;
    time = now;
    inAir = air;
    if (!(dt > 0 && dt <= 0.16) || d > 0.16 + dt * 11) {
      last = fastAt = -Infinity;
      vx = vy = distance = 0;
      return null;
    }
    if (air) {
      fastAt = -Infinity;
      distance = 0;
      return null;
    }
    const speed = d / dt;
    const cut = now - fastAt < 0.12 && (speed < 1.65 || (vx * dx + vy * dy) / dt < 1.2 * speed);
    if (speed > 3.6) {
      fastAt = now;
      vx = dx / dt;
      vy = dy / dt;
    }
    distance = speed > 0.9 ? distance + d : 0;
    let cue = null;
    if (landed) cue = "land";
    else if (cut && now - last > 0.105) cue = "brake";
    else if (distance >= 0.62 + 0.075 * speed && now - last > 0.16) cue = "step";
    if (cut || cue === "land") fastAt = -Infinity;
    if (cue) {
      last = now;
      distance = 0;
    }
    return cue;
  }
  return { read, reset };
}
