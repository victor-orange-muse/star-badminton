import { stickVector } from "../input/thumb.js";

const held = new Set();
const stick = document.getElementById("lanStick");
let pointer, action, axis = {x:0,y:0};

export function direction() {
  const key = k => Number(held.has(k));
  const x = key("d")-key("a") || axis.x, y = key("s")-key("w") || axis.y;
  const length = Math.max(1,Math.hypot(x,y));
  return {x:x/length,y:y/length};
}

export function clearDirection() {
  pointer = null;
  held.clear();
  axis = {x:0,y:0};
  stick.firstElementChild.style.transform = "";
}

export function bindControls(fn) {
  action = fn;
  clearDirection();
}

for (const type of ["keydown","keyup"]) {
  window.addEventListener(type,e=>{
    if (!action) return;
    e.stopImmediatePropagation();
    if (document.getElementById("lanRoom").open) return;
    if (e.key==="Escape") { window.leaveStarRoom(); return; }
    const key = e.key.toLowerCase();
    if (e.type === "keyup") held.delete(key);
    else if (!e.repeat) {
      if (["j","k","l"," "].includes(key)) action(key===" "?"k":key);
      else held.add(key);
    }
    if (!e.ctrlKey && !e.metaKey) e.preventDefault();
  },true);
}
window.addEventListener("blur",clearDirection);
for (const b of document.querySelectorAll("[data-lan]")) b.onpointerdown = e=>{
  e.preventDefault();
  action?.(b.dataset.lan);
};
function move(e) {
  if (pointer !== e.pointerId) return;
  const rect = stick.getBoundingClientRect(), r=rect.width/2;
  axis = stickVector((e.clientX-rect.left-r)/r,(e.clientY-rect.top-r)/r,!!(axis.x||axis.y),true);
  stick.firstElementChild.style.transform = "translate("+axis.x*r*.64+"px,"+axis.y*r*.64+"px)";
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
