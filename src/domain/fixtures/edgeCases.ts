/**
 * Single sentences and the verdict the built-in rules should give them. `null` means "not a
 * finding". Each case names the rule it pins down.
 */
import type { DecisionKind } from '../decisionTypes';

export interface SentenceCase {
  rule: string;
  text: string;
  /** Lines before the sentence, for headings and transcript replies. */
  before?: string[];
  after?: string[];
  title?: string;
  /** The source type; a Confluence page unless set. */
  type?: 'jira_comment';
  expect: DecisionKind | null;
}

export const sentenceCases: SentenceCase[] = [
  { rule: 'decision label', text: 'Decision: Weekly reports go out on Thursdays.', expect: 'decision' },
  { rule: 'label with a qualifier', text: 'Decided in the retro: on-call swaps need a manager.', expect: 'decision' },
  { rule: 'outcome label', text: 'Outcome: the vendor contract renews for one year.', expect: 'decision' },
  { rule: 'labels are never downgraded', text: 'Decision: we will not decide on pricing until March.', expect: 'decision' },
  { rule: 'team commitment', text: 'We agreed to freeze the API on 1 December.', expect: 'decision' },
  { rule: 'decided against', text: 'The team decided against a second data centre.', expect: 'decision' },
  { rule: 'consensus', text: 'There was consensus to retire the old dashboard.', expect: 'decision' },
  { rule: 'approval', text: 'The travel budget was approved by finance.', expect: 'decision' },
  { rule: 'list item under a decisions heading', before: ['## Outcomes'], text: '- Keep the staging site behind single sign-on.', expect: 'decision' },
  { rule: 'what was agreed is not itself a decision', text: 'This page records what the team agreed in the review.', expect: null },
  { rule: 'reversed decision', text: 'The decision to move to monthly billing was reversed.', expect: null },
  { rule: 'withdrawn approval', text: 'The approval was withdrawn after the audit.', expect: null },
  { rule: 'negated', text: 'We did not agree on a launch date.', expect: null },
  { rule: 'conditional', text: 'Once we agree on scope, design can start.', expect: null },
  { rule: 'future decision', text: 'We will decide next week which vendor to use.', expect: null },
  { rule: 'pending approval', text: 'The rollout is waiting for security approval.', expect: null },
  { rule: 'hedged view on a transcript line', text: 'josh: I think we agreed to ship it.', expect: 'proposal' },
  { rule: 'not decided yet', text: 'We have not decided whether to hire a contractor.', expect: 'open_question' },
  { rule: 'open question label', text: 'Open question: who owns the status page?', expect: 'open_question' },
  { rule: 'unanswered question', text: 'Should we keep the legacy export?', expect: 'open_question' },
  { rule: 'question answered on the next line', text: 'sam: Should we keep the legacy export?', after: ['ria: Yes, for one more quarter.'], expect: null },
  { rule: 'a question that does not ask what to do', text: 'Anyone else hungry?', expect: null },
  { rule: 'suggestion', text: 'We should add a retry budget to the importer.', expect: 'proposal' },
  { rule: 'proposal wording', text: 'I propose that support handles refunds under 50 euros.', expect: 'proposal' },
  { rule: 'a stated need is not a proposal', text: 'We need a marketing asset for the analyst showcase.', expect: null },
  { rule: 'a hedged need is a proposal', text: 'I feel like we need a design meeting about this.', expect: 'proposal' },
  { rule: 'reference line', text: 'Attendees: Sam, Ria, Josh.', expect: null },
  { rule: 'plain statement', text: 'The build took eleven minutes today.', expect: null },
  { rule: 'approval with an adverb', text: 'This was already approved.', expect: 'decision' },
  { rule: 'approving in progress', text: 'For now we are approving this, with one open question noted.', expect: 'decision' },
  { rule: 'group agreement written like a speaker label', text: 'group agrees: the current behaviour is wrong and should be fixed.', expect: 'decision' },
  { rule: 'consensus label', text: 'consensus: add the macro and see how popular it is.', expect: 'decision' },
  { rule: 'sentence after a bare conclusion marker', before: ['Conclusion:'], text: 'This change is harmless for existing users.', expect: 'decision' },
  { rule: 'a bare marker is not itself a finding', text: 'Conclusion:', expect: null },
  { rule: 'would like to see', text: 'josh: would like to see this as an experiment', expect: 'proposal' },
  { rule: 'inclined to', text: 'niko: inclined to close this, unless someone wants to drive it.', expect: 'proposal' },
  { rule: 'bot boilerplate', text: 'Tracking Comment: Team member @niko has proposed to merge this.', expect: null },
  { rule: 'a conditional "could" is not a suggestion', text: 'If we could fix this, I would say yes.', expect: null },
  { rule: 'question on a list-item transcript line answered next', text: '- josh: What is the motivation for this change?', after: ['- scott: People wanted to sort them.'], expect: null },
  { rule: 'typographic apostrophe', text: 'We’ve agreed to rename the service.', expect: 'decision' },
  { rule: 'a topic heading that only contains "resolution" is not a decisions section', text: 'We will keep the old lookup.', before: ['## cli: flag for exports resolution condition #33171'], expect: null },
  { rule: 'a short decisions heading still counts', text: 'We will keep the old lookup.', before: ['## Key decisions'], expect: 'decision' },
  { rule: 'a short topic heading with "resolution" inside is not a decisions section', text: 'We will keep the old lookup.', before: ['## package.json resolution and exports #33460'], expect: null },
  { rule: '"Module resolution" names a topic, not a section', text: 'We will keep the old lookup.', before: ['## Module resolution'], expect: null },
  { rule: '"Resolutions" names a section', text: 'We will keep the old lookup.', before: ['## Resolutions'], expect: 'decision' },
  { rule: 'a question answered by silence is the decision', text: '- MB: Anyone want to block landing this in 12?', after: ['- silence => consensus!'], expect: 'decision' },
  { rule: 'the assent line itself is not a finding', text: '(no objection)', before: ['Ship the flag in the next release.'], expect: null },
  { rule: 'rough consensus label', text: 'Rough consensus: we need a clear story for long-running servers.', expect: 'decision' },
  { rule: 'spoken agreement', text: 'scottmcm: Let’s do it!', expect: 'decision' },
  { rule: 'one speaker agreeing is a view', text: 'joshtriplett: Agreed, and they want to start small.', expect: null },
  { rule: '"is resolved to" describes resolution, not a decision', text: 'MB: Everything is resolved to yourself.', expect: null },
  // From Apache Jira comments (7 December 2026): wording that looks like a decision but is not one.
  { rule: 'licence boilerplate in pasted code', text: '+ * Unless required by applicable law or agreed to in writing, software', expect: null },
  { rule: 'a workflow status change', text: 'Transitioning issue from Resolved to Closed to based on resolution field value.', expect: null },
  { rule: '"it is resolved" is issue status', text: 'Looks like it is resolved in 3.8.0.', expect: null },
  { rule: '"resolved it by" is a fix, not a decision', text: 'I resolved it by setting the replica identity on the source table.', expect: null },
  { rule: 'name resolution', text: 'A read is then never resolved against the catalog before flow analysis.', expect: null },
  { rule: 'a code-review approval', text: 'I approved the PR.', expect: null },
  { rule: 'an approval of a patch is code review', text: 'The patch was approved by two committers.', expect: null },
  { rule: '"agree to that" is a view', text: 'Agree to that, a value of 1 can cause odd cases.', expect: null },
  { rule: 'not everyone agrees', text: 'Not everyone agrees it is the right approach.', expect: null },
  { rule: 'until it is approved', text: 'Issues that need a proposal are not assigned until the proposal is approved.', expect: null },
  { rule: 'a commenter agreeing is a view', text: '[~martijnvisser] thanks, and agreed on the cause.', type: 'jira_comment', expect: null },
  { rule: 'a decision in a comment still counts', text: 'After discussing with Jose, we decided to repurpose this ticket.', type: 'jira_comment', expect: 'decision' },
  { rule: '"resolved that" is still a decision', text: 'The committee resolved that releases need two approvals.', expect: 'decision' },
  { rule: 'an "Agreed:" label in a comment is still a decision', text: 'Agreed: we ship the fix in 4.1.', type: 'jira_comment', expect: 'decision' },
  // From the Apache development projects (8 December 2026): one commenter's own view or status.
  { rule: 'a commenter\'s own plan', text: 'I decided to apply the patch to 5.0.', type: 'jira_comment', expect: null },
  { rule: 'a commenter\'s own plan, with "have"', text: 'After discussion with Ana I\'ve decided to only rename the client library.', type: 'jira_comment', expect: null },
  { rule: 'a review approval in a comment', text: 'Approved on GitHub.', type: 'jira_comment', expect: null },
  { rule: '"no objection from me" is one view', text: 'No objection from me!', type: 'jira_comment', expect: null },
  { rule: 'a hedged view in a comment', text: 'I think we all agree that you should roll out changes incrementally.', type: 'jira_comment', expect: null },
  { rule: '"Resolved in master" is issue status', text: 'Resolved in master: 0f675061e1f6738f6570c802e8063a2d38123dd4', type: 'jira_comment', expect: null },
  { rule: '"not resolved to" is technical', text: 'The property is not resolved to a value at runtime.', expect: null },
  { rule: 'pending on no objection', text: 'If there is no objection, the proposal can be accepted.', expect: null },
  { rule: 'conditional with a hyphenated subject', text: 'If the first sub-task is decided to be merged into the 2.3 branch, we backport.', expect: null },
  { rule: 'a group agreement in a comment still counts', text: 'Now we agreed upon the following: we add the row id to the result.', type: 'jira_comment', expect: 'decision' },
  { rule: '"it was agreed" in a comment still counts', text: 'It was agreed to ignore the timeout for now.', type: 'jira_comment', expect: 'decision' },
  { rule: '"as agreed" in a comment still counts', text: 'Closing as agreed on the pull request.', type: 'jira_comment', expect: 'decision' },
  { rule: 'a bare "Resolved:" label still counts', text: 'Resolved: the API stays read-only in 2.0.', expect: 'decision' }
];

/** Sentences the change rules should read, and what they should find. */
export const changeCases: Array<{ text: string; expect: { from?: string; to?: string; removed?: string } | undefined }> = [
  { text: 'Use the new intake form instead of the shared spreadsheet.', expect: { from: 'shared spreadsheet', to: 'new intake form' } },
  { text: 'Releases ship on Tuesdays rather than on Fridays.', expect: { from: 'on Fridays', to: 'on Tuesdays' } },
  { text: 'Replace the nightly export with a live sync.', expect: { from: 'nightly export', to: 'live sync' } },
  { text: 'We will switch from Jenkins to hosted pipelines.', expect: { from: 'Jenkins', to: 'hosted pipelines' } },
  { text: 'Support no longer answers phone calls after 6 pm.', expect: { removed: 'answers phone calls' } },
  { text: 'Stop sending the weekly digest.', expect: { removed: 'sending the weekly digest' } },
  { text: 'Decision: Product documentation is out of scope for launch week.', expect: { removed: 'Product documentation' } },
  { text: 'Fraud review covers risky orders only, instead of all international orders.', expect: { from: 'international orders', to: 'risky orders' } },
  { text: 'We decided to ship it.', expect: undefined }
];
