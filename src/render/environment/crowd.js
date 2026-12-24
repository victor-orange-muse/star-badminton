const tones = [0x34425b, 0x17263b, 0x63697a, 0x24324c, 0x67313f, 0x152232, 0x364879, 0x614b4b];

// Keep occupancy and colours deterministic for each seat, including across replays.
export function addSpectator(place, people, heads, { wall, row, col, a, h, z }) {
  const seed = (col * 157 + row * 53 + wall * 67 + 173) % 101;
  if (seed % 8 === 0) return;
  const y = h + 0.82 + (seed % 5) * 0.03;
  const shirt = tones[seed % tones.length];
  place(people, a, y, z, 0.39, 0.56, 0.29, shirt);
  for (const s of [-1, 1]) {
    place(people, a + s * 0.206, y - 0.018, z - 0.054, 0.115, 0.36, 0.145, shirt);
    place(people, a + s * 0.125, y - 0.233, z - 0.132, 0.178, 0.18, 0.36, 0x161c2c);
  }
  place(heads, a, y + 0.4, z - 0.035, 0.126, 0.164, 0.135, seed % 3 ? 0x775746 : 0x4a3835);
  place(heads, a, y + 0.485, z - 0.01, 0.134, 0.109, 0.14, 0x101827);
}
