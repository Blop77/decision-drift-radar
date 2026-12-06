/**
 * The opt-in automatic AI pass: off by default, changed only by project admins, started after a
 * person's scan at most once a day, never while a pass is running, and never failing the scan.
 * Fictional fixtures.
 */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { kvsMemory } from './mocks/kvs.mjs';
import { AUTO_AI_INTERVAL_MS, maybeStartAutoAiJob } from '../src/resolvers/ai.js';
import { handler } from '../src/resolvers/index.js';

const g = globalThis as any;
const projectKey = 'AU';
let canAdminister: boolean;
const source = {
  id: 'page-1', type: 'confluence_page', title: 'Sync notes', url: '', projectKey, updatedAt: '2026-12-01T00:00:00Z',
  text: 'After the review, the team is going ahead with Tuesday sends.'
};
const start = (now = Date.now()) => maybeStartAutoAiJob({ projectKey, sources: [source], known: [], now });

beforeEach(() => {
  kvsMemory.clear();
  g.__queued = [];
  delete g.__queueFail;
  canAdminister = false;
  g.__jira = (path: string, json: any) => {
    if (path.includes('/mypermissions')) return json({ permissions: { ADMINISTER_PROJECTS: { havePermission: canAdminister } } });
    return json({}, 404);
  };
});

test('off by default: a scan starts nothing', async () => {
  assert.deepEqual(await start(), { started: false });
  assert.equal(g.__queued.length, 0);
});

test('when on, it starts once, then not again within a day, and not while a pass runs', async () => {
  kvsMemory.set(`ai-auto:${projectKey}`, true);
  const now = Date.parse('2026-12-06T10:00:00Z');
  assert.deepEqual(await start(now), { started: true });
  assert.equal(g.__queued.length, 1);
  assert.equal(g.__queued[0].queue, 'ai-pass');

  kvsMemory.set(`ai-job:${projectKey}`, { ...kvsMemory.get(`ai-job:${projectKey}`), state: 'done' });
  assert.deepEqual(await start(now + AUTO_AI_INTERVAL_MS - 60_000), { started: false }, 'less than a day later');
  assert.equal(g.__queued.length, 1);

  kvsMemory.set(`ai-job:${projectKey}`, { jobId: 'x', state: 'running', startedAt: new Date().toISOString() });
  assert.deepEqual(await start(now + AUTO_AI_INTERVAL_MS + 60_000), { started: false }, 'a pass is already running');

  kvsMemory.set(`ai-job:${projectKey}`, { jobId: 'x', state: 'done' });
  kvsMemory.delete(`ai-last:${projectKey}`); // the short cooldown between runs uses the real clock
  assert.deepEqual(await start(now + AUTO_AI_INTERVAL_MS + 60_000), { started: true }, 'a day later');
  assert.equal(g.__queued.length, 2);
});

test('a failure to start never throws, and is not recorded as a run', async () => {
  kvsMemory.set(`ai-auto:${projectKey}`, true);
  g.__queueFail = true;
  assert.deepEqual(await start(), { started: false });
  assert.equal(kvsMemory.has(`ai-auto-last:${projectKey}`), false);
});

test('only project admins can change the setting; everyone can see it', async () => {
  const input = { payload: { projectKey, enabled: true }, context: { accountId: 'tester' } };
  assert.deepEqual(await handler.getAutoAiSetting(input), { ok: true, canManage: false, enabled: false });
  assert.equal((await handler.setAutoAiSetting(input)).ok, false);
  assert.equal(kvsMemory.has(`ai-auto:${projectKey}`), false);

  canAdminister = true;
  assert.deepEqual(await handler.setAutoAiSetting(input), { ok: true, enabled: true });
  assert.deepEqual(await handler.getAutoAiSetting(input), { ok: true, canManage: true, enabled: true });
  canAdminister = false;
  assert.deepEqual(await handler.getAutoAiSetting(input), { ok: true, canManage: false, enabled: true });
  assert.equal((await handler.setAutoAiSetting({ ...input, payload: { projectKey, enabled: 'yes' } })).ok, false);
});
