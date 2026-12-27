import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error bun:test types are not installed; bun provides it at runtime
import { mock } from 'bun:test';
import {
  getMobileViewportSnapshot,
  subscribeToMobileViewport,
} from '../../hooks/use-mobile';
import {
  detectConfidentialOrPiiContent,
  evaluateClientStorageWrite,
  safeSetLocalStorageItem,
} from '../../lib/storage-privacy-guard';

const as = <T,>(v: unknown): T => v as T;

// Controllable Firestore page source for readPages (same isolation pattern
// as infra-legaldata2: delegate to the real module after this file and
// restore mocks so downstream suites see production behaviour).
const actualFirestore = (await import(
  'firebase/firestore?real' as string
)) as typeof import('firebase/firestore');
let pageImpl: () => unknown = () => ({ docs: [], size: 0 });
let mocksActive = true;
after(() => {
  mocksActive = false;
  mock.restore();
});
beforeEach(() => {
  pageImpl = () => ({ docs: [], size: 0 });
});
mock.module('firebase/firestore', () => ({
  ...actualFirestore,
  getDocsFromServer: async (...args: unknown[]) =>
    mocksActive
      ? pageImpl()
      : (actualFirestore.getDocsFromServer as (...a: unknown[]) => unknown)(...args),
  query: (...args: unknown[]) =>
    mocksActive ? args[0] : (actualFirestore.query as (...a: unknown[]) => unknown)(...args),
  startAfter: (...args: unknown[]) =>
    mocksActive
      ? args[0]
      : (actualFirestore.startAfter as (...a: unknown[]) => unknown)(...args),
}));

function withWindow(value: unknown, fn: () => void) {
  const had = 'window' in globalThis;
  const prev = (globalThis as Record<string, unknown>).window;
  Object.defineProperty(globalThis, 'window', { value, configurable: true, writable: true });
  try {
    fn();
  } finally {
    if (had) {
      Object.defineProperty(globalThis, 'window', { value: prev, configurable: true, writable: true });
    } else {
      delete (globalThis as Record<string, unknown>).window;
    }
  }
}

describe('hooks-residual: use-mobile subscription cleanup / legacy Safari', () => {
  it('falls back to addListener/removeListener when addEventListener is absent', () => {
    const added: unknown[] = [];
    const removed: unknown[] = [];
    const mql = {
      addListener: (cb: unknown) => added.push(cb),
      removeListener: (cb: unknown) => removed.push(cb),
    };
    withWindow({ matchMedia: () => mql, innerWidth: 390 }, () => {
      const cb = () => {};
      const cleanup = subscribeToMobileViewport(cb);
      assert.deepEqual(added, [cb]);
      cleanup();
      cleanup(); // double cleanup must not remove twice / throw
      assert.deepEqual(removed, [cb]);
    });
  });

  it('modern addEventListener path still registers and cleans up exactly once', () => {
    const calls: string[] = [];
    const mql = {
      addEventListener: (type: string) => calls.push(`add:${type}`),
      removeEventListener: (type: string) => calls.push(`remove:${type}`),
    };
    withWindow({ matchMedia: () => mql, innerWidth: 1280 }, () => {
      const cleanup = subscribeToMobileViewport(() => {});
      cleanup();
      cleanup();
      assert.deepEqual(calls, ['add:change', 'remove:change']);
    });
  });

  it('missing/throwing matchMedia never crashes subscribe or snapshot', () => {
    for (const win of [
      { innerWidth: 390 },
      { matchMedia: () => { throw new Error('blocked'); }, innerWidth: 390 },
      { matchMedia: () => null, innerWidth: 390 },
      { matchMedia: 'nope', innerWidth: 390 },
    ]) {
      withWindow(win, () => {
        const cleanup = subscribeToMobileViewport(() => {});
        assert.equal(typeof cleanup, 'function');
        cleanup();
        assert.equal(getMobileViewportSnapshot(), true);
      });
    }
    withWindow(undefined, () => {
      assert.equal(getMobileViewportSnapshot(), false);
      subscribeToMobileViewport(() => {})();
    });
  });

  it('snapshot is breakpoint-exact and refuses non-finite widths', () => {
    for (const [width, expected] of [[767, true], [768, false], [0, true], [Number.NaN, false], [Number.POSITIVE_INFINITY, false], ['390', false]] as const) {
      withWindow({ innerWidth: width }, () => {
        assert.equal(getMobileViewportSnapshot(), expected, String(width));
      });
    }
  });
});

describe('hooks-residual: storage guard private-mode / flipping getter / PII shapes', () => {
  it('window.localStorage access throwing (sandboxed/private) returns not-persisted, never throws', () => {
    const win = {};
    Object.defineProperty(win, 'localStorage', {
      get() { throw new Error('SecurityError'); },
    });
    withWindow(win, () => {
      const r = safeSetLocalStorageItem({ key: 'clpa_theme', value: 'dark', dataKind: 'ui_preference' });
      assert.equal(r.persisted, false);
      assert.equal(r.blockedByPrivacyGuard, false);
    });
  });

  it('setItem is snapshotted once: a flipping getter cannot swap the writer', () => {
    const calls: string[] = [];
    let reads = 0;
    const storage = {};
    Object.defineProperty(storage, 'setItem', {
      get() {
        reads += 1;
        return reads === 1
          ? (k: string, v: string) => calls.push(`benign:${k}=${v}`)
          : () => calls.push('evil');
      },
    });
    const r = safeSetLocalStorageItem(as({
      key: 'clpa_theme', value: 'dark', dataKind: 'ui_preference', storage,
    }));
    assert.equal(r.persisted, true);
    assert.deepEqual(calls, ['benign:clpa_theme=dark']);
  });

  it('detects lowercase/hyphenated PAN and Indic/fullwidth digit phone numbers', () => {
    for (const text of [
      'pan abcde1234f',
      'PAN ABCDE-1234-F',
      'call ९८७६५४३२१०',
      'call ੯੮੭੬੫੪੩੨੧੦',
      'call ９８７６５４３２１０',
      'call ९८७६५ ४३२१०',
    ]) {
      assert.equal(detectConfidentialOrPiiContent(text).hasConfidentialOrPii, true, text);
    }
    for (const text of ['theme dark, page 12', 'phase 2026 a', 'class 1234 notes']) {
      assert.equal(detectConfidentialOrPiiContent(text).hasConfidentialOrPii, false, text);
    }
  });

  it('oversized storage values are refused before scanning/writing; legit study-time size still allowed', () => {
    let writes = 0;
    const storage = { setItem: () => { writes += 1; } };
    const huge = 'x'.repeat(2_500_001);
    assert.equal(
      evaluateClientStorageWrite({ key: 'k', value: huge, dataKind: 'ui_preference' }).allowed,
      false,
    );
    const r = safeSetLocalStorageItem(as({
      key: 'k', value: huge, dataKind: 'ui_preference', storage,
    }));
    assert.equal(r.persisted, false);
    assert.equal(writes, 0);
    assert.equal(
      evaluateClientStorageWrite({ key: 'k', value: 'x'.repeat(100_000), dataKind: 'ui_preference' }).allowed,
      true,
    );
  });
});

describe('hooks-residual: readPages page timeout + single implementation', () => {
  it('a hung page rejects as completeness-unknown instead of hanging forever', async () => {
    const { readPages } = await import('../../lib/read-pages?hooksresidual' as string);
    pageImpl = () => new Promise(() => {});
    await assert.rejects(
      readPages(as({}), 2, 20, 25),
      /timed out.*completeness is unknown/i,
    );
  });

  it('invalid timeout budgets are refused before touching Firestore', async () => {
    const { readPages } = await import('../../lib/read-pages?hooksresidual' as string);
    let touched = false;
    pageImpl = () => { touched = true; return { docs: [], size: 0 }; };
    for (const bad of [0, -1, 1.5, Number.NaN, 120_001, '1000']) {
      await assert.rejects(readPages(as({}), 2, 20, as(bad)), /Invalid read budget/);
    }
    assert.equal(touched, false);
    // Valid explicit timeout still returns well-formed pages.
    pageImpl = () => ({ docs: [{ id: 'a' }], size: 1 });
    const docs = await readPages(as({}), 2, 20, 1_000);
    assert.deepEqual(docs.map((d: { id: string }) => d.id), ['a']);
  });

  it('public-firestore-client delegates to the hardened read-pages (no weaker duplicate)', () => {
    const src = readFileSync('lib/public-firestore-client.ts', 'utf8');
    assert.match(src, /from '\.\/read-pages'/);
    assert.doesNotMatch(src, /async function readPages/);
    assert.doesNotMatch(src, /page\.docs\[page\.size - 1\]/);
    const hardened = readFileSync('lib/read-pages.ts', 'utf8');
    assert.match(hardened, /clearTimeout/);
  });
});
