const ALLOWED=/^ADV(?:20|2[1-9]|30)\.(?:0[1-9]|10)$/;
// Storage is caller-controlled: bound raw text/array before parsing so a
// corrupt or hostile value cannot force an unbounded JSON parse/scan.
// Legitimate progress holds at most 110 distinct allowed ids.
const MAX_RAW_CHARS=16_384;
const MAX_ENTRIES=1_000;
export function parsePracticeProgress(raw:string):string[]{
 try {
  if(typeof raw!=='string'||raw.length>MAX_RAW_CHARS)return [];
  const a:unknown=JSON.parse(raw);
  if(!Array.isArray(a)||a.length>MAX_ENTRIES)return [];
  return [...new Set(a.filter((id):id is string=>typeof id==='string'&&ALLOWED.test(id)))];
 }catch{return []}
}
