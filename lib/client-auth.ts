/**
 * Client-side auth helpers for gated professional-tool POSTs.
 * Mirrors the existing Bearer pattern (PrecedentIntelligenceClient,
 * VerificationAuditClient): attach the Firebase ID token when signed in,
 * send no Authorization header when anonymous (server then returns 401).
 */

export type ClientLanguageMode = 'en' | 'pa' | 'hi' | 'bilingual' | 'en-pa';

type TokenUser = { getIdToken: () => Promise<string> } | null | undefined;

export async function authHeaders(user: TokenUser): Promise<Record<string, string>> {
  // Fail closed on malformed declarations: only a non-array object with a
  // callable getIdToken (own or prototype-carried, as on Firebase User)
  // may attach a header, and only a non-blank whitespace-free string
  // token is ever sent. Anything else is anonymous; the server 401s.
  if (!user || typeof user !== 'object' || Array.isArray(user)) return {};
  try {
    const getIdToken: unknown = user.getIdToken;
    if (typeof getIdToken !== 'function') return {};
    const token: unknown = await getIdToken.call(user);
    if (typeof token !== 'string') return {};
    const trimmed = token.trim();
    if (!trimmed || /\s/.test(trimmed)) return {};
    return { Authorization: 'Bearer ' + trimmed };
  } catch {
    return {};
  }
}

export async function jsonAuthHeaders(user: TokenUser): Promise<Record<string, string>> {
  return { 'Content-Type': 'application/json', ...(await authHeaders(user)) };
}

const SIGN_IN_MESSAGE: Record<'en' | 'pa' | 'hi', string> = {
  en: 'Sign in with a verified account to use this tool. You are not signed in, so the server refused the request (401).',
  pa: 'ਇਸ ਟੂਲ ਦੀ ਵਰਤੋਂ ਲਈ ਤਸਦੀਕਸ਼ੁਦਾ ਖਾਤੇ ਨਾਲ ਸਾਈਨ ਇਨ ਕਰੋ। ਤੁਸੀਂ ਸਾਈਨ ਇਨ ਨਹੀਂ ਹੋ, ਇਸ ਲਈ ਸਰਵਰ ਨੇ ਬੇਨਤੀ ਰੱਦ ਕਰ ਦਿੱਤੀ (401)।',
  hi: 'इस टूल का उपयोग करने के लिए सत्यापित खाते से साइन इन करें। आप साइन इन नहीं हैं, इसलिए सर्वर ने अनुरोध अस्वीकार कर दिया (401)।',
};

const UPGRADE_MESSAGE: Record<'en' | 'pa' | 'hi', string> = {
  en: 'This feature is not included in your current plan (403). Paid plans are not open yet during preview; the verified owner account can access it.',
  pa: 'ਇਹ ਸੁਵਿਧਾ ਤੁਹਾਡੀ ਮੌਜੂਦਾ ਯੋਜਨਾ ਵਿੱਚ ਸ਼ਾਮਲ ਨਹੀਂ ਹੈ (403)। ਪੂਰਵ-ਝਲਕ ਦੌਰਾਨ ਭੁਗਤਾਨ ਯੋਜਨਾਵਾਂ ਅਜੇ ਖੁੱਲ੍ਹੀਆਂ ਨਹੀਂ ਹਨ; ਤਸਦੀਕਸ਼ੁਦਾ ਮਾਲਕ ਖਾਤਾ ਇਸ ਦੀ ਵਰਤੋਂ ਕਰ ਸਕਦਾ ਹੈ।',
  hi: 'यह सुविधा आपकी वर्तमान योजना में शामिल नहीं है (403)। पूर्वावलोकन के दौरान भुगतान योजनाएँ अभी खुली नहीं हैं; सत्यापित मालिक खाता इसका उपयोग कर सकता है।',
};

const OWNER_MESSAGE: Record<'en' | 'pa' | 'hi', string> = {
  en: 'Access is restricted for this account (403). Verify your email and sign in again; some actions are limited to the verified sole-owner account, and a plan upgrade will not unlock those.',
  pa: 'ਇਸ ਖਾਤੇ ਲਈ ਪਹੁੰਚ ਸੀਮਤ ਹੈ (403)। ਆਪਣਾ ਈਮੇਲ ਤਸਦੀਕ ਕਰਕੇ ਦੁਬਾਰਾ ਸਾਈਨ ਇਨ ਕਰੋ; ਕੁਝ ਕਾਰਵਾਈਆਂ ਸਿਰਫ਼ ਤਸਦੀਕਸ਼ੁਦਾ ਇਕੱਲੇ ਮਾਲਕ ਖਾਤੇ ਲਈ ਹਨ ਅਤੇ ਯੋਜਨਾ ਅੱਪਗ੍ਰੇਡ ਨਾਲ ਨਹੀਂ ਖੁੱਲ੍ਹਣਗੀਆਂ।',
  hi: 'इस खाते के लिए पहुँच सीमित है (403)। अपना ईमेल सत्यापित करके फिर साइन इन करें; कुछ क्रियाएँ केवल सत्यापित एकल-मालिक खाते तक सीमित हैं और योजना अपग्रेड से नहीं खुलेंगी।',
};

function localize(
  messages: Record<'en' | 'pa' | 'hi', string>,
  language: ClientLanguageMode
): string {
  if (language === 'pa') return messages.pa;
  if (language === 'hi') return messages.hi;
  if (language === 'bilingual' || language === 'en-pa') return `${messages.en} ${messages.pa}`;
  return messages.en;
}

/**
 * Honest message for gated-route denials, or null for other statuses.
 * 401 = not signed in / unverified. 403 with ENTITLEMENT_REQUIRED or
 * INSUFFICIENT_CREDITS = plan does not include the feature; any other
 * 403 on these routes is the sole-owner gate.
 */
export function gatedRequestMessage(
  status: number,
  payload: unknown,
  language: ClientLanguageMode = 'en'
): string | null {
  if (status === 401) return localize(SIGN_IN_MESSAGE, language);
  if (status === 403) {
    // Only an own, string `code` on a plain payload record is trusted,
    // read exactly once; arrays, prototype-carried codes, non-string
    // codes (incl. toString claims) and throwing getters fail closed
    // to the sole-owner message.
    let code = '';
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      try {
        if (Object.prototype.hasOwnProperty.call(payload, 'code')) {
          const raw: unknown = (payload as { code?: unknown }).code;
          if (typeof raw === 'string') code = raw;
        }
      } catch {
        code = '';
      }
    }
    if (code === 'ENTITLEMENT_REQUIRED' || code === 'INSUFFICIENT_CREDITS') {
      return localize(UPGRADE_MESSAGE, language);
    }
    return localize(OWNER_MESSAGE, language);
  }
  return null;
}
