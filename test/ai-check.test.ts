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
  g.__chat = () => reply([{ n: 1, kind: 'decision' }, { n: 2, kind: 'none' }, { n: 3, kind: 'proposal' }]);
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
  g.__chat = () => ({ choices: [{ message: { content: 'not json' }, finish_reason: 'stop' }] });
  assert.equal((await verifyCandidates({ candidates: [candidate('The team is going ahead with Tuesday sends.')], sources: [source] })).ok, false);
  g.__chat = () => ({ choices: [{ message: { content: '{"verdicts":[{"n":1,"kind":"decision"}' }, finish_reason: 'length' }] });
  assert.equal((await verifyCandidates({ candidates: [candidate('The team is going ahead with Tuesday sends.')], sources: [source] })).ok, false);
  const before = g.__llmCalls.length;
  const none = await verifyCandidates({ candidates: [], sources: [source] });
  assert.deepEqual([none.ok, none.kept.length, g.__llmCalls.length], [true, 0, before]);
});

test('verdicts with unknown kinds or numbers are ignored', async () => {
  g.__chat = () => reply([{ n: 1, kind: 'maybe' }, { n: 7, kind: 'decision' }]);
  const result = await verifyCandidates({ candidates: [candidate('The team is going ahead with Tuesday sends.')], sources: [source] });
  assert.deepEqual([result.ok, result.kept.length, result.dropped], [true, 0, 1]);
});
