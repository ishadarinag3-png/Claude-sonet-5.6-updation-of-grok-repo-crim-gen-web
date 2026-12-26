import { buildAiDraftPhase } from './ai-draft';

export const AC35_STUDY_PHASE = buildAiDraftPhase({
  clpavPhase: 35,
  slug: 'OFFENCES-AGAINST-PUBLIC-JUSTICE',
  titleEn: 'False Evidence and Offences against Public Justice',
  titlePa: 'ਝੂਠੀ ਗਵਾਹੀ ਅਤੇ ਜਨਤਕ ਨਿਆਂ ਵਿਰੁੱਧ ਜੁਰਮ',
  lessonLinks: [
    {
      courseSlug: 'module-8-cross-examination-witness-impeachment',
      lessonSlug: 'prior-statement-contradiction-148-bsa-and-impeachment',
    },
  ],
  sourceGaps: [
    'Case law not yet researched',
    'Old IPC and CrPC numbers not checked against the repealed Acts',
    'Full Punjabi edition not written',
  ],
  sections: [
    [
      'How to use this companion',
      `A criminal case depends on truthful statements, genuine documents and obedience to lawful custody. This companion covers what happens when these are attacked, and the special procedure for taking such cases to court.

After studying it you should be able to (1) pick the correct section, (2) list its ingredients, (3) know who may file the complaint, (4) spot a cognizance bar, and (5) advise a witness, complainant or accused.

A contradiction in evidence is not automatically perjury. Keep impeachment of a witness separate from prosecution of a witness.

This is an unreviewed draft and cites no case law. Research current authority before acting.`,
    ],
    [
      'Map of the chapter',
      `The Bharatiya Nyaya Sanhita, 2023 (BNS) groups these offences from section 227 onwards.

Giving and fabricating false evidence: sections 227 to 233.
False certificates and declarations: sections 234 to 237.
Destroying or hiding evidence: sections 238 to 241.
Abuse of court process: sections 246 to 248.
Harbouring offenders: sections 249 to 254.
Public servants and custody: sections 255 to 264.
Protection of proceedings and bail: sections 267 and 269.

Procedure sits mainly in the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS), sections 215 and 379 to 383.

Start every problem with two questions: which section, and who can complain?`,
    ],
    [
      'What is false evidence: section 227',
      `A person gives false evidence when, being legally bound by oath or by an express provision of law to state the truth, or bound by law to make a declaration on a subject, he makes a statement that is false and which he knows or believes to be false or does not believe to be true.

Ingredients: (1) a legal duty to speak truthfully; (2) a false statement; (3) knowledge or belief of falsity, or absence of belief in its truth.

Explanation 1 covers statements made verbally or otherwise.

A mistake of memory, honest confusion about time, or an estimate honestly given is not enough. The mental element is the heart of the offence and must be shown from the circumstances.`,
    ],
    [
      'Fabricating false evidence: section 228',
      `Section 228 covers causing a circumstance to exist, making a false entry in a book, record or electronic record, or making a document or electronic record containing a false statement, intending that it appear in evidence in a judicial proceeding, a proceeding before a public servant or arbitrator, and that it cause the person forming an opinion to form an erroneous one on a material point.

Examine: what was created or altered; when; by whom; the proceeding it was meant for; and whether the point was material.

For electronic material, secure the original device or record, the chain of custody, and the certificate the Bharatiya Sakshya Adhiniyam, 2023 requires. A screenshot alone rarely shows who created the content.`,
    ],
    [
      'Punishment: section 229',
      `Section 229(1): intentionally giving false evidence in any stage of a judicial proceeding, or fabricating false evidence for use in one, is punishable with imprisonment up to seven years and fine up to ten thousand rupees.

Section 229(2) deals separately with intentional giving or fabricating of false evidence in other cases, with a lower scale. Read the current text for the exact maximum before advising.

The word "intentionally" matters. Note also the difference between a judicial proceeding and other proceedings; identify the stage at which the statement was made and before whom.

Old number, to be confirmed: section 193 IPC.`,
    ],
    [
      'Aggravated false evidence: sections 230 and 231',
      `Section 230 covers giving or fabricating false evidence intending, or knowing it likely, to cause a person to be convicted of a capital offence. The maximum is imprisonment for life or rigorous imprisonment up to ten years, with fine. The section goes further where an innocent person is convicted and executed; read the full text.

Section 231 covers the same conduct where the offence is punishable with imprisonment for life or seven years or more: the offender is liable as a person convicted of that offence would be.

These sections turn on intention or knowledge about a conviction. Ask what the accused knew of the charge and the likely use of the statement.`,
    ],
    [
      'Threatening a witness: sections 232 and 233',
      `Section 232(1): threatening another with injury to person, reputation or property, or to someone in whom that person is interested, with intent to cause that person to give false evidence, carries up to seven years, or fine, or both. Section 232(2) deals with the case where an innocent person is convicted and sentenced in consequence.

Section 233 deals with corruptly using or attempting to use, as true or genuine evidence, evidence known to be false or fabricated. Read its text before drafting.

Practical steps for a threatened witness: record the threat at once with time, words and persons present; preserve calls and messages; inform the police and the Court; ask for protection.`,
    ],
    [
      'False certificates and declarations: sections 234 to 237',
      `Section 234: issuing or signing a certificate required by law, or admissible as evidence of a fact, knowing or believing it false in a material point, is punished as false evidence. Section 235 deals with using such a certificate as true.

Section 236: a false statement in a declaration that a Court or public servant is bound or authorised to receive as evidence, on a material point, is punished as false evidence. Section 237: corruptly using such a declaration, knowing it false, is treated the same way. A merely informal defect does not take a declaration outside these sections.

Affidavits in bail, maintenance and interim applications deserve care. Advise clients to verify every fact and to separate personal knowledge from information and belief.`,
    ],
    [
      'Causing evidence to disappear: section 238',
      `Section 238: knowing or having reason to believe that an offence has been committed, causing evidence of it to disappear with intent to screen the offender from legal punishment, or with that intent giving information known or believed to be false, is punishable. The scale depends on the gravity of the main offence.

Ingredients: an offence committed; knowledge or reason to believe; causing disappearance or giving false information; intention to screen.

Questions: what exactly disappeared; was it evidence of the offence; what shows the intention to screen; is the accused also charged as a principal, and how is the charge framed?`,
    ],
    [
      'Records and documents: sections 239 to 241',
      `Section 239 deals with intentional omission to give information of an offence by a person bound to inform. Section 240 deals with giving false information about an offence committed.

Section 241: secreting or destroying a document or electronic record that one may be lawfully compelled to produce as evidence, or obliterating it or making it illegible, with intention to prevent its production or use.

In commercial and service disputes, look at the timing: deletion after a notice, summons or raid is viewed differently from routine deletion under a settled retention practice. Ask for logs, backup records and the written retention policy. Read the full text of sections 239 and 240 before advising on them.`,
    ],
    [
      'False claims and false charges: sections 246 to 248',
      `Section 246: fraudulently or dishonestly, or with intent to injure or annoy, making a claim in Court known to be false, carries up to two years and fine.

Section 247 deals with fraudulently obtaining or executing a decree or order for what is not due.

Section 248: instituting criminal proceedings, or falsely charging a person with an offence, knowing there is no just or lawful ground, with intent to cause injury, is punishable. The scale rises with the gravity of the offence falsely charged.

An acquittal does not by itself prove a false charge. The informant's knowledge and intention must be established.`,
    ],
    [
      'Harbouring offenders: sections 249 to 254',
      `Section 249: after an offence, harbouring or concealing a person known or believed to be the offender, with intent to screen him, is punishable according to the gravity of the offence. Read the exceptions in the section, including the one concerning spouses, before advising.

Sections 250 to 252 deal with gifts or restoration of property to screen an offender or in consideration of recovery. Section 253 deals with harbouring a person who has escaped custody or whose apprehension has been ordered. Section 254 deals with harbouring robbers or dacoits.

The mental element is central: giving food or shelter without knowledge of the person's position is different from concealment intended to defeat arrest.`,
    ],
    [
      'Public servants: sections 255 to 261',
      `Section 255 punishes a public servant who knowingly disobeys a direction of law about the conduct of duty intending, or knowing it likely, to save a person from punishment or property from forfeiture. Section 256 deals with framing an incorrect record or writing with such intent.

Section 257: a public servant corruptly or maliciously making or pronouncing, in a judicial proceeding, a report, order, verdict or decision known to be contrary to law.

Section 258: corruptly or maliciously committing a person for trial or confinement, or keeping him confined, knowing it is contrary to law.

Sections 259 to 261 deal with failure to arrest and with allowing escape, including negligent escape.

These allegations usually raise sanction and good-faith questions. Check them early.`,
    ],
    [
      'Resistance and escape: sections 262 to 264',
      `Section 262: a person who intentionally resists or obstructs his own lawful apprehension for an offence charged or convicted, or escapes or attempts to escape from lawful custody for that offence, is liable to up to two years, or fine, or both.

Section 263: resisting or obstructing the lawful apprehension of another, or rescuing or attempting to rescue a person from lawful custody, with higher punishment in graver cases.

Section 264 covers omission to apprehend or sufferance of escape by a public servant in cases not otherwise provided for.

Two points to test: was the apprehension or custody lawful, and for which offence; and was the resistance intentional?`,
    ],
    [
      'Protecting proceedings and bail: sections 267 and 269',
      `Section 267: intentionally insulting or interrupting a public servant sitting in any stage of a judicial proceeding carries simple imprisonment up to six months, or fine up to five thousand rupees, or both.

Section 269: a person charged with an offence and released on bail bond or bond who fails without sufficient cause to appear in accordance with its terms is punishable with up to one year, or fine, or both. The burden of proving sufficient cause lies on him.

Advice to every bailed client: note each date; arrange exemption before the hearing if unable to attend; keep medical and travel proof. Read the Explanation to section 269 on how this punishment relates to the underlying offence and bond forfeiture.`,
    ],
    [
      'The complaint bar: section 215 BNSS',
      `Section 215(1)(a) BNSS: no Court takes cognizance of offences under sections 206 to 223 of the BNS (excluding 209), or their abetment, attempt or conspiracy, except on a written complaint of the public servant concerned, a superior, or an authorised public servant.

Section 215(1)(b) applies a Court-complaint rule to a listed set of offences, including sections 229 to 233 and others, when committed in or in relation to proceedings in a Court, or regarding documents produced or given in evidence there. Read the clause in full for the list and conditions.

First check in any such case: who filed, in what form, and was that person competent? A police report where a complaint is required is a serious defect. Argue it at the threshold.`,
    ],
    [
      'How a Court complains: section 379 BNSS',
      `On application or otherwise, where a Court is of opinion that it is expedient in the interests of justice to inquire into an offence covered by section 215(1)(b), it may, after such preliminary inquiry as it thinks necessary: record a finding; make a written complaint; send it to a Magistrate of the first class having jurisdiction; and take security for appearance or, for a non-bailable offence if thought necessary, send the accused in custody.

The test is expediency in the interests of justice, not merely that something was untrue.

Application plan: identify the exact statement or document; show why it was false and known to be false; show its materiality and effect; explain why prosecution serves justice; annex certified copies.`,
    ],
    [
      'Appeal and summary procedure: sections 380 to 383 BNSS',
      `Section 380 gives an appeal to a person whose application for a complaint was refused, or against whom a complaint has been made, to the Court to which the former Court is subordinate. The superior Court may direct withdrawal or making of the complaint after notice. High Court orders are treated differently; read the section.

Section 381 deals with costs, and section 382 with the procedure of the Magistrate taking cognizance.

Section 383 gives a summary route: where a Court of Session or first class Magistrate, in the judgment or final order, expresses the opinion that a witness knowingly or wilfully gave or fabricated false evidence, it may, if satisfied that it is necessary and expedient, take cognizance and try summarily after giving an opportunity to show cause.`,
    ],
    [
      'Contradiction is not perjury',
      `Cross-examination may show that a witness said something different earlier. That is used to test credit under the Bharatiya Sakshya Adhiniyam, 2023.

Prosecution for false evidence needs more: a legal duty, a false statement, the required knowledge and intention, the correct complainant and a finding that action is expedient.

Keep a three-column note: statement A (with date and forum), statement B, and the independent material showing which is false. Two conflicting statements without independent material call for care.

Do not threaten a witness with prosecution to obtain a particular answer. It is improper and may itself create liability.`,
    ],
    [
      'Fictional practice file',
      `All names and facts are invented.

In a theft trial at Sunam, witness Jaspal states that he saw the accused remove a motorcycle at 9 p.m. In cross-examination, mobile and toll records suggest that he was in another district at that time. After acquittal, the accused wants action against Jaspal.

Work through: which statement is alleged false; whether the records are proved; whether the error could be honest (date, time, identity); sections 227 and 229; whether section 215(1)(b) requires a Court complaint; choice between section 379 and section 383; the hearing Jaspal must receive; and the appeal under section 380.

Draft the prayer in two lines and list every annexure.`,
    ],
    [
      'Protecting witnesses: section 398 BNSS',
      `Section 398 BNSS requires every State Government to prepare and notify a Witness Protection Scheme for the State. Obtain the scheme currently notified for Punjab and read its competent authority, application form, threat assessment and protection measures; this companion does not describe them.

When a witness reports pressure: record the date, time, words, persons and means of the threat; preserve messages and call logs without editing them; report to the police; place the matter before the trial Court; and apply under the notified scheme.

Counsel on either side must not meet a witness in a way that could be read as inducement or pressure. If a witness approaches your client, advise against discussion and record what happened.

The request should be specific: what protection is needed, for whom, for how long and why.`,
    ],
    [
      'Arguments for both sides',
      `For action: the statement was deliberate, not a slip; it went to the root of the case; objective material disproves it; it caused real consequence such as arrest or prolonged trial; inaction would encourage abuse.

Against action: the difference is minor or explained by time and memory; the material is not proved or is consistent with honest error; the witness was not confronted; the point was not material; the Court made no such finding; action would be disproportionate.

In every case, deal with the correct complainant and forum first. A strong factual case filed by the wrong route fails.`,
    ],
    [
      'ਪੰਜਾਬੀ ਸਾਰ (Punjabi summary)',
      `ਇਹ ਸਾਰ ਸਿੱਖਣ ਲਈ ਖਰੜਾ ਹੈ ਅਤੇ ਕਾਨੂੰਨੀ ਜਾਂਚ ਅਜੇ ਬਾਕੀ ਹੈ.

ਝੂਠੀ ਗਵਾਹੀ (BNS ਧਾਰਾ 227): ਸੱਚ ਬੋਲਣ ਦੀ ਕਾਨੂੰਨੀ ਜ਼ਿੰਮੇਵਾਰੀ ਹੋਣ ਦੇ ਬਾਵਜੂਦ ਜਾਣ-ਬੁੱਝ ਕੇ ਝੂਠਾ ਬਿਆਨ ਦੇਣਾ.

ਸਜ਼ਾ (ਧਾਰਾ 229): ਅਦਾਲਤੀ ਕਾਰਵਾਈ ਵਿੱਚ ਸੱਤ ਸਾਲ ਤੱਕ ਕੈਦ ਅਤੇ ਜੁਰਮਾਨਾ.

ਅਦਾਲਤ ਵਿੱਚ ਪੇਸ਼ ਨਾ ਹੋਣਾ (ਧਾਰਾ 269): ਜ਼ਮਾਨਤ 'ਤੇ ਛੱਡਿਆ ਵਿਅਕਤੀ ਬਿਨਾਂ ਢੁੱਕਵੇਂ ਕਾਰਨ ਗ਼ੈਰ-ਹਾਜ਼ਰ ਹੋਵੇ ਤਾਂ ਜੁਰਮ ਹੈ.

ਕਈ ਮਾਮਲਿਆਂ ਵਿੱਚ ਸਿਰਫ਼ ਅਦਾਲਤ ਜਾਂ ਸਬੰਧਤ ਸਰਕਾਰੀ ਅਧਿਕਾਰੀ ਦੀ ਲਿਖਤੀ ਸ਼ਿਕਾਇਤ 'ਤੇ ਹੀ ਕਾਰਵਾਈ ਹੁੰਦੀ ਹੈ (BNSS ਧਾਰਾ 215).

ਬਿਆਨਾਂ ਵਿੱਚ ਹਰ ਫ਼ਰਕ ਝੂਠੀ ਗਵਾਹੀ ਨਹੀਂ ਹੁੰਦਾ.`,
    ],
    [
      'Self-test with answers',
      `1. A witness honestly misremembers a date. False evidence? Answer: no; knowledge or belief of falsity is missing.

2. Who may start action for false evidence given in a trial? Answer: see section 215(1)(b) and section 379 BNSS; the Court route applies.

3. A man on bail misses a date because of proven hospital admission. Answer: he must prove sufficient cause under section 269.

4. Does acquittal prove a false charge under section 248? Answer: no; knowledge of no lawful ground and intent to injure must be shown.

5. A person deletes a record after being called to produce it. Answer: examine section 241 and the intention to prevent its use.

6. A police report is filed for an offence needing a public servant's written complaint. Answer: raise the bar in section 215.`,
    ],
    [
      'Verification checklist and research still needed',
      `Checked against the official Gazette text: BNS sections 227 to 241, 246 to 264, 267 and 269 as cited here; BNSS sections 215, 379 to 383 and 398. Several sections are summarised briefly; read each in full before use.

Required before publication: old IPC and CrPC numbers; case law on expediency, preliminary inquiry and the complaint bar; amendments after the Gazette text; legal and native-language review.`,
    ],
  ],
});
