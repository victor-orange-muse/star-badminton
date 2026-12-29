function contactUniforms() {
  return {
    sole: {value: [new THREE.Vector3(), new THREE.Vector3()]},
    axis: {value: [new THREE.Vector2(), new THREE.Vector2()]},
  };
}

export function makeContactShade() {
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms: contactUniforms(),
    vertexShader: `
      varying vec2 court;
      varying vec2 local;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.);
        court = world.xz;
        local = position.xy;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec2 court;
      varying vec2 local;
      uniform vec3 sole[2];
      uniform vec2 axis[2];
      float contact(vec3 foot, vec2 along) {
        float lift = max(0., foot.y - .032);
        vec2 delta = court - foot.xz;
        vec2 p = vec2(dot(delta, along), dot(delta, vec2(-along.y, along.x)));
        p /= vec2(.175, .089) + lift * .55;
        float r = dot(p, p);
        return (.46 * exp(-1.65 * r) + .22 * exp(-.30 * r)) / (1. + 14. * lift);
      }
      void main() {
        float h = max(0., min(sole[0].y, sole[1].y) - .035);
        float body = .22 * exp(-5.2 * dot(local,local)) / (1. + h * 3.);
        float feet = contact(sole[0],axis[0]) + contact(sole[1],axis[1]);
        float edge = 1. - smoothstep(1.52,1.8,max(abs(local.x),abs(local.y)));
        gl_FragColor = vec4(.001, .008, .016, min(.74, feet + body) * edge);
        #include <colorspace_fragment>
      }`,
  });
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), material);
  shade.name = "courtContact";
  shade.rotation.x = -Math.PI / 2;
  shade.position.y = 0.012;
  return shade;
}

// Reuse each player's existing floor mesh. The sole transforms are read only
// after Three.js has updated the scene, including when seeking through a replay.
export function bindContactShade(actor, copies) {
  const node = part => copies ? copies.get(part) : part;
  const shade = node(actor.blob);
  const soles = actor.limbs.map(limb => node(limb.sole));
  if (copies) {
    // Uniform arrays may be shallow-copied. Seeking must not move live feet.
    shade.material = shade.material.clone();
    shade.material.uniforms = contactUniforms();
  } else {
    // Reuse the single court shadow map for the body and head silhouette.
    actor.rig.mesh.castShadow = true;
    actor.head.children[0].castShadow = true;
    // The classic model hides the skinned kit. Its existing solid parts cast
    // only when visible, so Studio never pays for a second silhouette.
    actor.torso.castShadow = actor.shorts.castShadow = true;
    for (const limb of actor.limbs) limb.thigh.castShadow = limb.shin.castShadow = true;
  }
  const { sole, axis } = shade.material.uniforms;
  shade.onBeforeRender = () => {
    for (let i = 0; i < 2; i++) {
      const m = soles[i].matrixWorld;
      sole.value[i].setFromMatrixPosition(m);
      const dir = axis.value[i].set(m.elements[8], m.elements[10]);
      if (dir.lengthSq() < 1e-8) dir.set(0,1);
      else dir.normalize();
    }
  };
}
