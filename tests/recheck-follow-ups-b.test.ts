// @vitest-environment jsdom
// Follow-ups to an outside recheck of merged fixes: Marvin labels, ChemDraw XML nesting and LaTeX. Every file is built in the
// tests. Chemistry: butan-2-ol, CH3CH2CH(OH)CH3, has one stereocentre, C2 (Clayden, Greeves and
// Warren, Organic Chemistry, 2nd ed., ch. 14); enhanced stereo "and" groups as BIOVIA CTfile Formats.
import { describe, expect, it, vi } from 'vitest';
import { readMolfile, readMrv, writeMolFile, writeMrvFile } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
import { Doc } from '../src/model';
import { parseMath, type MathNode } from '../src/document/math';

describe('a label read back as its group from a Marvin file written here', () => {
  // (butan-2-ol drawn as an ethyl and a CH(OH)CH3 label, its stereocentre C2 in an "and" group)
  const drawn = (iso: number) => {
    const d = new Doc();
    d.edit('Draw', () => {
      const c1 = d.addAtom(0, 0, 6).id, c2 = d.addAtom(30, 0, 6).id;
      const lab = d.addAtom(60, 0, 6, { label: 'CH(OH)CH3', ...(iso ? { isotope: iso } : {}), enhStereo: { type: 'and', group: 1 } }).id;
      d.addBond(c1, c2); d.addBond(c2, lab);
    });
    return d;
  };
  it('keeps the enhanced stereo group of the label\'s stereocentre, with a mass number or without, as a molfile does', () => {
    for (const iso of [13, 0]) {
      const lab = readMrv(writeMrvFile(drawn(iso)).text)!.mols.flatMap((m) => m.atoms).find((a) => a.sym === 'CH(OH)CH3');
      expect(lab?.iso, `${iso}`).toBe(iso || undefined);
      expect(lab?.enh, `${iso}`).toEqual({ type: 'and', group: 1 });
      expect(readMolfile(writeMolFile(drawn(iso)).text)!.atoms.find((a) => a.sym === 'CH(OH)CH3')?.enh).toEqual({ type: 'and', group: 1 });
    }
  });
});

describe('a damaged ChemDraw XML file', () => {
  it('is refused before it is parsed when nested too deep', () => {
    // (counted as it is parsed)
    const DEEP = 3_000;
    const text = `<?xml version="1.0"?><CDXML <!DOCTYPE d [<!-- " -->]>>${'<group>'.repeat(DEEP)}${'</group>'.repeat(DEEP)}<t a="1"/></CDXML>`;
    const parsed = vi.spyOn(DOMParser.prototype, 'parseFromString');
    try {
      expect(() => readCdxml(text)).toThrow(/nested/);
      expect(parsed).not.toHaveBeenCalled();
    } finally { parsed.mockRestore(); }
  }, 120_000);
});

describe('LaTeX typed deeper than is read as structure', () => {
  /** The text of every text node in an equation, in order, walked without calling itself. */
  const texts = (n: MathNode): string[] => {
    const out: string[] = [];
    const stack: unknown[] = [n];
    while (stack.length) {
      const x = stack.pop();
      if (Array.isArray(x)) { for (let k = x.length - 1; k >= 0; k--) stack.push(x[k]); continue; }
      if (!x || typeof x !== 'object') continue;
      const node = x as Record<string, unknown>;
      if (node.t === 'sym' && node.style === 'text') out.push(String(node.s));
      for (const v of Object.values(node).reverse()) if (v && typeof v === 'object') stack.push(v);
    }
    return out;
  };
  it('keeps a matrix nested past the limit whole in the text, its & and its own \\end with it', () => {
    const N = 300;
    const tex = `${'\\begin{matrix}'.repeat(N)}a & b${'\\end{matrix}'.repeat(N)}`;
    const deep = texts(parseMath(tex)).find((t) => t.includes('a'));
    expect(deep).toBeDefined();
    expect(deep).toContain('a & b');
    expect(deep!.match(/\\begin/g)?.length).toBe(deep!.match(/\\end/g)?.length);
  });
  it('keeps a matrix past the limit whole when another environment is inside it, to the matrix\'s own \\end', () => {
    const N = 300;
    const inner = '\\begin{pmatrix} \\begin{array}{c} x \\end{array} & b \\end{pmatrix}';
    const tex = `${'\\begin{matrix}'.repeat(N)}${inner} & c${'\\end{matrix}'.repeat(N)}`;
    const deep = texts(parseMath(tex)).find((t) => t.includes('pmatrix'));
    expect(deep).toBeDefined();
    expect(deep).toContain('\\end{array} & b \\end{pmatrix} & c');
    // (to the \end of the matrix it began at, each environment's \begin with its \end)
    expect(deep!.match(/\\begin/g)?.length).toBe(deep!.match(/\\end/g)?.length);
  });
  it('keeps a row break in a matrix past the limit as it was typed, with both its backslashes', () => {
    const N = 300;
    const tex = `${'\\begin{matrix}'.repeat(N)}a & b \\\\ c & d${'\\end{matrix}'.repeat(N)}`;
    const deep = texts(parseMath(tex)).find((t) => t.includes('a &'));
    expect(deep).toContain('a & b \\\\ c & d');
  });
});

describe('LaTeX too deep to be read as structure, shown as its text', () => {
  /** The text of every text node in an equation, in order, walked without calling itself. */
  const texts = (n: MathNode): string[] => {
    const out: string[] = [];
    const stack: unknown[] = [n];
    while (stack.length) {
      const x = stack.pop();
      if (Array.isArray(x)) { for (let k = x.length - 1; k >= 0; k--) stack.push(x[k]); continue; }
      if (!x || typeof x !== 'object') continue;
      const node = x as Record<string, unknown>;
      if (node.t === 'sym' && node.style === 'text') out.push(String(node.s));
      for (const v of Object.values(node).reverse()) if (v && typeof v === 'object') stack.push(v);
    }
    return out;
  };
  it('keeps every command with its backslash, a one-character one too: \\{, \\, and \\\\ as typed', () => {
    const N = 300;
    // (past the limit in a group, and in an argument)
    for (const [open, close] of [['{', '}'], ['\\hat{', '}']]) {
      const inner = '\\{x\\} \\, y \\\\ z';
      const tex = `${open.repeat(N)}${inner}${close.repeat(N)}`;
      const all = texts(parseMath(tex)).join('');
      expect(all, open).toContain(inner);
    }
    // (\text still shows \% as %)
    expect(texts(parseMath('\\text{50\\%}'))).toEqual(['50%']);
  });
});
