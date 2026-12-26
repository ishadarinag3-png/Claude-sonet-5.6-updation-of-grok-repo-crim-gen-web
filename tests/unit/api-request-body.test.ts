import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const API_DIR = path.join(process.cwd(), 'app/api');
const routes = (readdirSync(API_DIR, { recursive: true }) as string[])
  .filter((file) => file.endsWith('route.ts'))
  .map((file) => path.join(API_DIR, file))
  .filter((file) => existsSync(file) && /function POST/.test(readFileSync(file, 'utf8')))
  // Token-guarded routes reject before reading the body.
  .filter((file) => !readFileSync(file, 'utf8').includes('requireVerifiedAiCaller'));

const post = async (file: string, body: string): Promise<Response> => {
  const { POST } = await import(file);
  return POST(
    new NextRequest('http://localhost/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    })
  );
};

describe('public POST routes reject unusable request bodies', () => {
  for (const file of routes) {
    const name = path.relative(API_DIR, path.dirname(file));

    it(`${name}: null, array and scalar bodies are client errors`, async () => {
      for (const body of ['null', '[]', '1', '"x"']) {
        const res = await post(file, body);
        assert.ok(res.status >= 400 && res.status < 500, `${body} -> ${res.status}`);
      }
    });

    it(`${name}: every declared action survives a missing payload`, async () => {
      const source = readFileSync(file, 'utf8');
      const actions = [...source.matchAll(/action === '([a-z0-9_-]+)'/gi)].map((m) => m[1]);
      for (const action of actions) {
        const res = await post(file, JSON.stringify({ action }));
        assert.ok(res.status < 500, `${action} -> ${res.status}`);
      }
    });

    it(`${name}: bodies over the size limit are not processed`, async () => {
      const res = await post(file, JSON.stringify({ padding: 'a'.repeat(300 * 1024) }));
      assert.ok(res.status >= 400 && res.status < 500, `oversized -> ${res.status}`);
      assert.doesNotMatch(await res.text(), /"padding"/);
    });
  }
});
