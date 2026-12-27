import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  evaluateErrorThreshold,
  exitCodeForReport,
  parseArgs,
  runLoad,
  validateOptions,
} from '../../scripts/load-harness.mjs';

const execFileAsync = promisify(execFile);
const BASE = { url: 'http://127.0.0.1:3000' };

// The runbook proposes an error-rate gate, but the harness had no
// threshold mechanism at all: a run with 100% errors exited 0, so any
// CI/ops wrapper trusting the exit code silently passed total failure.
// The gate is opt-in (owner posture): unset keeps today's report-only
// behaviour; a supplied threshold is validated fail-closed.

describe('load harness error-rate threshold config (fail closed)', () => {
  it('unset threshold preserves current behaviour: null, no gate', () => {
    assert.equal(validateOptions({ ...BASE }).maxErrorRate, null);
    assert.equal(parseArgs(['--url', BASE.url]).maxErrorRate, undefined);
  });

  it('accepts boundary and fractional thresholds in [0, 1]', () => {
    for (const ok of [0, 1, 0.01, 0.5]) {
      assert.equal(validateOptions({ ...BASE, maxErrorRate: ok }).maxErrorRate, ok);
    }
    assert.equal(parseArgs(['--url', BASE.url, '--max-error-rate', '0']).maxErrorRate, 0);
    assert.equal(parseArgs(['--url', BASE.url, '--max-error-rate', '0.05']).maxErrorRate, 0.05);
    assert.equal(parseArgs(['--url', BASE.url, '--max-error-rate', '1']).maxErrorRate, 1);
    assert.equal(parseArgs(['--url', BASE.url, '--max-error-rate', '1.0']).maxErrorRate, 1);
  });

  it('refuses NaN, infinite, negative, >1 and non-number thresholds', () => {
    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -0.1,
      -1,
      1.0001,
      2,
      '0.1',
      true,
      null, // explicit null must not silently drop the gate
      {},
      [],
    ]) {
      assert.throws(
        () => validateOptions({ ...BASE, maxErrorRate: bad }),
        /max-error-rate/i,
        String(bad),
      );
    }
  });

  it('CLI parsing refuses non-plain-decimal threshold spellings', () => {
    for (const bad of ['NaN', 'abc', '-0.1', '1.5', '2', '1e-2', '.5', '5%', '', ' 0.1', '0.1 ', '0x1', 'Infinity']) {
      assert.throws(
        () => parseArgs(['--url', BASE.url, '--max-error-rate', bad]),
        /max-error-rate/i,
        JSON.stringify(bad),
      );
    }
    assert.throws(
      () => parseArgs(['--url', BASE.url, '--max-error-rate', '0', '--max-error-rate', '0.1']),
      /duplicate/i,
    );
  });
});

describe('error threshold evaluation', () => {
  it('unset threshold never gates (null verdict)', () => {
    assert.equal(evaluateErrorThreshold({ total: 10, errorRate: 1 }, null), null);
    assert.equal(evaluateErrorThreshold({ total: 0, errorRate: 0 }, null), null);
  });

  it('passes at or below the maximum, fails above it', () => {
    assert.equal(evaluateErrorThreshold({ total: 100, errorRate: 0 }, 0), true);
    assert.equal(evaluateErrorThreshold({ total: 100, errorRate: 0.05 }, 0.05), true);
    assert.equal(evaluateErrorThreshold({ total: 100, errorRate: 0.06 }, 0.05), false);
    assert.equal(evaluateErrorThreshold({ total: 100, errorRate: 1 }, 0), false);
    assert.equal(evaluateErrorThreshold({ total: 100, errorRate: 1 }, 1), true);
  });

  it('zero completed requests is no evidence: fails a set threshold', () => {
    assert.equal(evaluateErrorThreshold({ total: 0, errorRate: 0 }, 0), false);
    assert.equal(evaluateErrorThreshold({ total: 0, errorRate: 0 }, 1), false);
  });

  it('malformed summary inputs fail a set threshold, never pass', () => {
    for (const bad of [
      { total: Number.NaN, errorRate: 0 },
      { total: 10, errorRate: Number.NaN },
      { total: -1, errorRate: 0 },
      { total: 10, errorRate: -0.5 },
      { total: 10, errorRate: 1.5 },
      null,
      undefined,
    ]) {
      assert.equal(evaluateErrorThreshold(bad, 0.5), false, JSON.stringify(bad));
    }
  });
});

describe('runLoad threshold reporting and exit codes', () => {
  const failingFetch = async () => new Response('boom', { status: 500 });
  const okFetch = async () => new Response('ok', { status: 200 });

  it('report carries the threshold verdict; default stays ungated', async () => {
    const gated = await runLoad(
      { ...BASE, concurrency: 1, durationMs: 5000, requests: 4, timeoutMs: 1000, paths: ['/'], maxErrorRate: 0 },
      { fetchImpl: failingFetch },
    );
    assert.equal(gated.errorRate, 1);
    assert.equal(gated.maxErrorRate, 0);
    assert.equal(gated.errorRateWithinThreshold, false);
    assert.equal(exitCodeForReport(gated), 1);

    const passing = await runLoad(
      { ...BASE, concurrency: 1, durationMs: 5000, requests: 4, timeoutMs: 1000, paths: ['/'], maxErrorRate: 0 },
      { fetchImpl: okFetch },
    );
    assert.equal(passing.errorRateWithinThreshold, true);
    assert.equal(exitCodeForReport(passing), 0);

    // No threshold supplied: report-only, exactly the old exit behaviour
    // even when every request failed.
    const ungated = await runLoad(
      { ...BASE, concurrency: 1, durationMs: 5000, requests: 4, timeoutMs: 1000, paths: ['/'] },
      { fetchImpl: failingFetch },
    );
    assert.equal(ungated.maxErrorRate, null);
    assert.equal(ungated.errorRateWithinThreshold, null);
    assert.equal(exitCodeForReport(ungated), 0);
  });

  it('abort exit 130 takes precedence over threshold failure', () => {
    assert.equal(
      exitCodeForReport({ aborted: true, errorRateWithinThreshold: false }),
      130,
    );
    assert.equal(exitCodeForReport({ aborted: false, errorRateWithinThreshold: true }), 0);
    assert.equal(exitCodeForReport({ aborted: false, errorRateWithinThreshold: null }), 0);
  });

  it('CLI: threshold breach exits 1, invalid threshold exits 2 before requests', async () => {
    const script = new URL('../../scripts/load-harness.mjs', import.meta.url).pathname;
    // Port 1 on loopback: connection refused, every request errors.
    await assert.rejects(
      execFileAsync(process.execPath, [
        script, '--url', 'http://127.0.0.1:1',
        '--concurrency', '1', '--requests', '2', '--duration-ms', '5000',
        '--timeout-ms', '1000', '--max-error-rate', '0',
      ]),
      (err: any) => {
        assert.equal(err.code, 1);
        const report = JSON.parse(err.stdout);
        assert.equal(report.errorRate, 1);
        assert.equal(report.errorRateWithinThreshold, false);
        return true;
      },
    );
    await assert.rejects(
      execFileAsync(process.execPath, [
        script, '--url', 'http://127.0.0.1:1', '--max-error-rate', 'NaN',
      ]),
      (err: any) => err.code === 2,
    );
  });
});
