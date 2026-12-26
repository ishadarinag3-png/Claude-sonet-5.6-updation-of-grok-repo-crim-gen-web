/**
 * Academic Content Phase 32 (AC32): General Exceptions and Private Defence.
 *
 * AI draft awaiting human legal review. BNS, BNSS and BSA provisions were checked against the
 * official Gazette texts (archived copies from mha.gov.in). Old IPC/CrPC/IEA numbers were not
 * checked against the repealed Acts. No judicial authority is cited.
 */

import type { AcademicPhaseLessonLink, AcademicPhaseSection, AcademicStudyPhase } from './types';

export const AC32_LESSON_LINKS: AcademicPhaseLessonLink[] = [
  {
    courseSlug: 'module-6-criminal-trial-charge-to-arguments',
    lessonSlug: 'statement-of-accused-351-bnss-defence-and-arguments',
  },
];

export const AC32_SECTIONS: AcademicPhaseSection[] = [
  {
    code: 'S01',
    title: 'How to use this companion',
    content: `This companion teaches one question that arises in many criminal files: the act is alleged, but does the law excuse or justify it?

After studying it you should be able to (1) identify which General Exception the facts raise, (2) list every condition of that exception, (3) say who must prove what, (4) plan the evidence and cross-examination, and (5) argue the matter for either side.

Work in this order: read the bare section first, then this note, then the worked files in S21, then the self-test in S24.

Limits of this draft: it is educational material awaiting legal review. It names no case law. Before using any point in a real matter, read the current official text and research the latest judgments of the Supreme Court and the Punjab and Haryana High Court.`,
  },
  {
    code: 'S02',
    title: 'Where the General Exceptions sit and how they operate',
    content: `The General Exceptions are Chapter III of the Bharatiya Nyaya Sanhita, 2023 (BNS), sections 14 to 44.

Section 3(1) BNS says that every definition of an offence, every penal provision and every illustration is understood subject to these exceptions, although they are not repeated in each section. So a theft section or a hurt section is always read with Chapter III.

The chapter has two broad groups.

Sections 14 to 33 concern the doer's circumstances: mistake of fact, judicial acts, accident, necessity, childhood, unsoundness of mind, intoxication, consent, good faith, compulsion and trifling harm.

Sections 34 to 44 concern the right of private defence of body and property.

A successful General Exception means that no offence is committed. It is different from a special exception, such as those in section 101 BNS, which can reduce murder to culpable homicide not amounting to murder. Keep the two apart: one ends liability, the other changes the offence.`,
  },
  {
    code: 'S03',
    title: 'Old and new law: the transition on 1 July 2024',
    content: `The BNS, the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS) and the Bharatiya Sakshya Adhiniyam, 2023 (BSA) came into force on 1 July 2024.

Substance: section 358 BNS repeals the Indian Penal Code, 1860 (IPC) but saves liabilities, penalties, investigations and proceedings for offences committed against it. For an incident before 1 July 2024, look to the IPC exception.

Procedure: section 531 BNSS keeps the Code of Criminal Procedure, 1973 (CrPC) for appeals, applications, trials, inquiries and investigations pending immediately before commencement.

Evidence: section 170 BSA keeps the Indian Evidence Act, 1872 for proceedings pending immediately before commencement.

Old to new (old numbers to be confirmed against the repealed Acts): IPC 76 to 106 correspond in order to BNS 14 to 44. The exceptions to murder in IPC 300 are now in BNS 101. Section 105 of the Evidence Act corresponds to BSA 108. Section 313 CrPC corresponds to BNSS 351.

First habit for every file: write the date of the incident and the date the proceeding started at the top of your note.`,
  },
  {
    code: 'S04',
    title: 'Burden of proof under section 108 BSA',
    content: `Section 108 BSA: when a person is accused of an offence, the burden of proving circumstances that bring the case within a General Exception, or within a special exception or proviso, is on that person, and the Court shall presume the absence of such circumstances.

Three consequences follow.

First, silence does not raise the exception. There must be something on record: a suggestion carried through in cross-examination, a document, a medical record, a defence witness or the prosecution's own evidence.

Second, the prosecution's duty to prove the offence does not disappear. The ingredients of the offence, including the required intention or knowledge, remain for the prosecution to establish.

Third, section 109 BSA separately places the burden of proving a fact especially within a person's knowledge on that person. Do not merge the two provisions.

The BSA text does not itself state how strong the accused's proof must be. Courts have addressed this. Research the current position and verify it before you argue it.

Practical note: decide at the start of the case which exception you may rely on. A plea first raised in final arguments, with no foundation in the evidence, is weak.`,
  },
  {
    code: 'S05',
    title: 'Good faith: the gate to many exceptions',
    content: `Section 2(11) BNS defines good faith negatively: nothing is done or believed in good faith if it is done or believed without due care and attention.

Honesty alone is therefore not enough. The question is also whether the person took the care that the situation called for.

Exceptions that depend on good faith include sections 14, 15, 16, 17, 19, 26, 27, 30, 31 and, for public servants and those acting on their direction, section 37.

Evidence that usually helps to show due care: what information the person had, what checks were made, how much time was available, the person's training or office, and whether a safer course was open.

Cross-examination themes against a claim of good faith: What did you verify? Whom could you have asked? How long did you have? Why did you not wait? What did you record at the time?

Contemporaneous records, such as a daily diary entry, a medical note or a message sent at the time, carry more weight than later explanation.`,
  },
  {
    code: 'S06',
    title: 'Mistake of fact and justification by law: sections 14 and 17',
    content: `Section 14 protects a person who is, or in good faith believes by mistake of fact to be, bound by law to do the act. Section 17 protects a person who is, or in good faith believes by mistake of fact to be, justified by law in doing it.

Both exclude mistake of law. "I did not know it was an offence" is not a defence under these sections.

Checklist: (1) What fact was mistaken? (2) Was it a fact and not a legal rule? (3) Was the belief formed with due care and attention? (4) On the facts as believed, would the act have been required or justified by law?

All four must be answered. A mistake that, even if true, would not have justified the act gives no protection.

Statutory illustration under section 14: an officer of a court, ordered to arrest Y, after due inquiry believes Z to be Y and arrests Z. No offence is committed. Note the words "after due enquiry".`,
  },
  {
    code: 'S07',
    title: 'Judicial acts: sections 15 and 16',
    content: `Section 15: nothing is an offence which is done by a Judge when acting judicially in the exercise of a power which is, or which in good faith he believes to be, given to him by law.

Section 16: an act done in pursuance of, or warranted by, a judgment or order of a Court, while it remains in force, is not an offence, even if the Court had no jurisdiction, provided the person doing the act believes in good faith that the Court had it.

Section 16 matters in daily practice to those who carry out orders: police officers executing warrants, process servers and court staff.

Questions to ask: Is there a written order? Was it in force on the date of the act? Did the act stay within its terms? Was there any notice that it had been stayed, recalled or set aside?

An act that goes beyond the order, for example seizing property not covered by it, is not "in pursuance of" the order.`,
  },
  {
    code: 'S08',
    title: 'Accident and necessity: sections 18 and 19',
    content: `Section 18 (accident or misfortune) needs every one of these: the act was an accident or misfortune; there was no criminal intention or knowledge; the act being done was lawful; it was done in a lawful manner and by lawful means; and it was done with proper care and caution.

The statutory illustration is a hatchet head that flies off and kills a bystander while A is working. It is excused only if there was no want of proper caution.

Section 19 (act likely to cause harm, done to prevent other harm) needs: knowledge that harm is likely but no criminal intention to cause it; and good faith in trying to prevent or avoid other harm to person or property. Whether the harm to be prevented was serious and near enough to justify the risk is a question of fact.

Contrast: accident concerns harm the doer did not intend or know would follow. Necessity concerns a risk knowingly taken to avoid something worse.

Evidence: site plan, condition of the tool, vehicle or weapon, mechanical inspection, expert opinion, weather and visibility, and conduct immediately afterwards.`,
  },
  {
    code: 'S09',
    title: 'Children: sections 20 and 21',
    content: `Section 20: nothing is an offence which is done by a child under seven years of age. The protection is complete.

Section 21: for a child above seven and under twelve, nothing is an offence if the child had not attained sufficient maturity of understanding to judge the nature and consequences of the conduct on that occasion. Here maturity must be examined.

For a person of twelve or over but under eighteen, these sections do not apply; the Juvenile Justice (Care and Protection of Children) Act, 2015 governs how a child in conflict with law is dealt with. See the juvenile justice companion, AC28.

Checklist: date of birth and its proof; age on the date of the incident, not the date of arrest; for section 21, the child's conduct before, during and after the act; school and medical records.

Raise an age question at the earliest appearance. It affects the forum, the procedure and the handling of the child from the first day.`,
  },
  {
    code: 'S10',
    title: 'Unsoundness of mind: the substantive defence, section 22',
    content: `Section 22: nothing is an offence which is done by a person who, at the time of doing it, by reason of unsoundness of mind, is incapable of knowing the nature of the act, or that what he is doing is either wrong or contrary to law.

The test looks at the time of the act. A diagnosis alone does not establish it; the question is the effect on the person's capacity at that moment.

Three routes to incapacity: not knowing the nature of the act; not knowing that it was wrong; not knowing that it was contrary to law.

Build a timeline: treatment before the incident; behaviour on the day; what was said and done immediately afterwards; flight or concealment; arrest memo and medical examination; conduct in custody.

Facts such as planning, hiding the weapon or giving a false account may be relied on by the prosecution to suggest awareness. Meet them directly.

Burden: section 108 BSA, illustration (a), places it on the accused.`,
  },
  {
    code: 'S11',
    title: 'Unsoundness of mind at trial: fitness to defend, sections 367 to 374 BNSS',
    content: `Keep two questions separate. Section 22 BNS asks about the mind at the time of the act. Sections 367 to 374 BNSS deal mainly with capacity to make a defence during inquiry or trial, and with what follows an acquittal.

Section 367 applies at the inquiry stage before a Magistrate; section 368 at trial before a Magistrate or Court of Session. Under section 368 the Court first tries the fact of unsoundness and incapacity and, if satisfied, records a finding and postpones further proceedings. The section also provides for referral to a psychiatrist or clinical psychologist, an appeal to a Medical Board by an aggrieved accused, and discharge where the accused is incapable and no prima facie case is made out.

Section 369 provides for release on bail pending investigation or trial, subject to its conditions. Section 371 provides for resuming the inquiry or trial when capacity returns.

Where the accused is acquitted on this ground, section 373 requires a specific finding whether he committed the act, and section 374 deals with safe custody or delivery to a relative or friend.

Action: if a client cannot follow your questions or give instructions, apply early and attach medical papers.`,
  },
  {
    code: 'S12',
    title: 'Intoxication: sections 23 and 24',
    content: `Section 23 gives a full exception only where the person, by reason of intoxication, was incapable of knowing the nature of the act, or that it was wrong or contrary to law, and the intoxicating thing was administered without his knowledge or against his will.

Voluntary drinking or drug use is therefore not a defence under section 23.

Section 24 deals with offences that require a particular knowledge or intent. A person who does the act while intoxicated is dealt with as if he had the same knowledge as a sober person would have had, unless the intoxicant was given without his knowledge or against his will. Read the wording closely: it speaks of knowledge.

Evidence: medical examination and its timing, blood or urine samples, witnesses to what was consumed and who supplied it, speech and movement, and the sequence of conduct, which may show purposeful action.

For involuntary intoxication, proof of how the substance reached the accused is usually the decisive fact.`,
  },
  {
    code: 'S13',
    title: 'Consent: sections 25, 28 and 29',
    content: `Section 25 covers harm to a person above eighteen who has consented, expressly or by implication, to suffer it or to take the risk, where the act was not intended to cause death or grievous hurt and was not known to be likely to cause either. A friendly fencing bout is the statutory example. It does not cover foul play.

Section 28 says when consent is not consent: given under fear of injury or misconception of fact, where the doer knows or has reason to believe this; given by a person who from unsoundness of mind or intoxication cannot understand the nature and consequence of it; or, unless the context shows otherwise, given by a person under twelve.

Section 29: the exceptions in sections 25, 26 and 27 do not extend to acts that are offences independently of the harm to the consenting person.

Caution: specific offences, including sexual offences, have their own rules on consent. Do not carry the general rule across without checking the offence section.

Checklist: age; capacity; what exactly was agreed to; how consent was shown; any fear or deception; whether the act went further than the consent.`,
  },
  {
    code: 'S14',
    title: 'Acts done for another person\u2019s benefit: sections 26, 27, 30 and 31',
    content: `Section 26: harm caused in good faith for a person's benefit, with that person's consent, is not an offence if death was not intended. A surgeon operating with consent is the classic example.

Section 27: for a child under twelve or a person of unsound mind, the consent of the guardian or person in lawful charge is used. The proviso excludes intentionally causing death or attempting it, and limits acts known to be likely to cause death or causing grievous hurt to the purposes it names.

Section 30: where consent is impossible to obtain in time, an act done in good faith for the person's benefit is protected, subject to its own proviso. An emergency operation on an unconscious patient is an illustration.

Section 31: a communication made in good faith for a person's benefit is not an offence merely because it causes harm.

The Explanation to section 30 states that mere pecuniary benefit is not "benefit" for sections 26, 27 and 30.

In medical allegations, collect the consent form, case sheet, time of admission, who was present, and the reasons recorded for acting without consent.`,
  },
  {
    code: 'S15',
    title: 'Compulsion by threats and trifling harm: sections 32 and 33',
    content: `Section 32: except murder, and offences against the State punishable with death, an act is not an offence if done under threats which, at the time, reasonably cause apprehension that instant death will otherwise follow.

Every part matters. The threat must be of death, not merely of injury or loss. It must be of instant death. The apprehension must be reasonable. And the person must not have placed himself in that situation voluntarily, or out of fear of harm short of instant death. Joining a gang knowing its character removes the protection.

Threats to reputation, employment, money or a future harm do not satisfy section 32, although they may be relevant to sentence.

Section 33: nothing is an offence by reason of harm so slight that no person of ordinary sense and temper would complain of it.

Section 33 is argued on the nature of the harm, the setting and the relationship of the parties. It is not a general licence for minor violence; a deliberate insult or humiliating act may not be trivial even if physical harm is small.`,
  },
  {
    code: 'S16',
    title: 'Private defence: the right and its limits, sections 34 to 37',
    content: `Section 34: nothing is an offence which is done in the exercise of the right of private defence.

Section 35 gives the right to defend your own body and another's body against any offence affecting the human body, and your own or another's property against theft, robbery, mischief or criminal trespass, or an attempt to commit them.

Section 36 keeps the right even against an attacker who commits no offence because of youth, immaturity, unsoundness of mind, intoxication or misconception.

Section 37 sets the limits. There is no right (a) against an act by a public servant, or (b) by direction of a public servant, acting in good faith under colour of office, even if not strictly justifiable, unless the act reasonably causes apprehension of death or grievous hurt; or (c) where there is time to seek protection of public authorities. In every case the right does not extend to more harm than is necessary for defence.

The Explanations preserve the right where the defender does not know, and has no reason to believe, that the person is a public servant or acts on such direction.`,
  },
  {
    code: 'S17',
    title: 'Private defence of the body: sections 38 to 40 and 44',
    content: `Section 38 allows the right to extend to voluntarily causing death, subject to section 37, where the offence occasioning it is: an assault reasonably causing apprehension of death; or of grievous hurt; an assault with intent to commit rape; to gratify unnatural lust; to kidnap or abduct; to wrongfully confine in circumstances where the person may reasonably apprehend being unable to reach public authorities; or an act or attempt of throwing or administering acid reasonably causing apprehension of grievous hurt.

Section 39: in other cases the right does not extend to causing death, but does extend to causing lesser harm.

Section 40: the right begins as soon as a reasonable apprehension of danger to the body arises from an attempt or threat, even before the offence is committed, and continues as long as the apprehension continues. When the danger ends, the right ends. Retaliation is not defence.

Section 44: against a deadly assault, if the defender cannot effectively act without risk to an innocent person, the right extends to running that risk.

Fix the sequence minute by minute: who came, with what, what was said, who struck first, and whether the attacker had stopped, fallen or fled.`,
  },
  {
    code: 'S18',
    title: 'Private defence of property: sections 41 to 43',
    content: `Section 41 allows the right to extend to voluntarily causing death, subject to section 37, where the offence is: robbery; house-breaking after sunset and before sunrise; mischief by fire or explosive on a building, tent or vessel used as a dwelling or for custody of property; or theft, mischief or house-trespass in circumstances reasonably causing apprehension that death or grievous hurt will follow if the right is not exercised.

Section 42: where the offence is theft, mischief or criminal trespass outside those cases, the right does not extend to death, but does extend to lesser harm.

Section 43 fixes duration. The right begins when a reasonable apprehension of danger to property begins. Against theft it continues until the offender has effected his retreat with the property, or the assistance of public authorities is obtained, or the property is recovered. Against robbery, while death, hurt or wrongful restraint is caused or attempted or the fear of it continues. Against trespass or mischief, while it continues. Against house-breaking after sunset and before sunrise, while the house-trespass so begun continues.

In land and water-course disputes, establish possession first. Revenue records, photographs, earlier complaints and witnesses to cultivation often decide who was defending and who was attacking.`,
  },
  {
    code: 'S19',
    title: 'Exceeding the right: section 101 BNS, Exception 2',
    content: `Where a person, in good faith exercising the right of private defence of person or property, exceeds the power given by law and causes the death of the person against whom the right is exercised, without premeditation and without intending more harm than necessary for defence, the offence is culpable homicide and not murder. Punishment then falls under section 105 BNS.

So the argument usually has two levels. First: the act was wholly within the right of private defence, so no offence. Second, in the alternative: if the right was exceeded, Exception 2 applies.

Requirements for the alternative: a right of private defence existed; it was exercised in good faith; there was no premeditation; there was no intention to do more harm than necessary.

If no right of private defence ever arose, for example where the accused was the aggressor, Exception 2 does not help. Consider whether another exception in section 101, such as grave and sudden provocation or sudden fight, arises on the facts.`,
  },
  {
    code: 'S20',
    title: 'Running the defence from arrest to judgment',
    content: `First interview: take a full account in the client's own words. Photograph and record injuries. Ask for medical examination. Note every witness, message, call and camera.

Early stage: preserve CCTV and phone data quickly. If your client was injured and reported it, obtain the daily diary entry, medico-legal report and any cross-version.

Documents: section 230 BNSS provides for supply of the police report and documents to the accused and victim.

Discharge: section 250 BNSS (Sessions) and section 262 BNSS (warrant case before a Magistrate) each give sixty days to apply, counted from commitment and from supply of documents respectively. A defence that depends on disputed facts usually needs evidence; be realistic about what can succeed at this stage.

Prosecution evidence: lay the foundation through cross-examination and put your case to the material witnesses.

Examination of the accused: section 351 BNSS. Explain the incriminating circumstances and state the defence consistently with the cross-examination.

Defence evidence: section 256 BNSS (Sessions) and section 266 BNSS (Magistrate).

After judgment: consider appeal under section 415 BNSS and, where appropriate, revision under section 438 BNSS. Check limitation immediately.`,
  },
  {
    code: 'S21',
    title: 'Three fictional practice files',
    content: `All names and facts below are invented for teaching.

File A, night entry. At 2 a.m. a stranger breaks a rear window of Harpreet's house near Sunam. Harpreet strikes him once with a stick; he suffers a fracture. Consider sections 35, 37, 41(b) and 43(e). Ask: was it house-breaking between sunset and sunrise; had the intruder turned to leave; was one blow necessary?

File B, field dispute. Two families claim one strip of land in a village near Sangrur. Gurdev's side arrives with spades while Balkar is sowing; Balkar hits Gurdev on the head. Consider possession, section 37(1)(c) on time to reach the authorities, sections 38, 39 and 42, and section 101 Exception 2 if death results. Ask: who was in settled possession; who had weapons; was there a warning; what injuries does each side carry?

File C, mistaken identity. A complainant points out a man at a bus stand as the person who snatched her bag an hour earlier. A shopkeeper holds him until police arrive. He is the wrong man. Consider section 17 and good faith. Ask: what did the shopkeeper see and hear; did he check anything; did he use more force than was needed; how long did he hold the man?

For each file write: the exception, every condition, the evidence for each, and the best answer of the other side.`,
  },
  {
    code: 'S22',
    title: 'Cross-examination and arguments for both sides',
    content: `Defence themes. Injuries on the accused that the prosecution does not explain. Delay or change in the first version. Weapons carried by the complainant's side. Where the incident happened, compared with who had a right to be there. Time available to call for help.

Ask short, factual questions, one fact each: "You went to his field." "You carried a spade." "Your cousin came with you." "You did not inform the police before going."

Prosecution themes. The accused was the aggressor. The danger had already ended. The force was far beyond what was necessary: number of blows, their site, the weapon, blows after the victim fell. There was time to seek police help. The plea appeared late and has no support in the record.

Argument structure for either side: (1) the section and its conditions; (2) the burden under section 108 BSA; (3) the evidence on each condition, with exhibit and witness numbers; (4) answer the strongest contrary fact; (5) state the exact result sought, including any alternative.`,
  },
  {
    code: 'S23',
    title: 'ਪੰਜਾਬੀ ਸਾਰ (Punjabi summary)',
    content: `ਇਹ ਸਾਰ ਸਿੱਖਣ ਲਈ ਖਰੜਾ ਹੈ ਅਤੇ ਕਾਨੂੰਨੀ ਜਾਂਚ ਅਜੇ ਬਾਕੀ ਹੈ.

ਭਾਰਤੀ ਨਿਆਂ ਸੰਹਿਤਾ (BNS) ਦੀਆਂ ਧਾਰਾਵਾਂ 14 ਤੋਂ 44 "ਆਮ ਛੋਟਾਂ" ਹਨ. ਜੇ ਛੋਟ ਸਾਬਤ ਹੋ ਜਾਵੇ ਤਾਂ ਕੀਤਾ ਗਿਆ ਕੰਮ ਜੁਰਮ ਨਹੀਂ ਮੰਨਿਆ ਜਾਂਦਾ.

ਸਬੂਤ ਦਾ ਭਾਰ: ਭਾਰਤੀ ਸਾਕਸ਼ ਅਧਿਨਿਯਮ (BSA) ਦੀ ਧਾਰਾ 108 ਅਨੁਸਾਰ ਛੋਟ ਦੇ ਹਾਲਾਤ ਸਾਬਤ ਕਰਨ ਦੀ ਜ਼ਿੰਮੇਵਾਰੀ ਮੁਲਜ਼ਮ ਦੀ ਹੈ.

ਮੁੱਖ ਛੋਟਾਂ: ਤੱਥ ਦੀ ਗਲਤੀ (ਧਾਰਾ 14 ਅਤੇ 17), ਹਾਦਸਾ (18), ਸੱਤ ਸਾਲ ਤੋਂ ਘੱਟ ਉਮਰ ਦਾ ਬੱਚਾ (20), ਮਾਨਸਿਕ ਅਸਵਸਥਤਾ (22), ਬਿਨਾਂ ਮਰਜ਼ੀ ਕਰਵਾਇਆ ਨਸ਼ਾ (23), ਸਹਿਮਤੀ (25 ਤੋਂ 30).

ਨਿੱਜੀ ਰੱਖਿਆ: ਹਰ ਵਿਅਕਤੀ ਆਪਣੇ ਅਤੇ ਦੂਜੇ ਦੇ ਸਰੀਰ ਅਤੇ ਜਾਇਦਾਦ ਦੀ ਰੱਖਿਆ ਕਰ ਸਕਦਾ ਹੈ. ਪਰ ਲੋੜ ਤੋਂ ਵੱਧ ਨੁਕਸਾਨ ਨਹੀਂ ਕੀਤਾ ਜਾ ਸਕਦਾ, ਅਤੇ ਜੇ ਪੁਲਿਸ ਜਾਂ ਸਰਕਾਰੀ ਸਹਾਇਤਾ ਲੈਣ ਦਾ ਸਮਾਂ ਹੋਵੇ ਤਾਂ ਇਹ ਹੱਕ ਨਹੀਂ ਹੁੰਦਾ. ਖ਼ਤਰਾ ਖ਼ਤਮ ਹੋਣ ਨਾਲ ਹੱਕ ਵੀ ਖ਼ਤਮ ਹੋ ਜਾਂਦਾ ਹੈ.

ਯਾਦ ਰੱਖੋ: ਬਦਲਾ ਲੈਣਾ ਨਿੱਜੀ ਰੱਖਿਆ ਨਹੀਂ ਹੈ.`,
  },
  {
    code: 'S24',
    title: 'Self-test with answers',
    content: `Question 1. Who must prove that a case falls within a General Exception?
Answer: the accused, under section 108 BSA; the Court presumes the absence of such circumstances until then.

Question 2. A man voluntarily drinks and, very drunk, breaks a shop window. Does section 23 help him?
Answer: no. Section 23 requires that the intoxicant was given without his knowledge or against his will.

Question 3. A child aged nine takes a neighbour's phone. What must be examined?
Answer: under section 21, whether the child had sufficient maturity to judge the nature and consequences of the conduct on that occasion.

Question 4. A thief has run away and reached home. The owner goes there later and beats him. Is this private defence?
Answer: no. Under section 43(b) the right against theft ends once the offender has effected his retreat with the property. The owner should go to the police.

Question 5. A person is told "help us steal tonight or we will ruin your business". Does section 32 apply?
Answer: no. There is no reasonable apprehension of instant death.

Question 6. The right of defence existed but was exceeded in good faith and death resulted. What is the offence?
Answer: on the conditions of Exception 2 to section 101, culpable homicide not amounting to murder, punishable under section 105.

Question 7. Which law applies to an incident of May 2024?
Answer: for the substantive offence and exception, the IPC, saved by section 358 BNS. Check the procedural and evidence law separately by when the proceeding was pending.`,
  },
  {
    code: 'S25',
    title: 'Verification checklist and research still needed',
    content: `Checked against the official Gazette text for this draft: BNS sections 2(11), 3, 14 to 44, 101 Exception 2, 105 and 358; BNSS sections 223, 230, 250, 256, 262, 266, 351, 367 to 374, 415, 438 and 531; BSA sections 108, 109 and 170.

Not yet done, and required before publication:
1. Compare the old IPC, CrPC and Evidence Act numbers with the repealed Acts.
2. Research Supreme Court and Punjab and Haryana High Court authority on the standard of proof for exceptions, unexplained injuries on the accused, limits of private defence and unsoundness of mind.
3. Check for any amendment or notification after the Gazette text.
4. Legal review of the English text and a native-language review of the Punjabi summary.
5. A full Punjabi edition, if the owner wants one.
6. Local practice at Sangrur and Sunam: none is stated in this companion.`,
  },
];

export const AC32_PHASE_META = {
  academicPhase: 'AC32',
  clpavPhase: 32,
  proposedChapterId: 'CLPAV4-AC32-PH32-GENERAL-EXCEPTIONS-PRIVATE-DEFENCE',
  titleEn: 'AC32 (CLPAV4 Phase 32): General Exceptions and Private Defence under the Bharatiya Nyaya Sanhita, 2023 (ss. 14–44)',
  titlePa: 'AC32: ਭਾਰਤੀ ਨਿਆਂ ਸੰਹਿਤਾ ਅਧੀਨ ਆਮ ਛੋਟਾਂ ਅਤੇ ਨਿੱਜੀ ਰੱਖਿਆ ਦਾ ਹੱਕ (ਧਾਰਾ 14–44)',
  statusBadge: 'Draft — Legal Verification Pending',
  status: 'DRAFT_AWAITING_HUMAN_REVIEW',
  verificationBanner:
    'AI-written draft, not reviewed by a lawyer. Statute sections were checked against official BNS, BNSS and BSA Gazette texts; old IPC/CrPC/IEA numbers were not. No case law is cited. Practice files are fictional.',
  sourceModel: 'OpenHands AI agent draft from official statute texts',
} as const;

export const AC32_STUDY_PHASE: AcademicStudyPhase = {
  ...AC32_PHASE_META,
  sourceWordCount: AC32_SECTIONS.reduce((sum, s) => sum + s.content.split(/\s+/).filter(Boolean).length, 0),
  stageCodes: AC32_SECTIONS.map((s) => `${s.code} — ${s.title}`),
  sourceGaps: [
    'Case law not yet researched',
    'Old IPC, CrPC and Evidence Act numbers not checked against the repealed Acts',
    'Full Punjabi edition not written',
  ],
  documentTitleLines: [AC32_PHASE_META.titleEn],
  lessonLinks: AC32_LESSON_LINKS,
  sections: AC32_SECTIONS,
};
