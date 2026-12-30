import { requestRoomExit } from "../platform/roomHost.ts";
import { stickVector } from "../input/thumb.js";
import type { ShotKey } from "./protocol.ts";

type Action = (key: ShotKey) => void;
const held = new Set<string>();
const panel = document.querySelector<HTMLDialogElement>("#lanRoom")!;
const stick = document.getElementById("lanStick")!;
const handle = stick.querySelector("i")!;
let pointer: number | null = null;
let action: Action | null = null;
let axis = {x:0,y:0};

function isShot(key?: string): key is ShotKey {
  return key === "j" || key === "k" || key === "l";
}

export function direction() {
  const key = (k: string) => Number(held.has(k));
  const x = key("d")-key("a") || axis.x, y = key("s")-key("w") || axis.y;
  const length = Math.max(1,Math.hypot(x,y));
  return {x:x/length,y:y/length};
}

export function clearDirection() {
  pointer = null;
  held.clear();
  axis = {x:0,y:0};
  handle.style.transform = "";
}

export function bindControls(fn: Action | null) {
  action = fn;
  clearDirection();
}

for (const type of ["keydown","keyup"] as const) {
  window.addEventListener(type,e=>{
    if (!action) return;
    e.stopImmediatePropagation();
    if (panel.open) return;
    if (e.key==="Escape") { if (e.type==="keydown") requestRoomExit(); return; }
    const key = e.key.toLowerCase();
    if (e.type === "keyup") held.delete(key);
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.type === "keydown" && !e.repeat) {
      if (key===" " || isShot(key)) action(key===" "?"k":key);
      else held.add(key);
    }
    e.preventDefault();
  },true);
}
window.addEventListener("blur",clearDirection);
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-lan]")) b.onpointerdown = e=>{
  e.preventDefault();
  if (isShot(b.dataset.lan)) action?.(b.dataset.lan);
};
function move(e: PointerEvent) {
  if (pointer !== e.pointerId) return;
  const rect = stick.getBoundingClientRect(), r=rect.width/2;
  axis = stickVector((e.clientX-rect.left-r)/r,(e.clientY-rect.top-r)/r,!!(axis.x||axis.y),true);
  handle.style.transform = "translate("+axis.x*r*.64+"px,"+axis.y*r*.64+"px)";
}
stick.onpointerdown = e=>{
  if (pointer != null) return;
  pointer = e.pointerId;
  stick.setPointerCapture(pointer);
  move(e);
};
stick.onpointermove = move;
stick.onlostpointercapture = stick.onpointercancel = stick.onpointerup = e=>{
  if (pointer === e.pointerId) clearDirection();
};
