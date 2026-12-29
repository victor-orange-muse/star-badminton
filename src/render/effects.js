import { drawFlight } from "./flight.js";
import { TUNING } from "../game/config/defaults.js";
import { contextOf, evaluateContact } from "../game/contact.js";
import { clamp, rand } from "../game/math.js";
import { effReachOf, playerReachFor } from "../game/movement.js";
import { ball, floats, gameState, particles, player } from "../game/state.js";
import { shotInput } from "../input/axis.js";
import { proj } from "./camera.js";
import { view3 } from "./state.js";

function addFloat(x, y, z, text, color, size) {
  if (view3.focus && ["完美", "好球", "勉强"].includes(text)) return;
  var p = proj(x, y, z);
  floats.push({ x: p.x, y: p.y, text: text, color: color, size: size || 28, life: 0, max: 1.0 });
}
function burst(x, y, z, color, n, speed) {
  var p = proj(x, y, z);
  for (var i = 0; i < n; i++) {
    var a = Math.random() * 6.283,
      sp = rand(0.3, 1) * (speed || 220);
    particles.push({
      x: p.x,
      y: p.y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 90,
      life: 0,
      max: rand(0.35, 0.7),
      color: color,
      r: rand(2.5, 5.5),
    });
  }
}
function drawFxOverlay() {
  if (!view3.fxCtx) return;
  var c = view3.fxCtx;
  c.clearRect(0, 0, view3.W, view3.H);
  chargeFX29(c);
  // 击球窗口提示（头顶亮字）
  if (!view3.focus && gameState.state === "rally" && gameState.shot && gameState.shot.hitter === "cpu" && ball.y > -0.05) {
    var wc = evaluateContact(player, true);
    if (
      wc.dxy <= playerReachFor(wc, gameState.shot.type) &&
      ball.z >= 0.05 &&
      ball.z <= effReachOf(player) + 0.1
    ) {
      var wp = proj(player.x, player.y, 1.95);
      if (view3.followMode === "first") {
        wp.x = view3.W / 2;
        const target = proj(ball.x, ball.y, ball.z);
        // Give the cork a clear lane on low returns, including the full hint width.
        wp.y = view3.H * (view3.shuttleCue?.behind || target.y < view3.H * 0.55 ? 0.67 : 0.4);
      }
      const back30 = (shotInput.held26?.ctx || gameState.pendingHit?.ctx || contextOf(player)) === "back";
      const low30 = wc.z < (back30 ? 1.48 : 1.32);
      const hint30 = low30
        ? back30
          ? "点低 · 杀球易下网"
          : "点低 · 长按 Z 挑球"
        : wc.sweet30
          ? "抢到高点"
          : wc.handDetail === "反手"
            ? "侧身回球"
            : wc.quality === "perfect"
              ? "好点"
              : "可击球";
      var wTxt = wc.handDetail + " · " + hint30;
      wp.x = clamp(wp.x, Math.min(114, view3.W / 2), Math.max(view3.W - 114, view3.W / 2));
      c.font = "900 17px 'PingFang SC','Microsoft YaHei',sans-serif";
      c.textAlign = "center";
      c.lineWidth = 5;
      c.strokeStyle = "rgba(10,30,20,.88)";
      c.strokeText(wTxt, wp.x, wp.y);
      if (low30) c.fillStyle = "#ffb99a";
      else c.fillStyle = wc.quality === "perfect" ? "#ffd23f" : wc.quality === "good" ? "#7df9ff" : "#ffb3c2";
      c.fillText(wTxt, wp.x, wp.y);
    }
  }
  if (!view3.focus) particles.forEach(function (p) {
    c.globalAlpha = 1 - p.life / p.max;
    c.fillStyle = p.color;
    c.beginPath();
    c.arc(p.x, p.y, p.r, 0, 6.29);
    c.fill();
  });
  c.globalAlpha = 1;
  c.textAlign = "center";
  floats.forEach(function (f) {
    c.globalAlpha = 1 - Math.pow(f.life / f.max, 2);
    c.font = "900 " + f.size + "px 'PingFang SC','Microsoft YaHei',sans-serif";
    c.lineWidth = 5;
    c.strokeStyle = "rgba(20,8,50,.88)";
    c.strokeText(f.text, f.x, f.y);
    c.fillStyle = f.color;
    c.fillText(f.text, f.x, f.y);
  });
  c.globalAlpha = 1;
  drawFlight(c);
}

const chargeEffect = {};
chargeEffect.ring29 = null;
function fill29(h) {
  return clamp(
    Math.max(gameState.timeNow - h.at, (performance.now() - h.ms) / 1000) / TUNING.chargeFull,
    0,
    1,
  );
}
function chargeFX29(c) {
  const h = shotInput.held26;
  c.save();
  if (h && h.index === 2 && h.fixed == null && gameState.state === "rally") {
    const v = fill29(h),
      p = proj(player.x, player.y, 0);
    const eye = view3.followMode === "first";
    const x = eye ? view3.W * 0.5 : clamp(p.x, 35, view3.W - 35),
      y = eye ? view3.H * 0.71 : clamp(p.y + 18, 12, view3.H - 12);
    c.lineCap = "round";
    c.lineWidth = 7;
    c.strokeStyle = "#21133cd0";
    c.beginPath();
    c.moveTo(x - 27, y);
    c.lineTo(x + 27, y);
    c.stroke();
    c.lineWidth = 4;
    c.strokeStyle = v >= 1 ? "#fff69a" : "#ffc44f";
    c.shadowColor = "#ff9911";
    c.shadowBlur = v >= 1 ? 10 : 3;
    c.beginPath();
    c.moveTo(x - 27, y);
    c.lineTo(x - 27 + 54 * v, y);
    c.stroke();
  }
  if (chargeEffect.ring29) {
    const f = (gameState.timeNow - chargeEffect.ring29.t) / 0.17;
    if (f >= 1 || f < 0) chargeEffect.ring29 = null;
    else {
      const p = proj(chargeEffect.ring29.x, chargeEffect.ring29.y, chargeEffect.ring29.z),
        r = (9 + 42 * (1 - (1 - f) ** 2)) * chargeEffect.ring29.power;
      c.globalAlpha = (1 - f) ** 1.6;
      c.lineWidth = 3 * (1 - f) + 1;
      c.strokeStyle = "#fff9c6";
      c.shadowBlur = 8;
      c.shadowColor = "#ff9f27";
      c.beginPath();
      c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.stroke();
      c.lineWidth = 2;
      c.strokeStyle = "#ffce42";
      for (let j = 0; j < 10; j++) {
        const rad = (j * Math.PI) / 5 + 0.3,
          dx = Math.cos(rad),
          dy = Math.sin(rad);
        c.beginPath();
        c.moveTo(p.x + dx * r * 1.12, p.y + dy * r * 1.12);
        c.lineTo(p.x + dx * r * 1.52, p.y + dy * r * 1.52);
        c.stroke();
      }
    }
  }
  c.restore();
}

export { addFloat, burst, chargeEffect, drawFxOverlay, fill29 };
