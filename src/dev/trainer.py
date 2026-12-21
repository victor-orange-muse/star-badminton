#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
星星羽毛球 AI 本地狂跑训练器（单文件，零依赖，Python 3.10+）

它做什么：
  用完整回合模拟器（站位/跑位/回位/对手回球/失误/优劣势转换）+ 多对手池
  （拉吊均衡/突击杀手/控网抢攻/防守反击/反手弱/退深等杀/贴网压迫/新手/高手/
  镜像自对弈）做 actor-critic 强化学习，训练游戏里 AI 的选球策略权重。
  不是只看一拍的局面打分：奖励来自整回合输赢，带 TD(lambda) 资格迹、
  对手自适应加权（输给谁多就多练谁）、镜像快照自对弈、基准评测留最佳
  checkpoint（训过头不会把权重训坏）、站位参数小步爬山。

流派（分别训练、分别导出，游戏里可切换）：
  rallyAttack 拉吊突击 / pureRally 纯拉吊 / netAttack 控网强攻 /
  counter 防守反击 / speedPress 速度压迫
强度（执行参数封顶人类反应，强弱主要靠选球/站位/预判 + 可选单独微调）：
  rookie 新手 / amateur 业余 / standard 标准 / expert 高手 / pro 职业

用法（Windows / macOS / Linux 通用）：
  python train_star_badminton_ai.py --minutes 30 --workers 8
  python train_star_badminton_ai.py --minutes 10 --styles netAttack,pureRally
  python train_star_badminton_ai.py --minutes 20 --styles all --strengths standard,expert
  python train_star_badminton_ai.py --resume            # 断点续训
  python train_star_badminton_ai.py --init ai_weights.json --minutes 30  # 在已有权重上继续训
  python train_star_badminton_ai.py --benchmark-only --init ai_weights.json

产物：
  ai_weights.json          权重包（导入游戏「AI 训练室」即可用）
  ai_train_checkpoint.json 断点（--resume 用，可删）
运行时游戏只做候选球种特征点积，微秒级，不影响帧率；权重可原样预制进正式版。
"""
import math, random, time, json, sys, os, argparse
from copy import deepcopy

def clamp(v,a,b): return a if v<a else b if v>b else v
def lerp(a,b,t): return a+(b-a)*t
def sstep(a,b,x):
    t=clamp((x-a)/((b-a) or 1),0,1); return t*t*(3-2*t)
def dist2(ax,ay,bx,by): return math.hypot(ax-bx,ay-by)
def travel(dist,speed,accel):
    if dist<=0.02: return 0.0
    ta=speed/accel; da=0.5*accel*ta*ta
    return math.sqrt(2*dist/accel) if dist<=da else ta+(dist-da)/speed
def sigmoid(x): return 1/(1+math.exp(-clamp(x,-30,30)))

KINDS_ORDER=["smash","flatClear","clear","dropFast","dropSlow","drive","net","pushDeep","pushFar","lift","netKill"]
KINDS={
 "smash":dict(type="smash",land=4.75,flight=0.34,base=3.40,risk=0.130,attack=1,ease=0.05,bias=0.04,recover=0.55),
 "flatClear":dict(type="flatClear",land=6.32,flight=0.95,base=3.40,risk=0.030,attack=1,ease=0.30,bias=-0.09,recover=0.38),
 "clear":dict(type="clear",land=6.38,flight=1.84,base=3.70,risk=0.020,attack=0,ease=0.55,bias=0.16,recover=0.34),
 "dropFast":dict(type="drop",variant="fast",land=3.60,flight=0.62,base=3.00,risk=0.040,attack=1,ease=0.25,bias=0.06,recover=0.34),
 "dropSlow":dict(type="drop",variant="slow",land=0.80,flight=1.00,base=2.60,risk=0.030,attack=0,ease=0.35,bias=0.09,recover=0.34),
 "drive":dict(type="drive",land=5.15,flight=0.88,base=3.55,risk=0.050,attack=0.5,ease=0.30,bias=-0.57,recover=0.40),
 "net":dict(type="net",land=0.50,flight=1.04,base=2.50,risk=0.040,attack=0.5,ease=0.30,bias=-0.16,recover=0.28),
 "pushDeep":dict(type="push",variant="deep",land=6.16,flight=1.24,base=3.55,risk=0.030,attack=0.5,ease=0.52,bias=-0.25,recover=0.36),
 "pushFar":dict(type="push",variant="far",land=2.60,flight=0.72,base=2.60,risk=0.035,attack=1,ease=0.25,bias=-0.01,recover=0.36),
 "lift":dict(type="lift",land=6.42,flight=2.32,base=3.70,risk=0.025,attack=0,ease=0.68,bias=0.18,recover=0.30),
 "netKill":dict(type="netKill",land=3.55,flight=0.31,base=2.90,risk=0.060,attack=1,ease=0.05,bias=0.08,recover=0.42),
}
FEATS=["bias","slackPress","dist","latOpen","depthOpen","mvAgainst","risk","recoverSlack","oppFit","intentFit","repeat","share","weakZone","contactDiff","nextOpp","replyWeak","followNet","setupChange","tempoChange","crossCost","scorePress","rallyFinish","edgePress","controlFit"]
W0=dict(bias=-0.21,slackPress=1.79,dist=1.03,latOpen=0.25,depthOpen=0.37,mvAgainst=0.09,risk=0.57,recoverSlack=1.01,oppFit=0.47,intentFit=0.23,repeat=0.36,share=0.06,weakZone=0.31,contactDiff=0.52,
 nextOpp=0.60,replyWeak=0.50,followNet=0.35,setupChange=0.25,tempoChange=0.10,crossCost=0.30,scorePress=0.20,rallyFinish=0.15,edgePress=0.30,controlFit=0.35)
# param vector: len(FEATS) weights + 11 kind biases ; station separate
def init_params():
    return [W0[f] for f in FEATS]+[KINDS[k]["bias"] for k in KINDS_ORDER]
NP=len(FEATS)+len(KINDS_ORDER)

def candidate_kinds(o):
    lst=[]; opp=o.get("opp",0.62)
    if o["ctx"]=="net":
        if o.get("canNetKill") or ((o.get("intercept") or o.get("incomingHigh")) and o["z"]>=1.72 and (opp>=0.42 or o.get("incomingHigh"))): lst.append("netKill")
        lst+=["net","pushDeep","pushFar","lift"]
    else:
        lowBack=o["z"]<1.30 or o["rel"]<-0.30
        if not lowBack and o["z"]>=1.82 and o["rel"]>=-0.12 and o.get("hand")!="back" and opp>=0.42: lst.append("smash")
        if o.get("canFlat"): lst.append("flatClear")
        lst.append("clear")
        if opp>=0.36 and not lowBack: lst.append("dropFast")
        if opp>=0.42 or o.get("playerY",3.55)>4.2 or lowBack: lst.append("dropSlow")
        if lowBack or o.get("incomingType")=="smash" or o.get("hand")=="back" or opp<0.45: lst.append("drive")
    return lst

def features(o,kind,lane,station):
    K=KINDS[kind]; typ=K["type"]
    px,py=o["playerX"],o["playerY"]; pvx,pvy=o.get("playerVx",0),o.get("playerVy",0)
    cpuX,cpuDepth=o["cpuX"],abs(o["cpuY"]); opp=o["opp"]; control=o.get("control",0.7); pressure=o.get("pressure",0.35)
    projX,projY=px+pvx*0.22,py+pvy*0.22
    press=clamp(sstep(0.42,0.92,opp)*0.85+0.14,0,1)
    sideProx=sstep(0.18,1.85,abs(cpuX))
    if lane!=0 and abs(cpuX)>0.18 and (lane>0)==(cpuX>0): press=clamp(press+sideProx*0.62,0,1)
    elif lane!=0 and abs(cpuX)>0.55: press=clamp(press-sideProx*0.14,0,1)
    laneMag=(lerp(0.95,1.85,press) if typ=="net" else lerp(1.62,2.34,press))
    landX=0.0 if lane==0 else lane*laneMag
    flight=K["flight"]*pow(max(0.4,cpuDepth+K["land"])/11.0,0.18)*(1+0.05*abs(landX-cpuX)/4.0)
    dist=dist2(projX,projY,landX,K["land"]+0.30)
    need=0.40+travel(max(0,dist-1.73*0.8),5.4,78)  # equal-footing locomotion, same as game (5.4, side-on ellipse reach avg ~1.73, accel 78 anti-sticky)
    slack=flight-need
    risk=K["risk"]+max(0,laneMag-2.05)*0.10+(1-opp)*0.07*K["attack"]+(0.05 if typ=="net" and control<0.45 else 0)+(o.get("netStreak",0)*0.008 if typ=="net" else 0)
    followDepth=K["base"]+(station[1] if K["land"]<2.4 else station[0])
    recNeed=K["recover"]+travel(dist2(cpuX,cpuDepth,clamp(landX*0.35,-1.15,1.15),followDepth),5.4,78)
    recSlack=clamp(flight+0.35-recNeed,-0.6,1.2)
    oppFit=K["attack"]*(opp-0.55)+(1-K["attack"])*(0.55-opp)*0.8
    intent=o.get("intent"); fit=0.0
    attackOpp=o.get("intercept") or o.get("incomingHigh") or (o["z"]>=2.05 and cpuDepth<=4.7 and o["rel"]>-0.05 and o.get("incomingDepth",9)<5.2)
    if intent in ("open","调动","拉开"):
        if typ in ("clear","drop"): fit+=0.55
        if typ=="smash" and not attackOpp: fit-=0.40
        if lane!=0 and (lane>0)!=(px>0 if px!=0 else lane>0): fit+=0.65
        if (py>4.4 and K["land"]<2.2) or (py<2.9 and K["land"]>5.0): fit+=0.80
    elif intent in ("attack","突击"):
        if typ in ("smash","flatClear"): fit+=0.85
        if typ in ("drop","push"): fit+=0.45
        if typ in ("clear","lift"): fit-=0.65
        if lane!=0 and (lane>0)!=(px>0 if px!=0 else lane>0): fit+=0.70
        if slack<0.30: fit+=0.50
    elif intent in ("forceLift","逼挑"):
        if typ in ("net","drop"): fit+=0.90
        if typ=="push": fit+=0.45
        if typ in ("smash","flatClear") and attackOpp: fit+=0.50
    elif intent in ("backhand","针对反手"):
        if landX<px-0.75: fit+=1.05
        if typ in ("drop","net"): fit+=0.30
    elif intent in ("punish","抓不到位"):
        if typ in ("smash","flatClear","push","netKill") and slack<0.30: fit+=0.85
        if lane!=0 and abs(landX-px)>1.6: fit+=0.45
    if o.get("incomingVariant")=="farBlock":
        if typ=="net": fit-=1.35
        elif kind=="pushDeep": fit+=0.45
        elif typ=="lift": fit+=0.55
    if o.get("incomingNetRoll"):
        if typ=="net": fit-=2.10
        elif typ=="lift": fit+=1.15
        elif kind=="pushDeep": fit+=0.40
    zone=(0 if K["land"]<2 else 1 if K["land"]<4.4 else 2)*3+(0 if landX<-0.85 else 2 if landX>0.85 else 1)
    weakRates=o.get("playerWeak") or [0.13]*9
    weakRate=weakRates[zone]
    backhand=clamp((-landX-0.8)/1.5,0,1)*(1 if K["land"]>3.5 else 0.4)
    contactDiff=clamp((1-K["ease"])*0.7+backhand*0.5,0,1)
    hist=o.get("history") or []; tc=o.get("typeCounts") or {}
    total=sum(tc.values())
    lastKind=hist[-1] if hist else None
    recent=sum(1 for h in hist[-3:] if h==kind or h==typ)
    share=(tc.get(kind,tc.get(typ,0))/total) if total>=4 else 0
    # predicted next-state value ingredients (closed form; simulator realizes noisy version)
    pWeak=clamp(0.55-0.85*slack-0.35*K["ease"]+0.25*contactDiff+weakRate*0.5,0.02,0.92)  # player reply weak prob
    idealFollow=2.45 if K["land"]<1.2 else 2.75 if K["land"]<3.2 else 3.55
    followAdv=clamp(1-abs(followDepth-idealFollow)/2.2,0,1)
    nextOppEst=clamp(0.42+0.38*pWeak+0.22*recSlack+0.18*(followAdv-0.5)-0.20*risk,0.03,0.97)
    prevLane=o.get("prevLane",0); prevLand=o.get("prevLand",3.55); prevFlight=o.get("prevFlight",1.0)
    if prevLane==0 or lane==0: laneChange=0.15
    elif lane!=prevLane: laneChange=1.0
    else: laneChange=-0.45
    setupChange=clamp(0.65*laneChange+0.55*min(abs(K["land"]-prevLand)/5.0,1)-0.18, -0.6,1.0)
    tempoChange=clamp(abs(flight-prevFlight)/1.1,0,1)*(0.4+0.6*opp)
    crossCost=-(abs(landX-cpuX)/5.0) if (lane!=0 and abs(cpuX)>0.5 and (lane>0)!=(cpuX>0)) else 0.0
    sd=clamp(o.get("scoreDiff",0),-6,6)/6.0
    scorePress=K["attack"]*(-sd)+(1-K["attack"])*sd*0.6
    rallyFinish=K["attack"]*clamp((o.get("rallyLen",0)-8)/14,0,1)-(1-K["attack"])*clamp((o.get("rallyLen",0)-14)/20,0,0.5)
    edgePress=press*(opp-0.5)*2 if lane!=0 else -0.2*(opp-0.5)
    if typ=="net": controlFit=(control-0.55)*1.6
    elif typ=="lift": controlFit=(0.55-control)*1.1
    elif kind=="dropSlow": controlFit=(control-0.5)*0.8
    else: controlFit=0.0
    f=[1.0,-clamp(slack,-0.45,0.80),min(dist,3.5)/3.5,abs(landX-px)/2.6,min(abs(K["land"]-py)/4.5,0.75),
       clamp(-(pvx*(landX-px)+pvy*(K["land"]-py)),0,4)/4,-risk*4,recSlack,oppFit,fit,
       -((1 if lastKind in (kind,typ) else 0)+0.35*recent),-max(0,share-0.30)*3,weakRate,contactDiff,
       nextOppEst-0.55,pWeak,followAdv-0.5,setupChange,tempoChange,crossCost,scorePress,rallyFinish,edgePress,controlFit]
    deep_share=((tc.get("clear",0)+tc.get("flatClear",0)+tc.get("lift",0)+tc.get("pushDeep",0))/total) if total>=4 else 0.25
    hard=(0.60 if lane==0 else 0)
    if lane!=0 and opp<0.45: hard-=(0.45-opp)*0.8
    if kind in ("clear","flatClear","lift","pushDeep") and deep_share<0.24: hard+=2.20*(0.24-deep_share)/0.24
    if kind=="smash" and share>0.20: hard-=(share-0.20)*8.0
    if kind=="netKill" and share>0.08: hard-=(share-0.08)*4.0-max(0,share-(0.18 if kind=="flatClear" else 0.32))*(3.5 if kind=="flatClear" else 2.2)
    if kind=="smash" and attackOpp: hard+=0.45
    elif kind=="smash" and opp>=0.60 and o["z"]>=2.20: hard+=0.30
    if kind=="netKill" and o.get("incomingHigh"): hard+=0.30
    if kind=="drive" and pressure>=0.62: hard+=0.25
    if kind=="pushFar" and py>4.6: hard-=0.55
    if kind=="pushDeep" and py>4.6: hard+=0.22
    if typ=="net" and py>4.6: hard+=0.18
    if kind=="dropSlow" and py<2.9: hard-=0.35
    meta=dict(landX=landX,land=K["land"],flight=flight,slack=slack,risk=risk,dist=dist,followDepth=followDepth,
              followX=clamp(landX*0.35+station[2]*o.get("playerLaneBias",0)*0.30,-1.15,1.15),pWeak=pWeak,press=press,zone=zone)
    return f,hard,meta

def score_action(params,o,kind,lane,station):
    f,hard,meta=features(o,kind,lane,station)
    s=hard+params[len(FEATS)+KINDS_ORDER.index(kind)]
    for i in range(len(FEATS)): s+=params[i]*f[i]
    return s,f,meta

def all_actions(o):
    return [(k,lane) for k in candidate_kinds(o) for lane in (-1,0,1)]


# ---------- 流派与强度 ----------
STYLES={
 "rallyAttack":dict(name="拉吊突击",kind={},feat={}),
 "pureRally":dict(name="纯拉吊",kind={"clear":0.35,"dropSlow":0.30,"net":0.18,"lift":0.10,"smash":-0.45,"flatClear":-0.25,"dropFast":-0.15},
                  feat={"risk":0.25,"setupChange":0.15,"edgePress":-0.10,"tempoChange":-0.05}),
 "netAttack":dict(name="控网强攻",kind={"net":0.35,"pushFar":0.35,"pushDeep":0.15,"netKill":0.30,"dropFast":0.20,"clear":-0.25,"lift":-0.20},
                  feat={"followNet":0.30,"nextOpp":0.15,"replyWeak":0.10}),
 "counter":dict(name="防守反击",kind={"lift":0.30,"clear":0.25,"drive":0.25,"smash":-0.20,"dropFast":0.10},
                feat={"recoverSlack":0.25,"risk":0.20,"oppFit":0.20}),
 "speedPress":dict(name="速度压迫",kind={"flatClear":0.35,"dropFast":0.30,"drive":0.20,"pushFar":0.20,"clear":-0.20,"dropSlow":-0.20},
                   feat={"tempoChange":0.20,"slackPress":0.20,"risk":-0.15,"rallyFinish":0.10}),
}
STRENGTHS={
 "rookie":  dict(name="新手",aiSpeed=5.4,aiReact=420,aiError=22,noise=0.34,cpuSpeed=5.4,reactAi=0.42,faultMul=1.45),
 "amateur": dict(name="业余",aiSpeed=5.4,aiReact=350,aiError=16,noise=0.26,cpuSpeed=5.4,reactAi=0.35,faultMul=1.22),
 "standard":dict(name="标准",aiSpeed=5.4,aiReact=300,aiError=10,noise=0.16,cpuSpeed=5.4,reactAi=0.30,faultMul=1.0),
 "expert":  dict(name="高手",aiSpeed=5.4,aiReact=260,aiError=6,noise=0.10,cpuSpeed=5.4,reactAi=0.26,faultMul=0.82),
 "pro":     dict(name="职业",aiSpeed=5.4,aiReact=225,aiError=3.5,noise=0.06,cpuSpeed=5.4,reactAi=0.225,faultMul=0.66),
}
def style_prior(style):
    """出厂权重 = 基础权重 + 流派先验偏移；训练以它为锚点正则，不把流派训没。"""
    pr=init_params(); st=STYLES[style]
    for k,v in st["feat"].items(): pr[FEATS.index(k)]+=v
    for k,v in st["kind"].items(): pr[len(FEATS)+KINDS_ORDER.index(k)]+=v
    return pr
def params_to_entry(params,station,meta):
    return {"weights":{FEATS[i]:round(params[i],5) for i in range(len(FEATS))},
            "kindBias":{KINDS_ORDER[j]:round(params[len(FEATS)+j],5) for j in range(len(KINDS_ORDER))},
            "station":[round(x,4) for x in station],"meta":meta}
def entry_to_params(entry,style):
    pr=style_prior(style)
    if not entry: return pr,[0.0,0.0,1.0]
    w=entry.get("weights",{}); kb=entry.get("kindBias",{})
    for i,f in enumerate(FEATS):
        if f in w: pr[i]=clamp(float(w[f]),-2.4,2.4)
    for j,k in enumerate(KINDS_ORDER):
        if k in kb: pr[len(FEATS)+j]=clamp(float(kb[k]),-0.95,0.95)
    st=entry.get("station",[0.0,0.0,1.0])
    station=[clamp(float(st[0]),-0.4,0.4),clamp(float(st[1]),-0.4,0.4),clamp(float(st[2]),0.4,1.8)]
    return pr,station

# ---------- opponent archetypes ----------
def weak_profile(front,mid,back,left,center,right):
    base=[front,mid,back]; lane=[left,center,right]
    return [clamp(base[r]*lane[c],0.03,0.65) for r in range(3) for c in range(3)]
ARCH={
 "balanced":dict(name="拉吊均衡",speed=7.0,react=0.28,skill=0.62,baseY=3.55,err=1.0,bias={},weak=weak_profile(1,1,1,1.25,0.8,0.95)),
 "attacker":dict(name="突击杀手",speed=7.2,react=0.30,skill=0.60,baseY=3.85,err=1.1,bias={"smash":1.2,"dropFast":0.8,"flatClear":0.6,"net":-0.6},weak=weak_profile(1.7,1.1,0.8,1.1,0.9,0.9)),
 "netter":dict(name="控网抢攻",speed=6.8,react=0.24,skill=0.66,baseY=3.05,err=0.95,bias={"net":1.1,"pushDeep":0.7,"pushFar":0.7,"netKill":0.8,"clear":-0.5},weak=weak_profile(0.7,1.0,1.6,1.0,0.85,1.0)),
 "defender":dict(name="防守反击",speed=7.4,react=0.22,skill=0.70,baseY=3.70,err=0.65,bias={"lift":0.9,"clear":0.8,"drive":0.5,"smash":-0.4},weak=weak_profile(1.0,0.9,0.85,1.15,0.75,0.9)),
 "backhand":dict(name="反手弱",speed=6.9,react=0.30,skill=0.55,baseY=3.55,err=1.05,bias={"clear":0.5,"dropSlow":0.4},weak=weak_profile(1.1,1.1,1.15,2.0,0.8,0.7),backhandPen=0.30),
 "deep":dict(name="退深等杀",speed=6.7,react=0.32,skill=0.58,baseY=4.60,err=1.0,bias={"lift":0.8,"clear":0.6,"smash":0.7,"net":-0.8},weak=weak_profile(1.9,1.2,0.65,1.0,0.9,0.9)),
 "front":dict(name="贴网压迫",speed=6.9,react=0.23,skill=0.63,baseY=2.70,err=1.0,bias={"pushDeep":0.9,"netKill":0.9,"net":0.6,"lift":-0.6},weak=weak_profile(0.65,1.0,1.8,1.0,0.9,1.0)),
 "novice":dict(name="新手乱打",speed=6.2,react=0.42,skill=0.38,baseY=3.55,err=1.9,bias={},weak=weak_profile(1.5,1.4,1.4,1.5,1.2,1.3),randomReply=0.45),
 "pro":dict(name="高手",speed=7.5,react=0.20,skill=0.78,baseY=3.55,err=0.5,bias={"flatClear":0.5,"dropFast":0.5,"net":0.4,"pushFar":0.4},weak=weak_profile(0.8,0.8,0.8,1.05,0.65,0.8)),
 "mirror":dict(name="镜像自对弈",speed=7.0,react=0.26,skill=0.64,baseY=3.55,err=0.9,bias={},weak=weak_profile(1,1,1,1.2,0.8,0.95)),
}
for a in ARCH.values():
    a["weak"]=[clamp(w*0.16,0.03,0.60) for w in a["weak"]]

STRENGTH_CUR=STRENGTHS["standard"]
EASE={"smash":0.10,"netKill":0.12,"drive":0.30,"flatClear":0.30,"push":0.40,"drop":0.45,"net":0.38,"clear":0.35,"lift":0.35,"serveShort":0.58,"serveFlick":0.35}

def seed_counts(rng):
    mix={"smash":0.20,"flatClear":0.06,"clear":0.10,"dropFast":0.13,"dropSlow":0.13,"drive":0.07,"net":0.09,"pushDeep":0.05,"pushFar":0.09,"lift":0.03,"netKill":0.05}
    total=rng.randint(12,32)
    return {k:max(0,round(total*v*(0.5+rng.random()))) for k,v in mix.items()}
def sample_initial(rng,arch):
    A=ARCH[arch]
    ctx="net" if rng.random()<0.30 else "back"
    cpuDepth=rng.uniform(0.8,2.3) if ctx=="net" else rng.uniform(2.6,6.0)
    cpuX=clamp(rng.gauss(0,1.05),-2.4,2.4)
    px=clamp(rng.gauss(0,1.0),-2.4,2.4); py=clamp(rng.gauss(A["baseY"],0.85),1.2,6.2)
    incoming=rng.choice(["clear","lift","drop","net","push","flatClear","drive","smash","serveShort"])
    if ctx=="net": incoming=rng.choice(["net","drop","push","serveShort","lift"])
    ease=EASE.get(incoming,0.45)
    if incoming in ("clear","lift"): ease=0.82 if cpuDepth<4.7 else 0.36 if cpuDepth<6.0 else 0.20
    contact=clamp(rng.gauss(0.57,0.20),0.08,0.97)
    opp=clamp(0.60*contact+0.40*ease+rng.gauss(0,0.06),0.03,0.97)
    z=rng.uniform(0.7,1.9) if ctx=="net" else clamp(rng.gauss(2.05,0.45),0.8,2.9)
    rel=clamp(rng.gauss(0.25,0.35),-0.8,0.9)
    hand="back" if (cpuX>0.7 and rng.random()<0.5) else "fore"
    o=dict(ctx=ctx,cpuX=cpuX,cpuY=-cpuDepth,playerX=px,playerY=py,
           playerVx=rng.gauss(0,1.2),playerVy=rng.gauss(0,1.2),opp=opp,
           pressure=clamp(1-ease+rng.gauss(0,0.08),0.05,0.95),control=clamp(rng.gauss(0.68,0.18),0.1,0.98),
           z=z,rel=rel,hand=hand,incomingType=incoming,incomingDepth=cpuDepth,
           canFlat=(ctx=="back" and rel>=-0.08 and z>=1.95 and opp>=0.50),
           canNetKill=(ctx=="net" and z>=1.66 and rel>=-0.08),
           intercept=rng.random()<0.18,incomingHigh=rng.random()<0.10,
           netStreak=rng.randint(0,4) if ctx=="net" else 0,
           history=[],typeCounts=seed_counts(rng),intent=rng.choice(["open","attack","forceLift","backhand","punish"]),
           intentSteps=rng.randint(1,3),playerWeak=A["weak"],scoreDiff=rng.randint(-4,4),
           rallyLen=rng.randint(0,10),prevLane=rng.choice([-1,0,1]),prevLand=rng.uniform(0.6,6.3),
           prevFlight=rng.uniform(0.4,1.8),playerLaneBias=rng.gauss(0,0.4),aiLaneBias=rng.gauss(0,0.4))
    return o

def player_reply(rng,arch,o,kind,meta,qP,mirror_params,station):
    """returns (replyKind, replyLandX, replyLandDepth, flight, qualityWeak, punishable)"""
    A=ARCH[arch]; K=KINDS[kind]
    # player contact position approx = landing area
    pDepth=K["land"]; pctx="net" if pDepth<=2.45 else "back"
    if arch=="mirror" and mirror_params is not None:
        # opponent chooses with snapshot policy from its perspective (swap roles)
        mo=dict(ctx=pctx,cpuX=meta["landX"],cpuY=-pDepth,playerX=meta["followX"],playerY=meta["followDepth"],
                playerVx=0,playerVy=0,opp=clamp(0.25+0.65*qP,0.03,0.97),pressure=clamp(1-qP,0.05,0.95),
                control=clamp(0.35+0.55*qP,0.1,0.98),z=1.5 if pctx=="net" else 2.1,rel=0.25,hand="fore",
                incomingType=KINDS[kind]["type"],incomingDepth=pDepth,
                canFlat=(pctx=="back" and qP>0.55),canNetKill=(pctx=="net" and qP>0.6),
                intercept=qP>0.75,incomingHigh=False,netStreak=o.get("netStreak",0),
                history=[],typeCounts={},intent="open",playerWeak=[0.13]*9,scoreDiff=-o.get("scoreDiff",0),
                rallyLen=o.get("rallyLen",0),prevLane=0,prevLand=3.55,prevFlight=1.0,playerLaneBias=0)
        acts=all_actions(mo); best=None; bs=-1e9
        for (k,lane) in acts:
            s,_,m=score_action(mirror_params,mo,k,lane,station)
            s+=rng.gauss(0,0.22)
            if s>bs: bs=s; best=(k,lane,m)
        rk,rlane,rm=best
        weak=rng.random()<clamp(0.42-0.48*qP,0.02,0.6)
        return rk,rm["landX"],KINDS[rk]["land"],rm["flight"],weak,weak and KINDS[rk]["type"] in ("net","drop")
    # heuristic archetype reply
    if pctx=="net":
        cands=[("net",1.0),("pushDeep",1.0),("pushFar",0.8),("lift",1.0)]
        if qP>0.68: cands.append(("netKill",1.4))
        if qP<0.35: cands=[("lift",1.8),("pushDeep",0.7),("net",0.35)]
    else:
        cands=[("clear",1.0),("dropSlow",0.9),("dropFast",0.8),("drive",0.6)]
        if qP>0.55: cands+=[("smash",1.1),("flatClear",0.8)]
        if qP<0.35: cands=[("clear",1.7),("lift",0.8),("dropSlow",0.5),("drive",0.7)]
    if rng.random()<A.get("randomReply",0):
        rk=rng.choice([c[0] for c in cands])
    else:
        ws=[]
        for k,w in cands: ws.append(w*math.exp(A["bias"].get(k,0)*0.7))
        rk=rng.choices([c[0] for c in cands],weights=ws)[0]
    # lane: aim away from cpu follow x, plus tendency
    away=-1 if meta["followX"]>0.25 else 1 if meta["followX"]<-0.25 else rng.choice([-1,1])
    rlane=away if rng.random()<0.62 else rng.choice([-1,0,1])
    press=clamp(sstep(0.42,0.92,0.25+0.65*qP)*0.85+0.14,0,1)
    laneMag=lerp(0.95,1.85,press) if KINDS[rk]["type"]=="net" else lerp(1.62,2.34,press)
    landX=0 if rlane==0 else rlane*laneMag
    flight=KINDS[rk]["flight"]*pow(max(0.4,pDepth+KINDS[rk]["land"])/11.0,0.18)
    weak=rng.random()<clamp(0.45-0.52*qP,0.02,0.65)*A["err"]
    return rk,landX,KINDS[rk]["land"],flight,weak,weak and KINDS[rk]["type"] in ("net","drop","push")

def transition(rng,arch,o,kind,lane,meta,station,mirror_params):
    """returns (reward, next_o or None, terminal_win or None)"""
    A=ARCH[arch]; K=KINDS[kind]
    meta=dict(meta)
    if K["attack"]>0:
        meta["flight"]=meta["flight"]/(0.72+0.38*o["opp"]) if kind in ("smash","netKill") else meta["flight"]/(0.85+0.22*o["opp"])
    # own fault
    faultP=clamp(meta["risk"]*0.62*STRENGTH_CUR["faultMul"]*(1.25-0.55*o["opp"])*(1.15 if lane!=0 else 0.8),0.003,0.22)
    if K["type"]=="net": faultP+=max(0,0.5-o["control"])*0.10
    if rng.random()<faultP: return -1.0,None,False
    landX=meta["landX"]+rng.gauss(0,0.10+0.16*meta["risk"]*4)
    landDepth=clamp(K["land"]+rng.gauss(0,0.16),0.25,6.9)
    if abs(landX)>2.59 or landDepth>6.70:
        # out: player may still play it sometimes
        if rng.random()<0.82: return -1.0,None,False
    # player movement / contact
    tc0=o.get("typeCounts") or {}; tot0=sum(tc0.values())
    deep_share0=((tc0.get("clear",0)+tc0.get("flatClear",0)+tc0.get("lift",0)+tc0.get("pushDeep",0))/tot0) if tot0>=4 else 0.25
    camp_front=clamp(0.25-deep_share0,0,0.25)*3.2
    px=o["playerX"]+o["playerVx"]*0.18+o.get("aiLaneBias",0)*0.55
    py=max(0.9,o["playerY"]+o["playerVy"]*0.18-camp_front)
    dist=dist2(px,py,landX,landDepth+0.30)
    fast_kind=kind in ("smash","netKill","dropFast")
    need=A["react"]*(0.68 if fast_kind else 1)+travel(max(0,dist-(1.38 if fast_kind else 1.25)),A["speed"],78)  # opponent anticipates smash from charge/stance
    slack=meta["flight"]-need
    backhandPen=A.get("backhandPen",0.12)*clamp((-landX-0.7)/1.4,0,1)
    qP=clamp(0.60+0.80*slack-0.34*(1-K["ease"]-(1-o["opp"])*0.30*K["attack"])-backhandPen+(A["skill"]-0.62)*0.55
             -max(0,o["rallyLen"]-16)*0.006+rng.gauss(0,0.09),0.0,1.0)
    # direct winner
    pWin=sigmoid(-(slack+0.10)*6.0)*(0.34+0.34*K["attack"]) if slack<0.05 else 0.0
    if rng.random()<pWin: return 1.0,None,True
    if slack<-0.48 and rng.random()<0.80: return 1.0,None,True
    # player reply
    rk,rlx,rland,rflight,rweak,rpun=player_reply(rng,arch,o,kind,meta,qP,mirror_params,station)
    RK=KINDS[rk]
    # player fault on reply
    pFault=clamp((RK["risk"]+max(0,0.45-qP)*0.16)*A["err"],0.004,0.35)
    if rng.random()<pFault: return 1.0,None,True
    rlx+=rng.gauss(0,0.12); rland=clamp(rland+rng.gauss(0,0.16),0.25,6.9)
    if abs(rlx)>2.59 or rland>6.70:
        if rng.random()<0.85: return 1.0,None,True
    # cpu follow then chase reply
    cpuX,cpuDepth=o["cpuX"],abs(o["cpuY"])
    # move toward follow during own flight (minus recover)
    tFollow=max(0,meta["flight"]-K["recover"]*0.55)
    dFollow=dist2(cpuX,cpuDepth,meta["followX"],meta["followDepth"])
    step=min(dFollow,STRENGTH_CUR["cpuSpeed"]*tFollow*0.92)
    if dFollow>0.01:
        cpuX+=(meta["followX"]-cpuX)/dFollow*step; cpuDepth+=(meta["followDepth"]-cpuDepth)/dFollow*step
    # chase intercept point during reply flight
    ix,idepth=rlx,clamp(rland-0.28,0.4,6.55)
    distC=dist2(cpuX,cpuDepth,ix,idepth)
    fast_rep=rep["kind"] in ("smash","netKill","dropFast")
    needC=STRENGTH_CUR["reactAi"]*(0.58 if fast_rep else 1)+travel(max(0,distC-(1.56 if fast_rep else 1.42)),STRENGTH_CUR["cpuSpeed"],78)  # equal footing: same speed/accel as game
    slackC=rflight-needC
    # cpu contact quality / opp
    ease=EASE.get(RK["type"],0.45)
    if RK["type"] in ("clear","lift"): ease=0.82 if rland<4.7 else 0.36 if rland<6.0 else 0.20
    if rpun: ease=0.88
    elif rweak: ease=min(0.85,ease+0.28)
    contactC=clamp(0.60+0.75*slackC-0.10*max(0,distC-1.2)+rng.gauss(0,0.09),0.05,0.97)
    if kind=="smash": contactC=clamp(contactC-0.09,0.05,0.97)
    oppNext=clamp(0.60*contactC+0.40*ease+rng.gauss(0,0.05)-(0.05 if kind=="smash" else 0),0.03,0.97)
    # cpu cannot reach reply
    pLose=sigmoid(-(slackC+0.08)*6.0)*(0.34+0.34*RK["attack"]) if slackC<0.05 else 0.0
    if rng.random()<pLose: return -1.0,None,False
    if slackC<-0.48 and rng.random()<0.80: return -1.0,None,False
    ctxNext="net" if idepth<=2.45 else "back"
    zNext=(rng.uniform(0.7,1.9) if ctxNext=="net" else clamp(1.55+0.75*contactC+rng.gauss(0,0.18),0.8,2.9))
    if rpun: zNext=max(zNext,1.85)
    relNext=clamp(rng.gauss(0.28,0.30)+0.25*slackC,-0.8,0.9)
    hist=(o["history"]+[kind])[-8:]; tc=dict(o["typeCounts"]); tc[kind]=tc.get(kind,0)+1
    # player position after reply: moves toward its base/follow
    pFollowDepth=RK["base"]; pFollowX=clamp(rlx*0.35,-1.15,1.15)
    pmove=clamp(rflight*0.75,0,1)
    npx=lerp(landX,pFollowX,pmove*0.7)+rng.gauss(0,0.12)
    npy=max(0.9,lerp(landDepth,pFollowDepth,pmove*0.7)-camp_front*0.6)+rng.gauss(0,0.12)
    # intent update
    steps=o.get("intentSteps",1)-1; intent=o.get("intent","open")
    stretched=abs(npx)>1.15 or npy>5.30 or npy<1.60 or qP<0.35
    if steps<=0 or (stretched and intent!="attack"):
        intent="attack" if stretched else "backhand" if npx>0.55 else "forceLift" if ctxNext=="net" else "open"
        steps=1 if intent=="attack" else 3 if intent=="open" else 2
    no=dict(ctx=ctxNext,cpuX=clamp(ix+rng.gauss(0,0.10),-2.6,2.6),cpuY=-clamp(idepth,0.4,6.55),
            playerX=clamp(npx,-2.6,2.6),playerY=clamp(npy,0.6,6.4),
            playerVx=rng.gauss(0,1.0),playerVy=rng.gauss(0,1.0),opp=oppNext,
            pressure=clamp(1-ease+rng.gauss(0,0.07),0.05,0.95),
            control=clamp(0.45+0.45*contactC-(0.18 if ctxNext=="net" and zNext<1.0 else 0)+rng.gauss(0,0.07),0.08,0.98),
            z=zNext,rel=relNext,hand="back" if (ix>0.8 and rng.random()<0.45) else "fore",
            incomingType=RK["type"],incomingDepth=rland,incomingVariant=RK.get("variant"),
            incomingNetRoll=(RK["type"]=="net" and rng.random()<0.06),
            canFlat=(ctxNext=="back" and relNext>=-0.08 and zNext>=1.82 and oppNext>=0.50),
            canNetKill=(ctxNext=="net" and zNext>=1.66 and relNext>=-0.08),
            intercept=(rpun or (slackC>0.18 and zNext>=1.85)),incomingHigh=bool(rpun),
            netStreak=(o.get("netStreak",0)+1 if RK["type"]=="net" else 0),
            history=hist,typeCounts=tc,intent=intent,intentSteps=steps,
            playerWeak=A["weak"],scoreDiff=o["scoreDiff"],rallyLen=o["rallyLen"]+2,
            prevLane=lane,prevLand=K["land"],prevFlight=meta["flight"],
            playerLaneBias=o.get("playerLaneBias",0),aiLaneBias=0.82*o.get("aiLaneBias",0)+0.18*lane)
    shaping=0.10*(oppNext-o["opp"])
    return shaping,no,None

def value_feats(o):
    return [1.0,o["opp"]-0.55,o["pressure"]-0.4,o["control"]-0.6,
            clamp(dist2(o["playerX"],o["playerY"],0,3.55)/3.1,0,1)-clamp(dist2(o["cpuX"],abs(o["cpuY"]),0,3.55)/3.1,0,1),
            clamp(o.get("scoreDiff",0),-6,6)/6,o.get("rallyLen",0)/24.0,
            1.0 if o["ctx"]=="net" else 0.0,o["z"]-1.8]
NV=9

def run_rally_train(rng,arch,params,critic,station,temp,lr_a,lr_v,mirror_params,prior,gamma=0.98,lam=0.8):
    o=sample_initial(rng,arch)
    e_a=[0.0]*NP; e_v=[0.0]*NV; shots=0
    for step in range(40):
        acts=all_actions(o)
        scored=[]
        for (k,lane) in acts:
            s,f,meta=score_action(params,o,k,lane,station); scored.append((k,lane,s,f,meta))
        mx=max(s for _,_,s,_,_ in scored)
        exps=[math.exp((s-mx)/temp) for _,_,s,_,_ in scored]; Z=sum(exps); probs=[e/Z for e in exps]
        r=rng.random(); idx=0; acc=0
        for i,p in enumerate(probs):
            acc+=p
            if r<=acc: idx=i; break
        kind,lane,s,f,meta=scored[idx]
        # expected features under policy (for gradient) incl kind bias one-hot
        ef=[0.0]*len(FEATS); eb=[0.0]*len(KINDS_ORDER)
        for (k2,l2,s2,f2,m2),p in zip(scored,probs):
            for i in range(len(FEATS)): ef[i]+=p*f2[i]
            eb[KINDS_ORDER.index(k2)]+=p
        grad=[(f[i]-ef[i])/temp for i in range(len(FEATS))]
        for j,k2 in enumerate(KINDS_ORDER):
            grad.append(((1.0 if k2==kind else 0.0)-eb[j])/temp)
        vf=value_feats(o); V=sum(critic[i]*vf[i] for i in range(NV))
        reward,no,win=transition(rng,arch,o,kind,lane,meta,station,mirror_params)
        shots+=1
        if no is None:
            delta=clamp(reward-V,-1.6,1.6); Vn=0.0
        else:
            vfn=value_feats(no); Vn=sum(critic[i]*vfn[i] for i in range(NV))
            delta=clamp(reward+gamma*Vn-V,-1.6,1.6)
        for i in range(NP): e_a[i]=gamma*lam*e_a[i]+grad[i]
        for i in range(NV): e_v[i]=gamma*lam*e_v[i]+vf[i]
        for i in range(NP):
            params[i]=clamp(params[i]+lr_a*(delta*e_a[i]-0.25*(params[i]-prior[i])),-2.4,2.4) if i<len(FEATS) else clamp(params[i]+lr_a*(delta*e_a[i]-0.25*(params[i]-prior[i])),-0.95,0.95)
        for i in range(NV):
            critic[i]=clamp(critic[i]+lr_v*delta*e_v[i],-3.0,3.0)
        if no is None:
            return win,shots
        o=no
    return rng.random()<0.5,shots

def run_rally_eval(rng,arch,params,station,mirror_params):
    o=sample_initial(rng,arch)
    for step in range(40):
        acts=all_actions(o); best=None; bs=-1e18; bmeta=None
        for (k,lane) in acts:
            s,f,meta=score_action(params,o,k,lane,station)
            if s>bs: bs=s; best=(k,lane); bmeta=meta
        reward,no,win=transition(rng,arch,o,best[0],best[1],bmeta,station,mirror_params)
        if no is None: return win
        o=no
    return rng.random()<0.5

def benchmark(params,station,mirror_params,rallies=160,seed=12345):
    res={}
    for arch in ARCH:
        rng=random.Random(seed+hash(arch)%10000)
        wins=sum(1 for _ in range(rallies) if run_rally_eval(rng,arch,params,station,mirror_params))
        res[arch]=wins/rallies
    res["_avg"]=sum(v for k,v in res.items())/len(ARCH)
    return res

# ---------- 训练主循环（联邦平均多进程） ----------
def train_chunk(args):
    """一个 worker 独立跑一段 actor-critic，返回权重；主进程平均后广播。
    线性策略同起点短程训练后平均稳定，且每个 worker 用不同种子/对手权重。"""
    global STRENGTH_CUR
    (params,critic,station,mirror,prior,arch_weights,pool_mode,strength,rallies,seed,temp0,temp1,lr0,lr1)=args
    STRENGTH_CUR=STRENGTHS[strength]
    rng=random.Random(seed)
    archs=list(ARCH.keys()); wins=0; shots=0
    for r in range(rallies):
        frac=r/max(1,rallies)
        temp=lerp(temp0,temp1,frac); lr_a=lerp(lr0,lr1,frac); lr_v=lerp(0.030,0.010,frac)
        if pool_mode=="selfplay":
            w=[3.2 if a=="mirror" else arch_weights[a] for a in archs]
        elif pool_mode=="pro":
            w=[arch_weights[a]*(2.2 if a in ("pro","defender","mirror","balanced") else 0.45) for a in archs]
        else:
            w=[arch_weights[a] for a in archs]
        arch=rng.choices(archs,weights=w)[0]
        win,sh=run_rally_train(rng,arch,params,critic,station,temp,lr_a,lr_v,mirror,prior)
        wins+=1 if win else 0; shots+=sh
    return params,critic,wins,shots

def station_hill_climb(params,station,rng,base_bench):
    """站位三参数（回位深度/跟进深度/预判偏向）小步随机爬山，基准集评测。"""
    best=station[:]; best_b=base_bench
    for _ in range(4):
        cand=[clamp(best[0]+rng.gauss(0,0.10),-0.4,0.4),
              clamp(best[1]+rng.gauss(0,0.10),-0.4,0.4),
              clamp(best[2]+rng.gauss(0,0.18),0.4,1.8)]
        b=benchmark(params,cand,init_params(),rallies=40)["_avg"]
        if b>best_b+0.004: best,best_b=cand,b
    return best,best_b

def train_one(style,strength,seconds,workers,pool_mode,init_entry,seed0,log=lambda *a: print(*a,flush=True)):
    global STRENGTH_CUR
    STRENGTH_CUR=STRENGTHS[strength]
    params,station=entry_to_params(init_entry,style)
    prior=params[:] if init_entry else style_prior(style)  # 继续训练时锚定起点权重，不被拉回出厂
    critic=[0.0]*NV; mirror=params[:]
    archs=list(ARCH.keys()); arch_weights={a:1.0 for a in archs}
    base=benchmark(params,station,init_params(),rallies=120)
    best=params[:]; best_station=station[:]; best_bench=base["_avg"]
    log(f"[{STYLES[style]['name']}·{STRENGTHS[strength]['name']}] 起点基准胜率 {best_bench:.3f} "
        f"(vs高手 {base['pro']:.3f} / 防守反击 {base['defender']:.3f} / 镜像 {base['mirror']:.3f})")
    pool=None
    if workers>1:
        import multiprocessing as mp
        pool=mp.Pool(workers)
    t0=time.time(); rallies=0; shots=0; wins=0; rnd=0
    chunk=4000
    try:
        while time.time()-t0<seconds:
            frac=clamp((time.time()-t0)/max(1,seconds),0,1)
            temp0=lerp(0.50,0.20,frac); temp1=lerp(0.44,0.15,frac)
            lr0=lerp(0.022,0.008,frac); lr1=lerp(0.019,0.006,frac)
            jobs=[]
            for wi in range(max(1,workers)):
                jobs.append((params[:],critic[:],station[:],mirror[:],prior[:],
                             dict(arch_weights),pool_mode,strength,chunk,
                             seed0+rnd*10007+wi*7919,temp0,temp1,lr0,lr1))
            if pool: results=pool.map(train_chunk,jobs)
            else: results=[train_chunk(jobs[0])]
            # 联邦平均
            n=len(results)
            # 与广播前权重动量混合：联邦平均不震荡，长跑更稳
            params=[0.45*params[i]+0.55*sum(r[0][i] for r in results)/n for i in range(NP)]
            critic=[0.45*critic[i]+0.55*sum(r[1][i] for r in results)/n for i in range(NV)]
            wins+=sum(r[2] for r in results); shots+=sum(r[3] for r in results)
            rallies+=chunk*n; rnd+=1
            b=benchmark(params,station,init_params(),rallies=120)
            for a in archs: arch_weights[a]=0.55+1.5*(1-b[a])  # 输给谁多就多练谁
            improved=b["_avg"]>best_bench
            if improved:
                best_bench=b["_avg"]; best=params[:]; best_station=station[:]; mirror=params[:]
            if rnd%4==0:  # 站位爬山（用当前最佳权重评）
                ns,nb=station_hill_climb(best,best_station,random.Random(seed0+rnd),best_bench)
                if nb>best_bench: best_station,best_bench=ns,nb; station=ns[:]
            el=time.time()-t0
            log(f"[{STYLES[style]['name']}·{STRENGTHS[strength]['name']}] {el:.0f}s 回合{rallies} 拍{shots} "
                f"({shots/max(1,el):.0f}拍/s) 基准 {b['_avg']:.3f} 最佳 {best_bench:.3f}"
                f"{' *新最佳' if improved else ''} vs高手 {b['pro']:.3f} vs防守 {b['defender']:.3f}")
    finally:
        if pool: pool.close(); pool.join()
    held=benchmark(best,best_station,init_params(),rallies=220,seed=987654)
    log(f"[{STYLES[style]['name']}·{STRENGTHS[strength]['name']}] 完成：回合{rallies} 拍{shots} "
        f"留出基准胜率 {held['_avg']:.3f}（起点 {base['_avg']:.3f}）")
    _init_meta=(init_entry or {}).get("meta",{}) if isinstance(init_entry,dict) else {}
    meta={"style":style,"strength":strength,"rallies":rallies+_init_meta.get("rallies",0),"shots":shots+_init_meta.get("shots",0),
          "bench":round(best_bench,4),"heldout":round(held['_avg'],4),
          "perArch":{k:round(v,3) for k,v in held.items() if k!="_avg"},
          "trainedSeconds":round(time.time()-t0)}
    return params_to_entry(best,best_station,meta),critic

def load_bundle(path):
    if not path or not os.path.exists(path): return {}
    with open(path,encoding="utf-8") as f: return json.load(f)

def main():
    ap=argparse.ArgumentParser(description="星星羽毛球 AI 本地狂跑训练器")
    ap.add_argument("--minutes",type=float,default=10,help="总训练分钟数（多流派时均分）")
    ap.add_argument("--seconds",type=float,default=0,help="总训练秒数（优先于 --minutes，快速试跑用）")
    ap.add_argument("--workers",type=int,default=0,help="并行进程数，0=自动（CPU核数）")
    ap.add_argument("--styles",default="all",help="all 或逗号分隔：rallyAttack,pureRally,netAttack,counter,speedPress")
    ap.add_argument("--strengths",default="standard",help="逗号分隔：rookie,amateur,standard,expert,pro（每个组合分别微调）")
    ap.add_argument("--pool",default="adaptive",choices=["adaptive","selfplay","pro"],help="对手池：adaptive针对弱点/selfplay自对弈为主/pro高手池")
    ap.add_argument("--out",default="ai_weights.json",help="权重包输出路径")
    ap.add_argument("--init",default="",help="从已有权重包继续训练")
    ap.add_argument("--resume",action="store_true",help="从 ai_train_checkpoint.json 断点续训")
    ap.add_argument("--seed",type=int,default=20261219)
    ap.add_argument("--benchmark-only",action="store_true",help="只评测 --init 权重包，不训练")
    a=ap.parse_args()
    styles=list(STYLES.keys()) if a.styles=="all" else [x.strip() for x in a.styles.split(",") if x.strip() in STYLES]
    strengths=[x.strip() for x in a.strengths.split(",") if x.strip() in STRENGTHS]
    if not styles or not strengths:
        print("流派/强度参数不对，可选流派:",",".join(STYLES),"强度:",",".join(STRENGTHS)); return 2
    bundle=load_bundle(a.init) if a.init else {}
    if a.resume and os.path.exists("ai_train_checkpoint.json"):
        bundle=load_bundle("ai_train_checkpoint.json"); print("已载入断点 ai_train_checkpoint.json")
    bundle.setdefault("format","star-badminton-ai"); bundle["version"]=2
    bundle.setdefault("styles",{}); bundle.setdefault("combos",{})
    bundle["strengths"]={k:{kk:vv for kk,vv in v.items() if kk in ("name","aiSpeed","aiReact","aiError","noise")} for k,v in STRENGTHS.items()}
    if a.benchmark_only:
        for style in styles:
            for strength in strengths:
                entry=bundle["combos"].get(f"{style}@{strength}") or bundle["styles"].get(style)
                params,station=entry_to_params(entry,style)
                global STRENGTH_CUR; STRENGTH_CUR=STRENGTHS[strength]
                b=benchmark(params,station,init_params(),rallies=220,seed=987654)
                print(f"{STYLES[style]['name']}·{STRENGTHS[strength]['name']} 留出基准 {b['_avg']:.3f} "
                      + " ".join(f"{ARCH[k]['name']}{v:.2f}" for k,v in b.items() if k!="_avg"))
        return 0
    workers=a.workers or (os.cpu_count() or 4)
    total=a.seconds if a.seconds>0 else a.minutes*60
    combos=[(st,sg) for st in styles for sg in strengths]
    per=max(10,total/len(combos))
    print(f"开始狂跑：{len(combos)} 个组合（{'、'.join(STYLES[s]['name'] for s in styles)} × "
          f"{'、'.join(STRENGTHS[s]['name'] for s in strengths)}），每组合约 {per:.0f}s，{workers} 进程并行。Ctrl+C 可中断，已训组合在断点文件里。")
    try:
        for idx,(style,strength) in enumerate(combos):
            init_entry=bundle["combos"].get(f"{style}@{strength}") or bundle["styles"].get(style)
            entry,_=train_one(style,strength,per,workers,a.pool,init_entry,a.seed+idx*100003)
            bundle["combos"][f"{style}@{strength}"]=entry
            if strength=="standard": bundle["styles"][style]=entry
            bundle["active"]={"style":style,"strength":strength}
            with open("ai_train_checkpoint.json","w",encoding="utf-8") as f: json.dump(bundle,f,ensure_ascii=False,indent=1)
            with open(a.out,"w",encoding="utf-8") as f: json.dump(bundle,f,ensure_ascii=False,indent=1)
            print(f"已保存 {a.out}（{STYLES[style]['name']}·{STRENGTHS[strength]['name']}）")
    except KeyboardInterrupt:
        print("\n已中断。已完成的组合保存在 ai_train_checkpoint.json /",a.out,"，下次 --resume 继续。")
    print("全部完成。把",a.out,"导入游戏「AI 训练室」即可切换流派/强度使用。")
    return 0

if __name__=="__main__":
    sys.exit(main())

