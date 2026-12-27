'use client';

import { handleTabListKeyDown } from '@/components/ui/tablist-keyboard';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import Markdown from 'react-markdown';
import {
  Search,
  FileUp,
  Scale,
  Compass,
  RefreshCw,
  ExternalLink,
  BookmarkPlus,
  Check,
} from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { isSafeHttpUrl } from '@/lib/governance';

async function loadFirestore() {
  const { publicFirestoreClient } = await import('@/lib/public-firestore-client');
  return publicFirestoreClient;
}

// Semantic-search matches must stay on internal routes; an API-derived
// href must never become javascript:/data:/protocol-relative navigation.
function isSafeInternalHref(href: string): boolean {
  // Also reject backslash authority (/\host normalises to //host in
  // browsers) and embedded whitespace/control smuggling.
  return (
    href.startsWith('/') &&
    !href.startsWith('//') &&
    !/[\s\\\u0000-\u001f\u007f]/.test(href)
  );
}

type ChamberTab = 'tutor' | 'research' | 'documents' | 'semantic';

// Deep-research progress steps are stored as codes (not rendered text) so
// they re-localise when the language changes; unknown server steps keep
// their English text as fallback.
type ResearchStep =
  | { key: 'submitting' | 'agentStarted' | 'planningQueries' | 'parsedScope' | 'queriedWeb' | 'synthesizedMemo' }
  | { key: 'agentInProgress' | 'sourcesReceived'; count: number }
  | { fallback: string };

interface SearchMatch {
  id: string;
  type: string;
  title: string;
  titlePa: string;
  subtitle: string;
  href: string;
  score: number;
}

export function AiChamberSection() {
  const { language, user, signIn } = useAcademy();
  const strings = getUiStrings(language);
  const [activeTab, setActiveTab] = useState<ChamberTab>('tutor');

  // Tutor state
  const [tutorQuestion, setTutorQuestion] = useState('');
  const [tutorContext, setTutorContext] = useState('');
  const [tutorMode, setTutorMode] = useState<'standard-high' | 'carbon-high' | 'fast-glossary'>('standard-high');
  const [tutorLoading, setTutorLoading] = useState(false);
  const [tutorAnswer, setTutorAnswer] = useState<string | null>(null);
  const [tutorModelUsed, setTutorModelUsed] = useState<string>('');
  const [tutorError, setTutorError] = useState<string | null>(null);

  // Deep Research state
  const [researchTopic, setResearchTopic] = useState('');
  const [researchMode, setResearchMode] = useState<'grounded-search' | 'deep-research-agent'>('grounded-search');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchStatus, setResearchStatus] = useState<string>('');
  const [researchSteps, setResearchSteps] = useState<ResearchStep[]>([]);
  const [researchReport, setResearchReport] = useState<string | null>(null);
  const [researchSources, setResearchSources] = useState<Array<{ title: string; url: string }>>([]);
  const [researchError, setResearchError] = useState<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Document Analysis state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docLens, setDocLens] = useState<'case-audit' | 'judgment-headnote' | 'cross-exam' | 'custom'>('case-audit');
  const [docPrompt, setDocPrompt] = useState('');
  const [docConsent, setDocConsent] = useState(false);
  const [docLoading, setDocLoading] = useState(false);
  const [docResult, setDocResult] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);

  // Semantic Search state
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticMatches, setSemanticMatches] = useState<SearchMatch[]>([]);
  const [semanticError, setSemanticError] = useState<string | null>(null);

  // Save to notebook indicator
  const [savedNotice, setSavedNotice] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  const saveTextToNotebook = async (title: string, content: string) => {
    if (savingNote) return;
    if (!user) {
      await signIn();
      return;
    }
    setSavingNote(true);
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    try {
      fs = await loadFirestore();
      await fs.addDoc(fs.collection(fs.db, 'users', user.uid, 'notes'), {
        ownerId: user.uid,
        title: title.slice(0, 180),
        content: content.slice(0, 8000),
        category: 'note',
        linkedSlug: 'ai-chamber',
        createdAt: fs.serverTimestamp(),
        updatedAt: fs.serverTimestamp(),
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (error) {
      if (fs) fs.handleFirestoreError(error, fs.OperationType.CREATE, `users/${user.uid}/notes`);
    } finally {
      setSavingNote(false);
    }
  };

  const getVerifiedAiAuthHeaders = async (
    extra: Record<string, string> = {}
  ): Promise<Record<string, string> | null> => {
    if (!user) {
      return null;
    }
    if (!user.emailVerified) {
      return null;
    }
    const idToken = await user.getIdToken();
    return {
      Authorization: `Bearer ${idToken}`,
      ...extra,
    };
  };

  const handleTutorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tutorQuestion.trim()) return;
    setTutorLoading(true);
    setTutorError(null);
    setTutorAnswer(null);
    try {
      const headers = await getVerifiedAiAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers) {
        setTutorError('Please sign in with a verified Google account to use the AI Chamber Tutor.');
        return;
      }
      const res = await fetch('/api/ai/tutor', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          question: tutorQuestion,
          contextNote: tutorContext || undefined,
          language,
          mode: tutorMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTutorError(data.error || 'Could not obtain legal analysis.');
        return;
      }
      setTutorAnswer(data.answer);
      setTutorModelUsed(data.modelUsed || '');
    } catch (err) {
      setTutorError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setTutorLoading(false);
    }
  };

  const handleResearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchTopic.trim()) return;
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);

    setResearchLoading(true);
    setResearchError(null);
    setResearchReport(null);
    setResearchSources([]);
    setResearchSteps([{ key: 'submitting' }]);
    setResearchStatus('running');

    try {
      const headers = await getVerifiedAiAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers) {
        setResearchError(strings.deepResearch.errors.signInRequired);
        setResearchLoading(false);
        return;
      }

      const res = await fetch('/api/ai/deep-research', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          topic: researchTopic,
          mode: researchMode,
          jurisdiction:
            'Punjab, Sangrur District Courts, Sunam Court Complex, and Punjab & Haryana High Court',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResearchError(data.error || strings.deepResearch.errors.requestFailed);
        setResearchLoading(false);
        return;
      }

      if (data.mode === 'grounded-search') {
        setResearchReport(data.report || '');
        setResearchSources(
          (Array.isArray(data.sources) ? data.sources : [])
            .filter((src: { title: string; url: string }) => src && typeof src.url === 'string' && isSafeHttpUrl(src.url))
            .slice(0, 20)
        );
        setResearchSteps(
          (Array.isArray(data.steps) ? data.steps : []).map(
            (fallback: unknown, idx: number): ResearchStep => {
              const entry = Array.isArray(data.stepCodes) ? data.stepCodes[idx] : undefined;
              if (entry === 'parsedScope' || entry === 'queriedWeb' || entry === 'synthesizedMemo') {
                return { key: entry };
              }
              if (
                entry &&
                typeof entry === 'object' &&
                entry.code === 'sourcesReceived' &&
                typeof entry.count === 'number'
              ) {
                return { key: 'sourcesReceived', count: entry.count };
              }
              return { fallback: typeof fallback === 'string' ? fallback : '' };
            }
          )
        );
        setResearchStatus('completed');
        setResearchLoading(false);
        return;
      }

      const pollToken = typeof data.pollToken === 'string' ? data.pollToken : '';
      if (!pollToken) {
        setResearchError(strings.deepResearch.errors.noPollingToken);
        setResearchLoading(false);
        return;
      }

      setResearchSteps([{ key: 'agentStarted' }, { key: 'planningQueries' }]);

      pollTimerRef.current = setInterval(async () => {
        try {
          const pollHeaders = await getVerifiedAiAuthHeaders({
            'X-Research-Token': pollToken,
          });
          if (!pollHeaders) {
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
            setResearchError(strings.deepResearch.errors.sessionEnded);
            setResearchLoading(false);
            return;
          }

          const pollRes = await fetch('/api/ai/deep-research', {
            method: 'GET',
            headers: pollHeaders,
          });
          const pollData = await pollRes.json();
          if (!pollRes.ok) {
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
            setResearchError(pollData.error || strings.deepResearch.errors.pollingFailed);
            setResearchLoading(false);
            return;
          }

          if (typeof pollData.stepCount === 'number' && pollData.stepCount > 0) {
            setResearchSteps([{ key: 'agentInProgress', count: pollData.stepCount }]);
          }

          if (pollData.status === 'completed') {
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
            setResearchReport(pollData.report || 'Research completed.');
            setResearchStatus('completed');
            setResearchLoading(false);
          } else if (pollData.status === 'failed') {
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
            setResearchError(pollData.error || strings.deepResearch.errors.agentFailed);
            setResearchStatus('failed');
            setResearchLoading(false);
          }
        } catch {
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          setResearchError(strings.deepResearch.errors.connectionInterrupted);
          setResearchLoading(false);
        }
      }, 6000);
    } catch (err) {
      setResearchError(
        err instanceof Error ? err.message : strings.deepResearch.errors.networkError
      );
      setResearchLoading(false);
    }
  };

  const handleDocSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setDocError('Please select a .pdf, .docx, .xlsx, .pptx, or .txt file first.');
      return;
    }
    if (!docConsent) {
      setDocError('Please confirm external-AI consent and that the file contains no confidential client data or PII.');
      return;
    }
    setDocLoading(true);
    setDocError(null);
    setDocResult(null);

    try {
      const headers = await getVerifiedAiAuthHeaders();
      if (!headers) {
        setDocError('Please sign in with a verified Google account to analyze legal documents.');
        return;
      }

      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('lens', docLens);
      formData.append('prompt', docPrompt);
      formData.append('language', language);
      formData.append('externalAiConsent', 'true');
      formData.append('piiAttestation', 'no-confidential-pii');

      const res = await fetch('/api/ai/analyze-doc', {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setDocError(data.error || 'Document analysis failed.');
        return;
      }
      setDocResult(data.analysis || '');
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setDocLoading(false);
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!semanticQuery.trim()) return;
    setSemanticLoading(true);
    setSemanticError(null);
    try {
      const headers = await getVerifiedAiAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers) {
        setSemanticError('Please sign in with a verified Google account to run semantic search.');
        return;
      }

      const res = await fetch('/api/ai/semantic-search', {
        method: 'POST',
        headers,
        body: JSON.stringify({ query: semanticQuery, topK: 8 }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSemanticError(data.error || 'Semantic search failed.');
        return;
      }
      setSemanticMatches((Array.isArray(data.matches) ? data.matches : []).slice(0, 20));
    } catch (err) {
      setSemanticError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setSemanticLoading(false);
    }
  };

  return (
    <section
      id="ai-chamber"
      className="py-8 lg:py-16 border-b border-[var(--border-hairline)]"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-wider uppercase text-[var(--accent-burgundy-ink)] mb-2">
              Virtual Junior Advocate’s Chamber · AI Legal Intelligence
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[var(--ink-primary)] text-balance">
              Evidence-Grounded Tutor, Deep Research, File Audit &amp; Semantic Search
            </h2>
            <p className="mt-2 text-sm text-[var(--ink-secondary)]">
              Built with zero-fabrication legal guardrails, 01 July 2024 BNS/BNSS/BSA transitional verification, and full English, Punjabi (Gurmukhi), and Hindi support.
            </p>
          </div>

          <div
            role="tablist" onKeyDown={handleTabListKeyDown}
            aria-label={strings.homeAria.aiChamberTools}
            className="flex flex-wrap gap-1 p-1 border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
          >
            {[
              { id: 'tutor' as const, label: 'High-Thinking Tutor', icon: Scale },
              { id: 'research' as const, label: 'Deep Research', icon: Compass },
              { id: 'documents' as const, label: 'Analyze Docs', icon: FileUp },
              { id: 'semantic' as const, label: 'Smart Search', icon: Search },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  id={`ai-chamber-tab-${tab.id}`}
                  type="button"
                  suppressHydrationWarning
                  role="tab"
                  aria-controls={`ai-chamber-panel-${tab.id}`}
                  aria-selected={activeTab === tab.id}
                  tabIndex={activeTab === tab.id ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'bg-[var(--accent-burgundy)] text-white'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB 1: Evidence-Grounded AI Legal Tutor (High Thinking) */}
        {activeTab === 'tutor' && (
          <div role="tabpanel" id="ai-chamber-panel-tutor" aria-labelledby="ai-chamber-tab-tutor" tabIndex={0} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <form
              suppressHydrationWarning
              onSubmit={handleTutorSubmit}
              className="lg:col-span-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
            >
              <div>
                <label
                  htmlFor="tutor-mode"
                  className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5"
                >
                  Reasoning Mode
                </label>
                <select
                  id="tutor-mode"
                  suppressHydrationWarning
                  value={tutorMode}
                  onChange={(e) =>
                    setTutorMode(
                      e.target.value as 'standard-high' | 'carbon-high' | 'fast-glossary'
                    )
                  }
                  className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
                >
                  <option value="standard-high">
                    High-Thinking Legal Tutor (Gemini 4 Hydrogen · Free Tier)
                  </option>
                  <option value="fast-glossary">
                    Quick Statutory &amp; Punjabi Glossary Lookup (Flash Lite · Free Tier)
                  </option>
                  <option value="carbon-high">
                    Deep Complex Reasoning (Gemini 4 Carbon · Paid Key)
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="tutor-question"
                  className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5"
                >
                  Criminal Law / Punjab Courtroom Question
                </label>
                <textarea
                  id="tutor-question"
                  suppressHydrationWarning
                  rows={4}
                  value={tutorQuestion}
                  onChange={(e) => setTutorQuestion(e.target.value)}
                  placeholder="e.g., FIR registered on 15 June 2024 u/s 420 IPC — Challan filed in August 2024. Which code governs trial procedure and discharge under Section 531 BNSS?"
                  className="w-full px-3 py-2.5 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)]"
                />
              </div>

              <div>
                <label
                  htmlFor="tutor-context"
                  className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5"
                >
                  Optional Fictional Training Facts / Stage Context
                </label>
                <textarea
                  id="tutor-context"
                  suppressHydrationWarning
                  rows={2}
                  value={tutorContext}
                  onChange={(e) => setTutorContext(e.target.value)}
                  placeholder="Optional: Police station, custody duration, stage (Remand / Charge / PE)..."
                  className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)]"
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {[
                  'Explain Sec. 531 BNSS for a 2023 FIR',
                  'Checklist to oppose police remand at Sunam Court',
                  'How to prove electronic evidence u/s 63 BSA',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    suppressHydrationWarning
                    onClick={() => setTutorQuestion(sample)}
                    className="text-xs text-left underline decoration-[var(--border-hairline)] hover:decoration-[var(--accent-burgundy-ink)] text-[var(--ink-secondary)]"
                  >
                    {sample}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                suppressHydrationWarning
                disabled={tutorLoading}
                className="w-full py-2.5 px-4 text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] disabled:opacity-60 transition-colors flex items-center justify-center gap-2 min-h-11"
              >
                {tutorLoading && <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{tutorLoading ? 'Analyzing Legal Position...' : 'Analyze with Legal Tutor'}</span>
              </button>
            </form>

            <div className="lg:col-span-7 border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 min-h-[360px]">
              <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-[var(--border-hairline)]">
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  Chamber Legal Analysis {tutorModelUsed ? `· ${tutorModelUsed}` : '· Evidence-Grounded Output'}
                </span>
                {tutorAnswer && (
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={() =>
                      void saveTextToNotebook(
                        `Tutor Note: ${tutorQuestion.slice(0, 120)}`,
                        tutorAnswer
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-burgundy-ink)] hover:underline"
                  >
                    {savedNotice ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>{savedNotice ? 'Saved to Notebook' : 'Save to Notebook'}</span>
                  </button>
                )}
                <span className="sr-only" role="status">{savedNotice ? 'Saved to Notebook' : ''}</span>
              </div>

              {tutorError && (
                <p role="alert" className="text-sm text-[var(--accent-burgundy-ink)] mb-4">{tutorError}</p>
              )}

              {tutorAnswer ? (
                <div className="legal-prose text-sm">
                  <Markdown>{tutorAnswer}</Markdown>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <p className="font-display text-xl text-[var(--ink-primary)] mb-2">
                    Ask a Practical Criminal Law Question
                  </p>
                  <p className="text-sm text-[var(--ink-muted)] max-w-md mx-auto">
                    Receive structured courtroom guidance covering responsible Punjab court offices, old-vs-new statutory provisions, objections, and remedies—without fabricated citations.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Autonomous Deep Research Lab */}
        {activeTab === 'research' && (
          <div role="tabpanel" id="ai-chamber-panel-research" aria-labelledby="ai-chamber-tab-research" tabIndex={0} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <form
              suppressHydrationWarning
              onSubmit={handleResearchSubmit}
              className="lg:col-span-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
            >
              <div>
                <label
                  htmlFor="research-mode"
                  className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5"
                >
                  {strings.deepResearch.form.engineLabel}
                </label>
                <select
                  id="research-mode"
                  suppressHydrationWarning
                  value={researchMode}
                  onChange={(e) =>
                    setResearchMode(
                      e.target.value as 'grounded-search' | 'deep-research-agent'
                    )
                  }
                  className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
                >
                  <option value="grounded-search">
                    {strings.deepResearch.form.engineGrounded}
                  </option>
                  <option value="deep-research-agent">
                    {strings.deepResearch.form.engineAgent}
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="research-topic"
                  className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5"
                >
                  {strings.deepResearch.form.briefLabel}
                </label>
                <textarea
                  id="research-topic"
                  suppressHydrationWarning
                  rows={4}
                  value={researchTopic}
                  onChange={(e) => setResearchTopic(e.target.value)}
                  placeholder={strings.deepResearch.form.briefPlaceholder}
                  className="w-full px-3 py-2.5 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)]"
                />
              </div>

              <button
                type="submit"
                suppressHydrationWarning
                disabled={researchLoading}
                className="w-full py-2.5 px-4 text-sm font-medium bg-[var(--accent-navy)] text-white hover:opacity-95 disabled:opacity-60 transition-opacity flex items-center justify-center gap-2 min-h-11"
              >
                {researchLoading && <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>
                  {researchLoading
                    ? strings.deepResearch.form.runningButton
                    : strings.deepResearch.form.runButton}
                </span>
              </button>

              {researchSteps.length > 0 && (
                <div className="pt-4 border-t border-[var(--border-hairline)]">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
                    {strings.deepResearch.liveStepsHeading}
                    {researchStatus
                      ? ` · ${
                          researchStatus === 'running'
                            ? strings.deepResearch.statusRunning
                            : researchStatus === 'completed'
                              ? strings.deepResearch.statusCompleted
                              : researchStatus === 'failed'
                                ? strings.deepResearch.statusFailed
                                : researchStatus
                        }`
                      : ''}
                  </p>
                  <ol className="space-y-1.5 text-xs text-[var(--ink-secondary)] list-decimal pl-4">
                    {researchSteps.map((st, idx) => (
                      <li key={idx}>
                        {'fallback' in st
                          ? st.fallback
                          : st.key === 'sourcesReceived'
                            ? (st.count === 1
                                ? strings.deepResearch.steps.sourcesReceivedOne
                                : strings.deepResearch.steps.sourcesReceivedMany
                              ).replace('{count}', String(st.count))
                            : st.key === 'agentInProgress'
                              ? strings.deepResearch.steps.agentInProgress.replace(
                                  '{count}',
                                  String(st.count)
                                )
                              : strings.deepResearch.steps[st.key]}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </form>

            <div className="lg:col-span-7 border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 min-h-[360px]">
              <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-[var(--border-hairline)]">
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  {strings.deepResearch.memoHeading}
                </span>
                {researchReport && (
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={() =>
                      void saveTextToNotebook(
                        `Research Memo: ${researchTopic.slice(0, 120)}`,
                        researchReport
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-burgundy-ink)] hover:underline"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{strings.deepResearch.saveMemo}</span>
                  </button>
                )}
              </div>

              {researchError && (
                <p role="alert" className="text-sm text-[var(--accent-burgundy-ink)] mb-4">{researchError}</p>
              )}

              {researchReport ? (
                <div className="space-y-6">
                  <div className="legal-prose text-sm">
                    <Markdown>{researchReport}</Markdown>
                  </div>

                  {researchSources.length > 0 && (
                    <div className="pt-5 border-t border-[var(--border-hairline)]">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-3">
                        {strings.deepResearch.webSourcesHeading.replace(
                          '{count}',
                          String(researchSources.length)
                        )}
                      </h3>
                      <ul className="space-y-2">
                        {researchSources.map((src) => (
                          <li key={src.url} className="text-xs">
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-[var(--accent-burgundy-ink)] hover:underline break-all"
                            >
                              <span>{src.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-12 text-center">
                  <p className="font-display text-xl text-[var(--ink-primary)] mb-2">
                    {strings.deepResearch.emptyHeading}
                  </p>
                  <p className="text-sm text-[var(--ink-muted)] max-w-md mx-auto">
                    {strings.deepResearch.emptyBody}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: Document & File Analyzer */}
        {activeTab === 'documents' && (
          <div role="tabpanel" id="ai-chamber-panel-documents" aria-labelledby="ai-chamber-tab-documents" tabIndex={0} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <form
              suppressHydrationWarning
              onSubmit={handleDocSubmit}
              className="lg:col-span-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
            >
              <div>
                <label
                  htmlFor="legal-doc-file"
                  className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5"
                >
                  Upload Case File (.pdf, .docx, .xlsx, .pptx, .txt — max 12 MB)
                </label>
                <input
                  id="legal-doc-file"
                  type="file"
                  accept=".pdf,.docx,.xlsx,.pptx,.txt,.csv"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-[var(--ink-secondary)] file:mr-3 file:py-2 file:px-3 file:border file:border-[var(--border-hairline)] file:bg-[var(--bg-canvas)] file:text-[var(--ink-primary)] file:font-medium hover:file:border-[var(--accent-burgundy)]"
                />
                {selectedFile && (
                  <p className="text-xs text-[var(--ink-muted)] mt-1.5 font-mono-legal">
                    Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="doc-lens"
                  className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5"
                >
                  Analysis Lens
                </label>
                <select
                  id="doc-lens"
                  value={docLens}
                  onChange={(e) =>
                    setDocLens(
                      e.target.value as
                        | 'case-audit'
                        | 'judgment-headnote'
                        | 'cross-exam'
                        | 'custom'
                    )
                  }
                  className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
                >
                  <option value="case-audit">FIR / Challan Procedural Compliance Audit</option>
                  <option value="judgment-headnote">Judgment Headnote &amp; Ratio Extraction</option>
                  <option value="cross-exam">Cross-Examination Contradiction Matrix</option>
                  <option value="custom">Custom Document Q&amp;A</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="doc-prompt"
                  className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5"
                >
                  Specific Question (Optional)
                </label>
                <textarea
                  id="doc-prompt"
                  rows={3}
                  value={docPrompt}
                  onChange={(e) => setDocPrompt(e.target.value)}
                  placeholder="e.g., List all dates, check delay between seizure and FSL dispatch, and flag missing witness statements."
                  className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)]"
                />
              </div>

              <label className="flex items-start gap-2 text-xs text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={docConsent}
                  onChange={(e) => setDocConsent(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0"
                />
                <span>
                  I consent to this file being sent to external AI for analysis and confirm it
                  contains no confidential client data or personal information (PII).
                </span>
              </label>

              <button
                type="submit"
                disabled={docLoading || !docConsent}
                className="w-full py-2.5 px-4 text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)] disabled:opacity-60 transition-colors flex items-center justify-center gap-2 min-h-11"
              >
                {docLoading && <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{docLoading ? 'Reading & Auditing File...' : 'Analyze Uploaded Document'}</span>
              </button>
            </form>

            <div className="lg:col-span-7 border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 min-h-[360px]">
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-[var(--border-hairline)]">
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  Document Audit Report · Gemini 4 Hydrogen
                </span>
                {docResult && (
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={() =>
                      void saveTextToNotebook(
                        `File Audit: ${selectedFile?.name || 'Document'}`,
                        docResult
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-burgundy-ink)] hover:underline"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Save Analysis</span>
                  </button>
                )}
              </div>

              {docError && (
                <p role="alert" className="text-sm text-[var(--accent-burgundy-ink)] mb-4">{docError}</p>
              )}

              {docResult ? (
                <div className="legal-prose text-sm">
                  <Markdown>{docResult}</Markdown>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <p className="font-display text-xl text-[var(--ink-primary)] mb-2">
                    Audit Judgments, FIRs, Challans &amp; Case Briefs
                  </p>
                  <p className="text-sm text-[var(--ink-muted)] max-w-md mx-auto">
                    Upload PDF, Word, Excel, or PowerPoint files to extract structured headnotes, verify statutory sections, and prepare cross-examination points strictly grounded in your file.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: Multilingual Semantic Smart Search (gemini-embedding-2) */}
        {activeTab === 'semantic' && (
          <div role="tabpanel" id="ai-chamber-panel-semantic" aria-labelledby="ai-chamber-tab-semantic" tabIndex={0} className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8">
            <form
              role="search"
              suppressHydrationWarning
              onSubmit={handleSemanticSearch}
              className="flex flex-col sm:flex-row gap-3 mb-6"
            >
              <input
                type="search" autoComplete="off" enterKeyHint="search"
                suppressHydrationWarning
                value={semanticQuery}
                onChange={(e) => setSemanticQuery(e.target.value)}
                aria-label="Semantic search query"
                placeholder="Search in English, Punjabi (ਜ਼ਮਾਨਤ / ਸੁਪਰਦਾਰੀ), Hindi, or Roman Punjabi (e.g., 'challan incomplete default bail', 'malkhana register 19')..."
                className="flex-1 px-4 py-2.5 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)]"
              />
              <button
                type="submit"
                disabled={semanticLoading}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-[var(--accent-navy)] text-white hover:opacity-95 disabled:opacity-60 whitespace-nowrap shrink-0 min-h-11"
              >
                {semanticLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{semanticLoading ? 'Matching...' : 'Semantic Match'}</span>
              </button>
            </form>

            <div className="flex flex-wrap gap-3 text-xs text-[var(--ink-muted)] mb-6">
              <span>Try queries:</span>
              {['ਸੁਪਰਦਾਰੀ ਵਾਹਨ (Vehicle Supurdari)', 'zamanat robkar jail release', 'electronic CCTV hash certificate BSA', 'proclaimed offender 30 days'].map(
                (q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setSemanticQuery(q)}
                    className="underline decoration-[var(--border-hairline)] hover:text-[var(--accent-burgundy-ink)]"
                  >
                    {q}
                  </button>
                )
              )}
            </div>

            {semanticError && (
              <p role="alert" className="text-sm text-[var(--accent-burgundy-ink)] mb-4">{semanticError}</p>
            )}

            {semanticMatches.length > 0 ? (
              <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                {semanticMatches.filter((m) => isSafeInternalHref(m.href)).map((m) => (
                  <Link
                    key={m.id}
                    href={m.href}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[var(--bg-canvas)]/60 px-2 transition-colors"
                  >
                    <div>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {m.type} · Relevance {(m.score * 100).toFixed(1)}%
                      </p>
                      <p className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                        {m.title}
                      </p>
                      <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                        {m.subtitle}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-[var(--accent-burgundy-ink)] whitespace-nowrap shrink-0">
                      Open Reference →
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[var(--ink-muted)] py-8 text-center">
                Enter any criminal litigation concept in English, Punjabi Gurmukhi, Hindi, or Roman Punjabi court vernacular to retrieve the closest matching procedural stages, lessons, glossary entries, and BNS/BNSS/BSA transitions via vector similarity.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
