/** Only primitive snapshots cross the game/UI boundary. No live actors or paths. */
const target = new EventTarget();

export function onMatchEvent(type, listener) {
  const receive = (event) => listener(event.detail);
  target.addEventListener(type, receive);
  return () => target.removeEventListener(type, receive);
}

export function emitMatchEvent(type, detail = {}) {
  target.dispatchEvent(new CustomEvent(type, { detail: Object.freeze(detail) }));
}
