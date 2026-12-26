import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractGroundingSources,
  groundingSourcesStep,
  MAX_GROUNDING_SOURCES,
  MAX_GROUNDING_TITLE_LENGTH,
  MAX_GROUNDING_URL_LENGTH,
} from '../../lib/grounding-sources';

const chunk = (uri: unknown, title?: unknown) => ({ web: { uri, title } });

describe('extractGroundingSources', () => {
  it('keeps http/https sources with title and url', () => {
    assert.deepEqual(
      extractGroundingSources([
        chunk('https://indiacode.nic.in/handle/123', 'India Code'),
        chunk('http://example.com/a', 'Example'),
      ]),
      [
        { title: 'India Code', url: 'https://indiacode.nic.in/handle/123' },
        { title: 'Example', url: 'http://example.com/a' },
      ],
    );
  });

  it('drops non-http(s) schemes and invalid URLs', () => {
    assert.deepEqual(
      extractGroundingSources([
        chunk('javascript:alert(1)', 'xss'),
        chunk('data:text/html;base64,PHNjcmlwdD4=', 'data'),
        chunk('file:///etc/passwd', 'file'),
        chunk('ftp://example.com/x', 'ftp'),
        chunk('//example.com/protocol-relative', 'pr'),
        chunk('not a url', 'junk'),
        chunk('', 'empty'),
        chunk(undefined, 'missing'),
        chunk(42, 'number'),
        null,
        'string-chunk',
        {},
        { web: null },
        chunk('https://sci.gov.in/', 'SCI'),
      ]),
      [{ title: 'SCI', url: 'https://sci.gov.in/' }],
    );
  });

  it('strips embedded username/password credentials', () => {
    assert.deepEqual(
      extractGroundingSources([
        chunk('https://user:secret@highcourtchd.gov.in/case', 'HC'),
        chunk('https://token@example.com/', 'T'),
      ]),
      [
        { title: 'HC', url: 'https://highcourtchd.gov.in/case' },
        { title: 'T', url: 'https://example.com/' },
      ],
    );
  });

  it('de-dupes by normalised URL (case, default port, fragment, credentials)', () => {
    const sources = extractGroundingSources([
      chunk('HTTPS://Example.COM:443/path#section1', 'First'),
      chunk('https://example.com/path#section2', 'Dupe fragment'),
      chunk('https://user:pw@example.com/path', 'Dupe creds'),
      chunk('https://example.com/path?x=1', 'Different query'),
      chunk('http://example.com:80/path', 'Different scheme'),
    ]);
    assert.deepEqual(sources, [
      { title: 'First', url: 'https://example.com/path' },
      { title: 'Different query', url: 'https://example.com/path?x=1' },
      { title: 'Different scheme', url: 'http://example.com/path' },
    ]);
  });

  it('drops oversized URLs', () => {
    const long = `https://example.com/${'a'.repeat(MAX_GROUNDING_URL_LENGTH)}`;
    assert.deepEqual(extractGroundingSources([chunk(long, 'Long')]), []);
  });

  it('caps title length and collapses whitespace/control characters', () => {
    const [capped] = extractGroundingSources([
      chunk('https://example.com/', 'T'.repeat(MAX_GROUNDING_TITLE_LENGTH + 500)),
    ]);
    assert.equal(capped.title.length, MAX_GROUNDING_TITLE_LENGTH);

    const [cleaned] = extractGroundingSources([
      chunk('https://example.com/', '  India\n\tCode\u0000  Act  '),
    ]);
    assert.equal(cleaned.title, 'India Code Act');
  });

  it('falls back to the cleaned URL when title is missing or blank', () => {
    assert.deepEqual(extractGroundingSources([chunk('https://example.com/x')]), [
      { title: 'https://example.com/x', url: 'https://example.com/x' },
    ]);
    assert.deepEqual(extractGroundingSources([chunk('https://example.com/x', '   ')]), [
      { title: 'https://example.com/x', url: 'https://example.com/x' },
    ]);
    assert.deepEqual(extractGroundingSources([chunk('https://example.com/x', 7)]), [
      { title: 'https://example.com/x', url: 'https://example.com/x' },
    ]);
  });

  it('caps the number of sources', () => {
    const many = Array.from({ length: MAX_GROUNDING_SOURCES + 25 }, (_, i) =>
      chunk(`https://example.com/${i}`, `S${i}`),
    );
    const sources = extractGroundingSources(many);
    assert.equal(sources.length, MAX_GROUNDING_SOURCES);
    assert.equal(sources[0].url, 'https://example.com/0');
  });

  it('tolerates non-array input', () => {
    assert.deepEqual(extractGroundingSources(undefined), []);
    assert.deepEqual(extractGroundingSources(null), []);
    assert.deepEqual(extractGroundingSources('nope'), []);
    assert.deepEqual(extractGroundingSources([]), []);
  });
});

describe('groundingSourcesStep', () => {
  it('never claims verification and says references are provider-returned', () => {
    for (const n of [0, 1, 7]) {
      const step = groundingSourcesStep(n);
      assert.match(step, /provider-returned/);
      assert.match(step, /not independently verified/);
      assert.doesNotMatch(step, /^Verified/);
      assert.ok(step.includes(String(n)));
    }
    assert.match(groundingSourcesStep(1), /1 provider-returned source reference\b/);
    assert.match(groundingSourcesStep(2), /2 provider-returned source references\b/);
  });
});
