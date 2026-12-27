# Load Harness — Local Runbook

Status: **local evidence tool only.** The infrastructure scorecard lists
"load evidence missing" (Tests/CI) and "no live staging/monitoring/backup/
load" (Deployment/ops). This harness closes the *tooling* half of that gap:
it can produce repeatable load numbers against a locally running build.
It does **not** produce staging or production load evidence, and no such
run is authorised by this document — staging/production load testing
remains an owner decision (Babbu), with a target, window and limits agreed
beforehand.

## Safety guard (hard, fail-closed)

`scripts/load-harness.mjs` refuses to run unless the target host is
exactly `127.0.0.1`, `localhost` or `::1`:

- Production, staging, LAN and lookalike hostnames (`localhost.evil…`,
  `sub.localhost`, `127.0.0.2`, `0.0.0.0`) are refused before any request.
- Credentials in the URL and non-http(s) schemes are refused.
- Redirects are never followed (`redirect: 'manual'`), so a local page
  cannot bounce the harness off the guarded origin; a 302 is counted in
  the histogram instead.
- GET only, no auth headers, no request bodies, no cookies.
- Hard caps, refused rather than clamped: concurrency ≤ 50,
  duration ≤ 120 s, total requests ≤ 5,000, per-request timeout ≤ 30 s,
  paths ≤ 20. Defaults are small (5 workers, 10 s, 200 requests).

Prefer `127.0.0.1` over `localhost`: the name depends on OS resolver
configuration, the literal address does not.

## How to run (local `next start`)

```bash
# terminal 1 — production build, served locally only
npm run build
npx next start -H 127.0.0.1 -p 3000

# terminal 2 — bounded load, JSON report on stdout
node scripts/load-harness.mjs --url http://127.0.0.1:3000 \
  --concurrency 10 --duration-ms 30000 --requests 1000 \
  --paths /,/search,/daily-judgments
# or: npm run load:local -- --url http://127.0.0.1:3000
```

Ctrl-C / SIGTERM stops scheduling new requests, lets in-flight requests
settle (bounded by `--timeout-ms`), prints a partial report with
`"aborted": true` and exits 130. Guard/usage refusals exit 2.

Optional error-rate gate: `--max-error-rate <r>` (plain decimal 0..1,
e.g. `0`, `0.05`) makes the run exit 1 when the error rate exceeds `r`
or no request completed; the report carries `maxErrorRate` and
`errorRateWithinThreshold`. Unset keeps the historical report-only
behaviour (exit 0 regardless of errors), and malformed values
(`NaN`, negative, >1, `1e-2`, `5%`) are refused with exit 2 before any
request — a bad threshold can never silently drop the gate. Which
value, if any, becomes the standing local/CI gate is an owner posture
decision; the proposed table below is not yet ratified.

## Reading the report

One JSON object: `target`, `paths`, `concurrency`, `total`, `errors`,
`errorRate`, `statusHistogram`, `bytes`, `durationMs`,
`requestsPerSecond`, and `latencyMs` with `min/mean/p50/p95/p99/max`
(nearest-rank percentiles over completed requests).

Errors = transport failures (connection refused, timeout) + 5xx.
3xx/4xx appear in the histogram but do not count as errors — inspect
them separately; a wall of 404s means the path list is wrong, not that
the server is slow.

## Proposed thresholds (proposals, not claims)

No load run has been recorded against a real CLPAV4 build yet, so these
are starting proposals for the owner/reviewer to ratify or replace after
the first recorded local run — they are not measured results and not a
commercial-readiness claim:

| Signal | Proposed local gate | Notes |
| --- | --- | --- |
| Error rate (5xx + transport) | 0 at concurrency 10 | Any 5xx under light local load is a bug to fix first |
| p95 latency, cached/static routes | < 500 ms | Local loopback; staging numbers will differ |
| p95 latency, search/dynamic routes | < 1,500 ms | Revisit once the search adapter is durable/shared |
| p99 latency | < 2× p95 | A wide tail usually means queueing or a slow dependency |

Record each accepted run (commit, build, command, JSON report) alongside
`reports/TEST-RESULTS.md` evidence so numbers stay tied to a build.

## What this does not prove

- Staging/production capacity, autoscaling, CDN or database behaviour
  under load — owner-gated, needs a staging environment decision.
- Authenticated, payment or AI flows: payments and external AI stay OFF,
  and the harness sends no credentials by design.
- Sustained/soak behaviour: the 120 s / 5,000-request caps are deliberate;
  raising them is a reviewed change, not a flag.
