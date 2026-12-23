import { ball, gameState } from "../game/state.js";
import { trajectoryPoint } from "../game/physics/trajectory.js";
import { proj } from "./camera.js";
import { reducedMotion, view3 } from "./state.js";

// Sample only the current shot, so a return never connects to the previous flight.
export function drawFlight(c) {
  const shot = gameState.shot;
  if (!ball.visible || gameState.state !== "rally" || !shot?.path) return;
  const smash = shot.type === "smash";
  const color = smash ? "#ff823d" : "#71faff";
  const head = proj(ball.x, ball.y, ball.z);
  const r = Math.max(4, Math.min(7, view3.H / 95));
  c.save();
  c.lineCap = "round";
  if (gameState.trailOn && !reducedMotion && shot.dur > 0) {
    const span = Math.min(shot.t, (smash ? 0.115 : 0.085) / shot.dur);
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
      c.lineWidth = r * weight * (smash ? 2.6 : 1.7);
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
  // Fixed minimum screen size keeps the cork readable against spectators and court lines.
  c.globalAlpha = 1;
  c.beginPath();
  c.arc(head.x, head.y, r, 0, 2 * Math.PI);
  c.strokeStyle = "#171134";
  c.lineWidth = 4;
  c.stroke();
  c.strokeStyle = color;
  c.lineWidth = 2;
  c.stroke();
  c.fillStyle = "#fff";
  c.fill();
  c.restore();
}
