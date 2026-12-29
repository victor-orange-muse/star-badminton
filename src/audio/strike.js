// One continuous waveform per impact. Burst, cork compression, frame and strings
// share sample zero. The bank is built once at the device's own sample rate.
const voices = {
  //          body Hz  string Hz   crack  air    ring decay (s)
  power:       [284,      1110,     0.90, 0.34,   0.027],
  snap:        [457,      1310,     0.93, 0.15,   0.014],
  drive:       [535,      1430,     0.76, 0.09,   0.010],
  full:        [397,      1090,     0.68, 0.28,   0.032],
  brush:       [621,       970,     0.34, 0.33,   0.012],
  touch:       [718,      1185,     0.32, 0.05,   0.013],
};

export function voiceFor(kind) {
  switch (kind) {
    case "heavy": case "half": return "power";
    case "netKill": case "point": case "passive": return "snap";
    case "drive": case "push": return "drive";
    case "clear": case "flatClear": case "lift": case "serveFlick": return "full";
    case "cut": case "drop": return "brush";
    default: return "touch";
  }
}

export function synthesize(samples, rate, voice, grade) {
  const [body, string, crack, air, decay] = voices[voice];
  const heavy = voice === "power", soft = voice === "touch";
  const thin = grade === "weak", clean = grade === "perfect";
  // Damped, inharmonic resonances. An off-centre strike dies out sooner.
  const modes = [
    [body, heavy ? 0.020 : 0.009, heavy ? 0.52 : 0.26],
    [body * 1.81, 0.006, thin ? 0.32 : 0.19],
    [string, decay, clean ? 0.28 : 0.21],
    [string * 1.57, decay * 0.66, clean ? 0.18 : 0.12],
    [string * 2.39, decay * 0.30, 0.12],
    [string * 3.28, 0.003, thin ? 0.18 : 0.09],
  ];
  for (const [freq, tau, gain] of modes) {
    const w = 2 * Math.PI * freq / rate;
    const d = Math.exp(-1 / (tau * rate * (thin ? 0.48 : clean ? 1.18 : 1)));
    const a = 2 * d * Math.cos(w), b = d * d;
    let y = 0, prev = -gain * Math.sin(w);
    for (let i = 0; i < samples.length; i++) {
      samples[i] += y;
      const next = a * y - b * prev;
      prev = y;
      y = next;
    }
  }

  // Local noise never consumes a gameplay random number. Subtract two low passes
  // for a short, band-limited snap followed by a much softer air tail.
  let seed = 7321, high = 0, mid = 0, low = 0;
  const pole = hz => 1 - Math.exp(-2 * Math.PI * hz / rate);
  const h = pole(thin ? 5200 : 9400), m = pole(1920), l = pole(360);
  let attack = crack * (thin ? 1.7 : 2.4), rush = air * 1.45;
  const snapDecay = Math.exp(-1 / (rate * (soft ? 0.0017 : heavy ? 0.0042 : 0.0027)));
  const windDecay = Math.exp(-1 / (rate * (voice === "brush" ? 0.024 : 0.016)));
  for (let i = 0; i < samples.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const n = seed / 2147483648 - 1;
    high += h * (n - high);
    mid += m * (n - mid);
    low += l * (n - low);
    const sample = samples[i] + attack * (high - mid) + rush * (mid - low);
    const fade = Math.min(1, i / (0.00038 * rate), (samples.length - 1 - i) / (0.012 * rate));
    samples[i] = fade * sample / (1 + 0.6 * Math.abs(sample));
    attack *= snapDecay;
    rush *= windDecay;
  }
}

export function buildStrikes(ac, output) {
  const bank = new Map();
  function bufferFor(voice, grade) {
    const key = voice + grade;
    if (!bank.has(key)) {
      const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.17), ac.sampleRate);
      synthesize(buffer.getChannelData(0), ac.sampleRate, voice, grade);
      bank.set(key, buffer);
    }
    return bank.get(key);
  }
  // Keep the heavier synthesis work away from the first fast exchange.
  for (const voice of Object.keys(voices))
    for (const grade of ["good", "perfect", "weak"]) bufferFor(voice, grade);

  return (feel, x, variation, replay) => {
    const { kind, clean, weak, energy, far } = feel;
    const source = ac.createBufferSource(), gain = ac.createGain();
    source.buffer = bufferFor(voiceFor(kind), weak ? "weak" : clean ? "perfect" : "good");
    source.playbackRate.value = (weak ? 0.91 : clean ? 1.05 : 1) + 0.058 * (variation - 0.5);
    gain.gain.value = (0.12 + energy * 0.88) * (far ? 0.73 : 1);
    let tail = source.connect(gain);
    if (far) {
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = Math.min(6400, ac.sampleRate * 0.44);
      tail = tail.connect(filter);
    }
    if (ac.createStereoPanner) {
      const pan = ac.createStereoPanner();
      pan.pan.value = Math.max(-0.56, Math.min(0.56, x * 0.17));
      tail = tail.connect(pan);
    }
    if (replay) source.playbackRate.value *= replay.rate;
    tail.connect(replay?.bus ?? output);
    source.start();
  };
}
