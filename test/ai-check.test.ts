/**
 * The second-step AI check: each AI suggestion is shown with the lines around it, and only
 * suggestions the check confirms are kept, with the kind it gave. Fictional fixtures.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as any;
const { verifyCandidates } = await import('../src/resolvers/ai.js');

const source = {
  id: 'page-1', type: 'confluence_page', title: 'Sync notes', url: '', projectKey: 'MC', updatedAt: '2026-12-01T00:00:00Z',
  text: ['## Launch', 'Lena asked whether we should move the launch.', 'The team is going ahead with Tuesday sends.', 'Marcus will update the calendar.', 'Should we invite partners?', 'Yes, we will invite them.'].join('\n')
};
const candidate = (quote: string, kind = 'decision') => ({ id: `dc_${quote.length}`, kind, source: { id: 'page-1' }, evidence: { quote } });
const reply = (verdicts: unknown) => ({ choices: [{ message: { content: JSON.stringify({ verdicts }) }, finish_reason: 'stop' }], usage: { input_tokens: 10, output_tokens: 5 } });

test('keeps only confirmed suggestions, with the kind the check gave, and shows context lines', async () => {
  g.__checkChat = () => reply([{ n: 1, kind: 'decision' }, { n: 2, kind: 'none' }, { n: 3, kind: 'proposal' }]);
  const candidates = [
    candidate('The team is going ahead with Tuesday sends.'),
    candidate('Marcus will update the calendar.'),
    candidate('Should we invite partners?', 'open_question')
  ];
  const result = await verifyCandidates({ candidates, sources: [source] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.kept.map((c: any) => [c.evidence.quote, c.kind]), [
    ['The team is going ahead with Tuesday sends.', 'decision'],
    ['Should we invite partners?', 'proposal']
  ]);
  assert.equal(result.dropped, 1);
  const sent = g.__llmCalls.at(-1).messages[1].content;
  assert.match(sent, /Candidate 1 \(suggested: decision\)\n {2}before: ## Launch\n {2}before: Lena asked whether we should move the launch\.\n {2}SENTENCE: The team is going ahead with Tuesday sends\.\n {2}after: Marcus will update the calendar\./);
  assert.match(sent, /SENTENCE: Should we invite partners\?\n {2}after: Yes, we will invite them\./, 'the answer after a question is shown, so it can be judged answered');
});

test('an unreadable or cut-off reply keeps nothing; no candidates means no call', async () => {
  g.__checkChat = () => ({ choices: [{ message: { content: 'not json' }, finish_reason: 'stop' }] });
  assert.equal((await verifyCandidates({ candidates: [candidate('The team is going ahead with Tuesday sends.')], sources: [source] })).ok, false);
  g.__checkChat = () => ({ choices: [{ message: { content: '{"verdicts":[{"n":1,"kind":"decision"}' }, finish_reason: 'length' }] });
  assert.equal((await verifyCandidates({ candidates: [candidate('The team is going ahead with Tuesday sends.')], sources: [source] })).ok, false);
  const before = g.__llmCalls.length;
  const none = await verifyCandidates({ candidates: [], sources: [source] });
  assert.deepEqual([none.ok, none.kept.length, g.__llmCalls.length], [true, 0, before]);
});

test('verdicts with unknown kinds or numbers are ignored', async () => {
  g.__checkChat = () => reply([{ n: 1, kind: 'maybe' }, { n: 7, kind: 'decision' }]);
  const result = await verifyCandidates({ candidates: [candidate('The team is going ahead with Tuesday sends.')], sources: [source] });
  assert.deepEqual([result.ok, result.kept.length, result.dropped], [true, 0, 1]);
});

test('sourcesFromNumbered rebuilds each source from the numbered listing', async () => {
  const { sourcesFromNumbered } = await import('../src/resolvers/ai.js');
  const text = ['### Source 1: Notes', '## Launch', '1.1 We agreed to ship Tuesdays.', '(already found) Decision: no Fridays.', '', '### Source 2: MC-1 description', '2.1 Keep separate plans.'].join('\n');
  const sources = sourcesFromNumbered(text, [['1.1', 'page-1', 'We agreed to ship Tuesdays.'], ['2.1', 'issue-1', 'Keep separate plans.']]);
  assert.deepEqual(sources, [
    { id: 'page-1', text: '## Launch\nWe agreed to ship Tuesdays.\nDecision: no Fridays.' },
    { id: 'issue-1', text: 'Keep separate plans.' }
  ]);
});

test('the background AI job saves only what the check confirms', async () => {
  delete g.__checkChat;
  const { runAiJob } = await import('../src/resolvers/ai.js');
  const { kvsMemory } = await import('./mocks/kvs.mjs');
  kvsMemory.set('ai-job:CHK', { jobId: 'job-1', state: 'running', startedAt: new Date().toISOString() });
  g.__chat = () => ({ choices: [{ message: { content: JSON.stringify({ findings: [{ id: '1.1', kind: 'decision' }, { id: '1.2', kind: 'decision' }] }) }, finish_reason: 'stop' }] });
  g.__checkChat = () => reply([{ n: 1, kind: 'decision' }, { n: 2, kind: 'none' }]);
  const text = ['### Source 1: Sync notes', '1.1 The team is going ahead with Tuesday sends.', '1.2 Marcus will update the calendar by Friday.'].join('\n');
  await runAiJob({ body: { jobId: 'job-1', projectKey: 'CHK', text, ids: [['1.1', 'page-1', 'The team is going ahead with Tuesday sends.'], ['1.2', 'page-1', 'Marcus will update the calendar by Friday.']] } });
  delete g.__checkChat;
  const saved = kvsMemory.get('ai-proposals:CHK');
  assert.deepEqual(saved.proposals.map((p: any) => [p.quote, p.kind]), [['The team is going ahead with Tuesday sends.', 'decision']]);
  const job = kvsMemory.get('ai-job:CHK');
  assert.deepEqual([job.state, job.checkedOut], ['done', 1]);
});

test('the strict check keeps a decision only when the group settled it, in words it can find, with enough content', async () => {
  g.__checkChat = () => reply([
    { n: 1, kind: 'decision', who: 'group', settled_by: 'The team is going ahead' },
    { n: 2, kind: 'decision', who: 'one_person', settled_by: 'The team is going ahead' },
    { n: 3, kind: 'decision', who: 'group', settled_by: 'everyone agreed' },
    { n: 4, kind: 'decision', who: 'group', settled_by: 'Yes, we will invite them' },
    { n: 5, kind: 'open_question' }
  ]);
  const candidates = [
    candidate('The team is going ahead with Tuesday sends.'),
    candidate('The team is going ahead with Tuesday sends.'),
    candidate('The team is going ahead with Tuesday sends.'),
    candidate('Yes, we will invite them.'),
    candidate('Should we invite partners?', 'open_question')
  ];
  const result = await verifyCandidates({ candidates, sources: [source], strict: true });
  assert.equal(result.ok, true);
  assert.deepEqual(result.kept.map((c: any) => [c.evidence.quote, c.kind]), [
    ['The team is going ahead with Tuesday sends.', 'decision'],
    ['Yes, we will invite them.', 'decision'],
    ['Should we invite partners?', 'open_question']
  ], 'one person, words not in the lines shown: dropped');
  assert.match(g.__llmCalls.at(-1).messages[0].content, /"who"/, 'the strict prompt asks who settled it');

  g.__checkChat = () => reply([{ n: 1, kind: 'decision', who: 'group', settled_by: 'Yes' }]);
  const short = await verifyCandidates({ candidates: [candidate('Yes, we will invite them.')], sources: [source], strict: true });
  assert.equal(short.kept.length, 1, 'five words is enough');
  g.__checkChat = () => reply([{ n: 1, kind: 'decision', who: 'group', settled_by: 'Should we invite partners' }]);
  const tiny = await verifyCandidates({ candidates: [candidate('Should we invite partners?')], sources: [source], strict: true });
  assert.equal(tiny.kept.length, 0, 'a four-word decision says too little');
});
