import { clamp, lerp, sstep } from "../game/math.js";

// A shared body phrase, evaluated at simulation time. The jump moves the
// legs and opens the chest. Only the stroke may close the leading arm.
// It never schedules a hit, advances time or chooses a shot.
export function overhead386(phase, air, movingJump, setup, hit, age, drive, drop, release) {
  const lift = sstep(.025,.32,phase);
  const rise = lift*(1-sstep(.49,.84,phase));
  const carry = hit ? sstep(0,.082,age) : 0;
  const exchange = hit ? .23+.77*carry : .10*drive+.13*release;
  const open = rise*(1-.15*drive)*(1-.54*release);
  const jump = air*clamp(Math.max(setup,hit),0,1);
  // A directional interception has less time and room to tuck than a
  // near-vertical attack. Allow the feet to open even on a missed ball.
  const tuck = open*(movingJump ? .52 : 1)*(hit ? .39*(1-sstep(0,.09,age)) : 1);
  const rotation = jump*lift*(1-sstep(.66,.98,phase));
  const swing = hit ? 1 : .18*drive+.50*drop+.32*release;
  return {
    jump, tuck, exchange,
    windUp: jump*tuck,
    hipLead: rotation*(movingJump ? .13 : .25)*(1-release),
    guide: setup*(1-swing),
    across: hit*sstep(0,.046,age)*(1-sstep(.065,.18,age)),
    compress: hit*sstep(0,.082,age)*(1-sstep(.13,.30,age)),
  };
}

// Blend relative to the pelvis. Thigh and shank each stay on a sphere, so
// closing the knees is not equivalent to scaling or lifting the whole rig.
// +Z is court forward. Negative side is the racket leg in both handednesses.
export function flightLeg386(foot, hip, axis, side, motion, phase) {
  const {tuck, exchange, jump} = motion;
  const spread = lerp(.26,.238,tuck)+.17*motion.across;
  const sweep = lerp(.22,-.32,exchange)*side*(1-.65*tuck);
  const knee = hip.clone().addScaledVector(axis,side*spread*.43);
  knee.z += .43*(.19+sweep-.16*tuck);
  knee.y -= Math.sqrt(Math.max(.001,.43**2-knee.distanceToSquared(hip)));
  const ankle = knee.clone().addScaledVector(axis,side*spread*.38);
  const flexion = .39 + 1.13*tuck + .115*side*tuck;
  const reach = sstep(.52,.76,phase)*(1-sstep(.86,1,phase));
  const angle = flexion - .62*sweep + .34*side*reach*exchange;
  // Both shins fold behind the player in the pelvis frame. Blend in
  // court direction at take-off and again as the legs exchange.
  const turn = Math.atan2(-axis.z,axis.x)*tuck*.46;
  ankle.z -= .43*Math.sin(angle)*Math.cos(turn);
  ankle.x -= .43*Math.sin(angle)*Math.sin(turn);
  ankle.y -= .43*Math.cos(angle);
  ankle.sub(knee).setLength(.43).add(knee);
  foot.lerp(ankle,jump);
  return knee.sub(hip).normalize();
}

// Land on a yielding knee. The game exposes seconds remaining in a .24s
// recovery; do not impose the old seven-centimetre step at either end.
export function landing386(remaining) {
  const elapsed = .24 - (remaining || 0);
  // Carry downward speed into knee flexion, ease out more slowly.
  const t=clamp(elapsed/.24,0,1);
  return 6.75*t*(1-t)**2;
}
