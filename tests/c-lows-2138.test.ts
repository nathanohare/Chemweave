// @vitest-environment jsdom
//
// Convert Ink with AI, ions typed on the line, deuterated solvents in brackets, what the AI Assistant leaves out,
// renamed ink and cropped equations. Charges: IUPAC Red Book 2005, IR-3.4 and IR-4.4.2.2 (the charge after the formula, raised).

import { describe, it, expect } from 'vitest';
import { Doc, type Shape, type TextRun } from '../src/model';
import * as draw from '../src/ai/ink-draw';
import type { InkItem } from '../src/ai/ink-read';
import { parseAnswer } from '../src/ai/assistant';
import { chargeDigitEdits, chargeNote } from '../src/text/charge-digits';
import { findIssues } from '../src/text/chemtext';
import { inkShape, isHandwriting, isHighlighterInk, type Stroke } from '../src/design/ink';
import { energyDrawn } from '../src/design/energy';
import { slideDifferences } from '../src/deck/compare';
import { plainMeasure } from '../src/chem/reaction';
import { shapeMathPicture } from '../src/deck/equation';
import { fromDataUrl } from '../src/render/images';
import { Renderer } from '../src/render/renderer';
import { readCdxml } from '../src/io/cdxml';
import { defaultMaster, WIDE } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { writeCdxml } from '../src/io/cdxml-write';
import './doc-mode-harness';

const box = { x1: 0, y1: 0, x2: 60, y2: 12 };
const text = (t: string): draw.InkThing => ({ item: { kind: 'text', text: t } as InkItem, box });
const drawn = (t: draw.InkThing): Doc => { const d = new Doc(); d.edit('Read', () => { draw.drawThings(d, [t]); }); return d; };
const shown = (runs: TextRun[]) => runs.map((r) => (r.sup ? `^${r.text}^` : r.sub ? `_${r.text}_` : r.italic ? `/${r.text}/` : r.formula ? `<${r.text}>` : r.text)).join('');
const ink = (t: string) => shown([...drawn(text(t)).captions.values()][0].runs);

describe('an ion that can\'t be told, in converted ink', () => {
  it('is drawn as it was written, and noted', () => {
    // nitrate typed with a charge of 1, vanadyl or dioxovanadium, and gold and phosphorus clusters (textbook)
    for (const t of ['NO31-', '(NO31-)', 'VO2+', 'Au25-', 'Au144-', 'P25-', '[Au25-]', '[Ag44-]']) {
      expect(ink(t).replace(/[<>]/g, ''), t).toBe(t);
      expect(draw.unsureCharges(text(t).item), t).toContain(`Left ${t.replace(/[()[\]]/g, '')} as typed`);
    }
    expect(draw.unsureCharges(text('VO2+ and Au25-').item)).toContain('Left VO2+, Au25- as typed');
    // (what is sure of it is still a formula: dihydrogenphosphate and triflate typed with a charge of 1)
    expect(['H2PO41-', 'CF3SO31-', '2NO31-', 'VO2+(aq)'].map(ink)).toEqual(['<H2PO>41-', '<CF3SO>31-', '2<NO>31-', '<VO>2+(aq)']);
    // (a plus is never a bond, whatever comes after it)
    for (const t of ['Bi95+ in water', 'Bi95+(aq)']) expect(draw.unsureCharges(text(t).item), t).toContain('Left Bi95+ as typed');
    // the 2 of a metal dimer with a bond after it, in a bracket that goes on, is no charge (Cotton, Murillo and Walton, Multiple Bonds between Metal Atoms)
    expect(ink('[Rh2-(cod)2]')).not.toContain('^');
    expect(draw.unsureCharges(text('Fe(NO31-)').item)).toContain('Left NO31- as typed');
    expect(draw.unsureCharges(text('((SO4)2-)').item)).toContain('Left (SO4)2- as typed');
  });
  it('is not one that can', () => {
    expect(['NH4+', 'SO42-', 'Hg22+', 'C12H25+', '[Fe(CN)6]4-'].map(ink)).toEqual(['<NH4>^+^', '<SO4>^2-^', '<Hg2>^2+^', '<C12H25>^+^', '<[Fe(CN)6]>^4-^']);
    for (const t of ['NH4+', 'SO42-', 'Hg22+', '[Fe(CN)6]4-', 'K2CO3', 'Au25-(SR)18', 'C12H25+', 'P123- templated']) expect(draw.unsureCharges(text(t).item), t).toBe('');
  });
  it('and "DMSO (d6)" is a deuterated solvent', () => { expect(ink('DMSO (d6)')).toBe('DMSO (/d/_6_)'); });
});

describe('converted ink that is long or draws nothing', () => {
  const arrow = (above: string): draw.InkThing => ({ item: { kind: 'arrow', arrow: 'forward', above } as InkItem, box, line: { tail: { x: 0, y: 6 }, head: { x: 60, y: 6 }, sweep: 0 } });
  it('goes on several lines after its commas', () => {
    const t = 'NaOH,H2O,THF,MeOH,K2CO3,Pd(PPh3)4,N,N-dimethylacetamide,1,4-dioxane,toluene,Cs2CO3,Pd2(dba)3,XPhos,KOH,LiCl,N1,N2-dimethylethane-1,2-diamine,cis,trans-farnesol,CuI,Na+,K+,Fe3+,SO42-,NH4+';
    const doc = drawn(arrow(t)), [c] = doc.captions.values(), [a] = doc.arrows.values(), lines = c.runs.map((r) => r.text).join('').split('\n');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(t);
    // (each line but the last ends at a comma, and no name is cut)
    for (const l of lines.slice(0, -1)) expect(l).toMatch(/[A-Za-z0-9)][A-Za-z0-9)+-],$/);
    for (const name of ['N,N-dimethylacetamide', '1,4-dioxane', 'N1,N2-dimethylethane-1,2-diamine', 'cis,trans-farnesol']) expect(lines.some((l) => l.includes(name)), name).toBe(true);
    const b = plainMeasure(doc).captionBox(c);
    expect(a.head.x - a.tail.x).toBeLessThan(doc.style.bondLength * 22);
    expect(a.head.x - a.tail.x).toBeGreaterThanOrEqual(b.x2 - b.x1);
  });
  it('keeps its ink when nothing is drawn for it', () => {
    const style = new Doc().style, empty = new Doc().contents();
    expect([text('NaOH'), arrow('H2'), text('  '), { ...text('x'), contents: empty }, { item: { kind: 'structure', smiles: '' } as InkItem, box, molblock: null }].map((t) => draw.drawsSomething(t, style))).toEqual([true, true, false, false, false]);
  });
});

describe('Raise Charge Digits in brackets', () => {
  const raised = (t: string) => { const up = new Set(chargeDigitEdits(t, () => false).map((e) => e.start)); return [...t].map((c, i) => (up.has(i) ? `^${c}` : c)).join(''); };
  it('reads the ion a bracket is round', () => {
    // iron(III), sulfate and mercury(I) (textbook)
    expect(['(Fe3+)', '[Fe3+]', '(SO42-)', '((Hg22+))', 'Fe3+', '(NH4+)'].map(raised)).toEqual(['(Fe^3^+)', '[Fe^3^+]', '(SO4^2^-)', '((Hg2^2^+))', 'Fe^3^+', '(NH4+)']);
    raised('((SO4)2-)');
    expect(chargeNote.text).toContain('Left (SO4)2- as typed');
  });
});

describe('deuterated solvents in Chemistry formatting', () => {
  const issues = (t: string, left: string[] = []) => findIssues(t, () => ({ pos: 'base', italic: false }), new Set(left)).map((i) => [t.slice(i.start, i.end), i.fixed]);
  it('are read in brackets', () => {
    expect(issues('in [D6]DMSO now')).toEqual([['[D6]DMSO', '[D₆]DMSO']]);
    expect(issues('in DMSO(d6) now')).toEqual([['DMSO(d6)', 'DMSO(d₆)']]);
    expect(issues('in acetic acid (d4) now')).toEqual([['acetic acid (d4)', 'acetic acid (d₄)']]);
    // (an entry or a compound of that number is none)
    expect(issues('compound (d6) and entry (d4)')).toEqual([]);
    const done = 'DMSO (d6)';
    expect(findIssues(done, (i) => ({ pos: done[i] === '6' ? 'sub' : 'base', italic: done[i] === 'd' }))).toEqual([]);
  });
  it('are left alone with any dash once left with one', () => {
    for (const t of ['EtOH-d6', 'EtOH–d6', 'EtOH\u2011d6']) expect([issues(t, ['etoh-d6']), issues(t, ['etoh–d6']), issues(t).length]).toEqual([[], [], 1]);
  });
});

describe('what the AI Assistant proposes and leaves out', () => {
  const says = (...actions: unknown[]) => parseAnswer('Here.\n```json\n' + JSON.stringify({ actions }) + '\n```');
  const note = { type: 'text', text: 'A' };
  it('is said, each reason once', () => {
    // no source needed: ethanol and ethane as an answer would write them, not read as chemistry
    expect(says({ type: 'structure', smiles: 'CCO |&1:0| ethanol' })).toEqual({ prose: 'Here.\n\nA proposed structure was left out: its SMILES has a space in it, with other text after it (ethanol).', actions: [] });
    const two = says({ type: 'structure', smiles: 'CCO ethanol' }, { type: 'structure', smiles: 'CC ethane' }, note);
    expect([two.actions.length, two.prose]).toEqual([1, 'Here.\n\n2 proposed structures were left out: their SMILES have a space in them, with other text after it (ethanol; ethane).']);
    expect(says({ type: 'structure', smiles: ' ' }, note).prose).toBe('Here.\n\nA proposed structure was left out: it has no SMILES.');
    expect(says({ type: 'text' }, { type: 'check', findings: [{}] }, note).prose).toBe('Here.\n\n2 other proposed changes were left out: they were not complete.');
    expect(says({ type: 'structure' }, { type: 'check' }, { type: 'check', findings: [{ text: 'Fine', level: 'ok' }, {}, { text: ' ' }] }).prose).toBe('Here.\n\nA proposed structure was left out: it has no SMILES.\n\nOne other proposed change was left out: it was not complete.\n\n2 findings of the check were left out: they have no text.');
    const many = says(...Array.from({ length: 12 }, () => note));
    expect([many.actions.length, many.prose]).toEqual([10, 'Here.\n\nOnly the first 10 proposed changes are shown; 2 more were left out. Ask for the rest in another question.']);
  });
  it('is not said when nothing is', () => {
    expect(says(note, { type: 'structure', smiles: 'CCO' }, { type: 'check', findings: [] }).prose).toBe('Here.');
  });
});

describe('ink that was renamed', () => {
  it('has only a pen there is, from a .pptx file too', async () => {
    const back = async (pen: string) => {
      const d = new Doc();
      d.edit('Draw', () => { d.addShape({ kind: 'geo', geo: 'ink:2:0,0,40,20', name: 'Bond', pen, x1: 100, y1: 100, x2: 140, y2: 120 } as never); });
      const read = readPptx(await writePptx({ size: WIDE, master: defaultMaster(), slides: [{ layout: 'blank', doc: d, notes: '' }] }, { picture: async () => null, svgToPng: async () => new Uint8Array() }));
      const got = read.slides[0].contents.shapes.find((x) => x.name === 'Bond')!;
      return [got.pen, isHandwriting(got)];
    };
    expect([await back('pen'), await back('bogus')]).toEqual([['pen', true], [undefined, false]]);
  });
  const stroke = (tool: Stroke['tool'], transparency: number): Stroke => ({ tool, color: '#e53935', width: 2, pts: [{ x: 10, y: 10 }, { x: 60, y: 30 }], transparency });
  const made = (s: Stroke, name: string | undefined) => { const doc = new Doc(); const { id } = doc.edit('ink', () => doc.addShape(inkShape(s)! as never)); doc.edit('Rename', () => doc.updateShape(id, { name })); return { doc, s: doc.shapes.get(id)! }; };
  it('keeps its pen, through a file too', () => {
    for (const name of ['Note', 'Bond', undefined]) {
      const pen = made(stroke('pen', 0.4), name), mark = made(stroke('highlighter', 0), name);
      expect([isHighlighterInk(pen.s), isHandwriting(pen.s), isHighlighterInk(mark.s), isHandwriting(mark.s)], name).toEqual([false, true, true, false]);
      // (on an energy diagram it is the person's, not a line of the diagram)
      expect(energyDrawn(pen.s)).toBe(false);
      const back = [...readCdxml(writeCdxml(pen.doc)).doc.shapes.values()][0];
      expect([back.name, isHandwriting(back)]).toEqual([name, true]);
      expect(slideDifferences({ contents: pen.doc.contents(), notes: '' } as never, { contents: made(stroke('pen', 0.4), 'Ink').doc.contents(), notes: '' } as never)).toEqual([]);
      expect(pen.doc.undo() && isHandwriting([...pen.doc.shapes.values()][0])).toBe(true);
    }
  });
});

describe('a cropped equation with picture effects', () => {
  it('is recorded for a vector file in the shape of its whole box', () => {
    const measure = (s: string, size: number) => s.length * size * 0.5, math = { tex: 'E = mc^2', size: 20, color: '#111111' } as NonNullable<Shape['math']>;
    const doc = new Doc();
    const s = doc.edit('e', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 200, y2: 50, src: shapeMathPicture(math, measure as never), px: { w: 100, h: 25 }, math, crop: { l: 0.5, t: 0, r: 0, b: 0 }, fx: { brightness: 0.2 } } as never));
    const [scene, overlay] = [0, 1].map(() => document.createElement('canvas')), r = new Renderer(scene, overlay);
    let got = '';
    const ctx = new Proxy({ items: [], cutRound: () => false, picture: (p: { src: string }) => { got = p.src; } } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (x: string) => ({ width: x.length * 6 }) : () => undefined), set: () => true });
    (r as unknown as { drawPicture(...a: unknown[]): void }).drawPicture(ctx, s, 0, 0, 200, 50);
    const [, , w, h] = /viewBox="([^"]+)"/.exec(new TextDecoder().decode(fromDataUrl(got).bytes))![1].split(' ').map(Number);
    // (400 by 50 points with nothing cropped off)
    expect(w / h).toBeCloseTo(8, 1);
  });
});
