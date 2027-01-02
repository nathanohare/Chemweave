// @vitest-environment jsdom
//
// A charge on an atom of a metal's ligand (coordinators #3028): the anion that the metal holds, drawn on one of its atoms, or one more, left where a proton or a bromide
// went. Ferrocene is iron(II) with 18 electrons (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., 2014, sections 13.3 and 13.5.2), dibenzenechromium the
// sandwich of two neutral six-electron rings (13.2 and 13.3). A proton or bromide taken from a ring's own C–H or C–Br bond leaves the metal's electrons as they were.
// Formulas are counted from the atoms.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { countElectrons } from '../src/chem/electrons';
import { formulaFromJson } from '../src/chem/formula';
import { bondHapto } from '../src/chem/hapto';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { toMolfile } from '../src/chem/molfile';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile, readScene, sceneToDoc, writeCmlFile, writeKetFile, writeMolFile, writeMrvFile } from '../src/io/chem-formats';
import { readCml, writeCml } from '../src/io/cml';
import { Doc, isMetalAtom, type Arrow, type Atom } from '../src/model';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** The formula, and for the metal its d electrons, its count and the charge of the complex. */
function reads(doc: Doc, metal: number): string {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  try { const [c] = countElectrons(doc, metal); return `${formulaFromJson(m.get_json()).formula} d${c.dn} ${c.electrons}e ${c.charge}`; } finally { m?.delete(); }
}

const PI: Record<string, (n: number) => number[]> = { 'single and double': (n) => Array.from({ length: n }, (_, i) => (i % 2 || i === n - 1 && n % 2 ? 1 : 2)), '1½': (n) => Array<number>(n).fill(1.5) };
const HOLDS = ['middle', 'lines', 'partial'] as const;
/** A ring on a metal; its atoms. */
function ring(doc: Doc, metal: number, n: number, y: number, pi: string, hold: (typeof HOLDS)[number]): number[] {
  const ids = Array.from({ length: n }, (_, i) => doc.addAtom(100 + 14 * Math.cos(2 * Math.PI * i / n), y + 14 * Math.sin(2 * Math.PI * i / n)).id);
  PI[pi](n).forEach((o, i) => doc.addBond(ids[i], ids[(i + 1) % n], o));
  if (hold === 'middle') bondHapto(doc, metal, ids); else for (const x of ids) doc.addBond(x, metal, hold === 'lines' ? 1 : 0.5);
  return ids;
}
const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
/** What the arrows on a drawing give. */
function next(doc: Doc, arrows: [PushEnd, PushEnd][]): Doc {
  doc.edit('Arrows', () => { for (const [from, to] of arrows) { const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: false })!; doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) }); } });
  const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())), out = productDrawing(doc, r);
  expect(r.issues.filter((x) => x.level === 'error').map((x) => x.text)).toEqual([]);
  return out!;
}

// The metal's electrons and the π electrons of each ligand as a neutral one: Miessler, sections 13.3 and 13.3.1 (Cp 5, allyl 3, arene 6); the formula without that H⁺ or Br⁻ is
// counted from the atoms.
const LIGANDS: Record<string, [number, boolean, number, string, string]> = {
  allyl: [3, false, 46, 'C3H4Pd', 'd9 13e'], pentadienyl: [5, false, 25, 'C5H6Mn', 'd6 12e'], diene: [4, false, 26, 'C4H5Fe', 'd8 12e'], cyclopentadienyl: [5, true, 26, 'C5H4Fe', 'd7 13e'], benzene: [6, true, 24, 'C6H5Cr', 'd6 12e'],
};
/** What is left, and how it reads, when a ligand on a metal loses a proton (z 1) or a bromide (z 35) from one of its atoms. */
function leaves(name: string, pi: string, hold: (typeof HOLDS)[number], at: number, z: number, metal: Partial<Atom> = {}): { out: Doc; metal: number; expected: string } {
  const [n, closed, element, formula, count] = LIGANDS[name], doc = new Doc();
  let m = 0, c = 0, x = 0;
  doc.edit('Draw', () => {
    m = doc.addAtom(100, 60, element, metal).id;
    const ids = closed ? ring(doc, m, n, 100, pi, hold) : Array.from({ length: n }, (_, i) => doc.addAtom(80 + i * 12.5, 100 + (i % 2) * 7.2).id);
    if (!closed) {
      for (let i = 0; i < n - 1; i++) doc.addBond(ids[i], ids[i + 1], PI[pi](n)[i]);
      if (hold === 'middle') bondHapto(doc, m, ids); else for (const y of ids) doc.addBond(y, m, hold === 'lines' ? 1 : 0.5);
    }
    c = ids[at];
    const p = doc.atoms.get(c)!;
    x = (closed ? doc.addAtom(2 * p.x - 100, 2 * p.y - 100, z) : doc.addAtom(p.x - (at === 0 ? 10 : at === n - 1 ? -10 : 0), p.y + 14, z)).id;
    doc.addBond(c, x, 1);
  });
  const bond: PushEnd = { kind: 'bond', id: doc.bondBetween(c, x)!.id }, out = next(doc, [[bond, { kind: 'atom', id: z === 35 ? x : c }]]);
  out.edit('Leave', () => out.removeAtom(x));
  return { out, metal: m, expected: z === 35 ? `${formula}+ ${count} 1` : `${formula}− ${count} -1` };
}

/** A file of another format opened in a new drawing. */
const opened = (format: 'mol' | 'cml' | 'mrv' | 'ket', text: string, style: Doc): Doc => sceneToDoc(readScene(format, text)!, style.style, null, { fromFile: true }).doc;

describe('a charge on an atom of a metal\'s ligand', () => {
  it('ferrocene that loses a proton or a bromide in Draw Next Intermediate stays iron(II) with 18 electrons', () => {
    for (const pi of Object.keys(PI)) for (const hold of HOLDS) for (const at of [0, 2, 4]) for (const z of [1, 35]) {
      const doc = new Doc();
      let fe = 0, c = 0, x = 0;
      doc.edit('Draw', () => { fe = doc.addAtom(100, 60, 26).id; c = ring(doc, fe, 5, 100, pi, hold)[at]; ring(doc, fe, 5, 20, pi, hold); const p = doc.atoms.get(c)!; x = doc.addAtom(100 + 2 * (p.x - 100), 100 + 2 * (p.y - 100), z).id; doc.addBond(c, x, 1); });
      const what = `${pi}, ${hold}, atom ${at}, ${z}`, bond: PushEnd = { kind: 'bond', id: doc.bondBetween(c, x)!.id };
      const out = z === 35 ? next(doc, [[bond, { kind: 'atom', id: x }]]) : next(doc, [[bond, { kind: 'atom', id: c }]]);
      out.edit('Leave', () => out.removeAtom(x));
      expect(reads(out, fe), what).toBe(z === 35 ? 'C10H9Fe+ d6 18e 1' : 'C10H9Fe− d6 18e -1');
    }
  });
  it('a ring, an arene or an open chain that loses a proton or a bromide from any of its atoms keeps its other hydrogens, and the metal its count', () => {
    for (const [name, [n]] of Object.entries(LIGANDS)) for (const pi of Object.keys(PI)) for (const hold of HOLDS) for (let at = 0; at < n; at++) for (const z of [1, 35]) {
      if (name === 'diene' && pi === '1½') continue; // (an open chain of four on 1½ bonds has no such form)
      const { out, metal, expected } = leaves(name, pi, hold, at, z);
      expect(reads(out, metal), `${name}, ${pi}, ${hold}, atom ${at}, ${z}`).toBe(expected);
    }
  }, 30000);
  it('one that lost a proton or a bromide reads the same once saved and opened again, and from a Molfile', () => {
    const FILES: Record<string, (d: Doc) => Doc> = {
      CDXML: (d) => readCdxml(writeCdxml(d)).doc,
      CDX: (d) => readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(d)))).doc,
      'Molfile V2000': (d) => opened('mol', writeMolFile(d).text, d),
      'Molfile V3000': (d) => opened('mol', writeMolFile(d, '', { v3000: true }).text, d),
      'pasted Molfile': (d) => { const out = new Doc(); out.edit('Paste', () => addMolfile(out, writeMolFile(d, '', { v3000: true }).text, 100, 100)); return out; },
    };
    for (const name of ['allyl', 'pentadienyl', 'cyclopentadienyl', 'benzene']) for (const pi of Object.keys(PI)) for (const hold of HOLDS) for (const [at, z] of [[0, 1], [1, 35]]) {
      const { out, expected } = leaves(name, pi, hold, at, z);
      for (const [file, again] of Object.entries(FILES)) { const d = again(out); expect(reads(d, [...d.atoms.values()].find(isMetalAtom)!.id), `${file}: ${name}, ${pi}, ${hold}, atom ${at}, ${z}`).toBe(expected); }
      if (hold === 'lines') { const d = new Doc(); d.restoreContents(readCml(writeCml(out.contents(), 'id'))!); expect(reads(d, [...d.atoms.values()].find(isMetalAtom)!.id), `Word: ${name}, ${pi}, atom ${at}, ${z}`).toBe(expected); }
      // (CML, Marvin and Ketcher files have no bond from a metal to the middle of a ligand, or a partial one)
      if (hold === 'lines') for (const [f, write] of [['cml', writeCmlFile], ['mrv', writeMrvFile], ['ket', writeKetFile]] as const) { const d = opened(f, write(out).text, out); expect(reads(d, [...d.atoms.values()].find(isMetalAtom)!.id), `${f}: ${name}, ${pi}, atom ${at}, ${z}`).toBe(expected); }
    }
  }, 30000);
  it('a charge drawn with no label on a ring or an allyl that a metal holds is still the ligand\'s once saved and opened again', () => {
    for (const pi of Object.keys(PI)) for (const at of [0, 2, 4]) for (const look of [{}, { showCarbon: true }, { isotope: 13 }]) {
      const doc = new Doc();
      let fe = 0;
      doc.edit('Draw', () => { fe = doc.addAtom(100, 60, 26, { charge: 1 } as Partial<Atom>).id; const r = ring(doc, fe, 5, 100, pi, 'middle'); doc.updateAtom(r[at], { charge: -1, ...look }); });
      const was = reads(doc, fe);
      for (const d of [readCdxml(writeCdxml(doc)).doc, opened('mol', writeMolFile(doc, '', { v3000: true }).text, doc)]) expect(reads(d, [...d.atoms.values()].find(isMetalAtom)!.id), `${pi}, atom ${at}, ${JSON.stringify(look)}`).toBe(was);
    }
  });
  it('one on a metal labeled with its other ligands, CpFe or Fe(CO)2, reads the same once saved and opened again', () => {
    for (const label of ['CpFe', 'FeCp', 'Fe(CO)2', 'ClFe']) for (const pi of Object.keys(PI)) for (const hold of HOLDS) for (const z of [1, 35]) {
      const { out, metal } = leaves('cyclopentadienyl', pi, hold, 0, z, { label }), was = reads(out, metal);
      if (label.includes('Cp')) expect(was).toBe(z === 35 ? 'C10H9Fe+ d6 18e 1' : 'C10H9Fe− d6 18e -1');
      for (const d of [readCdxml(writeCdxml(out)).doc, readCdxml(writeCdxml(readCdxml(writeCdxml(out)).doc)).doc, opened('mol', writeMolFile(out, '', { v3000: true }).text, out)]) expect(reads(d, [...d.atoms.values()].find(isMetalAtom)!.id), `${label}, ${pi}, ${hold}, ${z}`).toBe(was);
    }
  }, 30000);
  it('a CDXML file from another program that shows such a carbon by Show Carbon reads the same each time it is opened', () => {
    const { out } = leaves('cyclopentadienyl', 'single and double', 'lines', 0, 1), pd = (d: Doc) => [...d.atoms.values()].find(isMetalAtom)!.id;
    const text = writeCdxml(out).replace(/CreationProgram="[^"]*"/, 'CreationProgram="Example"').replace(/<n (?=[^>]*Charge="-1")/, '<n ShowTerminalCarbonLabels="yes" ShowNonTerminalCarbonLabels="yes" ');
    expect(text).toMatch(/<n ShowTerminal/);
    const first = readCdxml(text).doc, again = readCdxml(writeCdxml(first)).doc;
    expect(reads(again, pd(again))).toBe(reads(first, pd(first)));
  });
  it('a label with no count of its own in a CDXML file, CH⁻ at the end of an allyl, keeps its hydrogens in a Molfile', () => {
    // (the allyl anion's end is a CH2: Miessler, section 13.3.1; C3H5 and palladium)
    const doc = new Doc();
    doc.edit('Draw', () => { const pd = doc.addAtom(112, 70, 46, { charge: 1 } as Partial<Atom>).id, a = [[100, 100], [112, 93], [124, 100]].map(([x, y]) => doc.addAtom(x, y).id); doc.addBond(a[0], a[1], 1); doc.addBond(a[1], a[2], 2); bondHapto(doc, pd, a); doc.updateAtom(a[0], { charge: -1, label: 'CH', fileLabel: true, hByRule: true }); });
    const pd = (d: Doc) => [...d.atoms.values()].find(isMetalAtom)!.id, d = opened('mol', writeMolFile(doc, '', { v3000: true }).text, doc);
    expect([reads(doc, pd(doc)), reads(d, pd(d))]).toEqual(['C3H5Pd d9 13e 0', 'C3H5Pd d9 13e 0']);
  });
  it('an arene or a cyclopentadienyl that loses two protons in two steps keeps the count of its metal', () => {
    for (const [n, metal, was] of [[6, 24, 'C6H4Cr 2− d6 12e -2'], [5, 26, 'C5H3Fe 2− d7 13e -2']] as const) for (const pi of Object.keys(PI)) for (const hold of HOLDS) {
      let doc = new Doc(), m = 0, ids: number[] = [];
      doc.edit('Draw', () => { m = doc.addAtom(100, 60, metal).id; ids = ring(doc, m, n, 100, pi, hold); });
      for (const at of [0, 3]) {
        let x = 0;
        doc.edit('H', () => { const p = doc.atoms.get(ids[at])!; x = doc.addAtom(2 * p.x - 100, 2 * p.y - 100, 1).id; doc.addBond(ids[at], x, 1); });
        doc = next(doc, [[{ kind: 'bond', id: doc.bondBetween(ids[at], x)!.id }, { kind: 'atom', id: ids[at] }]]);
        doc.edit('Leave', () => { doc.removeAtom(x); for (const a of [...doc.arrows.keys()]) doc.removeArrow(a); });
      }
      expect(reads(doc, m), `${n}, ${pi}, ${hold}`).toBe(was);
    }
  });
  it('a pyrrolyl whose own charge is drawn keeps it as drawn when a methyl on it loses a proton', () => {
    const doc = new Doc();
    let fe = 0, r: number[] = [], me = 0, x = 0;
    doc.edit('Draw', () => {
      fe = doc.addAtom(100, 60, 26, { charge: 1 } as Partial<Atom>).id;
      r = ring(doc, fe, 5, 100, '1½', 'lines');
      doc.updateAtom(r[0], { z: 7 }); doc.updateAtom(r[1], { charge: -1 });
      const p = doc.atoms.get(r[2])!;
      me = doc.addAtom(2 * p.x - 100, 2 * p.y - 100).id; x = doc.addAtom(3 * p.x - 200, 3 * p.y - 200, 1).id;
      doc.addBond(r[2], me, 1); doc.addBond(me, x, 1);
    });
    const out = next(doc, [[{ kind: 'bond', id: doc.bondBetween(me, x)!.id }, { kind: 'atom', id: me }]]);
    out.edit('Leave', () => out.removeAtom(x));
    expect(out.atoms.get(r[1])!.label ?? null).toBe(null);
    expect(reads(out, fe)).toBe('C5H5FeN− d7 13e -1');
  });
  it('an anion drawn on any atom of a ring that the metal holds is still the ring\'s own', () => {
    for (const pi of Object.keys(PI)) for (const hold of HOLDS) for (const label of [undefined, 'CH']) for (const at of hold === 'middle' ? [0, 1, 2, 3, 4] : [4]) for (const charge of [0, 1, 2]) {
      const doc = new Doc();
      let fe = 0;
      doc.edit('Draw', () => {
        fe = doc.addAtom(100, 60, 26, { charge } as Partial<Atom>).id;
        const a = ring(doc, fe, 5, 100, pi, hold), b = ring(doc, fe, 5, 20, pi, hold);
        for (const r of charge === 2 ? [a, b] : [a]) doc.updateAtom(r[at], { charge: -1, ...(label ? { label } : {}) });
      });
      expect(reads(doc, fe), `${pi}, ${hold}, ${label}, atom ${at}, Fe ${charge}`).toBe(charge ? 'C10H10Fe d6 18e 0' : 'C10H10Fe− d7 19e -1');
    }
  });
  it('the dianion of cyclooctatetraene, drawn with 1½ bonds, still gives its two electrons more', () => {
    // C8H8²⁻ has ten π electrons (Miessler, section 13.5.2, uranocene): twelve with the two of titanium(II).
    for (const hold of ['middle', 'lines'] as const) {
      const doc = new Doc();
      let ti = 0;
      doc.edit('Draw', () => { ti = doc.addAtom(100, 60, 22, { charge: 2 } as Partial<Atom>).id; const r = ring(doc, ti, 8, 100, '1½', hold); for (const i of [0, 4]) doc.updateAtom(r[i], { charge: -1 }); });
      expect(countElectrons(doc, ti)[0].electrons, hold).toBe(12);
    }
  });
  it('benzene on chromium that loses a proton keeps chromium(0)', () => {
    for (const pi of Object.keys(PI)) for (const hold of HOLDS) {
      const doc = new Doc();
      let cr = 0, c = 0, h = 0;
      doc.edit('Draw', () => { cr = doc.addAtom(100, 60, 24).id; c = ring(doc, cr, 6, 100, pi, hold)[0]; ring(doc, cr, 6, 20, pi, hold); h = doc.addAtom(130, 100, 1).id; doc.addBond(c, h, 1); });
      const out = next(doc, [[{ kind: 'bond', id: doc.bondBetween(c, h)!.id }, { kind: 'atom', id: c }]]);
      out.edit('Leave', () => out.removeAtom(h));
      expect(reads(out, cr), `${pi}, ${hold}`).toBe('C12H11Cr− d6 18e -1');
    }
  });
  it('an allyl on palladium that loses a proton keeps the hydrogens of its other atoms', () => {
    // (C3H5Pd without H⁺: C3H4Pd⁻, counted from the atoms; palladium's ten electrons and the three of a neutral allyl, 13.3.1)
    for (const [p, q] of [[2, 1], [1, 2], [1.5, 1.5]]) for (const hold of HOLDS) {
      const doc = new Doc();
      let pd = 0, c = 0, h = 0;
      doc.edit('Draw', () => {
        pd = doc.addAtom(112, 70, 46).id;
        const a = [[100, 100], [112, 93], [124, 100]].map(([x, y]) => doc.addAtom(x, y).id);
        doc.addBond(a[0], a[1], p); doc.addBond(a[1], a[2], q);
        if (hold === 'middle') bondHapto(doc, pd, a); else for (const x of a) doc.addBond(x, pd, hold === 'lines' ? 1 : 0.5);
        c = a[0]; h = doc.addAtom(86, 93, 1).id; doc.addBond(c, h, 1);
      });
      const out = next(doc, [[{ kind: 'bond', id: doc.bondBetween(c, h)!.id }, { kind: 'atom', id: c }]]);
      out.edit('Leave', () => out.removeAtom(h));
      expect(reads(out, pd), `${p} ${q}, ${hold}`).toBe('C3H4Pd− d9 13e -1');
    }
  });
  it('an allyl on partial bonds, attacked with its double bond left in place, has five bonds and is not drawn', () => {
    for (const hold of ['lines', 'partial']) {
      const doc = new Doc();
      let a: number[] = [], o = 0;
      doc.edit('Draw', () => {
        const pd = doc.addAtom(112, 70, 46).id;
        a = [[100, 100], [112, 93], [124, 100]].map(([x, y]) => doc.addAtom(x, y).id);
        doc.addBond(a[0], a[1], 2); doc.addBond(a[1], a[2], 1);
        for (const x of a) doc.addBond(x, pd, hold === 'lines' ? 1 : 0.5);
        o = doc.addAtom(80, 100, 8, { charge: -1 }).id;
      });
      doc.edit('Arrow', () => { const p = pushArrow(doc, plainMeasure(doc), { kind: 'atom', id: o }, { kind: 'atom', id: a[0] }, { addPair: false })!; doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) }); });
      const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
      expect(r.issues.filter((x) => x.level === 'error').map((x) => x.text).join(), hold).toMatch(/5 bonds/);
    }
  });
});
