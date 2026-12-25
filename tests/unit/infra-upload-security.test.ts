import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  MAX_AI_UPLOAD_BYTES,
  sanitizeAiSvg,
  validateAiUpload,
} from '../../lib/ai-upload-security.server';

const consent = {
  externalAiConsent: 'true',
  piiAttestation: 'no-confidential-pii',
};
const bytes = (s: string) => new TextEncoder().encode(s);
const pdf = bytes('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const zipWith = (...names: string[]) =>
  bytes(names.map((n) => `PK\x03\x04${' '.repeat(26)}${n}`).join(''));

describe('AI upload security gate', () => {
  it('accepts only magic-byte verified PDF with matching MIME/extension and consent', () => {
    const ok = validateAiUpload({ bytes: pdf, fileName: 'judgment.pdf', declaredMime: 'application/pdf', prompt: 'Summarise', ...consent });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.mimeType, 'application/pdf');

    for (const bad of [
      { bytes: bytes('MZ executable'), fileName: 'judgment.pdf', declaredMime: 'application/pdf' },
      { bytes: pdf, fileName: 'judgment.pdf', declaredMime: 'text/plain' },
      { bytes: pdf, fileName: 'judgment.txt', declaredMime: 'application/pdf' },
      { bytes: pdf, fileName: 'judgment.pdf', declaredMime: 'application/octet-stream' },
      { bytes: bytes('%PDF-1.7 /OpenAction /JavaScript %%EOF'), fileName: 'x.pdf', declaredMime: 'application/pdf' },
    ]) {
      const result = validateAiUpload({ ...bad, prompt: '', ...consent });
      assert.equal(result.ok, false, JSON.stringify(bad.fileName));
    }
  });

  it('distinguishes OOXML containers by required internal parts', () => {
    const docx = zipWith('[Content_Types].xml', 'word/document.xml');
    assert.equal(validateAiUpload({ bytes: docx, fileName: 'a.docx', declaredMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', prompt: '', ...consent }).ok, true);
    assert.equal(validateAiUpload({ bytes: docx, fileName: 'a.xlsx', declaredMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', prompt: '', ...consent }).ok, false);
    assert.equal(validateAiUpload({ bytes: zipWith('[Content_Types].xml', 'xl/workbook.xml'), fileName: 'a.xlsx', declaredMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', prompt: '', ...consent }).ok, true);
    assert.equal(validateAiUpload({ bytes: zipWith('word/document.xml'), fileName: 'a.docx', declaredMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', prompt: '', ...consent }).ok, false);
  });

  it('validates UTF-8 text/CSV, rejects binary/NUL and oversize', () => {
    assert.equal(validateAiUpload({ bytes: bytes('ਪੰਜਾਬੀ judgment'), fileName: 'a.txt', declaredMime: 'text/plain', prompt: '', ...consent }).ok, true);
    assert.equal(validateAiUpload({ bytes: new Uint8Array([65, 0, 66]), fileName: 'a.txt', declaredMime: 'text/plain', prompt: '', ...consent }).ok, false);
    assert.equal(validateAiUpload({ bytes: new Uint8Array([0xff, 0xfe, 65]), fileName: 'a.csv', declaredMime: 'text/csv', prompt: '', ...consent }).ok, false);
    const big = new Uint8Array(MAX_AI_UPLOAD_BYTES + 1);
    big.set(pdf);
    const result = validateAiUpload({ bytes: big, fileName: 'a.pdf', declaredMime: 'application/pdf', prompt: '', ...consent });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 413);
  });

  it('fails closed without explicit external-AI consent and PII attestation', () => {
    for (const gate of [
      {},
      { externalAiConsent: 'false', piiAttestation: 'no-confidential-pii' },
      { externalAiConsent: 'true' },
      { externalAiConsent: 'true', piiAttestation: 'yes' },
    ]) {
      const result = validateAiUpload({ bytes: pdf, fileName: 'a.pdf', declaredMime: 'application/pdf', prompt: '', ...gate });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, 'AI_UPLOAD_CONSENT_REQUIRED');
    }
  });

  it('blocks detectable PII/confidential markers in prompt, filename and text before external AI', () => {
    for (const input of [
      { bytes: pdf, fileName: 'a.pdf', declaredMime: 'application/pdf', prompt: 'Call 9876543210' },
      { bytes: pdf, fileName: 'client-note-aadhaar.pdf', declaredMime: 'application/pdf', prompt: '' },
      { bytes: bytes('email person@example.com'), fileName: 'a.txt', declaredMime: 'text/plain', prompt: '' },
      { bytes: bytes('Aadhaar 1234 5678 9012'), fileName: 'a.csv', declaredMime: 'text/csv', prompt: '' },
    ]) {
      const result = validateAiUpload({ ...input, ...consent });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, 'AI_UPLOAD_PII_BLOCKED');
    }
  });

  it('sanitises AI SVG server-side and rejects non-SVG/oversize', () => {
    const dirty = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><foreignObject><iframe src="https://evil.test"/></foreignObject><a href="javascript:alert(1)"><rect width="10" height="10" style="fill:url(https://evil.test/x)"/></a><image href="https://evil.test/x.png"/><circle r="4" fill="#fff"/></svg>`;
    const clean = sanitizeAiSvg(dirty);
    assert.equal(clean.ok, true);
    if (clean.ok) {
      assert.doesNotMatch(clean.svg, /script|foreignObject|iframe|onload|javascript:|evil\.test|<image/i);
      assert.match(clean.svg, /<circle/);
    }
    assert.equal(sanitizeAiSvg('<html>no</html>').ok, false);
    assert.equal(sanitizeAiSvg(`<svg>${'x'.repeat(600_000)}</svg>`).ok, false);
  });

  it('wires gate before usage reservation/external AI and sanitises diagram SVG', () => {
    const analyze = readFileSync(new URL('../../app/api/ai/analyze-doc/route.ts', import.meta.url), 'utf8');
    assert.ok(analyze.indexOf('const validation = validateAiUpload') < analyze.indexOf('usage = await reserveAiRouteUsage'));
    assert.match(analyze, /externalAiConsent/);
    assert.match(analyze, /piiAttestation/);
    const diagram = readFileSync(new URL('../../app/api/ai/diagram-layers/route.ts', import.meta.url), 'utf8');
    assert.match(diagram, /sanitizeAiSvg/);
    const ui = readFileSync(new URL('../../components/AiChamberSection.tsx', import.meta.url), 'utf8');
    assert.match(ui, /externalAiConsent/);
    assert.match(ui, /no-confidential-pii/);
  });
});
