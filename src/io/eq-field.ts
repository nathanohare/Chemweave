// Word's EQ fields (Insert > Field > Eq), which older documents and many reaction conditions are written with, as the LaTeX of an
// equation here: ECMA-376 Part 1, 17.16.5 (EQ), and Microsoft's "Field codes: Eq (Equation) field".

import { mathText } from '../document/math';
import { fromSymbolFont } from '../richtext';

/** The most levels of switches in one another that are read, and the longest instruction: a real one has a few and a line or two. */
const MAX_LEVELS = 40, MAX_LENGTH = 20_000;

/** The bracket that ends what one of these begins (\bc\{ puts a { before and a } after). */
const CLOSING: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>' };
/** The LaTeX of a bracket after \left and \right; any other character is no bracket. */
const BRACKET: Record<string, string> = { '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}', '<': '\\langle ', '>': '\\rangle ', '|': '|', '‖': '\\Vert ', '/': '/', '⟨': '\\langle ', '⟩': '\\rangle ' };

/** Characters of the text as LaTeX: as they are, upright, as the field shows them in the font of the text. */
// eslint-disable-next-line no-control-regex
const words = (s: string): string => { const t = s.replace(/[\u0000-\u001f\u007f]/g, ''); return !t.trim() ? '' : `\\text{${t.replace(/[\\{}]/g, '\\$&')}}`; };

/** How the text of an instruction looks from a place on, to the next one: raised or lowered, or in the Symbol font, whose letters are Greek ones and signs. */
export interface EqLook { at: number; pos?: 'up' | 'do'; symbol?: boolean }

/** More of an instruction read, from place `at`: its look, where it is another than what is before it has. */
export function eqLook(looks: EqLook[], at: number, pos: EqLook['pos'], symbol = false): void {
  const last = looks[looks.length - 1];
  if (last?.at === at) looks.pop();
  const was = looks[looks.length - 1];
  if (was?.pos !== pos || !!was?.symbol !== symbol) looks.push({ at, ...(pos ? { pos } : {}), ...(symbol ? { symbol } : {}) });
}

/** A switch with its options: \a \al \co2, \b \bc\{ , \s \up 8. */
interface Option { name: string; n: number; ch: string }

/** The looks of a field whose text is raised, lowered as a whole, against that: only what stands out from it. */
export function ownLooks(looks: readonly EqLook[]): readonly EqLook[] {
  const base = looks[0]?.at === 0 ? looks[0].pos : undefined;
  return base ? looks.map(({ pos, ...l }) => (pos && pos !== base ? { ...l, pos } : l)) : looks;
}

/** How raised or lowered a run of an instruction is: by its script, or by its position in points where that is no nudge of the baseline (2 pt or more). */
export const eqPos = (up: boolean | undefined, down: boolean | undefined, raise = 0): EqLook['pos'] => (up ? 'up' : down ? 'do' : raise >= 2 ? 'up' : raise <= -2 ? 'do' : undefined);

/** What of an instruction is no text, whatever font it is in: EQ itself, the switches of any field (\\* MERGEFORMAT), and an equation's own. */
const CODE = /^\s*EQ\s|\\\*\s*(?:"[^"]*"|[^\s\\"()]+)|\\(?:[a-z]+|[\s\S])/gi;
/** An instruction with its Symbol letters, those from `from` to `to`, as the characters they show. */
function symbolText(inst: string, from: number, to: number, code: readonly (readonly [number, number])[], at: { k: number }): string {
  let out = '', i = from;
  // bounded: each pass goes on past one piece of code, or ends
  for (;;) {
    while (at.k < code.length && code[at.k][1] <= i) at.k++; // bounded: past one piece of code each time
    const next = code[at.k], start = Math.min(to, Math.max(i, next?.[0] ?? to)), end = Math.min(to, next?.[1] ?? to);
    out += fromSymbolFont(inst.slice(i, start)) + inst.slice(start, end);
    if (end >= to) return out;
    i = end;
  }
}

/** An EQ field's instruction with the looks of its text in it, for a file that is saved with the instruction in one look: raised and lowered text with \s, a Symbol letter as the character it shows. */
export function withLooks(inst: string, looks: readonly EqLook[]): string {
  if (!looks.length) return inst;
  const own = ownLooks(looks), code = looks.some((l) => l.symbol) ? Array.from(inst.matchAll(CODE), (m) => [m.index, m.index + m[0].length] as const) : [], at = { k: 0 };
  let out = inst.slice(0, own[0].at);
  own.forEach((l, k) => {
    const part = inst.slice(l.at, own[k + 1]?.at);
    const text = l.symbol ? symbolText(inst, l.at, own[k + 1]?.at ?? inst.length, code, at) : part;
    out += l.pos && text.trim() && !/[\\(),;]/.test(text) ? `\\s\\${l.pos}${l.pos === 'up' ? 5 : 3}(${text})` : text;
  });
  return out;
}

/** What an EQ field is not when it can't be read as one. */
class NoEquation extends Error {}

class EqReader {
  private i = 0;
  /** The sign between the arguments of its switches: a semicolon in a field that has one there, as a comma is the decimal sign then (it is so for all of them: \f(1;\b(1,5)) is 1 over 1,5). */
  private readonly sep: ',' | ';';

  constructor(private readonly src: string, private readonly looks: readonly EqLook[]) { this.sep = EqReader.separator(src); }

  /** The look of the place read, the last of `looks` that starts at or before it (the reading only goes on). */
  private near = -1;
  private look(): EqLook | undefined {
    // bounded: each pass goes on past one look
    while (this.near + 1 < this.looks.length && this.looks[this.near + 1].at <= this.i) this.near++;
    return this.looks[this.near];
  }

  /** The LaTeX of all of it. */
  all(from: number): string {
    this.i = from;
    const tex = this.piece('', 0);
    if (this.i < this.src.length) throw new NoEquation();
    return tex;
  }

  /** Text and switches up to the separator or the bracket that ends them (or, with none, the end of the field). */
  private piece(sep: string, level: number): string {
    if (level > MAX_LEVELS) throw new NoEquation();
    const out: string[] = [];
    let text = '', depth = 0;
    let pos: EqLook['pos'];
    const flush = (): void => { const t = words(text); if (t) out.push(pos ? `${pos === 'up' ? '^' : '_'}{${t}}` : t); text = ''; };
    /** A character of the text, `n` characters of the instruction long. */
    const put = (c: string, n: number): void => {
      const look = this.look();
      if (look?.pos !== pos) { flush(); pos = look?.pos; }
      text += look?.symbol ? fromSymbolFont(c) : c;
      this.i += n;
    };
    // bounded: each pass goes on past one character or one switch, or ends
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (c === '\\') {
        const next = this.src[this.i + 1] ?? '';
        if (!/[a-z*]/i.test(next)) { put(next, 2); continue; }
        flush();
        out.push(this.command(level));
        continue;
      }
      if (depth === 0 && sep && (c === sep || c === ')')) break;
      if (c === '(') depth++; else if (c === ')') depth--;
      put(c, 1);
    }
    flush();
    return out.join('');
  }

  private space(): void {
    // bounded: each pass goes on past one space
    while (/\s/.test(this.src[this.i] ?? '')) this.i++;
  }

  /** The options after a switch, up to its opening bracket. */
  private options(): Option[] {
    const out: Option[] = [], one = /\\([a-z]{2})\s*(-?[\d.]+)?/iy;
    for (;;) { // bounded: each pass goes on past one option
      this.space();
      one.lastIndex = this.i;
      const m = one.exec(this.src);
      if (!m) return out;
      this.i += m[0].length;
      const name = m[1].toLowerCase();
      let ch = '';
      if (/^[blrfv]c$/.test(name)) {
        // (the bracket or sign itself, with a backslash before it)
        if (m[2]) this.i -= m[2].length;
        if (this.src[this.i] === '\\') this.i++;
        ch = String.fromCodePoint(this.src.codePointAt(this.i) ?? 32);
        this.i += ch.length;
      }
      out.push({ name, n: Number(m[2]) || 0, ch });
    }
  }

  /** What is in a switch's brackets, between commas, or semicolons where the comma is the decimal sign. */
  private args(level: number): string[] {
    this.space();
    if (this.src[this.i] !== '(') throw new NoEquation();
    const sep = this.sep, out: string[] = [];
    this.i++;
    for (;;) { // bounded: each pass reads one argument, and goes on past the separator after it
      out.push(this.piece(sep, level + 1));
      const c = this.src[this.i++];
      if (c === ')') return out;
      if (c !== sep) throw new NoEquation();
    }
  }

  private static separator(src: string): ',' | ';' {
    // (for each bracket open, whether a switch opened it; `command`: after a switch's name, before its bracket)
    const open: boolean[] = [];
    let command = false;
    for (let k = 0; k < src.length; k++) {
      const c = src[k];
      if (c === '\\') { command = /[a-z]/i.test(src[k + 1] ?? '') || (command && !/[\s*]/.test(src[k + 1] ?? '')); k++; }
      else if (c === '(') { open.push(command); command = false; }
      else if (c === ')') open.pop();
      else if (c === ';' && open[open.length - 1]) return ';';
    }
    return ',';
  }

  /** The switch at a backslash, with what is in its brackets. */
  private command(level: number): string {
    // (\* MERGEFORMAT and other switches of any field show nothing)
    const any = /\\\*\s*(?:"[^"]*"|[^\s\\"()]+)/y;
    any.lastIndex = this.i;
    const general = any.exec(this.src);
    if (general) { this.i += general[0].length; return ''; }
    const name = this.src[this.i + 1].toLowerCase();
    if (!'abdfilorsx'.includes(name) || /[a-z]/i.test(this.src[this.i + 2] ?? '')) throw new NoEquation();
    this.i += 2;
    const opts = this.options(), has = (n: string): Option | undefined => opts.find((o) => o.name === n);
    const args = this.args(level), all = args.join('');
    // (one that takes a single argument shows a comma in it: \b(1,5))
    const one = args.join(words(this.sep));
    switch (name) {
      case 'a': {
        const cols = Math.max(1, Math.min(100, Math.round(has('co')?.n ?? 1))), rows: string[] = [];
        // bounded: cols is at least 1 (above)
        for (let k = 0; k < args.length; k += cols) rows.push(args.slice(k, k + cols).join(' & '));
        return `\\begin{matrix}${rows.join(' \\\\ ')}\\end{matrix}`;
      }
      case 'b': {
        const both = has('bc')?.ch, l = has('lc')?.ch, r = has('rc')?.ch;
        const open = both ?? (l !== undefined || r !== undefined ? l ?? '' : '('), close = both !== undefined ? CLOSING[both] ?? both : r ?? (l !== undefined ? '' : ')');
        const sign = (c: string): string => (Object.hasOwn(BRACKET, c) ? BRACKET[c] : '.');
        const odd = (c: string): string => (sign(c) === '.' ? words(c) : '');
        return `\\left${sign(open)}${odd(open)}${one}${odd(close)}\\right${sign(close)}`;
      }
      // (a gap to the next character: one that goes forward is a space)
      case 'd': return (has('fo')?.n ?? 0) > 0 ? '\\quad ' : '';
      case 'f': if (args.length !== 2) throw new NoEquation(); return `\\frac{${args[0]}}{${args[1]}}`;
      case 'i': {
        if (args.length !== 3) throw new NoEquation();
        const own = (has('fc') ?? has('vc'))?.ch;
        const sign = own !== undefined ? words(own) || '{}' : has('su') ? '\\sum ' : has('pr') ? '\\prod ' : '\\int ';
        return `${sign}${args[0] ? `_{${args[0]}}` : ''}${args[1] ? `^{${args[1]}}` : ''}${args[2]}`;
      }
      case 'l': return args.join('\\text{, }');
      case 'o': return all;
      case 'r':
        if (args.length > 2) throw new NoEquation();
        return args.length === 2 && args[0] ? `\\sqrt[${args[0]}]{${args[1]}}` : `\\sqrt{${all}}`;
      case 's':
        if (args.length > 1) return `\\begin{matrix}${args.join(' \\\\ ')}\\end{matrix}`;
        return !all ? '' : has('up') ? `^{${all}}` : has('do') ? `_{${all}}` : all;
      // a border: a line over or under it as a bar, one beside it as an upright bracket; none given, a whole box
      default: {
        const top = !!has('to'), bottom = !!has('bo'), left = !!has('le'), right = !!has('ri');
        if (top === bottom && bottom === left && left === right) return one && `\\boxed{${one}}`;
        const barred = top ? `\\overline{${one}}` : one, under = bottom ? `\\underline{${barred}}` : barred;
        return left !== right || (left && !top && !bottom) ? `\\left${left ? '|' : '.'}${under}\\right${right ? '|' : '.'}` : under;
      }
    }
  }
}

/** An EQ field's instruction (EQ \f(1,2)), with the looks its text has, as the LaTeX of the equation it shows; '' for any other field, or one that can't be read. */
export function eqFieldTex(inst: string, looks: readonly EqLook[] = []): string {
  const eq = /^\s*EQ\s/i.exec(inst);
  if (!eq || inst.length > MAX_LENGTH) return '';
  try {
    const tex = new EqReader(inst.trimEnd(), ownLooks(looks)).all(eq[0].length).trim();
    if (!mathText(tex)) return '';
    // (a script with nothing before it in the field is that of the text before the field)
    return tex.replace(/^(?=[\^_])/, '{}');
  } catch (e) {
    if (e instanceof NoEquation) return '';
    throw e;
  }
}
