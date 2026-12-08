/**
 * Scores decision precision on the frozen Apache Jira comment set from `labels.json`.
 * `labels.json` holds, per labelled sentence: the comment id, the SHA-256 of the sentence, which rule
 * versions called it a decision, whether it was in the random sample of old-only calls, and the label.
 * Usage: node --import ./test/register.mjs benchmark/apache-jira/score.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { counts, labels } = JSON.parse(readFileSync(join(import.meta.dirname, 'labels.json'), 'utf8'));
const pct = (a: number, b: number) => `${Math.round((100 * a) / b)}%`;
const after = labels.filter((l: any) => l.after);
const afterTrue = after.filter((l: any) => l.label === 'decision').length;
const sample = labels.filter((l: any) => l.sample);
const sampleTrue = sample.filter((l: any) => l.label === 'decision').length;
const oldOnly = counts.before - counts.after;
const beforeEstimate = afterTrue + (sampleTrue / sample.length) * oldOnly;
console.log(`Comments: ${counts.comments}. Decision calls: before ${counts.before}, after ${counts.after}.`);
console.log(`After (d4a5ef6): ${afterTrue} of ${after.length} labelled real decisions (${pct(afterTrue, after.length)}).`);
console.log(`Old-only calls: ${sampleTrue} of a random ${sample.length} of ${oldOnly} labelled real decisions.`);
console.log(`Before (723d214), estimated: about ${Math.round(beforeEstimate)} of ${counts.before} real (${pct(beforeEstimate, counts.before)}).`);
