'use client';

import React, { useState } from 'react';
import { Copy, Check, Download, BookmarkPlus } from 'lucide-react';
import { useAcademy } from '@/components/AcademyProvider';
import { getUiStrings } from '@/lib/i18n/ui-strings';
import { DRAFTING_TEMPLATES } from '@/lib/home-reference-data';
import { buildNonFilingReadyExportText } from '@/lib/storage-privacy-guard';

async function loadFirestore() {
  const { publicFirestoreClient } = await import('@/lib/public-firestore-client');
  return publicFirestoreClient;
}

export function DraftingLabSection() {
  const { user, signIn, language } = useAcademy();
  const strings = getUiStrings(language);
  const [selectedId, setSelectedId] = useState(DRAFTING_TEMPLATES[0].id);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const [savedDraft, setSavedDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  const template =
    DRAFTING_TEMPLATES.find((t) => t.id === selectedId) || DRAFTING_TEMPLATES[0];

  const compiledDraft = template.fields.reduce((acc, field) => {
    const val = fieldValues[field.key]?.trim() || `[${field.label}]`;
    return acc.replaceAll(`{{${field.key}}}`, val);
  }, template.templateBody);

  const exportPacket = buildNonFilingReadyExportText({
    itemId: template.id,
    title: template.title,
    body: compiledDraft,
    editorialStage: 'draft',
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportPacket.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exportPacket.text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${template.id}-non-filing-training-draft.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToNotebook = async () => {
    if (savingDraft) return;
    if (!user) {
      await signIn();
      return;
    }
    setSavingDraft(true);
    let fs: Awaited<ReturnType<typeof loadFirestore>> | null = null;
    try {
      fs = await loadFirestore();
      await fs.addDoc(fs.collection(fs.db, 'users', user.uid, 'notes'), {
        ownerId: user.uid,
        title: `Draft: ${template.title}`.slice(0, 180),
        content: compiledDraft.slice(0, 8000),
        category: 'draft',
        linkedSlug: template.id,
        createdAt: fs.serverTimestamp(),
        updatedAt: fs.serverTimestamp(),
      });
      setSavedDraft(true);
      setTimeout(() => setSavedDraft(false), 3000);
    } catch (error) {
      if (fs) fs.handleFirestoreError(error, fs.OperationType.CREATE, `users/${user.uid}/notes`);
    } finally {
      setSavingDraft(false);
    }
  };

  return (
    <section
      id="drafting-lab"
      className="py-8 lg:py-16 border-b border-[var(--border-hairline)]"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-wider uppercase text-[var(--accent-burgundy-ink)] mb-2">
              Legal Drafting Laboratory · Punjab Trial Practice
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[var(--ink-primary)] text-balance">
              Training Criminal Pleadings &amp; Filing Checklists
            </h2>
            <p className="mt-2 text-sm text-[var(--ink-secondary)]">
              Draft structured training applications tailored to Sangrur Sessions Court and Sunam Sub-Divisional Judicial Magistrates with mandatory annexure checklists. All exports remain <strong className="text-[var(--ink-primary)]">non-filing-ready</strong> until independently verified by an enrolled advocate.
            </p>
          </div>

          <div className="flex flex-wrap gap-1 p-1 border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {DRAFTING_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={selectedId === t.id}
                suppressHydrationWarning
                onClick={() => {
                  setSelectedId(t.id);
                  setFieldValues({});
                }}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedId === t.id
                    ? 'bg-[var(--accent-burgundy)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {t.id === 'draft-regular-bail-bnss'
                  ? 'Regular Bail (483 BNSS)'
                  : t.id === 'draft-supurdari-vehicle'
                    ? 'Vehicle Supurdari'
                    : 'FIR Direction 175(3)'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Form + Annexure Checklist */}
          <div className="lg:col-span-5 space-y-6">
            <div className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
              <h3 className="font-display text-xl font-semibold text-[var(--ink-primary)]">
                {language === 'pa' ? template.titlePa : template.title}
              </h3>
              <p className="text-xs text-[var(--ink-muted)] mt-1">
                {template.courtLevel} · {template.statuteRef}
              </p>

              <div className="mt-5 space-y-4">
                {template.fields.map((field) => (
                  <div key={field.key}>
                    <label
                      htmlFor={`draft-${field.key}`}
                      className="block text-xs font-medium text-[var(--ink-secondary)] mb-1"
                    >
                      {field.label}
                    </label>
                    <input
                      id={`draft-${field.key}`}
                      type="text"
                      suppressHydrationWarning
                      value={fieldValues[field.key] || ''}
                      onChange={(e) =>
                        setFieldValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder={field.placeholder}
                      className="w-full px-3 py-2 text-sm border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-burgundy)]"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-burgundy-ink)] mb-2">
                Filing Desk &amp; Mandatory Annexures
              </p>
              <p className="text-xs text-[var(--ink-muted)] mb-3">
                Counter: {template.officeCounter}
              </p>
              <ul className="space-y-2 text-sm text-[var(--ink-secondary)] list-disc pl-4">
                {template.requiredAnnexures.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Right Live Petition Preview */}
          <div className="lg:col-span-7 border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[var(--border-hairline)]">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Training Pleading Preview · Verify Section 531 BNSS Transitional Law Before Filing
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  <span>{copied ? 'Copied' : 'Copy Text'}</span>
                </button>
                <span className="sr-only" role="status">{copied ? 'Copied' : ''}</span>
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download .txt</span>
                </button>
                <button
                  type="button"
                  suppressHydrationWarning
                  disabled={savingDraft}
                  onClick={() => void handleSaveToNotebook()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[var(--accent-navy)] text-white hover:opacity-95 whitespace-nowrap"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{savedDraft ? 'Saved!' : 'Save to Notebook'}</span>
                </button>
                <span className="sr-only" role="status">{savedDraft ? 'Saved!' : ''}</span>
              </div>
            </div>

            <pre tabIndex={0} role="region" aria-label={strings.homeAria.compiledDraftPreview} className="whitespace-pre-wrap font-mono-legal text-xs sm:text-sm leading-relaxed text-[var(--ink-primary)] bg-[var(--bg-canvas)] p-5 border border-[var(--border-hairline)] overflow-x-auto">
              {compiledDraft}
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
