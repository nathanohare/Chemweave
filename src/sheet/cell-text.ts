// Text in a cell shown as chemistry (the cell's "Chemistry" look): the numbers of C9H8O4 and
// CH2Cl2 lowered, charges and NMR nuclei raised, the d of d6-DMSO in italics. The same rules
// as typing in a caption (src/text/chemtext.ts), applied to the whole text at once; and the m
// and p of Hammett's σm and σp as italic subscripts.

import { typingFormats, notCounts, isFormulaException, WORD_ENDS, CharLook } from '../text/chemtext';
import { SYMBOLS } from '../chem/elements';
import { sureCharges } from '../text/charge-digits';

export interface Piece {
  text: string;
  pos: 'base' | 'sub' | 'sup';
  italic?: boolean;
}

const HILL = /^((?:[A-Z][a-z]?\d*)+)((?:\s\d+)?[+\-−])?$/;
/**
 * An ion whose charge is written with no space before it (Ca2+, Fe3+, SO42-): the last digit is the charge's, not a count. Metals
 * alone, the common oxoanions, halide complexes and oxo cations only: NH4+, NO3- and C8H11N4O2+ end in a count,
 * as do VO2+ (dioxovanadium(V), or VO 2+ with its space) and Ag2+.
 */
const ION = /^((?:Mg|Ca|Sr|Ba|Ra|Be|Zn|Cd|Cu|Ni|Co|Pd|Pt|Fe|Mn|Cr|V|Ti|Pb|Sn|Ru|Rh|Ir|Al|Ga|In|Tl|Bi|Sc|Y|La|Ce|Eu|Gd|Yb|Lu|Au|Hg)(?=[2-4][+])|(?:Zr|Hf|Th|Pr|Nd|Sm|Tb|Dy|Ho|Er|Tm)(?=[2-4][+])|(?:Cr|Mo|W|V|Nb|Ta|Mn|Tc|Re|Os|U|Fe|Ru|Ir)(?=[2-7][+])|(?:SO[34]|AsO[34]|S2O[3-8]|SeO[34]|H?PO[34]|HPO3|CO3|C2O4|SiO[34]|(?:Cr|Mo|W|Mn|Fe)O4|Cr2O7|B4O7|P2O7|BO3|VO4|HAsO4|(?:Cu|Co|Ni|Zn|Fe|Mn|Pd|Pt|Hg|Cd)Cl4|(?:Pt|Pd|Ir|Re)Cl6|(?:Si|Ti|Ge|Zr)F6)(?=[2-4][-−])|(?:UO2|TiO|ZrO|Hg2)(?=2[+])|Sb(?=[35][+]))([2-7][+\-−])$/;
/** Such an ion's formula, the size of its charge and its sign: Ca2+ as Ca, 2 and +. Null for any other text. */
export function writtenIon(text: string): { body: string; size: string; sign: string } | null {
  const m = ION.exec(text);
  return m && { body: m[1], size: m[2].slice(0, -1), sign: m[2].slice(-1) };
}
const ELEMENT = new Set(SYMBOLS.filter(Boolean));
/** Every capital letter of a Hill formula starts an element symbol (Q1 isn't a formula). */
const allElements = (f: string) => (f.match(/[A-Z][a-z]?/g) ?? []).every((e) => ELEMENT.has(e));

/**
 * How far back before a word its chemistry depends on the text: a formula is at most 100
 * characters, ends at most 30 before the word that shows it to be a gas ("N2 (1 atm)"), and
 * whether it is the gas looks 50 characters before it ("under an atmosphere of N2").
 */
const REACH = 200;

/**
 * SMILES with a ring (C1CCNCC1, O=C1CCCC1): one word with a lone digit 1 after an atom. A formula
 * never writes a count of 1, so its ring digits aren't counts to lower.
 */
const RING_SMILES = /^(?=.*[A-Za-z\]%]1(?!\d))[A-Za-z0-9@+\-[\]()=#$/\\%.:*]+$/;

/** Text on one line, as turned text and text that doesn't wrap are: a space for each line break, Windows's two characters and a carriage return alone (_x000D_ in an Excel file) too. */
export const turnedLine = (text: string): string => text.replace(/\r\n?|\n/g, ' ');

/** Text with each line break as one \n: Windows's two characters and a carriage return alone too. */
export const oneBreaks = (text: string): string => text.replace(/\r\n?/g, '\n');

/** The pieces of a text that `len` of its characters from `from` on are in, cut to them. */
export function cutPieces<P extends { text: string }>(pieces: readonly P[], from: number, len: number): P[] {
  const out: P[] = [];
  let at = 0;
  for (const p of pieces) {
    const text = p.text.slice(Math.max(0, from - at), Math.max(0, from + len - at));
    if (text) out.push({ ...p, text });
    at += p.text.length;
    if (at >= from + len) break;
  }
  return out;
}

/** The text split into pieces that sit on the line, below it or above it. */
export function chemPieces(text: string): Piece[] {
  if (RING_SMILES.test(text)) return text ? [{ text, pos: 'base' }] : [];
  const looks: CharLook[] = Array.from({ length: text.length }, () => ({ pos: 'base' as const, italic: false }));
  const hill = ION.exec(text) ?? HILL.exec(text);
  if (hill && allElements(hill[1]) && !isFormulaException(text)) {
    // a formula as the FORMULA function writes it, charge and all
    // (the 2 of Cr2O72- is its charge's, and the 31 of NO31- may be: those of the second kind stay on the line, sign and all)
    const charge = notCounts(text), unsure = charge.size > 0 && !sureCharges(text).size;
    for (let i = 0; i < hill[1].length; i++) if (/\d/.test(text[i])) looks[i].pos = !charge.has(i) ? 'sub' : unsure ? 'base' : 'sup';
    if (!unsure) for (let i = hill[1].length; i < text.length; i++) looks[i].pos = 'sup';
  } else {
    for (let end = 1; end <= text.length; end++) {
      if (end < text.length && !WORD_ENDS.includes(text[end])) continue;
      // each word end is looked at in the text just before it (a long paragraph read from the
      // start at every word took seconds)
      let word = end;
      while (word > 0 && end - word < 1000 && !/\s/.test(text[word - 1])) word--;
      const from = Math.max(0, word - REACH);
      const part = from ? text.slice(from, end + 1) : text;
      for (const e of typingFormats(part, end - from, (i) => looks[from + i] ?? { pos: 'base', italic: false })) {
        for (let i = from + e.start; i < from + e.end; i++) {
          if (!looks[i]) continue;
          if (e.pos) looks[i].pos = e.pos;
          if (e.italic !== undefined) looks[i].italic = e.italic;
        }
      }
    }
  }
  // Hammett constants: the m, p (σp⁻, σp⁺), o, I and R after σ are italic subscripts (σm, σp)
  for (const m of text.matchAll(/σ([mpoIR])(?![A-Za-z])/g)) looks[m.index! + 1] = { pos: 'sub', italic: true };
  const out: Piece[] = [];
  for (let i = 0; i < text.length; i++) {
    const l = looks[i];
    const last = out[out.length - 1];
    if (last && last.pos === l.pos && !!last.italic === l.italic) last.text += text[i];
    else out.push({ text: text[i], pos: l.pos, ...(l.italic ? { italic: true } : {}) });
  }
  return out;
}

const seen = new Map<string, boolean>();

/** One letter or element and a number (Q1, B2, C3): a label or a cell's name more often than a formula. */
const LABEL = /^[A-Z][a-z]?\d+$/;

/**
 * Is a cell shown as chemistry: when its look says so (the C₉H₈ button), or, left unset and the
 * workbook spots formulas in typed text (`auto`, Workbook.autoChem), when it holds text with a
 * formula in it (Pd(PPh3)4, 1H NMR), as a caption would show it. A cell the button turned off
 * (false), numbers, and labels like Q1 stay plain, and so does one with its own raised or lowered text (`runs`).
 */
export function showsChem(chem: boolean | undefined, v: unknown, auto = true, runs?: readonly { pos?: string }[]): boolean {
  if (chem !== undefined) return chem;
  // (a cell with a raised or lowered run of its own, as a file wrote it (x²), has its text as it is: formulas in it are not
  // formatted over it. `runs` are the cell's while they still fit its text, runsOf, so typing new text brings automatic back)
  if (runs?.some((r) => r.pos && r.pos !== 'base')) return false;
  if (!auto || typeof v !== 'string' || !/[A-Za-z]/.test(v) || LABEL.test(v)) return false;
  let got = seen.get(v);
  if (got === undefined) {
    got = chemPieces(v).some((p) => p.pos !== 'base');
    if (seen.size > 5000) seen.clear();
    seen.set(v, got);
  }
  return got;
}

