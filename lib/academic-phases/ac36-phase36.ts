import { buildAiDraftPhase } from './ai-draft';

export const AC36_STUDY_PHASE = buildAiDraftPhase({
  clpavPhase: 36,
  slug: 'SUMMONS-CASES-SUMMARY-TRIALS-PLEA-BARGAINING-COMPOUNDING',
  titleEn: 'Summons Cases, Summary Trials, Plea Bargaining and Compounding',
  titlePa: 'ਸੰਮਨ ਕੇਸ, ਸੰਖੇਪ ਸੁਣਵਾਈ, ਪਲੀ ਬਾਰਗੇਨਿੰਗ ਅਤੇ ਰਾਜ਼ੀਨਾਮਾ',
  lessonLinks: [
    {
      courseSlug: 'module-10-private-complaints-ni-act-po-remedies',
      lessonSlug: 'private-complaints-223-bnss-ni-act-and-po-quashing',
    },
  ],
  sourceGaps: [
    'Case law not yet researched',
    'Old CrPC numbers not checked against the repealed Act',
    'Compounding table and notified socio-economic offences to be read from the official text',
    'Full Punjabi edition not written',
  ],
  sections: [
    [
      'How to use this companion',
      `Many Magistrate court files can be finished without a full warrant trial. This companion covers the routes: the summons-case procedure, summary trial, plea of guilt, plea bargaining and compounding.

After studying it you should be able to (1) classify the case, (2) name the available exits, (3) explain the consequence of each to a client, and (4) draft the application.

The guiding rule for counsel: the client decides, after understanding the result. Never let speed replace informed choice.

This is an unreviewed draft and cites no case law.`,
    ],
    [
      'Choosing the route: a first-day checklist',
      `Write down: the sections charged; the maximum and any minimum punishment; whether the case began on a police report or a complaint; whether the offence is compoundable and by whom; the client's age and earlier convictions; whether the victim is a woman or child; and the date the charge was framed, if any.

These facts decide the options. Plea bargaining depends on the punishment band and exclusions and has a time limit. Compounding depends on the table in section 359 of the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS). Summary trial depends on the offence list and the Magistrate's powers.

Also check collateral effects such as employment, licences, passport and service rules.`,
    ],
    [
      'Summons-case: stating the accusation, section 274',
      `Section 2 of the BNSS defines a warrant-case as one relating to an offence punishable with death, life imprisonment or imprisonment exceeding two years; any other case is a summons-case.

Section 274: when the accused appears in a summons-case, the particulars of the offence are stated to him and he is asked whether he pleads guilty or has a defence to make. A formal charge need not be framed.

The proviso concerns a groundless accusation: after recording reasons, the Magistrate may release the accused. Read its full text for the effect of such release.

Defence check: were the particulars clear enough to show what act, when, where and against whom? If the accusation discloses no offence even on its face, raise it at this stage.`,
    ],
    [
      'Plea of guilty: sections 275 and 276',
      `Section 275: if the accused pleads guilty, the Magistrate records the plea as nearly as possible in the words used and may, in discretion, convict.

Section 276: where a summons under section 229 has been issued and the accused wishes to plead guilty without appearing, he may send a letter with the plea and the fine specified in the summons; the Magistrate may convict in absence and sentence him to that fine.

Before advising a plea: read the police report; explain that a plea can produce a conviction; discuss appeal limits, probation and admonition; confirm the client's own decision; record your advice in writing.

A plea is not the same as compounding, which has the effect of acquittal.`,
    ],
    [
      'Hearing and judgment: sections 277 and 278',
      `Section 277: if the accused is not convicted on a plea, the Magistrate hears the prosecution and takes its evidence, then hears the accused and takes the defence evidence. On application, witnesses may be summoned; the Magistrate may require their expenses to be deposited first.

Section 278: the Magistrate records acquittal or passes sentence according to the finding. Read the section for the Magistrate's power concerning a different offence proved by the facts.

Plan cross-examination as carefully as in a warrant case. The procedure is shorter, but the burden of proof on the prosecution is unchanged.

File a witness list early and state why each witness is needed.`,
    ],
    [
      'Complainant absent or withdrawing: sections 279 and 280',
      `Section 279: in a summons-case on complaint, if the complainant does not appear on the appointed or adjourned date, the Magistrate, after giving thirty days' time to the complainant to be present, shall acquit unless there is reason to adjourn. Read the provisos for representation and death of the complainant.

Section 280: before a final order, a complainant who satisfies the Magistrate that there are sufficient grounds may be permitted to withdraw the complaint against all or any accused, who are then acquitted.

Defence: note every absence in the order sheet and ask for the statutory step. Complainant: seek exemption in advance with proof.

In cheque cases, also check the special statute's own provisions.`,
    ],
    [
      'Stopping or converting the case: sections 281 and 282',
      `Section 281: in a summons-case not instituted on complaint, a first class Magistrate, or another Judicial Magistrate with the Chief Judicial Magistrate's previous sanction, may for recorded reasons stop proceedings at any stage. If stopped after the principal witnesses' evidence is recorded, judgment of acquittal follows; otherwise the accused is released.

Section 282: for an offence punishable with more than six months, if it appears in the interests of justice that it should be tried as a warrant-case, the Magistrate may re-hear it under that procedure and recall witnesses.

Consider conversion where facts are complex or documents numerous. Consider seeking stoppage where the case cannot progress, giving concrete reasons.`,
    ],
    [
      'Discharge in complaint cases: section 272',
      `Section 272 applies where proceedings were instituted on complaint, the complainant is absent on a hearing date, and the offence may lawfully be compounded or is not cognizable. After giving thirty days' time to the complainant to be present, the Magistrate may, in discretion, discharge the accused at any time before the charge is framed.

Note the differences from section 279: section 272 concerns discharge before charge, while section 279 concerns acquittal in a summons-case.

Discharge is not an acquittal. Advise the client that the consequences for any fresh proceeding differ, and research them before assuming the matter is closed.`,
    ],
    [
      'Compensation for groundless accusation: section 273',
      `Section 273: where an accused is discharged or acquitted by a Magistrate in a case instituted on complaint or on information to police or a Magistrate, and the Magistrate is of opinion that there was no reasonable ground for the accusation, the Magistrate may call upon the complainant or informant to show cause why compensation should not be paid.

The person must be heard, and reasons must be recorded. Read the remaining sub-sections for the amount, default consequences and appeal.

When acting for an acquitted accused, identify the material showing absence of reasonable ground; failure of proof alone is a weaker basis. When acting for the informant, show what he knew and why he acted.`,
    ],
    [
      'Summary trial: who and which offences, section 283',
      `Section 283(1) requires a Chief Judicial Magistrate or first class Magistrate to try the listed offences summarily. The list includes theft under sections 303(2), 305 or 306 of the Bharatiya Nyaya Sanhita, 2023 (BNS) and related stolen-property offences where the value does not exceed twenty thousand rupees; offences under section 331(2) and (3); section 352; section 351(2) and (3); and related abetment and attempt.

Section 283(2) lets the Magistrate, after hearing the accused and recording reasons, try summarily offences not punishable with death, life or more than three years. No appeal lies against that decision.

Section 283(3): if the case proves unsuitable, witnesses are recalled and it is re-heard in the ordinary way.

Section 284 deals with second class Magistrates empowered by the High Court.`,
    ],
    [
      'Summary procedure and record: sections 285 to 288',
      `Section 285: the summons-case procedure is followed with the stated exceptions, and no sentence of imprisonment exceeding three months may be passed on conviction under the Chapter.

Section 286 lists the particulars to be entered in the record, including dates, names, the offence, the value of property in relevant cases, the plea and examination, the finding and the sentence.

Section 287: where the accused does not plead guilty, the substance of the evidence and a judgment with brief reasons must be recorded.

Section 288: record and judgment are in the language of the Court.

On appeal or revision, test the record: is the substance of each witness there, and are reasons given?`,
    ],
    [
      'Plea bargaining: who may use it, section 289',
      `The chapter applies where a police report alleges, or a Magistrate has taken cognizance on complaint of, an offence other than one punishable with death, life imprisonment or imprisonment exceeding seven years.

It does not apply where the offence affects the socio-economic condition of the country or has been committed against a woman or a child. The Central Government determines the socio-economic offences by notification; obtain the current notification.

Section 300 also excludes a juvenile or child as defined in the Juvenile Justice Act, 2015.

Check all exclusions before raising the option with the client or the victim.`,
    ],
    [
      'Plea bargaining: the application, section 290',
      `The accused may apply within thirty days from the date of framing of charge, in the court where the case is pending. The application briefly describes the case and offence and is supported by the accused's affidavit that he applies voluntarily after understanding the punishment, and that he has not previously been convicted on a charge of the same offence.

The Court gives notice and examines the accused in camera, without the other party, to confirm voluntariness. If satisfied, it gives up to sixty days to work out a mutually satisfactory disposition, which may include compensation and expenses to the victim. If not voluntary, or if there is a disqualifying earlier conviction, the case proceeds.

Diary the thirty days on the day the charge is framed.`,
    ],
    [
      'Working out the disposition: sections 291 and 292',
      `Section 291: in a police case the Court gives notice to the Public Prosecutor, investigating officer, accused and victim; in a complaint case, to the accused and victim. The Court must ensure the process is voluntary. The accused may take part with an advocate, and so may the victim.

Section 292: a satisfactory disposition is reported and signed by the presiding officer and all who participated. If none is reached, the Court records that and continues from the earlier stage.

Preparation: decide the compensation figure and payment method beforehand, confirm the client can pay, and write down what is agreed in exact terms.`,
    ],
    [
      'Outcome, finality and protection: sections 293 to 299',
      `Section 293: compensation is awarded as agreed and the parties are heard on punishment, probation or admonition. Where a minimum sentence exists, the accused may be sentenced to half of it, and a first-time offender to one-fourth. In other covered cases the reference is one-fourth of the punishment provided or extendable, and for a first-time offender one-sixth.

Sections 294 and 295: judgment is delivered in open court and is final; no appeal lies, except special leave under Article 136 and writs under Articles 226 and 227.

Section 297 applies set-off of detention. Section 299: statements or facts stated in the application may not be used for any other purpose.

Explain finality to the client in plain words before he signs.`,
    ],
    [
      'Compounding: the basic scheme, section 359',
      `Section 359(1) sets out BNS offences in a table that the named person may compound without the Court's permission. Examples include voluntarily causing hurt under section 115(2), by the person hurt; wrongful restraint or confinement, by the person restrained or confined; and criminal intimidation, by the person intimidated.

Section 359(2) lists further offences that may be compounded with the permission of the Court before which the prosecution is pending, such as certain offences of hurt by rash or negligent act, by the person hurt.

Always read the table row for the exact sub-section. An offence not in the table cannot be compounded under this section.`,
    ],
    [
      'Compounding: who, when and effect',
      `Section 359(3): where an offence is compoundable, its abetment or attempt, or joint liability under section 3(5) or 190 BNS, may be compounded in like manner.

Section 359(4) deals with persons who are children, of unsound mind or deceased; read it for who may act and when leave is needed.

Section 359(5): after committal or conviction with appeal pending, leave of the relevant Court is required. Section 359(6) concerns revisional courts. Section 359(7) bars composition where an earlier conviction exposes the accused to enhanced or different punishment. Section 359(8): composition has the effect of acquittal of the accused with whom the offence is compounded.

State clearly which accused is covered.`,
    ],
    [
      'Lok Adalat and settlements outside the table',
      `A settlement between parties does not by itself end a criminal case. It must pass through a lawful route: compounding under section 359, permitted withdrawal, plea bargaining, the special statute's own provision, or the High Court's inherent power under section 528 BNSS.

Compoundable matters may be referred to Lok Adalat. Check the Legal Services Authorities Act, 1987 and current District Legal Services Authority practice before relying on a referral.

Record the terms, the payment proof and each party's free consent. Never draft terms requiring a witness to give false evidence or to stay away from court; that may itself be an offence.

See the AC31 companion on chamber practice and legal services.`,
    ],
    [
      'Probation and admonition: section 401',
      `Section 401 BNSS allows the Court, on conviction of a person aged twenty-one or more of an offence punishable with fine only or imprisonment of seven years or less, or of a person under twenty-one or any woman of an offence not punishable with death or life, where no previous conviction is proved, to release on probation of good conduct, having regard to age, character, antecedents and circumstances. Read the section for admonition and conditions.

The Probation of Offenders Act, 1958 may also apply; check which provision governs in Punjab.

Prepare a mitigation note: age, work, dependants, first offence, restitution and conduct during trial.`,
    ],
    [
      'Drafting checklist',
      `Plea bargaining application: court and case number; offence and punishment; stage and date of charge; affirmation of voluntary choice after understanding; no earlier conviction for the same offence; affidavit; prayer.

Compounding application: offence and table row; identity and competence of the person compounding; accused covered; stage of case; leave if required; signatures and identification; statement of free consent; prayer for acquittal under section 359(8).

Exemption or adjournment: exact reason, proof, and the next date proposed.

Attach nothing you have not read. Specimens prepared from this list are not filing-ready until checked against current High Court rules and local practice.`,
    ],
    [
      'Two fictional practice files',
      `All names and facts are invented.

File A. Ravi, 24, is charged with simple hurt under section 115(2) after a quarrel with neighbour Sunil. They want to settle. Work through: who can compound; whether leave is needed at this stage; effect under section 359(8); wording of the application; what to do if Sunil later withdraws consent before the order.

File B. Kiran is charged with theft of goods worth twelve thousand rupees under section 303(2). Work through: whether section 283 requires summary trial; the maximum sentence under section 285; whether plea bargaining is open and within what time; and the advice if she has an earlier conviction.

For each, write three sentences of client advice in simple language.`,
    ],
    [
      'Arguments for both sides',
      `On applying summary procedure: for, the matter is short, documentary and within limits; against, there are many witnesses, technical evidence or serious consequences.

On stoppage under section 281: for, long delay with no realistic prospect of evidence; against, the delay is explained and witnesses are available.

On compensation under section 273: for, the accusation had no reasonable ground; against, the informant acted on reasonable belief and the failure was one of proof.

On probation: for, age, first offence, restitution and family circumstances; against, gravity, planning, harm to a vulnerable person and earlier conduct.

End each argument with the precise order requested.`,
    ],
    [
      'ਪੰਜਾਬੀ ਸਾਰ (Punjabi summary)',
      `ਇਹ ਸਾਰ ਸਿੱਖਣ ਲਈ ਖਰੜਾ ਹੈ ਅਤੇ ਕਾਨੂੰਨੀ ਜਾਂਚ ਅਜੇ ਬਾਕੀ ਹੈ.

ਸੰਮਨ ਕੇਸ: ਮੁਲਜ਼ਮ ਨੂੰ ਦੋਸ਼ ਦੱਸਿਆ ਜਾਂਦਾ ਹੈ; ਰਸਮੀ ਦੋਸ਼-ਪੱਤਰ ਜ਼ਰੂਰੀ ਨਹੀਂ (BNSS ਧਾਰਾ 274).

ਸੰਖੇਪ ਸੁਣਵਾਈ: ਕੁਝ ਛੋਟੇ ਜੁਰਮਾਂ ਵਿੱਚ; ਕੈਦ ਤਿੰਨ ਮਹੀਨੇ ਤੋਂ ਵੱਧ ਨਹੀਂ (ਧਾਰਾ 285).

ਪਲੀ ਬਾਰਗੇਨਿੰਗ: ਦੋਸ਼ ਤੈਅ ਹੋਣ ਤੋਂ 30 ਦਿਨਾਂ ਅੰਦਰ ਅਰਜ਼ੀ. ਔਰਤ ਜਾਂ ਬੱਚੇ ਵਿਰੁੱਧ ਜੁਰਮ ਵਿੱਚ ਇਹ ਰਾਹ ਨਹੀਂ.

ਰਾਜ਼ੀਨਾਮਾ (ਧਾਰਾ 359): ਸਿਰਫ਼ ਸੂਚੀ ਵਾਲੇ ਜੁਰਮਾਂ ਵਿੱਚ; ਇਸ ਦਾ ਅਸਰ ਬਰੀ ਹੋਣ ਵਾਂਗ ਹੈ.

ਫ਼ੈਸਲਾ ਮੁਵੱਕਿਲ ਸਭ ਨਤੀਜੇ ਸਮਝ ਕੇ ਖ਼ੁਦ ਕਰੇ.`,
    ],
    [
      'Self-test with answers',
      `1. Is a formal charge required in a summons-case? Answer: no, but particulars must be stated (section 274).

2. Maximum imprisonment on conviction in a summary trial? Answer: three months (section 285).

3. Charge framed on 1 March; plea bargaining application filed on 15 April. Answer: beyond thirty days; out of time under section 290(1).

4. Offence punishable with up to five years, committed against a child. Plea bargaining? Answer: no; section 289 excludes it.

5. Effect of valid composition? Answer: acquittal of the accused concerned (section 359(8)).

6. Can a plea bargaining judgment be appealed in the ordinary way? Answer: no (section 295), subject to the constitutional remedies named.`,
    ],
    [
      'Verification checklist and research still needed',
      `Checked against the official Gazette text: BNSS sections 272 to 301 as used here, 359 and 401; BNS sections 303, 331, 351 and 352 as listed in section 283.

To be read in full before use: the whole compounding table and sub-sections 359(4) and (6); the provisos to sections 274 and 279; sections 273, 278 and 284.

Also required: the notification of socio-economic offences; Lok Adalat practice; old CrPC numbers; case law; amendments after the Gazette text; legal and native-language review.`,
    ],
  ],
});
