import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST as judgmentSearch } from '../../app/api/judgment-search/route';
import { POST as legalUpdates } from '../../app/api/punjab-legal-updates/route';
import { POST as practiceBulletin } from '../../app/api/punjab-practice-bulletin/route';

const claim = {
  actorIsSoleOwner: true,
  precedentTreatment: 'no_negative_treatment_found',
  verification: {
    officialSourceUrl: 'https://highcourtchd.gov.in/',
    documentVerified: true,
    caseIdentityVerified: true,
    relevantParagraphsVerified: true,
    subsequentTreatmentChecked: true,
    verifiedParagraphRefs: ['Para 14'],
    reviewerId: 'owner-shergill',
    reviewedAt: '2026-12-20T00:00:00.000Z',
  },
};

const cases = [
  ['judgment-search', judgmentSearch, { recordId: 'sample-j-01', fromStage: 'legal_review', toStage: 'verified' }],
  ['punjab-legal-updates', legalUpdates, { updateId: 'update-demo-phhc-bail-01', fromStage: 'legal_review', toStage: 'verified' }],
  ['punjab-practice-bulletin', practiceBulletin, { action: 'evaluate_transition', bulletinId: 'bulletin-phhc-bsa-electronic-02', targetStage: 'verified' }],
] as const;

const callers = [
  ['an anonymous caller', {}],
  ['a forged token', { authorization: 'Bearer forged.token.value' }],
] as const;

describe('owner privilege cannot be claimed in the request body', () => {
  for (const [name, POST, fields] of cases) {
    for (const [caller, headers] of callers) {
      it(`${name}: refuses ${caller}`, async () => {
        const res = await POST(
          new NextRequest('http://localhost/api', {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...headers },
            body: JSON.stringify({ ...fields, ...claim }),
          })
        );
        assert.equal(res.status, 401); // Monkey routes refuse unauthenticated/forged callers with 401 (repo3 used 422)
        assert.match(await res.text(), /Sign in|Malformed authentication/i); // Monkey refusal wording
      });
    }
  }
});
