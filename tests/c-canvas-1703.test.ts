// @vitest-environment jsdom
//
// Canvas and diagram fixes of coordinators issue 1703: one describe for each line of
// changes/c-canvas-1703.md, in its order; each has a test that fails on the code before the fix.
// no source needed: ring sizes, CH2Cl2's formula and the sign conventions are textbook chemistry

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { ACS_1996, type DocStyle } from '../src/style';
import { applyStyle } from '../src/drawing-styles';
import { plainMeasure } from '../src/chem/reaction';
import { arrowTexts, setSideText } from '../src/chem/arrow-text';
import { kekulize } from '../src/chem/aromatic';
import { joinBonds } from '../src/chem/join';
import { plainText } from '../src/richtext';
import { parseHtmlTable } from '../src/io/table-clip';
import { freeCharge, removeShapeAndCharge } from '../src/editor/editor';
import { ask } from '../src/ui/ask';
import * as pageSize from '../src/ui/page-size-fields';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

describe('arrow text typed over', () => {
  const scripts = (first: string, then: string, look?: (doc: Doc, id: number) => void) => {
    const doc = new Doc(), m = plainMeasure(doc);
    const r = doc.edit('arrow', () => doc.addArrow({ tail: { x: 100, y: 100 }, head: { x: 160, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as Omit<Arrow, 'id'>)) as Arrow;
    doc.edit('t', () => setSideText(doc, m, r, 'above', first));
    look?.(doc, arrowTexts(doc, m, doc.arrows.get(r.id)!).above[0].id);
    doc.edit('t', () => setSideText(doc, m, doc.arrows.get(r.id)!, 'above', then));
    const runs = arrowTexts(doc, m, doc.arrows.get(r.id)!).above[0].runs;
    return runs.map((x) => (x.sub ? `_${x.text}` : x.sup ? `^${x.text}` : x.text)).join('|');
  };
  it('writes the last number of a formula as a subscript when the old text ended in the same number', () => {
    expect(scripts('cat. 2', 'CH2Cl2')).toBe('CH|_2|Cl|_2');
  });
  it('and as a plain number when the old one was a subscript', () => {
    expect(scripts('CO2', 'step 2')).toBe('step 2');
  });
  it('but leaves a number lowered by hand as it is', () => {
    const low = (letters: string, digits: string) => (doc: Doc, id: number) => { doc.edit('sub', () => doc.updateCaption(id, { runs: [{ text: letters }, { text: digits, sub: true }] })); };
    expect(scripts('H2', 'D2', low('H', '2'))).toBe('D|_2');
    expect(scripts('t1/2', 'T1/2', low('t', '1/2'))).toBe('T|_1/2');
  });
  it('but leaves a number raised by hand as it is', () => {
    const got = scripts('Cu2+', 'Fe2+', (doc, id) => doc.edit('sup', () => doc.updateCaption(id, { runs: [{ text: 'Cu' }, { text: '2+', sup: true }] })));
    expect(got).toBe('Fe|^2+');
  });
});

describe('Keep Their Formatting on a dashed Design shape', () => {
  // (invented style numbers: only that the line width differs matters)
  const next: DocStyle = { ...ACS_1996, name: 'Other', lineWidth: 1 };
  it('leaves its dashes as long as they were, for a bold one and one with a width of its own', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const at = { x1: 0, y1: 0, x2: 60, y2: 30, kind: 'geo' as const, geo: 'rect', dashed: true };
    const ids = doc.edit('a', () => [doc.addShape({ ...at, bold: true } as never).id, doc.addShape({ ...at, lineWidth: 2 } as never).id, doc.addShape(at as never).id]) as number[];
    // (the renderer's rule: a design shape's dashes are 3 times its own line width unless it has a dash length of its own)
    const dash = (id: number) => { const s = doc.shapes.get(id)!; return s.hashSpacing ?? 3 * (s.lineWidth ?? doc.style.lineWidth * (s.bold ? 2.5 : 1)); };
    const was = ids.map(dash);
    doc.edit('style', () => applyStyle(doc, next, 'new-only'));
    ids.forEach((id, i) => expect(dash(id)).toBeCloseTo(was[i], 6));
  });
});

describe('Page Setup, Custom Size chosen again', () => {
  it('shows the Orientation of the size that comes back', async () => {
    const size = pageSize.pageSizeFields(540, 720, 'custom') as ReturnType<typeof pageSize.pageSizeFields>;
    const result = ask('Page Setup', [
      { name: 'paper', label: 'Paper', value: 'custom', options: [{ value: 'letter', label: 'US Letter' }, { value: 'custom', label: 'Custom Size' }] },
      { name: 'way', label: 'Orientation', value: 'portrait', options: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }], follow: size.way ?? pageSize.followTypedSize },
      ...size,
    ]);
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const el = (name: string) => d.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${name}"] :is(input, select)`)!;
    const set = (name: string, value: string) => { el(name).value = value; el(name).dispatchEvent(new Event('change', { bubbles: true })); };
    set('w', '7');
    set('h', '9');
    set('paper', 'letter');
    set('way', 'landscape');
    set('paper', 'custom');
    expect([el('w').value, el('h').value, el('way').value]).toEqual(['7', '9', 'portrait']);
    d.querySelector('form')!.requestSubmit();
    await result;
  });
});

describe('a charge sign moved far from its atom', () => {
  const nitrogen = () => {
    const doc = new Doc();
    const n = doc.edit('a', () => { const c = doc.addAtom(100, 100), a = doc.addAtom(100, 80, 7, { charge: 1 }); doc.addBond(c.id, a.id, 1); return a.id; }) as number;
    let sign = 0;
    doc.edit('Move Charge', () => { sign = freeCharge(doc, n, { x1: 108, y1: 72, x2: 112, y2: 76 }); });
    return { doc, n, sign };
  };
  const far = (doc: Doc, sign: number) => doc.edit('Move', () => { const s = doc.shapes.get(sign)!; doc.updateShape(sign, { x1: s.x1 + 60, x2: s.x2 + 60 }); });
  it('still takes the charge with it when it is deleted', () => {
    const { doc, n, sign } = nitrogen();
    far(doc, sign);
    expect(doc.shapes.get(sign)!.pin?.ref[0]).toBe(n);
    doc.edit('Delete', () => removeShapeAndCharge(doc, sign));
    expect([doc.atoms.get(n)!.charge, !!doc.atoms.get(n)!.hideCharge]).toEqual([0, false]);
  });
  it('moves with its atom without swinging round it', () => {
    const { doc, n, sign } = nitrogen();
    far(doc, sign);
    const c = [...doc.atoms.keys()].find((x) => x !== n)!;
    const at = () => doc.shapes.get(sign)!.x1;
    const was = at();
    doc.edit('Turn', () => doc.updateAtom(c, { x: 80, y: 80 }));
    expect(at()).toBeCloseTo(was, 6);
    doc.edit('Move', () => doc.updateAtom(n, { x: 90 }));
    expect(at()).toBeCloseTo(was - 10, 6);
  });
  it('but a second sign the charge does not need comes loose, and deleting it leaves the charge', () => {
    const { doc, n } = nitrogen();
    const extra = doc.edit('a', () => doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: 92, y1: 72, x2: 96, y2: 76 } as never).id) as number;
    far(doc, extra);
    expect(doc.shapes.get(extra)!.pin).toBeUndefined();
    doc.edit('Delete', () => removeShapeAndCharge(doc, extra));
    expect(doc.atoms.get(n)!.charge).toBe(1);
  });
});

describe('two aromatic rings joined at a bond, one drawn with a circle', () => {
  const ring = (doc: Doc, cx: number, circle: boolean) => {
    const ids = Array.from({ length: 6 }, (_, i) => doc.addAtom(cx + 14.4 * Math.cos((i * 60 + 30) * Math.PI / 180), 14.4 * Math.sin((i * 60 + 30) * Math.PI / 180)).id);
    return ids.map((a, i) => doc.addBond(a, ids[(i + 1) % 6], 1.5, 'solid', circle ? { circle: true } : {} as never)).map((b) => { if (circle) doc.updateBond(b.id, { circle: true }); return b.id; });
  };
  it('keeps the circle', () => {
    const doc = new Doc();
    const [plain, circled] = doc.edit('a', () => [ring(doc, 0, false), ring(doc, 100, true)]) as number[][];
    doc.edit('Join', () => { expect(joinBonds(doc, plain[5], circled[2])).toBe(true); });
    // naphthalene: 10 atoms, 11 bonds, all aromatic
    expect([doc.atoms.size, doc.bonds.size]).toEqual([10, 11]);
    expect([...doc.bonds.values()].every((b) => b.order === 1.5)).toBe(true);
    // the circle is drawn only in a ring whose six bonds all have it
    expect([...doc.bonds.values()].filter((b) => b.circle)).toHaveLength(6);
  });
  it('and gets the double bonds of both rings back, whichever was selected first', () => {
    // naphthalene, C10H8: five double bonds, and each carbon in one of them
    for (const first of [0, 1]) {
      const doc = new Doc();
      const rings = doc.edit('a', () => [ring(doc, 0, false), ring(doc, 100, true)]) as number[][];
      doc.edit('Join', () => { expect(joinBonds(doc, rings[first][first ? 2 : 5], rings[1 - first][first ? 5 : 2])).toBe(true); });
      doc.edit('Kekule', () => { expect(kekulize(doc, [])).toBe(1); });
      const double = [...doc.bonds.values()].filter((b) => b.order === 2);
      expect([double.length, [...doc.bonds.values()].filter((b) => b.order === 1).length]).toEqual([5, 6]);
      expect(new Set(double.flatMap((b) => [b.a1, b.a2])).size).toBe(10);
    }
  });
});

describe('a pasted table with pale text on a dark fill outside its cells', () => {
  const first = (html: string) => parseHtmlTable(html)![0].map((c) => c.runs[0].color);
  it('takes the usual text color, for a fill on what the table is in or on its column', () => {
    const cell = '<td style="color:#ffffff">Yield</td>';
    expect(first(`<div style="background:#1f3864"><table><tr>${cell}</tr></table></div>`)).toEqual([undefined]);
    expect(first(`<table><colgroup><col><col style="background-color:#1f3864"></colgroup><tr><td style="color:#ffff99">x</td>${cell}</tr></table>`)).toEqual(['#ffff99', undefined]);
  });
  it('but keeps its color with no dark fill', () => {
    expect(first('<div style="background:#ffffff"><table><tr><td style="color:#ffff99">x</td></tr></table></div>')).toEqual(['#ffff99']);
    const on = (background: string) => first(`<div style="background:${background}"><table><tr><td style="color:#ffff99">x</td></tr></table></div>`)[0];
    for (const b of ['ivory', 'white none repeat scroll 0% 0%', '#00000000', 'rgba(0, 0, 0, 0)', 'url(a.png)', 'transparent', 'rgb(255, 255, 0)']) expect(on(b), b).toBe('#ffff99');
    for (const b of ['none repeat scroll 0 0 #1f3864', 'black', 'rgb(0, 0, 0)', 'rgba(31, 56, 100, 1)']) expect(on(b), b).toBeUndefined();
    // (the nearest fill is the one behind the table)
    expect(first('<div style="background:#1f3864"><div style="background:#fff"><table><tr><td style="color:#ffff99">x</td></tr></table></div></div>')).toEqual(['#ffff99']);
    expect(plainText(parseHtmlTable('<table><tr><td>a</td></tr></table>')![0][0].runs)).toBe('a');
  });
});
