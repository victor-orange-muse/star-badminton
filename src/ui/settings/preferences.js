// In private browsing the controls still work for the lifetime of this page.
export function readPreference(name, fallback) {
  try {
    const value = localStorage.getItem("star.options." + name);
    if (value === "true" || value === "false") return value === "true";
  } catch {}
  return fallback;
}

export function savePreference(name, enabled) {
  try { localStorage.setItem("star.options." + name, String(enabled)); } catch {}
}

export function initScheme(setShotScheme) {
  const change = document.getElementById("switch26");
  const schemes = document.querySelectorAll("[data-scheme]");
  const names = { dynamic: "动感", modern: "现代", 3: "三键", 6: "六键" };
  const modern = readPreference("modern", readPreference("sixKeys", null) === null);
  let primary = readPreference("dynamic", false) ? "dynamic" : modern ? "modern" : "3";
  let selected;

  function select(mode, save = true) {
    if (mode === selected) return;
    selected = mode;
    if (mode !== "6") primary = mode;
    setShotScheme(mode);
    change.dataset.schemeName = mode;
    change.textContent = names[mode] + " · 换" + names[mode === "6" ? primary : "6"];
    document.getElementById("schemeName").textContent = names[mode];
    for (const button of schemes)
      button.setAttribute("aria-pressed", String(button.dataset.scheme === mode));
    document.getElementById("schemeGuide").textContent = {
      dynamic: "自动跑位和回中。每拍点一次击球，左右选边，上滑打深，下滑放网。",
      modern: "点按打中路，左滑或右滑选边，松手出拍。按住不会换球路。",
      3: "轻点打快球，长按换球路或蓄力，滑动瞄准。",
      6: "每个键对应一种球路，按住滑动瞄准，松手出拍。",
    }[mode];
    for (const item of document.querySelectorAll("#hot [data-modern]")) {
      const hint = item.dataset[mode] || item.dataset.original;
      const split = hint.lastIndexOf(" ");
      const key = document.createElement("kbd");
      key.textContent = hint.slice(0, split);
      item.replaceChildren(key, hint.slice(split));
    }
    if (save) {
      savePreference("sixKeys", mode === "6");
      savePreference("dynamic", primary === "dynamic");
      savePreference("modern", primary === "modern");
    }
    change.dispatchEvent(new Event("schemechange"));
  }
  for (const button of schemes) button.onclick = () => select(button.dataset.scheme);
  change.onclick = () => select(selected === "6" ? primary : "6");
  select(readPreference("sixKeys", false) ? "6" : primary, false);
}
