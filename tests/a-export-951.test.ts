// @vitest-environment jsdom
//
// PDF, EMF, SVG and picture export, and the chemistry and reaction steps saved with a drawing:
// each test fails without its fix.
import { beforeAll, describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';
import { withSharedStereo } from '../src/chem/copy-smiles';
import { structuresSmiles } from '../src/chem/assistant-smiles';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { itemBox, JOURNALS, preflight } from '../src/preflight';
import type { Item } from '../src/render/vector';
import { VectorContext } from '../src/render/vector';
import { drawChart } from '../src/render/chart-draw';
import { chartData, chartFromRange } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { emfToSvg } from '../src/render/emf-read';
import { conformerTip } from '../src/ui/viewer3d';
import { mapAtoms } from '../src/morph/atom-map';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
const ARROW = { kind: 'reaction', headStyle: 'solid', tail: { x: 0, y: 0 }, head: { x: 0, y: 0 } } as never as object;

describe('the formula of a metal hydride drawn with its ligands as labels', () => {
  const formulaOf = (doc: Doc): string => {
    const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock);
    expect(m).toBeTruthy();
    try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); }
  };
  const complex = (z: number, label: string | undefined, ligands: string[]): Doc => {
    const doc = new Doc();
    doc.edit('d', () => {
      const m = doc.addAtom(0, 0, z, label ? { label } : {});
      ligands.forEach((l, k) => {
        const t = (k * 2 * Math.PI) / ligands.length;
        const el = { PPh3: 15, Cl: 17, CO: 6, OC: 6, CH3: 6 }[l]!;
        doc.addBond(m.id, doc.addAtom(20 * Math.cos(t), 20 * Math.sin(t), el, l === 'Cl' || l === 'CH3' ? {} : { label: l }).id);
      });
    });
    return doc;
  };

  // trans-PtHCl(PPh3)2: Pt, H, Cl and two triphenylphosphines C18H15P (PubChem CID 11776),
  // C36H31ClP2Pt; the hydrides of Chatt & Shaw, J. Chem. Soc. 1962, 5075
  it.each([['PtH', ['PPh3', 'Cl', 'PPh3']], ['PtHCl', ['PPh3', 'PPh3']]] as const)('keeps the hydride of %s bonded to %j', (label, ligands) => {
    expect(formulaOf(complex(78, label, [...ligands]))).toBe('C36H31ClP2Pt');
  });
  // RuH2(PPh3)4: four C18H15P (PubChem CID 11776), two H and Ru, C72H62P4Ru
  it('keeps both hydrides of RuH2 bonded to four PPh3 labels', () => {
    expect(formulaOf(complex(44, 'RuH2', ['PPh3', 'PPh3', 'PPh3', 'PPh3']))).toBe('C72H62P4Ru');
  });
  // a hydride of a metal that has a highest number of bonds here, and those of beryllium, which the engine
  // can't read with more bonds than two: C18H15P (PubChem CID 11776) with ZnHCl, C18H16ClPZn; and still read
  it('keeps the hydride of ZnH beside a PPh3 label, and still reads BeH2 beside one', () => {
    expect(formulaOf(complex(30, 'ZnH', ['PPh3', 'Cl']))).toBe('C18H16ClPZn');
    expect(formulaOf(complex(4, 'BeH2', ['PPh3']))).toMatch(/^C18H\d+BeP$/);
  });

  // PtCl2(PPh3)2 has no hydride: C36H30Cl2P2Pt (two C18H15P, PubChem CID 11776)
  it('adds none to a bare metal', () => {
    expect(formulaOf(complex(78, undefined, ['PPh3', 'Cl', 'PPh3', 'Cl']))).toBe('C36H30Cl2P2Pt');
  });

  // an acetyl on platinum, CH3–C(=O)–Pt: the acetyl group is C2H3O (IUPAC 2013 Recommendations,
  // P-65.1.7), so C2H3OPt, however its carbonyl's label is written
  it.each(['CO', 'OC'])('reads a %s label between a methyl and a metal as an acetyl', (label) => {
    const doc = new Doc();
    doc.edit('d', () => {
      const pt = doc.addAtom(0, 0, 78), c = doc.addAtom(20, 0, 6, { label }), me = doc.addAtom(40, 0, 6);
      doc.addBond(pt.id, c.id); doc.addBond(c.id, me.id);
    });
    expect(formulaOf(doc)).toBe('C2H3OPt');
  });
});

describe('structures sharing an and group, sent as SMILES', () => {
  /** Two 2-chlorobutanes apart, their stereocenters in the and groups given. */
  const two = (g1: number, g2: number) => {
    const doc = new Doc();
    const parts: Set<number>[] = [];
    doc.edit('d', () => [g1, g2].forEach((group, k) => {
      const x = 100 * k;
      const c = doc.addAtom(x, 0, 6, { enhStereo: { type: 'and', group } });
      const me = doc.addAtom(x - 12, 7, 6), et = doc.addAtom(x + 12, 7, 6), end = doc.addAtom(x + 24, 0, 6), cl = doc.addAtom(x, -14, 17);
      doc.addBond(c.id, cl.id, 1, 'wedge'); doc.addBond(c.id, me.id); doc.addBond(c.id, et.id); doc.addBond(et.id, end.id);
      parts.push(new Set([c.id, me.id, et.id, end.id, cl.id]));
    }));
    return { doc, parts };
  };
  /** `most`: the most atoms the engine reads. */
  const send = ({ doc, parts }: ReturnType<typeof two>, most = Infinity) => structuresSmiles(doc, parts,
    async (mb) => { const m = RDKit.get_mol(mb); try { return m.get_num_atoms() > most ? null : m.get_cxsmiles() as string; } finally { m.delete(); } });

  it('are one SMILES, with one group over both', async () => {
    const got = await send(two(1, 1));
    expect(got.count).toBe(2);
    expect(got.smiles).toHaveLength(1);
    expect(got.smiles[0].match(/&\d+:/g)).toHaveLength(1);
  });
  it('are a SMILES each when their groups are not the same one', async () => {
    const got = await send(two(1, 2));
    expect(got).toMatchObject({ count: 2 });
    expect(got.smiles).toHaveLength(2);
  });
  it('are sent one by one when they can\'t be written together, with a note that they share the group', async () => {
    const got = await send(two(1, 1), 5);
    expect(got.count).toBe(2);
    expect(got.smiles).toHaveLength(2);
    for (const s of got.smiles) expect(got.note).toContain(s);
    expect(got.note).toContain('share an and/or stereo group');
    // (nothing to say of ones sent together, or with a group each)
    expect((await send(two(1, 1))).note).toBe('');
    expect((await send(two(1, 2))).note).toBe('');
  });
  it('are read from the drawing as it was asked, when they are sent one by one after all', async () => {
    const drawn = two(1, 1), asked = send(drawn, 5);
    drawn.doc.edit('Clear', () => { for (const id of [...drawn.doc.atoms.keys()]) drawn.doc.removeAtom(id); });
    expect((await asked).smiles).toHaveLength(2);
  });
  it('keep the ions typed as text and grouped with them', async () => {
    // (two ammonium ions, their stereocenters in one and group, each with its chloride typed beside it)
    const doc = new Doc();
    const parts: Set<number>[] = [];
    doc.edit('d', () => [0, 1].forEach((k) => {
      const x = 100 * k, grp = 10 + k;
      const c = doc.addAtom(x, 0, 6, { enhStereo: { type: 'and', group: 1 }, grp });
      const me = doc.addAtom(x - 12, 7, 6, { grp }), et = doc.addAtom(x + 12, 7, 6, { grp }), end = doc.addAtom(x + 24, 0, 6, { grp }), nh3 = doc.addAtom(x, -14, 7, { charge: 1, grp });
      doc.addBond(c.id, nh3.id, 1, 'wedge'); doc.addBond(c.id, me.id); doc.addBond(c.id, et.id); doc.addBond(et.id, end.id);
      doc.addCaption({ x: x + 40, y: 0, runs: [{ text: 'Cl' }, { text: '−', script: 'super' }], size: 10, bold: false, grp });
      parts.push(new Set([c.id, me.id, et.id, end.id, nh3.id]));
    }));
    const got = await send({ doc, parts });
    expect(got.count).toBe(2);
    expect(got.smiles).toHaveLength(1);
    expect(got.smiles[0].match(/\[Cl-\]/g)).toHaveLength(2);
    expect(got.smiles[0].match(/&\d+:/g)).toHaveLength(1);
  });
  it('have that note sent along by the Assistant and Live Link', () => {
    // (main.ts is too large to run in a test: checked as written)
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toContain('const smilesOf = (frags: Set<number>[], from = doc) => structuresSmiles(from, frags,');
    expect(main.match(/const (?:from = chemistryFrom\(\), )?got = await smilesOf\(/g)).toHaveLength(2);
    expect(main).toContain('await structuresSmiles(shown, frags,');
    expect(main.match(/\[\.\.\.got\.smiles, \.\.\.\(got\.note \? \[got\.note\] : \[\]\)\]/g)).toHaveLength(2);
    expect(main).toContain('selectedNote: got.note');
  });
  it('joins structures linked through a third', () => {
    const doc = new Doc();
    const sets: Set<number>[] = [];
    doc.edit('d', () => {
      const a = doc.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }), b = doc.addAtom(50, 0, 6, { enhStereo: { type: 'or', group: 1 } });
      const c = doc.addAtom(100, 0, 6, { enhStereo: { type: 'or', group: 1 } }), e = doc.addAtom(112, 0, 6, { enhStereo: { type: 'and', group: 1 } });
      doc.addBond(c.id, e.id);
      sets.push(new Set([a.id]), new Set([b.id]), new Set([c.id, e.id]));
    });
    expect(withSharedStereo(doc, sets)).toEqual([sets]);
  });
});

describe('a CDXML reaction step that names two arrows', () => {
  /** Three ethanes in a row with two arrows, both named by the first arrow's step. */
  const shared = () => {
    const d = new Doc();
    d.edit('a', () => {
      for (const x of [0, 100, 200]) d.addBond(d.addAtom(x, 0).id, d.addAtom(x + 14.4, 0).id, 1);
      d.addArrow({ ...ARROW, tail: { x: 30, y: 0 }, head: { x: 80, y: 0 } } as never);
      d.addArrow({ ...ARROW, tail: { x: 130, y: 0 }, head: { x: 180, y: 0 } } as never);
    });
    const doc = parse(writeCdxml(d));
    const [one, two] = [...doc.getElementsByTagName('step')];
    one.setAttribute('ReactionStepArrows', [one, two].map((s) => s.getAttribute('ReactionStepArrows')).join(' '));
    two.parentNode!.removeChild(two);
    const xml = new XMLSerializer().serializeToString(doc);
    const back = readCdxml(xml).doc;
    return { xml, back, arrows: [...back.arrows.values()].sort((p, q) => p.tail.x - q.tail.x) };
  };
  const stepsOf = (xml: string) => [...parse(xml).getElementsByTagName('step')].map((s) => ['Arrows', 'Reactants', 'Products'].map((k) => s.getAttribute('ReactionStep' + k)));

  it('gives its roles to both', () => {
    const { arrows } = shared();
    expect(arrows[0].step!.reactants).toHaveLength(1);
    expect(arrows[1].step).toEqual(arrows[0].step);
    expect(arrows[1].step).not.toBe(arrows[0].step);
  });

  it('is left as it is when the drawing is changed and saved', () => {
    const { xml, back } = shared();
    back.edit('Text', () => back.addCaption({ x: 0, y: 200, runs: [{ text: 'note', size: 10, font: 'Arial' }], justify: 'left' } as never));
    expect(stepsOf(writeCdxml(back))).toEqual(stepsOf(xml));
  });

  it('keeps its roles for the other arrow when one is given roles of its own', () => {
    for (const which of [0, 1]) {
      const { xml, back, arrows } = shared();
      const other = arrows[1 - which].step!;
      const atoms = [...back.atoms.values()].sort((p, q) => p.x - q.x);
      back.edit('Roles', () => back.updateArrow(arrows[which].id, { step: { reactants: [`a${atoms[2].id}`], products: [`a${atoms[4].id}`], above: [], below: [], manual: true } }));
      const out = writeCdxml(back);
      expect(stepsOf(out)).toHaveLength(2);
      const [, reactants, products] = stepsOf(xml)[0];
      expect(stepsOf(out).filter((s) => s[1] === reactants && s[2] === products)).toHaveLength(1);
      const again = [...readCdxml(out).doc.arrows.values()].sort((p, q) => p.tail.x - q.tail.x);
      expect(again[1 - which].step).toEqual(other);
      expect(again[which].step!.manual).toBe(true);
      expect(again[which].step!.reactants).not.toEqual(other.reactants);
    }
  });
});

describe('Map Atoms along equivalency signs', () => {
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  /** Structures C–O in a row: '>' a reaction arrow, '=' an equivalency sign between two; each one's numbers. */
  const numbers = (row: string): string[] => withMeasure((t, s) => arialWidth(t, s), () => {
    const d = new Doc();
    const mols: number[][] = [];
    d.edit('m', () => {
      let x = 0;
      for (const ch of row) {
        if (ch === 'A') { const a = d.addAtom(x, 0, 6), b = d.addAtom(x + 14.4, 0, 8); d.addBond(a.id, b.id, 1); mols.push([a.id, b.id]); x += 14.4; }
        else if (ch === '>') { d.addArrow({ ...ARROW, tail: { x: x + 25, y: 0 }, head: { x: x + 75, y: 0 } } as never); x += 100; }
        else { for (const o of [-1.5, 1.5]) d.addShape({ kind: 'line', x1: x + 26, y1: o, x2: x + 34, y2: o } as never); x += 60; }
      }
    });
    const m = mapAtoms(d, new Renderer(noCanvas, noCanvas));
    return mols.map((ids) => ids.map((i) => m.numbers.get(i) ?? '-').join());
  });
  it('numbers a product drawn again past one', () => { expect(numbers('A>A=A')).toEqual(['1,2', '1,2', '1,2']); });
  it('and again past a second', () => { expect(numbers('A>A=A=A')).toEqual(['1,2', '1,2', '1,2', '1,2']); });
  it('numbers a starting material drawn three times', () => { expect(numbers('A=A=A>A')).toEqual(['1,2', '1,2', '1,2', '1,2']); });
});

describe('charts on a log axis that runs downward', () => {
  const draw = (type: 'area' | 'scatter', rows: (string | number)[][], set: Record<string, unknown>) => {
    const wb = new Workbook();
    wb.edit('fill', () => rows.forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: rows.length - 1, c2: rows[0].length - 1 }, type);
    Object.assign(c, { legend: 'none' }, set);
    c.y = { ...(c.y ?? {}), log: true, reverse: true };
    if (type === 'scatter') for (const q of c.series) q.sticks = true;
    const data = chartData(wb, wb.sheet, c), v = new VectorContext();
    drawChart(v, c, data, 360, 240);
    return { data, paths: v.items.filter((i): i is Extract<Item, { kind: 'path' }> => i.kind === 'path') };
  };
  it('fills a stacked area\'s first series up to the top of the plot, where its lowest value is', () => {
    const { data, paths } = draw('area', [['', 'A', 'B'], ['x', 10, 90], ['y', 20, 80], ['z', 30, 70]], { stacked: true });
    const ys = (k: number) => paths.find((p) => p.fill === data[k].color)!.segs.flatMap((s) => (s.k === 'M' || s.k === 'L' ? [s.y] : []));
    // (the axis reads downward, so the first series lies wholly above the second)
    expect(Math.max(...ys(0))).toBeLessThan(Math.max(...ys(1)));
    expect(Math.min(...ys(0))).toBeLessThan(Math.min(...ys(1)));
  });
  it('draws no stick for a value of zero, which a log axis doesn\'t reach', () => {
    const { data, paths } = draw('scatter', [['x', 'A'], [1, 10], [2, 0], [3, 1000]], {});
    // (each stick a move and a line: M at the axis' lowest value, L at the point)
    const sticks = paths.filter((p) => p.stroke?.color === data[0].color).flatMap((p) => p.segs).flatMap((s) => (s.k === 'M' || s.k === 'L' ? [s.y] : []));
    const tall = [0, 1, 2].map((k) => Math.abs(sticks[2 * k + 1] - sticks[2 * k]));
    expect(tall[1]).toBe(0);
    expect(tall[2]).toBeGreaterThan(50);
  });
});

describe('where a cropped or clipped item is drawn, for the journal check', () => {
  const line = { kind: 'path', segs: [{ k: 'M', x: 0, y: 0 }, { k: 'L', x: 500, y: 0 }], stroke: { color: '#000000', width: 2 } } as never as Item;
  it('is only the part its clip leaves', () => {
    expect(itemBox({ ...line, clip: { x1: 0, y1: -10, x2: 100, y2: 10 } } as Item)).toEqual({ x1: 0, y1: -1, x2: 100, y2: 1 });
    expect(itemBox({ ...line, clip: { x1: 0, y1: 20, x2: 100, y2: 40 } } as Item)).toBeNull();
  });
});

describe('the journal check of a figure with text cut away', () => {
  it('doesn\'t judge text its clip leaves nothing of', () => {
    const text = (size: number, clip?: object) => ({ kind: 'text', text: 'abc', x: 10, y: 50, size, family: 'Arial', bold: false, italic: false, angle: 0, color: '#000000', widths: [5, 5, 5], ...(clip ? { clip } : {}) }) as never as Item;
    const j = JOURNALS.find((x) => x.textMin !== undefined)!;
    const small = (items: Item[]) => preflight(items, { x1: 0, y1: 0, x2: 100, y2: 100 }, j, j.sizes[0].id).issues.filter((i) => i.rule === 'text-min' && i.level === 'error');
    expect(small([text(9), text(1)])).toHaveLength(1);
    expect(small([text(9), text(1, { x1: 40, y1: 0, x2: 90, y2: 90 })])).toHaveLength(0);
    // (one only touching the clip's edge, x from 10 to 25, shows nothing either)
    expect(small([text(9), text(1, { x1: 25, y1: 0, x2: 90, y2: 90 })])).toHaveLength(0);
    expect(small([text(9), text(1, { x1: 0, y1: 0, x2: 90, y2: 90 })])).toHaveLength(1);
  });
});

describe('a conformer whose energy is not a number', () => {
  it('has no energy in its tip', () => {
    const none = conformerTip('MMFF94s+', null, 1);
    expect(conformerTip('MMFF94s+', NaN, 1)).toBe(none);
    expect(conformerTip('MMFF94s+', 2, NaN)).not.toContain('NaN');
    expect(conformerTip('GFN2-xTB', Infinity, 1)).not.toContain('Infinity');
  });
});

describe('a metafile\'s pattern brushes', () => {
  const emf = (recs: number[][]): Uint8Array => {
    const head = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
    const words = [...head, ...recs.flat(), 14, 20, 0, 16, 20];
    const out = new DataView(new ArrayBuffer(words.length * 4));
    words.forEach((v, i) => out.setInt32(i * 4, v | 0, true));
    return new Uint8Array(out.buffer);
  };
  /** CreateDIBPatternBrushPt ([MS-EMF] 2.3.7.2): a one-pixel-wide 24-bit pattern of one color. */
  const brush = (w: number, h: number, rgb: number) => {
    const px = Array.from({ length: h * Math.ceil((w * 3) / 4) }, () => rgb);
    const bmi = [40, w, h, 1 | (24 << 16), 0, 0, 0, 0, 0, 0];
    return [94, 32 + 40 + px.length * 4, 1, 0, 32, 40, 72, px.length * 4, ...bmi, ...px];
  };
  it('still fill with their average color', () => {
    const r = emfToSvg(emf([brush(1, 1, 0x00ff0000), [37, 12, 1], [43, 24, 100, 100, 500, 400]]))!;
    expect(r.svg.toLowerCase()).toContain('#ff0000');
  });
});
