// The Diagram window's text as rows of rich text boxes (one item each, with its level), as
// SmartArt's text pane has them, and back to the diagram's text and the looks of its items
// (DiagramData.rich), keyed by the item's line number and kept only while they spell its words.
// Also pure contextual helpers for Icon List ([icon]), Swimlane (Lane: step & flowchart node kinds),
// Dated Timeline / Gantt (Task: date), and top-level block reordering / mirroring.

import { chemRuns } from '../text/chemtext';
import { labelFromParts, labelParts, type LabelPart } from './energy';
import { laneSplit, lineParts, readsIcons, shownText, type DiagramData } from './diagrams';
import { parseTaskLine } from './timescale';
import { minOf } from '../io/min-max';

/** One row of the window: how far down the outline it is, its words (an icon in [ ] in front kept as typed), and their pieces when they hold looks. */
export interface DiagramRow { level: number; label: string; rich?: LabelPart[] }

/** Flowchart / swimlane step shape kinds matching `diagrams.ts` (`box`, `fcDecision`, `fcTerminator`). */
export type FlowNodeKind = 'step' | 'decision' | 'terminal';

const HIERARCHY_LAYOUTS = new Set([
  'org',
  'tree-h',
  'radial',
  'ring',
  'matrix',
  'vertical-list',
  'horizontal-list',
  'blocks',
  'gantt',
]);

/** Whether indentation represents genuine hierarchy or nested sub-lists in `layout` (false for linear/flat layouts). */
export function usesHierarchy(layout: string): boolean {
  return HIERARCHY_LAYOUTS.has(layout);
}

const TERMINAL_RE = /^(start|begin|end|finish|stop|done)$/i;
const ICON_ROW_RE = /^((?:[•\-*–·▪◦]\s+)?)\[([a-z0-9-]+)\]\s*/i;

const plain = (ps: { text: string }[]) => ps.map((p) => p.text).join('');

function sameStyle(a: LabelPart, b: LabelPart): boolean {
  return !!a.sub === !!b.sub
    && !!a.sup === !!b.sup
    && !!a.bold === !!b.bold
    && !!a.italic === !!b.italic
    && !!a.underline === !!b.underline;
}

function cleanPart(p: LabelPart): LabelPart {
  return {
    text: p.text,
    ...(p.sub ? { sub: true } : p.sup ? { sup: true } : {}),
    ...(p.bold ? { bold: true } : {}),
    ...(p.italic ? { italic: true } : {}),
    ...(p.underline ? { underline: true } : {}),
  };
}

function mergeParts(parts: LabelPart[]): LabelPart[] {
  const out: LabelPart[] = [];
  for (const raw of parts) {
    if (!raw.text) continue;
    const p = cleanPart(raw);
    const last = out[out.length - 1];
    if (last && sameStyle(last, p)) last.text += p.text;
    else out.push(p);
  }
  return out;
}

/** Pieces from character `a` to `b` of their text. */
export function sliceParts(parts: LabelPart[], a: number, b: number): LabelPart[] {
  const out: LabelPart[] = [];
  let at = 0;
  for (const p of parts) {
    const s = Math.max(a, at), e = Math.min(b, at + p.text.length);
    if (e > s) out.push({ ...p, text: p.text.slice(s - at, e - at) });
    at += p.text.length;
  }
  return out;
}

/** Extract rich parts for `row.label.slice(rawFrom, rawTo)` when `row.rich` aligns with `row.label`. */
function extractWordsRich(row: DiagramRow, rawFrom: number, rawTo: number): LabelPart[] | undefined {
  const r = row.rich;
  if (!r?.length || labelParts(row.label, r) !== r) return undefined;
  const leadShown = rawFrom > 0 ? plain(chemRuns(row.label.slice(0, rawFrom))).length : 0;
  const wordsRaw = row.label.slice(rawFrom, rawTo);
  if (!wordsRaw) return undefined;
  const wordsShown = plain(chemRuns(wordsRaw)).length;
  const sliced = mergeParts(sliceParts(r, leadShown, leadShown + wordsShown));
  if (!sliced.length) return undefined;
  return labelParts(wordsRaw, sliced) === sliced && labelFromParts(sliced).rich ? sliced : undefined;
}

/** Rebuild a `DiagramRow` from raw prefix, clean words (+ optional `wordsRich`), and raw suffix. */
function composeRow(level: number, leadRaw: string, wordsRaw: string, tailRaw: string, wordsRich?: LabelPart[]): DiagramRow {
  const label = leadRaw + wordsRaw + tailRaw;
  if (!wordsRich?.length || !wordsRaw || labelParts(wordsRaw, wordsRich) !== wordsRich) {
    return { level, label };
  }
  const leadParts = (leadRaw ? chemRuns(leadRaw) : []).filter((p) => p.text) as LabelPart[];
  const tailParts = (tailRaw ? chemRuns(tailRaw) : []).filter((p) => p.text) as LabelPart[];
  const combined = mergeParts([...leadParts, ...wordsRich, ...tailParts]);
  if (combined.length && labelParts(label, combined) === combined && labelFromParts(combined).rich) {
    return { level, label, rich: combined };
  }
  return { level, label };
}

/** Where an item's words sit in its row's shown text (after an icon or bullet typed in front). */
function wordsAt(rowLabel: string, icons: boolean): { from: number; to: number } | null {
  const words = lineParts(rowLabel, icons).text;
  if (!words) return null;
  const shown = plain(chemRuns(rowLabel)), w = plain(chemRuns(words));
  const from = shown.lastIndexOf(w);
  return from < 0 ? null : { from, to: from + w.length };
}

/** The rows for a diagram's text and its items' looks (the layout says whether "[name]" in front is an icon). */
export function rowsOf(d: Pick<DiagramData, 'text' | 'rich'> & { layout?: string }): DiagramRow[] {
  const icons = readsIcons(d.layout);
  const rows: DiagramRow[] = [];
  let n = 0;
  for (const line of d.text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    n++;
    const lead = /^[\t ]*/.exec(line)![0];
    let level = 0;
    for (const ch of lead) level += ch === '\t' ? 1 : 0.5;
    const label = line.slice(lead.length);
    const row: DiagramRow = { level: Math.floor(level + 1e-9), label };
    const r = d.rich?.[String(n)];
    const at = r?.length ? wordsAt(label, icons) : null;
    if (r && at) {
      const all = chemRuns(label) as LabelPart[];
      const words = lineParts(label, icons).text;
      if (labelParts(words, r) === r) {
        const parts = [...sliceParts(all, 0, at.from), ...r, ...sliceParts(all, at.to, plain(all).length)];
        if (labelParts(label, parts) === parts) row.rich = parts;
      }
    }
    rows.push(row);
  }
  return rows;
}

/** The diagram's text and its items' looks, from the rows (for `layout`, which says whether "[name]" in front is an icon). */
export function fromRows(rows: DiagramRow[], layout?: string): { text: string; rich?: DiagramData['rich'] } {
  const icons = readsIcons(layout);
  const lines: string[] = [];
  const rich: NonNullable<DiagramData['rich']> = {};
  let n = 0;
  for (const row of rows) {
    const line = '\t'.repeat(Math.max(0, row.level)) + row.label;
    if (!line.trim()) continue;
    lines.push(line);
    n++;
    if (!row.rich) continue;
    const at = wordsAt(row.label, icons);
    if (!at) continue;
    const parts = sliceParts(row.rich, at.from, at.to);
    // the item's words alone, as the diagram reads them, with their pieces
    const words = lineParts(row.label, icons).text;
    if (labelParts(words, parts) === parts && labelFromParts(parts).rich) rich[String(n)] = parts;
  }
  return { text: lines.join('\n'), ...(Object.keys(rich).length ? { rich } : {}) };
}

/**
 * The rows with the icon named in square brackets in front of each taken out (and the looks of
 * the words kept): for a diagram changed from the icon list to a layout that draws no icons,
 * where "[flask] Synthesis" would otherwise show its tag as words (review F059).
 */
export function withoutIcons(rows: DiagramRow[]): DiagramRow[] {
  return rows.map((row) => {
    const m = ICON_ROW_RE.exec(row.label);
    if (!m) return row;
    const from = m[1].length, to = m[0].length;
    const label = row.label.slice(0, from) + row.label.slice(to);
    const rich = row.rich ? [...sliceParts(row.rich, 0, from), ...sliceParts(row.rich, to, plain(row.rich).length)] : undefined;
    return { level: row.level, label, ...(rich?.length ? { rich } : {}) };
  });
}

// ---------------------------------------------------------------- contextual chip helpers

function cleanIconTag(icon: string | null | undefined): string | null {
  if (!icon) return null;
  const tag = icon.trim().replace(/^icon:/i, '').replace(/^\[|\]$/g, '').trim().toLowerCase();
  return /^[a-z0-9-]+$/.test(tag) ? tag : null;
}

/** Split an `icon-list` row into its explicit `[icon]` tag (if any) and clean words + rich formatting. */
export function rowIcon(row: DiagramRow): { icon: string | null; words: string; wordsRich?: LabelPart[] } {
  const m = ICON_ROW_RE.exec(row.label);
  if (!m) {
    const wordsRich = extractWordsRich(row, 0, row.label.length);
    return { icon: null, words: row.label, ...(wordsRich ? { wordsRich } : {}) };
  }
  const bulletLead = m[1];
  const icon = m[2].toLowerCase();
  const restStart = m[0].length;
  const words = bulletLead + row.label.slice(restStart);
  if (!bulletLead) {
    const wordsRich = extractWordsRich(row, restStart, row.label.length);
    return { icon, words, ...(wordsRich ? { wordsRich } : {}) };
  }
  const stripped = withoutIcons([row])[0];
  const wordsRich = extractWordsRich(stripped, 0, stripped.label.length);
  return { icon, words: stripped.label, ...(wordsRich ? { wordsRich } : {}) };
}

/** Set or clear `[icon] ` at the start of `row.label` while preserving `row.rich` alignment on `words`. */
export function setRowIcon(row: DiagramRow, icon: string | null): DiagramRow {
  const cur = rowIcon(row);
  const tag = cleanIconTag(icon);
  const bulletMatch = /^[•\-*–·▪◦]\s+/.exec(cur.words);
  if (!tag) return composeRow(row.level, '', cur.words, '', cur.wordsRich);
  if (!bulletMatch) {
    const leadRaw = cur.words ? `[${tag}] ` : `[${tag}]`;
    return composeRow(row.level, leadRaw, cur.words, '', cur.wordsRich);
  }
  const bLen = bulletMatch[0].length;
  const afterBullet = cur.words.slice(bLen);
  const afterRich = cur.wordsRich
    ? extractWordsRich({ level: row.level, label: cur.words, rich: cur.wordsRich }, bLen, cur.words.length)
    : undefined;
  const leadRaw = `${bulletMatch[0]}[${tag}]${afterBullet ? ' ' : ''}`;
  return composeRow(row.level, leadRaw, afterBullet, '', afterRich);
}

/** Split a `swimlane` row into its `Lane` name (empty when continuing the previous lane) and step words. */
export function rowLane(row: DiagramRow): { lane: string; words: string; wordsRich?: LabelPart[] } {
  const said = laneSplit(row.label);
  if (!said) {
    const wordsRich = extractWordsRich(row, 0, row.label.length);
    return { lane: '', words: row.label, ...(wordsRich ? { wordsRich } : {}) };
  }
  const colonAt = row.label.indexOf(':');
  let rawFrom = colonAt + 1;
  while (rawFrom < row.label.length && /\s/.test(row.label[rawFrom])) rawFrom++;
  let rawTo = row.label.length;
  while (rawTo > rawFrom && /\s/.test(row.label[rawTo - 1])) rawTo--;
  const words = row.label.slice(rawFrom, rawTo);
  const wordsRich = extractWordsRich(row, rawFrom, rawTo);
  return { lane: said.lane, words, ...(wordsRich ? { wordsRich } : {}) };
}

/** Set or clear `Lane: ` on a `swimlane` row while preserving `row.rich` alignment on `words`. */
export function setRowLane(row: DiagramRow, lane: string): DiagramRow {
  const cur = rowLane(row);
  const clean = lane.replace(/:/g, '').trim().slice(0, 40);
  if (!clean) return composeRow(row.level, '', cur.words, '', cur.wordsRich);
  const leadRaw = cur.words ? `${clean}: ` : `${clean}:`;
  return composeRow(row.level, leadRaw, cur.words, '', cur.wordsRich);
}

const isDatedLayout = (layout: string): boolean => layout === 'dated-timeline' || layout === 'gantt';

/** Split a `dated-timeline` or `gantt` row into its trailing `: date` / range and clean task/milestone words. */
export function rowDate(row: DiagramRow, layout: string): { date: string; words: string; wordsRich?: LabelPart[] } {
  if (!isDatedLayout(layout)) {
    const wordsRich = extractWordsRich(row, 0, row.label.length);
    return { date: '', words: row.label, ...(wordsRich ? { wordsRich } : {}) };
  }
  const parsed = parseTaskLine(row.label);
  if (parsed) {
    const rawFrom = row.label.indexOf(parsed.name);
    const rawTo = rawFrom + parsed.name.length;
    const wordsRich = extractWordsRich(row, rawFrom, rawTo);
    return { date: parsed.when, words: parsed.name, ...(wordsRich ? { wordsRich } : {}) };
  }
  if (row.label.trimStart().startsWith(':')) {
    const emptyParsed = parseTaskLine(`Item ${row.label.trimStart()}`);
    if (emptyParsed) return { date: emptyParsed.when, words: '' };
  }
  const wordsRich = extractWordsRich(row, 0, row.label.length);
  return { date: '', words: row.label, ...(wordsRich ? { wordsRich } : {}) };
}

/** Set or clear `: date` on a `dated-timeline` or `gantt` row while preserving `row.rich` on `words`. */
export function setRowDate(row: DiagramRow, layout: string, date: string): DiagramRow {
  if (!isDatedLayout(layout)) return { ...row, ...(row.rich ? { rich: row.rich.map((p) => ({ ...p })) } : {}) };
  const cur = rowDate(row, layout);
  const clean = date.trim();
  if (!clean) return composeRow(row.level, '', cur.words, '', cur.wordsRich);
  if (!cur.words) return { level: row.level, label: `: ${clean}` };
  return composeRow(row.level, '', cur.words, `: ${clean}`, cur.wordsRich);
}

/** Recognize flowchart / swimlane node kind (`step`, `decision` ending in `?`, or `terminal` Start/End) and clean words. */
export function rowFlowKind(row: DiagramRow): { kind: FlowNodeKind; words: string; wordsRich?: LabelPart[] } {
  const shown = shownText(row.label).trim();
  if (shown.endsWith('?')) {
    const m = /\s*\?+\s*$/.exec(row.label);
    const rawTo = m ? m.index : row.label.length;
    const words = row.label.slice(0, rawTo);
    const wordsRich = extractWordsRich(row, 0, rawTo);
    return { kind: 'decision', words, ...(wordsRich ? { wordsRich } : {}) };
  }
  const stepPart = laneSplit(row.label)?.step ?? row.label;
  const stepShown = shownText(stepPart).trim();
  // Also recognize parenthesized `(Start)` / `(End)` if passed, while matching `diagrams.ts` Start/Begin/End/Finish/Stop/Done
  const parenMatch = stepPart.startsWith('(') && stepPart.endsWith(')') ? stepPart.slice(1, -1).trim() : '';
  if (TERMINAL_RE.test(stepShown)) {
    const wordsRich = extractWordsRich(row, 0, row.label.length);
    return { kind: 'terminal', words: row.label, ...(wordsRich ? { wordsRich } : {}) };
  }
  if (parenMatch && !laneSplit(row.label) && TERMINAL_RE.test(shownText(parenMatch).trim())) {
    const inner = parenMatch;
    const from = row.label.indexOf(inner);
    const wordsRich = extractWordsRich(row, from, from + inner.length);
    return { kind: 'terminal', words: inner, ...(wordsRich ? { wordsRich } : {}) };
  }
  const wordsRich = extractWordsRich(row, 0, row.label.length);
  return { kind: 'step', words: row.label, ...(wordsRich ? { wordsRich } : {}) };
}

/** Set flowchart / swimlane node kind (`step` | `decision` | `terminal`) matching `diagrams.ts` grammar. */
export function setRowFlowKind(row: DiagramRow, kind: FlowNodeKind): DiagramRow {
  const hasLane = laneSplit(row.label);
  if (hasLane) {
    const { lane, words, wordsRich } = rowLane(row);
    const inner = setRowFlowKind({ level: row.level, label: words, ...(wordsRich ? { rich: wordsRich } : {}) }, kind);
    return setRowLane(inner, lane);
  }
  // Strip any trailing `?` first
  const qMatch = /\s*\?+\s*$/.exec(row.label);
  const rawTo = qMatch ? qMatch.index : row.label.length;
  const baseWords = row.label.slice(0, rawTo);
  const baseRich = extractWordsRich(row, 0, rawTo);
  const baseShown = shownText(baseWords).trim();

  if (kind === 'decision') {
    const w = baseWords.trim() ? baseWords : 'Decision';
    return composeRow(row.level, '', w, '?', baseWords.trim() ? baseRich : undefined);
  }
  if (kind === 'terminal') {
    if (TERMINAL_RE.test(baseShown)) {
      return composeRow(row.level, '', baseWords, '', baseRich);
    }
    return { level: row.level, label: 'Start' };
  }
  // kind === 'step'
  if (TERMINAL_RE.test(baseShown)) {
    return { level: row.level, label: 'Step' };
  }
  return composeRow(row.level, '', baseWords, '', baseRich);
}

// ---------------------------------------------------------------- block reordering & mirroring

function cloneRow(r: DiagramRow): DiagramRow {
  return { level: r.level, label: r.label, ...(r.rich ? { rich: r.rich.map((p) => ({ ...p })) } : {}) };
}

function splitTopBlocks(rows: DiagramRow[]): DiagramRow[][] {
  if (!rows.length) return [];
  const top = minOf(rows.map((r) => r.level));
  const blocks: DiagramRow[][] = [];
  for (const r of rows) {
    if (!blocks.length || r.level <= top) blocks.push([cloneRow(r)]);
    else blocks[blocks.length - 1].push(cloneRow(r));
  }
  return blocks;
}

/** Move top-level block `fromTopIdx` (together with all its indented child rows) to `toTopIdx`. */
export function moveDiagramBlock(rows: DiagramRow[], fromTopIdx: number, toTopIdx: number): DiagramRow[] {
  const blocks = splitTopBlocks(rows);
  if (blocks.length <= 1 || fromTopIdx < 0 || fromTopIdx >= blocks.length) return blocks.flat();
  const target = Math.max(0, Math.min(blocks.length - 1, toTopIdx));
  if (fromTopIdx === target) return blocks.flat();
  const [moved] = blocks.splice(fromTopIdx, 1);
  blocks.splice(target, 0, moved);
  return blocks.flat();
}

/** Reverse top-level item blocks (keeping each item's indented child rows attached to it). */
export function mirrorDiagramRows(rows: DiagramRow[]): DiagramRow[] {
  if (rows.length <= 1) return rows.map(cloneRow);
  const blocks = splitTopBlocks(rows);
  if (blocks.length === 1 && blocks[0].length > 2) {
    const [head, ...rest] = blocks[0];
    return [head, ...mirrorDiagramRows(rest)];
  }
  return [...blocks].reverse().flat();
}
