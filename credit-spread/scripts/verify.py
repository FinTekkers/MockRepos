"""Independent check of the 25 Nov 2026 row (python3, standard library only).

Written separately from the TypeScript: its own date maths, schedules,
day counts and a secant solver instead of bisection. The Treasury zero
nodes are the bootstrapped curve the page uses on 25 Nov (yield-curve
checked its bootstrap against a separate Python one); everything else is
recomputed from the recorded prices. Run: python3 scripts/verify.py
"""
from datetime import date

def secant(f, a, b):
    fa, fb = f(a), f(b)
    for _ in range(100):
        c = b - fb * (b - a) / (fb - fa)
        a, fa, b, fb = b, fb, c, f(c)
        if abs(fb) < 1e-13:
            break
    return b

D = date(2026, 11, 25)

# CoreWeave 9.25% 1 Jun 2030 at 81.744: 30/360 US, coupons 1 Jun / 1 Dec.
def d360(a, b):
    d1 = min(a.day, 30)
    d2 = 30 if (b.day == 31 and d1 >= 30) else b.day
    return 360 * (b.year - a.year) + 30 * (b.month - a.month) + d2 - d1

flows = [(date(y, m, 1), 4.625) for y in range(2026, 2031) for m in (6, 12)]
flows = [(d, c) for d, c in flows if d > D and d <= date(2030, 6, 1)]
flows[-1] = (flows[-1][0], 104.625)
accrued = 4.625 * d360(date(2026, 6, 1), D) / 180
dirty = 81.744 + accrued
w = d360(D, flows[0][0]) / 180
ytm = secant(lambda y: sum(c / (1 + y / 2) ** (w + k) for k, (_, c) in enumerate(flows)) - dirty, 0.1, 0.2)

# Treasury 3Y 91282CRW3 4 5/8 15 Nov 2029 at 100.09375 and 5Y 91282CRT0 4 3/4
# 31 Oct 2031 at 100.5625: ACT/ACT accrued, street yield.
def tsy_yield(coupon, clean, prev, nxt, n_after, years_list=None):
    acc = coupon / 2 * (D - prev).days / (nxt - prev).days
    wt = (nxt - D).days / (nxt - prev).days
    cfs = [coupon / 2] * n_after
    cfs[-1] += 100
    return secant(lambda y: sum(c / (1 + y / 2) ** (wt + k) for k, c in enumerate(cfs)) - clean - acc, 0.04, 0.05)

y3 = tsy_yield(4.625, 100.09375, date(2026, 11, 15), date(2027, 5, 15), 6)
y5 = tsy_yield(4.75, 100.5625, date(2026, 10, 31), date(2027, 4, 30), 10)
t3 = (date(2029, 11, 15) - D).days / 365
t5 = (date(2031, 10, 31) - D).days / 365
tb = (date(2030, 6, 1) - D).days / 365
tsy = y3 + (y5 - y3) * (tb - t3) / (t5 - t3)

# Z-spread on the 25 Nov zero nodes (3Y and 5Y bracket every flow after 2029-11).
nodes = [(0.07945205479452055, 0.041659349478827316), (0.16986301369863013, 0.04215501132467486),
         (0.2465753424657534, 0.04253732585454735), (0.3287671232876712, 0.043242254202636936),
         (0.46301369863013697, 0.04432024858601656), (0.9232876712328767, 0.04510571681795275),
         (1.9342465753424658, 0.04601465950976725), (2.9753424657534246, 0.0458726036108164),
         (4.934246575342466, 0.04620753212465054)]
def z(t):
    if t <= nodes[0][0]: return nodes[0][1]
    for (ta, ra), (tb_, rb) in zip(nodes, nodes[1:]):
        if t <= tb_: return ra + (rb - ra) * (t - ta) / (tb_ - ta)
    return nodes[-1][1]
def pv(s):
    return sum(c * (1 + (z((d - D).days / 365) + s) / 2) ** (-2 * (d - D).days / 365) for d, c in flows)
zs = secant(lambda s: pv(s) - dirty, 0.10, 0.12)

print(f"accrued {accrued:.6f}  dirty {dirty:.6f}  ytm {ytm*100:.6f}%")
print(f"3Y {y3*100:.6f}%  5Y {y5*100:.6f}%  Treasury at maturity {tsy*100:.6f}%")
print(f"G-spread {(ytm-tsy)*1e4:.4f} bp  Z-spread {zs*1e4:.4f} bp  repriced {pv(zs):.10f}")
