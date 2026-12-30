// Equations (Insert > Equation, as in Word). An equation is typed as a line of LaTeX, the way
// most scientists already write maths (\frac{a}{b}, x^2, k_{obs}, \sqrt{x}, \alpha, \Delta G^\ddagger,
// \xrightarrow{h\nu}), and shown laid out as maths: fractions stacked, scripts raised and lowered,
// letters in italic and numbers, functions and units upright (the ISO convention Word follows).
// It sits in the text as one character. In Word files it is saved as Word's own equation
// (Office Math, OMML), so it stays editable there, and Word's equations open here as LaTeX.
//
// Only a subset of LaTeX is understood: what equations in chemistry papers use. Anything else is
// shown as it was typed, so nothing is lost.

import { xmlChars } from '../io/xml';
import type { Measure } from '../text/layout';
import { pushAll } from '../io/min-max';

// ---------------------------------------------------------------- the equation as a tree

export type MathNode =
  | { t: 'row'; kids: MathNode[] }
  /** A character or word. `it`: a variable (italic); `up`: upright (numbers, functions, Greek capitals); `op`: an operator or relation, with space round it; `text`: words. */
  | { t: 'sym'; s: string; style: 'it' | 'up' | 'op' | 'text' }
  | { t: 'frac'; num: MathNode; den: MathNode }
  | { t: 'scr'; base: MathNode; sub?: MathNode; sup?: MathNode }
  | { t: 'sqrt'; body: MathNode; index?: MathNode }
  /** Brackets that grow to fit what is inside them (\left( … \right)). '' for none. */
  | { t: 'delim'; open: string; close: string; body: MathNode }
  /** A big operator (∑, ∏, ∫) with its limits. */
  | { t: 'big'; op: string; sub?: MathNode; sup?: MathNode }
  /** A mark over something (a bar, hat, arrow, dot or tilde), a bar under it, or a box round it. */
  | { t: 'acc'; mark: Accent; body: MathNode }
  /** Something with a smaller thing over or under it (\overset, \underset). */
  | { t: 'over'; body: MathNode; over?: MathNode; under?: MathNode }
  /** A reaction or long arrow with conditions over (and under) it (\xrightarrow[under]{over}). */
  | { t: 'arrow'; ch: string; over?: MathNode; under?: MathNode }
  /** Space (in ems). */
  | { t: 'space'; em: number }
  /** A matrix (\begin{matrix} a & b \\ c & d \end{matrix}): its rows of entries. */
  | { t: 'matrix'; rows: MathNode[][] };

export type Accent = 'box' | 'bar' | 'under' | 'hat' | 'vec' | 'dot' | 'ddot' | 'tilde';

/** Named symbols: Greek letters, operators, relations and arrows. */
const SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ',
  varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  infty: '∞', partial: '∂', nabla: '∇', hbar: 'ℏ', ell: 'ℓ', AA: 'Å', degree: '°', circ: '∘', prime: '′', ddagger: '‡', dagger: '†',
  ldots: '…', cdots: '⋯', angle: '∠', emptyset: '∅', bullet: '•', ominus: '⊖', oplus: '⊕',
};
const OPERATORS: Record<string, string> = {
  times: '×', cdot: '⋅', pm: '±', mp: '∓', div: '÷', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈',
  sim: '∼', simeq: '≃', equiv: '≡', propto: '∝', ll: '≪', gg: '≫', in: '∈', cdotp: '⋅', ast: '∗',
  rightarrow: '→', to: '→', leftarrow: '←', leftrightarrow: '↔', rightleftharpoons: '⇌', leftrightharpoons: '⇋',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', longrightarrow: '⟶', uparrow: '↑', downarrow: '↓', mapsto: '↦',
};
/** The character a named symbol, operator or arrow stands for (alpha: α), for LaTeX outside an equation (a reference's title). */
export const mathSymbol = (name: string): string | undefined => (Object.hasOwn(SYMBOLS, name) ? SYMBOLS[name] : Object.hasOwn(OPERATORS, name) ? OPERATORS[name] : undefined);
const BIG: Record<string, string> = { sum: '∑', prod: '∏', int: '∫', iint: '∬', oint: '∮' };
const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'arcsin', 'arccos', 'arctan', 'ln', 'log', 'lg', 'exp', 'lim', 'max', 'min', 'det', 'deg', 'arg', 'dim', 'gcd', 'Pr']);
const ACCENTS: Record<string, Accent> = { bar: 'bar', overline: 'bar', underline: 'under', underbar: 'under', hat: 'hat', widehat: 'hat', vec: 'vec', overrightarrow: 'vec', dot: 'dot', ddot: 'ddot', tilde: 'tilde', widetilde: 'tilde', boxed: 'box' };
const SPACES: Record<string, number> = { ',': 3 / 18, ':': 4 / 18, '>': 4 / 18, ';': 5 / 18, '!': -3 / 18, quad: 1, qquad: 2, ' ': 0.25 };
/** The brackets named after \left and \right, and on their own (\lfloor x \rfloor, at the text's size). */
const BRACKETS: Record<string, string> = {
  '{': '{', '}': '}', '|': '‖', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', vert: '|', lvert: '|', rvert: '|', Vert: '‖', lVert: '‖', rVert: '‖',
  lbrack: '[', rbrack: ']', lbrace: '{', rbrace: '}', backslash: '\\', uparrow: '↑', downarrow: '↓',
};
/** Each bracket's LaTeX, the first name above for it (( ) [ ] | / are themselves). */
const BRACKET_OF = new Map(Object.entries(BRACKETS).filter(([, v]) => !'[]|'.includes(v)).reverse().map(([k, v]) => [v, /^[a-z]/i.test(k) ? `\\${k} ` : `\\${k}`]));
const LONG_ARROWS: Record<string, string> = { xrightarrow: '→', xleftarrow: '←', xrightleftharpoons: '⇌', xleftrightarrow: '↔', xLeftrightarrow: '⇔', xRightarrow: '⇒' };
/** Letters set in italic by themselves: Latin and lowercase Greek (and ℓ and ℏ). */
const ITALIC_CHARS = /[A-Za-zα-ωϵϑϖϱςϕℓℏ]/;
/** Characters that are operators or relations when typed as they are. */
const OP_CHARS = new Set([...'+−-=<>×÷±∓⋅≤≥≠≈∼≡∝→←↔⇌⇋⇒⇐⇔⟶↑↓∈∗']);
const UPRIGHT_CHARS = /[0-9.ΓΔΘΛΞΠΣΥΦΨΩ∞∂∇°′‡†…⋯∠∅()[\]{}|,;:!?'/%@&]/;

/** All the names understood after a backslash (for the help in the equation box). */
export const MATH_NAMES = [...Object.keys(SYMBOLS), ...Object.keys(OPERATORS), ...Object.keys(BIG), ...FUNCTIONS, ...Object.keys(ACCENTS), ...Object.keys(LONG_ARROWS), 'frac', 'dfrac', 'tfrac', 'sqrt', 'left', 'right', 'text', 'mathrm', 'mathit', 'overset', 'underset', 'quad', 'qquad', 'begin', 'end'];

/** The commands whose braced argument is typed text, not math. */
const RAW_ARGS = new Set(['text', 'textrm', 'mbox', 'textbf', 'mathit']);

/** The matrix environments, with the brackets round each (none for matrix). */
const MATRIX_ENVS: Record<string, [string, string] | null> = { matrix: null, pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''] };

// ---------------------------------------------------------------- reading LaTeX

type Tok = { k: 'cmd'; v: string } | { k: 'ch'; v: string } | { k: 'open' } | { k: 'close' } | { k: '^' } | { k: '_' } | { k: 'lbr' } | { k: 'rbr' };

function tokens(src: string): Tok[] {
  const out: Tok[] = [];
  const n = src.length;
  for (let i = 0; i < n;) {
    const cp = src.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    if (cp === 92) {
      i += 1;
      if (i < n) {
        let j = i;
        while (j < n) {
          const b = src.charCodeAt(j);
          if ((b >= 65 && b <= 90) || (b >= 97 && b <= 122)) j++;
          else break;
        }
        if (j > i) { out.push({ k: 'cmd', v: src.slice(i, j) }); i = j; }
        else {
          const next = src.codePointAt(i)!;
          const ns = next > 0xffff ? 2 : 1;
          out.push({ k: 'cmd', v: src.slice(i, i + ns) });
          i += ns;
        }
      }
      continue;
    }
    if (cp === 123) out.push({ k: 'open' });
    else if (cp === 125) out.push({ k: 'close' });
    else if (cp === 94) out.push({ k: '^' });
    else if (cp === 95) out.push({ k: '_' });
    else if (cp === 91) out.push({ k: 'lbr' });
    else if (cp === 93) out.push({ k: 'rbr' });
    else out.push({ k: 'ch', v: src.slice(i, i + step) });
    i += step;
  }
  return out;
}

/**
 * The most groups and arguments typed or pasted LaTeX is read through, one inside another (as
 * MAX_MATH_NESTING for an equation read from a file, counting a group and the argument it is in
 * each). Deeper, the rest of a group is shown as its text: reading goes through the levels by
 * calling itself, so thousands of nested braces or \hat\hat… would overflow the stack.
 */
const MAX_TEX_LEVELS = 2 * 120;

/** A token as \text shows it, a one-character command (\% or \{) as its character (braces are not asked for here: the callers write them). */
function tokText(t: Tok): string {
  return t.k === 'cmd' ? (t.v.length === 1 ? t.v : `\\${t.v}`) : t.k === 'ch' ? t.v : t.k === '^' ? '^' : t.k === '_' ? '_' : t.k === 'lbr' ? '[' : t.k === 'rbr' ? ']' : t.k === 'open' ? '{' : '}';
}

/** A token as it was typed, every command with its backslash: a row break \\ stays \\, \{ stays \{ (LaTeX too deep to be read, shown as its text). */
function tokSource(t: Tok): string {
  return t.k === 'cmd' ? `\\${t.v}` : tokText(t);
}

class Reader {
  i = 0;
  /** The groups and arguments being read, one inside another. */
  private level = 0;
  /** How many levels each node read here goes down (1 for one with nothing inside it): heightOf. */
  private heights = new WeakMap<object, number>();
  constructor(private toks: Tok[]) {}

  /**
   * How many levels a node read here goes down, worked out without calling itself and kept, so each
   * node is measured once: scripts put on a group whose own scripts are stacked go deeper than the
   * levels being read (outside review of PR #1310).
   */
  private heightOf(node: MathNode): number {
    const known = this.heights.get(node);
    if (known !== undefined) return known;
    const kidsOf = (x: object): object[] => Object.values(x).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v): v is object => !!v && typeof v === 'object');
    const stack: [object, boolean][] = [[node, false]];
    while (stack.length) {
      const [x, done] = stack.pop()!;
      if (this.heights.has(x)) continue;
      const kids = kidsOf(x);
      if (done) { this.heights.set(x, 1 + kids.reduce((m, k) => Math.max(m, this.heights.get(k) ?? 0), 0)); continue; }
      stack.push([x, true]);
      for (const k of kids) if (!this.heights.has(k)) stack.push([k, false]);
    }
    return this.heights.get(node)!;
  }
  peek(): Tok | undefined { return this.toks[this.i]; }

  /** Whether the tokens from `j` name a matrix environment: spaces, then {matrix} or another of MATRIX_ENVS. */
  private matrixEnvAt(j: number): boolean {
    while (this.toks[j]?.k === 'ch' && /\s/.test((this.toks[j] as { v: string }).v)) j++;
    if (this.toks[j]?.k !== 'open') return false;
    // (a name no longer than the longest there is, with spaces round it: never a scan of the rest of the text for each \begin)
    let name = '';
    for (j++; j < this.toks.length && this.toks[j].k !== 'close'; j++) { name += tokText(this.toks[j]); if (name.length > 32) return false; }
    return Object.hasOwn(MATRIX_ENVS, name.trim());
  }

  /**
   * At a \begin of a matrix, the whole matrix as its text, to the \end that ends it (each \begin
   * inside it, of a matrix or of another environment, counted with its own \end), its name with it; or to a
   * brace that closes the group round it. Null, nothing read, anywhere else. Text past the levels
   * read is read so: the matrix's & and \\ are never taken as the row breaks of one round it.
   */
  private matrixAsText(): string | null {
    const t = this.toks[this.i];
    if (t?.k !== 'cmd' || t.v !== 'begin' || !this.matrixEnvAt(this.i + 1)) return null;
    let open = 0, depth = 0, s = '';
    while (this.i < this.toks.length) {
      const x = this.toks[this.i];
      if (x.k === 'close' && depth === 0) break;
      this.i++;
      s += tokSource(x);
      if (x.k === 'open') depth++;
      else if (x.k === 'close') depth--;
      // (every environment's \begin with its \end, a matrix's or another's, \begin{array} in it:
      // an \end{array} is not the \end of the matrix round it)
      else if (x.k === 'cmd' && x.v === 'begin') open++;
      else if (x.k === 'cmd' && x.v === 'end' && --open === 0) {
        // (its name, after any spaces)
        while (this.peek()?.k === 'ch' && /\s/.test((this.peek() as { v: string }).v)) s += tokSource(this.toks[this.i++]);
        if (this.peek()?.k === 'open') s += `{${this.rawGroup(true)}}`;
        break;
      }
    }
    return s;
  }

  /** The rest of a group as its text, up to (not taking) the brace that closes it, or `stop`. */
  private restAsText(stop?: (t: Tok) => boolean): MathNode {
    let depth = 0, s = '';
    while (this.i < this.toks.length) {
      const t = this.toks[this.i];
      if (depth === 0 && (t.k === 'close' || stop?.(t))) break;
      // (a matrix in it is text to its own \end, & and \\ in it too)
      const m = this.matrixAsText();
      if (m !== null) { s += m; continue; }
      this.i++;
      if (t.k === 'open') { depth++; s += '{'; continue; }
      if (t.k === 'close') { depth--; s += '}'; continue; }
      s += tokSource(t);
    }
    return { t: 'sym', s, style: 'text' };
  }

  /** Read until a closing brace (or `stop`), or the end. */
  row(stop?: (t: Tok) => boolean): MathNode {
    if (this.level >= MAX_TEX_LEVELS) return this.restAsText(stop);
    this.level++;
    try { return this.rowAt(stop); } finally { this.level--; }
  }

  private rowAt(stop?: (t: Tok) => boolean): MathNode {
    const kids: MathNode[] = [];
    while (this.i < this.toks.length) {
      const t = this.toks[this.i];
      if (t.k === 'close' || stop?.(t)) break;
      if (t.k === '^' || t.k === '_') {
        this.i++;
        const arg = this.arg();
        const last = kids.pop();
        if (last?.t === 'big') { kids.push({ ...last, [t.k === '^' ? 'sup' : 'sub']: arg }); continue; }
        const fills = last?.t === 'scr' && !(t.k === '^' ? last.sup : last.sub);
        // (x^a^a^a… puts each script on the one before it: past the levels left, counting how deep what
        // it goes on already goes (a group whose own scripts are stacked), the rest are text beside it)
        if (!fills && last && this.level + this.heightOf(last) >= MAX_TEX_LEVELS) {
          kids.push(last, { t: 'sym', s: t.k, style: 'text' }, arg);
          continue;
        }
        const s: Extract<MathNode, { t: 'scr' }> = fills ? (last as Extract<MathNode, { t: 'scr' }>) : { t: 'scr', base: last ?? { t: 'row', kids: [] } };
        kids.push({ ...s, [t.k === '^' ? 'sup' : 'sub']: arg });
        continue;
      }
      const a = this.atom();
      if (a) kids.push(a);
    }
    return joinNumbers(kids);
  }

  /** One argument: a braced group, or the next single thing. */
  arg(): MathNode {
    if (this.level >= MAX_TEX_LEVELS) {
      const t = this.peek();
      if (t?.k === 'open') return { t: 'sym', s: this.rawGroup(true), style: 'text' };
      return t?.k === 'close' ? { t: 'row', kids: [] } : this.restOne();
    }
    this.level++;
    try { return this.argAt(); } finally { this.level--; }
  }

  /** The next single thing as its text (too deep to be read as LaTeX). */
  private restOne(): MathNode {
    const m = this.matrixAsText();
    if (m !== null) return { t: 'sym', s: m, style: 'text' };
    const t = this.toks[this.i++];
    return { t: 'sym', s: t ? tokSource(t) : '', style: 'text' };
  }

  private argAt(): MathNode {
    // (spaces before it are nothing, as in TeX: \frac {a} {b})
    while (this.peek()?.k === 'ch' && /\s/.test((this.peek() as { v: string }).v)) this.i++;
    const t = this.peek();
    if (!t) return { t: 'row', kids: [] };
    if (t.k === 'open') {
      this.i++;
      const r = this.row();
      if (this.peek()?.k === 'close') this.i++;
      return r;
    }
    return this.atom() ?? { t: 'row', kids: [] };
  }

  /** A matrix's rows of entries, to its \end (which is read). */
  matrixRows(): MathNode[][] {
    const rows: MathNode[][] = [];
    let cur: MathNode[] = [];
    for (;;) {
      cur.push(this.row((t) => (t.k === 'ch' && t.v === '&') || (t.k === 'cmd' && (t.v === '\\' || t.v === 'end' || t.v === 'right'))));
      const t = this.peek();
      if (!t || t.k === 'close' || (t.k === 'cmd' && t.v === 'right')) break;
      this.i++;
      if (t.k === 'ch') continue;
      // (its name, after any spaces)
      if (t.k === 'cmd' && t.v === 'end') { while (this.peek()?.k === 'ch' && /\s/.test((this.peek() as { v: string }).v)) this.i++; if (this.peek()?.k === 'open') this.rawGroup(); break; }
      rows.push(cur);
      cur = [];
    }
    // (a row break before \end ends the last row: no empty row after it)
    const blank = (n: MathNode) => n.t === 'row' && !n.kids.length;
    if (!(cur.length === 1 && blank(cur[0]) && rows.length)) rows.push(cur);
    return rows;
  }

  /** An optional [argument]. */
  optional(): MathNode | undefined {
    // (spaces before it are nothing, as in TeX: \sqrt [3]{x}; with no [ after them they stay where they were)
    const from = this.i;
    while (this.peek()?.k === 'ch' && /\s/.test((this.peek() as { v: string }).v)) this.i++;
    if (this.peek()?.k !== 'lbr') { this.i = from; return undefined; }
    this.i++;
    const r = this.row((t) => t.k === 'rbr');
    if (this.peek()?.k === 'rbr') this.i++;
    return r;
  }

  /** The raw text of a braced group (for \text); `source`: as it was typed, every command with its backslash (LaTeX too deep to be read). */
  rawGroup(source = false): string {
    if (this.peek()?.k !== 'open') { const a = this.peek(); this.i++; return a && 'v' in a ? a.v : ''; }
    this.i++;
    let depth = 1, s = '';
    while (this.i < this.toks.length) {
      const t = this.toks[this.i++];
      if (t.k === 'open') { depth++; s += '{'; continue; }
      if (t.k === 'close') { if (--depth === 0) break; s += '}'; continue; }
      s += source ? tokSource(t) : tokText(t);
    }
    return s;
  }

  atom(): MathNode | null {
    const t = this.toks[this.i++];
    if (!t) return null;
    switch (t.k) {
      case 'open': {
        const r = this.row();
        if (this.peek()?.k === 'close') this.i++;
        // {-} is a plain dash (a bond, Ar{-}Ar), not a minus with space round it
        return r.t === 'sym' && r.style === 'op' ? { ...r, style: 'up' } : r;
      }
      case 'close': return null;
      case 'lbr': return { t: 'sym', s: '[', style: 'up' };
      case 'rbr': return { t: 'sym', s: ']', style: 'up' };
      case 'ch': return charNode(t.v);
      case 'cmd': return this.command(t.v);
      default: return null;
    }
  }

  command(name: string): MathNode {
    // (own names only: \toString or \constructor is an unknown command, not a property every object has)
    if (Object.hasOwn(SPACES, name)) return { t: 'space', em: SPACES[name] };
    if (name === '{' || name === '}' || name === '%' || name === '$' || name === '#' || name === '&' || name === '_' || name === '|') return { t: 'sym', s: name === '|' ? '‖' : name, style: 'up' };
    if (name === '\\') return { t: 'space', em: 1 };
    if (Object.hasOwn(SYMBOLS, name)) { const s = SYMBOLS[name]; return { t: 'sym', s, style: ITALIC_CHARS.test(s) ? 'it' : 'up' }; }
    if (Object.hasOwn(OPERATORS, name)) return { t: 'sym', s: OPERATORS[name], style: 'op' };
    if (Object.hasOwn(BIG, name)) return { t: 'big', op: BIG[name] };
    if (Object.hasOwn(BRACKETS, name)) return { t: 'sym', s: BRACKETS[name], style: 'up' };
    if (FUNCTIONS.has(name)) return { t: 'sym', s: name, style: 'up' };
    if (Object.hasOwn(ACCENTS, name)) return { t: 'acc', mark: ACCENTS[name], body: this.arg() };
    if (Object.hasOwn(LONG_ARROWS, name)) { const under = this.optional(); return { t: 'arrow', ch: LONG_ARROWS[name], over: this.arg(), under }; }
    // a matrix: its entries split by & and its rows by \\, to \end
    if (name === 'begin' || name === 'end') {
      const at = this.i;
      while (this.peek()?.k === 'ch' && /\s/.test((this.peek() as { v: string }).v)) this.i++;
      const env = this.peek()?.k === 'open' ? this.rawGroup().trim() : '';
      if (Object.prototype.hasOwnProperty.call(MATRIX_ENVS, env)) {
        // (an \end with no \begin: nothing)
        if (name === 'end') return { t: 'row', kids: [] };
        const br = MATRIX_ENVS[env];
        const node: MathNode = { t: 'matrix', rows: this.matrixRows() };
        return br ? { t: 'delim', open: br[0], close: br[1], body: node } : node;
      }
      // (another environment: as it was typed)
      this.i = at;
    }
    switch (name) {
      case 'frac': case 'dfrac': case 'tfrac': { const num = this.arg(); return { t: 'frac', num, den: this.arg() }; }
      case 'sqrt': { const index = this.optional(); return { t: 'sqrt', body: this.arg(), index }; }
      case 'mathrm': case 'operatorname': case 'mathbf': return upright(this.arg());
      case 'text': case 'textrm': case 'mbox': case 'textbf': return { t: 'sym', s: this.rawGroup(), style: 'text' };
      case 'mathit': return { t: 'sym', s: this.rawGroup(), style: 'it' };
      case 'overset': { const over = this.arg(); return { t: 'over', body: this.arg(), over }; }
      case 'underset': { const under = this.arg(); return { t: 'over', body: this.arg(), under }; }
      case 'left': {
        const open = this.delimiter();
        const body = this.row((x) => x.k === 'cmd' && x.v === 'right');
        let close = '';
        if (this.peek()?.k === 'cmd') { this.i++; close = this.delimiter(); }
        // (a bracket that is not known is no bracket: its name is shown as typed)
        const isName = (s: string) => s.length > 1 && s[0] === '\\';
        const typed = (s: string): MathNode[] => (isName(s) ? [{ t: 'sym', s, style: 'up' }] : []);
        if (!isName(open) && !isName(close)) return { t: 'delim', open, close, body };
        return { t: 'delim', open: isName(open) ? '' : open, close: isName(close) ? '' : close, body: { t: 'row', kids: [...typed(open), body, ...typed(close)] } };
      }
      case 'right': return { t: 'row', kids: [] };
      // unknown: shown as typed
      default: return { t: 'sym', s: `\\${name}`, style: 'up' };
    }
  }

  /** The bracket after \left or \right ('.' for none), or a name that is no bracket's with its backslash. */
  delimiter(): string {
    // (spaces before it are nothing, as in TeX: \left ( x \right ))
    while (this.peek()?.k === 'ch' && /\s/.test((this.peek() as { v: string }).v)) this.i++;
    const t = this.toks[this.i++];
    if (!t) return '';
    if (t.k === 'lbr') return '[';
    if (t.k === 'rbr') return ']';
    if (t.k === 'ch') return t.v === '.' ? '' : t.v === '<' ? '⟨' : t.v === '>' ? '⟩' : t.v;
    if (t.k === 'cmd') return Object.hasOwn(BRACKETS, t.v) ? BRACKETS[t.v] : `\\${t.v}`;
    return '';
  }
}

function charNode(c: string): MathNode | null {
  if (/\s/.test(c)) return null;
  if (c === '-') return { t: 'sym', s: '−', style: 'op' };
  if (c === '*') return { t: 'sym', s: '∗', style: 'op' };
  if (c === "'") return { t: 'sym', s: '′', style: 'up' };
  if (OP_CHARS.has(c)) return { t: 'sym', s: c, style: 'op' };
  if (UPRIGHT_CHARS.test(c)) return { t: 'sym', s: c, style: 'up' };
  return { t: 'sym', s: c, style: /[A-Za-zα-ω]/.test(c) ? 'it' : 'up' };
}

/** Everything in italic made upright (\mathrm), letters next to each other joined into one word. */
function upright(n: MathNode): MathNode {
  switch (n.t) {
    case 'sym': return n.style === 'it' ? { ...n, style: 'up' } : n;
    case 'row': {
      const kids: MathNode[] = [];
      for (const k of n.kids.map(upright)) {
        const last = kids[kids.length - 1];
        if (k.t === 'sym' && k.style === 'up' && last?.t === 'sym' && last.style === 'up' && /^[A-Za-z]+$/.test(k.s) && /^[A-Za-z]+$/.test(last.s)) kids[kids.length - 1] = { ...last, s: last.s + k.s };
        else kids.push(k);
      }
      return kids.length === 1 ? kids[0] : { t: 'row', kids };
    }
    case 'scr': return { ...n, base: upright(n.base), sub: n.sub && upright(n.sub), sup: n.sup && upright(n.sup) };
    case 'frac': return { ...n, num: upright(n.num), den: upright(n.den) };
    case 'delim': case 'sqrt': case 'acc': return { ...n, body: upright(n.body) };
    case 'over': return { ...n, body: upright(n.body), over: n.over && upright(n.over), under: n.under && upright(n.under) };
    case 'matrix': return { ...n, rows: n.rows.map((r) => r.map(upright)) };
    default: return n;
  }
}

/** Digits next to each other are one number (so 1.25 keeps together). */
function joinNumbers(kids: MathNode[]): MathNode {
  const out: MathNode[] = [];
  // (the number being made, its pieces joined once it ends: joined at each digit, and tested again
  // each time, a run of 100,000 digits took time growing with the square of its length)
  let digits: string[] = [];
  const end = () => {
    const last = out[out.length - 1];
    if (digits.length > 1 && last?.t === 'sym') out[out.length - 1] = { ...last, s: digits.join('') };
    digits = [];
  };
  for (const k of kids) {
    const num = k.t === 'sym' && /^[0-9.]+$/.test(k.s);
    if (num && digits.length) { digits.push(k.s); continue; }
    end();
    out.push(k);
    if (num && k.style === 'up') digits.push(k.s);
  }
  end();
  return out.length === 1 ? out[0] : { t: 'row', kids: out };
}

/** An equation's tree from its LaTeX. Never fails: anything not understood is shown as typed. */
export function parseMath(src: string): MathNode {
  const r = new Reader(tokens(src));
  const kids: MathNode[] = [];
  // a stray closing brace is shown, and reading goes on
  for (;;) {
    const part = r.row();
    kids.push(part);
    if (r.peek()?.k !== 'close') break;
    r.i++;
    kids.push({ t: 'sym', s: '}', style: 'up' });
  }
  return kids.length === 1 ? kids[0] : { t: 'row', kids };
}

// ---------------------------------------------------------------- laying it out

/** A piece of a laid-out equation. Places are from its left end, on its baseline (y down). */
export type MathItem =
  | { k: 'text'; s: string; x: number; y: number; size: number; italic: boolean }
  /** A line (fraction bars, the top of a root) or a path of lines and curves (brackets, arrows, roots). */
  | { k: 'path'; d: PathCmd[]; width: number; fill?: boolean };
export type PathCmd = ['M' | 'L', number, number] | ['Q', number, number, number, number] | ['Z'];

export interface MathBox {
  w: number;
  /** Height above and below the baseline. */
  ascent: number;
  descent: number;
  items: MathItem[];
}

const SCRIPT = 0.7;
const empty = (): MathBox => ({ w: 0, ascent: 0, descent: 0, items: [] });

function shift(b: MathBox, dx: number, dy: number): MathItem[] {
  return b.items.map((it) => (it.k === 'text' ? { ...it, x: it.x + dx, y: it.y + dy } : { ...it, d: it.d.map((c) => moveCmd(c, dx, dy)) }));
}
function moveCmd(c: PathCmd, dx: number, dy: number): PathCmd {
  if (c[0] === 'Z') return c;
  if (c[0] === 'Q') return ['Q', c[1] + dx, c[2] + dy, c[3] + dx, c[4] + dy];
  return [c[0], c[1] + dx, c[2] + dy];
}

/** Lays equations out with one font and measure. */
export class MathLayout {
  constructor(private measure: Measure, private family: string) {}

  box(n: MathNode, size: number): MathBox {
    switch (n.t) {
      case 'row': return this.row(n.kids, size);
      case 'sym': return this.sym(n.s, n.style, size);
      case 'space': return { w: n.em * size, ascent: 0, descent: 0, items: [] };
      case 'frac': return this.frac(n, size);
      case 'scr': return this.scripts(this.box(n.base, size), n.sub, n.sup, size);
      case 'sqrt': return this.sqrt(n, size);
      case 'delim': return this.delim(n, size);
      case 'big': return this.big(n, size);
      case 'acc': return this.accent(n, size);
      case 'over': return this.stack(this.box(n.body, size), n.over, n.under, size, 0.08 * size);
      case 'arrow': return this.arrow(n, size);
      case 'matrix': return this.matrix(n, size);
    }
  }

  private text(s: string, size: number, italic: boolean): MathBox {
    const w = this.measure(s, size, this.family, italic ? 'italic' : '');
    // a little room after a sloping letter, so a script or bracket after it doesn't touch it
    return { w: w + (italic ? 0.03 * size : 0), ascent: 0.72 * size, descent: 0.22 * size, items: [{ k: 'text', s, x: 0, y: 0, size, italic }] };
  }

  private sym(s: string, style: 'it' | 'up' | 'op' | 'text', size: number): MathBox {
    if (style === 'op') {
      const b = this.text(s, size, false);
      const pad = 0.22 * size;
      return { ...b, w: b.w + 2 * pad, items: shift(b, pad, 0) };
    }
    return this.text(s, size, style === 'it');
  }

  private row(kids: MathNode[], size: number): MathBox {
    const out = empty();
    kids.forEach((k, i) => {
      // a sign at the start (or after another operator or an opening bracket) is a sign, not an operation: no space round it
      const unary = k.t === 'sym' && k.style === 'op' && (k.s === '−' || k.s === '+' || k.s === '±') && (i === 0 || isOp(kids[i - 1]));
      const b = unary ? this.text(k.s, size, false) : this.box(k, size);
      // a function name (sin, ln) is followed by a thin space
      const gap = k.t === 'sym' && k.style === 'up' && FUNCTIONS.has(k.s) && i < kids.length - 1 ? size / 6 : 0;
      pushAll(out.items, shift(b, out.w, 0));
      out.w += b.w + gap;
      out.ascent = Math.max(out.ascent, b.ascent);
      out.descent = Math.max(out.descent, b.descent);
    });
    return out;
  }

  /** Where fraction bars and arrows sit, above the baseline (the middle of a minus sign). */
  private axis(size: number): number { return 0.26 * size; }
  private rule(size: number): number { return Math.max(0.4, 0.05 * size); }

  private frac(n: Extract<MathNode, { t: 'frac' }>, size: number): MathBox {
    const s = Math.max(size * 0.85, 6);
    const num = this.box(n.num, s), den = this.box(n.den, s);
    const gap = 0.14 * size, th = this.rule(size), axis = this.axis(size);
    const w = Math.max(num.w, den.w) + 0.24 * size;
    const numY = -axis - th / 2 - gap - num.descent;
    const denY = -axis + th / 2 + gap + den.ascent;
    return {
      w,
      ascent: -numY + num.ascent,
      descent: denY + den.descent,
      items: [
        ...shift(num, (w - num.w) / 2, numY),
        ...shift(den, (w - den.w) / 2, denY),
        { k: 'path', d: [['M', 0.06 * size, -axis], ['L', w - 0.06 * size, -axis]], width: th },
      ],
    };
  }

  private scripts(base: MathBox, sub: MathNode | undefined, sup: MathNode | undefined, size: number): MathBox {
    const s = Math.max(size * SCRIPT, 5);
    const out: MathBox = { ...base, items: [...base.items] };
    let w = base.w;
    const x = base.w + 0.04 * size;
    if (sup) {
      const b = this.box(sup, s);
      const y = -Math.max(0.42 * size, base.ascent - 0.32 * size);
      pushAll(out.items, shift(b, x, y));
      out.ascent = Math.max(out.ascent, -y + b.ascent);
      w = Math.max(w, x + b.w);
    }
    if (sub) {
      const b = this.box(sub, s);
      const y = Math.max(0.2 * size, base.descent - 0.06 * size, sup ? b.ascent * 0.4 : 0);
      pushAll(out.items, shift(b, x, y));
      out.descent = Math.max(out.descent, y + b.descent);
      w = Math.max(w, x + b.w);
    }
    out.w = w + 0.03 * size;
    return out;
  }

  private sqrt(n: Extract<MathNode, { t: 'sqrt' }>, size: number): MathBox {
    const body = this.box(n.body, size);
    const th = this.rule(size);
    const gap = 0.12 * size;
    const top = -(body.ascent + gap);
    const bottom = body.descent;
    const sign = 0.55 * size;
    let lead = 0;
    const items: MathItem[] = [];
    let ascent = -top + th;
    if (n.index) {
      const ix = this.box(n.index, Math.max(size * 0.55, 5));
      lead = Math.max(0, ix.w - 0.3 * size);
      const y = top * 0.45 - ix.descent;
      pushAll(items, shift(ix, lead + 0.3 * size - ix.w, y));
      ascent = Math.max(ascent, -y + ix.ascent);
    }
    const mid = (top + bottom) * 0.35;
    items.push({ k: 'path', d: [['M', lead, mid + 0.06 * size], ['L', lead + 0.12 * size, mid], ['L', lead + 0.3 * size, bottom], ['L', lead + sign, top], ['L', lead + sign + body.w + 0.08 * size, top]], width: th });
    pushAll(items, shift(body, lead + sign + 0.04 * size, 0));
    return { w: lead + sign + body.w + 0.12 * size, ascent, descent: bottom + th, items };
  }

  /** A bracket drawn to span from `top` to `bottom` (y down), `w` wide, at x; null for a character with no drawing of its own. */
  private bracket(ch: string, x: number, top: number, bottom: number, w: number, th: number): MathItem[] | null {
    const mid = (top + bottom) / 2;
    switch (ch) {
      case '(': case ')': {
        const out = ch === '(' ? x + w * 0.15 : x + w * 0.85, inn = ch === '(' ? x + w * 0.85 : x + w * 0.15;
        return [{ k: 'path', d: [['M', inn, top], ['Q', out, mid, inn, bottom]], width: th * 1.4 }];
      }
      case '[': case ']': {
        const out = ch === '[' ? x + w * 0.3 : x + w * 0.7, inn = ch === '[' ? x + w * 0.85 : x + w * 0.15;
        return [{ k: 'path', d: [['M', inn, top], ['L', out, top], ['L', out, bottom], ['L', inn, bottom]], width: th * 1.2 }];
      }
      // the square brackets without their top (floor) or bottom (ceiling)
      case '⌊': case '⌋': case '⌈': case '⌉': {
        const left = ch === '⌊' || ch === '⌈', floor = ch === '⌊' || ch === '⌋';
        const out = left ? x + w * 0.3 : x + w * 0.7, inn = left ? x + w * 0.85 : x + w * 0.15;
        return [{ k: 'path', d: floor ? [['M', out, top], ['L', out, bottom], ['L', inn, bottom]] : [['M', inn, top], ['L', out, top], ['L', out, bottom]], width: th * 1.2 }];
      }
      case '/': return [{ k: 'path', d: [['M', x + w * 0.9, top], ['L', x + w * 0.1, bottom]], width: th * 1.2 }];
      case '\\': return [{ k: 'path', d: [['M', x + w * 0.1, top], ['L', x + w * 0.9, bottom]], width: th * 1.2 }];
      case '{': case '}': {
        const out = ch === '{' ? x + w * 0.15 : x + w * 0.85, inn = ch === '{' ? x + w * 0.85 : x + w * 0.15, c = (inn + out) / 2;
        return [{ k: 'path', d: [['M', inn, top], ['Q', c, top, c, top + (mid - top) * 0.4], ['L', c, mid - (mid - top) * 0.25], ['Q', c, mid, out, mid], ['Q', c, mid, c, mid + (bottom - mid) * 0.25], ['L', c, bottom - (bottom - mid) * 0.4], ['Q', c, bottom, inn, bottom]], width: th * 1.2 }];
      }
      case '|': case '‖': {
        const xs = ch === '|' ? [x + w / 2] : [x + w * 0.35, x + w * 0.65];
        return xs.map((cx) => ({ k: 'path' as const, d: [['M', cx, top], ['L', cx, bottom]] as PathCmd[], width: th * 1.2 }));
      }
      case '⟨': case '⟩': {
        const out = ch === '⟨' ? x + w * 0.2 : x + w * 0.8, inn = ch === '⟨' ? x + w * 0.8 : x + w * 0.2;
        return [{ k: 'path', d: [['M', inn, top], ['L', out, mid], ['L', inn, bottom]], width: th * 1.2 }];
      }
      default: return null;
    }
  }

  /** What stands on one side of a \left…\right: a bracket as tall as what is in it, or any other character from the font, about as tall. */
  private side(ch: string, top: number, bottom: number, size: number): MathBox {
    if (!ch) return empty();
    // (brackets get wider as they get taller)
    const w = Math.min(0.5 * size, 0.3 * size + 0.04 * (bottom - top));
    const drawn = this.bracket(ch, 0, top, bottom, w, this.rule(size));
    if (drawn) return { w, ascent: -top, descent: bottom, items: drawn };
    const b = this.text(ch, Math.max(size, Math.min(2.5 * size, (bottom - top) / 0.94)), false);
    return { ...b, items: shift(b, 0, (top + bottom + b.ascent - b.descent) / 2) };
  }

  /** A matrix: its entries in columns, each centred in its column, the whole centred on the axis. */
  private matrix(n: Extract<MathNode, { t: 'matrix' }>, size: number): MathBox {
    const boxes = n.rows.map((r) => r.map((c) => this.box(c, size)));
    const cols = Math.max(0, ...boxes.map((r) => r.length));
    if (!cols) return empty();
    const colW = Array.from({ length: cols }, (_, j) => Math.max(0, ...boxes.map((r) => r[j]?.w ?? 0)));
    const rowA = boxes.map((r) => Math.max(0.7 * size, ...r.map((b) => b.ascent)));
    const rowD = boxes.map((r) => Math.max(0.2 * size, ...r.map((b) => b.descent)));
    const gapX = 0.8 * size, gapY = 0.25 * size;
    const h = rowA.reduce((s, a, i) => s + a + rowD[i], 0) + gapY * (boxes.length - 1);
    const top = -this.axis(size) - h / 2;
    const items: MathItem[] = [];
    let y = top;
    boxes.forEach((r, i) => {
      y += rowA[i];
      let x = 0;
      for (let j = 0; j < cols; j++) {
        const b = r[j];
        if (b) pushAll(items, shift(b, x + (colW[j] - b.w) / 2, y));
        x += colW[j] + gapX;
      }
      y += rowD[i] + gapY;
    });
    return { w: colW.reduce((s, w) => s + w, 0) + gapX * (cols - 1), ascent: -top, descent: top + h, items };
  }

  private delim(n: Extract<MathNode, { t: 'delim' }>, size: number): MathBox {
    const body = this.box(n.body, size);
    const th = this.rule(size);
    const top = -Math.max(body.ascent, 0.75 * size) - 0.05 * size;
    const bottom = Math.max(body.descent, 0.22 * size) + 0.05 * size;
    const open = this.side(n.open, top, bottom, size), close = this.side(n.close, top, bottom, size);
    const items: MathItem[] = [];
    let x = 0;
    if (n.open) { pushAll(items, open.items); x = open.w + 0.04 * size; }
    pushAll(items, shift(body, x, 0));
    x += body.w;
    if (n.close) { pushAll(items, shift(close, x + 0.04 * size, 0)); x += close.w + 0.08 * size; }
    return { w: x, ascent: -top + th, descent: bottom + th, items };
  }

  private big(n: Extract<MathNode, { t: 'big' }>, size: number): MathBox {
    const integral = n.op === '∫' || n.op === '∬' || n.op === '∮';
    const s = size * (integral ? 1.6 : 1.4);
    const op = this.text(n.op, s, false);
    // centred on the axis
    const dy = -this.axis(size) + (op.ascent - op.descent) / 2 - 0.05 * size;
    const sym: MathBox = { w: op.w, ascent: op.ascent - dy, descent: op.descent + dy, items: shift(op, 0, dy) };
    const pad = (b: MathBox): MathBox => ({ ...b, w: b.w + 0.15 * size });
    if (integral) return pad(this.scripts(sym, n.sub, n.sup, size));
    return pad(this.stack(sym, n.sup, n.sub, size, 0.06 * size));
  }

  /** Something with smaller things over and under it, centred. */
  private stack(body: MathBox, over: MathNode | undefined, under: MathNode | undefined, size: number, gap: number): MathBox {
    const s = Math.max(size * SCRIPT, 5);
    const ob = over ? this.box(over, s) : null, ub = under ? this.box(under, s) : null;
    const w = Math.max(body.w, ob?.w ?? 0, ub?.w ?? 0);
    const out: MathBox = { w, ascent: body.ascent, descent: body.descent, items: shift(body, (w - body.w) / 2, 0) };
    if (ob) {
      const y = -body.ascent - gap - ob.descent;
      pushAll(out.items, shift(ob, (w - ob.w) / 2, y));
      out.ascent = -y + ob.ascent;
    }
    if (ub) {
      const y = body.descent + gap + ub.ascent;
      pushAll(out.items, shift(ub, (w - ub.w) / 2, y));
      out.descent = y + ub.descent;
    }
    return out;
  }

  private accent(n: Extract<MathNode, { t: 'acc' }>, size: number): MathBox {
    const body = this.box(n.body, size);
    const th = this.rule(size);
    const y = -body.ascent - 0.08 * size;
    const x1 = 0.08 * size, x2 = Math.max(x1 + 0.25 * size, body.w - 0.02 * size), cx = (x1 + x2) / 2;
    if (n.mark === 'under') {
      const yu = body.descent + 0.04 * size;
      return { ...body, descent: yu + th, items: [...body.items, { k: 'path', d: [['M', x1, yu], ['L', x2, yu]], width: th }] };
    }
    if (n.mark === 'box') {
      const pad = 0.15 * size, w = body.w + 2 * (pad + th), up = body.ascent + pad, down = body.descent + pad;
      const line: MathItem = { k: 'path', d: [['M', th / 2, -up], ['L', w - th / 2, -up], ['L', w - th / 2, down], ['L', th / 2, down], ['Z']], width: th };
      return { w, ascent: up + th, descent: down + th, items: [...shift(body, pad + th, 0), line] };
    }
    let mark: MathItem[];
    switch (n.mark) {
      case 'bar': mark = [{ k: 'path', d: [['M', x1, y], ['L', x2, y]], width: th }]; break;
      case 'vec': mark = [{ k: 'path', d: [['M', x1, y], ['L', x2, y], ['M', x2 - 0.15 * size, y - 0.09 * size], ['L', x2, y], ['L', x2 - 0.15 * size, y + 0.09 * size]], width: th }]; break;
      case 'hat': { const h = 0.12 * size, hw = Math.min(0.25 * size, (x2 - x1) / 2); mark = [{ k: 'path', d: [['M', cx - hw, y], ['L', cx, y - h], ['L', cx + hw, y]], width: th }]; break; }
      case 'tilde': { const h = 0.06 * size, hw = Math.min(0.25 * size, (x2 - x1) / 2); mark = [{ k: 'path', d: [['M', cx - hw, y], ['Q', cx - hw / 2, y - 2 * h, cx, y - h], ['Q', cx + hw / 2, y, cx + hw, y - 2 * h]], width: th }]; break; }
      case 'dot': case 'ddot': {
        const r = 0.05 * size, xs = n.mark === 'dot' ? [cx] : [cx - 0.1 * size, cx + 0.1 * size];
        mark = xs.map((px) => ({ k: 'path' as const, d: [['M', px - r, y - r], ['L', px + r, y - r], ['L', px + r, y + r], ['L', px - r, y + r], ['Z']] as PathCmd[], width: 0, fill: true }));
        break;
      }
    }
    return { w: body.w, ascent: body.ascent + 0.26 * size, descent: body.descent, items: [...body.items, ...mark] };
  }

  private arrow(n: Extract<MathNode, { t: 'arrow' }>, size: number): MathBox {
    const s = Math.max(size * SCRIPT, 5);
    const ob = n.over ? this.box(n.over, s) : null, ub = n.under ? this.box(n.under, s) : null;
    const len = Math.max(1.6 * size, (ob?.w ?? 0) + 0.6 * size, (ub?.w ?? 0) + 0.6 * size);
    const th = this.rule(size) * 1.1;
    const y = -this.axis(size), head = 0.2 * size, pad = 0.2 * size;
    const x1 = pad, x2 = pad + len;
    const d: PathCmd[] = [];
    const right = (yy: number) => d.push(['M', x1, yy], ['L', x2, yy], ['M', x2 - head, yy - head * 0.55], ['L', x2, yy]);
    const left = (yy: number) => d.push(['M', x2, yy], ['L', x1, yy], ['M', x1 + head, yy + head * 0.55], ['L', x1, yy]);
    switch (n.ch) {
      case '←': d.push(['M', x2, y], ['L', x1, y], ['M', x1 + head, y - head * 0.55], ['L', x1, y], ['L', x1 + head, y + head * 0.55]); break;
      case '⇌': right(y - 0.08 * size); left(y + 0.08 * size); break;
      case '↔': d.push(['M', x1, y], ['L', x2, y], ['M', x2 - head, y - head * 0.55], ['L', x2, y], ['L', x2 - head, y + head * 0.55], ['M', x1 + head, y - head * 0.55], ['L', x1, y], ['L', x1 + head, y + head * 0.55]); break;
      case '⇒': case '⇔': {
        const g = 0.07 * size;
        d.push(['M', n.ch === '⇔' ? x1 + head * 0.6 : x1, y - g], ['L', x2 - head * 0.6, y - g], ['M', n.ch === '⇔' ? x1 + head * 0.6 : x1, y + g], ['L', x2 - head * 0.6, y + g]);
        d.push(['M', x2 - head, y - head * 0.75], ['L', x2, y], ['L', x2 - head, y + head * 0.75]);
        if (n.ch === '⇔') d.push(['M', x1 + head, y - head * 0.75], ['L', x1, y], ['L', x1 + head, y + head * 0.75]);
        break;
      }
      default: d.push(['M', x1, y], ['L', x2, y], ['M', x2 - head, y - head * 0.55], ['L', x2, y], ['L', x2 - head, y + head * 0.55]);
    }
    const w = len + 2 * pad;
    const items: MathItem[] = [{ k: 'path', d, width: th }];
    let ascent = -y + 0.2 * size, descent = 0.22 * size;
    if (ob) { const oy = y - 0.18 * size - ob.descent; pushAll(items, shift(ob, (w - ob.w) / 2, oy)); ascent = Math.max(ascent, -oy + ob.ascent); }
    if (ub) { const uy = y + 0.18 * size + ub.ascent; pushAll(items, shift(ub, (w - ub.w) / 2, uy)); descent = Math.max(descent, uy + ub.descent); }
    return { w, ascent, descent, items };
  }
}

function isOp(n: MathNode): boolean {
  return (n.t === 'sym' && (n.style === 'op' || n.s === '(' || n.s === '[' || n.s === '{' || n.s === ',')) || n.t === 'arrow';
}

/**
 * An equation laid out, with a little room either side (`pad`, in ems). A document's equations
 * have none, as in Word, where an equation in a line ("25 °C") sits as close to the text as its
 * letters do.
 */
export function layoutMath(src: string, size: number, family: string, measure: Measure, padEm = 0.08): MathBox {
  const b = new MathLayout(measure, family).box(parseMath(src), size);
  const pad = padEm * size;
  return { w: b.w + 2 * pad, ascent: Math.max(b.ascent, 0.72 * size), descent: Math.max(b.descent, 0.22 * size), items: shift(b, pad, 0) };
}

/** Draw a laid-out equation with its baseline's left end at (x, y). */
export function drawMath(ctx: CanvasRenderingContext2D, b: MathBox, x: number, y: number, family: string, color = '#000'): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const it of b.items) {
    if (it.k === 'text') {
      ctx.font = `${it.italic ? 'italic ' : ''}${it.size}px ${family}`;
      ctx.fillText(it.s, x + it.x, y + it.y);
      continue;
    }
    ctx.beginPath();
    for (const c of it.d) {
      if (c[0] === 'M') ctx.moveTo(x + c[1], y + c[2]);
      else if (c[0] === 'L') ctx.lineTo(x + c[1], y + c[2]);
      else if (c[0] === 'Q') ctx.quadraticCurveTo(x + c[1], y + c[2], x + c[3], y + c[4]);
      else ctx.closePath();
    }
    if (it.fill) ctx.fill();
    else { ctx.lineWidth = it.width; ctx.stroke(); }
  }
  ctx.restore();
}

/** A laid-out equation as an SVG picture, `color` throughout (for exports, and programs that can't lay out equations). */
/** (`fit`: in the middle of a picture of that shape, as large as fits, rather than one just its own size) */
export function mathSvg(b: MathBox, family: string, color = '#000', fit?: { w: number; h: number }): string {
  const w = Math.max(1, b.w), h = Math.max(1, b.ascent + b.descent), y0 = b.ascent;
  const k = fit && fit.w > 0 && fit.h > 0 ? Math.min(fit.w / w, fit.h / h) : 0, vw = k ? fit!.w / k : w, vh = k ? fit!.h / k : h;
  const col = esc(color);
  const n = (v: number) => +v.toFixed(2);
  const out: string[] = [];
  for (const it of b.items) {
    if (it.k === 'text') {
      // (the family on each text too, not only on the group: a reader that takes each text alone, such as the command line's picture maker, draws it in this font)
      out.push(`<text x="${n(it.x)}" y="${n(y0 + it.y)}" font-family="${esc(family)}" font-size="${n(it.size)}"${it.italic ? ' font-style="italic"' : ''}>${esc(it.s)}</text>`);
      continue;
    }
    const d = it.d.map((c) => (c[0] === 'Z' ? 'Z' : c[0] === 'Q' ? `Q${n(c[1])} ${n(y0 + c[2])} ${n(c[3])} ${n(y0 + c[4])}` : `${c[0]}${n(c[1])} ${n(y0 + c[2])}`)).join('');
    out.push(it.fill ? `<path d="${d}" fill="${col}"/>` : `<path d="${d}" fill="none" stroke="${col}" stroke-width="${n(it.width)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(vw)}" height="${n(vh)}" viewBox="${n((w - vw) / 2)} ${n((h - vh) / 2)} ${n(vw)} ${n(vh)}">` +
    `<g font-family="${esc(family)}" fill="${col}">${out.join('')}</g></svg>`;
}

// ---------------------------------------------------------------- Word's equations (OMML)

const esc = (s: string) => xmlChars(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ACCENT_CHARS: Record<Accent, string> = { bar: '̅', under: '̲', hat: '̂', vec: '⃗', dot: '̇', ddot: '̈', tilde: '̃', box: '' };

function ommlRun(s: string, style: 'it' | 'up' | 'op' | 'text'): string {
  // Word shows letters in italic by itself; upright text says so, and words are "normal text"
  // an operator sign kept plain ({-} as a bond) is normal text too, so Word puts no space round it
  const plainSign = style === 'up' && OP_CHARS.has(s.replace('−', '-'));
  const pr = style === 'text' || plainSign ? '<m:rPr><m:nor/></m:rPr>' : style === 'up' && /\p{L}/u.test(s) ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : '';
  return `<m:r>${pr}${runLook}<m:t xml:space="preserve">${esc(s)}</m:t></m:r>`;
}

/** The look of every run (PowerPoint's a:rPr: size, colour, font), while an equation is written for a slide. */
let runLook = '';

/**
 * An equation as Word's Office Math (the inside of m:oMath). `look` goes in every run after its
 * maths settings: PowerPoint keeps each run's size, colour and font there (a:rPr).
 */
export function toOmml(src: string, look = ''): string {
  runLook = look;
  try {
    return omml(parseMath(src));
  } finally {
    runLook = '';
  }
}

function omml(n: MathNode): string {
  const e = (x: MathNode | undefined) => (x ? omml(x) : '');
  switch (n.t) {
    case 'row': {
      // a big operator takes what comes after it as what it acts on
      let out = '';
      for (let i = 0; i < n.kids.length; i++) {
        const k = n.kids[i];
        // (with any spaces before it, which alone are not what it acts on)
        let to = i + 1;
        if (k.t === 'big' || (k.t === 'sym' && FUNCTIONS.has(k.s))) while (n.kids[to]?.t === 'space' && to < n.kids.length - 1) to++;
        const next: MathNode | undefined = to > i + 1 ? { t: 'row', kids: n.kids.slice(i + 1, to + 1) } : n.kids[to];
        if (k.t === 'big') {
          if (next) i = to;
          out += nary(k, next);
        } else if (k.t === 'sym' && k.style === 'up' && FUNCTIONS.has(k.s) && next) {
          // a function name and what it acts on: Word's function, with its thin space
          i = to;
          out += `<m:func><m:fName>${ommlRun(k.s, 'up')}</m:fName><m:e>${omml(next)}</m:e></m:func>`;
        } else out += omml(k);
      }
      return out;
    }
    case 'sym': return ommlRun(n.s, n.style);
    case 'space': return n.em > 0 ? ommlRun(n.em >= 1 ? ' '.repeat(Math.round(n.em)) : n.em >= 0.25 ? ' ' : ' ', 'up') : '';
    case 'frac': return `<m:f><m:num>${e(n.num)}</m:num><m:den>${e(n.den)}</m:den></m:f>`;
    case 'scr':
      if (n.sub && n.sup) return `<m:sSubSup><m:e>${e(n.base)}</m:e><m:sub>${e(n.sub)}</m:sub><m:sup>${e(n.sup)}</m:sup></m:sSubSup>`;
      if (n.sub) return `<m:sSub><m:e>${e(n.base)}</m:e><m:sub>${e(n.sub)}</m:sub></m:sSub>`;
      return `<m:sSup><m:e>${e(n.base)}</m:e><m:sup>${e(n.sup)}</m:sup></m:sSup>`;
    case 'sqrt':
      return n.index ? `<m:rad><m:deg>${e(n.index)}</m:deg><m:e>${e(n.body)}</m:e></m:rad>` : `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${e(n.body)}</m:e></m:rad>`;
    case 'delim': return `<m:d><m:dPr><m:begChr m:val="${esc(n.open)}"/><m:endChr m:val="${esc(n.close)}"/></m:dPr><m:e>${e(n.body)}</m:e></m:d>`;
    case 'big': return nary(n, undefined);
    case 'acc':
      if (n.mark === 'bar' || n.mark === 'under') return `<m:bar><m:barPr><m:pos m:val="${n.mark === 'bar' ? 'top' : 'bot'}"/></m:barPr><m:e>${e(n.body)}</m:e></m:bar>`;
      if (n.mark === 'box') return `<m:borderBox><m:e>${e(n.body)}</m:e></m:borderBox>`;
      return `<m:acc><m:accPr><m:chr m:val="${ACCENT_CHARS[n.mark]}"/></m:accPr><m:e>${e(n.body)}</m:e></m:acc>`;
    case 'over': {
      let x = e(n.body);
      if (n.under) x = `<m:limLow><m:e>${x}</m:e><m:lim>${e(n.under)}</m:lim></m:limLow>`;
      if (n.over) x = `<m:limUpp><m:e>${x}</m:e><m:lim>${e(n.over)}</m:lim></m:limUpp>`;
      return x;
    }
    case 'matrix': {
      // Word's matrix: as many columns as its widest row, each entry centred (ECMA-376 Part 1 §22.1.2.60)
      const cols = Math.max(1, ...n.rows.map((r) => r.length));
      return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${cols}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>` +
        n.rows.map((r) => `<m:mr>${Array.from({ length: cols }, (_, j) => `<m:e>${r[j] ? e(r[j]) : ''}</m:e>`).join('')}</m:mr>`).join('') + '</m:m>';
    }
    case 'arrow': {
      // only conditions under it: Word's arrow over its text (the group character on top, ECMA-376 Part 1 §22.1.2.84)
      if (n.under && (!n.over || (n.over.t === 'row' && !n.over.kids.length))) return `<m:groupChr><m:groupChrPr><m:chr m:val="${n.ch}"/><m:pos m:val="top"/><m:vertJc m:val="top"/></m:groupChrPr><m:e>${e(n.under)}</m:e></m:groupChr>`;
      // Word's way: the arrow as a group character stretched under the conditions (over it), and what goes under as a lower limit
      let x = `<m:groupChr><m:groupChrPr><m:chr m:val="${n.ch}"/><m:vertJc m:val="bot"/></m:groupChrPr><m:e>${n.over ? e(n.over) : ommlRun(' ', 'up')}</m:e></m:groupChr>`;
      if (n.under) x = `<m:limLow><m:e>${x}</m:e><m:lim>${e(n.under)}</m:lim></m:limLow>`;
      return x;
    }
  }
}

function nary(k: Extract<MathNode, { t: 'big' }>, body: MathNode | undefined): string {
  const pr = `<m:naryPr><m:chr m:val="${k.op}"/>${k.op === '∫' || k.op === '∬' || k.op === '∮' ? '' : '<m:limLoc m:val="undOvr"/>'}${k.sub ? '' : '<m:subHide m:val="1"/>'}${k.sup ? '' : '<m:supHide m:val="1"/>'}</m:naryPr>`;
  return `<m:nary>${pr}<m:sub>${k.sub ? omml(k.sub) : ''}</m:sub><m:sup>${k.sup ? omml(k.sup) : ''}</m:sup><m:e>${body ? omml(body) : ''}</m:e></m:nary>`;
}

// ---------------------------------------------------------------- Word's equations, read back as LaTeX

const NAME_OF = new Map<string, string>([...Object.entries(SYMBOLS), ...Object.entries(OPERATORS)].reverse().map(([k, v]) => [v, k]));
NAME_OF.set('→', 'rightarrow');
NAME_OF.set('≤', 'leq');
NAME_OF.set('≥', 'geq');
NAME_OF.set('≠', 'neq');
NAME_OF.set('ϵ', 'epsilon');
const ACCENT_OF = new Map<string, Accent>(Object.entries(ACCENT_CHARS).filter(([, v]) => v).map(([k, v]) => [v, k as Accent]));
ACCENT_OF.set('^', 'hat').set('ˆ', 'hat').set('→', 'vec').set('˙', 'dot').set('¨', 'ddot').set('~', 'tilde').set('˜', 'tilde').set('¯', 'bar').set('̄', 'bar');
const LONG_OF = new Map(Object.entries(LONG_ARROWS).map(([k, v]) => [v, k]));

/** Text typed in an equation, as LaTeX (special characters escaped, symbols by name). */
function texChars(s: string): string {
  let out = '';
  for (const c of s) {
    if ('{}_%$#&'.includes(c)) out += `\\${c}`;
    else if (c === '\\') out += '\\backslash ';
    else if (c === '^') out += '\\hat{}';
    else if (c === '−') out += '-';
    else if (c === ' ') out += '\\quad ';
    else if (c === ' ') out += '\\ ';
    else if (c === ' ') out += '\\,';
    // (any other space, an ordinary one too: LaTeX leaves a bare one out, and Word shows it)
    else if (/[^\S\t\n\r\uFEFF]/.test(c)) out += '\\ ';
    else if (NAME_OF.has(c)) out += `\\${NAME_OF.get(c)} `;
    else out += c;
  }
  return out;
}

/** LaTeX with the spaces round it taken off, but not the one a last backslash is followed by ('\\ ', a space of its own: cut, the backslash would take the brace after it). */
function trimTex(s: string): string {
  const t = s.trim();
  let n = 0;
  while (t[t.length - 1 - n] === '\\') n++;
  return n % 2 ? `${t} ` : t;
}
const group = (s: string) => (s.length === 1 || /^\\[A-Za-z]+ ?$/.test(s) ? s.trim() : `{${trimTex(s)}}`);
const local = (e: Element) => e.localName;
const kidsOf = (e: Element | null | undefined): Element[] => {
  const out: Element[] = [];
  for (let k = e?.firstElementChild; k; k = k.nextElementSibling) out.push(k);
  return out;
};
const childOf = (e: Element, name: string) => kidsOf(e).find((k) => local(k) === name) ?? null;
const val = (e: Element | null, name: string): string | null => {
  const c = e ? childOf(e, name) : null;
  if (!c) return null;
  for (const a of Array.from(c.attributes)) if (a.localName === 'val') return a.value;
  return '';
};

/** An optional argument ([...]) of what may hold a ] of its own (a concentration, [O]): in braces then. */
const optArg = (t: string): string => (t.includes(']') ? `{${t}}` : t);

/**
 * OMML's structures (ECMA-376 Part 1, 22.1.2): fraction, scripts, root, delimiter and the rest.
 * Each has its own properties (its name and Pr, m:fPr) whose m:ctrlPr a tracked change marks it
 * in; the reader and the writer of Word files both go by this one list.
 */
export const MATH_STRUCTURES: readonly string[] = ['acc', 'bar', 'borderBox', 'box', 'd', 'eqArr', 'f', 'func', 'groupChr', 'limLow', 'limUpp', 'm', 'nary', 'phant', 'rad', 'sPre', 'sSub', 'sSubSup', 'sSup'];

/** A Word equation (m:oMath, or m:oMathPara holding them) as LaTeX. */
export function ommlToTex(el: Element): string {
  return trimTex(texOf(kidsOf(el)).replace(/\s+/g, ' '));
}

/** `marks`: straight in an equation array's row, where & and # are marks, not text (see eqArr). */
function texOf(els: Element[], marks = false): string {
  // (joined at the end: looking at the end of all there is so far, at each part, copies all of it each time)
  const out: string[] = [];
  let named = false, slash = false;
  for (const k of els) {
    const s = texEl(k, marks);
    if (!s) continue;
    // keep a command name apart from the letter after it
    if (named && /^[A-Za-z]/.test(s)) out.push(' ');
    // (whether what is there now ends in a command name is told by this part alone, or by a \\ right before it)
    named = /\\[A-Za-z]+$/.test(s) || (slash && /^[A-Za-z]+$/.test(s));
    slash = s.endsWith('\\');
    out.push(s);
  }
  return out.join('');
}

/**
 * The most levels an equation is read as LaTeX through: structures (fractions, brackets, scripts)
 * and runs inside one another (a real one nests a few dozen). Deeper, what is in one is read as its
 * text, plain: reading goes through the levels by calling itself, so a hostile file thousands deep
 * would overflow the stack.
 */
export const MAX_MATH_NESTING = 120;
let texDepth = 0;

/**
 * The text of the m:t elements in an equation nested too deep, each once: a t's own text, not that of
 * a t inside it (which a malformed file nests, so that each one round it repeated the same text).
 */
function deepText(e: Element): string {
  let out = '';
  for (const t of Array.from(e.getElementsByTagNameNS('*', 't'))) {
    for (let n = t.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 || n.nodeType === 4) out += n.nodeValue ?? '';
  }
  return out;
}

function texEl(e: Element, marks: boolean): string {
  if (texDepth >= MAX_MATH_NESTING) return texChars(deepText(e));
  texDepth++;
  try { return texElAt(e, marks); } finally { texDepth--; }
}

function texElAt(e: Element, marks: boolean): string {
  const part = (name: string) => texOf(kidsOf(childOf(e, name)));
  switch (local(e)) {
    case 'oMath': case 'e': case 'num': case 'den': case 'sub': case 'sup': case 'deg': case 'lim': case 'fName': return texOf(kidsOf(e));
    case 'oMathParaPr': case 'rPr': case 'ctrlPr': case 'argPr': return '';
    case 'oMathPara': return kidsOf(e).filter((k) => local(k) === 'oMath').map((k) => texOf(kidsOf(k))).join(' \\quad ');
    case 'r': {
      let t = kidsOf(e).filter((k) => local(k) === 't').map((k) => k.textContent ?? '').join('');
      const pr = childOf(e, 'rPr');
      if (pr && childOf(pr, 'nor')) return `\\text{${t.replace(/[\\{}]/g, '\\$&')}}`;
      if (marks) t = t.replace(/&/g, '').replace(/#/g, '\u2003');
      const sty = val(pr, 'sty');
      // upright words (units, element symbols, a Greek letter such as the μ of μM) keep upright: those with a letter that is italic by itself
      if ((sty === 'p' || sty === 'b') && ITALIC_CHARS.test(t)) {
        const fn = t.trim();
        // (a function's own thin space stands for one after it)
        if (FUNCTIONS.has(fn)) return `${texChars(t.slice(0, t.indexOf(fn)))}\\${fn} `;
        return `\\mathrm{${texChars(t)}}`;
      }
      return texChars(t);
    }
    case 'f': return `\\frac{${part('num')}}{${part('den')}}`;
    case 'sSub': return `${group(part('e'))}_${group(part('sub'))}`;
    case 'sSup': return `${group(part('e'))}^${group(part('sup'))}`;
    case 'sSubSup': return `${group(part('e'))}_${group(part('sub'))}^${group(part('sup'))}`;
    case 'sPre': return `{}_${group(part('sub'))}^${group(part('sup'))}${group(part('e'))}`;
    case 'rad': {
      const hide = val(childOf(e, 'radPr'), 'degHide');
      const deg = part('deg');
      return hide === '1' || hide === 'on' || hide === 'true' || !deg ? `\\sqrt{${part('e')}}` : `\\sqrt[${deg}]{${part('e')}}`;
    }
    case 'd': {
      const pr = childOf(e, 'dPr');
      const beg = val(pr, 'begChr') ?? '(', end = val(pr, 'endChr') ?? ')';
      const sep = val(pr, 'sepChr') ?? '|';
      const inner = kidsOf(e).filter((k) => local(k) === 'e').map((k) => texOf(kidsOf(k))).join(texChars(sep));
      const side = (c: string) => (c === '' ? '.' : BRACKET_OF.get(c) ?? c);
      return `\\left${side(beg)}${inner}\\right${side(end)}`;
    }
    case 'nary': {
      const pr = childOf(e, 'naryPr');
      const chr = val(pr, 'chr') ?? '∫';
      const name = [...Object.entries(BIG)].find(([, v]) => v === chr)?.[0];
      const sub = part('sub'), sup = part('sup');
      return `${name ? `\\${name}` : texChars(chr)}${sub ? `_${group(sub)}` : ''}${sup ? `^${group(sup)}` : ''} ${part('e')}`;
    }
    case 'acc': {
      const chr = val(childOf(e, 'accPr'), 'chr') ?? '̂';
      const accent = ACCENT_OF.get(chr) ?? 'hat';
      return `\\${accent === 'under' ? 'underline' : accent}{${part('e')}}`;
    }
    // (its place, m:pos, is the bottom when the file gives none: ECMA-376 Part 1, 22.1.2.7)
    case 'bar': return `\\${val(childOf(e, 'barPr'), 'pos') === 'top' ? 'overline' : 'underline'}{${part('e')}}`;
    case 'groupChr': {
      const pr = childOf(e, 'groupChrPr');
      const chr = val(pr, 'chr') ?? '⏟';
      const long = LONG_OF.get(chr);
      const inner = trimTex(part('e').replace(/\\quad\s*/g, '')).replace(/^(?:\\ )+$/, '');
      // (the arrow over its text, pos top: the text goes under the arrow)
      if (long) return val(pr, 'pos') === 'top' ? `\\${long}[${optArg(inner)}]{}` : `\\${long}{${inner}}`;
      return val(pr, 'pos') === 'top' ? `\\overset{${texChars(chr)}}{${inner}}` : `\\underset{${texChars(chr)}}{${inner}}`;
    }
    case 'limUpp': case 'limLow': {
      const body = part('e'), lim = part('lim');
      const up = local(e) === 'limUpp';
      // an arrow with conditions under it
      const m = /^\\(x[A-Za-z]+)\{(.*)\}$/.exec(body);
      if (m && !up) return `\\${m[1]}[${optArg(lim)}]{${m[2]}}`;
      return up ? `\\overset{${lim}}{${body}}` : `\\underset{${lim}}{${body}}`;
    }
    case 'func': return `${part('fName')} ${part('e')}`;
    // (a border with a side hidden or a line through it is none of these: what is in it is kept)
    case 'borderBox': return kidsOf(childOf(e, 'borderBoxPr')).some((k) => /^(?:hide|strike)/.test(local(k)) && !/^(?:0|false|off)$/.test(k.getAttributeNS(e.namespaceURI, 'val') ?? k.getAttribute('m:val') ?? '1')) ? part('e') : `\\boxed{${part('e')}}`;
    case 'box': case 'phant': return part('e');
    // (in an array's rows Word reads & as an alignment point and # as the start of the equation's number, and shows neither: the number is set off by a space here)
    case 'eqArr': return kidsOf(e).filter((k) => local(k) === 'e').map((k) => texOf(kidsOf(k), true)).join(' \\quad ');
    // a matrix: its entries and rows as LaTeX's (its brackets, if any, are the m:d round it)
    case 'm': {
      const rows = kidsOf(e).filter((k) => local(k) === 'mr').map((r) => kidsOf(r).filter((k) => local(k) === 'e').map((k) => texOf(kidsOf(k))).join(' & '));
      // (a last row that reads as nothing: a row break more, so it stays a row)
      const end = rows.length > 1 && !rows[rows.length - 1].trim() ? ' \\\\ ' : '';
      return `\\begin{matrix}${rows.join(' \\\\ ')}${end}\\end{matrix}`;
    }
    default: return texOf(kidsOf(e), marks);
  }
}

/** An equation's text as it reads (for finding text, and for places that only take plain text). */
export function mathText(src: string): string { return flatMath(parseMath(src)).replace(/\s+/g, ' ').trim(); }

/** A piece of an equation's text on its line, or below or above it. */
export interface MathPart { text: string; pos?: 'sub' | 'sup' }
/** An equation's text in the pieces a line of text can show, for the contents: the scripts of K_a, x² and [Cu(NH3)4]2+ below and above the line, the rest as mathText writes it. */
export function mathParts(src: string): MathPart[] {
  const parts = (n: MathNode): MathPart[] => {
    const inside = (open: string, body: MathNode, close: string): MathPart[] => [{ text: open }, ...parts(body), { text: close }];
    switch (n.t) {
      case 'row': return n.kids.flatMap(parts);
      case 'scr': {
        const base = parts(n.base), scripts = ([[n.sub, 'sub'], [n.sup, 'sup']] as const).flatMap(([at, pos]): MathPart[] => (at && flatMath(at).trim() ? [{ text: signed(flatMath(at)), pos }] : []));
        // ({x^2}^3 is (x²)³: side by side the two would read as one, x²³)
        const last = base.filter((p) => p.text.trim()).pop()?.pos;
        return last && last === scripts[0]?.pos ? [{ text: '(' }, ...base, { text: ')' }, ...scripts] : [...base, ...scripts];
      }
      case 'delim': return n.body.t === 'matrix' ? [{ text: flatMath(n) }] : inside(n.open, n.body, n.close);
      case 'frac': return [...inside('(', n.num, ')/('), ...parts(n.den), { text: ')' }];
      case 'sqrt': return n.index ? [{ text: flatMath(n) }] : inside('√(', n.body, ')');
      default: return [{ text: flatMath(n) }];
    }
  };
  return parts(parseMath(src));
}

/** The text of a script: one sign before or after it, a charge's or a power's, is part of it (2+, −3). */
const signed = (s: string): string => s.replace(/\s+/g, ' ').trim().replace(/^([+−±∓]) /, '$1').replace(/ ([+−])$/, '$1');

/** What a part of an equation is without the boxes round it, which its text doesn't say. */
function unboxed(n: MathNode): MathNode {
  let inner: MathNode | undefined = n;
  while (inner) {
    n = inner;
    inner = n.t === 'acc' && n.mark === 'box' ? n.body : n.t === 'row' && n.kids.length === 1 ? n.kids[0] : undefined;
  }
  return n;
}

/** The text of a part of an equation, as mathText has it. */
function flatMath(root: MathNode): string {
  // (a script or limit of more than one term in brackets: x^(n + 1) is not x^n + 1; a sign before or after one, a charge's or a power's, is part of it: Ca^2+, 10^−3)
  // (and one with scripts of its own: x^(2^3) is not x^2^3)
  const term = (whole: MathNode): string => {
    const n = unboxed(whole), s = signed(flat(n));
    if (n.t === 'scr' || (n.t === 'row' && n.kids.some((k) => k.t === 'scr' && (k.sub || k.sup)))) return `(${s})`;
    // (x^(n+1) and e^(−Ea/RT), written with no spaces; not words with a hyphen, in-plane)
    return s.includes(' ') || /[^\s+\-−±/=(][+−=/]\S|[\dA-Z)]-\S|\S-[\dA-Z(]/.test(s) ? `(${s})` : s;
  };
  const limits = (sub?: MathNode, sup?: MathNode): string => `${sub ? `_${term(sub)}` : ''}${sup ? `^${term(sup)}` : ''}`;
  // (what ends in scripts of its own, a spaced sign or a fraction in it: a power of it is of the whole)
  const many = (whole: MathNode): boolean => {
    const n = unboxed(whole);
    if (n.t !== 'row') return n.t === 'frac' || (n.t === 'scr' && !!(n.sub || n.sup));
    const said = n.kids.filter((k) => flat(k).trim());
    return said.length > 0 && (said.some((k, i) => k.t === 'sym' && k.style === 'op' && i > 0) || many(said[said.length - 1]));
  };
  // (each part once: brackets and scripts ask for a part's text again, which would double at every level of nested ones)
  const known = new Map<MathNode, string>();
  const flat = (n: MathNode): string => {
    let s = known.get(n);
    if (s === undefined) known.set(n, s = write(n));
    return s;
  };
  const write = (n: MathNode): string => {
    switch (n.t) {
      case 'row': return n.kids.map(flat).join('');
      case 'sym': return n.style === 'op' ? ` ${n.s} ` : n.s;
      case 'space': return n.em >= 0.2 ? ' ' : '';
      case 'frac': return `(${flat(n.num)})/(${flat(n.den)})`;
      // (a power of more than one thing in brackets: (x^2)^3, (x + y)^2)
      case 'scr': return `${many(n.base) ? `(${flat(n.base).trim()})` : flat(n.base)}${limits(n.sub, n.sup)}`;
      case 'sqrt': return `√${n.index ? `[${flat(n.index).trim()}]` : ''}(${flat(n.body)})`;
      case 'delim': return n.body.t === 'matrix' ? `${n.open}${flat(n.body).slice(1, -1)}${n.close}` : `${n.open}${flat(n.body)}${n.close}`;
      // (a space after limits: what is summed is not part of the upper one)
      case 'big': return n.sub || n.sup ? `${n.op}${limits(n.sub, n.sup)} ` : n.op;
      case 'acc': {
        // (one letter with its mark on it, more than one with the mark's name)
        const s = flat(n.body).trim();
        if (!s) return '';
        // (a box is not said in the text)
        if (n.mark === 'box') return s;
        return [...s].length === 1 ? s + ACCENT_CHARS[n.mark] : `${n.mark}(${s})`;
      }
      case 'over': {
        const one = unboxed(n.body);
        const s = flat(one).trimEnd();
        // (over or under more than one term: in brackets, or it reads as the last one's)
        const many = one.t === 'frac' || (one.t !== 'delim' && s.trim().includes(' '));
        return `${many ? `(${s.trim()})` : s}${limits(n.under, n.over)}`;
      }
      case 'arrow': {
        // (what is over it and what is under it, those there are)
        const said = [n.over, n.under].map((x) => (x ? flat(x).trim() : '')).filter(Boolean);
        return ` ${n.ch}${said.length ? ` (${said.join(', ')})` : ''} `;
      }
      case 'matrix': return `[${n.rows.map((r) => r.map((c) => flat(c).trim()).join(', ')).join('; ')}]`;
    }
  };
  return flat(root);
}

/**
 * What in a LaTeX equation isn't read as math (the equation window shows it as typed): commands
 * it doesn't know, and braces that don't pair up. For the command line, which says so.
 */
export function mathProblems(src: string): { unknown: string[]; braces: boolean } {
  const known = new Set<string>([...MATH_NAMES, ...Object.keys(BRACKETS), ...Object.keys(SPACES), 'mathbf', 'operatorname', 'textrm', 'mbox', 'textbf', '{', '}', '%', '$', '#', '&', '_', '|', '\\']);
  const unknown = new Set<string>();
  // (a name as it is shown: a backslash before a CRLF line break is one before a line break)
  const shown = (name: string) => name.replace(/\r\n?/g, '\n');
  // (read with the same tokens as parseMath, so what is raw text to it is raw text here; each
  // token is looked at a bounded number of times, so a long equation is checked in one pass)
  const toks = tokens(src);
  const isSpace = (t: Tok | undefined) => t?.k === 'ch' && /\s/.test(t.v);
  // the matrix environments begun and not yet ended, innermost last
  const open: string[] = [];
  let depth = 0, braces = false;
  // (the \left brackets not yet closed, each at the brace depth it is at; and whether this token is
  // a bracket: the reader takes the next token that isn't a space after \left, or after a \right that
  // closes one, as its bracket, whatever it is, and nothing else)
  const lefts: number[] = [];
  let bracket = false;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (bracket) {
      if (isSpace(t)) continue;
      bracket = false;
      if (t.k === 'cmd' && !known.has(t.v)) unknown.add(`\\${shown(t.v)}`);
      continue;
    }
    if (t.k === 'cmd' && t.v === 'left') { lefts.push(depth); bracket = true; continue; }
    // (a \right closes the \left at its own brace depth; any other is read as nothing, and what follows it as typed)
    if (t.k === 'cmd' && t.v === 'right') { if (lefts.length && lefts[lefts.length - 1] === depth) { lefts.pop(); bracket = true; } continue; }
    // (a closing brace ends the part after a \left inside it, with no \right)
    if (t.k === 'close') while (lefts.length && lefts[lefts.length - 1] >= depth) lefts.pop();
    if (t.k === 'cmd') {
      const name = t.v;
      if (!known.has(name)) unknown.add(`\\${shown(name)}`);
      if (RAW_ARGS.has(name)) {
        // the reader takes the very next token as \text's argument (no spaces skipped: \text {x}
        // is the text " " and then {x} as math), a braced group as typed text: no commands in
        // it, only its braces count
        const next = toks[i + 1];
        if (!next) continue;
        if (next.k === 'close') continue; // (\text} : the brace is still a stray one, counted below)
        if (next.k !== 'open') { i++; continue; }
        let d = 1, k = i + 2;
        for (; k < toks.length; k++) {
          if (toks[k].k === 'open') d++;
          else if (toks[k].k === 'close' && --d === 0) break;
        }
        if (d > 0) braces = true;
        i = k;
        continue;
      }
      if (name === 'begin' || name === 'end') {
        // (its name in braces, after any spaces, as the reader takes it)
        let at = i + 1;
        while (isSpace(toks[at])) at++;
        if (toks[at]?.k !== 'open') { unknown.add(`\\${name}`); continue; }
        // an environment's name is plain text: read up to the closing brace, but no further than
        // the first token that can't be in a name (then it is no environment the reader knows)
        let env = '', k = at + 1;
        for (; k < toks.length && toks[k].k === 'ch' && env.length < 64; k++) env += (toks[k] as { v: string }).v;
        env = shown(env.trim());
        if (toks[k]?.k !== 'close') { unknown.add(`\\${name}{${env}…}`); continue; }
        if (!Object.prototype.hasOwnProperty.call(MATRIX_ENVS, env)) { unknown.add(`\\${name}{${env}}`); continue; }
        // a matrix the reader draws: its name is read, and its \end is the next one, whatever it names
        if (name === 'begin') open.push(env);
        else if (open.length && open.pop() !== env) unknown.add(`\\end{${env}}`);
        i = k;
        continue;
      }
    } else if (t.k === 'open') depth++;
    else if (t.k === 'close') { if (--depth < 0) { braces = true; depth = 0; } }
  }
  return { unknown: [...unknown], braces: braces || depth !== 0 };
}
