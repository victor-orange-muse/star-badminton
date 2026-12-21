/* ============ 工具 ============ */
function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function sstep(a, b, x) {
  var t = clamp((x - a) / (b - a || 1), 0, 1);
  return t * t * (3 - 2 * t);
} // 平滑阶跃：局面函数全用它做连续约束，不硬切档位
function rand(a, b) {
  return a + Math.random() * (b - a);
}
function randn() {
  var u = 0,
    v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function dist2(ax, ay, bx, by) {
  var dx = ax - bx,
    dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}
function fmt(v, n) {
  return v === null || v === undefined || isNaN(v) ? "-" : Number(v).toFixed(n === undefined ? 2 : n);
}

export { clamp, dist2, fmt, lerp, rand, randn, sstep };
