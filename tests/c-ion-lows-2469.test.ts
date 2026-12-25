// @vitest-environment jsdom
//
// Small faults the outside review of a merged group found (coordinators #2469), and what was left of racemate labels and "dec."
// (#2433). Every drawing, sheet and page is made here.

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { ionLabel, isStateLabel } from '../src/chem/polymer';
import { toMolfile } from '../src/chem/molfile';
import { ionOfOneMass } from '../src/chem/species';
import { saysItBreaksDown } from '../src/chem/source-values';
import { bareId, compoundHeading, isIdLabel, newCompound, newPlan } from '../src/si/si-import';
import { pdfSpectra } from '../src/si/si-import-spectra';
import type { PdfPages } from '../src/si/si-import-pdf';
import type { Span } from '../src/si/ms-parse';
import { saltMolfile } from '../src/library/structures';
import { structures } from '../src/cli/ops';
import { drawnOutMolfile } from '../src/chem/molfile';
import { drawingMolfileToKeep, writeSdfFile } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { applyView, type CustomView } from '../src/sheet/views';
import { parseRange } from '../src/sheet/refs';
import { Workbook } from '../src/sheet/workbook';
import { htmlToRich } from '../src/text/html';
import { rGroupGrid } from '../src/ui/rgroup-grid';

const typed = (label: string) => { const d = new Doc(); d.edit('Draw', () => { const a = d.addAtom(100, 100); d.updateAtom(a.id, { label }); }); return d; };
const reopened = (label: string) => { const { doc } = readCdxml(writeCdxml(typed(label))); return { doc, atom: [...doc.atoms.values()][0] }; };

describe('an ion with its mass typed raised', () => {
  it('that has no hydrogens (¹⁸O⁻) opens again from a ChemDraw file as it was typed', () => {
    for (const label of ['¹⁸O⁻', '¹⁵N⁺', '¹³C⁻']) {
      const { doc, atom } = reopened(label);
      expect([atom.label, atom.isotope || 0, atom.charge || 0], label).toEqual([label, 0, 0]);
      expect(ionOfOneMass(atom.label!, 0), label).toMatchObject({ iso: Number(label.slice(0, 2).normalize('NFKC')) });
      expect(doc.atoms.size).toBe(1);
    }
  });
  it('with a space before or after it is the same ion', () => {
    for (const label of [' ²³Na⁺', '²³Na⁺ ']) {
      const { doc, atom } = reopened(label);
      expect(atom, label).toMatchObject({ z: 11, isotope: 23, charge: 1 });
      expect(atom.hideCharge, label).toBeFalsy();
      expect(toMolfile(doc, doc.atoms.keys()).unknownLabels, label).toEqual([]);
    }
  });
  it('says nothing of an atom it is not written before', () => {
    expect(ionOfOneMass('¹⁸H₃O⁺', 0)).toBeNull();
    expect(ionOfOneMass('¹⁸HO⁻', 0)).toBeNull();
    expect(ionOfOneMass('¹⁸OH⁻', 0)).toMatchObject({ z: 8, iso: 18 });
  });
});

describe('brackets marked with a double dagger', () => {
  it('are a transition state\'s with the sign before a dot or a charge, too', () => {
    for (const t of ['‡', '‡•', '•‡', '‡2']) expect([ionLabel(t), isStateLabel(t)], t).toEqual([true, true]);
    for (const t of ['‡+', '+‡', '‡2−', '•+']) expect([ionLabel(t), isStateLabel(t)], t).toEqual([true, false]);
    for (const t of ['n', '2', '', '‡n', '‡‡']) expect(ionLabel(t), t).toBe(false);
  });
});

describe('pasted white text', () => {
  const color = (style: string) => htmlToRich(`<p style="${style}"><span style="color:#ffffff">Yield</span></p>`).runs.find((r) => r.text.includes('Yield'))!.color;
  it('is not left white over a color the style mixes', () => {
    // (light-dark() shows the second color in a dark theme: white on white)
    expect(color('background:light-dark(#000000, #ffffff)')).toBeUndefined();
    expect(color('background:#000000;background-image:linear-gradient(color-mix(in srgb, white, black), #000)')).toBeUndefined();
  });
  it('is read against a pale gradient, and against the color under one that fades out', () => {
    // (pale over a dark color that it covers)
    expect(color('background:linear-gradient(#ffffff, #eeeeee), #000000')).toBe('#ffffff');
    // (see-through at one end, over a dark one)
    expect(color('background-color:#000000;background-image:linear-gradient(#ffffff, rgba(0,0,0,0))')).toBeUndefined();
  });
});

describe('the R-Group Table', () => {
  afterEach(() => document.body.replaceChildren());
  const item = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent === name)!;
  it('puts a shown structure away with Escape wherever the focus is, and stays open', () => {
    const g = rGroupGrid(['R1'], [{ values: ['Me'] }], { preview: () => document.createElement('canvas') });
    const cancel = document.createElement('button');
    document.body.append(g.el, cancel);
    const esc = () => { const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); cancel.dispatchEvent(e); return e.defaultPrevented; };
    g.el.querySelector<HTMLButtonElement>('button[aria-label="Move Compound 1"]')!.click();
    item('Show Structure').click();
    expect([!!document.querySelector('.rg-preview'), esc(), !!document.querySelector('.rg-preview')]).toEqual([true, true, false]);
    // (the next one is the window's)
    expect(esc()).toBe(false);
  });
  it('names a column by whole characters of what is in it', () => {
    const g = rGroupGrid(['R1'], [{ values: ['Me'] }], {});
    document.body.append(g.el);
    const add = () => [...g.el.querySelectorAll<HTMLButtonElement>('thead button')].find((b) => b.textContent === '+')!.click();
    add(); item('Custom Column').click();
    const cell = g.el.querySelector<HTMLInputElement>('.rg-own input')!, text = `${'a'.repeat(19)}\u{1d6fc}b`;
    cell.value = text; cell.dispatchEvent(new Event('input', { bubbles: true }));
    g.el.querySelector<HTMLButtonElement>('button[aria-label^="Move Column"], button[aria-label*="olumn"]')!.click();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => /^(?:Delete|Remove)/.test(b.textContent!))!.click();
    add();
    expect([...document.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent)).toContain(`Column with ${'a'.repeat(19)}\u{1d6fc}`);
  });
});

describe('a custom view of an earlier version', () => {
  it('takes no row for filtered where its filter has no condition', () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.edit('Fill', () => { ['Run', '1', '2', '3'].forEach((t, r) => s.setInput(r, 0, t)); s.setFilter({ range: parseRange('A1:A4')!, conditions: {} }); s.setRowHidden(2, true, 'filter'); });
    const view = { name: 'Old', activeSheet: 'S', hiddenAndFilters: true, printSettings: false, sheets: [{ sheet: 'S', hiddenRows: [2], hiddenCols: [], view: null, filter: { range: parseRange('A1:A4')!, conditions: {} } }] } as unknown as CustomView;
    wb.edit('View', () => { applyView(wb, view); });
    expect(s.hiddenRows.get(2)).not.toBe('filter');
    expect(s.hiddenRows.has(2)).toBe(true);
  });
});

describe('"dec." in a source\'s text', () => {
  it('is decomposition only where it says so', () => {
    expect(saysItBreaksDown('180 °C (dec)')).toBe(true);
    expect(saysItBreaksDown('bp 126 °C, dec. 1000 °C')).toBe(true);
    expect(saysItBreaksDown('DECOMP @ 120 °C')).toBe(true);
    // (a count of decimal places, and diethyl carbonate named in capitals)
    expect(saysItBreaksDown('126.00 °C, to 3 dec. places')).toBe(false);
    expect(saysItBreaksDown('126 °C in DEC (diethyl carbonate)')).toBe(false);
    expect(saysItBreaksDown('126 °C in DEC, dec. at 300 °C')).toBe(true);
  });
});

describe('a compound ID in an SI project', () => {
  it('is read with what says its structure is racemic, before it or after it', () => {
    for (const t of ['(RS)-3', 'DL-3', '3-rac', '(D,L)-12a', 'rel-4a', '3a (rac)', 'S4-rel', '(±)-5']) expect([isIdLabel(t), bareId(t)], t).toEqual([true, expect.stringMatching(/^S?\d/)]);
    expect(bareId('(RS)-3')).toBe('3');
    expect(bareId('3-rac')).toBe('3');
    expect(bareId('3a (rac)')).toBe('3a');
    expect(isIdLabel('3 rel to 4')).toBe(false);
  });
});

describe('a file another program wrote', () => {
  it('keeps the mass of an atom whose charge only its label shows', () => {
    const node = '<?xml version="1.0"?><CDXML CreationProgram="ChemDraw 25.0.2.14"><page id="1"><fragment id="2"><n id="3" p="0 0" Element="8" NumHydrogens="0" Isotope="18"><t><s>¹⁸O⁻</s></t></n></fragment></page></CDXML>';
    const atom = [...readCdxml(node).doc.atoms.values()][0];
    expect(atom.isotope).toBe(18);
  });
});

describe('a bracket that only marks a transition state', () => {
  it('is no repeat unit in an SD file either', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const at = [0, 14, 28, 42].map((x) => doc.addAtom(100 + x, 100).id);
      for (let i = 1; i < 4; i++) doc.addBond(at[i - 1], at[i], 1);
      const [l, r] = bracketsAround({ x1: 108, y1: 90, x2: 134, y2: 110 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '‡' });
    });
    expect(writeSdfFile(doc).text).not.toContain('SRU');
  });

  it('is no repeat unit in a drawn-out or a library molfile either, with a charge or a dot beside it', () => {
    for (const mark of ['\u2021', '\u2021+', '\u20212\u2212', '\u2022+']) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const at = [0, 14, 28, 42].map((x) => doc.addAtom(100 + x, 100).id);
        for (let i = 1; i < 4; i++) doc.addBond(at[i - 1], at[i], 1);
        const [l, r] = bracketsAround({ x1: 108, y1: 90, x2: 134, y2: 110 }, 'square');
        doc.addShape(l); doc.addShape({ ...r, repeat: mark });
      });
      const ids = [...doc.atoms.keys()];
      expect(drawnOutMolfile(doc, ids).molblock, mark).not.toContain('SRU');
      expect(saltMolfile(doc, { atoms: ids, ions: [] }, true), mark).not.toContain('SRU');
      expect(writeSdfFile(doc).text, mark).not.toContain('SRU');
    }
  });

  it('is no repeat unit in the Analysis panel or the command line either, with a charge beside it', async () => {
    // butane, CH3CH2CH2CH3, with its middle two carbons in brackets marked as a radical cation: 4 carbons
    // and 10 hydrogens, not an ethylene unit repeated (no source needed: the atoms are the ones drawn)
    for (const mark of ['\u2022+', '\u20212\u2212', '\u2021+']) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const at = [0, 14, 28, 42].map((x) => doc.addAtom(100 + x, 100).id);
        for (let i = 1; i < 4; i++) doc.addBond(at[i - 1], at[i], 1);
        const [l, r] = bracketsAround({ x1: 108, y1: 90, x2: 134, y2: 110 }, 'square');
        doc.addShape(l); doc.addShape({ ...r, repeat: mark });
      });
      const [one] = await structures(doc);
      expect(one.formula, mark).toBe('C4H10');
      expect(one.error, mark).toBeUndefined();
    }
  }, 30000);

  it('strips the same stereo after an ID in a PDF as elsewhere', () => {
    // (si-import-pdf.ts writes it out as a regular expression of its own: the two must say the same)
    const after = /const STEREO_AFTER = '(.*)';/.exec(readFileSync('src/si/si-import.ts', 'utf8'))![1].replace(/\\\\/g, '\\');
    const end = /const STEREO_END = \/(\S+)\$\/;/.exec(readFileSync('src/si/si-import-pdf.ts', 'utf8'))![1];
    expect(end).toBe(after);
  });
});

describe('a compound\u2019s heading written with the word "compound"', () => {
  it('is read whatever its case, and with what says its structure is racemic', () => {
    for (const t of ['Compound 3b', 'compound 3b', 'PRODUCT 3b', 'Compound 3b.']) expect(compoundHeading(t), t).toEqual(['', '3b']);
    for (const t of ['Compound (RS)-3a', 'Compound ent-3a', 'compound rel-3a:', 'Product 3a (rac)']) expect(compoundHeading(t), t).toEqual(['', '3a']);
  });
});

describe('what the second outside review of this group found', () => {
  it('leaves "-rac" and "-rel" out of a compound number, whatever the case of the word before it', () => {
    // (the word is read in either case on its own: reading the whole heading so made the ID's own letters
    // take the racemate's word after it, since an ID may end in one, as "3a-DA" does)
    for (const t of ['Compound 3-rac', 'compound 3-rac', 'Product 3-rel', 'PRODUCT 3-rel']) expect(compoundHeading(t), t).toEqual(['', '3']);
    for (const t of ['Compound 3a-rac', 'product 3a-rel']) expect(compoundHeading(t), t).toEqual(['', '3a']);
    // (a letter group after the number that is not a racemate's word is still part of the ID)
    expect(compoundHeading('Compound 3a-DA')).toEqual(['', '3a-DA']);
  });

  it('writes no repeat unit for an ion, a radical or a transition state in a whole drawing\u2019s molfile', () => {
    for (const mark of ['\u2021', '\u2021+', '\u20212\u2212', '\u2022+', '2+']) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const at = [0, 14, 28, 42].map((x) => doc.addAtom(100 + x, 100).id);
        for (let i = 1; i < 4; i++) doc.addBond(at[i - 1], at[i], 1);
        const [l, r] = bracketsAround({ x1: 108, y1: 90, x2: 134, y2: 110 }, 'square');
        doc.addShape(l); doc.addShape({ ...r, repeat: mark });
      });
      // (the file an SI project keeps for a compound, structure.mol)
      expect(drawingMolfileToKeep(doc), mark).not.toContain('SRU');
    }
  });
});

describe('a spectrum page in a PDF labeled with a number', () => {
  const SIZE = 10;
  const row = (text: string, y: number, wide = false): Span[] => (wide ? text.split('  ') : [text]).map((t, i) => ({ text: t, x0: 60 + i * 60, x1: 60 + i * 60 + t.length * 4, y0: y - 0.8 * SIZE, y1: y + 0.2 * SIZE, size: SIZE }));
  const pdf = (lines: [string, number, boolean?][]): PdfPages => ({
    spans: async () => lines.flatMap(([t, y, wide]) => row(t, y, wide)),
    size: async () => [600, 800],
    cut: async () => ({ data: new Uint8Array([1]), ext: '.png' }),
  } as unknown as PdfPages);
  const cids = async (label: string, ...ids: string[]): Promise<string[]> => (await pdfSpectra(
    pdf([['1H NMR (500 MHz, CDCl3)', 40], [label, 200], ['8  7  6  5  4  3  2  1  0', 770, true]]),
    { ...newPlan(), compounds: ids.map((id) => newCompound(id, '')) }, [1])).map((x) => x.cid);
  it('keeps the compound where what stands beside the number only says it is racemic', async () => {
    for (const label of ['(RS)-3', 'rel-3', 'DL-3', '(D,L)-3', 'rac-3', '3 (rac)']) expect(await cids(label, '1', '3'), label).toEqual(['3']);
    // (a word of the spectrum's own beside a number still names no compound)
    expect(await cids('3.02 H', '3')).toEqual(['']);
  });
});

describe('text pasted over a color the style mixes', () => {
  const color = (style: string) => htmlToRich(`<p style="${style}"><span style="color:#ffffff">Yield</span></p>`).runs.find((r) => r.text.includes('Yield'))!.color;
  it('is read against the color, however long the gradient over it', () => {
    const long = Array.from({ length: 60 }, (_, i) => `rgba(0, 0, 0, 0) ${i}%`).join(', ');
    // (see-through all the way: the color under it says, and pale text over a dark one is dropped, since the fill itself is not pasted)
    expect(color(`background:linear-gradient(${long}), #000000`)).toBeUndefined();
    expect(color(`background:linear-gradient(${long}), #ffffff`)).toBe('#ffffff');
  });
  it('is read against a mixture whose colors are given in hsl() or rgb()', () => {
    // (the 50% and 20% inside hsl() belong to the color, not to the share of the mixture)
    expect(color('background:color-mix(in srgb, hsl(0, 50%, 20%) 90%, white)')).toBeUndefined();
    expect(color('background:color-mix(in srgb, hsl(0, 100%, 95%) 90%, black)')).toBe('#ffffff');
  });
  it('is dropped where the mixture is half of a pale color and half of a dark one', () => {
    expect(color('background:color-mix(in srgb, white, black)')).toBeUndefined();
    expect(color('background:color-mix(in srgb, white 50%, black 50%)')).toBeUndefined();
    // (mostly white: the fill is pale, and white text on it is left as it was pasted)
    expect(color('background:color-mix(in srgb, white 90%, black)')).toBe('#ffffff');
    // (mostly black: pale text over it is dropped, as the fill is not pasted with it)
    expect(color('background:color-mix(in srgb, white 10%, black)')).toBeUndefined();
  });
});
