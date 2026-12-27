import { classicEdgeRoom } from "../../input/classic.js";

const storageKey = "star.touch.layout.v1";
const get = (id) => document.getElementById(id);
const clamp = (n, low, high) => Math.max(low, Math.min(n, high));

export function initKeyLayout(menu) {
  const mobile = matchMedia("(orientation: landscape) and (pointer: coarse)");
  const size = get("keySize"),
    fade = get("keyFade"),
    targets = get("keyTargets");
  let layouts = {},
    keys = [],
    mode,
    selected,
    editing = false;
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    if (data && typeof data === "object" && !Array.isArray(data)) layouts = data;
  } catch {
    /* Storage can be unavailable in private browsing. */
  }

  function paint(key) {
    const { node, rect, x, y, scale, opacity, target } = key;
    node.style.translate = x + "px " + y + "px";
    node.style.scale = scale;
    node.style.opacity = opacity === 1 ? "" : opacity;
    if (target)
      Object.assign(target.style, {
        left: rect.left + x + "px",
        top: rect.top + y + "px",
        width: rect.width + "px",
        height: rect.height + "px",
        scale,
      });
  }

  function place(key, x, y, scale) {
    const { rect, node } = key;
    const w = (rect.width * scale) / 2,
      h = (rect.height * scale) / 2;
    const cx = clamp(
      rect.x + rect.width / 2 + x,
      (node === get("joy") ? 0 : innerWidth / 2) + w + 4,
      (node === get("joy") ? innerWidth / 2 : innerWidth) - w - 4,
    );
    const cy = clamp(
      rect.y + rect.height / 2 + y,
      get("switch26").getBoundingClientRect().bottom + h + 3,
      innerHeight - h - 4,
    );
    if (cy + h > innerHeight || Math.min(w, h) < 20) return false;
    for (const other of keys) {
      if (other === key) continue;
      const r = other.node.getBoundingClientRect();
      const dx = (cx - r.x - r.width / 2) / (w + r.width / 2);
      const dy = (cy - r.y - r.height / 2) / (h + r.height / 2);
      if (dx * dx + dy * dy < 0.99) return false;
    }
    Object.assign(key, { x: cx - rect.x - rect.width / 2, y: cy - rect.y - rect.height / 2, scale });
    paint(key);
    return true;
  }

  function select(key) {
    selected = key;
    for (const item of keys) item.target.classList.toggle("chosen", item === key);
    size.value = Math.round(key.scale * 100);
    fade.value = Math.round(key.opacity * 100);
    get("keyTitle").textContent = key.name;
  }

  function addTarget(key) {
    const button = document.createElement("button");
    key.target = button;
    button.setAttribute("aria-label", key.name);
    targets.append(button);
    paint(key);
    let drag;
    button.onpointerdown = (e) => {
      select(key);
      button.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX - key.x, y: e.clientY - key.y };
    };
    button.onpointermove = (e) => {
      if (drag?.id === e.pointerId) place(key, e.clientX - drag.x, e.clientY - drag.y, key.scale);
    };
    button.onlostpointercapture = () => {
      drag = null;
    };
    button.onclick = () => select(key);
  }

  function load(reset = false) {
    for (const { node } of keys) Object.assign(node.style, { translate: "", scale: "", opacity: "" });
    targets.replaceChildren();
    keys = [];
    if (!mobile.matches) return;
    const pad = get("pad3").hidden ? get("sixpad") : get("pad3");
    const dynamic = !get("dynamicHit").hidden;
    mode = dynamic ? "dynamicHit" : pad.classList.contains("classic") ? "classic" : pad.id;
    const nodes = dynamic ? [get("joy"), get("dynamicHit")] : [get("joy"), ...pad.children, get("step36")];
    keys = nodes.map((node, i) => ({
      node,
      rect: node.getBoundingClientRect(),
      x: 0,
      y: 0,
      scale: 1,
      opacity: 1,
      name: i === 0 ? "摇杆" : node.id === "dynamicHit" ? "击球" : i === nodes.length - 1 ? "步法" : "击球 " + i,
    }));
    // Reserve a full swipe from the centre of the rightmost classic button.
    // Keep the original coordinate system for custom and previously saved layouts.
    if (mode === "classic" && (reset || !layouts[mode])) {
      const right = keys[3].rect;
      const room = innerWidth - (right.x + right.width / 2);
      if (room < classicEdgeRoom) {
        for (const key of keys.slice(1)) {
          key.x = room - classicEdgeRoom;
          paint(key);
        }
      }
    }
    if (!reset)
      keys.forEach((key, i) => {
        const saved = layouts[mode]?.[i];
        if (!Array.isArray(saved) || saved.length !== 4 || !saved.every(Number.isFinite)) return;
        const [x, y, s, a] = saved;
        key.opacity = clamp(a, 0.35, 1);
        Object.assign(key, { x: x * innerWidth, y: y * innerHeight, scale: clamp(s, 0.8, 1.35) });
        paint(key);
      });
    // Check all saved positions together, including keys that traded places.
    if (!reset && layouts[mode] && keys.some((k) => !place(k, k.x, k.y, k.scale))) return load(true);
    if (editing) {
      keys.forEach(addTarget);
      select(keys[1]);
    }
  }

  size.oninput = () => {
    if (!place(selected, selected.x, selected.y, +size.value / 100))
      size.value = Math.round(selected.scale * 100);
  };
  fade.oninput = () => {
    selected.opacity = +fade.value / 100;
    paint(selected);
  };
  get("editKeys").onclick = () => {
    editing = true;
    menu.classList.add("editing");
    menu.scrollTop = 0;
    load();
  };
  get("resetKeys").onclick = () => load(true);
  function close() {
    editing = false;
    menu.classList.remove("editing");
    load();
  }
  get("cancelKeys").onclick = close;
  get("saveKeys").onclick = () => {
    layouts[mode] = keys.map((k) => [k.x / innerWidth, k.y / innerHeight, k.scale, k.opacity]);
    try {
      localStorage.setItem(storageKey, JSON.stringify(layouts));
    } catch {
      get("editKeys").textContent = "自定义横屏键位 · 仅本次有效";
    }
    close();
  };
  get("switch26").addEventListener("schemechange", () => load());
  window.addEventListener("resize", close);
  load();
}
