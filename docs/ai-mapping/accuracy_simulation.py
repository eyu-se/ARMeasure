"""Rough estimate of wall errors if AI marks where the walls meet the floor and geometry does the rest.

One 5.2 x 4.0 m room, phone held 1.45 m high, 60 pictures while turning round.
Every error size below is an assumption, not a measurement. Run: python3 accuracy_simulation.py (needs numpy)

run() takes: random aiming error in degrees, constant tilt error in degrees, position drift in metres,
hidden share of each wall's foot, scale error.
"""
import numpy as np
rng=np.random.default_rng(1)
W,D,H=5.2,4.0,1.45
walls=[((0,0),(W,0)),((W,0),(W,D)),((W,D),(0,D)),((0,D),(0,0))]
def run(px_deg,bias_deg,drift,hide,scale_sd,frames=60):
    lines=[]
    # hidden parts of each wall foot (furniture): a stretch of the wall
    hid=[(s:=rng.uniform(0,1-hide),s+hide) for _ in walls]
    bias=rng.normal(0,bias_deg); scale=1+rng.normal(0,scale_sd); dr=np.cumsum(rng.normal(0,drift/np.sqrt(frames),(frames,2)),0)
    pts=[[] for _ in walls]
    for f in range(frames):
        t=2*np.pi*f/frames; p=np.array([W/2+0.9*np.cos(t),D/2+0.7*np.sin(t)])
        fb=rng.normal(0,px_deg*0.5) # error shared by one picture (pitch)
        for wi,(a,b) in enumerate(walls):
            a,b=np.array(a),np.array(b)
            for k in rng.uniform(0,1,6):
                if hid[wi][0]<k<hid[wi][1]: continue
                q=a+(b-a)*k; v=q-p; d=np.hypot(*v)
                if np.cos(np.arctan2(v[1],v[0])-t)<np.cos(np.radians(33)): continue # field of view
                ang=np.degrees(np.arctan2(H,d))+rng.normal(0,px_deg)+fb+bias
                if ang<8: continue
                pts[wi].append(p+dr[f]+v/d*(H/np.tan(np.radians(ang))))
    fit=[]
    for P in pts:
        P=np.array(P)
        if len(P)<8: return None
        for _ in range(3):
            c=np.median(P,0); u,s,vt=np.linalg.svd(P-P.mean(0)); n=vt[1]; r=(P-P.mean(0))@n; keep=abs(r-np.median(r))<2.5*1.48*np.median(abs(r-np.median(r)))+1e-6; P=P[keep]
        fit.append((n,n@P.mean(0)))
    c=[np.linalg.solve(np.array([fit[i-1][0],fit[i][0]]),[fit[i-1][1],fit[i][1]]) for i in range(4)]
    L=np.array([np.hypot(*(c[(i+1)%4]-c[i])) for i in range(4)])*scale; T=np.array([W,D,W,D])
    e=abs(L-T); k=T[0]/L[0]; e2=abs(L*k-T)[1:]
    return e,e2
def report(name, *a):
    rooms = [r for r in (run(*a) for _ in range(400)) if r]
    raw = np.concatenate([r[0] for r in rooms])
    taped = np.array([r[1] for r in rooms])  # walls 2 to 4; wall 1 was the taped one
    allowed = np.maximum(.03, .01 * np.array([D, W, D]))
    cm = lambda x, q: f'{np.percentile(x, q) * 100:5.1f}'
    print(f'{name:40s} no tape: half within {cm(raw, 50)} cm, 9 of 10 within {cm(raw, 90)} cm | one tape: {cm(taped, 50)}, {cm(taped, 90)}, meets target {100 * np.mean(taped <= allowed):3.0f}%')


report('good detector, empty room', .4, .15, .02, .0, .01)
report('good detector, half hidden', .4, .15, .02, .5, .01)
report('average detector, empty room', 1.0, .4, .03, .0, .015)
report('average detector, half hidden', 1.0, .4, .03, .5, .015)
report('poor detector and tracking', 2.0, 1.0, .06, .5, .02)
