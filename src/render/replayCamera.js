// An off-axis crop keeps the camera level and makes seeking order independent.
function frame(camera, left, right, bottom, top, padding) {
  const zoom = Math.min(1.84 / (right - left), (2 - padding.top - padding.bottom) / (top - bottom));
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  const projection = camera.projectionMatrix;
  projection.elements[8] = (zoom * (left + right)) / 2;
  projection.elements[9] = (zoom * (bottom + top) + padding.top - padding.bottom) / 2;
  camera.projectionMatrixInverse.copy(projection).invert();
}

function setup(camera, angle) {
  const across = camera.aspect >= 1;
  camera.near = angle === "follow" ? 1 : 0.1;
  camera.up.set(0, 1, 0);
  if (angle === "top") {
    camera.position.set(0, 26, 0);
    camera.up.set(across ? -1 : 0, 0, across ? 0 : -1);
  } else if (angle === "rear") camera.position.set(0, 6.25, 21.8);
  else if (angle === "side") camera.position.set(15, 4.4, 0);
  else camera.position.set(7.1, 2.9, 3.8);
  camera.lookAt(0, angle === "top" ? 0 : 1.4, 0);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// Compute in unzoomed screen coordinates once per clip, angle and viewport.
function prepare(camera, clip, angle) {
  setup(camera, angle);
  const samples = [];
  const point = new THREE.Vector3();
  function include(t, x, y, z) {
    point.set(x, y, z).project(camera);
    samples.push({ t, x: point.x, y: point.y });
  }
  const tracking = angle === "follow";
  if (!tracking) {
    for (const x of [-3.1, 3.1]) for (const z of [-6.7, 6.7]) include(0, x, 0, z);
  }
  for (const s of clip.list) {
    if (tracking && s.hitter) {
      const f = s.frames[0], you = s.hitter === "you";
      const x = f[you ? 7 : 8], z = f[you ? 4 : 5];
      // Hold the striker through the start of the outgoing flight.
      for (const t of [s.start - 0.08, s.start + 0.08]) {
        include(t, x, 0, z);
        include(t, x, 2, z);
      }
    }
    for (const f of s.frames) {
      include(f[0], f[6], f[2], f[1]);
      if (tracking) {
        // Keep the court in view through the apex of a high clear.
        include(f[0], f[6], 0, f[1]);
        const height = Math.max(0, Math.min(1, (f[2] - 3) / 2));
        const x = f[s.hitter === "you" ? 8 : 7], z = f[s.hitter === "you" ? 5 : 4];
        include(f[0], f[6] + (x - f[6]) * height, 0, f[1] + (z - f[1]) * height);
      } else {
        for (const y of [0, 2]) {
          include(f[0], f[7], y, f[4]);
          include(f[0], f[8], y, f[5]);
        }
      }
    }
  }
  if (tracking) samples.sort((a, b) => a.t - b.t);
  return samples;
}

export function positionReplayCamera(r, clip, angle, t, canvas) {
  const { camera } = r;
  const height = Math.max(1, canvas.clientHeight);
  const aspect = canvas.clientWidth / height || 1;
  const changed = camera.aspect !== aspect || r.height !== height || r.angle !== angle || r.clip !== clip;
  if (changed) {
    camera.aspect = aspect;
    r.samples = prepare(camera, clip, angle);
    r.angle = angle;
    r.clip = clip;
    r.height = height;
  }
  const tracking = angle === "follow";
  if (!tracking && !changed) return;
  const compact = height <= 480;
  const padding = {
    top: Math.min(0.34, (compact ? 92 : canvas.clientWidth <= 650 ? 186 : 142) / height),
    bottom: Math.min(0.42, (compact ? 128 : 202) / height),
  };
  const points = r.samples;
  let lo = 0, hi = points.length;
  if (tracking) {
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid].t < t - 0.5) lo = mid + 1;
      else hi = mid;
    }
  }
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  if (tracking) {
    // Keep the interpolated position inside the crop even after a long frame.
    const ball = r.shuttle.position.clone().applyMatrix4(camera.matrixWorldInverse);
    const factor = -1 / (ball.z * Math.tan(camera.fov * Math.PI / 360));
    left = (ball.x * factor - 0.11) / aspect;
    right = (ball.x * factor + 0.11) / aspect;
    bottom = ball.y * factor - 0.13;
    top = ball.y * factor + 0.13;
  }
  // Nearby moments widen the frame in advance of a smash. The quadratic
  // penalty eases the outgoing player out of the shot without a camera cut.
  for (let i = lo; i < points.length; i++) {
    const p = points[i];
    if (tracking && p.t > t + 0.5) break;
    const penalty = tracking ? 12 * (p.t - t) ** 2 : 0;
    const dx = (tracking ? 0.11 - penalty : 0.035) / aspect;
    const dy = tracking ? 0.13 - penalty : 0.045;
    left = Math.min(left, p.x - dx);
    right = Math.max(right, p.x + dx);
    bottom = Math.min(bottom, p.y - dy);
    top = Math.max(top, p.y + dy);
  }
  if (tracking) {
    const center = (top + bottom) / 2;
    top = Math.max(top, center + 0.41);
    bottom = Math.min(bottom, center - 0.41);
  }
  frame(camera, left, right, bottom, top, padding);
}
