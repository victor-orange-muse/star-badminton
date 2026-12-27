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

export function initScheme() {
  const change = document.getElementById("switch26");
  const schemes = document.querySelectorAll("[data-scheme]");
  const six = () => document.getElementById("pad3").hidden;
  function sync() {
    const mode = six() ? "6" : "3";
    document.getElementById("schemeName").textContent = six() ? "六键" : "三键";
    for (const button of schemes)
      button.setAttribute("aria-pressed", String(button.dataset.scheme === mode));
  }
  for (const button of schemes) {
    button.onclick = () => {
      if ((button.dataset.scheme === "6") !== six()) change.click();
    };
  }
  change.addEventListener("click", () => {
    sync();
    savePreference("sixKeys", six());
    change.dispatchEvent(new Event("schemechange"));
  });
  if (readPreference("sixKeys", false) !== six()) change.click();
  sync();
}
