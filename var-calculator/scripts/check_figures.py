# Independent check of the page's figures (README, Verification). Plain
# Python 3 (no numpy): reads the data/ lines' readable "price" fields (a
# test checks they match the protos) and data/portfolio.json, and prints
# the VaR / ES / backtest numbers that web/src/tests/page-load.test.ts
# expects. Usage: python3 scripts/check_figures.py data
import json, math, sys
import statistics as st
from statistics import NormalDist
D=sys.argv[1]
port=json.load(open(D+'/portfolio.json'))
ser={}
for h in port['holdings']:
    t=h['ticker']; ser[t]={json.loads(l)['asOf'][:10]:float(json.loads(l)['price']) for l in open(f'{D}/prices/{t}.jsonl')}
dates=sorted(set.intersection(*[set(s) for s in ser.values()]))
P=[[ser[h['ticker']][d] for d in dates] for h in port['holdings']]
q=[h['quantity'] for h in port['holdings']]
v=[q[i]*P[i][-1] for i in range(len(q))]
R=[[p[t]/p[t-1]-1 for t in range(1,len(p))] for p in P]
pnl=[sum(v[i]*R[i][t] for i in range(len(v))) for t in range(len(R[0]))]
print('dates',len(dates),dates[0],dates[-1],'n',len(pnl),'total',sum(v), 'values', v)
def hist(x,c):
    s=sorted(x); k=max(1,math.ceil(len(x)*(1-c)-1e-9)); return -s[k-1], -st.fmean(s[:k]), k
for lb in [0,250]:
    x=pnl if lb==0 else pnl[-lb:]; Rx=R if lb==0 else [r[-lb:] for r in R]
    for c in [0.95,0.99]:
        sig=math.sqrt(sum(v[i]*v[j]*st.covariance(Rx[i],Rx[j]) for i in range(4) for j in range(4))); mu=sum(v[i]*st.fmean(Rx[i]) for i in range(4)); z=NormalDist().inv_cdf(c)
        pv=z*sig-mu; pes=sig*NormalDist().pdf(z)/(1-c)-mu
        hv,he,k=hist(x,c)
        print(f'lb={lb} c={c} hist var={hv:.6f} es={he:.6f} k={k} | param mu={mu:.6f} sig={sig:.6f} var={pv:.6f} es={pes:.6f} | 10d hist={hv*math.sqrt(10):.4f} param={pv*math.sqrt(10):.4f} sd(pnl)={st.stdev(x):.6f}')
# backtest
for c in [0.95,0.99]:
    ex=[];W=250
    for t in range(W,len(pnl)):
        hv,_,_=hist(pnl[t-W:t],c)
        if pnl[t]<-hv: ex.append((dates[t+1],round(pnl[t],2),round(hv,2)))
    print('bt',c,'tested',len(pnl)-W,'exceptions',len(ex), ex[:3], ex[-2:])
c=0.99;W=250;cnt=0
for t in range(len(pnl)-250,len(pnl)):
    hv,_,_=hist(pnl[t-W:t],c); cnt+= pnl[t]<-hv
print('last250 99 exc',cnt)
