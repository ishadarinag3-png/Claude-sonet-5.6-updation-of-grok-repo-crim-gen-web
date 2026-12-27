import { LESSONS, makeIndependentStudyPhase } from './independent-draft';

/** Roadmap-aligned operational education. These are not legal monographs, evidence of
 * implemented engineering, or substitutes for independent acceptance.
 *
 * Re-homed 2026-12-27 (audit P1) under OPS34–OPS40: AC34–AC40 are the
 * repo3 legal companions in the registry, and these supplements were
 * unreachable while they shared those ids. CLPAV4 phase numbers stay
 * 34–40; only the companion ids changed. */
export const OPS34_STUDY_PHASE = makeIndependentStudyPhase(34, 'Operational study: reproducible releases, incident handling and recovery', 'ਸੰਚਾਲਨ ਅਧਿਐਨ: ਦੁਹਰਾਉਣਯੋਗ ਬਿਲਡ, ਘਟਨਾ ਪ੍ਰਬੰਧ ਅਤੇ ਬਹਾਲੀ', [LESSONS.evidence], [
  ['Environment boundaries (X34.01–03)', 'ਵਾਤਾਵਰਨ ਦੀਆਂ ਹੱਦਾਂ',
    'Use separate local, test, staging and production identities. For a candidate, record the repository branch, exact commit, dependency lock, configuration schema and artifact fingerprint. Use placeholders rather than live credentials. A clean build with synthetic records is not evidence of production readiness. Exercise: write a manifest for a fictional local build and identify two missing reproducibility inputs.',
    'ਸਥਾਨਕ, ਜਾਂਚ, ਸਟੇਜਿੰਗ ਅਤੇ ਅਸਲ ਸੇਵਾ ਦੀਆਂ ਪਛਾਣਾਂ ਵੱਖ ਰੱਖੋ. ਉਮੀਦਵਾਰ ਬਿਲਡ ਲਈ ਬ੍ਰਾਂਚ, ਸਹੀ ਕਮਿਟ, ਨਿਰਭਰਤਾ ਲਾਕ, ਸੈਟਿੰਗਾਂ ਦਾ ਢਾਂਚਾ ਅਤੇ ਫਾਈਲ ਪਛਾਣ ਦਰਜ ਕਰੋ. ਅਸਲ ਗੁਪਤ ਕੁੰਜੀਆਂ ਦੀ ਥਾਂ ਨਮੂਨਾ ਵਰਤੋ. ਕਾਲਪਨਿਕ ਰਿਕਾਰਡਾਂ ਨਾਲ ਸਫ਼ਲ ਬਿਲਡ ਅਸਲ ਸੇਵਾ ਦੀ ਤਿਆਰੀ ਸਾਬਤ ਨਹੀਂ ਕਰਦਾ. ਅਭਿਆਸ: ਬਿਲਡ ਦੀ ਸੂਚੀ ਅਤੇ ਦੋ ਗੁੰਮ ਲੋੜਾਂ ਲਿਖੋ.'],
  ['Privacy-conscious monitoring (X34.05)', 'ਗੋਪਨੀਯਤਾ ਨਾਲ ਨਿਗਰਾਨੀ',
    'Monitor service errors, response delays and failed source-refresh jobs using minimal event identifiers. Never log case-file contents or credentials. If a fictional ingest job fails, preserve the old source status, record the failure and alert the assigned operator; do not present unrefreshed information as current. Create an incident note with symptom, impact, owner, next update and evidence.',
    'ਘੱਟੋ-ਘੱਟ ਪਛਾਣ ਨਾਲ ਸੇਵਾ ਦੀਆਂ ਗਲਤੀਆਂ, ਜਵਾਬ ਦੀ ਦੇਰੀ ਅਤੇ ਸਰੋਤ ਤਾਜ਼ਾ ਕਰਨ ਦੀ ਅਸਫ਼ਲਤਾ ਵੇਖੋ. ਮਿਸਲ ਦੀ ਸਮੱਗਰੀ ਜਾਂ ਗੁਪਤ ਕੁੰਜੀ ਲਾਗ ਵਿੱਚ ਨਾ ਲਿਖੋ. ਕਾਲਪਨਿਕ ਸਰੋਤ ਕੰਮ ਫੇਲ੍ਹ ਹੋਵੇ ਤਾਂ ਪੁਰਾਣੀ ਸਥਿਤੀ ਬਚਾਓ, ਅਸਫ਼ਲਤਾ ਦਰਜ ਕਰੋ ਅਤੇ ਜ਼ਿੰਮੇਵਾਰ ਨੂੰ ਦੱਸੋ; ਪੁਰਾਣੀ ਜਾਣਕਾਰੀ ਨੂੰ ਤਾਜ਼ਾ ਨਾ ਦਿਖਾਓ. ਲੱਛਣ, ਪ੍ਰਭਾਵ, ਜ਼ਿੰਮੇਵਾਰ, ਅਗਲਾ ਅਪਡੇਟ ਅਤੇ ਸਬੂਤ ਲਿਖੋ.'],
  ['Rollback and recovery rehearsal (X34.04–06)', 'ਪਿਛਲਾ ਸੰਸਕਰਣ ਅਤੇ ਬਹਾਲੀ ਅਭਿਆਸ',
    'A backup is an input to recovery, not proof of recovery. In an isolated fictional environment, restore a test dataset and compare counts and expected integrity checks, then repeat a failed deployment rollback. Record elapsed recovery and any actual data loss or unknowns. NIST contingency planning provides technical reading; the exercise grants no authority to deploy.',
    'ਬੈਕਅਪ ਬਹਾਲੀ ਲਈ ਸਾਧਨ ਹੈ, ਬਹਾਲੀ ਦਾ ਸਬੂਤ ਨਹੀਂ. ਵੱਖਰੇ ਕਾਲਪਨਿਕ ਵਾਤਾਵਰਨ ਵਿੱਚ ਜਾਂਚ ਡਾਟਾ ਵਾਪਸ ਲਿਆਓ ਅਤੇ ਗਿਣਤੀ ਤੇ ਇਕਸਾਰਤਾ ਮਿਲਾਓ, ਫਿਰ ਅਸਫ਼ਲ ਬਿਲਡ ਤੋਂ ਪੁਰਾਣਾ ਸੰਸਕਰਣ ਲਿਆਉਣ ਦਾ ਅਭਿਆਸ ਕਰੋ. ਲੱਗਿਆ ਸਮਾਂ, ਡਾਟੇ ਦੀ ਅਸਲ ਹਾਨੀ ਜਾਂ ਅਣਜਾਣ ਗੱਲ ਦਰਜ ਕਰੋ. ਨਿਸਟ ਦੀ ਤਕਨੀਕੀ ਪੜ੍ਹਾਈ ਮਦਦ ਲਈ ਹੈ; ਅਭਿਆਸ ਤੈਨਾਤੀ ਦੀ ਮਨਜ਼ੂਰੀ ਨਹੀਂ.', ['contingency']],
  ['Answer key and acceptance boundary', 'ਜਵਾਬ ਅਤੇ ਜਾਂਚ ਦੀ ਸੀਮਾ',
    'Scenario: successful local build, no staging restore, and one redaction test failed. Correct recommendation: hold release, investigate redaction, arrange authorised staging evidence, and retain the successful local record with its exact scope. Do not certify XA34 checks merely because this supplement exists.',
    'ਸਥਿਤੀ: ਸਥਾਨਕ ਬਿਲਡ ਸਫ਼ਲ, ਸਟੇਜਿੰਗ ਬਹਾਲੀ ਨਹੀਂ ਹੋਈ ਅਤੇ ਗੋਪਨੀਯ ਜਾਣਕਾਰੀ ਲੁਕਾਉਣ ਦੀ ਇੱਕ ਜਾਂਚ ਫੇਲ੍ਹ. ਸਹੀ ਸਿਫ਼ਾਰਸ਼: ਰਿਲੀਜ਼ ਰੋਕੋ, ਗਲਤੀ ਜਾਂਚੋ, ਮਨਜ਼ੂਰ ਸਟੇਜਿੰਗ ਸਬੂਤ ਲਵੋ ਅਤੇ ਸਥਾਨਕ ਸਫ਼ਲਤਾ ਉਸ ਦੀ ਸੀਮਾ ਸਮੇਤ ਰੱਖੋ. ਸਿਰਫ਼ ਇਸ ਪਾਠ ਦੀ ਮੌਜੂਦਗੀ ਨਾਲ ਜਾਂਚਾਂ ਪਾਸ ਨਹੀਂ.'],
], 'operational', 'OPS');

export const OPS35_STUDY_PHASE = makeIndependentStudyPhase(35, 'Operational study: independent acceptance and owner decision', 'ਸੰਚਾਲਨ ਅਧਿਐਨ: ਸੁਤੰਤਰ ਮਨਜ਼ੂਰੀ ਜਾਂਚ ਅਤੇ ਮਾਲਕ ਦਾ ਫ਼ੈਸਲਾ', [LESSONS.appeal], [
  ['Traceability (X35.01)', 'ਲੋੜ ਤੋਂ ਸਬੂਤ ਤੱਕ',
    'A reviewer maps each mandatory requirement ID to the actual artifact, exact commit, test command, observed output and reviewer status. A screenshot demonstrates only what it captures; a unit test does not establish live court, security or legal acceptance. Exercise: map a requirement for bilingual mobile reading to a real-device record or mark the evidence missing.',
    'ਜਾਂਚਕਰਤਾ ਹਰ ਲਾਜ਼ਮੀ ਲੋੜ ਨੂੰ ਅਸਲ ਫਾਈਲ, ਸਹੀ ਕਮਿਟ, ਜਾਂਚ ਕਮਾਂਡ, ਨਤੀਜੇ ਅਤੇ ਸਮੀਖਿਆ ਸਥਿਤੀ ਨਾਲ ਜੋੜੇ. ਤਸਵੀਰ ਸਿਰਫ਼ ਆਪਣਾ ਦ੍ਰਿਸ਼ ਦਿਖਾਉਂਦੀ ਹੈ; ਯੂਨਿਟ ਜਾਂਚ ਨਾਲ ਲਾਈਵ ਅਦਾਲਤੀ, ਸੁਰੱਖਿਆ ਜਾਂ ਕਾਨੂੰਨੀ ਮਨਜ਼ੂਰੀ ਨਹੀਂ ਮਿਲਦੀ. ਅਭਿਆਸ: ਦੋਭਾਸ਼ੀ ਮੋਬਾਈਲ ਪਾਠ ਨੂੰ ਅਸਲ ਯੰਤਰ ਸਬੂਤ ਨਾਲ ਜੋੜੋ ਜਾਂ ਗੁੰਮ ਲਿਖੋ.'],
  ['Independent role journeys (X35.02)', 'ਵੱਖ ਭੂਮਿਕਾਵਾਂ ਦੀ ਸੁਤੰਤਰ ਜਾਂਚ',
    'Use fictional learner and owner identities. Verify learner search, reading, draft warning, exercise, note and correction; separately verify owner authorization, draft revision and audit record using an approved isolated environment. Attempt direct access as an unauthorised participant and record the observed denial, not merely a hidden menu.',
    'ਕਾਲਪਨਿਕ ਵਿਦਿਆਰਥੀ ਅਤੇ ਮਾਲਕ ਪਛਾਣ ਵਰਤੋ. ਵਿਦਿਆਰਥੀ ਦੀ ਖੋਜ, ਪਾਠ, ਖਰੜਾ ਚੇਤਾਵਨੀ, ਅਭਿਆਸ, ਨੋਟ ਅਤੇ ਸੋਧ ਜਾਂਚੋ; ਵੱਖ ਮਨਜ਼ੂਰ ਵਾਤਾਵਰਨ ਵਿੱਚ ਮਾਲਕ ਦੀ ਇਜਾਜ਼ਤ, ਖਰੜਾ ਸੋਧ ਅਤੇ ਲਾਗ ਵੇਖੋ. ਬਿਨਾਂ ਹੱਕ ਵਾਲੀ ਪਛਾਣ ਨਾਲ ਸਿੱਧੀ ਪਹੁੰਚ ਜਾਂਚੋ ਅਤੇ ਅਸਲ ਇਨਕਾਰ ਦਰਜ ਕਰੋ, ਸਿਰਫ਼ ਲੁਕਿਆ ਮੀਨੂ ਨਹੀਂ.'],
  ['Review dossier (X35.03–04)', 'ਸਮੀਖਿਆ ਦਸਤਾਵੇਜ਼',
    'Preserve independent legal, language, privacy, accessibility, security and operational review records separately. For every missing test state why it is missing, the impact, who may close it and the next step. Exercise: a legal teaching draft has correct layout but no authority check; classify it as draft, not publication-ready.',
    'ਕਾਨੂੰਨੀ, ਭਾਸ਼ਾ, ਗੋਪਨੀਯਤਾ, ਪਹੁੰਚ, ਸੁਰੱਖਿਆ ਅਤੇ ਸੰਚਾਲਨ ਜਾਂਚ ਰਿਕਾਰਡ ਵੱਖ ਰੱਖੋ. ਹਰ ਗੁੰਮ ਜਾਂਚ ਦਾ ਕਾਰਨ, ਪ੍ਰਭਾਵ, ਬੰਦ ਕਰਨ ਵਾਲਾ ਜ਼ਿੰਮੇਵਾਰ ਅਤੇ ਅਗਲਾ ਕਦਮ ਲਿਖੋ. ਅਭਿਆਸ: ਪਾਠ ਦੀ ਬਣਤਰ ਸਹੀ ਪਰ ਕਾਨੂੰਨੀ ਸਰੋਤ ਦੀ ਜਾਂਚ ਨਹੀਂ; ਉਸ ਨੂੰ ਖਰੜਾ ਲਿਖੋ, ਪ੍ਰਕਾਸ਼ਨ ਲਈ ਤਿਆਰ ਨਹੀਂ.'],
  ['Decision drill (X35.05)', 'ਫ਼ੈਸਲੇ ਦਾ ਅਭਿਆਸ',
    'A fictional candidate passes lint and tests but has a missing mandatory local court verification. Record NO-GO or pending acceptance for the affected release, even if the owner approves a private demonstration. Explain the difference between permission to review, approval of the exact content revision and permission to deploy.',
    'ਕਾਲਪਨਿਕ ਬਿਲਡ ਕੋਡ ਅਤੇ ਜਾਂਚ ਪਾਸ ਹੈ ਪਰ ਲਾਜ਼ਮੀ ਸਥਾਨਕ ਅਦਾਲਤੀ ਤਸਦੀਕ ਨਹੀਂ. ਭਾਵੇਂ ਮਾਲਕ ਨਿੱਜੀ ਪ੍ਰਦਰਸ਼ਨ ਮਨਜ਼ੂਰ ਕਰੇ, ਪ੍ਰਭਾਵਿਤ ਰਿਲੀਜ਼ ਰੁਕੀ ਜਾਂ ਉਡੀਕ ਵਿੱਚ ਲਿਖੋ. ਸਮੀਖਿਆ ਦੀ ਇਜਾਜ਼ਤ, ਸਹੀ ਪਾਠ ਸੰਸਕਰਣ ਦੀ ਮਨਜ਼ੂਰੀ ਅਤੇ ਤੈਨਾਤੀ ਦੀ ਮਨਜ਼ੂਰੀ ਦਾ ਫ਼ਰਕ ਦੱਸੋ.'],
], 'operational', 'OPS');

export const OPS36_STUDY_PHASE = makeIndependentStudyPhase(36, 'Operational study: commissioning reliable Punjab criminal practice lessons', 'ਸੰਚਾਲਨ ਅਧਿਐਨ: ਭਰੋਸੇਯੋਗ ਪੰਜਾਬ ਫ਼ੌਜਦਾਰੀ ਅਭਿਆਸ ਪਾਠ ਤਿਆਰ ਕਰਨਾ', [LESSONS.charges, LESSONS.proof], [
  ['Coverage mapping (X36.01–03)', 'ਪਾਠਕ੍ਰਮ ਦੀ ਕਵਰੇਜ',
    'Create a stable row for each learning need: requirement ID, procedural stage, linked existing lesson, missing artifact, proposed study task and intended review. Before writing a new lesson on document supply, look for the existing electronic evidence and trial-workflow lessons; link existing content rather than replace it.',
    'ਹਰ ਸਿੱਖਣ ਲੋੜ ਲਈ ਸਥਿਰ ਕਤਾਰ ਬਣਾਓ: ਲੋੜ ਨੰਬਰ, ਕਾਰਵਾਈ ਪੜਾਅ, ਮੌਜੂਦਾ ਪਾਠ, ਗੁੰਮ ਸਮੱਗਰੀ, ਸੁਝਾਇਆ ਅਭਿਆਸ ਅਤੇ ਸਮੀਖਿਆ. ਦਸਤਾਵੇਜ਼ ਸਪਲਾਈ ਦਾ ਨਵਾਂ ਪਾਠ ਲਿਖਣ ਤੋਂ ਪਹਿਲਾਂ ਮੌਜੂਦਾ ਇਲੈਕਟ੍ਰਾਨਿਕ ਸਬੂਤ ਅਤੇ ਮੁਕੱਦਮਾ ਪਾਠ ਵੇਖੋ; ਬਦਲਣ ਦੀ ਥਾਂ ਜੋੜੋ.'],
  ['Evidence-first commissioning (X36.04–05)', 'ਸਰੋਤ ਪਹਿਲਾਂ',
    'A lesson drafter records the dated statutory version, exact provision, official judgment paragraph if used, and the legal question it supports. A locality editor separately checks current court instructions. A bilingual editor compares meaning, not only script. Do not fill an unresolved authority field with a plausible citation; leave it open.',
    'ਪਾਠ ਲਿਖਣ ਵਾਲਾ ਕਾਨੂੰਨ ਦਾ ਸਮੇਂ ਅਨੁਸਾਰ ਸੰਸਕਰਣ, ਸਹੀ ਧਾਰਾ, ਵਰਤੇ ਅਧਿਕਾਰਤ ਫ਼ੈਸਲੇ ਦਾ ਪੈਰਾ ਅਤੇ ਉਸ ਨਾਲ ਜੁੜਿਆ ਸਵਾਲ ਦਰਜ ਕਰੇ. ਸਥਾਨਕ ਸੰਪਾਦਕ ਅਦਾਲਤ ਦੀ ਮੌਜੂਦਾ ਹਦਾਇਤ ਵੱਖ ਜਾਂਚੇ. ਦੋਭਾਸ਼ੀ ਸੰਪਾਦਕ ਕੇਵਲ ਲਿਪੀ ਨਹੀਂ, ਅਰਥ ਮਿਲਾਏ. ਅਣਸੁਲਝੇ ਸਰੋਤ ਵਿੱਚ ਅੰਦਾਜ਼ੇ ਦਾ ਹਵਾਲਾ ਨਾ ਭਰੋ; ਖੁੱਲ੍ਹਾ ਛੱਡੋ.'],
  ['Practical learning design (X36.02)', 'ਵਿਹਾਰਕ ਸਿੱਖਣ ਦੀ ਬਣਤਰ',
    'Use the S01–S25 commissioning framework as a gap list, not an automatic claim of completion. A worked exercise should specify a fictional record, learner role, question, step-by-step reasoning, alternate explanation, unknowns and answer key. For document supply, the task is to identify a missing page and appropriate research question, not fabricate that page.',
    'ਪੱਚੀ ਭਾਗਾਂ ਵਾਲੇ ਪਾਠ ਤਿਆਰੀ ਢਾਂਚੇ ਨੂੰ ਗੁੰਮ ਸਮੱਗਰੀ ਦੀ ਸੂਚੀ ਵਜੋਂ ਵਰਤੋ, ਆਪਣੇ ਆਪ ਪੂਰਾ ਹੋਣ ਦਾ ਦਾਅਵਾ ਨਹੀਂ. ਅਭਿਆਸ ਵਿੱਚ ਕਾਲਪਨਿਕ ਰਿਕਾਰਡ, ਭੂਮਿਕਾ, ਸਵਾਲ, ਕਦਮਵਾਰ ਤਰਕ, ਬਦਲਵੀਂ ਵਿਆਖਿਆ, ਅਣਜਾਣ ਗੱਲ ਅਤੇ ਜਵਾਬ ਹੋਣ. ਦਸਤਾਵੇਜ਼ ਸਪਲਾਈ ਵਿੱਚ ਕੰਮ ਗੁੰਮ ਸਫ਼ਾ ਪਛਾਣਨਾ ਹੈ, ਬਣਾਉਣਾ ਨਹੀਂ.'],
  ['Version and correction drill (X36.06)', 'ਸੰਸਕਰਣ ਅਤੇ ਸੋਧ ਅਭਿਆਸ',
    'Fictional lesson A references an out-of-date rule. Identify the affected revision and linked lessons, stage the correction with a reason and mark unresolved assertions for review. Preserve the original revision and stable learner progress ID. Model answer: a correction trail and new review are required; do not globally publish without approval.',
    'ਕਾਲਪਨਿਕ ਪਾਠ ਏ ਪੁਰਾਣਾ ਨਿਯਮ ਵਰਤਦਾ ਹੈ. ਪ੍ਰਭਾਵਿਤ ਸੰਸਕਰਣ ਅਤੇ ਜੁੜੇ ਪਾਠ ਪਛਾਣੋ, ਕਾਰਨ ਸਮੇਤ ਸੋਧ ਦਾ ਖਰੜਾ ਬਣਾਓ ਅਤੇ ਅਣਸੁਲਝੀਆਂ ਗੱਲਾਂ ਜਾਂਚ ਲਈ ਦਰਜ ਕਰੋ. ਅਸਲ ਸੰਸਕਰਣ ਅਤੇ ਸਿੱਖਣ ਪਛਾਣ ਬਚਾਓ. ਨਮੂਨਾ ਜਵਾਬ: ਸੋਧ ਦਾ ਰਿਕਾਰਡ ਅਤੇ ਨਵੀਂ ਜਾਂਚ ਲੋੜੀਂਦੀ ਹੈ; ਮਨਜ਼ੂਰੀ ਬਿਨਾਂ ਪ੍ਰਕਾਸ਼ਤ ਨਾ ਕਰੋ.'],
], 'operational', 'OPS');

export const OPS37_STUDY_PHASE = makeIndependentStudyPhase(37, 'Operational study: fair courtroom simulation and assessment', 'ਸੰਚਾਲਨ ਅਧਿਐਨ: ਨਿਰਪੱਖ ਅਦਾਲਤੀ ਅਭਿਆਸ ਅਤੇ ਮੁਲਾਂਕਣ', [LESSONS.remand, LESSONS.cross], [
  ['Stable fictional file (X37.01–02)', 'ਸਥਿਰ ਕਾਲਪਨਿਕ ਮਿਸਲ',
    'Training file SIM-37 contains a complaint, a police report index and a missing exhibit page. Freeze these facts and their versions before role selection. Both defence and prosecution learners use the same fact record; they may disagree over inference but not add events. Keep the translation tied to the same case ID.',
    'ਅਭਿਆਸ ਮਿਸਲ 37 ਵਿੱਚ ਸ਼ਿਕਾਇਤ, ਪੁਲਿਸ ਰਿਪੋਰਟ ਦੀ ਸੂਚੀ ਅਤੇ ਗੁੰਮ ਸਬੂਤ ਸਫ਼ਾ ਹੈ. ਭੂਮਿਕਾ ਚੁਣਨ ਤੋਂ ਪਹਿਲਾਂ ਤੱਥ ਅਤੇ ਸੰਸਕਰਣ ਸਥਿਰ ਕਰੋ. ਬਚਾਅ ਅਤੇ ਸਰਕਾਰੀ ਪੱਖ ਇੱਕੋ ਤੱਥ ਵਰਤਣ; ਅਨੁਮਾਨ ਵੱਖ ਹੋ ਸਕਦੇ ਹਨ ਪਰ ਘਟਨਾ ਨਾ ਜੋੜੋ. ਅਨੁਵਾਦ ਨੂੰ ਇੱਕੋ ਮਿਸਲ ਪਛਾਣ ਨਾਲ ਜੋੜੋ.'],
  ['Reasoned branching (X37.03–04)', 'ਤਰਕ ਅਨੁਸਾਰ ਬਦਲਵੇਂ ਕਦਮ',
    'Ask: is the missing page essential to the issue now before the fictional court? An acceptable route identifies its relevance and requests a lawful clarification; another explains why other available records are sufficient for the limited stage. Require both to note uncertainty. A response declaring guilt from the missing page receives no reasoning credit.',
    'ਪੁੱਛੋ: ਗੁੰਮ ਸਫ਼ਾ ਮੌਜੂਦਾ ਕਾਲਪਨਿਕ ਅਦਾਲਤੀ ਮੁੱਦੇ ਲਈ ਲਾਜ਼ਮੀ ਹੈ? ਇੱਕ ਢੁਕਵਾਂ ਰਾਹ ਉਸ ਦੀ ਸਬੰਧਤਾ ਦੱਸ ਕੇ ਕਾਨੂੰਨੀ ਸਪਸ਼ਟੀਕਰਨ ਮੰਗਦਾ ਹੈ; ਦੂਜਾ ਸੀਮਿਤ ਪੜਾਅ ਲਈ ਹੋਰ ਰਿਕਾਰਡ ਕਾਫ਼ੀ ਕਿਉਂ ਹਨ ਦੱਸਦਾ ਹੈ. ਦੋਵੇਂ ਅਣਪੱਕੀ ਗੱਲ ਦਰਜ ਕਰਨ. ਗੁੰਮ ਸਫ਼ੇ ਤੋਂ ਦੋਸ਼ਸਿੱਧੀ ਕਹਿਣ ਨੂੰ ਤਰਕ ਦਾ ਅੰਕ ਨਹੀਂ.'],
  ['Rubric and anti-coaching boundary (X37.05)', 'ਅੰਕ ਅਤੇ ਗਵਾਹ ਨੂੰ ਨਾ ਸਿਖਾਉਣ ਦੀ ਹੱਦ',
    'Use a fictional four-point rubric: identifies the record, supports an inference, recognises a competing explanation, proposes a proportionate next step. Do not reward intimidation, invented facts or a predetermined outcome. Practice asking a truthful witness how they know a fact; do not train the witness to adopt a false answer.',
    'ਚਾਰ ਅੰਕਾਂ ਦਾ ਕਾਲਪਨਿਕ ਮਾਪਦੰਡ: ਰਿਕਾਰਡ ਪਛਾਣਦਾ ਹੈ, ਅਨੁਮਾਨ ਨੂੰ ਸਹਾਰਾ ਦਿੰਦਾ ਹੈ, ਹੋਰ ਵਿਆਖਿਆ ਪਛਾਣਦਾ ਹੈ, ਢੁਕਵਾਂ ਅਗਲਾ ਕਦਮ ਦਿੰਦਾ ਹੈ. ਧਮਕਾਉਣ, ਝੂਠੇ ਤੱਥ ਜਾਂ ਪਹਿਲਾਂ ਤੈਅ ਨਤੀਜੇ ਨੂੰ ਅੰਕ ਨਾ ਦਿਓ. ਸੱਚੇ ਗਵਾਹ ਤੋਂ ਪੁੱਛਣ ਦਾ ਅਭਿਆਸ ਕਰੋ ਕਿ ਤੱਥ ਕਿਵੇਂ ਪਤਾ ਹੈ; ਝੂਠਾ ਜਵਾਬ ਨਾ ਸਿਖਾਓ.'],
  ['Assess transfer rather than recall', 'ਯਾਦ ਦੀ ਥਾਂ ਨਵੀਂ ਮਿਸਲ ਵਿੱਚ ਤਰਕ',
    'Repeat the framework with a different fictional missing record and reverse role. Compare the same four criteria, keep the attempts separate, and do not report success from one memorised answer. A model answer identifies the gap and uses alternative evidence carefully without assuming what the missing document says.',
    'ਇਸੇ ਢਾਂਚੇ ਨੂੰ ਵੱਖ ਕਾਲਪਨਿਕ ਗੁੰਮ ਰਿਕਾਰਡ ਅਤੇ ਉਲਟੀ ਭੂਮਿਕਾ ਨਾਲ ਦੁਹਰਾਓ. ਚਾਰ ਮਾਪਦੰਡ ਮਿਲਾਓ, ਕੋਸ਼ਿਸ਼ਾਂ ਵੱਖ ਰੱਖੋ ਅਤੇ ਇੱਕ ਯਾਦ ਕੀਤਾ ਜਵਾਬ ਸਫ਼ਲਤਾ ਨਾ ਮੰਨੋ. ਨਮੂਨਾ ਜਵਾਬ ਗੁੰਮ ਰਿਕਾਰਡ ਪਛਾਣਦਾ ਹੈ ਅਤੇ ਉਸ ਦੀ ਲਿਖਤ ਮੰਨੇ ਬਿਨਾਂ ਹੋਰ ਸਬੂਤ ਸਾਵਧਾਨੀ ਨਾਲ ਵਰਤਦਾ ਹੈ.'],
], 'operational', 'OPS');

export const OPS38_STUDY_PHASE = makeIndependentStudyPhase(38, 'Operational study: learner support, meaningful metrics and privacy', 'ਸੰਚਾਲਨ ਅਧਿਐਨ: ਵਿਦਿਆਰਥੀ ਸਹਾਇਤਾ, ਅਰਥਪੂਰਨ ਅੰਕੜੇ ਅਤੇ ਗੋਪਨੀਯਤਾ', [LESSONS.bail], [
  ['Define the denominator (X38.01, 03)', 'ਅੰਕੜੇ ਦੀ ਕੁੱਲ ਗਿਣਤੀ',
    'Fictional example: 12 eligible learners begin a task, 9 submit, 6 meet the rubric. Submission rate is 9/12, and completion benchmark is 6/12 across starters or 6/9 across submissions, depending on the stated denominator. Neither is a verified real academy metric. Track independent attempts rather than time spent alone.',
    'ਕਾਲਪਨਿਕ ਉਦਾਹਰਨ: 12 ਯੋਗ ਵਿਦਿਆਰਥੀ ਕੰਮ ਸ਼ੁਰੂ ਕਰਦੇ ਹਨ, 9 ਭੇਜਦੇ ਹਨ, 6 ਮਾਪਦੰਡ ਪੂਰੇ ਕਰਦੇ ਹਨ. ਜਵਾਬ ਭੇਜਣ ਦੀ ਦਰ 9/12 ਹੈ; ਮਾਪਦੰਡ ਦੀ ਦਰ ਸ਼ੁਰੂ ਕਰਨ ਵਾਲਿਆਂ ਵਿੱਚ 6/12 ਜਾਂ ਜਵਾਬ ਭੇਜਣ ਵਾਲਿਆਂ ਵਿੱਚ 6/9 ਹੈ. ਕੁੱਲ ਗਿਣਤੀ ਸਪਸ਼ਟ ਲਿਖੋ. ਇਹ ਅਸਲ ਅਕੈਡਮੀ ਦੇ ਅੰਕੜੇ ਨਹੀਂ. ਸਿਰਫ਼ ਸਮੇਂ ਦੀ ਥਾਂ ਸੁਤੰਤਰ ਕੋਸ਼ਿਸ਼ ਵੇਖੋ.'],
  ['Minimal data and consent (X38.02, 04)', 'ਘੱਟ ਡਾਟਾ ਅਤੇ ਸਹਿਮਤੀ',
    'A fictional learning event needs only task ID, rubric result, attempt version and an authorised learner identifier if required. Do not store case details in analytics. Check whether collection is authorised and document access, export, deletion and retention handling. The existence of a metric does not authorise collection.',
    'ਕਾਲਪਨਿਕ ਸਿੱਖਣ ਘਟਨਾ ਲਈ ਕੰਮ ਪਛਾਣ, ਅੰਕ, ਕੋਸ਼ਿਸ਼ ਸੰਸਕਰਣ ਅਤੇ ਲੋੜ ਹੋਵੇ ਤਾਂ ਮਨਜ਼ੂਰ ਵਿਦਿਆਰਥੀ ਪਛਾਣ ਕਾਫ਼ੀ ਹੈ. ਮਿਸਲ ਵੇਰਵੇ ਵਿਸ਼ਲੇਸ਼ਣ ਵਿੱਚ ਨਾ ਰੱਖੋ. ਇਕੱਠਾ ਕਰਨ ਦੀ ਮਨਜ਼ੂਰੀ, ਪਹੁੰਚ, ਨਕਲ, ਮਿਟਾਉਣ ਅਤੇ ਸੰਭਾਲ ਦਾ ਰਾਹ ਦਰਜ ਕਰੋ. ਮਾਪ ਦੀ ਮੌਜੂਦਗੀ ਡਾਟਾ ਲੈਣ ਦੀ ਮਨਜ਼ੂਰੀ ਨਹੀਂ.'],
  ['Fair feedback and accessibility (X38.05)', 'ਨਿਰਪੱਖ ਟਿੱਪਣੀ ਅਤੇ ਪਹੁੰਚ',
    'If a learner cannot submit due to a screen-reader blocker, classify the barrier separately from a wrong legal answer. Reproduce using a safe test identity, capture the step, and assign a fix. Offer a permitted alternative study route without changing the substantive rubric. Review with manual accessibility evidence.',
    'ਸਕ੍ਰੀਨ ਰੀਡਰ ਰੁਕਾਵਟ ਕਾਰਨ ਵਿਦਿਆਰਥੀ ਜਵਾਬ ਨਾ ਭੇਜ ਸਕੇ ਤਾਂ ਇਸ ਨੂੰ ਗਲਤ ਕਾਨੂੰਨੀ ਜਵਾਬ ਤੋਂ ਵੱਖ ਦਰਜ ਕਰੋ. ਸੁਰੱਖਿਅਤ ਜਾਂਚ ਪਛਾਣ ਨਾਲ ਦੁਹਰਾਓ, ਕਦਮ ਲਿਖੋ ਅਤੇ ਸੋਧ ਲਈ ਜ਼ਿੰਮੇਵਾਰ ਤੈਅ ਕਰੋ. ਅਸਲ ਤਰਕ ਮਾਪਦੰਡ ਬਦਲੇ ਬਿਨਾਂ ਮਨਜ਼ੂਰ ਬਦਲਵਾਂ ਸਿੱਖਣ ਰਾਹ ਦਿਓ. ਹੱਥੀਂ ਪਹੁੰਚ ਜਾਂਚ ਨਾਲ ਸਮੀਖਿਆ ਕਰੋ.', ['wcag']],
  ['Interpretation exercise (X38.06)', 'ਅੰਕੜਿਆਂ ਦਾ ਅਰਥ',
    'A pilot shows better scores after a second attempt with the identical questions. What is established? Only observed improvement on that repeated task. Transfer to a new case, user retention and causal effect remain untested. Model answer: use an unfamiliar matched task and report sample size, selection and uncertainty; keep synthetic data visibly separate.',
    'ਪਾਇਲਟ ਵਿੱਚ ਉਹੀ ਸਵਾਲ ਦੂਜੀ ਵਾਰ ਕਰਨ ਤੇ ਅੰਕ ਵਧੇ. ਕੀ ਸਾਬਤ ਹੈ? ਕੇਵਲ ਦੁਹਰਾਏ ਕੰਮ ਵਿੱਚ ਦੇਖੀ ਸੁਧਾਰ. ਨਵੀਂ ਮਿਸਲ ਵਿੱਚ ਤਰਕ, ਵਿਦਿਆਰਥੀ ਟਿਕਾਅ ਅਤੇ ਕਾਰਨ ਦਾ ਪ੍ਰਭਾਵ ਅਜੇ ਅਣਜਾਂਚੇ ਹਨ. ਨਮੂਨਾ ਜਵਾਬ: ਅਣਜਾਣ ਪਰ ਸਮਾਨ ਕੰਮ ਵਰਤੋ ਅਤੇ ਨਮੂਨਾ ਗਿਣਤੀ, ਚੋਣ ਤੇ ਅਣਪੱਕਾਪਣ ਲਿਖੋ; ਕਾਲਪਨਿਕ ਡਾਟਾ ਵੱਖ ਦਿਖਾਓ.'],
], 'operational', 'OPS');

export const OPS39_STUDY_PHASE = makeIndependentStudyPhase(39, 'Operational study: bounded maintenance and correction governance', 'ਸੰਚਾਲਨ ਅਧਿਐਨ: ਸੀਮਿਤ ਰੱਖ-ਰਖਾਅ ਅਤੇ ਸੋਧ ਨਿਗਰਾਨੀ', [LESSONS.proof], [
  ['Bounded maintenance task (X39.01–02)', 'ਸੀਮਿਤ ਸੋਧ ਕੰਮ',
    'Before changing a candidate branch, specify the allowed files, one testable defect, time or cost boundary, baseline commit and expected check. Use one coordinated writer for an overlapping file. Exercise: define a narrow repair to an inaccessible label without changing lesson meaning, authority or user progress.',
    'ਉਮੀਦਵਾਰ ਬ੍ਰਾਂਚ ਬਦਲਣ ਤੋਂ ਪਹਿਲਾਂ ਮਨਜ਼ੂਰ ਫਾਈਲਾਂ, ਇੱਕ ਜਾਂਚਯੋਗ ਨੁਕਸ, ਸਮੇਂ ਜਾਂ ਖਰਚ ਦੀ ਹੱਦ, ਮੂਲ ਕਮਿਟ ਅਤੇ ਜਾਂਚ ਲਿਖੋ. ਇੱਕੋ ਫਾਈਲ ਲਈ ਇਕਸਾਰ ਜ਼ਿੰਮੇਵਾਰ ਲੇਖਕ ਰੱਖੋ. ਅਭਿਆਸ: ਪਾਠ ਦਾ ਅਰਥ, ਸਰੋਤ ਜਾਂ ਤਰੱਕੀ ਬਦਲੇ ਬਿਨਾਂ ਨਾ ਪਹੁੰਚਣ ਵਾਲਾ ਲੇਬਲ ਠੀਕ ਕਰਨ ਦੀ ਸੀਮਾ ਲਿਖੋ.'],
  ['Regression and audit trail (X39.03–04)', 'ਦੁਬਾਰਾ ਜਾਂਚ ਅਤੇ ਆਡਿਟ ਰਿਕਾਰਡ',
    'First reproduce the defect in a synthetic fixture, then implement the smallest necessary change. Run the regression and retain actual output plus the diff. If tooling is unavailable, report not run instead of substituting an old successful log. Preserve the last known good state and note every unresolved dependency.',
    'ਪਹਿਲਾਂ ਕਾਲਪਨਿਕ ਜਾਂਚ ਰਿਕਾਰਡ ਨਾਲ ਨੁਕਸ ਦੁਹਰਾਓ, ਫਿਰ ਘੱਟੋ-ਘੱਟ ਲੋੜੀਂਦੀ ਸੋਧ ਕਰੋ. ਦੁਬਾਰਾ ਜਾਂਚ ਦਾ ਅਸਲ ਨਤੀਜਾ ਅਤੇ ਫ਼ਰਕ ਰੱਖੋ. ਸਾਧਨ ਨਾ ਮਿਲਣ ਤੇ ਜਾਂਚ ਨਹੀਂ ਚੱਲੀ ਲਿਖੋ, ਪੁਰਾਣਾ ਸਫ਼ਲ ਲਾਗ ਨਾ ਲਗਾਓ. ਆਖ਼ਰੀ ਜਾਣੀ ਠੀਕ ਹਾਲਤ ਅਤੇ ਹਰ ਅਣਸੁਲਝੀ ਨਿਰਭਰਤਾ ਦਰਜ ਕਰੋ.'],
  ['Stop conditions (X39.05–06)', 'ਰੁਕਣ ਦੀਆਂ ਸ਼ਰਤਾਂ',
    'An automation run must stop when authority, credentials or budget are missing, or when repeated failure would exceed the agreed scope. Staging permission does not mean production permission. Do not bypass the boundary by escalating a role, exposing a key or weakening checks.',
    'ਮਨਜ਼ੂਰੀ, ਗੁਪਤ ਪਛਾਣ ਜਾਂ ਬਜਟ ਨਾ ਹੋਵੇ ਜਾਂ ਵਾਰ-ਵਾਰ ਅਸਫ਼ਲਤਾ ਮੰਨੀ ਹੱਦ ਪਾਰ ਕਰੇ ਤਾਂ ਆਟੋਮੈਟਿਕ ਕੰਮ ਰੋਕੋ. ਸਟੇਜਿੰਗ ਦੀ ਇਜਾਜ਼ਤ ਅਸਲ ਸੇਵਾ ਦੀ ਇਜਾਜ਼ਤ ਨਹੀਂ. ਭੂਮਿਕਾ ਵਧਾ ਕੇ, ਕੁੰਜੀ ਦਿਖਾ ਕੇ ਜਾਂ ਜਾਂਚ ਕਮਜ਼ੋਰ ਕਰਕੇ ਹੱਦ ਨਾ ਲੰਘੋ.'],
  ['Correction scenario', 'ਸੋਧ ਦੀ ਸਥਿਤੀ',
    'Two fictional jobs attempt the same lesson correction, and one fails its test. Correct action: retain both proposals as separate review artifacts, prevent conflicting writes, compare the source and verified tests, and seek owner approval of one exact revision. Do not mark an untested version approved or silently overwrite the earlier content.',
    'ਦੋ ਕਾਲਪਨਿਕ ਕੰਮ ਇੱਕੋ ਪਾਠ ਸੋਧਣ ਲੱਗਦੇ ਹਨ ਅਤੇ ਇੱਕ ਦੀ ਜਾਂਚ ਫੇਲ੍ਹ. ਸਹੀ ਕਦਮ: ਦੋਵੇਂ ਸੁਝਾਅ ਵੱਖ ਸਮੀਖਿਆ ਰਿਕਾਰਡ ਵਜੋਂ ਬਚਾਓ, ਟਕਰਾਉਂਦੀਆਂ ਲਿਖਤਾਂ ਰੋਕੋ, ਸਰੋਤ ਅਤੇ ਜਾਂਚ ਮਿਲਾਓ ਅਤੇ ਇੱਕ ਸਹੀ ਸੰਸਕਰਣ ਲਈ ਮਾਲਕ ਦੀ ਮਨਜ਼ੂਰੀ ਲਵੋ. ਅਣਜਾਂਚੇ ਸੰਸਕਰਣ ਨੂੰ ਮਨਜ਼ੂਰ ਨਾ ਲਿਖੋ ਜਾਂ ਪੁਰਾਣਾ ਪਾਠ ਚੁੱਪਚਾਪ ਨਾ ਮਿਟਾਓ.'],
], 'operational', 'OPS');

export const OPS40_STUDY_PHASE = makeIndependentStudyPhase(40, 'Operational study: handover, launch decision and continuing responsibility', 'ਸੰਚਾਲਨ ਅਧਿਐਨ: ਹੋਰਾਂ ਨੂੰ ਕੰਮ ਸੌਂਪਣਾ, ਲਾਂਚ ਫ਼ੈਸਲਾ ਅਤੇ ਲਗਾਤਾਰ ਜ਼ਿੰਮੇਵਾਰੀ', [LESSONS.appeal], [
  ['Handover inventory (X40.01–02)', 'ਹਵਾਲਗੀ ਦੀ ਸੂਚੀ',
    'Create a release-candidate inventory: exact code and revision, environment configuration requirements without secrets, feature gates, content review status, test records, owner roles and recovery documentation. For each phase list evidence or explicit blockers. A source ZIP is not an authenticated environment restore.',
    'ਰਿਲੀਜ਼ ਉਮੀਦਵਾਰ ਦੀ ਸੂਚੀ ਬਣਾਓ: ਸਹੀ ਕੋਡ ਅਤੇ ਸੰਸਕਰਣ, ਗੁਪਤ ਕੁੰਜੀਆਂ ਤੋਂ ਬਿਨਾਂ ਸੈਟਿੰਗਾਂ ਦੀਆਂ ਲੋੜਾਂ, ਫੀਚਰ ਰੋਕਾਂ, ਪਾਠ ਸਮੀਖਿਆ, ਜਾਂਚ ਰਿਕਾਰਡ, ਮਾਲਕ ਦੀਆਂ ਭੂਮਿਕਾਵਾਂ ਅਤੇ ਬਹਾਲੀ ਦਸਤਾਵੇਜ਼. ਹਰ ਫੇਜ਼ ਦਾ ਸਬੂਤ ਜਾਂ ਰੁਕਾਵਟ ਲਿਖੋ. ਕੋਡ ਦੀ ਜ਼ਿਪ ਅਸਲ ਵਾਤਾਵਰਨ ਦੀ ਪੁਸ਼ਟੀਸ਼ੁਦਾ ਬਹਾਲੀ ਨਹੀਂ.'],
  ['Risk and maintenance calendar (X40.03–04)', 'ਜੋਖਮ ਅਤੇ ਰੱਖ-ਰਖਾਅ ਕੈਲੰਡਰ',
    'For each open issue record impact, responsible person, evidence needed before closure and escalation. Schedule checks for source staleness, dependency updates, backups and accessibility feedback, with a trigger to review known vulnerable content. Do not invent a completed check or promise a recovery time that has never been rehearsed.',
    'ਹਰ ਖੁੱਲ੍ਹੀ ਸਮੱਸਿਆ ਦਾ ਪ੍ਰਭਾਵ, ਜ਼ਿੰਮੇਵਾਰ, ਬੰਦ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਲੋੜੀਂਦਾ ਸਬੂਤ ਅਤੇ ਉੱਚ ਪੱਧਰ ਤੇ ਭੇਜਣ ਦਾ ਰਾਹ ਲਿਖੋ. ਪੁਰਾਣੇ ਸਰੋਤ, ਨਿਰਭਰਤਾ ਅਪਡੇਟ, ਬੈਕਅਪ ਅਤੇ ਪਹੁੰਚ ਟਿੱਪਣੀ ਦੀ ਜਾਂਚ ਸਮਾਂ-ਸੂਚੀ ਬਣਾਓ. ਹੋਈ ਨਾ ਹੋਈ ਜਾਂਚ ਜਾਂ ਕਦੇ ਅਭਿਆਸ ਨਾ ਕੀਤਾ ਬਹਾਲੀ ਸਮਾਂ ਨਾ ਮੰਨੋ.', ['contingency']],
  ['Pilot, staging and production (X40.05–06)', 'ਪਾਇਲਟ, ਸਟੇਜਿੰਗ ਅਤੇ ਅਸਲ ਸੇਵਾ',
    'A pilot teaches or tests with approved boundaries; staging rehearses an operational environment; production serves real users. Each has different authorization and evidence needs. Separate the owner decisions for publication of a particular legal draft, live payment activation and deployment. Never infer all three from permission to share a private demonstration.',
    'ਪਾਇਲਟ ਮਨਜ਼ੂਰ ਹੱਦਾਂ ਵਿੱਚ ਸਿੱਖਣ ਦੀ ਜਾਂਚ ਕਰਦਾ ਹੈ; ਸਟੇਜਿੰਗ ਸੰਚਾਲਨ ਦਾ ਅਭਿਆਸ ਹੈ; ਅਸਲ ਸੇਵਾ ਅਸਲ ਵਰਤੋਂਕਾਰਾਂ ਲਈ ਹੈ. ਹਰ ਇੱਕ ਦੀ ਮਨਜ਼ੂਰੀ ਤੇ ਸਬੂਤ ਵੱਖ ਹਨ. ਖ਼ਾਸ ਕਾਨੂੰਨੀ ਖਰੜਾ ਪ੍ਰਕਾਸ਼ਿਤ ਕਰਨ, ਅਸਲ ਭੁਗਤਾਨ ਅਤੇ ਤੈਨਾਤੀ ਲਈ ਮਾਲਕ ਦੇ ਵੱਖ ਫ਼ੈਸਲੇ ਲਵੋ. ਨਿੱਜੀ ਪ੍ਰਦਰਸ਼ਨ ਦੀ ਇਜਾਜ਼ਤ ਤੋਂ ਤਿੰਨੇ ਨਾ ਮੰਨੋ.'],
  ['Final fictional release exercise', 'ਅੰਤਿਮ ਕਾਲਪਨਿਕ ਰਿਲੀਜ਼ ਅਭਿਆਸ',
    'A private candidate has tests passing for its mock payment functions, but qualified legal sign-off and real-device tests are missing. Model decision: maintain NO-GO for production, preserve the exact audit package, obtain the missing checks and seek an explicit owner decision against the exact candidate. Phase 40 is a handover boundary, not automatic authority to progress.',
    'ਨਿੱਜੀ ਬਿਲਡ ਵਿੱਚ ਨਕਲੀ ਭੁਗਤਾਨ ਜਾਂਚ ਪਾਸ ਹੈ ਪਰ ਯੋਗ ਕਾਨੂੰਨੀ ਮਨਜ਼ੂਰੀ ਅਤੇ ਅਸਲ ਯੰਤਰ ਜਾਂਚ ਨਹੀਂ. ਨਮੂਨਾ ਫ਼ੈਸਲਾ: ਅਸਲ ਸੇਵਾ ਰੋਕੋ, ਸਹੀ ਜਾਂਚ ਪੈਕੇਜ ਬਚਾਓ, ਗੁੰਮ ਜਾਂਚਾਂ ਲਵੋ ਅਤੇ ਉਸੇ ਉਮੀਦਵਾਰ ਲਈ ਮਾਲਕ ਦਾ ਸਪਸ਼ਟ ਫ਼ੈਸਲਾ ਲਵੋ. ਫੇਜ਼ 40 ਹਵਾਲਗੀ ਦੀ ਹੱਦ ਹੈ, ਆਪਣੇ ਆਪ ਅੱਗੇ ਵਧਣ ਦਾ ਹੱਕ ਨਹੀਂ.'],
], 'operational', 'OPS');

export const OPERATIONAL_STUDY_PHASES = Object.freeze([OPS34_STUDY_PHASE, OPS35_STUDY_PHASE, OPS36_STUDY_PHASE, OPS37_STUDY_PHASE, OPS38_STUDY_PHASE, OPS39_STUDY_PHASE, OPS40_STUDY_PHASE]);
