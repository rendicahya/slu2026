"""Build the route geometry served by the app (public/data/routes/<CAT>.json) from the
GPX files in routes/.

Usage:
    python -I scripts/build_routes.py

The GPX files are the published SLU 2025 routes (15K: SLU 2023). Most 2026 routes follow
them; where 2026 differs the track is spliced from pieces of the 2025 files:

  * 50K / 80K: 2026 climbed Lawu by the Cemoro Sewu trail (BC Cemoro Sewu -> Pos 5 ->
    summit). The 2025 files climb by Cemoro Kandang. The Cemoro Sewu trail is taken from
    the 2025 120K file, which descended it (Sendang Drajat -> BC Cemoro Sewu).
  * 120K: 2026 went down Cemoro Sewu to the basecamp and back up the same trail
    (Pos 5 turun -> BC Cemoro Sewu -> Pos 5 naik) instead of continuing to Cemoro Kandang.
  * Pos 5 -> summit is not in any file and is drawn as a short straight connector.

Each 2026 checkpoint is then placed on the track (its distance along the track, km):
by a GPX waypoint, by a known coordinate (the summit: the highest track point there), by the highest point between neighbours, by its
official KM between neighbouring anchors, or (KM unknown) by the field's median times.
"""
import json
import math
import os
import statistics
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'routes')
DATA = os.path.join(ROOT, 'public', 'data')
OUT = os.path.join(DATA, 'routes')
NS = '{http://www.topografix.com/GPX/1/1}'

# Known places (lat, lon), read off the GPX files.
CEMORO_WAYANG = (-7.68149, 111.14747)   # 15K 2023 WS2
BC_SEWU = (-7.66436, 111.19030)         # 2025 120K, foot of the Cemoro Sewu trail
JUNCTION = (-7.66364, 111.18732)        # where the Tlogodringo approach meets the basecamps
POS5 = (-7.62985, 111.19804)            # top of the Cemoro Sewu trail (Pos 5 / Sendang Drajat)
SUMMIT = (-7.62702, 111.19446)          # Hargo Dumilah

FILES = {
    '7K': 'SLU2025-7KM.gpx',
    '15K': '15KM-SLU2023.gpx',
    '30K': 'SLU2025-30KM.gpx',
    '50K': 'SLU2025-50KM.gpx',
    '80K': 'SLU2025-80KM.gpx',
    '120K': 'SLU2025-120KM.gpx',
}

# One spec per 2026 gate, in order (see the gate lists in build_data.py). The 2025 80K/120K start
# loop runs via Beruk and misses Cemoro Wayang (0.6 km), so there it is placed by its KM.
ANCHORS = {
    '7K': [('start',), ('wpt', 'Nglurah'), ('end',)],
    '15K': [('start',), ('km',), ('pt', CEMORO_WAYANG), ('max',), ('end',)],
    '30K': [('start',), ('pt', CEMORO_WAYANG), ('km',), ('wpt', 'Tlogodringo'), ('wpt', 'Blumbang'),
            ('km',), ('wpt', 'Pancot'), ('end',)],
    '50K': [('start',), ('pt', CEMORO_WAYANG), ('km',), ('pt', BC_SEWU), ('pt', POS5), ('top', SUMMIT),
            ('wpt', 'Candi Cetho'), ('wpt', 'Segoro Gunung'), ('wpt', 'Madirda'), ('wpt', 'Pancot'), ('end',)],
    '80K': [('start',), ('km',), ('wpt', 'Wonorejo'), ('pt', BC_SEWU), ('pt', POS5),
            ('top', SUMMIT), ('wpt', 'Candi Cetho'), ('wpt', 'Sumbersari'), ('wpt', 'Segoro Gunung'),
            ('wpt', 'Madirda'), ('wpt', 'Pancot'), ('end',)],
    '120K': [('start',), ('km',), ('wpt', 'Wonorejo'), ('wpt', 'Wonomulyo'),
             ('wpt', 'Puntukdoro'), ('wpt', 'Singolangu'), ('time',), ('pt', POS5), ('pt', BC_SEWU),
             ('pt', POS5), ('top', SUMMIT), ('wpt', 'Candi Cetho'), ('wpt', 'Sumbersari'),
             ('wpt', 'Segoro Gunung'), ('wpt', 'Madirda'), ('wpt', 'Pancot'), ('end',)],
}

SOURCE = {
    '7K': 'GPX rute 7K SLU 2025',
    '15K': 'GPX rute 15K SLU 2023',
    '30K': 'GPX rute 30K SLU 2025',
    '50K': 'GPX rute 50K SLU 2025; tanjakan Cemoro Sewu dari GPX 120K SLU 2025',
    '80K': 'GPX rute 80K SLU 2025; tanjakan Cemoro Sewu dari GPX 120K SLU 2025',
    '120K': 'GPX rute 120K SLU 2025; bolak-balik Cemoro Sewu disusun dari ruas yang sama',
}

MAX_SNAP = 0.3  # km: a waypoint or known place must be this close to the track


def hav(a, b):
    r = 6371.0088
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def read_gpx(name):
    root = ET.parse(os.path.join(SRC, name)).getroot()
    pts = [(float(p.get('lat')), float(p.get('lon')), float(p.findtext(NS + 'ele') or 0))
           for p in root.iter(NS + 'trkpt')]
    wpts = {(w.findtext(NS + 'name') or '').strip(): (float(w.get('lat')), float(w.get('lon')))
            for w in root.findall(NS + 'wpt')}
    return pts, wpts


def cumulative(pts):
    km = [0.0]
    for i in range(1, len(pts)):
        km.append(km[-1] + hav(pts[i - 1], pts[i]))
    return km


def nearest(pts, at, lo=0, hi=None):
    """Index of the track point nearest to `at` among pts[lo:hi]."""
    hi = len(pts) if hi is None else hi
    return min(range(lo, hi), key=lambda i: hav(pts[i], at))


def window(pts, km, a, b):
    """Index range of the points between km a and km b."""
    lo = next(i for i, k in enumerate(km) if k >= a)
    hi = next((i for i, k in enumerate(km) if k > b), len(pts))
    return lo, hi


def connector(a, b, step=0.05):
    n = max(1, round(hav(a, b) / step))
    return [tuple(a[j] + (b[j] - a[j]) * s / n for j in range(3)) for s in range(1, n)]


def cemoro_sewu():
    """The Cemoro Sewu trail from the 2025 120K file: indices of Pos 5, BC and junction."""
    pts, _ = read_gpx(FILES['120K'])
    km = cumulative(pts)
    p5 = nearest(pts, POS5, *window(pts, km, 59, 62))
    bc = nearest(pts, BC_SEWU, *window(pts, km, 64.5, 66))
    jn = nearest(pts, JUNCTION, *window(pts, km, 65.5, 66.6))
    top = nearest(pts, SUMMIT, *window(pts, km, 73, 76))
    return pts, p5, bc, jn, top


def splice_up(cat, jwin, swin):
    """2025 50K/80K track with the Cemoro Kandang climb replaced by Cemoro Sewu."""
    pts, wpts = read_gpx(FILES[cat])
    km = cumulative(pts)
    j = nearest(pts, JUNCTION, *window(pts, km, *jwin))
    s = nearest(pts, SUMMIT, *window(pts, km, *swin))
    big, p5, _, jn, _ = cemoro_sewu()
    up = big[p5:jn + 1][::-1]  # junction -> BC -> Pos 5
    track = pts[:j + 1] + up + connector(up[-1], pts[s]) + pts[s:]
    return track, wpts


def build_120k():
    big, wpts = read_gpx(FILES['120K'])
    _, p5, bc, _, top = cemoro_sewu()
    down = big[p5:bc + 1]
    return big[:bc + 1] + down[::-1][1:] + connector(big[p5], big[top]) + big[top:], wpts


def track_for(cat):
    if cat == '50K':
        return splice_up(cat, (14.5, 16.5), (22.5, 25))
    if cat == '80K':
        return splice_up(cat, (28, 31), (37, 39))
    if cat == '120K':
        return build_120k()
    return read_gpx(FILES[cat])


def simplify(pts, km, tol=0.006):
    """Douglas-Peucker on a local flat projection (tol in km); keeps the original km."""
    lat0 = math.radians(pts[0][0])
    xy = [(math.radians(p[1]) * 6371.0088 * math.cos(lat0), math.radians(p[0]) * 6371.0088) for p in pts]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = xy[a], xy[b]
        dx, dy = x2 - x1, y2 - y1
        L = math.hypot(dx, dy)
        best, bi = 0.0, -1
        for i in range(a + 1, b):
            x, y = xy[i]
            d = abs(dy * (x - x1) - dx * (y - y1)) / L if L else math.hypot(x - x1, y - y1)
            # also keep elevation shape: a 15 m elevation miss counts like a 6 m position miss
            if b > a:
                t = (km[i] - km[a]) / ((km[b] - km[a]) or 1)
                d = max(d, abs(pts[i][2] - (pts[a][2] + t * (pts[b][2] - pts[a][2]))) / 15 * tol)
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [i for i in range(len(pts)) if keep[i]]


def median_times(cat):
    with open(os.path.join(DATA, f'{cat}.json'), encoding='utf-8') as fh:
        race = json.load(fh)
    fin = [r[3] for r in race['runners'] if r[2] == 'F']
    out = []
    for i in range(len(race['gates'])):
        xs = [t[i] for t in fin if t[i] is not None]
        out.append(statistics.median(xs) if xs else None)
    return race['gates'], out


def place(cat, pts, km, wpts):
    gates, med = median_times(cat)
    specs = ANCHORS[cat]
    assert len(specs) == len(gates), cat
    at = [None] * len(specs)
    how = [s[0] for s in specs]
    lo = 0
    # Pass 1: gates fixed by geography, searched in route order.
    for i, s in enumerate(specs):
        if s[0] == 'start':
            at[i], lo = 0, 0
        elif s[0] == 'end':
            at[i] = len(pts) - 1
        elif s[0] in ('wpt', 'pt', 'top'):
            if s[0] == 'wpt':
                name = next(n for n in wpts if s[1].lower() in n.lower())
                target = wpts[name]
            else:
                target = s[1]
            # search forward from the previous anchor, up to 25 km ahead
            hi = next((j for j in range(lo, len(km)) if km[j] > km[lo] + 25), len(km))
            j = nearest(pts, target, lo + 1, hi)
            d = hav(pts[j], target)
            assert d < MAX_SNAP, f'{cat} gate {i} {gates[i]["name"]}: {d:.2f} km from track'
            if s[0] == 'top':  # the highest point within 200 m along the track
                j = max((k for k in range(lo + 1, hi) if abs(km[k] - km[j]) < 0.2), key=lambda k: pts[k][2])
            at[i], lo = j, j
    fixed = [i for i in range(len(at)) if at[i] is not None]

    def between(i):
        a = max(j for j in fixed if j < i)
        b = min(j for j in fixed if j > i)
        return a, b

    # Pass 2: the rest, between their fixed neighbours.
    for i, s in enumerate(specs):
        if at[i] is not None:
            continue
        a, b = between(i)
        if s[0] == 'max':
            at[i] = max(range(at[a] + 1, at[b]), key=lambda j: pts[j][2])
            continue
        ka, kb, k = gates[a]['km'], gates[b]['km'], gates[i]['km']
        if s[0] == 'km' and None not in (ka, kb, k):
            f = (k - ka) / (kb - ka)
        else:
            how[i] = 'time'
            f = (med[i] - med[a]) / (med[b] - med[a])
        x = km[at[a]] + f * (km[at[b]] - km[at[a]])
        at[i] = min(range(at[a] + 1, at[b]), key=lambda j: abs(km[j] - x))
    assert all(at[i] < at[i + 1] for i in range(len(at) - 1)), (cat, at)
    return at, how


def build(cat):
    pts, wpts = track_for(cat)
    # drop consecutive duplicates (splices)
    pts = [p for i, p in enumerate(pts) if i == 0 or hav(p, pts[i - 1]) > 0.0005]
    km = cumulative(pts)
    at, how = place(cat, pts, km, wpts)
    keep = sorted(set(simplify(pts, km)) | set(at))
    idx = {j: n for n, j in enumerate(keep)}
    gates, _ = median_times(cat)
    out = {
        'cat': cat,
        'source': SOURCE[cat],
        'lat': [round(pts[j][0], 5) for j in keep],
        'lon': [round(pts[j][1], 5) for j in keep],
        'ele': [round(pts[j][2]) for j in keep],
        'km': [round(km[j], 3) for j in keep],
        'gates': [idx[j] for j in at],
    }
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, f'{cat}.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, separators=(',', ':'))
    up = sum(max(0, pts[j + 1][2] - pts[j][2]) for j in range(len(pts) - 1))
    print(f'{cat:5s} {km[-1]:6.2f} km  +{up:5.0f} m  {len(pts):5d} -> {len(keep):4d} pts')
    for g, j, h in zip(gates, at, how):
        off = '' if g['km'] is None else f'{km[j] - g["km"]:+5.1f}'
        print(f'      {g["name"]:18s} official {g["km"] if g["km"] is not None else "-":>5}  '
              f'track {km[j]:6.1f} {off:>6}  {pts[j][2]:5.0f} m  [{h}]')


if __name__ == '__main__':
    for cat in FILES:
        build(cat)
