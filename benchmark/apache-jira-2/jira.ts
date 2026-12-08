/** Read-only, cached requests to Apache's public Jira REST API, about two a second. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const BASE = 'https://issues.apache.org/jira/rest/api/2';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchJson(cacheDir: string, path: string): Promise<any> {
  const file = join(cacheDir, createHash('sha1').update(path).digest('hex') + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 1; attempt <= 6; attempt++) {
    await sleep(500);
    try {
      const res = await fetch(BASE + path, { headers: { 'User-Agent': 'benchmark-client', Accept: 'application/json' } });
      if (res.ok) {
        const json = await res.json();
        writeFileSync(file, JSON.stringify(json));
        return json;
      }
      if (res.status !== 429 && res.status < 500) throw new Error(`${res.status} for ${path}`);
    } catch (error: any) {
      if (/^\d{3} for/.test(String(error?.message))) throw error;
    }
    await sleep(3000 * attempt);
  }
  throw new Error(`gave up on ${path}`);
}

/** Jira wiki markup to the plain text Radar reads: code, quotes and markup removed, one paragraph per line. */
export const plainText = (s: string | null | undefined) => String(s ?? '')
  .replace(/\{(code|noformat)[^}]*\}[\s\S]*?\{\1\}/g, ' ')
  .replace(/\{quote\}[\s\S]*?\{quote\}/g, ' ')
  .replace(/^bq\. .*$/gm, ' ')
  .replace(/^\s*[*#-]+\s+/gm, '- ')
  .replace(/\[~[^\]]+\]/g, 'someone')
  .replace(/\[([^|\]]+)\|[^\]]+\]/g, '$1')
  .replace(/[{}]/g, ' ')
  .replace(/\r/g, '');
