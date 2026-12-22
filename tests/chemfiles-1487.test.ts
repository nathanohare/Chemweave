// @vitest-environment jsdom
//
// ChemDraw files (CDXML and CDX): what is read wrongly or lost on saving. Every file is made up here,
// from CDXML's documented attributes; the molecules are textbook ones (ethane, benzene, ammonium).
// The expected charges, orders and widths are the numbers written in the files (no source needed:
// they are inputs, not chemistry data).

import { describe, it, expect } from 'vitest';
import { Doc, PARTIAL } from '../src/model';
import { BOND_LOOK_TAG, readCdxml, skippedText } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxToCdxml, cdxmlToCdx, MAX_CDX_DEPTH, withoutCdxOnly } from '../src/io/cdx';
import { writeDrawing } from '../src/cli/ops';
import { applyStyle } from '../src/drawing-styles';
import { ACS_1996 } from '../src/style';
import { emptyTable, layoutTable } from '../src/table';
import { circleRings } from '../src/chem/aromatic';

const FONTS = '<fonttable><font id="3" charset="iso-8859-1" name="Arial"/><font id="4" charset="iso-8859-1" name="Times New Roman"/></fonttable>';
const file = (inner: string, root = 'BondLength="30" LineWidth="1" LabelSize="10" LabelFont="3" LabelFace="96"') =>
  `<?xml version="1.0" encoding="UTF-8" ?><CDXML ${root}>${FONTS}<page id="1" BoundingBox="0 0 500 500">${inner}</page></CDXML>`;
const read = (xml: string) => readCdxml(xml).doc;
const again = (d: Doc) => read(writeCdxml(d));
const xmlOf = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
const atoms = (d: Doc) => [...d.atoms.values()];
const bonds = (d: Doc) => [...d.bonds.values()];
const label = (text: string, attrs: string) => file(`<fragment id="2"><n id="10" p="100 100" ${attrs}><t p="96 104" BoundingBox="96 95 120 104"><s font="3" size="10" face="96">${text}</s></t></n><n id="11" p="130 100"/><b id="12" B="10" E="11"/></fragment>`);

describe('a charge written in a label', () => {
  it.each([['Fe+2', 'Element="26" Charge="2"', 'Fe'], ['Ca++', 'Element="20" Charge="2"', 'Ca'], ['O-2', 'Element="8" Charge="-2"', 'O']])('after it as %s is taken for the atom\'s own and not added again', (text, attrs, bare) => {
    const d = read(label(text, attrs));
    const a = d.atoms.get(10)!;
    expect(a.hideCharge ?? false).toBe(false);
    expect(a.label ?? bare).toBe(bare);
    // written afresh (the label made bigger): the charge once
    d.edit('Size', () => d.updateAtom(10, { s: 1.5 }));
    const t = xmlOf(writeCdxml(d)).querySelector('n[id="10"] t')!.textContent!;
    expect(t.match(/[+\-−]/g)).toHaveLength(1);
    expect(t.replace(/[^\d]/g, '')).toBe('2');
  });

  it('in front of it, as +H3N, is not drawn a second time', () => {
    const d = read(label('+H3N', 'Element="7" Charge="1" NumHydrogens="3"'));
    const a = d.atoms.get(10)!;
    expect(a.charge).toBe(1);
    expect(a.label ?? '').not.toContain('+');
    d.edit('Move', () => d.moveAtoms(new Set([10, 11]), 5, 0));
    expect(xmlOf(writeCdxml(d)).querySelector('n[id="10"] t')!.textContent).toBe('+H3N');
  });
});

describe('turned text', () => {
  // centered on p and turned a quarter turn, 60 pt long: its box runs 30 pt up and down the page from p
  const turned = (just: string, box: string) => file(`<t id="20" p="100 100" BoundingBox="${box}" Justification="${just}" CaptionJustification="${just}" RotationAngle="5898240"><s font="3" size="10">Energy (kJ)</s></t>`);
  it('centered or right-aligned starts back along the way it is turned', () => {
    const mid = read(turned('Center', '97.5 70 107.5 130')).captions.get(20)!;
    expect(mid.x).toBeCloseTo(100, 1);
    expect(mid.y).toBeCloseTo(70, 0);
    const right = read(turned('Right', '97.5 40 107.5 100')).captions.get(20)!;
    expect(right.x).toBeCloseTo(100, 1);
    expect(right.y).toBeCloseTo(40, 0);
    // and an edited one is saved with p where it belongs
    const d = read(turned('Center', '97.5 70 107.5 130'));
    d.edit('Move', () => d.updateCaption(20, { x: d.captions.get(20)!.x + 10 }));
    const back = again(d).captions.get(20)!;
    expect(back.x).toBeCloseTo(110, 1);
    expect(back.y).toBeCloseTo(70, 0);
  });
});

/** Benzene drawn with a circle, its middle at (x, y). */
function circledBenzene(d: Doc, x: number, y: number): number[] {
  const R = d.style.bondLength;
  const ids = [0, 1, 2, 3, 4, 5].map((i) => d.addAtom(x + R * Math.sin((i * Math.PI) / 3), y - R * Math.cos((i * Math.PI) / 3)).id);
  ids.forEach((id, i) => d.addBond(id, ids[(i + 1) % 6], i % 2 ? 1 : 2));
  circleRings(d, ids.flatMap((id) => d.adj.get(id) ?? []));
  return ids;
}
const circles = (xml: string) => [...xmlOf(xml).querySelectorAll('graphic')].filter((g) => /Circle/.test(g.getAttribute('OvalType') ?? '')).length;

describe('aromatic circles', () => {
  it('stay with a structure in a table cell', () => {
    const d = new Doc();
    const t = { ...emptyTable(1, 1, 10), cols: [120], rowH: [{ h: 90 }] };
    const lay = layoutTable(t, d.style.captionSize, (s, size) => s.length * size * 0.5);
    d.edit('Build', () => {
      d.addShape({ kind: 'table', x1: 200, y1: 200, x2: 200 + lay.width, y2: 200 + lay.height, table: t });
      circledBenzene(d, 200 + lay.width / 2, 200 + lay.height / 2);
    });
    const xml = writeCdxml(d);
    expect(xmlOf(xml).querySelector('table fragment graphic')).not.toBeNull();
    const back = read(xml);
    expect(bonds(back).filter((b) => b.circle)).toHaveLength(6);
    expect([...back.shapes.values()].map((s) => s.kind)).toEqual(['table']);
  });

  it('go from the file with the whole ring', () => {
    const d = new Doc();
    d.edit('Build', () => { circledBenzene(d, 100, 100); d.addAtom(300, 300); });
    const b = read(writeCdxml(d));
    const ring = atoms(b).filter((a) => b.degree(a.id)).map((a) => a.id);
    b.edit('Delete', () => ring.forEach((id) => b.removeAtom(id)));
    const out = writeCdxml(b);
    expect(circles(out)).toBe(0);
    expect(read(out).shapes.size).toBe(0);
  });
});

/** A CDX file with an object put in at the end of its page: tag, id, one property, its end. */
function withObject(xml: string, tag: number, prop: number[]): Uint8Array {
  const cdx = cdxmlToCdx(xml);
  const obj = [tag & 255, tag >> 8, 0x63, 0, 0, 0, ...prop, 0, 0];
  // (the file ends with the ends of the page and of the document, two zero bytes each)
  const at = cdx.length - 4, out = new Uint8Array(cdx.length + obj.length);
  out.set(cdx.subarray(0, at)); out.set(obj, at); out.set(cdx.subarray(at), at + obj.length);
  return out;
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const ETHANE = '<fragment id="2"><n id="10" p="100 100"/><n id="11" p="130 100"/><b id="12" B="10" E="11"/></fragment>';

describe('a CDX file with an object the program does not know', () => {
  // 0x8022 is a stoichiometry grid; the property is a made-up one of four bytes
  const PROP = [0xb4, 0x7b, 4, 0, 0xde, 0xad, 0xbe, 0xef];
  it('says so on opening and keeps it on saving, as a CDXML file does', () => {
    const { doc, stats } = readCdxml(cdxToCdxml(withObject(file(ETHANE), 0x8022, PROP)));
    expect(skippedText(stats.skipped)).toBe('1 stoichiometry grid');
    doc.edit('Add', () => { doc.addAtom(200, 200); });
    expect(hex(cdxmlToCdx(writeCdxml(doc, { cdx: true })))).toContain(hex(Uint8Array.from([0x22, 0x80, 0x63, 0, 0, 0, ...PROP, 0, 0])));
    // a CDXML file gets no element ChemDraw has never heard of
    expect(writeCdxml(doc)).not.toContain('ChemIllustratorCdx');
  });
  it('and one CDX can\'t be given is named in the notes', () => {
    const notes: string[] = [];
    cdxmlToCdx(file(`${ETHANE}<stoichiometrygrid id="50"/>`), notes);
    expect(notes.join(' ')).toContain('1 stoichiometry grid left out');
  });
});

describe('a CDX file', () => {
  it('keeps a text box\'s exact width, and never makes it narrower', () => {
    const cdx = cdxmlToCdx(file('<t id="20" p="50 50" WordWrapWidth="123.46"><s font="3" size="10">A text in a box</s></t>'));
    const xml = cdxToCdxml(cdx);
    expect(read(xml).captions.get(20)!.wrap).toBeCloseTo(123.46, 2);
    // what another program reads: the whole number above it (tag 0x0703, 2 bytes)
    expect(hex(cdx)).toContain('030702007c00');
    // a width set there since wins over the one kept
    const wider = Uint8Array.from(hex(cdx).replace('030702007c00', '03070200c800').match(/../g)!.map((x) => parseInt(x, 16)));
    expect(read(cdxToCdxml(wider)).captions.get(20)!.wrap).toBe(200);
  });
  it('keeps an atom number with a prime or Greek letter, and says when one is lost', () => {
    const d = new Doc();
    d.edit('Build', () => { const a = d.addAtom(0, 0), b = d.addAtom(30, 0); d.addBond(a.id, b.id); d.updateAtom(a.id, { atomNumber: '1′', showNumber: true }); d.updateAtom(b.id, { atomNumber: 'α', showNumber: true }); });
    const notes: string[] = [];
    expect(atoms(read(cdxToCdxml(cdxmlToCdx(writeCdxml(d), notes)))).map((a) => a.atomNumber)).toEqual(['1′', 'α']);
    expect(notes).toEqual([]);
    cdxmlToCdx(file('<fragment id="2"><n id="10" p="0 0" AtomNumber="β"/></fragment>'), notes);
    expect(notes.join(' ')).toContain("characters a CDX file can't hold");
  });
});

describe('a drawing style changed in a ChemDraw file', () => {
  it('reaches the size, font and bold of the labels it already has', () => {
    const d = read(label('OH', 'Element="8" NumHydrogens="1"'));
    d.edit('Style', () => applyStyle(d, { ...d.style, labelSize: 7, labelFont: 'Times New Roman', labelFace: 1 }, 'restyle'));
    const out = writeCdxml(d);
    const s = xmlOf(out).querySelector('n[id="10"] t s')!;
    expect([s.getAttribute('size'), s.getAttribute('font'), Number(s.getAttribute('face')) & 1]).toEqual(['7', '4', 1]);
    const a = read(out).atoms.get(10)!;
    expect([a.s ?? 1, a.font, a.face]).toEqual([1, undefined, undefined]);
  });
  it('reaches a label on an atom nothing else about which changed', () => {
    const d = read(label('OH', 'Element="8" NumHydrogens="1"'));
    d.edit('Label size', () => { d.style = { ...d.style, labelSize: 14 }; });
    expect(again(d).atoms.get(10)!.s ?? 1).toBeCloseTo(1, 5);
  });

  const FRAG = '<fragment id="2" LineWidth="1.30" BoldWidth="3" MarginWidth="3" BondSpacing="22"><n id="10" p="100 100"/><n id="11" p="130 100"/><n id="13" p="160 100"/><n id="15" p="190 100"/><b id="12" B="10" E="11"/><b id="14" B="11" E="13"/><b id="16" B="13" E="15"/></fragment>';
  it('takes the widths the file keeps on a structure\'s fragment off its bonds', () => {
    const d = read(file(FRAG));
    expect(bonds(d).every((b) => Math.abs((b.s ?? 1) - 1.3) < 1e-6)).toBe(true);
    d.edit('Style', () => applyStyle(d, { ...ACS_1996 }, 'restyle'));
    const back = again(d);
    for (const b of bonds(back)) expect([b.s ?? 1, b.boldWidth, b.marginWidth, b.bondSpacing]).toEqual([1, undefined, undefined, undefined]);
    for (const a of atoms(back)) expect(a.marginWidth).toBeUndefined();
  });
  it('keeps the fragment\'s widths on the bonds beside one that no longer has them', () => {
    const d = read(file(FRAG));
    d.edit('Width', () => d.updateBond(12, { s: undefined, boldWidth: undefined, hashSpacing: undefined, marginWidth: undefined, bondLength: undefined, bondSpacing: undefined }));
    const back = again(d);
    expect(back.bonds.get(12)!.s ?? 1).toBe(1);
    expect(back.bonds.get(14)!.s).toBeCloseTo(1.3, 3);
    expect(back.bonds.get(14)!.bondSpacing).toBe(22);
  });
  it('or splitting a structure leaves both halves the fragment\'s widths', () => {
    const d = read(file(FRAG));
    d.edit('Delete', () => d.removeBond(14));
    const back = again(d);
    expect(back.bonds.size).toBe(2);
    for (const b of bonds(back)) { expect(b.s).toBeCloseTo(1.3, 3); expect(b.boldWidth).toBeCloseTo(3, 3); }
  });

  it('leaves arrowheads, box corners and shadows the size they were', () => {
    const d = read(file('<arrow id="20" ArrowheadHead="Full" HeadSize="1000" ArrowheadCenterSize="875" ArrowheadWidth="250" Head3D="80 20 0" Tail3D="20 20 0"/><arrow id="21" ArrowheadHead="Full" LineWidth="1" Head3D="80 40 0" Tail3D="20 40 0"/><arrow id="22" ArrowheadHead="Full" LineWidth="2" HeadSize="1000" ArrowheadWidth="250" Head3D="80 60 0" Tail3D="20 60 0"/>'
      + '<graphic id="23" BoundingBox="200 160 100 100" GraphicType="Rectangle" RectangleType="RoundEdge Shadow" CornerRadius="1200" ShadowSize="400"/>'
      + '<curve id="24" CurvePoints="20 200 20 200 40 180 60 220 80 200 80 200" CurveType="8" HeadSize="1000" ArrowheadWidth="300"/>'));
    const was = [...d.arrows.values()].map((r) => [r.headLength, r.headWidth]);
    d.edit('Style', () => applyStyle(d, { ...ACS_1996 }, 'restyle'));
    const back = again(d);
    [...back.arrows.values()].forEach((r, i) => { expect(r.headLength).toBeCloseTo(was[i][0], 1); expect(r.headWidth).toBeCloseTo(was[i][1], 1); });
    expect(back.arrows.get(21)!.lineWidth).toBeUndefined();
    expect(back.arrows.get(20)!.headCenter).toBeCloseTo(0.875, 2);
    const box = back.shapes.get(23)!;
    expect(box.radius).toBeCloseTo(12, 1);
    expect(box.shadowSize).toBeCloseTo(4, 1);
  });
});

describe('saving a ChemDraw file keeps', () => {
  it('a group whole when it holds an object that is not shown', () => {
    const text = file(`<group id="5"><t id="20" p="50 50"><s font="3" size="10">a</s></t><t id="21" p="50 80"><s font="3" size="10">b</s></t><stoichiometrygrid id="30"/></group>`);
    expect(writeCdxml(read(text))).toBe(text);
    // taken apart from one member, the rest and the object stay together
    const d = read(text.replace('<stoichiometrygrid', '<t id="22" p="50 90"><s font="3" size="10">c</s></t><stoichiometrygrid'));
    d.edit('Ungroup one', () => d.updateCaption(20, { grp: undefined, grpPath: undefined }));
    const out = xmlOf(writeCdxml(d));
    expect(out.querySelector('stoichiometrygrid')!.parentElement).toBe(out.querySelector('t[id="21"]')!.parentElement);
  });

  it('a contracted label\'s inner structure with the label when both are moved and restyled', () => {
    const d = read(file('<fragment id="2"><n id="10" p="100 100" NodeType="Fragment"><fragment id="30"><n id="31" p="100 100" Element="8"/><n id="32" p="130 100"/><n id="33" p="100 100" NodeType="ExternalConnectionPoint"/><b id="34" B="31" E="32"/><b id="35" B="33" E="31"/></fragment><t p="96 104" BoundingBox="96 95 120 104"><s font="3" size="10" face="96">OMe</s></t></n><n id="11" p="70 100"/><b id="12" B="10" E="11"/></fragment>'));
    d.edit('Move and size', () => { d.moveAtoms(new Set([10, 11]), 200, 50); d.updateAtom(10, { s: 1.5 }); });
    const p = xmlOf(writeCdxml(d)).querySelector('n[id="10"] > fragment > n')!.getAttribute('p')!.split(' ').map(Number);
    expect(p).toEqual([300, 150]);
  });

  it('the circled charge beside a counter-ion\'s text that is deleted', () => {
    const d = read(file('<fragment id="2"><n id="10" p="100 100" NodeType="Fragment" NeedsClean="yes"><t id="13" p="96 104" BoundingBox="96 95 120 104"><s font="3" size="10" face="96">BF4</s></t></n><graphic id="14" BoundingBox="125 95 131 95" GraphicType="Symbol" SymbolType="CircleMinus"/></fragment>'));
    expect([d.captions.size, d.shapes.size]).toEqual([1, 1]);
    d.edit('Delete', () => d.removeCaption([...d.captions.keys()][0]));
    expect([...again(d).shapes.values()].map((s) => s.symbol)).toEqual(['CircleMinus']);
  });

  it('a curve kept with a structure whose atoms are deleted', () => {
    const d = read(file(`<fragment id="2"><n id="10" p="100 100"/><n id="11" p="130 100"/><b id="12" B="10" E="11"/><curve id="15" CurvePoints="20 200 20 200 40 180 60 220 80 200 80 200" CurveType="0"/></fragment>`));
    expect(d.shapes.size).toBe(1);
    d.edit('Delete', () => { d.removeAtom(10); d.removeAtom(11); });
    expect(again(d).shapes.size).toBe(1);
  });

  const S_ARROW = [{ x: 0.3, y: 0.4 }, { x: 0.7, y: -0.4 }];
  it('a curved arrow\'s hand-set animation pairing', () => {
    const d = new Doc();
    d.edit('Build', () => { d.addAtom(0, 0); d.addAtom(200, 0); });
    const [a, b] = atoms(d).map((x) => x.id);
    d.edit('Arrow', () => d.addArrow({ tail: { x: 50, y: 0 }, head: { x: 150, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5, bez: S_ARROW, morph: { pairs: [[a, b]] } }));
    const back = read(writeCdxml(d));
    expect([...back.arrows.values()][0].morph?.pairs).toHaveLength(1);
    // and changed in an opened file
    const r = [...back.arrows.values()][0];
    back.edit('Pairing', () => back.updateArrow(r.id, { morph: { ...r.morph, exact: true } }));
    expect([...again(back).arrows.values()][0].morph?.exact).toBe(true);
  });
  it('a curved arrow\'s head center', () => {
    const d = new Doc();
    d.edit('Arrow', () => d.addArrow({ tail: { x: 50, y: 0 }, head: { x: 150, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5, bez: S_ARROW, headCenter: 0.5 }));
    expect([...again(d).arrows.values()][0].headCenter).toBe(0.5);
  });

  it.each(['dative', 'hydrogen', 'ionic'] as const)('a partial bond\'s order when it is drawn %s', (display) => {
    const d = new Doc();
    d.edit('Build', () => { const a = d.addAtom(0, 0), b = d.addAtom(30, 0); d.addBond(a.id, b.id, PARTIAL, display); });
    const b = bonds(again(d))[0];
    expect([b.order, b.display]).toEqual([PARTIAL, display]);
  });
});

describe('read from a ChemDraw file', () => {
  it('a shaded closed curve is filled and shaded, and saved so', () => {
    const d = read(file('<curve id="15" CurvePoints="20 60 20 20 60 20 60 20 60 60 20 60" CurveType="1" Closed="yes" FillType="Shaded"/>'));
    const s = [...d.shapes.values()][0];
    expect([s.filled, s.fill]).toEqual([true, 'shaded']);
    d.edit('Color', () => d.updateShape(s.id, { color: '#ff0000' }));
    const back = [...again(d).shapes.values()][0];
    expect([back.filled, back.fill]).toEqual([true, 'shaded']);
  });
  it('an older no-go or dipole arrow has its head and mark', () => {
    const d = read(file(['NoGo', 'FullHead NoGo', 'Dipole'].map((w, i) => `<graphic id="${20 + i}" BoundingBox="80 ${20 + 20 * i} 20 ${20 + 20 * i}" GraphicType="Line" ArrowType="${w}"/>`).join('')));
    expect([...d.arrows.values()].map((r) => [r.headStyle, r.noGo, !!r.dipole])).toEqual([['full', true, false], ['full', true, false], ['full', false, true]]);
  });
});

describe('from the reviews', () => {
  const turnedDoc = (rot: number, justify: 'center' | 'right', wrap?: number) => {
    const d = new Doc();
    d.edit('Text', () => d.addCaption({ x: 100, y: 100, runs: [{ text: 'Reagents and conditions for the reaction shown', size: 10 }], justify, rot, wrap }));
    return d;
  };
  const start = (xml: string) => { const c = [...read(xml).captions.values()][0]; return { x: c.x, y: c.y }; };

  it('turned text saved here opens where it was, at any angle, wrapped or not', () => {
    for (const justify of ['center', 'right'] as const) for (const wrap of [undefined, 100]) for (let rot = -175; rot <= 180; rot += 7) {
      const at = start(writeCdxml(turnedDoc(rot, justify, wrap)));
      expect(Math.hypot(at.x - 100, at.y - 100), `${justify} ${wrap} ${rot}`).toBeLessThan(0.5);
    }
  });

  it('turned text saved by an older version, its p along the page, opens where it was at a small angle too', () => {
    for (const rot of [3, 5, 15, 30, 90]) {
      const x = xmlOf(writeCdxml(turnedDoc(rot, 'right', 200)));
      const t = x.querySelector('t')!;
      t.setAttribute('p', '300 100');
      for (const tag of [...t.querySelectorAll('objecttag')]) if (/turned from p/.test(tag.getAttribute('Name')!)) tag.remove();
      const at = start(new XMLSerializer().serializeToString(x));
      expect(Math.hypot(at.x - 100, at.y - 100), String(rot)).toBeLessThan(0.5);
    }
  });

  it('a restyled label that runs left is written the way it runs, so it reads back the same', () => {
    const d = read(file('<fragment id="2"><n id="10" p="100 100" NodeType="Fragment"><t p="104 104" BoundingBox="80 95 104 104" LabelJustification="Right" Justification="Right"><s font="3" size="10" face="96">PCy3</s></t></n><n id="11" p="130 100"/><b id="12" B="10" E="11"/></fragment>'));
    const before = d.atoms.get(10)!.label;
    d.edit('Style', () => { d.style = { ...d.style, labelSize: 7 }; });
    expect(again(d).atoms.get(10)!.label).toBe(before);
  });

  it('a carbon shown by its structure\'s setting stays shown on the half split off, and no other is', () => {
    const d = read(file('<fragment id="2" ShowTerminalCarbonLabels="yes"><n id="10" p="100 100"/><n id="11" p="126 115"/><n id="12" p="152 100"/><n id="13" p="178 115"/><b id="20" B="10" E="11"/><b id="21" B="11" E="12"/><b id="22" B="12" E="13"/></fragment>'));
    d.edit('Delete', () => d.removeBond(21));
    const shown = (x: Doc) => atoms(x).map((a) => [Math.round(a.x), !!a.showCarbon]).sort((p, q) => Number(p[0]) - Number(q[0]));
    expect(shown(d)).toEqual([[100, true], [126, false], [152, false], [178, true]]);
    expect(shown(again(d))).toEqual(shown(d));
  });

  it.each(['FullHead', 'Hollow', 'RetroSynthetic', 'Equilibrium'])('an older %s arrow keeps its head size through a change of style', (kind) => {
    const d = read(file(`<graphic id="20" BoundingBox="80 20 20 20" GraphicType="Line" ArrowType="${kind}"/>`));
    d.edit('Style', () => applyStyle(d, ACS_1996));
    const sizes = (x: Doc) => { const r = [...x.arrows.values()][0]; return [r.headLength, r.headWidth, r.headCenter ?? 0.875].map((v) => +v.toFixed(1)); };
    expect(sizes(again(d))).toEqual(sizes(d));
  });

  it('a dashed line keeps its dashes through a change of style', () => {
    const d = read(file('<graphic id="20" BoundingBox="80 20 20 20" GraphicType="Line" LineType="Dashed"/>', 'BondLength="30" LineWidth="1" HashSpacing="4" LabelSize="10" LabelFont="3" LabelFace="96"'));
    const was = [...d.shapes.values()][0].hashSpacing;
    expect(was).toBe(4);
    d.edit('Style', () => applyStyle(d, ACS_1996));
    expect([...again(d).shapes.values()][0].hashSpacing).toBe(was);
  });

  const PROP = [0xb4, 0x7b, 4, 0, 0xde, 0xad, 0xbe, 0xef];
  it('an unknown CDX object with a high tag is kept, and a damaged one doesn\'t spoil the file', () => {
    const { doc } = readCdxml(cdxToCdxml(withObject(file(ETHANE), 0x9001, PROP)));
    doc.edit('Add', () => { doc.addAtom(200, 200); });
    expect(hex(cdxmlToCdx(writeCdxml(doc, { cdx: true })))).toContain(hex(Uint8Array.from([0x01, 0x90, 0x63, 0, 0, 0, ...PROP, 0, 0])));
    for (const data of ['b47bffff', 'b47b0400de', '0000', 'b4']) {
      const cdx = cdxmlToCdx(file(`${ETHANE}<ChemIllustratorCdxObject CdxTag="8022" CdxData="${data}"/>`));
      expect(read(cdxToCdxml(cdx)).atoms.size).toBe(2);
    }
  });

  it('an unknown CDX object is spoken of once, wherever it is', () => {
    const o = (tag: string, inner = '') => `<ChemIllustratorCdxObject CdxTag="${tag}" CdxData="">${inner}</ChemIllustratorCdxObject>`;
    const said = (inner: string) => skippedText(readCdxml(file(inner)).stats.skipped);
    expect(said(o('8022', o('8023', o('8024')) + o('8023')))).toBe('1 stoichiometry grid');
    expect(said(`<fragment id="2"><n id="10" p="100 100">${o('8025')}</n></fragment>`)).toBe('1 biological shape');
  });

  it('saving a CDX file\'s unknown object as CDXML says it is left out', () => {
    const { doc } = readCdxml(cdxToCdxml(withObject(file(ETHANE), 0x8022, PROP)));
    const notes: string[] = [];
    writeCdxml(doc, { notes });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('left out');
    const none: string[] = [];
    writeCdxml(read(file(ETHANE)), { notes: none });
    expect(none).toEqual([]);
  });
});

describe('from the outside reviews', () => {
  const two = (n1: string, b = '') => file(`<fragment id="2">${n1}<n id="11" p="130 100"/><b id="12" B="10" E="11"${b}/></fragment>`);
  const lab = (runs: string, attrs = '') => `<n id="10" p="100 100" ${attrs}><t p="96 104" BoundingBox="96 95 120 104">${runs}</t></n>`;
  const run = (text: string, font = 3) => `<s font="${font}" size="10" face="96">${text}</s>`;
  const kept = (tag: string, inner = '', data = '') => `<ChemIllustratorCdxObject id="40" CdxTag="${tag}" CdxData="${data}">${inner}</ChemIllustratorCdxObject>`;

  it('the character a bond meets is counted without a charge written in front of the label, and saved with it', () => {
    const d = read(two(lab(run('+Me3NCH2'), 'Charge="1" NodeType="Fragment"'), ' BeginAttach="4"'));
    expect(d.atoms.get(10)!.label).toBe('Me3NCH2');
    expect(d.bonds.get(12)!.beginAttach).toBe(3); // the N
    d.edit('Color', () => { d.updateBond(12, { color: '#ff0000' }); d.moveAtoms(new Set([10, 11]), 3, 0); });
    expect(xmlOf(writeCdxml(d)).querySelector('b')!.getAttribute('BeginAttach')).toBe('4');
    // the first character after the charge
    const first = read(two(lab(run('+Me3NCH2'), 'Charge="1" NodeType="Fragment"'), ' BeginAttach="1"'));
    first.edit('Color', () => { first.updateBond(12, { color: '#ff0000' }); });
    expect(xmlOf(writeCdxml(first)).querySelector('b')!.getAttribute('BeginAttach')).toBe('1');
  });

  it('a kept CDX object given the tag of a known one, or damaged, is left out and what it holds is not', () => {
    const inner = '<graphic id="41" GraphicType="Line" BoundingBox="100 100 50 50"/>';
    for (const [tag, data] of [['8006', ''], ['8023', '0102']]) {
      const notes: string[] = [];
      const back = cdxToCdxml(cdxmlToCdx(file(kept(tag, inner, data)), notes));
      expect(notes.join()).toContain('left out');
      expect(back).toContain('<graphic');
      expect(back).not.toContain('ChemIllustratorCdxObject');
      expect(xmlOf(back).querySelectorAll('t')).toHaveLength(0);
    }
  });

  it('a kept CDX object inside another is counted once when a CDXML file leaves them out', () => {
    const notes: string[] = [];
    withoutCdxOnly(file(kept('8023', kept('8024')) + kept('8023')), notes);
    expect(notes.join()).toContain('2 objects');
  });

  it('a stale atom number tag doesn\'t hide that the number lost a character', () => {
    const numbered = (shown: string) => two(`<n id="10" p="100 100" AtomNumber="2′"><objecttag Name="number" TagType="Unknown"><t p="100 90"><s font="3" size="8">${shown}</s></t></objecttag></n>`);
    const lost = (shown: string) => { const notes: string[] = []; cdxmlToCdx(numbered(shown), notes); return notes.join(); };
    expect(lost('2′')).toBe('');
    expect(lost('3')).toContain('atom number');
  });

  it('sizes past what a CDX file holds stop there instead of turning negative', () => {
    const wide = cdxToCdxml(cdxmlToCdx(file('<t id="20" p="100 100" BoundingBox="100 90 200 110" WordWrapWidth="40000.5"><s font="3" size="10">Wide</s></t>')));
    expect(Number(xmlOf(wide).querySelector('t')!.getAttribute('WordWrapWidth'))).toBeGreaterThan(30000);
    const d = read(file('<arrow id="30" Head3D="200 100 0" Tail3D="100 100 0" ArrowheadHead="Full" HeadSize="9000" ArrowheadWidth="2250"/>'));
    d.edit('Style', () => applyStyle(d, { ...d.style, lineWidth: 0.1 }, 'restyle'));
    expect(Number(xmlOf(writeCdxml(d)).querySelector('arrow')!.getAttribute('HeadSize'))).toBeLessThanOrEqual(32767);
  });

  it('a curved arrow\'s head center of 0 is kept', () => {
    const d = new Doc();
    d.edit('Arrow', () => { const r = d.addArrow({ tail: { x: 100, y: 100 }, head: { x: 200, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 3, headCenter: 0, color: '#000000', bez: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: -0.3 }] } as never); void r; });
    expect([...again(d).arrows.values()][0].headCenter).toBe(0);
  });

  it('a partial bond\'s tag is let go when its bond is another kind now', () => {
    const tagged = (order: string, json: string) => read(two('<n id="10" p="100 100"/>', order).replace('/></fragment>', `><objecttag TagType="String" Name="${BOND_LOOK_TAG}" Value="${json.replace(/"/g, '&quot;')}"/></b></fragment>`)).bonds.get(12)!.order;
    expect(tagged(' Order="dative"', '{"order":0.5}')).toBe(PARTIAL);
    expect(tagged(' Display="Dash"', '{"order":0.5}')).toBe(1);
    expect(tagged(' Order="dative"', '{"display":"hydrogen","order":0.5}')).toBe(1);
  });

  it('a label in a font the file lists twice takes the new font', () => {
    const d = read(two(lab(run('OMe', 5), 'NodeType="Nickname"')).replace('</fonttable>', '<font id="5" charset="iso-8859-1" name="Arial"/></fonttable>'));
    d.edit('Style', () => applyStyle(d, { ...d.style, labelFont: 'Times New Roman' }, 'restyle'));
    expect(xmlOf(writeCdxml(d)).querySelector('n[id="10"] s')!.getAttribute('font')).toBe('4');
  });

  it('regrouping things from two groups takes along what neither showed', () => {
    const cap = (id: number, x: number) => `<t id="${id}" p="${x} 100" BoundingBox="${x} 90 ${x + 20} 102"><s font="3" size="10">A${id}</s></t>`;
    const src = file(`<group id="5">${cap(20, 50)}${cap(21, 80)}${kept('8023')}</group><group id="6">${cap(22, 150)}${cap(23, 180)}<ChemIllustratorCdxObject id="42" CdxTag="8024" CdxData=""/></group>`);
    const d = read(src);
    d.edit('Group', () => { for (const id of [20, 21, 22, 23]) d.updateCaption(id, { grp: 77, grpPath: undefined }); });
    const x = xmlOf(writeCdxml(d, { cdx: true }));
    expect(x.querySelectorAll('group')).toHaveLength(1);
    expect(x.querySelectorAll('group ChemIllustratorCdxObject')).toHaveLength(2);
  });

  it('an arrow written afresh keeps the unknown CDX object inside it', () => {
    const d = read(file(`<arrow id="30" Head3D="200 100 0" Tail3D="100 100 0" ArrowheadHead="Full">${kept('8023')}</arrow>`));
    const id = [...d.arrows.keys()][0];
    d.edit('Bend', () => d.updateArrow(id, { bez: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: -0.3 }] }));
    expect(xmlOf(writeCdxml(d, { cdx: true })).querySelectorAll('curve ChemIllustratorCdxObject')).toHaveLength(1);
  });

  it('the command line says what a CDXML file leaves out', async () => {
    const d = read(file(kept('8023') + '<t id="20" p="100 100" BoundingBox="100 90 120 102"><s font="3" size="10">A</s></t>'));
    expect((await writeDrawing({ name: 'a', doc: d } as never, 'cdxml')).notes.join()).toContain('left out');
  });

  it('a text box as deep as a CDX file goes is still saved', () => {
    const deep = (n: number) => file('<group>'.repeat(n) + '<t p="1 1" WordWrapWidth="50.5"><s font="3" size="10">a</s></t>' + '</group>'.repeat(n));
    expect(cdxToCdxml(cdxmlToCdx(deep(MAX_CDX_DEPTH - 2)))).toContain('<t');
  });
});
