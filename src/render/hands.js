import { gameState, player } from "../game/state.js";
import { makeRacket3 } from "./character.js";
import { mat3 } from "./materials.js";
import { MESH_DIAMETER, SKIRT_DIAMETER } from "./shuttle.js";
import { view3 } from "./state.js";

// A local view model shares the player's swing clock and the match racket geometry.
export function createHands() {
  const rig = new THREE.Group(),
    skin = mat3(0xc88354),
    band = mat3(0x111e39);
  const up = new THREE.Vector3(0, 1, 0),
    axis = new THREE.Vector3();
  function piece(parent, geometry, material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  function arm(side) {
    const hand = new THREE.Group();
    rig.add(hand);
    const forearm = piece(rig, new THREE.CylinderGeometry(0.046, 0.078, 1, 14), skin);
    const wrist = piece(rig, new THREE.CylinderGeometry(0.054, 0.058, 0.074, 16), band);
    const trim = piece(rig, new THREE.CylinderGeometry(0.056, 0.056, 0.012, 16), mat3(0xf5c147));
    const palm = piece(hand, new THREE.SphereGeometry(0.068, 14, 10), skin);
    palm.scale.set(1.02, 0.85, 1.26);
    for (let i = 0; i < 4; i++) {
      const finger = piece(
        hand,
        new THREE.SphereGeometry(0.022, 10, 8),
        skin,
        (i - 1.5) * 0.032,
        -0.012,
        -0.055,
      );
      finger.scale.set(0.84, 1.44, 1.65);
    }
    const thumb = piece(hand, new THREE.SphereGeometry(0.029, 10, 8), skin, -side * 0.052, 0.026, -0.022);
    thumb.scale.set(1, 1, 1.74);
    thumb.rotation.y = -side * 0.49;
    const origin = new THREE.Vector3();
    return {
      hand,
      move(x, y, z) {
        origin.set(side * 0.43, -0.41, -0.21);
        hand.position.set(x, y, z);
        axis.subVectors(hand.position, origin);
        forearm.scale.y = axis.length();
        forearm.position.lerpVectors(origin, hand.position, 0.5);
        forearm.quaternion.setFromUnitVectors(up, axis.normalize());
        wrist.position.copy(hand.position).addScaledVector(axis, -0.112);
        trim.position.copy(hand.position).addScaledVector(axis, -0.095);
        wrist.quaternion.copy(forearm.quaternion);
        trim.quaternion.copy(forearm.quaternion);
      },
    };
  }
  const left = arm(-1),
    right = arm(1);
  const racket = makeRacket3(0xf0ae35);
  racket.children[0].material = mat3(0x202a3c);
  racket.scale.setScalar(0.71);
  racket.traverse((node) => {
    node.castShadow = false;
  });
  rig.add(racket);
  piece(racket, new THREE.CylinderGeometry(0.035, 0.042, 0.23, 16), mat3(0xf3f4ff), 0, -0.01);
  const held = view3.shuttle3.clone();
  held.scale.setScalar(SKIRT_DIAMETER / MESH_DIAMETER);
  held.rotation.x = Math.PI / 2;
  rig.add(held);
  rig.visible = false;
  view3.hands = rig;
  view3.scene3.add(rig);
  return function drawHands() {
    const first = view3.followMode === "first";
    view3.starYou.root.visible = !first;
    rig.visible = first;
    if (!first) return;
    const cam = view3.camera3;
    rig.position.copy(cam.position);
    rig.quaternion.copy(cam.quaternion);
    const serving = gameState.state === "serveWait" && gameState.serveInfo?.server === "you";
    const narrow = Math.min(1, cam.aspect / 1.22);
    const hit = Math.sin(player.swing * Math.PI);
    const ready = player.charging ? 0.12 : 0;
    left.move((serving ? -0.12 : -0.34) * narrow, serving ? -0.304 : -0.48, -0.84);
    right.move((0.34 - 0.2 * hit) * narrow, -0.439 + 0.29 * hit + ready, -0.75 - 0.22 * hit);
    racket.position.copy(right.hand.position);
    if (serving) racket.rotation.set(1.28, 0, 1.56, "XZY");
    else racket.rotation.set(-0.45, 0.2, 0.05 + hit * 1.74, "ZXY");
    held.visible = serving;
    if (serving) {
      held.position.copy(left.hand.position);
      held.position.x += 0.08;
      held.position.y -= 0.062;
      view3.shuttle3.visible = view3.shuttleShadow.visible = false;
    }
  };
}
