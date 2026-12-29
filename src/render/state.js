var frameTiming = { updateMs: 0, drawMs: 0, hudMs: 0, maxMs: 0, longFrames: 0, frames: 0 }; // 卡顿定位：帧时间分项实测
const view3 = {};
view3.adaptiveDpr = 1.5;
view3.shadowOn = true;
view3.keyLight3 = null; // dpr自适应(掉帧自动降到1.0)+关阴影选项
view3.W = 520;
view3.H = 670;
/* ============ 渲染层：真 3D（Three.js，原创星星角色 + 真实尺寸球场） ============
   坐标映射：three.js (x=球场横向, y=高度z, z=球场纵深y)，玩家半场 z>0 朝相机。
   模拟层不感知渲染；视角七项（高度/俯仰/距离/宽度/偏移/环绕/视野）直接驱动真相机，
   宽度为横向变形（anamorphic）倍率，0.75 为基准。 */
view3.renderer3 = null;
view3.scene3 = null;
view3.camera3 = null;
view3.shuttleCue = null;
view3.fxCanvas = null;
view3.fxCtx = null;
view3.starYou = null;
view3.starCpu = null;
view3.shuttle3 = null;
view3.shuttleShadow = null;
view3.landRing = null;
view3.landBeam = null;
view3.serveZoneA = null;
view3.serveZoneB = null;
view3.chargeRing = null;
view3.windowRing = null;
var trailSprites = [];
view3.scoreTex = null;
view3.scoreCanvas = null;
view3.lastScoreDrawn = "";
var STAR_H = 1.78; // 星星标注身高1.78m与真实场地同比例：网高1.524在头顶以下，站立击球点约2.55m、方向弹跳约3.00m、垂直起跳约3.10m
var MODEL_RAW_H = 1.729; // 几何原始高度(Box3实测1.729)：渲染时按标注身高/MODEL_RAW_H缩放，模型与标注对齐到1.78
export const motionPreference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
let reducedMotion = !!motionPreference?.matches;
motionPreference?.addEventListener?.("change", event => { reducedMotion = event.matches; });

export { MODEL_RAW_H, frameTiming, reducedMotion, trailSprites, view3 };
