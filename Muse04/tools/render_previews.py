#!/usr/bin/env python3
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
MOTIONS=ROOT/'motions'; PREVIEWS=ROOT/'previews'
FONT='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
BOLD='/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'

ROWS=[
 ('01-neutral-ready.motion.json',0,'中性准备'),
 ('02-defensive-ready.motion.json',420,'防守准备'),
 ('03-attacking-ready.motion.json',0,'进攻准备'),
 ('04-split-step.motion.json',320,'启动步 · 落地'),
 ('05-stance-transitions.motion.json',1800,'姿态过渡 · 进攻段'),
]
BONES=[('Lshoulder','Rshoulder'),('Lhip','Rhip'),('Lshoulder','Lhip'),('Rshoulder','Rhip'),
('root','chest'),('chest','head'),('Lhip','Lknee'),('Lknee','Lfoot'),('Rhip','Rknee'),('Rknee','Rfoot'),
('Lshoulder','Lelbow'),('Lelbow','Lhand'),('Rshoulder','Relbow'),('Relbow','Rhand')]

def project(pos,view):
    x,y,z=pos
    if view=='front': return x,y
    if view=='side': return -z,y   # forward (-Z) points right
    return -x,y                    # back

def draw_panel(draw,joints,box,view,title):
    x0,y0,x1,y1=box
    draw.rounded_rectangle(box,radius=18,fill=(248,250,252),outline=(203,213,225),width=2)
    draw.text((x0+18,y0+12),title,font=ImageFont.truetype(BOLD,25),fill=(30,41,59))
    # world window: horizontal -1.15..1.15, vertical -0.08..2.35
    def map_pt(pos):
        u,v=project(pos,view)
        px=x0+28+(u+1.15)/2.30*(x1-x0-56)
        py=y1-34-(v+0.08)/2.43*(y1-y0-92)
        return px,py
    ground=map_pt([0,0,0])[1]
    draw.line([(x0+24,ground),(x1-24,ground)],fill=(148,163,184),width=3)
    for a,b in BONES:
        draw.line([map_pt(joints[a]),map_pt(joints[b])],fill=(15,118,110),width=7)
    # racket shaft + head
    hand=map_pt(joints['Rhand']); racket=map_pt(joints['racket'])
    draw.line([hand,racket],fill=(217,119,6),width=6)
    r=24
    draw.ellipse([racket[0]-r,racket[1]-r*1.25,racket[0]+r,racket[1]+r*1.25],outline=(217,119,6),width=5)
    # joints and head
    for name,pos in joints.items():
        if name in ('ball','racket'): continue
        px,py=map_pt(pos); rr=7 if name!='head' else 24
        if name=='head':
            draw.ellipse([px-rr,py-rr,px+rr,py+rr],fill=(255,237,213),outline=(15,118,110),width=4)
        else:
            draw.ellipse([px-rr,py-rr,px+rr,py+rr],fill=(251,191,36),outline=(120,53,15),width=2)
    # feet markers
    for name in ('Lfoot','Rfoot'):
        px,py=map_pt(joints[name])
        draw.line([(px-18,py+5),(px+22,py+5)],fill=(30,41,59),width=7)

def main():
    PREVIEWS.mkdir(parents=True,exist_ok=True)
    W,H=1500,2050
    img=Image.new('RGB',(W,H),(241,245,249)); draw=ImageDraw.Draw(img)
    draw.text((42,28),'Muse-04 第一阶段 · 基础姿态与启动步三视图',font=ImageFont.truetype(BOLD,42),fill=(15,23,42))
    draw.text((42,84),'正面 / 侧面（朝向右侧）/ 背面 · 橙色为球拍 · 不含主动挥拍',font=ImageFont.truetype(FONT,27),fill=(71,85,105))
    panel_w=452; panel_h=352; gap=24; top=132
    for row,(filename,t,label) in enumerate(ROWS):
        obj=json.loads((MOTIONS/filename).read_text(encoding='utf-8'))
        lm=next(x for x in obj['landmarks'] if x['t']==t)
        y=top+row*(panel_h+gap)
        draw.text((42,y-2),label,font=ImageFont.truetype(BOLD,29),fill=(15,118,110))
        for col,(view,title) in enumerate([('front','正面'),('side','侧面'),('back','背面')]):
            x=42+col*(panel_w+gap)
            draw_panel(draw,lm['joints'],(x,y+38,x+panel_w,y+38+panel_h),view,title)
    out=PREVIEWS/'muse04-stage1-three-views.png'
    img.save(out)
    print(out)



def main_stage2():
    rows=[
        ('06-full-side-on-retreat.motion.json','充分侧身后退'),
        ('07-half-side-on-retreat.motion.json','平高半侧身后退'),
        ('08-overhead-retreat.motion.json','头顶快速后退侧倾'),
        ('09-sustained-prep-retreat.motion.json','持续架拍后退'),
    ]
    W,H=1800,1500
    img=Image.new('RGB',(W,H),(241,245,249)); draw=ImageDraw.Draw(img)
    draw.text((42,28),'Muse-04 第二阶段 · 后退架拍动作序列（侧面）',font=ImageFont.truetype(BOLD,42),fill=(15,23,42))
    draw.text((42,84),'左到右为关键帧顺序；朝向右侧为球网方向，人物向左后退；橙色为球拍；不含主动挥拍',font=ImageFont.truetype(FONT,26),fill=(71,85,105))
    top=132; row_h=330
    for row,(filename,label) in enumerate(rows):
        obj=json.loads((MOTIONS/filename).read_text(encoding='utf-8'))
        keys=obj['motion']['keys']; landmarks={x['t']:x['joints'] for x in obj['landmarks']}
        # Show six evenly spaced keyframes including first/last.
        idx=sorted(set(round(i*(len(keys)-1)/5) for i in range(6)))
        y=top+row*row_h
        draw.text((42,y),label,font=ImageFont.truetype(BOLD,29),fill=(15,118,110))
        panel_w=272; panel_h=250; gap=14
        for col,i in enumerate(idx):
            k=keys[i]; x=42+col*(panel_w+gap)
            # Shift each panel by root z so the sequence reads as body rotation,
            # while the title records actual retreat distance.
            joints={name:[pos[0],pos[1],pos[2]-k['p']['z']] for name,pos in landmarks[k['t']].items()}
            draw_panel(draw,joints,(x,y+38,x+panel_w,y+38+panel_h),'side',f"{k['t']}ms · z={k['p']['z']:.2f}m")
    out=PREVIEWS/'muse04-stage2-sequences.png'
    img.save(out); print(out)

if __name__=='__main__':
    main(); main_stage2()
