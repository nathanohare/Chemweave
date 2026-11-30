// @vitest-environment jsdom
//
// What molfile and SMILES export keep of a drawing (outside review, batch A): crossed (either)
// double bonds, a labelled atom's isotope and radical, hapto (η) and variable attachment bonds,
// no invented charges on a variable attachment, and the same options on every export path.
//
// Molfile values are from BIOVIA's "CTfile Formats" (Dassault Systèmes BIOVIA, 2020):
// - V2000 bond block, bond stereo for double bonds: 0 "use x-, y-, z-coords from atom block to
//   determine cis or trans", 3 "cis or trans (either) double bond"; V3000 bond CFG=2 "either".
// - V2000 properties block: M  ISO (absolute mass), M  RAD (1 singlet, 2 doublet, 3 triplet).
// - V3000 bond block: ENDPTS=(n a1 … an) with ATTACH=ALL for a multicentre (haptic) bond, and
//   ATTACH=ANY for a variable (position variation) attachment, the bond's other end a "*" atom
//   standing for the attachment's atoms; V3000 collections MDLV30/STERACn for "and" groups.
// CXSMILES enhanced stereo ("&1:" for an and group) is from ChemAxon's "ChemAxon Extended SMILES
// and SMARTS - CXSMILES and CXSMARTS" documentation. Alanine as racemic DL-alanine is PubChem
// CID 602; ferrocene, Fe(C5H5)2, is PubChem CID 7611 (two η⁵-cyclopentadienyl rings on iron).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { toMolfile, smilesMolfile } from '../src/chem/molfile';
import { bondHapto } from '../src/chem/hapto';
import { readScene, sceneToDoc, writeMolFile, writeSdfFile, writeKetFile, writeCmlFile, molfileToSave } from '../src/io/chem-formats';
import { drawingOfMany, structures } from '../src/cli/ops';

/** The bond lines of a V2000 molfile: [a1, a2, type, stereo]. */
function v2000Bonds(mb: string): number[][] {
  const lines = mb.split('\n');
  const na = Number(lines[3].slice(0, 3)), nb = Number(lines[3].slice(3, 6));
  return lines.slice(4 + na, 4 + na + nb).map((l) => [0, 3, 6, 9].map((k) => Number(l.slice(k, k + 3))));
}

/** (E/Z unknown) but-2-ene, its double bond drawn crossed. */
function crossedButene(): { doc: Doc; dbl: number } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const dbl = doc.edit('a', () => {
    const c1 = doc.addAtom(0, 0).id, c2 = doc.addAtom(L * 0.87, L / 2).id, c3 = doc.addAtom(L * 1.73, 0).id, c4 = doc.addAtom(L * 2.6, L / 2).id;
    doc.addBond(c1, c2);
    const b = doc.addBond(c2, c3, 2, 'wavy').id;
    doc.addBond(c3, c4);
    return b;
  });
  return { doc, dbl };
}

describe('a crossed (either) double bond', () => {
  it('is written with bond stereo 3 (cis or trans) in V2000, not 0', () => {
    const { doc } = crossedButene();
    const dbl = v2000Bonds(toMolfile(doc, doc.atoms.keys()).molblock).find((b) => b[2] === 2)!;
    expect(dbl[3]).toBe(3);
  });

  it('is written with CFG=2 (either) in V3000', () => {
    const { doc } = crossedButene();
    expect(writeMolFile(doc, '', { v3000: true }).text).toMatch(/^M {2}V30 \d+ 2 \d+ \d+ CFG=2$/m);
  });

  it('comes back crossed when the file is opened again, and stays so through an SD file', () => {
    const { doc } = crossedButene();
    const back = sceneToDoc(readScene('mol', writeMolFile(doc).text)!, doc.style).doc;
    expect([...back.bonds.values()].find((b) => b.order === 2)?.display).toBe('wavy');
    const sdf = writeSdfFile(doc).text;
    expect(v2000Bonds(sdf).find((b) => b[2] === 2)![3]).toBe(3);
  });

  it('leaves a plain double bond at 0, its geometry given by the coordinates', () => {
    const { doc, dbl } = crossedButene();
    doc.edit('b', () => doc.updateBond(dbl, { display: 'solid' }));
    expect(v2000Bonds(toMolfile(doc, doc.atoms.keys()).molblock).find((b) => b[2] === 2)![3]).toBe(0);
  });
});

describe('a labelled atom', () => {
  /** Propane drawn C–CH2–C with the middle carbon's label typed, carrying `extra`. */
  const propane = (label: string, extra: Record<string, unknown>) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('a', () => {
      const a = doc.addAtom(0, 0).id, b = doc.addAtom(L * 0.87, L / 2, 6, { label, ...extra }).id, c = doc.addAtom(L * 1.73, 0).id;
      doc.addBond(a, b); doc.addBond(b, c);
    });
    return doc;
  };

  it('keeps its isotope (propane-2-¹³C, M  ISO 13)', () => {
    const doc = propane('CH2', { isotope: 13 });
    for (const mb of [toMolfile(doc, doc.atoms.keys()).molblock, writeMolFile(doc).text]) expect(mb).toMatch(/^M {2}ISO {2}1 {3}\d {2}13$/m);
  });

  it('keeps its radical (propan-2-yl, M  RAD 2 for a doublet)', () => {
    const doc = propane('CH', { radical: 'doublet' });
    for (const mb of [toMolfile(doc, doc.atoms.keys()).molblock, writeMolFile(doc).text]) expect(mb).toMatch(/^M {2}RAD {2}1 {3}\d {3}2$/m);
  });
});

/** Ferrocene: two cyclopentadienyl rings (drawn with circles) bonded η⁵ to one iron. */
function ferrocene(): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  doc.edit('a', () => {
    const fe = doc.addAtom(0, 0, 26).id;
    for (const dy of [-30, 30]) {
      const ring: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t = (-90 + i * 72) * Math.PI / 180;
        ring.push(doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.85 * 0.4 + dy).id);
      }
      for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], 1.5, 'solid', { circle: true });
      bondHapto(doc, fe, ring);
    }
  });
  return doc;
}

describe('hapto bonds in a file (ferrocene)', () => {
  it('are written as V3000 multicentre bonds, ENDPTS with ATTACH=ALL, not left out', () => {
    const w = writeMolFile(ferrocene());
    expect(w.text).toContain(' V3000');
    const haptic = w.text.split('\n').filter((l) => /ENDPTS=\(5 [\d ]+\) ATTACH=ALL/.test(l));
    expect(haptic).toHaveLength(2);
    // (each from a "*" atom standing for the ring to the iron)
    const lines = w.text.split('\n');
    const atomBlock = lines.slice(lines.indexOf('M  V30 BEGIN ATOM') + 1, lines.indexOf('M  V30 END ATOM'));
    const atomLines = new Map(atomBlock.map((l) => { const p = l.split(/\s+/); return [p[2], p[3]] as const; }));
    for (const l of haptic) {
      const [, , , , a, b] = l.split(/\s+/);
      expect(new Set([atomLines.get(a), atomLines.get(b)])).toEqual(new Set(['*', 'Fe']));
    }
    // and the save says why it is V3000
    expect(w.notes?.join(' ')).toMatch(/hapto \(multicenter\)/);
  });

  it('come back as hapto bonds when the file is opened again', () => {
    const doc = ferrocene();
    for (const text of [writeMolFile(doc).text, writeSdfFile(doc).text]) {
      const back = sceneToDoc(readScene(text.includes('$$$$') ? 'sdf' : 'mol', text)!, doc.style).doc;
      const centres = [...back.atoms.values()].filter((a) => a.multi);
      expect(centres.map((c) => c.multi!.length)).toEqual([5, 5]);
      expect(centres.every((c) => !c.variable && back.degree(c.id) === 1)).toBe(true);
      const fe = [...back.atoms.values()].find((a) => a.z === 26)!;
      expect(back.fragmentOf(fe.id).size).toBe(back.atoms.size);
    }
  });

  it('carry none of the engine\'s Fe²⁺ and C⁻ charges into the file, the rings kept as drawn', () => {
    const doc = ferrocene();
    const text = writeMolFile(doc).text;
    expect(text).not.toMatch(/CHG=/);
    // (the rings as drawn, with aromatic bonds, type 4, each carbon CH; no valence needed)
    expect(text.match(/^M {2}V30 \d+ 4 \d+ \d+$/gm)).toHaveLength(10);
    expect(text).not.toMatch(/VAL=/);
    // the engine still gets the charged form, so the formula is Fe(C5H5)2
    expect(toMolfile(doc, doc.atoms.keys()).molblock).toMatch(/^M {2}CHG/m);
  });

  it('open again neutral, with no label on any ring carbon, and the same formula', async () => {
    const doc = ferrocene();
    const back = sceneToDoc(readScene('mol', writeMolFile(doc).text)!, doc.style).doc;
    expect([...back.atoms.values()].filter((a) => a.charge || a.label)).toEqual([]);
    const [s] = await structures(back);
    // ferrocene, PubChem CID 7611: C10H10Fe
    expect(s.formula).toBe('C10H10Fe');
  });

  it('write an η³-allyl drawn with its double bond neutral, its CH2 end with its valence', () => {
    // (allyl on palladium, as in allylpalladium chloride dimer, PubChem CID 2734086: here one
    // C3H5 on a PdCl, drawn CH2=CH–CH2)
    const doc = new Doc();
    doc.edit('a', () => {
      const c = [doc.addAtom(-12, -20).id, doc.addAtom(0, -27).id, doc.addAtom(12, -20).id];
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2]);
      const pd = doc.addAtom(0, 0, 46).id;
      doc.addBond(pd, doc.addAtom(0, 14, 17).id);
      bondHapto(doc, pd, c);
    });
    const text = writeMolFile(doc).text;
    expect(text).not.toMatch(/CHG=/);
    expect(text.match(/^M {2}V30 \d+ C .* VAL=3$/gm)).toHaveLength(1);
    expect(text).toMatch(/ENDPTS=\(3 \d+ \d+ \d+\) ATTACH=ALL/);
  });

  it('are left out of formats with no multicenter bond, which say so', () => {
    for (const w of [writeKetFile(ferrocene()), writeCmlFile(ferrocene())]) {
      expect(w.notes?.join(' ')).toMatch(/hapto \(η\) and variable attachment bonds left out/);
      expect(w.text).not.toMatch(/"\*"/);
    }
  });

  it('stay out of the chemistry engine\'s molfile, as before', () => {
    const mb = toMolfile(ferrocene(), ferrocene().atoms.keys()).molblock;
    expect(mb).not.toMatch(/ENDPTS|\*/);
  });
});

/** Chlorobenzene drawn with a variable attachment over three of the ring's carbons (an odd number). */
function variableOnThree(): { doc: Doc; cl: number } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const cl = doc.edit('a', () => {
    const ring: number[] = [];
    for (let i = 0; i < 6; i++) { const t = (i * 60) * Math.PI / 180; ring.push(doc.addAtom(Math.cos(t) * L, Math.sin(t) * L).id); }
    for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1.5, 'solid', { circle: true });
    const pt = doc.addAtom(L, -L, 0, { multi: ring.slice(0, 3), ringOf: ring.slice(), variable: true });
    const c = doc.addAtom(L * 2, -L * 2, 17).id;
    doc.addBond(c, pt.id);
    return c;
  });
  return { doc, cl };
}

describe('a variable attachment on an odd number of carbons', () => {
  it('gets no made-up charges (no C⁻ in the ring, no Cl⁺) for the engine or a file', () => {
    const { doc } = variableOnThree();
    expect(toMolfile(doc, doc.atoms.keys()).molblock).not.toMatch(/^M {2}CHG/m);
    expect(writeMolFile(doc).text).not.toMatch(/CHG=|^M {2}CHG/m);
  });

  it('is written to a file as a variable attachment (ATTACH=ANY) over its three atoms', () => {
    const { doc } = variableOnThree();
    expect(writeMolFile(doc).text).toMatch(/ENDPTS=\(3 \d+ \d+ \d+\) ATTACH=ANY/);
  });
});

describe('every molfile and SMILES export uses the same options', () => {
  it('Copy as Molfile and Export Molfile write what Save As MOL writes', () => {
    const doc = ferrocene();
    expect(molfileToSave(doc, [...doc.atoms.keys()]).molblock).toBe(writeMolFile(doc).text);
  });

  it('the app\'s Copy as Molfile and Export Molfile go through it, never toMolfile on their own', () => {
    const src = readFileSync(join(process.cwd(), 'src', 'main.ts'), 'utf8');
    // (each line that copies or saves molfile text)
    const lines = src.split('\n').filter((l) => /Copied as molfile text|writeFile\(target\.ref, target\.name, molblock, MOL\)/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).not.toMatch(/toMolfile\(/);
    const fn = (name: string) => src.slice(src.indexOf(`function ${name}(`), src.indexOf('\n}\n', src.indexOf(`function ${name}(`)));
    for (const name of ['copyMolfile', 'exportMolfile']) {
      expect(fn(name)).toContain('molfileToSave(');
      expect(fn(name)).not.toMatch(/\btoMolfile\(/);
    }
    expect(fn('copySmiles')).toContain('smilesMolfile(');
  });

  it('the SMILES molfile carries atom maps and and/or stereo groups', () => {
    const doc = new Doc();
    doc.edit('a', () => {
      const a = doc.addAtom(0, 0, 6, { mapNo: 1 }).id, b = doc.addAtom(12, 7, 6, { mapNo: 2, enhStereo: { type: 'and', group: 1 } }).id;
      doc.addBond(a, b);
      doc.addBond(b, doc.addAtom(24, 0, 7).id);
      doc.addBond(b, doc.addAtom(12, 21, 8).id, 1, 'wedge');
    });
    const mb = smilesMolfile(doc, doc.atoms.keys()).molblock;
    expect(mb).toMatch(/MDLV30\/STERAC1/);
    expect(mb).toMatch(/^M {2}V30 1 C \S+ \S+ \S+ 1$/m);
  });
});

describe('the command line\'s SMILES', () => {
  it('keeps racemic alanine\'s and group (CXSMILES &1) and atom maps', async () => {
    const d = await drawingOfMany([{ text: 'C[C@H](N)C(=O)O' }]);
    // (the stereocentre, the carbon bonded to N, put in an and group: drawn racemic)
    const centre = [...d.doc.atoms.values()].find((a) => a.z === 6 && (d.doc.adj.get(a.id) ?? []).some((bid) => { const b = d.doc.bonds.get(bid)!; return d.doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!.z === 7; }))!;
    d.doc.edit('and', () => d.doc.updateAtom(centre.id, { enhStereo: { type: 'and', group: 1 } }));
    const [s] = await structures(d.doc);
    expect(s.smiles).toMatch(/@/);
    expect(s.smiles).toMatch(/\|&1:\d+\|$/);
    const m = await drawingOfMany([{ text: '[CH3:1][CH2:2]O' }]);
    const [t] = await structures(m.doc);
    expect(t.smiles).toMatch(/:1\]/);
    expect(t.smiles).toMatch(/:2\]/);
  });
});
