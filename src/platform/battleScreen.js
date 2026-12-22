const touch = matchMedia("(pointer: coarse)");
const root = document.documentElement;
let owned = false;

export async function enterBattleScreen() {
  if (!touch.matches || !document.fullscreenEnabled || document.fullscreenElement) return;
  try {
    await root.requestFullscreen({ navigationUI: "hide" });
    owned = document.fullscreenElement === root;
    if (!owned) return;
    if (!document.getElementById("menuOverlay").hidden) return leaveBattleScreen();
    await screen.orientation?.lock?.("landscape");
  } catch {
    // Some mobile browsers allow fullscreen but only rotate with the device.
  }
}

export function leaveBattleScreen() {
  if (owned && document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
}

export function initBattleScreen() {
  const button = document.getElementById("battleScreen");
  function sync() {
    if (!document.fullscreenElement) owned = false;
    button.hidden = !touch.matches || !document.fullscreenEnabled;
    button.textContent = document.fullscreenElement ? "退出全屏" : "全屏";
  }
  button.onclick = () => (document.fullscreenElement ? leaveBattleScreen() : enterBattleScreen());
  document.addEventListener("fullscreenchange", sync);
  touch.addEventListener("change", sync);
  sync();
}
