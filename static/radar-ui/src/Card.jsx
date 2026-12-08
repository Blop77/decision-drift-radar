/**
 * One finding on the project page: the quote and its source, the issues it may affect with their
 * drift state, the team's review, and the two actions a reviewed finding offers: a comment the
 * person previews and posts, and "Use decided wording" for an issue that still uses replaced wording.
 * Behaviour matches the UI Kit issue panel (src/frontend/candidate-card.jsx); shared logic lives in
 * src/frontend/card-logic.js.
 */
import React, { useState } from 'react';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import TextArea from '@atlaskit/textarea';
import { Checkbox } from '@atlaskit/checkbox';
import { Inline, Stack } from '@atlaskit/primitives';
import { token } from '@atlaskit/tokens';
import {
  defaultNote, driftCause, driftStatus, KIND_LABEL, matchStrength, MAX_NOTE_LENGTH, RESOLVED_BY, shortDate, siteLink, sourceMeta, sourceVia
} from '../../../src/frontend/card-logic.js';
import { Card, P, SiteLink } from './ui.jsx';

/** The exact comment text, line by line, as the server built it. */
export function CommentPreview({ preview, title = 'Comment preview: exactly what will be posted' }) {
  return (
    <SectionMessage appearance={preview.mode === 'quoted' ? 'information' : 'warning'} title={title}>
      <Stack space="space.050">
        {preview.explanation && <P italic>{preview.explanation}</P>}
        {preview.text.split('\n').map((line, index) => <P key={index}>{index === 0 ? <strong>{line}</strong> : line}</P>)}
      </Stack>
    </SectionMessage>
  );
}

/**
 * Review and confirm one comment before it is posted. The server builds the exact comment; nothing
 * is sent until "Post" is selected on that preview. In the sample, nothing can be posted.
 */
function NoteAction({ candidate, issueKey, siteUrl, onApplyNote, onPreviewNote, onDraftNote, sample = false, emphasis = false }) {
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [message, setMessage] = useState(null);
  const [draftInfo, setDraftInfo] = useState(null);
  const applied = candidate.notes?.[issueKey];

  if (applied) {
    const href = applied.commentId ? siteLink(siteUrl, `/browse/${issueKey}?focusedCommentId=${applied.commentId}`) : null;
    return (
      <Stack space="space.050">
        <P>
          Note added to {issueKey}{applied.appliedAt ? ` on ${shortDate(applied.appliedAt)}` : ''}
          {href ? <>{' · '}<SiteLink href={href}>View comment</SiteLink></> : null}
        </P>
        {message && <SectionMessage appearance="warning">{message}</SectionMessage>}
      </Stack>
    );
  }

  const showPreview = async (note) => {
    setBusy(true);
    setMessage(null);
    const result = await onPreviewNote(issueKey, note);
    setBusy(false);
    if (result?.ok) setPreview(result);
    else setMessage(result?.error ?? 'Could not prepare the comment preview. Try again.');
  };

  if (draft === null) {
    return (
      <Stack space="space.050">
        <Inline>
          <Button appearance={emphasis ? 'primary' : 'default'} isDisabled={busy} onClick={async () => {
            const note = defaultNote(candidate);
            setDraft(note);
            await showPreview(note);
          }}>
            {sample ? `Preview a note for ${issueKey}` : `Add note to ${issueKey}`}
          </Button>
        </Inline>
        {message && <SectionMessage appearance="error">{message}</SectionMessage>}
      </Stack>
    );
  }

  const trimmed = draft.trim();
  const generic = preview?.mode === 'generic';
  const current = preview && (generic || preview.note === trimmed);
  const draftWithAi = async () => {
    setDrafting(true);
    setMessage(null);
    setDraftInfo(null);
    const result = await onDraftNote(issueKey);
    setDrafting(false);
    if (result?.ok) {
      setDraft(result.note);
      setPreview(null);
      setDraftInfo(result.suggestion
        ? 'Drafted by AI. The suggested description change quotes the issue word for word. Check the note, then preview the comment.'
        : 'Drafted by AI from the finding and the issue. Check the note, then preview the comment.');
    } else {
      setMessage(result?.error ?? 'The AI could not draft a note. You can still write it yourself.');
    }
  };
  const post = async () => {
    setBusy(true);
    setMessage(null);
    const result = await onApplyNote(issueKey, generic ? '' : trimmed, preview.digest);
    setBusy(false);
    if (result?.ok) {
      setDraft(null);
      setPreview(null);
      setMessage(result.warning ?? null);
    } else {
      if (result?.preview) setPreview(result.preview);
      setMessage(result?.error ?? 'Could not add the note. Try again.');
    }
  };
  const cancel = () => { setDraft(null); setPreview(null); setMessage(null); setDraftInfo(null); };

  return (
    <Stack space="space.100">
      {sample && (
        <SectionMessage appearance="information" title="Sample only">
          <P>This shows what a teammate would see before posting. Nothing is saved, and nothing is posted to Jira.</P>
        </SectionMessage>
      )}
      {!generic && (
        <>
          <P>Edit the note, then preview the exact comment. It is posted on {issueKey} in your name.</P>
          <TextArea
            name={`note-${candidate.id}-${issueKey}`}
            value={draft}
            minimumRows={5}
            resize="vertical"
            onChange={(event) => setDraft(event.target.value)}
            isDisabled={busy || drafting}
          />
          {draftInfo && <P italic>{draftInfo}</P>}
          {trimmed.length > MAX_NOTE_LENGTH && <P>The note is too long ({trimmed.length} of {MAX_NOTE_LENGTH} characters).</P>}
        </>
      )}
      {preview && current && <CommentPreview preview={preview} />}
      {message && <SectionMessage appearance="error">{message}</SectionMessage>}
      <Inline space="space.100" shouldWrap>
        {!generic && !current && (
          <Button appearance="primary" isDisabled={busy || drafting || !trimmed || trimmed.length > MAX_NOTE_LENGTH} onClick={() => showPreview(trimmed)}>
            {busy ? 'Preparing…' : 'Preview comment'}
          </Button>
        )}
        {current && !sample && (
          <Button appearance="primary" isDisabled={busy || drafting} onClick={post}>
            {busy ? 'Posting…' : generic ? `Post follow-up to ${issueKey}` : `Post comment to ${issueKey}`}
          </Button>
        )}
        {onDraftNote && !generic && !sample && (
          <Button appearance="default" isDisabled={busy || drafting} onClick={draftWithAi}>
            {drafting ? 'Drafting…' : 'Draft with AI'}
          </Button>
        )}
        <Button appearance="subtle" isDisabled={busy || drafting} onClick={cancel}>{sample ? 'Close preview' : 'Cancel'}</Button>
      </Inline>
    </Stack>
  );
}

/**
 * "Use decided wording": previews the exact change to the issue's summary or description, then
 * applies it in the person's name. Nothing changes until they confirm the preview.
 */
function FixAction({ issueKey, onPreviewFix, onApplyFix, onFixed }) {
  const [preview, setPreview] = useState(null);
  const [confirmSharing, setConfirmSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [done, setDone] = useState(null);

  if (done) {
    return (
      <SectionMessage appearance="success" title={`${issueKey} updated`}>
        <P>
          Replaced “{done.from}” with “{done.to}” in the {done.fields.join(' and ')}.
          {done.resolved > 0 ? ' The drift is marked resolved.' : ''}
        </P>
      </SectionMessage>
    );
  }

  const load = async () => {
    setBusy(true);
    setMessage(null);
    const result = await onPreviewFix(issueKey);
    setBusy(false);
    if (result?.ok) { setPreview(result.preview); setConfirmSharing(false); } else setMessage(result?.error ?? 'Could not prepare the change. Try again.');
  };
  const apply = async () => {
    setBusy(true);
    setMessage(null);
    const result = await onApplyFix(issueKey, preview.digest, confirmSharing);
    setBusy(false);
    if (result?.ok) {
      setDone({ from: preview.from, to: preview.to, fields: result.fields, resolved: result.resolved });
      setPreview(null);
      onFixed?.();
    } else {
      if (result?.preview) setPreview(result.preview);
      setMessage(result?.error ?? 'Could not update the issue. Try again.');
    }
  };

  if (!preview) {
    return (
      <Stack space="space.050">
        <Inline>
          <Button appearance="primary" isDisabled={busy} onClick={load}>{busy ? 'Preparing…' : 'Use decided wording'}</Button>
        </Inline>
        {message && <SectionMessage appearance="warning">{message}</SectionMessage>}
      </Stack>
    );
  }

  return (
    <div style={{ background: token('color.background.neutral'), borderRadius: '6px', padding: token('space.150') }}>
      <Stack space="space.100">
        <P><strong>Change preview: exactly what will change in {issueKey}</strong></P>
        {preview.changes.map((change, i) => (
          <P key={i}>
            <span style={{ color: token('color.text.subtle') }}>{change.where === 'summary' ? 'Summary: ' : 'Description: '}</span>
            {change.cutBefore ? '…' : ''}{change.before}
            <del style={{ color: token('color.text.danger') }}>{change.from}</del>{' '}
            <ins style={{ color: token('color.text.success'), textDecoration: 'none', fontWeight: 600 }}>{change.to}</ins>
            {change.after}{change.cutAfter ? '…' : ''}
          </P>
        ))}
        <P italic subtle>Only this wording changes. Formatting, links and the rest of the issue stay as they are. The edit is made in your name.</P>
        {preview.needsSharingConfirmation && (
          <Stack space="space.050">
            <SectionMessage appearance="warning"><P>{preview.sharingNotice}</P></SectionMessage>
            <Checkbox
              label="This wording can be shared with everyone who can see this issue"
              isChecked={confirmSharing}
              onChange={(event) => setConfirmSharing(event.target.checked)}
            />
          </Stack>
        )}
        {message && <SectionMessage appearance="error"><P>{message}</P></SectionMessage>}
        <Inline space="space.100">
          <Button appearance="primary" isDisabled={busy || (preview.needsSharingConfirmation && !confirmSharing)} onClick={apply}>
            {busy ? 'Updating…' : `Apply to ${issueKey}`}
          </Button>
          <Button appearance="subtle" isDisabled={busy} onClick={() => { setPreview(null); setMessage(null); }}>Cancel</Button>
        </Inline>
      </Stack>
    </div>
  );
}

/** One line on whether the issue still uses the replaced wording, from the radar's history. */
function DriftLine({ drift }) {
  if (!drift) return null;
  if (drift.status === 'resolved') {
    return (
      <Stack space="space.050">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance="success">Old wording removed</Lozenge>
          {drift.replacementFound && <Lozenge appearance="success">Replacement wording found</Lozenge>}
        </Inline>
        <P subtle>
          No longer mentions “{drift.phrase}” · {shortDate(drift.resolvedAt)}
          {RESOLVED_BY[drift.resolvedBy] ?? ' · found by a later scan'}
        </P>
        {drift.replacement && (
          <P italic subtle>
            {drift.replacementFound
              ? `Now mentions “${drift.replacement}”, the wording the decision asks for.`
              : `The decision's wording (“${drift.replacement}”) is not in the issue yet. Check the issue says what was decided.`}
          </P>
        )}
      </Stack>
    );
  }
  return (
    <P italic>
      Drifting since {shortDate(drift.firstSeenAt)}{driftCause(drift)}: the issue still says “{drift.phrase}”.
      {drift.isNew ? ' · New since your last visit' : ''}
    </P>
  );
}

/**
 * One extracted candidate with its evidence and the reasons behind every match. `issueUrls` maps
 * issue keys to links. Notes and fixes are offered only once the finding is marked relevant (notes)
 * or the issue still uses replaced wording (fixes). `sample` findings have no links and save nothing.
 */
export function CandidateCard({
  candidate, siteUrl, issueUrls = {}, onReview, reviewBusy = false, onApplyNote, onPreviewNote, onDraftNote,
  onPreviewFix, onApplyFix, onFixed, sample = false
}) {
  const kind = KIND_LABEL[candidate.kind] ?? KIND_LABEL.proposal;
  const { source } = candidate;
  const sourceHref = siteLink(siteUrl, source.url);
  const [sampleReview, setSampleReview] = useState(null);
  const [showWhy, setShowWhy] = useState(false);
  const review = sample ? sampleReview : candidate.review;
  const canNote = (sample ? Boolean(onPreviewNote) : Boolean(onApplyNote)) && review?.status === 'relevant';
  const reviewWith = sample
    ? (choice) => setSampleReview(choice === 'reset' ? null : { status: choice, reviewedAt: null })
    : onReview;
  const status = driftStatus(candidate);
  const isDrifting = (a) => a.wordingStatus === 'outdated' || a.drift?.status === 'open';
  const isWeak = (a) => !isDrifting(a) && !a.drift && a.relevance < 0.45 && !candidate.notes?.[a.issueKey];
  const weakCount = candidate.affectedIssues.filter(isWeak).length;
  const shownIssues = candidate.affectedIssues.filter((a) => showWhy || !isWeak(a));
  const issueLink = (issueKey) => {
    const href = sample ? null : siteLink(siteUrl, issueUrls[issueKey] ?? `/browse/${issueKey}`);
    return <SiteLink href={href}>{issueKey}</SiteLink>;
  };
  const accent = status?.open ? token('color.border.danger') : status?.corrected ? token('color.border.success') : null;

  return (
    <Card accent={accent}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={kind.appearance}>{kind.text}</Lozenge>
          {status?.open && <Lozenge appearance="removed" isBold>{`Drifting on ${status.keys.join(', ')}`}</Lozenge>}
          {!status?.open && status?.corrected && <Lozenge appearance="success">Corrected</Lozenge>}
          {candidate.ai && <Lozenge appearance="new">Found by AI</Lozenge>}
          {candidate.isNew && <Lozenge appearance="inprogress">New since your last visit</Lozenge>}
        </Inline>
        <P style={{ fontSize: '16px', lineHeight: '24px', fontWeight: 600 }}>{candidate.summary}</P>
        {/* A div, not <blockquote>: the CSS reset adds its own quotation marks to blockquotes. */}
        <div style={{ margin: 0, paddingLeft: token('space.150'), borderLeft: `3px solid ${token('color.border.bold')}`, color: token('color.text.subtle'), fontStyle: 'italic' }}>
          “{candidate.evidence.quote}”
        </div>
        <P subtle size="small">
          {sourceHref ? <SiteLink href={sourceHref}>{source.title || 'Source'}</SiteLink> : source.title}
          {` · ${sourceMeta(source)}`}
        </P>

        {candidate.affectedIssues.length > 0 ? (
          <Stack space="space.150">
            {shownIssues.map((affected) => (
              <div key={affected.issueKey} style={{ borderTop: `1px solid ${token('color.border')}`, paddingTop: token('space.100') }}>
                <Stack space="space.075">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <P>May affect {issueLink(affected.issueKey)}{` · ${matchStrength(affected)}`}</P>
                    {affected.wordingStatus === 'outdated' && <Lozenge appearance="moved">Outdated wording found</Lozenge>}
                    {affected.wordingStatus === 'replacement-found' && !affected.drift?.replacementFound && <Lozenge appearance="success">Replacement wording found</Lozenge>}
                    {affected.aiConflict && <Lozenge appearance="new">AI: may contradict</Lozenge>}
                  </Inline>
                  {affected.aiConflict && (
                    <P italic subtle size="small">The AI pass found {`\u201c${affected.aiConflict.phrase}\u201d`} in this issue, which may contradict the decision. Check it; this is not counted as a drift.</P>
                  )}
                  <DriftLine drift={affected.drift} />
                  {!sample && onPreviewFix && affected.wordingStatus === 'outdated' && (
                    <FixAction issueKey={affected.issueKey} onPreviewFix={onPreviewFix} onApplyFix={onApplyFix} onFixed={onFixed} />
                  )}
                  {showWhy && (
                    <Stack space="space.025">
                      {affected.reasons.map((reason) => <P key={reason} subtle>• {reason}</P>)}
                      {affected.drift?.status !== 'resolved' && (
                        <P italic subtle size="small">Match score {affected.relevance.toFixed(2)}: a signal strength from these reasons, not a probability.</P>
                      )}
                    </Stack>
                  )}
                  {(canNote || candidate.notes?.[affected.issueKey]) && (
                    <NoteAction
                      candidate={candidate}
                      issueKey={affected.issueKey}
                      siteUrl={siteUrl}
                      onApplyNote={onApplyNote}
                      onPreviewNote={onPreviewNote}
                      onDraftNote={onDraftNote}
                      sample={sample}
                      emphasis={isDrifting(affected)}
                    />
                  )}
                </Stack>
              </div>
            ))}
            {!showWhy && weakCount > 0 && (
              <P italic subtle>{weakCount === 1 ? '1 weaker match' : `${weakCount} weaker matches`} hidden. Select Why this was flagged to see {weakCount === 1 ? 'it' : 'them'}.</P>
            )}
          </Stack>
        ) : (
          <P>No Jira issue in this project clearly points at this. Review it manually.</P>
        )}
        {(candidate.resolvedIssues ?? []).length > 0 && (
          <Stack space="space.075">
            <P><strong>Resolved since it was found</strong></P>
            {candidate.resolvedIssues.map((resolved) => (
              <Stack key={resolved.issueKey} space="space.025">
                <P>{issueLink(resolved.issueKey)}</P>
                <DriftLine drift={resolved} />
              </Stack>
            ))}
          </Stack>
        )}

        {showWhy && (
          <Stack space="space.025">
            <P subtle>Wording signals ({candidate.confidence.toFixed(2)}): {candidate.confidenceReasons.join('; ')}</P>
            {sourceVia(source) && <P italic subtle>{sourceVia(source)}</P>}
            {candidate.ai && <P italic subtle>Found by AI. The quote is checked word for word against the source; whether it records a real decision needs a teammate's review.</P>}
          </Stack>
        )}

        <Inline space="space.100" alignBlock="center" shouldWrap>
          {review ? (
            <>
              <Lozenge appearance={review.status === 'relevant' ? 'success' : 'removed'}>
                {review.status === 'relevant' ? 'Marked relevant' : 'Dismissed'}
              </Lozenge>
              <P subtle size="small">{sample ? 'Sample only: not saved' : `Reviewed${review.reviewedBy === 'you' ? ' by you' : review.reviewedBy === 'teammate' ? ' by a teammate' : ''} ${review.reviewedAt ? shortDate(review.reviewedAt) : ''}`}</P>
            </>
          ) : <P subtle size="small">{sample ? 'Sample: try the review a teammate would do. Nothing is saved.' : 'Needs teammate review'}</P>}
        </Inline>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {reviewWith && !review && <>
            <Button appearance={canNote ? 'default' : 'primary'} isDisabled={reviewBusy} onClick={() => reviewWith('relevant')}>
              {sample ? 'Mark relevant (sample)' : 'Mark relevant'}
            </Button>
            <Button appearance="subtle" isDisabled={reviewBusy} onClick={() => reviewWith('dismissed')}>
              {sample ? 'Dismiss (sample)' : 'Dismiss'}
            </Button>
          </>}
          {reviewWith && review && (
            <Button appearance="subtle" isDisabled={reviewBusy} onClick={() => reviewWith('reset')}>Undo review</Button>
          )}
          <Button appearance="subtle" onClick={() => setShowWhy(!showWhy)}>
            {showWhy ? 'Hide why this was flagged' : 'Why this was flagged'}
          </Button>
        </Inline>
      </Stack>
    </Card>
  );
}
