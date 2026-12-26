import { buildAiDraftPhase } from './ai-draft';

export const AC37_STUDY_PHASE = buildAiDraftPhase({
  clpavPhase: 37,
  slug: 'DEFAMATION-INTIMIDATION-INSULT-PUBLIC-STATEMENTS',
  titleEn: 'Defamation, Criminal Intimidation, Insult and Public Statements',
  titlePa: 'ਮਾਣਹਾਨੀ, ਅਪਰਾਧਿਕ ਧਮਕੀ, ਬੇਇੱਜ਼ਤੀ ਅਤੇ ਜਨਤਕ ਬਿਆਨ',
  lessonLinks: [
    {
      courseSlug: 'module-10-private-complaints-ni-act-po-remedies',
      lessonSlug: 'private-complaints-223-bnss-ni-act-and-po-quashing',
    },
  ],
  sourceGaps: [
    'Case law not yet researched',
    'Old IPC and CrPC numbers not checked against the repealed Acts',
    'Information technology law aspects not covered',
    'Full Punjabi edition not written',
  ],
  sections: [
    [
      'How to use this companion',
      `Words, messages and posts produce many criminal complaints. This companion covers defamation, criminal intimidation, intentional insult, insult to a woman's modesty and statements that endanger public peace.

After studying it you should be able to (1) identify the offence from the exact words, (2) test the ingredients, (3) apply the exceptions, (4) check who may complain, and (5) preserve electronic proof.

First rule: work from the exact words in the original language, with date, time, place, speaker and audience. A summary of the words is not enough.

This is an unreviewed draft and cites no case law.`,
    ],
    [
      'Which offence is it?',
      `Ask what the words did.

Lowered someone's reputation in the eyes of others: defamation, section 356 of the Bharatiya Nyaya Sanhita, 2023 (BNS).

Threatened injury to cause alarm or to force action: criminal intimidation, section 351.

Insulted to provoke a breach of peace: section 352.

Insulted a woman's modesty or intruded on her privacy: section 79.

Spread false or alarming statements affecting the public or groups: section 353.

One incident may raise more than one, but each has separate ingredients. Ordinary abuse, a heated quarrel or an unpleasant opinion does not automatically fit any of them.

Old numbers, to be confirmed: sections 499 to 509 IPC.`,
    ],
    [
      'Defamation: the definition, section 356(1)',
      `A person defames another who, by words spoken or intended to be read, by signs or by visible representations, makes or publishes any imputation concerning a person intending to harm, or knowing or having reason to believe it will harm, that person's reputation, except in the excepted cases.

Break it down: (1) an imputation; (2) concerning an identifiable person; (3) made or published; (4) with the intention, knowledge or reason to believe that reputation will be harmed; (5) not covered by an exception.

Publication means communication to someone other than the person spoken of. Identify that third person. A message sent only to the complainant raises a different question, which may concern insult or intimidation instead.`,
    ],
    [
      'The four Explanations',
      `Explanation 1: an imputation about a deceased person may be defamation if it would harm the reputation if living and is intended to hurt family or near relatives.

Explanation 2: an imputation about a company, association or collection of persons may be defamation.

Explanation 3: an imputation in the form of an alternative, or expressed ironically, may be defamation.

Explanation 4: reputation is harmed only if the imputation, directly or indirectly, in the estimation of others, lowers moral or intellectual character, character in respect of caste or calling, or credit, or causes it to be believed that the body is in a loathsome or disgraceful state.

Lead evidence of how others understood the words and what changed. The complainant's hurt feelings alone do not answer Explanation 4.`,
    ],
    [
      'Truth and public good: Exception 1',
      `It is not defamation to impute anything which is true concerning a person, if it is for the public good that it should be made or published. Whether it is for the public good is a question of fact.

Both parts are needed. Truth alone is not enough under this Exception, and public good cannot rescue a false statement.

Defence proof: documents showing truth at the time of publication; the audience; why that audience had an interest; the manner and extent of publication.

Burden: section 108 of the Bharatiya Sakshya Adhiniyam, 2023 places on the accused the burden of bringing the case within an exception. Gather proof before pleading truth, because an unproved plea may aggravate the position.`,
    ],
    [
      'Fair opinion: Exceptions 2, 3, 5 and 6',
      `These protect opinions expressed in good faith about: the public conduct of a public servant (Exception 2); the conduct of any person touching a public question (3); the merits of a case decided by a Court, or the conduct of a party, witness or agent in it (5); and the merits of a performance submitted to public judgment (6).

Each extends to character only so far as it appears in that conduct or performance.

Test: is it an opinion rather than an assertion of fact; is it about the protected subject; was it formed with due care; did it stay within the conduct?

"I think the decision was wrong because..." differs from "he took money to decide it".`,
    ],
    [
      'Court reports and censure: Exceptions 4 and 7',
      `Exception 4: publishing a substantially true report of Court proceedings or their result is not defamation. The Explanation treats a Magistrate or officer holding an open preliminary inquiry as a Court for this purpose.

"Substantially true" allows condensation but not distortion. Reporting an allegation as a finding is the common error. Check whether any order restricts publication.

Exception 7: a person with lawful authority over another, by law or contract, may in good faith censure that other's conduct in matters within that authority, such as a head of an office about an employee's work.

The protection is tied to the subject of the authority and to good faith. Wider circulation than needed weakens it.`,
    ],
    [
      'Accusation to authority: Exception 8',
      `It is not defamation to prefer in good faith an accusation against a person to anyone who has lawful authority over that person on the subject of the accusation. Accusing someone before a Magistrate, or complaining in good faith to a superior, are the statutory type of example.

Questions: was the recipient the right authority; was the matter within its authority; was the accusation made with due care and attention; were copies sent to people with no authority?

A representation to the police, a department or a housing society should state facts, separate what was seen from what was heard, attach proof and go only where needed.`,
    ],
    [
      'Protecting interests and cautions: Exceptions 9 and 10',
      `Exception 9: an imputation on character made in good faith to protect the interests of the maker or another person, or for the public good, is not defamation.

Exception 10: conveying a caution in good faith against a person is protected when intended for the good of the recipient, someone in whom the recipient is interested, or the public good.

Good faith requires due care and attention (section 2(11) BNS).

Factors: the interest being protected; who received the statement; whether the words went further than necessary; what was checked beforehand; whether there was spite.

A warning to business partners supported by documents stands differently from an open post to the public.`,
    ],
    [
      'Punishment and related offences',
      `Section 356(2): defamation is punishable with simple imprisonment up to two years, or fine, or both, or community service.

Section 356(3): printing or engraving matter knowing or having good reason to believe it defamatory, with simple imprisonment up to two years, or fine, or both.

Section 356(4): selling or offering for sale printed or engraved substance containing defamatory matter, knowing it does, carries the same maximum.

For printers and sellers, knowledge is essential. Identify the role of each person: author, publisher, forwarder, printer or seller, and prove what each knew. A civil claim for damages is separate and follows its own rules.`,
    ],
    [
      'Who may complain: section 222 BNSS',
      `Section 222(1) of the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS): no Court takes cognizance of an offence under section 356 except on complaint by a person aggrieved. Where that person is a child, of unsound mind or intellectually disabled, unable through sickness or infirmity, or a woman who by local custom ought not to be compelled to appear, another may complain with leave.

So a police report does not by itself give cognizance for defamation.

Section 222(2) provides a route for certain high constitutional office holders and public servants: the Court of Session may take cognizance on the Public Prosecutor's written complaint, with previous government sanction, within six months. The aggrieved person's own right to complain before a Magistrate remains.`,
    ],
    [
      'Complaint procedure: sections 223 to 226 BNSS',
      `Section 223: the Magistrate examines the complainant and witnesses on oath. No cognizance of a complaint offence is taken without giving the accused an opportunity of being heard.

Use that hearing. For the accused: no publication, no identification, an exception plainly shown by documents, wrong complainant, or delay. For the complainant: the exact words, publication, identification, harm and why no exception applies.

Section 225 deals with postponing process for inquiry or investigation. Section 226: the complaint is dismissed with brief reasons if there is no sufficient ground.

Check limitation for every offence before filing, and compute it from the BNSS provisions.`,
    ],
    [
      'Time limits: sections 513 to 515 BNSS',
      `Section 514 BNSS bars cognizance after the period of limitation, except as the Sanhita otherwise provides: six months for an offence punishable with fine only; one year where imprisonment does not exceed one year; three years where it exceeds one year but not three.

Defamation and criminal intimidation under section 351(2) carry up to two years, so the three-year period is the starting point. For offences tried together, the most severe punishment governs.

The Explanation fixes the relevant date as the filing of the complaint under section 223 or the recording of information under section 173.

Section 515: the period starts on the date of the offence, or when it becomes known to the aggrieved person or police, or when the offender's identity becomes known, as the section provides. The starting day is excluded.

Check the later provisions on exclusion of time and extension before advising that a matter is barred.`,
    ],
    [
      'Criminal intimidation: section 351(1)',
      `Criminal intimidation is threatening another, by any means, with injury to his person, reputation or property, or to the person or reputation of someone in whom he is interested, with intent to cause alarm, or to cause him to do what he is not legally bound to do, or omit what he is legally entitled to do, as the means of avoiding the threat.

The Explanation covers threats to the reputation of a deceased person in whom the person threatened is interested.

The intent is essential. Words spoken in anger without intent to alarm or compel may fall short. Look at the setting, the relationship, the ability to carry out the threat, repetition and conduct afterwards.`,
    ],
    [
      'Punishment for intimidation',
      `Section 351(2): up to two years, or fine, or both.

Section 351(3): a higher maximum where the threat is to cause death or grievous hurt, destroy property by fire, cause an offence punishable with death or life or with a long term, or impute unchastity to a woman. Read the sub-section for the exact terms and maximum before charging or advising.

Section 351(4): intimidation by anonymous communication, or with precaution to conceal the sender's name or place, carries an additional term of up to two years.

Check that the charge states which sub-section and the words relied on. A bare statement that "the accused threatened me" invites challenge.`,
    ],
    [
      'Intentional insult: section 352',
      `Section 352 punishes a person who intentionally insults in any manner and thereby gives provocation, intending or knowing it likely that the provocation will cause the person insulted to break the public peace or commit another offence. The maximum is two years, or fine, or both.

Three links are needed: intentional insult; provocation; and intention or knowledge of a likely breach of peace or offence.

Record the words, the place, who was present and how people reacted. A private exchange with no realistic prospect of disorder calls for close examination.

Section 352 appears in the list of offences for summary trial; see the AC36 companion.`,
    ],
    [
      'Insult to modesty and privacy: section 79',
      `Section 79 punishes a person who, intending to insult the modesty of any woman, utters words, makes a sound or gesture, or exhibits an object intending it to be heard or seen by her, or intrudes upon her privacy. The punishment is simple imprisonment up to three years and also fine.

The intention to insult modesty is central, and is inferred from the words, gesture and circumstances.

Handle the complainant's identity and statement with care. Do not circulate the material in the file.

Also check whether the facts raise other offences against women, and any workplace remedy. These have their own procedures.`,
    ],
    [
      'Statements affecting the public: section 353',
      `Section 353(1) covers making, publishing or circulating a statement, false information, rumour or report, including electronically, with intent or likelihood to cause mutiny or failure of duty in the armed forces, public fear that may induce an offence against the State or public tranquillity, or incitement of one class or community against another.

Section 353(2) covers false information, rumour or alarming news intended or likely to promote enmity or ill will between groups; 353(3) raises the punishment in places of worship.

The Exception protects a person with reasonable grounds to believe the statement true who publishes in good faith without the prohibited intent. It applies within the terms of the section; read it closely.

Section 217 BNSS requires previous sanction for certain offences; check it.`,
    ],
    [
      'Electronic evidence',
      `For posts and messages: keep the original device; record the link, account name, date and time; preserve the whole thread, not a cropped screenshot; note who else could use the account or phone; ask for platform or service-provider records through lawful process without delay.

Electronic records must meet the Bharatiya Sakshya Adhiniyam, 2023, including the certificate required by section 63.

Separate four facts, each needing proof: the content; the account; the person who used the account at that time; and publication to others.

For audio and video, preserve the source file and record how it was copied. Do not edit, translate or enhance the only copy.`,
    ],
    [
      'Defence and complainant strategy',
      `Defence: obtain the complete statement and context; contest identification and publication; match the facts to an exception and gather proof early; check the complainant's standing, the hearing under section 223, sanction and limitation; consider the High Court's inherent jurisdiction where the complaint discloses no offence.

Complainant: fix the words verbatim; secure witnesses who heard or read them; show harm; send any notice carefully; avoid replying with a defamatory post of your own.

Both: many such disputes can be compounded under section 359 BNSS. Read the table for the exact offence, who may compound, and whether leave is required.`,
    ],
    [
      'Two fictional practice files',
      `All names and facts are invented.

File A. Baljit posts in a village group that shopkeeper Mohan "sells spurious seed" and attaches no proof. Work through: identification; publication; Explanation 4; Exceptions 1 and 9; who must complain; what electronic proof is needed; possible settlement.

File B. After a boundary quarrel, Surjit sends a voice message to his neighbour saying he will burn the neighbour's fodder stack unless a police complaint is withdrawn. Work through: section 351(1) and (3); intent; what the message is meant to compel; section 232 if evidence is being influenced; preservation of the recording.

For each, write the charge in three sentences and the strongest answer to it.`,
    ],
    [
      'Cross-examination themes',
      `For the accused: "You did not yourself hear the words." "You first mentioned these words after the other dispute began." "The group message is longer than the part you produced." "No customer told you in writing that they stopped dealing with you." "You did not leave your house or report it that day."

For the complainant: "You had no document when you wrote this." "You did not ask him before posting." "You sent it to more than two hundred people." "You did not remove it after being shown the record."

Ask one fact in each question. Do not repeat the defamatory words more often than the proof requires.`,
    ],
    [
      'ਪੰਜਾਬੀ ਸਾਰ (Punjabi summary)',
      `ਇਹ ਸਾਰ ਸਿੱਖਣ ਲਈ ਖਰੜਾ ਹੈ ਅਤੇ ਕਾਨੂੰਨੀ ਜਾਂਚ ਅਜੇ ਬਾਕੀ ਹੈ.

ਮਾਣਹਾਨੀ (BNS ਧਾਰਾ 356): ਕਿਸੇ ਦੀ ਸਾਖ ਨੂੰ ਨੁਕਸਾਨ ਪਹੁੰਚਾਉਣ ਵਾਲਾ ਦੋਸ਼ ਦੂਜਿਆਂ ਤੱਕ ਪਹੁੰਚਾਉਣਾ. ਸੱਚੀ ਗੱਲ ਜੋ ਲੋਕ ਹਿੱਤ ਵਿੱਚ ਹੋਵੇ, ਛੋਟ ਵਿੱਚ ਆਉਂਦੀ ਹੈ.

ਮਾਣਹਾਨੀ ਲਈ ਪੀੜਤ ਵਿਅਕਤੀ ਦੀ ਸ਼ਿਕਾਇਤ ਜ਼ਰੂਰੀ ਹੈ (BNSS ਧਾਰਾ 222).

ਅਪਰਾਧਿਕ ਧਮਕੀ (ਧਾਰਾ 351): ਡਰਾਉਣ ਜਾਂ ਮਜਬੂਰ ਕਰਨ ਦੇ ਇਰਾਦੇ ਨਾਲ ਨੁਕਸਾਨ ਦੀ ਧਮਕੀ.

ਸਬੂਤ: ਅਸਲ ਸ਼ਬਦ, ਮਿਤੀ, ਸੁਣਨ ਵਾਲੇ ਅਤੇ ਅਸਲ ਫ਼ੋਨ ਜਾਂ ਸੁਨੇਹਾ ਸੰਭਾਲੋ.`,
    ],
    [
      'Self-test with answers',
      `1. Is a true statement always protected? Answer: no; Exception 1 also needs public good.

2. Police file a report for defamation alone. Can the Court take cognizance on it? Answer: section 222(1) requires a complaint by an aggrieved person.

3. A rude letter is sent only to the complainant. Is it defamation? Answer: examine publication; without communication to another, consider other offences.

4. A threat is sent from a concealed number. Answer: section 351(4) adds punishment if the ingredients are proved.

5. A newspaper reports that an accused "has been found guilty" when only charges were framed. Answer: not a substantially true report under Exception 4.

6. Who bears the burden of an exception? Answer: the accused, section 108 BSA.`,
    ],
    [
      'Verification checklist and research still needed',
      `Checked against the official Gazette text: BNS sections 2(11), 79, 351 to 353, 356 and its Explanations and Exceptions; BNSS sections 217, 222, 223, 226, 359 and 513 to 515; BSA section 108.

To be read in full before use: section 351(3); BNSS section 225; the certificate requirement in BSA section 63; the compounding table.

Also required: constitutional free-speech authority; defamation and intimidation case law; information technology provisions; limitation computation; old IPC and CrPC numbers; amendments; legal and native-language review.`,
    ],
  ],
});
