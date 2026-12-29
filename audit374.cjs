// audit374.cjs —— 星星羽毛球 V37.4 独立审计脚本（不修改 Star374.html，只读加载 + 注入探针）
// 用法：node audit374.cjs [htmlPath]   （需要 playwright 或 playwright-core；默认取同目录 index.html）
// 输出：每节一行 JSON；全部数据来自无头 Edge 实测，未做任何真机/小程序容器验证。
const fs = require('fs');
const path = require('path');
let pw;
try { pw = require('playwright'); } catch (e) { pw = require('playwright-core'); }
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const HTML = process.argv[2] || path.join(__dirname, 'index.html');

const SHIM = `<script>
window.__rafQ=[];
window.requestAnimationFrame=function(cb){window.__rafQ.push(cb);return window.__rafQ.length;};
window.cancelAnimationFrame=function(){};
window.__tick=function(ts){var q=window.__rafQ;window.__rafQ=[];for(var i=0;i<q.length;i++)q[i](ts);return window.__rafQ.length;};
</script>`;

const INJECT = `
window.__a = {
  get player(){return player}, get cpu(){return cpu}, get shot(){return shot}, get ball(){return ball},
  get state(){return state}, get timeNow(){return timeNow}, get input(){return input},
  step372, reachOf, effReachOf, reachTolOf, playerReachFor, evaluateContact, tryPlayerHit, launchComputed, jumpHeightOf, playerJumpInput, startJump,
  tick: function(ts){ return window.__tick(ts); },
  view: function(){
    var out = { t: timeNow, age: timeNow - (player.strikeTime30 === undefined ? -1 : player.strikeTime30),
      x: player.x, y: player.y, vx: player.vx, vy: player.vy, jump: jumpHeightOf(player), jumpT: player.jumpT, plant373: player.plant373,
      brace: player.brace374 ? {hold: player.brace374.hold, release: player.brace374.release, load: player.brace374.load} : null,
      planted: planted374(player), balance: player.balance, recover: player.recover, load34: player.load34,
      jumpLock: player.jumpLock ? {kind: player.jumpLock.kind, amp: player.jumpLock.amp, dur: player.jumpLock.dur, airSp: player.jumpLock.airSp, drive373: player.jumpLock.drive373} : null,
      ext: player.step372 ? {name: player.step372.name, limit: player.step372.limit, effort: player.step372.effort, pose: player.step372.pose, turn: player.step372.turn, diving: player.step372.diving, edge: player.step372.edge, d: player.step372.d, along: player.step372.along, drive: player.step372.drive, across: player.step372.across} : null,
      impact: player.impact37 ? {px: player.impact37.pivot.x, py: player.impact37.pivot.y, x: player.impact37.x, y: player.impact37.y, z: player.impact37.z} : null,
      shot: shot ? {type: shot.type, name: shot.name, hitter: shot.hitter, t: shot.t, dur: shot.dur, toX: shot.toX, toY: shot.toY, fault: shot.fault} : null,
      ball: {x: ball.x, y: ball.y, z: ball.z},
      cpu: {x: cpu.x, y: cpu.y, vx: cpu.vx, vy: cpu.vy, plant373: cpu.plant373, brace: cpu.brace374 ? {hold: cpu.brace374.hold, load: cpu.brace374.load} : null, ext: cpu.step372 ? {name: cpu.step372.name, pose: cpu.step372.pose, turn: cpu.step372.turn, effort: cpu.step372.effort, d: cpu.step372.d} : null, strikeAge: (cpu.strikeTime30 === undefined ? null : timeNow - cpu.strikeTime30)},
      state: state, rally: rally };
    animateStar3(starYou, player, true, 1/60); starYou.root.updateMatrixWorld(true);
    animateStar3(starCpu, cpu, false, 1/60); starCpu.root.updateMatrixWorld(true);
    var shoes = starYou.limbs.map(function(l){ var w = l.shoe.getWorldPosition(new THREE.Vector3()); return [w.x, w.y, w.z]; });
    var pel = new THREE.Vector3(); starYou.shorts.getWorldPosition(pel);
    var rack = new THREE.Vector3(0, 0.60, 0); starYou.racket.localToWorld(rack);
    var hand = new THREE.Vector3(); starYou.limbs[0].hand.getWorldPosition(hand);
    out.skel = { shoes: shoes, pelvis: [pel.x, pel.y, pel.z], racketHead: [rack.x, rack.y, rack.z], hand: [hand.x, hand.y, hand.z], yaw: starYou.shorts.rotation.y };
    return out;
  }
};
window.__keys = ['d','a','w','s','x','z','c','Shift',' '];
window.__resetKeys = function(){ window.__keys.forEach(function(k){ window.__k(k, false); }); };
window.__k = function(k, d){
  // Keep the historical action IDs in the reports, but send current keyboard bindings.
  if (window.__installMotionAudit) k = ({z:'j', x:'k', c:'l'})[k] || k;
  document.body.dispatchEvent(new KeyboardEvent(d === false ? 'keyup' : 'keydown', {key: k, code: k === 'Shift' ? 'ShiftLeft' : (k === ' ' ? 'Space' : 'Key' + k.toUpperCase()), bubbles: true})); };
`;

(async () => {
  const b = await pw.chromium.launch({ executablePath: EDGE, args: ['--enable-unsafe-swiftshader'] });
  try { const p = await b.newPage({ viewport: { width: 900, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(String(e.message).slice(0, 200)));
  let html = fs.readFileSync(HTML, 'utf8');
  html = html.replace('<script src="data:application/javascript;base64,', SHIM + '<script src="data:application/javascript;base64,');
  if (html.includes('__installMotionAudit')) {
    const install = `<script>window.__installMotionAudit = ({
      player, cpu, ball, input, gameState, view3, animateStar3, planted374,
      step372, reachOf, effReachOf, reachTolOf, playerReachFor, evaluateContact,
      tryPlayerHit, launchComputed, jumpHeightOf, playerJumpInput, startJump
    }) => {
      ${INJECT.replace(/\b(shot|timeNow|state|rally|starYou|starCpu)\b(?![:(])/g,
        name => (name.startsWith('star') ? 'view3.' : 'gameState.') + name)}
    };</script>`;
    html = html.replace('<head>', () => '<head>' + install);
  } else {
    html = html.replace('window.__gameTest = {', INJECT + 'window.__gameTest = {');
  }
  await p.setContent(html); await p.waitForTimeout(350);
  // Enter the court before releasing any keys in the first scenario.
  if (html.includes('__installMotionAudit')) await p.evaluate(() => __gameTest.start());
  const out = {};
  const D3 = (a, b2) => Math.hypot(a[0] - b2[0], a[1] - b2[1], a[2] - b2[2]);

  // ---------- Q1/Q2/Q3: 弓步/鱼跃 接触前后逐帧（真实 frame()，60fps） ----------
  out.q123 = await p.evaluate(() => {
    const a = __a, g = __gameTest, F = 1 / 60;
    function scn(id, xAt, dAt, frames) {
      __resetKeys(); g.scenario(id); a.tick(0);
      const rows = []; let contact = -1;
      for (let fi = 1; fi <= frames; fi++) {
        if (fi === xAt) __k('x', true); if (fi === xAt + 3) __k('x', false);
        if (fi === dAt) __k('d', true);
        a.tick(fi * 1000 / 60);
        const v = a.view(); v.fi = fi; rows.push(v);
        if (contact < 0 && v.shot && v.shot.hitter === 'you' && v.age >= 0 && v.plant373 > 0) contact = rows.length - 1;
      }
      __resetKeys(); return { rows, contact };
    }
    function summarize(s) {
      const rows = s.rows, ci = s.contact; if (ci < 0) return { noContact: true };
      const c = rows[ci], prev = rows[ci - 1], b = c.brace || { hold: 0, release: 0 };
      let maxGround = 0, atAge = 0;
      for (let i = ci + 1; i < rows.length; i++) {
        const r = rows[i], q = rows[i - 1], dt = r.t - q.t; if (dt <= 0) continue;
        if (r.age > b.release && r.age <= b.release + 0.3) r.skel.shoes.forEach((sh, j) => { const sp = Math.hypot(sh[0] - q.skel.shoes[j][0], sh[2] - q.skel.shoes[j][2]) / dt; if (sh[1] <= 0.0825 && sp > maxGround) { maxGround = sp; atAge = r.age; } });
      }
      const find = (age) => rows.slice(ci).find(r => r.age >= age) || rows[rows.length - 1];
      const holdR = find(b.hold), relR = find(b.release), endR = rows[rows.length - 1];
      const im = c.impact, ball3 = [im.x, im.z, im.y];
      return { ext: c.ext && c.ext.name, limit: c.ext && +c.ext.limit.toFixed(3), d: c.ext && +c.ext.d.toFixed(3), diving: c.ext && c.ext.diving,
        brace: c.brace && { hold: +b.hold.toFixed(3), release: +b.release.toFixed(3), load: +b.load.toFixed(2) },
        rootDispAtHold: +Math.hypot(holdR.x - c.x, holdR.y - c.y).toFixed(4), rootDispAtRelease: +Math.hypot(relR.x - c.x, relR.y - c.y).toFixed(3), rootDispEnd: +Math.hypot(endR.x - c.x, endR.y - c.y).toFixed(3),
        contactFrameJump: { shoeL: +Math.hypot(c.skel.shoes[0][0] - prev.skel.shoes[0][0], c.skel.shoes[0][2] - prev.skel.shoes[0][2]).toFixed(3), shoeR: +Math.hypot(c.skel.shoes[1][0] - prev.skel.shoes[1][0], c.skel.shoes[1][2] - prev.skel.shoes[1][2]).toFixed(3), pelvis: +Math.hypot(c.skel.pelvis[0] - prev.skel.pelvis[0], c.skel.pelvis[1] - prev.skel.pelvis[1], c.skel.pelvis[2] - prev.skel.pelvis[2]).toFixed(3), racket: +Math.hypot(c.skel.racketHead[0] - prev.skel.racketHead[0], c.skel.racketHead[1] - prev.skel.racketHead[1], c.skel.racketHead[2] - prev.skel.racketHead[2]).toFixed(3) },
        racketGapAtContact: +Math.hypot(c.skel.racketHead[0] - ball3[0], c.skel.racketHead[1] - ball3[1], c.skel.racketHead[2] - ball3[2]).toFixed(3),
        afterReleaseGroundShoeMaxSpeed: +maxGround.toFixed(2), atAge: +atAge.toFixed(3),
        preV: +Math.hypot(prev.vx, prev.vy).toFixed(2) };
    }
    const wing = scn('wing373', 54, 79, 170), dive = scn('dive373', 54, 76, 190);
    // 非 brace 前场弓步：defense-block 按住 W 跑进去接
    const blk = (function () {
      __resetKeys(); g.scenario('defense-block'); a.tick(0);
      let fi = 0, hit = null, rows = [];
      for (fi = 1; fi <= 60; fi++) {
        if (fi === 2) __k('w', true); if (fi === 6) __k('x', true); if (fi === 8) __k('x', false);
        a.tick(fi * 1000 / 60); const v = a.view();
        if (!hit && v.shot && v.shot.hitter === 'you') { hit = { x: v.x, y: v.y, t: a.timeNow, v: +Math.hypot(v.vx, v.vy).toFixed(2), ext: v.ext && { name: v.ext.name, pose: +v.ext.pose.toFixed(2), effort: +v.ext.effort.toFixed(2), d: +v.ext.d.toFixed(2) }, brace: v.brace, plant: +v.plant373.toFixed(3), from: [v.impact.x, v.impact.y, v.impact.z].map(q => +q.toFixed(2)) }, hit._rows = []; }
        if (hit) { hit._rows.push({ age: a.timeNow - hit.t, x: v.x, y: v.y, v: +Math.hypot(v.vx, v.vy).toFixed(2), shoes: v.skel.shoes.map(s => [s[0], s[1], s[2]]) }); if (a.timeNow - hit.t > 0.3) break; }
      }
      __resetKeys(); if (!hit) return { noHit: true };
      let maxSlide = 0; for (let i = 1; i < hit._rows.length; i++) { const r = hit._rows[i], q = hit._rows[i - 1], dt = r.age - q.age; if (dt <= 0) continue; r.shoes.forEach((s, j) => { const sp = Math.hypot(s[0] - q.shoes[j][0], s[2] - q.shoes[j][2]) / dt; if (s[1] <= 0.0825 && sp > maxSlide) maxSlide = sp; }); }
      const e = hit._rows[hit._rows.length - 1];
      return { vAtContact: hit.v, ext: hit.ext, brace: hit.brace, plant373: hit.plant, rootDisp300: +Math.hypot(e.x - hit.x, e.y - hit.y).toFixed(3), v300: e.v, maxGroundShoeSpeed: +maxSlide.toFixed(2) };
    })();
    // 原地非 brace：net-shot，静止，看收腿阶段贴地滑移
    const netS = (function () {
      __resetKeys(); g.scenario('net-shot'); a.tick(0);
      let fi = 0, hit = null, maxSlide = 0, rows = [];
      for (fi = 1; fi <= 70; fi++) {
        if (fi === 6) __k('x', true); if (fi === 8) __k('x', false);
        a.tick(fi * 1000 / 60); const v = a.view();
        if (!hit && v.shot && v.shot.hitter === 'you') { hit = { t: a.timeNow, ext: v.ext && v.ext.name, brace: v.brace, plant: +v.plant373.toFixed(3) }; }
        if (hit) { rows.push({ age: a.timeNow - hit.t, shoes: v.skel.shoes.map(s => [s[0], s[1], s[2]]) }); if (a.timeNow - hit.t > 0.45) break; }
      }
      __resetKeys();
      for (let i = 1; i < rows.length; i++) { const r = rows[i], q = rows[i - 1], dt = r.age - q.age; if (dt <= 0) continue; r.shoes.forEach((s, j) => { const sp = Math.hypot(s[0] - q.shoes[j][0], s[2] - q.shoes[j][2]) / dt; if (s[1] <= 0.0825 && sp > maxSlide) maxSlide = sp; }); }
      return hit ? { ext: hit.ext, brace: hit.brace, plant373: hit.plant, maxGroundShoeSpeedWhileRecovering: +maxSlide.toFixed(2) } : { noHit: true };
    })();
    return { wing: summarize(wing), dive: summarize(dive), nonBraceFrontLunge: blk, stationaryNonBrace: netS };
  });
  console.log('Q1/Q2/Q3', JSON.stringify(out.q123));

  // ---------- Q2: hold 期内输入约束 ----------
  out.q2constraint = await p.evaluate(() => {
    const a = __a, g = __gameTest;
    function trial(mode) {
      __resetKeys(); g.scenario('wing373'); a.tick(0);
      let fi = 0, cf = -1, c0 = null, r = { mode };
      for (fi = 1; fi <= 130; fi++) {
        if (fi === 54) __k('x', true); if (fi === 57) __k('x', false); if (fi === 79) __k('d', true);
        if (cf > 0) {
          const age = a.timeNow - a.player.strikeTime30, hold = a.player.brace374 ? a.player.brace374.hold : 0;
          if (age > 0.04 && !r.acted) {
            r.acted = true;
            if (mode === 'reverse') { __k('d', false); __k('a', true); }
            if (mode === 'jump') { __k('Shift', true); __k('Shift', false); __k('Shift', true); __k('Shift', false); r.hopReturn = __gameTest.hop(); r.jumpT = a.player.jumpT; }
            if (mode === 'drag') { __gameTest.movePlayer(a.player.x + 3, a.player.y); }
            if (mode === 'pressD') { __k('d', true); }
          }
        }
        a.tick(fi * 1000 / 60);
        if (cf < 0 && a.shot && a.shot.hitter === 'you') { cf = fi; c0 = { x: a.player.x, y: a.player.y, hold: a.player.brace374 && a.player.brace374.hold, rel: a.player.brace374 && a.player.brace374.release }; }
        if (cf > 0) { const age = a.timeNow - a.player.strikeTime30; if (age >= c0.hold - 0.003 && !r.atHold) r.atHold = { dx: +(a.player.x - c0.x).toFixed(4), v: +Math.hypot(a.player.vx, a.player.vy).toFixed(3), jumpT: a.player.jumpT }; if (age >= c0.rel && !r.atRelease) r.atRelease = { dx: +(a.player.x - c0.x).toFixed(3), v: +Math.hypot(a.player.vx, a.player.vy).toFixed(2) }; if (age > c0.rel + 0.05) break; }
      }
      __resetKeys(); r.hold = c0 && +c0.hold.toFixed(3); return r;
    }
    return ['hold', 'reverse', 'jump', 'drag', 'pressD'].map(trial);
  });
  console.log('Q2constraint', JSON.stringify(out.q2constraint));

  // ---------- Q4: 后退过程 yaw / 架拍 ----------
  out.q4 = await p.evaluate(() => {
    const a = __a, g = __gameTest;
    __resetKeys(); g.scenario('rear372'); a.tick(0);
    let fi = 0, sDown = false, zDown = false, rows = [], hit = null;
    for (fi = 1; fi <= 110; fi++) {
      if (fi === 2) { __k('s', true); sDown = true; }
      if (sDown && fi > 2 && a.player.y >= 6.05) { __k('s', false); sDown = false; }
      if (fi === 4) { __k('z', true); zDown = true; } if (zDown && fi === 18) { __k('z', false); zDown = false; }
      a.tick(fi * 1000 / 60); const v = a.view(), s = a.shot;
      const left = s && s.pred ? s.pred.t - s.t * s.dur : null;
      rows.push({ left, hitter: s && s.hitter, py: v.y, vy: v.vy, yaw: v.skel.yaw, racketY: v.skel.racketHead[1], age: v.age, ext: v.ext && v.ext.name });
      if (!hit && v.shot && v.shot.hitter === 'you' && v.impact) hit = { from: [v.impact.x, v.impact.y, v.impact.z].map(q => +q.toFixed(2)), ext: v.ext && v.ext.name, brace: v.brace };
    }
    __resetKeys();
    const pre = rows.filter(r => r.hitter === 'cpu' && r.left !== null);
    const yawStart = pre.find(r => Math.abs(r.yaw) > 0.05), racketStart = pre.find(r => r.racketY > 1.6);
    const back = pre.filter(r => r.left > 0.3);
    return { backpedalPhase: { frames: back.length, maxAbsYaw: +Math.max(...back.map(r => Math.abs(r.yaw))).toFixed(3), racketYRange: [+Math.min(...back.map(r => r.racketY)).toFixed(2), +Math.max(...back.map(r => r.racketY)).toFixed(2)] },
      yawGt005AtLeft: yawStart ? +yawStart.left.toFixed(3) : null, racketAbove16AtLeft: racketStart ? +racketStart.left.toFixed(3) : null,
      peakRacketY: +Math.max(...pre.map(r => r.racketY)).toFixed(2), contact: hit };
  });
  console.log('Q4', JSON.stringify(out.q4));

  // ---------- Q5: 自然接触球拍-球距 + 高球扫描 ----------
  out.q5 = await p.evaluate(() => {
    const a = __a, g = __gameTest;
    const D3 = (p1, p2) => Math.hypot(p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]);
    function nat(id, key, longPress) {
      __resetKeys(); g.scenario(id); a.tick(0); let down = false, upAt = -1, hit = null;
      for (let fi = 1; fi <= 240; fi++) {
        if (fi === 6) { __k(key, true); down = true; upAt = fi + (longPress ? 14 : 2); } if (down && fi === upAt) { __k(key, false); down = false; }
        a.tick(fi * 1000 / 60); const v = a.view();
        if (!hit && v.shot && v.shot.hitter === 'you' && v.impact) { const im = v.impact; hit = { type: v.shot.type, from: [im.x, im.y, im.z].map(q => +q.toFixed(2)), ext: v.ext && v.ext.name, gap: +D3(v.skel.racketHead, [im.x, im.z, im.y]).toFixed(3) }; break; }
        if (a.state !== 'rally') break;
      }
      __resetKeys(); return hit || { noHit: true };
    }
    const natural = { 'deep-clear Z长': nat('deep-clear', 'z', true), 'rear372 Z长': nat('rear372', 'z', true), 'short-high C长': nat('short-high', 'c', true), 'lift-out Z长': nat('lift-out', 'z', true), 'net372 X点': nat('net372', 'x', false) };
    // 高球网格（站立、无 ext372）：z=2.6 时判定接受但拍头够不到多少
    const stats = {};
    for (const z of [1.8, 2.4, 2.6]) {
      let acc = 0, gaps = [];
      for (let dx = -1.5; dx <= 1.5001; dx += 0.25) for (let rel = -1.0; rel <= 1.5001; rel += 0.25) {
        g.scenario('wing373'); const pl = a.player;
        pl.x = 0; pl.y = 3.75; pl.vx = 0; pl.vy = 0; pl.stepAge373 = 0; pl.recover = 0; pl.balance = 1; pl.load34 = 0; pl.brace374 = null; pl.plant373 = 0; pl.step372 = null; pl.strikeTime30 = -999; pl.impact37 = null; pl.jumpT = -1; pl.jumpLock = null;
        a.ball.x = dx; a.ball.y = 3.75 - rel; a.ball.z = z;
        if (!a.tryPlayerHit('z', 0, { ctx: 'back', zMode: 'short' })) continue;
        const v = a.view(); acc++; gaps.push(D3(v.skel.racketHead, [dx, z, 3.75 - rel]));
      }
      gaps.sort((x, y) => x - y);
      stats['z' + z] = { accepted: acc, medianGap: +gaps[Math.floor(gaps.length / 2)].toFixed(3), maxGap: +gaps[gaps.length - 1].toFixed(3), gapGt20cm: gaps.filter(x => x > 0.2).length };
    }
    return { natural, highBallGrid: stats };
  });
  console.log('Q5', JSON.stringify(out.q5));

  // ---------- Q6: 双击 Shift 起跳 ----------
  out.q6 = await p.evaluate(() => {
    const a = __a, g = __gameTest, out = { sweep: [] };
    __resetKeys(); g.scenario('deep-clear'); __k('d', true);
    for (const [v, drive] of [[0, 0], [1.5, 0], [2.4, 0], [5.45, 0], [8.77, 0], [5.45, 1]]) {
      const pl = a.player; pl.x = 0; pl.y = 3.5; pl.vx = v; pl.vy = 0; pl.jumpT = -1; pl.jumpLock = null; pl.hopCd = 0; pl.stunT = 0; pl.recover = 0; pl.brace374 = null; pl.plant373 = 0;
      pl.dash36 = drive ? 0.5 : 0; pl.bonus36 = drive ? 1.61 : 1; pl.arm36 = 0; pl.dx36 = 1; pl.dy36 = 0; pl.tap361 = null; pl.held361 = false;
      const ok = a.playerJumpInput();
      out.sweep.push({ v, drive, airSp: ok ? +pl.jumpLock.airSp.toFixed(3) : null, formulaDisp: ok ? +(pl.jumpLock.airSp * pl.jumpLock.dur).toFixed(3) : null });
    }
    __resetKeys();
    // dash 冷却期内双击 Shift
    function coolTrial(waitAfterDash) {
      __resetKeys(); g.scenario('deep-clear'); const pl = a.player; pl.x = -2.8; pl.y = 3.5; pl.vx = 0; pl.vy = 0; a.tick(0);
      const t1 = 0.10, t2 = t1 + 0.295 + waitAfterDash;
      const evs = [[0.05, 'd', true], [t1, 'Shift', true], [t1 + 0.02, 'Shift', false], [t2, 'Shift', true], [t2 + 0.01, 'Shift', false], [t2 + 0.03, 'Shift', true], [t2 + 0.04, 'Shift', false]];
      for (let fi = 1; fi <= 200; fi++) { const t = (fi - 1) / 60; for (const e of evs) if (!e.done && t >= e[0] - 1e-9) { e.done = true; __k(e[1], e[2]); } a.tick(fi * 1000 / 60); if (pl.jumpT >= 0) { const r = { wait: waitAfterDash, airSp: +pl.jumpLock.airSp.toFixed(3), drive: +(pl.jumpLock.drive373 || 0).toFixed(2) }; __resetKeys(); return r; } }
      __resetKeys(); return { wait: waitAfterDash, noJump: true };
    }
    out.dashCooldown = [0.05, 0.2, 0.3, 0.5].map(coolTrial);
    return out;
  });
  console.log('Q6', JSON.stringify(out.q6));

  // ---------- Q7: 帧率 ----------
  out.q7 = await p.evaluate(() => {
    const a = __a, g = __gameTest;
    function drive(fps, evs, seconds) {
      __resetKeys(); g.scenario('deep-clear'); const pl = a.player; pl.x = -2.8; pl.y = 3.5; pl.vx = 0; pl.vy = 0;
      const dt = 1000 / fps; a.tick(0); const rows = []; const n = Math.round(seconds * fps);
      for (let fi = 1; fi <= n; fi++) { const t = (fi - 1) / fps; for (const e of evs) if (!e.done && t >= e[0] - 1e-9) { e.done = true; __k(e[1], e[2]); } a.tick(fi * dt); const v = a.view(); rows.push({ t: fi / fps, x: v.x, vx: v.vx, jumpT: v.jumpT, jumpLock: v.jumpLock, state: v.state }); if (v.state !== 'rally') break; }
      __resetKeys(); return rows;
    }
    const res = {};
    for (const fps of [144, 60, 30, 15, 10]) {
      let rows = drive(fps, [[0.2, 'd', true], [0.9, 'd', false]], 1.6);
      let i0 = rows.findIndex((r, i) => i > 0 && r.vx < rows[i - 1].vx - 1e-9);
      let i2 = rows.findIndex((r, i) => i >= i0 && r.vx === 0);
      const brake = +(rows[i2].x - rows[i0 - 1].x).toFixed(4);
      rows = drive(fps, [[0.05, 'd', true], [0.38, 'Shift', true], [0.385, 'Shift', false], [0.40, 'Shift', true], [0.405, 'Shift', false]], 1.4);
      const j = rows.find(r => r.jumpT >= 0);
      res[fps] = { brakeDist: brake, jumpAirSp: j && j.jumpLock ? +j.jumpLock.airSp.toFixed(3) : null, jumpDrive: j && j.jumpLock ? +(j.jumpLock.drive373 || 0).toFixed(2) : null };
    }
    return res;
  });
  console.log('Q7', JSON.stringify(out.q7));

  // ---------- Q8: check374 窗口 vs hold ----------
  out.q8 = await p.evaluate(() => {
    const a = __a, g = __gameTest, res = {};
    for (const [id, delay, dur] of [['wing373', 0.21, 0.1], ['dive373', 0.16, 0.3]]) {
      __resetKeys(); g.scenario(id); g.step(0.9); __k('x', true); g.step(0.044); __k('x', false); g.step(0.156 + delay); __k('d', true);
      for (let i = 0; i < 150 && g.getState().shot?.hitter === 'cpu'; i++) g.step(0.005);
      const v0 = a.view();
      res[id] = { hold: v0.brace && +v0.brace.hold.toFixed(3), release: v0.brace && +v0.brace.release.toFixed(3), check374Window: dur, windowInsideHold: v0.brace ? dur < v0.brace.hold : false };
      __resetKeys();
    }
    return res;
  });
  console.log('Q8', JSON.stringify(out.q8));
  console.log('pageErrors', JSON.stringify(errs));
  if (errs.length) process.exitCode=1;
  fs.writeFileSync(path.join(__dirname, 'audit374-result.json'), JSON.stringify(out, null, 1));
  } finally { await b.close(); }
})().catch(e => { console.error(e.stack ? e.stack.slice(0, 600) : e); process.exitCode = 1; });
