#!/usr/bin/env python3
"""Build Muse-04 stage-2 retreat/preparation components.

Coordinate convention: -Z is toward the net, so retreat increases root/foot Z.
Every moving foot is explicitly unlocked and lifted; every locked foot keeps
exactly the same world coordinates across the segment. No active swing.
"""
import json
from pathlib import Path
from build_muse04 import NEUTRAL, pose, key, motion, variant

ROOT = Path(__file__).resolve().parents[1]
MOTIONS = ROOT / "motions"

# Racket-arm preparation levels. These are held preparation poses, not swings.
PREP_EARLY = dict(Lhx=-0.26, Lhy=-0.14, Lhz=0.34, Le=-8,
                  Rhx=0.18, Rhy=-0.14, Rhz=0.34, Re=-10,
                  az=8, el=72, face=2)
PREP_HALF = dict(Lhx=-0.29, Lhy=-0.04, Lhz=0.37, Le=-8,
                 Rhx=0.27, Rhy=-0.06, Rhz=0.22, Re=-14,
                 az=-18, el=58, face=-14)
PREP_FULL = dict(Lhx=-0.30, Lhy=0.05, Lhz=0.38, Le=-8,
                 Rhx=0.25, Rhy=0.12, Rhz=0.18, Re=-18,
                 az=-38, el=42, face=-28)
PREP_OVERHEAD = dict(Lhx=-0.32, Lhy=0.02, Lhz=0.34, Le=-8,
                     Rhx=0.28, Rhy=0.14, Rhz=0.14, Re=-20,
                     az=-46, el=38, face=-34)

def P(prep, **kw):
    d = dict(prep)
    d.update(kw)
    d.setdefault("bx", 0.18)
    d.setdefault("by", 2.35)
    d.setdefault("bz", -1.25)
    return pose(**d)

def extra(hold, swing, support_note):
    return {
        "preparationHoldMs": hold,
        "swingEntryMs": swing,
        "supportRule": support_note,
        "readsFinalShuttleDirection": False,
    }

# 06: full side-on retreat. Right foot steps back, left foot crosses/closes,
# right foot steps back again; hips lead and the racket stays prepared.
full_keys = [
    key(0, NEUTRAL, "中性准备", "后退前准备，不读取来球最终方向。", "ready", "both-locked"),
    key(160, P(PREP_EARLY, y=0.835, z=0.05, hip=24, yaw=-3, lean=10,
               Lx=-0.34, Lz=0.03, Ltoe=8, Llock=1,
               Rx=0.34, Rz=-0.03, Rtoe=28, Rlock=0),
        "髋部先转", "左脚支撑锁定，右脚解锁准备后撤；上身开始架拍。", "turn", "left-locked"),
    key(300, P(PREP_EARLY, y=0.845, z=0.24, hip=42, yaw=-6, lean=7,
               Lx=-0.34, Lz=0.03, Ltoe=18, Llock=1,
               Rx=0.29, Ry=0.17, Rz=0.46, Rtoe=48, Rpitch=-14, Rlock=0),
        "右脚后撤", "右脚离地向后扩大空间，左脚世界坐标不变。", "retreat-step", "left-locked"),
    key(430, P(PREP_HALF, y=0.825, z=0.42, hip=58, yaw=-9, lean=5,
               Lx=-0.34, Lz=0.03, Ltoe=34, Llock=0,
               Rx=0.27, Rz=0.72, Rtoe=62, Rlock=1),
        "右脚落地", "右脚落地锁定，左脚在原坐标解锁。", "land", "right-locked"),
    key(570, P(PREP_HALF, y=0.845, z=0.62, hip=70, yaw=-11, lean=3,
               Lx=-0.18, Ly=0.17, Lz=0.42, Ltoe=58, Lpitch=-14, Llock=0,
               Rx=0.27, Rz=0.72, Rtoe=68, Rlock=1),
        "左脚交叉跟进", "左脚离地跟进，右脚支撑坐标不变；架拍保持。", "crossover", "right-locked"),
    key(700, P(PREP_FULL, y=0.835, z=0.80, hip=78, yaw=-12, lean=2, side=3,
               Lx=-0.15, Lz=0.55, Ltoe=68, Llock=1,
               Rx=0.27, Rz=0.72, Rtoe=76, Rlock=0),
        "左脚落地", "左脚落地锁定，右脚原坐标解锁准备再后撤。", "land", "left-locked"),
    key(840, P(PREP_FULL, y=0.855, z=0.98, hip=84, yaw=-12, lean=1, side=4,
               Lx=-0.15, Lz=0.55, Ltoe=72, Llock=1,
               Rx=0.16, Ry=0.17, Rz=1.28, Rtoe=84, Rpitch=-14, Rlock=0),
        "右脚再后撤", "充分侧身，右脚离地扩大后场空间。", "retreat-step", "left-locked"),
    key(980, P(PREP_FULL, y=0.845, z=1.10, hip=84, yaw=-12, lean=1, side=4,
               Lx=-0.15, Lz=0.55, Ltoe=72, Llock=0,
               Rx=0.15, Rz=1.42, Rtoe=84, Rlock=1),
        "后场落地", "右脚落地锁定；左脚仍在原坐标附近解锁收步。", "land", "right-locked"),
    key(1120, P(PREP_FULL, y=0.855, z=1.12, hip=84, yaw=-12, lean=1, side=4,
                Lx=-0.14, Ly=0.16, Lz=0.76, Ltoe=72, Lpitch=-12, Llock=0,
                Rx=0.15, Rz=1.42, Rtoe=84, Rlock=1),
        "左脚收步", "左脚离地小幅收步，右脚支撑不变。", "adjust", "right-locked"),
    key(1260, P(PREP_FULL, y=0.845, z=1.14, hip=84, yaw=-12, lean=1, side=4,
                Lx=-0.14, Lz=0.78, Ltoe=72, Llock=1,
                Rx=0.15, Rz=1.42, Rtoe=84, Rlock=1),
        "充分侧身架拍保持", "准备完成，可独立保持；未触发不得挥拍。", "preparation-hold", "both-locked"),
    key(1560, P(PREP_FULL, y=0.838, z=1.14, hip=83, yaw=-12, lean=2, side=4,
                Lx=-0.14, Lz=0.78, Ltoe=72, Llock=1,
                Rx=0.15, Rz=1.42, Rtoe=84, Rlock=1),
        "保持等待", "脚位不变，只做轻微重心呼吸；此段允许接入挥拍。", "preparation-hold", "both-locked"),
]

# 07: half side-on under flat pressure. Shorter, lower, incomplete preparation.
half_keys = [
    key(0, NEUTRAL, "中性准备", "平高压迫下快速后退。", "ready", "both-locked"),
    key(110, P(PREP_EARLY, y=0.815, z=0.06, hip=18, yaw=-2, lean=13,
               Lx=-0.34, Lz=0.03, Ltoe=4, Llock=1,
               Rx=0.34, Rz=-0.03, Rtoe=24, Rlock=0),
        "快速转髋", "左脚支撑，右脚解锁；不等待完整侧身。", "turn", "left-locked"),
    key(230, P(PREP_EARLY, y=0.825, z=0.28, hip=34, yaw=-5, lean=11,
               Lx=-0.34, Lz=0.03, Ltoe=14, Llock=1,
               Rx=0.29, Ry=0.16, Rz=0.50, Rtoe=42, Rpitch=-13, Rlock=0),
        "右脚抢后", "右脚离地抢后场空间，架拍只完成一半。", "retreat-step", "left-locked"),
    key(350, P(PREP_HALF, y=0.805, z=0.48, hip=44, yaw=-7, lean=9,
               Lx=-0.34, Lz=0.03, Ltoe=28, Llock=0,
               Rx=0.27, Rz=0.76, Rtoe=54, Rlock=1),
        "右脚落地", "右脚锁定，左脚原坐标解锁。", "land", "right-locked"),
    key(470, P(PREP_HALF, y=0.825, z=0.66, hip=48, yaw=-8, lean=8,
               Lx=-0.19, Ly=0.16, Lz=0.44, Ltoe=44, Lpitch=-13, Llock=0,
               Rx=0.27, Rz=0.76, Rtoe=58, Rlock=1),
        "左脚跟进", "左脚离地跟进，右脚支撑不变。", "crossover", "right-locked"),
    key(590, P(PREP_HALF, y=0.805, z=0.80, hip=48, yaw=-8, lean=8, side=2,
               Lx=-0.17, Lz=0.52, Ltoe=48, Llock=1,
               Rx=0.27, Rz=0.76, Rtoe=60, Rlock=0),
        "半侧身落地", "左脚锁定；右脚解锁准备最后小步。", "land", "left-locked"),
    key(700, P(PREP_HALF, y=0.820, z=0.90, hip=50, yaw=-8, lean=7, side=2,
               Lx=-0.17, Lz=0.52, Ltoe=50, Llock=1,
               Rx=0.20, Ry=0.15, Rz=1.18, Rtoe=64, Rpitch=-12, Rlock=0),
        "右脚补步", "时间不足，保留半侧身和不完整架拍。", "adjust", "left-locked"),
    key(820, P(PREP_HALF, y=0.805, z=0.94, hip=50, yaw=-8, lean=7, side=2,
               Lx=-0.17, Lz=0.52, Ltoe=50, Llock=1,
               Rx=0.19, Rz=1.24, Rtoe=64, Rlock=1),
        "半侧身架拍保持", "可短暂保持并接入挥拍；质量低于充分侧身。", "preparation-hold", "both-locked"),
    key(1040, P(PREP_HALF, y=0.800, z=0.94, hip=49, yaw=-8, lean=8, side=2,
                Lx=-0.17, Lz=0.52, Ltoe=50, Llock=1,
                Rx=0.19, Rz=1.24, Rtoe=64, Rlock=1),
        "保持等待", "脚位不变；未触发不得主动挥拍。", "preparation-hold", "both-locked"),
]

# 08: overhead-area fast retreat with lateral trunk lean.
overhead_keys = [
    key(0, NEUTRAL, "中性准备", "头顶区域来球，快速后退并侧倾让位。", "ready", "both-locked"),
    key(120, P(PREP_EARLY, x=-0.03, y=0.825, z=0.06, hip=26, yaw=-4, lean=6, side=5,
               Lx=-0.34, Lz=0.03, Ltoe=10, Llock=1,
               Rx=0.34, Rz=-0.03, Rtoe=32, Rlock=0),
        "转髋让位", "左脚支撑，右脚解锁；躯干开始侧倾。", "turn", "left-locked"),
    key(250, P(PREP_HALF, x=-0.08, y=0.845, z=0.30, hip=46, yaw=-7, lean=0, side=10,
               Lx=-0.34, Lz=0.03, Ltoe=24, Llock=1,
               Rx=0.24, Ry=0.17, Rz=0.55, Rtoe=56, Rpitch=-14, Rlock=0),
        "右脚后撤", "右脚离地后撤，身体向非持拍侧让出头顶空间。", "retreat-step", "left-locked"),
    key(380, P(PREP_OVERHEAD, x=-0.11, y=0.835, z=0.52, hip=60, yaw=-9, lean=-4, side=13,
               Lx=-0.34, Lz=0.03, Ltoe=42, Llock=0,
               Rx=0.20, Rz=0.82, Rtoe=70, Rlock=1),
        "右脚落地", "右脚锁定，左脚原坐标解锁。", "land", "right-locked"),
    key(510, P(PREP_OVERHEAD, x=-0.14, y=0.860, z=0.72, hip=66, yaw=-10, lean=-7, side=15,
               Lx=-0.24, Ly=0.17, Lz=0.46, Ltoe=58, Lpitch=-14, Llock=0,
               Rx=0.20, Rz=0.82, Rtoe=74, Rlock=1),
        "左脚跟进", "左脚离地跟进，右脚支撑不变；拍头保持高位。", "crossover", "right-locked"),
    key(640, P(PREP_OVERHEAD, x=-0.15, y=0.845, z=0.88, hip=68, yaw=-10, lean=-8, side=16,
               Lx=-0.22, Lz=0.58, Ltoe=62, Llock=1,
               Rx=0.20, Rz=0.82, Rtoe=78, Rlock=0),
        "头顶架拍落地", "左脚锁定，右脚解锁准备补步。", "land", "left-locked"),
    key(760, P(PREP_OVERHEAD, x=-0.15, y=0.865, z=1.00, hip=70, yaw=-10, lean=-8, side=16,
               Lx=-0.22, Lz=0.58, Ltoe=64, Llock=1,
               Rx=0.12, Ry=0.16, Rz=1.28, Rtoe=80, Rpitch=-13, Rlock=0),
        "右脚补步", "右脚离地补到后方，侧倾保持。", "adjust", "left-locked"),
    key(890, P(PREP_OVERHEAD, x=-0.15, y=0.850, z=1.04, hip=70, yaw=-10, lean=-8, side=16,
               Lx=-0.22, Lz=0.58, Ltoe=64, Llock=1,
               Rx=0.12, Rz=1.34, Rtoe=80, Rlock=1),
        "头顶架拍保持", "准备完成，可保持；允许接入头顶挥拍。", "preparation-hold", "both-locked"),
    key(1160, P(PREP_OVERHEAD, x=-0.15, y=0.843, z=1.04, hip=69, yaw=-10, lean=-7, side=15,
                Lx=-0.22, Lz=0.58, Ltoe=64, Llock=1,
                Rx=0.12, Rz=1.34, Rtoe=80, Rlock=1),
        "保持等待", "脚位不变；未触发不得主动挥拍。", "preparation-hold", "both-locked"),
]

# 09: sustained preparation while retreating in smaller steps.
sustained_keys = [
    key(0, P(PREP_HALF, y=0.825, z=0.10, hip=38, yaw=-6, lean=7,
             Lx=-0.28, Lz=-0.10, Ltoe=30, Llock=1,
             Rx=0.28, Rz=0.34, Rtoe=48, Rlock=1),
        "持续架拍起点", "已经半侧身架拍，后退中不放下拍头。", "preparation-hold", "both-locked"),
    key(90, P(PREP_HALF, y=0.828, z=0.16, hip=42, yaw=-7, lean=7,
              Lx=-0.28, Lz=-0.10, Ltoe=34, Llock=1,
              Rx=0.28, Rz=0.34, Rtoe=52, Rlock=0),
        "右脚解锁", "右脚在原坐标解锁，左脚支撑锁定。", "unlock", "left-locked"),
    key(180, P(PREP_HALF, y=0.835, z=0.28, hip=46, yaw=-7, lean=6,
               Lx=-0.28, Lz=-0.10, Ltoe=38, Llock=1,
               Rx=0.25, Ry=0.16, Rz=0.62, Rtoe=58, Rpitch=-13, Rlock=0),
        "右脚后撤", "左脚支撑锁定，右脚离地后撤；架拍保持。", "retreat-step", "left-locked"),
    key(360, P(PREP_HALF, y=0.820, z=0.46, hip=54, yaw=-8, lean=5,
               Lx=-0.28, Lz=-0.10, Ltoe=48, Llock=0,
               Rx=0.24, Rz=0.80, Rtoe=64, Rlock=1),
        "右脚落地", "右脚锁定，左脚原坐标解锁。", "land", "right-locked"),
    key(540, P(PREP_FULL, y=0.840, z=0.66, hip=64, yaw=-10, lean=3,
               Lx=-0.18, Ly=0.16, Lz=0.34, Ltoe=60, Lpitch=-13, Llock=0,
               Rx=0.24, Rz=0.80, Rtoe=70, Rlock=1),
        "左脚跟进", "左脚离地跟进，右脚支撑不变；架拍升级为充分准备。", "crossover", "right-locked"),
    key(720, P(PREP_FULL, y=0.830, z=0.84, hip=72, yaw=-11, lean=2, side=3,
               Lx=-0.16, Lz=0.52, Ltoe=66, Llock=1,
               Rx=0.24, Rz=0.80, Rtoe=76, Rlock=0),
        "左脚落地", "左脚锁定，右脚原坐标解锁。", "land", "left-locked"),
    key(900, P(PREP_FULL, y=0.850, z=1.04, hip=78, yaw=-12, lean=1, side=4,
               Lx=-0.16, Lz=0.52, Ltoe=70, Llock=1,
               Rx=0.17, Ry=0.16, Rz=1.30, Rtoe=82, Rpitch=-13, Rlock=0),
        "右脚再后撤", "右脚离地扩大空间，拍头持续保持。", "retreat-step", "left-locked"),
    key(1080, P(PREP_FULL, y=0.838, z=1.20, hip=82, yaw=-12, lean=1, side=4,
                Lx=-0.16, Lz=0.52, Ltoe=72, Llock=0,
                Rx=0.16, Rz=1.46, Rtoe=84, Rlock=1),
        "右脚落地", "右脚锁定，左脚原坐标解锁收步。", "land", "right-locked"),
    key(1240, P(PREP_FULL, y=0.850, z=1.30, hip=84, yaw=-12, lean=1, side=4,
                Lx=-0.15, Ly=0.15, Lz=0.84, Ltoe=72, Lpitch=-12, Llock=0,
                Rx=0.16, Rz=1.46, Rtoe=84, Rlock=1),
        "左脚收步", "左脚离地收步，右脚支撑不变。", "adjust", "right-locked"),
    key(1400, P(PREP_FULL, y=0.840, z=1.34, hip=84, yaw=-12, lean=1, side=4,
                Lx=-0.15, Lz=0.92, Ltoe=72, Llock=1,
                Rx=0.16, Rz=1.46, Rtoe=84, Rlock=1),
        "持续架拍完成", "后退全程保持架拍；准备可独立保持。", "preparation-hold", "both-locked"),
    key(1720, P(PREP_FULL, y=0.833, z=1.34, hip=83, yaw=-12, lean=2, side=4,
                Lx=-0.15, Lz=0.92, Ltoe=72, Llock=1,
                Rx=0.16, Rz=1.46, Rtoe=84, Rlock=1),
        "保持等待", "脚位不变；此段允许接入挥拍，未触发不挥。", "preparation-hold", "both-locked"),
]

COMPONENTS = [
    ("06-full-side-on-retreat.motion.json", motion(
        "Muse04 · 充分侧身后退架拍", 1560, full_keys, "full-side-on-retreat",
        "有较充足时间判断为后场高球，需要充分侧身和提前架拍时进入。",
        "准备保持段由玩家/AI触发挥拍，或放弃后回位。",
        "髋部先转，交替支撑后退；不含主动挥拍，不读取最终出球方向。",
        stage=2, extra=extra([1260, 1560], [1260, 1560], "locked foot world coordinates are exact"))),
    ("07-half-side-on-retreat.motion.json", motion(
        "Muse04 · 平高半侧身后退", 1040, half_keys, "half-side-on-retreat",
        "平高球压缩后退时间，只能半侧身和不完整架拍时进入。",
        "半侧身保持段触发挥拍，或被动过渡后回位。",
        "时间不足时缩短侧身与准备；不含主动挥拍。",
        stage=2, extra=extra([820, 1040], [820, 1040], "locked foot world coordinates are exact"))),
    ("08-overhead-retreat.motion.json", motion(
        "Muse04 · 头顶快速后退侧倾", 1160, overhead_keys, "overhead-retreat",
        "来球压向头顶区域，需要快速后退并侧倾让位时进入。",
        "头顶架拍保持段触发挥拍，或放弃后回位。",
        "躯干侧倾为头顶击球让空间；不含主动挥拍。",
        stage=2, extra=extra([890, 1160], [890, 1160], "locked foot world coordinates are exact"))),
    ("09-sustained-prep-retreat.motion.json", motion(
        "Muse04 · 持续架拍后退步伐", 1720, sustained_keys, "sustained-prep-retreat",
        "已经架拍但仍需连续后退扩大移动空间时进入。",
        "持续架拍完成段触发挥拍，或放弃后回位。",
        "后退全程保持架拍，支撑脚交替锁定；不含主动挥拍。",
        stage=2, extra=extra([0, 1720], [1400, 1720], "locked foot world coordinates are exact"))),
]

def main():
    MOTIONS.mkdir(parents=True, exist_ok=True)
    for filename, obj in COMPONENTS:
        (MOTIONS / filename).write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")
        warnings = [w for lm in obj["landmarks"] for w in lm["warnings"]]
        print(filename, obj["motion"]["name"], len(obj["motion"]["keys"]), warnings)

if __name__ == "__main__":
    main()
