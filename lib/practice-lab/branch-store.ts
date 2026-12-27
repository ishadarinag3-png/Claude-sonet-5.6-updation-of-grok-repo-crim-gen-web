import type {
  DraftValidationIssue,
  HearingPreparationTask,
  MatterActionEntry,
  MatterBranchState,
  SubmittedDraftRevision,
  WorkflowOutcomeKind,
} from './matter-workflow';

/**
 * Fail-closed validation of the learner practice-branch store persisted in
 * localStorage (`clpa_p06_practice_branches_*`).
 *
 * Persisted state is runtime-derived input (shared device, extension,
 * another tab, future/older writer): it must never be cast unchecked into
 * rendering, the branch reducer or Firestore sync. parseBranchStore
 * rebuilds the store field-by-field — unknown fields are stripped, every
 * nested record is type/enum/bounds-checked, branch keys must match their
 * branchId, and prototype-polluting keys are rejected. Anything malformed
 * returns null so callers fall back to a fresh default store.
 */

export interface BranchStoreMap {
  activeBranchId: string;
  branches: Record<string, MatterBranchState>;
}

// Bound the raw persisted string before JSON.parse (as the sibling
// learner-progress / last-visited / advanced-progress parsers do): storage
// is caller-controlled, and a value beyond browser localStorage quota
// could never have been written by the app, so it is corrupt/hostile and
// must fail closed instead of forcing an unbounded parse/scan.
const MAX_RAW_CHARS = 8_000_000;
const MAX_BRANCHES = 50;
const MAX_STRING = 10_000;
const MAX_DRAFT_BODY = 200_000;
const MAX_REVISIONS = 500;
const MAX_LOG_ENTRIES = 2_000;
const MAX_LIST = 500;

const OUTCOMES: ReadonlySet<string> = new Set<WorkflowOutcomeKind>([
  'in-progress',
  'objection-raised',
  'accepted-for-hearing',
  'order-recorded',
  'referred-to-proper-forum',
  'rejected-returned',
]);

const ISSUE_CODES: ReadonlySet<string> = new Set([
  'UNFILLED_PLACEHOLDER',
  'MISSING_REQUIRED_FIELD',
  'MISSING_ANNEXURE',
  'STALE_ANNEXURE_NUMBER',
  'BROKEN_CROSS_REFERENCE',
]);

const ACTION_TYPES: ReadonlySet<string> = new Set([
  'save-draft',
  'submit-scrutiny',
  'raise-objection',
  'revise-resubmit',
  'record-referral',
  'record-rejection',
  'courtroom-decision',
  'update-task',
  'branch-reset',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeKey(key: string): boolean {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function str(value: unknown, max = MAX_STRING): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

function intIn(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : null;
}

function strList(value: unknown, maxItems = MAX_LIST): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const out: string[] = [];
  for (const item of value) {
    const s = str(item);
    if (s === null) return null;
    out.push(s);
  }
  return out;
}

function strRecord(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_LIST) return null;
  const out: Record<string, string> = {};
  for (const [key, item] of entries) {
    if (!isSafeKey(key)) return null;
    const s = str(item, MAX_DRAFT_BODY);
    if (s === null) return null;
    out[key] = s;
  }
  return out;
}

function parseIssue(value: unknown): DraftValidationIssue | null {
  if (!isRecord(value)) return null;
  const code = str(value.code, 64);
  const fieldId = str(value.fieldId);
  const message = str(value.message);
  const messagePa = str(value.messagePa);
  if (!code || !ISSUE_CODES.has(code) || fieldId === null || message === null || messagePa === null) {
    return null;
  }
  return { code: code as DraftValidationIssue['code'], fieldId, message, messagePa };
}

function parseIssues(value: unknown): DraftValidationIssue[] | null {
  if (!Array.isArray(value) || value.length > MAX_LIST) return null;
  const out: DraftValidationIssue[] = [];
  for (const item of value) {
    const issue = parseIssue(item);
    if (!issue) return null;
    out.push(issue);
  }
  return out;
}

function parseRevision(value: unknown): SubmittedDraftRevision | null {
  if (!isRecord(value)) return null;
  const revisionNumber = intIn(value.revisionNumber, 0, MAX_REVISIONS);
  const revisionLabel = str(value.revisionLabel);
  const templateId = str(value.templateId);
  const submittedAt = str(value.submittedAt);
  const fields = strRecord(value.fields);
  const bodyText = str(value.bodyText, MAX_DRAFT_BODY);
  const attachedIds = strList(value.attachedIds);
  const validationIssues = parseIssues(value.validationIssues);
  if (
    revisionNumber === null || revisionLabel === null || templateId === null ||
    submittedAt === null || fields === null || bodyText === null ||
    attachedIds === null || validationIssues === null ||
    (value.scrutinyOutcome !== 'objection-raised' && value.scrutinyOutcome !== 'accepted') ||
    !Array.isArray(value.documentIndex) || value.documentIndex.length > MAX_LIST
  ) {
    return null;
  }
  const documentIndex: SubmittedDraftRevision['documentIndex'] = [];
  for (const entry of value.documentIndex) {
    if (!isRecord(entry)) return null;
    const srNo = intIn(entry.srNo, 0, MAX_LIST);
    const annexureCode = str(entry.annexureCode);
    const title = str(entry.title);
    const entryRevisionLabel = str(entry.revisionLabel);
    const pageRangeLabel = str(entry.pageRangeLabel);
    if (
      srNo === null || annexureCode === null || title === null ||
      entryRevisionLabel === null || pageRangeLabel === null ||
      (entry.status !== 'attached' && entry.status !== 'missing-referenced')
    ) {
      return null;
    }
    documentIndex.push({
      srNo, annexureCode, title, revisionLabel: entryRevisionLabel,
      status: entry.status, pageRangeLabel,
    });
  }
  const revision: SubmittedDraftRevision = {
    revisionNumber, revisionLabel, templateId, submittedAt, fields, bodyText,
    attachedIds, documentIndex, validationIssues,
    scrutinyOutcome: value.scrutinyOutcome,
  };
  if (value.objectionSummary !== undefined) {
    const objectionSummary = str(value.objectionSummary);
    if (objectionSummary === null) return null;
    revision.objectionSummary = objectionSummary;
  }
  return revision;
}

function parseBranch(value: unknown): MatterBranchState | null {
  if (!isRecord(value)) return null;
  const matterId = str(value.matterId);
  const matterRevision = str(value.matterRevision);
  const branchId = str(value.branchId, 128);
  const branchLabel = str(value.branchLabel);
  const branchVersion = intIn(value.branchVersion, 1, 10_000);
  const lastOperationId = str(value.lastOperationId);
  const currentStepId = str(value.currentStepId);
  const custodyHolder = str(value.custodyHolder);
  const activeTemplateId = str(value.activeTemplateId);
  const draftFields = strRecord(value.draftFields);
  const draftBody = str(value.draftBody, MAX_DRAFT_BODY);
  const attachedIds = strList(value.attachedIds);
  const confirmedIssues = strList(value.confirmedIssues);
  const disputedIssues = strList(value.disputedIssues);
  const evidenceSummary = strList(value.evidenceSummary);
  const updatedAt = str(value.updatedAt);
  if (
    matterId === null || matterRevision === null || !branchId || !isSafeKey(branchId) ||
    branchLabel === null || branchVersion === null || lastOperationId === null ||
    currentStepId === null || custodyHolder === null || activeTemplateId === null ||
    draftFields === null || draftBody === null || attachedIds === null ||
    confirmedIssues === null || disputedIssues === null || evidenceSummary === null ||
    updatedAt === null ||
    typeof value.outcomeStatus !== 'string' || !OUTCOMES.has(value.outcomeStatus)
  ) {
    return null;
  }

  if (!Array.isArray(value.submittedRevisions) || value.submittedRevisions.length > MAX_REVISIONS) {
    return null;
  }
  const submittedRevisions: SubmittedDraftRevision[] = [];
  for (const item of value.submittedRevisions) {
    const revision = parseRevision(item);
    if (!revision) return null;
    submittedRevisions.push(revision);
  }

  let activeObjection: MatterBranchState['activeObjection'] = null;
  if (value.activeObjection !== null) {
    if (!isRecord(value.activeObjection)) return null;
    const o = value.activeObjection;
    const id = str(o.id);
    const raisedAt = str(o.raisedAt);
    const raisedBy = str(o.raisedBy);
    const registerEntry = str(o.registerEntry);
    const defects = parseIssues(o.defects);
    if (id === null || raisedAt === null || raisedBy === null || registerEntry === null || defects === null) {
      return null;
    }
    activeObjection = { id, raisedAt, raisedBy, registerEntry, defects };
    if (o.resolvedInRevision !== undefined) {
      const resolved = intIn(o.resolvedInRevision, 0, MAX_REVISIONS);
      if (resolved === null) return null;
      activeObjection.resolvedInRevision = resolved;
    }
  }

  const referralDestination = value.referralDestination === null ? null : str(value.referralDestination);
  const rejectionReason = value.rejectionReason === null ? null : str(value.rejectionReason);
  if (referralDestination === null && value.referralDestination !== null) return null;
  if (rejectionReason === null && value.rejectionReason !== null) return null;

  if (!Array.isArray(value.courtroomEvaluations) || value.courtroomEvaluations.length > MAX_LIST) {
    return null;
  }
  const courtroomEvaluations: MatterBranchState['courtroomEvaluations'] = [];
  for (const item of value.courtroomEvaluations) {
    if (!isRecord(item)) return null;
    const eventId = str(item.eventId);
    const scenarioRevision = str(item.scenarioRevision);
    const rubricRevision = str(item.rubricRevision);
    const selectedChoiceId = str(item.selectedChoiceId);
    const evaluatedAt = str(item.evaluatedAt);
    const recordUseFeedback = str(item.recordUseFeedback);
    const reasoningFeedback = str(item.reasoningFeedback);
    const remainingUncertainty = str(item.remainingUncertainty);
    if (
      eventId === null || scenarioRevision === null || rubricRevision === null ||
      selectedChoiceId === null || evaluatedAt === null || recordUseFeedback === null ||
      reasoningFeedback === null || remainingUncertainty === null ||
      (item.status !== 'acceptable' && item.status !== 'needs-refinement')
    ) {
      return null;
    }
    courtroomEvaluations.push({
      eventId, scenarioRevision, rubricRevision, selectedChoiceId, evaluatedAt,
      recordUseFeedback, reasoningFeedback, remainingUncertainty, status: item.status,
    });
  }

  let latestOrder: MatterBranchState['latestOrder'] = null;
  if (value.latestOrder !== null) {
    if (!isRecord(value.latestOrder)) return null;
    const o = value.latestOrder;
    const orderId = str(o.orderId);
    const orderReference = str(o.orderReference);
    const eventId = str(o.eventId);
    const scenarioRevision = str(o.scenarioRevision);
    const rubricRevision = str(o.rubricRevision);
    const issuedAt = str(o.issuedAt);
    const presidingForum = str(o.presidingForum);
    const orderSummary = str(o.orderSummary);
    const orderSummaryPa = str(o.orderSummaryPa);
    const nextHearingDate = o.nextHearingDate === null ? null : str(o.nextHearingDate);
    if (
      orderId === null || orderReference === null || eventId === null ||
      scenarioRevision === null || rubricRevision === null || issuedAt === null ||
      presidingForum === null || orderSummary === null || orderSummaryPa === null ||
      (nextHearingDate === null && o.nextHearingDate !== null) ||
      (o.communicationStatus !== 'recorded-in-zimni' &&
        o.communicationStatus !== 'copy-applied' &&
        o.communicationStatus !== 'communicated') ||
      (o.complianceStatus !== 'pending' &&
        o.complianceStatus !== 'in-progress' &&
        o.complianceStatus !== 'verified')
    ) {
      return null;
    }
    latestOrder = {
      orderId, orderReference, eventId, scenarioRevision, rubricRevision, issuedAt,
      presidingForum, orderSummary, orderSummaryPa,
      communicationStatus: o.communicationStatus,
      complianceStatus: o.complianceStatus,
      nextHearingDate,
    };
  }

  if (!Array.isArray(value.tasks) || value.tasks.length > MAX_LIST) return null;
  const tasks: HearingPreparationTask[] = [];
  for (const item of value.tasks) {
    if (!isRecord(item)) return null;
    const id = str(item.id);
    const title = str(item.title);
    const titlePa = str(item.titlePa);
    const ownerRole = str(item.ownerRole);
    const supportingDocRef = str(item.supportingDocRef);
    if (
      id === null || title === null || titlePa === null || ownerRole === null ||
      supportingDocRef === null ||
      (item.status !== 'pending' && item.status !== 'in-progress' && item.status !== 'done')
    ) {
      return null;
    }
    const task: HearingPreparationTask = {
      id, title, titlePa, ownerRole, status: item.status, supportingDocRef,
    };
    if (item.derivedFromOrderId !== undefined) {
      const derived = str(item.derivedFromOrderId);
      if (derived === null) return null;
      task.derivedFromOrderId = derived;
    }
    tasks.push(task);
  }

  if (!Array.isArray(value.actionLog) || value.actionLog.length > MAX_LOG_ENTRIES) return null;
  const actionLog: MatterActionEntry[] = [];
  for (const item of value.actionLog) {
    if (!isRecord(item)) return null;
    const sequence = intIn(item.sequence, 0, MAX_LOG_ENTRIES);
    const operationId = str(item.operationId);
    const timestamp = str(item.timestamp);
    const actorRole = str(item.actorRole);
    const stepId = str(item.stepId);
    const documentRevisionLabel = str(item.documentRevisionLabel);
    const summary = str(item.summary);
    if (
      sequence === null || operationId === null || timestamp === null ||
      actorRole === null || stepId === null || documentRevisionLabel === null ||
      summary === null ||
      typeof item.actionType !== 'string' || !ACTION_TYPES.has(item.actionType) ||
      typeof item.outcome !== 'string' || !OUTCOMES.has(item.outcome)
    ) {
      return null;
    }
    actionLog.push({
      sequence, operationId, timestamp, actorRole, stepId,
      actionType: item.actionType as MatterActionEntry['actionType'],
      documentRevisionLabel, summary,
      outcome: item.outcome as WorkflowOutcomeKind,
    });
  }

  return {
    matterId, matterRevision, branchId, branchLabel, branchVersion, lastOperationId,
    currentStepId, outcomeStatus: value.outcomeStatus as WorkflowOutcomeKind,
    custodyHolder, activeTemplateId, draftFields, draftBody, attachedIds,
    submittedRevisions, activeObjection, referralDestination, rejectionReason,
    courtroomEvaluations, latestOrder, confirmedIssues, disputedIssues,
    evidenceSummary, tasks, actionLog, updatedAt,
  };
}

export function parseBranchStore(raw: unknown): BranchStoreMap | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw || raw.length > MAX_RAW_CHARS) return null;
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isRecord(value)) return null;
  const activeBranchId = str(value.activeBranchId, 128);
  if (!activeBranchId || !isSafeKey(activeBranchId) || !isRecord(value.branches)) {
    return null;
  }
  const entries = Object.entries(value.branches);
  if (entries.length === 0 || entries.length > MAX_BRANCHES) return null;
  const branches: Record<string, MatterBranchState> = {};
  for (const [key, item] of entries) {
    if (!isSafeKey(key)) return null;
    const branch = parseBranch(item);
    if (!branch || branch.branchId !== key) return null;
    branches[key] = branch;
  }
  if (!branches[activeBranchId]) return null;
  return { activeBranchId, branches };
}
