import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { featureGate, ownerGate } from '@/lib/professional-gate.server';
import { isFeatureKey } from '@/lib/commercial/features';
import { cheapestPlanForFeature } from '@/lib/commercial/plans';

const route = (name: string) => fs.readFileSync(path.join(process.cwd(), 'app/api', name, 'route.ts'), 'utf8');

describe('Professional tool gating (preview mode)', () => {
  it('denies unauthenticated owner and feature gate callers with 401', async () => {
    const req = new Request('http://localhost/api/x', { method: 'POST' });
    assert.equal((await ownerGate(req))?.status, 401);
    assert.equal((await featureGate(req, 'drafting.studio'))?.status, 401);
  });

  it('owner-only surfaces are gated', () => {
    for (const name of ['verification-audit', 'release-readiness', 'legal-verification', 'punjab-practice-bulletin']) {
      assert.match(route(name), /ownerGate\(request\)/, name);
    }
    assert.match(route('statutory-comparison'), /isTransition[\s\S]*ownerGate\(request\)/);
  });

  it('professional POST compiles require entitlement; GET catalogues stay public', () => {
    const gated: Record<string, string> = {
      'drafting-studio': 'drafting.studio',
      'chamber-workspace': 'chamber.workspace',
      'advocate-diary': 'advocate.diary',
      'fir-evidence-analysis': 'evidence.workbench',
      'court-workflows': 'court.workflows',
    };
    for (const [name, feature] of Object.entries(gated)) {
      const src = route(name);
      assert.ok(src.includes(`featureGate(request, '${feature}')`), name);
      const getSection = src.slice(src.indexOf('export async function GET'), src.indexOf('export async function POST'));
      assert.ok(!getSection.includes('featureGate') && !getSection.includes('ownerGate'), `${name} GET public`);
      assert.ok(isFeatureKey(feature), feature);
      assert.ok(cheapestPlanForFeature(feature as never), `${feature} granted by a seed plan`);
    }
  });
});
