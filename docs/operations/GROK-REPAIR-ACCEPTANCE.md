# Grok-only repair acceptance — 23 December 2026
Build lineage: supplied Grok archive comment 1c8520fdebcc4a57b567cd3703c11140ebef8a57. No prior ZIP was consulted or merged during this repair. All changes are an isolated source copy, not a remote commit or deployed release.

## Release gates
- Keep `CLPA_EXTERNAL_AI_ENABLED=false` until owner explicitly approves external provider usage, verified corpus policy, spend limits, and provider privacy review.
- Keep real payment, subscriptions, client record processing and automatic court data publication off. Neither mock validation nor a structural verification object is editorial approval.
- No public search indexing until the owner approves a reviewed URL inventory, data-source permissions and content revision.
- Offline mode is an opt-in standalone fictional study pack only. It does not cache accounts, judgments, AI outputs, court files, or authenticated application pages.
- Preserve original source ZIP and original Roman art; new image is generated and explicitly illustrative, not a real court or document.
- Preserve the existing 40-phase JSON plan plus the reconciled native 65-phase presentation. Do not renumber permanent requirement IDs or claim 65 accepted phases.

## Run on an authorized development machine
1. Extract the repaired archive into a new directory. Compare against the exact remote head before any repository change. Do not overwrite a newer branch.
2. Install the repository's locked dependency tree using `bun install --frozen-lockfile` in an isolated environment. Verify Bun and Node versions from the active CI workflow.
3. Run `bun run typecheck`, `bun run lint`, `bun run test`, `bun run test:security`, `bun run build`. Test no real secrets; use synthetic emulator accounts.
4. Run the standalone app with loopback-only networking and run `bun run test:smoke` using the configured synthetic test URL. Run browser tests from `tests/browser` including iPhone Safari/VoiceOver manually. Verify the offline pack while online, offline, after removal and on shared-device logout; verify no application routes or credentials are cached.
5. In Firebase emulator run a role matrix: signed-out, verified student, delegate admin, sole owner. Verify deny-by-default, owner approval vs draft editing, cross-user isolation, revocation, withdrawal, and publication states. Rehearse restore of source, isolated data, identity and files. Never connect to the live database for this drill.
6. For legal study, confirm authoritative statute version, official judgment copy, relevant passages, subsequent treatment, linguistic accuracy and Sangrur/Sunam/PHHC locality facts. Store exact source locators, date and reviewer sign-off. No generated or fictional case record should become a real precedent.
7. Test production CSP, TLS/HSTS, rate limits shared across workers, server-side authorization and revocation, request timeouts, dependency security, observability, backup/restore and signed payment sandbox before activating anything.
8. Decide commercial launch scope after evidence. Phase 10, 35, 40 and 55 operational acceptance cannot be closed by a drafted lesson or test fixture.

## Archive hygiene
Original `workspace-reports/` is preserved in the original upload, not redistributed in the clean repair source archive because it includes imported research notes and conversation exports. No runtime application code was removed. Store any required source-review provenance privately; never put private source documents in public assets.

## Current roadmap audit classification (source-level, not a live deployment audit)

| Classification | Phase count |
|---|---:|
| Partially implemented | 50 |
| Implemented but independently unverified | 5 |
| Infrastructure only | 6 |
| Not implemented as an operational milestone (10) | 1 |
| Blocked (35, 40, 55) | 3 |
| Independently accepted | 0 |
| Total unique numbered phases | 65 |

Phase 30 spans academic and engineering requirements but is counted once. Phase 18 and 19 subject panels exist in the supplied Grok source, despite older historical audit passages describing them as missing. New educational drafts never close an operational requirement. PHASE-AUDIT.md is historical lineage, not fresh execution evidence.

## Priority recommendations
1. Owner authorization, live identity/role matrix, rule-emulator and request-boundary tests are the critical pre-launch security work.
2. A legally reviewable official judgment corpus and citations, subsequent treatment evidence, and reliable abstention are the commercial product's core dependency; synthetic fixtures are not a substitute.
3. Complete independent review of curriculum and language parity before enabling paid teaching; verify statute transitions and local court practice.
4. Execute backup/restore and operational acceptance in isolated infrastructure before live deployment. Use a staging payment sandbox only after explicit commercial authorization.
5. Add deployment-specific CSP/HSTS after testing real assets, TLS and provider integrations; run dependency and accessibility scans and device browser tests.

## Fresh repair verification
- 92 selected Node 24 regression tests passed (including 3 new academic supplement tests and 5 request/identity boundary tests); the local loader only resolves TypeScript aliases and extensionless imports.
- Original 6 Roman artwork hashes preserved; 65-phase roadmap tests passed. Static offline assets and new WebP were served successfully via local static HTTP. This is not a Next.js browser or deployment test.
- 53 new English–Punjabi sections across AC32 and AC34–40 (5,758 counted words). AC32 has 25 researched sections, later 7 operational supplements have four sections each. Original AC01 and all existing companions preserved. 110 advanced bilingual workspaces and 15 existing canonical EN/PA lesson bodies are pre-existing content, not credited as new. Nine canonical Hindi bodies are still placeholders; advanced/new Hindi translations and independent legal/local review remain outstanding.
- Dependency installation was unavailable in this isolated environment; Bun, Next.js, ESLint, TypeScript executables were absent. Full tests, typecheck, lint, build, live HTTP, real browser and Firestore emulator remain unverified. No historical test count is treated as fresh evidence.
