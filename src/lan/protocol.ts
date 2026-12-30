type Stamp = { n: number; at: number };
export type ShotKey = "j" | "k" | "l";
export type PlayerInput = { x: number; y: number; key: "" | ShotKey; turn: number };
export type GuestMessage =
  | { type: "ack" | "ping"; at: number }
  | { type: "ready" | "leave" }
  | ({ type: "input" } & PlayerInput);
export type Control = Stamp & (
  | { type: "ack" | "ping" | "ready" | "leave" }
  | ({ type: "input" } & PlayerInput)
);

// Only controls cross from guest to host. Scores and flight data travel the other way.
export function parseControl(raw: string, last: number): Control | undefined {
  if (typeof raw !== "string" || raw.length > 512) return;
  let m: Record<string, unknown>;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m.n !== "number" || !Number.isSafeInteger(m.n) || m.n <= last ||
      typeof m.at !== "number" || !Number.isFinite(m.at)) return;
  const keys = ["type","at","n"];
  if (m.type === "input") {
    const { x, y, key, turn } = m;
    keys.push("x", "y", "key", "turn");
    if (typeof x !== "number" || typeof y !== "number" || Math.abs(x) > 1 || Math.abs(y) > 1 ||
        (key !== "" && key !== "j" && key !== "k" && key !== "l") ||
        typeof turn !== "number" || !Number.isSafeInteger(turn) || turn < 1 ||
        Object.keys(m).some(k => !keys.includes(k))) return;
    return {type: "input", n: m.n, at: m.at, x, y, key, turn};
  }
  if (m.type !== "ack" && m.type !== "ping" && m.type !== "ready" && m.type !== "leave") return;
  if (Object.keys(m).some(k => !keys.includes(k))) return;
  return {type: m.type, n: m.n, at: m.at};
}

export function joinId() {
  const storage = "star-seat" + location.pathname;
  let id: string | null = null;
  try { id = sessionStorage.getItem(storage); } catch {}
  if (!id || !/^[a-f0-9]{32}$/.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(bytes, v => v.toString(16).padStart(2,"0")).join("");
    try { sessionStorage.setItem(storage,id); } catch {}
  }
  return id;
}
