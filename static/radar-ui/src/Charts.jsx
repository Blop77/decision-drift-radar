/**
 * The radar at a glance: headline tiles and the last 8 weeks of drift, drawn as SVG with design
 * tokens so it follows Jira's light and dark themes.
 */
import React from 'react';
import { Inline, Stack } from '@atlaskit/primitives';
import { token } from '@atlaskit/tokens';
import { P } from './ui.jsx';

function Tile({ value, label, detail, tone = 'neutral' }) {
  const background = tone === 'danger' ? token('color.background.danger') : tone === 'success' ? token('color.background.success') : token('color.background.neutral');
  const color = tone === 'danger' ? token('color.text.danger') : tone === 'success' ? token('color.text.success') : token('color.text');
  return (
    <div style={{ background, borderRadius: '8px', padding: `${token('space.150')} ${token('space.200')}`, minWidth: '140px', flex: '1 1 140px' }}>
      <div style={{ fontSize: '28px', lineHeight: '32px', fontWeight: 650, color }}>{value}</div>
      <P>{label}</P>
      {detail && <P subtle size="small">{detail}</P>}
    </div>
  );
}

/** "under 1 day", "1 day", "4.5 days". */
const daysLabel = (days) => (days < 1 ? 'under 1 day' : `${days} ${days === 1 ? 'day' : 'days'}`);

/** Evenly spaced whole-number ticks from 0 to at least `max`: every 1, 2, 5, 10… */
function niceTicks(max) {
  const step = [1, 2, 5, 10, 20, 50, 100].find((s) => max / s <= 4) ?? Math.ceil(max / 4);
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}

/** Headline numbers for the scan, plus the history's median time to fix and Radar's fixes. */
export function SummaryTiles({ radar, history, previousVisitAt, candidates = [] }) {
  const newSinceVisit = candidates.filter((c) => c.isNew || c.affectedIssues?.some((a) => a.drift?.isNew)).length;
  return (
    <Inline space="space.150" shouldWrap>
      <Tile value={radar.drifting} label={radar.drifting === 1 ? 'open drift' : 'open drifts'} tone={radar.drifting > 0 ? 'danger' : 'neutral'}
        detail={radar.issuesDrifting ? `on ${radar.issuesDrifting} ${radar.issuesDrifting === 1 ? 'issue' : 'issues'}` : null} />
      {previousVisitAt && <Tile value={newSinceVisit} label="new since last visit" />}
      <Tile value={radar.findings} label={radar.findings === 1 ? 'finding' : 'findings'} />
      <Tile value={radar.resolved} label="resolved" tone={radar.resolved > 0 ? 'success' : 'neutral'} />
      {history?.medianDaysToFix !== null && history?.medianDaysToFix !== undefined && (
        <Tile value={daysLabel(history.medianDaysToFix)} label="median time to fix" detail="first seen → old wording gone" />
      )}
    </Inline>
  );
}

const CHART_W = 640;
const CHART_H = 200;
const PAD = { top: 16, right: 12, bottom: 28, left: 28 };

/** Opened and resolved drifts per week (bars) and drifts still open at each week's end (line). */
export function DriftHistoryChart({ history, sample = false }) {
  if (!history?.weeks?.length) return null;
  const weeks = history.weeks;
  const ticks = niceTicks(Math.max(1, ...weeks.map((w) => Math.max(w.opened, w.resolved, w.openAtEnd))));
  const max = ticks[ticks.length - 1];
  const innerW = CHART_W - PAD.left - PAD.right;
  const innerH = CHART_H - PAD.top - PAD.bottom;
  const slot = innerW / weeks.length;
  const bar = Math.min(16, slot / 3);
  const y = (v) => PAD.top + innerH - (v / max) * innerH;
  const linePoints = weeks.map((w, i) => `${PAD.left + slot * i + slot / 2},${y(w.openAtEnd)}`).join(' ');
  const total = history.resolvedBy ? history.resolvedBy.edit + history.resolvedBy.radarFix + history.resolvedBy.scan : 0;
  const empty = weeks.every((w) => w.opened === 0 && w.resolved === 0 && w.openAtEnd === 0);

  const legend = (color, label, line = false) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginRight: '16px', fontSize: '12px', color: token('color.text.subtle') }}>
      <span style={{ width: 12, height: line ? 2 : 10, background: color, borderRadius: 2, display: 'inline-block' }} />
      {label}
    </span>
  );

  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
        <P><strong>Drift over the last {weeks.length} weeks</strong>{sample ? ' (sample)' : ''}</P>
        <div>
          {legend(token('color.chart.danger'), 'opened')}
          {legend(token('color.chart.success'), 'resolved')}
          {legend(token('color.chart.brand'), 'still open at week end', true)}
        </div>
      </Inline>
      {empty ? (
        <P subtle italic>No drift recorded in this period yet. The chart fills in as Radar scans and watches issue edits.</P>
      ) : (
        <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} width="100%" role="img"
          aria-label={`Drift per week: ${weeks.map((w) => `week of ${w.weekStart}, ${w.opened} opened, ${w.resolved} resolved, ${w.openAtEnd} open`).join('; ')}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={CHART_W - PAD.right} y1={y(t)} y2={y(t)} stroke={token('color.border')} strokeWidth="1" />
              <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill={token('color.text.subtlest')}>{t}</text>
            </g>
          ))}
          {weeks.map((w, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            return (
              <g key={w.weekStart}>
                <rect x={cx - bar - 1} y={y(w.opened)} width={bar} height={Math.max(0, PAD.top + innerH - y(w.opened))} rx="2" fill={token('color.chart.danger')}>
                  <title>{`Week of ${w.weekStart}: ${w.opened} opened`}</title>
                </rect>
                <rect x={cx + 1} y={y(w.resolved)} width={bar} height={Math.max(0, PAD.top + innerH - y(w.resolved))} rx="2" fill={token('color.chart.success')}>
                  <title>{`Week of ${w.weekStart}: ${w.resolved} resolved`}</title>
                </rect>
                <text x={cx} y={CHART_H - 8} textAnchor="middle" fontSize="11" fill={token('color.text.subtlest')}>
                  {new Date(`${w.weekStart}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}
                </text>
              </g>
            );
          })}
          <polyline points={linePoints} fill="none" stroke={token('color.chart.brand')} strokeWidth="2" />
          {weeks.map((w, i) => (
            <circle key={w.weekStart} cx={PAD.left + slot * i + slot / 2} cy={y(w.openAtEnd)} r="3" fill={token('color.chart.brand')}>
              <title>{`End of week of ${w.weekStart}: ${w.openAtEnd} still open`}</title>
            </circle>
          ))}
        </svg>
      )}
      {total > 0 && (
        <Stack space="space.050">
          <P subtle size="small">How {total} resolved {total === 1 ? 'drift was' : 'drifts were'} fixed</P>
          <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: token('color.background.neutral') }}>
            {[
              [history.resolvedBy.radarFix, token('color.chart.brand'), 'Use decided wording'],
              [history.resolvedBy.edit, token('color.chart.success'), 'an issue edit'],
              [history.resolvedBy.scan, token('color.chart.neutral'), 'noticed by a later scan']
            ].filter(([n]) => n > 0).map(([n, color, label]) => (
              <div key={label} title={`${n} by ${label}`} style={{ width: `${(n / total) * 100}%`, background: color }} />
            ))}
          </div>
          <div>
            {history.resolvedBy.radarFix > 0 && legend(token('color.chart.brand'), `${history.resolvedBy.radarFix} with Use decided wording`)}
            {history.resolvedBy.edit > 0 && legend(token('color.chart.success'), `${history.resolvedBy.edit} by an issue edit`)}
            {history.resolvedBy.scan > 0 && legend(token('color.chart.neutral'), `${history.resolvedBy.scan} noticed by a later scan`)}
          </div>
        </Stack>
      )}
    </Stack>
  );
}
