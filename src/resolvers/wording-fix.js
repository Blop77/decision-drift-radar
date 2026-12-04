/**
 * "Use the decided wording": the exact edit that replaces the wording a decision replaced with the
 * wording it chose, in an issue's summary and description. Pure, so it can be checked locally.
 *
 * Only plain text is changed. Formatting, links, mentions and code are kept as they are; code
 * blocks and inline code are never edited. If the old wording is split by formatting (part bold,
 * part plain), the edit is refused rather than guessed, and the person edits the issue in Jira.
 */
import { createHash } from 'node:crypto';
import { issueStillMentions } from '../domain/matchIssues';
import { adfToText } from './normalize';

const MAX_PHRASE = 200;
const CONTEXT_CHARS = 40;
const SKIPPED_BLOCKS = new Set(['codeBlock']);

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches `phrase` as written, ignoring case, spacing and straight or curly quotes, at word boundaries. */
function phrasePattern(phrase) {
  const words = phrase.trim().split(/\s+/).map((word) => escapeRegExp(word).replace(/['‘’ʼ]/g, "['‘’ʼ]").replace(/["“”]/g, '["“”]'));
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join('\\s+')}(?![\\p{L}\\p{N}])`, 'giu');
}

/** The replacement, starting with a capital when the wording it replaces did. */
function matchCase(found, replacement) {
  const first = found.charAt(0);
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Replaces every match in `text`; returns the new text and a before/after line for each change.
 * `context` is the text around it for the preview (the whole paragraph when `text` is one text node
 * of it) and `base` is where `text` starts in `context`.
 */
function replaceIn(text, pattern, replacement, where, context = text, base = 0) {
  const changes = [];
  const next = text.replace(pattern, (found, offset) => {
    const after = matchCase(found, replacement);
    const start = base + offset;
    const end = start + found.length;
    const before = context.slice(Math.max(0, start - CONTEXT_CHARS), start);
    const rest = context.slice(end, end + CONTEXT_CHARS);
    // cutBefore/cutAfter say whether the context stops short of the text, so the preview marks only real cuts with "…".
    changes.push({ where, before, from: found, to: after, after: rest, cutBefore: start > CONTEXT_CHARS, cutAfter: end + CONTEXT_CHARS < context.length });
    return after;
  });
  return { text: next, changes };
}

const hasCodeMark = (node) => (node.marks ?? []).some((mark) => mark?.type === 'code');

/** The readable text of one inline node, for preview context only. */
function inlineText(node) {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return ' ';
  if (node.attrs?.text) return String(node.attrs.text);
  return '';
}

/**
 * A copy of an ADF document with the wording replaced in its plain text nodes. Preview context
 * comes from the whole paragraph (all its inline nodes), so wording in its own node, next to a
 * link or bold text, still shows the sentence around it.
 */
function replaceInAdf(doc, pattern, replacement) {
  const changes = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return node;
    if (SKIPPED_BLOCKS.has(node.type)) return node;
    if (!Array.isArray(node.content)) return node;
    if (!node.content.some((child) => child?.type === 'text')) return { ...node, content: node.content.map(walk) };
    // An inline container (a paragraph, heading…): replace in each plain text node, with the
    // paragraph's text as context.
    const parts = node.content.map(inlineText);
    const context = parts.join('');
    let base = 0;
    const content = node.content.map((child, i) => {
      const at = base;
      base += parts[i].length;
      if (child?.type !== 'text' || typeof child.text !== 'string' || hasCodeMark(child)) return child;
      const result = replaceIn(child.text, pattern, replacement, 'description', context, at);
      changes.push(...result.changes);
      return result.changes.length ? { ...child, text: result.text } : child;
    });
    return { ...node, content };
  };
  return { doc: walk(doc), changes };
}

const digestOf = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Plans the edit for one issue. `fields` are the issue's raw Jira fields (summary and ADF
 * description). Returns `{ ok: true, changes, update, digest }`, where `update` holds only the
 * fields that change, or `{ ok: false, reason }`.
 */
export function planWordingFix(fields, from, to) {
  const oldWording = String(from ?? '').trim();
  const newWording = String(to ?? '').trim();
  if (!oldWording || !newWording || oldWording.length > MAX_PHRASE || newWording.length > MAX_PHRASE) {
    return { ok: false, reason: 'no-replacement' };
  }
  // New wording that contains the old ("weekly payouts" -> "weekly payouts in the EU") would leave
  // the drift open, so it is left to the person.
  if (newWording.toLowerCase().includes(oldWording.toLowerCase())) return { ok: false, reason: 'no-replacement' };

  const summary = typeof fields?.summary === 'string' ? fields.summary : '';
  const description = fields?.description && typeof fields.description === 'object' ? fields.description : null;
  const before = { title: summary, description: adfToText(description) };
  if (!issueStillMentions(before, oldWording)) return { ok: false, reason: 'already-fixed' };

  const title = replaceIn(summary, phrasePattern(oldWording), newWording, 'summary');
  const body = description ? replaceInAdf(description, phrasePattern(oldWording), newWording) : { doc: null, changes: [] };
  const after = { title: title.text, description: adfToText(body.doc) };
  // Wording split by formatting, or only in code, is left for the person to edit in Jira.
  if (issueStillMentions(after, oldWording)) return { ok: false, reason: 'split' };

  const update = {
    ...(title.changes.length ? { summary: title.text } : {}),
    ...(body.changes.length ? { description: body.doc } : {})
  };
  const changes = [...title.changes, ...body.changes];
  return {
    ok: true,
    from: oldWording,
    to: newWording,
    changes,
    update,
    // Covers the issue as read and the exact edit, so a changed issue needs a fresh preview.
    digest: digestOf({ summary, description, update })
  };
}

/** Plain-language reasons a fix can't be offered, for the person. */
export const WORDING_FIX_PROBLEMS = {
  'no-replacement': 'This decision doesn\'t name new wording to use, so update the issue by hand.',
  'already-fixed': 'The issue no longer uses the replaced wording. Refresh to see its current state.',
  split: 'The replaced wording is split by formatting, or only appears in code, so edit it in Jira.'
};
