#!/usr/bin/env python3
import concurrent.futures, hashlib, io, json, os, re, sqlite3, sys, threading
if len(sys.argv)>1: print('unknown argument (value not echoed; usage: ingest_phhc.py)',file=sys.stderr); sys.exit(2)
from pathlib import Path
import duckdb, requests
from pypdf import PdfReader
ROOT=Path(__file__).resolve().parents[1]; OUT=ROOT/'data/processed'; PDFDIR=ROOT/'data/raw/phhc-pdfs'; PDFDIR.mkdir(parents=True,exist_ok=True)
PRIVACY=re.compile(r'\b(POCSO|juvenile|minor victim|victim.{0,30}rape|sexual offence|in[- ]camera|sealed cover|identity.{0,30}(?:not|shall not).{0,20}disclos)',re.I)
def clean(t): return re.sub(r'[ \t]+',' ',re.sub(r'\n{3,}','\n\n',t or '')).strip()
MAX_PDF_BYTES=64*1024*1024
def fetch(row):
    name=Path(str(row['pdf_link'])).name
    # Manifest-supplied name must be a plain PDF filename: no traversal,
    # no query/fragment smuggling into the URL or the local path.
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*\.pdf',name) or '..' in name:
        raise ValueError('refusing malformed pdf_link filename (value not echoed)')
    dest=PDFDIR/name
    if dest.is_symlink(): raise ValueError('refusing symlinked PDF destination')
    url=f"https://indian-high-court-judgments.s3.amazonaws.com/data/pdf/year=2025/court=3_22/bench=phhc/{name}"
    if not dest.exists() or dest.stat().st_size<1000:
        # Streamed, size-capped download: an unbounded body must not
        # fill memory/disk; write via temp file so a failed fetch never
        # leaves a partial PDF that later runs treat as cached.
        tmp=dest.with_name(dest.name+f'.tmp-{os.getpid()}-{threading.get_ident()}')
        try:
            with requests.get(url,timeout=60,stream=True) as r:
                r.raise_for_status(); total=0
                with open(tmp,'xb') as f:
                    for chunk in r.iter_content(chunk_size=1024*256):
                        total+=len(chunk)
                        if total>MAX_PDF_BYTES: raise ValueError('PDF over size cap')
                        f.write(chunk)
            tmp.replace(dest)
        except BaseException:
            tmp.unlink(missing_ok=True); raise
    elif dest.stat().st_size>MAX_PDF_BYTES:
        raise ValueError('cached PDF over size cap')
    return row,url,dest
con=duckdb.connect(); _manifest=str(OUT/'phhc-2025-relevant-manifest.parquet').replace("'","''"); rows=con.execute(f"select * from read_parquet('{_manifest}')").fetchdf().to_dict('records')
if not rows:
    # Fail closed: an empty manifest must not rewrite the registry,
    # delete existing PHHC pilot rows and exit 0.
    print('ingest_phhc: manifest is empty; registry/DB left untouched',file=sys.stderr)
    sys.exit(1)
stats={'manifest':len(rows),'fetched':0,'extracted':0,'quarantined':0,'privacy_flagged':0,'duplicates':0,'chunks':0,'chars':0,'bytes':0,'errors':0}
seen=set(); records=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
    futs=[ex.submit(fetch,r) for r in rows]
    for fut in concurrent.futures.as_completed(futs):
        try: row,url,dest=fut.result()
        except Exception: stats['errors']+=1; continue
        data=dest.read_bytes(); digest=hashlib.sha256(data).hexdigest(); stats['fetched']+=1; stats['bytes']+=len(data)
        reasons=[]
        if not data.startswith(b'%PDF'): reasons.append('invalid_pdf_magic')
        if digest in seen: reasons.append('duplicate_sha256'); stats['duplicates']+=1
        seen.add(digest); text=''; pages=0
        if not reasons:
            try:
                reader=PdfReader(io.BytesIO(data)); pages=len(reader.pages); text=clean('\n\n'.join((p.extract_text() or '') for p in reader.pages))
                if len(text)<300: reasons.append('insufficient_extracted_text')
                else: stats['extracted']+=1
            except Exception as e: reasons.append(f'extract_error:{type(e).__name__}')
        if text and PRIVACY.search(text[:20000]): reasons.append('privacy_review'); stats['privacy_flagged']+=1
        level='D' if reasons else 'B'
        if reasons: stats['quarantined']+=1
        chunks=[clean(text[i:i+3200]) for i in range(0,len(text),3000) if len(clean(text[i:i+3200]))>80] if level=='B' else []
        stats['chunks']+=len(chunks); stats['chars']+=len(text)
        records.append({'judgment_id':f"PHHC-{row['cnr']}",'court':'Punjab and Haryana High Court','title':row['title'],'citation':None,'cnr':row['cnr'],'decision_date':str(row['decision_date']),'judge':row['judge'],'disposal_nature':row['disposal_nature'],'source_dataset':'vanga/indian-high-court-judgments','source_url':url,'official_source_url':None,'authentication_level':level,'quarantine_reasons':reasons,'sha256':digest,'pdf_bytes':len(data),'pages':pages,'text_chars':len(text),'chunks':chunks,'attribution':'Source: eCourts/PHHC via Dattam Labs AWS Open Data (CC-BY-4.0 compilation); not court-certified.'})
if stats['errors']:
    # Fail closed: a partial fetch must not delete/rewrite pilot rows
    # or exit 0 as if the manifest was fully ingested.
    print(json.dumps(stats,indent=2),file=sys.stderr)
    print(f"ingest_phhc: {stats['errors']} fetch error(s); registry/DB left untouched",file=sys.stderr)
    sys.exit(1)
publishable=sum(r['authentication_level']=='B' for r in records)
if publishable==0:
    # Fail closed: every record quarantined (or none fetched) must not
    # replace the registry / delete PHHC search rows and exit 0.
    print(json.dumps(stats,indent=2),file=sys.stderr)
    print('ingest_phhc: zero publishable records; registry/DB left untouched',file=sys.stderr)
    sys.exit(1)
with open(OUT/'phhc-2025-registry.jsonl','w') as f:
    for r in records: f.write(json.dumps({k:v for k,v in r.items() if k!='chunks'},ensure_ascii=False)+'\n')
sq=sqlite3.connect(OUT/'pilot-search.sqlite')
sq.execute("delete from chunks where judgment_id like 'PHHC-%'")
for r in records:
    for c in r['chunks']: sq.execute('insert into chunks values (?,?,?,?,?,?,?,?)',(r['judgment_id'],r['title'],r['citation'],r['court'],r['decision_date'],r['authentication_level'],r['source_url'],c))
sq.commit(); sq.close()
stats['publishable_level_b']=sum(r['authentication_level']=='B' for r in records)
(OUT/'phhc-pilot-stats.json').write_text(json.dumps(stats,indent=2)); print(json.dumps(stats,indent=2))
