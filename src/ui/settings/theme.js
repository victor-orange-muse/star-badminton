import { view3 } from "../../render/state.js";

const palettes = {
  A: [0x070f1d, 0x315e86, 0x1a7565, 0x249c76, 0xffffff, 0xffffff],
  B: [0x150d31, 0x321b62, 0x155f94, 0x237fc0, 0x8065a8, 0x241257],
  C: [0x101d23, 0x17343c, 0x16625b, 0x218471, 0xffffff, 0x241257],
  mobile: [0x070f1d, 0x315e86, 0x1a7565, 0x249c76, 0xffffff, 0xffffff],
};
export function initTheme() {
  const desktop = matchMedia("(pointer:fine) and (min-width:800px) and (orientation:landscape)");
  const buttons = document.querySelectorAll("[data-theme]");
  let choice = "A";
  try {
    const value = localStorage.getItem("star.desktop");
    if (["A", "B", "C"].includes(value)) choice = value;
  } catch {}
  function apply() {
    const theme = desktop.matches ? choice : "";
    for (const button of buttons) {
      document.body.classList.toggle(button.dataset.theme, button.dataset.theme === theme);
      button.setAttribute("aria-pressed", String(button.dataset.theme === choice));
    }
    if (!view3.arena) return;
    view3.theme = theme;
    const { floor, mat, matInner, crowdMesh, standMesh, signs, chair } = view3.arena;
    const colors = palettes[theme || "mobile"];
    view3.scene3.background.setHex(colors[0]);
    view3.scene3.fog.color.setHex(colors[0]);
    [floor, mat, matInner, crowdMesh, standMesh].forEach((o, i) => o.material.color.setHex(colors[i + 1]));
    chair.visible = crowdMesh.visible = standMesh.visible = theme !== "C";
    signs.forEach((o) => (o.visible = theme !== "C"));
    view3.shuttle3.children[2].material.color.setHex(theme === "C" ? 0xe1ff6a : 0xffffff);
  }
  for (const button of buttons)
    button.onclick = () => {
      choice = button.dataset.theme;
      apply();
      try {
        localStorage.setItem("star.desktop", choice);
      } catch {}
    };
  desktop.addEventListener("change", apply);
  apply();
}
