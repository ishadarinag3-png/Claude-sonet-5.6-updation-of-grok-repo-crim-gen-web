import { buildAiDraftPhase } from './ai-draft';

export const AC34_STUDY_PHASE = buildAiDraftPhase({
  clpavPhase: 34,
  slug: 'ABETMENT-CONSPIRACY-ATTEMPT-JOINT-LIABILITY',
  titleEn: 'Abetment, Criminal Conspiracy, Attempt and Joint Liability',
  titlePa: 'ਉਕਸਾਉਣਾ, ਅਪਰਾਧਿਕ ਸਾਜ਼ਿਸ਼, ਕੋਸ਼ਿਸ਼ ਅਤੇ ਸਾਂਝੀ ਜ਼ਿੰਮੇਵਾਰੀ',
  lessonLinks: [
    {
      courseSlug: 'module-6-criminal-trial-charge-to-arguments',
      lessonSlug: 'discharge-and-framing-of-charge-bnss-trial',
    },
  ],
  sourceGaps: [
    'Case law not yet researched',
    'Old IPC and Evidence Act numbers not checked against the repealed Acts',
    'Full Punjabi edition not written',
  ],
  sections: [
    [
      'How to use this companion',
      `Many charge-sheets name several people for one occurrence. The first question for each name is: by what legal route is this person said to be liable?

After studying this companion you should be able to (1) separate the person who did the act from those linked to it, (2) name the route relied on, (3) list its conditions, (4) match evidence to each accused separately, and (5) attack or support the charge.

Keep a chart with one row per accused: alleged role, section, act attributed, weapon, presence, prior meeting, motive, recovery, and the witness for each entry. Gaps in a row are the heart of the case.

This is an unreviewed draft. It cites no case law. Research current Supreme Court and Punjab and Haryana High Court authority before relying on any point.`,
    ],
    [
      'The routes to liability',
      `The Bharatiya Nyaya Sanhita, 2023 (BNS) offers several routes.

Common intention, section 3(5): a criminal act done by several persons in furtherance of the common intention of all.
Shared knowledge or intention, section 3(6).
Co-operation by one of several acts, section 3(8).
Common object of an unlawful assembly, section 190.
Abetment, sections 45 to 60.
Criminal conspiracy, section 61.
Attempt, section 62, and specific attempt provisions.

These are not interchangeable. Each has its own ingredients and its own proof. A charge that lists several routes without facts for each invites challenge.

Old numbers, to be confirmed against the IPC: sections 34, 107 to 120, 120A, 120B, 149 and 511.`,
    ],
    [
      'Common intention: section 3(5)',
      `Section 3(5) makes each of several persons liable as if he had done the act alone, when the criminal act is done by them in furtherance of the common intention of all.

Break it into parts: (1) a criminal act; (2) done by several persons; (3) a common intention of all; (4) the act done in furtherance of that intention.

It is a rule of joint liability, not a separate offence. The charge should read with the substantive section.

Evidence usually comes from circumstances: arriving together, carrying weapons, words spoken, acting in coordination, leaving together.

Defence questions: Was this accused there? What did he do? What shows that he shared the intention, and did not merely stand by or arrive by chance? Did one person act on a sudden impulse outside any shared plan?`,
    ],
    [
      'Co-operation by separate acts: sections 3(6) to 3(8)',
      `Section 3(6) covers an act that is criminal only because of criminal knowledge or intention, done by several persons: each who joins with that knowledge or intention is liable.

Section 3(7): causing an effect partly by an act and partly by an omission is the same offence. The statutory illustration is death caused partly by withholding food and partly by beating.

Section 3(8): when an offence is committed by several acts, whoever intentionally co-operates by doing any one of them, alone or with another, commits that offence. The illustration is two persons who give small doses of poison at different times under an agreement to kill.

In financial and record offences, map who did which step: who prepared, who signed, who presented, who received. Then ask whether each step was done with knowledge of the whole.`,
    ],
    [
      'Unlawful assembly and common object: sections 189 and 190',
      `Section 189(1): an assembly of five or more persons is unlawful if its common object is one of those listed, namely (a) to overawe government, a legislature or a public servant by criminal force or show of it; (b) to resist execution of law or legal process; (c) to commit mischief, criminal trespass or other offence; (d) by criminal force to take possession of property, deprive a person of a right of way or water or other right, or enforce a right or supposed right; or (e) to compel a person to do or omit something by criminal force.

The Explanation says a lawful assembly may later become unlawful.

Section 190: if an offence is committed by any member in prosecution of the common object, or one the members knew to be likely in prosecution of that object, every person who was a member at that time is guilty of it.

Checklist: five or more; a listed object; membership at the time of the offence; prosecution of the object or knowledge of likelihood.`,
    ],
    [
      'Rioting, armed members and affray',
      `Section 191: when force or violence is used by an unlawful assembly or any member in prosecution of the common object, every member is guilty of rioting. The punishment is up to two years, and up to five years where the person is armed with a deadly weapon or something likely to cause death when used as a weapon.

Section 189 also punishes membership, joining or continuing after a lawful order to disperse, and being armed with a deadly weapon; separate sub-sections reach hiring and harbouring members.

Section 194: an affray is committed when two or more persons, by fighting in a public place, disturb the public peace.

Distinguish them. Rioting needs an unlawful assembly of five or more. Affray needs fighting in a public place that disturbs the peace. Where the number proved falls below five, examine whether others, even if unnamed, are shown to have been present, and whether common intention is the correct route.`,
    ],
    [
      'Common intention compared with common object',
      `Ask these questions side by side.

Number: common intention needs more than one person; an unlawful assembly needs five or more.

Mental link: intention concerns a shared design to do the criminal act; object concerns the listed purpose of the assembly.

Liability: section 3(5) requires the act to be in furtherance of the common intention; section 190 also reaches offences members knew to be likely.

Nature: section 3(5) is a rule of liability; section 190 creates liability arising from membership.

Practice point: in village and land fights, a long list of names often appears. For each, test presence, weapon, specific act and injury matched to the medical report. General phrases such as "all attacked" need to be unpacked witness by witness.`,
    ],
    [
      'Abetment: the three forms, section 45',
      `A person abets the doing of a thing who (a) instigates any person to do it; (b) engages with others in a conspiracy for it, if an act or illegal omission takes place in pursuance of that conspiracy and in order to the doing of it; or (c) intentionally aids it by any act or illegal omission.

Explanation 1: wilful misrepresentation or concealment of a material fact one is bound to disclose can amount to instigation. Explanation 2: doing anything before or at the time of the act to facilitate it is aiding.

For instigation, identify the words or conduct, when they occurred and their link to the act. For aiding, the word "intentionally" matters: supplying something without knowing its intended use is not intentional aid. For conspiracy abetment, an agreement alone is not enough; an act or illegal omission must follow.`,
    ],
    [
      'Who is an abettor: sections 46 to 48',
      `Section 46: a person abets an offence who abets its commission, or an act that would be an offence if done by a person capable of committing it with the same intention or knowledge as the abettor.

Its Explanations state that: abetting an illegal omission may be an offence even if the abettor was not bound to act; the offence abetted need not be committed; the person abetted need not be capable of committing an offence or have any guilty intention; abetting an abetment is also an offence; and in conspiracy the abettor need not arrange the offence with the person who commits it.

Section 47 covers abetment in India of acts outside India. Section 48 covers abetment from outside India of an act in India.

So acquittal of the person who did the act does not automatically settle the abettor's case. Examine why the acquittal happened.`,
    ],
    [
      'Liability of the abettor: sections 49 to 54',
      `Section 49: where the act abetted is committed in consequence and no express provision applies, the abettor gets the punishment provided for the offence.

Section 50: if the person abetted acts with a different intention or knowledge, the abettor is punished according to his own intention or knowledge.

Section 51: if a different act is done, the abettor is liable only if it was a probable consequence and done under the influence of the instigation, aid or conspiracy. Section 52 permits punishment for each distinct offence in such a case.

Section 53: where a different effect results, the abettor is liable for it if he knew the act abetted was likely to cause it.

Section 54: an abettor who is present when the offence is committed is deemed to have committed it.

Defence focus: the limits in sections 51 and 53. What was foreseen, and was the result probable?`,
    ],
    [
      'Abetment when the offence is not committed: sections 55 to 57',
      `Section 55: abetting an offence punishable with death or imprisonment for life, not committed in consequence, carries up to seven years and fine; if hurt results from an act done in consequence, up to fourteen years and fine.

Section 56: abetting an offence punishable with imprisonment, not committed, carries up to one-fourth of the longest term, or the fine, or both. It rises to one-half where the abettor or person abetted is a public servant whose duty was to prevent the offence.

Section 57: abetting an offence by the public generally, or by more than ten persons, carries up to seven years and fine.

These apply where the Sanhita makes no express provision. Always check first whether the offence has its own abetment section, and whether a special Act has its own rule.`,
    ],
    [
      'Concealing a design: sections 58 to 60',
      `Sections 58 and 60 reach a person who, intending to facilitate an offence or knowing it likely, voluntarily conceals the design or knowingly makes a false representation about it. Section 58 deals with offences punishable with death or imprisonment for life, and section 60 with offences punishable with imprisonment. Section 59 deals with a public servant whose duty was to prevent the offence.

Section 58 expressly mentions concealment by encryption or other information-hiding tools, as does section 59.

Silence alone is not the whole test. Look for (1) knowledge of the design, (2) intention to facilitate or knowledge of likely facilitation, (3) a voluntary act or omission of concealment, or a false representation, and for section 59, (4) the official duty to prevent.`,
    ],
    [
      'Criminal conspiracy: section 61(1)',
      `A criminal conspiracy is an agreement of two or more persons, with the common object of doing or causing to be done an illegal act, or a lawful act by illegal means.

Proviso: except for an agreement to commit an offence, the agreement is not a criminal conspiracy unless some further act is done in pursuance of it by a party.

Explanation: it does not matter whether the illegal act is the ultimate object or merely incidental.

The agreement is the core. It is rarely proved directly. Courts are asked to infer it from conduct: meetings, calls, money movement, documents, coordinated action and behaviour afterwards. Acquaintance, kinship or a single phone call are not in themselves an agreement. Require the prosecution to show what was agreed, between whom and when.`,
    ],
    [
      'Punishment and permission for conspiracy',
      `Section 61(2)(a): a party to a conspiracy to commit an offence punishable with death, imprisonment for life or rigorous imprisonment of two years or more is punished as if he had abetted it, where there is no express provision.

Section 61(2)(b): any other criminal conspiracy carries up to six months, or fine, or both.

Section 217(3) of the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS): a Court shall not take cognizance of a conspiracy punishable under section 61(2), other than one to commit an offence in the graver class, unless the State Government or District Magistrate has consented in writing. The proviso removes this need where section 215 applies.

Check at cognizance and charge: which class is alleged, and is the written consent on record where required? Section 217 also has sanction rules for certain other conspiracies.`,
    ],
    [
      'Evidence against conspirators: section 8 BSA',
      `Section 8 of the Bharatiya Sakshya Adhiniyam, 2023 (BSA): where there is reasonable ground to believe that two or more persons have conspired to commit an offence or actionable wrong, anything said, done or written by any one of them in reference to their common intention, after that intention was first entertained, is relevant against each, to prove the conspiracy and a person's part in it.

Test in order: (1) Is there independent reasonable ground to believe in a conspiracy? (2) Was the statement or act in reference to the common intention? (3) Was it after the intention was first entertained?

Object where the material is a later narrative of past events, or where the only proof of conspiracy is the very statement sought to be used. Research the authority on both points.

Old provision, to be confirmed: section 10 of the Evidence Act.`,
    ],
    [
      'Attempt: section 62',
      `Section 62 applies where a person attempts to commit an offence punishable by the Sanhita with imprisonment for life or imprisonment, or to cause it to be committed, and does any act towards its commission, where no express provision exists.

Punishment may extend to one-half of the imprisonment for life, or one-half of the longest term provided, or the fine provided, or both.

The statutory illustrations show that impossibility does not necessarily save the accused: breaking open a box to steal jewels that are not there, and putting a hand into an empty pocket, are both attempts.

Elements: intention to commit the offence, and an act towards its commission. The argument usually turns on whether the conduct was still preparation or had become an act towards commission.`,
    ],
    [
      'Attempt provisions of their own, and preparation',
      `Do not use section 62 where the Sanhita has a specific attempt provision. The common example is attempt to murder under section 109; attempt to commit culpable homicide is in section 110.

For attempt to murder, examine the intention or knowledge required, the weapon, the part of the body targeted, the number of blows, the distance, the medical opinion on the danger of the injury, and what stopped the act.

Preparation is ordinarily arranging the means; attempt is moving to carry the design into effect. Some preparation is itself punishable under particular sections, so search the chapter concerned.

Plot a timeline from idea to interruption and mark the first act that, in your argument, went beyond preparation. Be ready to explain why that act and not an earlier one.`,
    ],
    [
      'Charging several persons together: sections 242 and 246 BNSS',
      `Section 246 BNSS allows persons to be charged and tried together, including those accused of the same offence in the same transaction, a principal and an abettor or attempter, and persons accused of different offences in the same transaction.

Its proviso allows others to be tried together on their written application where the Court is satisfied there is no prejudice and it is expedient.

Section 242 allows up to five offences of the same kind within twelve months to be tried at one trial.

At the charge stage, check that the charge states the route of liability, the common intention, object or agreement alleged, and the act attributed. Ask for a clear charge if an accused cannot tell what case he has to meet. A joint trial does not permit joint proof by mere association.`,
    ],
    [
      'Co-accused material: separate the sources',
      `Keep four things apart for every accused.

1. What witnesses saw him do.
2. What objects, documents or data connect him.
3. What he himself is proved to have said, subject to the BSA rules on confessions, including the bar on proof of confessions to police and in police custody.
4. What a co-accused said.

Section 24 BSA permits the Court to consider a proved confession of one accused, affecting himself and others jointly tried for the same offence, against such others. Treat this as something that needs independent support and research the current authority on its weight.

A disclosure leading to recovery proves what the law allows about the fact discovered; it does not by itself prove an agreement between several people.`,
    ],
    [
      'Running the defence and the prosecution',
      `Defence plan: fix your client's alleged role in one sentence; test presence with records and witnesses; separate motive from agreement; compare the first information report with later statements for added names; match each injury to an assailant; apply for discharge where the material, even if accepted, shows no role. Sessions cases use section 250 BNSS and warrant cases before a Magistrate use section 262 BNSS, each with a sixty-day period.

Prosecution plan: choose the route of liability early; collect call records and electronic material with the certificate the BSA requires; record who did what at the earliest stage; prove the agreement or common object through conduct; do not rely on labels.

Both sides: prepare an accused-wise table of evidence for final arguments.`,
    ],
    [
      'Two fictional practice files',
      `All names and facts are invented.

File A, water turn. Seven members of one family arrive at night where Mohinder is diverting water. Three carry sticks, one a sharp weapon; three stand on the path. Mohinder's arm is fractured and his head cut. Consider sections 189, 190, 191 and, in the alternative, 3(5). Ask: what was the object; who was at the path and why; which injury came from which weapon; were five persons proved?

File B, forged mutation. A clerk, a property dealer and a purchaser are accused of using a forged power of attorney. The dealer arranged the meeting; the purchaser says he paid in good faith. Consider sections 45, 61 and 3(8). Ask: what was agreed and when; what shows the purchaser knew; which calls and payments predate the document; does section 8 BSA apply to anything said later?

For each, draft one proposed charge for one accused and the best objection to it.`,
    ],
    [
      'Cross-examination and arguments',
      `Short questions on role: "You did not mention my client's name to the doctor." "You did not see who struck the first blow." "He had no weapon in his hand." "Your statement recorded that day names only two persons."

Questions on agreement: "You did not hear any conversation between them." "You do not know when they met." "The payment was for an earlier sale."

Prosecution themes: arrival together, prepared weapons, coordinated positions, shared flight, concealment and communication immediately before and after.

Argument order: route of liability and its conditions; evidence on each condition; the individual accused; contrary circumstances; the exact result sought, including any lesser liability such as an individual act without the shared element.`,
    ],
    [
      'ਪੰਜਾਬੀ ਸਾਰ (Punjabi summary)',
      `ਇਹ ਸਾਰ ਸਿੱਖਣ ਲਈ ਖਰੜਾ ਹੈ ਅਤੇ ਕਾਨੂੰਨੀ ਜਾਂਚ ਅਜੇ ਬਾਕੀ ਹੈ.

ਸਾਂਝਾ ਇਰਾਦਾ (BNS ਧਾਰਾ 3(5)): ਜਦੋਂ ਕਈ ਵਿਅਕਤੀ ਸਭ ਦੇ ਸਾਂਝੇ ਇਰਾਦੇ ਨੂੰ ਅੱਗੇ ਵਧਾਉਂਦਿਆਂ ਜੁਰਮ ਕਰਨ, ਤਾਂ ਹਰੇਕ ਜ਼ਿੰਮੇਵਾਰ ਹੁੰਦਾ ਹੈ.

ਗ਼ੈਰ-ਕਾਨੂੰਨੀ ਇਕੱਠ (ਧਾਰਾ 189 ਅਤੇ 190): ਪੰਜ ਜਾਂ ਵੱਧ ਵਿਅਕਤੀ ਅਤੇ ਸਾਂਝਾ ਮਕਸਦ.

ਉਕਸਾਉਣਾ (ਧਾਰਾ 45): ਭੜਕਾਉਣਾ, ਸਾਜ਼ਿਸ਼ ਵਿੱਚ ਸ਼ਾਮਲ ਹੋਣਾ ਜਾਂ ਜਾਣ-ਬੁੱਝ ਕੇ ਮਦਦ ਕਰਨੀ.

ਸਾਜ਼ਿਸ਼ (ਧਾਰਾ 61): ਦੋ ਜਾਂ ਵੱਧ ਵਿਅਕਤੀਆਂ ਦਾ ਸਮਝੌਤਾ.

ਕੋਸ਼ਿਸ਼ (ਧਾਰਾ 62): ਜੁਰਮ ਕਰਨ ਵੱਲ ਕੋਈ ਕੰਮ ਕਰਨਾ. ਸਿਰਫ਼ ਤਿਆਰੀ ਆਮ ਤੌਰ 'ਤੇ ਕੋਸ਼ਿਸ਼ ਨਹੀਂ ਹੁੰਦੀ.

ਹਰ ਮੁਲਜ਼ਮ ਲਈ ਵੱਖਰਾ ਸਬੂਤ ਜਾਂਚੋ.`,
    ],
    [
      'Self-test with answers',
      `1. Four persons beat a man with a shared object. Is it an unlawful assembly? Answer: not on four alone; section 189 needs five or more. Consider section 3(5).

2. A instigates B to commit an offence and B refuses. Is A liable? Answer: yes, abetment does not require commission; see section 46 and sections 55 or 56.

3. Two persons agree to commit theft and do nothing further. Is it a conspiracy? Answer: the proviso to section 61(1) requires a further act only where the agreement is not one to commit an offence. Then check sentence class and the consent rule in section 217(3) BNSS.

4. A thrusts his hand into an empty pocket to steal. Answer: attempt; this is a statutory illustration to section 62.

5. A shopkeeper sells a tool without knowing it will be used to break in. Answer: no intentional aid.

6. May a co-conspirator's later account of past events be used under section 8 BSA? Answer: the section speaks of things in reference to the common intention; argue the limit and research authority.`,
    ],
    [
      'Verification checklist and research still needed',
      `Checked against the official Gazette text: BNS sections 3(5) to 3(8), 45 to 62, 109, 110, 189 to 191 and 194; BNSS sections 217(3), 242, 246, 250 and 262; BSA sections 8 and 24.

Required before publication:
1. Confirm old IPC and Evidence Act numbers.
2. Research case law on common intention, common object, inference of conspiracy, the line between preparation and attempt, and co-accused confessions.
3. Check for amendments after the Gazette text.
4. Legal review and native-language review.
5. A full Punjabi edition if the owner wants one.`,
    ],
  ],
});
