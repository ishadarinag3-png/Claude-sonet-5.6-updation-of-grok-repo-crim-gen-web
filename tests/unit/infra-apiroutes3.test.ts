import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error bun:test types are not installed; bun provides it at runtime
import { mock } from 'bun:test';
// Test isolation: a static import of a module this file mock.module()s
// binds to whichever mock an earlier file registered (and re-registering
// it in after() poisons later files), so the real implementation is
// captured through a '?real' specifier Bun treats as a distinct module.
// After this file the mocks delegate to that real implementation and
// mock.restore() clears the registrations for downstream suites.
const actualGuard = (await import(
  '../../lib/ai-route-guard.server.ts?real' as string
)) as typeof import('../../lib/ai-route-guard.server');
const actualGate = (await import(
  '../../lib/professional-gate.server.ts?real' as string
)) as typeof import('../../lib/professional-gate.server');
import { NextRequest } from 'next/server';

// Route-layer fail-closed audit (apiroutes3): the lib evaluators are
// already hardened (strict-boolean flags, snapshot-once, bounded echo),
// but several routes defeated them by coercing flags with Boolean() /
// `=== true` before the lib ever saw the declaration — Boolean('false')
// claimed encryption for confidential client data, and `=== true`
// silently dropped a truthy filingReady/confidential declaration.
// Also: owner auth must precede evaluation (precedent-intelligence),
// malformed stage declarations must not downgrade to draft
// (statutory-comparison), malformed JSON fails closed (400, or the established 422
// contract on parity/updates — never 500), and caller
// input echoed in errors is bounded. Level A is 0, Gate 0 is open;
// payments and external AI stay OFF. Auth mocked at the guard seam only.

let ownerPass = false;
const OWNER_EMAIL = 'babbushergill73@gmail.com';

// Bun mock.module registrations leak into later test files in the same
// process: after this file, every mock delegates to the real
// implementation (forwarding every argument) and mock.restore()
// clears the registrations, so downstream suites see production
// behaviour.
let mocksActive = true;
after(() => {
  mocksActive = false;
  ownerPass = false;
  mock.restore();
});

// Shared mock flags reset per test: a flag flipped by one test (or
// left set by a failing assert) must not leak into the next.
beforeEach(() => { ownerPass = false; });

mock.module('@/lib/professional-gate.server', () => ({
  ownerGate: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGate.ownerGate as (...a: unknown[]) => unknown)(...args);
    return ownerPass
      ? null
      : new Response(JSON.stringify({ error: 'Owner verification required.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
  },
  featureGate: async (...args: unknown[]) =>
    mocksActive
      ? null
      : (actualGate.featureGate as (...a: unknown[]) => unknown)(...args),
}));

mock.module('@/lib/ai-route-guard.server', () => ({
  ...actualGuard,
  requireSoleOwner: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGuard.requireSoleOwner as (...a: unknown[]) => unknown)(...args);
    if (!ownerPass) throw new actualGuard.AiGuardError('Owner verification required.', 401);
    return { uid: 'owner-uid', email: OWNER_EMAIL, emailVerified: true };
  },
  requireVerifiedAiCaller: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGuard.requireVerifiedAiCaller as (...a: unknown[]) => unknown)(...args);
    if (!ownerPass) throw new actualGuard.AiGuardError('Sign in required.', 401);
    return { uid: 'owner-uid', email: OWNER_EMAIL, emailVerified: true, ip: '203.0.113.9' };
  },
}));

const advanced = await import('../../app/api/advanced-legal-tutor/route');
const diary = await import('../../app/api/advocate-diary/route');
const parity = await import('../../app/api/bilingual-audio-parity/route');
const chamber = await import('../../app/api/chamber-workspace/route');
const workflows = await import('../../app/api/court-workflows/route');
const intake = await import('../../app/api/daily-judgments/intake/route');
const digests = await import('../../app/api/legal-digests/route');
const hub = await import('../../app/api/practice-hub/route');
const tutor = await import('../../app/api/practice-tutor/route');
const precedent = await import('../../app/api/precedent-intelligence/route');
const updates = await import('../../app/api/punjab-legal-updates/route');
const bulletin = await import('../../app/api/punjab-practice-bulletin/route');
const statutory = await import('../../app/api/statutory-comparison/route');

let ipCounter = 0;
function req(url: string, body?: unknown, method = 'POST'): NextRequest {
  ipCounter += 1;
  return new NextRequest(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': `198.51.100.${(ipCounter % 250) + 1}`,
    },
    body:
      body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function json(res: Response): Promise<{ status: number; body: any; text: string }> {
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* asserted via text */
  }
  return { status: res.status, body, text };
}

const LONG = 'x'.repeat(5000);

describe('advanced-legal-tutor route', () => {
  it('string stepIndex is not coerced to a number', async () => {
    const r = await json(
      await advanced.POST(
        req('http://x/api/advanced-legal-tutor', {
          action: 'evaluate_socratic_step',
          drillId: 'sangrur-anticipatory-bail-bnss-482',
          stepIndex: '0',
          selectedOptionId: 's1-opt-bnss-482-custodial',
        })
      )
    );
    assert.equal(r.status, 400);
    assert.equal(r.body?.ok, false);
  });

  it('numeric stepIndex still evaluates (control)', async () => {
    const r = await json(
      await advanced.POST(
        req('http://x/api/advanced-legal-tutor', {
          action: 'evaluate_socratic_step',
          drillId: 'sangrur-anticipatory-bail-bnss-482',
          stepIndex: 0,
          selectedOptionId: 's1-opt-bnss-482-custodial',
        })
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body?.ok, true);
  });

  it('malformed JSON is 400', async () => {
    const r = await json(await advanced.POST(req('http://x/api/advanced-legal-tutor', '{nope')));
    assert.equal(r.status, 400);
  });
});

describe('advocate-diary route', () => {
  const matter = {
    action: 'create_matter',
    caseRefPlaceholder: 'SYN-TEST-01',
    caseTitle: 'Synthetic Applicant v. State (Drill)',
    forumId: 'sangrur-sessions',
    stage: 'Notice of Motion (Synthetic)',
    nextHearingDate: '2027-01-15',
    linkedStatutoryId: 'map-crpc-438-bnss-482',
  };

  it('truthy-string confidential declaration is not dropped by === true', async () => {
    const r = await json(
      await diary.POST(
        req('http://x/api/advocate-diary', {
          ...matter,
          containsConfidentialClientData: 'yes',
          persistToUnencryptedLocalStorage: 'yes',
        })
      )
    );
    assert.equal(r.status, 422);
    assert.equal(r.body?.ok, false);
  });

  it('syntheticPracticeRecord "false" string does not become synthetic true', async () => {
    const r = await json(
      await diary.POST(
        req('http://x/api/advocate-diary', { ...matter, syntheticPracticeRecord: 'false' })
      )
    );
    assert.equal(r.status, 422);
  });

  it('bogus recordType is refused, not defaulted', async () => {
    const r = await json(
      await diary.POST(req('http://x/api/advocate-diary', { ...matter, recordType: 'bogus' }))
    );
    assert.equal(r.status, 422);
  });

  it('non-string action does not default to create_matter', async () => {
    const r = await json(
      await diary.POST(req('http://x/api/advocate-diary', { ...matter, action: 42 }))
    );
    assert.equal(r.status, 400);
    assert.equal(r.body?.ok, false);
  });

  it('unknown matterId echo is bounded', async () => {
    const r = await json(
      await diary.POST(
        req('http://x/api/advocate-diary', { action: 'add_task', matterId: LONG, title: 't' })
      )
    );
    assert.equal(r.status, 404);
    assert.ok(!r.text.includes(LONG), 'matterId must not echo unbounded');
  });

  it('valid synthetic matter still creates (control)', async () => {
    const r = await json(await diary.POST(req('http://x/api/advocate-diary', matter)));
    assert.equal(r.status, 200);
    assert.equal(r.body?.ok, true);
  });
});

describe('bilingual-audio-parity route', () => {
  it('malformed JSON fails closed at the established 422 contract, no echo', async () => {
    const r = await json(
      await parity.POST(req('http://x/api/bilingual-audio-parity', '{nope ZZZSECRET'))
    );
    assert.equal(r.status, 422);
    assert.ok(!r.text.includes('ZZZSECRET'));
  });

  it('non-string itemId is not String()-coerced', async () => {
    const r = await json(
      await parity.POST(
        req('http://x/api/bilingual-audio-parity', {
          action: 'build_narration',
          itemId: { toString: 'x' },
          locale: 'pa',
        })
      )
    );
    assert.notEqual(r.status, 200);
    assert.ok(!r.text.includes('[object Object]'));
  });
});

describe('chamber-workspace route', () => {
  it('isEncrypted "false" does not claim encryption for a client note', async () => {
    const r = await json(
      await chamber.POST(
        req('http://x/api/chamber-workspace', {
          action: 'validate_storage',
          recordType: 'client_note',
          containsConfidentialClientData: true,
          isEncrypted: 'false',
        })
      )
    );
    assert.equal(r.status, 422);
    assert.equal(r.body?.allowed, false);
  });

  it('bogus recordType is refused, not defaulted to client_note evaluation', async () => {
    const r = await json(
      await chamber.POST(
        req('http://x/api/chamber-workspace', {
          action: 'validate_storage',
          recordType: 'bogus_type',
          containsConfidentialClientData: false,
          isEncrypted: true,
        })
      )
    );
    assert.equal(r.status, 422);
    assert.equal(r.body?.allowed, false);
  });

  it('filingReady "true" string is malformed, not silently ignored', async () => {
    const r = await json(
      await chamber.POST(
        req('http://x/api/chamber-workspace', {
          action: 'compile_brief',
          folderId: 'folder-sangrur-anticipatory-bail',
          filingReady: 'true',
        })
      )
    );
    assert.equal(r.status, 422);
    assert.equal(r.body?.ok, false);
  });

  it('strict-true encryption still allowed (control)', async () => {
    const r = await json(
      await chamber.POST(
        req('http://x/api/chamber-workspace', {
          action: 'validate_storage',
          recordType: 'client_note',
          containsConfidentialClientData: true,
          isEncrypted: true,
        })
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body?.allowed, true);
  });
});

describe('court-workflows route', () => {
  it('isEncrypted "false" does not claim encryption in compile_workflow', async () => {
    const r = await json(
      await workflows.POST(
        req('http://x/api/court-workflows', {
          action: 'compile_workflow',
          workflowId: 'anticipatory-bail-bnss-482',
          checkedStepIds: [],
          recordType: 'client_note',
          containsConfidentialClientData: true,
          isEncrypted: 'false',
        })
      )
    );
    assert.equal(r.status, 422);
    assert.equal(r.body?.ok, false);
  });

  it('paidAiEnabled "false" string is malformed, not Boolean-coerced either way', async () => {
    const r = await json(
      await workflows.POST(
        req('http://x/api/court-workflows', {
          action: 'evaluate_alert',
          rule: {
            id: 'r1',
            targetType: 'statute',
            watchQuery: 'BNSS 482',
            cadence: 'daily',
            paidAiEnabled: 'false',
          },
        })
      )
    );
    assert.equal(r.status, 422);
    assert.equal(r.body?.ok, false);
  });

  it('unbounded checkedStepIds array is refused', async () => {
    const r = await json(
      await workflows.POST(
        req('http://x/api/court-workflows', {
          action: 'compile_workflow',
          workflowId: 'anticipatory-bail-bnss-482',
          checkedStepIds: Array.from({ length: 5000 }, (_, i) => `step-${i}`),
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('clean compile still works (control)', async () => {
    const r = await json(
      await workflows.POST(
        req('http://x/api/court-workflows', {
          action: 'compile_workflow',
          workflowId: 'anticipatory-bail-bnss-482',
          checkedStepIds: ['ab-step-1'],
        })
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body?.ok, true);
  });
});

describe('daily-judgments intake route (already correct, regression)', () => {
  it('anonymous caller is refused before payload evaluation', async () => {
    ownerPass = false;
    const r = await json(
      await intake.POST(
        req('http://x/api/daily-judgments/intake', { action: 'dry_run', adapterId: 'x' })
      )
    );
    assert.ok(r.status === 401 || r.status === 403, `expected auth refusal, got ${r.status}`);
  });
});

describe('legal-digests route', () => {
  it('filingReady "true" string is malformed, not ignored', async () => {
    const r = await json(
      await digests.POST(
        req('http://x/api/legal-digests', { action: 'search_lexicon', query: 'bail', filingReady: 'true' })
      )
    );
    assert.equal(r.status, 422);
  });

  it('paidAiEnabled "yes" string is malformed, not ignored', async () => {
    const r = await json(
      await digests.POST(
        req('http://x/api/legal-digests', { action: 'search_lexicon', query: 'bail', paidAiEnabled: 'yes' })
      )
    );
    assert.equal(r.status, 422);
  });

  it('isEncrypted "false" does not claim encryption for confidential data', async () => {
    const r = await json(
      await digests.POST(
        req('http://x/api/legal-digests', {
          action: 'compile_digest',
          recordType: 'client_note',
          containsConfidentialClientData: true,
          isEncrypted: 'false',
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('bogus recordType does not downgrade to ui_preference', async () => {
    const r = await json(
      await digests.POST(
        req('http://x/api/legal-digests', {
          action: 'compile_digest',
          recordType: 'client_note_typo',
          containsConfidentialClientData: false,
          isEncrypted: true,
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('non-string clientNotes payload is not dropped before storage check', async () => {
    const r = await json(
      await digests.POST(
        req('http://x/api/legal-digests', {
          action: 'compile_digest',
          recordType: 'ui_preference',
          containsConfidentialClientData: false,
          isEncrypted: false,
          clientNotes: { note: 'confidential' },
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('clean lexicon search still works (control)', async () => {
    const r = await json(
      await digests.POST(
        req('http://x/api/legal-digests', { action: 'search_lexicon', query: 'bail' })
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body?.ok, true);
  });
});

describe('practice-hub route', () => {
  it('filingReady "true" string is malformed, not ignored', async () => {
    const r = await json(
      await hub.POST(req('http://x/api/practice-hub', { action: 'search', query: 'bail', filingReady: 'true' }))
    );
    assert.equal(r.status, 422);
  });

  it('isEncrypted "false" does not claim encryption in compile_study_pack', async () => {
    const r = await json(
      await hub.POST(
        req('http://x/api/practice-hub', {
          action: 'compile_study_pack',
          hubSlug: 'anticipatory-regular-bail',
          recordType: 'client_note',
          containsConfidentialClientData: true,
          isEncrypted: 'false',
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('confidential "yes" with isEncrypted "yes" in search is refused', async () => {
    const r = await json(
      await hub.POST(
        req('http://x/api/practice-hub', {
          action: 'search',
          query: 'bail',
          containsConfidentialClientData: 'yes',
          isEncrypted: 'yes',
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('invalid domain in POST is refused, not widened to all', async () => {
    const r = await json(
      await hub.POST(
        req('http://x/api/practice-hub', { action: 'search', query: 'bail', domain: 'bogus-domain' })
      )
    );
    assert.equal(r.status, 422);
  });

  it('GET invalid domain echo is bounded', async () => {
    const request = req(`http://x/api/practice-hub?domain=${LONG}`, undefined, 'GET');
    const r = await json(await hub.GET(request));
    assert.equal(r.status, 422);
    assert.ok(!r.text.includes(LONG));
  });

  it('clean search still works (control)', async () => {
    const r = await json(
      await hub.POST(req('http://x/api/practice-hub', { action: 'search', query: 'bail' }))
    );
    assert.equal(r.status, 200);
    assert.equal(r.body?.ok, true);
  });
});

describe('practice-tutor route', () => {
  it('paidAiEnabled "yes" string reaches the lib and is refused', async () => {
    const r = await json(
      await tutor.POST(
        req('http://x/api/practice-tutor', {
          action: 'compute_analytics',
          completedTrackScores: {},
          paidAiEnabled: 'yes',
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('containsConfidentialClientData "yes" with isEncrypted "yes" is refused', async () => {
    const r = await json(
      await tutor.POST(
        req('http://x/api/practice-tutor', {
          action: 'evaluate_drill',
          drillId: 'anticipatory-bail-viva',
          selectedIssueIds: ['ab-issue-custodial-necessity'],
          containsConfidentialClientData: 'yes',
          isEncrypted: 'yes',
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('malformed notes flag is not dropped when data flag is false', async () => {
    const r = await json(
      await tutor.POST(
        req('http://x/api/practice-tutor', {
          action: 'evaluate_drill',
          drillId: 'anticipatory-bail-viva',
          selectedIssueIds: ['ab-issue-custodial-necessity'],
          containsConfidentialClientData: false,
          containsConfidentialClientNotes: 'yes',
          isEncrypted: 'yes',
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('clean analytics still works (control)', async () => {
    const r = await json(
      await tutor.POST(
        req('http://x/api/practice-tutor', { action: 'compute_analytics', completedTrackScores: {} })
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body?.ok, true);
  });
});

describe('precedent-intelligence route', () => {
  it('anonymous submission is 401 before validation detail leaks', async () => {
    ownerPass = false;
    const r = await json(
      await precedent.POST(req('http://x/api/precedent-intelligence', { bogus: true }))
    );
    assert.equal(r.status, 401);
    assert.ok(!r.text.includes('derivedStatus'));
    assert.ok(!r.text.includes('storagePolicy'));
  });

  it('malformed JSON is 400, not 422', async () => {
    ownerPass = true;
    const r = await json(await precedent.POST(req('http://x/api/precedent-intelligence', '{nope')));
    assert.equal(r.status, 400);
    ownerPass = false;
  });
});

describe('punjab-legal-updates / bulletin malformed JSON', () => {
  it('updates malformed JSON fails closed at the established 422 contract', async () => {
    const r = await json(await updates.POST(req('http://x/api/punjab-legal-updates', '{nope')));
    assert.equal(r.status, 422);
  });

  it('bulletin malformed JSON is 400 and filingReady false', async () => {
    const r = await json(await bulletin.POST(req('http://x/api/punjab-practice-bulletin', '{nope')));
    assert.equal(r.status, 400);
    assert.equal(r.body?.filingReady, false);
  });
});

describe('statutory-comparison route', () => {
  it('case-variant "Verified" stage does not downgrade to draft success', async () => {
    ownerPass = false;
    const r = await json(
      await statutory.POST(
        req('http://x/api/statutory-comparison', {
          correspondence: 'equivalent',
          editorialStage: 'Verified',
        })
      )
    );
    assert.equal(r.status, 422);
    assert.equal(r.body?.ok, false);
  });

  it('bogus previousStage is refused, not ignored', async () => {
    const r = await json(
      await statutory.POST(
        req('http://x/api/statutory-comparison', {
          correspondence: 'equivalent',
          editorialStage: 'draft',
          previousStage: 'published',
        })
      )
    );
    assert.equal(r.status, 422);
  });

  it('plain draft submission still validates (control)', async () => {
    const r = await json(
      await statutory.POST(
        req('http://x/api/statutory-comparison', {
          correspondence: 'equivalent',
          editorialStage: 'draft',
        })
      )
    );
    assert.equal(r.status, 200);
    assert.equal(r.body?.ok, true);
  });
});
