// The two high findings of the 5.6 review of SI Project: a compiled scheme's repeat brackets and
// chiral flags, and text typed in the Live Preview at the start of a paragraph after a figure.
import { describe, expect, it } from 'vitest';
import { drawScheme, SCHEME_DEFAULTS, type DrawBox } from '../src/si/scheme-draw';
import { drawingMolfileToKeep, keptMolfileDoc } from '../src/io/chem-formats';
import { repeatGroups } from '../src/chem/polymer';
import { chiralPrefs, flagOwners } from '../src/chem/chiral-flag';
import { applyPrintedChange, applyToRaw } from '../src/si/preview-edit';
import { ACS_1996 } from '../src/style';
import { Doc, type Contents } from '../src/model';

const line = (n: number, w = 3): string => String(n).padStart(w);
const atom = (x: number, y: number, sym: string): string => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
/** CH3-[CH2]4-CH3 (hexane), as the molfile an SI compound drawn with a numbered CH2 group is kept as. */
const HEXANE = ((): string => {
  const d = new Doc(), L = ACS_1996.bondLength;
  d.style = { ...ACS_1996 };
  d.edit('draw', () => {
    const [a, b, c] = [d.addAtom(0, 0), d.addAtom(L, -L / 2), d.addAtom(2 * L, 0)];
    d.addBond(a.id, b.id); d.addBond(b.id, c.id);
    d.addShape({ kind: 'bracket', bracket: 'square', x1: L / 2, y1: L / 2, x2: L / 2, y2: -L * 1.2 });
    d.addShape({ kind: 'bracket', bracket: 'square', x1: 1.5 * L, y1: -L * 1.2, x2: 1.5 * L, y2: L / 2, repeat: '4' });
  });
  return drawingMolfileToKeep(d);
})();
/** (R)- or (S)-butan-2-ol with the molfile's chiral flag set: one enantiomer. */
const BUTANOL = ['', '  Example', '', '  5  4  0  0  1  0  0  0  0  0999 V2000',
  atom(0, 0, 'C'), atom(0.866, 0.5, 'C'), atom(1.732, 0, 'C'), atom(2.598, 0.5, 'C'), atom(0.866, 1.5, 'O'),
  ...[[1, 2, 0], [2, 3, 0], [3, 4, 0], [2, 5, 1]].map(([a, b, s]) => `${line(a)}${line(b)}  1${line(s)}`),
  'M  END', ''].join('\n');

const of = (mol: string): Contents => keptMolfileDoc(mol, ACS_1996)!.contents();
const box = (mol: string): DrawBox => ({ contents: of(mol), label: [{ text: '1' }], yieldText: '' });
const drawn = (c: Contents): Doc => { const d = new Doc(); d.style = { ...ACS_1996 }; d.restoreContents(c); return d; };

describe('a compiled scheme keeps what is drawn round its structures', () => {
  it('prints a repeat unit’s brackets and number, round the same atoms', () => {
    expect(of(HEXANE).shapes.filter((s) => s.kind === 'bracket')).toHaveLength(2);
    const got = drawScheme([box(HEXANE)], [{ top: [{ text: 'heat' }], bottom: [], products: [box(HEXANE), box(BUTANOL)] }], SCHEME_DEFAULTS, 2000)!;
    const d = drawn(got.contents);
    const groups = repeatGroups(d);
    expect(groups.map((g) => g.text)).toEqual(['4', '4']);
    for (const g of groups) {
      expect(g.inner).toHaveLength(1);
      expect(g.crossing).toHaveLength(2);
      expect(d.degree(g.inner[0])).toBe(2);
    }
    // (each group in its own structure)
    expect(new Set(groups.map((g) => g.inner[0])).size).toBe(2);
  });

  it('prints an Abs flag, stuck to its own structure', () => {
    const got = drawScheme([box(BUTANOL)], [{ top: [], bottom: [], products: [box(HEXANE), box(BUTANOL)] }], SCHEME_DEFAULTS, 2000)!;
    const d = drawn(got.contents);
    const owners = flagOwners(d);
    expect([...owners.values()].map((s) => s.symbol)).toEqual(['Absolute', 'Absolute']);
    for (const s of owners.values()) {
      const a = d.atoms.get(s.pin!.ref[0])!;
      expect(d.fragmentOf(a.id).size).toBe(5);
      // the pin knows where the flag is now, so it isn't taken for one moved by hand
      expect(s.pin!.was.x).toBeCloseTo((s.x1 + s.x2) / 2, 6);
      expect(s.pin!.was.y).toBeCloseTo((s.y1 + s.y2) / 2, 6);
      expect(Math.abs(s.x2 - a.x)).toBeLessThan(ACS_1996.bondLength * 2);
    }
  });

  it('prints a Rac flag when wedges alone are read as one enantiomer', () => {
    const was = chiralPrefs.unflagged;
    chiralPrefs.unflagged = 'absolute';
    try {
      const racemic = BUTANOL.replace('  5  4  0  0  1', '  5  4  0  0  0');
      const got = drawScheme([box(racemic)], [], SCHEME_DEFAULTS, 2000)!;
      expect(got.contents.shapes.map((s) => s.symbol)).toEqual(['Racemic']);
    } finally { chiralPrefs.unflagged = was; }
  });

  it('sizes the brackets of a structure in the conditions with it', () => {
    const got = drawScheme([box(BUTANOL)], [{ top: [{ text: 'heat' }], bottom: [{ text: 'rt' }], products: [box(BUTANOL)], topStructures: [of(HEXANE)], bottomStructures: [of(HEXANE), of(BUTANOL)] }], { ...SCHEME_DEFAULTS, cond_structure_pct: 50 }, 2000)!;
    const d = drawn(got.contents);
    const full = of(HEXANE).shapes.find((s) => s.kind === 'bracket')!;
    const tall = Math.abs(full.y2 - full.y1);
    const groups = repeatGroups(d);
    expect(groups.map((g) => [g.text, g.inner.length, g.crossing.length])).toEqual([['4', 1, 2], ['4', 1, 2]]);
    for (const g of groups) {
      expect(Math.abs(g.label.y2 - g.label.y1)).toBeCloseTo(tall / 2, 4);
      expect(g.label.repeatLook!.size).toBeCloseTo(0.75 * ACS_1996.labelSize / 2, 6);
    }
    // over and under the arrow, its brackets and number clear of it and of the words
    const y = got.contents.arrows[0].tail.y;
    expect(Math.max(groups[0].label.y1, groups[0].label.y2)).toBeLessThan(y);
    expect(Math.min(groups[1].label.y1, groups[1].label.y2)).toBeGreaterThan(y);
  });

  it('ties a variable attachment to its own ring, and a crossing to its own bonds', () => {
    const d = new Doc(), L = ACS_1996.bondLength;
    d.style = { ...ACS_1996 };
    d.edit('draw', () => {
      const ring = Array.from({ length: 6 }, (_, i) => d.addAtom(L * Math.sin((i * Math.PI) / 3), -L * Math.cos((i * Math.PI) / 3)).id);
      const bonds = ring.map((a, i) => d.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2).id);
      const mid = d.addAtom(0, 0, 0, { multi: [ring[1], ring[2], ring[3]], ringOf: ring }).id;
      d.addBond(mid, d.addAtom(2 * L, 0, 17).id, 1, 'solid', { crossing: [bonds[1]] });
    });
    const variable: DrawBox = { contents: d.contents(), label: [], yieldText: '' };
    const got = drawScheme([box(BUTANOL), variable], [{ top: [], bottom: [], products: [variable] }], SCHEME_DEFAULTS, 2000)!;
    const out = drawn(got.contents);
    const mids = got.contents.atoms.filter((a) => a.multi);
    expect(mids).toHaveLength(2);
    for (const a of mids) {
      expect(a.ringOf).toHaveLength(6);
      const ring = out.fragmentOf(a.ringOf![0]);
      expect(a.ringOf!.every((x) => ring.has(x)) && a.multi!.every((x) => ring.has(x))).toBe(true);
      const over = got.contents.bonds.find((b) => b.crossing && (b.a1 === a.id || b.a2 === a.id))!.crossing!;
      expect(over).toHaveLength(1);
      expect(ring.has(out.bonds.get(over[0])!.a1)).toBe(true);
    }
  });

  it('leaves room for the flag and brackets, and keeps the structure itself on the arrow’s line', () => {
    const got = drawScheme([box(BUTANOL)], [{ top: [], bottom: [], products: [box(HEXANE)] }], SCHEME_DEFAULTS, 2000)!;
    const flag = got.contents.shapes.find((s) => s.symbol === 'Absolute')!;
    const id = got.contents.captions[0];
    expect(id.y).toBeGreaterThan(flag.y2);
    const arrow = got.contents.arrows[0];
    expect(flag.x2).toBeLessThan(arrow.tail.x);
    const b = got.contents.shapes.filter((s) => s.kind === 'bracket');
    for (const s of b) expect(Math.min(s.x1, s.x2)).toBeGreaterThan(arrow.head.x);
    const ys = got.contents.atoms.slice(0, 5).map((a) => a.y);
    expect(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - arrow.tail.y)).toBeLessThan(ACS_1996.bondLength / 2);
  });
});

describe('typing in the Live Preview at the start of a paragraph after a figure or table', () => {
  // (a figure with its own caption: the section prints only its own paragraphs, and the "!figure" line nothing)
  const printed = 'Intro.\nThe yield rose.';
  const at = printed.indexOf('The');
  for (const [what, between] of [
    ['a figure', '!figure{f-1}\n'], ['a table', '!table{t-1}\n'], ['a figure set to one side', '!align{right} !figure{f-1}\n'],
    ['a figure still with an old caption', '!figure{f-1} Zq\n'], ['two figures', '!figure{f-1}\n!figure{f-2}\n'],
    ['an empty line', '\n'], ['empty lines round a figure', '\n!figure{f-1}\n\n'],
  ] as const) {
    it(`goes into that paragraph, after ${what}`, () => {
      const raw = `Intro.\n${between}The yield rose.`;
      expect(applyToRaw(raw, printed, at, at, 'However, ', true)).toBe(`Intro.\n${between}However, The yield rose.`);
      expect(applyPrintedChange(raw, printed, 'Intro.\nHowever, The yield rose.', true)).toBe(`Intro.\n${between}However, The yield rose.`);
      // (and at the end of the paragraph before, it stays there)
      expect(applyToRaw(raw, printed, at - 1, at - 1, ' More.', true)).toBe(`Intro. More.\n${between}The yield rose.`);
    });
  }

  it('goes after the marker of a heading, or into bold text, that follows the figure', () => {
    expect(applyToRaw('Intro.\n!figure{f-1}\n# The yield rose.', printed, at, at, 'X ', true)).toBe('Intro.\n!figure{f-1}\n# X The yield rose.');
    expect(applyToRaw('Intro.\n!figure{f-1}\n**The** yield rose.', printed, at, at, 'X ', true)).toBe('Intro.\n!figure{f-1}\nX **The** yield rose.');
  });

  it('Enter there makes the new paragraph after the figure', () => {
    expect(applyToRaw('Intro.\n!figure{f-1}\nThe yield rose.', printed, at, at, 'New.\n', true)).toBe('Intro.\n!figure{f-1}\nNew.\nThe yield rose.');
  });

  it('works when the text begins with the figure', () => {
    expect(applyToRaw('!figure{f-1}\n# The end', 'The end', 0, 0, 'X ', true)).toBe('!figure{f-1}\n# X The end');
    expect(applyToRaw('!figure{f-1}\n# The end', 'The end', 0, 0, 'New\n', true)).toBe('!figure{f-1}\nNew\n# The end');
  });

  it('a figure’s caption printed from the section text still takes what is typed at its start', () => {
    expect(applyToRaw('Intro\n!figure{f1} Caption', 'Intro\nCaption', 6, 6, 'A ', true)).toBe('Intro\n!figure{f1} A Caption');
  });
});
