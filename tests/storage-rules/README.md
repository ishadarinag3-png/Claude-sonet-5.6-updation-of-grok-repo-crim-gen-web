# Storage rules behavioural tests (deny-all)

`storage.rules` is fail-closed deny-all and **undeployed**: the app has no
client uploads, so every Firebase Storage read/write must be denied until an
owner-approved storage design (owner-only paths, type/size bounds) exists.
This suite proves that behaviour against the real rules file, loaded
read-only by firebase-tools from the root `firebase.json`.

Demo project only, loopback emulator, REST API only — no extra dependencies.
Never point this at a real project or bucket; rules deploy remains an owner
decision. The suite itself refuses to run unless
`FIREBASE_STORAGE_EMULATOR_HOST` is a `127.0.0.1` emulator address.

## Run (CI / any host with Java 21+ for the storage rules runtime)

```bash
firebase emulators:exec --project demo-clpa-storage --only storage \
  "node --test tests/storage-rules/rules.test.mjs"
```

`firebase` is the repo-pinned firebase-tools (`node_modules/.bin/firebase`).
The storage emulator listens on `127.0.0.1:19199` (root `firebase.json`
`emulators.storage`). CI runs this in
`.github/workflows/clpav4-quality.yml` ("Deny-all Storage rules behavioural
tests") and fails closed unless the parsed summary shows pass > 0, fail = 0
and skipped = 0.

## Coverage

Positive controls first: the emulator admin credential (`Bearer owner`,
rules-bypass) seeds two objects and can read/list them — this proves a
ruleset is loaded (with no ruleset the emulator 403s every request, admin
included) and that the bucket/objects exist, so later 403s cannot be 404
masking. Then, for unauthenticated, authenticated-learner and
authenticated owner-email callers alike: metadata read, media read and
nested-path read denied; root and prefix list denied; create and overwrite
denied (verified not to have landed); metadata update and delete denied
(object verified intact). Denied responses must carry the rules-denial
message (`Permission denied. No READ/LIST/WRITE permission.`) and must not
leak object content. A final admin delete succeeds, proving delete denial
was rules, not a broken endpoint.

Authenticated tokens are unsigned emulator JWTs with a `user_id` claim (the
shape `@firebase/rules-unit-testing` mints; the storage rules runtime
decodes them into `request.auth`). Under deny-all rules the outcome is the
same as unauthenticated — that is the point: no identity, owner included,
has a storage exception.

## Local VM blocker

The Muse VM has no Java, so the storage rules runtime cannot start locally
and no local emulator proof is claimed. Behavioural proof is a green CI run
at the exact head; `tests/unit/infra-storage-rules.test.ts` locks the
deny-all invariants and CI step shape only.
