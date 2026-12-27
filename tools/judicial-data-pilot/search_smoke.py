#!/usr/bin/env python3
"""Pilot search smoke check. Fail-closed: unknown arguments refuse, the
pilot DB is opened read-only (a missing DB is an error, never silently
created empty), any query failure exits non-zero, and so does a run
where an expected query finds nothing (or the no-evidence query finds
something): a smoke check over an empty/broken index must not exit 0
or write a report that could be mistaken for evidence."""
import json, sqlite3, sys
from pathlib import Path
if len(sys.argv) > 1:
    print('unknown argument (value not echoed; usage: search_smoke.py)', file=sys.stderr)
    sys.exit(2)
ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / 'data/processed/pilot-search.sqlite'
if not DB_PATH.is_file():
    print(f'pilot search DB missing: {DB_PATH}', file=sys.stderr)
    sys.exit(1)
db = sqlite3.connect(f'file:{DB_PATH}?mode=ro', uri=True)
queries = {
 'bail': 'bail AND anticipatory', 'quashing': 'quashing AND FIR', 'ndps': 'NDPS AND bail',
 'cheque': 'cheque AND dishonour', 'injunction': 'temporary AND injunction',
 'exact_citation': '"1 S.C.R. 81"', 'no_evidence': 'zqxjkvb AND nonexistentdoctrine'}
out = {}
for name, q in queries.items():
    try:
        rows = db.execute("select judgment_id,title,citation,authentication_level,source_url,substr(chunk_text,1,240),bm25(chunks) from chunks where chunks match ? order by bm25(chunks) limit 3", (q,)).fetchall()
    except Exception as e:
        print(f'search smoke query {name} failed: {type(e).__name__}: {e}', file=sys.stderr)
        sys.exit(1)
    out[name] = {'query': q, 'hits': len(rows), 'abstain': len(rows) == 0, 'top': rows}
failed = [name for name, r in out.items()
          if (r['hits'] == 0) != (name == 'no_evidence')]
if failed:
    print(f"search smoke failed: unexpected hit counts for {', '.join(sorted(failed))} "
          f"(expected queries must hit, no_evidence must abstain); no report written",
          file=sys.stderr)
    sys.exit(1)
print(json.dumps(out, indent=2, ensure_ascii=False))
(ROOT / 'data/processed/search-smoke.json').write_text(json.dumps(out, indent=2, ensure_ascii=False))
