#!/usr/bin/env python3
import json, math, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from build_muse04 import BASE, solve, vlen, vsub

ROOT=Path(__file__).resolve().parents[1]
files=sorted((ROOT/'motions').glob('*.motion.json'))
assert len(files)==9, files
report=[]
for path in files:
    obj=json.loads(path.read_text(encoding='utf-8'))
    assert obj['format']=='StarMotion/0.5'
    assert obj['hand']=='right'
    m=obj['motion']
    assert isinstance(m['name'],str) and isinstance(m['mirror'],bool)
    assert isinstance(m['duration'],int) and 100<=m['duration']<=30000
    assert m['fps'] in (25,30,50,60,100)
    assert 0<=m['whip']<=100
    keys=m['keys']; assert keys and keys[0]['t']==0
    assert all(isinstance(k['t'],int) and k['t']<=m['duration'] for k in keys)
    assert all(keys[i]['t']>keys[i-1]['t'] for i in range(1,len(keys)))
    assert all(k['hit'] is False for k in keys), 'preparation components must not contain active swing/contact'
    for k in keys:
        assert set(BASE).issubset(k['p'])
        assert all(math.isfinite(k['p'][field]) for field in BASE)
    assert [lm['t'] for lm in obj['landmarks']]==[k['t'] for k in keys]
    assert all(not lm['warnings'] for lm in obj['landmarks'])
    # Sample linear pose interpolation; this is a continuity/warning check,
    # not a substitute for Motion Studio's own interpolation.
    max_joint_speed=0; sampled_warnings=[]
    for a,b in zip(keys,keys[1:]):
        prev=None
        for step in range(21):
            u=step/20
            p={field:a['p'][field]+(b['p'][field]-a['p'][field])*u for field in BASE}
            _,joints,_,warnings=solve(p)
            sampled_warnings += warnings
            if prev is not None:
                dt=(b['t']-a['t'])/20/1000
                for name in joints:
                    if name=='ball': continue
                    max_joint_speed=max(max_joint_speed,vlen(vsub(joints[name],prev[name]))/dt)
            prev=joints
    assert not sampled_warnings, (path,sampled_warnings)
    # A foot that starts a segment locked must not move in world space.
    locked_drift=[]
    for a,b in zip(keys,keys[1:]):
        for side in 'LR':
            if a['p'][side+'lock']==1:
                d=math.dist([a['p'][side+x] for x in 'xyz'],[b['p'][side+x] for x in 'xyz'])
                locked_drift.append(d)
    assert max(locked_drift,default=0)<1e-9, (path,locked_drift)
    rep_t={'01':0,'02':420,'03':0,'04':320,'05':1800,'06':1260,'07':820,'08':890,'09':1400}[path.name[:2]]
    rep=next(lm for lm in obj['landmarks'] if lm['t']==rep_t)['joints']
    rep_key=next(k for k in keys if k['t']==rep_t)['p']
    metrics={
        'pelvis_y':round(rep['root'][1],3),
        'foot_width':round(abs(rep['Rfoot'][0]-rep['Lfoot'][0]),3),
        'foot_stagger_z':round(rep['Rfoot'][2]-rep['Lfoot'][2],3),
        'hip_deg':rep_key['hip'],'yaw_deg':rep_key['yaw'],'lean_deg':rep_key['lean'],
        'racket_y':round(rep['racket'][1],3),
        'racket_forward_z':round(rep['racket'][2],3),
        'max_sampled_joint_speed_m_s':round(max_joint_speed,3),
        'root_travel_z_m':round(keys[-1]['p']['z']-keys[0]['p']['z'],3),
        'max_locked_foot_drift_m':round(max(locked_drift,default=0),6),
    }
    report.append({'file':path.name,'name':m['name'],'duration_ms':m['duration'],
                   'keys':len(keys),'warnings':0,'metrics':metrics})
print(json.dumps(report,ensure_ascii=False,indent=2))
(ROOT/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
