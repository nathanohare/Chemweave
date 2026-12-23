// @vitest-environment jsdom
//
// Fixes of coordinators issue 1913: one describe for each line of changes/c-signs-1913.md, in its order; each has a
// test that fails on the code before the fix.
// (no source needed: how formulas and charges are written, and signs moved about on the page)

import { describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow, type Shape } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { arrowTexts, setSideText } from '../src/chem/arrow-text';
import { chemText, readSpecies } from '../src/chem/species';
import { makeRoomForPair } from '../src/chem/lone-pairs';
import { Editor, applyCharge, freeCharge, removeShapeAndCharge, type Selection } from '../src/editor/editor';
import { copiedDrawing } from '../src/io/extract-drawing';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { parseHtmlTable } from '../src/io/table-clip';
import { Renderer } from '../src/render/renderer';
import { askEnergy } from '../src/ui/energy-dialog';
import { ENERGY_DEFAULTS, ENERGY_PRESETS, type EnergyData } from '../src/design/energy';
import { ask } from '../src/ui/ask';
import { pageSizeFields } from '../src/ui/page-size-fields';

window.requestAnimationFrame = () => 0;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

/** A text over an arrow, then changed to others: its runs, a lowered one after _ and a raised one after ^. */
function typed(...texts: string[]) {
  const { retype, runs, shown } = open(texts[0]);
  for (const t of texts.slice(1)) retype(t);
  return { runs: runs(), shown: shown() };
}
function open(first: string) {
  const doc = new Doc(), m = plainMeasure(doc);
  const id = (doc.edit('arrow', () => doc.addArrow({ tail: { x: 100, y: 100 }, head: { x: 160, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as Omit<Arrow, 'id'>)) as Arrow).id;
  const retype = (t: string) => { doc.edit('t', () => setSideText(doc, m, doc.arrows.get(id)!, 'above', t)); };
  const caption = () => arrowTexts(doc, m, doc.arrows.get(id)!).above[0], runs = () => caption().runs;
  retype(first);
  return { doc, id: () => caption().id, retype, runs, shown: () => runs().map((x) => (x.sub ? `_${x.text}` : x.sup ? `^${x.text}` : x.text)).join('|') };
}

/** Methylammonium, its + moved off the label and `dx` across; `more` for the nitrogen. */
function ammonium(dx = 0, doc = new Doc(), at = 100) {
  const [c, n] = doc.edit('a', () => { const p = doc.addAtom(at, 100), q = doc.addAtom(at, 85.6, 7, { charge: 1 }); doc.addBond(p.id, q.id, 1); return [p.id, q.id]; }) as number[];
  let sign = 0;
  doc.edit('Move Charge', () => { sign = freeCharge(doc, n, { x1: at + 8, y1: 78, x2: at + 12, y2: 82 }); });
  if (dx) move(doc, sign, dx);
  return { doc, c, n, sign };
}
const move = (doc: Doc, id: number, dx: number) => doc.edit('Move', () => { const s = doc.shapes.get(id)!; doc.updateShape(id, { x1: s.x1 + dx, x2: s.x2 + dx }); });
const signs = (doc: Pick<Doc, 'shapes'>) => [...doc.shapes.values()].filter((s) => s.kind === 'symbol');
const midX = (s: Shape) => (s.x1 + s.x2) / 2;
const only = (atoms: number[]): Selection => ({ atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

describe('the charge of a complex ion over an arrow', () => {
  it('is raised, and the ion is read', () => {
    expect(typed('[SO4]2-').shown).toBe('[SO|_4|]|^2-');
    expect(typed('[Cu(NH3)4]2+').shown).toBe('[Cu(NH|_3|)|_4|]|^2+');
    expect(typed('[Cu(NH3)4]2+ (aq)').shown).toBe('[Cu(NH|_3|)|_4|]|^2+| (aq)');
    expect(readSpecies(chemText(typed('[SO4]2-').runs))?.charge).toBe(-2);
  });
  it('and a count after a bracket stays one', () => {
    expect(typed('[Ir(cod)Cl]2').shown).toBe('[Ir(cod)Cl]|_2');
    expect(typed('Fe2(SO4)3').shown).toBe('Fe|_2|(SO|_4|)|_3');
    expect(typed('[Rh(cod)Cl]2- BINAP').shown).toBe('[Rh(cod)Cl]|_2|- BINAP');
    expect(typed('[Rh(cod)Cl]2-BINAP').shown).toBe('[Rh(cod)Cl]|_2|-BINAP');
  });
  it('and the 2 of a metal dimer is no charge, whatever follows the dash', () => {
    for (const dimer of ['[Rh(cod)Cl]', '[Rh(COD)Cl]', '[Rh(CO)2Cl]', '[Ir(cod)(OMe)]', '[Cp*RhCl2]', '[RuCl2(p-cymene)]', '[Pd(allyl)Cl]', '[Pd(OAc)2]'])
      for (const after of [' (R)-BINAP', ' BINAP', ' (5 mol%)', ',', '']) expect(typed(`${dimer}2-${after}`).shown, dimer + after).not.toContain('^');
  });
  it('and a dianion with a ligand written in small letters is still raised', () => {
    for (const ion of ['[PtCl4]', '[Si(cat)3]', '[Pt(CN)4]', '[Zn(OH)4]', '[IrCl6]']) for (const after of ['', ' in MeCN']) expect(typed(`${ion}2-${after}`).shown, ion + after).toContain('^2-');
  });
});

describe('a spare charge sign beside another charged atom, deleted', () => {
  it("leaves that atom's charge, which its own sign shows", () => {
    const { doc, n } = ammonium();
    const other = ammonium(0, doc, 200);
    const spare = doc.edit('a', () => doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: 90, y1: 78, x2: 94, y2: 82 } as never).id) as number;
    move(doc, spare, 106);
    expect(doc.shapes.get(spare)!.pin).toBeUndefined();
    doc.edit('Delete', () => removeShapeAndCharge(doc, spare));
    expect([n, other.n].map((id) => doc.atoms.get(id)!.charge)).toEqual([1, 1]);
    // (its own sign still takes it)
    doc.edit('Delete', () => removeShapeAndCharge(doc, other.sign));
    expect(doc.atoms.get(other.n)!.charge).toBe(0);
  });
  it('and so after the drawing is saved and opened', () => {
    const { doc } = ammonium(80);
    const spare = doc.edit('a', () => doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: 90, y1: 78, x2: 94, y2: 82 } as never).id) as number;
    expect(doc.shapes.get(spare)!.pin).toBeUndefined();
    const { doc: again } = readCdxml(writeCdxml(doc));
    const near = signs(again).sort((p, q) => p.x1 - q.x1)[0];
    again.edit('Delete', () => removeShapeAndCharge(again, near.id));
    expect([...again.atoms.values()].map((a) => a.charge).sort()).toEqual([0, 1]);
  });
});

describe('a charged atom copied without its sign', () => {
  it('brings the sign, however far it was moved', () => {
    const { doc, c, n } = ammonium(80);
    expect(signs(copiedDrawing(doc, only([c, n]))).map((s) => s.symbol)).toEqual(['Plus']);
    // (not another atom's)
    expect(signs(copiedDrawing(doc, only([c])))).toEqual([]);
  });
  it('and takes it along when it is deleted, as Cut does', () => {
    const { doc, c, n } = ammonium(80);
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.sel = only([c, n]);
    ed.deleteSelection();
    expect([doc.atoms.size, doc.shapes.size]).toEqual([0, 0]);
    doc.undo();
    expect([doc.atoms.size, doc.shapes.size]).toEqual([2, 1]);
    // (and the Eraser)
    doc.edit('Erase', () => (ed as unknown as { erase: (h: { kind: 'atom'; id: number }) => void }).erase({ kind: 'atom', id: n }));
    expect([doc.atoms.size, doc.shapes.size]).toEqual([1, 0]);
    // (and a bond of two bare carbons, one charged, which the Eraser takes with both)
    const bare = doc.edit('a', () => { const p = doc.addAtom(300, 100, 6, { charge: 1 }), q = doc.addAtom(314, 100); freeCharge(doc, p.id, { x1: 380, y1: 60, x2: 384, y2: 64 }); return doc.addBond(p.id, q.id, 1)!.id; }) as number;
    expect(signs(doc)).toHaveLength(1);
    doc.edit('Erase', () => (ed as unknown as { erase: (h: { kind: 'bond'; id: number }) => void }).erase({ kind: 'bond', id: bare }));
    expect([doc.atoms.size, doc.shapes.size]).toEqual([1, 0]);
  });
});

describe('a charge sign moved far, in a ChemDraw file', () => {
  it('names its own atom, not a nearer charged one', () => {
    const { doc, n, sign } = ammonium(90);
    const other = ammonium(0, doc, 200);
    const xml = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
    const named = [...xml.querySelectorAll('represent[attribute="Charge"]')].map((r) => r.getAttribute('object'));
    const nitrogens = [...xml.querySelectorAll('n[Element="7"]')].map((e) => e.getAttribute('id'));
    expect(named.sort()).toEqual(nitrogens.sort());
    expect([doc.shapes.get(sign)!.pin!.ref[0], doc.shapes.get(other.sign)!.pin!.ref[0]]).toEqual([n, other.n]);
    const { doc: again } = readCdxml(writeCdxml(ammonium(90).doc));
    expect(signs(again)).toHaveLength(1);
  });
});

describe('a formula over an arrow, changed', () => {
  it('has its numbers lowered throughout', () => {
    expect(typed('O2', 'H2O2').shown).toBe('H|_2|O|_2');
    expect(typed('H2', 'H2O').shown).toBe('H|_2|O');
    expect(typed('[SO4]2-', '[PF6]2-').shown).toBe('[PF|_6|]|^2-');
    expect(typed('CO2', 'step 2').shown).toBe('step 2');
    // (whatever was set by hand in another word stays)
    const { doc, id, retype, shown } = open('NH4+, O2');
    doc.edit('sup', () => doc.updateCaption(id(), { runs: [{ text: 'NH' }, { text: '4', sub: true }, { text: '+', sup: true }, { text: ', O2' }] }));
    retype('NH4+, H2O2');
    expect(shown()).toBe('NH|_4|^+|, H|_2|O|_2');
  });
  it('and an ion as earlier versions wrote it gets its charge raised', () => {
    const { doc, id, retype, shown } = open('[SO4]2-');
    doc.edit('old', () => doc.updateCaption(id(), { runs: [{ text: '[SO' }, { text: '4', sub: true }, { text: ']' }, { text: '2', sub: true }, { text: '-' }] }));
    retype('[SO4]2- (aq)');
    expect(shown()).toBe('[SO|_4|]|^2-| (aq)');
  });
});

describe('a charge sign moved away, after saving and opening', () => {
  it('goes with its atom from its first move on', () => {
    for (const dx of [0, 13.337, 80.123]) {
      // (places a file rounds to two decimals)
      const from = ammonium(dx, new Doc(), 100.12345);
      const { doc } = readCdxml(writeCdxml(from.doc));
      const [s] = signs(doc), n = [...doc.atoms.values()].find((a) => a.z === 7)!;
      expect(s.pin?.ref[0], `${dx}`).toBe(n.id);
      const x = midX(s);
      doc.edit('Nudge', () => doc.moveAtoms(new Set(doc.atoms.keys()), 1, 0));
      expect(midX(doc.shapes.get(s.id)!) - x, `${dx}`).toBeCloseTo(1, 2);
      doc.edit('Delete', () => removeShapeAndCharge(doc, s.id));
      expect([doc.atoms.get(n.id)!.charge, !!doc.atoms.get(n.id)!.hideCharge], `${dx}`).toEqual([0, false]);
    }
  });
});

/** Trimethylamine's radical cation, its •+ a bond length off to the side. */
function radicalCation(dx: number) {
  const doc = new Doc();
  const n = doc.edit('a', () => {
    const a = doc.addAtom(100, 100, 7, { charge: 1, hideCharge: true, radical: 'doublet' });
    for (const [x, y] of [[100, 114.4], [87.5, 92.8], [112.5, 92.8]]) doc.addBond(a.id, doc.addAtom(x, y).id, 1);
    doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 98, y1: 90, x2: 102, y2: 90 } as never);
    return a.id;
  }) as number;
  const [s] = signs(doc);
  doc.edit('Move', () => doc.updateShape(s.id, { x1: s.x1 + dx, x2: s.x2 + dx }));
  return { doc, n, s: s.id };
}

describe('a lone pair added to a radical cation', () => {
  it('leaves no dot of a sign moved away', () => {
    const { doc, n } = radicalCation(60);
    doc.edit('Pair', () => expect(makeRoomForPair(doc, n, (id, to) => applyCharge(doc, id, to, false, (a) => a))).toBe(true));
    expect([doc.atoms.get(n)!.charge, doc.atoms.get(n)!.radical, signs(doc).length]).toEqual([0, undefined, 0]);
  });
});

describe('Page Setup, a custom size that comes back', () => {
  const pick = async (paper: string, steps: [string, string][]) => {
    const size = pageSizeFields(540, 720, paper);
    const result = ask('Page Setup', [
      { name: 'paper', label: 'Paper', value: paper, options: ['letter', 'custom', 'none'].map((value) => ({ value, label: value })) },
      { name: 'way', label: 'Orientation', value: 'portrait', options: ['portrait', 'landscape'].map((value) => ({ value, label: value })), follow: size.way },
      ...size,
    ]);
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const el = (name: string) => d.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${name}"] :is(input, select)`)!;
    for (const [name, value] of steps) { el(name).value = value; el(name).dispatchEvent(new Event('change', { bubbles: true })); }
    const shown = [el('w').value, el('h').value, el('way').value];
    d.querySelector('form')!.requestSubmit();
    await result;
    return shown;
  };
  it('shows the Orientation of that size', async () => {
    expect(await pick('letter', [['paper', 'none'], ['way', 'landscape'], ['paper', 'custom']])).toEqual(['8.5', '11', 'portrait']);
    const [w, h, way] = await pick('custom', [['w', '7'], ['h', ''], ['paper', 'letter'], ['way', 'landscape'], ['paper', 'custom']]);
    expect([w, h, way]).toEqual(['7', '8.5', 'portrait']);
  });
});

describe('a pasted table with pale text on a dark column', () => {
  const first = (cols: string, cell = '<td style="color:#ffffff">Yield</td>') => parseHtmlTable(`<table><colgroup>${cols}</colgroup><tr>${cell}</tr></table>`)![0][0].runs[0].color;
  it('takes the usual text color, however the column color is written', () => {
    for (const col of ['style="background:hsl(215, 53%, 25%)"', 'style="background-color:rgba(0,0,0)"', 'bgcolor="1f3864"', 'bgcolor="000"', 'bgcolor="#1f3864"', 'style="background:midnightblue"']) expect(first(`<col ${col}>`), col).toBeUndefined();
    for (const col of ['style="background:hsl(60, 100%, 95%)"', 'style="background:rgba(0,0,0,0)"', 'style="background:hsla(215, 53%, 25%, 0)"', 'bgcolor="ffffee"']) expect(first(`<col ${col}>`), col).toBe('#ffffff');
  });
  it('and in a cell merged across it, or after a column with a damaged span', () => {
    expect(first('<col><col style="background:#1f3864">', '<td colspan="2" style="color:#ffffff">Yield</td>')).toBeUndefined();
    expect(first('<col span="-2"><col style="background:#1f3864">')).toBe('#ffffff');
  });
});

describe('the sign of a radical cation moved a little way off', () => {
  it('turns with its structure', () => {
    const { doc, n, s } = radicalCation(15);
    // (a quarter turn round the nitrogen)
    doc.edit('Turn', () => { for (const a of [...doc.atoms.values()]) if (a.id !== n) doc.updateAtom(a.id, { x: 100 - (a.y - 100), y: 100 + (a.x - 100) }); });
    const at = doc.shapes.get(s)!;
    expect(midX(at)).toBeCloseTo(110, 1);
    expect((at.y1 + at.y2) / 2).toBeCloseTo(115, 1);
  });
});

// (the energy diagram window's preview, drawn a moment after an edit: coordinators issue 1881)
describe('the preview of an energy diagram window closed right after an edit', () => {
  it('is not drawn', () => {
    vi.useFakeTimers();
    try {
      const preview = vi.fn();
      void askEnergy({ ...ENERGY_DEFAULTS, ...ENERGY_PRESETS[0].data } as EnergyData, { w: 240, h: 160 }, preview);
      const d = document.querySelector('dialog.energy-dialog')!;
      vi.advanceTimersByTime(1000);
      preview.mockClear();
      const edit = () => d.querySelector('form')!.dispatchEvent(new Event('change', { bubbles: true }));
      edit();
      vi.advanceTimersByTime(1000);
      expect(preview).toHaveBeenCalledTimes(1);
      edit();
      d.remove();
      vi.advanceTimersByTime(1000);
      expect(preview).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});
