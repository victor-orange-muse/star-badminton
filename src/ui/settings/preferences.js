import { initialSchemes } from "../../input/bindings.js";
import { classicSettings } from "../../input/classic.js";

function initClassicOptions() {
  const legacy = document.getElementById("legacyTraining");
  legacy.onclick = () => {
    classicSettings.legacyTraining = !classicSettings.legacyTraining;
    legacy.setAttribute("aria-pressed", String(classicSettings.legacyTraining));
  };
  const toggle = document.getElementById("showClassicAim");
  classicSettings.showAim = readPreference("classicAim", true);
  function showAim() {
    toggle.setAttribute("aria-pressed", String(classicSettings.showAim));
  }
  toggle.onclick = () => {
    classicSettings.showAim = !classicSettings.showAim;
    savePreference("classicAim", classicSettings.showAim);
    showAim();
  };
  showAim();
  const controls = document.querySelectorAll("#classicOptions input");
  for (const slider of controls) {
    const key = slider.name;
    function apply() {
      classicSettings[key] = slider.valueAsNumber;
      slider.nextElementSibling.value = slider.value + (key === "sensitivity" ? "%" : " px");
    }
    try {
      const saved = localStorage.getItem("star.classic." + key);
      if (saved !== null && +saved >= +slider.min && +saved <= +slider.max) slider.value = saved;
    } catch {}
    slider.oninput = () => {
      apply();
      try { localStorage.setItem("star.classic." + key, slider.value); } catch {}
    };
    apply();
  }
  document.getElementById("resetClassic").onclick = () => {
    for (const slider of controls) {
      slider.value = slider.defaultValue;
      slider.oninput();
    }
    if (!classicSettings.showAim) toggle.click();
    if (classicSettings.legacyTraining) legacy.click();
  };
}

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
  const legacy = new URLSearchParams(location.search).get("legacyControls") === "1";
  if (!legacy) document.querySelector(".schemes.legacy").remove();
  const schemes = document.querySelectorAll("[data-scheme]");
  initClassicOptions();
  const names = { classic: "经典", dynamic: "动感", modern: "现代", 3: "三键", 6: "六键" };
  const initial = initialSchemes(readPreference, legacy);
  let { primary, six } = initial;
  let selected;

  function select(mode, save = true) {
    if (mode === selected) return;
    selected = mode;
    const isSix = mode === "6" || mode === "classic";
    if (isSix) six = mode;
    else primary = mode;
    document.getElementById("classicOptions").hidden = mode !== "classic";
    document.getElementById("showClassicAim").hidden = mode !== "classic";
    document.getElementById("legacyTraining").hidden = mode !== "classic";
    document.getElementById("footBtn").hidden = mode === "classic" || mode === "dynamic";
    change.dataset.schemeName = mode;
    change.textContent = names[mode] + " · 换" + names[isSix ? primary : six];
    document.getElementById("schemeName").textContent = names[mode];
    for (const button of schemes)
      button.setAttribute("aria-pressed", String(button.dataset.scheme === mode));
    const touch = matchMedia("(pointer: coarse)").matches;
    document.getElementById("schemeGuide").textContent = {
      classic: touch ? "手动跑位，拖动球键瞄准。高远轻点就能打深，上滑微调，下滑收短。" :
        "WASD 跑位，UIO / JKL 选球。按住球键点 A / D 选边、W / S 调深浅，松开球键出拍。",
      dynamic: touch ? "左手摇杆抢位，右手每拍点一次。左右滑选边，上滑打深，下滑放网。" :
        "WASD 抢位，空格击球。按住空格点 A / D 选边、W / S 调深浅。",
      modern: touch ? "短按打前一种，长按打后一种。左右选边，上滑加深，下滑收短，松手出拍。" :
        "JKL 短按平高、软压、点杀，长按高远、慢吊、重杀。WASD 跑位，按住球键点方向键选边、调深浅。",
      3: "轻点打快球，长按换球路或蓄力，滑动瞄准。",
      6: "每个键对应一种球路，按住滑动瞄准，松手出拍。",
    }[mode];
    document.getElementById("tips").textContent = document.getElementById("schemeGuide").textContent;
    for (const item of document.querySelectorAll("#hot [data-modern]")) {
      const hint = item.dataset[mode] || item.dataset.original;
      const split = hint.lastIndexOf(" ");
      const key = document.createElement("kbd");
      key.textContent = hint.slice(0, split);
      item.replaceChildren(key, hint.slice(split));
    }
    setShotScheme(mode);
    if (save) {
      savePreference("sixKeys", isSix);
      savePreference("classic", six === "classic");
      savePreference("dynamic", primary === "dynamic");
      savePreference("modern", primary === "modern");
    }
    change.dispatchEvent(new Event("schemechange"));
  }
  for (const button of schemes) button.onclick = () => select(button.dataset.scheme);
  change.onclick = () => select(selected === six ? primary : six);
  select(initial.selected, false);
}
