# Accuracy benchmark

How well does the rule-based extractor find decisions, open questions and proposals in real meeting notes that were never written for it? This benchmark uses 72 hand-labelled meeting-notes files from open-source projects: four sets used for tuning (one of them, fresh3, was a test set until it was scored once) and five sets used only for checking. Each dated section below says which sets it used and when they were frozen.

Run it with `npm run benchmark` (Node 22.18 or later, no install needed). It scores the current rules, shows the published scores of the earlier rules beside them as fixed numbers, prints a summary and writes [RESULTS.md](RESULTS.md) with every miss and false alarm.

## Real Jira comments: Apache projects (7–8 December 2026)

The other sets are meeting notes. This one checks how the rules behave on real Jira comments, where most of the app's text comes from.

- **Development data (used for fixes):** the latest 300 issues of 11 Apache projects (KAFKA, FLINK, CASSANDRA, SPARK, HIVE, HBASE, ARROW, BEAM, CAMEL, IGNITE, HADOOP; 35,970 comments), read with the replay probe. It showed two kinds of false alarm. An issue that restates a change ("analyzed instead of when it is defined", SPARK-62332) was flagged as still using the old wording; it is no longer. And many "decisions" were not decisions: licence headers in pasted code ("…or agreed to in writing…", 985 of HADOOP's 990), workflow bots ("Transitioning issue from Resolved to Closed"), issue status ("it is resolved in 3.8.0"), code-review approvals ("I approved the PR") and a commenter's own "agreed on the cause". The rules were changed for these (`1608c88`); every meeting-notes set above scores exactly as before. With the fixed rules, the 11 projects produced no drift flag at all: we found no real case of an issue still using wording a recorded decision replaced.
- **Test set (frozen before any run):** eight projects never read before (ZOOKEEPER, KUDU, NIFI, PHOENIX, SOLR, DRILL, IMPALA, ACCUMULO): up to 300 of the most recent issues per project whose comments use decision wording, every comment of those issues (22,577 comments). Only references are stored ([apache-jira/comments.tsv](apache-jira/comments.tsv): issue key, comment id, time, SHA-256 of the text); [run.ts](apache-jira/run.ts) fetches the text again and checks the hash. Frozen in `4684500` ([FROZEN.txt](apache-jira/FROZEN.txt)). Because issues were chosen for decision wording, this set measures precision only, not recall.
- **Run once:** rules before (`723d214`) made 2,610 decision calls; rules after (`1608c88`) made 190, all of which the old rules also made.
- **Labels:** every one of the 190, plus a random 100 of the 2,420 calls only the old rules made, shuffled together and labelled by a separate Claude instance that saw only the definitions, the sentence and its comment, not which rules flagged it. "Decision" means a group or the project decided, agreed, approved or resolved something; one person's own plan, agreement with a point, code-review approvals, issue status and technical uses of "resolved" are not. A first attempt with a local open-weight model (gpt-oss-20b) was dropped: on a spot check of 30 it agreed with a careful reading on only 18. Labels: [apache-jira/labels.json](apache-jira/labels.json) (comment id and sentence hash, no text); scorer: [score.ts](apache-jira/score.ts).

| Rules | Decision calls | Real decisions | Precision |
| --- | --- | --- | --- |
| Before (`723d214`) | 2,610 | about 42 (none of a random 100 old-only calls was real) | about 2% |
| After (`1608c88`) | 190 | 42 | 22% |

**What this says, plainly.** The fixes removed about 2,420 false decision calls and lost no real one found in the sample. But on real Jira comments most decision calls are still wrong: about four in five. Most of the remaining false calls are one person's own plan ("I decided to add a dependency…"), which the rules read as a decision. The meeting-notes numbers above do not carry over to Jira comments. This set is now spent: fixing the first-person case has to be done on the development projects and measured on another fresh set.

**Second round: one commenter's own view (8 December 2026).** Rules changed on the 11 development projects only (`d4a5ef6`): in a Jira comment, one commenter's own plan ("I decided to…", "I've decided…"), review ("Approved on GitHub.", "Approved."), "no objection from me", hedged views ("I think we all agree…") and "Resolved in master: …" status lines are not decisions; group wording ("we agreed", "it was agreed", "as agreed") still is. On the development projects this took decision calls from 300 to 173; every meeting-notes set above scores exactly as before.

Measured on a second set, frozen before any run (`353817b`, [apache-jira-2/FROZEN.txt](apache-jira-2/FROZEN.txt)): eight more projects never read before (CALCITE, TIKA, PDFBOX, STORM, TEZ, FLUME, OOZIE, SAMZA), selected the same way, 30,208 comments. Each rule version ran once; all 94 decision calls of the new rules and a random 100 of the 2,096 calls only the production rules made were labelled blind by another separate Claude instance, with the same definitions plus "a decision made by another, upstream project is not", which the first labeller had already applied. Labels: [apache-jira-2/labels.json](apache-jira-2/labels.json).

| Rules | Decision calls | Real decisions | Precision |
| --- | --- | --- | --- |
| Production (`723d214`) | 2,190 | about 51 (1 of a random 100 old-only calls was real) | about 2% |
| New (`d4a5ef6`) | 94 | 30 | 32% |

The new rules make one decision call for every 23 the production rules made, and about a third of them are real. They also drop some real decisions: the one real old-only call in the sample was "Agreed to update to 2.7.1 for the master branch.", which the comment rule reads as one commenter agreeing. From a sample of 100, the number of real decisions dropped this way is very uncertain (on the order of 20 on this set, against 30 kept). Precision on Jira comments is still low; the two sets differ, so 22% and 32% are not a before-and-after of the same data.

## A stricter AI check, tried and not adopted (6 December 2026)

The AI pass finds decisions the rules miss, but on the third fresh set it also added false decision calls. We tried a stricter second-step check. It required a decision to be settled by the group, not one person, and to quote the words that show this, which must appear in the lines shown. The decision itself also had to say what was decided, in five words or more.

**Protocol.**
- **Development:** the check was developed on the four tuning sets only (development, second development, dev3, fresh3; run `strict-dev-1`). One page failed with an unreadable AI reply and was run again alone, as the run's note says.
- **Freeze:** the strict check was committed (`43c23be`) before the frozen fresh4 set went through the AI.
- **One run on fresh4:** fresh4 was then run once (`strict-fresh4`), through the AI pass, the current check and the strict check on the same AI answers.
- **Setup:** each page is sent to `claude-sonnet-5` through Forge LLMs on our development app, one page per call. Recorded answers are in [ai-check-results.json](ai-check-results.json); the scorer is [score-ai-check.ts](score-ai-check.ts).

**Decisions** (found / false; "AI-added" is false decisions beyond the rules' own):

| Set | Rules only | + AI pass | + current check | + strict check |
| --- | --- | --- | --- | --- |
| Four tuning sets together | 30 / 3 | 37 / 19 | 36 / 9 (6 AI-added) | 33 / 6 (3 AI-added) |
| **fresh4 (frozen, run once; 25 decisions)** | **4 / 3** | **11 / 8** | **9 / 3 (0 AI-added)** | **7 / 3 (0 AI-added)** |

**What this says, plainly**
- **The strict check is not adopted.** On the tuning sets it halved the AI's false decisions. On the unseen set it removed nothing the current check didn't already remove, and it lost 2 of the 9 decisions found. We kept the current check and removed the strict one from the app. The code is in the history at `43c23be`.
- **On these unseen transcripts, the AI pass with the current check more than doubled recall without new false decisions:** 9 of 25 decisions against 4 with the rules alone. All 3 false calls there came from the rules, and two of them are near misses (see the next section). That is one set of 25 decisions. On the third fresh set the same pipeline added 5 false decisions, so it still isn't reliable enough to run for everyone by default.
- **The AI's answers vary between runs.** The tuning-set rows come from a new run; they differ a little from the 4 December run of the same pages.

## A fifth fresh set for the conversational rules (6 December 2026)

The fresh3 result below left one known cause of false calls: a short topic heading, "package.json resolution and exports #33460", treated as a decisions section. Fixing it meant learning from fresh3, so fresh3 now counts as a tuning set, and we checked both rule changes on a new frozen set.

**Protocol.**
- **Rule change first:** a heading now marks a decisions section only when the word opens or closes it ("Key decisions", "Decisions made", "Resolutions"). Singular "resolution" no longer counts, because "Module resolution" names a topic. On fresh3 this cut false decision calls from 25 to 3; every other set was unchanged. The rules were committed (`8e8f43a`) before fresh4 was labelled.
- **Selection:** `fresh4/` has the next 4 files of 3–25 KB walking back from the oldest date already used, in nodejs/modules `doc/meetings/` and the Rust language team `minutes/`, at the same pinned commits ([sources-fresh4.tsv](sources-fresh4.tsv)).
- **Labels:** labelled by hand by a separate labeller (a Claude subagent) with no access to the rules or any model. This time its report gave counts only, with no example lines: 25 strict decisions, 20 open questions, 38 proposals, and 224 ambiguous labels.
- **Freeze:** frozen and committed (`de36d3f`, [fresh4/FROZEN.txt](fresh4/FROZEN.txt)) before any rule ran on it, then scored once with [score-conversational.ts](score-conversational.ts).

**Results** (precision / recall; "before" is the rules at `df7e0b3`, before any conversational tuning):

| Set | Rules | Decisions | Anything flagged (kind ignored) |
| --- | --- | --- | --- |
| Fifth fresh set (fresh4, frozen, scored once) | before | 1 found, 13 false, 24 missed (7% / 4%) | 25 found, 46 false, 58 missed (35% / 30%) |
| | now | 4 found, 3 false, 21 missed (57% / 16%) | 27 found, 36 false, 56 missed (43% / 33%) |
| fresh3 (now a tuning set) | before | 1 found, 27 false, 14 missed (4% / 7%) | 10 found, 62 false, 27 missed (14% / 27%) |
| | now | 3 found, 3 false, 12 missed (50% / 20%) | 12 found, 39 false, 25 missed (24% / 32%) |

**What this says, plainly**
- **The conversational rules carried over to unseen notes, modestly.** On fresh4, decisions found rose from 1 to 4 of 25, and false decision calls fell from 13 to 3. The heading fix itself made no difference on fresh4: it has no such heading.
- **Recall on transcripts is still low:** 4 of 25. Most missed decisions are phrased as a question the group then accepted ("any final concerns before I start FCP?"), as one person's summary ("sounds like a consensus would be …"), or as a plan ("we wish to require …").
- **Two of the 3 false calls are near misses, scored as false.** Each is the first part of a labelled decision line, but shorter than half of it, so the published matching rule counts it as false. We did not change the matcher after seeing this.
- **Small sample:** 25 strict decisions. Read the percentages as indicative.

## Conversational notes: a third development set and a fourth fresh set (5 December 2026)

The rules found none of the 10 decisions on the third fresh set, mostly because they were spoken lines in a transcript. So we tried to improve the rules for conversational notes, with a new pair of sets.

**Protocol.**
- **Selection:** 16 files from two sources whose notes are conversational: [nodejs/modules](https://github.com/nodejs/modules) `doc/meetings/` (MIT) and the Rust language team `minutes/` (Apache-2.0). The rule was fixed before reading any file: 3–25 KB files only, walking back from the newest unused date, alternating between the two sets. `dev3/` (for tuning) and `fresh3/` (for testing) each have 4 files from each source ([sources-dev3.tsv](sources-dev3.tsv), [sources-fresh3.tsv](sources-fresh3.tsv)).
- **Labels:** each set was labelled by hand by a separate labeller (a Claude subagent) that had no access to the rules or any model, with the definitions in [Method](#method). Both labellers marked borderline lines ambiguous, so the scores rest on few strict labels: 15 strict decisions in each set.
- **Freeze:** `fresh3` was frozen ([fresh3/FROZEN.txt](fresh3/FROZEN.txt)) and committed before any rule ran on it.
- **Tuning:** the rules were tuned on `dev3` only, then committed, then `fresh3` was scored once. One caveat: before tuning, the person tuning read the `fresh3` labeller's summary, which described its conventions with a few example lines (for example, that a question answered by "silence => consensus" is labelled as the decision). The same convention was reported independently by the `dev3` labeller and appears in `dev3`.
- **Scorer:** [score-conversational.ts](score-conversational.ts), same matching as `run.ts`.

**What changed in the rules** (`src/domain/extractDecisions.ts`):
- A heading that merely contains "resolution" or "outcome" as a topic word (for example "cli: flag for development exports resolution condition #33171") no longer marks every line under it as a decision. Only short headings, or headings that open or close with the word ("Key decisions", "Decisions made"), do.
- A line answered by a line that only records assent ("(no objection)", "silence => consensus!") is the decision; the assent line itself is not a finding.
- Spoken agreement ("Let's do it!", "let's go with …", "joshtriplett seconds it") and a "Rough consensus:" label are decisions. One speaker saying "Agreed, …" and "X is resolved to Y" are not.

The earlier development sets, the held-out, recall and fresh sets, and the demo output are unchanged by these rules.

**Results** (precision / recall):

| Set | Rules | Decisions | Anything flagged (kind ignored) |
| --- | --- | --- | --- |
| Third development set (dev3, used for tuning) | before | 2 found, 95 false, 13 missed (2% / 13%) | 10 found, 113 false, 21 missed (8% / 32%) |
| | after | 9 found, 0 false, 6 missed (100% / 60%) | 18 found, 24 false, 13 missed (43% / 58%) |
| Fourth fresh set (fresh3, frozen, scored once) | before | 1 found, 27 false, 14 missed (4% / 7%) | 10 found, 62 false, 27 missed (14% / 27%) |
| | after | 3 found, 25 false, 12 missed (11% / 20%) | 12 found, 61 false, 25 missed (16% / 32%) |

**What this says, plainly**
- **The tuning set improved a lot and the fresh set only a little.** On fresh notes the rules still find 3 of 15 decisions, with 25 false decision calls. The rules are not good at conversational transcripts, and we say so.
- **Most fresh-set false calls have one cause, found after scoring:** 22 of the 25 are lines under the heading "package.json resolution and exports #33460". It is short, so the new heading rule still treats it as a decisions section. We have not changed the rule for it, because the fix would be tuned on the test set. It needs another fresh set to check.
- **This is the gap the optional AI pass and teammate review are for.** Radar works best on notes that write decisions as decisions ("Decision:", "we agreed").
- **Small samples:** 15 strict decisions per set. Read the percentages as indicative.

## Two-step AI check and a third fresh set (4 December 2026)

The optional AI pass suggests sentences the rules missed. A second step now checks each suggestion: the model sees the sentence with the lines around it and answers whether it records a decision, an open question, a proposal or none of these, using the same definitions as the labels. Only confirmed suggestions are kept. The check is in `verifyCandidates` (`src/resolvers/ai.js`).

**Protocol.** A third fresh set (`fresh2/`, 8 notes: OpenJS CPC 2024-10-01, 10-15, 10-29, 11-12; Rust language team 2022-08-16, 09-06, 09-13, 09-20, chosen by the same next-oldest rule) was labelled by hand and frozen before anything ran on it ([fresh2/FROZEN.txt](fresh2/FROZEN.txt)). The check was developed on the two development sets only: a first run there showed the check's reply was cut off on long pages, so its output limit was raised and both sets were run again in full (run `dev-check-3`). The frozen set was then scored once with that unchanged pipeline. Each page is sent to `claude-sonnet-5` through Forge LLMs on our development app, one page per call, rules first, then the AI pass, then the check. A first run on the frozen set was logged but its output was lost, unread, before it was collected (the development logs no longer held it), so it was run again under a new name (`fresh2-run2`); no result of the first run was seen. Recorded answers: [ai-check-results.json](ai-check-results.json); scorer: [score-ai-check.ts](score-ai-check.ts).

**Results** (precision / recall; decisions counted separately):

| Set | Mode | Decisions | Decision counts | Anything flagged |
| --- | --- | --- | --- | --- |
| Third fresh set (frozen, scored once; 10 decisions) | Rules only | 0% / 0% | 0 found, 1 false, 10 missed | 28% / 31% |
| | Rules + AI pass | 54% / 70% | 7 found, 6 false, 3 missed | 28% / 83% |
| | Rules + AI pass + check | 54% / 70% | 7 found, 6 false, 3 missed | 34% / 83% |
| Development set (tuning; 10 decisions) | Rules only | 100% / 70% | 7 found, 0 false, 3 missed | 96% / 86% |
| | Rules + AI pass | 89% / 80% | 8 found, 1 false, 2 missed | 73% / 93% |
| | Rules + AI pass + check | 100% / 80% | 8 found, 0 false, 2 missed | 90% / 93% |
| Second development set (tuning; 12 decisions) | Rules only | 100% / 92% | 11 found, 0 false, 1 missed | 59% / 79% |
| | Rules + AI pass | 55% / 100% | 12 found, 10 false, 0 missed | 34% / 100% |
| | Rules + AI pass + check | 67% / 100% | 12 found, 6 false, 0 missed | 40% / 100% |

**What this says, plainly**

- **On the frozen notes the rules found none of the 10 decisions.** Most are conversational transcript lines ("let's unnominate!", "yes, just say …"), which the wording rules do not treat as decisions. The rules' one decision call there was a "Conclusion:" label on a sentence that is really a question. Because this set is for testing, no rule was changed for it.
- **The AI pass is what finds them:** 7 of 10 decisions on the frozen notes, and recall across all kinds from 31% to 83%, but with 6 false decision calls. This is why it stays optional and labelled, and why findings are reviewed by a person.
- **The check never removed a correct finding on any set, and it removed false ones**: false decisions 1 to 0 and 10 to 6 on the development sets, and overall precision 28% to 34% on the frozen set. It did not remove the 6 false decision calls on the frozen set. So it is now part of the optional AI pass, but it does not make the AI precise enough to run on every scan; the bar for that (more decisions with no new false ones) was not met, on the development sets either.
- **Small samples.** 10 and 12 decisions per set; read the percentages as indicative.

## Rules rewritten (17 November 2026), then improved on a second development set (18 November)

The extraction rules in `src/domain` were rewritten from a written specification on 17 November 2026, so that every line of the app is the entrant's own work. On 18 November a **second development set** was added: 8 more notes from the same public sources, chosen by the same next-oldest rule, labelled and frozen before any rule ran on them ([dev2/FROZEN.txt](dev2/FROZEN.txt)). The rules were then improved using the two development sets only. The held-out, recall and fresh sets were never used for tuning; they were scored once afterwards. All of them had been seen in earlier work, so none of these numbers is a blind test.

| Set (strict labels) | Measure | Earlier rules (before 17 Nov) | Rewrite (17 Nov) | Current rules (18 Nov) |
| --- | --- | --- | --- | --- |
| Development (29) | Anything flagged | 100% / 83% | 96% / 86% | 96% / 86% |
| | Decisions | 100% / 70% | 100% / 70% | 100% / 70% |
| Second development (29) | Anything flagged | n/a | 24% / 34% | 59% / 79% |
| | Decisions | n/a | 80% / 33% | 100% / 92% |
| Held-out (37) | Anything flagged | 88% / 78% | 81% / 57% | 88% / 59% |
| | Decisions | 100% / 25% (2 of 8) | 100% / 13% (1 of 8) | 100% / 13% (1 of 8) |
| Recall (10 decisions) | Decisions | 100% / 70% (7 of 10) | 100% / 50% (5 of 10) | 100% / 70% (7 of 10) |
| Fresh (9) | Anything flagged | 23% / 33% | 15% / 33% | 36% / 44% |
| | Decisions | 100% / 20% | 50% / 20% | 100% / 40% |

Each cell is precision / recall. **What changed, plainly:**

- **What the improvements were:** general rules found on the development data, for example approvals worded "was already approved" or "we are approving this", "the group agrees", "consensus:" and "Conclusion." markers, and suggestions such as "would like to see", "inclined to" or "I think this warrants". One real bug was fixed: a speaker line written as a list item ("- josh: What is the motivation?") was not recognised as a speaker, so questions answered on the next line were still reported as open. Bot boilerplate ("Tracking Comment: … has proposed to merge this") is no longer read as a proposal.
- **Unseen sets:** every unseen set improved or held. The rules now find 8 of the 18 decisions in the held-out and recall sets (44%), against 6 of 18 after the rewrite and 9 of 18 for the earlier rules, with no false decision call on any set. The fresh set's false alarms fell from 15 to 7.
- **Held-out decisions are still the weak spot:** 1 of 8. Most of them are phrased as "Let’s…" or in prose that a wording rule cannot safely tell apart from discussion. This is what the optional AI pass targets.
- **Nothing the app shows changed for the bundled sample or the demo projects:** their findings and scores are identical before and after (checked in the tests and against the sample, MC and DRT data).
- **Rules + AI:** the recorded AI answers (from the earlier rules' run on 13 November) are re-scored with the current rules in [RESULTS.md](RESULTS.md); the model was not run again.

Everything below this section describes the earlier rules and is kept as the historical record.

## Historical: recall set (decisions only, labels frozen before any run)

A third, fresh set measures the decision-recall gap. It uses 8 more files chosen by the same rule (the next-oldest in each source), labelled for **decisions only**. The labels were frozen before anything ran on these files: the checksum and time are in [recall/FROZEN.txt](recall/FROZEN.txt).

| Recall set: 10 strict decisions | Rules before tuning | Earlier rules after tuning | Rules + AI pass |
| --- | --- | --- | --- |
| Decisions found | 3 | 7 | 9 |
| False alarms | 0 | 0 | 1 |
| Precision / recall | 100% / 30% | 100% / 70% | 90% / 90% |
- **Missed by the earlier rules:**
  - "Agreed this will be the topic for the next working group meeting" ("Agreed" without a following "to", "that" or ":");
  - "We definitely want this feature.";
  - "CONCLUSION: pnkfelix to comment on the issue." ("Conclusion:" is not one of the recognised labels).

  They are recorded here, but the rules were not changed for them, so this set stays an untouched measure.
- **Reading it together with the held-out set:** on the held-out set the same earlier rules found 2 of 8 decisions; here they found 7 of 10. Across both untouched sets that is **9 of 18 decisions (50%), with no false decision calls**. Most of this set's decisions are OpenJS outcome lines ("There was consensus…", "…it was therefore approved"), which the tuned rules recognise. Most of the held-out set's decisions were phrased as "Let’s…" or in prose. Recall depends heavily on how a team writes, and 18 decisions is a small sample.

## Historical: held-out set (notes the rules were never tuned on)

| Held-out set: precision / recall | Before tuning | After tuning (first run, before the apostrophe fix) |
| --- | --- | --- |
| Anything flagged (kind ignored) | 61% / 59% | **67% / 70%** |
| Decisions | 100% / 25% | 100% / 25% |
| Open questions | 50% / 57% | 57% / 86% |
| Proposals | 67% / 80% | 75% / 80% |

8 files, 37 strict labels. These numbers come from the first run of either rule version on these files. They are kept as the historical result of the tuning round.

**What this says, plainly**

- **Precision on decisions is perfect on small numbers, recall is low.** Every decision the rules flagged was a real decision, in both sets, before and after tuning: 2 flagged decisions on the held-out set and 7 on the recall set. Recall was 25% on the held-out set and 70% on the recall set. In the app, a finding is shown to a person and can become a Jira comment, so precision is the property we protect. Recall is the known gap, and the reason for the optional AI pass.
- **Tuning helped questions and proposals, not decisions.** On the files used for tuning, decision recall rose from 30% to 70%. On the held-out files it did not move (25%). The new decision phrasings ("Decide to…", "General agreement that…", "decided against") are real but rare. The held-out misses are phrased differently again: "Let’s not block the sub-issues on this.", "We clarified that…", "It was also deemed…", "pnkfelix to report consensus…".
- **Most false alarms come from chat transcripts.** In the Rust language team transcript, conversational questions that are answered moments later ("scottmcm: are we sure we can do that?") are flagged as open questions.

**A bug found by the held-out run.** Typographic apostrophes ("Let’s", which Confluence often stores) were not recognised by any rule. This was fixed after the held-out run, so it doesn't affect the headline numbers. With the fix, the held-out "anything flagged" score is 69% / 78%, decisions are unchanged at 100% / 25%, and proposal precision falls from 75% to 63%. [RESULTS.md](RESULTS.md) is generated from the current rules, so it includes the fix.

## Historical: development set (used for tuning)

| Development set: precision / recall | Before tuning | After tuning |
| --- | --- | --- |
| Anything flagged (kind ignored) | 80% / 55% | 96% / 86% |
| Decisions | 100% / 30% | 100% / 70% |
| Open questions | 83% / 42% | 92% / 92% |
| Proposals | 45% / 71% | 86% / 86% |

8 files, 29 strict labels. The rules were changed while looking at these files, so the "after" column overstates real-world accuracy; the held-out set is the fair measure.

## Numbered-sentence AI evaluation protocol

Use the Forge Claude model and the candidate numbered-sentence `askModel` code. First run the development corpus as a pipeline check. Then run the recall set once and the held-out set once, in that order, with the same prompt, extractor, input limits and frozen labels. Send one prepared public meeting-notes page per model call. Pass the rule findings as already found. Never send the annotation labels or Jira data. The model returns sentence IDs. The app maps them to source text and runs its normal evidence verifier.

Record the model, run timestamp, per-file input hash, verified AI findings, rejected count and reported usage. Score the rules alone and the rules plus verified AI findings with the same scorer and ambiguous-label policy. Report decision hits, false positives, misses and precision/recall with denominators. Report input clipping and ambiguous matches alongside the scores. An incomplete set has no comparative score. Do not retry an ambiguous or failed scored call automatically.

For the background run, the development pipeline check exposed a 3,000-output-token cutoff before either scored set was sent. The scored protocol used a 12,000-output-token cap with the same prompt, source preparation, label files and scorer. It reused the four completed development pilot results and completed the remaining pipeline-check files before starting either scored set. The development corpus results use both caps and are diagnostic only.

The standalone runner `node benchmark/run-ai.ts` uses an approved HTTPS development endpoint via `DDR_BENCH_URL` and `DDR_BENCH_TOKEN`. This run used a temporary background worker inside the authenticated development app. Keep endpoint credentials and temporary harness code outside the release diff. Rerun `npm run benchmark` to score [the recorded results](ai-results.json) locally.

### Results on the two evaluation sets

The background run used Forge development 6.17.0 with `claude-sonnet-5`, one public meeting note per call, on 13 November 2026. All prepared source lines fit in the input budget. At the time of the run the app still used a 3,000-output-token cap inside a synchronous request. The app has since been changed to match this run: for a real project the AI pass now runs as a background job with the same prompt, numbered sentences, input budget, 12,000-output-token cap and verification. A project scan can hold up to 15 sources rather than one page per call, so these per-page results are still an estimate of what the app does on a real project.

| Set | Mode | True decisions | False decision flags | Misses | Precision / recall | Ambiguous matches excluded |
| --- | --- | ---: | ---: | ---: | --- | ---: |
| Recall | Rules | 7 | 0 | 3 | 100% / 70% | 0 |
| Recall | Rules + AI | 9 | 1 | 1 | 90% / 90% | 1 |
| Held-out | Rules | 2 | 0 | 6 | 100% / 25% | 15 |
| Held-out | Rules + AI | 2 | 8 | 6 | 20% / 25% | 44 |

The recall set scores decisions only. On the held-out set, across all finding kinds with kind ignored, precision fell from 69% to 49% and recall rose from 78% to 84%. Across all kinds, all 35 recall-set and 50 held-out AI suggestions passed the exact-quote check. This check establishes that the quote exists in the source. Whether it records a real decision is a separate judgement. The held-out comparison supports keeping AI optional and visibly labelled.

## Commitment vs opinion change and the fresh set

The rules were changed to separate a team commitment from nearby things that look like one. Changes in `src/domain/extractDecisions.ts`: a sentence that says an earlier decision was reversed, withdrawn or rescinded is no longer reported ("The decision to adopt Postgres was reversed"); a hedged personal view on a transcript line ("josh: I think we agreed to ship it") or a condition or future decision ("once we agree", "we will decide next week") is no longer a decision (at most a proposal); and a speaker's question that the next speaker replies to straight away is no longer an open question. Explicit labels ("Decision:", "Agreed:") are never downgraded. These were developed against `corpus/` and `src/domain/fixtures` only. The 27 fixture checks and their golden output are unchanged; one check was added.

**Protocol.** Before running any rules on it, a fresh set was prepared by the same selection rule (next-oldest minutes from the same public sources): OpenJS CPC 2025-04-01, 03-18, 03-04, 02-18; Rust language team 2022-11-01; Polonius working group 2019-04-23 and 03-07 (only two older files exist). The third Polonius slot is filled by the next-oldest language team minutes, 2022-10-25, a rule stated after the Polonius folder ran out. Files are unmodified (MIT and Apache-2.0; commits in [sources-fresh.tsv](sources-fresh.tsv)), labelled by hand in [labels-fresh.json](labels-fresh.json) with the same protocol as the held-out set, and frozen with the time and SHA-256 in [fresh/FROZEN.txt](fresh/FROZEN.txt). Then the old rules (`fa2a139`, origin/main) and the new rules were run on it once, and the rules were not changed afterwards. The held-out and recall sets were not used for tuning; the new rules' held-out score was seen after the change was written. [RESULTS.md](RESULTS.md) has the old-vs-new counts table for all four sets.

**Reading it.** The fresh set has only 9 strict labels (5 decisions) and 76 ambiguous ones, so it says little about decision recall. Its main signal is false alarms: 13 to 10 findings, mostly transcript questions that are answered in the notes. Decision precision and recall are unchanged on every set (100% precision throughout); recall on decisions did not improve. On the development set one correctly labelled open question ("Is it a blocker?") was lost to the answered-question rule. Nothing got worse on the held-out or recall sets. The answered-question rule only catches a question that ends its speaker's line and is followed by another speaker; several fresh false alarms are questions in the middle of a line or followed by the same speaker, and remain.

## Corpus

Files were chosen by a fixed rule decided before reading them: the most recent minutes in each source folder for the development set, then the next-oldest for the held-out set.

| Set | Files | Source | Licence |
| --- | --- | --- | --- |
| Development (`corpus/`) | OpenJS CPC 2025-08-05, 08-19, 09-16, 09-30 | [openjs-foundation/cross-project-council](https://github.com/openjs-foundation/cross-project-council) `meetings/2025/` | MIT |
| | Rust language team 2022-11-22 | [rust-lang/lang-team](https://github.com/rust-lang/lang-team) `minutes/` | Apache-2.0 |
| | Rust traits working group 2019-02-24, 03-04, 03-11 | [rust-lang/compiler-team](https://github.com/rust-lang/compiler-team) `content/working-groups/traits/minutes/` | Apache-2.0 |
| Held-out (`heldout/`) | OpenJS CPC 2025-06-09, 06-24, 07-08, 07-22 | as above | MIT |
| | Rust language team 2022-11-15 | as above | Apache-2.0 |
| | Rust Polonius working group 2019-05-28, 06-04, 06-11 | [rust-lang/compiler-team](https://github.com/rust-lang/compiler-team) `content/working-groups/polonius/minutes/` | Apache-2.0 |
| Recall (`recall/`) | OpenJS CPC 2025-04-15, 04-29, 05-13, 05-27 | as above | MIT |
| | Rust language team 2022-11-08 | as above | Apache-2.0 |
| | Rust Polonius working group 2019-04-30, 05-07, 05-14 | as above | Apache-2.0 |
| Fresh (`fresh/`) | OpenJS CPC 2025-02-18, 03-04, 03-18, 04-01 | as above | MIT |
| | Rust language team 2022-10-25, 11-01 | as above | Apache-2.0 |
| | Rust Polonius working group 2019-03-07, 04-23 | as above | Apache-2.0 |
| Second development (`dev2/`) | OpenJS CPC 2024-12-10, 2025-01-07, 01-21, 02-04 | as above (`meetings/2024/` and `meetings/2025/`) | MIT |
| | Rust language team 2022-09-27, 10-04, 10-11, 10-18 | as above | Apache-2.0 |

The traits working group has only three minutes files, so the held-out set takes its three prose summaries from the Polonius working group instead. That rule was stated before reading them: the next working group in the same repository with the most minutes.

Files are unmodified copies. [sources.tsv](sources.tsv), [sources-heldout.tsv](sources-heldout.tsv), [sources-recall.tsv](sources-recall.tsv), [sources-fresh.tsv](sources-fresh.tsv) and [sources-dev2.tsv](sources-dev2.tsv) record each source path and commit, and `corpus/LICENSES/` holds the licences. Copyright remains with the original authors: the OpenJS Foundation and contributors, and the Rust project contributors.

## Method

1. **Preparation** ([prepare.ts](prepare.ts)) turns Markdown into the plain-text layout the app builds from a Confluence page: one line per paragraph, `## ` headings, `- ` list items. Hard-wrapped lines are joined. Link targets, bold markers, front matter and code blocks are dropped; no wording is changed.
2. **Labels** ([labels.json](labels.json), [labels-heldout.json](labels-heldout.json)) are verbatim spans of the prepared text, each with one kind:
   - **decision**: the notes record that the group decided, agreed, approved or resolved something, or reached consensus;
   - **open question**: a question about what to do that the notes leave unresolved;
   - **proposal**: a suggestion put to the group that is not recorded as decided.

   Questions answered later in the notes are not labelled, so flagging one counts as a false alarm. A script checks that every label appears verbatim.
3. **Ambiguous labels** mark borderline sentences: action items ("X will…", "Next step: …"), deferrals, agenda boilerplate and tentative plans. A finding that matches an ambiguous label counts neither for nor against the extractor. This matters for precision: on the held-out set, 15 of the 57 findings (26%) matched ambiguous labels and were not scored. Precision is 69% over the 42 scored findings; counting all 15 as wrong, it would be 51% (29 of 57). On the development set the same comparison is 96% against 62% (25 of 40). On the recall set no finding matched an ambiguous label.
4. **Order of work:**
   1. Label the development set.
   2. Run the original rules on it.
   3. Tune the rules on it.
   4. Download and label the held-out set.
   5. Run both rule versions on the held-out set once.

   No rule was changed after looking at held-out results, except the apostrophe bug fix, which is reported separately above.
5. **Scoring** ([run.ts](run.ts)): a finding matches a label when one normalised text contains the other and the shorter is at least half as long. Each label and finding is used once. A finding of the wrong kind counts as a false alarm for its kind and a miss for the label's kind. The "before tuning" rules are loaded from git ref `d04822a`.

## Limits

- **Small sample:** 66 strict labels across 16 files, plus 10 strict decisions in the recall set. Read the percentages as indicative, not precise.
- **Who labelled:** the labels were written by the app's authors. They are published so anyone can check or dispute them.
- **Duplicates:** in one held-out file, "Is AI-assisted development allowed?" appears twice and was labelled twice. The app reports a repeated sentence from the same page once, so one of the two counts as a miss.
- **Kind of notes:** open-source governance notes are not a company team's Confluence pages, but they are real and unedited, which is the point.
- **The AI pass is not measured:** it runs on Atlassian-hosted Forge LLMs, which aren't available locally.
- **Further tuning** would need a third, fresh set to be reported fairly.
