# Repo3 tests preserved, not run

These two repo3 repair tests target repo3's learner-progress/progress-sync
APIs (mergeLessonAssessmentAttempt, normalizeLessonProgressRecord,
persistGuestProgressMap, etc.). Monkey canonical rewrote those modules with
different exports/semantics, so the tests cannot run against Monkey code
without re-porting repo3 progress semantics. Preserved verbatim from
repo3/main 95a967d during the 2026-12-27 merge; re-port only with a
deliberate progress-semantics review.

Also preserved-only: repo3 LessonDetailClient MCQ wiring assertions
(prepareMcqAttempt, Retake Assessment, Assessment/Practice modes) from
repair-phase05-mcq-engine.test.ts — lib/mcq-engine.ts is merged and its
engine tests run, but Monkey's LessonDetailClient does not use it yet.
