import { gameState as g, ball, player, cpu, trail, particles, floats } from "../game/state.js";
import { tryPlayerHit } from "../game/actions.js";
import { startMatch, beginServe, launchServe } from "../game/match.js";
import { advanceActors, finishLanding } from "../game/update.js";
import { moveActor, moveFactorOf, resetStep36 } from "../game/movement.js";
import { motionConfig } from "../game/config/defaults.js";
import { groundTrack } from "../game/physics/shuttleGround.js";
import { trajectoryPoint } from "../game/physics/trajectory.js";
import { SFX, sfxHit } from "../audio/sound.js";
import { returnHome } from "../ui/lobby/start.js";
import { applyCamPreset, syncCamUI } from "../ui/settings/camera.js";
import { resize } from "../render/scene.js";
import { actorView, flightView, decodeFlight, opposite, rotate } from "./view.js";
import { bindControls, clearDirection, direction } from "./controls.ts";

const get = id => document.getElementById(id);
let game;
const neutral = () => ({x:0,y:0});
function reset() {
  clearDirection();
  if (game) {
    game.frozen = true;
    game.remote = neutral();
    game.hit = null;
  }
}
function begin(guest,send) {
  const hands = [player.left372,cpu.left372];
  const camera = Object.fromEntries(Object.entries(motionConfig.params).filter(([k])=>k.startsWith("cam")));
  game = {guest,send,camera,hands,turn:1,sent:0,next:0,remote:neutral(),seq:0,last:0};
  g.lan = true;
  applyCamPreset("match");
  document.body.classList.add("lan-playing");
  get("lanCourt").hidden = false;
  get("lanCourt").classList.remove("finished");
  resetStep36(player);
  resetStep36(cpu);
  player.left372 = cpu.left372 = false;
  startMatch();
  bindControls(key=>{
    if (game.frozen) return;
    if (game.guest) send({...direction(),key,turn:game.turn});
    else command("you",key,direction(),0);
  });
  resize();
}
function end() {
  bindControls(null);
  g.lan = false;
  [player.left372,cpu.left372] = game.hands;
  Object.assign(motionConfig.params,game.camera);
  syncCamUI();
  game = null;
  document.body.classList.remove("lan-playing");
  get("lanCourt").hidden = true;
  trail.length = particles.length = floats.length = 0;
  returnHome();
  resize();
}

function move(a,dir,dt,near) {
  const scale = (near?1:-1)/Math.max(1,Math.hypot(dir.x,dir.y));
  const speed = motionConfig.params.playerSpeed * .9 * moveFactorOf(a);
  moveActor(a,a.x+dir.x*scale,a.y+dir.y*scale,speed,dt,near);
}

function command(side,key,dir,age) {
  if (g.state==="serveWait" && g.server===side) {
    if (key==="l") return;
    launchServe(key==="j"?"flick":"short");
    game.turn++;
    return;
  }
  if (g.state!=="rally" || g.shot.hitter===side) return;
  const lane = Math.abs(dir.x)<.32 ? 0 : Math.sign(dir.x)*(side==="you"?1:-1);
  game.hit = {side,key:{j:"z",k:"x",l:"c"}[key],lane,until:g.timeNow+1.05,age};
}

function attempt(shot,point) {
  const h = game.hit;
  if (!h || h.until<g.timeNow || shot.fault==="net") return;
  const a = h.side==="you"?player:cpu;
  // Recheck the incoming shuttle at the timestamp, bounded to this live flight.
  // Never rewind a verdict or accept a client-provided position.
  const elapsed = Math.min(h.age/1000,shot.t*shot.dur);
  h.age = 0;
  function swing(p) {
    const y = h.side==="you"?p.y:-p.y;
    if (y<=.025 || (p.z>1 && Math.abs(a.y)-y>1.28 && shot.t<.93)) return false;
    Object.assign(ball,p);
    return tryPlayerHit(h.key,h.key==="c" ? .72 : 0,{side:h.side,lane:h.lane,zMode:"long"});
  }
  if ((elapsed>0 && swing(trajectoryPoint(shot,shot.t-elapsed/shot.dur))) || swing(point)) {
    game.hit = null;
    game.turn++;
  } else Object.assign(ball,point);
}

function simulate(dt) {
  advanceActors(dt);
  if (g.state==="over") return;
  if (g.state==="pointEnd") {
    if ((g.stateTimer-=dt)<=0) { beginServe(); game.turn++; }
    return;
  }
  if (g.state==="rally" || g.server!=="you") move(player,direction(),dt,true);
  if (g.state==="rally" || g.server!=="cpu") move(cpu,game.remote,dt,false);
  if (g.state!=="rally") return;
  const s = g.shot;
  s.t = Math.min(1,s.t+dt/s.dur);
  const p = trajectoryPoint(s,s.t);
  Object.assign(ball,p);
  attempt(s,p);
  if (s===g.shot && s.t>=1) {
    finishLanding(p);
    game.ground = rotate(p);
    game.fault = s.fault;
    game.hit = null;
    game.turn++;
  }
}

function snapshot(time) {
  const info = g.serveInfo;
  const result = {
    type:"state",seq:++game.seq,at:time,turn:game.turn,state:g.state,clock:g.timeNow,
    you:g.scoreCpu,other:g.scoreYou,server:opposite(g.server),rally:g.rally,
    near:actorView(cpu),far:actorView(player),ball:rotate(ball),t:g.shot?.t,
    serve:{...info,server:opposite(info.server),sign:-info.sign,recvSign:-info.recvSign},
    fault:game.fault,ground:g.ground && game.ground,groundStart:g.ground?.start,
  };
  if (game.turn!==game.sent && g.shot) result.flight = flightView(g.shot);
  game.sent = game.turn;
  return result;
}

function receive(m,time) {
  if (m.seq<=game.last) return;
  const snap = !game.last || (m.state==="serveWait" && g.state!==m.state);
  game.last = m.seq;
  game.turn = m.turn;
  game.target = m;
  game.fault = m.fault;
  const landing = m.ground && (!g.ground || g.ground.start!==m.groundStart);
  if (m.flight) {
    g.shot = g.lastShot = decodeFlight(m.flight);
    if (m.turn!==game.sounded) sfxHit(g.shot);
    game.sounded = m.turn;
  }
  if (m.state!=="rally") g.shot = null;
  if (landing) {
    const track = groundTrack(m.ground);
    g.ground = {track,start:m.groundStart};
    SFX.land(track);
  } else if (!m.ground) g.ground = null;
  Object.assign(g,{state:m.state,scoreYou:m.you,scoreCpu:m.other,server:m.server,
    serveInfo:m.serve,rally:m.rally,timeNow:m.clock});
  for (const [actor,source] of [[player,m.near],[cpu,m.far]]) {
    const {x,y,vx,vy} = actor;
    Object.assign(actor,source);
    if (!snap && Math.hypot(source.x-x,source.y-y)<1.2) {
      Object.assign(actor,{x,y});
      if (actor===player) Object.assign(actor,{vx,vy});
    }
  }
  Object.assign(ball,m.ball);
  predict(0,time);
}

function predict(dt,time) {
  const m = game.target;
  if (!m) return;
  const age = Math.max(0,Math.min(.085,(time-m.at)/1000));
  g.timeNow = m.clock + age;
  const moving = g.state==="rally" || (g.state==="serveWait" && g.server==="cpu");
  if (moving && dt) move(player,direction(),dt,true);
  for (const [a,b] of [[player,m.near],[cpu,m.far]]) {
    const k = 1-Math.exp(-dt*(a===player && moving?12:32));
    a.x += (b.x+b.vx*age-a.x)*k;
    a.y += (b.y+b.vy*age-a.y)*k;
  }
  if (g.shot) {
    g.shot.t = Math.min(1,m.t+age/g.shot.dur);
    Object.assign(ball,trajectoryPoint(g.shot,g.shot.t));
  }
}

function display(dt) {
  const won = g.scoreYou>g.scoreCpu;
  const serve = g.server==="you";
  const over = g.state==="over";
  get("lanCourt").classList.toggle("finished",over);
  const score = g.scoreYou+" : "+g.scoreCpu;
  const verdict = game.fault==="net" ? "下网" : game.fault==="out" ? "出界" : "界内";
  const tip = over ? (won?"获胜　":"惜败　")+score :
    g.state==="serveWait" ? (serve?"你发球 · J 长发 / K 短发":"好友发球 · 准备接球") :
    g.state==="pointEnd" ? verdict + (serve?" · 你得分":" · 好友得分") : "";
  if (get("lanScore").textContent!==score) get("lanScore").textContent=score;
  if (get("lanTip").textContent!==tip) get("lanTip").textContent=tip;
  const serving = g.state==="serveWait" && serve;
  const labels = serving ? ["长发","短发","进攻"] : ["后场","网前","进攻"];
  get("lanPad").querySelectorAll("button").forEach((b,i)=>{
    b.hidden = i===2 && serving;
    if (b.firstChild.data!==labels[i]) b.firstChild.data=labels[i];
  });
  for (const p of trail) p.life+=dt;
  if (g.shot && g.trailOn) trail.push({...ball,life:0,hot:g.shot.type==="smash",color:g.shot.color});
  while (trail.length && (trail.length>18 || trail[0].life>.3)) trail.shift();
  // The offline effects arrays are shared. Retire transient point effects here too.
  particles.length = floats.length = 0;
}

function frame(dt,time,offset,publish) {
  game.frozen = false;
  // Keep a steady cadence without catch-up bursts. Shot changes bypass this clock.
  const due = time >= game.next - 1;
  if (due) game.next = (time-game.next > 25 ? time : game.next) + 1000/30;
  if (game.guest) {
    predict(dt,time+offset);
    if (due) game.send({...direction(),key:"",turn:game.turn});
  } else {
    if (time-game.lastInput>300) game.remote=neutral();
    const steps = Math.max(1,Math.ceil(dt*60));
    for (let i=0;i<steps;i++) simulate(dt/steps);
    if (game.sent!==game.turn || due) publish(snapshot(time));
  }
  display(dt);
}

export const court = {
  begin,end,reset,frame,receive,
  resync(){ if (game) game.sent=0; },
  remote(m,age){
    game.remote = m;
    game.lastInput = performance.now();
    if (m.key && m.turn===game.turn) command("cpu",m.key,m,age);
  },
};
