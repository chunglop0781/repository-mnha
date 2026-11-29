# Oracle cho test/compiler/sql.js: chạy từng câu lệnh bằng sqlite3 thật của Python.
# stdin: JSON [[stmt, ...], ...]  →  stdout: JSON [[{err|cols,rows|ok}, ...], ...]
import sqlite3, sys, json

cases = json.load(sys.stdin)
out = []

def tag(v):
    if v is None:
        return ['n', None]
    if isinstance(v, float):
        if v != v or abs(v) == float('inf'):
            return ['r', repr(v)]
        return ['r', v]
    if isinstance(v, int):
        return ['i', v]
    if isinstance(v, str):
        return ['s', v]
    return ['s', repr(v)]

for case in cases:
    d = sqlite3.connect(':memory:')
    d.isolation_level = None
    res = []
    for s in case:
        try:
            cur = d.execute(s)
            if cur.description:
                res.append({
                    'cols': [c[0] for c in cur.description],
                    'rows': [[tag(v) for v in r] for r in cur.fetchall()]
                })
            else:
                res.append({'ok': True})
        except Exception as e:
            res.append({'err': str(e)})
    out.append(res)

json.dump(out, sys.stdout)
