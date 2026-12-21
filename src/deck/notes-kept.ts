// What PowerPoint's own copy of a slide's speaker notes (NotesKept) holds beyond the notes' text,
// bullets and bold, italic, underlined and struck-through words, which are kept beside the notes
// (notes-look.ts): their color, size, font, highlight and links, and their lines' alignment, level
// and spacing. Review > Compare goes by it, since Accept brings that copy over with the slide.

import { parseNoDoctype } from '../io/xml';
import type { NotesKept } from './deck';
import { notesLookKey, type NotesLook } from './notes-look';

/** What a run says that is no formatting (its language and spelling marks), or is kept beside the notes. */
const RUN_LEFT_OUT = new Set(['lang', 'altLang', 'dirty', 'err', 'smtClean', 'smtId', 'noProof', 'bmk', 'kumimoji', 'b', 'i', 'u', 'strike']);
/** What a paragraph says for its bullet, which the notes' text has. */
const BULLET_ONLY = new Set(['marL', 'indent']);

const kids = (el: Element | null | undefined, name?: string): Element[] => (el ? [...el.children].filter((e) => !name || e.localName === name) : []);

/** How deep a run's or paragraph's formatting is read (a gradient's colors are five deep); past it, only names count. */
const DEEPEST = 32;

/** An element's own say as text: its attributes in order and what it holds, with a kept link by its address ('' when it says nothing). */
function say(el: Element, kept: NotesKept, leave?: ReadonlySet<string>, skip: (k: Element) => boolean = () => false, deep = 0): string {
  const attrs = [...el.attributes].filter((a) => !a.name.startsWith('xmlns') && !leave?.has(a.localName)).map((a) => {
    const rel = /^__REL_(\d+)__$/.exec(a.value);
    const r = rel ? kept.rels[Number(rel[1])] : undefined;
    return `${a.localName}=${r ? r.target ?? r.data ?? '' : a.value}`;
  }).sort();
  const inside = deep >= DEEPEST ? [] : kids(el).filter((k) => k.localName !== 'extLst' && !skip(k)).map((k) => `${k.localName}(${say(k, kept, undefined, undefined, deep + 1)})`);
  return [...attrs, ...inside].join(';');
}

/**
 * The formatting of the notes that only PowerPoint's own copy of them has, as text to compare: '' when
 * there is none, or when that copy is no longer the notes' (they were changed here, so it is not saved back).
 */
export function keptNotesLook(notes: string, kept: NotesKept | undefined, look: NotesLook | undefined): string {
  if (!kept?.xml || kept.text !== notes || (kept.look !== undefined && kept.look !== notesLookKey(notes, look))) return '';
  const d = parseNoDoctype(kept.xml);
  if (d.getElementsByTagName('parsererror').length) return '';
  let any = false;
  const lines = kids(d.documentElement, 'p').map((p) => {
    const pPr = kids(p, 'pPr')[0];
    const bullet = kids(pPr).some((k) => k.localName === 'buChar');
    const para = pPr ? say(pPr, kept, bullet ? BULLET_ONLY : undefined, (k) => bullet && k.localName.startsWith('bu')) : '';
    // (each piece of text by its look, those next to each other with the same look joined: however PowerPoint split them)
    const runs: { look: string; n: number }[] = [];
    for (const r of kids(p)) {
      if (r.localName !== 'r' && r.localName !== 'fld' && r.localName !== 'br') continue;
      const rPr = kids(r, 'rPr')[0];
      const l = rPr ? say(rPr, kept, RUN_LEFT_OUT) : '';
      const n = r.localName === 'br' ? 1 : (kids(r, 't')[0]?.textContent ?? '').length;
      const last = runs[runs.length - 1];
      if (last?.look === l) last.n += n; else runs.push({ look: l, n });
      if (l) any = true;
    }
    if (para) any = true;
    return [para, runs];
  });
  return any ? JSON.stringify(lines) : '';
}
