// @vitest-environment jsdom
//
// The outside review of the joined Canvas changes: rings with a circle joined to other rings, superoxide typed
// with a subscript, numbers of a salt whose ions were numbered before, Arrange Scheme run twice, Keep Their
// Formatting undone by Redraw, and pasted tables with a filled row.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Shape, type StepRoles } from '../src/model';
import { applyStyle } from '../src/drawing-styles';
import { ACS_1996 } from '../src/style';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';
import { joinBonds } from '../src/chem/join';
import { readSpecies, speciesFormula } from '../src/chem/species';
import { plainMeasure } from '../src/chem/reaction';
import { planNumbers } from '../src/chem/compound-numbers';
import { parseHtmlTable } from '../src/io/table-clip';
import { plainText } from '../src/richtext';

vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } unobserve() { /* nor here */ } disconnect() { /* nor here */ } });
window.requestAnimationFrame = () => 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const canon = (s: string): string | null => { const m = RDKit.get_mol(s); if (!m) return null; try { return m.get_smiles(); } finally { m.delete(); } };

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const pm = plainMeasure(doc);
  const ed = new Editor(doc, Object.assign(new Renderer(scene, overlay), { captionBox: pm.captionBox }), host);
  ed.paused = true;
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  return ed;
}

describe('joining a ring drawn with a circle', () => {
  type Kind = 'kekule' | 'circle' | 'saturated';
  /** A six-membered ring at x; returns its bonds. */
  const ring = (doc: Doc, x: number, kind: Kind): number[] => {
    const at = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(x + 14.4 * Math.cos((k * Math.PI) / 3), 14.4 * Math.sin((k * Math.PI) / 3)).id);
    return at.map((a, k) => {
      const b = doc.addBond(a, at[(k + 1) % 6], kind === 'kekule' ? 1 + (k % 2) : kind === 'circle' ? 1.5 : 1);
      if (kind === 'circle') doc.updateBond(b.id, { circle: true });
      return b.id;
    });
  };
  // (naphthalene C10H8, PubChem CID 931; tetralin C10H12, CID 8404; decalin C10H18, CID 7044)
  const WANT = { both: 'c1ccc2ccccc2c1', one: 'C1CCc2ccccc2C1', none: 'C1CCC2CCCCC2C1' };
  it('gives the same fused ring whichever ring and whichever bond is selected first', () => {
    const kinds: Kind[] = ['kekule', 'circle', 'saturated'];
    for (const one of kinds) for (const two of kinds) for (const i of [0, 1]) for (const j of [0, 1]) {
      const doc = new Doc();
      doc.edit('Join', () => { const p = ring(doc, 0, one), q = ring(doc, 100, two); joinBonds(doc, p[i], q[j]); });
      const flat = [one, two].filter((k) => k === 'saturated').length;
      const want = flat === 2 ? WANT.none : flat ? WANT.one : WANT.both;
      expect([one, two, i, j, canon(toMolfile(doc, doc.atoms.keys()).molblock)]).toEqual([one, two, i, j, canon(want)]);
    }
  });
  it('keeps the whole circle of a circled ring', () => {
    for (const other of ['saturated', 'kekule'] as const) for (const first of [true, false]) for (const j of [0, 1]) {
      const doc = new Doc();
      doc.edit('Join', () => { const p = ring(doc, 0, first ? 'circle' : other), q = ring(doc, 100, first ? other : 'circle'); joinBonds(doc, p[first ? 0 : j], q[first ? j : 0]); });
      const circled = [...doc.bonds.values()].filter((b) => b.circle);
      expect([other, first, j, circled.length, circled.every((b) => b.order === 1.5), [...doc.bonds.values()].filter((b) => b.order === 1.5).length]).toEqual([other, first, j, 6, true, 6]);
    }
  });
});

describe('superoxide', () => {
  it('typed with a subscript 2 is two oxygens with one negative charge', () => {
    // (dioxide(1−), O2 with one charge: IUPAC, Nomenclature of Inorganic Chemistry (2005), IR-5.3.3.2; peroxide is dioxide(2−))
    for (const [text, charge] of [['O₂⁻', -1], ['O₂−', -1], ['O₂²⁻', -2]] as const) {
      const sp = readSpecies(text)!;
      expect([text, sp.charge, sp.graph.atoms.map((a) => a.z)]).toEqual([text, charge, [8, 8]]);
      expect(speciesFormula(sp)).toMatch(/^O2/);
    }
    // oxide is still oxide, and azide and triiodide keep their atoms
    expect(readSpecies('O²⁻')!.graph.atoms.map((a) => [a.z, a.charge])).toEqual([[8, -2]]);
    expect(readSpecies('N₃⁻')!.graph.atoms.map((a) => a.z)).toEqual([7, 7, 7]);
  });
  it('an ion of several atoms with no known structure is not read as one atom with that charge', () => {
    for (const text of ['Cl₂⁻', 'F₂⁻']) expect(readSpecies(text), text).toBeNull();
    // (S₂⁻, disulfide(•1−), has one: [S⁻]–[S•], IUPAC Red Book 2005, table IX)
    expect(readSpecies('S₂⁻')?.graph.atoms).toHaveLength(2);
  });
});

describe('Number Compounds on a salt whose ions were numbered before', () => {
  const labels = (doc: Doc) => [...doc.captions.values()].map((c) => plainText(c.runs));
  const drawing = () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addAtom(0, 0, 11, { charge: 1 }); doc.addAtom(30, 0, 17, { charge: -1 }); doc.addAtom(150, 0, 8); });
    const ed = editorOf(doc);
    ed.numberCompounds({ start: 1 });
    expect(labels(doc)).toEqual(['1', '2', '3']);
    doc.edit('Group', () => { for (const a of [...doc.atoms.values()]) if (a.z !== 8) doc.updateAtom(a.id, { grp: 1 }); });
    return { doc, ed };
  };
  it('leaves the salt one number, and gives none twice; one undo brings them back', () => {
    const { doc, ed } = drawing();
    ed.sel.captions.clear();
    ed.numberCompounds({ start: 1 });
    expect(labels(doc).sort()).toEqual(['1', '2']);
    doc.undo();
    expect(labels(doc).sort()).toEqual(['1', '2', '3']);
  });
  it('keeping the numbers there are, gives a new structure none of the salt\'s', () => {
    const { doc } = drawing();
    doc.edit('Draw', () => { doc.addAtom(300, 0, 7); });
    expect(planNumbers(doc, plainMeasure(doc), new Set(), { start: 1, keep: true }).labels.map((l) => l.text)).toEqual(['4']);
  });
});

describe('Arrange Scheme with a number over the first structure', () => {
  it('moves nothing the second time', () => {
    for (const kind of ['line', 'rows', 'snake', 'down'] as const) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const ends = [0, 120, 240].map((x, i) => { const a = doc.addAtom(x, 10 * i).id, b = doc.addAtom(x + 14.4, 10 * i).id; doc.addBond(a, b); return a; });
        doc.addCaption({ x: 7, y: -25, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [ends[0], ends[0] + 1], role: 'label', side: 'top', gap: 10 } } as unknown as Parameters<Doc['addCaption']>[0]);
        [0, 1].forEach((i) => doc.addArrow({ tail: { x: 30 + 120 * i, y: 5 }, head: { x: 105 + 120 * i, y: 8 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
          step: { manual: true, reactants: [`a${ends[i]}`], products: [`a${ends[i + 1]}`], above: [], below: [] } satisfies StepRoles } as unknown as Parameters<Doc['addArrow']>[0]));
      });
      const ed = editorOf(doc), opts = { kind, perRow: 1, anticlockwise: false, reagentArrows: false, forked: false };
      ed.arrangeScheme(opts as Parameters<Editor['arrangeScheme']>[0]);
      const ys = () => [...doc.atoms.values()].map((a) => Math.round(a.y * 100) / 100);
      const once = ys();
      expect([kind, Math.min(...once)]).toEqual([kind, 0]);
      expect([kind, ed.arrangeScheme(opts as Parameters<Editor['arrangeScheme']>[0]), ys()]).toEqual([kind, 'unchanged', once]);
    }
  });
});

describe('Redraw after Keep Their Formatting', () => {
  it('gives tables, repeat groups\' labels and rings\' shadows the drawing\'s sizes again', () => {
    const NEXT = { ...ACS_1996, captionSize: 20, labelSize: 20, bondLength: 30, lineWidth: 1 };
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const ids = doc.edit('Draw', () => {
      const add = (s: object) => doc.addShape({ x1: 0, y1: 0, x2: 60, y2: 40, filled: false, lineWidth: undefined, color: '#000000', ...s } as Parameters<Doc['addShape']>[0]).id;
      return [add({ kind: 'table', table: { cols: [30, 30], rows: [20], cells: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]] } }), add({ kind: 'bracket', repeat: { label: 'n' } }), add({ kind: 'ring', shadow: true })];
    });
    const sizes = () => { const [t, b, r] = ids.map((id) => doc.shapes.get(id) as Shape); return [t.table!.size, b.repeatLook?.size, r.shadowSize]; };
    expect(sizes()).toEqual([undefined, undefined, undefined]);
    doc.edit('Keep', () => applyStyle(doc, NEXT, 'new-only'));
    expect(sizes().every((x) => x! > 0)).toBe(true);
    doc.edit('Redraw', () => applyStyle(doc, NEXT, 'restyle'));
    // (the old style is one of the drawing styles)
    expect(sizes()).toEqual([undefined, undefined, undefined]);
  });
});

describe('a table pasted with a filled row, section or table', () => {
  const FILL = 'style="background-color:#1f3864"';
  it('does not bring in white text without the fill it was on', () => {
    const td = '<td style="color:#ffffff;font-weight:bold">Entry</td><td><span style="color:#ffffff">Yield</span></td><td style="color:#ff0000">x</td>';
    for (const html of [`<table><tr ${FILL}>${td}</tr></table>`, `<table><thead ${FILL}><tr>${td}</tr></thead></table>`, `<table ${FILL}><tr>${td}</tr></table>`, `<table><tr bgcolor="#1f3864">${td}</tr></table>`]) {
      expect(parseHtmlTable(html)![0].map((c) => c.runs), html).toEqual([[{ text: 'Entry', bold: true }], [{ text: 'Yield' }], [{ text: 'x', color: '#ff0000' }]]);
    }
    // (no fill: the color stays)
    expect(parseHtmlTable('<table><tr><td style="color:#ffff99">x</td><td>y</td></tr></table>')![0][0].runs).toEqual([{ text: 'x', color: '#ffff99' }]);
  });
});
