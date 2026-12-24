import firebaseConfig from './firebase-applet-config.json';
import { validateRuntimeEnvironment } from './lib/env';

/**
 * Startup env validation (SECURITY-AUDIT F13 / BUG-010): Next.js calls
 * register() once when the server starts (not during `next build`), so this
 * is the live wiring for validateRuntimeEnvironment. It fails closed only
 * on hard errors — Criminal/Civil isolation breach, a NEXT_PUBLIC_* secret,
 * malformed APP_URL, or production secret misconfiguration (external AI
 * enabled without a >=32-char RESEARCH_TOKEN_SECRET / Gemini key, or a
 * too-short research secret configured in production). Those are unsafe in
 * every environment, so they block dev too. Absent optional variables
 * (Gemini key, APP_URL) are warnings only and never block dev/test/preview
 * startup. Error text names variables, never their values.
 */
export function register(): void {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const report = validateRuntimeEnvironment(firebaseConfig);
  for (const warning of report.warnings) {
    console.warn(`[CLPA env] ${warning}`);
  }
  if (!report.ok) {
    throw new Error(`[CLPA env] Refusing startup: ${report.errors.join(' ')}`);
  }
}
