import type { Metadata } from 'next';
import Link from 'next/link';
import plan from '@/lib/final-phase-plan.json';
import { PHASES } from '@/lib/advanced-practice/catalogue';
import { DATA } from '@/public/demo/data.mjs';
import { ReadingToolbarLazy } from '@/components/ui/ReadingToolbarLazy';
import { LadyJusticeArtworkLazy } from '@/components/LadyJusticeArtworkLazy';
import { FinalPhaseLabsLazy } from '@/components/development/FinalPhaseLabsLazy';

import { EXTENDED_PHASES, FOUNDATION_LINKS, EARLY_PHASE_STATUS, ENGINEERING_PHASE_STATUS, ROADMAP_GROUPS } from '@/lib/development-roadmap';

export const metadata: Metadata = { title: '65-phase academy roadmap', robots: { index: false, follow: false } };
const card = 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-2';
const navLink = 'inline-flex min-h-11 items-center underline underline-offset-4 font-medium';
export default function DevelopmentRoadmapPage() {
  return <div>
    <ReadingToolbarLazy showJurisdiction />
    <div className="mx-auto max-w-6xl space-y-9 px-4 py-6 sm:px-8">
      <nav className="text-sm" aria-label="Roadmap breadcrumb"><Link href="/" className="underline">Academy home</Link> / 65-phase development roadmap</nav>
      <header className="grid gap-6 lg:grid-cols-2 items-center border-y border-[var(--border-ornamental)] py-5">
        <div className="space-y-4">
          <p className="font-display uppercase tracking-wider text-sm text-[var(--ink-muted)]">Criminal Law Practice Academy · Developed by Shergill</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold leading-tight">65-phase development roadmap</h1>
          <p lang="pa" className="text-xl">ਅਕੈਡਮੀ ਦੇ 65 ਪੜਾਅ</p>
          <p>Study the academic pathway, inspect the original engineering register, and find later research and professional practice workspaces in one place.</p>
          <nav aria-label="Roadmap phase ranges">
            <ul className="grid gap-2 sm:grid-cols-2 text-sm">
              <li><a className={navLink} href="#foundations">01–19 · Foundations</a></li>
              <li><a className={navLink} href="#academic">20–30 · Academic</a></li>
              <li><a className={navLink} href="#engineering">30–40 · Engineering</a></li>
              {ROADMAP_GROUPS.map(group=><li key={group.id}><a className={navLink} href={`#${group.id}`}>{group.first}–{group.last} · {group.title}</a></li>)}
            </ul>
          </nav>
        </div>
        <LadyJusticeArtworkLazy />
      </header>
      <aside className="border-l-4 border-[var(--border-ornamental)] bg-[var(--bg-subtle)] p-4 text-sm" role="note"><strong>Private development preview — acceptance remains open.</strong> Academic and engineering milestones share Phase 30, not a second phase number. The 40-phase original register and its X/XA requirements remain intact. Phases 41–65 are reconciled against the existing repository workspaces, not represented as newly approved work. Practice simulations use fictional/sample-labelled records; the judgment archive also contains 16 non-sample draft judgment briefs requiring primary-source verification. Legal, locality, owner, and independent release acceptance remain open. No payments, live AI, or production release are authorized here. Punjabi titles are available; Hindi and full lesson translations require review.</aside>
      <section id="foundations" className="space-y-4 scroll-mt-24" aria-labelledby="foundation-title">
        <h2 id="foundation-title" className="font-display text-2xl font-semibold">Foundational and earlier academic phases · 1–19</h2>
        <p className="text-sm">Foundational infrastructure and subject drafts are distinct from accepted curriculum. Phase 10 operational acceptance and recovery rehearsal remain unfinished, although an AC29 draft academic companion exists; Phases 18 and 19 link their existing subject panels. No phase is represented as accepted.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{plan.roadmap.filter(p=>p.number<20).map(p=>{
          const link=FOUNDATION_LINKS[p.number];return <article className={card} key={p.number} id={`foundation-${p.number}`}>
            <p className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">Phase {String(p.number).padStart(2,'0')}</p><h3 className="font-display font-semibold text-lg">{p.title}</h3><p lang="pa" className="text-sm">{p.pa}</p><p className="text-sm">{p.number===10?'Operational milestone not implemented; academic companion is a draft':EARLY_PHASE_STATUS[p.number]} · acceptance open</p>{link&&<Link className={navLink} href={link.href}>{link.label}</Link>}
          </article>;
        })}</div>
      </section>
      <section id="academic" className="space-y-4 scroll-mt-24" aria-labelledby="academic-title">
        <h2 id="academic-title" className="font-display text-2xl font-semibold">Advanced academic workspaces · 20–30</h2>
        <p className="text-sm">110 bilingual draft workspaces. Open a phase directly in the original course interface; detailed legal review remains necessary.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{PHASES.map(p=><article className={card} key={p.number}>
          <p className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">Academic phase {p.number}</p><h3 className="font-display font-semibold text-lg">{p.title}</h3><p lang="pa" className="text-sm">{p.pa}</p><p className="text-sm">{p.chapters.length} draft workspaces · Partially implemented</p><Link className={navLink} href={`/advanced-practice/${p.number}`}>Open academic phase {p.number}</Link>
        </article>)}</div>
      </section>
      <section id="engineering" className="space-y-4 scroll-mt-24" aria-labelledby="engineering-title">
        <h2 id="engineering-title" className="font-display text-2xl font-semibold">Engineering and operational requirements · 30–40</h2>
        <p className="text-sm">Original X and XA identifiers are retained. Select any requirement to read the source instructions, with independent production acceptance still open.</p>
        <div className="space-y-3">{plan.requirements.map(r=><details key={r.phase} id={`technical-${r.phase}`} className={`${card} scroll-mt-24`}>
          <summary className="cursor-pointer font-display text-lg font-semibold min-h-11 leading-relaxed">Engineering {r.phase} · {r.phase===30?'Evidence-grounded retrieval':plan.roadmap.find(p=>p.number===r.phase)?.title}</summary>
          <ol className="list-decimal pl-6 space-y-2 text-sm">{r.items.map(item=><li key={item.id}><strong>{item.id}</strong> — {item.text}</li>)}</ol>
          <h3 className="font-display font-semibold">Acceptance requirements</h3><p className="text-sm">{r.gate}</p>
          {r.phase===36&&<div><h3 className="font-display font-semibold">Teaching commissioning sections</h3><ul className="text-sm list-disc pl-6">{DATA.teachingSections.map(s=><li key={s.id}>{s.id} — {s.label}</li>)}</ul></div>}
          {r.phase===32&&<p className="text-sm"><Link className={navLink} href="/offline-study/index.html">Open opt-in offline study preview</Link> · Limited fictional standalone study material only, not full-application offline support.</p>}
          <p className="text-sm font-medium">{ENGINEERING_PHASE_STATUS[r.phase]} · Acceptance open — evidence and owner review required.</p>
        </details>)}</div>
      </section>
      {ROADMAP_GROUPS.map(group=><section key={group.id} id={group.id} className="space-y-4 scroll-mt-24" aria-labelledby={`${group.id}-title`}>
        <h2 id={`${group.id}-title`} className="font-display text-2xl font-semibold border-b border-[var(--border-ornamental)] pb-3">{group.title} · {group.first}–{group.last}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {EXTENDED_PHASES.filter(phase=>phase.number>=group.first&&phase.number<=group.last).map(phase=><article key={phase.number} id={`phase-${phase.number}`} className={`${card} flex flex-col`}>
            <p className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">Phase {phase.number}</p>
            <h3 className="font-display font-semibold text-lg leading-snug">{phase.title}</h3>
            <p lang="pa" className="text-sm">{phase.pa}</p>
            <p className="text-sm">{phase.description}</p>
            <div className="border-t border-[var(--border-hairline)] pt-2 mt-auto space-y-1">
              <p className="text-sm font-semibold">{phase.status} · Acceptance open</p>
              <p className="text-sm text-[var(--ink-secondary)]">{phase.acceptance}</p>
              <Link className={navLink} href={phase.href}>{phase.status==='Blocked'?'Inspect release hold':`Open Phase ${phase.number} workspace`}</Link>
              {phase.number===52&&<Link className={`${navLink} ml-3`} href="/practice-tutor">Guided study analytics</Link>}
            </div>
          </article>)}
        </div>
      </section>)}
      <section aria-labelledby="original-labs-title">
        <h2 id="original-labs-title" className="font-display text-2xl font-semibold mb-4">Original Phases 30–40 training labs</h2>
        <FinalPhaseLabsLazy cases={DATA.cases} records={DATA.records} />
      </section>
      <p className="text-sm"><Link href="/" className="underline">Return to academy home</Link> · <Link href="/advanced-practice" className="underline">Advanced practice directory</Link></p>
    </div>
  </div>;
}
