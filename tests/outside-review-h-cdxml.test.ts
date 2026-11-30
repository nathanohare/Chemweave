// @vitest-environment jsdom
//
// Outside review, batch H: CDXML and CDX reading and writing. The files are typed here in the layout
// the public CDX/CDXML format reference describes (CDX SDK, chemapps.stolaf.edu/iupac/cdx/sdk/), never
// files made by ChemDraw.

import { describe, it, expect, vi } from 'vitest';
import { imageFor, imageLoading, picturesDecoded } from '../src/render/images';
import { readCdxml, MAP_TAG } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { toMolfile } from '../src/chem/molfile';
import { Doc, type TableData } from '../src/model';
import { gridOf, tableBorders, type ReadCell } from '../src/io/cdxml-table';

const labels = (d: Doc) => [...d.atoms.values()].map((a) => a.label);

describe('a bare node\'s NumHydrogens (#216)', () => {
  // CDX SDK, Atom_NumHydrogens: "The number of (explicit) hydrogens" on the atom. A carbon stating one
  // hydrogen on one bond is a CH (ethylidene, CH3-CH:, IUPAC Gold Book "carbenes"), not the rule's CH3.
  const file = (nh: string) => '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><fragment id="2">'
    + `<n id="3" p="50 50"/><n id="4" p="62 57"${nh}/><b id="5" B="3" E="4"/></fragment></page></CDXML>`;
  it('a bare carbon stating one hydrogen on one bond keeps that count', () => {
    const d = readCdxml(file(' NumHydrogens="1"')).doc;
    expect(labels(d)).toContain('CH');
    // the chemistry engine is told the count: the CH's V2000 valence column is 2 (one bond, one H)
    const mol = toMolfile(d, [...d.atoms.keys()]).molblock;
    expect(mol.split('\n').filter((l) => / C {3}/.test(l)).map((l) => l.slice(48, 51).trim()).sort()).toEqual(['0', '2']);
  });
  it('a bare carbon whose stated count is the rule\'s stays unlabeled', () => {
    expect(labels(readCdxml(file(' NumHydrogens="3"')).doc)).toEqual([null, null]);
    expect(labels(readCdxml(file('')).doc)).toEqual([null, null]);
  });
  // A radical's electrons are counted once: the ethyl radical CH3-CH2• has two hydrogens on its
  // radical carbon, and singlet ethylidene CH3-CH: one on its carbene carbon (IUPAC Gold Book, "radical"
  // and "carbenes").
  it('a bare doublet radical carbon stating the hydrogens it has stays unlabeled (ethyl radical)', () => {
    expect(labels(readCdxml(file(' Radical="Doublet" NumHydrogens="2"')).doc)).toEqual([null, null]);
    // and one stating another count is labeled with it
    expect(labels(readCdxml(file(' Radical="Doublet" NumHydrogens="1"')).doc)).toContain('CH');
  });
  it('a bare singlet carbene carbon stating the hydrogen it has stays unlabeled (ethylidene, CH3-CH:)', () => {
    expect(labels(readCdxml(file(' Radical="Singlet" NumHydrogens="1"')).doc)).toEqual([null, null]);
  });
});

// CDX SDK, Step: ReactionStepAtomMap is pairs of atoms, a reactant atom and its product atom;
// ReactionStepAtomMapManual and ReactionStepAtomMapAuto are the pairs set by hand and worked out.
// One bare carbon per structure: placeholders, no reaction chemistry.
const steps = (stepsXml: string, tagOn = '') => '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">'
  + [10, 11, 12, 13].map((id, i) => `<fragment id="${id + 10}"><n id="${id}" p="${50 + 40 * i} 50">${String(id) === tagOn ? `<objecttag TagType="String" Name="${MAP_TAG}" Value="7"/>` : ''}</n></fragment>`).join('')
  + `<scheme id="30">${stepsXml}</scheme></page></CDXML>`;
const mapOf = (d: Doc) => [...d.atoms.values()].sort((a, b) => a.x - b.x).map((a) => a.mapNo);

describe('a reaction\'s atom maps from CDXML (#212)', () => {
  it('follow a chain of steps whatever order the steps come in', () => {
    // 10 -> 11, 12 -> 13, then 11 -> 12: all four are one atom along the chain
    const d = readCdxml(steps('<step id="31" ReactionStepAtomMap="10 11"/><step id="32" ReactionStepAtomMap="12 13"/><step id="33" ReactionStepAtomMap="11 12"/>')).doc;
    const nos = mapOf(d);
    expect(nos[0]).toBeTruthy();
    expect(new Set(nos).size).toBe(1);
  });
  it('read ChemDraw\'s pairs when some atoms have numbers of ours', () => {
    // atom 10 has our number 7, mapped to 11; 12 -> 13 is ChemDraw's alone
    const d = readCdxml(steps('<step id="31" ReactionStepAtomMap="10 11"/><step id="32" ReactionStepAtomMap="12 13"/>', '10')).doc;
    const nos = mapOf(d);
    expect(nos.slice(0, 2)).toEqual([7, 7]);
    expect(nos[2]).toBeTruthy();
    expect(nos[2]).not.toBe(7);
    expect(nos[3]).toBe(nos[2]);
  });
  it('give a pair whose atoms have different numbers of ours one number, the reactant atom\'s', () => {
    // atom 10 has our 7 and 11 our 9, paired 10 -> 11; 12 has our 5 and no pair, 13 none
    const tag = (v: number) => `<objecttag TagType="String" Name="${MAP_TAG}" Value="${v}"/>`;
    const nos: Record<number, number> = { 10: 7, 11: 9, 12: 5 };
    const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">'
      + [10, 11, 12, 13].map((id, i) => `<fragment id="${id + 10}"><n id="${id}" p="${50 + 40 * i} 50">${nos[id] ? tag(nos[id]) : ''}</n></fragment>`).join('')
      + '<scheme id="30"><step id="31" ReactionStepAtomMap="10 11"/></scheme></page></CDXML>';
    expect(mapOf(readCdxml(file).doc)).toEqual([7, 7, 5, undefined]);
    // the same along a chain whose steps come product first: 11 -> 12 then 10 -> 11
    const chain = file.replace('<step id="31" ReactionStepAtomMap="10 11"/>', '<step id="31" ReactionStepAtomMap="11 12"/><step id="32" ReactionStepAtomMap="10 11"/>');
    expect(mapOf(readCdxml(chain).doc)).toEqual([7, 7, 7, undefined]);
  });
  it('read the manual and automatic maps each in pairs', () => {
    // a manual map left with one atom doesn't shift the automatic pairs
    const d = readCdxml(steps('<step id="31" ReactionStepAtomMapManual="10" ReactionStepAtomMapAuto="12 13"/>')).doc;
    const nos = mapOf(d);
    expect(nos[0]).toBeUndefined();
    expect(nos[1]).toBeUndefined();
    expect(nos[2]).toBeTruthy();
    expect(nos[3]).toBe(nos[2]);
  });
  it('drop a pair as a whole when one of its atoms is deleted', () => {
    const d = readCdxml(steps('<step id="31" ReactionStepAtomMapManual="10 11 12 13"/>')).doc;
    const gone = [...d.atoms.values()].find((a) => a.x === 50 + 40 * 2)!;
    d.edit('Delete', () => d.removeAtom(gone.id));
    const st = new DOMParser().parseFromString(writeCdxml(d).replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml').getElementsByTagName('step')[0];
    expect(st.getAttribute('ReactionStepAtomMapManual')).toBe('10 11');
  });
  it('a curved reaction arrow keeps its step through a save', () => {
    const d = new Doc();
    d.bulk(() => {
      const a = d.addAtom(0, 0), b = d.addAtom(100, 0);
      d.addArrow({
        tail: { x: 30, y: 0 }, head: { x: 80, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 1, headLength: 6, headWidth: 1.5,
        bez: [{ x: 40, y: -20 }, { x: 70, y: -20 }],
        step: { reactants: [`a${a.id}`], products: [`a${b.id}`], above: [], below: [] },
      });
    });
    const back = readCdxml(writeCdxml(d, { name: 't.cdxml' })).doc;
    const r = [...back.arrows.values()][0];
    expect(r.step?.reactants).toHaveLength(1);
    expect(r.step?.products).toHaveLength(1);
  });
});

const fails = (xml: string) => new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml').getElementsByTagName('parsererror').length > 0;

describe('saving a recovered or ChemDraw-sourced file (#211)', () => {
  it('a damaged file opened anyway keeps only what was read as its source', () => {
    const whole = '<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40"><page id="500"><fragment id="1">'
      + '<n id="2" p="10 10"/><n id="3" p="30 10"/><n id="4" p="50 10"/><b id="5" B="2" E="3"/></fragment></page></CDXML>';
    const cut = whole.slice(0, whole.indexOf('<n id="4"') + 12);
    const d = readCdxml(cut, { damaged: 'open' }).doc;
    expect(fails(d.source!.text)).toBe(false);
    // a drawing kept in a project holds the source text without its parsed copy: saved again, it still reads
    d.source = { ...d.source!, xml: undefined };
    d.edit('Add', () => { d.addAtom(80, 10); });
    const back = readCdxml(writeCdxml(d)).doc;
    expect(back.atoms.size).toBe(3);
  });
  it('a deleted text read from a lone label doesn\'t come back as methane', () => {
    // CDX SDK, Node: NodeType "Unspecified" is a label ChemDraw couldn't interpret; it is read as a text
    const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><fragment id="2"><n id="3" p="50 50" NodeType="Unspecified">'
      + '<t id="4" p="47 54"><s font="3" size="10">reagent</s></t></n></fragment><fragment id="5"><n id="6" p="100 50"/><n id="7" p="114 50"/><b id="8" B="6" E="7"/></fragment></page></CDXML>';
    const d = readCdxml(file).doc;
    expect(d.captions.size).toBe(1);
    expect(d.atoms.size).toBe(2);
    d.edit('Delete', () => { for (const id of [...d.captions.keys()]) d.removeCaption(id); });
    const back = readCdxml(writeCdxml(d)).doc;
    expect(back.captions.size).toBe(0);
    expect(back.atoms.size).toBe(2);
  });
  it('a new SVG picture still loading is waited for before it is turned into a PNG', async () => {
    // a browser image that finishes loading a moment later (jsdom loads none by itself)
    class LaterImage { onload: (() => void) | null = null; onerror: (() => void) | null = null; set src(_v: string) { setTimeout(() => this.onload?.(), 20); } }
    vi.stubGlobal('Image', LaterImage);
    try {
      const src = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
      expect(imageLoading(src)).toBe(true);
      await picturesDecoded([src], 2000);
      expect(imageFor(src)).not.toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });
  it('a deleted structure in a table cell doesn\'t come back', () => {
    // CDX SDK, Table: a page for each cell; what is in a cell is placed from its top left corner
    const cell = (id: number, x: number, inner = '') => `<page id="${id}" BoundingBox="${x} 100 ${x + 100} 140">${inner}</page>`;
    const frag = '<fragment id="20"><n id="21" p="20 20"/><n id="22" p="34 20"/><b id="23" B="21" E="22"/></fragment>';
    const file = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><table id="10" BoundingBox="100 100 300 140">${cell(11, 100, '<t id="13" p="5 18"><s font="3" size="10">ethane</s></t>')}${cell(12, 200, frag)}</table></page></CDXML>`;
    const d = readCdxml(file).doc;
    expect(d.atoms.size).toBe(2);
    d.edit('Delete', () => { for (const id of [...d.atoms.keys()]) d.removeAtom(id); });
    const back = readCdxml(writeCdxml(d)).doc;
    expect(back.atoms.size).toBe(0);
    expect([...back.shapes.values()].some((s) => s.kind === 'table')).toBe(true);
  });
});

describe('CDXML tables and shapes (#214)', () => {
  it('cells that make no grid are not spread over every row and column pair', () => {
    // 600 cells each in a row and a column of their own would be 360,000 places
    const cells: ReadCell[] = Array.from({ length: 600 }, (_, i) => ({ x1: i * 10, y1: i * 10, x2: i * 10 + 10, y2: i * 10 + 10, cell: { runs: [] }, borders: { left: 0, top: 0, bottom: 0, right: 0 } }));
    expect(gridOf(cells)).toBeNull();
    // (a real table still reads)
    expect(gridOf(cells.slice(0, 1))?.rows).toHaveLength(1);
  });
  it('no rule runs across a cell merged into the row under it', () => {
    const t: TableData = { cols: [40, 40], rows: [[{ runs: [], rowSpan: 2 }, { runs: [] }], [{ runs: [] }, { runs: [] }]], head: 0, lines: 'grid' };
    const b = tableBorders(t, 1);
    expect(b[0][0].bottom).toBe(0);
    expect(b[1][0].top).toBe(0);
    // (the cell beside it keeps its rule)
    expect(b[0][1].bottom).toBe(1);
  });
  it('a border set wider in ChemDraw stays after a cell\'s text is edited', () => {
    // CDX SDK, Border: a cell's side and its LineWidth
    const borders = (w: number) => ['left', 'top', 'bottom', 'right'].map((s, i) => `<border id="${100 + w * 10 + i}" Side="${s}" LineWidth="${s === 'bottom' ? w : 1}"/>`).join('');
    const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1"><table id="10" BoundingBox="100 100 300 140">'
      + `<page id="11" BoundingBox="100 100 200 140"><t id="13" p="5 18"><s font="3" size="10">ethanol</s></t>${borders(3)}</page>`
      + `<page id="12" BoundingBox="200 100 300 140"><t id="14" p="5 18"><s font="3" size="10">78 °C</s></t>${borders(4)}</page></table></page></CDXML>`;
    const d = readCdxml(file).doc;
    const s = [...d.shapes.values()].find((x) => x.kind === 'table')!;
    d.edit('Type', () => d.updateShape(s.id, { table: { ...s.table!, rows: [[{ ...s.table!.rows[0][0], runs: [{ text: 'methanol' }] }, s.table!.rows[0][1]]] } }));
    const xml = writeCdxml(d);
    const widths = [...new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml').getElementsByTagName('border')].filter((e) => e.getAttribute('Side') === 'bottom').map((e) => e.getAttribute('LineWidth'));
    expect(widths).toEqual(['3', '4']);
    expect(xml).toContain('methanol');
  });
  it('a table whose borders are its lines at the drawing\'s width follows the drawing\'s line width when it changes', () => {
    const borders = (id: number) => ['left', 'top', 'bottom', 'right'].map((s, i) => `<border id="${id + i}" Side="${s}" LineWidth="1"/>`).join('');
    const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1"><table id="10" BoundingBox="100 100 300 140">'
      + `<page id="11" BoundingBox="100 100 200 140"><t id="13" p="5 18"><s font="3" size="10">ethanol</s></t>${borders(100)}</page>`
      + `<page id="12" BoundingBox="200 100 300 140"><t id="14" p="5 18"><s font="3" size="10">78 °C</s></t>${borders(110)}</page></table></page></CDXML>`;
    const d = readCdxml(file).doc;
    const s = [...d.shapes.values()].find((x) => x.kind === 'table')!;
    expect(s.table!.edges).toBeUndefined();
    d.edit('Style', () => d.setStyle({ ...d.style, lineWidth: 2 }));
    // (the table edited too, so it is written afresh rather than kept as the file had it)
    d.edit('Type', () => d.updateShape(s.id, { table: { ...s.table!, rows: [[{ ...s.table!.rows[0][0], runs: [{ text: 'methanol' }] }, s.table!.rows[0][1]]] } }));
    const xml = writeCdxml(d);
    const widths = [...new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml').getElementsByTagName('border')].map((e) => e.getAttribute('LineWidth'));
    expect(widths.length).toBeGreaterThan(0);
    expect(new Set(widths)).toEqual(new Set(['2']));
  });
  it('a filled curve with no heads reads closed and filled', () => {
    // CDX SDK, Curve_Type: 0x0080 filled; six points make two segments, each a point with its handles
    const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><curve id="2" CurveType="128" CurvePoints="0 0 10 0 20 0 30 20 20 40 10 40"/></page></CDXML>';
    const d = readCdxml(file).doc;
    const sh = [...d.shapes.values()][0];
    expect(sh?.filled).toBe(true);
  });
});

describe('edits to an existing ChemDraw file (#213)', () => {
  // CDX SDK, Document: BondLength, LineWidth and the background color (bgcolor, an index into the color table)
  const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40" LineWidth="0.60" bgcolor="1"><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/></colortable>'
    + '<page id="1"><fragment id="2"><n id="3" p="50 50"/><n id="4" p="62 57"/><b id="5" B="3" E="4"/></fragment></page></CDXML>';
  const root = (xml: string) => new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml').documentElement;
  it('writes a changed document style and background, and leaves the rest as it was', () => {
    const d = readCdxml(file).doc;
    d.edit('Style', () => { d.setStyle({ ...d.style, bondLength: 20 }); d.background = '#ffffe0'; });
    const r = root(writeCdxml(d));
    expect(r.getAttribute('BondLength')).toBe('20.00');
    expect(r.getAttribute('LineWidth')).toBe('0.60');
    expect(readCdxml(writeCdxml(d)).doc.background).toBe('#ffffe0');
  });
  it('leaves an unchanged file as it was', () => {
    const d = readCdxml(file).doc;
    expect(writeCdxml(d)).toBe(file);
  });
});
