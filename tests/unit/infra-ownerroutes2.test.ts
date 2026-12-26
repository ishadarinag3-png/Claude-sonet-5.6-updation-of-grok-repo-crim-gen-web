import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

// Owner-route hardening (slice AP): owner authorisation must precede any
// verified-transition evaluation, truthy non-boolean flags must never widen
// a gate, malformed input fails closed without raw echo, and no response
// may claim verified / Level A / approval (Level A is 0, Gate 0 is open;
// payments and external AI stay OFF). Auth is mocked at the guard seam:
// ownerGate / requireSoleOwner / requireVerifiedAiCaller are controllable,
// everything else (rate limiter, lib evaluators, audit chain) is real.

let ownerPass = false;
let callerEmail: string | null = null;
const OWNER_EMAIL = 'babbushergill73@gmail.com';

function setCaller(kind: 'owner' | 'non-owner' | 'anonymous') {
  ownerPass = kind === 'owner';
  callerEmail =
    kind === 'owner' ? OWNER_EMAIL : kind === 'non-owner' ? 'other@example.com' : null;
}

// Bun mock.module registrations leak into later test files in the same
// process: after this file, every mock delegates to the real
// implementation (forwarding every argument) and mock.restore()
// clears the registrations, so downstream suites see production
// behaviour.
let mocksActive = true;
after(() => {
  mocksActive = false;
  setCaller('anonymous');
  mock.restore();
});

// Shared mock flags reset per test: a flag flipped by one test (or
// left set by a failing assert) must not leak into the next.
beforeEach(() => { setCaller('anonymous'); });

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
    if (!callerEmail) throw new actualGuard.AiGuardError('Sign in required.', 401);
    return { uid: 'caller-uid', email: callerEmail, emailVerified: true, ip: '203.0.113.9' };
  },
}));

const pu = await import('../../app/api/punjab-legal-updates/route');
const pb = await import('../../app/api/punjab-practice-bulletin/route');
const lv = await import('../../app/api/legal-verification/route');
const va = await import('../../app/api/verification-audit/route');
const op = await import('../../app/api/owner-plan/route');
const intake = await import('../../app/api/daily-judgments/intake/route');

let ipCounter = 0;
function req(url: string, body?: unknown, method = 'POST'): Request {
  ipCounter += 1;
  return new Request(url, {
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

const COMPLETE_VERIFICATION = {
  officialSourceUrl: 'https://highcourtchd.gov.in/',
  documentVerified: true,
  caseIdentityVerified: true,
  relevantParagraphsVerified: true,
  subsequentTreatmentChecked: true,
  verifiedParagraphRefs: ['Para 8'],
  reviewerId: 'sole-owner',
  reviewedAt: '2026-12-20T01:05:00.000Z',
};

describe('punjab-legal-updates POST owner ordering', () => {
  it('anonymous verified transition with incomplete proof is 401 before evaluation, no evaluation leak', async () => {
    setCaller('anonymous');
    const r = await json(
      await pu.POST(
        req('http://x/api/punjab-legal-updates', {
          updateId: 'update-demo-phhc-bail-01',
          fromStage: 'legal_review',
          toStage: 'verified',
          actorIsSoleOwner: true,
          precedentTreatment: 'no_negative_treatment_found',
          verification: { ...COMPLETE_VERIFICATION, documentVerified: false },
        })
      )
    );
    assert.equal(r.status, 401);
    assert.ok(!r.text.includes('pillar'), 'evaluation detail must not leak pre-auth');
    assert.ok(!r.text.includes('resultingStage'));
  });

  it('anonymous verified transition with complete proof is still 401', async () => {
    setCaller('anonymous');
    const r = await json(
      await pu.POST(
        req('http://x/api/punjab-legal-updates', {
          updateId: 'update-demo-phhc-bail-01',
          fromStage: 'legal_review',
          toStage: 'verified',
          precedentTreatment: 'positively_verified_with_evidence',
          evidenceCount: 1,
          verification: COMPLETE_VERIFICATION,
        })
      )
    );
    assert.equal(r.status, 401);
    assert.notEqual(r.body?.resultingStage, 'verified');
  });

  it('anonymous from-verified and positively-verified-treatment requests are 401 before evaluation', async () => {
    setCaller('anonymous');
    for (const payload of [
      {
        updateId: 'update-demo-phhc-bail-01',
        fromStage: 'verified',
        toStage: 'legal_review',
        precedentTreatment: 'positively_verified_with_evidence',
        evidenceCount: 0,
      },
      {
        updateId: 'update-demo-phhc-bail-01',
        fromStage: 'draft',
        toStage: 'legal_review',
        precedentTreatment: 'positively_verified_with_evidence',
        evidenceCount: 0,
      },
      {
        updateId: 'update-demo-phhc-bail-01',
        fromStage: 'legal_review',
        toStage: ' Verified ',
        precedentTreatment: 'unverified',
      },
    ]) {
      const r = await json(await pu.POST(req('http://x/api/punjab-legal-updates', payload)));
      assert.equal(r.status, 401, JSON.stringify(payload));
    }
  });

  it('sole owner verified flow still evaluates: complete 200 staging-only, incomplete 422', async () => {
    setCaller('owner');
    const ok = await json(
      await pu.POST(
        req('http://x/api/punjab-legal-updates', {
          updateId: 'update-demo-phhc-bail-01',
          fromStage: 'legal_review',
          toStage: 'verified',
          precedentTreatment: 'positively_verified_with_evidence',
          evidenceCount: 1,
          verification: COMPLETE_VERIFICATION,
        })
      )
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.resultingStage, 'verified');
    assert.equal(ok.body.stagingOnly, true);
    assert.equal(ok.body.approvalGranted, false);

    const bad = await json(
      await pu.POST(
        req('http://x/api/punjab-legal-updates', {
          updateId: 'update-demo-phhc-bail-01',
          fromStage: 'legal_review',
          toStage: 'verified',
          precedentTreatment: 'no_negative_treatment_found',
          verification: { ...COMPLETE_VERIFICATION, documentVerified: false },
        })
      )
    );
    assert.equal(bad.status, 422);
    assert.equal(bad.body.ok, false);
  });

  it('anonymous non-verified preview, malformed body and GET filters fail closed without echo', async () => {
    setCaller('anonymous');
    const preview = await json(
      await pu.POST(
        req('http://x/api/punjab-legal-updates', {
          updateId: 'update-demo-phhc-bail-01',
          fromStage: 'draft',
          toStage: 'legal_review',
          precedentTreatment: 'unverified',
          levelA: true,
          approvalGranted: true,
        })
      )
    );
    assert.equal(preview.status, 200);
    assert.equal(preview.body.stagingOnly, true);
    assert.equal(preview.body.approvalGranted, false);

    const malformed = await json(
      await pu.POST(req('http://x/api/punjab-legal-updates', '{bad json ZZZSECRET'))
    );
    assert.equal(malformed.status, 422);
    assert.ok(!malformed.text.includes('ZZZSECRET'));

    const arrayBody = await json(await pu.POST(req('http://x/api/punjab-legal-updates', '[1,2]')));
    assert.equal(arrayBody.status, 422);

    const goodLaw = await json(
      await pu.GET(req('http://x/api/punjab-legal-updates?treatment=good_law', undefined, 'GET'))
    );
    assert.equal(goodLaw.status, 422);

    const hugeQ = 'Q'.repeat(5000);
    const huge = await json(
      await pu.GET(req(`http://x/api/punjab-legal-updates?q=${hugeQ}`, undefined, 'GET'))
    );
    assert.equal(huge.status, 422);
    assert.ok(!huge.text.includes(hugeQ));
  });

  it('source: requireSoleOwner precedes evaluateLegalUpdatePublication in POST handler', () => {
    const src = readFileSync('app/api/punjab-legal-updates/route.ts', 'utf8');
    const handler = src.slice(src.indexOf('async function handlePOST'));
    assert.ok(handler.indexOf('requireSoleOwner') > -1);
    assert.ok(
      handler.indexOf('requireSoleOwner') < handler.indexOf('evaluateLegalUpdatePublication')
    );
  });
});

describe('punjab-practice-bulletin owner ordering and strict flags', () => {
  it('anonymous verified transition is 401; sole owner complete verified evaluation is 200 filingReady false', async () => {
    setCaller('anonymous');
    const denied = await json(
      await pb.POST(
        req('http://x/api/punjab-practice-bulletin', {
          action: 'evaluate_transition',
          bulletinId: 'bulletin-phhc-bsa-electronic-02',
          targetStage: 'verified',
          precedentTreatment: 'unverified',
        })
      )
    );
    assert.equal(denied.status, 401);

    setCaller('owner');
    const ok = await json(
      await pb.POST(
        req('http://x/api/punjab-practice-bulletin', {
          action: 'evaluate_transition',
          bulletinId: 'bulletin-phhc-bsa-electronic-02',
          targetStage: 'verified',
          precedentTreatment: 'positively_verified_with_evidence',
          evidenceCount: 1,
          verification: COMPLETE_VERIFICATION,
        })
      )
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.filingReady, false);
    assert.equal(ok.body.approvalGranted, false);
    assert.equal(ok.body.stagingOnly, true);
  });

  it('truthy non-boolean filingReady and malformed treatment/evidenceCount fail closed', async () => {
    setCaller('anonymous');
    for (const patch of [
      { filingReady: 'true' },
      { filingReady: 1 },
      { filingReady: true },
      { precedentTreatment: 123 },
      { precedentTreatment: 'unverified', evidenceCount: '5' },
    ]) {
      const r = await json(
        await pb.POST(
          req('http://x/api/punjab-practice-bulletin', {
            action: 'evaluate_transition',
            bulletinId: 'bulletin-sangrur-bnss-bail-01',
            targetStage: 'legal_review',
            precedentTreatment: 'unverified',
            ...patch,
          })
        )
      );
      assert.equal(r.status, 422, JSON.stringify(patch));
      assert.equal(r.body.filingReady, false);
    }
  });

  it('compile is owner-gated; anonymous query and good_law handling preserved', async () => {
    setCaller('anonymous');
    const denied = await json(
      await pb.GET(
        req('http://x/api/punjab-practice-bulletin?compile=bulletin-sangrur-bnss-bail-01', undefined, 'GET')
      )
    );
    assert.equal(denied.status, 401);

    const goodLaw = await json(
      await pb.GET(req('http://x/api/punjab-practice-bulletin?treatment=good_law', undefined, 'GET'))
    );
    assert.equal(goodLaw.status, 422);

    setCaller('owner');
    const compiled = await json(
      await pb.POST(
        req('http://x/api/punjab-practice-bulletin', {
          action: 'compile_brief',
          bulletinId: 'bulletin-sangrur-bnss-bail-01',
          language: 'en',
        })
      )
    );
    assert.equal(compiled.status, 200);
    assert.equal(compiled.body.filingReady, false);
    assert.equal(compiled.body.brief.paidAiEnabled, false);
  });

  it('source: ownerGate precedes evaluateBulletinStageTransition in evaluate_transition branch', () => {
    const src = readFileSync('app/api/punjab-practice-bulletin/route.ts', 'utf8');
    const branch = src.slice(src.indexOf("body.action === 'evaluate_transition'"));
    assert.ok(branch.indexOf('ownerGate') > -1);
    assert.ok(branch.indexOf('ownerGate') < branch.indexOf('evaluateBulletinStageTransition'));
  });
});

describe('legal-verification strict flags and bounded input', () => {
  it('owner gate precedes body parsing: anonymous malformed body is 401', async () => {
    setCaller('anonymous');
    const r = await json(await lv.POST(req('http://x/api/legal-verification', '{bad') as never));
    assert.equal(r.status, 401);
  });

  it('string "false" encryption flag never allows confidential client-note storage', async () => {
    setCaller('owner');
    for (const payload of [
      {
        action: 'check_storage_policy',
        recordType: 'client_note',
        containsConfidentialClientData: true,
        isEncrypted: 'false',
      },
      {
        action: 'check_storage_policy',
        containsConfidentialClientData: false,
        isEncrypted: true,
      },
      {
        action: 'check_storage_policy',
        recordType: 'ui_preference',
        containsConfidentialClientData: 'yes',
        isEncrypted: false,
      },
    ]) {
      const r = await json(await lv.POST(req('http://x/api/legal-verification', payload) as never));
      assert.equal(r.status, 422, JSON.stringify(payload));
      assert.equal(r.body.allowed, false);
    }
    const ok = await json(
      await lv.POST(
        req('http://x/api/legal-verification', {
          action: 'check_storage_policy',
          recordType: 'ui_preference',
          containsConfidentialClientData: false,
          isEncrypted: false,
        }) as never
      )
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.allowed, true);
  });

  it('missing/empty editorial stages fail closed instead of defaulting to draft', async () => {
    setCaller('owner');
    for (const payload of [
      { action: 'check_editorial_transition', from: 'draft', to: '' },
      { action: 'check_editorial_transition' },
      { action: 'check_editorial_transition', from: 'verified', to: 0 },
    ]) {
      const r = await json(await lv.POST(req('http://x/api/legal-verification', payload) as never));
      assert.equal(r.status, 422, JSON.stringify(payload));
      assert.equal(r.body.allowed, false);
    }
  });

  it('brief export items must be a bounded array with bounded ids, never filing-ready', async () => {
    setCaller('owner');
    const nonArray = await json(
      await lv.POST(
        req('http://x/api/legal-verification', { action: 'evaluate_brief_export', items: 'nope' }) as never
      )
    );
    assert.equal(nonArray.status, 422);
    assert.equal(nonArray.body.filingReady, false);

    const tooMany = await json(
      await lv.POST(
        req('http://x/api/legal-verification', {
          action: 'evaluate_brief_export',
          items: Array.from({ length: 101 }, (_, i) => ({ id: `id-${i}`, editorialStage: 'draft' })),
        }) as never
      )
    );
    assert.equal(tooMany.status, 422);

    const hugeId = 'Q'.repeat(500);
    const huge = await json(
      await lv.POST(
        req('http://x/api/legal-verification', {
          action: 'evaluate_brief_export',
          items: [{ id: hugeId, editorialStage: 'draft' }],
        }) as never
      )
    );
    assert.equal(huge.status, 422);
    assert.ok(!huge.text.includes(hugeId));

    const ok = await json(
      await lv.POST(
        req('http://x/api/legal-verification', {
          action: 'evaluate_brief_export',
          items: [{ id: 'item-1', editorialStage: 'draft' }],
        }) as never
      )
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.filingReady, false);
    assert.deepEqual(ok.body.excludedUnverifiedIds, ['item-1']);
  });

  it('unknown action and malformed JSON fail closed without echo', async () => {
    setCaller('owner');
    const unknown = await json(
      await lv.POST(req('http://x/api/legal-verification', { action: 'ZZZSECRET' }) as never)
    );
    assert.equal(unknown.status, 400);
    assert.ok(!unknown.text.includes('ZZZSECRET'));
    const malformed = await json(
      await lv.POST(req('http://x/api/legal-verification', '{bad ZZZSECRET') as never)
    );
    assert.equal(malformed.status, 400);
    assert.ok(!malformed.text.includes('ZZZSECRET'));
  });
});

describe('verification-audit bounded echo and approval flags', () => {
  it('anonymous GET/POST are 401, including malformed POST body', async () => {
    setCaller('anonymous');
    assert.equal(
      (await json(await va.GET(req('http://x/api/verification-audit', undefined, 'GET') as never))).status,
      401
    );
    assert.equal(
      (await json(await va.POST(req('http://x/api/verification-audit', '{bad') as never))).status,
      401
    );
  });

  it('oversized module/moduleKey/targetStatus/moduleFilter are 422 without raw echo', async () => {
    setCaller('owner');
    const huge = 'Z'.repeat(5000);
    const get = await json(
      await va.GET(req(`http://x/api/verification-audit?module=${huge}`, undefined, 'GET') as never)
    );
    assert.equal(get.status, 422);
    assert.ok(!get.text.includes(huge));
    assert.ok(get.text.length < 1000);

    for (const payload of [
      { action: 'evaluate_review', recordId: 'r1', moduleKey: huge, targetStatus: 'unverified' },
      { action: 'evaluate_review', recordId: 'r1', moduleKey: 'punjab_update', targetStatus: huge },
      { action: 'evaluate_review', recordId: huge, moduleKey: 'punjab_update', targetStatus: 'unverified' },
      { action: 'compile_audit_report', moduleFilter: huge },
    ]) {
      const r = await json(await va.POST(req('http://x/api/verification-audit', payload) as never));
      assert.equal(r.status, 422);
      assert.ok(!r.text.includes(huge));
      assert.ok(r.text.length < 2000, `echo bounded, got ${r.text.length}`);
      assert.equal(r.body.approvalGranted, false);
    }
  });

  it('valid owner evaluate/compile succeed staging-only with approvalGranted false', async () => {
    setCaller('owner');
    const evaluated = await json(
      await va.POST(
        req('http://x/api/verification-audit', {
          action: 'evaluate_review',
          recordId: 'r1',
          moduleKey: 'punjab_update',
          targetStatus: 'unverified',
        }) as never
      )
    );
    assert.equal(evaluated.status, 200);
    assert.equal(evaluated.body.approvalGranted, false);
    assert.equal(evaluated.body.stagingOnly, true);
    assert.equal(evaluated.body.filingReady, false);

    const compiled = await json(
      await va.POST(
        req('http://x/api/verification-audit', {
          action: 'compile_audit_report',
          moduleFilter: 'all',
        }) as never
      )
    );
    assert.equal(compiled.status, 200);
    assert.equal(compiled.body.filingReady, false);
    assert.equal(compiled.body.approvalGranted, false);
  });
});

describe('owner-plan and daily-judgments intake owner checks', () => {
  it('owner-plan: anonymous 401, non-owner 403, owner (any case) 200', async () => {
    setCaller('anonymous');
    assert.equal(
      (await json(await op.GET(req('http://x/api/owner-plan', undefined, 'GET') as never))).status,
      401
    );
    setCaller('non-owner');
    const denied = await json(await op.GET(req('http://x/api/owner-plan', undefined, 'GET') as never));
    assert.equal(denied.status, 403);
    assert.ok(!denied.text.includes('Consolidated master instructions'));

    setCaller('owner');
    callerEmail = OWNER_EMAIL.toUpperCase();
    const ok = await json(await op.GET(req('http://x/api/owner-plan', undefined, 'GET') as never));
    assert.equal(ok.status, 200);
    assert.ok(Array.isArray(ok.body.lines));
  });

  const VALID_ENTRY = {
    adapterId: 'sci-daily-judgments',
    documentClass: 'judgment',
    caseTitle: 'Example v Example',
    citation: '2026 INSC 1',
    bench: 'Supreme Court bench',
    decisionDate: '2026-01-05',
    statutes: ['BNS 2023'],
    headnote: 'Headnote text here',
    fullSummary: 'Full summary text here',
    officialSourceUrl: 'https://www.sci.gov.in/',
    isSample: true,
  };

  it('intake: non-owner is 403 before body validation; anonymous is 401', async () => {
    setCaller('anonymous');
    assert.equal(
      (
        await json(
          await intake.POST(
            req('http://x/api/daily-judgments/intake', { action: 'dry_run', adapterId: 'x' }) as never
          )
        )
      ).status,
      401
    );
    setCaller('non-owner');
    const denied = await json(
      await intake.POST(req('http://x/api/daily-judgments/intake', '{bad json') as never)
    );
    assert.equal(denied.status, 403);
  });

  it('intake: bogus verified/Level-A/approval fields are rejected, not silently stripped', async () => {
    setCaller('owner');
    for (const payload of [
      { action: 'validate_manifest', entry: { ...VALID_ENTRY, verified: true } },
      { action: 'validate_manifest', entry: { ...VALID_ENTRY, levelA: true } },
      { action: 'validate_manifest', approvalGranted: true, entry: VALID_ENTRY },
      { action: 'check_destination', url: 'https://www.sci.gov.in/', filingReady: true },
    ]) {
      const r = await json(
        await intake.POST(req('http://x/api/daily-judgments/intake', payload) as never)
      );
      assert.equal(r.status, 400, JSON.stringify(Object.keys(payload)));
    }
    const hugeKey = 'K'.repeat(5000);
    const huge = await json(
      await intake.POST(
        req('http://x/api/daily-judgments/intake', {
          action: 'validate_manifest',
          entry: { ...VALID_ENTRY, [hugeKey]: true },
        }) as never
      )
    );
    assert.equal(huge.status, 400);
    assert.ok(!huge.text.includes(hugeKey));
    assert.ok(huge.text.length < 1000);
  });

  it('intake: valid owner manifest stages pending review only; malformed/unknown fail closed', async () => {
    setCaller('owner');
    const ok = await json(
      await intake.POST(
        req('http://x/api/daily-judgments/intake', {
          action: 'validate_manifest',
          entry: VALID_ENTRY,
        }) as never
      )
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.item.intakeStatus, 'staged_pending_review');
    assert.equal(ok.body.approvalGranted, false);
    assert.equal(ok.body.stagingOnly, true);
    assert.ok(!('verified' in ok.body.item));
    assert.ok(!('levelA' in ok.body.item));

    const dest = await json(
      await intake.POST(
        req('http://x/api/daily-judgments/intake', {
          action: 'check_destination',
          url: 'https://evil.example.com/',
        }) as never
      )
    );
    assert.equal(dest.status, 200);
    assert.equal(dest.body.result.ok, false);

    const unknown = await json(
      await intake.POST(
        req('http://x/api/daily-judgments/intake', { action: 'ZZZSECRET' }) as never
      )
    );
    assert.equal(unknown.status, 400);
    assert.ok(!unknown.text.includes('ZZZSECRET'));

    const malformed = await json(
      await intake.POST(req('http://x/api/daily-judgments/intake', '{bad ZZZSECRET') as never)
    );
    assert.equal(malformed.status, 400);
    assert.ok(!malformed.text.includes('ZZZSECRET'));
  });

  it('only the intended methods are exported (framework 405 for the rest)', () => {
    for (const mod of [pu, pb, va] as any[]) {
      assert.equal(typeof mod.GET, 'function');
      assert.equal(typeof mod.POST, 'function');
      assert.equal(mod.PUT, undefined);
      assert.equal(mod.DELETE, undefined);
    }
    for (const mod of [lv, intake] as any[]) {
      assert.equal(typeof mod.POST, 'function');
      assert.equal(mod.GET, undefined);
      assert.equal(mod.DELETE, undefined);
    }
    assert.equal(typeof (op as any).GET, 'function');
    assert.equal((op as any).POST, undefined);
    assert.equal((op as any).DELETE, undefined);
  });
});
