/**
 * Drift in meaning: the AI pass asks whether issues that may be affected by a decision still state
 * the plan it changed. A conflict is kept only if its phrase is found in the issue, is shown with an
 * "AI" label and reason, and is never counted as a drift. Fictional fixtures.
 */
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { kvsMemory } from './mocks/kvs.mjs';

const g = globalThis as any;
const { attachAiConflicts, checkConflicts, conflictPairs } = await import('../src/resolvers/ai.js');

const decision = (affectedIssues: any[]) => ({
  id: 'dc_1', kind: 'decision', summary: 'Use the hosted payment form instead of the legacy card form.',
  evidence: { quote: 'Decision: Use the hosted payment form instead of the legacy card form.' }, affectedIssues
});
const issues = [
  { key: 'PAY-1', title: 'Checkout page', description: 'Build our own card-entry fields into the checkout page.' },
  { key: 'PAY-2', title: 'Refunds', description: 'Refunds still use the legacy card form.' },
  { key: 'PAY-3', title: 'Receipts', description: 'Send receipts by email.' }
];
const reply = (conflicts: unknown) => ({ choices: [{ message: { content: JSON.stringify({ conflicts }) }, finish_reason: 'stop' }] });

beforeEach(() => {
  kvsMemory.clear();
  delete g.__conflictChat;
  g.__conflictCalls = [];
});

test('asks only about likely issues that do not already show the replaced or new wording', () => {
  const pairs = conflictPairs([
    decision([
      { issueKey: 'PAY-1', relevance: 0.7, reasons: ['Shares terms'] },
      { issueKey: 'PAY-2', relevance: 0.95, wordingStatus: 'outdated', reasons: [] },
      { issueKey: 'PAY-3', relevance: 0.3, reasons: [] }
    ]),
    { ...decision([{ issueKey: 'PAY-1', relevance: 0.9, reasons: [] }]), id: 'oq_1', kind: 'open_question' }
  ], issues);
  assert.deepEqual(pairs.map((p: any) => [p.candidateId, p.issueKey]), [['dc_1', 'PAY-1']]);
});

test('keeps a conflict only when its phrase is in the issue and is not just the decision\'s words', async () => {
  const pairs = [
    { candidateId: 'dc_1', summary: 's', quote: 'Decision: Use the hosted payment form instead of the legacy card form.', issueKey: 'PAY-1', title: issues[0].title, description: issues[0].description, relevance: 0.7 },
    { candidateId: 'dc_1', summary: 's', quote: 'Decision: Use the hosted payment form instead of the legacy card form.', issueKey: 'PAY-3', title: issues[2].title, description: issues[2].description, relevance: 0.6 }
  ];
  g.__conflictChat = () => reply([
    { pair: 1, phrase: 'Build our own card-entry fields' },
    { pair: 2, phrase: 'Send receipts by post' },
    { pair: 9, phrase: 'anything' }
  ]);
  const result = await checkConflicts(pairs);
  assert.equal(result.ok, true);
  assert.deepEqual(result.conflicts, [{ candidateId: 'dc_1', issueKey: 'PAY-1', phrase: 'Build our own card-entry fields' }]);

  g.__conflictChat = () => reply([{ pair: 1, phrase: 'hosted payment form' }]);
  assert.deepEqual((await checkConflicts([{ ...pairs[0], description: 'Use the hosted payment form.' }])).conflicts, [], 'the decision\'s own words are not a conflict');

  g.__conflictChat = () => { throw new Error('down'); };
  assert.deepEqual(await checkConflicts(pairs), { ok: false, conflicts: [] }, 'a failed call adds nothing and does not throw');
  assert.deepEqual(await checkConflicts([]), { ok: true, conflicts: [] });
});

test('a saved conflict is shown while the issue still says it, and never counts as a drift', async () => {
  kvsMemory.set('ai-conflicts:PAY', { conflicts: [{ candidateId: 'dc_1', issueKey: 'PAY-1', phrase: 'Build our own card-entry fields' }] });
  const [marked] = await attachAiConflicts('PAY', [decision([{ issueKey: 'PAY-1', relevance: 0.7, reasons: ['Shares terms'] }])], issues);
  const affected = marked.affectedIssues[0];
  assert.deepEqual(affected.aiConflict, { phrase: 'Build our own card-entry fields' });
  assert.equal(affected.wordingStatus, undefined, 'not marked as outdated wording');
  assert.match(affected.reasons.at(-1), /^AI: the issue says “Build our own card-entry fields”, which may contradict this decision\. Check it\.$/);

  const edited = [{ ...issues[0], description: 'Embed the hosted payment form in the checkout page.' }];
  const [after] = await attachAiConflicts('PAY', [decision([{ issueKey: 'PAY-1', relevance: 0.7, reasons: [] }])], edited);
  assert.equal(after.affectedIssues[0].aiConflict, undefined, 'gone once the issue no longer says it');
});
