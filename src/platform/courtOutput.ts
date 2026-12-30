interface CourtOutput {
  hasVoice(): boolean;
  hasMotor(): boolean;
  score(first: number, second: number): void;
  stopCall(): void;
  pulse(ms: number): void;
  pulseImpact?(ms: number, amplitude: number): void;
}

declare global {
  interface Window { StarCourt?: CourtOutput }
}

// Use only on-device voices. No audio requests during offline play.
const native = window.StarCourt;
const synth = window.speechSynthesis;
let voice: SpeechSynthesisVoice | undefined;
function selectVoice() {
  voice = synth?.getVoices().find(v => v.localService && /^zh[-_](CN|Hans)(?:[-_]|$)/i.test(v.lang));
}
selectVoice();
synth?.addEventListener("voiceschanged", selectVoice);

export function canAnnounce() {
  return !!native?.hasVoice() || !!voice;
}

let speaking: SpeechSynthesisUtterance | CourtOutput | null = null;
export function stopCall() {
  if (!speaking) return;
  const active = speaking;
  speaking = null;
  if (native && active === native) native.stopCall();
  else synth?.cancel();
}

export function callScore(first: number, second: number) {
  stopCall();
  if (native?.hasVoice()) {
    native.score(first, second);
    speaking = native;
  } else if (voice) {
    const n = "零一二三四五六七";
    const call = new SpeechSynthesisUtterance(n[first] + "比" + n[second]);
    call.voice = voice;
    call.lang = voice.lang;
    call.rate = 1.16;
    call.volume = 0.78;
    call.onend = call.onerror = () => { if (speaking === call) speaking = null; };
    speaking = call;
    synth.speak(call);
  }
}

export const canPulse = native ? native.hasMotor() : !!navigator.vibrate && matchMedia("(pointer:coarse)").matches;
export function pulse(ms: number, amplitude: number) {
  if (!canPulse || document.hidden) return;
  if (native?.pulseImpact) native.pulseImpact(ms, amplitude);
  else if (native) native.pulse(ms);
  else navigator.vibrate(ms);
}
