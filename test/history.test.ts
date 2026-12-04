/**
 * Drift history for the project page's charts: weekly opened / resolved / still-open counts,
 * the median days to fix and how drifts were resolved, from the drifts a user can see.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { radarHistory } = await import('../src/resolvers/drift.js');

const NOW = '2026-12-04T12:00:00.000Z';
const daysAgo = (n: number) => new Date(Date.parse(NOW) - n * 86400000).toISOString();
const open = (firstSeen: number) => ({ status: 'open', firstSeenAt: daysAgo(firstSeen) });
const resolved = (firstSeen: number, fixed: number, resolvedBy: string) => ({ status: 'resolved', firstSeenAt: daysAgo(firstSeen), resolvedAt: daysAgo(fixed), resolvedBy });

test('weekly counts, median days to fix and how drifts were resolved', () => {
  const described = [
    { affectedIssues: [{ issueKey: 'A-1', drift: open(3) }, { issueKey: 'A-2', drift: resolved(20, 10, 'radar-fix') }, { issueKey: 'A-3' }], resolvedIssues: [] },
    { affectedIssues: [], resolvedIssues: [{ issueKey: 'A-4', ...resolved(30, 26, 'issue-update') }, { issueKey: 'A-5', ...resolved(12, 2, 'scan') }] }
  ];
  const history = radarHistory(described, NOW, 8);
  assert.equal(history.weeks.length, 8);
  assert.equal(history.weeks.at(-1).weekStart, daysAgo(7).slice(0, 10));
  assert.deepEqual(history.weeks.map((w: any) => w.opened), [0, 0, 0, 1, 0, 1, 1, 1]);
  assert.deepEqual(history.weeks.map((w: any) => w.resolved), [0, 0, 0, 0, 1, 0, 1, 1]);
  assert.deepEqual(history.weeks.map((w: any) => w.openAtEnd), [0, 0, 0, 1, 0, 1, 1, 1], 'A-4 is open at the end of its first week only');
  assert.equal(history.open, 1);
  assert.equal(history.resolved, 3);
  assert.equal(history.medianDaysToFix, 10, 'fix times 10, 4 and 10 days');
  assert.deepEqual(history.resolvedBy, { edit: 1, radarFix: 1, scan: 1 });
});

test('no drifts: empty weeks and no median', () => {
  const history = radarHistory([{ affectedIssues: [{ issueKey: 'A-1' }], resolvedIssues: [] }], NOW, 4);
  assert.deepEqual(history.weeks.map((w: any) => w.opened + w.resolved + w.openAtEnd), [0, 0, 0, 0]);
  assert.equal(history.medianDaysToFix, null);
  assert.deepEqual([history.open, history.resolved], [0, 0]);
});

test('the sample: its fictional history ends with as many open drifts as its drifting issues', async () => {
  const { handler } = await import('../src/resolvers/index.js');
  const sample = await handler.getSampleRadar({ payload: {}, context: {} });
  assert.equal(sample.sample, true);
  assert.equal(sample.history.weeks.length, 8);
  assert.equal(sample.history.open, sample.radar.drifting, 'the chart and the tiles agree');
  assert.equal(sample.history.weeks.at(-1).openAtEnd, sample.radar.drifting);
  assert.equal(sample.radar.resolved, sample.history.resolved);
  assert.equal(sample.radar.findings, sample.candidates.length);
});
