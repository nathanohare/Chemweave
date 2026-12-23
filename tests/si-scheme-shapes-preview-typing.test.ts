// A compiled scheme keeps its structures' repeat brackets and chiral flags, and text typed in the Live
// Preview beside a figure or table is saved in its own paragraph.
import { describe, expect, it } from 'vitest';
import { drawScheme, SCHEME_DEFAULTS, type DrawBox } from '../src/si/scheme-draw';
import { drawingMolfileToKeep, keptMolfileDoc } from '../src/io/chem-formats';
import { repeatGroups } from '../src/chem/polymer';
import { chiralPrefs, flagOwners } from '../src/chem/chiral-flag';
import { applyPrintedChange, applyToRaw, hiddenObjects, keptCaptionsOf, printedOf, takeOut } from '../src/si/preview-edit';
import { captionSrc, frontSrc, sectionSrc } from '../src/si/source-map';
import { markupFormat } from '../src/si/preview-format';
import { ACS_1996 } from '../src/style';
import { Doc, flagTextSize, type Contents, type Shape } from '../src/model';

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

  it('draws a bracket’s and a flag’s lines as thin as a structure made small', () => {
    const at = (pct: number, bold = false): Shape[] => {
      const c = of(HEXANE), top = { ...c, shapes: [...c.shapes.map((s) => (bold ? { ...s, bold } : s)), ...of(BUTANOL).shapes.map((s) => ({ ...s, pin: undefined }))] };
      return drawScheme([box(HEXANE)], [{ top: [], bottom: [], products: [], topStructures: [top] }], { ...SCHEME_DEFAULTS, cond_structure_pct: pct }, 2000)!.contents.shapes.slice(-3);
    };
    const lw = ACS_1996.lineWidth;
    expect(at(20).map((s) => s.lineWidth)).toEqual([lw * 0.2, lw * 0.2, lw * 0.2]);
    expect(at(20, true).map((s) => s.lineWidth)).toEqual([lw * 2.5 * 0.2, lw * 2.5 * 0.2, lw * 0.2]);
    // (at full size they keep the drawing's line width, not one of their own)
    expect(at(100).every((s) => s.lineWidth === undefined)).toBe(true);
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

describe('a compiled scheme lays out a structure with a flag', () => {
  it('sizes the flag’s word with a structure in the conditions', () => {
    const full = flagTextSize(of(BUTANOL).shapes.find((s) => s.symbol === 'Absolute')!);
    const got = drawScheme([box(HEXANE)], [{ top: [{ text: 'heat' }], bottom: [], products: [box(HEXANE)], topStructures: [of(BUTANOL)] }], { ...SCHEME_DEFAULTS, cond_structure_pct: 70 }, 2000)!;
    expect(flagTextSize(got.contents.shapes.find((s) => s.symbol === 'Absolute')!)).toBeCloseTo(0.7 * full, 4);
  });

  it('keeps a flag clear of a structure made very small', () => {
    const c = of(BUTANOL), full = c.shapes.find((s) => s.symbol === 'Absolute')!;
    const lowest = (atoms: readonly { y: number }[]): number => Math.max(...atoms.map((a) => a.y));
    const gap = full.y1 - lowest(c.atoms);
    expect(gap).toBeGreaterThan(0);
    const got = drawScheme([box(HEXANE)], [{ top: [], bottom: [], products: [], topStructures: [c] }], { ...SCHEME_DEFAULTS, cond_structure_pct: 10 }, 2000)!;
    const flag = got.contents.shapes.find((s) => s.symbol === 'Absolute')!, own = got.contents.atoms.slice(-5);
    expect(flag.y1 - lowest(own)).toBeCloseTo(gap * 0.1, 6);
    // (its pin holds it there: it isn't taken for one moved by hand)
    expect(flag.pin!.was.y).toBeCloseTo((flag.y1 + flag.y2) / 2, 6);
    const a = own.find((x) => x.id === flag.pin!.ref[0])!;
    expect(a.y + flag.pin!.at.y).toBeCloseTo((flag.y1 + flag.y2) / 2, 6);
    // the same with another piece lower down than the flag
    const L = ACS_1996.bondLength, na = { ...c.atoms[0], id: 99, z: 11, x: 0, y: full.y2 + L };
    const two = drawScheme([box(HEXANE)], [{ top: [], bottom: [], products: [], topStructures: [{ ...c, atoms: [...c.atoms, na] }] }], { ...SCHEME_DEFAULTS, cond_structure_pct: 10 }, 2000)!;
    const flag2 = two.contents.shapes.find((s) => s.symbol === 'Absolute')!;
    expect(flag2.y1 - lowest(two.contents.atoms.slice(-6, -1))).toBeCloseTo(gap * 0.1, 6);
    // above the structure, it grows upward
    const over: Contents = { ...c, shapes: [{ ...full, pin: undefined, y1: -60, y2: -60 + (full.y2 - full.y1) }] };
    const high = drawScheme([box(HEXANE)], [{ top: [], bottom: [], products: [], topStructures: [over] }], { ...SCHEME_DEFAULTS, cond_structure_pct: 10 }, 2000)!;
    const up = high.contents.shapes.find((s) => s.symbol === 'Absolute')!, top = Math.min(...high.contents.atoms.slice(-5).map((x) => x.y));
    expect(top - up.y2).toBeCloseTo((Math.min(...c.atoms.map((x) => x.y)) - over.shapes[0].y2) * 0.1, 6);
  });

  it('centers the ID and yield under the structure, not under it and its flag', () => {
    const c = of(BUTANOL);
    const flag = c.shapes.find((s) => s.symbol === 'Absolute')!;
    // (the flag moved well to the right of the structure)
    const far = 5 * ACS_1996.bondLength;
    const wide: Contents = { ...c, shapes: [{ ...flag, x1: flag.x1 + far, x2: flag.x2 + far }] };
    const at = (contents: Contents): number[] => {
      const got = drawScheme([{ contents, label: [{ text: '1' }], yieldText: '90%' }], [], SCHEME_DEFAULTS, 2000)!;
      return got.contents.captions.map((t) => t.x - got.contents.atoms[0].x);
    };
    const alone = at({ ...c, shapes: [] });
    expect(alone).toHaveLength(2);
    at(wide).forEach((x, i) => expect(x).toBeCloseTo(alone[i], 4));
  });

  it('gives each copy of a grouped structure its own group', () => {
    const c = of(BUTANOL);
    const grouped: Contents = { ...c, shapes: [], atoms: c.atoms.map((a) => ({ ...a, grp: 1 })) };
    const got = drawScheme([{ contents: grouped, label: [], yieldText: '' }], [{ top: [], bottom: [], products: [{ contents: grouped, label: [], yieldText: '' }] }], SCHEME_DEFAULTS, 2000)!;
    expect(new Set(got.contents.atoms.map((a) => a.grp)).size).toBe(2);
  });
});

/** The Live Preview's text of a section: its printed paragraphs, those of `null` a figure or other text of its own between them. */
const page = (...paras: (string | null)[]): { text: string; spans: { start: number; end: number; src: string }[] } => {
  let text = '';
  const spans: { start: number; end: number; src: string }[] = [];
  for (const p of paras) {
    if (p) spans.push({ start: text.length, end: text.length + p.length, src: 's:s-1:@text' });
    text += (p ?? 'Figure S1. A plot.') + '\n';
  }
  return { text, spans };
};
const marked = (...paras: (string | null)[]): string => { const { text, spans } = page(...paras); return printedOf(text, spans, 's:s-1:@text').marked; };
/** The section's stored text after each of the texts typed, written one after the other. */
const typedIn = (raw: string, ...prints: string[]): string | null => {
  let out: string | null = raw;
  for (let i = 1; i < prints.length && out !== null; i++) out = applyPrintedChange(out, prints[i - 1], prints[i], true);
  return out;
};

describe('typing in the Live Preview beside a figure or table', () => {
  const lines = [['a figure', '!figure{f-1}'], ['a table', '!table{t-1}'], ['a figure set to one side', '!align{right} !figure{f-1}'], ['a figure with its old caption', '!figure{f-1} The spectrum']] as const;
  for (const [what, object] of lines) {
    const raw = `Intro.\n${object}\nThe yield rose.`;
    const was = marked('Intro.', null, 'The yield rose.');
    it(`a new paragraph before ${what} stays before it`, () => {
      expect(typedIn(raw, was, marked('Intro.\n', null, 'The yield rose.'), marked('Intro.\nNe', null, 'The yield rose.'), marked('Intro.\nNew', null, 'The yield rose.'))).toBe(`Intro.\nNew\n${object}\nThe yield rose.`);
      expect(typedIn(raw, was, marked('Intro.\nNew text.', null, 'The yield rose.'))).toBe(`Intro.\nNew text.\n${object}\nThe yield rose.`);
    });
    it(`a new paragraph after ${what} stays after it`, () => {
      expect(typedIn(raw, was, marked('Intro.', null, '\nThe yield rose.'), marked('Intro.', null, 'Ne\nThe yield rose.'))).toBe(`Intro.\n${object}\nNe\nThe yield rose.`);
    });
    it(`the first word after ${what} changes in its own paragraph`, () => {
      expect(typedIn(raw, was, marked('Intro.', null, 'Then, the yield rose.'))).toBe(`Intro.\n${object}\nThen, the yield rose.`);
      expect(typedIn(raw, was, marked('Intro.', null, 'A yield rose.'))).toBe(`Intro.\n${object}\nA yield rose.`);
      expect(typedIn(raw, was, marked('Intro.', null, 'Today, The yield rose.'))).toBe(`Intro.\n${object}\nToday, The yield rose.`);
    });
    it(`the paragraphs on both sides of ${what} can’t be joined through it`, () => {
      expect(typedIn(raw, was, marked('Intro.The yield rose.'))).toBeNull();
      expect(typedIn(raw, was, marked('Intyield rose.'))).toBeNull();
    });
    it(`a paragraph before ${what} is deleted without it`, () => {
      expect(typedIn(`One.\nThe first.\n${object}\nThe yield rose.`, marked('One.', 'The first.', null, 'The yield rose.'), marked('One.', null, 'The yield rose.'))).toBe(`One.\n${object}\nThe yield rose.`);
    });
  }

  it('works before a heading, and at the end of the text', () => {
    expect(typedIn('Intro.\n!figure{f-1} The plot\n# The end', marked('Intro.', null, 'The end'), marked('Intro.\n', null, 'The end'), marked('Intro.\nX', null, 'The end'))).toBe('Intro.\nX\n!figure{f-1} The plot\n# The end');
    expect(typedIn('Intro.\n!figure{f-1} Intro plot', marked('Intro.', null), marked('Intro. More', null), marked('Intro. More\n', null), marked('Intro. More\nX', null))).toBe('Intro. More\nX\n!figure{f-1} Intro plot');
  });

  it('formatting the first word leaves the figure’s caption as it is', () => {
    expect(markupFormat('Intro.\n!figure{f-1} The spectrum\nThe yield rose.', 'Intro.\nThe yield rose.', 7, 10, { bold: true }).raw).toBe('Intro.\n!figure{f-1} The spectrum\n**The** yield rose.');
  });

  it('a caption that does print from the text is still lined up', () => {
    const raw = '!figure{f-1} The spectrum\nThe yield rose.\n!figure{f-2} The other';
    expect(applyPrintedChange(raw, marked('The spectrum', 'The yield rose.', 'The other'), marked('The new spectrum', 'The yield rose.', 'The other'), true)).toBe(raw.replace('The spectrum', 'The new spectrum'));
    // (one of the two kept with its figure)
    expect(applyPrintedChange(raw, marked('The yield rose.', 'The other'), marked('The yield rose.', 'The new other'), true)).toBe(raw.replace('The other', 'The new other'));
  });
});

describe('Backspace at the start of a paragraph in the Live Preview', () => {
  const was = marked('Intro.', 'The end.'), now = marked('Intro.The end.');
  it('joins it to the one before, over empty lines', () => {
    expect(applyPrintedChange('Intro.\n\nThe end.', was, now, true)).toBe('Intro.The end.');
    expect(applyPrintedChange('Intro.\n\n\nThe end.', was, now, true)).toBe('Intro.The end.');
    expect(applyPrintedChange('Intro.\nThe end.', was, now, true)).toBe('Intro.The end.');
  });
  it('joins a heading as text', () => {
    expect(applyPrintedChange('Intro.\n\n# The end.', was, now, true)).toBe('Intro.The end.');
  });
  it('takes out a new empty paragraph only', () => {
    expect(typedIn('Intro.\nThe end.', was, marked('Intro.\n', 'The end.'), was)).toBe('Intro.\nThe end.');
    expect(typedIn('Intro.\nThe end.', was, marked('Intro.', '\nThe end.'), was)).toBe('Intro.\nThe end.');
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

describe('deleting beside a figure or table in the Live Preview', () => {
  const src = 's:s-1:@text';
  it('deletes an old caption without its figure, table or picture line', () => {
    for (const object of ['!figure{f-1}', '!table{t-1}', '!image{plot.png}', '!align{right} !figure{f-1}']) {
      for (const caption of ['Plot', '**Plot**']) {
        const raw = `Intro.\n${object} ${caption}\n# Next`;
        expect(applyPrintedChange(raw, marked('Intro.', 'Plot', 'Next'), marked('Intro.', 'Next'), true)).toBe(`Intro.\n${object} \n# Next`);
        // (the last paragraph, and the caption alone)
        expect(applyPrintedChange(`Intro.\n${object} ${caption}`, marked('Intro.', 'Plot'), marked('Intro.'), true)).toBe(`Intro.\n${object} `);
        expect(applyPrintedChange(`${object} ${caption}\nNext`, marked('Plot', 'Next'), marked('Next'), true)).toBe(`${object} \nNext`);
      }
    }
  });
  it('never deletes a captioned figure with the paragraphs round it', () => {
    expect(applyToRaw('Intro.\n!figure{f-1} Plot\nNext', 'Intro.\nPlot\nNext', 3, 13, '', true)).toBeNull();
  });
  it('deletes the last paragraph after a figure, and its heading’s marker', () => {
    expect(applyPrintedChange('Intro.\n!figure{f-1}\n# **End**', marked('Intro.', null, 'End'), marked('Intro.', null), true)).toBe('Intro.\n!figure{f-1}\n');
  });
  it('joins a paragraph with an alignment without leaving its brace', () => {
    expect(applyPrintedChange('Intro.\n!align{right} Results.', marked('Intro.', 'Results.'), marked('Intro.Results.'), true)).toBe('Intro.Results.');
    expect(applyPrintedChange('Intro.\n\n!align{right} H_{2}O', marked('Intro.', 'H2O'), marked('Intro.H2O'), true)).toBe('Intro.H_{2}O');
  });

  it('deletes the one selected of two paragraphs that read the same', () => {
    const raw = 'Same\n!figure{f-1}\n**Same**', was = marked('Same', null, 'Same');
    const one = marked('Same', null);
    expect(applyPrintedChange(raw, was, one, true, { start: 5, end: 9 })).toBe('Same\n!figure{f-1}\n');
    expect(applyPrintedChange(raw, was, one, true, { start: 0, end: 4 })).toBe('!figure{f-1}\n**Same**');
    const three = marked('Same', null, 'Same', 'Next');
    expect(applyPrintedChange(`${raw}\nNext`, three, marked('Same', null, 'Next'), true, { start: 5, end: 9 })).toBe('Same\n!figure{f-1}\nNext');
    // (what was deleted isn't what the texts say: read from the texts)
    expect(applyPrintedChange('One two', 'One two', 'One', true, { start: 0, end: 2 })).toBe('One');
  });
  it('follows Backspace letter by letter, and not a deletion somewhere else', () => {
    let took = takeOut(undefined, 8, 9);
    for (const at of [7, 6, 5]) took = takeOut(took!, at, at + 1);
    expect(took).toEqual({ start: 5, end: 9 });
    expect(takeOut({ start: 5, end: 6 }, 5, 7)).toEqual({ start: 5, end: 8 });
    expect(takeOut({ start: 5, end: 6 }, 1, 2)).toBeNull();
  });

  it('tells a printed caption from one kept with its figure by the text each line prints', () => {
    const lines = (raw: string, ...printed: string[]): number[] => hiddenObjects(raw, printed.join('\n')).map((l) => l.line);
    // (a line of a mention alone, or of formatting alone, prints no text of the section's)
    expect(lines('!figure{f-1} Plot\n@{c-1}', 'Plot')).toEqual([]);
    expect(lines('!figure{f-1} Plot\n** **', 'Plot')).toEqual([]);
    expect(applyPrintedChange('!figure{f-1} Plot\n@{c-1}', marked('Plot'), marked('Big Plot'), true)).toBe('!figure{f-1} Big Plot\n@{c-1}');
    // (two captions, one hidden: the hidden one names a compound)
    expect(lines('!figure{f-1} Plot of @{c-1}\n!figure{f-2} Other\nEnd', 'Other', 'End')).toEqual([0]);
    expect(lines('!figure{f-1} Plot of @{c-1}\n!figure{f-2} Other\nEnd', 'Plot of ', 'End')).toEqual([1]);
  });
  it('tells two captions that read the same apart by which one its figure keeps', () => {
    const raw = 'Intro.\n!figure{f-1} Plot\n!table{t-1} Plot\nEnd', printed = 'Intro.\nPlot\nEnd';
    const own = (...srcs: string[]) => keptCaptionsOf(sectionSrc('s-1'), new Set(srcs));
    const first = own(captionSrc('s-1', 'figure', 'f-1')), second = own(captionSrc('s-1', 'table', 't-1'));
    expect(hiddenObjects(raw, printed, first).map((l) => l.line)).toEqual([1]);
    expect(hiddenObjects(raw, printed, second).map((l) => l.line)).toEqual([2]);
    const big = marked('Intro.', 'Big Plot', 'End'), was = marked('Intro.', 'Plot', 'End');
    expect(applyPrintedChange(raw, was, big, true, null, first)).toBe('Intro.\n!figure{f-1} Plot\n!table{t-1} Big Plot\nEnd');
    expect(applyPrintedChange(raw, was, big, true, null, second)).toBe('Intro.\n!figure{f-1} Big Plot\n!table{t-1} Plot\nEnd');
    expect(applyToRaw(raw, printed, 7, 11, 'Graph', true, false, first)).toBe('Intro.\n!figure{f-1} Plot\n!table{t-1} Graph\nEnd');
    expect(markupFormat(raw, printed, 7, 11, { bold: true }, first).raw).toBe('Intro.\n!figure{f-1} Plot\n!table{t-1} **Plot**\nEnd');
    // (another section's, or none known: as before)
    expect(own(captionSrc('s-2', 'figure', 'f-1'))!('figure', 'f-1')).toBe(false);
    expect(keptCaptionsOf(sectionSrc('s-1'), new Set())).toBeUndefined();
    expect(keptCaptionsOf(frontSrc('general'), new Set([captionSrc('general', 'figure', 'f-1')]))!('figure', 'f-1')).toBe(true);
  });
  it('reads a pasted U+FFFF as a character, not a line break', () => {
    const got = printedOf('a\uffffb', [{ start: 0, end: 3, src }], src);
    expect(got.printed).toBe('a\ufffdb');
    expect(applyPrintedChange('ab', 'ab', got.marked, true)).toBe('a\ufffdb');
  });
});

describe('a molfile with brackets far outside the drawing', () => {
  it('leaves out a bracket whose coordinates no structure reaches', () => {
    const at = HEXANE.split('\n').findIndex((l) => l.startsWith('M  SDI'));
    const bad = HEXANE.split('\n').map((l, i) => (i === at ? l.slice(0, 13) + '      1e20'.repeat(4) : l)).join('\n');
    const c = of(bad);
    for (const s of c.shapes) expect(Math.max(...[s.x1, s.y1, s.x2, s.y2].map(Math.abs))).toBeLessThan(1e6);
    expect(drawScheme([{ contents: c, label: [], yieldText: '' }], [], SCHEME_DEFAULTS, 2000)!.contents.atoms.every((a) => Math.abs(a.x) < 1e6)).toBe(true);
  });
  it('finds the atoms near a place however far out it is', () => {
    const d = new Doc();
    d.edit('draw', () => { d.addAtom(1e20, 0); d.addAtom(0, 0); });
    expect(d.atomsNear({ x: 1e20, y: 0 }, 10)).toHaveLength(1);
    expect(d.atomsIn({ x1: 1e20, y1: -1, x2: 1e20, y2: 1 })).toHaveLength(1);
  });
});
