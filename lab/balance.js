import {clamp,lerp} from "../src/game/math.js";

// Critically damped response to a constant target over one simulation step.
// A changing goal preserves the previous velocity. No future input needed.
export function follow(state,key,target,rate,dt){
  const channel=state[key]??={value:target,speed:0};
  const error=channel.value-target;
  const slope=channel.speed+rate*error;
  const decay=Math.exp(-rate*dt);
  channel.value=target+(error+slope*dt)*decay;
  channel.speed=(channel.speed-rate*slope*dt)*decay;
  return channel.value;
}

// Drive the hands and shoulder line from the same support transfer as
// the pelvis. In flight retain the takeoff bias until the next contact.
export function balance(s,dt,p,feet,share,turn,pace,retreat){
  const channels=s.channels??={};
  const rate=1/Math.sqrt(p.inertia);
  const lag=(key,value,hz)=>follow(channels,key,value,hz*rate,dt);
  const on=feet.some(f=>f.on);
  const pressure=on?share:s.load;
  s.load=lag("load",pressure,36);
  s.roll=lag("roll",2*s.load-1,42);
  s.turn=lag("turn",turn,31);
  const stride=lag("pace",pace,32);
  const back=lag("back",retreat,28);
  const brake=lag("brake",s.brake,38);
  const hip=.09+.31*s.turn-.78*back+.095*s.roll;
  s.twist=lag("hip",hip,33);
  const counter=lag("shoulder",s.roll,34);
  const yaw=lag("yaw",.68*s.twist-.14*counter-.21*back,44);
  // A small follow-through after the pelvis changes direction.
  const wind=clamp(s.twist-yaw,-.38,.38);
  const arms=lag("arms",counter+.55*wind,32);
  const lean=s.vel.clone().multiplyScalar(.012);
  const acceleration=s.acc.clone().clampLength(0,25);
  // Stay over the support during braking. Avoid asking the upper body
  // to follow a reversal of the controller in a single simulation step.
  lean.addScaledVector(acceleration,lerp(.0022,.00045,brake)*p.inertia);
  lean.x+=.026*counter;
  lean.z+=.128+.055*brake;
  return {stride,back,brake,yaw,arms,lean,wind};
}
