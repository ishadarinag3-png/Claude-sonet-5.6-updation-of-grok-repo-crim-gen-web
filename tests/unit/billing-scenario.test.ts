import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runSandboxBillingScenario } from '../../lib/commercial/billing-scenario.server';
import { InMemoryBillingStateStore } from '../../lib/commercial/billing-state-persistence.server';
import { InMemoryInvoiceSequenceStore } from '../../lib/commercial/invoice-sequence.server';

// Intra-state sandbox template: taxable 99900 + 18% GST = grand 117882 paise.
const GRAND = 117882;

describe('sandbox billing scenario: subscribe -> invoice -> webhook -> refund -> cancel', () => {
  it('runs the full lifecycle across simulated restarts with replay safety', async () => {
    const stateStore = new InMemoryBillingStateStore();
    const sequenceStore = new InMemoryInvoiceSequenceStore();
    const result = await runSandboxBillingScenario({ stateStore, sequenceStore });

    // Hard markers on the whole run: payments OFF, nothing live, no provider.
    assert.equal(result.sandboxOnly, true);
    assert.equal(result.liveIssuance, false);
    assert.equal(result.paymentsEnabled, false);
    assert.equal(result.provider, 'off');
    assert.equal(result.providerCallMade, false);
    assert.equal(result.realEntitlementGranted, false);
    assert.equal(result.taxAdvice, false);

    assert.deepEqual(
      result.steps.map((s) => s.step),
      [
        'subscribe',
        'invoice-issued',
        'restart-1',
        'webhook-payment-applied',
        'invoice-paid',
        'webhook-payment-replay',
        'invoice-issue-replay',
        'refund-requested',
        'refund-approved',
        'credit-note-issued',
        'refund-simulated-settled',
        'refund-replay',
        'restart-2',
        'webhook-payment-replay-after-restart',
        'refund-replay-after-restart',
        'cancel-scheduled',
        'cancelled',
        'webhook-payment-replay-after-cancel',
        'late-payment-rejected',
      ],
    );
    for (const step of result.steps) {
      assert.equal(step.sandboxOnly, true, step.step);
      assert.equal(step.liveIssuance, false, step.step);
      assert.equal(step.paymentsEnabled, false, step.step);
    }

    const byStep = new Map(result.steps.map((s) => [s.step, s]));
    assert.equal(byStep.get('subscribe')?.status, 'trialing');
    assert.equal(byStep.get('invoice-issued')?.invoiceNumber, 'SANDBOX-INV-000001');
    assert.equal(byStep.get('invoice-issued')?.duplicate, false);
    assert.equal(byStep.get('webhook-payment-applied')?.status, 'active');
    assert.equal(byStep.get('webhook-payment-applied')?.outcome, 'applied');
    assert.equal(byStep.get('invoice-paid')?.invoiceStatus, 'paid');
    // Replays dedupe and allocate/apply nothing twice.
    assert.equal(byStep.get('webhook-payment-replay')?.outcome, 'duplicate');
    assert.equal(byStep.get('webhook-payment-replay')?.duplicate, true);
    assert.equal(byStep.get('invoice-issue-replay')?.duplicate, true);
    assert.equal(byStep.get('invoice-issue-replay')?.invoiceNumber, 'SANDBOX-INV-000001');
    assert.equal(byStep.get('refund-requested')?.refundNumber, 'SANDBOX-RF-000001');
    assert.equal(byStep.get('refund-requested')?.creditNoteNumber, 'SANDBOX-CN-000001');
    assert.equal(byStep.get('credit-note-issued')?.refundStatus, 'credit-note-issued');
    assert.equal(byStep.get('refund-simulated-settled')?.refundStatus, 'simulated-settled');
    assert.equal(byStep.get('refund-replay')?.duplicate, true);
    assert.equal(byStep.get('webhook-payment-replay-after-restart')?.duplicate, true);
    assert.equal(byStep.get('refund-replay-after-restart')?.duplicate, true);
    assert.equal(byStep.get('cancel-scheduled')?.cancelAtPeriodEnd, true);
    assert.equal(byStep.get('cancelled')?.status, 'cancelled');
    // A replayed payment webhook after cancellation must report the current
    // (cancelled, no-access) state, never resurrect preview access.
    assert.equal(byStep.get('webhook-payment-replay-after-cancel')?.duplicate, true);
    assert.equal(byStep.get('webhook-payment-replay-after-cancel')?.status, 'cancelled');
    assert.equal(byStep.get('webhook-payment-replay-after-cancel')?.previewAccess, false);
    assert.equal(byStep.get('late-payment-rejected')?.outcome, 'rejected');
    assert.equal(byStep.get('late-payment-rejected')?.status, 'cancelled');

    // Final persisted state: exactly one invoice, one refund, no double-apply.
    assert.equal(result.finalStatus, 'cancelled');
    assert.equal(result.previewAccess, false);
    assert.equal(result.invoiceCount, 1);
    assert.equal(result.refundCount, 1);
    assert.equal(result.invoiceNumber, 'SANDBOX-INV-000001');
    assert.equal(result.invoiceStatus, 'paid');
    assert.equal(result.grandTotalPaise, GRAND);
    assert.equal(result.refundNumber, 'SANDBOX-RF-000001');
    assert.equal(result.creditNoteNumber, 'SANDBOX-CN-000001');
    assert.equal(result.creditNoteStatus, 'issued');
    assert.equal(result.remainingRefundablePaise, GRAND - 10000);
    assert.equal(result.restartCount, 2);
    assert.ok(result.stateVersion >= 3);

    // Sequence series: one allocation each, issued, no unexplained gaps.
    assert.equal(result.invoiceSequence.allocatedCount, 1);
    assert.equal(result.invoiceSequence.issuedCount, 1);
    assert.equal(result.invoiceSequence.hasGaps, false);
    assert.equal(result.creditNoteSequence.allocatedCount, 1);
    assert.equal(result.creditNoteSequence.issuedCount, 1);
    assert.equal(result.creditNoteSequence.hasGaps, false);

    // The persisted envelope itself carries sandbox-only markers.
    const raw = (await stateStore.read(result.stateKey)) as Record<string, unknown>;
    assert.equal(raw.sandboxOnly, true);
    assert.equal(raw.liveIssuance, false);
    assert.equal(raw.paymentsEnabled, false);
    assert.equal(raw.provider, 'off');
    assert.equal(raw.version, result.stateVersion);
  });

  it('supports the expire ending and is deterministic across fresh stores', async () => {
    const first = await runSandboxBillingScenario({ end: 'expire' });
    const second = await runSandboxBillingScenario({ end: 'expire' });
    assert.equal(first.finalStatus, 'expired');
    assert.equal(first.previewAccess, false);
    assert.deepEqual(
      first.steps.map((s) => [s.step, s.status, s.outcome, s.duplicate]),
      second.steps.map((s) => [s.step, s.status, s.outcome, s.duplicate]),
    );
    assert.equal(first.invoiceNumber, second.invoiceNumber);
    assert.equal(first.remainingRefundablePaise, second.remainingRefundablePaise);
    assert.ok(first.steps.some((s) => s.step === 'expired'));
    assert.ok(!first.steps.some((s) => s.step === 'cancelled'));
  });

  it('refuses live mode before writing any state or sequence', async () => {
    const stateStore = new InMemoryBillingStateStore();
    const sequenceStore = new InMemoryInvoiceSequenceStore();
    await assert.rejects(
      runSandboxBillingScenario({
        stateStore,
        sequenceStore,
        env: {
          NODE_ENV: 'test',
          CLPA_COMMERCIAL_MODE: 'live',
          CLPA_PAYMENTS_ENABLED: 'true',
          CLPA_OWNER_LIVE_APPROVAL: 'true',
        },
      }),
      (err: unknown) => {
        assert.equal((err as { code?: string }).code, 'LIVE_MODE_REFUSED');
        return true;
      },
    );
    assert.equal(await stateStore.read('sandbox-billing-scenario'), null);
    assert.equal(await sequenceStore.read('sandbox-sequence:invoice:2026-27'), null);
  });

  it('refuses an explicit live mode option', async () => {
    await assert.rejects(runSandboxBillingScenario({ mode: 'live' }), (err: unknown) => {
      assert.equal((err as { code?: string }).code, 'LIVE_MODE_REFUSED');
      return true;
    });
  });
});
