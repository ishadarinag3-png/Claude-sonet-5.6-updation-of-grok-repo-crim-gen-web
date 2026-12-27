import {getDocsFromServer,query,startAfter,type Query,type QueryDocumentSnapshot} from 'firebase/firestore';

/** Fail explicitly rather than treating a cache, failed page or budget ceiling as a complete archive. */
export async function readPages(base:Query,size:number,maxPages=20,timeoutMs=30_000){
  if(!base||typeof base!=='object'||Array.isArray(base)||!Number.isInteger(size)||size<1||size>100||!Number.isInteger(maxPages)||maxPages<1||maxPages>40||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>120_000)throw new Error('Invalid read budget');
  const docs:QueryDocumentSnapshot[]=[];
  const seenIds=new Set<string>();
  let cursor=base;
  for(let pageNumber=0;pageNumber<maxPages;pageNumber++){
    // A hung page fetch must fail as completeness-unknown, not hang the
    // caller forever; the timer is always cleared so it cannot leak or
    // keep a Node process alive after the page settles.
    let timer:ReturnType<typeof setTimeout>|undefined;
    const page=await Promise.race([
      getDocsFromServer(cursor),
      new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>reject(new Error('Firestore page read timed out; result completeness is unknown.')),timeoutMs);
        (timer as {unref?:()=>void}).unref?.();
      }),
    ]).finally(()=>clearTimeout(timer));
    // Snapshot each page field once and refuse malformed pages: a size/docs
    // mismatch, an oversized page, or blank/duplicate ids (cursor not
    // advancing) must never be reported as a complete archive.
    let pageDocs:unknown;
    let pageSize:unknown;
    try{
      pageDocs=page?.docs;
      pageSize=page?.size;
    }catch{
      throw new Error('Malformed Firestore page; result completeness is unknown.');
    }
    if(!Array.isArray(pageDocs)||!Number.isInteger(pageSize)||pageSize!==pageDocs.length||pageDocs.length>size){
      throw new Error('Malformed Firestore page; result completeness is unknown.');
    }
    for(const doc of pageDocs){
      let id:unknown;
      try{id=doc?.id;}catch{id=undefined;}
      if(!doc||typeof doc!=='object'||typeof id!=='string'||!id.trim()||seenIds.has(id)){
        throw new Error('Malformed Firestore page (blank or duplicate document id); result completeness is unknown.');
      }
      seenIds.add(id);
      docs.push(doc as QueryDocumentSnapshot);
    }
    if(pageDocs.length<size) return docs;
    cursor=query(base,startAfter(pageDocs[pageDocs.length-1] as QueryDocumentSnapshot));
  }
  throw new Error('Archive exceeds the safe page budget. An indexed server search is required; result completeness is unknown.');
}
