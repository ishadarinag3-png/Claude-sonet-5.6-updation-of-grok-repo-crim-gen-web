import { buildAiDraftPhase } from './ai-draft';

export const AC39_STUDY_PHASE = buildAiDraftPhase({
  clpavPhase: 39,
  slug: 'SEARCH-PRODUCTION-SEIZURE-ATTACHMENT-AUDIT',
  titleEn: 'Production, Search, Seizure and Attachment: A File Audit',
  titlePa: 'ਪੇਸ਼ਕਾਰੀ, ਤਲਾਸ਼ੀ, ਜ਼ਬਤੀ ਅਤੇ ਕੁਰਕੀ: ਮਿਸਲ ਦੀ ਪੜਤਾਲ',
  lessonLinks: [
    {
      courseSlug: 'module-5-superdari-seized-property-practice',
      lessonSlug: 'vehicle-seized-property-release-supurdari-bnss',
    },
  ],
  sourceGaps: [
    'Case law not yet researched',
    'Old CrPC numbers not checked against the repealed Act',
    'Special-statute search rules and Punjab notifications not covered',
    'Full Punjabi edition not written',
  ],
  sections: [
    [
      'How to use this companion',
      `This companion turns the search and property provisions into a file audit: for each document in the police file, ask which provision it claims to follow and whether the record shows compliance.

After studying it you should be able to (1) identify the power used, (2) check each step, (3) test the recording and witnesses, (4) handle attachment of alleged proceeds of crime, and (5) state the effect you ask the Court to give to a lapse.

It complements AC24 on search and electronic forensics. Special statutes such as the NDPS Act have their own stricter rules; apply those first.

This is an unreviewed draft and cites no case law. A lapse does not automatically exclude evidence; research the current law on consequences.`,
    ],
    [
      'Name the power',
      `Before judging a search or seizure, name the power relied on.

Summons or written order to produce: section 94 of the Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS).
Postal items: section 95.
Court search warrant: section 96; special places: section 97.
Persons wrongfully confined: sections 100 and 101.
Police seizure of property: section 106.
Attachment of proceeds of crime: section 107.
Police search without warrant during investigation: section 185, and section 186 for another station's limits.
Recording: section 105.

A memo that names no power, or names the wrong one, is your first question.`,
    ],
    [
      'Production of documents and devices: section 94',
      `Where a Court or officer in charge of a police station considers production of a document, electronic communication, including communication devices likely to contain digital evidence, or other thing necessary or desirable, the Court may issue a summons, or the officer a written order, physically or electronically, requiring the person believed to hold it to produce it.

A person required merely to produce may comply by causing it to be produced without attending.

Section 94(3) preserves sections 129 and 130 of the Bharatiya Sakshya Adhiniyam, 2023 and the Bankers' Books Evidence Act, 1891, and excludes items in postal custody.

Check: relevance, description, person addressed, date, and any privilege.`,
    ],
    [
      'Responding to a production order',
      `If your client receives one: read what is asked; calendar the date; preserve the material at once; identify privileged or unrelated content; reply in writing; object to vagueness or excess before the date; and keep an acknowledgement of what was handed over.

For devices: record make, model, serial numbers, condition and whether switched on; do not delete or reset anything; ask that a list and hash values or forensic imaging be recorded where appropriate.

Questions about compelling an accused to produce material or passwords involve constitutional protection against self-incrimination. Research the current authority before advising.`,
    ],
    [
      'Court search warrants: section 96',
      `Section 96(1): a Court may issue a search warrant where (a) it has reason to believe a person summoned or required will not produce the thing; (b) the thing is not known to be in anyone's possession; or (c) the purposes of the inquiry, trial or proceeding will be served by a general search or inspection.

Section 96(2): the Court may specify the place or part to which the search is limited. Read the remaining sub-section on postal items.

Audit: which clause was used; what reasons appear; what place and things are described; did the search stay within them; who executed it and when?`,
    ],
    [
      'Special places: section 97',
      `A District Magistrate, Sub-divisional Magistrate or first class Magistrate, upon information and after necessary inquiry, having reason to believe that a place is used for deposit or sale of stolen property, or for deposit, sale or production of an objectionable article covered by the section, may by warrant authorise a police officer above the rank of constable to enter, search and take possession.

Read the list of objectionable articles in the section and the officer's further powers.

Audit: rank of the officer; information and inquiry recorded; place described; articles within the section; report afterwards.`,
    ],
    [
      'Confined persons: sections 100 and 101',
      `Section 100: a District, Sub-divisional or first class Magistrate who has reason to believe a person is confined in circumstances amounting to an offence may issue a search warrant; the person, if found, is taken immediately before a Magistrate who makes a proper order.

Section 101: on a complaint on oath of the abduction or unlawful detention of a woman or female child for an unlawful purpose, such a Magistrate may order her immediate restoration to liberty or to the person having lawful charge, and may enforce it.

These are urgent remedies. Draft the sworn facts precisely: who, where, since when, and why the confinement is unlawful. A High Court habeas corpus petition is a separate route; see AC30.`,
    ],
    [
      'Entry, persons present and women: section 103',
      `Section 103(1) and (2): a person in charge of a closed place liable to search must allow entry and reasonable facilities on demand and production of the warrant; otherwise the officer may proceed under section 44(2).

Section 103(3): a person in or about the place reasonably suspected of concealing an article may be searched; a woman must be searched by another woman with strict regard to decency.

Audit: warrant shown; how entry was made; who was searched and by whom; time of start and end.

Read the remaining sub-sections on the occupant's right to attend and to receive a copy of the list.`,
    ],
    [
      'Independent witnesses: section 103(4) and (5)',
      `Before searching, the officer must call two or more independent and respectable inhabitants of the locality, or of another locality if none is available or willing, to attend and witness, and may order them in writing. The search is made in their presence and a list of things seized and places found is prepared; read sub-section (5) for signature.

Questions: who were the witnesses; how were they chosen; are they regular police witnesses; did they see the recovery from the place stated; did they sign at the spot; if none joined, what effort and reasons are recorded?

Absence of independent witnesses is a matter of weight and circumstances; do not overstate it.`,
    ],
    [
      'Audio-video recording: section 105',
      `The process of searching a place or taking possession of property under the Chapter or section 185, including preparing and signing the seizure list, shall be recorded by audio-video electronic means, preferably a mobile phone, and the officer must without delay forward the recording to the District Magistrate, Sub-divisional Magistrate or first class Judicial Magistrate.

Audit: was there a recording; does it start before entry and cover the list and signatures; which device; when was it forwarded and received; is the file unaltered; is the required electronic certificate on record?

Apply for a copy and compare times, persons and places with the written memo.`,
    ],
    [
      'Police search without warrant: section 185',
      `An officer in charge, or an investigating officer, with reasonable grounds to believe that something necessary for the investigation may be found within the station limits and cannot otherwise be obtained without undue delay, may search after recording the grounds of belief in the case diary and specifying, so far as possible, the thing sought.

The officer should search personally if practicable, and the search must be recorded audio-visually. A subordinate may be sent only after reasons are recorded and with a written order specifying the place and thing.

Read the later sub-sections on sending records to the Magistrate and supplying copies to the owner or occupier.`,
    ],
    [
      'Searches outside the station: sections 104 and 186',
      `Section 186: an officer in charge, or an investigating officer not below sub-inspector, may require another station to search within its limits; the thing found is forwarded to the requesting officer. Read the sub-sections that permit a direct search where delay would risk loss of evidence, with their notice requirements.

Section 104: things found in executing a Court warrant outside the issuing Court's jurisdiction are taken with the list before that Court, or before the nearer Magistrate, as the section provides.

Audit: jurisdiction of each officer; the written requisition; the handover entries; and continuity of the property from place to Court.`,
    ],
    [
      'Police seizure of property: section 106',
      `Section 106(1): a police officer may seize property alleged or suspected to be stolen, or found in circumstances creating suspicion of an offence.

A subordinate reports to the officer in charge, and every officer forthwith reports the seizure to the jurisdictional Magistrate. Where property cannot conveniently be brought to Court, or retention is unnecessary, it may be given to a person on a bond to produce it and obey orders. Perishable property of small value with no known claimant may be sold under the stated conditions.

Audit: basis of suspicion; report to the Magistrate and its date; present custody; and any release sought under sections 497 or 503.`,
    ],
    [
      'Bank accounts and frozen property',
      `When an account or asset is frozen, ask in writing for: the order or communication; the provision relied on; the case number; the amount; the date of report to the Magistrate; and the link alleged between the money and the offence.

Then consider an application for release or partial operation, with statements showing source of funds, business need and an offer of security.

Whether section 106 or section 107 applies to a particular freeze can be disputed. Research current authority of the Supreme Court and the Punjab and Haryana High Court before asserting either position.`,
    ],
    [
      'Attachment of proceeds of crime: section 107',
      `Section 107(1): an investigating officer with reason to believe property is derived directly or indirectly from criminal activity or an offence may, with the approval of the Superintendent or Commissioner of Police, apply to the competent Court or Magistrate for attachment.

Section 107(2): where there are reasons to believe the properties are proceeds of crime, notice is issued to show cause within fourteen days. Section 107(3): a copy goes to a person holding property on the other's behalf.

Section 107(4): attachment may follow after considering the explanation and hearing; a proviso allows an ex parte order on default.

Diary the fourteen days at once.`,
    ],
    [
      'Answering an attachment notice',
      `Prepare a property-wise schedule: description; date and mode of acquisition; price; source of funds with documents; present holder; encumbrances; and why it is not derived from the alleged offence.

Raise: absence of police approval; no reasons to believe; property acquired before the alleged offence; third-party ownership; disproportion between the alleged gain and the property; and hardship.

Section 107(5) allows an ex parte interim attachment or seizure where notice would defeat its object. Under section 107(6), property found to be proceeds of crime is directed to be distributed rateably, through the District Magistrate, to persons affected by the crime. Read the remaining sub-sections and the available remedy before advising.`,
    ],
    [
      'Chain of custody worksheet',
      `For each exhibit write: seized from whom and where; by whom; time; memo number; seal and specimen impression; witnesses; recording file; malkhana entry; every movement with date and person; laboratory receipt with seal condition; report; and production in Court.

A gap is a question, not yet a conclusion. Ask whether tampering was possible and whether other evidence closes the gap.

For electronic items add hash values, imaging details and the certificate under section 63 of the Bharatiya Sakshya Adhiniyam, 2023.`,
    ],
    [
      'Release of property',
      `Seized property need not wait for the end of trial. Section 497 BNSS deals with custody and disposal pending inquiry or trial, and section 503 with procedure on seizure by police where the property is not produced before a criminal court.

An application should show: identity of the property; proof of ownership or right to possession; need and risk of decay or loss of value; photographs; and willingness to give a bond and produce it.

See the Module 5 lessons on superdari and malkhana practice, and check special-statute restrictions before applying.`,
    ],
    [
      'Cross-examination of the searching officer',
      `Put one fact at a time: "You recorded no grounds in the case diary before leaving." "The station is within a few minutes of the house." "No warrant was applied for." "Both witnesses have appeared for your station before." "The recording begins after the article was already on the table." "The memo bears no time." "The report to the Magistrate was sent later." "The seal stayed with a member of the raiding party."

Do not ask why. Ask only where the document or earlier statement already fixes the answer, and save the conclusion for argument.`,
    ],
    [
      'Arguments on consequences',
      `Defence: the power relied on did not exist or its conditions are not shown; the safeguards on witnesses and recording were ignored without reason; the lapses together make the recovery doubtful; where a special statute makes a step mandatory, rely on it specifically.

Prosecution: the conditions are met and recorded; any lapse is explained; no prejudice or possibility of tampering is shown; other evidence independently supports the recovery.

Both: tie each point to an exhibit and witness number, and say exactly what you ask: exclusion, reduced weight, release of property, or a direction.`,
    ],
    [
      'Fictional practice file',
      `All names and facts are invented.

Police at Sangrur, investigating cheating, enter Neeraj's shop in the afternoon without warrant, take a laptop, two phones and cash, and ask his bank to stop all debits. The memo cites no section, has two witnesses who are police drivers, and the recording is four minutes long.

Work through: sections 94, 105, 106, 107 and 185; what is missing; the applications for copies, release of the devices and operation of the account; and Neeraj's duty to preserve data.

Draft three prayers in order of urgency.`,
    ],
    [
      'Audit checklist on one page',
      `Power identified. Officer competent. Grounds recorded before action. Warrant or order within its terms. Witnesses independent, or reasons recorded. Women searched by women. Audio-video recording made and forwarded. List signed; copy supplied. Seizure reported to Magistrate. Seal and custody continuous. Electronic certificate available. Attachment approval, notice and hearing. Release remedy considered. Deadlines diaried.

Mark each as shown, not shown or not applicable, with the page number. "Not shown" means you have not found it, not that it did not happen; call for the record before asserting absence.`,
    ],
    [
      'ਪੰਜਾਬੀ ਸਾਰ (Punjabi summary)',
      `ਇਹ ਸਾਰ ਸਿੱਖਣ ਲਈ ਖਰੜਾ ਹੈ ਅਤੇ ਕਾਨੂੰਨੀ ਜਾਂਚ ਅਜੇ ਬਾਕੀ ਹੈ.

ਹਰ ਤਲਾਸ਼ੀ ਜਾਂ ਜ਼ਬਤੀ ਲਈ ਪੁੱਛੋ: ਕਿਸ ਧਾਰਾ ਅਧੀਨ ਹੋਈ?

ਗਵਾਹ (BNSS ਧਾਰਾ 103): ਇਲਾਕੇ ਦੇ ਦੋ ਜਾਂ ਵੱਧ ਨਿਰਪੱਖ ਵਿਅਕਤੀ.

ਵੀਡੀਓ ਰਿਕਾਰਡਿੰਗ (ਧਾਰਾ 105): ਤਲਾਸ਼ੀ ਅਤੇ ਜ਼ਬਤੀ ਦੀ ਰਿਕਾਰਡਿੰਗ ਕਰ ਕੇ ਮੈਜਿਸਟ੍ਰੇਟ ਨੂੰ ਭੇਜਣੀ ਲਾਜ਼ਮੀ ਹੈ.

ਕੁਰਕੀ (ਧਾਰਾ 107): ਜੁਰਮ ਦੀ ਕਮਾਈ ਵਾਲੀ ਜਾਇਦਾਦ ਲਈ ਅਦਾਲਤ ਦਾ ਨੋਟਿਸ; ਜਵਾਬ ਲਈ 14 ਦਿਨ.

ਹਰ ਕਮੀ ਨਾਲ ਸਬੂਤ ਆਪਣੇ-ਆਪ ਰੱਦ ਨਹੀਂ ਹੁੰਦਾ.`,
    ],
    [
      'Self-test with answers',
      `1. May an officer demand a phone by written electronic order? Answer: section 94 covers documents, communication devices and written orders in electronic form.

2. How many independent witnesses does section 103(4) require? Answer: two or more.

3. Is audio-video recording required for a search under section 185? Answer: yes.

4. Whose approval is needed to apply for attachment under section 107? Answer: the Superintendent or Commissioner of Police.

5. Time to show cause under section 107(2)? Answer: fourteen days.

6. A seizure is not reported to the Magistrate. Is it automatically void? Answer: do not assume so; raise the breach of section 106 and research the consequence.`,
    ],
    [
      'Verification checklist and research still needed',
      `Checked against the official Gazette text: BNSS sections 94 to 97, 100, 101, 103 to 107, 185 and 186 as described.

To be read in full before use: the later sub-sections of 96, 97, 103, 106, 107, 185 and 186; sections 95, 497 and 503.

Also required: special-statute search rules; Punjab police rules and notifications; case law on non-compliance, account freezing and compelled access to devices; old CrPC numbers; legal and native-language review.`,
    ],
  ],
});
