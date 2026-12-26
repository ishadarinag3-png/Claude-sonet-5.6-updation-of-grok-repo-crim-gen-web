'use client';
import {useSyncExternalStore,useState} from 'react';

const KEY='clpa-advanced-practice-v1';
const EVENT='clpa-advanced-practice-change';
import {parsePracticeProgress} from "@/lib/advanced-practice/progress";
import {safeSetLocalStorageItem} from "@/lib/storage-privacy-guard";
import {useAcademy} from "@/components/AcademyProvider";
import {getUiStrings} from "@/lib/i18n/ui-strings";
const getSnapshot=()=>{try{return localStorage.getItem(KEY)||'[]'}catch{return '[]'}};
const getServerSnapshot=()=> '[]';
function subscribe(fn:()=>void){window.addEventListener('storage',fn);window.addEventListener(EVENT,fn);return()=>{window.removeEventListener('storage',fn);window.removeEventListener(EVENT,fn)}}
function save(ids:string[]){const res=safeSetLocalStorageItem({key:KEY,value:JSON.stringify(ids),dataKind:'bookmark_metadata'});if(res.persisted){window.dispatchEvent(new Event(EVENT));return true}return false}
export function PracticeProgress({id,total=110}:{id?:string;total?:number}){
 const ids=parsePracticeProgress(useSyncExternalStore(subscribe,getSnapshot,getServerSnapshot));
 const {language}=useAcademy();const strings=getUiStrings(language).advancedPracticeWidgets;
 const [error,setError]=useState<''|'storageUnavailable'|'clearHistoryError'>('');
 const done=id?ids.includes(id):false;
 function update(){
  const current=parsePracticeProgress(getSnapshot());
  if(!id)return;
  if(!save(current.includes(id)?current.filter(k=>k!==id):[...current,id]))setError('storageUnavailable');
  else setError('');
 }
 return <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 text-sm space-y-2">
  {id?<button type="button" aria-pressed={done} onClick={update} className="min-h-11 px-4 py-2 border border-[var(--border-hairline)] font-semibold">{done?strings.practisedUndo:strings.markPractised}</button>:<div className="flex flex-wrap justify-between items-center gap-2"><span><strong>{ids.length}/{total}</strong> {strings.markedSuffix}</span>{ids.length>0&&<button type="button" className="underline min-h-11" onClick={()=>{if(!save([]))setError('clearHistoryError');else setError('')}}>{strings.clearHistory}</button>}</div>}
  <p className="text-xs text-[var(--ink-secondary)]">{strings.progressPrivacyNote}</p>
  {error&&<p role="alert">{strings[error]}</p>}
 </div>
}
