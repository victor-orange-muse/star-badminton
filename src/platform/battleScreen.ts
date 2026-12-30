const touch = matchMedia("(pointer: coarse)");
const root = document.documentElement;
let owned = false;

export async function enterBattleScreen() {
  if (!touch.matches || !document.fullscreenEnabled || document.fullscreenElement) return;
  try {
    await root.requestFullscreen({ navigationUI: "hide" });
    owned = document.fullscreenElement === root;
    if (!owned) return;
    if (!document.getElementById("menuOverlay")!.hidden) return leaveBattleScreen();
    const orientation: ScreenOrientation & {lock?(mode: "landscape"): Promise<void>} = screen.orientation;
    await orientation?.lock?.("landscape");
  } catch {
    // Some mobile browsers allow fullscreen but only rotate with the device.
  }
}

export function leaveBattleScreen() {
  if (owned && document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
}

export function initBattleScreen() {
  const button = document.getElementById("battleScreen")!;
  const lobby = document.getElementById("lobbyScreen")!;
  const desktop = matchMedia("(pointer: fine) and (min-width: 800px) and (orientation: landscape)");
  function sync() {
    if (!document.fullscreenElement) owned = false;
    button.hidden = !(touch.matches || desktop.matches) || !document.fullscreenEnabled;
    lobby.hidden = !desktop.matches || !document.fullscreenEnabled;
    const label = document.fullscreenElement ? "退出全屏" : "全屏";
    button.querySelector("span")!.textContent = label;
    for (const control of [button, lobby]) {
      control.setAttribute("aria-pressed", String(!!document.fullscreenElement));
      control.setAttribute("aria-label", label);
      control.title = label;
    }
  }
  // A desktop player who explicitly enters full screen keeps it on returning home.
  lobby.onclick = button.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (touch.matches) await enterBattleScreen();
      else await root.requestFullscreen();
    } catch { sync(); }
  };
  document.addEventListener("fullscreenchange", sync);
  touch.addEventListener("change", sync);
  desktop.addEventListener("change", sync);
  sync();
}
