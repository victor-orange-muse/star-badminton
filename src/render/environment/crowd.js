const tones = [0x304060, 0x442c48, 0x36476b, 0x32727c, 0x713942, 0x263350, 0x547187, 0x64483d];
const faces = [0x7c5441, 0x533c36, 0x8a6854, 0x674739];

// A stable mix of seated poses, with no per-frame animation cost or game RNG calls.
export function addSpectator(place, people, heads, { wall, row, col, a, h, z }) {
  const seat = col + 71 * row + 1021 * (wall + 1);
  const seed = Math.imul(seat ^ (seat << 7), 0x45d9f3b) >>> 0;
  if ((seed >>> 24) < 27) return;
  const y = h + 0.8 + ((seed >>> 9) % 5) * 0.03;
  const shirt = tones[(seed >>> 20) & 7];
  const lean = ((seed >>> 14) % 3 - 1) * 0.065;
  place(people, a, y, z, 0.39, 0.56, 0.29, shirt, lean);
  for (const s of [-1, 1]) {
    const cheer = ((seed >>> 17) & 7) === 0;
    place(people, a + s * 0.214, y + (cheer ? 0.25 : -0.04), z - 0.07,
      0.115, 0.41, 0.145, shirt, s * (cheer ? -0.47 : 0.16));
    place(people, a + s * 0.115, y - 0.235, z - 0.14, 0.18, 0.18, 0.36, 0x162033);
  }
  place(heads, a - lean, y + 0.4, z - 0.042, 0.13, 0.164, 0.14, faces[(seed >>> 7) & 3]);
  place(heads, a - lean, y + 0.49, z - 0.01, 0.14, 0.11, 0.15, seed & 8 ? 0x171728 : 0x291c22);
}
