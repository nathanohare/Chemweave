// @vitest-environment jsdom
//
// Polymer and repeat brackets: which atoms are the unit, how the numbers count it, and the file
// form ChemDraw 25 uses (checked by re-saving a test file in ChemDraw).

import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { fragmentRuns } from '../src/chem/fragments';
import { toMolfile } from '../src/chem/molfile';
import { repeatGroups, repeatCount } from '../src/chem/polymer';
import { massFragments } from '../src/chem/props';
import { analysisHtml, descriptorRuns, polymerHtml, withRepeats } from '../src/ui/analysis-panel';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { respond } from '../src/worker/chem-respond';

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons. */
function butane(label: string): { doc: Doc; inner: number[] } {
  const doc = new Doc();
  const inner: number[] = [];
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: label });
    inner.push(a[1].id, a[2].id);
  });
  return { doc, inner };
}

describe('repeat groups', () => {
  it('finds the atoms between the brackets and the bonds crossing them', () => {
    const { doc, inner } = butane('n');
    const [g] = repeatGroups(doc);
    expect(g.inner.sort()).toEqual(inner.sort());
    expect(g.crossing).toHaveLength(2);
    expect(new Set(g.crossing.map((c) => c.spine))).toEqual(new Set([0, 1]));
    expect(g.count).toBeNull();
    expect(repeatCount('3')).toBe(3);
    expect(repeatCount('x')).toBeNull();
  });

  it('counts a numbered group that many times, and writes a polymer as (unit)n', () => {
    const unit = { counts: { C: 2, H: 4 }, exact: 28.0313, mw: 28.054 };
    const whole = { formula: 'C4H10', exact: 58.0783, mw: 58.123, charge: 0, smiles: 'CCCC', props: { counts: { C: 4, H: 10 } } } as never;
    const three = withRepeats(whole, [{ text: '3', count: 3, ...unit }]);
    expect(three.r.formula).toBe('C8H18');
    expect(three.r.exact).toBeCloseTo(58.0783 + 2 * 28.0313, 4);
    const poly = withRepeats(whole, [{ text: 'n', count: null, ...unit }]);
    expect(poly.r.formula).toBe('C2H6(C2H4)n');
    expect(poly.polymer!.endExact).toBeCloseTo(30.047, 3);
    expect(polymerHtml(poly.polymer!)).toContain('g/mol');
  });

  it('keeps numeric masses out of a generic polymer and its captions', async () => {
    // Butane backbone: PubChem CID 7843. Cl and Br symbols and carbon's atomic number:
    // IUPAC Periodic Table. The bracket and the variable substituents are test inputs.
    const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
    for (const [label, command] of [['[Cl, Br]', 'Expand Generic Structure'], ['R1', 'R-Group Table']]) {
      const { doc, inner } = butane('n');
      doc.edit('Add Variable Group', () => {
        const a = doc.addAtom(324.47, 105, 6, { label });
        doc.addBond(inner[0], a.id);
      });
      const [group] = repeatGroups(doc);
      const ex = toMolfile(doc, doc.atoms.keys());
      const cuts = group.crossing.map(({ bond }): [number, number] => {
        const b = doc.bonds.get(bond)!;
        return [ex.map.indexOf(b.a1), ex.map.indexOf(b.a2)];
      });
      const analyzed = respond(RDKit, { type: 'analyze', id: 1, mols: [{ molblock: ex.molblock, map: ex.map }] });
      if (analyzed.type !== 'analyze') throw new Error('Expected an analysis result');
      const pieces = massFragments(RDKit, ex.molblock, cuts);
      if ('error' in pieces) throw new Error(pieces.error);
      const unit = pieces.find((p) => p.atoms.includes(ex.map.indexOf(inner[0])))!;
      expect(unit.partial).toBe(true);
      const whole = analyzed.results[0];
      const { r, polymer } = withRepeats(whole, [{ ...unit, text: group.text, count: group.count }]);
      const html = polymerHtml(polymer!, [label]);
      expect(html).not.toContain('g/mol');
      expect(html).toContain('there are no masses');
      expect(html).toContain(command);
      expect(html).toContain('<i>n</i>');
      expect(polymerHtml(polymer!)).not.toContain('g/mol');
      const prefs = structuredClone(DEFAULT_ANALYSIS);
      expect(descriptorRuns(r, ['exact', 'mw'], '[M+H]+', prefs)).toEqual([{ text: '' }]);
      const numbered = withRepeats(whole, [{ ...unit, text: '3', count: 3 }]).r;
      expect(analysisHtml(numbered, 0, '[M+H]+', { prefs })).not.toContain('Mol. wt.');
      expect(fragmentRuns(unit.formula, null)).toContainEqual({ text: '\nMass unavailable' });
    }
  }, 30000);

  it('saves the group as ChemDraw does and reads it back', () => {
    const { doc } = butane('n');
    const xml = writeCdxml(doc);
    const dom = new DOMParser().parseFromString(xml, 'text/xml');
    const grp = dom.getElementsByTagName('bracketedgroup')[0];
    expect(grp.getAttribute('BracketUsage')).toBe('SRU');
    expect(grp.getAttribute('SRULabel')).toBe('n');
    expect(grp.getAttribute('BracketedObjectIDs')!.split(' ')).toHaveLength(2);
    expect(grp.getElementsByTagName('bracketattachment')).toHaveLength(2);
    expect(grp.getElementsByTagName('crossingbond')).toHaveLength(2);
    const labelled = [...dom.getElementsByTagName('graphic')].find((g) => g.getAttribute('BracketUsage') === 'SRU')!;
    expect([...labelled.getElementsByTagName('objecttag')].find((t) => t.getAttribute('Name') === 'bracketusage')!.textContent).toBe('n');
    const back = readCdxml(xml).doc;
    expect([...back.shapes.values()].map((s) => s.repeat).filter(Boolean)).toEqual(['n']);
    expect(repeatGroups(back)[0].inner).toHaveLength(2);
    // an untouched file is written back exactly as it was
    expect(writeCdxml(back)).toBe(xml);
  });

  it('saves a numbered group as a Multiple Group with its count', () => {
    const xml = writeCdxml(butane('3').doc);
    const grp = new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagName('bracketedgroup')[0];
    expect(grp.getAttribute('BracketUsage')).toBe('MultipleGroup');
    expect(grp.getAttribute('RepeatCount')).toBe('3');
    expect([...readCdxml(xml).doc.shapes.values()].map((s) => s.repeat).filter(Boolean)).toEqual(['3']);
  });

  it("keeps a count's own colour, weight and size, and writes ChemDraw's hidden copy of it", () => {
    const { doc } = butane('4');
    const br = [...doc.shapes.values()].find((s) => s.repeat)!;
    doc.edit('Look', () => doc.updateShape(br.id, { repeatLook: { color: '#2e4ec7', face: 1, size: 13.5 } }));
    const xml = writeCdxml(doc);
    const dom = new DOMParser().parseFromString(xml, 'text/xml');
    const g = [...dom.getElementsByTagName('graphic')].find((e) => e.getAttribute('BracketUsage') === 'MultipleGroup')!;
    const tags = [...g.getElementsByTagName('objecttag')];
    expect(tags.map((t) => t.getAttribute('Name'))).toEqual(['bracketusage', 'parameterizedBracketLabel']);
    const runs = tags.map((t) => t.getElementsByTagName('s')[0]);
    for (const r of runs) {
      expect(r.textContent).toBe('4');
      expect(r.getAttribute('face')).toBe('1');
      expect(r.getAttribute('size')).toBe('13.50');
      expect(r.getAttribute('color')).not.toBe('0');
    }
    expect(tags[1].getAttribute('Visible')).toBe('no');
    const back = [...readCdxml(xml).doc.shapes.values()].find((s) => s.repeat)!;
    expect(back.repeatLook).toEqual({ color: '#2e4ec7', face: 1, size: 13.5 });
    // a plain count reads back with no look of its own
    expect([...readCdxml(writeCdxml(butane('4').doc)).doc.shapes.values()].find((s) => s.repeat)!.repeatLook).toBeUndefined();
  });
});
