// The label of a general procedure ("A", "2", "2b", "A1.1", "IIa", "A-1"): the one way Import SI reads it in a heading
// and in a sentence that cites it. A label is read whole or not at all, never cut at its point or hyphen ("A-1" is not A).

const DASH = '[-‐‑‒–−]';
/** Capitals, numbers and Roman numerals; a small letter alone too, but "a" and "i" only at the end of a phrase ("general procedure a solution of"). */
const LETTERS = '[IVX]{1,4}[a-d]?|[A-Z]{1,2}\\d{1,2}[a-z]?|[A-Z][a-d]|[A-Z]{1,2}|[b-hj-z](?!\\.\\p{L})|[ai](?=\\*{0,3}\\s*(?:[,.;:)]|$))';
/** (a number before a unit is an amount: "the general procedure, 2 mmol") */
const AMOUNT = '(?!\\s?(?:[mµμn]?mol|[mµμk]?g|[mµμ]?L|equiv|h|min)(?![\\p{L}\\p{N}]))';
const DIGITS = `[1-9]\\d?(?:[A-Za-z]|${AMOUNT})`;
/** ("A–C", several procedures, is read whole as well, so it is not taken for A) */
const TAIL = `(?:(?:\\.|${DASH})\\d{1,2}[a-z]?|${DASH}(?:[IVX]{1,4}|[A-Za-z]))`;
const END = `(?![\\p{L}\\p{N}]|(?:\\.|${DASH})\\p{N})`;
/** A whole label, as a regular expression's source (with the "u" flag). */
export const GP_LABEL_SOURCE = `(?:${LETTERS}|${DIGITS})${TAIL}{0,2}${END}`;

const LABEL_START = new RegExp(`^\\s*${DASH}?\\s*(?:\\((${GP_LABEL_SOURCE})\\)|(${GP_LABEL_SOURCE})\\)?)`, 'u');
/** A number with a letter in parentheses, "Typical procedure (2a)", is a compound's. */
const COMPOUND_ID = /^\d+[a-z]$/;

/** The label at the start of what follows "General Procedure" in a heading, and where it ends; null without one. */
export function labelAtStart(rest: string): { label: string; end: number } | null {
  const m = LABEL_START.exec(rest);
  return !m || (m[1] && COMPOUND_ID.test(m[1])) ? null : { label: m[1] ?? m[2], end: m[0].length };
}

/** A label as it is compared: every kind of hyphen alike. */
const labelKey = (label: string): string => label.replace(new RegExp(DASH, 'gu'), '-');

/** Which of `labels` is `label`: the same one, or the only one that differs in capitals alone; -1 for none. */
export function findLabel(label: string, labels: readonly string[]): number {
  const want = labelKey(label), keys = labels.map(labelKey), same = keys.indexOf(want);
  if (same >= 0) return same;
  const alike = keys.flatMap((k, i) => (k && k.toLowerCase() === want.toLowerCase() ? [i] : []));
  return new Set(alike.map((i) => keys[i])).size === 1 ? alike[0] : -1;
}

/** A place where a text names a general procedure: "General Procedure A", "GP-2", "the general procedure" (label ""). */
export interface GpCitation {
  label: string;
  index: number;
  end: number;
  /** Written as one word with its label: "GPC" may be gel permeation chromatography. */
  glued: boolean;
  /** Said to be someone else's: "a reported general procedure", "the general procedure^{2}". */
  literature: boolean;
  /** Formatting marks opened before the label and not closed after it ("**General Procedure** A"). */
  marks: string;
}

const CITATION = new RegExp(`(?:([Gg](?:eneral|ENERAL)\\s+(?:[Ee](?:xperimental|XPERIMENTAL)\\s+)?[Pp](?:rocedure|ROCEDURE))(s?)|([Gg][Pp])(?!\\p{N}))(?!\\p{L})`, 'gu');
const GLUED = new RegExp(`GP(?=${GP_LABEL_SOURCE})`, 'gu');
const CITED_LABEL = new RegExp(`^(\\*{0,3}\\s*${DASH}?\\s*)(\\*{0,3})(?:\\((${GP_LABEL_SOURCE})\\)|(${GP_LABEL_SOURCE}))`, 'u');
const LITERATURE_BEFORE = /\b(?:reported|published|literature|known)\s+(?:\p{L}+\s+)?\**$/iu;
const LITERATURE_AFTER = /^\**\s*(?:\^\{|(?:of|by|from)\s+\p{Lu}\p{Ll}+|(?:previously\s+)?(?:reported|published)|(?:described|developed)\s+(?:by|in\s+(?:the\s+)?literature))/u;

/** Where a sentence (markup) names a general procedure. A raised or lowered number after it is a reference's, no label. */
export function gpCitations(markup: string): GpCitation[] {
  const starts: { at: number; end: number; name: string; plural: boolean }[] = [];
  for (const m of markup.matchAll(CITATION)) starts.push({ at: m.index, end: m.index + m[0].length, name: m[0], plural: !!m[2] });
  for (const m of markup.matchAll(GLUED)) starts.push({ at: m.index, end: m.index + 2, name: '', plural: false });
  const out: GpCitation[] = [];
  for (const s of starts.sort((a, b) => a.at - b.at)) {
    if (/[\p{L}\p{N}]/u.test(markup[s.at - 1] ?? '')) continue;
    const after = markup.slice(s.end), m = s.plural ? null : CITED_LABEL.exec(after);
    let label = m ? m[3] ?? m[4] : '', end = s.end, marks = '';
    // ("the general procedure (2)": a reference's or a compound's number, unless it is written as a name, "General Procedure (2)")
    if (m?.[3] && (COMPOUND_ID.test(m[3]) || (/^\d/.test(m[3]) && /^g/.test(s.name) && !/P/.test(s.name)))) label = '';
    if (m && label) {
      end = s.end + m[0].length;
      const opened = (m[1].match(/\*+/)?.[0] ?? '') + m[2];
      if (opened && markup.startsWith(opened, end)) end += opened.length;
      else marks = opened;
    }
    out.push({ label, index: s.at, end, glued: !s.name, literature: !label && (LITERATURE_BEFORE.test(markup.slice(Math.max(0, s.at - 40), s.at)) || LITERATURE_AFTER.test(after)), marks });
  }
  return out;
}
