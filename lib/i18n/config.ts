function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const SUPPORTED_LOCALES = deepFreeze(['en', 'pa', 'hi'] as const);
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export type ReadingLanguageMode = SupportedLocale | 'bilingual';

export interface LocaleDefinition {
  code: SupportedLocale;
  bcp47: string;
  englishName: string;
  nativeName: string;
  script: 'Latin' | 'Gurmukhi' | 'Devanagari';
  direction: 'ltr';
  encoding: 'UTF-8';
  sampleVerificationPhrase: string;
}

export const LOCALE_REGISTRY: Record<SupportedLocale, LocaleDefinition> = deepFreeze({
  en: {
    code: 'en',
    bcp47: 'en-IN',
    englishName: 'English',
    nativeName: 'English',
    script: 'Latin',
    direction: 'ltr',
    encoding: 'UTF-8',
    sampleVerificationPhrase: 'Criminal Law Practice Academy — Learn the Law. Understand the Courts.',
  },
  pa: {
    code: 'pa',
    bcp47: 'pa-IN',
    englishName: 'Punjabi',
    nativeName: 'ਪੰਜਾਬੀ',
    script: 'Gurmukhi',
    direction: 'ltr',
    encoding: 'UTF-8',
    sampleVerificationPhrase: 'ਫੌਜਦਾਰੀ ਕਾਨੂੰਨ ਅਭਿਆਸ ਅਕੈਡਮੀ — ਸੰਗਰੂਰ ਅਤੇ ਸੁਨਾਮ ਅਦਾਲਤਾਂ',
  },
  hi: {
    code: 'hi',
    bcp47: 'hi-IN',
    englishName: 'Hindi',
    nativeName: 'हिन्दी',
    script: 'Devanagari',
    direction: 'ltr',
    encoding: 'UTF-8',
    sampleVerificationPhrase: 'आपराधिक विधि अभ्यास अकादमी — भारतीय नागरिक सुरक्षा संहिता',
  },
});

export const DEFAULT_LOCALE: SupportedLocale = 'en';

export const TRANSLATION_NAMESPACES = deepFreeze([
  'common',
  'navigation',
  'modules',
  'roadmap',
  'judgments',
  'glossary',
  'drafting',
] as const);

export type TranslationNamespace = (typeof TRANSLATION_NAMESPACES)[number];

export function isSupportedLocale(value: string): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

const MAX_SCRIPT_CHECK_LENGTH = 1_000_000;

export function verifyUtf8ScriptIntegrity(
  text: string,
  expectedScript?: 'Gurmukhi' | 'Devanagari'
): boolean {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_SCRIPT_CHECK_LENGTH) {
    return false;
  }
  if (expectedScript !== undefined && expectedScript !== 'Gurmukhi' && expectedScript !== 'Devanagari') {
    return false;
  }
  let decoded: string;
  try {
    const encoded = new TextEncoder().encode(text);
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(encoded);
  } catch {
    return false;
  }
  if (decoded !== text) return false;
  if (expectedScript === 'Gurmukhi') {
    return /[\u0A00-\u0A7F]/.test(text);
  }
  if (expectedScript === 'Devanagari') {
    // Exclude the shared danda punctuation U+0964/U+0965: it also terminates
    // Gurmukhi sentences, so it alone does not prove Devanagari script.
    return /[\u0900-\u0963\u0966-\u097F]/.test(text);
  }
  return true;
}
