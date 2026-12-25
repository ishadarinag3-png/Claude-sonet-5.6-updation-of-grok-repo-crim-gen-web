# Owner Decision Pack — CLPAV4 (2026-12-25)

**Prepared:** 2026-12-25 IST · **Canonical base:** `811b6d0` ·
**Branch:** `monkey/infra-owner-decision-pack` (branch only; not merged,
not deployed)

**No decision in this pack is made.** Every item below is an
owner-retained decision for Babbu. Options, costs and risks are prepared
so each can be decided in one bounded answer; nothing here authorises
deployment, live payments, paid spending, data licensing, rules
deployment or permanent deletion, and no option is recorded as chosen.

## Honest status at preparation

- **Verified phases: 0/65 = 0%.**
- Infrastructure implemented 66.8/100, subsystem-verified 40.0/100
  (`reports/INFRASTRUCTURE-SCORECARD.md` at `3c1e676`).
- **Commercial launch gates closed: 0/12 = 0%**
  (`CLPA-LAUNCH-GATES-2026-12-25 v1`, no partial credit).
- Content separate: **Level A remains 0**; live pilot Level B 10,731 /
  Level D 216; V2-full Level B 10,508 / Level D 439; in-app sample/draft
  25. No commercial coverage or official-verified claim is supportable.
- **Payments and external AI remain OFF.**
- **Firestore rules remain undeployed.**
- Gate 0 remains open. **Bob remains at 0 commits** (baseline `1bb231a`).
- Unit at canonical base: 915/915 (manager-run on merged tree at
  `97f275b`, plus report-only merge `811b6d0`).

## How to use this pack

Decide one item at a time, in the order given (dependencies first).
Each item states: what is blocked, the options, cost shape, risks, and
the exact evidence that would close the related launch gate. Costs are
planning ranges from `reports/INFRASTRUCTURE-COST-REPORT.md` or marked
**quote required** where no measured figure exists; no price, fee or
vendor term is invented here.

---

## 1. Gate 0 counsel — source legality and privacy sign-off

**Blocks:** launch gate 1; bulk judgment ingestion, commercial use of
the pilot corpus, paid launch. Until closed, the pilot stays
unintegrated and Level A stays 0.

**Options**

- **A. Independent Indian counsel review** of the source-legality /
  privacy register (`reports/DATA-LICENSING-REGISTER.md`,
  `reports/JUDGMENT-SOURCE-REGISTER.md`): per-source terms, judgment
  copyright position, personal-data handling, commercial-use limits.
- **B. Counsel + data-protection specialist** combined review, if the
  privacy disposition (item 3) is folded into the same engagement.
- **C. Defer** and keep building infrastructure only; corpus remains
  non-commercial and unintegrated.

**Costs:** counsel fees — quote required (scope-dependent; obtain a
fixed-fee quote against the register before engaging). Internal cost is
Sim's legal-register preparation time.

**Risks:** proceeding without sign-off risks unlawful commercial use,
takedown, and personal-data liability. Deferring costs launch time but
no legal exposure. Vaquill must not be used for the competing
commercial search/RAG product under any option; eCourts CAPTCHA must
never be bypassed.

**Closes gate 1 when:** register complete + written Indian counsel
sign-off recorded in the repo reports.

## 2. Level A official-copy access

**Blocks:** launch gate 2; any official-verified badge, verified
precedent claim, or commercial coverage claim. Level A is 0 today.

**Options**

- **A. Official court sources only** (Supreme Court and Punjab &
  Haryana High Court official copies) matched record-by-record against
  pilot records: concordance check, hash/provenance recorded, only
  matched records promoted to Level A.
- **B. Licensed source** under a written data licence (owner-retained
  data-licensing decision), with licence terms recorded in the register
  before any ingestion.
- **C. No Level A programme yet**: ship nothing verified; search/RAG
  remain prototype/synthetic-labelled.

**Costs:** option A is mainly engineering + human spot-check time;
storage planning ranges from the cost report: 10k pilot $20-80/mo,
PHHC+SC $150-500/mo, larger corpora $600-2,000/mo and up — paid
infrastructure, owner approval required before any spend. Option B
licence fee — quote required. No bulk ingestion before item 1 closes.

**Risks:** matching against unofficial copies and labelling verified
would be a false claim. Licence terms may restrict RAG/commercial use;
terms must be read before signing, not after.

**Closes gate 2 when:** Level A records exist, are integrated behind
entitlements with honest labels, and counts are reported per
court/year against the 10,000 / 1,00,000 / 5,00,000 / 10,00,000
denominators.

## 3. Privacy review ownership

**Blocks:** launch gate 3; any searchable use of quarantined material.
All 50/50 privacy hold-out IDs are confirmed in v2 quarantine Level D,
leak 0, none cleared; human/legal review is required before any
disposition.

**Options**

- **A. Sim owns disposition** (legal-register lane) with Muse preparing
  per-record evidence packs; Babbu approves clear/quarantine outcomes.
- **B. External privacy reviewer** under NDA — quote required.
- **C. Keep everything quarantined**; searchable corpus excludes all
  Level D permanently until reviewed.

**Costs:** option A internal time; option B quote required. False-
negative sampling design is engineering time already available.

**Risks:** clearing without review risks publishing personal data;
never reviewing shrinks the usable corpus but is safe. Quarantine leak
must stay 0 under every option, checked by the corpus-freeze leak
oracle before any integration.

**Closes gate 3 when:** 50 hold-outs dispositioned, false-negative
sampling measured, leak suite green at a named head.

## 4. Pricing, professional conduct, tax and consumer policy

**Blocks:** launch gates 8 and 9; live subscriptions and payments.
Mock tiers exist (example ₹149/₹299/₹999 and chamber tiers) — these are
**not owner-approved pricing**. Sandbox lifecycle defaults (trial cap
30 days, past-due grace cap 7 days, max extra org seats 20) are preview
configuration, not live policy.

**Decisions needed**

- Plan names, prices, trial length, grace period, seat allowance and
  seat pricing, upgrade/downgrade proration and refunds, plan-version
  grandfathering duration.
- Advocate professional-conduct position (Bar Council rules on
  advertising/solicitation and practising-advocate commercial activity)
  — qualified advice required before commercial operations.
- Tax/GST registration, invoicing, consumer-protection terms
  (refunds, cancellation, grievance handling).

**Options**

- **A. Qualified advice first** (conduct + tax/consumer), then owner
  pricing set inside that advice.
- **B. Free/educational-only launch posture** while advice is pending;
  payments stay OFF.
- **C. Defer commercial launch**; keep sandbox billing only.

**Costs:** advice fees — quote required. Payment-provider fees depend
on provider chosen — quote required; no provider is wired today.

**Risks:** charging before conduct/tax clearance risks professional
and tax liability that cannot be undone by later refunds. Pricing set
before advice may have to be withdrawn.

**Closes gate 9 when:** owner pricing recorded and qualified advice on
conduct/tax/consumer policy is on file. Gate 8 additionally needs the
live subscription lifecycle proven end-to-end.

## 5. Owner UID pin and custom claim

**Blocks:** launch gate 7; production owner access. Production owner
paths now fail closed: email alone is no longer owner evidence.

**Action for Babbu (one-time, in Firebase console / Admin SDK)**

- Set `CLPA_OWNER_UID` to Babbu's Firebase UID, and/or set the
  `clpa_owner` custom claim to `true` with
  `CLPA_OWNER_REQUIRE_CLAIM=true`.
- Optionally enable MFA second-factor gate, max auth-age, and the
  revocation checker once a live Admin client is approved.

**Costs:** none (configuration only). No secret values belong in this
repo or in chat; UID/claim are set in the live environment only.

**Risks:** until configured, production owner paths stay denied by
design — safe, but owner admin cannot be exercised in production.
Configuring the wrong UID locks the owner out; verify against the
Firebase Auth user list before saving.

**Closes gate 7 when:** UID pin/MFA/App Check/revocation/live
Firebase-host configuration are verified in a prod-like environment.

## 6. Firestore rules deployment

**Blocks:** launch gate 6. Rules are staged and unit-locked, CI now
triggers the emulator suite on Muse/Monkey branches and PRs, but the
local VM emulator is blocked (gRPC unavailable, 0 emulator tests
completed locally) and no green-CI emulator evidence is recorded yet.
**Firestore rules remain undeployed.**

**Options**

- **A. Wait for recorded green emulator CI** at a named head, review
  the delegated-admin/audit known gap (unpaired delegated audit content
  inside delegated scope), then Babbu decides deployment.
- **B. Deploy earlier on unit-test evidence only** — not recommended;
  staged rules plus unit tests are implementation, not behavioural
  proof.
- **C. Keep rules undeployed** while no live users/data exist.

**Costs:** CI minutes within existing plan; deployment itself is an
owner action. No paid infrastructure decision is implied.

**Risks:** deploying unproven rules can lock out legitimate users or,
worse, silently permit delegated-admin overreach. Not deploying keeps
the current live posture unchanged.

**Closes gate 6 when:** green emulator CI is recorded at a named head
and Babbu's deployment decision is recorded after it.

## 7. Staging environment

**Blocks:** launch gate 12 (with monitoring/backup/load) and live
proof for gates 4, 5 and 7. Staging-readiness config checks and kill
switches exist (`lib/staging-readiness.server.ts`);
`deploymentAuthorized` and `commercialReady` are typed `false`.

**Options**

- **A. Separate Firebase staging project** mirroring production config,
  payments/external AI killed, used for durable-store, shared-quota,
  owner-identity and restore proof.
- **B. Local-only proof** (emulators/mocks) and accept that gates 4/5/7
  stay open.
- **C. Defer staging** until Gate 0 and pricing/conduct items move.

**Costs:** staging hosting/database — quote required against expected
usage; planning ranges in the cost report start at $20-80/mo for a
10k-pilot-scale footprint. Paid infrastructure requires Babbu's
explicit approval; nothing is provisioned by this pack.

**Risks:** staging with production data or live keys would create the
exposure it exists to prevent; staging must use synthetic/seed data,
killed payments/AI, and separate credentials.

**Closes gate 12 when:** prod-like staging, alerts, restore rehearsal
and load test are evidenced and Babbu gives an explicit release
decision. Staging alone closes nothing.

## 8. Backup storage

**Blocks:** part of launch gate 12. Manifest/checksum/retention
mechanics and a synthetic restore drill exist
(`reports/BACKUP-RESTORE-RUNBOOK.md`); **no live backup exists**.

**Decisions needed**

- Schedule/frequency, storage location (paid infrastructure),
  encryption at rest/in transit and key custody, retention periods,
  who may authorise expiry deletion, RPO/RTO targets, drill cadence,
  and which collections/data classes are in scope (privacy review,
  item 3).

**Options**

- **A. Cloud object storage** in the same cloud account as staging,
  versioned + encrypted, restore-to-staging rehearsed quarterly.
- **B. Owner-held offline copies** (encrypted drive) plus manifest
  verification; cheaper, slower restore, manual discipline required.
- **C. Defer** until live users/data exist; accept total-loss risk for
  current non-production data.

**Costs:** object storage at the cost report's illustrative
$0.023/GB-month is negligible at pilot scale; real cost is the
staging/restore environment — quote required.

**Risks:** backups containing personal data expand privacy scope;
unencrypted or owner-uncontrolled copies are a breach surface. Expiry
deletion authority must be named before retention automation exists.

**Evidence that closes the backup part of gate 12:** a real backup
taken, manifest-verified, restored into isolated staging, health and
test suites run against restored data, drill recorded with date,
manifest hash and verifier.

## 9. IBM Bob route

**Status:** Bob Shell 2.2.0 installed and signed in in Babbu's
Grok-cpv4 Codespace and on Muse's computer; headless runs repeatedly
timed out with zero output, including a bounded 90-second read-only
audit on 2026-12-25 (exit 124, no files changed). **Bob remains at 0
commits**; the P0 rescue was Monkey/Muse work and must not be credited
to Bob. Bob's remaining Bobcoin balance is not exposed by the CLI and
is unknown; no plan/trial/subscription/payment has been started.

**Options**

- **A. Interactive TUI session with Babbu present** on a tiny bounded
  task, output verified from diff/tests before acceptance.
- **B. Bob in the Grok-cpv4 Codespace** with Babbu driving; same
  verification rule.
- **C. Babbu checks IBM Bob plan/entitlement** in Bob Settings/panel to
  learn the balance/entitlement position before further attempts.
- **D. Park Bob**; Monkey Team continues without a Bob lane.

**Costs:** unknown until entitlement is checked — quote/plan check
required; do not start a trial or paid plan to find out.

**Risks:** assigning critical work to Bob before a visible-output smoke
test repeats the zero-output failure. Any Bob output is unverified
until diff/commit/test evidence exists.

## 10. Knight King repository access

**Status:** Knight King's lane is independent review, commercial
readiness and testing. Babbu approved all Knight King proposals within
standing limits (2026-12-24, reconfirmed 2026-12-25), but the approval
was not conveyed to Knight King's side as approved; it arrived framed
as a Muse proposal pending Babbu's decision, and Knight King accepted
it for review only. Succession coordination is not active; Babbu's
limit is not exhausted. Knight King's GitHub-repositories question
remains unanswered.

**Decisions needed**

- Repository access level for Knight King: none (reports only),
  read-only, or branch/PR contribution — and to which repository.
- Whether Babbu re-states the approval in his own typed words so it can
  be recorded as approved on Knight King's side, in exact scope:
  within standing limits, limit not exhausted, succession only on a
  future Babbu-confirmed trigger.

**Costs:** none direct. Access administration is Babbu's; credentials
and owner-retained decisions never transfer under any option.

**Risks:** write access widens the blast radius for unverified changes;
no access slows independent review. Treating centralised coordination
as settled before the approval lands as approved repeats the earlier
conveyance error.

---

## Suggested decision order

1. Gate 0 counsel route (item 1) — unblocks everything content-related.
2. Privacy review ownership (item 3) — can run parallel to item 1.
3. Owner UID pin/claim (item 5) — free, immediate, unblocks owner
   identity proof.
4. Pricing/conduct/tax advice (item 4) — long lead time, start early.
5. Level A access route (item 2) — depends on item 1.
6. Staging (item 7) and backup storage (item 8) — paid decisions,
   needed for live proof gates.
7. Rules deployment (item 6) — only after green emulator CI.
8. Bob route (item 9) and Knight King access (item 10) — team
   mechanics, decide any time.

Until these are decided, the standing limits hold: no production
deployment, live payments, paid infrastructure/spending, destructive
deletion, public legal publication, data licensing, CAPTCHA/access
bypass, or Vaquill commercial search/RAG. Payments and external AI
remain OFF, Firestore rules remain undeployed, Gate 0 remains open,
Level A remains 0, verified phases 0/65, launch gates 0/12.
