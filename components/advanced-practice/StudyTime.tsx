'use client';
import {useEffect,useState,useSyncExternalStore} from 'react';
import {addBucket,studyStats,BUCKET_MS} from '@/lib/advanced-practice/study-time';
import {safeSetLocalStorageItem} from '@/lib/storage-privacy-guard';
import {useAcademy} from '@/components/AcademyProvider';
import {getUiStrings} from '@/lib/i18n/ui-strings';
const CONSENT='clpa-advanced-time-enabled';const DATA='clpa-advanced-time-buckets';const EVENT='clpa-advanced-time-change';
const snapshot=()=>{try{return (localStorage.getItem(CONSENT)==='yes'?'1':'0')+'|'+(localStorage.getItem(DATA)||'[]')}catch{return '0|[]'}};
const server=()=> '0|[]';
const subscribe=(listener:()=>void)=>{window.addEventListener(EVENT,listener);window.addEventListener('storage',listener);return()=>{window.removeEventListener(EVENT,listener);window.removeEventListener('storage',listener)}};
const notify=()=>window.dispatchEvent(new Event(EVENT));
function format(s:number){const m=Math.floor(s/60);return (Math.floor(m/60)>0?Math.floor(m/60)+'h ':'')+(m%60)+'m '+s%60+'s'}
export function StudyTime({track=false}:{track?:boolean}){
 const raw=useSyncExternalStore(subscribe,snapshot,server);
 const active=raw.startsWith('1|');const {language}=useAcademy();const strings=getUiStrings(language).advancedPracticeWidgets;const [error,setError]=useState<''|'storageUnavailable'|'clearTimerError'|'timerNotRecordedError'>('');
 const [time,setTime]=useState(0);
 useEffect(()=>{
   const initial=setTimeout(()=>setTime(Date.now()),0);
   const timer=setInterval(()=>setTime(Date.now()),BUCKET_MS);
   return()=>{clearTimeout(initial);clearInterval(timer)};
 },[]);
 useEffect(()=>{
  if(!track||!active)return;
  let last=0;
  const activity=()=>{last=Date.now()};
  window.addEventListener('pointerdown',activity);window.addEventListener('keydown',activity);window.addEventListener('scroll',activity,true);
  const timer=setInterval(()=>{
    const now=Date.now();
    if(document.visibilityState!=='visible'||!document.hasFocus()||now-last>60000)return;
    try{
      if(localStorage.getItem(CONSENT)!=='yes')return;
      safeSetLocalStorageItem({key:DATA,value:addBucket(localStorage.getItem(DATA)||'[]',now),dataKind:'ui_preference'});notify();setTime(now);
    }catch{setError('timerNotRecordedError')}
  },BUCKET_MS);
  return()=>{clearInterval(timer);window.removeEventListener('pointerdown',activity);window.removeEventListener('keydown',activity);window.removeEventListener('scroll',activity,true)};
 },[track,active]);
 const stats=studyStats(raw.slice(2),time);
 return <aside aria-labelledby="study-time-heading" className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 space-y-2 text-sm">
  <div className="flex flex-wrap gap-2 items-center justify-between"><strong id="study-time-heading">{strings.timerTitle}</strong><label className="flex gap-2 items-center min-h-11"><input type="checkbox" checked={active} onChange={e=>{try{const res=safeSetLocalStorageItem({key:CONSENT,value:e.target.checked?'yes':'no',dataKind:'ui_preference'});if(!res.persisted){setError('storageUnavailable');return;}setTime(Date.now());notify();setError('')}catch{setError('storageUnavailable')}}}/>{strings.optIn}</label></div>
  {active||raw!=='0|[]'?<div className="grid grid-cols-3 gap-2">{[[strings.today,format(stats.todaySeconds)],[strings.last7Days,format(stats.weekSeconds)],[strings.streak,strings.streakDays.replace('{count}',String(stats.streak))]].map(([label,value])=><div key={label} className="border rounded px-2 py-1"><span className="block text-xs text-[var(--ink-secondary)]">{label}</span><strong>{value}</strong></div>)}</div>:null}
  <p className="text-xs">{strings.timerNote}</p>
  <button type="button" className="underline min-h-11" onClick={()=>{try{localStorage.removeItem(DATA);localStorage.removeItem(CONSENT);notify();setError('')}catch{setError('clearTimerError')}}}>{strings.clearTimer}</button>
  {error&&<p role="alert">{strings[error]}</p>}
 </aside>
}
