import { input } from "../game/state.js";

const shotInput = {};
shotInput.held26 = null;
shotInput.six26 = false;
shotInput.modern = false;
shotInput.dynamic = false;
shotInput.classic = false;
shotInput.start26 = 0;
shotInput.strokes26 = 0;
const arrows26 = new Set();
function axis26(i) {
  return i
    ? Number(arrows26.has("ArrowUp")) - Number(arrows26.has("ArrowDown"))
    : Number(arrows26.has("ArrowRight")) - Number(arrows26.has("ArrowLeft"));
}
function movementAxis27(i) {
  const k = input.keys;
  const x = Number(!!k.right) - Number(!!k.left) + input.joyX;
  const y = Number(!!k.down) - Number(!!k.up) + input.joyY;
  if (x * x + y * y > 0.0064) return i ? y : x;
  if (shotInput.modern || shotInput.dynamic || shotInput.classic) return 0; // Arrows select a lane. Only WASD and the stick move the player.
  if (shotInput.held26)
    return shotInput.held26.preMove361?.[i] === axis26(i) ? (i ? -axis26(1) : axis26(0)) : 0;
  return i ? -axis26(1) : axis26(0);
}

export { arrows26, axis26, movementAxis27, shotInput };
