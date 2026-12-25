import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Locks CI hardening for every workflow file, not only the current one.
// This proves workflow *shape* only: emulator/rules proof still requires a
// green GitHub run at the exact head. Rules stay undeployed either way.
const dir = join(process.cwd(), '.github', 'workflows');
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
const workflows = files.map((f) => ({ file: f, text: readFileSync(join(dir, f), 'utf8') }));
const ci = workflows.find((w) => w.file === 'clpav4-quality.yml')?.text ?? '';

describe('CI workflow hardening (shape lock, not a green-run claim)', () => {
  it('has the quality workflow and no unreviewed extra workflows', () => {
    assert.deepEqual(files, ['clpav4-quality.yml']);
  });

  it('least-privilege permissions, no secrets, no privileged triggers', () => {
    for (const { file, text } of workflows) {
      assert.match(text, /^permissions:\n {2}contents: read$/m, file);
      assert.match(text, /^ {4}permissions:\n {6}contents: read$/m, `${file} job-level`);
      assert.doesNotMatch(text, /:\s*write\b|write-all|id-token/, file);
      assert.doesNotMatch(text, /secrets\./, file);
      assert.doesNotMatch(text, /pull_request_target/, file);
      assert.match(text, /persist-credentials: false/, file);
      assert.match(text, /fetch-depth: 1/, file);
    }
  });

  it('concurrency cancels superseded runs per workflow+ref', () => {
    assert.match(ci, /concurrency:\n {2}group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: true/);
  });

  it('every job and step has a bounded timeout', () => {
    assert.match(ci, /^ {4}timeout-minutes: 20$/m);
    const steps = ci.split(/\n(?= {6}- (?:name|uses):)/).slice(1);
    assert.ok(steps.length >= 15, `expected steps, got ${steps.length}`);
    for (const step of steps) {
      const label = step.split('\n')[0].trim();
      const m = step.match(/^ {8}timeout-minutes: (\d+)$/m);
      assert.ok(m, `step missing timeout-minutes: ${label}`);
      assert.ok(Number(m[1]) >= 1 && Number(m[1]) <= 15, `step timeout out of range: ${label}`);
    }
  });

  it('no deployment, publish or environment step', () => {
    for (const { file, text } of workflows) {
      assert.doesNotMatch(
        text,
        /firebase deploy|vercel|netlify|gcloud|kubectl|docker push|npm publish|^\s*environment:/im,
        file,
      );
      // Emulator work is demo-project only, never a real project.
      for (const m of text.matchAll(/--project (\S+)/g)) {
        assert.ok(m[1].startsWith('demo-'), `${file}: non-demo project ${m[1]}`);
      }
    }
  });

  it('only allowlisted actions; artifact uploads absent or short-retention', () => {
    const allowed = new Set(['actions/checkout', 'oven-sh/setup-bun']);
    for (const { file, text } of workflows) {
      for (const m of text.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)@([^\s]+)/g)) {
        assert.ok(allowed.has(m[1]), `${file}: unreviewed action ${m[1]}@${m[2]}`);
      }
      if (text.includes('upload-artifact')) {
        const m = text.match(/retention-days: (\d+)/);
        assert.ok(m && Number(m[1]) <= 7, `${file}: artifact retention must be <= 7 days`);
      }
    }
  });

  it('emulator/rules steps fail closed and cannot be skipped silently', () => {
    assert.doesNotMatch(ci, /continue-on-error/);
    assert.doesNotMatch(ci, /if:\s*false/);
    // The only always() step is the limitations summary.
    assert.equal(ci.match(/if: always\(\)/g)?.length, 1);
    // Rules suite: present, non-empty, summary parsed, pass>0 fail=0 skipped=0.
    assert.match(ci, /test -s firestore\.rules && test -s tests\/firestore-rules\/rules\.test\.mjs/);
    assert.match(ci, /node --test tests\/firestore-rules\/rules\.test\.mjs/);
    assert.match(ci, /pass_count.*-gt 0/);
    assert.match(ci, /test "\$fail_count" = 0 && test "\$skipped_count" = 0/);
    // Synthetic Firestore/Auth: exit 0 alone is not proof; markers required.
    for (const marker of [
      "grep -Fq 'Synthetic Firestore seed: 2 documents'",
      "grep -Fq 'Synthetic Firestore restore: 2 documents'",
      "grep -Fq 'Synthetic Auth seed: stable UID'",
      "grep -Fq 'Synthetic Auth restore: stable UID'",
    ]) assert.ok(ci.includes(marker), marker);
    // No emulator invocation may swallow its exit code.
    for (const line of ci.split('\n').filter((l) => l.includes('emulators:exec'))) {
      assert.ok(!line.includes('||'), `emulator line swallows failure: ${line.trim()}`);
      assert.ok(line.includes('--non-interactive'), line.trim());
    }
    // Java absence must fail, not skip.
    assert.match(ci, /test -n "\$\{JAVA_HOME_21_X64:-\}"/);
  });

  it('installs stay frozen and external AI stays off in CI', () => {
    assert.match(ci, /bun install --frozen-lockfile/);
    assert.match(ci, /GEMINI_API_KEY: ''/);
    assert.doesNotMatch(ci, /GEMINI_API_KEY: '(?!')/);
  });
});
