import { readBoundedRequestBytes } from '@/lib/ai-route-guard.server';

const MAX_JSON_BODY_BYTES = 256 * 1024;

export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  const bytes = await readBoundedRequestBytes(req, MAX_JSON_BODY_BYTES);
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('Request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}
