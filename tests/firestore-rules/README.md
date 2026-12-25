# Firestore rules behavioural tests (delegated-admin split)

Demo project only, loopback emulator, production rules loaded read-only via root
`firebase.json`. Never point this at a real project; rules deploy remains an
owner decision.

## Run (CI / any host with Java 21+)

```bash
bun install --frozen-lockfile          # in this directory
cd ../..
firebase emulators:exec --project demo-clpa-rules --only firestore \
  "node --test tests/firestore-rules/rules.test.mjs"
```

`firebase` is the repo-pinned firebase-tools (`node_modules/.bin/firebase`).
CI runs this in `.github/workflows/clpav4-quality.yml`
("Delegated-admin Firestore rules behavioural tests") on pushes to
`clpav4`, `muse/**` and `monkey/**`, on pull requests, and on manual
dispatch — previously only `clpav4` pushes triggered it, so Monkey/Muse
branch work had no emulator proof gate.

## Coverage

Private learner notes/progress (owner + delegated denied, progress-delete
asymmetry pinned), identity edges (unverified owner, role-only admin, grant
email mismatch, case-insensitive owner email), admin grant lifecycle and
revocation, corrections (reporter/owner only, owner-only update/delete),
source registry (delegated draft-only, public active read), audit events
(delegated write-only; actor spoofing, backdating/future-dating, extra keys,
update and delete denied), court adapters owner-only, default-deny, invalid
IDs, delegated draft-only judgments/courses/roadmap stages (cannot publish,
edit or delete published), delegated cannot publish/approve precedents, study
notices, content revisions or intake items, reviewer-uid forgery at create
denied on editorial collections (self-attribution allowed), https-only
judgment official/pdf URLs, and commercial plans/subscriptions/orgs
(server-written only, own-record/org IDOR denied).

Manager 36B staged fix: reporter `reviewerNotes` pre-fill at correction
creation is now denied; delegated audit creation is scoped by action/entity
to draft scope (owner exempt) and audit `sourceUrl` must be HTTPS. Remaining
known gap: audit pairing is still client convention, so a delegated admin can
create an unpaired audit event with forged content inside the delegated
scope. Fix via `lastAuditEventId` + `getAfter()` or server-only writes (see
`reports/DELEGATED-ADMIN-RULES.md`).
Client alignment (Monkey Manager 36B): audit-event `sourceUrl` is now
HTTPS-only in `lib/governance.ts` (`isSafeHttpsUrl`, used by
`buildAuditEventFields`); a non-HTTPS value is omitted from the audit event
instead of failing the atomic admin write, and other URL fields that allow
HTTP (e.g. revision `authoritativeSourceUrl`) are unchanged. This does not
close the unpaired/forged-audit gap above.

## Local VM blocker (2026-12-24, Monkey Manager 33)

On the Muse VM the emulator starts and serves `GET /` (200), but every
data-plane request returns `503 UNAVAILABLE: Network closed for unknown
reason` — REST PATCH/GET, `PUT :securityRules`, `clearFirestore`, and SDK
gRPC (`Protocol error`) alike, with trivial allow-all rules as well as the
production rules, on Temurin JRE 21 and 25, emulator jar v1.22.0 (firebase-tools
15.39.0) and v1.19.8 run directly, proxies unset, workspace TMPDIR.
Isolated Java was installed at `~/workspace/tools/temurin-jre{,25}`.
Behavioural proof therefore runs in CI (Java 21 preinstalled) until the VM
emulator data plane is fixed; do not claim local emulator proof.
