import Link from 'next/link';
import { ArrowLeft, BookOpen, Scale } from 'lucide-react';

// Trilingual guest copy (EN/PA/HI), matching the pricing-page pattern.
// PA/HI drafts pending Sim naturalness review.
const COPY = {
  kicker: {
    en: 'HTTP 404 · Record Not Found',
    pa: 'HTTP 404 · ਰਿਕਾਰਡ ਨਹੀਂ ਮਿਲਿਆ',
    hi: 'HTTP 404 · रिकॉर्ड नहीं मिला',
  },
  heading: {
    en: 'Requested Legal Reference Not Found',
    pa: 'ਮੰਗਿਆ ਕਾਨੂੰਨੀ ਹਵਾਲਾ ਨਹੀਂ ਮਿਲਿਆ',
    hi: 'माँगा गया कानूनी संदर्भ नहीं मिला',
  },
  body: {
    en: 'The requested module, lesson, or practice page does not exist at this URL. Return to the Criminal Law Practice Academy directory or open the Punjab Practice Lab to continue your study.',
    pa: 'ਮੰਗਿਆ ਮੋਡੀਊਲ, ਪਾਠ ਜਾਂ ਅਭਿਆਸ ਪੰਨਾ ਇਸ URL ਉੱਤੇ ਮੌਜੂਦ ਨਹੀਂ ਹੈ। ਆਪਣੀ ਪੜ੍ਹਾਈ ਜਾਰੀ ਰੱਖਣ ਲਈ ਕ੍ਰਿਮੀਨਲ ਲਾਅ ਪ੍ਰੈਕਟਿਸ ਅਕੈਡਮੀ ਦੀ ਡਾਇਰੈਕਟਰੀ ਵੱਲ ਵਾਪਸ ਜਾਓ ਜਾਂ ਪੰਜਾਬ ਪ੍ਰੈਕਟਿਸ ਲੈਬ ਖੋਲ੍ਹੋ।',
    hi: 'माँगा गया मॉड्यूल, पाठ या अभ्यास पृष्ठ इस URL पर मौजूद नहीं है। अपनी पढ़ाई जारी रखने के लिए क्रिमिनल लॉ प्रैक्टिस अकादमी की निर्देशिका पर वापस जाएँ या पंजाब प्रैक्टिस लैब खोलें।',
  },
  home: { en: 'Return Home', pa: 'ਮੁੱਖ ਪੰਨੇ ਵੱਲ ਵਾਪਸ', hi: 'मुख्य पृष्ठ पर वापस' },
  directory: {
    en: 'Open Curriculum Directory',
    pa: 'ਪਾਠਕ੍ਰਮ ਡਾਇਰੈਕਟਰੀ ਖੋਲ੍ਹੋ',
    hi: 'पाठ्यक्रम निर्देशिका खोलें',
  },
  lab: { en: 'Punjab Practice Lab', pa: 'ਪੰਜਾਬ ਪ੍ਰੈਕਟਿਸ ਲੈਬ', hi: 'पंजाब प्रैक्टिस लैब' },
};

const tri = (copy: { en: string; pa: string; hi: string }) => (
  <>
    {copy.en} · <span lang="pa">{copy.pa}</span> · <span lang="hi">{copy.hi}</span>
  </>
);

export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-[820px] px-4 sm:px-6 py-16 sm:py-24">
      <div className="border border-[var(--border-ornamental)] bg-[var(--bg-surface)] p-8 sm:p-10 space-y-5">
        <div className="flex items-center gap-2 text-xs font-mono-legal uppercase tracking-wider text-[var(--link-color)]">
          <Scale className="w-4 h-4" aria-hidden="true" />
          <span>{tri(COPY.kicker)}</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[var(--ink-primary)]">
          {tri(COPY.heading)}
        </h1>
        <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">{COPY.body.en}</p>
        <p lang="pa" className="text-sm text-[var(--ink-secondary)] leading-relaxed">{COPY.body.pa}</p>
        <p lang="hi" className="text-sm text-[var(--ink-secondary)] leading-relaxed">{COPY.body.hi}</p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[var(--accent-burgundy)] text-white hover:bg-[var(--accent-burgundy-hover)]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{tri(COPY.home)}</span>
          </Link>
          <Link
            href="/courses"
            className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-medium border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)]"
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            <span>{tri(COPY.directory)}</span>
          </Link>
          <Link
            href="/practice-lab"
            className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-medium border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--accent-burgundy)]"
          >
            <span>{tri(COPY.lab)}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
