/**
 * Scores the current wording rules on the conversational sets: dev3 (used for tuning), fresh3
 * (scored once on 5 December 2026, then used for tuning) and fresh4 (labelled without access to
 * the rules, frozen before any run, scored once on 6 December 2026). Same matching as run.ts.
 * "Before" repeats the counts recorded for the rules at df7e0b3, before any conversational
 * tuning, as fixed numbers.
 *
 * Run: node --import ./test/register.mjs benchmark/score-conversational.ts
 */
import { readFileSync } from 'node:fs';
import { normalize, prepareMarkdown } from './prepare.ts';

type Kind = 'decision' | 'open_question' | 'proposal';
interface Tally { tp: number; fp: number; fn: number }
const KINDS: Kind[] = ['decision', 'open_question', 'proposal'];
const SETS = [
  { dir: 'dev3', labels: 'labels-dev3.json', name: 'Third development set (dev3, used for tuning)', before: { decision: [2, 95, 13], any: [10, 113, 21] } },
  { dir: 'fresh3', labels: 'labels-fresh3.json', name: 'fresh3 (scored once on 5 Dec; used for tuning since 6 Dec)', before: { decision: [1, 27, 14], any: [10, 62, 27] } },
  { dir: 'fresh4', labels: 'labels-fresh4.json', name: 'Fifth fresh set (fresh4, frozen, scored once on 6 Dec)', before: { decision: [1, 13, 24], any: [25, 46, 58] } }
];
const extract = (await import('../src/domain/extractDecisions.ts')).extractDecisions as (input: unknown) => { candidates: Array<{ kind: Kind; evidence: { quote: string } }> };

function matches(finding: string, label: string): boolean {
  const a = normalize(finding);
  const b = normalize(label);
  if (!a || !b) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long.includes(short) && short.length >= long.length / 2;
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${Math.round((100 * n) / d)}%`);
const row = ([tp, fp, fn]: number[]) => `${tp} found, ${fp} false, ${fn} missed (${pct(tp, tp + fp)} / ${pct(tp, tp + fn)})`;

console.log('| Set | Rules | Decisions | Anything flagged (kind ignored) |\n| --- | --- | --- | --- |');
for (const set of SETS) {
  const docs = (JSON.parse(readFileSync(`benchmark/${set.labels}`, 'utf8')) as { documents: Array<{ file: string; labels: Array<{ kind: Kind; text: string; ambiguous?: boolean }> }> }).documents;
  const byKind = Object.fromEntries(KINDS.map((k) => [k, { tp: 0, fp: 0, fn: 0 }])) as Record<Kind, Tally>;
  const any: Tally = { tp: 0, fp: 0, fn: 0 };
  for (const doc of docs) {
    const text = prepareMarkdown(readFileSync(`benchmark/${set.dir}/${doc.file}`, 'utf8'));
    const { candidates } = extract({ sources: [{ id: `bench-${doc.file}`, type: 'confluence_page', title: doc.file, url: '', projectKey: 'BENCH', updatedAt: '2026-01-01T00:00:00Z', text }], issues: [] });
    const used = new Set<number>();
    for (const c of candidates) {
      const hit = doc.labels.map((label, index) => ({ label, index }))
        .filter(({ index, label }) => !used.has(index) && matches(c.evidence.quote, label.text))
        .sort((x, y) => Number(y.label.kind === c.kind) - Number(x.label.kind === c.kind))[0];
      if (!hit) { byKind[c.kind].fp++; any.fp++; continue; }
      used.add(hit.index);
      if (hit.label.ambiguous) continue;
      any.tp++;
      if (hit.label.kind === c.kind) byKind[c.kind].tp++;
      else { byKind[c.kind].fp++; byKind[hit.label.kind].fn++; }
    }
    doc.labels.forEach((label, index) => { if (!label.ambiguous && !used.has(index)) { byKind[label.kind].fn++; any.fn++; } });
  }
  const d = byKind.decision;
  console.log(`| ${set.name} | before (df7e0b3) | ${row(set.before.decision)} | ${row(set.before.any)} |`);
  console.log(`| | now | ${row([d.tp, d.fp, d.fn])} | ${row([any.tp, any.fp, any.fn])} |`);
}
