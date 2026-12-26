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

// Route-layer fail-closed audit (apiroutes4): phase11-19, ai/*,
// courtroom-simulator, drafting-studio, fir-evidence-analysis,
// legal-verification, owner-plan, practice/evaluate, practice/upload,
// verification-audit. Established pattern (dd0809c/36d40cf): routes must
// not defeat hard locks by dropping truthy non-boolean declarations via
// `=== true`, must not downgrade present-but-invalid enums/answers/id
// lists to defaults, echoes are bounded, malformed bodies are 400/422
// (never 500), owner auth precedes validation, external AI/payments OFF.
// Auth mocked at the guard seam only; no provider is ever called.

let ownerPass = false;
let featurePass = false;

// Bun mock.module registrations leak into later test files in the same
// process: after this file, every mock delegates to the real
// implementation (forwarding every argument) and mock.restore()
// clears the registrations, so downstream suites see production
// behaviour.
let mocksActive = true;
after(() => {
  mocksActive = false;
  ownerPass = false;
  featurePass = false;
  mock.restore();
});

// Shared mock flags reset per test: a flag flipped by one test (or
// left set by a failing assert) must not leak into the next.
beforeEach(() => { ownerPass = false; featurePass = false; });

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
      ? featurePass
        ? null
        : new Response(JSON.stringify({ error: 'Entitlement required.' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          })
      : (actualGate.featureGate as (...a: unknown[]) => unknown)(...args),
}));

mock.module('@/lib/ai-route-guard.server', () => ({
  ...actualGuard,
  requireSoleOwner: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGuard.requireSoleOwner as (...a: unknown[]) => unknown)(...args);
    if (!ownerPass) throw new actualGuard.AiGuardError('Owner verification required.', 401);
    return { uid: 'owner-uid', email: 'babbushergill73@gmail.com', emailVerified: true };
  },
  requireVerifiedAiCaller: async (...args: unknown[]) => {
    if (!mocksActive) return (actualGuard.requireVerifiedAiCaller as (...a: unknown[]) => unknown)(...args);
    if (!ownerPass) throw new actualGuard.AiGuardError('Sign in required.', 401);
    return {
      uid: 'owner-uid',
      email: 'babbushergill73@gmail.com',
      emailVerified: true,
      ip: '203.0.113.9',
    };
  },
}));

const phaseRoutes = [
  ['phase11', await import('../../app/api/phase11-complaint-journey/route')],
  ['phase12', await import('../../app/api/phase12-custody-bail-offices/route')],
  ['phase13', await import('../../app/api/phase13-medical-forensic-records/route')],
  ['phase14', await import('../../app/api/phase14-exhibits-electronic-evidence/route')],
  ['phase15', await import('../../app/api/phase15-trial-advocacy/route')],
  ['phase16', await import('../../app/api/phase16-vigilance-ndps-arms/route')],
  ['phase17', await import('../../app/api/phase17-matrimonial-protective-remedies/route')],
  ['phase18', await import('../../app/api/phase18-motor-accidents-mact/route')],
  ['phase19', await import('../../app/api/phase19-punjab-special-cyber-financial/route')],
] as const;
const analyzeDoc = await import('../../app/api/ai/analyze-doc/route');
const deepResearch = await import('../../app/api/ai/deep-research/route');
const diagram = await import('../../app/api/ai/diagram-layers/route');
const semantic = await import('../../app/api/ai/semantic-search/route');
const tutor = await import('../../app/api/ai/tutor/route');
const courtroom = await import('../../app/api/courtroom-simulator/route');
const drafting = await import('../../app/api/drafting-studio/route');
const fir = await import('../../app/api/fir-evidence-analysis/route');
const legalVerification = await import('../../app/api/legal-verification/route');
const ownerPlan = await import('../../app/api/owner-plan/route');
const practiceEvaluate = await import('../../app/api/practice/evaluate/route');
const practiceUpload = await import('../../app/api/practice/upload/route');
const verificationAudit = await import('../../app/api/verification-audit/route');

let ipCounter = 0;
function req(url: string, body?: unknown, method = 'POST'): NextRequest {
  ipCounter += 1;
  return new NextRequest(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': `198.51.101.${(ipCounter % 250) + 1}`,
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
    /* keep null */
  }
  return { status: res.status, body, text };
}

async function firstStageId(route: any, url: string): Promise<string> {
  const res = await json(await route.GET(req(url, undefined, 'GET')));
  assert.equal(res.status, 200);
  const stages = res.body.stages ?? res.body.tracks?.[0]?.stages;
  assert.ok(Array.isArray(stages) && stages.length > 0, 'stages listed');
  return stages[0].id;
}

describe('phase11-19 hard-lock declarations are not dropped', () => {
  for (const [name, route] of phaseRoutes) {
    const url = `http://localhost/api/${name}`;
    it(`${name}: truthy non-boolean filingReady/enableLivePayments refused`, async () => {
      for (const flag of ['filingReady', 'enableLivePayments', 'officialUrlOnlyApproval']) {
        const res = await json(
          await route.POST(req(url, { action: 'evaluate_assessment', answers: {}, [flag]: 'yes' }))
        );
        assert.equal(res.status, 422, `${name} ${flag}`);
        assert.equal(res.body.ok, false);
      }
    });
    it(`${name}: good_law variant and non-string treatmentStatus refused`, async () => {
      for (const treatmentStatus of ['GOOD_LAW', 'good-law', 42]) {
        const res = await json(
          await route.POST(req(url, { action: 'evaluate_assessment', answers: {}, treatmentStatus }))
        );
        assert.equal(res.status, 422, `${name} ${String(treatmentStatus)}`);
      }
    });
    it(`${name}: present-but-invalid answers not downgraded to empty`, async () => {
      for (const answers of ['x', [1, 2], { q1: 42 }]) {
        const res = await json(
          await route.POST(req(url, { action: 'evaluate_assessment', answers }))
        );
        assert.equal(res.status, 422, `${name} answers=${JSON.stringify(answers)}`);
      }
    });
    it(`${name}: present-but-invalid language / stageIds refused in brief`, async () => {
      const stageId = await firstStageId(route, url);
      const badLang = await json(
        await route.POST(
          req(url, { action: 'compile_study_brief', stageIds: [stageId], language: 'xx' })
        )
      );
      assert.equal(badLang.status, 422, `${name} language`);
      const badIds = await json(
        await route.POST(req(url, { action: 'compile_study_brief', stageIds: stageId }))
      );
      assert.equal(badIds.status, 422, `${name} stageIds non-array`);
      const badMember = await json(
        await route.POST(
          req(url, { action: 'compile_study_brief', stageIds: [stageId, 42] })
        )
      );
      assert.equal(badMember.status, 422, `${name} stageIds member`);
      const badNote = await json(
        await route.POST(
          req(url, { action: 'compile_study_brief', stageIds: [stageId], studyNote: 42 })
        )
      );
      assert.equal(badNote.status, 422, `${name} studyNote`);
    });
    it(`${name}: four-part truthy strings do not verify; stageId echo bounded`, async () => {
      const stageId = await firstStageId(route, url);
      const res = await json(
        await route.POST(
          req(url, {
            action: 'validate_stage_verification',
            stageId,
            fourPartVerification: {
              documentVerified: 'yes',
              caseIdentityVerified: 'yes',
              relevantParagraphsVerified: 'yes',
              subsequentTreatmentChecked: 'yes',
              verifiedParagraphRefs: 'para-1',
            },
          })
        )
      );
      assert.equal(res.status, 422, `${name} four-part`);
      const huge = await json(
        await route.POST(
          req(url, {
            action: 'validate_stage_verification',
            stageId: 'x'.repeat(5000),
          })
        )
      );
      assert.equal(huge.status, 422);
      assert.ok(huge.text.length < 2000, `${name} bounded echo ${huge.text.length}`);
    });
    it(`${name}: malformed JSON is 400, valid assessment still works`, async () => {
      const bad = await json(await route.POST(req(url, '{not json')));
      assert.equal(bad.status, 400, `${name} malformed`);
      const ok = await json(
        await route.POST(req(url, { action: 'evaluate_assessment', answers: {} }))
      );
      assert.equal(ok.status, 200, `${name} valid`);
    });
  }
});

describe('drafting-studio / fir-evidence-analysis', () => {
  it('drafting: non-boolean filingReady and invalid language refused', async () => {
    featurePass = true;
    const url = 'http://localhost/api/drafting-studio';
    const listing = await json(await drafting.GET(req(url, undefined, 'GET')));
    const templateId = listing.body.templates[0].id;
    const base = {
      templateId,
      petitionerAlias: 'Applicant A (synthetic)',
      briefFacts: 'Synthetic practice facts.',
      reliefGrounds: 'Synthetic grounds.',
    };
    const ok = await json(await drafting.POST(req(url, base)));
    assert.equal(ok.status, 200, JSON.stringify(ok.body).slice(0, 200));
    const flag = await json(await drafting.POST(req(url, { ...base, filingReady: 'yes' })));
    assert.equal(flag.status, 422);
    const lang = await json(await drafting.POST(req(url, { ...base, language: 'xx' })));
    assert.equal(lang.status, 422);
    const huge = await json(
      await drafting.POST(req(url, { ...base, templateId: 'x'.repeat(5000) }))
    );
    assert.equal(huge.status, 422);
    assert.ok(huge.text.length < 2000, 'bounded template echo');
  });

  it('fir: non-boolean flags, invalid category/severity/language refused, echo bounded', async () => {
    featurePass = true;
    const url = 'http://localhost/api/fir-evidence-analysis';
    const listing = await json(await fir.GET(req(url, undefined, 'GET')));
    const dossierId = listing.body.dossiers[0].id;
    const ok = await json(await fir.POST(req(url, { dossierId })));
    assert.equal(ok.status, 200);
    for (const patch of [
      { filingReady: 'yes' },
      { bypassVerification: 'yes' },
      { persistToUnencryptedLocalStorage: 'yes' },
      { includeBriefExport: 'false' },
      { category: 'bogus' },
      { severity: 'critical' },
      { language: 'xx' },
    ]) {
      const res = await json(await fir.POST(req(url, { dossierId, ...patch })));
      assert.equal(res.status, 422, JSON.stringify(patch));
    }
    const huge = await json(await fir.POST(req(url, { dossierId: 'x'.repeat(5000) })));
    assert.equal(huge.status, 422);
    assert.ok(huge.text.length < 2000, 'bounded dossier echo');
    featurePass = false;
  });
});

describe('courtroom-simulator bounds', () => {
  it('oversized ids and selections refused without unbounded echo', async () => {
    const url = 'http://localhost/api/courtroom-simulator';
    const huge = await json(
      await courtroom.POST(
        req(url, {
          action: 'evaluate_step',
          scenarioId: 'x'.repeat(5000),
          stepId: 's1',
          choiceId: 'c1',
        })
      )
    );
    assert.equal(huge.status, 400);
    assert.ok(huge.text.length < 2000);
    const many = await json(
      await courtroom.POST(
        req(url, {
          action: 'evaluate_debrief',
          scenarioId: 'sc1',
          selections: Array.from({ length: 500 }, (_, i) => ({
            stepId: `s${i}`,
            choiceId: 'c1',
          })),
        })
      )
    );
    assert.equal(many.status, 400);
  });
});

describe('ai routes: malformed bodies and strict enums (provider never called)', () => {
  it('tutor/deep-research/diagram/semantic malformed JSON is 400', async () => {
    ownerPass = true;
    for (const [name, route] of [
      ['tutor', tutor],
      ['deep-research', deepResearch],
      ['diagram-layers', diagram],
      ['semantic-search', semantic],
    ] as const) {
      const res = await json(
        await route.POST(req(`http://localhost/api/ai/${name}`, '{not json'))
      );
      assert.equal(res.status, 400, name);
    }
  });

  it('analyze-doc: malformed multipart is 400, invalid lens/language refused', async () => {
    ownerPass = true;
    const url = 'http://localhost/api/ai/analyze-doc';
    ipCounter += 1;
    const malformed = await json(
      await analyzeDoc.POST(
        new NextRequest(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'multipart/form-data; boundary=----x',
            'x-forwarded-for': `198.51.101.${(ipCounter % 250) + 1}`,
          },
          body: 'this is not multipart at all',
        })
      )
    );
    assert.equal(malformed.status, 400, malformed.text.slice(0, 200));

    for (const [field, value] of [
      ['lens', 'bogus-lens'],
      ['language', 'xx'],
    ] as const) {
      const form = new FormData();
      form.set(field, value);
      ipCounter += 1;
      const res = await json(
        await analyzeDoc.POST(
          new NextRequest(url, {
            method: 'POST',
            headers: { 'x-forwarded-for': `198.51.101.${(ipCounter % 250) + 1}` },
            body: form,
          })
        )
      );
      assert.equal(res.status, 400, field);
      assert.match(String(res.body.error), new RegExp(field), `${field} named`);
    }
    ownerPass = false;
  });
});

describe('already-correct routes keep their contracts', () => {
  it('legal-verification / verification-audit: owner auth precedes validation', async () => {
    ownerPass = false;
    const lv = await json(
      await legalVerification.POST(req('http://localhost/api/legal-verification', '{not json'))
    );
    assert.equal(lv.status, 401);
    const va = await json(
      await verificationAudit.POST(req('http://localhost/api/verification-audit', '{not json'))
    );
    assert.equal(va.status, 401);
    const vaGet = await json(
      await verificationAudit.GET(
        req('http://localhost/api/verification-audit?module=bogus', undefined, 'GET')
      )
    );
    assert.equal(vaGet.status, 401);
  });

  it('owner-plan: unauthenticated caller never receives the plan', async () => {
    const res = await json(
      await ownerPlan.GET(req('http://localhost/api/owner-plan', undefined, 'GET'))
    );
    assert.ok(res.status === 401 || res.status === 403, `status ${res.status}`);
  });

  it('practice/evaluate: malformed JSON 400, smuggled upload refused', async () => {
    const url = 'http://localhost/api/practice/evaluate';
    const bad = await json(await practiceEvaluate.POST(req(url, '{not json')));
    assert.equal(bad.status, 400);
    const smuggled = await json(
      await practiceEvaluate.POST(
        req(url, {
          eventId: 'bail',
          scenarioRevision: 'rev-1',
          rubricRevision: 'rub-1',
          choiceId: 'choice-1',
          uploadedFile: 'data',
        })
      )
    );
    assert.ok(smuggled.status === 403 || smuggled.status === 503, `status ${smuggled.status}`);
  });

  it('practice/upload: unconditional refusal with bounded hint', async () => {
    const res = await json(
      await practiceUpload.POST(
        req('http://localhost/api/practice/upload', { fileName: 'x'.repeat(5000) })
      )
    );
    assert.ok(res.status === 403 || res.status === 503, `status ${res.status}`);
    assert.ok(res.text.length < 2000);
  });
});
