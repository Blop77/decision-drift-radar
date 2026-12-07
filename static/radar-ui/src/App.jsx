/**
 * Decision Drift Radar's project and global page (Custom UI, Atlassian Design System).
 * Same resolvers and behaviour as the earlier UI Kit page, plus the drift history chart.
 */
import React, { useEffect, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import Button from '@atlaskit/button/new';
import EmptyState from '@atlaskit/empty-state';
import Heading from '@atlaskit/heading';
import SectionMessage from '@atlaskit/section-message';
import Select from '@atlaskit/select';
import Spinner from '@atlaskit/spinner';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import Textfield from '@atlaskit/textfield';
import { Inline, Stack } from '@atlaskit/primitives';
import { token } from '@atlaskit/tokens';
import { draftPayload, driftingFirst, KIND_GROUPS, notePayload, siteLink, withNote } from '../../../src/frontend/card-logic.js';
import { CandidateCard } from './Card.jsx';
import { DriftHistoryChart, SummaryTiles } from './Charts.jsx';
import { AutoAiSetting, DriftNotificationSetting, LinkedPages } from './Settings.jsx';
import { Card, P, SiteLink } from './ui.jsx';

const panel = { paddingTop: token('space.200') };

/** Adds the AI pass's verified conflicts to the matching issues of the findings already shown. */
function withConflicts(result, conflicts) {
  if (!result?.ok || !conflicts?.length) return result;
  const mark = (candidate) => {
    const mine = conflicts.filter((c) => c.candidateId === candidate.id);
    if (!mine.length) return candidate;
    return {
      ...candidate,
      affectedIssues: candidate.affectedIssues.map((affected) => {
        const conflict = mine.find((c) => c.issueKey === affected.issueKey);
        return conflict ? { ...affected, aiConflict: { phrase: conflict.phrase }, reasons: conflict.reasons ?? affected.reasons } : affected;
      })
    };
  };
  return { ...result, candidates: result.candidates.map(mark) };
}

export default function App() {
  const [context, setContext] = useState(null);
  const siteUrl = context?.siteUrl;
  // Set when the app is opened from a Jira project's own page.
  const contextProjectKey = context?.extension?.project?.key;
  const [projectKey, setProjectKey] = useState('');
  const [projects, setProjects] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [reviewBusyId, setReviewBusyId] = useState(null);
  const [reviewError, setReviewError] = useState(null);
  const [aiResult, setAiResult] = useState(null);
  const [aiError, setAiError] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    view.getContext().then(setContext).catch(() => setContext({}));
  }, []);

  const scan = async (key = projectKey, { quiet = false } = {}) => {
    if (!quiet) {
      setLoading(true);
      setResult(null);
      setAiResult(null);
    }
    setAiError(null);
    setReviewError(null);
    try {
      const response = await invoke('getProjectRadar', { projectKey: key });
      setResult(response);
      // Findings from an earlier AI pass, already checked again against this scan's sources.
      if (response?.ok && response.aiCandidates?.length > 0) {
        setAiResult({ ok: true, saved: true, savedAt: response.aiSavedAt, candidates: response.aiCandidates, rejected: 0 });
      }
      // The project opted in to the automatic AI pass and this scan started it: follow it here.
      if (response?.ok && response.aiAutoStarted) followAiJob(response.projectKey, { ok: true, pending: true });
    } catch {
      setResult({ ok: false, error: 'The project scan failed. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  };

  // Runs the same analysis on a small bundled project. Touches nothing on the site.
  const scanSample = async () => {
    setLoading(true);
    setResult(null);
    setAiResult(null);
    setAiError(null);
    setReviewError(null);
    try {
      setResult(await invoke('getSampleRadar'));
    } catch {
      setResult({ ok: false, error: 'The sample scan failed. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  };

  // Waits for a background AI pass to finish and shows its findings.
  const followAiJob = async (key, first) => {
    setAiLoading(true);
    setAiError(null);
    try {
      let response = first;
      const deadline = Date.now() + 6 * 60 * 1000;
      while (response?.ok && response.pending && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 4000));
        response = await invoke('getAiJob', { projectKey: key });
      }
      if (response?.ok && response.pending) {
        setAiError('The AI pass is still running. Its findings will appear here when you scan again in a few minutes.');
      } else if (response?.ok) {
        setAiResult(response);
        setResult((current) => withConflicts(current, response.conflicts));
      }
      else setAiError(response?.error ?? 'The AI pass could not complete.');
    } catch {
      setAiError('The AI pass could not complete. The current findings are unaffected.');
    } finally {
      setAiLoading(false);
    }
  };

  // Asks the AI for decisions the wording rules missed, on request.
  const findWithAi = async () => {
    if (!result?.ok) return;
    setAiLoading(true);
    setAiError(null);
    if (!result.sample) {
      let first;
      try {
        first = await invoke('getAiFindings', { projectKey: result.projectKey });
      } catch {
        setAiLoading(false);
        return setAiError('The AI pass could not complete. The current findings are unaffected.');
      }
      return followAiJob(result.projectKey, first);
    }
    try {
      const response = await invoke('getSampleAiFindings');
      if (response?.ok && response.pending) {
        setAiError('The AI pass is still running. Its findings will appear here when you scan again in a few minutes.');
      } else if (response?.ok) {
        setAiResult(response);
        setResult((current) => withConflicts(current, response.conflicts));
      }
      else setAiError(response?.error ?? 'The AI pass could not complete.');
    } catch {
      setAiError('The AI pass could not complete. The current findings are unaffected.');
    } finally {
      setAiLoading(false);
    }
  };

  // On a project page, scan that project straight away.
  useEffect(() => {
    if (!contextProjectKey) return;
    setProjectKey(contextProjectKey);
    scan(contextProjectKey);
  }, [contextProjectKey]);

  // Elsewhere, offer the projects the user can see. If the list fails, a key can still be typed.
  useEffect(() => {
    if (!context || contextProjectKey) return undefined;
    let cancelled = false;
    invoke('listProjects')
      .then((response) => { if (!cancelled) setProjects(response?.ok ? response : { projects: [] }); })
      .catch(() => { if (!cancelled) setProjects({ projects: [] }); });
    return () => { cancelled = true; };
  }, [Boolean(context), contextProjectKey]);

  const projectOptions = (projects?.projects ?? []).map((project) => ({ label: `${project.name} (${project.key})`, value: project.key }));

  const previewNote = async (candidate, issueKey, note) => {
    try {
      return result?.sample
        ? await invoke('previewSampleNote', { candidateId: candidate.id, issueKey, note })
        : await invoke('previewDecisionNote', notePayload(candidate, issueKey, note));
    } catch {
      return { ok: false, error: 'Could not prepare the comment preview. Try again.' };
    }
  };

  const applyNote = async (candidate, issueKey, note, digest) => {
    try {
      const response = await invoke('applyDecisionNote', notePayload(candidate, issueKey, note, digest));
      if (response?.ok) {
        setResult((current) => withNote(current, candidate.id, issueKey, response.note));
        setAiResult((current) => current?.ok ? withNote(current, candidate.id, issueKey, response.note) : current);
      }
      return response;
    } catch {
      return { ok: false, error: `Could not add the note. Open ${issueKey} to check whether the comment was posted before trying again.` };
    }
  };

  const draftNote = async (candidate, issueKey) => {
    try {
      return await invoke('draftDecisionNote', draftPayload(candidate, issueKey));
    } catch {
      return { ok: false, error: 'The AI could not draft a note. You can still write it yourself.' };
    }
  };

  const issueUrls = Object.fromEntries((result?.issues ?? []).filter((i) => i.url).map((i) => [i.key, i.url]));

  // A finding can appear in the scan or in the AI pass; keep both lists in step.
  const updateCandidate = (id, change) => {
    const apply = (current) => current?.candidates
      ? { ...current, candidates: current.candidates.map((item) => (item.id === id ? change(item) : item)) }
      : current;
    setResult(apply);
    setAiResult(apply);
  };

  const reviewCandidate = async (candidate, choice) => {
    setReviewBusyId(candidate.id);
    setReviewError(null);
    try {
      const target = { projectKey: candidate.source.projectKey, candidateId: candidate.id, issueKey: candidate.affectedIssues[0]?.issueKey };
      const response = choice === 'reset'
        ? await invoke('clearDecisionReview', target)
        : await invoke('reviewDecision', { ...target, choice });
      if (!response?.ok) {
        setReviewError(response?.error ?? 'Could not save the review. Try again.');
        return;
      }
      updateCandidate(candidate.id, (item) => ({ ...item, review: response.review ?? null }));
    } catch {
      setReviewError('Could not save the review. Check your connection and try again.');
    } finally {
      setReviewBusyId(null);
    }
  };

  const cardProps = (candidate) => ({
    candidate,
    siteUrl,
    issueUrls,
    sample: Boolean(result?.sample),
    onReview: result?.sample ? undefined : (choice) => reviewCandidate(candidate, choice),
    reviewBusy: reviewBusyId === candidate.id,
    onApplyNote: result?.sample ? undefined : (issueKey, note, digest) => applyNote(candidate, issueKey, note, digest),
    onPreviewNote: (issueKey, note) => previewNote(candidate, issueKey, note),
    onDraftNote: result?.sample ? undefined : (issueKey) => draftNote(candidate, issueKey),
    onPreviewFix: result?.sample ? undefined : async (issueKey) => {
      try {
        return await invoke('previewWordingFix', { projectKey: result.projectKey, candidateId: candidate.id, issueKey });
      } catch {
        return { ok: false, error: 'Could not prepare the change. Try again.' };
      }
    },
    onApplyFix: result?.sample ? undefined : async (issueKey, digest, confirmSharing) => {
      try {
        return await invoke('applyWordingFix', { projectKey: result.projectKey, candidateId: candidate.id, issueKey, digest, confirmSharing });
      } catch {
        return { ok: false, error: `Could not confirm the change. Open ${issueKey} to check it before trying again.` };
      }
    },
    // After a fix, refresh counts and the chart in the background; the card keeps its success message.
    onFixed: result?.sample ? undefined : () => { setTimeout(() => scan(result.projectKey, { quiet: true }), 2500); }
  });
  const findingCount = (result?.candidates?.length ?? 0) + (aiResult?.candidates?.length ?? 0);
  const busy = loading || aiLoading;

  const findingsPanel = result?.ok && (
    <Stack space="space.300">
      {(result.candidates ?? []).length === 0 && !(aiResult?.candidates?.length > 0) ? (
        <EmptyState
          header={`No decisions found in ${result.projectKey} yet`}
          description={`Radar looks for explicit wording such as “Decision:”, “we agreed” or “we decided to” in ${result.projectKey}'s issues, comments and the Confluence pages that mention it. Add a decision like that to a page or an issue and scan again, add a decision page by link in Settings, or try the sample to see what a finding looks like.${!result.sample && !(result.pages?.length > 0) ? ' No Confluence page was found: on a brand-new site, Confluence search can take 20 minutes or more to index new pages, while issues and comments are read straight away.' : ''}`}
          primaryAction={<Button appearance="primary" onClick={scanSample} isDisabled={busy}>Try with sample data</Button>}
          secondaryAction={result.sample ? undefined : <Button onClick={() => scan(result.projectKey)} isDisabled={busy}>Scan again</Button>}
        />
      ) : KIND_GROUPS.map(({ kind, title }) => {
        const group = driftingFirst(result.candidates.filter((candidate) => candidate.kind === kind));
        if (group.length === 0) return null;
        return (
          <Stack key={kind} space="space.200">
            <Heading size="medium">{title} · {group.length}</Heading>
            {group.map((candidate) => <CandidateCard key={candidate.id} {...cardProps(candidate)} />)}
          </Stack>
        );
      })}
      <Card>
        <Stack space="space.150">
          <Heading size="small">Find more with AI</Heading>
          <P>
            The findings above come from wording rules. The optional AI pass looks for decisions phrased indirectly and keeps
            only those quoted word for word from the source.{result.sample ? ' It reads nothing from your site.' : ''}
          </P>
          <Inline>
            <Button onClick={findWithAi} isDisabled={busy}>{aiLoading ? 'Asking the AI…' : 'Find more with AI'}</Button>
          </Inline>
          {aiLoading && <Inline space="space.100" alignBlock="center"><Spinner size="small" /><P>{result.sample ? 'Reading the sample pages and issues…' : 'The AI is reading your pages and issues in the background. This usually takes under a minute; you can leave this page and the findings will appear on your next scan.'}</P></Inline>}
          {aiError && <SectionMessage appearance="warning" title="AI pass not run"><P>{aiError}</P></SectionMessage>}
          {aiResult?.ok && !aiResult.saved && aiResult.candidates.length === 0 && !(aiResult.conflicts?.length > 0) && (
            <SectionMessage appearance="information" title="Nothing more found">
              <P>The AI found no further decisions with a quote it could match to the source.</P>
            </SectionMessage>
          )}
          {aiResult?.ok && aiResult.conflicts?.length > 0 && (
            <P>
              {`The AI also marked ${aiResult.conflicts.length} ${aiResult.conflicts.length === 1 ? 'issue' : 'issues'} with `}<strong>AI: may contradict</strong>
              {`: ${aiResult.conflicts.length === 1 ? 'its text seems' : 'their text seems'} to describe a plan a decision changed, without the decision's exact replaced wording. Each phrase is quoted from the issue. These are suggestions for a teammate to check and are not counted as drifts.`}
            </P>
          )}
          {aiResult?.ok && aiResult.candidates.length > 0 && (
            <Stack space="space.200">
              <P>
                {aiResult.saved
                  ? `${aiResult.candidates.length} ${aiResult.candidates.length === 1 ? 'finding' : 'findings'} from an earlier AI pass${aiResult.savedAt ? ` (${new Date(aiResult.savedAt).toLocaleDateString()})` : ''}, checked again word for word against the current sources. Teammates and the issue panel see them too.`
                  : `${aiResult.candidates.length} AI ${aiResult.candidates.length === 1 ? 'finding' : 'findings'}${typeof aiResult.newCount === 'number' ? ` (${aiResult.newCount} new)` : ''}, each with a quote checked against its source.${aiResult.rejected > 0 ? ` ${aiResult.rejected} AI ${aiResult.rejected === 1 ? 'suggestion was' : 'suggestions were'} left out because ${aiResult.rejected === 1 ? 'it' : 'they'} did not pass the app's quote checks.` : ''}`}
              </P>
              {driftingFirst(aiResult.candidates).map((candidate) => <CandidateCard key={candidate.id} {...cardProps(candidate)} />)}
            </Stack>
          )}
        </Stack>
      </Card>
    </Stack>
  );

  const sourcesPanel = result?.ok && (
    <Stack space="space.200">
      {result.graph?.used && result.graph.teams.length > 0 && (
        <SectionMessage appearance="discovery" title={result.sample ? 'Context from Teamwork Graph (sample)' : 'Context from Teamwork Graph'}>
          <P>
            Teams linked to {result.projectKey}: {result.graph.teams.join(', ')}.
            {result.graph.spaces.length > 0 ? ` Their Confluence spaces: ${result.graph.spaces.join(', ')}.` : ''}
            {` Added ${result.graph.pagesAdded} decision ${result.graph.pagesAdded === 1 ? 'page' : 'pages'} from those spaces and ${result.graph.linkedPagesAdded} linked ${result.graph.linkedPagesAdded === 1 ? 'page' : 'pages'} that do not mention ${result.projectKey}.`}
          </P>
        </SectionMessage>
      )}
      {result.graph?.note && !result.sample && <P italic subtle>{result.graph.note}</P>}
      {result.warnings?.length > 0 ? (
        <SectionMessage appearance="warning" title="Confluence project-key search unavailable">
          <P>{result.warnings.join(' ')} Jira descriptions and comments were still scanned.</P>
        </SectionMessage>
      ) : result.pages?.length > 0 ? (
        <Stack space="space.100">
          <Heading size="medium">{result.sample ? 'Sample Confluence pages' : `Confluence pages scanned for ${result.projectKey}`}</Heading>
          {result.pages.map((source) => (
            <P key={source.id}>
              <SiteLink href={siteLink(siteUrl, source.url)}>{source.title}</SiteLink>
              {source.via ? <span style={{ color: token('color.text.subtle') }}>{` · found through ${source.via}`}</span> : ''}
            </P>
          ))}
        </Stack>
      ) : (
        <SectionMessage appearance="information" title="No matching Confluence pages found">
          <P>
            The scan looks for pages that mention {result.projectKey ?? 'the project key'} through Confluence search. A new
            page may not be searchable yet: usually a few minutes, but on a brand-new site Confluence can take 20 minutes or
            more to index its first pages. Scan again later, or add the page by link in Settings: pages added by link, and
            pages found through Teamwork Graph, are read directly and appear on the next scan. A decision written in an
            issue or comment is also found straight away.
          </P>
        </SectionMessage>
      )}
      {result.issues.length > 0 && (
        <Stack space="space.100">
          <Heading size="medium">{result.sample ? 'Sample issues scanned' : `Recent ${result.projectKey} issues scanned`} · {result.issues.length}</Heading>
          {result.issues.map((issue) => (
            <P key={issue.key}>
              <SiteLink href={siteLink(siteUrl, issue.url)}>{issue.key}</SiteLink>
              {` · ${issue.status} · ${issue.summary}`}
              {issue.labels.length > 0 ? ` · Labels: ${issue.labels.join(', ')}` : ''}
            </P>
          ))}
        </Stack>
      )}
      <SectionMessage appearance="information" title="How matching works">
        <P>
          Each finding quotes its source and lists the signals behind it: decision wording, issue keys named in the
          quote or its paragraph, shared terms, and issues that still mention what a decision replaces. Signals are
          heuristics, not certainty. Mark a finding relevant or dismiss it to save the team's review for this project.
          A review alone never changes Jira; a relevant finding can then be posted as a comment you edit and confirm,
          and an issue that still uses replaced wording can be updated with the decided wording after you confirm a preview.
        </P>
      </SectionMessage>
    </Stack>
  );

  return (
    <div style={{ padding: `${token('space.100')} ${token('space.400')} ${token('space.400')}`, maxWidth: '1100px', background: token('elevation.surface'), minHeight: '100vh' }}>
      <Stack space="space.300">
        <Stack space="space.100">
          {/* Jira already shows the app's name above the page, so there is no second title here. */}
          <P subtle>
            Find decisions that may not have made it into the work they affect. Every finding quotes its source, and nothing
            changes in Jira without your confirmation.
          </P>
        </Stack>

        {!context ? (
          <Inline space="space.100" alignBlock="center"><Spinner size="small" /><P>Loading…</P></Inline>
        ) : contextProjectKey ? (
          <Inline space="space.150" alignBlock="center" shouldWrap>
            <P><strong>Project {contextProjectKey}</strong></P>
            <Button onClick={() => scan(contextProjectKey)} isDisabled={busy}>{loading ? 'Scanning…' : 'Scan again'}</Button>
            <Button onClick={scanSample} isDisabled={busy}>Try with sample data</Button>
          </Inline>
        ) : (
          <Inline space="space.150" alignBlock="end" shouldWrap>
            <div style={{ minWidth: '280px' }}>
              {projectOptions.length > 0 ? (
                <>
                  <label htmlFor="project-select" style={{ fontSize: '12px', fontWeight: 600 }}>Jira project</label>
                  <Select
                    inputId="project-select"
                    options={projectOptions}
                    value={projectOptions.find((option) => option.value === projectKey) ?? null}
                    onChange={(option) => setProjectKey(option?.value ?? '')}
                    placeholder="Choose a project"
                  />
                  {projects?.more && <P subtle size="small">Showing the first 50 projects.</P>}
                </>
              ) : (
                <>
                  <label htmlFor="project-key" style={{ fontSize: '12px', fontWeight: 600 }}>{projects ? 'Jira project key' : 'Jira project'}</label>
                  <Textfield
                    id="project-key"
                    name="projectKey"
                    value={projectKey}
                    onChange={(event) => setProjectKey(event.target.value)}
                    placeholder={projects ? 'For example, MC' : 'Loading projects…'}
                  />
                </>
              )}
            </div>
            <Button appearance="primary" onClick={() => scan()} isDisabled={busy || !projectKey.trim()}>{loading ? 'Scanning…' : 'Scan project'}</Button>
            <Button onClick={scanSample} isDisabled={busy}>Try with sample data</Button>
          </Inline>
        )}

        {loading && <Inline space="space.100" alignBlock="center"><Spinner size="medium" /><P>Scanning issues, comments and Confluence pages…</P></Inline>}
        {result && !result.ok && <SectionMessage appearance="error" title="Could not scan project"><P>{result.error}</P></SectionMessage>}
        {reviewError && <SectionMessage appearance="error" title="Review not saved"><P>{reviewError}</P></SectionMessage>}

        {result?.ok && (
          <Stack space="space.250">
            {result.sample && (
              <SectionMessage appearance="discovery" title="Sample data: a fictional payments team">
                <P>
                  A small project bundled with the app, so you can see a full result before you have any data. Nothing was read
                  from or written to your site. Its drift history is fictional too. Choose a project to scan your own work.
                </P>
              </SectionMessage>
            )}
            {(result.radar || result.history) && (
              <Card>
                <Stack space="space.250">
                  {result.radar && <SummaryTiles radar={result.radar} history={result.history} previousVisitAt={result.previousVisitAt} candidates={result.candidates} />}
                  <DriftHistoryChart history={result.history} sample={result.sample} />
                  <P italic subtle size="small">
                    A drift is a decision and an issue that still uses the wording the decision replaced. Radar finds them on each scan
                    and as soon as an issue is created or edited.{result.previousVisitAt ? ` Last visit: ${new Date(result.previousVisitAt).toLocaleDateString()}.` : result.sample ? '' : ' New findings are counted from your next visit.'}
                  </P>
                </Stack>
              </Card>
            )}
            <P subtle>
              Scanned {result.issues.length} {result.sample ? 'sample' : `recent ${result.projectKey}`} issues and {result.pages?.length ?? 0}
              {result.sample ? ' sample' : ''} Confluence{result.pages?.length === 1 ? ' page' : ' pages'}.
              {(result.coverage?.moreIssues || result.coverage?.morePages) ? ' Partial coverage: ' : ''}
              {result.coverage?.moreIssues ? `only the ${result.issues.length} most recently updated issues were checked. ` : ''}
              {result.coverage?.morePages ? `More pages mention ${result.projectKey} than the ${result.coverage.pageLimit} most recently edited that a scan reads. ` : ''}
            </P>
            {result.radarWarning && <SectionMessage appearance="warning" title="Drift history unavailable"><P>{result.radarWarning}</P></SectionMessage>}
            {result.issues.length === 0 && (
              <SectionMessage appearance="warning" title={`No issues found in ${result.projectKey}`}>
                <P>Check the project key, or pick a project with issues. Findings can still come from Confluence pages, but no issue can be matched to them.</P>
              </SectionMessage>
            )}
            {result.notice && <SectionMessage appearance="information"><P>{result.notice}</P></SectionMessage>}
            {result.reviewWarning && <SectionMessage appearance="warning" title="Review history unavailable"><P>{result.reviewWarning}</P></SectionMessage>}
            <Tabs id={result.sample ? 'radar-sample-tabs' : 'radar-tabs'}>
              <TabList>
                <Tab>{`Findings · ${findingCount}`}</Tab>
                <Tab>Sources</Tab>
                {!result.sample && <Tab>Settings</Tab>}
              </TabList>
              <TabPanel><div style={panel}>{findingsPanel}</div></TabPanel>
              <TabPanel><div style={panel}>{sourcesPanel}</div></TabPanel>
              {!result.sample && (
                <TabPanel>
                  <div style={panel}>
                    <Stack space="space.400">
                      <LinkedPages projectKey={result.projectKey} siteUrl={siteUrl} onChanged={() => scan(result.projectKey)} />
                      <AutoAiSetting projectKey={result.projectKey} />
                      <DriftNotificationSetting projectKey={result.projectKey} />
                    </Stack>
                  </div>
                </TabPanel>
              )}
            </Tabs>
          </Stack>
        )}
      </Stack>
    </div>
  );
}
