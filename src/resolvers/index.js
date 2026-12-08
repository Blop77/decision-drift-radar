import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { toIssueSummary } from './normalize';
import { analyze, readIssueRecord, resolveFindingForIssue, safeError, scanIssue, scanProject, validProjectKey } from './scan';
import { SAMPLE_DRIFT_HISTORY, SAMPLE_GRAPH, SAMPLE_PROJECT_KEY, sampleIssues, sampleSources } from './sample-data';
import { aiJobStatus, attachAiConflicts, autoAiEnabled, draftNoteWithAi, findWithAi, maybeStartAutoAiJob, setAutoAiEnabled, startAiJob } from './ai';

import { confirmRovoDraft, loadRovoDraft } from './rovo-drafts';
import { lastVisit, radarHistory, resolveAfterFix, saveVisit, trackScan } from './drift';
import { planWordingFix, WORDING_FIX_PROBLEMS } from './wording-fix';
import { extractChange } from '../domain/matchIssues';
import { addLinkedPage, listLinkedPages, removeLinkedPage } from './linked-pages';
import {
  canManageDriftNotifications, driftNotificationsEnabled, setDriftNotificationsEnabled
} from './notifications';
import {
  attachReviewState, canAccessProject, canChangeReviews, composeNote, NO_REVIEW_PERMISSION, defaultNoteText, MAX_NOTE_LENGTH, noteProblem, postNote, presentReview,
  reviewerHash, reviewKey, sourceSharing,
  validReviewTarget
} from './notes';
import { GENERIC_NOTE, noteComment } from './normalize';
import { createHash } from 'node:crypto';

/** Each affected issue the AI judged to contradict a decision: candidate id, issue key, phrase and reasons. */
const aiConflictsOf = (candidates) => candidates.flatMap((c) => c.affectedIssues.filter((a) => a.aiConflict).map((a) => ({ candidateId: c.id, issueKey: a.issueKey, phrase: a.aiConflict.phrase, reasons: a.reasons })));

const resolver = new Resolver();

const REVIEW_CHOICES = new Set(['relevant', 'dismissed']);

const NO_PROJECT_ACCESS = 'You do not have access to this Jira project, so you cannot review its findings.';

const pageList = (pages) => pages.map(({ id, title, url, via }) => ({ id, title, url, ...(via ? { via } : {}) }));

const NO_NOTIFICATION_PERMISSION = 'Only people with Administer projects permission can change drift notifications.';

resolver.define('getDriftNotificationSetting', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!context?.accountId || !validProjectKey(projectKey)) return { ok: false };
  try {
    if (!(await canManageDriftNotifications(projectKey))) return { ok: true, canManage: false };
    return { ok: true, canManage: true, enabled: await driftNotificationsEnabled(projectKey) };
  } catch {
    return { ok: false };
  }
});

resolver.define('setDriftNotificationSetting', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  const enabled = payload?.enabled;
  if (!context?.accountId || !validProjectKey(projectKey) || typeof enabled !== 'boolean') {
    return { ok: false, error: 'The drift notification setting is invalid. Refresh the page and try again.' };
  }
  try {
    if (!(await canManageDriftNotifications(projectKey))) return { ok: false, error: NO_NOTIFICATION_PERMISSION };
    await setDriftNotificationsEnabled(projectKey, enabled);
    return { ok: true, enabled };
  } catch {
    return { ok: false, error: 'Could not save the drift notification setting. Try again.' };
  }
});

const NO_AUTO_AI_PERMISSION = 'Only people with Administer projects permission can change the automatic AI pass.';

resolver.define('getAutoAiSetting', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!context?.accountId || !validProjectKey(projectKey)) return { ok: false };
  try {
    if (!(await canManageDriftNotifications(projectKey))) return { ok: true, canManage: false, enabled: await autoAiEnabled(projectKey) };
    return { ok: true, canManage: true, enabled: await autoAiEnabled(projectKey) };
  } catch {
    return { ok: false };
  }
});

resolver.define('setAutoAiSetting', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  const enabled = payload?.enabled;
  if (!context?.accountId || !validProjectKey(projectKey) || typeof enabled !== 'boolean') {
    return { ok: false, error: 'The automatic AI pass setting is invalid. Refresh the page and try again.' };
  }
  try {
    if (!(await canManageDriftNotifications(projectKey))) return { ok: false, error: NO_AUTO_AI_PERMISSION };
    await setAutoAiEnabled(projectKey, enabled);
    return { ok: true, enabled };
  } catch {
    return { ok: false, error: 'Could not save the automatic AI pass setting. Try again.' };
  }
});

const NO_LINK_PERMISSION = 'Pages added by link are scanned for everyone in this project, so adding or removing one needs permission to add comments or edit issues here.';

resolver.define('getLinkedPages', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!context?.accountId || !validProjectKey(projectKey)) return { ok: false };
  try {
    const [listed, canEdit] = await Promise.all([listLinkedPages(projectKey), canChangeReviews(projectKey)]);
    return { ok: true, ...listed, canEdit };
  } catch (error) {
    console.warn(`Decision Drift Radar getLinkedPages failed: ${projectKey}, ${error?.name ?? 'Error'}${error?.code ? ` ${error.code}` : ''}`);
    return { ok: false };
  }
});

resolver.define('addLinkedPage', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!context?.accountId || !validProjectKey(projectKey)) return { ok: false, error: 'Choose a project first.' };
  try {
    if (!(await canChangeReviews(projectKey))) return { ok: false, error: NO_LINK_PERMISSION };
    return await addLinkedPage(projectKey, String(payload?.link ?? '').slice(0, 2000));
  } catch (error) {
    console.warn(`Decision Drift Radar addLinkedPage failed: ${projectKey}, ${error?.name ?? 'Error'}${error?.code ? ` ${error.code}` : ''}`);
    return { ok: false, error: 'Could not add the page. Try again.' };
  }
});

resolver.define('removeLinkedPage', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!context?.accountId || !validProjectKey(projectKey)) return { ok: false, error: 'Choose a project first.' };
  try {
    if (!(await canChangeReviews(projectKey))) return { ok: false, error: NO_LINK_PERMISSION };
    return await removeLinkedPage(projectKey, payload?.pageId);
  } catch (error) {
    console.warn(`Decision Drift Radar removeLinkedPage failed: ${projectKey}, ${error?.name ?? 'Error'}${error?.code ? ` ${error.code}` : ''}`);
    return { ok: false, error: 'Could not remove the page. Try again.' };
  }
});

resolver.define('getProjectRadar', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!validProjectKey(projectKey)) {
    return { ok: false, error: 'Choose a Jira project, or enter a valid project key such as MC.' };
  }

  try {
    const scanned = await scanProject(projectKey, { cloudId: context?.cloudId });
    if (!scanned.ok) return { ok: false, error: scanned.error };
    const { rawIssues, pages, warnings, candidates: extractedCandidates, notice, graph } = scanned;
    const { candidates: reviewed, reviewWarning } = await attachReviewState(projectKey, [...extractedCandidates, ...scanned.aiCandidates], context?.accountId);
    const previousVisitAt = await lastVisit(context?.accountId, projectKey);
    const tracked = await trackScan(projectKey, {
      candidates: reviewed,
      issueRecords: scanned.issueRecords,
      previousVisitAt,
      observedAt: scanned.readAt,
      confirmIssue: (issueKey) => readIssueRecord(issueKey, projectKey)
    });
    await saveVisit(context?.accountId, projectKey);
    const candidates = tracked.candidates.slice(0, extractedCandidates.length);
    const aiCandidates = tracked.candidates.slice(extractedCandidates.length);
    // Opt-in: a project admin can have the AI pass run after a person's scan, at most once a day.
    const aiAuto = await maybeStartAutoAiJob({ projectKey, sources: scanned.sources, known: [...extractedCandidates, ...scanned.aiCandidates], issues: scanned.issueRecords });

    return {
      ok: true,
      projectKey,
      issues: rawIssues.map(toIssueSummary),
      pages: pageList(pages),
      candidates,
      notice,
      reviewWarning,
      warnings,
      graph,
      aiCandidates,
      aiSavedAt: aiCandidates.length > 0 ? scanned.aiSavedAt : null,
      radar: tracked.summary,
      history: tracked.history,
      radarWarning: tracked.radarWarning,
      coverage: scanned.coverage,
      linkedHidden: scanned.linkedHidden ?? 0,
      previousVisitAt,
      aiAutoStarted: aiAuto.started
    };
  } catch (error) {
    console.error('Decision Drift Radar project scan failed', error);
    return { ok: false, error: 'Could not reach Atlassian. Refresh and try again.' };
  }
});

resolver.define('getIssueDecisionContext', async ({ payload, context }) => {
  const issueKey = String(payload?.issueKey ?? '').trim().toUpperCase();
  const match = issueKey.match(/^([A-Z][A-Z0-9_]{1,9})-\d+$/);
  if (!match) return { ok: false, error: 'Could not identify this Jira issue.' };
  const projectKey = match[1];

  try {
    const scanned = await scanIssue(issueKey, projectKey, { cloudId: context?.cloudId });
    if (!scanned.ok) return { ok: false, error: scanned.error };
    const { warnings, candidates: forIssue, notice, graph } = scanned;
    const { candidates: reviewed, reviewWarning } = await attachReviewState(projectKey, [...forIssue, ...scanned.aiCandidates], context?.accountId);
    const tracked = await trackScan(projectKey, { candidates: reviewed, issueRecords: scanned.issueRecords, observedAt: scanned.readAt });

    return {
      ok: true, issueKey, candidates: tracked.candidates, notice, reviewWarning, warnings, graph,
      radarWarning: tracked.radarWarning
    };
  } catch (error) {
    console.error('Decision Drift Radar issue context failed', error);
    return { ok: false, error: 'Could not load decision context for this issue.' };
  }
});

async function canReviewFinding({ projectKey, candidateId, issueKey, cloudId }) {
  if (!(await canAccessProject(projectKey))) return { ok: false, error: NO_PROJECT_ACCESS };
  const onIssue = Boolean(issueKey) && new RegExp(`^${projectKey}-\\d+$`).test(issueKey);
  if (!(await canChangeReviews(projectKey, onIssue ? issueKey : null))) return { ok: false, error: NO_REVIEW_PERMISSION };
  if (onIssue) {
    return resolveFindingForIssue({ projectKey, candidateId, issueKey, cloudId });
  }
  const project = await scanProject(projectKey, { cloudId });
  if (!project.ok) return project;
  return [...project.candidates, ...project.aiCandidates].some((candidate) => candidate.id === candidateId)
    ? { ok: true }
    : { ok: false, error: 'This finding is no longer visible to you. Refresh the scan and try again.' };
}

resolver.define('reviewDecision', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  const candidateId = String(payload?.candidateId ?? '').trim();
  const choice = String(payload?.choice ?? '').trim();
  if (!validReviewTarget(projectKey, candidateId) || !REVIEW_CHOICES.has(choice)) {
    return { ok: false, error: 'This review action is invalid. Refresh the project scan and try again.' };
  }
  if (!context?.accountId) {
    return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  }

  try {
    const finding = await canReviewFinding({ projectKey, candidateId, issueKey: payload?.issueKey, cloudId: context.cloudId });
    if (!finding.ok) return finding;
    const review = {
      status: choice,
      reviewedAt: new Date().toISOString(),
      reviewer: reviewerHash(context.accountId)
    };
    await kvs.set(reviewKey(projectKey, candidateId), review);
    return { ok: true, review: presentReview(review, context.accountId) };
  } catch (error) {
    console.error('Decision Drift Radar review update failed', error);
    return { ok: false, error: 'Could not save this review. Check app permissions and try again.' };
  }
});

resolver.define('clearDecisionReview', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  const candidateId = String(payload?.candidateId ?? '').trim();
  if (!validReviewTarget(projectKey, candidateId)) {
    return { ok: false, error: 'This review action is invalid. Refresh the project scan and try again.' };
  }
  if (!context?.accountId) {
    return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  }
  try {
    const finding = await canReviewFinding({ projectKey, candidateId, issueKey: payload?.issueKey, cloudId: context.cloudId });
    if (!finding.ok) return finding;
    await kvs.delete(reviewKey(projectKey, candidateId));
    return { ok: true };
  } catch (error) {
    console.error('Decision Drift Radar review reset failed', error);
    return { ok: false, error: 'Could not reset this review. Check app permissions and try again.' };
  }
});

/** The parts of a composed comment the person sees before posting. */
const previewOf = (composed) => ({
  mode: composed.mode,
  text: composed.text,
  digest: composed.digest,
  explanation: composed.explanation,
  note: composed.note
});

function noteRequest(payload) {
  return {
    projectKey: String(payload?.projectKey ?? '').trim().toUpperCase(),
    candidateId: String(payload?.candidateId ?? '').trim(),
    issueKey: String(payload?.issueKey ?? '').trim().toUpperCase(),
    note: String(payload?.note ?? '').trim(),
    digest: String(payload?.digest ?? '').trim()
  };
}

/**
 * The exact comment the app would post for a finding and issue, built by the server with the
 * person's current access. When the app cannot establish that everyone who can see the issue may
 * also see the source, the comment is a fixed follow-up that ignores the supplied note.
 */
resolver.define('previewDecisionNote', async ({ payload, context }) => {
  const request = noteRequest(payload);
  const invalid = noteProblem({ ...request, mode: 'generic' });
  if (invalid) return { ok: false, error: invalid };
  try {
    const finding = await resolveFindingForIssue({ ...request, cloudId: context?.cloudId });
    if (!finding.ok) return finding;
    const composed = await composeNote({
      candidate: finding.candidate,
      projectKey: request.projectKey,
      note: request.note || defaultNoteText(finding.candidate),
      siteUrl: context?.siteUrl
    });
    const problem = noteProblem({ ...request, ...composed });
    if (problem) return { ok: false, error: problem };
    return { ok: true, ...previewOf(composed) };
  } catch (error) {
    console.error('Decision Drift Radar note preview failed', error?.name ?? 'error');
    return { ok: false, error: 'Could not prepare the comment preview. Try again.' };
  }
});

/**
 * Posts one reviewed note as a comment, as the signed-in user.
 * Requires a finding already marked relevant and the digest of the preview the person confirmed;
 * the server rebuilds the comment and posts only if it is still exactly what was previewed.
 * Records the comment so it is not posted twice.
 */
resolver.define('applyDecisionNote', async ({ payload, context }) => {
  const request = noteRequest(payload);
  const invalid = noteProblem({ ...request, mode: 'generic' });
  if (invalid) return { ok: false, error: invalid };
  if (!context?.accountId) {
    return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  }

  try {
    const review = await kvs.get(reviewKey(request.projectKey, request.candidateId));
    if (review?.status !== 'relevant') {
      return { ok: false, error: 'Mark this finding relevant before adding a note to Jira.' };
    }
    const finding = await resolveFindingForIssue({ ...request, cloudId: context.cloudId });
    if (!finding.ok) return finding;
    const composed = await composeNote({ candidate: finding.candidate, projectKey: request.projectKey, note: request.note, siteUrl: context.siteUrl });
    const problem = noteProblem({ ...request, ...composed });
    if (problem) return { ok: false, error: problem };
    if (!request.digest || request.digest !== composed.digest) {
      return {
        ok: false,
        error: 'The comment changed since you previewed it, so nothing was posted. Check the new preview before posting.',
        preview: previewOf(composed)
      };
    }
    return await postNote({ ...request, body: composed.body });
  } catch (error) {
    console.error('Decision Drift Radar note failed', error?.name ?? 'error');
    return { ok: false, error: 'Could not add the note. Check the issue before trying again, in case the comment was posted.' };
  }
});

/**
 * The comment a sample finding would get, built from the bundled sample only. Reads and writes
 * nothing on the site: no review is saved and nothing is posted. Uses the same sharing rule as a
 * real project: a sample Jira comment can be quoted, a sample Confluence page cannot.
 */
resolver.define('previewSampleNote', async ({ payload }) => {
  const candidateId = String(payload?.candidateId ?? '');
  const issueKey = String(payload?.issueKey ?? '').toUpperCase();
  const { candidates } = analyze(sampleSources, sampleIssues);
  const candidate = candidates.find((c) => c.id === candidateId);
  if (!candidate || !candidate.affectedIssues.some((a) => a.issueKey === issueKey)) {
    return { ok: false, error: 'This sample finding does not point at that issue.' };
  }
  const quoted = candidate.source.type === 'jira_comment' || candidate.source.type === 'jira_issue';
  const mode = quoted ? 'quoted' : 'generic';
  const note = quoted ? String(payload?.note ?? '').trim() || defaultNoteText(candidate) : GENERIC_NOTE;
  const { text } = noteComment({ mode, note, quote: candidate.evidence.quote, sourceTitle: candidate.source.title, sourceUrl: null });
  return {
    ok: true,
    sample: true,
    mode,
    text,
    digest: createHash('sha256').update(text).digest('hex').slice(0, 32),
    note,
    explanation: quoted
      ? 'Sample only: this decision comes from a Jira comment in the same project, so on a real project the comment can quote it.'
      : 'Sample only: this decision comes from a Confluence page, so on a real project the app posts this fixed follow-up instead of quoting, naming or linking the page.'
  };
});

function panelDraftContext(payload, context) {
  const issueKey = String(payload?.issueKey ?? '').trim().toUpperCase();
  if (!context?.accountId || !/^[A-Z][A-Z0-9_]{1,9}-\d+$/.test(issueKey)) return null;
  return { accountId: context.accountId, issueKey, siteUrl: context.siteUrl, cloudId: context.cloudId };
}

resolver.define('getRovoDraft', async ({ payload, context }) => {
  const input = panelDraftContext(payload, context);
  if (!input) return { ok: false, error: 'Could not identify the user or Jira issue.' };
  try {
    return await loadRovoDraft(input);
  } catch {
    return { ok: false, error: 'Could not load the draft. Refresh the issue panel and try again.' };
  }
});

resolver.define('postRovoDraft', async ({ payload, context }) => {
  const input = panelDraftContext(payload, context);
  const id = String(payload?.draftId ?? '');
  const digest = String(payload?.digest ?? '');
  if (!input || !/^[a-f0-9-]{36}$/.test(id)) return { ok: false, error: 'Could not identify this draft. Reload the panel and try again.' };
  try {
    return await confirmRovoDraft(input, id, digest);
  } catch {
    return { ok: false, error: 'Could not verify that the note posted. Check the issue before trying again.' };
  }
});

// ---------------------------------------------------------------------------
// "Use the decided wording": replace the wording a decision replaced, after a preview
// ---------------------------------------------------------------------------

function fixRequest(payload) {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  const candidateId = String(payload?.candidateId ?? '').trim();
  const issueKey = String(payload?.issueKey ?? '').trim().toUpperCase();
  const valid = validReviewTarget(projectKey, candidateId) && new RegExp(`^${projectKey}-\\d+$`).test(issueKey);
  return { projectKey, candidateId, issueKey, digest: String(payload?.digest ?? '').trim(), valid };
}

/**
 * The exact edit for one drifting issue, built with the person's current access: the finding must
 * still point at the issue with outdated wording, the decision must name its new wording, and its
 * source must be one the app may quote on this issue (the new wording comes from it).
 */
async function planFix(request, cloudId) {
  const finding = await resolveFindingForIssue({ ...request, cloudId });
  if (!finding.ok) return finding;
  const affected = finding.candidate.affectedIssues.find((a) => a.issueKey === request.issueKey);
  if (affected?.wordingStatus !== 'outdated') {
    return { ok: false, error: WORDING_FIX_PROBLEMS['already-fixed'] };
  }
  const change = extractChange(finding.candidate.summary ?? '');
  if (!change?.from || !change.to) return { ok: false, error: WORDING_FIX_PROBLEMS['no-replacement'] };
  // The new wording comes from the decision's source. When the app can't establish that everyone who
  // can see this issue may read that source, the person must confirm the wording can be shared.
  const sharing = await sourceSharing(finding.candidate, request.projectKey);
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${request.issueKey}?fields=summary,description,project`);
  if (!response.ok) return { ok: false, error: safeError(response.status, 'Jira issue lookup') };
  const raw = await response.json();
  if (raw.key !== request.issueKey) return { ok: false, error: `${request.issueKey} has moved to ${raw.key}. Open ${raw.key} instead.` };
  const plan = planWordingFix(raw.fields, change.from, change.to);
  if (!plan.ok) return { ok: false, error: WORDING_FIX_PROBLEMS[plan.reason] };
  return { ok: true, plan, needsSharingConfirmation: !sharing.quoted };
}

const fixPreview = (request, { plan, needsSharingConfirmation }) => ({
  issueKey: request.issueKey,
  from: plan.from,
  to: plan.to,
  changes: plan.changes,
  digest: plan.digest,
  needsSharingConfirmation,
  ...(needsSharingConfirmation
    ? { sharingNotice: `The new wording comes from a source the app can't check everyone who sees ${request.issueKey} may read. Apply it only if that wording can be shared with them.` }
    : {})
});

resolver.define('previewWordingFix', async ({ payload, context }) => {
  const request = fixRequest(payload);
  if (!request.valid) return { ok: false, error: 'This fix request is invalid. Refresh and try again.' };
  if (!context?.accountId) return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  try {
    const planned = await planFix(request, context.cloudId);
    if (!planned.ok) return planned;
    return { ok: true, preview: fixPreview(request, planned) };
  } catch (error) {
    console.error('Decision Drift Radar wording fix preview failed', error?.name ?? 'error');
    return { ok: false, error: 'Could not prepare the change. Try again.' };
  }
});

/**
 * Applies a previewed fix as the signed-in person. The server plans the edit again and applies it
 * only if it is still exactly what was previewed; Jira checks the person may edit the issue.
 * Marks the finding relevant (the person reviewed it) and resolves the drift.
 */
resolver.define('applyWordingFix', async ({ payload, context }) => {
  const request = fixRequest(payload);
  if (!request.valid || !request.digest) return { ok: false, error: 'This fix request is invalid. Refresh and try again.' };
  if (!context?.accountId) return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  try {
    if (!(await canChangeReviews(request.projectKey, request.issueKey))) return { ok: false, error: NO_REVIEW_PERMISSION };
    const planned = await planFix(request, context.cloudId);
    if (!planned.ok) return planned;
    const { plan } = planned;
    if (plan.digest !== request.digest) {
      return {
        ok: false,
        error: 'The issue changed since you previewed this, so nothing was changed. Check the new preview.',
        preview: fixPreview(request, planned)
      };
    }
    if (planned.needsSharingConfirmation && payload?.confirmSharing !== true) {
      return { ok: false, error: 'Confirm that the new wording can be shared with everyone who can see this issue.', preview: fixPreview(request, planned) };
    }
    const observedAt = new Date().toISOString();
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${request.issueKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: plan.update })
    });
    if (response.status === 403 || response.status === 401) {
      return { ok: false, error: `You don't have permission to edit ${request.issueKey}. Nothing was changed.` };
    }
    if (!response.ok) return { ok: false, error: safeError(response.status, 'Jira issue update') };

    const review = { status: 'relevant', reviewedAt: observedAt, reviewer: reviewerHash(context.accountId) };
    await kvs.set(reviewKey(request.projectKey, request.candidateId), review).catch(() => {});
    let resolved = 0;
    try {
      const current = await readIssueRecord(request.issueKey, request.projectKey);
      resolved = current ? await resolveAfterFix(request.projectKey, request.issueKey, current, observedAt) : 0;
    } catch (error) {
      console.warn('Decision Drift Radar could not record the wording fix', error?.name ?? 'error');
    }
    return { ok: true, issueKey: request.issueKey, changed: plan.changes.length, resolved, fields: Object.keys(plan.update) };
  } catch (error) {
    console.error('Decision Drift Radar wording fix failed', error?.name ?? 'error');
    return { ok: false, error: `Could not confirm the change. Open ${request.issueKey} to check it before trying again.` };
  }
});

/**
 * Drafts the note for a finding and one of its issues with the AI. Changes nothing: the person
 * edits the draft and posts it with applyDecisionNote. Counts towards the site's daily AI limit.
 */
resolver.define('draftDecisionNote', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  const candidateId = String(payload?.candidateId ?? '').trim();
  const issueKey = String(payload?.issueKey ?? '').trim().toUpperCase();
  if (!validReviewTarget(projectKey, candidateId) || !new RegExp(`^${projectKey}-\\d+$`).test(issueKey)) {
    return { ok: false, error: 'This draft request is invalid. Refresh the project scan and try again.' };
  }
  if (!context?.accountId) return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  try {
    const finding = await resolveFindingForIssue({ projectKey, issueKey, candidateId, cloudId: context.cloudId });
    if (!finding.ok) return finding;
    // A drafted note quotes or paraphrases the source, so it is only offered when the comment may.
    if (!(await sourceSharing(finding.candidate, projectKey)).quoted) {
      return { ok: false, error: `This decision's source cannot be quoted on ${issueKey}, so the app posts a fixed follow-up instead and there is nothing to draft.` };
    }
    const drafted = await draftNoteWithAi(finding);
    if (!drafted.ok) return drafted;
    const suggestion = drafted.suggestion
      ? `\nSuggested change to the description: replace "${drafted.suggestion.outdated}" with "${drafted.suggestion.replacement}".`
      : '';
    return { ok: true, note: `${drafted.note}${suggestion}`.slice(0, MAX_NOTE_LENGTH), suggestion: drafted.suggestion };
  } catch (error) {
    console.error('Decision Drift Radar note draft failed', error);
    return { ok: false, error: 'The AI could not draft a note right now. You can still write it yourself.' };
  }
});

/**
 * The same analysis over a small bundled project, for sites with no decision pages yet.
 * Reads and writes nothing on the site; findings cannot be reviewed or posted.
 */
resolver.define('getSampleRadar', async () => {
  const { candidates, notice } = analyze(sampleSources, sampleIssues);
  const history = sampleHistory();
  const drifting = candidates.flatMap((c) => c.affectedIssues.filter((a) => a.wordingStatus === 'outdated').map((a) => a.issueKey));
  return {
    ok: true,
    sample: true,
    projectKey: SAMPLE_PROJECT_KEY,
    issues: sampleIssues.map((issue) => ({
      key: issue.key,
      summary: issue.title,
      status: issue.status,
      labels: issue.labels,
      url: null,
      updated: issue.updatedAt
    })),
    pages: sampleSources.filter((source) => source.type === 'confluence_page').map(({ id, title, via }) => ({ id, title, url: '', ...(via ? { via } : {}) })),
    candidates: candidates.map((candidate) => ({ ...candidate, source: { ...candidate.source, url: '' }, review: null, notes: {} })),
    notice,
    reviewWarning: null,
    warnings: [],
    graph: SAMPLE_GRAPH,
    aiCandidates: [],
    history,
    // Headline counts for the sample, from its findings and its fictional history.
    radar: {
      findings: candidates.length,
      newSinceLastVisit: 0,
      drifting: drifting.length,
      newDrifts: 0,
      resolved: history.resolved,
      issuesDrifting: new Set(drifting).size
    }
  };
});

/** The sample team's fictional drift history, dated relative to today so the chart stays current. */
function sampleHistory() {
  const now = Date.now();
  const ago = (days) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
  const drifts = SAMPLE_DRIFT_HISTORY.map((d) => (d.resolved === undefined
    ? { status: 'open', firstSeenAt: ago(d.firstSeen) }
    : { status: 'resolved', firstSeenAt: ago(d.firstSeen), resolvedAt: ago(d.resolved), resolvedBy: d.by }));
  return radarHistory([{ affectedIssues: [], resolvedIssues: drifts }], new Date(now).toISOString());
}

/**
 * Optional AI pass for a real project: rescans as the user, then starts a background job that asks
 * the model only for what the rules missed. The page polls `getAiJob` for the result.
 */
resolver.define('getAiFindings', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!validProjectKey(projectKey)) return { ok: false, error: 'Choose a Jira project first.' };
  if (!context?.accountId) return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  try {
    const scanned = await scanProject(projectKey, { cloudId: context?.cloudId });
    if (!scanned.ok) return { ok: false, error: scanned.error };
    return await startAiJob({ projectKey, sources: scanned.sources, known: [...scanned.candidates, ...scanned.aiCandidates], issues: scanned.issueRecords });
  } catch (error) {
    console.error('Decision Drift Radar AI findings failed', error);
    return { ok: false, error: 'The AI pass could not start. The rule-based findings above are unaffected.' };
  }
});

/**
 * The project's AI job. While it runs: `{ pending: true }`. When done: the project's AI findings
 * from a fresh scan as the user (so only sources they can read), with reviews, and how many are new.
 */
resolver.define('getAiJob', async ({ payload, context }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!validProjectKey(projectKey)) return { ok: false, error: 'Choose a Jira project first.' };
  if (!context?.accountId) return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  try {
    const job = await aiJobStatus(projectKey);
    if (job.state === 'running') return { ok: true, pending: true, startedAt: job.startedAt };
    if (job.state === 'failed') return { ok: false, error: job.error };
    if (job.state !== 'done') return { ok: false, error: 'No AI pass has run for this project yet.' };
    const scanned = await scanProject(projectKey, { cloudId: context?.cloudId });
    if (!scanned.ok) return { ok: false, error: scanned.error };
    const { candidates } = await attachReviewState(projectKey, scanned.aiCandidates, context?.accountId);
    const fresh = new Set(job.findingIds ?? []);
    return {
      ok: true,
      pending: false,
      candidates,
      // Rule findings' issues the AI judged to contradict a decision, checked again on this scan.
      conflicts: aiConflictsOf(scanned.candidates),
      conflictCount: job.conflictCount ?? 0,
      newCount: candidates.filter((c) => fresh.has(c.id)).length,
      rejected: job.rejected ?? 0,
      finishedAt: job.finishedAt
    };
  } catch (error) {
    console.error('Decision Drift Radar AI job status failed', error);
    return { ok: false, error: 'Could not read the AI pass status. Refresh and try again.' };
  }
});

/** The AI pass over the bundled sample project. Reads nothing from the site. */
resolver.define('getSampleAiFindings', async ({ context }) => {
  if (!context?.accountId) return { ok: false, error: 'Your Atlassian account could not be identified. Sign in and try again.' };
  try {
    const { candidates: known } = analyze(sampleSources, sampleIssues);
    const result = await findWithAi({ scopeKey: `sample-${SAMPLE_PROJECT_KEY}`, sources: sampleSources, issues: sampleIssues, known });
    if (!result.ok) return result;
    const ruleFindings = await attachAiConflicts(SAMPLE_PROJECT_KEY, known, sampleIssues, result.conflicts ?? []);
    const aiFindings = await attachAiConflicts(SAMPLE_PROJECT_KEY, result.candidates, sampleIssues, result.conflicts ?? []);
    return {
      ...result,
      conflicts: aiConflictsOf([...ruleFindings, ...aiFindings]),
      candidates: aiFindings.map((c) => ({ ...c, source: { ...c.source, url: '' }, review: null, notes: {}, ai: true }))
    };
  } catch (error) {
    console.error('Decision Drift Radar sample AI findings failed', error);
    return { ok: false, error: 'The AI pass could not complete.' };
  }
});

/** Projects the signed-in user can see, for the project picker. */
resolver.define('listProjects', async () => {
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50&orderBy=name`);
    if (!response.ok) return { ok: false, error: safeError(response.status, 'Jira project list') };
    const data = await response.json();
    const projects = (data.values ?? [])
      .filter((project) => /^[A-Z][A-Z0-9_]{1,9}$/.test(project.key ?? ''))
      .map((project) => ({ key: project.key, name: project.name ?? project.key }));
    return { ok: true, projects, more: data.isLast === false };
  } catch (error) {
    console.error('Decision Drift Radar project list failed', error);
    return { ok: false, error: 'Could not load your Jira projects.' };
  }
});

export const handler = resolver.getDefinitions();
