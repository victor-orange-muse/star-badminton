import { addSpectator } from "./crowd.js";
import { addLightRig } from "./lighting.js";

// Shared edges keep the fascia graphics flush with the three seating sections.
export const balcony = { x: 11.15, z: 15.15, y: 3.52, height: 0.68 };
export const barrier = { x: 6.8, z: 9.76, y: 0.34, height: 0.82 };

export function layoutStands() {
  const blocks = [], people = [], heads = [], lights = [], glows = [];
  for (const wall of [-1, 0, 1]) {
    const ry = (-wall * Math.PI) / 2;
    // Local coordinates run along the row, up, and away from the court.
    function place(list, a, b, depth, w, h, d, color, tilt = 0) {
      list.push([wall ? wall * (7.8 + depth) : a, b, wall ? a : -11.8 - depth, w, h, d, color, ry, tilt]);
    }
    for (let row = 0; row < 10; row++) {
      const upper = row >= 5;
      const z = row * 0.77 + (upper ? 0.48 : 0);
      const h = row * 0.47 + (upper ? 1.29 : 0);
      const count = (wall ? 36 : 24) + row * 2;
      place(blocks, 0, h + 0.13, z, count * 0.65, 0.58, 0.83, 0x152136);
      for (let col = 0; col < count; col++) {
        const a = (col - (count - 1) / 2) * 0.64;
        // Keep stairways aligned as the outer rows widen.
        const aisle = (col - row + 90) % 9;
        if (aisle === (wall ? 4 : 7)) {
          place(blocks, a, h + 0.03, z - 0.5, 0.63, 0.3, 0.3, 0x39455a);
          place(lights, a, h + 0.39, z - 0.421, 0.45, 0.045, 0.02, 0xb08353);
          continue;
        }
        place(blocks, a, h + 0.71, z + 0.23, 0.54, 0.58, 0.12, upper ? 0x102439 : 0x113345);
        addSpectator(place, people, heads, { wall, row, col, a, h, z });
      }
    }
    const span = wall ? 30 : 22.6;
    // Safety rails follow both tiers. Keep the central sightline open at the back.
    for (const [depth, y, length] of [[-0.72, 1.04, wall ? 23.4 : 15.6], [3.63, 4.31, span]]) {
      place(blocks, 0, y, depth, length, 0.06, 0.06, 0x46637a);
      place(blocks, 0, y - 0.23, depth, length, 0.035, 0.036, 0x25445b);
      for (let a = -length / 2; a <= length / 2; a += 1.95)
        place(blocks, a, y - 0.365, depth, 0.044, 0.73, 0.044, 0x395267);
    }
    // Dark front risers and illuminated aisle edges frame the upper seats.
    place(blocks, 0, 3.9, 4.0, span, 0.35, 0.43, 0x0d1e35);
    for (let i = -5; i <= 5; i++) {
      place(blocks, i * 3.12, 6.22, 8.04, 0.32, 5.6, 0.74, 0x263956);
      place(lights, i * 3.12, 6.41, 7.65, 0.07, 1.48, 0.04, 0x356381);
    }
    place(blocks, 0, 6, 8.5, 44, 14, 0.3, 0x101b2e);
    place(blocks, 0, 3.1, 5.8, span, 0.45, 4.4, 0x081522);
    place(blocks, 0, balcony.y, 3.45, span, balcony.height, 0.2, 0x122036);
    place(lights, 0, balcony.y + 0.35, 3.33, span, 0.036, 0.045, 0x247789);
    place(lights, 0, balcony.y - 0.35, 3.33, span, 0.026, 0.045, 0x186178);
    addLightRig(place, blocks, lights, wall, glows);
    for (let i = -4; i <= 4; i++) {
      if (!wall && Math.abs(i) < 2) continue;
      const a = i * 3.12;
      place(glows, a, 6.58, 7.49, 2.75, 5.4, 1, 0x248ac7);
    }
    if (wall) {
      place(blocks, 0, barrier.y, barrier.x - 7.8, 20, barrier.height, 0.22, 0x10233e);
      place(lights, 0, 0.77, -1, 20, 0.038, 0.23, 0x316e84);
    }
  }
  return { blocks, people, heads, lights, glows };
}
