import { buildAiDraftPhase } from './ai-draft';

export const AC38_STUDY_PHASE = buildAiDraftPhase({
  clpavPhase: 38,
  slug: 'PUNISHMENTS-SENTENCE-EXECUTION-VICTIM-RELIEF',
  titleEn: 'Punishments, Sentence Calculation, Execution and Victim Relief',
  titlePa: 'ਸਜ਼ਾਵਾਂ, ਸਜ਼ਾ ਦੀ ਗਿਣਤੀ, ਅਮਲ ਅਤੇ ਪੀੜਤ ਨੂੰ ਰਾਹਤ',
  lessonLinks: [
    {
      courseSlug: 'module-9-criminal-appeals-revisions-hc-quashing',
      lessonSlug: 'appeals-suspension-of-sentence-and-528-bnss-quashing',
    },
  ],
  sourceGaps: [
    'Case law not yet researched',
    'Old IPC and CrPC numbers not checked against the repealed Acts',
    'Punjab prison, remission and victim compensation rules not covered',
    'Full Punjabi edition not written',
  ],
  sections: [
    [
      'How to use this companion',
      `The case does not end at the finding of guilt. The order on punishment, its calculation, its execution and relief to the victim decide what actually happens to people.

After studying this companion you should be able to (1) read a sentence order correctly, (2) calculate what remains, (3) check default sentences and set-off, (4) seek compensation for a victim, and (5) identify the remission or commutation route.

This companion complements AC20 on sentencing hearings and probation. Read the two together.

Always work from a certified copy of the judgment and warrant. It is an unreviewed draft and cites no case law.`,
    ],
    [
      'Kinds of punishment: section 4 BNS',
      `Section 4 of the Bharatiya Nyaya Sanhita, 2023 (BNS) lists: death; imprisonment for life; imprisonment, either rigorous (with hard labour) or simple; forfeiture of property; fine; and community service.

Read the offence section to see which of these are available, whether they are alternative or cumulative, and whether a minimum applies.

The word "or" gives a choice; "and shall also be liable to fine" adds a fine. A minimum term limits discretion.

Community service is available only where the offence section or other law provides it. Defamation under section 356(2) is one example.

For special Acts, read that Act's own punishment clause.`,
    ],
    [
      'Life terms and fractions: sections 5 and 6',
      `Section 6: in calculating fractions of terms of punishment, imprisonment for life is reckoned as twenty years unless otherwise provided.

This matters for provisions that use fractions, such as attempt under section 62 and abetment provisions.

The rule is for calculating fractions. Do not tell a client that a life sentence ends after twenty years; release depends on remission or commutation under law.

Section 5 concerns commutation of sentence; read its text together with sections 473 to 477 of the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS).

When calculating, write the statutory maximum, the fraction, and the result on one line so the Court can check it.`,
    ],
    [
      'Fine and default: section 8',
      `Section 8(1): where no sum is expressed, the fine is unlimited but must not be excessive.

Section 8(2): where an offender is sentenced to fine, the Court may direct imprisonment in default of payment. That imprisonment is in addition to any other imprisonment. Section 8(3): where the offence carries imprisonment as well as fine, the default term must not exceed one-fourth of the maximum imprisonment for the offence. Read the remaining sub-sections for other cases and the effect of payment.

Practical steps: ask at sentencing for a fine that reflects means; ask for time or instalments where the law permits; pay and file the receipt promptly; on appeal, deal expressly with stay of fine and default sentence.

Tell the family the exact amount, date and consequence of non-payment.`,
    ],
    [
      'One act, several offences: section 9',
      `Section 9(1): where an offence is made of parts, each of which is itself an offence, the offender is not punished with the punishment of more than one, unless expressly provided.

Section 9(2) covers an act falling under two or more definitions, and acts which combined make a different offence: the punishment cannot be more severe than the Court could award for any one of them.

The statutory illustration: fifty blows with a stick are punished as one beating, not fifty. But a separate intentional blow to a person who intervenes is distinct.

At sentencing, identify overlapping convictions and ask the Court to apply section 9.`,
    ],
    [
      'Doubt between offences: section 10',
      `Section 10: where judgment states that a person is guilty of one of several specified offences but it is doubtful which, he is punished for the offence with the lowest punishment, if the same punishment is not provided for all.

This is narrow. It applies where guilt of one of the specified offences is found but the particular one is doubtful. It does not replace the need for proof beyond reasonable doubt that an offence was committed.

Where the facts fit alternative charges, make a table of each offence, its ingredients and its punishment, and show the Court which findings are secure.

Old number, to be confirmed: section 72 IPC.`,
    ],
    [
      'Solitary confinement: sections 11 and 12',
      `Section 11 permits the Court, where it may sentence to rigorous imprisonment under the Sanhita, to order solitary confinement for part of the term, not exceeding three months in total, on a scale linked to the length of sentence.

Section 12 limits execution: not more than fourteen days at a time, with intervals at least as long; and where the imprisonment exceeds three months, not more than seven days in any one month.

The power is discretionary and serious. On behalf of an accused, oppose it unless specific reasons are shown, and check that any order complies with both sections. Also check constitutional authority on prisoners' rights.`,
    ],
    [
      'Enhanced punishment after earlier conviction: section 13',
      `Section 13: a person convicted by a Court in India of an offence under Chapter X or Chapter XVII of the Sanhita punishable with three years or more, who is guilty of a later offence under either Chapter with like imprisonment, is liable for each subsequent offence to imprisonment for life or up to ten years.

Chapter X concerns coin, currency and stamps; Chapter XVII concerns offences against property. Confirm the chapters in the official text.

Test: is the earlier conviction proved by proper record; does it fall within the Chapters and punishment threshold; is it still standing; was it charged and put to the accused as the procedure requires?

It also affects compounding under section 359(7) BNSS.`,
    ],
    [
      'Reading a sentence order',
      `Make a table for each accused: offence; substantive term; rigorous or simple; fine; default term; concurrent or consecutive; set-off; compensation; property order.

If the order is silent on whether terms run together, do not assume. Check the BNSS provision on sentences for several offences at one trial and on a person already undergoing sentence, and seek a correction or appellate direction in time.

Section 403 BNSS: a Court that has signed its judgment cannot alter or review it except to correct clerical or arithmetical errors, save as otherwise provided by law. So raise mistakes through the right route quickly.`,
    ],
    [
      'Sentence on a person already serving one: sections 466 and 467 BNSS',
      `Section 467(1): when a person already undergoing imprisonment is sentenced on a later conviction, the new term starts when the earlier one expires, unless the Court directs that it run concurrently. Read the proviso concerning security proceedings.

So concurrency is not automatic. Ask for it expressly, giving the earlier case, court, sentence, custody period and why the two should run together. Section 467(2) deals with a person already undergoing life imprisonment; its concurrency rule should be read before advising.

Section 466 covers sentences on an escaped convict: death, life and fine take effect immediately; for a term, the timing depends on whether the new sentence is severer in kind than the one being served at escape.`,
    ],
    [
      'Set-off of detention: section 468 BNSS',
      `Section 468: where an accused is sentenced on conviction to imprisonment for a term, not being imprisonment in default of fine, detention undergone during investigation, inquiry or trial of the same case before conviction is set off; only the remainder is to be undergone. Read the proviso, which concerns section 475 cases.

Prepare a custody chart: date of arrest; police and judicial remand; bail; re-arrest; each release; conviction date. Support each entry with a remand order or jail certificate.

Watch for overlapping custody in two cases, and state clearly which case each period belongs to.

For plea bargaining, section 297 applies the set-off.`,
    ],
    [
      'A worked calculation',
      `Fictional example. Accused Deepa is sentenced to two years rigorous imprisonment and a fine of five thousand rupees, with one month in default. She was in custody from 3 March to 2 June in the same case before conviction.

Step 1: substantive term two years. Step 2: count the earlier custody exactly from the jail certificate, not by estimate. Step 3: deduct it from the substantive term. Step 4: do not deduct it from the default term, because section 468 excludes imprisonment in default of fine. Step 5: add the default month only if the fine remains unpaid.

Then check remission under the applicable rules, and whether appeal with suspension of sentence should be sought.`,
    ],
    [
      'Recovery of fine: sections 461 and 462 BNSS',
      `Section 461(1): where a fine is unpaid, the sentencing Court may issue a warrant for attachment and sale of movable property, or a warrant to the District Collector to realise it as arrears of land revenue from movable or immovable property, or both. Read the proviso for cases where the default imprisonment has already been undergone.

Section 462 allows a warrant for movable property to be executed outside the local jurisdiction when endorsed by the District Magistrate there.

A family member who claims the attached property should object promptly with title documents, under the rules made for such claims.`,
    ],
    [
      'Compensation on sentence: section 395 BNSS',
      `Section 395(1): where a fine is imposed, the Court may apply it to prosecution expenses; compensation for loss or injury recoverable in a civil court; compensation to those entitled under the Fatal Accidents Act, 1855, in death cases; and compensating a bona fide purchaser of property restored in theft and related offences.

Section 395(2): no payment before the appeal period expires or the appeal is decided.

Section 395(3): where fine is not part of the sentence, the Court may order the accused to pay compensation for loss or injury.

Section 395(4) extends the power to appellate and revisional courts; 395(5) requires a later civil court to take it into account.`,
    ],
    [
      'Victim compensation scheme: section 396 BNSS',
      `Section 396 requires State Governments, with the Central Government, to prepare a scheme of funds for victims or dependants who suffered loss or injury and need rehabilitation. The Court may recommend compensation, and the District or State Legal Services Authority decides the amount. A trial Court may also recommend where compensation under section 395 is inadequate or where the case ends in acquittal or discharge and rehabilitation is needed.

Obtain the current Punjab scheme and read eligibility, amounts, interim relief, time limits and documents; this companion does not state them.

Section 397 requires hospitals to give free first aid or treatment to victims of specified sexual and acid offences and to inform the police.`,
    ],
    [
      'Other payments: sections 399 and 400 BNSS',
      `Section 399: where a person causes a police officer to arrest another and the Magistrate hearing the case finds there was no sufficient ground, compensation not exceeding one thousand rupees may be awarded to the person arrested, for each person arrested.

Section 400: on conviction for a non-cognizable offence on complaint to a Court, the Court may order the accused to pay the complainant the costs of prosecution, including process fees, witnesses and advocate's fees it considers reasonable, with simple imprisonment up to thirty days in default.

Keep receipts from the start so that costs can be shown.`,
    ],
    [
      'Suspension and remission: section 473 BNSS',
      `Section 473(1): the appropriate Government may at any time suspend execution of a sentence or remit all or part of the punishment, with or without conditions accepted by the person sentenced.

Section 473(2): on an application, the Government may require the opinion of the presiding Judge of the convicting or confirming Court, with reasons. Read the remaining sub-sections for breach of conditions and the manner of applying.

This is executive power, different from a court's suspension of sentence pending appeal. Check the Punjab remission and premature release policy in force on the relevant date, and the eligibility it sets.`,
    ],
    [
      'Commutation and its limits: sections 474 to 477',
      `Section 474 allows the appropriate Government to commute, without consent: death to life imprisonment; life to a term of not less than seven years; seven years or more to not less than three years; less than seven years to fine; and rigorous to simple imprisonment.

Section 475: where life imprisonment is imposed for an offence for which death is also a punishment, or a death sentence is commuted to life, the person is not released unless at least fourteen years have been served.

Section 476 concerns concurrent powers in death sentence cases, and section 477 restricts the State Government in stated classes of cases, including those investigated by Central agencies, without Central concurrence as the section requires.

Identify the appropriate Government first.`,
    ],
    [
      'Mercy petitions: section 472 BNSS',
      `Section 472 allows a convict under sentence of death, or a legal heir or relative, to file a mercy petition before the President under Article 72 or the Governor under Article 161 within thirty days from the date the Superintendent of the jail communicates the dismissal by the Supreme Court or the confirmation by the High Court and expiry of time for further appeal. Read all sub-sections for joint petitions and the order of consideration.

Counsel handling such a matter needs urgent, specialist attention: obtain every record, note dates of communication in writing, and involve the Legal Services Authority.`,
    ],
    [
      'Prison and custody follow-up',
      `After sentence: confirm the warrant reached the jail and matches the judgment; check the custody certificate; diary appeal limitation; apply for certified copies the same day; consider suspension of sentence; note medical needs and inform the jail in writing; keep family contacts.

For errors: clerical or arithmetical errors may be corrected under section 403; other errors need appeal, revision or another lawful route.

For parole and furlough, apply the current Punjab statute and rules; AC20 and the special statutes material give starting points. Confirm the present text before advising.`,
    ],
    [
      'Sentencing submissions for both sides',
      `Defence: age, health, dependants, work, first offence, minor role, delay, custody already undergone, restitution, conduct during trial, community service or probation where available, and a fine within means.

Prosecution and victim: gravity, planning, vulnerability, injury and its lasting effect, breach of trust, earlier convictions, conduct after the offence, and need for compensation with evidence of loss.

Both: support each factor with a document. Ask for a specific result: term, fine, default, set-off, compensation and payee.

Do not argue facts that the judgment has rejected; if disputed, use the appeal.`,
    ],
    [
      'Fictional practice file',
      `All names and facts are invented.

Gagan is convicted of voluntarily causing grievous hurt and of hurt arising from the same assault at Sunam. The order imposes two terms, does not say whether they run together, fines him twenty thousand rupees and is silent on the injured person Rani.

Work through: section 9 and overlapping punishment; concurrency and the route to raise it; default term; set-off; compensation to Rani under section 395; what the convicted person files under section 415 and for suspension; and, separately, Rani's own remedy as victim under the proviso to section 413 BNSS (appeal against acquittal, conviction for a lesser offence, or inadequate compensation — check the applicable limitation period and forum from the bare Act and current authority, draft pending), which must not be routed through section 415, the convicted person's appeal provision.

Draft the operative order you would ask the appellate court to pass.`,
    ],
    [
      'ਪੰਜਾਬੀ ਸਾਰ (Punjabi summary)',
      `ਇਹ ਸਾਰ ਸਿੱਖਣ ਲਈ ਖਰੜਾ ਹੈ ਅਤੇ ਕਾਨੂੰਨੀ ਜਾਂਚ ਅਜੇ ਬਾਕੀ ਹੈ.

ਸਜ਼ਾਵਾਂ (BNS ਧਾਰਾ 4): ਮੌਤ, ਉਮਰ ਕੈਦ, ਕੈਦ, ਜਾਇਦਾਦ ਜ਼ਬਤੀ, ਜੁਰਮਾਨਾ ਅਤੇ ਸਮਾਜ ਸੇਵਾ.

ਹਿਰਾਸਤ ਦੀ ਕਟੌਤੀ (BNSS ਧਾਰਾ 468): ਫ਼ੈਸਲੇ ਤੋਂ ਪਹਿਲਾਂ ਕੱਟੀ ਹਿਰਾਸਤ ਕੈਦ ਵਿੱਚੋਂ ਘਟਾਈ ਜਾਂਦੀ ਹੈ; ਜੁਰਮਾਨਾ ਨਾ ਭਰਨ ਵਾਲੀ ਕੈਦ ਵਿੱਚੋਂ ਨਹੀਂ.

ਪੀੜਤ ਮੁਆਵਜ਼ਾ (ਧਾਰਾ 395 ਅਤੇ 396).

ਸਜ਼ਾ ਦਾ ਹੁਕਮ ਮਿਲਦਿਆਂ ਹੀ ਅਪੀਲ ਦੀ ਮਿਆਦ ਨੋਟ ਕਰੋ.`,
    ],
    [
      'Self-test with answers',
      `1. For fractions, what is life imprisonment reckoned as? Answer: twenty years (section 6).

2. Can pre-conviction custody be set off against a default term? Answer: no (section 468).

3. A man strikes many blows in one beating. Answer: one punishment for the whole beating (section 9).

4. May a Court order compensation where the sentence has no fine? Answer: yes, section 395(3).

5. Can the trial Court rewrite its signed judgment to reduce the sentence? Answer: no; only clerical or arithmetical correction, save as law otherwise provides (section 403).

6. Maximum total solitary confinement under section 11? Answer: three months, on the statutory scale and subject to section 12.`,
    ],
    [
      'Verification checklist and research still needed',
      `Checked against the official Gazette text: BNS sections 4, 5, 6, 8(1) to (4), 9 to 13 and 356(2); BNSS sections 395 to 397, 399, 400, 403, 461, 462, 466 to 468 and 472 to 477.

To be read in full before use: BNS section 8(5) onwards; BNSS provisions on sentences for several offences at one trial, and section 473(3) onwards.

Also required: the Punjab victim compensation scheme, remission policy, parole and furlough law and prison rules; case law; amendments; legal and native-language review.`,
    ],
  ],
});
