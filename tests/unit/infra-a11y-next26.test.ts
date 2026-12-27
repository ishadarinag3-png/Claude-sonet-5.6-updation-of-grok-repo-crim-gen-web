import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// next26: WCAG 3.1.2 Language of Parts residuals (flagged in next25:
// "mixed-language inline labels (advanced-practice, bulletin) still
// lack lang on the PA/HI part"). Audit of app/ + components/ JSX text
// containing Gurmukhi/Devanagari literals, plus PA/HI value blocks and
// PA/HI authoring fields, at 8aba87a found one coherent class:
// the non-English part of a mixed label, a secondary-language block
// rendered while <html lang> is 'en' (bilingual mode), or a field
// whose value is PA/HI text carried no lang attribute, so a screen
// reader pronounces it with the page language. Most PA/HI blocks
// already comply (lang="pa"/"hi" on the block or an ancestor);
// the instances below did not. Fix wraps the exact existing string
// in <span lang="pa"|"hi"> (or adds lang to the existing element /
// field / pure-language <option>); no copy, design or language
// change, so nothing new needs Sim's PA/HI sign-off.
// Residuals that cannot be split structurally: mixed-language
// <option> text (options cannot contain elements) and PA/HI words
// inside placeholder attributes; both flagged for Sim/owner.

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

// [file, exact wrapped markup that must exist, bare pre-fix text that
// must no longer appear]. The bare text is chosen so it cannot match
// inside the wrapped form.
const WRAPPED: Array<[string, string, string]> = [
  // Mixed EN + PA/HI labels: script part gets its own lang span.
  ['components/admin/AdminClient.tsx',
    'Punjabi Gurmukhi Title (<span lang="pa">ਪੰਜਾਬੀ</span>)',
    'Punjabi Gurmukhi Title (ਪੰਜਾਬੀ)'],
  ['components/admin/AdminClient.tsx',
    'Hindi Devanagari Title (<span lang="hi">हिन्दी</span>)',
    'Hindi Devanagari Title (हिन्दी)'],
  ['components/admin/LessonAuthoringPanel.tsx',
    'Punjabi Gurmukhi Title (<span lang="pa">ਪੰਜਾਬੀ</span>)',
    'Punjabi Gurmukhi Title (ਪੰਜਾਬੀ)'],
  ['components/admin/LessonAuthoringPanel.tsx',
    'Hindi Devanagari Title (<span lang="hi">हिन्दी</span>)',
    'Hindi Devanagari Title (हिन्दी)'],
  ['app/advanced-practice/[phase]/page.tsx',
    'Study workspaces · <span lang="pa">ਪਾਠ</span>',
    'Study workspaces · ਪਾਠ'],
  ['components/advanced-practice/Directory.tsx',
    'Search chapters · <span lang="pa">ਪਾਠ ਖੋਜੋ</span>',
    'Search chapters · ਪਾਠ ਖੋਜੋ'],
  ['components/advanced-practice/Studio.tsx',
    'Exercise complete · <span lang="pa">ਅਭਿਆਸ ਪੂਰਾ</span>',
    'Exercise complete · ਅਭਿਆਸ ਪੂਰਾ'],
  ['components/advanced-practice/Studio.tsx',
    '<span lang="pa">ਸਹੀ</span>',
    "'Correct · ਸਹੀ'"],
  ['components/advanced-practice/Studio.tsx',
    '<span lang="pa">ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ</span>',
    "'Review and try again · ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ'"],
  ['components/JudgmentDetailClient.tsx',
    '<span lang="pa">ਪੰਜਾਬੀ ਸਾਰ</span> (Punjabi Gurmukhi Headnote)',
    'ਪੰਜਾਬੀ ਸਾਰ (Punjabi Gurmukhi Headnote)'],
  ['components/JudgmentDetailClient.tsx',
    '<span lang="hi">हिन्दी सार</span> (Hindi Headnote)',
    'हिन्दी सार (Hindi Headnote)'],
  ['components/analysis/FirEvidenceAnalysisClient.tsx',
    '(<span lang="pa">ਰਪਟ · ਚਾਲਾਨ · ਮੌਕਾ ਨਕਸ਼ਾ · ਬਰਾਮਦਗੀ ਮੀਮੋ</span>)',
    '(ਰਪਟ · ਚਾਲਾਨ · ਮੌਕਾ ਨਕਸ਼ਾ · ਬਰਾਮਦਗੀ ਮੀਮੋ)'],
  ['components/practice-lab/SpecialStatuteLessonPanel.tsx',
    'Additional Draft Study Sections · <span lang="pa">ਵਾਧੂ ਖਰੜਾ ਅਧਿਐਨ ਭਾਗ</span>',
    'Additional Draft Study Sections · ਵਾਧੂ ਖਰੜਾ ਅਧਿਐਨ ਭਾਗ'],
  ['components/practice-lab/SpecialStatuteLessonPanel.tsx',
    'Hindi Draft · <span lang="hi">हिंदी खरड़ा</span>',
    'Hindi Draft · हिंदी खरड़ा'],
  ['components/tutor/AdvancedLegalTutorPanel.tsx',
    'Search EN / <span lang="pa">ਪੰਜਾਬੀ</span> / <span lang="hi">हिन्दी</span> Legal Terms',
    'Search EN / ਪੰਜਾਬੀ / हिन्दी Legal Terms'],
  ['components/updates/PunjabPracticeBulletinPanel.tsx',
    'Search Bulletin (EN / <span lang="pa">ਪੰਜਾਬੀ</span> / <span lang="hi">हिन्दी</span>)',
    'Search Bulletin (EN / ਪੰਜਾਬੀ / हिन्दी)'],
  ['components/digests/LegalDigestsBilingualClient.tsx',
    '<span lang="pa">ਪੰਜਾਬੀ</span> (Gurmukhi):',
    '>ਪੰਜਾਬੀ (Gurmukhi):<'],
  ['components/digests/LegalDigestsBilingualClient.tsx',
    '<span lang="hi">हिन्दी</span>:',
    '>हिन्दी:<'],
  // Reverse case: English parenthetical inside a lang="pa" block.
  ['components/LessonDetailClient.tsx',
    '<span lang="pa">ਪੰਜਾਬੀ ਅਮਲੀ ਵਿਆਖਿਆ</span> <span lang="en">(Punjabi Gurmukhi)</span>',
    'ਪੰਜਾਬੀ ਅਮਲੀ ਵਿਆਖਿਆ (Punjabi Gurmukhi)'],
];

test('next26: mixed-language labels mark the PA/HI part with lang', () => {
  for (const [file, wrapped, bare] of WRAPPED) {
    const src = read(file);
    assert.ok(src.includes(wrapped), `${file}: expected ${wrapped}`);
    assert.ok(!src.includes(bare), `${file}: bare mixed label remains: ${bare}`);
  }
  assert.ok(WRAPPED.length >= 19, 'scan is load-bearing');
});

// Secondary-language value blocks rendered while the page language
// may be English (bilingual mode sets <html lang="en">), and dynamic
// headnote paragraphs whose language depends on which field won.
const BLOCKS: Array<[string, string]> = [
  ['components/JudgmentDetailClient.tsx', '<p lang="pa" className="text-sm text-[var(--ink-primary)] leading-relaxed">'],
  ['components/JudgmentDetailClient.tsx', '<p lang="hi" className="text-sm text-[var(--ink-primary)] leading-relaxed">'],
  ['components/JudgmentsPortalClient.tsx', '<p lang="pa" className="text-sm text-[var(--ink-secondary)] mt-2'],
  ['components/JudgmentsPortalClient.tsx', "lang={language === 'pa' && j.headnotePa ? 'pa' : language === 'hi' && j.headnoteHi ? 'hi' : 'en'}"],
  ['components/home/JudgmentsHomeSection.tsx', "lang={language === 'pa' && j.headnotePa ? 'pa' : language === 'hi' && j.headnoteHi ? 'hi' : 'en'}"],
  ['components/digests/LegalDigestsBilingualClient.tsx', '<span lang="pa">{entry.punjabiGurmukhi}</span>'],
  ['components/digests/LegalDigestsBilingualClient.tsx', '<span lang="hi">{entry.hindiDevanagari}</span>'],
  ['components/tutor/PracticeTutorClient.tsx', '<span lang="pa">{term.punjabiGurmukhi}</span>'],
];

test('next26: PA/HI value blocks carry lang, dynamic headnotes derive it', () => {
  for (const [file, snippet] of BLOCKS) {
    assert.ok(read(file).includes(snippet), `${file}: expected ${snippet}`);
  }
});

// Fields whose value is PA/HI text: lang on the control so entered
// text is announced in its own language. [file, field id, lang]
const FIELDS: Array<[string, string, string]> = [
  ['components/admin/AdminClient.tsx', 'admin-headnote-pa', 'pa'],
  ['components/admin/AdminClient.tsx', 'admin-headnote-hi', 'hi'],
  ['components/admin/AdminClient.tsx', 'admin-stage-title-pa', 'pa'],
  ['components/admin/AdminClient.tsx', 'admin-stage-title-hi', 'hi'],
  ['components/admin/AdminClient.tsx', 'admin-course-title-pa', 'pa'],
  ['components/admin/AdminClient.tsx', 'admin-course-title-hi', 'hi'],
  ['components/admin/LessonAuthoringPanel.tsx', 'lesson-authoring-punjabi-gurmukhi-title', 'pa'],
  ['components/admin/LessonAuthoringPanel.tsx', 'lesson-authoring-hindi-devanagari-title', 'hi'],
  ['components/admin/LessonAuthoringPanel.tsx', 'lesson-authoring-punjabi-gurmukhi-content-optional', 'pa'],
  ['components/admin/LessonAuthoringPanel.tsx', 'lesson-authoring-hindi-devanagari-content-optional', 'hi'],
  ['components/admin/DailyIntakePanel.tsx', 'daily-intake-punjabi-headnote-optional', 'pa'],
];

test('next26: PA/HI authoring fields carry lang on the control', () => {
  for (const [file, id, lang] of FIELDS) {
    const src = read(file);
    const tag = new RegExp(`<(?:input|textarea) id="${id}"[^>]*>`, 's').exec(src);
    assert.ok(tag, `${file}: field ${id} exists`);
    assert.ok(tag[0].includes(`lang="${lang}"`),
      `${file}: field ${id} must carry lang="${lang}"`);
  }
});

test('next26: pure-language reading-mode options carry lang', () => {
  const reader = read('components/advanced-practice/ChapterReader.tsx');
  assert.ok(reader.includes('<option value="pa" lang="pa">ਪੰਜਾਬੀ</option>'),
    'ChapterReader PA option');
  assert.ok(reader.includes('<option value="hi" lang="hi">हिन्दी</option>'),
    'ChapterReader HI option');
  const directory = read('components/advanced-practice/Directory.tsx');
  assert.ok(directory.includes('<option value="pa" lang="pa">ਪੰਜਾਬੀ</option>'),
    'Directory PA option');
});
