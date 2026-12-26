/** Approximate active quarter-minute buckets; never store names, page URLs or answers. */
export const BUCKET_MS=15_000;
const DAY_MS=86_400_000;
const IST_OFFSET=19_800_000;
const RETENTION=35;
export const indiaStudyDay=(ms:number)=>Math.floor((ms+IST_OFFSET)/DAY_MS);
// Storage/clock are caller-controlled: bound the raw JSON (35 retained days
// hold at most 35*5760 distinct buckets) and refuse non-finite/negative
// instants instead of writing null/negative buckets back to storage.
const MAX_RAW_CHARS=2_500_000;
const MAX_ENTRIES=250_000;
const validNow=(now:number)=>typeof now==='number'&&Number.isFinite(now)&&now>=0;
export function studyBuckets(raw:string,now:number):number[]{
 try{
  if(typeof raw!=='string'||raw.length>MAX_RAW_CHARS||!validNow(now))return [];
  const v:unknown=JSON.parse(raw);
  if(!Array.isArray(v)||v.length>MAX_ENTRIES)return [];
  const latest=Math.floor(now/BUCKET_MS);
  return [...new Set(v.filter((n):n is number=>Number.isSafeInteger(n)&&n>=0&&n<=latest&&indiaStudyDay(n*BUCKET_MS)>indiaStudyDay(now)-RETENTION))].sort((a,b)=>a-b);
 }catch{return []}
}
export function addBucket(raw:string,now:number){
 if(!validNow(now))return '[]';
 return JSON.stringify([...new Set([...studyBuckets(raw,now),Math.floor(now/BUCKET_MS)])]);
}
export function studyStats(raw:string,now:number){
 if(!validNow(now))return {todaySeconds:0,weekSeconds:0,streak:0};
 const dates=new Map<number,number>();const today=indiaStudyDay(now);
 for(const b of studyBuckets(raw,now)){const day=indiaStudyDay(b*BUCKET_MS);dates.set(day,(dates.get(day)||0)+1)}
 let streak=0;let day=dates.has(today)?today:today-1;
 while(dates.has(day)){streak++;day--}
 let week=0;for(let i=0;i<7;i++)week+=dates.get(today-i)||0;
 return {todaySeconds:(dates.get(today)||0)*15,weekSeconds:week*15,streak};
}
