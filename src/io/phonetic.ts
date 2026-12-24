// Phonetic guides: the small text over characters that says how they are read (furigana and ruby in Japanese, pinyin in
// Chinese), as Word's Phonetic Guide makes them. Documents here have none, so a file's text is read without its guides:
// the characters under them are text like any other.

/** Said when phonetic guides are left out of a file opened. */
export const GUIDES_NOTE = 'Phonetic guides (the small text over characters) were left out. The text under them was kept.';
/** Said when a circle or another sign drawn round a character is left out. */
export const ENCLOSED_NOTE = 'Signs drawn round or over characters (Word\'s Enclose Characters) were left out. The characters were kept.';

/**
 * A Word part with each phonetic guide (w:ruby, ECMA-376 Part 1, 17.3.3.25: the guide in w:rt, the text under it in w:rubyBase) taken
 * out of its run: the text's own runs stand in its place, between what the run had before and after it. So whatever reads the
 * part's runs, a field's result or a header's text among them, reads that text and not the guide. Whether it had any.
 */
export function withoutGuides(doc: Document): boolean {
  const guides = Array.from(doc.getElementsByTagNameNS('*', 'ruby')).reverse();
  let any = false;
  // (from the last, so that one in the text of another is out of it before the other is, and what follows several in one run is moved once)
  for (const el of guides) {
    const run = el.parentElement;
    if (!run?.parentNode) continue;
    any = true;
    const inside = Array.from(el.children).filter((c) => c.localName === 'rubyBase').flatMap((c) => Array.from(c.children));
    // (w:rPr comes first in a run)
    const look = run.firstElementChild?.localName === 'rPr' ? run.firstElementChild : null;
    if (run.localName !== 'r') { for (const c of inside) run.insertBefore(c, el); el.remove(); continue; }
    // what the run has after the guide, in a run like it
    const rest = run.cloneNode(false) as Element;
    if (look) rest.appendChild(look.cloneNode(true));
    while (el.nextSibling) rest.appendChild(el.nextSibling);
    const at = run.nextSibling;
    for (const c of inside) {
      // (text with no look of its own has its run's)
      if (look && c.localName === 'r' && c.firstElementChild?.localName !== 'rPr') c.insertBefore(look.cloneNode(true), c.firstChild);
      run.parentNode.insertBefore(c, at);
    }
    if (rest.childElementCount > (look ? 1 : 0)) run.parentNode.insertBefore(rest, at);
    el.remove();
  }
  return any;
}

/**
 * The text of an EQ field that lays characters over one another (Word's field codes, EQ \o), which has no result of its own: Word's
 * Phonetic Guide in older files, EQ \* jc2 \* hps10 \o\ad(\s\up 9(guide),text), and its Enclose Characters, EQ \o\ac(○,1). The last
 * thing laid down is the text; null for any other field, or where that is not plain text.
 */
export function overlaidText(inst: string): { text: string; guide: boolean } | null {
  if (!/^\s*EQ\b/i.test(inst)) return null;
  const start = /\\o\s*(?:\\a[clrd]\s*)*\(/i.exec(inst);
  if (!start) return null;
  // its parts, between commas (or semicolons, where the comma is the decimal sign) outside any other brackets; a backslash before a
  // bracket, comma or backslash makes it an ordinary character
  const parts = [''];
  let depth = 0, i = start.index + start[0].length, closed = false;
  for (; i < inst.length && !closed; i++) {
    const ch = inst[i];
    if (ch === '\\' && /[\\(),;]/.test(inst[i + 1] ?? '')) { parts[parts.length - 1] += ch + inst[++i]; continue; }
    if (ch === ')' && depth === 0) { closed = true; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if ((ch === ',' || ch === ';') && depth === 0) parts.push(''); else parts[parts.length - 1] += ch;
  }
  if (!closed || parts.length < 2) return null;
  const last = parts[parts.length - 1];
  if (/\\[^\\(),;]/.test(last)) return null;
  return { text: last.replace(/\\([\\(),;])/g, '$1'), guide: /\\s\s*\\up/i.test(parts[0]) };
}
