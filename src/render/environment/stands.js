import { addSpectator } from "./crowd.js";
import { addLightRig } from "./lighting.js";

export function layoutStands() {
  const blocks = [],
    people = [],
    heads = [],
    lights = [];
  for (const wall of [-1, 0, 1]) {
    const ry = (-wall * Math.PI) / 2;
    // Each stand uses local seat offset, height and depth measured from the front row.
    function place(list, a, b, depth, w, h, d, color) {
      list.push([wall ? wall * (7.8 + depth) : a, b, wall ? a : -11.8 - depth, w, h, d, color, ry]);
    }
    for (let row = 0; row < 10; row++) {
      const z = row * 0.77,
        h = row * 0.49 + (row > 4 ? 0.6 : 0);
      const count = wall ? 36 + row * 2 : 24 + row * 2;
      place(blocks, 0, h + 0.16, z, count * 0.65, 0.62, 0.83, row === 5 ? 0x672439 : 0x141c2b);
      for (let col = 0; col < count; col++) {
        const a = (col - (count - 1) / 2) * 0.64;
        if (col % 9 === 4) {
          place(lights, a, h + 0.46, z - 0.38, 0.34, 0.032, 0.05, 0x8f8a78);
          continue;
        }
        place(blocks, a, h + 0.72, z + 0.23, 0.55, 0.57, 0.11, row < 5 ? 0x442036 : 0x232338);
        addSpectator(place, people, heads, { wall, row, col, a, h, z });
      }
    }
    place(blocks, 0, 4.7, 8.1, 42, 10, 0.25, 0x101525);
    place(blocks, 0, 8.56, 3.9, 42, 0.22, 9, 0x0c1829);
    addLightRig(place, blocks, lights);
    place(blocks, 0, 2.89, 3.46, 22, 0.49, 0.15, 0x55162c);
    if (wall) {
      place(blocks, 0, 0.32, -1, 20, 0.78, 0.22, 0x123a82);
      place(blocks, 0, 0.71, -1, 20, 0.045, 0.26, 0x3782bc);
    }
  }
  return { blocks, people, heads, lights };
}
