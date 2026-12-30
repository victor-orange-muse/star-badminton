import { createPointArchive, drills, relatedDrill } from "../result/pointArchive.js";
import { findHighlight, supportingMoment } from "../result/highlights.js";
import { lineReview, drawReview } from "../../render/lineReview.js";
import { advanceReplay, replayClock } from "../../render/replayTime.js";
import { startReplaySound, endReplaySound, replayContact, replayReaction } from "../../audio/sound.js";
import { reducedMotion } from "../../render/state.js";
import { directReplay, reelWindow, replayShot, secondLook } from "../../render/replayDirector.js";
import { recordContact, recordPose, renderReplay } from "../../render/replay.js";
import { onMatchEvent } from "../../game/events.js";
import { COURT, speedKmhOf } from "../../game/config/defaults.js";
import { clamp, lerp } from "../../game/math.js";
import { aiReachEllipse, effReachOf, reachTolOf, step372 } from "../../game/movement.js";
import { isPush36 } from "../../game/physics/solver.js";
import { groundPose } from "../../game/physics/shuttleGround.js";
import { trajectoryPoint } from "../../game/physics/trajectory.js";
import { cpu, gameState, player } from "../../game/state.js";
import { stop33 } from "./review.js";

const replay37 = (() => {
  let poses = [],
    recent,
    best,
    cuts,
    angle = "auto";
  const archive = createPointArchive();
  const reelButton = document.getElementById("matchReel");
  const highlight = document.getElementById("bestSmash");
  const replayButton = document.getElementById("lastReplay");
  let selectedPoint = null;
  function bindDrill(button, id) {
    const drill = drills[id];
    button.hidden = !drill;
    button.dataset.drillTarget = drill ? id : "";
    button.replaceChildren();
    if (drill) {
      const label = document.createElement("small");
      label.textContent = "同类练习";
      button.append(label, drill.label);
    }
  }
  function selectPoint(index) {
    selectedPoint = index;
    const point = archive.get(index);
    replayButton.disabled = !point?.clip;
    replayButton.textContent = point?.clip ? "第 " + (index + 1) + " 分慢放" : "慢放未保留";
    replayButton.setAttribute("aria-label", "第 " + (index + 1) + " 分" + (point?.clip ? "慢放" : "慢放未保留"));
    bindDrill(document.getElementById("practicePoint"), point?.drill);
  }
  function clearMatch({ previousPoints = 0 } = {}) {
    if (d.open) closeReplay();
    archive.reset();
    // Resumed scores keep their point numbers even without the original motion frames.
    for (let i = 0; i < previousPoints; i++) archive.add(null);
    selectedPoint = null;
    replayButton.disabled = false;
    best = recent = last = null;
    reelButton.hidden = highlight.hidden = true;
    reset();
  }
  onMatchEvent("match:start", clearMatch);
  let live = [],
    last,
    src,
    part,
    elapsed = 0;
  function reset() {
    poses = [];
    live = [];
    src = part = null;
    elapsed = 0;
  }
  function begin(s, c, feed = false) {
    const a = s.hitter === "you" ? player : cpu,
      r = s.record32;
    src = s;
    part = {
      hitter: feed ? null : s.hitter,
      type: s.type,
      smash: s.type === "smash",
      jumping: (c?.jumpH ?? 0) >= 0.2,
      diving: !!c?.ext372?.diving,
      stretch: c?.ext372?.effort ?? 0,
      crossNet: !!s.crossNet,
      netRoll: !!s.netRoll,
      netFault: s.fault === "net",
      speed: s.speedKmh,
      quality: s.quality,
      variant: s.variant,
      smashClass: s.smashClass,
      slice38: !!s.slice38,
      brace: a.brace374?.hold,
      start: elapsed,
      name: (feed ? "喂球" : s.hitter === "you" ? "我方" : "对手") + " · " + (r?.label36 || s.name || s.type),
      detail372:
        c?.ext372?.pose > 0.22
          ? c.ext372.name +
            " · 人球距 " +
            c.dxy.toFixed(2) +
            " m · 延展负荷 " +
            Math.round(100 * c.ext372.effort) +
            "%" +
            (c.ext372.turn > 0.15 ? " · 转身 +" + Math.round(124 * c.ext372.turn) + " ms" : "") +
            " · 回位 " +
            s.recover.toFixed(2) +
            " s"
          : "",
      z: s.fromZ,
      rel: feed ? null : (c?.rel ?? (s.fromY - a.y) * (s.hitter === "you" ? -1 : 1)),
      frames: [],
    };
    live.push(part);
    if (!feed && c) recordContact(poses, elapsed, a, s.hitter === "you");
    sample(s, trajectoryPoint(s, 0), 0);
  }
  function sample(s, p, t) {
    if (s !== src) begin(s, null, true);
    elapsed = part.start + t * s.dur;
    const f = part.frames,
      n = f.length;
    const frame = [elapsed, p.y, p.z, speedKmhOf(p.speed), player.y, cpu.y, p.x, player.x, cpu.x];
    if (n >= 2 && f[n - 1][0] - f[n - 2][0] < 1 / 60 - 0.0001) f[n - 1] = frame;
    else f.push(frame);
  }
  function finish(w) {
    if (live.length)
      last = {
        list: live,
        winner: w,
        poses,
        flightEnd: elapsed,
        ground: gameState.ground?.track,
        duration: elapsed + (gameState.ground?.track.duration ?? 0),
        result:
          (gameState.scenario ? "练习 · " : gameState.scoreYou + " ∶ " + gameState.scoreCpu + "　") +
          (w === "you" ? "我方得分" : "对手得分") +
          "　" +
          gameState.lastVerdict,
      };
    if (live.length) {
      if (gameState.shot?.fault === "net") part.netFault = true;
      recent = last;
      if (!gameState.scenario) {
        for (const s of live) {
          if (s.smash && !s.netFault && (s !== live.at(-1) || s.hitter === w) && s.speed > 0 && (!best || s.speed > best.speed)) {
            best = { clip: last, shot: s, speed: s.speed };
            highlight.hidden = false;
          }
        }
      }
    }
    if (!gameState.scenario) archive.add(live.length ? last : null, best?.clip);
    reset();
  }
  const d = document.getElementById("point37"),
    get = (s) => d.querySelector(s),
    bar = get("input"),
    close = get("#close37"),
    progress = get("#recapProgress"),
    toggle = get("#toggle37"),
    assist = get("#assist37"),
    nav = get("nav"),
    lenses = get("#lenses37"),
    more = get("#more37"),
    onAir = get("#onAir37"),
    buttons = [...d.querySelectorAll("[data-angle]")],
    labels = Object.fromEntries(buttons.map((button) => [button.dataset.angle, button.textContent])),
    ctx = get("canvas").getContext("2d");
  const reviewButton = get("#reviewLine37"), review = get("#lineReplay"), airLens = get("#airLens");
  const reelControls = get("#reelControls"), reelPrev = get("#reelPrev"), reelNext = get("#reelNext");
  const reelPause = get("#reelPause"), reelCount = get("#reelCount"), summary = get("summary");
  const wipe = get("#replayWipe");
  const twoAngles = document.createElement("button");
  twoAngles.type = "button";
  twoAngles.id = "twoAngles37";
  twoAngles.textContent = "双机回放";
  let recap = null, call, elapsedRecap, clock, currentRate, firstCue, hold = 0;
  let raf = 0,
    stamp,
    pos,
    index,
    top;
  function stop() {
    endReplaySound();
    cancelAnimationFrame(raf);
    raf = 0;
    toggle.textContent = "播放";
    reelPause.textContent = "继续";
  }
  function paint(t) {
    pos = clamp(t, 0, last.duration);
    if (recap) {
      const u = clamp((pos - recap.start) / (recap.end - recap.start), 0, 1);
      const fraction = recap.insert ? 0.72 + 0.28 * u : recap.second ? 0.72 * u : u;
      progress.style.transform = "scaleX(" + (recap.index + fraction) / recap.count + ")";
    } else bar.value = pos;
    let i = 0;
    while (i + 1 < last.list.length && last.list[i + 1].start <= pos &&
      (!recap || last.list[i + 1].start < recap.end)) i++;
    const s = last.list[i],
      f = s.frames;
    if (recap) index = i;
    else if (index !== i) {
      if (index >= 0) nav.children[index].classList.remove("active");
      index = i;
      get("#jumpShot").selectedIndex = i;
      const b = nav.children[i];
      b.classList.add("active");
      nav.scrollTop = b.offsetTop - nav.children[0].offsetTop;
    }
    let j = 1;
    while (j < f.length - 1 && f[j][0] < pos) j++;
    const a = f[j - 1],
      b = f[j] || a,
      u = clamp((pos - a[0]) / (b[0] - a[0] || 1), 0, 1),
      v = (k) => lerp(a[k], b[k], u);
    if (!recap) get("span").textContent = pos.toFixed(2) + " / " + last.duration.toFixed(2) + " s";
    const ground = last.ground && pos >= last.flightEnd ? groundPose(last.ground, pos - last.flightEnd) : null;
    review.hidden = !(ground && call && (angle === "line" ||
      (call.near && (angle === "auto" || angle === "ground"))));
    if (angle !== "chart") {
      const label = recap && s.type.startsWith("serve")
        ? (s.hitter === "you" ? "我方" : "对手") + (s.type === "serveShort" ? "短发球" : "长发球")
        : s.name;
      const caption = ground
        ? label + "　触地 " + Math.round(v(3)) + " km/h　位移 " +
          Math.round(Math.hypot(ground.x - v(6), ground.y - v(1)) * 100) + " cm"
        : label + "　初速 " + Math.round(s.speed) + " km/h";
      const contact = recap?.insert && recap.shot.hit;
      const info = contact ? (contact.hitter === "you" ? "我方" : "对手") +
        "　击球高度 " + contact.frames[0][2].toFixed(2) + " m　" + Math.round(contact.speed) + " km/h" : caption;
      if (summary.textContent !== info) summary.textContent = info;
      const shot = angle === "auto" ? replayShot(cuts, pos) : null;
      const lens = shot?.angle ?? angle;
      const name = shot?.name ?? (shot?.high ? "高位斜拍" : labels[lens]);
      if (onAir.dataset.lens !== lens) onAir.dataset.lens = lens;
      if (onAir.textContent !== name) onAir.textContent = name;
      if (recap && !hold) {
        const tag = (recap.insert ? "2/2　" : recap.second ? "1/2　" : "") + name + "　" + currentRate.toFixed(2) + " ×";
        if (airLens.textContent !== tag) airLens.textContent = tag;
      }
      const mark = renderReplay(ctx, last, pos, v, a, b, lens, assist.getAttribute("aria-pressed") === "true", s, shot);
      if (!review.hidden) review.classList.toggle("on-left", mark > 0.06);
      return;
    }
    const side =
      s.rel == null
        ? "无站位数据"
        : Math.abs(s.rel) < 0.005
          ? "身侧"
          : (s.rel > 0 ? "身前 " : "身后 ") + Math.abs(s.rel).toFixed(2) + " m";
    get("summary").textContent =
      "第 " +
      (i + 1) +
      " / " +
      last.list.length +
      " 拍　" +
      s.name +
      "　接触高度 " +
      f[0][2].toFixed(2) +
      " m　" +
      side +
      "\n初速 " +
      f[0][3].toFixed(1) +
      " km/h　当前 " +
      (ground ? speedKmhOf(ground.speed) : v(3)).toFixed(1) +
      " km/h";
    if (s.detail372)
      get("summary").textContent +=
        "\n" + s.detail372 + (s.brace ? " · 支撑 " + Math.round(s.brace * 1000) + " ms" : "");
    if (s.gap != null) {
      const hit = i < last.list.length - 1;
      const status = hit
        ? "已接球"
        : s.letGo
          ? "判断出界"
          : s.tried
            ? "挥空"
            : s.inRange
              ? "曾进水平接球范围，未出拍"
              : "未进入接球窗口";
      get("summary").textContent +=
        "\nAI " +
        status +
        "　" +
        (hit ? "接球深度 " : "落点深度 ") +
        s.depth.toFixed(2) +
        " m　末帧人球水平距 " +
        s.gap.toFixed(2) +
        " m　AI 目标深度 " +
        s.aimY.toFixed(2) +
        " m";
    }
    const X = (y) => 360 - y * 44,
      Y = (z) => 235 - (208 * z) / top,
      c = ctx;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.fillStyle = "#081629";
    c.fillRect(0, 0, 720, 270);
    c.font = (get("canvas").clientWidth < 485 ? "22px" : "14px") + " system-ui";
    c.textAlign = "center";
    const line = (x, y, r, h, color, width = 1) => {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(r, h);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    };
    for (let h = 0; h <= top; h += 2) {
      line(50, Y(h), 670, Y(h), "#263a52");
      c.fillStyle = "#92aac2";
      c.fillText(h + "m", 24, Y(h) + 4);
    }
    for (let y of [-6.7, -5.94, 5.94, 6.7]) line(X(y), 225, X(y), 238, "#94adc4", 2);
    line(360, 235, 360, Y(COURT.netH), "white", 3);
    for (let k of [4, 5]) {
      const color = k === 4 ? "#ffca5e" : "#ae9aff";
      line(X(v(k)), 235, X(v(k)), Y(1.5), color, 9);
      c.fillStyle = color;
      c.fillText(k === 4 ? "我方" : "对手", k === 4 ? 185 : 535, 262);
    }
    for (let n = 1; n < f.length; n++)
      line(X(f[n - 1][1]), Y(f[n - 1][2]), X(f[n][1]), Y(f[n][2]), n < j ? "#72ecdd" : "#426176", 2);
    line(X(a[1]), Y(a[2]), X(v(1)), Y(v(2)), "#72ecdd", 2);
    c.fillStyle = "#ffd575";
    c.fillRect(X(f[0][1]) - 4, Y(f[0][2]) - 4, 8, 8);
    c.beginPath();
    c.arc(X(v(1)), Y(v(2)), 6, 0, 7);
    c.fillStyle = "white";
    c.fill();
    if (ground) {
      c.beginPath();
      c.arc(X(ground.y), Y(ground.z), 4, 0, 7);
      c.fillStyle = "#ffd575";
      c.fill();
    }
  }
  function closeReplay() {
    stop();
    d.close();
  }
  // Time spent in the background must not skip the rally or consume a reel.
  document.addEventListener("visibilitychange", () => {
    if (!d.open) return;
    stamp = performance.now();
    if (document.hidden) endReplaySound();
    else if (raf && !hold && angle !== "chart") startReplaySound();
  });
  // Swap sources only while the wipe covers the court. Keep a single clock
  // and animation callback so pause, visibility and navigation apply to both.
  function secondPass() {
    const second = recap.second;
    recap = { ...recap, ...second, second: null, insert: true };
    cuts = [second.shot];
    clock = replayClock(second, second.contacts);
    elapsedRecap = 0;
    currentRate = second.speed;
    firstCue = true;
    hold = 0;
    paint(second.start);
    endReplaySound();
  }
  function tick(now) {
    if (!d.open) return stop();
    if (document.hidden) {
      raf = requestAnimationFrame(tick);
      return;
    }
    const delta = Math.max(0, now - stamp) * 0.001;
    stamp = now;
    if (hold > 0) {
      hold = Math.max(0, hold - Math.min(delta, 0.08));
      if (recap.second || !wipe.hidden) {
        if (hold <= 0.32) {
          wipe.hidden = false;
          const x = hold >= 0.16 ? -clamp((hold - 0.16) / 0.16, 0, 1) : clamp((0.08 - hold) / 0.08, 0, 1);
          wipe.style.transform = "translateX(" + (100 * x) + "%)";
          if (recap.second && hold <= 0.16) {
            const left = hold;
            secondPass();
            hold = left;
          }
        }
        if (hold <= 0) {
          wipe.hidden = true;
          startReplaySound();
        }
        raf = requestAnimationFrame(tick);
      } else if (hold > 0) raf = requestAnimationFrame(tick);
      else if (recap.next) recap.next();
      else closeReplay();
      return;
    }
    const end = recap?.end ?? last.duration;
    const boundary = last.list[index + 1]?.start ?? last.flightEnd;
    const frame = advanceReplay({ pos, elapsed: elapsedRecap, delta, clock, boundary, end,
      rate: recap ? 1 : Number(get("select").value) });
    elapsedRecap = frame.elapsed;
    currentRate = frame.speed;
    const nextPos = frame.pos;
    if (angle !== "chart") {
      // A live return at the exclusive end belongs to the following passage.
      for (const s of last.list) {
        if ((s.start > pos || (firstCue && s.start === pos)) && s.start <= nextPos && s.start < end)
          replayContact(s, currentRate);
      }
      if (last.ground && pos < last.flightEnd && nextPos >= last.flightEnd)
        replayReaction(last.winner === last.list.at(-1).hitter);
    }
    firstCue = false;
    paint(nextPos);
    if (pos >= end) {
      if (!recap) return stop();
      // Let the final frame reach the display before changing clips or closing.
      hold = call?.near && pos >= last.flightEnd ? 0.72 : 0.42;
      airLens.textContent = recap.insert && recap.shot.hit ? recap.shot.name :
        pos >= last.flightEnd ? (last.winner === "you" ? "我方得分" : "对手得分") : "精彩回合";
    }
    raf = requestAnimationFrame(tick);
  }
  function play() {
    stop();
    if (!recap && pos >= last.duration) paint(0);
    firstCue = pos === (recap?.start ?? 0);
    if (!hold && angle !== "chart") startReplaySound();
    stamp = performance.now();
    toggle.textContent = reelPause.textContent = "暂停";
    raf = requestAnimationFrame(tick);
  }
  toggle.onclick = reelPause.onclick = () => (raf ? stop() : play());
  reelPrev.onclick = () => recap?.previous?.();
  reelNext.onclick = () => recap?.next?.();
  function step(direction) {
    stop();
    paint(pos + direction / 60);
  }
  get("#prevFrame37").onclick = () => step(-1);
  get("#nextFrame37").onclick = () => step(1);
  d.onkeydown = (e) => {
    if (recap) {
      if (!["Escape", "Enter", " ", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === "ArrowLeft") recap.previous?.();
      else if (e.key === "ArrowRight") recap.next?.();
      else if (e.key === " " && !reelControls.hidden) reelPause.click();
      else if (e.key === "Enter" && reelControls.contains(e.target)) e.target.click();
      else closeReplay();
      return;
    }
    if (!last || e.target.tagName === "SELECT" || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    step(e.key === "ArrowLeft" ? -1 : 1);
  };
  assist.onclick = () => {
    const enabled = assist.getAttribute("aria-pressed") !== "true";
    assist.setAttribute("aria-pressed", String(enabled));
    assist.textContent = enabled ? "球迹开" : "球迹关";
    paint(pos);
  };
  bar.oninput = () => {
    stop();
    paint(+bar.value);
  };
  get("#start37").onclick = () => {
    paint(0);
    play();
  };
  close.onclick = closeReplay;
  d.onclose = () => {
    if (!d.open) {
      stop();
      recap = null;
    }
  };
  function showLenses(show) {
    lenses.hidden = !show;
    more.setAttribute("aria-expanded", String(show));
  }
  more.onclick = () => showLenses(lenses.hidden);
  d.addEventListener("pointerdown", (event) => {
    if (!event.target.closest("#angles")) showLenses(false);
  });
  d.addEventListener("cancel", (event) => {
    if (!lenses.hidden) {
      event.preventDefault();
      showLenses(false);
      more.focus();
    }
  });
  function setAngle(value) {
    showLenses(false);
    if (value === "chart") endReplaySound();
    else if (angle === "chart" && raf) startReplaySound();
    angle = value;
    const chart = value === "chart";
    d.classList.toggle("cinema", !chart);
    assist.hidden = !!recap || chart || !last;
    const height = chart ? 540 : 810;
    const width = chart ? 1440 : Math.min(1920, Math.round((810 * innerWidth) / innerHeight));
    if (ctx.canvas.height !== height) ctx.canvas.height = height;
    if (ctx.canvas.width !== width) ctx.canvas.width = width;
    const extra = lenses.querySelector('[data-angle="' + value + '"]');
    more.classList.toggle("active", !!extra);
    more.textContent = extra ? labels[value] : "更多机位";
    onAir.hidden = value !== "auto";
    for (const button of buttons) {
      const active = button.dataset.angle === value;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }
  reviewButton.onclick = () => {
    if (!call) return;
    stop();
    setAngle("line");
    paint(last.flightEnd);
    more.focus({ preventScroll: true });
  };
  for (const button of buttons)
    button.onclick = () => {
      setAngle(button.dataset.angle);
      if (lenses.contains(button)) more.focus({ preventScroll: true });
      if (angle === "ground" && last.ground) {
        paint(Math.max(0, last.flightEnd - 0.08));
        play();
        return;
      }
      paint(pos);
    };
  window.addEventListener("resize", () => {
    if (d.open && last && angle !== "chart") {
      setAngle(angle);
      paint(pos);
    }
  });
  function openClip(clip, title, {
    view = reducedMotion ? "rear" : "follow",
    focus = clip?.list.at(-1),
    drill = null,
    recapWindow = null,
    fromStart = false,
  } = {}) {
    stop();
    last = clip;
    recap = recapWindow;
    call = lineReview(clip);
    twoAngles.remove();
    twoAngles.onclick = null;
    if (clip && !recap && !reducedMotion && clip.list.length && !gameState.scenario) {
      const moment = findHighlight(clip) ?? supportingMoment(clip);
      if (moment) {
        const window = reelWindow(clip, moment);
        const second = secondLook(clip, moment, window, false);
        if (second) {
          lenses.append(twoAngles);
          twoAngles.onclick = () => openClip(clip, moment.label, {
            view: "auto", focus: clip.list[moment.focus],
            recapWindow: { ...window, second, index: 0, count: 1 },
          });
        }
      }
    }
    review.hidden = true;
    reviewButton.hidden = !call;
    if (call && (!recap || call.near)) {
      const canvas = document.createElement("canvas");
      canvas.width = 980;
      canvas.height = 416;
      drawReview(canvas, call);
      review.src = canvas.toDataURL();
      review.alt = canvas.getAttribute("aria-label");
    }
    hold = 0;
    wipe.hidden = true;
    airLens.hidden = !recap;
    reelControls.hidden = !recap || (recap.count < 2 && !recap.second);
    if (recap) {
      reelCount.textContent = (recap.index + 1) + " / " + recap.count;
      reelPrev.disabled = !recap.previous;
      reelNext.disabled = !recap.next;
    }
    close.setAttribute("aria-label", recap?.count > 1 ? "跳过全部集锦" : recap ? "跳过" : "返回");
    elapsedRecap = 0;
    currentRate = recap?.speed ?? 1;
    clock = recap && replayClock(recap, [...recap.contacts, call?.near ? clip.flightEnd : null]
      .filter(Number.isFinite));
    d.classList.toggle("match-recap", !!recap);
    close.textContent = recap ? "跳过" : "返回";
    bindDrill(get("#practice37"), drill);
    cuts = clip ? directReplay(clip, focus, recap, reducedMotion) : [];
    if (recap?.second) {
      const shot = recap.second.shot;
      if (shot.hit) {
        const primary = replayShot(cuts, shot.hit.start).angle;
        shot.axis = primary === "save" || primary === "left" ? -1 : 1;
      }
      // First establish the two players and the outcome. Reserve the tight
      // sideline view for the second pass on a reviewed call.
      if (cuts.at(-1).angle === "line" && recap.second.shot.angle === "line") {
        cuts.pop();
        cuts.at(-1).end = recap.end;
      }
    }
    const start = recap?.start ?? (fromStart || view === "chart" ? 0 : Math.max(0, (focus?.start || 0) - 0.65));
    get("strong").textContent = title;
    d.setAttribute("aria-label", title);
    get("#angles").hidden = !!recap || !last;
    setAngle(view);
    stop33();
    if (!d.open) d.showModal();
    d.scrollTop = 0;
    get("section").hidden = !last;
    get("output").textContent = last?.result || "还没有结束的分。请先完成一分，再来查看。";
    if (!last) return;
    index = -1;
    if (recap) {
      paint(start);
      play();
      return;
    }
    top = 4;
    bar.max = last.duration;
    nav.replaceChildren();
    const contacts = get("#contacts37");
    contacts.replaceChildren();
    const jump = get("#jumpShot");
    jump.replaceChildren();
    jump.onchange = () => {
      stop();
      paint(last.list[jump.selectedIndex].start);
    };
    last.list.forEach((s, i) => {
      for (const f of s.frames) top = Math.max(top, Math.ceil(f[2]));
      if (i && last.duration) {
        const marker = document.createElement("i");
        marker.style.left = (100 * s.start) / last.duration + "%";
        marker.classList.toggle("smash", s.smash);
        contacts.append(marker);
      }
      const b = document.createElement("button");
      b.textContent = i + 1 + " " + s.name;
      b.onclick = () => {
        stop();
        paint(s.start);
      };
      nav.append(b);
      jump.add(new Option("第 " + (i + 1) + " 拍 · " + s.name, i));
    });
    paint(start);
    play();
  }
  function playMatchHighlight({ you, cpu }) {
    if (gameState.scenario || document.getElementById("broadcastLive").getAttribute("aria-pressed") === "false") return;
    const clips = archive.reel();
    const final = archive.get(selectedPoint)?.clip;
    if (!archive.featured() && final && (!clips.length || (clips.length === 1 && clips[0].clip === final))) {
      return playReel([{ clip: final, moment: clips[0]?.moment, stage: "赛点回放　" + you + " ∶ " + cpu }]);
    }
    playReel(clips);
  }
  function playReel(clips) {
    if (d.open) return;
    // Snapshot playable windows before starting so unavailable footage cannot
    // strand the viewer between two segments, even in a resumed tournament.
    const queue = [];
    for (const { stage, clip, moment } of clips) {
      if (!clip?.list.length || !Number.isFinite(clip.duration) || clip.duration <= 0) continue;
      const focus = moment ? clip.list[moment.focus] : clip.list.at(-1);
      if (!focus || clip.list.some(s => !s.frames.length)) continue;
      const window = reelWindow(clip, moment, queue.at(-1)?.window);
      if (window.end > window.start) queue.push({ stage, clip, moment, focus, window });
    }
    function show(i) {
      const { stage, clip, moment, focus, window } = queue[i];
      const title = moment ? stage + "　" + moment.label : stage;
      openClip(clip, title, {
        view: "auto", focus,
        recapWindow: {
          ...window, index: i, count: queue.length,
          second: secondLook(clip, moment, window, reducedMotion),
          previous: i ? () => show(i - 1) : null,
          next: i + 1 < queue.length ? () => show(i + 1) : null,
        },
      });
    }
    if (queue.length) show(0);
  }
  reelButton.onclick = () => playReel(archive.reel());
  document.getElementById("pauseReplay").onclick = () => openClip(recent, "上一分慢放", { fromStart: true });
  document.getElementById("dev37").onclick = () => openClip(recent, "上一分复盘", { view: "chart" });
  replayButton.onclick = () => {
    if (selectedPoint === null) return openClip(recent, "末分慢放");
    const point = archive.get(selectedPoint);
    if (point?.clip) {
      const focus = point === archive.featured() ? point.clip.list[point.moment.focus] : undefined;
      openClip(point.clip, "第 " + (selectedPoint + 1) + " 分慢放", { focus, drill: point.drill, fromStart: true });
    }
  };
  highlight.onclick = () => {
    if (best)
      openClip(
        best.clip,
        "精彩杀球 · " + Math.round(best.speed) + " km/h",
        { focus: best.shot, drill: relatedDrill([best.shot]) },
      );
  };
  function watch(s, p) {
    if (s !== src || s.hitter !== "you" || (!isPush36(s) && s.type !== "flatClear") || p.y >= 0) return;
    const dx = p.x - cpu.x,
      rel = p.y - cpu.y,
      dist = Math.hypot(dx, rel),
      reach = aiReachEllipse(s, { dx, rel, ext372: step372(cpu, false, dx, rel, p.z, s.type) });
    if (p.z >= 0.05 && p.z <= effReachOf(cpu) + reachTolOf(cpu, s.type) && cpu.react <= 0 && dist <= reach)
      part.inRange = true;
    part.gap = dist;
    part.letGo = cpu.leaveIt;
    part.tried = cpu.tried;
    part.depth = Math.abs(p.y);
    part.aimY = Math.abs(cpu.targetY);
  }
  return {
    reset,
    begin,
    sample,
    finish,
    watch,
    selectPoint,
    playMatchHighlight,
    playReel,
    featured: archive.featured,
    matchReel: archive.reel,
    latest: () => recent,
    hasRecent: () => !!recent,
    clearMatch,
    showing: () => d.open,
    capture() {
      if (src && gameState.state === "rally") recordPose(poses, elapsed, elapsed - part.start < 0.12);
    },
  };
})();

export { replay37 };
