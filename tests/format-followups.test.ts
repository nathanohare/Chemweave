// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { groupStereoLoss } from '../src/chem/group-smiles';
import { cxSmiles, cxSmilesLeftOut, isReactionSmiles, splitReactionSmiles } from '../src/chem/reaction-io';
import { molfileOrSmiles } from '../src/chem/text-molfile';
import { splitSmilesList } from '../src/io/batch-convert';
import { readScene, writeCmlFile } from '../src/io/chem-formats';
import { writeCml } from '../src/io/cml';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { adoptSaved } from '../src/io/document-file';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';

describe('CXSMILES records', () => {
  it('keeps bars and commas inside labels on every input path', async () => {
    // Ethanol CCO (PubChem CID 702). Extras follow ChemAxon Extended SMILES and SMARTS.
    const extras = '$a|b,Sg:test;;$,(0,0,;1,0,;2,0,),a:1';
    const text = `CCO |${extras}|`;
    const convert = vi.fn(async (s: string) => s);
    expect(cxSmiles(text)).toEqual({ smiles: 'CCO', extras });
    expect(await molfileOrSmiles(text, convert)).toBe(text);
    expect(splitSmilesList(`${text}\tExample`)).toEqual([{ smiles: text, name: 'Example' }]);
    expect(cxSmilesLeftOut(extras)).toEqual([]);
    expect(isReactionSmiles(`CCO>>CCO |${extras}|`)).toBe(true);
    expect(splitReactionSmiles(`CCO>>CCO |${extras}|`).reactants).toEqual(['CCO |a:1|']);
  });

  it('refuses prose, unclosed labels and multiple structures as one record', async () => {
    const convert = vi.fn(async (s: string) => s);
    // Ethanol and ethylamine (PubChem CIDs 702 and 6341).
    for (const text of ['CCO |a:1| CCN |a:2|', 'CCO |a:1|\nCCN |a:2|', 'CCO | 5 g | bought |', 'CCO |$a|']) {
      expect(cxSmiles(text)).toBeNull();
      expect(await molfileOrSmiles(text, convert)).toBeNull();
    }
    expect(convert).not.toHaveBeenCalled();
    expect(splitSmilesList('CCO |a:1|\nCCN |a:2|')).toHaveLength(2);
    expect(splitSmilesList('CCO |a:1| CCN |a:2|')[0].smiles).toBe('CCO |a:1| CCN |a:2|');
  });
});

describe('nested CML molecules', () => {
  const missing = (id: string) => `<atomArray><atom id="${id}" elementType="C"/></atomArray>`;
  const placed = '<atomArray><atom id="p" elementType="C" x2="1" y2="2"/></atomArray>';
  const inner = `<molecule>${missing('b')}<molecule>${missing('c')}</molecule><molecule>${placed}</molecule></molecule>`;
  const outer = `<molecule>${missing('a')}${inner}</molecule>`;

  it('counts each omitted atom once and keeps the innermost structure', () => {
    const s = readScene('cml', `<cml>${outer}</cml>`)!;
    expect(s.leftOut).toBe(3);
    expect(s.mols.flatMap((m) => m.atoms)).toHaveLength(1);
  });

  it('keeps the role of nested reaction parts', () => {
    const s = readScene('cml', `<cml><reaction><reactantList><reactant>${outer}</reactant></reactantList></reaction></cml>`)!;
    expect(s.leftOut).toBe(3);
    expect(s.mols.filter((m) => m.atoms.length).map((m) => m.role)).toEqual(['reactant']);
  });
});

it('uses the same small-ring boundary in Chem4Word and ordinary CML', () => {
  // (E)-Cyclooctene, J. Am. Chem. Soc. 1953, 75, 3212.
  for (const n of [7, 8]) {
    const d = new Doc();
    d.bulk(() => {
      const r = Array.from({ length: n }, (_, i) => d.addAtom(20 * Math.cos(2 * Math.PI * i / n), 20 * Math.sin(2 * Math.PI * i / n)).id);
      r.forEach((a, i) => d.addBond(a, r[(i + 1) % n], i ? 1 : 2, i ? 'solid' : 'wavy'));
    });
    const word = writeCml(d.contents(), 'g');
    expect(word.includes('<cml:bondStereo>S</cml:bondStereo>')).toBe(n === 8);
    expect(writeCmlFile(d).text.includes('conventionValue="3"')).toBe(n === 8);
    expect(readScene('cml', word)!.mols[0].bonds.some((b) => b.stereo === 'wavy')).toBe(n === 8);
    expect([...d.bonds.values()].some((b) => b.display === 'wavy')).toBe(true);
  }
});

it('does not treat a metal bridge as a small alkene ring during contraction', () => {
  // An η²-alkene ligand, IUPAC Red Book 2005, IR-10.2.5.1.
  const d = new Doc();
  d.bulk(() => {
    const a = d.addAtom(0, 0).id, b = d.addAtom(15, 0).id, metal = d.addAtom(7, 18, 78).id;
    d.addBond(a, b, 2);
    d.addBond(a, metal);
    d.addBond(b, metal);
  });
  expect(groupStereoLoss(d, d.atoms.keys())).toMatch(/E\/Z/);
});

describe('CDXML and CDX objects', () => {
  it('keeps a bracket once after adopting a save with spaces around the equals sign', () => {
    const xml = "<CDXML><page><fragment id='9'><n id='1' p='10 10'/></fragment><bracketedgroup id = '20' BracketedObjectIDs='1' BracketUsage='Unspecified'/></page></CDXML>";
    const { doc } = readCdxml(xml);
    adoptSaved(doc, writeCdxml(doc));
    expect(writeCdxml(doc).match(/<bracketedgroup/g)).toHaveLength(1);
  });

  it('preserves the largest ID and renumbers new objects and references together', () => {
    const xml = '<CDXML><page id="1"><fragment id="2"><n id="4294967295" p="10 10"/></fragment></page></CDXML>';
    const d = readCdxml(xml).doc;
    d.edit('Draw', () => { d.addBond(4294967295, d.addAtom(25, 10).id); });
    const saved = writeCdxml(d);
    expect(saved).not.toContain('4294967296');
    for (const text of [saved, cdxToCdxml(cdxmlToCdx(saved))]) {
      const back = readCdxml(text).doc;
      expect(back.atoms.size).toBe(2);
      expect(back.atoms.has(4294967295)).toBe(true);
      expect(back.bonds.size).toBe(1);
      const bond = [...back.bonds.values()][0];
      expect(back.atoms.has(bond.a1) && back.atoms.has(bond.a2)).toBe(true);
      expect(bond.a1).not.toBe(bond.a2);
    }
  });

  it('counts a graphic box once and ignores the enclosing bounds', () => {
    const notes: string[] = [];
    const box = 'BoundingBox="40000 40000 40020 40020"';
    cdxmlToCdx(`<CDXML ${box}><page id="1" ${box}><graphic id="2" GraphicType="Rectangle" ${box}/></page></CDXML>`, notes);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^a position /);
  });
});
