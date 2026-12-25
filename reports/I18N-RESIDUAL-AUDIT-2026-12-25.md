# PA/HI Guest-String Residual Audit — 2026-12-25 (canonical 97d63b0)

Scope: guest home hero/body/cards and pricing. Draft PA/HI localisations
are marked `TODO(Sim review)` in `lib/i18n/ui-strings.ts`; legal body text
remains authoritative English until Sim sign-off. No verified claim.

## Fixed in this slice (branch monkey/infra-i18n-residual)

- Hero eyebrow, title, body paragraph and 4-stat strip were English-only
  (PA/HI showed only a tagline sub-line). Now `homeHero` strings EN/PA/HI;
  bilingual mode keeps English title + Punjabi sub-line. Statutory/court
  anchors (BNS/BNSS/BSA/IPC/CrPC/IEA) retained in every language.
- Home study-pathway cards: titles/body/actions were English with a
  Punjabi-only subtitle (no Hindi). Now `homeCards` EN/PA/HI.
- Figure alt text and caption were English-only. Now localised.
- All 10 collapsible home section titles were English-only. Now localised.
- Parity locked by `tests/unit/infra-i18n-residual.test.ts` (script
  presence, key parity, residual-string absence, Sim-review markers).

## Pricing audit (no code change needed)

- `/pricing` copy is tri-lingual EN · PA · HI throughout, including the
  honesty banner (payments not enabled, unapproved examples only), plan
  names/taglines from `lib/commercial/plans.ts`, seats/AI-credits/features
  and disabled purchase button.
- Residual: page `<title>`/meta description are English-only (server
  metadata, no language context); page shows all three languages rather
  than the selected language. Both need a product decision (selected-
  language pricing was already an open Sim item) — not changed here.

## Remaining residuals (out of this slice)

- Below-fold home sections (directories, judgments, terminology,
  dashboard, statute transition, AI chamber, diagrams, drafting) still
  contain English body copy beyond their now-localised titles.
- Authenticated/admin surfaces, lesson bodies and legal notices body
  remain English-authoritative by design pending review.
- Per-device QA and Sim naturalness sign-off still open; launch gate
  for accessibility/i18n not closed by this slice.
