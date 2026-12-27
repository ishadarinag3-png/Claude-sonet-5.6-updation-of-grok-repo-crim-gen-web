'use client';
import { useState } from 'react';
import dynamic from 'next/dynamic';
import {type ReadingMode,type Chapter} from '@/lib/advanced-practice/catalogue';
import {SOURCES} from '@/lib/advanced-practice/sources';
import {ADVANCED_LESSON_STATUS,ADVANCED_LESSON_STATUS_PA} from '@/lib/advanced-practice/lesson-status';
import {resolveAdvancedHindi} from '@/lib/advanced-practice/hindi-draft';
const Markdown = dynamic(() => import('react-markdown'), { ssr: false });
export function ChapterReader({chapter}:{chapter:Chapter}){
 const [mode,setMode]=useState<ReadingMode>('parallel');
 const hasBody=Boolean(chapter.contentEn||chapter.contentPa);
 const hindi=resolveAdvancedHindi(chapter);
 return <div className="space-y-4">
 <label className="block text-sm font-semibold">Reading language <select value={mode} onChange={e=>setMode(e.target.value as ReadingMode)} className="border rounded min-h-11 p-2 bg-[var(--bg-surface)]"><option value="parallel">English + ਪੰਜਾਬੀ</option><option value="en">English</option><option value="pa" lang="pa">ਪੰਜਾਬੀ</option><option value="hi" lang="hi">हिन्दी</option></select></label>
 <div className="grid gap-3 sm:grid-cols-2">
 {mode!=='pa'&&mode!=='hi'&&<section className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 rounded"><h2 className="font-semibold text-lg">Study objective</h2><p className="mt-2">{chapter.learning}</p><h3 className="font-semibold mt-4">Practical task</h3><p className="mt-2">{chapter.task}</p></section>}
 {mode!=='en'&&mode!=='hi'&&<section lang="pa" className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 rounded"><h2 className="font-semibold text-lg">ਸਿੱਖਣ ਦਾ ਮਕਸਦ</h2><p className="mt-2">{chapter.learningPa}</p><h3 className="font-semibold mt-4">ਵਿਹਾਰਕ ਅਭਿਆਸ</h3><p className="mt-2">{chapter.taskPa}</p></section>}
 </div>
 {hasBody&&<section aria-label="Draft lesson body" className="space-y-3">
 <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--accent-burgundy)] bg-[var(--bg-surface)] px-4 py-2 rounded"><h2 className="font-semibold text-lg">Practitioner lesson</h2><span className="text-xs font-semibold text-[var(--link-color)]">{ADVANCED_LESSON_STATUS} <span lang="pa" className="font-normal">· {ADVANCED_LESSON_STATUS_PA}</span></span></div>
 <div className={`grid gap-3 ${mode==='parallel'?'lg:grid-cols-2':''}`}>
 {mode!=='pa'&&mode!=='hi'&&chapter.contentEn&&<article className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-6 rounded"><p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-3">English lesson body</p><div className="legal-prose text-sm"><Markdown>{chapter.contentEn}</Markdown></div></article>}
 {mode!=='en'&&mode!=='hi'&&chapter.contentPa&&<article lang="pa" className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-6 rounded"><p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)] mb-3">ਪੰਜਾਬੀ ਪਾਠ</p><div className="legal-prose text-sm"><Markdown>{chapter.contentPa}</Markdown></div></article>}
 {mode==='hi'&&<article lang={hindi.bodyLanguage} className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-6 rounded"><p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)] mb-3">{hindi.label}{hindi.sourceUnitId?` · ${hindi.sourceUnitId}`:''} · Verified Hindi: 0</p><h3 lang={hindi.titleLanguage} className={`font-semibold text-lg mb-3 ${hindi.titleLanguage==='hi'?'font-devanagari':''}`}>{hindi.title}</h3>{hindi.body&&<div className={`legal-prose text-sm ${hindi.bodyLanguage==='hi'?'font-devanagari':''}`}><Markdown>{hindi.body}</Markdown></div>}</article>}
 </div>
 </section>}
 <section className="space-y-2 p-4 rounded border border-[var(--border-hairline)]"><h2 className="font-semibold text-lg">Primary reading and verification</h2><p className="text-sm">{chapter.locator}</p><ul className="space-y-2">{chapter.sources.map(id=><li key={id}><a className="underline text-[var(--link-color)] break-words" href={SOURCES[id].url} target="_blank" rel="noopener noreferrer">{SOURCES[id].name}</a></li>)}</ul><p className="text-xs text-[var(--ink-muted)]">Links are research leads. Check precise subsection, amendments, savings provisions, applicability, judgment treatment and local directions. The bilingual study draft has not been independently approved. Hindi translation is pending.</p></section>
 </div>
}
