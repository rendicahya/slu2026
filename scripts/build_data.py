"""Build the compact race snapshots served by the app (public/data/<CAT>.json).
Participant names are included with the organizer's permission.

Usage:
    python -I scripts/build_data.py [--fetch]

Raw API pages are cached in .cache/raw/<CAT>/p<N>.json. With --fetch, missing pages
are downloaded from the live-results API (one request per second). Without it, only
the cache is used.

Cleaning (same rules as the written analyses):
  * Sweeper entries are dropped; Open entries without any record count as DNS.
  * Times are seconds since the gun. Start scans more than 60 s before the gun are dropped.
  * 50K/80K: a "POS 5" scan with BC missing and >100 min to the summit is the BC scan.
  * Non-finishers: scans after a jump of more than one checkpoint are evacuation scans
    and dropped (walk the route, allow at most one missing gate in a row).
  * A scan earlier than the previous kept scan on the route is dropped.
"""
import glob
import json
import os
import sys
import time
import urllib.request
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, '.cache', 'raw')
OUT = os.path.join(ROOT, 'public', 'data')
API = 'https://sts.siksorogo.com/api/v1/live-results/SLU2026/categories/{cat}?page={page}&per_page=100'

# Per category: short names and KM (None = not published). "approx" KMs are estimates
# from neighbouring routes and are shown with a "≈" in the app.
# COT values are inferred from the data (last official finisher / first Over-COT),
# in seconds after the gun, per gender.
CATS = {
    '7K': dict(
        short=['Start', 'Nglurah', 'Finish'], km=[0, 4, 7], cot=None),
    '15K': dict(
        short=['Start', 'Pleseran', 'Cemoro Wayang', 'Puncak Mitis', 'Finish'],
        km=[0, 4.7, 7.6, 9.8, 15], cot={'m': 6 * 3600, 'f': 6 * 3600}),
    '30K': dict(
        short=['Start', 'Cemoro Wayang', 'Pipa Laverpool', 'Tlogodringo', 'Blumbang',
               'Puncak Pancot', 'WS Pancot', 'Finish'],
        km=[0, 7.6, 9.8, None, 19.5, 23.6, 27, 30], cot={'m': 10 * 3600, 'f': 10 * 3600}),
    '50K': dict(
        short=['Start', 'Cemoro Wayang', 'Pipa Laverpool', 'BC Cemoro Sewu', 'Pos 5',
               'Puncak Lawu', 'Candi Cetho', 'Segoro Gunung', 'Madirda', 'WS Pancot', 'Finish'],
        km=[0, 6.4, 9.8, None, 21.4, 22.5, 31.4, 37.6, 43.4, 47.5, 50],
        cot={'m': 16 * 3600, 'f': 17 * 3600}, mistag=(4, 3, 5)),
    '80K': dict(
        short=['Start', 'Cemoro Wayang', 'Wonorejo', 'BC Cemoro Sewu', 'Pos 5', 'Puncak Lawu',
               'Candi Cetho', 'Sumbersari', 'Segoro Gunung', 'Madirda', 'Pancot', 'Finish'],
        km=[0, 6.4, 17.3, 29.9, 31.4, 32.5, None, 53.5, 65, 70.6, 74.6, 80],
        cot={'m': 23 * 3600, 'f': 24 * 3600}, mistag=(4, 3, 5)),
    '120K': dict(
        short=['Start', 'Cemoro Wayang', 'Wonorejo', 'Wonomulyo', 'Puntukdoro', 'Singolangu',
               'Pos 3 Singolangu', 'Pos 5 (turun)', 'BC Cemoro Sewu', 'Pos 5 (naik)', 'Puncak Lawu',
               'Candi Cetho', 'Sumbersari', 'Segoro Gunung', 'Madirda', 'Pancot', 'Finish'],
        km=[0, 6.4, 17.3, 29.7, 42.1, 52.2, 61.1, None, 66.4, None, 72.4, 81.6, 93.2, 104.5,
            110.1, 114.1, 120],
        cot={'m': 35 * 3600, 'f': 35 * 3600}),
}
STATUS = {'Finish': 'F', 'DNF': 'D', 'Over-COT': 'O', 'Run': 'R', None: 'R'}


def clean_name(s):
    """Collapse spacing and fix shouting/lowercase words: 'putra  JULIO' -> 'Putra Julio'.
    Words typed in mixed case (McD, S.Pd) are kept as entered."""
    words = (s or '').split()
    return ' '.join('-'.join(p[:1].upper() + p[1:].lower() for p in w.split('-'))
                    if w.isupper() or w.islower() else w for w in words)


def ts(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp() if s else None


def fetch(cat):
    d = os.path.join(CACHE, cat)
    os.makedirs(d, exist_ok=True)
    page, last = 1, 1
    while page <= last:
        f = os.path.join(d, f'p{page}.json')
        if not os.path.exists(f):
            req = urllib.request.Request(API.format(cat=cat, page=page),
                                         headers={'User-Agent': 'slu2026-snapshot'})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
            json.loads(body)
            with open(f, 'wb') as fh:
                fh.write(body)
            time.sleep(1)
        with open(f, encoding='utf-8') as fh:
            last = json.load(fh)['pagination']['last_page']
        page += 1


def load(cat):
    parts, meta = {}, None
    for f in sorted(glob.glob(os.path.join(CACHE, cat, 'p*.json'))):
        with open(f, encoding='utf-8') as fh:
            j = json.load(fh)
        meta = meta or j
        for p in j['participants']:
            parts[p['id']] = p
    if meta is None:
        sys.exit(f'no cached pages for {cat}; run with --fetch')
    return meta, list(parts.values())


def build(cat):
    cfg = CATS[cat]
    meta, ps = load(cat)
    gates = [g['id'] for g in meta['gates']]
    assert len(gates) == len(cfg['short']) == len(cfg['km']), cat
    gun = ts(meta['gun_time'])
    runners, dns, fixes = [], {'m': 0, 'f': 0}, 0
    for p in ps:
        if p['subcategory']['name'] != 'Open':
            continue
        t = [None] * len(gates)
        for k, v in p['records'].items():
            t[gates.index(int(k))] = ts(v['recorded_at']) - gun
        if t[0] is not None and t[0] < -60:
            t[0] = None
        if 'mistag' in cfg:
            pos5, bc, pun = cfg['mistag']
            if t[pos5] is not None and t[bc] is None and t[pun] is not None and t[pun] - t[pos5] > 6000:
                t[bc], t[pos5] = t[pos5], None
                fixes += 1
        status = STATUS[p['status']]
        if status != 'F':
            last = 0
            for i in range(len(t)):
                if t[i] is not None and i - last <= 2:
                    last = i
            t = [x if i <= last else None for i, x in enumerate(t)]
        prev = None
        for i, x in enumerate(t):
            if x is None:
                continue
            if prev is not None and x < prev:
                t[i] = None
            else:
                prev = x
        if all(x is None for x in t):
            dns[p['gender']] += 1
            continue
        if status == 'F' and t[-1] is None:
            status = 'R'
        runners.append([p['bib'], 1 if p['gender'] == 'f' else 0, status,
                        [None if x is None else round(x) for x in t], clean_name(p['name'])])
    runners.sort(key=lambda r: (r[2] != 'F', r[3][-1] if r[3][-1] is not None else 0))
    out = {
        'cat': cat,
        'distance': meta['distance'],
        'gun': meta['gun_time'],
        'updated': meta['last_updated'],
        'gates': [{'name': n, 'km': k} for n, k in zip(cfg['short'], cfg['km'])],
        'cot': cfg['cot'],
        'dns': dns,
        'runners': runners,
    }
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, f'{cat}.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, separators=(',', ':'), ensure_ascii=False)
    fin = sum(r[2] == 'F' for r in runners)
    print(f'{cat:5s} starters {len(runners):5d}  finish {fin:5d}  dns {sum(dns.values()):4d}  mistag {fixes}')


if __name__ == '__main__':
    for cat in CATS:
        if '--fetch' in sys.argv:
            fetch(cat)
        build(cat)
