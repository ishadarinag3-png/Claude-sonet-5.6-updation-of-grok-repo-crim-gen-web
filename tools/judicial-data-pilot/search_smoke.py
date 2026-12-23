#!/usr/bin/env python3
import json, sqlite3
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
db=sqlite3.connect(ROOT/'data/processed/pilot-search.sqlite')
queries={
 'bail':'bail AND anticipatory','quashing':'quashing AND FIR','ndps':'NDPS AND bail',
 'cheque':'cheque AND dishonour','injunction':'temporary AND injunction',
 'exact_citation':'"1 S.C.R. 81"','no_evidence':'zqxjkvb AND nonexistentdoctrine'}
out={}
for name,q in queries.items():
    try:
        rows=db.execute("select judgment_id,title,citation,authentication_level,source_url,substr(chunk_text,1,240),bm25(chunks) from chunks where chunks match ? order by bm25(chunks) limit 3",(q,)).fetchall()
    except Exception as e: rows=[('ERROR',str(e))]
    out[name]={'query':q,'hits':len(rows),'abstain':len(rows)==0,'top':rows}
print(json.dumps(out,indent=2,ensure_ascii=False))
(ROOT/'data/processed/search-smoke.json').write_text(json.dumps(out,indent=2,ensure_ascii=False))
