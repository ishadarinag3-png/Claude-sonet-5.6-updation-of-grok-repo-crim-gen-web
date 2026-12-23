import firebaseConfig from './firebase-applet-config.json';
import { validateRuntimeEnvironment } from './lib/env';

/**
 * Startup env validation. Fails closed only on hard errors (isolation breach,
 * public Gemini key, or production external-AI without required secrets).
 * Warnings (e.g. AI disabled / key absent in preview) never block startup.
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
