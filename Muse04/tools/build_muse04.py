#!/usr/bin/env python3
"""Build Muse-04 stage-1 StarMotion/0.5 stance components.

The solver below is a small Python port of the pose maths visible in
MotionStudio 0.5.6 (base pose, bounds, hips/spine, two-bone limbs and
racket direction). It is used only to emit landmarks and previews; the
authoritative check remains opening each file in Motion Studio.
"""
import json, math, zipfile
from copy import deepcopy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MOTIONS = ROOT / "motions"
PREVIEWS = ROOT / "previews"
RAD = math.pi / 180
LEG = 0.448
ARM = 0.334
SHAFT = 0.594

BASE = {
    "shoulderTilt":0,"hipTilt":0,"Lroll":0,"grip":-78,"thumb":18,"spread":24,
    "shorten":0,"gaze":1,"Rflex":0,"Lflex":0,"Rdev":0,"Ldev":0,"Rbank":0,"Lbank":0,
    "x":0,"y":0.89,"z":0,"hip":0,"yaw":0,"lean":9,"side":0,"nod":0,"look":0,
    "Lx":-0.31,"Ly":0.085,"Lz":0.05,"Lpitch":0,"Rpitch":0,"Ltoe":-14,"Lk":0,"Llock":1,
    "Rx":0.31,"Ry":0.085,"Rz":-0.06,"Rtoe":12,"Rk":0,"Rlock":1,
    "Lhx":-0.27,"Lhy":-0.18,"Lhz":0.32,"Le":0,
    "Rhx":0.135,"Rhy":-0.18,"Rhz":0.43,"Re":0,
    "az":-13,"el":57,"roll":0,"face":6,"bx":0.31,"by":2.53,"bz":-0.56,
}

# ---------- small vector / quaternion helpers ----------
def vadd(a,b): return [a[i]+b[i] for i in range(3)]
def vsub(a,b): return [a[i]-b[i] for i in range(3)]
def vmul(a,s): return [x*s for x in a]
def vdot(a,b): return sum(a[i]*b[i] for i in range(3))
def vcross(a,b): return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
def vlen(a): return math.sqrt(vdot(a,a))
def vnorm(a):
    n=vlen(a)
    return [x/n for x in a] if n>1e-12 else [0.0,0.0,0.0]
def clamp(x,a,b): return max(a,min(b,x))

def q_axis(axis,deg):
    a=vnorm(axis); h=deg*RAD/2; s=math.sin(h)
    return [a[0]*s,a[1]*s,a[2]*s,math.cos(h)]  # x,y,z,w
def q_mul(a,b):
    ax,ay,az,aw=a; bx,by,bz,bw=b
    return [aw*bx+ax*bw+ay*bz-az*by,
            aw*by-ax*bz+ay*bw+az*bx,
            aw*bz+ax*by-ay*bx+az*bw,
            aw*bw-ax*bx-ay*by-az*bz]
def q_inv(q): return [-q[0],-q[1],-q[2],q[3]]
def q_rot(q,v):
    # v' = q * v * q^-1, expanded
    u=q[:3]; w=q[3]
    return vadd(vadd(vmul(u,2*vdot(u,v)), vmul(v,w*w-vdot(u,u))), vmul(vcross(u,v),2*w))
def q_from_to(a,b):
    a=vnorm(a); b=vnorm(b); d=clamp(vdot(a,b),-1,1)
    if d>0.999999: return [0,0,0,1]
    if d<-0.999999:
        axis=vcross([1,0,0],a)
        if vlen(axis)<1e-6: axis=vcross([0,1,0],a)
        return q_axis(axis,180)
    axis=vcross(a,b); s=math.sqrt((1+d)*2); inv=1/s
    return [axis[0]*inv,axis[1]*inv,axis[2]*inv,s/2]

def bend(a,b,normal,twist,length):
    direction=vnorm(vsub(b,a))
    pole=vsub(normal,vmul(direction,vdot(normal,direction)))
    if vlen(pole)**2<1e-7:
        pole=vsub([0,0,1],vmul(direction,direction[2]))
    pole=q_rot(q_axis(direction,twist),vnorm(pole))
    mid=[(a[i]+b[i])/2 for i in range(3)]
    h=math.sqrt(max(0.0,length*length-vlen(vsub(a,b))**2/4))
    return vadd(mid,vmul(pole,h))

def bounds(p):
    p=deepcopy(p)
    def cap(k,a,b): p[k]=clamp(p[k],a,b)
    cap('hipTilt',-18,18); cap('shoulderTilt',-24,24); cap('yaw',-72,72)
    cap('lean',-42,93); cap('side',-58,58); cap('roll',-85,85); cap('Lroll',-85,85)
    cap('shorten',-0.015,0.04)
    for s in ('L','R'):
        cap(s+'flex',-65,70); cap(s+'dev',-30,20); cap(s+'k',-42,42)
        side_limit=(20 if p[s+'dev']>0 else 30)*math.sqrt(max(.09,1-.91*(p[s+'flex']/70)**2))
        cap(s+'dev',-side_limit,side_limit)
        cap(s+'pitch',-45,22); cap(s+'bank',-15 if s=='R' else -25,25 if s=='R' else 15)
        rel=((p[s+'toe']-p['hip']+540)%360)-180
        p[s+'toe']=((p['hip']+clamp(rel,-70 if s=='L' else -35,70 if s=='R' else 35)+540)%360)-180
        v=[p[s+'hx'],p[s+'hy'],-p[s+'hz']]
        if v[2]>0.05 and v[1]<0.12:
            v[2]=min(v[2],0.32)
            if v[0]*(1 if s=='R' else -1)<0: v[2]=0.035
        if 0.07>v[1]>-0.54 and v[0]*(1 if s=='R' else -1)<-0.09:
            v[2]=min(v[2],-0.145)
        if vlen(v)**2<1e-8: v[1]=-0.2
        n=vlen(v); target=clamp(n,0.168,0.666); v=vmul(v,target/n)
        p[s+'hx'],p[s+'hy'],p[s+'hz']=v[0],v[1],-v[2]
        p[s+'y']=max(0.085,p[s+'y'])
    return p

def hips(p):
    root=[p['x'],p['y'],p['z']]
    q=q_mul(q_axis([0,1,0],-p['hip']),q_axis([0,0,1],p['hipTilt']))
    return root,q,lambda s:vadd(root,q_rot(q,[-0.102 if s=='L' else 0.102,0,0]))

def constrain(p):
    p=bounds(p)
    for _ in range(12):
        fine=True
        for s in ('L','R'):
            ankle=[p[s+'x'],p[s+'y'],p[s+'z']]
            hip=hips(p)[2](s); d=vlen(vsub(hip,ankle))
            if d>LEG*2-0.002:
                move=vmul(vnorm(vsub(hip,ankle)),d-LEG*2+0.002)
                p['x']-=move[0]; p['y']-=move[1]; p['z']-=move[2]; fine=False
        if fine: break
    return p

def knee_pole(p,s):
    rest=p['hip']+(8 if s=='R' else -8)
    turn=((p[s+'toe']-rest+540)%360)-180
    heading=rest+math.copysign(max(0,abs(turn)-12)*0.85,turn)
    return q_rot(q_axis([0,1,0],-heading),[0,0,-1])

def solve(raw):
    p=constrain(raw)
    root,q,hip_fn=hips(p)
    # THREE Euler YXZ: qY * qX * qZ
    spine=q_mul(q_axis([0,1,0],-(p['hip']+p['yaw'])),
          q_mul(q_axis([1,0,0],-p['lean']),q_axis([0,0,1],-p['side'])))
    chest=vadd(root,q_rot(spine,[0,0.5,0]))
    head=vadd(chest,q_rot(spine,[0,0.207,-0.035]))
    shoulders=q_mul(spine,q_axis([0,0,1],p['shoulderTilt']))
    joints={'root':root,'chest':chest,'head':head,'ball':[p['bx'],p['by'],p['bz']]}
    warnings=[]
    for s in ('L','R'):
        sign=-1 if s=='L' else 1
        ankle=[p[s+'x'],p[s+'y'],p[s+'z']]
        pitch=p[s+'pitch']*RAD
        ankle[1]=max(ankle[1],0.085+0.055*abs(math.sin(p[s+'bank']*RAD))+
                     max(0.085*math.sin(pitch),-0.19*math.sin(pitch)))
        hip=hip_fn(s)
        if vlen(vsub(hip,ankle))>2*LEG+0.0001 or hip[1]<ankle[1]-0.01 or root[1]<0.15:
            warnings.append('腿部超出可达范围，请收近脚掌')
        knee=bend(hip,ankle,knee_pole(p,s),p[s+'k'],LEG)
        shoulder=vadd(chest,q_rot(shoulders,[0.19*sign,0,0]))
        reach=[p[s+'hx'],p[s+'hy'],-p[s+'hz']]
        if vlen(reach)>ARM*2+0.001: warnings.append('手臂已伸至极限')
        if vlen(reach)<0.001: reach=[0,-0.15,0]
        reach=vmul(reach,clamp(vlen(reach),0.14,ARM*2-0.002)/vlen(reach))
        hand=vadd(shoulder,q_rot(spine,reach))
        elbow=bend(shoulder,hand,q_rot(spine,[0.72*sign,-1,0.84]),p[s+'e'],ARM)
        joints.update({s+'hip':hip,s+'knee':knee,s+'foot':ankle,
                       s+'shoulder':shoulder,s+'elbow':elbow,s+'hand':hand})
    palms={}
    for s in ('L','R'):
        fore=vnorm(vsub(joints[s+'hand'],joints[s+'elbow']))
        rest=q_rot(spine,[0,0,-1])
        thumb=q_rot(spine,[-1 if s=='R' else 1,0,0])
        thumb=q_rot(q_from_to(rest,fore),thumb)
        thumb=q_rot(q_axis(fore,p['roll'] if s=='R' else -p['Lroll']),thumb)
        flex_axis=vmul(thumb,1 if s=='R' else -1)
        dev_axis=vnorm(vcross(fore,thumb))
        rot=q_mul(q_axis(dev_axis,p[s+'dev']),q_axis(flex_axis,p[s+'flex']))
        direction=q_rot(rot,fore)
        palms[s]={'dir':direction,'rot':rot,'thumb':q_rot(rot,thumb),
                  'center':vadd(joints[s+'hand'],vmul(direction,0.061))}
    fore=vnorm(vsub(joints['Rhand'],joints['Relbow']))
    pr=q_mul(palms['R']['rot'],q_axis(fore,p['roll']))
    local=[0,math.sin(p['el']*RAD),-math.cos(p['el']*RAD)]
    direction=q_rot(pr,q_rot(spine,q_rot(q_axis([0,1,0],-p['az']),local)))
    lateral=q_rot(q_axis([0,1,0],-p['az']),[1,0,0])
    lateral=q_rot(pr,q_rot(spine,lateral))
    lateral=q_rot(q_axis(direction,p['face']+p['grip']),lateral)
    normal=vnorm(vcross(lateral,direction))
    racket=vadd(palms['R']['center'],vmul(direction,SHAFT-p['shorten']))
    joints['racket']=racket
    if racket[1]<0.135 or min(joints['Rhand'][1],joints['Lhand'][1])<0.05:
        warnings.append('手或球拍可能触地')
    if vdot(direction,fore)<-0.1:
        warnings.append('手腕折角偏大，请检查握拍')
    return p,joints,normal,sorted(set(warnings))

# ---------- pose design ----------
def pose(**kw):
    p=deepcopy(BASE); p.update(kw); return constrain(p)

NEUTRAL = pose(
    y=0.855, hip=-3, yaw=2, lean=13, side=0, nod=-4,
    Lx=-0.34,Lz=0.03,Ltoe=-16, Rx=0.34,Rz=-0.03,Rtoe=14,
    Lhx=-0.23,Lhy=-0.24,Lhz=0.28,Le=-6,
    Rhx=0.10,Rhy=-0.24,Rhz=0.36,Re=-4,
    az=22,el=76,face=4,bx=0.18,by=1.72,bz=-1.55)
NEUTRAL_BREATH = pose(
    y=0.845, hip=-2, yaw=1, lean=14, nod=-4,
    Lx=-0.34,Lz=0.03,Ltoe=-16, Rx=0.34,Rz=-0.03,Rtoe=14,
    Lhx=-0.23,Lhy=-0.25,Lhz=0.28,Le=-6,
    Rhx=0.10,Rhy=-0.25,Rhz=0.36,Re=-4,
    az=22,el=74,face=4,bx=0.18,by=1.72,bz=-1.55)

DEFENSE = pose(
    y=0.755, hip=0, yaw=0, lean=18, side=0, nod=-2,
    Lx=-0.44,Lz=0.02,Ltoe=-20,Lbank=-4, Rx=0.44,Rz=0.02,Rtoe=20,Rbank=4,
    Lhx=-0.27,Lhy=-0.26,Lhz=0.30,Le=-10,
    Rhx=0.02,Rhy=-0.26,Rhz=0.36,Re=-8,Rflex=-6,
    az=10,el=58,face=2,bx=0.10,by=1.58,bz=-1.70)
DEFENSE_LOAD = pose(
    y=0.735, hip=0, yaw=0, lean=20, nod=-2,
    Lx=-0.44,Lz=0.02,Ltoe=-21,Lbank=-5, Rx=0.44,Rz=0.02,Rtoe=21,Rbank=5,
    Lhx=-0.28,Lhy=-0.27,Lhz=0.30,Le=-10,
    Rhx=0.01,Rhy=-0.27,Rhz=0.36,Re=-8,Rflex=-7,
    az=10,el=56,face=2,bx=0.10,by=1.58,bz=-1.70)

ATTACK = pose(
    y=0.895, hip=10, yaw=7, lean=9, side=-2, nod=-8,
    Lx=-0.30,Lz=-0.10,Ltoe=-12, Rx=0.34,Rz=0.17,Rtoe=24,
    Lhx=-0.22,Lhy=-0.18,Lhz=0.32,Le=-8,
    Rhx=0.16,Rhy=-0.10,Rhz=0.42,Re=-6,
    az=-12,el=80,face=6,bx=0.22,by=1.95,bz=-1.45)
ATTACK_READY = pose(
    y=0.885, hip=11, yaw=8, lean=10, side=-2, nod=-8,
    Lx=-0.30,Lz=-0.10,Ltoe=-12, Rx=0.34,Rz=0.17,Rtoe=24,
    Lhx=-0.22,Lhy=-0.19,Lhz=0.32,Le=-8,
    Rhx=0.16,Rhy=-0.11,Rhz=0.42,Re=-6,
    az=-12,el=78,face=6,bx=0.22,by=1.95,bz=-1.45)

# Split-step: opponent contact is the timing anchor at landing (320 ms).
SPLIT_PRELOAD = pose(
    y=0.815, hip=-2, yaw=1, lean=16, nod=-4,
    Lx=-0.34,Lz=0.03,Ltoe=-16, Rx=0.34,Rz=-0.03,Rtoe=14,
    Lhx=-0.23,Lhy=-0.25,Lhz=0.28,Le=-6,
    Rhx=0.09,Rhy=-0.25,Rhz=0.36,Re=-4,
    az=22,el=72,face=4,bx=0.18,by=1.72,bz=-1.55)
SPLIT_AIR = pose(
    y=0.895, hip=-2, yaw=1, lean=12, nod=-5,
    Lx=-0.37,Ly=0.140,Lz=0.04,Ltoe=-17,Lpitch=-13,Llock=0,
    Rx=0.37,Ry=0.136,Rz=-0.01,Rtoe=15,Rpitch=-12,Rlock=0,
    Lhx=-0.24,Lhy=-0.20,Lhz=0.29,Le=-6,
    Rhx=0.11,Rhy=-0.20,Rhz=0.37,Re=-4,
    az=22,el=70,face=4,bx=0.18,by=1.72,bz=-1.55)
SPLIT_LAND = pose(
    y=0.790, hip=-1, yaw=0, lean=18, nod=-3,
    Lx=-0.42,Lz=0.02,Ltoe=-19,Lbank=-4, Rx=0.42,Rz=0.02,Rtoe=19,Rbank=4,
    Lhx=-0.26,Lhy=-0.26,Lhz=0.30,Le=-8,
    Rhx=0.04,Rhy=-0.22,Rhz=0.37,Re=-6,
    az=16,el=68,face=3,bx=0.14,by=1.66,bz=-1.62)
SPLIT_PUSH_READY = pose(
    y=0.800, hip=0, yaw=0, lean=17, nod=-3,
    Lx=-0.42,Lz=0.02,Ltoe=-20,Lbank=-5, Rx=0.42,Rz=0.02,Rtoe=20,Rbank=5,
    Lhx=-0.27,Lhy=-0.26,Lhz=0.30,Le=-9,
    Rhx=0.03,Rhy=-0.22,Rhz=0.37,Re=-7,
    az=16,el=66,face=3,bx=0.12,by=1.64,bz=-1.66)

SPLIT_UNLOCK = pose(
    y=0.805, hip=0, yaw=0, lean=17, nod=-3,
    Lx=-0.42,Lz=0.02,Ltoe=-20,Lbank=-5,Llock=0,
    Rx=0.42,Rz=0.02,Rtoe=20,Rbank=5,Rlock=0,
    Lhx=-0.27,Lhy=-0.26,Lhz=0.30,Le=-9,
    Rhx=0.03,Rhy=-0.22,Rhz=0.37,Re=-7,
    az=16,el=66,face=3,bx=0.12,by=1.64,bz=-1.66)
SPLIT_RECOVER_AIR = pose(
    y=0.875, hip=-2, yaw=1, lean=13, nod=-4,
    Lx=-0.36,Ly=0.145,Lz=0.025,Ltoe=-17,Lpitch=-11,Llock=0,
    Rx=0.36,Ry=0.140,Rz=-0.015,Rtoe=15,Rpitch=-10,Rlock=0,
    Lhx=-0.24,Lhy=-0.21,Lhz=0.29,Le=-7,
    Rhx=0.07,Rhy=-0.21,Rhz=0.37,Re=-5,
    az=20,el=70,face=4,bx=0.16,by=1.70,bz=-1.58)
TRANSITION_STEP = pose(
    y=0.875, hip=-1, yaw=1, lean=13, nod=-4,
    Lx=-0.36,Ly=0.145,Lz=0.01,Ltoe=-17,Lpitch=-11,Llock=0,
    Rx=0.36,Ry=0.140,Rz=0.01,Rtoe=17,Rpitch=-10,Rlock=0,
    Lhx=-0.24,Lhy=-0.21,Lhz=0.29,Le=-7,
    Rhx=0.07,Rhy=-0.22,Rhz=0.38,Re=-5,
    az=16,el=68,face=4,bx=0.16,by=1.76,bz=-1.52)

def variant(p,**kw):
    q=deepcopy(p); q.update(kw); return constrain(q)
# Explicit unlock/land poses: foot coordinates do not move while lock state changes.
NEUTRAL_UNLOCK=variant(NEUTRAL,Llock=0,Rlock=0)
DEFENSE_UNLOCK=variant(DEFENSE,Llock=0,Rlock=0)
ATTACK_UNLOCK=variant(ATTACK,Llock=0,Rlock=0)

def key(t,p,tag,note="",phase="",support=""):
    out={"t":t,"p":deepcopy(p),"tag":tag,"hit":False,"note":note}
    if phase: out["phase"]=phase
    if support: out["support"]=support
    return out

def motion(name,duration,keys,component,enter,exit_,notes,stage=1,extra=None):
    landmarks=[]
    for k in keys:
        p,joints,normal,warnings=solve(k["p"])
        k["p"]=p
        landmarks.append({
            "t":k["t"],
            "joints":{name:[round(x,5) for x in pos] for name,pos in joints.items()},
            "faceNormal":[round(x,5) for x in normal],
            "sweetSpotGap":round(vlen(vsub(joints['racket'],joints['ball'])),5),
            "warnings":warnings,
        })
    return {
        "format":"StarMotion/0.5",
        "units":"meter, ms, degrees; Y up, -Z forward; control pose right-handed before mirror",
        "hand":"right",
        "motion":{
            "name":name,"duration":duration,"keys":keys,"fps":100,
            "mirror":False,"whip":0,"procedural":True,"smooth05":True,
            "resume05":0,"muse04":{
                "stage":stage,"component":component,"activeSwing":False,
                "enter":enter,"exit":exit_,"notes":notes,**(extra or {}),
            },
        },
        "landmarks":landmarks,
    }

COMPONENTS=[
 ("01-neutral-ready.motion.json", motion(
    "Muse04 · 中性接球准备",1200,
    [key(0,NEUTRAL,"中性准备","双脚自然分开，持拍侧脚略靠前；拍头在身体前方。"),
     key(450,NEUTRAL_BREATH,"重心微沉","只做呼吸式微沉，不改变脚位。"),
     key(900,NEUTRAL,"回到中性","保持可向四角启动。"),
     key(1200,NEUTRAL_BREATH,"保持","循环保持段。")],
    "neutral-ready",
    "回位完成、对手尚未形成明确高点进攻或低手位被动时进入。",
    "对手后场高点形成进攻威胁时转防守；对手低手位被动时转进攻；对方触球窗口进入启动步。",
    "静态保持组件；脚锁全程开启；不包含主动挥拍。")),
 ("02-defensive-ready.motion.json", motion(
    "Muse04 · 低重心防守准备",1200,
    [key(0,DEFENSE,"防守准备","宽站距、低重心、短架拍。"),
     key(420,DEFENSE_LOAD,"预压","重心再沉，准备左右跨步。"),
     key(850,DEFENSE,"保持防守","拍头保持身体前方偏低。"),
     key(1200,DEFENSE_LOAD,"保持","循环保持段。")],
    "defensive-ready",
    "对手在后场高点击球、存在杀球或劈吊威胁时进入。",
    "来球方向明确后由步伐系统接管跨步/鱼跃；威胁解除后回中性。",
    "不预判左右方向；不包含接杀挥拍。")),
 ("03-attacking-ready.motion.json", motion(
    "Muse04 · 进攻准备",1200,
    [key(0,ATTACK,"进攻准备","重心较高，前后错位，拍头提前抬高。"),
     key(420,ATTACK_READY,"蓄势","保留向前扑和向后蹬转空间。"),
     key(850,ATTACK,"保持进攻","不提前释放挥拍。"),
     key(1200,ATTACK_READY,"保持","循环保持段。")],
    "attacking-ready",
    "对手低手位被动、网前受压或明显失去平衡时进入。",
    "对手重新获得高点时回中性/防守；来球明确后由步伐与准备系统接管。",
    "只抬高拍头和调整站位，不包含突击挥拍。")),
 ("04-split-step.motion.json", motion(
    "Muse04 · 启动步",620,
    [key(0,NEUTRAL,"观察准备","观察对方准备动作，不读取最终出球方向。","observe","both-locked"),
     key(120,SPLIT_PRELOAD,"预压","对方挥拍阶段下沉重心；双脚坐标不变。","preload","both-locked"),
     key(170,variant(SPLIT_PRELOAD,Llock=0,Rlock=0),"解锁起跳","先明确解锁，双脚仍在原坐标。","unlock","both-unlocked"),
     key(220,SPLIT_AIR,"小跳腾空","双脚离地，方向保持中立。","airborne","none"),
     key(320,SPLIT_LAND,"分腿落地","以对方触球时刻为锚点附近落地缓冲并锁定。","land","both-locked"),
     key(450,SPLIT_PUSH_READY,"蹬出准备","双脚承重且坐标不变，可向任意方向蹬出；本组件不选方向。","push-ready","both-locked"),
     key(500,SPLIT_UNLOCK,"解锁收腿","未启动时先解锁，双脚仍在原坐标。","unlock-recover","both-unlocked"),
     key(560,SPLIT_RECOVER_AIR,"收腿腾空","双脚离地收回中性站距。","recover-airborne","none"),
     key(620,NEUTRAL,"回稳","落地锁定，回到中性准备。","recover","both-locked")],
    "split-step",
    "对方进入挥拍准备、预计触球窗口临近时进入。",
    "落地后根据已飞出的球由步伐系统选择方向；无来球威胁则回中性。",
    "方向中立；不提前读取对方出球方向；不包含主动挥拍。")),
 ("05-stance-transitions.motion.json", motion(
    "Muse04 · 准备姿态过渡",2600,
    [key(0,NEUTRAL,"中性","过渡起点。","hold","both-locked"),
     key(140,NEUTRAL_UNLOCK,"解锁","原坐标解锁。","unlock","both-unlocked"),
     key(250,TRANSITION_STEP,"小步调整","双脚离地重排。","airborne","none"),
     key(390,DEFENSE_UNLOCK,"落地待锁","新脚位落地，尚未锁定。","land","both-unlocked"),
     key(500,DEFENSE,"转防守","锁定后降低重心、缩短架拍。","hold","both-locked"),
     key(900,DEFENSE_LOAD,"防守保持","脚位不变。","hold","both-locked"),
     key(1010,DEFENSE_UNLOCK,"解锁","原坐标解锁。","unlock","both-unlocked"),
     key(1125,TRANSITION_STEP,"小步调整","双脚离地重排。","airborne","none"),
     key(1240,NEUTRAL_UNLOCK,"落地待锁","新脚位落地，尚未锁定。","land","both-unlocked"),
     key(1350,NEUTRAL,"回中性","锁定后恢复自然站距和拍高。","hold","both-locked"),
     key(1460,NEUTRAL_UNLOCK,"解锁","原坐标解锁。","unlock","both-unlocked"),
     key(1575,TRANSITION_STEP,"小步调整","双脚离地重排，形成前后错位。","airborne","none"),
     key(1690,ATTACK_UNLOCK,"落地待锁","新脚位落地，尚未锁定。","land","both-unlocked"),
     key(1800,ATTACK,"转进攻","锁定后提高重心、抬高拍头。","hold","both-locked"),
     key(2200,ATTACK_READY,"进攻保持","脚位不变。","hold","both-locked"),
     key(2290,ATTACK_UNLOCK,"解锁","原坐标解锁。","unlock","both-unlocked"),
     key(2400,TRANSITION_STEP,"小步调整","双脚离地重排。","airborne","none"),
     key(2500,NEUTRAL_UNLOCK,"落地待锁","新脚位落地，尚未锁定。","land","both-unlocked"),
     key(2600,NEUTRAL,"回中性","锁定，过渡闭环。","hold","both-locked")],
    "stance-transitions",
    "局势威胁等级变化时由姿态参数连续过渡；本文件用于验收过渡幅度与节奏。",
    "进入目标姿态的保持段，或被启动步/步伐系统打断。",
    "这是过渡验收组件，不建议在正式比赛中整段固定播放；正式接入应参数化混合。")),
]

def main():
    MOTIONS.mkdir(parents=True,exist_ok=True)
    PREVIEWS.mkdir(parents=True,exist_ok=True)
    summary=[]
    for filename,obj in COMPONENTS:
        path=MOTIONS/filename
        path.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding='utf-8')
        warnings=[w for lm in obj['landmarks'] for w in lm['warnings']]
        summary.append((filename,obj['motion']['name'],len(obj['motion']['keys']),warnings))
    for row in summary:
        print(row)

if __name__=='__main__':
    main()
