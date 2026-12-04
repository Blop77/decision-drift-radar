/**
 * Pure helpers shared by the UI Kit issue panel and the Custom UI project page, so both show
 * findings, drifts and notes the same way. No UI imports here.
 */

/**
 * Absolute link for the current site. The resolver returns Jira links as site-relative paths
 * (`/browse/MC-1`); Confluence links are already absolute. Returns null when no valid link exists.
 */
export function siteLink(siteUrl, url) {
  if (!url) return null;
  if (/^https:\/\//i.test(url)) return url;
  if (url.startsWith('/') && siteUrl) return `${String(siteUrl).replace(/\/+$/, '')}${url}`;
  return null;
}

export const KIND_GROUPS = [
  { kind: 'decision', title: 'Decisions' },
  { kind: 'open_question', title: 'Open questions' },
  { kind: 'proposal', title: 'Proposals' }
];

export const KIND_LABEL = {
  decision: { text: 'Decision', appearance: 'success' },
  open_question: { text: 'Open question', appearance: 'moved' },
  proposal: { text: 'Proposal', appearance: 'new' }
};

export const SOURCE_LABEL = {
  confluence_page: 'Confluence page',
  jira_issue: 'Jira issue',
  jira_comment: 'Jira comment'
};

export function sourceMeta(source) {
  const date = /^\d{4}-\d{2}-\d{2}/.test(source.updatedAt ?? '') ? source.updatedAt.slice(0, 10) : null;
  return [SOURCE_LABEL[source.type] ?? source.type, date, source.author].filter(Boolean).join(' · ');
}

export function sourceVia(source) {
  return source.via ? `Found through ${source.via}` : null;
}

export const MAX_NOTE_LENGTH = 2000;

/**
 * Payload for the preview and note resolvers. `digest` identifies the exact comment preview the
 * person confirmed; the server posts only if its rebuilt comment still matches it.
 */
export function notePayload(candidate, issueKey, note, digest) {
  return {
    projectKey: candidate.source.projectKey,
    candidateId: candidate.id,
    issueKey,
    note,
    ...(digest ? { digest } : {})
  };
}

/** Payload for the `draftDecisionNote` resolver. */
export function draftPayload(candidate, issueKey) {
  return { projectKey: candidate.source.projectKey, candidateId: candidate.id, issueKey };
}

/** Records a posted note on the matching candidate in a scan result. */
export function withNote(result, candidateId, issueKey, note) {
  return result && {
    ...result,
    candidates: result.candidates.map((item) => (
      item.id === candidateId ? { ...item, notes: { ...(item.notes ?? {}), [issueKey]: note } } : item
    ))
  };
}

/** The note offered for editing before it is posted. Uses only the finding's own words. */
export function defaultNote(candidate) {
  // Product names keep their capitals: "a Jira comment", "a Confluence page".
  const where = SOURCE_LABEL[candidate.source.type] ?? 'source';
  const label = candidate.kind === 'decision' ? 'A decision' : candidate.kind === 'open_question' ? 'An open question' : 'A proposal';
  return `${label} recorded in a ${where} may affect this issue: ${candidate.summary}\nPlease check whether this issue needs updating.`;
}

/** How strongly an issue is tied to the finding, in words, from the matcher's score. */
export function matchStrength(affected) {
  if (affected.wordingStatus === 'outdated') return 'Strong match: still uses the replaced wording';
  // A corrected issue can still share terms with the decision; it is no longer an active match.
  if (affected.drift?.status === 'resolved') return 'Corrected since it was found';
  if (affected.relevance >= 0.75) return 'Strong match';
  if (affected.relevance >= 0.45) return 'Possible match';
  return 'Weak match';
}

export const shortDate = (value) => (value ? new Date(value).toLocaleDateString() : '');

/** How a resolved drift was resolved, for the line under it. A scan is the fallback. */
export const RESOLVED_BY = {
  'issue-update': ' · noticed when the issue was edited',
  'radar-fix': ' · fixed with Use decided wording'
};

/** The headline status of a finding across its issues: drifting beats corrected beats nothing. */
export function driftStatus(candidate) {
  const open = (candidate.affectedIssues ?? []).filter((a) => a.drift?.status === 'open' || a.wordingStatus === 'outdated');
  if (open.length > 0) return { open: open.length, keys: open.map((a) => a.issueKey) };
  const corrected = (candidate.resolvedIssues ?? []).length
    + (candidate.affectedIssues ?? []).filter((a) => a.drift?.status === 'resolved').length;
  return corrected > 0 ? { corrected } : null;
}

/** Drifting findings first, then the rest in scan order. */
export const driftingFirst = (list) => [...list].sort((a, b) => Number(Boolean(driftStatus(b)?.open)) - Number(Boolean(driftStatus(a)?.open)));

/** Why a drift opened, in words: an issue edit or creation can open one before anyone scans. */
export function driftCause(drift) {
  if (drift.foundBy === 'issue-create') return ', when the issue was created';
  if (drift.foundBy === 'issue-edit') return drift.reopenedAt ? ', and again when the issue was edited' : ', when the issue was edited';
  return '';
}
