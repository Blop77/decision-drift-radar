/**
 * Scores the two-step AI check: rules only, rules plus the AI pass, and rules plus the AI pass
 * after the second-step check, on the sets in a recorded run (benchmark/ai-check-results.json).
 * Uses the same matching as run.ts: a finding matches a label when one normalised text contains
 * the other and the shorter is at least half as long; each label and finding is used once;
 * findings that match an ambiguous label are not scored.
 *
 * Run: node --import ./test/register.mjs benchmark/score-ai-check.ts
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { normalize, prepareMarkdown } from './prepare.ts';

type Kind = 'decision' | 'open_question' | 'proposal';
interface Label { kind: Kind; text: string; ambiguous?: boolean }
interface Finding { kind: Kind; quote: string }
interface Entry { set: string; file: string; inputSha256: string; ok: boolean; ai?: Finding[]; checked?: Finding[] | null; checkOk?: boolean; strict?: Finding[] | null; strictOk?: boolean }
interface Tally { tp: number; fp: number; fn: number }

const KINDS: Kind[] = ['decision', 'open_question', 'proposal'];
const LABELS: Record<string, string> = { corpus: 'labels.json', dev2: 'labels-dev2.json', fresh2: 'labels-fresh2.json', heldout: 'labels-heldout.json', dev3: 'labels-dev3.json', fresh3: 'labels-fresh3.json', fresh4: 'labels-fresh4.json' };
const NAMES: Record<string, string> = { corpus: 'Development set', dev2: 'Second development set', fresh2: 'Third fresh set (frozen 4 Dec 2026, scored once)', heldout: 'Held-out set', dev3: 'Third development set (conversational)', fresh3: 'fresh3 (conversational; a tuning set since 6 Dec)', fresh4: 'Fifth fresh set (conversational, frozen 6 Dec 2026)' };
const run = JSON.parse(readFileSync(process.env.AI_RESULTS ?? 'benchmark/ai-check-results.json', 'utf8')) as { runs: Array<{ id: string; sets: string[]; entries: Entry[] }> };
const extract = (await import('../src/domain/extractDecisions.ts')).extractDecisions as (input: unknown) => { candidates: Array<{ kind: Kind; evidence: { quote: string } }> };

function matches(finding: string, label: string): boolean {
  const a = normalize(finding);
  const b = normalize(label);
  if (!a || !b) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long.includes(short) && short.length >= long.length / 2;
}

function score(set: string, extra: (file: string) => Finding[]) {
  const docs = (JSON.parse(readFileSync(`benchmark/${LABELS[set]}`, 'utf8')) as { documents: Array<{ file: string; labels: Label[] }> }).documents;
  const byKind = Object.fromEntries(KINDS.map((k) => [k, { tp: 0, fp: 0, fn: 0 }])) as Record<Kind, Tally>;
  const any: Tally = { tp: 0, fp: 0, fn: 0 };
  const falseDecisions: string[] = [];
  const missedDecisions: string[] = [];
  let ignored = 0;
  for (const doc of docs) {
    const text = prepareMarkdown(readFileSync(`benchmark/${set}/${doc.file}`, 'utf8'));
    const { candidates } = extract({ sources: [{ id: `bench-${doc.file}`, type: 'confluence_page', title: doc.file, url: '', projectKey: 'BENCH', updatedAt: '2026-01-01T00:00:00Z', text }], issues: [] });
    const findings: Finding[] = [...candidates.map((c) => ({ kind: c.kind, quote: c.evidence.quote })), ...extra(doc.file)];
    const used = new Set<number>();
    for (const f of findings) {
      const hit = doc.labels.map((label, index) => ({ label, index }))
        .filter(({ index, label }) => !used.has(index) && matches(f.quote, label.text))
        .sort((x, y) => Number(y.label.kind === f.kind) - Number(x.label.kind === f.kind))[0];
      if (!hit) {
        byKind[f.kind].fp++; any.fp++;
        if (f.kind === 'decision') falseDecisions.push(`${doc.file} · “${f.quote}”`);
        continue;
      }
      used.add(hit.index);
      if (hit.label.ambiguous) { ignored++; continue; }
      any.tp++;
      if (hit.label.kind === f.kind) byKind[f.kind].tp++;
      else {
        byKind[f.kind].fp++; byKind[hit.label.kind].fn++;
        if (f.kind === 'decision') falseDecisions.push(`${doc.file} · labelled ${hit.label.kind} · “${f.quote}”`);
      }
    }
    doc.labels.forEach((label, index) => {
      if (label.ambiguous || used.has(index)) return;
      byKind[label.kind].fn++; any.fn++;
      if (label.kind === 'decision') missedDecisions.push(`${doc.file} · “${label.text}”`);
    });
  }
  return { byKind, any, ignored, falseDecisions, missedDecisions };
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${Math.round((100 * n) / d)}%`);
const pair = (t: Tally) => `${pct(t.tp, t.tp + t.fp)} / ${pct(t.tp, t.tp + t.fn)}`;
const counts = (t: Tally) => `${t.tp} found, ${t.fp} false, ${t.fn} missed`;

for (const r of run.runs) {
  for (const set of r.sets) {
    const entries = r.entries.filter((e) => e.set === set);
    const docs = (JSON.parse(readFileSync(`benchmark/${LABELS[set]}`, 'utf8')) as { documents: Array<{ file: string }> }).documents;
    for (const { file } of docs) {
      const e = entries.find((x) => x.file === file);
      const sha = createHash('sha256').update(prepareMarkdown(readFileSync(`benchmark/${set}/${file}`, 'utf8'))).digest('hex');
      if (!e || !e.ok || e.inputSha256 !== sha) throw new Error(`Run ${r.id}: no complete result for ${set}/${file}.`);
    }
    const by = (pick: (e: Entry) => Finding[] | null | undefined) => (file: string) => pick(entries.find((e) => e.file === file)!) ?? [];
    const rows = [
      ['Rules only', score(set, () => [])],
      ['Rules + AI pass', score(set, by((e) => e.ai))],
      ['Rules + AI pass + check', score(set, by((e) => (e.checkOk ? e.checked : [])))],
      ...(entries.some((e) => 'strict' in e) ? [['Rules + AI pass + strict check', score(set, by((e) => (e.strictOk ? e.strict : [])))]] : [])
    ] as Array<[string, ReturnType<typeof score>]>;
    console.log(`\n## ${NAMES[set]} (run ${r.id})\n`);
    console.log('| Mode | Decisions | Decision counts | Anything flagged (kind ignored) | Ambiguous matches |');
    console.log('| --- | --- | --- | --- | ---: |');
    for (const [name, s] of rows) console.log(`| ${name} | ${pair(s.byKind.decision)} | ${counts(s.byKind.decision)} | ${pair(s.any)} | ${s.ignored} |`);
    const checked = rows[rows.length - 1][1];
    if (checked.falseDecisions.length) console.log(`\nFalse decision calls with ${rows[rows.length - 1][0].replace('Rules + AI pass + ', 'the ')}:\n${checked.falseDecisions.map((x) => `- ${x}`).join('\n')}`);
    if (checked.missedDecisions.length) console.log(`\nDecisions still missed with ${rows[rows.length - 1][0].replace('Rules + AI pass + ', 'the ')}:\n${checked.missedDecisions.map((x) => `- ${x}`).join('\n')}`);
  }
}
