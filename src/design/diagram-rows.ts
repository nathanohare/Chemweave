// The Diagram window's text as rows of rich text boxes (one item each, with its level), as
// SmartArt's text pane has them, and back to the diagram's text and the looks of its items
// (DiagramData.rich), keyed by the item's line number and kept only while they spell its words.
// Also pure contextual helpers for Icon List ([icon]), Swimlane (Lane: step & flowchart node kinds),
// Dated Timeline / Gantt (Task: date), and top-level block reordering / mirroring.
//
// A line's words are read for a lane, a date or an icon once, when its card is drawn or left
// (settleRow). While someone types, the pieces are kept apart (DiagramRow.parts) and the line is put
// together from them (rowWithWords, rowWithParts): reading it again at each key would take the
// person's own words for a lane or a date.

import { chemRuns } from '../text/chemtext';
import { labelFromParts, labelParts, type LabelPart } from './energy';
import type { Contents } from '../model';
import { DIAGRAM_BY_ID, diagramStructureLines, laneSplit, lineParts, readsIcons, shownText, type DiagramData } from './diagrams';
import { ICON_PREFIX, iconInfo, iconsLoaded, leadingIcon } from './icons';
import { parseTaskLine } from './timescale';
import { minOf } from '../io/min-max';

/** One row of the window: how far down the outline it is, its words (an icon in [ ] in front kept as typed), and their pieces when they hold looks. */
export interface DiagramRow {
  level: number;
  label: string;
  rich?: LabelPart[];
  /** What its card holds, apart (settleRow); left out, they are read from the label. Never saved. */
  parts?: RowParts;
}

/** Flowchart / swimlane step shape kinds matching `diagrams.ts` (`box`, `fcDecision`, `fcTerminator`). */
export type FlowNodeKind = 'step' | 'decision' | 'terminal';

/** An item's own words, and what the boxes and buttons beside them in its card say. */
export interface RowParts {
  words: string;
  wordsRich?: LabelPart[];
  /** The icon list's icon, without its brackets. */
  icon: string | null;
  /** A name in brackets the words themselves began with when read ("[beaker] [Pd] catalyst"): not a newly typed icon. */
  tag: string | null;
  lane: string;
  date: string;
  kind: FlowNodeKind;
}

/** Whether lines under an item are drawn in `layout`, so its items can be indented: every layout of the gallery draws them. */
export function usesHierarchy(layout: string): boolean {
  return DIAGRAM_BY_ID.has(layout);
}

const TERMINAL_RE = /^(start|begin|end|finish|stop|done)$/i;
/** The icon tag in front of a row's words, after a bullet if there is one: the bullet, the icon's name, and where the words start. */
function rowTag(label: string): { lead: string; name: string; end: number } | null {
  const lead = /^(?:[•\-*–·▪◦]\s+)?/.exec(label)![0], tag = leadingIcon(label.slice(lead.length));
  return tag && { lead, name: tag.name, end: lead.length + tag.length };
}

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
    const m = rowTag(row.label);
    if (!m) return row;
    const from = m.lead.length, to = m.end;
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
  const m = rowTag(row.label);
  if (!m) {
    const wordsRich = extractWordsRich(row, 0, row.label.length);
    return { icon: null, words: row.label, ...(wordsRich ? { wordsRich } : {}) };
  }
  const bulletLead = m.lead;
  const icon = m.name;
  const restStart = m.end;
  const words = bulletLead + row.label.slice(restStart);
  if (!bulletLead) {
    const wordsRich = extractWordsRich(row, restStart, row.label.length);
    return { icon, words, ...(wordsRich ? { wordsRich } : {}) };
  }
  const stripped = withoutIcons([row])[0];
  const wordsRich = extractWordsRich(stripped, 0, stripped.label.length);
  return { icon, words: stripped.label, ...(wordsRich ? { wordsRich } : {}) };
}

/** `words` with `[icon] ` put in front (after a bullet typed there); the words are not read. */
function withIcon(level: number, words: string, wordsRich: LabelPart[] | undefined, icon: string | null): DiagramRow {
  const tag = cleanIconTag(icon);
  const bulletMatch = /^[•\-*–·▪◦]\s+/.exec(words);
  if (!tag) return composeRow(level, '', words, '', wordsRich);
  if (!bulletMatch) return composeRow(level, words ? `[${tag}] ` : `[${tag}]`, words, '', wordsRich);
  const bLen = bulletMatch[0].length;
  const afterBullet = words.slice(bLen);
  const afterRich = wordsRich ? extractWordsRich({ level, label: words, rich: wordsRich }, bLen, words.length) : undefined;
  return composeRow(level, `${bulletMatch[0]}[${tag}]${afterBullet ? ' ' : ''}`, afterBullet, '', afterRich);
}

/** Set or clear `[icon] ` at the start of a whole row's label, in place of one there, keeping `row.rich` on its words. */
export function setRowIcon(row: DiagramRow, icon: string | null): DiagramRow {
  const cur = rowIcon(row);
  return withIcon(row.level, cur.words, cur.wordsRich, icon);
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

/** The most letters a lane's name has (laneSplit). */
export const LANE_LETTERS = 40;
/** What a lane's name keeps of `text`: no colon, which ends it, and no more letters than it has. */
export const laneName = (text: string): string => text.replace(/:/g, '').trimStart().slice(0, LANE_LETTERS);

/** `words` with `Lane: ` put in front; the words are not read, so a colon in them stays. */
function withLane(level: number, words: string, wordsRich: LabelPart[] | undefined, lane: string): DiagramRow {
  const clean = laneName(lane).trim();
  return composeRow(level, !clean ? '' : words ? `${clean}: ` : `${clean}:`, words, '', wordsRich);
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

/** `words` with `: date` put after them; the words are not read, so a date or ratio in them stays. */
function withDate(level: number, words: string, wordsRich: LabelPart[] | undefined, date: string): DiagramRow {
  const clean = date.trim();
  return composeRow(level, '', words, clean ? `: ${clean}` : '', wordsRich);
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
  const stepShown = shownText(laneSplit(row.label)?.step ?? row.label).trim();
  const wordsRich = extractWordsRich(row, 0, row.label.length);
  return { kind: TERMINAL_RE.test(stepShown) ? 'terminal' : 'step', words: row.label, ...(wordsRich ? { wordsRich } : {}) };
}

/** Set a whole row's flowchart / swimlane node kind (`step` | `decision` | `terminal`) matching `diagrams.ts` grammar, keeping its lane. */
export function setRowFlowKind(row: DiagramRow, kind: FlowNodeKind): DiagramRow {
  if (!laneSplit(row.label)) return withKind(row, kind);
  const { lane, words, wordsRich } = rowLane(row);
  const step = withKind({ level: row.level, label: words, ...(wordsRich ? { rich: wordsRich } : {}) }, kind);
  return withLane(row.level, step.label, step.rich, lane);
}

/** A step without its lane, made this kind; a colon in its words names no lane. */
function withKind(row: DiagramRow, kind: FlowNodeKind): DiagramRow {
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

// ---------------------------------------------------------------- a card's pieces, apart

/** What stands beside an item's words in `layout` at this level ('' for the words alone). */
function readsBeside(layout: string, level: number): 'icon' | 'lane' | 'kind' | 'date' | '' {
  if (layout === 'gantt') return 'date';
  if (level > 0) return '';
  return layout === 'dated-timeline' ? 'date' : layout === 'icon-list' ? 'icon' : layout === 'swimlane' ? 'lane' : layout === 'flowchart' ? 'kind' : '';
}

const typedTag = (words: string): string | null => rowTag(words)?.name ?? null;

/** A row's pieces as its label reads. */
export function readRow(row: DiagramRow, layout: string): RowParts {
  const none: RowParts = { words: row.label, icon: null, tag: null, lane: '', date: '', kind: 'step' };
  if (/^\[\s*\]$/.test(row.label.trim())) return { ...none, words: '' };
  switch (readsBeside(layout, row.level)) {
    case 'icon': { const r = rowIcon(row); return { ...none, ...r, tag: typedTag(r.words) }; }
    case 'lane': {
      const { lane, words, wordsRich } = rowLane(row);
      // (a step that has its lane is read without one, as the layout does: "Facility: Check: Start" is no terminator)
      const colon = lane && laneSplit(words);
      const kind = rowFlowKind({ level: row.level, label: words, ...(wordsRich ? { rich: wordsRich } : {}) });
      return { ...none, ...kind, lane, ...(colon && kind.kind === 'terminal' ? { kind: 'step' as const } : {}) };
    }
    case 'kind': return { ...none, ...rowFlowKind(row) };
    case 'date': return { ...none, ...rowDate(row, layout) };
    default: return { ...none, ...(row.rich ? { wordsRich: row.rich } : {}) };
  }
}

/** The row put together from its pieces, which it keeps: the words go in as they are, never read again. */
function rowOfParts(p: RowParts, level: number, layout: string): DiagramRow {
  const beside = readsBeside(layout, level);
  let row: DiagramRow;
  if (beside === 'icon') {
    // (an icon newly typed in front of the words wins over the one chosen before, if there is an icon of that name)
    const typed = typedTag(p.words);
    const wins = typed && typed !== p.tag && (!p.icon || !iconsLoaded() || iconInfo(ICON_PREFIX + typed));
    row = withIcon(level, p.words, p.wordsRich, wins ? null : p.icon);
  } else if (beside === 'date') {
    row = withDate(level, p.words, p.wordsRich, p.date);
  } else {
    row = { level, label: p.words, ...(p.wordsRich ? { rich: p.wordsRich } : {}) };
    if ((beside === 'lane' || beside === 'kind') && p.kind === 'decision') row = withKind(row, 'decision');
    if (beside === 'lane') row = withLane(level, row.label, row.rich, p.lane);
  }
  return { ...row, parts: p };
}

/**
 * The row with its pieces read from its label, for a card drawn or just left: a lane, date or icon
 * typed among the words goes to its own box. What the date box holds stays there even when it is no
 * date (yet), so it can be put right.
 */
export function settleRow(row: DiagramRow, layout: string): DiagramRow {
  const p = row.parts;
  if (p?.date.trim() && readsBeside(layout, row.level) === 'date' && withDate(row.level, p.words, p.wordsRich, p.date).label === row.label) return row;
  return { level: row.level, label: row.label, ...(row.rich ? { rich: row.rich } : {}), parts: readRow(row, layout) };
}

/** The row with some of its pieces changed (its lane or date box typed in), the others as they were. */
export function rowWithParts(row: DiagramRow, change: Partial<RowParts>, layout: string): DiagramRow {
  return rowOfParts({ ...(row.parts ?? readRow(row, layout)), ...change }, row.level, layout);
}

/**
 * The row with other words, and what stands beside them as it was. Moved to a level where that
 * isn't read (a step made a line under another), the whole line stays as its words, so moving it
 * back loses nothing.
 */
export function rowWithWords(row: DiagramRow, words: { label: string; rich?: LabelPart[] }, level: number, layout: string): DiagramRow {
  const made = rowWithParts(row, { words: words.label, wordsRich: words.rich }, layout);
  if (readsBeside(layout, level) === readsBeside(layout, row.level)) return { ...made, level };
  return { level, label: made.label, ...(made.rich ? { rich: made.rich } : {}) };
}

/**
 * Two items made one (Backspace at the start of the lower one): the words of both, and what stands
 * beside the upper one's; where it has no lane, date, icon or shape of its own, the lower one's.
 * A lane or date with no box to go to stays in the words, so nothing on show is lost.
 */
export function joinRows(upper: DiagramRow, lower: DiagramRow, layout: string): DiagramRow {
  const read = (r: DiagramRow): RowParts => settleRow(r, layout).parts ?? readRow(r, layout);
  const here = readsBeside(layout, upper.level), there = readsBeside(layout, lower.level);
  const whole: DiagramRow = { level: upper.level, label: lower.label, ...(lower.rich ? { rich: lower.rich } : {}) };
  const up = read(upper);
  let low = read(here === there ? lower : whole);
  if (!here && there) {
    // (a line under an item has no boxes: the lower item's line goes in whole, without its icon, which isn't drawn there)
    const own = read(lower);
    low = there === 'icon' || (there === 'lane' && !own.words) ? own : low;
  } else {
    // the lane or date the lower one's own words name, when the upper one has its own
    const shown = here === there ? lower.parts : { words: whole.label, wordsRich: whole.rich, lane: '', date: '' };
    const kept = here === 'lane' ? up.lane.trim() && low.lane && !shown?.lane.trim() : here === 'date' && up.date.trim() && low.date && !shown?.date.trim();
    if (shown && kept) low = { ...low, words: shown.words, wordsRich: shown.wordsRich };
  }
  const both = labelFromParts([...labelParts(up.words, up.wordsRich), ...labelParts(low.words, low.wordsRich)].filter((p) => p.text));
  return rowWithParts(upper, {
    words: both.label,
    wordsRich: both.rich,
    icon: up.icon ?? low.icon,
    tag: up.words ? up.tag : low.tag,
    lane: up.lane.trim() ? up.lane : low.lane,
    date: up.date.trim() ? up.date : low.date,
    kind: up.kind === 'decision' ? up.kind : low.kind,
  }, layout);
}

// ---------------------------------------------------------------- structures held in items

/**
 * The structures `rows` keep in `layout`, holding `structs` (one for each row): a Block list's
 * sub-item, or an item past a Matrix's four, has no shape to hold one.
 */
export function keptStructures(rows: DiagramRow[], structs: (Contents | null | undefined)[], layout: string): Set<Contents> {
  const eff = rows.map((r, k) => (!r.label.trim() && structs[k]?.atoms.length ? { ...r, label: '[]' } : r));
  const valid = diagramStructureLines({ layout, text: fromRows(eff, layout).text });
  const kept = new Set<Contents>();
  let n = 0;
  eff.forEach((r, k) => {
    if (!('\t'.repeat(Math.max(0, r.level)) + r.label).trim()) return;
    n++;
    const st = structs[k];
    if (st?.atoms.length && valid.has(n)) kept.add(st);
  });
  return kept;
}

/**
 * Whether changing the rows from `before` to `after` loses a structure kept until then (by which
 * are kept, not how many: a change that keeps one in place of another loses one too).
 */
export function losesStructure(before: DiagramRow[], had: (Contents | null | undefined)[], after: DiagramRow[], has: (Contents | null | undefined)[], layout: string): boolean {
  const kept = keptStructures(after, has, layout);
  return [...keptStructures(before, had, layout)].some((st) => !kept.has(st));
}

// ---------------------------------------------------------------- block reordering & mirroring

function cloneRow(r: DiagramRow): DiagramRow {
  return { level: r.level, label: r.label, ...(r.rich ? { rich: r.rich.map((p) => ({ ...p })) } : {}), ...(r.parts ? { parts: r.parts } : {}) };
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
