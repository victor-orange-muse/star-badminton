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
  if (view3.focus && elapsed < 0.16 && !reducedMotion && view3.followMode !== "first" && !shot.type.startsWith("serve")) {
    // The open half of the contact arc always faces the departing cork.
    const p = proj(shot.fromX, shot.fromY, shot.fromZ);
    const exit = Math.atan2(head.y - p.y, head.x - p.x);
    const t = elapsed / 0.16;
    const energy = clamp(shot.speedKmh / 370, 0, 1);
    const radius = 4 + (1 - (1 - t) ** 3) * (6 + energy * 15);
    c.translate(p.x, p.y);
    c.rotate(exit);
    c.globalAlpha = (1 - t * t) * (shot.quality === "weak" ? 0.45 : 0.93);
    c.strokeStyle = smash ? "#ffba55" : shot.quality === "perfect" ? "#ffec97" : "#bcfff0";
    c.lineWidth = 1.35 + energy * 1.8;
    c.beginPath();
    c.arc(0, 0, radius, 1.08, Math.PI * 2 - 1.08);
    c.stroke();
    if (smash || shot.quality === "perfect") {
      c.lineWidth = 1.4;
      for (let i = -2; i <= 2; i++) {
        const a = Math.PI + i * 0.73;
        const x = Math.cos(a), y = Math.sin(a);
        const outer = radius + (i % 2 === 0 ? 11 : 6) * energy;
        c.beginPath();
        c.moveTo(x * (radius + 2), y * (radius + 2));
        c.lineTo(x * outer, y * outer);
        c.stroke();
      }
    }
  } else if (smash && elapsed < 0.16 && !reducedMotion) {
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
