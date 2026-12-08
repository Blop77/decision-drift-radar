/**
 * Collects the comments of up to 300 of the most recently created issues of each project on Apache's
 * public Jira whose comments use decision wording (decided, agreed, approved, resolved, consensus,
 * decision), as references only (issue key, comment id, created time, SHA-256 of the body). The comment
 * text is not stored in the repo; `score.ts` fetches it again and checks the hash.
 * Usage: node --import ./test/register.mjs benchmark/apache-jira/collect.ts <cacheDir> PROJECT...
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fetchJson } from './jira.ts';

const [cacheDir, ...projects] = process.argv.slice(2);
mkdirSync(cacheDir, { recursive: true });
const rows: string[] = ['project\tissue\tcomment\tcreated\tsha256'];
for (const project of projects) {
  let n = 0;
  for (let startAt = 0; startAt < 300; startAt += 100) {
    const page = await fetchJson(cacheDir, `/search?jql=${encodeURIComponent(`project = ${project} AND (comment ~ "decided" OR comment ~ "agreed" OR comment ~ "approved" OR comment ~ "resolved" OR comment ~ "consensus" OR comment ~ "decision") ORDER BY created DESC`)}&fields=comment&startAt=${startAt}&maxResults=100`);
    for (const issue of page.issues) {
      for (const c of issue.fields.comment?.comments ?? []) {
        rows.push([project, issue.key, c.id, c.created, createHash('sha256').update(String(c.body)).digest('hex')].join('\t'));
        n++;
      }
    }
    if (startAt + 100 >= page.total) break;
  }
  console.log(project, n, 'comments');
}
writeFileSync(join(import.meta.dirname, 'comments.tsv'), rows.join('\n') + '\n');
