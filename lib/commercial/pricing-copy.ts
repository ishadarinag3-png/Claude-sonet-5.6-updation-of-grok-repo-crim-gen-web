import type { LanguageMode } from '@/lib/legal-data';

export interface PricingCopyEntry {
  en: string;
  pa: string;
  hi: string;
}

// TODO(Sim review): PA/HI pricing chrome translations, i18n audit 2026-12-24.
export const PRICING_COPY = {
  heading: { en: 'Pricing Preview', pa: 'ਕੀਮਤ ਪ੍ਰੀਵਿਊ', hi: 'मूल्य पूर्वावलोकन' },
  banner: {
    en: 'Coming soon — payments are not enabled and no purchase is offered. Prices below are unapproved examples only.',
    pa: 'ਜਲਦੀ ਆ ਰਿਹਾ ਹੈ — ਭੁਗਤਾਨ ਸਮਰੱਥ ਨਹੀਂ ਹਨ ਅਤੇ ਕੋਈ ਖਰੀਦ ਪੇਸ਼ ਨਹੀਂ ਕੀਤੀ ਜਾਂਦੀ। ਹੇਠਾਂ ਦਿੱਤੀਆਂ ਕੀਮਤਾਂ ਸਿਰਫ਼ ਅਣਮਨਜ਼ੂਰ ਉਦਾਹਰਣਾਂ ਹਨ।',
    hi: 'जल्द आ रहा है — भुगतान सक्षम नहीं हैं और कोई खरीद प्रस्तावित नहीं है। नीचे दी गई कीमतें केवल अस्वीकृत उदाहरण हैं।',
  },
  perMonth: { en: '/month (example only)', pa: '/ਮਹੀਨਾ (ਸਿਰਫ਼ ਉਦਾਹਰਣ)', hi: '/माह (केवल उदाहरण)' },
  seat: { en: 'seat', pa: 'ਸੀਟ', hi: 'सीट' },
  seats: { en: 'seats', pa: 'ਸੀਟਾਂ', hi: 'सीटें' },
  aiCredits: { en: 'AI credits/month', pa: 'AI ਕ੍ਰੈਡਿਟ/ਮਹੀਨਾ', hi: 'AI क्रेडिट/माह' },
  notForPurchase: { en: 'Not for purchase', pa: 'ਖਰੀਦ ਲਈ ਨਹੀਂ', hi: 'खरीद के लिए नहीं' },
  featuresIncluded: { en: 'features included', pa: 'ਸੁਵਿਧਾਵਾਂ ਸ਼ਾਮਲ', hi: 'सुविधाएँ शामिल' },
  planPreviewAria: { en: 'Plan preview', pa: 'ਯੋਜਨਾ ਪ੍ਰੀਵਿਊ', hi: 'योजना पूर्वावलोकन' },
  statusComingSoon: {
    en: 'Coming soon — payments are not switched on',
    pa: 'ਜਲਦੀ ਆ ਰਿਹਾ ਹੈ — ਭੁਗਤਾਨ ਚਾਲੂ ਨਹੀਂ ਹਨ',
    hi: 'जल्द आ रहा है — भुगतान चालू नहीं हैं',
  },
  statusPaymentsOn: {
    en: 'Payments switched on',
    pa: 'ਭੁਗਤਾਨ ਚਾਲੂ ਹਨ',
    hi: 'भुगतान चालू हैं',
  },
  home: { en: 'Home', pa: 'ਮੁੱਖ ਪੰਨਾ', hi: 'मुख्य पृष्ठ' },
  academyHome: { en: 'Academy Home', pa: 'ਅਕੈਡਮੀ ਮੁੱਖ ਪੰਨਾ', hi: 'अकादमी मुख्य पृष्ठ' },
} as const;

// Shared chrome copy: deep-frozen so no caller can rewrite the
// payments-off banner (or any entry) at runtime.
for (const entry of Object.values(PRICING_COPY)) Object.freeze(entry);
Object.freeze(PRICING_COPY);

/**
 * Selected-language resolution (Sim order 2026-12-26): en/pa/hi show only
 * that language; bilingual shows EN+PA academy convention. Never stacks
 * all three languages.
 */
export function pickPricingCopy(copy: PricingCopyEntry, language: LanguageMode): string {
  // Snapshot each locale once; malformed/throwing/non-string declarations
  // resolve to empty (or the English entry), never a throw, a prototype
  // value, or a flipped second read. A bogus language shows English only.
  const read = (locale: 'en' | 'pa' | 'hi'): string => {
    try {
      const value =
        copy && typeof copy === 'object' ? (copy as unknown as Record<string, unknown>)[locale] : undefined;
      return typeof value === 'string' ? value : '';
    } catch {
      return '';
    }
  };
  if (language === 'bilingual') {
    const en = read('en');
    const pa = read('pa');
    return en && pa ? `${en} · ${pa}` : en || pa;
  }
  if (language === 'pa' || language === 'hi') return read(language);
  return read('en');
}
