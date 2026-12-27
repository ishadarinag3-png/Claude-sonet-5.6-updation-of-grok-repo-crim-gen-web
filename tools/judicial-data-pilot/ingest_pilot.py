#!/usr/bin/env python3
"""Bounded, source-traceable pilot ingestion.

SC 2025 English PDFs (vanga/Dattam S3, CC-BY-4.0 compilation) + PHHC 2025
metadata manifest. Records are Level B until matched to an official source.
Level D (invalid/duplicate/privacy-flagged) is quarantined from search.
"""
import hashlib, io, json, os, re, sqlite3, sys, tarfile
if len(sys.argv)>1: print('unknown argument (value not echoed; usage: ingest_pilot.py)',file=sys.stderr); sys.exit(2)
from pathlib import Path
import duckdb
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
RAW, OUT = ROOT/'data/raw', ROOT/'data/processed'
OUT.mkdir(parents=True, exist_ok=True)
PRIVACY = re.compile(r'\b(POCSO|juvenile|minor victim|victim.{0,30}rape|sexual offence|in[- ]camera|sealed cover|identity.{0,30}(?:not|shall not).{0,20}disclos)', re.I)
PARA = re.compile(r'\n\s*(?=(?:\d{1,3}\.\s|[A-Z][A-Z ]{4,}\n))')

def sha(b): return hashlib.sha256(b).hexdigest()
def clean(t): return re.sub(r'[ \t]+',' ',re.sub(r'\n{3,}','\n\n',t or '')).strip()
def chunks(text, max_chars=3200):
    parts=[clean(p) for p in PARA.split(text) if len(clean(p))>80]
    if not parts: parts=[clean(text[i:i+max_chars]) for i in range(0,len(text),max_chars)]
    out=[]; buf=''
    for p in parts:
        if len(buf)+len(p)+2>max_chars and buf: out.append(buf); buf=p
        else: buf=(buf+'\n\n'+p).strip()
        while len(buf)>max_chars: out.append(buf[:max_chars]); buf=buf[max_chars:]
    if buf: out.append(buf)
    return [c for c in out if len(c)>80]

con=duckdb.connect()
sc=con.execute("select * from read_parquet('"+str(RAW/'sc-2025-metadata.parquet').replace("'","''")+"')").fetchdf().to_dict('records')
by_path={r['path']:r for r in sc}
records=[]; seen_hash=set(); seen_cnr=set(); stats={'pdfs':0,'matched_metadata':0,'extracted':0,'quarantined':0,'duplicates':0,'privacy_flagged':0,'chunks':0,'chars':0}
with tarfile.open(RAW/'sc-2025-english.tar') as tar:
    for m in tar.getmembers():
        if not m.isfile() or not m.name.endswith('.pdf'): continue
        stats['pdfs']+=1
        if m.size>64*1024*1024:
            # Bounded member read: an oversized/tar-bomb member is
            # quarantined from its header size, never read into memory.
            stats['quarantined']+=1
            records.append({'judgment_id':f"SC-{m.name.removesuffix('_EN.pdf')}",'court':'Supreme Court of India','title':None,'citation':None,'cnr':None,'case_id':None,'decision_date':None,'judge':None,'author_judge':None,'disposal_nature':None,'source_dataset':'vanga/indian-supreme-court-judgments','source_url':None,'official_source_url':None,'authentication_level':'D','quarantine_reasons':['oversized_pdf_member'],'sha256':None,'pdf_bytes':m.size,'pages':0,'text_chars':0,'chunks':[],'attribution':'Source: eCourts/eSCR via Dattam Labs AWS Open Data (CC-BY-4.0 compilation); not court-certified.'})
            continue
        extracted=tar.extractfile(m)
        if extracted is None:
            # Quarantine with a registry record, like the oversized
            # member above: a silently dropped PDF would make the
            # registry disagree with the quarantined count.
            stats['quarantined']+=1
            records.append({'judgment_id':f"SC-{m.name.removesuffix('_EN.pdf')}",'court':'Supreme Court of India','title':None,'citation':None,'cnr':None,'case_id':None,'decision_date':None,'judge':None,'author_judge':None,'disposal_nature':None,'source_dataset':'vanga/indian-supreme-court-judgments','source_url':None,'official_source_url':None,'authentication_level':'D','quarantine_reasons':['unreadable_tar_member'],'sha256':None,'pdf_bytes':m.size,'pages':0,'text_chars':0,'chunks':[],'attribution':'Source: eCourts/eSCR via Dattam Labs AWS Open Data (CC-BY-4.0 compilation); not court-certified.'})
            continue
        data=extracted.read(64*1024*1024+1); digest=sha(data)
        key=m.name.removesuffix('_EN.pdf'); meta=by_path.get(key)
        if meta: stats['matched_metadata']+=1
        cnr=(meta or {}).get('cnr')
        reasons=[]
        if not data.startswith(b'%PDF'): reasons.append('invalid_pdf_magic')
        if digest in seen_hash: reasons.append('duplicate_sha256'); stats['duplicates']+=1
        if cnr and cnr in seen_cnr: reasons.append('duplicate_cnr')
        seen_hash.add(digest); 
        if cnr: seen_cnr.add(cnr)
        text=''; pages=0
        if not reasons:
            try:
                reader=PdfReader(io.BytesIO(data)); pages=len(reader.pages)
                text=clean('\n\n'.join((p.extract_text() or '') for p in reader.pages))
                if len(text)<500: reasons.append('insufficient_extracted_text')
                else: stats['extracted']+=1
            except Exception as e: reasons.append(f'extract_error:{type(e).__name__}')
        if text and PRIVACY.search(text[:20000]): reasons.append('privacy_review'); stats['privacy_flagged']+=1
        level='D' if reasons else 'B'
        if reasons: stats['quarantined']+=1
        cs=chunks(text) if level!='D' else []
        stats['chunks']+=len(cs); stats['chars']+=len(text)
        records.append({
            'judgment_id':f"SC-{(meta or {}).get('cnr') or key}",'court':'Supreme Court of India',
            'title':(meta or {}).get('title'),'citation':(meta or {}).get('citation'),'cnr':cnr,
            'case_id':(meta or {}).get('case_id'),'decision_date':(meta or {}).get('decision_date'),
            'judge':(meta or {}).get('judge'),'author_judge':(meta or {}).get('author_judge'),
            'disposal_nature':(meta or {}).get('disposal_nature'),'source_dataset':'vanga/indian-supreme-court-judgments',
            'source_url':f"https://indian-supreme-court-judgments.s3.amazonaws.com/data/pdf/year=2025/english/{m.name}",
            'official_source_url':None,'authentication_level':level,'quarantine_reasons':reasons,
            'sha256':digest,'pdf_bytes':len(data),'pages':pages,'text_chars':len(text),'chunks':cs,
            'attribution':'Source: eCourts/eSCR via Dattam Labs AWS Open Data (CC-BY-4.0 compilation); not court-certified.'})

publishable=sum(r['authentication_level']=='B' for r in records)
if stats['pdfs']==0 or not sc or publishable==0:
    # Fail closed: an empty tar/metadata set, or a run where every
    # record quarantined, must not overwrite the registry/search DB
    # with an empty index and exit 0 as if ingestion succeeded.
    print(json.dumps(stats,indent=2),file=sys.stderr)
    print(f"ingest_pilot: pdfs={stats['pdfs']} metadata_rows={len(sc)} publishable={publishable}; registry/DB left untouched",file=sys.stderr)
    sys.exit(1)

# PHHC relevant metadata manifest (metadata-first; PDFs not yet fetched)
phhc_parquet=str(RAW/'phhc-2025-metadata.parquet').replace("'","''")
phhc_total=con.execute(f"select count(*) from read_parquet('{phhc_parquet}')").fetchone()[0]
ph=con.execute(f"""
select title,description,judge,pdf_link,cnr,decision_date,disposal_nature
from read_parquet('{phhc_parquet}')
where lower(coalesce(title,'')||' '||coalesce(description,'')) similar to '%(bail|quash|ndps|cheque|injunction|specific performance|execution|revision|superdari|proclamation)%'
order by decision_date desc limit 1000""").fetchdf()
if phhc_total==0:
    print('ingest_pilot: PHHC metadata parquet is empty; manifest/registry/DB left untouched',file=sys.stderr)
    sys.exit(1)
ph.to_parquet(OUT/'phhc-2025-relevant-manifest.parquet',index=False)

with open(OUT/'sc-2025-registry.jsonl','w') as f:
    for r in records: f.write(json.dumps({k:v for k,v in r.items() if k!='chunks'},ensure_ascii=False)+'\n')
# Search index: SQLite FTS5 BM25 over publishable (non-D) chunks only
db=OUT/'pilot-search.sqlite'; db_tmp=OUT/f'.pilot-search.sqlite.tmp-{os.getpid()}'; db_tmp.unlink(missing_ok=True)
sq=sqlite3.connect(db_tmp); sq.execute('create virtual table chunks using fts5(judgment_id,title,citation,court,decision_date,authentication_level,source_url,chunk_text)')
for r in records:
    for c in r['chunks']:
        sq.execute('insert into chunks values (?,?,?,?,?,?,?,?)',(r['judgment_id'],r['title'],r['citation'],r['court'],r['decision_date'],r['authentication_level'],r['source_url'],c))
sq.commit(); sq.close(); db_tmp.replace(db)
stats.update({'sc_metadata_rows':len(sc),'phhc_metadata_rows':int(phhc_total),'phhc_manifest_rows':len(ph),
 'publishable_level_b':sum(r['authentication_level']=='B' for r in records),'level_a':0,'level_c':0,'level_d':stats['quarantined']})
(OUT/'pilot-stats.json').write_text(json.dumps(stats,indent=2))
print(json.dumps(stats,indent=2))
