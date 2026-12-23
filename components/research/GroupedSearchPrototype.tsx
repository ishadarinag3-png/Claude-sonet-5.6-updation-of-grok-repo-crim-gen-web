'use client';
import { useState } from 'react';
import type { GroupedSearchResponse, GroupedSearchResult } from '@/lib/judgment-search-contract';
import { LEVEL_DEFINITIONS, formatPassageLocator } from '@/lib/judgment-search-contract';
import { isValidHighlightRange } from '@/lib/chunk-offsets';

/**
 * Prototype UI states: error, empty and results are visually distinct.
 * Imports only the client-safe contract + pure offset helpers — never
 * the server engine module that holds fixture canonical text.
 * Highlight <mark> is rendered only from the server-supplied,
 * offset-verified UTF-16 range (shape-guarded here); the client never
 * derives a highlight or locator from query terms itself.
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
      setError('Search request failed. This is a failure, not an empty result set. Please retry.');
      setState('error');
    }
  }

  return (
    <section aria-label="Grouped judgment search prototype" style={{ margin: '2rem auto', maxWidth: 880, padding: '0 1rem' }}>
      <h2>Grouped Judgment Search — Prototype (fixture samples only)</h2>
      <p>{LEVEL_DEFINITIONS.B}</p>
      <p>No official-verified badge is shown: Level A count is currently 0. {LEVEL_DEFINITIONS.A}</p>
      <label>
        Search fixture judgments
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="bail, quashing, citation or CNR" />
      </label>
      <button type="button" onClick={run} disabled={state === 'loading'}>
        {state === 'loading' ? 'Searching…' : 'Search'}
      </button>
      {state === 'error' && <div role="alert"><strong>Search failed.</strong> {error}</div>}
      {state === 'empty' && <div role="status">No matching judgments in this prototype corpus. The search completed successfully.</div>}
      {state === 'results' && data && (
        <ul>
          {data.results.map((r) => (
            <li key={r.judgmentId}>
              <strong>{r.title}</strong> — {r.court}, {r.decisionDate}
              <div>Level {r.authenticationLevel}: {r.levelDefinition}</div>
              <div>{r.citation ?? r.cnr ?? ''} · {r.matchType} · {r.sourceLabel}</div>
              <div>Fixture sample · {formatPassageLocator(r.locator)}</div>
              <Passage result={r} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
