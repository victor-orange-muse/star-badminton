import { impactOf } from "../impact.js";
import { clamp, sstep } from "../game/math.js";
import { ball, gameState } from "../game/state.js";
import { trajectoryPoint } from "../game/physics/trajectory.js";
import { pixelsPerMeter, SKIRT_DIAMETER } from "./shuttle.js";
import { proj } from "./camera.js";
import { reducedMotion, view3 } from "./state.js";

// Extend the visible silhouette only when the mesh would be hard to read.
// The cork stays on the projected trajectory. The skirt follows the actual
// 3D axis, including roll at the tape. All coordinates here are CSS pixels.
const skirtTip = new THREE.Vector3();
function drawSmallShuttle(c, head) {
  const { shuttle3, camera3, W, H } = view3;
  const size = SKIRT_DIAMETER * pixelsPerMeter(camera3, shuttle3.position, H);
  const target = clamp(H * 0.0115, 6.4, 9);
  if (size >= target || head.x < -12 || head.x > W + 12 || head.y < -12 || head.y > H + 12) return;

  skirtTip.set(0, 0, -SKIRT_DIAMETER).applyQuaternion(shuttle3.quaternion).add(shuttle3.position);
  skirtTip.project(camera3);
  const dx = (skirtTip.x + 1) * W / 2 - head.x;
  const dy = (1 - skirtTip.y) * H / 2 - head.y;
  const length = target * Math.min(1, Math.hypot(dx, dy) / size);
  const r = target * 0.5;
  const rim = r * Math.sqrt(Math.max(0.06, 1 - (length / target) ** 2));
  c.save();
  c.globalAlpha = 1 - sstep(target * 0.72, target, size);
  c.translate(head.x, head.y);
  c.rotate(Math.atan2(dy, dx));
  c.lineJoin = "round";
  c.lineWidth = 1.35;
  c.strokeStyle = "rgba(10,23,46,.9)";
  c.fillStyle = "#ffffff";
  c.beginPath();
  c.moveTo(0, -r * 0.47);
  c.lineTo(length, -r);
  c.ellipse(length, 0, rim, r, 0, -Math.PI / 2, Math.PI / 2);
  c.lineTo(0, r * 0.47);
  c.arc(0, 0, r * 0.47, Math.PI / 2, Math.PI * 1.5);
  c.closePath();
  c.stroke();
  c.fill();
  c.beginPath();
  c.arc(0, 0, r * 0.48, 0, Math.PI * 2);
  c.fillStyle = "#ffe382";
  c.fill();
  c.restore();
}

// Sample only the current shot, so a return never connects to the previous flight.
export function drawFlight(c) {
  const shot = gameState.shot;
  if (ball.visible && gameState.ground && (gameState.state === "pointEnd" || gameState.state === "over")) {
    const { track, start } = gameState.ground;
    const age = (gameState.timeNow - start) / (gameState.scenario ? 0.16 : 0.76);
    if (!reducedMotion && gameState.landingOn && age < 1) {
      // Fade at the original mark even when the shuttle slides across a line.
      const mark = proj(ball.x, ball.y, 0.018);
      const r = (4 + Math.min(age * 3, 1) * 11) * (0.66 + 0.62 * track.strength);
      c.save();
      c.globalAlpha = 0.9 * (1 - age * age);
      c.strokeStyle = "#fff5c2";
      c.lineWidth = 1.6;
      c.beginPath();
      c.ellipse(mark.x, mark.y, r, r * 0.45, 0, 0, 2 * Math.PI);
      c.stroke();
      if (!gameState.scenario) {
        c.fillStyle = "#fff";
        c.fillRect(mark.x - 1.5, mark.y - 1, 3, 2);
        c.strokeStyle = "#052541";
        c.lineWidth = 1;
        c.beginPath();
        c.ellipse(mark.x, mark.y, r + 1.3, r * 0.45 + 1.3, 0, 0, 2 * Math.PI);
        c.stroke();
      }
      c.restore();
    }
    if (gameState.shuttleAssist && view3.followMode !== "first") {
      const p = view3.shuttle3.position;
      drawSmallShuttle(c, proj(p.x, p.z, p.y));
    }
    return;
  }
  if (!ball.visible || gameState.state !== "rally" || !shot?.path) return;
  if (view3.shuttleCue) {
    drawDirection(c, view3.shuttleCue);
    return;
  }
  const smash = shot.type === "smash";
  const color = smash ? "#ff823d" : "#71faff";
  const head = proj(ball.x, ball.y, view3.shuttle3.position.y);
  c.save();
  c.lineCap = "round";
  if (view3.theme !== "A" && gameState.trailOn && !reducedMotion && shot.dur > 0) {
    // A thick round line cap used to cover the entire shuttle on wide shots.
    const first = view3.followMode === "first";
    const width = first
      ? Math.max(4, Math.min(7, view3.H / 95)) * (smash ? 2.6 : 1.7)
      : Math.min(3, SKIRT_DIAMETER * pixelsPerMeter(view3.camera3, view3.shuttle3.position, view3.H) * 0.65);
    const span = Math.min(shot.t, (smash ? 0.105 : view3.theme === "C" ? 0.045 : 0.08) / shot.dur);
    let prev = head;
    for (let i = 1; i <= 8; i++) {
      const p = trajectoryPoint(shot, shot.t - (span * i) / 8);
      const next = proj(p.x, p.y, p.z);
      const weight = (9 - i) / 8;
      c.beginPath();
      c.moveTo(prev.x, prev.y);
      c.lineTo(next.x, next.y);
      c.strokeStyle = color;
      c.globalAlpha = 0.85 * weight;
      c.lineWidth = width * weight;
      c.stroke();
      c.strokeStyle = "#fff";
      c.lineWidth *= 0.4;
      c.stroke();
      prev = next;
    }
  }
  const elapsed = shot.t * shot.dur;
  if (view3.impactFx && elapsed < 0.14 && !reducedMotion && view3.followMode !== "first" &&
      !shot.type.startsWith("serve")) {
    drawImpact(c, shot, elapsed);
  } else if (view3.impactFx && view3.followMode === "first" && smash && elapsed < 0.16 && !reducedMotion) {
    const origin = trajectoryPoint(shot, 0);
    const p = proj(origin.x, origin.y, origin.z);
    c.globalAlpha = 1 - elapsed / 0.16;
    c.strokeStyle = "#ffce64";
    c.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      const d = 5 + elapsed * 110;
      c.beginPath();
      c.moveTo(p.x + d * dx, p.y + d * dy);
      c.lineTo(p.x + (d + 8) * dx, p.y + (d + 8) * dy);
      c.stroke();
    }
  }
  c.restore();
  if (gameState.shuttleAssist && view3.followMode !== "first") drawSmallShuttle(c, head);
}

// Leave an open channel along the actual outgoing path. A fixed path sample
// avoids a flipped flash when the cork and contact point project to the same pixel.
function drawImpact(c, shot, elapsed) {
  const feel = impactOf(shot);
  const t = elapsed / feel.duration;
  if (t >= 1) return;
  const origin = proj(shot.fromX, shot.fromY, shot.fromZ);
  const step = trajectoryPoint(shot, Math.min(1, 0.045 / shot.dur));
  const exit = proj(step.x, step.y, step.z);
  const drive = feel.kind === "drive" || feel.kind === "push";
  const touch = feel.energy < 0.36;
  const size = clamp(origin.xUnit / 85, 0.68, 1.26);
  const spread = 1 - (1 - t) ** 3;
  const r = (4 + (6 + 19 * feel.energy) * spread) * size;
  const strength = (feel.weak ? 0.55 : feel.far ? 0.73 : 1) * (1 - t * t);
  const ink = feel.weak ? "#ffb69d" : feel.kick ? "#ffb64b" : feel.clean ? "#ffeb8d" : "#86fff1";
  c.translate(origin.x, origin.y);
  c.rotate(Math.atan2(exit.y - origin.y, exit.x - origin.x));
  c.globalAlpha = strength;

  // The small hot centre collapses first. No full-screen flash, camera freeze or extra 3D pass.
  if (t < 0.48 && !touch) {
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, r * 1.35);
    glow.addColorStop(0, "#fff");
    glow.addColorStop(0.32, ink + "b8");
    glow.addColorStop(1, ink + "00");
    c.globalAlpha = strength * (1 - t / 0.48);
    c.fillStyle = glow;
    c.fillRect(-1.4 * r, -1.4 * r, 2.8 * r, 2.8 * r);
    c.globalAlpha = strength;
  }
  c.strokeStyle = ink;
  c.lineWidth = (1.2 + 2.4 * feel.energy * (1 - t)) * size;
  c.beginPath();
  if (drive) {
    for (const sign of [-1, 1]) {
      c.moveTo(-1.8 * r, sign * 0.64 * r);
      c.lineTo(0.45 * r, sign * 0.43 * r);
    }
  } else {
    const gap = touch ? 1.99 : 1.1;
    c.ellipse(0, 0, r * (touch ? 0.82 : 0.74), r, 0, gap, 2 * Math.PI - gap);
  }
  c.stroke();
  if (touch || feel.weak) return;
  if (feel.kick || feel.clean) {
    const count = feel.kind === "heavy" ? 7 : 3;
    c.fillStyle = ink;
    for (let i = 0; i < count; i++) {
      const a = Math.PI - 1.8 + 3.6 * i / (count - 1);
      const dx = Math.cos(a), dy = Math.sin(a);
      const offset = r + size * 2;
      const length = size * (i % 2 ? 9 : 16) * feel.energy * (1 - t);
      c.beginPath();
      c.moveTo(offset * dx - dy * size, offset * dy + dx * size);
      c.lineTo((offset + length) * dx, (offset + length) * dy);
      c.lineTo(offset * dx + dy * size, offset * dy - dx * size);
      c.fill();
    }
  }
  c.strokeStyle = "#fffceb";
  c.lineWidth = 1.1 * size;
  c.beginPath();
  c.ellipse(0, 0, r * 0.52, r * 0.72, 0, 1.45, 4.83);
  c.stroke();
}

// Cue coordinates come from the current ball, never from the predicted landing.
// Keep the central lane clear and leave room for the player's thumbs on mobile.
function drawDirection(c, { behind, dx, dy }) {
  const w = view3.W,
    h = view3.H;
  const small = h < 500;
  const marginX = !view3.theme ? 0.2 : 0.1;
  const x = behind ? w * (0.5 + dx * 0.12) : w * (0.5 + dx * (0.5 - marginX));
  const y = behind ? h * 0.78 : h * (0.5 + dy * (!view3.theme ? 0.23 : 0.30));
  const label = dx < 0 ? "左后方" : dx > 0 ? "右后方" : "正后方";
  const color = behind ? "#ffdd77" : "#82ffe2";
  c.save();
  c.translate(x, y);
  if (small) c.scale(0.88, 0.88);
  c.fillStyle = "rgba(5,18,34,.94)";
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.beginPath();
  const width = behind ? 90 : 30;
  c.roundRect(-width / 2, -15, width, 30, 15);
  c.fill();
  c.stroke();
  if (behind) {
    c.font = "bold 14px system-ui";
    c.fillStyle = color;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(label, 10, 0);
    c.translate(-26, 0);
  }
  c.rotate(Math.atan2(dy, dx));
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(8, 0);
  c.lineTo(-6, -7);
  c.lineTo(-3, 0);
  c.lineTo(-6, 7);
  c.closePath();
  c.fill();
  c.restore();
}
