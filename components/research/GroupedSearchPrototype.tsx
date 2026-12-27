'use client';
import { useState } from 'react';
import { DateTimeValue } from '@/components/ui/DateTimeValue';
import type { GroupedSearchResponse, GroupedSearchResult } from '@/lib/judgment-search-contract';
import { LEVEL_DEFINITIONS, formatPassageLocator } from '@/lib/judgment-search-contract';
import { isValidHighlightRange } from '@/lib/chunk-offsets';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';

/**
 * Prototype UI states: error, empty and results are visually distinct.
 * Imports only the client-safe contract + pure offset helpers — never
 * the server engine module that holds fixture canonical text.
 * Highlight <mark> is rendered only from the server-supplied,
 * offset-verified UTF-16 range (shape-guarded here); the client never
 * derives a highlight or locator from query terms itself.
 * UI chrome is localised via ui-strings `groupedSearch`; LEVEL_DEFINITIONS /
 * levelDefinition legal wording from the contract is intentionally left
 * untranslated (residual for legally reviewed translation).
 */
function Passage({ result }: { result: GroupedSearchResult }) {
  const h = result.highlight_utf16;
  if (result.locator.kind !== 'chunk_v2' || !isValidHighlightRange(result.bestPassage, h)) {
    return <blockquote>{result.bestPassage}</blockquote>;
  }
  return (
    <blockquote>
      {result.bestPassage.slice(0, h.start)}
      <mark>{result.bestPassage.slice(h.start, h.end)}</mark>
      {result.bestPassage.slice(h.end)}
    </blockquote>
  );
}

export function GroupedSearchPrototype() {
  const { language } = useAcademy();
  const strings = getUiStrings(language).groupedSearch;
  const [q, setQ] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'empty' | 'results'>('idle');
  const [data, setData] = useState<Extract<GroupedSearchResponse, { ok: true }> | null>(null);
  const [error, setError] = useState('');

  async function run() {
    setState('loading'); setError(''); setData(null);
    try {
      const res = await fetch(`/api/judgment-search/grouped?q=${encodeURIComponent(q)}`);
      const json = (await res.json()) as GroupedSearchResponse;
      if (!json.ok) { setError(json.error); setState('error'); return; }
      setData(json);
      setState(json.state);
    } catch {
      setError(strings.requestFailed);
      setState('error');
    }
  }

  return (
    <section aria-label={strings.sectionAria} style={{ margin: '2rem auto', maxWidth: 880, padding: '0 1rem' }}>
      <h2>{strings.heading}</h2>
      <p>{LEVEL_DEFINITIONS.B}</p>
      <p>{strings.noBadgeNotice} {LEVEL_DEFINITIONS.A}</p>
      <label>
        {strings.searchLabel}
        <input type="search" autoComplete="off" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={strings.searchPlaceholder} />
      </label>
      <button type="button" onClick={run} disabled={state === 'loading'}>
        {state === 'loading' ? strings.searchingButton : strings.searchButton}
      </button>
      {state === 'error' && <div role="alert"><strong>{strings.searchFailedHeading}</strong> {error}</div>}
      {state === 'empty' && <div role="status">{strings.emptyStatus}</div>}
      {state === 'results' && data && (
        <ul>
          {data.results.map((r) => (
            <li key={r.judgmentId}>
              <strong>{r.title}</strong> — {r.court}, <DateTimeValue value={r.decisionDate} />
              <div>{strings.levelLabel} {r.authenticationLevel}: {r.levelDefinition}</div>
              <div>{r.citation ?? r.cnr ?? ''} · {r.matchType} · {r.sourceLabel}</div>
              <div>{strings.sampleRecord} · {formatPassageLocator(r.locator)}</div>
              <Passage result={r} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
