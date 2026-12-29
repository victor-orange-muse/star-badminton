// The legacy shot resolver still speaks three internal action IDs. Keep
// physical key names out of that interface, including for pointer input.
export const actionIds = ["z", "x", "c"];
export const threeKeys = "JKL";
export const sixKeys = "UIOJKL";
export const sixSlots = [0, 2, 4, 1, 3, 5];

export function shotBinding(mode, key) {
  if (mode === "dynamic" || key.length !== 1) return null;
  const six = mode === "classic" || mode === "6";
  const button = (six ? sixKeys : threeKeys).indexOf(key.toUpperCase());
  if (button < 0) return null;
  return {button, index: button % 3, fixed: six ? sixSlots[button] : null};
}

// Keep the previous three/six options accessible to regression tests only.
// Existing classic and dynamic choices remain explicit user preferences.
export function initialSchemes(read, legacy) {
  const wasSix = read("sixKeys", null);
  const primary = read("dynamic", false) ? "dynamic" :
    legacy && !read("modern", wasSix === null) ? "3" : "modern";
  const six = legacy && !read("classic", false) ? "6" : "classic";
  return { primary, six, selected: wasSix ? six : primary };
}
