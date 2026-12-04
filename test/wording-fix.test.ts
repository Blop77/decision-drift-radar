/**
 * "Use the decided wording": the planned edit (only plain text changes, formatting and code kept,
 * split wording refused) and the preview -> confirm -> apply path, which re-plans the edit, applies
 * it as the person only if it is what they previewed, and resolves the drift. Fictional fixtures.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as any;
const SITE = 'https://example.atlassian.net';
const { planWordingFix } = await import('../src/resolvers/wording-fix.js');
const { handler } = await import('../src/resolvers/index.js');
const { kvsMemory } = await import('./mocks/kvs.mjs');

const t = (text: string, marks?: unknown[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
const para = (...content: unknown[]) => ({ type: 'paragraph', content });
const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content });

// ---------------------------------------------------------------------------
// The planned edit
// ---------------------------------------------------------------------------

test('replaces the old wording in the summary and description, keeping case and formatting', () => {
  const fields = {
    summary: 'Separate channel plans for launch',
    description: doc(
      para(t('We keep '), t('separate channel plans', [{ type: 'strong' }]), t(' for now.')),
      para(t('Owners: see the '), { type: 'inlineCard', attrs: { url: 'https://example.com/x' } }, t(' and the Separate Channel Plans doc.'))
    )
  };
  const plan = planWordingFix(fields, 'separate channel plans', 'one shared launch plan');
  assert.equal(plan.ok, true);
  assert.equal(plan.update.summary, 'One shared launch plan for launch');
  const [first, second] = plan.update.description.content;
  assert.deepEqual(first.content[1], { type: 'text', text: 'one shared launch plan', marks: [{ type: 'strong' }] }, 'bold stays bold');
  assert.equal(second.content[1].type, 'inlineCard', 'links and other nodes are kept');
  assert.equal(second.content[2].text, ' and the One shared launch plan doc.');
  assert.deepEqual(plan.changes.map((c: any) => [c.where, c.from, c.to]), [
    ['summary', 'Separate channel plans', 'One shared launch plan'],
    ['description', 'separate channel plans', 'one shared launch plan'],
    ['description', 'Separate Channel Plans', 'One shared launch plan']
  ]);
  assert.equal(fields.description.content[0].content[1].text, 'separate channel plans', 'the input is not changed');
  assert.deepEqual([plan.changes[0].cutBefore, plan.changes[0].cutAfter], [false, false], 'a short summary is shown whole, with no "…"');
});

test('the preview context says where it is cut, so "…" marks only real cuts', () => {
  const long = 'Background notes that run on for well over forty characters: separate channel plans, and then a long tail that also runs past forty characters.';
  const plan = planWordingFix({ summary: 'Plan', description: doc(para(t(long))) }, 'separate channel plans', 'one shared launch plan');
  assert.equal(plan.ok, true);
  const [change] = plan.changes;
  assert.deepEqual([change.cutBefore, change.cutAfter], [true, true]);
  assert.equal(change.before.length, 40);
  assert.equal(change.after.length, 40);
});

test('matches whole words only, with curly or straight quotes and any spacing', () => {
  const plan = planWordingFix({ summary: 'Ship the team’s  weekly   payouts', description: null }, "team's weekly payouts", 'monthly payouts');
  assert.equal(plan.ok, true);
  assert.equal(plan.update.summary, 'Ship the monthly payouts');
  assert.equal(plan.update.description, undefined, 'only fields that change are sent');
  const partWord = planWordingFix({ summary: 'Multichannel plans', description: null }, 'channel plans', 'one plan');
  assert.equal(partWord.ok, false);
  assert.equal(partWord.reason, 'already-fixed', 'part of a word is not the old wording');
});

test('refuses rather than guesses: split wording, code only, no new wording, already fixed', () => {
  const split = planWordingFix({ summary: 'Plan', description: doc(para(t('separate '), t('channel plans', [{ type: 'em' }]))) }, 'separate channel plans', 'one plan');
  assert.deepEqual([split.ok, split.reason], [false, 'split']);
  const inCode = planWordingFix({ summary: 'Plan', description: doc(para(t('separate channel plans', [{ type: 'code' }]))) }, 'separate channel plans', 'one plan');
  assert.deepEqual([inCode.ok, inCode.reason], [false, 'split'], 'inline code is never edited');
  const codeBlock = planWordingFix({ summary: 'Plan', description: doc({ type: 'codeBlock', content: [t('separate channel plans')] }) }, 'separate channel plans', 'one plan');
  assert.deepEqual([codeBlock.ok, codeBlock.reason], [false, 'already-fixed'], 'code blocks are not issue text');
  const contains = planWordingFix({ summary: 'weekly payouts', description: null }, 'weekly payouts', 'weekly payouts in the EU');
  assert.deepEqual([contains.ok, contains.reason], [false, 'no-replacement']);
  const none = planWordingFix({ summary: 'weekly payouts', description: null }, 'weekly payouts', '');
  assert.deepEqual([none.ok, none.reason], [false, 'no-replacement']);
  const fixed = planWordingFix({ summary: 'monthly payouts', description: null }, 'weekly payouts', 'monthly payouts');
  assert.deepEqual([fixed.ok, fixed.reason], [false, 'already-fixed']);
});

test('the digest changes when the issue or the edit changes', () => {
  const fields = { summary: 'Use separate channel plans', description: null };
  const a = planWordingFix(fields, 'separate channel plans', 'one plan');
  const b = planWordingFix({ ...fields, summary: 'Use separate channel plans now' }, 'separate channel plans', 'one plan');
  const c = planWordingFix(fields, 'separate channel plans', 'a single plan');
  assert.notEqual(a.digest, b.digest);
  assert.notEqual(a.digest, c.digest);
  assert.equal(a.digest, planWordingFix(fields, 'separate channel plans', 'one plan').digest);
});

// ---------------------------------------------------------------------------
// Preview, confirm and apply
// ---------------------------------------------------------------------------

let description = doc(para(t('Plan the launch for every channel.')), para(t('Scheduling: this work keeps separate channel plans for now.')));
let canEdit = true;
let putStatus = 204;
const puts: Array<{ path: string; body: any }> = [];
const rawIssue = () => ({
  id: '20001', key: 'DD-1',
  fields: {
    summary: 'Plan the launch', status: { name: 'To Do' }, labels: [], updated: '2026-11-10T09:00:00.000+0000',
    project: { id: '30001', key: 'DD' }, description, comment: { comments: [] }
  }
});
g.__jira = (path: string, json: any, options: any) => {
  if (options?.method === 'PUT') {
    const body = JSON.parse(options.body);
    puts.push({ path, body });
    if (putStatus === 204 && body.fields.description) description = body.fields.description;
    return { ok: putStatus < 400, status: putStatus, json: async () => ({}) };
  }
  if (path.startsWith('/rest/api/3/mypermissions')) {
    return json({ permissions: { BROWSE_PROJECTS: { havePermission: true }, ADD_COMMENTS: { havePermission: canEdit }, EDIT_ISSUES: { havePermission: canEdit } } });
  }
  if (/\/project\/DD$/.test(path)) return json({ key: 'DD', id: '30001' });
  if (path.startsWith('/rest/api/3/search/jql')) return json({ issues: [rawIssue()] });
  if (path.startsWith('/rest/api/3/issue/DD-1')) return json(rawIssue());
  return json({}, 404);
};
g.__confluence = (path: string, json: any) => (path.includes('space%20in') || path.includes('id%20in')
  ? json({ results: [] })
  : json({
    results: [{
      id: '501', title: 'Launch sync: decisions', version: { when: '2026-11-11T10:00:00Z' },
      _links: { base: SITE, webui: '/spaces/DD/pages/501' },
      body: { atlas_doc_format: { value: JSON.stringify(doc(para(t('Launch sync for DD.')), para(t('Decision: We agreed to use one shared launch plan instead of separate channel plans. Related Jira issues: DD-1.')))) } }
    }]
  }));
g.__twg = (_q: string, _v: unknown, json: any) => json({ data: { atlassianTeamsBySpace: { edges: [] } } });

const ctx = { accountId: 'person-1', siteUrl: SITE, cloudId: 'cloud-1' };
const radar = () => kvsMemory.get('radar-state:DD')?.radar;

test('preview, confirm sharing, apply: the issue gets the decided wording and the drift resolves', async () => {
  const scan = await handler.getProjectRadar({ payload: { projectKey: 'DD' }, context: ctx });
  assert.equal(scan.ok, true);
  const finding = scan.candidates.find((c: any) => c.affectedIssues.some((a: any) => a.wordingStatus === 'outdated'));
  assert.ok(finding, 'the scan finds the drift');
  assert.equal(radar().drifts[`${finding.id}:DD-1`].status, 'open');
  const request = { projectKey: 'DD', candidateId: finding.id, issueKey: 'DD-1' };

  const preview = await handler.previewWordingFix({ payload: request, context: ctx });
  assert.equal(preview.ok, true);
  assert.deepEqual([preview.preview.from, preview.preview.to], ['separate channel plans', 'one shared launch plan']);
  assert.equal(preview.preview.changes.length, 1);
  assert.equal(preview.preview.needsSharingConfirmation, true, 'a Confluence source needs the person to confirm sharing');
  assert.equal(puts.length, 0, 'a preview changes nothing');

  const unconfirmed = await handler.applyWordingFix({ payload: { ...request, digest: preview.preview.digest }, context: ctx });
  assert.equal(unconfirmed.ok, false);
  assert.match(unconfirmed.error, /Confirm that the new wording can be shared/);
  assert.equal(puts.length, 0);

  const stale = await handler.applyWordingFix({ payload: { ...request, digest: 'not-the-preview', confirmSharing: true }, context: ctx });
  assert.equal(stale.ok, false);
  assert.match(stale.error, /changed since you previewed/);
  assert.equal(stale.preview.digest, preview.preview.digest, 'the current preview comes back');
  assert.equal(puts.length, 0);

  const applied = await handler.applyWordingFix({ payload: { ...request, digest: preview.preview.digest, confirmSharing: true }, context: ctx });
  assert.equal(applied.ok, true);
  assert.deepEqual([applied.changed, applied.resolved, applied.fields], [1, 1, ['description']]);
  assert.equal(puts.length, 1);
  assert.equal(puts[0].path, '/rest/api/3/issue/DD-1');
  assert.equal(puts[0].body.fields.description.content[1].content[0].text, 'Scheduling: this work keeps one shared launch plan for now.');
  assert.equal(puts[0].body.fields.summary, undefined, 'the unchanged summary is not sent');
  const drift = radar().drifts[`${finding.id}:DD-1`];
  assert.deepEqual([drift.status, drift.resolvedBy], ['resolved', 'radar-fix']);
  assert.equal(kvsMemory.get(`review:DD:${finding.id}`)?.status, 'relevant', 'applying counts as marking it relevant');

  const again = await handler.previewWordingFix({ payload: request, context: ctx });
  assert.equal(again.ok, false, 'nothing left to fix');

  const { findIssueDecisions } = await import('../src/rovo/actions.js');
  const agentView = JSON.stringify(await findIssueDecisions({ issueKey: 'DD-1', context: ctx }));
  assert.match(agentView, /the Use decided wording fix in Decision Drift Radar/, 'the Rovo agent says the fix resolved it, not a later scan');
});

test('no edit permission, or Jira refusing the edit, changes nothing', async () => {
  description = doc(para(t('Scheduling: this work keeps separate channel plans for now.')));
  const scan = await handler.getProjectRadar({ payload: { projectKey: 'DD' }, context: ctx });
  const finding = scan.candidates.find((c: any) => c.affectedIssues.some((a: any) => a.wordingStatus === 'outdated'));
  const request = { projectKey: 'DD', candidateId: finding.id, issueKey: 'DD-1' };
  const preview = await handler.previewWordingFix({ payload: request, context: ctx });
  const before = puts.length;

  canEdit = false;
  const denied = await handler.applyWordingFix({ payload: { ...request, digest: preview.preview.digest, confirmSharing: true }, context: ctx });
  assert.equal(denied.ok, false);
  assert.equal(puts.length, before, 'no request is sent without permission');
  canEdit = true;

  putStatus = 403;
  const refused = await handler.applyWordingFix({ payload: { ...request, digest: preview.preview.digest, confirmSharing: true }, context: ctx });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /permission to edit DD-1/);
  assert.equal(radar().drifts[`${finding.id}:DD-1`].status, 'open', 'the drift stays open when the edit failed');
  putStatus = 204;
});

test('invalid requests are refused before anything is read', async () => {
  for (const payload of [{ projectKey: 'DD', candidateId: 'x', issueKey: 'DD-1' }, { projectKey: 'DD', candidateId: 'dc_0123456789abcdef', issueKey: 'OTHER-1' }]) {
    const result = await handler.previewWordingFix({ payload, context: ctx });
    assert.equal(result.ok, false);
  }
  const noDigest = await handler.applyWordingFix({ payload: { projectKey: 'DD', candidateId: 'dc_0123456789abcdef', issueKey: 'DD-1' }, context: ctx });
  assert.equal(noDigest.ok, false);
});

test('the preview shows the sentence around wording that sits in its own text node', () => {
  const fields = {
    summary: 'Plan',
    description: doc(para(t('Scheduling: this work keeps '), t('separate channel plans'), t(' for now, see the '), t('launch brief', [{ type: 'strong' }]), t('.')))
  };
  const plan = planWordingFix(fields, 'separate channel plans', 'one shared launch plan');
  assert.equal(plan.ok, true);
  const [change] = plan.changes;
  assert.equal(change.before, 'Scheduling: this work keeps ');
  assert.equal(change.after, ' for now, see the launch brief.');
  assert.deepEqual([change.cutBefore, change.cutAfter], [false, false]);
  const parts = plan.update.description.content[0].content;
  assert.equal(parts[1].text, 'one shared launch plan');
  assert.deepEqual(parts[3], { type: 'text', text: 'launch brief', marks: [{ type: 'strong' }] }, 'the bold text next to it is untouched');
});
