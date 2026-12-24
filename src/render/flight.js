import { ball, gameState } from "../game/state.js";
import { trajectoryPoint } from "../game/physics/trajectory.js";
import { pixelsPerMeter, SKIRT_DIAMETER } from "./shuttle.js";
import { proj } from "./camera.js";
import { reducedMotion, view3 } from "./state.js";

// Sample only the current shot, so a return never connects to the previous flight.
export function drawFlight(c) {
  const shot = gameState.shot;
  if (!ball.visible || gameState.state !== "rally" || !shot?.path) return;
  if (view3.shuttleCue) {
    drawDirection(c, view3.shuttleCue);
    return;
  }
  const smash = shot.type === "smash";
  const color = smash ? "#ff823d" : "#71faff";
  const head = proj(ball.x, ball.y, ball.z);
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
  if (smash && elapsed < 0.16 && !reducedMotion) {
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
