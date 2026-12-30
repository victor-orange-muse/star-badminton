// Only accept controls for the current point and incoming stroke.
export function parseControl(raw, last) {
  if (typeof raw !== "string" || raw.length > 512) return;
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || !Number.isSafeInteger(m.n) || m.n <= last || !Number.isFinite(m.at)) return;
  const keys = ["type","at","n"];
  if (m.type === "input") {
    keys.push("x","y","key","turn");
    if (![m.x,m.y].every(v => Number.isFinite(v) && Math.abs(v)<=1) ||
        !["","j","k","l"].includes(m.key) || !Number.isSafeInteger(m.turn)) return;
  } else if (!["ack","ping","ready","leave"].includes(m.type)) return;
  if (Object.keys(m).some(k => !keys.includes(k))) return;
  return m;
}

export function joinId() {
  const storage = "star-seat" + location.pathname;
  let id;
  try { id = sessionStorage.getItem(storage); } catch {}
  if (!/^[a-f0-9]{32}$/.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(bytes, v => v.toString(16).padStart(2,"0")).join("");
    try { sessionStorage.setItem(storage,id); } catch {}
  }
  return id;
}
