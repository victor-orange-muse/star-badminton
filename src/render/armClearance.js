import { clamp, sstep } from "../game/math.js";

// Studio coordinates, metres. The oval head is 22 cm wide. Leave room
// for its depth, the forearm radius and the bottom of the racket grip.
const ARM_GAP = .177, GRIP_GAP = .213;
const V = (...p) => new THREE.Vector3(...p);

// The elbow traces a circle about the shoulder-to-hand axis. At either
// end the line to the elbow must stay outside the sphere around the face.
// The tangent gives the largest permitted projection towards its centre.
function projection(distance2, length) {
  const leg2 = Math.max(0, distance2 - ARM_GAP ** 2);
  return leg2 < length ** 2 ? length * Math.sqrt(leg2) : (leg2 + length ** 2) / 2;
}

export function guideElbow(bend, axis, span, length, shoulder, head, previous) {
  const height = Math.sqrt(Math.max(0, length ** 2 - .25 * span ** 2));
  if (height < .001) return;
  const toward = head.clone().sub(shoulder);
  const z = toward.dot(axis);
  const d2 = toward.lengthSq();
  const side = toward.addScaledVector(axis, -z);
  const radius = side.length();
  if (radius < .001 || radius > height + ARM_GAP) return;
  const fromShoulder = projection(d2, length) - z * span / 2;
  const fromHand = projection(d2 + span * (span - 2*z), length) - (span-z) * span / 2;
  const limit = Math.min(fromShoulder, fromHand) / (radius * height);
  if (limit >= 1) return;
  side.divideScalar(radius);
  if (bend.dot(side) <= limit) return;
  const tangent = axis.clone().cross(side);
  // When two solutions are possible keep the elbow on its previous
  // side of the face instead of alternating between both tangents.
  const sign = tangent.dot(previous || bend) < 0 ? -1 : 1;
  const cos = Math.max(-1, limit);
  bend.copy(side).multiplyScalar(cos)
    .addScaledVector(tangent, sign * Math.sqrt(1 - cos * cos));
}

// A change of stroke can put two valid poses on opposite sides of the
// face. Route the intermediate grip outside the cheek before solving IK.
// The measured contact and the simulation's shuttle are never moved.
export function clearGrip(goal, shoulder, head, rib, racket, previous) {
  const delta = goal.clone().sub(head);
  if (delta.lengthSq() > .86 ** 2) return;
  const shaft = V(0,1,0).applyQuaternion(racket);
  const along = clamp(-delta.dot(shaft), 0, .6);
  const closest = delta.clone().addScaledVector(shaft, along);
  const gap = GRIP_GAP - .05 * sstep(0, .16, along);
  const d = closest.length();
  if (d >= gap) return;
  const outside = previous ? previous.clone().sub(head) : V(-1,0,.25).applyQuaternion(rib);
  if (along > 0) outside.addScaledVector(shaft, -outside.dot(shaft));
  if (outside.lengthSq() > .00001)
    closest.addScaledVector(outside.normalize(), .13 * sstep(gap, .04, d));
  if (closest.lengthSq() < 1e-8) closest.copy(shoulder).sub(head);
  goal.copy(head).add(closest.setLength(gap)).addScaledVector(shaft,-along);
}
