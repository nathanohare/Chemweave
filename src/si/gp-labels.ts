// The label of a general procedure ("A", "2", "2b", "A1.1", "IIa", "A-1"): the one way Import SI reads it in a heading
// and in a sentence that cites it. A label is read whole or not at all, never cut at its point or hyphen ("A-1" is not A).

/**
 * Capitals, numbers and Roman numerals ("IIa"); a small letter alone too, but "a" and "i" only at the end of a phrase or before "was" or "with" ("general
 * procedure a solution of"). A number before a unit is an amount ("the general procedure, 2 mmol"), and "C–H" and "N-Alkylation" are a title's words.
 * Then a prime, or a part after a point or a hyphen, "A1.1", "A-1"; also "A–D", several procedures, which is so not taken for A.
 */
const LABEL = /^(?![CHNOPS][‐‑–−-]\p{L}(?!\p{L})|[NOS][‐‑–−-]\p{L})(?:[IVX]{1,4}[a-d]?|[A-Z]{1,2}\d{1,2}[a-z]?|[A-Z]{1,2}|[b-hj-z](?!\.\p{L})|[ai](?=\*{0,3}\)?\s?(?:[,.;:)]|$|(?:was|were|using|with|from|for|to|in|on|at|by|and)\b))|[1-9]\d?(?:[A-Za-z]|(?!\s?(?:[%°]|(?:[mµμn]?mol|[mµμk]?g|[mµμ]?L|M|eq|equiv|wt|h|hrs?|hours?|min|minutes|days?)(?![\p{L}\p{N}])))))(?:[.‐‑‒–−-]\d{1,2}[a-z]?|[‐‑‒–−-](?:[IVX]{1,4}|[A-Za-z])){0,2}[′'’]?(?![\p{L}\p{N}]|[.‐‑‒–−-]\p{N}|_\{)/u;
/** A number with a letter in parentheses, "Typical procedure (2a)", is a compound's. */
const COMPOUND_ID = /^\d+[a-z]$/;

/** The label at the start of `text`, in parentheses or not, also as "GP1" after the whole name; `end`: where it ends. */
function labelAt(text: string): { label: string; end: number; inParens: boolean } | null {
  const inParens = text.startsWith('('), marks = inParens ? /^\*{0,3}/.exec(text.slice(1, 4))![0] : '';
  const start = (inParens ? 1 : 0) + marks.length, name = /^GP[\s‐‑–-]?(?=[A-Z\d])/.exec(text.slice(start, start + 4))?.[0] ?? '';
  const label = LABEL.exec(text.slice(start + name.length, start + 60))?.[0] ?? '', end = start + name.length + label.length;
  if (!label || (inParens && (!text.startsWith(`${marks})`, end) || (!name && COMPOUND_ID.test(label))))) return null;
  return { label, end: inParens ? end + marks.length + 1 : end, inParens };
}

/** The label at the start of what follows "General Procedure" in a heading, and where it ends; null without one. */
export function labelAtStart(rest: string): { label: string; end: number } | null {
  const start = /^\s*(?:[‐‑‒–—−-]\s*)?/.exec(rest)![0].length, found = labelAt(rest.slice(start));
  if (!found) return null;
  const end = start + found.end;
  return { label: found.label, end: !found.inParens && rest[end] === ')' ? end + 1 : end };   // ("A) Amides")
}

/** The label a heading gives in parentheses, "Synthesis of amides (GP-C)". */
export function labelInside(text: string): { label: string; index: number; end: number } | null {
  for (const m of text.matchAll(/\((?:GP|[Gg]eneral\s[Pp]rocedure)\s?[‐‑–-]?\s?/g)) {
    const at = m.index + m[0].length, found = labelAt(text.slice(at));
    if (found && !found.inParens && text[at + found.end] === ')') return { label: found.label, index: m.index, end: at + found.end + 1 };
  }
  return null;
}

/** A label as it is compared: every kind of hyphen alike. */
const labelKey = (label: string): string => label.replace(/[‐‑‒–−]/g, '-').replace(/[′’]/g, "'");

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

const CITATION = /(general\s+(?:experimental\s+)?procedure)(s?)(?!\p{L})/giu, GP = /GP(?!\p{Ll})|gp(?![\p{L}\p{N}])/gu;
/** What can stand between the name and its label: bold or italic ends or starts, a space, a hyphen. */
const BETWEEN = /^(\*{0,3}\s*(?:[‐‑–-]\s*)?)(\*{0,3})/;
const LITERATURE_BEFORE = /\b(?:reported|published|literature|known)\s(?:\p{L}+\s)?\**$/iu;
const LITERATURE_AFTER = /^\**\s?(?:(?:of|by|(?:reported|published|described|developed)\sby)\s(?!Sections?\b|Schemes?\b|Tables?\b|Figures?\b|Parts?\b|Steps?\b|Methods?\b|General\b)\p{Lu}\p{Ll}+|(?:previously\s)?(?:reported|published|described)\sin\s(?:the\s)?literature|(?:reported|published)\spreviously|previously\s(?:reported|published))/u;

/** Where a sentence (markup) names a general procedure. A raised or lowered number after it is a reference's, no label. */
export function gpCitations(markup: string): GpCitation[] {
  const starts: { at: number; end: number; name: string; plural: boolean }[] = [];
  for (const m of markup.matchAll(CITATION)) starts.push({ at: m.index, end: m.index + m[0].length, name: m[1], plural: !!m[2] });
  for (const m of markup.matchAll(GP)) starts.push({ at: m.index, end: m.index + 2, name: m[0], plural: false });
  const out: GpCitation[] = [];
  for (const s of starts.sort((a, b) => a.at - b.at)) {
    if (/[\p{L}\p{N}]/u.test(markup[s.at - 1] ?? '')) continue;
    if (s.at < (out[out.length - 1]?.end ?? 0)) continue;   // ("General Procedure (GP1)")
    const after = markup.slice(s.end, s.end + 120), between = BETWEEN.exec(after)!, glued = s.name === 'GP' && /^\p{L}/u.test(after);
    const found = s.plural ? null : labelAt(after.slice(between[0].length));
    // ("GPCR", "GPS" name no procedure, nor does "GPC", gel permeation chromatography, without its heading: `glued`)
    if (glued && !found) continue;
    // ("the general procedure (2)": a reference's or a compound's number, unless it is written as a name, "General Procedure (2)")
    const label = found && !(found.inParens && /^\d/.test(found.label) && /^g[a-z\s]+$/.test(s.name)) ? found.label : '';
    let end = s.end, marks = '', name = label;
    if (label) {
      end += between[0].length + found!.end;
      // (the quotation mark that closes ‘General Procedure A’ is no prime)
      if (/[’']$/.test(label) && /[‘']/.test(markup[s.at - 1] ?? '')) { name = label.slice(0, -1); end--; }
      // (the name's own marks end before the label, "**General Procedure** **A**", or open it, "GP**A**")
      const ofName = between[1].match(/\*+/)?.[0] ?? '', opened = between[2] || ofName;
      if (opened && markup.startsWith(opened, end)) { end += opened.length; marks = between[2] ? ofName : ''; } else marks = ofName + between[2];
    }
    out.push({ label: name, index: s.at, end, glued, marks,
      literature: LITERATURE_AFTER.test(markup.slice(end, end + 80)) || (!label && (/^\**\^\{/.test(after) || LITERATURE_BEFORE.test(markup.slice(Math.max(0, s.at - 40), s.at)))) });
  }
  return out;
}
