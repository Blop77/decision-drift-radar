/**
 * Runs two rule versions once over the frozen comment set and writes every sentence either one
 * calls a decision, shuffled and without saying which version flagged it, for a blind labeller.
 * The output holds comment text, so it goes outside the repo.
 * Usage: node --import ./test/register.mjs benchmark/apache-jira/run.ts <cacheDir> <beforeRulesDir> <outDir>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fetchJson, plainText } from './jira.ts';

const [cacheDir, beforeDir, outDir] = process.argv.slice(2);
const after = await import('../../src/domain/extractDecisions.ts');
const before = await import(join(beforeDir, 'src/domain/extractDecisions.ts'));
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const rows = readFileSync(join(import.meta.dirname, 'comments.tsv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
const wanted = new Map(rows.map(([project, issue, comment, created, hash]) => [comment, { project, issue, created, hash }]));
const bodies = new Map<string, string>();
for (const project of new Set(rows.map((r) => r[0]))) {
  for (let startAt = 0; startAt < 300; startAt += 100) {
    const page = await fetchJson(cacheDir, `/search?jql=${encodeURIComponent(`project = ${project} AND (comment ~ "decided" OR comment ~ "agreed" OR comment ~ "approved" OR comment ~ "resolved" OR comment ~ "consensus" OR comment ~ "decision") ORDER BY created DESC`)}&fields=comment&startAt=${startAt}&maxResults=100`);
    for (const issue of page.issues) for (const c of issue.fields.comment?.comments ?? []) if (wanted.has(c.id)) bodies.set(c.id, String(c.body));
    if (startAt + 100 >= page.total) break;
  }
}
let changed = 0;
const calls = new Map<string, any>();
for (const [comment, ref] of wanted) {
  const body = bodies.get(comment);
  if (body === undefined || sha(body) !== ref.hash) { changed++; continue; }
  const source = { id: comment, type: 'jira_comment', title: `Comment on ${ref.issue}`, url: '', text: plainText(body), projectKey: ref.project, updatedAt: ref.created };
  for (const [version, rules] of [['before', before], ['after', after]] as const) {
    for (const d of rules.extractDecisions({ sources: [source], issues: [] }).candidates) {
      if (d.kind !== 'decision') continue;
      const key = `${comment}\u0000${d.evidence.quote}`;
      const call = calls.get(key) ?? { comment, issue: ref.issue, quote: d.evidence.quote, before: false, after: false, text: source.text };
      call[version] = true;
      calls.set(key, call);
    }
  }
}
// A fixed shuffle, so the labeller sees no order by version.
const list = [...calls.values()].sort((a, b) => sha(a.comment + a.quote).localeCompare(sha(b.comment + b.quote)));
list.forEach((call, i) => { call.item = i + 1; });
writeFileSync(join(outDir, 'apache-calls.json'), JSON.stringify(list, null, 1));
writeFileSync(join(outDir, 'apache-for-labeller.json'), JSON.stringify(list.map(({ item, issue, quote, text }) => ({ item, issue, sentence: quote, comment: text })), null, 1));
console.log(`comments ${wanted.size}, changed or missing ${changed}, decision calls: before ${list.filter((c) => c.before).length}, after ${list.filter((c) => c.after).length}, union ${list.length}`);
