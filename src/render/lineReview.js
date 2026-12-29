import { COURT } from "../game/config/defaults.js";

const stripe = 0.04;

// Coordinates are the simulation's first contact, never the end of a bounce.
// Only the umpire's recorded result can decide IN / OUT.
export function lineReview(clip) {
  const shot = clip?.list.at(-1);
  const f = shot?.frames.at(-1);
  if (!clip?.ground || !shot?.hitter || !clip.winner || shot.netFault || !f ||
      !Number.isFinite(f[6]) || !Number.isFinite(f[1]) || !Number.isFinite(f[2]) || Math.abs(f[2]) > 0.001) return null;
  const x = f[6], y = f[1];
  const side = COURT.singlesHalf - Math.abs(x);
  const back = COURT.halfLen - Math.abs(y);
  const inside = shot.hitter === clip.winner;
  // At a corner, the crossed line takes priority even if the other line is closer.
  const depth = Math.min(side, back);
  if (inside !== (depth >= 0)) return null;
  const painted = inside && depth <= stripe + 1e-8;
  const mm = Math.round(Math.abs(depth) * 1000);
  const offset = mm ? mm + " mm" : depth === 0 ? "0 mm" : "<1 mm";
  return {
    x, y, inside, painted, depth, near: Math.abs(depth) <= 0.12 + 1e-8,
    edge: back < side ? "底线" : "单打边线",
    verdict: !inside ? "出界" : painted ? "压线 · 界内" : "界内",
    detail: depth === 0 ? "正在线外沿" : (inside ? "外沿以内 " : "外沿以外 ") + offset,
  };
}

// Screen axes match the main camera. Both boundaries remain visible at a corner.
export function drawReview(canvas, call) {
  const c = canvas.getContext("2d");
  const {x,y,depth,inside} = call;
  const accent = inside ? "#65f1cb" : "#ff977d";
  const scale = 75 / Math.max(.13, Math.abs(depth));
  const sx = u => 106 + (u - x) * scale;
  const sy = v => 104 + (v - y) * scale;
  c.setTransform(2,0,0,2,0,0);
  c.fillStyle = "#081b30";
  c.fillRect(0,0,490,208);
  c.save();
  c.beginPath();
  c.rect(0,0,212,208);
  c.clip();
  c.fillStyle = "#1b4866";
  c.fillRect(0,0,212,208);
  const { singlesHalf:w, halfLen:l } = COURT;
  for (const inset of [0, stripe]) {
    c.fillStyle = inset ? "#158069" : "#f6fff9";
    c.fillRect(sx(-w+inset),sy(-l+inset),2*(w-inset)*scale,2*(l-inset)*scale);
  }
  c.strokeStyle = "#c4ffef30";
  c.lineWidth = 1;
  for (let i = -5; i <= 5; i++) {
    c.beginPath();
    c.moveTo(106+i*23,0); c.lineTo(106+i*23,208);
    c.moveTo(0,104+i*23); c.lineTo(212,104+i*23);
    c.stroke();
  }
  for (const [r,ink] of [[23,"#092742"],[20,"#f9cd55"],[16,"#062238"],[4,"#fff4b2"]]) {
    c.fillStyle = ink;
    c.beginPath(); c.arc(106,104,r,0,Math.PI*2); c.fill();
  }
  c.restore();
  c.fillStyle = accent;
  c.fillRect(212,0,4,208);
  c.font = "bold 18px system-ui";
  c.fillText("鹰眼回看   /   " + call.edge,236,36);
  c.font = "900 37px system-ui";
  c.fillText(call.verdict,234,95);
  c.fillStyle = "#fff";
  c.font = "bold 24px system-ui";
  c.fillText(call.detail,236,137);
  c.fillStyle = "#a4c6d8";
  c.font = "18px system-ui";
  c.fillText("中心点为首次触地位置",236,181);
  canvas.setAttribute("aria-label", [call.edge, call.verdict, call.detail].join("，"));
}
