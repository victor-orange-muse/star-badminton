import { createFootwork } from "./reactions.js";

// One stereo MP3, encoded at 32 kHz with LAME, with guard bands around loops.
// Positions are seconds in the uncompressed edit. Chrome decodes raw LAME
// streams without a gapless header with 1105 samples of lead-in.
const tracks = {
  hush: [0.19, 8.23],
  stands: [8.71, 6.61],
  catch: [15.51, 0.745],
  gasp: [16.345, 1.835],
  sigh: [18.27, 1.95],
  rise: [20.31, 2.33],
  surprise: [22.73, 1.536],
  claps: [24.356, 3.025],
  cheer: [27.471, 2.865],
  roar: [30.426, 7.26],
  step: [37.776, 0.278875],
  plant: [38.144875, 0.278313],
  stop: [38.513188, 0.348156],
  chirp: [38.951344, 0.485563],
  land: [39.526906, 0.408313],
  slide: [40.025219, 0.437531],
};

export async function decodeVenue(ac, url) {
  const raw = atob(url.slice(url.indexOf(",") + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return ac.decodeAudioData(bytes.buffer);
}

export function createVenue(ac, master, court, buffer) {
  const crowd = ac.createGain(), space = ac.createGain(), feet = ac.createGain();
  crowd.connect(space).connect(master);
  feet.connect(court);
  const players = [createFootwork(), createFootwork()];
  const voices = new Set();
  const beds = [];
  const delay = buffer.duration > 40.58 ? 1105 / 32000 : 0;
  let anticipation = 0;
  let phase = "", pressure = 0, previous = "", seed = 4567, volume = -1;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  function target(param, value, tau) {
    param.setTargetAtTime(value, ac.currentTime, tau);
  }
  function play(key, level, { bus = crowd, pan = 0, wait = 0, rate = 1, loop = false, offset = 0 } = {}) {
    const [start, duration] = tracks[key];
    const src = ac.createBufferSource(), gain = ac.createGain();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    gain.gain.value = level;
    src.connect(gain);
    if (pan && ac.createStereoPanner) {
      const position = ac.createStereoPanner();
      position.pan.value = pan;
      gain.connect(position).connect(bus);
    } else gain.connect(bus);
    const when = ac.currentTime + wait;
    const voice = { src, gain, bus, loop };
    // The replay owns its sources. Fading live applause must not fade a new
    // replay, and starting a recap must not cut the final cheer short.
    if (bus === crowd || bus === feet) {
      voices.add(voice);
      src.onended = () => voices.delete(voice);
    }
    if (loop) {
      src.loop = true;
      src.loopStart = start + delay;
      src.loopEnd = start + duration + delay;
      src.start(when, start + delay + offset);
    } else src.start(when, start + delay + offset, duration - offset);
    return voice;
  }
  function release(voice, seconds) {
    const stop = ac.currentTime + seconds;
    // A restart or mute can interrupt the final applause during its fade.
    if (voice.stopAt <= stop) return;
    voice.stopAt = stop;
    const { gain, src } = voice;
    target(gain.gain, 0, seconds / 5);
    src.stop(stop);
  }
  function quiet(seconds = 0.048) {
    for (const v of voices) release(v, seconds);
    for (const foot of players) foot.reset();
    beds.length = 0;
    phase = previous = "";
    pressure = anticipation = 0;
  }
  function settle() {
    if (!beds.length) return;
    const rally = phase === "rally";
    // The stands settle just before a close serve. Let the floor noise
    // and the first string transient stand out, even on phone speakers.
    const hush = phase === "serveWait" ? 1 - 0.57 * anticipation : 1;
    target(beds[0].gain.gain, rally ? 0.026 : 0.019 * hush, 0.16);
    target(beds[1].gain.gain, rally ? 0.011 + pressure * 0.062 : 0.008 * hush, rally ? 0.28 : 0.12);
  }
  function setPhase(next, level, tension = 0) {
    if (!next) {
      if (phase) quiet();
      return;
    }
    if (volume !== level) {
      volume = level;
      if (phase) target(crowd.gain, level, 0.024);
      else crowd.gain.setValueAtTime(level, ac.currentTime);
    }
    if (next === phase && tension === anticipation) return;
    anticipation = tension;
    phase = next;
    if (!beds.length) {
      for (const voice of voices) release(voice, 0.048);
      space.gain.cancelScheduledValues(ac.currentTime);
      space.gain.setValueAtTime(1, ac.currentTime);
      beds.push(play("hush", 0, { loop:true, offset:random() * 6 }),
        play("stands", 0, { loop:true, rate:0.96, offset:random() * 5 }));
    }
    if (next !== "rally" && next !== "pointEnd") for (const foot of players) foot.reset();
    if (next === "serveWait") {
      pressure = 0;
      releaseReactions(0.30);
    }
    settle();
  }
  function releaseReactions(seconds) {
    for (const v of voices) if (!v.loop && v.bus === crowd) release(v, seconds);
  }

  // A quick dip leaves the initial string transient exposed. A longer one
  // preserves spoken scores; both envelopes are replaced by the next serve.
  function duck(voice, wait = 0) {
    const now = ac.currentTime, g = space.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(voice ? 0.46 : 0.49, now + wait, voice ? 0.035 : 0.006);
    g.setTargetAtTime(1, now + wait + (voice ? 0.72 : 0.045), voice ? 0.15 : 0.06);
  }
  function hit(event) {
    if (!phase) return;
    if (event.serve) {
      releaseReactions(0.06);
      for (const foot of players) foot.reset();
    }
    pressure = event.pressure;
    settle();
    duck(false);
    if (event.reaction) {
      releaseReactions(0.09);
      const level = event.reaction === "rise" ? 0.109 : 0.142;
      const pan = event.side ? event.side * 0.38 : random() * 0.28 - 0.14;
      play(event.reaction, level * (0.84 + 0.24 * pressure), {
        wait:0.092 + random() * 0.034, pan, rate:0.94 + random() * 0.11,
      });
      if (pressure >= 0.78 && event.reaction !== "catch")
        play("catch", 0.063, {wait:0.21, pan:-pan, rate:1.025});
    }
  }
  function point({ reaction, energy, side = 0, delay = 0.095, voiceAt = 0, near, extended }, announce) {
    if (!phase) return;
    releaseReactions(0.12);
    if (announce) duck(true, Math.max(0, voiceAt - 0.05));
    const rate = 0.95 + random() * 0.105;
    // A tight call draws a nearby intake of breath before the verdict.
    // The opposite stand answers later with a different recording.
    if (near) play("catch", 0.077, {wait:0.06, rate:1.055, pan:side * 0.43});
    const wait = delay + random() * 0.032;
    const far = wait + 0.115 + 0.064 * random();
    const scale = 0.56 + energy * 0.44;
    if (reaction === "sigh") {
      play(previous === "sigh" ? "catch" : "sigh", 0.123 * scale, { wait, rate, pan:side * 0.36 });
      if (energy > 0.47) play("claps", 0.112, { wait:wait + 0.24, rate:1.04, offset:1.43 });
    } else if (reaction === "claps") {
      // Vary the size and position of the applauding section.
      play("claps", 0.31 * scale, { wait, rate, pan:side * 0.41, offset:random() * 0.30 });
      if (energy > 0.48) play("roar", 0.135, { wait:wait + 0.13, rate, offset:4.32, pan:-side * 0.36 });
    } else {
      const final = reaction === "roar";
      play(reaction, (final ? 0.51 : 0.36) * scale, { wait, rate, pan:side * 0.27 });
      play("claps", final ? 0.25 : 0.17, { wait:far, rate:1.04, pan:-side * 0.52 });
      if (extended && energy > 0.78)
        play(final ? "cheer" : "rise", final ? 0.15 : 0.088,
          {wait:far + 0.43, rate:0.97, offset:0.18, pan:-side * 0.32});
    }
    previous = reaction;
  }
  function move(player, cpu, now) {
    if (phase !== "rally" && phase !== "pointEnd") return;
    for (let i = 0; i < 2; i++) {
      const actor = i ? cpu : player;
      const cue = players[i].read(actor, now);
      if (!cue) continue;
      const brake = cue === "brake";
      const key = brake ? ["stop","chirp","slide"][Math.floor(random() * 3)] :
        cue === "land" ? "land" : random() < 0.5 ? "step" : "plant";
      const gain = (i ? 0.64 : 1) * (brake ? 0.20 : cue === "land" ? 0.28 : 0.12);
      play(key, gain, { bus:feet, pan:Math.max(-0.65, Math.min(0.65, actor.x * 0.2)),
        rate:0.88 + random() * 0.22 });
    }
  }
  function replayAudience(bus, level, reaction) {
    const key = reaction ?? "stands";
    return play(key, level * (reaction ? 0.16 : 0.028), { bus, rate: reaction ? 0.87 : 0.82 }).src;
  }
  return { setPhase, hit, point, move, quiet, replayAudience, get active() { return !!phase; } };
}
