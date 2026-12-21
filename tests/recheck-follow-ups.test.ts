// @vitest-environment jsdom
// Follow-ups to an outside recheck of merged fixes: Marvin groups and more. Every file is built in the
// tests. Chemistry: butan-2-ol, CH3CH2CH(OH)CH3, has one stereocentre, C2 (Clayden, Greeves and
// Warren, Organic Chemistry, 2nd ed., ch. 14); enhanced stereo "and" groups as BIOVIA CTfile Formats.
import { describe, expect, it, vi } from 'vitest';
import { readMolfile, readMrv, writeMolFile, writeMrvFile } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
import { Doc } from '../src/model';
import { parseMath, type MathNode } from '../src/document/math';

describe('a Marvin file whose group is drawn out at many placeholders', () => {
  // (no source needed: a made-up group of two carbons joined by B bonds, as a damaged file may list
  // them, and M placeholders that name it; the group is no label, so each placeholder is drawn out)
  const B = 4000, M = 60;
  const group = `<molecule id="sg1" role="SuperatomSgroup" title="Big"><atomArray atomID="g0 g1" elementType="C C" x2="0 1" y2="0 0" sgroupAttachmentPoint="1 0"/><bondArray>${Array.from({ length: B }, () => '<bond atomRefs2="g0 g1" order="1"/>').join('')}</bondArray></molecule>`;
  const rs = Array.from({ length: M }, (_, k) => `r${k}`);
  const mrv = `<cml><MDocument><MChemicalStruct><molecule><atomArray atomID="c ${rs.join(' ')}" elementType="C ${rs.map(() => 'R').join(' ')}" sgroupRef="0 ${rs.map(() => 'sg1').join(' ')}" x2="0 ${rs.map((_, k) => k + 1).join(' ')}" y2="0 ${rs.map(() => 1).join(' ')}"/><bondArray>${rs.map((r) => `<bond atomRefs2="c ${r}" order="1"/>`).join('')}</bondArray>${group}</molecule></MChemicalStruct></MDocument></cml>`;
  it('stops drawing out a very large group once the bonds it adds pass the limit, as for its atoms', () => {
    const scene = readMrv(mrv)!;
    const bonds = scene.mols.reduce((t, m) => t + m.bonds.length, 0);
    // (M x B is 240,000 bonds; drawing out stops near the 40,000 the groups may add)
    expect(bonds).toBeLessThanOrEqual(40_000 + B + M);
    expect(bonds).toBeGreaterThan(B);
  });
});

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
});
