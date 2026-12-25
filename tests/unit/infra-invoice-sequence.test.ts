import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  InMemoryInvoiceSequenceStore,
  InvoiceSequenceError,
  createInvoiceSequenceAllocator,
  financialYearForTimestamp,
  invoiceSequenceKey,
  resolveInvoiceSequenceAllocator,
  type InvoiceSequenceRecord,
  type InvoiceSequenceStore,
} from '../../lib/commercial/invoice-sequence.server';

const AT = '2026-12-25T10:00:00.000Z';
const LATER = '2026-12-25T11:00:00.000Z';

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (err: unknown) => {
    assert.ok(err instanceof InvoiceSequenceError, `expected InvoiceSequenceError, got ${String(err)}`);
    assert.equal((err as InvoiceSequenceError).code, code);
    return true;
  });
}

function allocator(store: InvoiceSequenceStore = new InMemoryInvoiceSequenceStore(), maxSequence?: number) {
  return createInvoiceSequenceAllocator(store, {
    env: { NODE_ENV: 'test' },
    ...(maxSequence === undefined ? {} : { maxSequence }),
  });
}

describe('sandbox invoice sequence allocation', () => {
  it('allocates monotonically per series + financial year, always sandbox-only', async () => {
    const alloc = allocator();
    const a = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    const b = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    const cn = await alloc.allocate({ series: 'credit-note', financialYear: '2026-27', allocatedAt: AT });
    assert.equal(a.sequence, 1);
    assert.equal(a.documentNumber, 'SANDBOX-INV-000001');
    assert.equal(b.sequence, 2);
    assert.equal(cn.sequence, 1);
    assert.equal(cn.documentNumber, 'SANDBOX-CN-000001');
    for (const r of [a, b, cn]) {
      assert.equal(r.sandboxOnly, true);
      assert.equal(r.liveIssuance, false);
      assert.equal(r.taxAdvice, false);
      assert.equal(r.status, 'allocated');
      assert.ok(Object.isFrozen(r));
    }
    assert.equal(a.key, invoiceSequenceKey('invoice', '2026-27'));
  });

  it('financial-year rollover starts a new series without touching the prior year', async () => {
    const alloc = allocator();
    await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    const nextYear = await alloc.allocate({
      series: 'invoice',
      financialYear: '2027-28',
      allocatedAt: '2027-04-01T00:00:00.000Z',
    });
    assert.equal(nextYear.sequence, 1);
    const prior = await alloc.gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.equal(prior.highestAllocated, 2);
    assert.equal(prior.nextSequence, 3);
    const again = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    assert.equal(again.sequence, 3);
  });

  it('derives the Indian financial year (Apr-Mar, IST) from a timestamp', () => {
    assert.equal(financialYearForTimestamp('2026-12-25T10:00:00.000Z'), '2026-27');
    assert.equal(financialYearForTimestamp('2027-03-31T18:29:59.000Z'), '2026-27'); // 23:59:59 IST
    assert.equal(financialYearForTimestamp('2027-03-31T18:30:00.000Z'), '2027-28'); // 00:00 IST 1 Apr
    assert.equal(financialYearForTimestamp('2027-01-15T00:00:00.000Z'), '2026-27');
  });

  it('concurrent allocations across two allocator instances never duplicate', async () => {
    const store = new InMemoryInvoiceSequenceStore();
    // Wrap reads with a delay so both instances read stale state and the
    // compare-and-swap retry path is genuinely exercised.
    const slow: InvoiceSequenceStore = {
      kind: store.kind,
      durable: store.durable,
      read: async (key) => {
        const value = await store.read(key);
        await new Promise((resolve) => setTimeout(resolve, 1));
        return value;
      },
      compareAndSwap: (key, expected, next) => store.compareAndSwap(key, expected, next),
    };
    const one = allocator(slow);
    const two = allocator(slow);
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        (i % 2 === 0 ? one : two).allocate({
          series: 'invoice',
          financialYear: '2026-27',
          allocatedAt: AT,
        }),
      ),
    );
    const sequences = results.map((r) => r.sequence).sort((x, y) => x - y);
    assert.deepEqual(sequences, Array.from({ length: 40 }, (_, i) => i + 1));
    assert.equal(new Set(results.map((r) => r.documentNumber)).size, 40);
  });

  it('idempotency key replays the same allocation instead of burning a number', async () => {
    const alloc = allocator();
    const first = await alloc.allocate({
      series: 'invoice', financialYear: '2026-27', allocatedAt: AT, idempotencyKey: 'order-1',
    });
    const replay = await alloc.allocate({
      series: 'invoice', financialYear: '2026-27', allocatedAt: LATER, idempotencyKey: 'order-1',
    });
    assert.equal(replay.sequence, first.sequence);
    assert.equal(replay.replayed, true);
    assert.equal(first.replayed, false);
    const next = await alloc.allocate({
      series: 'invoice', financialYear: '2026-27', allocatedAt: AT, idempotencyKey: 'order-2',
    });
    assert.equal(next.sequence, 2);
  });
});

describe('issued / void lifecycle and gap reporting', () => {
  it('voided numbers are never reused and are reported separately from gaps', async () => {
    const alloc = allocator();
    const a = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    await alloc.markIssued({ series: 'invoice', financialYear: '2026-27', sequence: a.sequence, at: LATER });
    const voided = await alloc.markVoid({
      series: 'invoice', financialYear: '2026-27', sequence: a.sequence, at: LATER,
    });
    assert.equal(voided.status, 'void');
    assert.equal(voided.sandboxOnly, true);
    assert.equal(voided.liveIssuance, false);
    const b = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    assert.equal(b.sequence, 2);
    const report = await alloc.gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.deepEqual(report.voidedSequences, [1]);
    assert.deepEqual(report.unissuedSequences, [2]);
    assert.equal(report.hasGaps, true);
  });

  it('gap report lists allocated-but-unissued numbers and never backfills them', async () => {
    const alloc = allocator();
    await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    await alloc.markIssued({ series: 'invoice', financialYear: '2026-27', sequence: 2, at: LATER });
    const report = await alloc.gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.deepEqual(report.unissuedSequences, [1]);
    assert.deepEqual(report.missingSequences, []);
    assert.equal(report.issuedCount, 1);
    assert.equal(report.sandboxOnly, true);
    assert.equal(report.liveIssuance, false);
    // Next allocation continues monotonically; the gap at 1 is not reused.
    const next = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    assert.equal(next.sequence, 3);
  });

  it('reports missing numbers in a seeded record without backfilling', async () => {
    const store = new InMemoryInvoiceSequenceStore();
    const key = invoiceSequenceKey('invoice', '2026-27');
    const seeded: InvoiceSequenceRecord = {
      version: 3,
      key,
      series: 'invoice',
      financialYear: '2026-27',
      nextSequence: 4,
      entries: [
        { sequence: 1, status: 'issued', allocatedAt: AT, issuedAt: LATER, voidedAt: null, idempotencyKey: null },
        { sequence: 3, status: 'allocated', allocatedAt: AT, issuedAt: null, voidedAt: null, idempotencyKey: null },
      ],
    };
    store.seedRawForTests(key, seeded);
    const alloc = allocator(store);
    const report = await alloc.gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.deepEqual(report.missingSequences, [2]);
    assert.deepEqual(report.unissuedSequences, [3]);
    const next = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    assert.equal(next.sequence, 4);
  });

  it('gap report caps a huge missing range instead of scanning it', async () => {
    const store = new InMemoryInvoiceSequenceStore();
    const key = invoiceSequenceKey('invoice', '2026-27');
    store.seedRawForTests(key, {
      version: 1, key, series: 'invoice', financialYear: '2026-27',
      nextSequence: 500_000_000, entries: [],
    });
    const report = await allocator(store).gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.equal(report.missingCount, 499_999_999);
    assert.equal(report.missingTruncated, true);
    assert.equal(report.missingSequences.length, 10_000);
    assert.equal(report.highestAllocated, 499_999_999);
    assert.equal(report.hasGaps, true);
  });

  it('illegal lifecycle transitions fail closed', async () => {
    const alloc = allocator();
    await expectCode(
      alloc.markIssued({ series: 'invoice', financialYear: '2026-27', sequence: 1, at: AT }),
      'NOT_ALLOCATED',
    );
    const a = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    await alloc.markVoid({ series: 'invoice', financialYear: '2026-27', sequence: a.sequence, at: LATER });
    await expectCode(
      alloc.markIssued({ series: 'invoice', financialYear: '2026-27', sequence: a.sequence, at: LATER }),
      'ILLEGAL_TRANSITION',
    );
    await expectCode(
      alloc.markVoid({ series: 'invoice', financialYear: '2026-27', sequence: a.sequence, at: LATER }),
      'ILLEGAL_TRANSITION',
    );
    const b = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    await alloc.markIssued({ series: 'invoice', financialYear: '2026-27', sequence: b.sequence, at: LATER });
    await expectCode(
      alloc.markIssued({ series: 'invoice', financialYear: '2026-27', sequence: b.sequence, at: LATER }),
      'ILLEGAL_TRANSITION',
    );
    await expectCode(
      alloc.markVoid({ series: 'invoice', financialYear: '2026-27', sequence: b.sequence, at: AT.replace('10:', '09:') }),
      'INVALID_TIMESTAMP',
    );
  });

  it('gap report for an untouched series is empty and sandbox-stamped', async () => {
    const report = await allocator().gapReport({ series: 'credit-note', financialYear: '2026-27' });
    assert.equal(report.highestAllocated, 0);
    assert.equal(report.nextSequence, 1);
    assert.equal(report.hasGaps, false);
    assert.deepEqual(report.unissuedSequences, []);
    assert.equal(report.sandboxOnly, true);
    assert.equal(report.liveIssuance, false);
  });
});

describe('fail-closed behaviour', () => {
  it('production without an injected durable store refuses (no local-counter fallback)', () => {
    assert.throws(
      () => resolveInvoiceSequenceAllocator({ env: { NODE_ENV: 'production' } }),
      (err: unknown) => err instanceof InvoiceSequenceError && err.code === 'STORE_UNAVAILABLE',
    );
    assert.throws(
      () =>
        resolveInvoiceSequenceAllocator({
          env: { NODE_ENV: 'production' },
          store: new InMemoryInvoiceSequenceStore(),
        }),
      (err: unknown) => err instanceof InvoiceSequenceError && err.code === 'STORE_UNAVAILABLE',
    );
    assert.throws(
      () =>
        createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), {
          env: { NODE_ENV: 'production' },
        }),
      (err: unknown) => err instanceof InvoiceSequenceError && err.code === 'STORE_UNAVAILABLE',
    );
  });

  it('production accepts only an injected durable store', async () => {
    const inner = new InMemoryInvoiceSequenceStore();
    const durable: InvoiceSequenceStore = {
      kind: 'durable',
      durable: true,
      read: (key) => inner.read(key),
      compareAndSwap: (key, expected, next) => inner.compareAndSwap(key, expected, next),
    };
    const alloc = resolveInvoiceSequenceAllocator({ env: { NODE_ENV: 'production' }, store: durable });
    const result = await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    assert.equal(result.sequence, 1);
    assert.equal(result.sandboxOnly, true);
    assert.equal(result.liveIssuance, false);
  });

  it('store read/write failures fail closed and allocate nothing', async () => {
    const down: InvoiceSequenceStore = {
      kind: 'durable',
      durable: true,
      read: async () => { throw new Error('backend down'); },
      compareAndSwap: async () => { throw new Error('backend down'); },
    };
    await expectCode(
      allocator(down).allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT }),
      'STORE_UNAVAILABLE',
    );
    const inner = new InMemoryInvoiceSequenceStore();
    const writeDown: InvoiceSequenceStore = {
      kind: 'durable',
      durable: true,
      read: (key) => inner.read(key),
      compareAndSwap: async () => { throw new Error('write failed'); },
    };
    await expectCode(
      allocator(writeDown).allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT }),
      'STORE_UNAVAILABLE',
    );
    const report = await allocator(inner).gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.equal(report.highestAllocated, 0);
  });

  it('corrupt stored records fail closed and are never reset', async () => {
    const key = invoiceSequenceKey('invoice', '2026-27');
    const corruptValues: unknown[] = [
      'junk',
      42,
      { version: 1, key, series: 'invoice', financialYear: '2026-27', nextSequence: 0, entries: [] },
      { version: 1, key, series: 'invoice', financialYear: '2026-27', nextSequence: 1.5, entries: [] },
      { version: 1, key, series: 'credit-note', financialYear: '2026-27', nextSequence: 1, entries: [] },
      {
        version: 1, key, series: 'invoice', financialYear: '2026-27', nextSequence: 2,
        entries: [
          { sequence: 1, status: 'allocated', allocatedAt: AT, issuedAt: null, voidedAt: null, idempotencyKey: null },
          { sequence: 1, status: 'issued', allocatedAt: AT, issuedAt: LATER, voidedAt: null, idempotencyKey: null },
        ],
      },
      {
        version: 1, key, series: 'invoice', financialYear: '2026-27', nextSequence: 2,
        entries: [
          { sequence: 5, status: 'allocated', allocatedAt: AT, issuedAt: null, voidedAt: null, idempotencyKey: null },
        ],
      },
      {
        version: 1, key, series: 'invoice', financialYear: '2026-27', nextSequence: 2,
        entries: [
          { sequence: 1, status: 'mystery', allocatedAt: AT, issuedAt: null, voidedAt: null, idempotencyKey: null },
        ],
      },
    ];
    for (const raw of corruptValues) {
      const store = new InMemoryInvoiceSequenceStore();
      store.seedRawForTests(key, raw);
      await expectCode(
        allocator(store).allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT }),
        'STORE_CORRUPT',
      );
      await expectCode(
        allocator(store).gapReport({ series: 'invoice', financialYear: '2026-27' }),
        'STORE_CORRUPT',
      );
      assert.deepEqual(await store.read(key), raw);
    }
  });

  it('persistent CAS contention fails closed after bounded retries, allocating nothing', async () => {
    const inner = new InMemoryInvoiceSequenceStore();
    const alwaysConflict: InvoiceSequenceStore = {
      kind: 'durable',
      durable: true,
      read: (key) => inner.read(key),
      compareAndSwap: async () => false,
    };
    const alloc = createInvoiceSequenceAllocator(alwaysConflict, {
      env: { NODE_ENV: 'test' },
      maxAttempts: 3,
    });
    await expectCode(
      alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT }),
      'SEQUENCE_CONTENTION',
    );
    const report = await allocator(inner).gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.equal(report.highestAllocated, 0);
  });

  it('sequence bounds / overflow fail closed without wrapping', async () => {
    const alloc = allocator(new InMemoryInvoiceSequenceStore(), 2);
    await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    await alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT });
    await expectCode(
      alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: AT }),
      'SEQUENCE_EXHAUSTED',
    );
    const report = await alloc.gapReport({ series: 'invoice', financialYear: '2026-27' });
    assert.equal(report.highestAllocated, 2);
    assert.equal(report.nextSequence, 3);
    // A different series is unaffected by the exhausted one.
    const cn = await alloc.allocate({ series: 'credit-note', financialYear: '2026-27', allocatedAt: AT });
    assert.equal(cn.sequence, 1);
  });

  it('rejects invalid series, financial year, timestamp and bounds inputs', async () => {
    const alloc = allocator();
    await expectCode(
      alloc.allocate({ series: 'receipt' as never, financialYear: '2026-27', allocatedAt: AT }),
      'INVALID_INPUT',
    );
    for (const fy of ['2026-28', '2026/27', '26-27', '2026-26', 'abcd-ef', '']) {
      await expectCode(
        alloc.allocate({ series: 'invoice', financialYear: fy, allocatedAt: AT }),
        'INVALID_FINANCIAL_YEAR',
      );
    }
    await expectCode(
      alloc.allocate({ series: 'invoice', financialYear: '2026-27', allocatedAt: 'not-a-date' }),
      'INVALID_TIMESTAMP',
    );
    await expectCode(
      alloc.allocate({
        series: 'invoice', financialYear: '2026-27', allocatedAt: AT, idempotencyKey: 'x'.repeat(129),
      }),
      'INVALID_INPUT',
    );
    assert.throws(
      () => createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), { maxSequence: 0 }),
      (err: unknown) => err instanceof InvoiceSequenceError && err.code === 'INVALID_INPUT',
    );
    assert.throws(
      () => createInvoiceSequenceAllocator(new InMemoryInvoiceSequenceStore(), { maxSequence: 1_000_000_000 }),
      (err: unknown) => err instanceof InvoiceSequenceError && err.code === 'INVALID_INPUT',
    );
  });
});
