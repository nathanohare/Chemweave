// @vitest-environment jsdom
//
// Small faults left from earlier reviews (coordinators #2729, #2731 and #2732). Each failed before its fix. No chemistry
// value is taken from the code under test: a structure is compared with the same one drawn another way, or counted by hand.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { plainMeasure } from '../src/chem/reaction';
import { savedMolfile } from '../src/chem/molfile';
import { cxSmiles, isReactionSmiles } from '../src/chem/reaction-io';
import { polymerForm } from '../src/chem/polymer-smiles';
import { textRuns } from '../src/chem/arrow-text';
import { expandNumbered, leftUnitsProblem, visibleRepeatGroups } from '../src/chem/polymer';
import { atomWarnings } from '../src/chem/warnings';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { looksLikeChemistry } from '../src/io/clipboard';
import { readCmlFile, sceneToDoc } from '../src/io/chem-formats';
import { readCml } from '../src/io/cml';
import { copiedIds } from '../src/io/extract-drawing';
import { saltMolfile } from '../src/library/structures';
import { Doc, type BondDisplay } from '../src/model';
import { bracketsAround } from '../src/objects';
import { hasFormatting, htmlToRich } from '../src/text/html';
import { ROWS_MAX, rGroupGrid } from '../src/ui/rgroup-grid';

const L = 14.4;
afterEach(() => { document.body.replaceChildren(); });

describe('Electron Count of an N2 label with a double bond to an O and an ionic bond to a metal', () => {
  it('counts the ligand the warning names', () => {
    const on = (display: BondDisplay) => {
      const doc = new Doc();
      let fe = 0, n = 0;
      doc.edit('Draw', () => { fe = doc.addAtom(0, 0, 26).id; n = doc.addAtom(20, 0, 6, { label: 'N2' }).id; doc.addBond(n, fe, 1, display); doc.addBond(n, doc.addAtom(40, 0, 8).id, 2); });
      return { count: countElectrons(doc, fe).map((m) => [m.electrons, m.oxidation, m.ligands.map((l) => [l.l, l.x, l.z])]), warned: atomWarnings(doc, doc.atoms.get(n)!) };
    };
    // (N2O gives a metal its end nitrogen's pair, L: [Ru(NH3)5(N2O)]2+, J. Chem. Soc. D 1970, 819)
    expect(on('ionic')).toEqual(on('dative'));
    expect(on('ionic').count[0][2]).toEqual([[1, 0, 0]]);
  });
  it('still counts nothing for an ion beside the metal', () => {
    const doc = new Doc();
    let fe = 0;
    doc.edit('Draw', () => { fe = doc.addAtom(0, 0, 26).id; doc.addBond(fe, doc.addAtom(20, 0, 17, { charge: -1 }).id, 1, 'ionic'); });
    expect(countElectrons(doc, fe).flatMap((m) => m.ligands)).toEqual([]);
  });
});

/** Butane with its two middle carbons in brackets labeled 3: eight carbons in all. */
function chainInBrackets(more: (doc: Doc, chain: number[]) => void): { doc: Doc; chain: number[] } {
  const doc = new Doc(), chain: number[] = [];
  doc.edit('Draw', () => {
    for (let k = 0; k < 4; k++) { chain.push(doc.addAtom(k * 12.5, k % 2 ? 7.2 : 0).id); if (k) doc.addBond(chain[k - 1], chain[k]); }
    more(doc, chain);
    for (const s of bracketsAround({ x1: 6, y1: -14, x2: 31, y2: 14 }, 'square', { pad: 0 } as never)) doc.addShape(s);
    doc.updateShape([...doc.shapes.keys()][1], { repeat: '3' });
  });
  return { doc, chain };
}

describe('repeat brackets round a hydrogen the structure is taken without', () => {
  it('are copied when the hydrogen has a hydrogen bond to another structure', () => {
    let own = 0, o = 0;
    const { doc, chain } = chainInBrackets((d, c) => {
      own = d.addAtom(12.5, 12, 1).id; d.addBond(c[1], own);
      o = d.addAtom(12.5, 40, 8).id; d.addBond(own, o, 1, 'hydrogen');
    });
    const got = copiedIds(doc, { atoms: new Set(chain), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    expect([got.atoms.has(own), got.atoms.has(o), got.shapes.size]).toEqual([true, false, 2]);
  });
  it('repeat the chain in the Compound Library too when the hydrogen is bonded to nothing', () => {
    const { doc, chain } = chainInBrackets((d) => { d.addAtom(18, -10, 1); });
    const carbons = (forFile: boolean) => (saltMolfile(doc, { atoms: chain, ions: [] }, forFile).match(/^.{30} C  /gm) ?? []).length;
    expect([carbons(false), carbons(true)]).toEqual([8, 8]);
    // (and the brackets are kept with it)
    expect(saltMolfile(doc, { atoms: chain, ions: [] }, true)).toMatch(/M {2}STY.*MUL/);
  });
});

describe('a second group that can\'t be drawn out, with a loose hydrogen inside its brackets', () => {
  it('is still told apart from the one that is', () => {
    const doc = new Doc(), chain: number[] = [];
    doc.edit('Draw', () => {
      for (let k = 0; k < 8; k++) { chain.push(doc.addAtom(k * 12.5, k % 2 ? 7.2 : 0).id); if (k) doc.addBond(chain[k - 1], chain[k]); }
      doc.addAtom(68, -10, 1);
      for (const [x1, x2, n] of [[6, 31, '3'], [56, 81, '5000']] as const) {
        const had = new Set(doc.shapes.keys());
        for (const s of bracketsAround({ x1, y1: -14, x2, y2: 14 }, 'square', { pad: 0 } as never)) doc.addShape(s);
        doc.updateShape([...doc.shapes.keys()].filter((id) => !had.has(id))[1], { repeat: n });
      }
    });
    const groups = visibleRepeatGroups(doc), left = expandNumbered(doc, chain, groups)!.left;
    expect([groups.length, left.map((g) => g.text), left.every((g) => groups.includes(g))]).toEqual([2, ['5000'], true]);
    expect(leftUnitsProblem(groups, left, new Set(chain), true, doc)).toBeNull();
  });
});

describe('a polymer inside brackets counted 2, with a loose hydrogen inside both', () => {
  it('is two repeat groups, as without the hydrogen', () => {
    const sets = (loose: boolean) => {
      const doc = new Doc(), chain: number[] = [];
      doc.edit('Draw', () => {
        for (let k = 0; k < 6; k++) { chain.push(doc.addAtom(k * 12.5, k % 2 ? 7.2 : 0, k === 2 ? 8 : 6).id); if (k) doc.addBond(chain[k - 1], chain[k]); }
        if (loose) doc.addAtom(30, -8, 1);
        for (const [x1, x2, pad, repeat] of [[19, 44, 14, 'n'], [6, 56, 20, '2']] as const) {
          const had = new Set(doc.shapes.keys());
          for (const s of bracketsAround({ x1, y1: -pad, x2, y2: pad }, 'square', { pad: 0 } as never)) doc.addShape(s);
          doc.updateShape([...doc.shapes.keys()].filter((id) => !had.has(id))[1], { repeat });
        }
      });
      const f = polymerForm(doc, chain)!;
      return [f.groups.map((g) => g.label), f.units.length, f.sets];
    };
    expect(sets(false).slice(0, 2)).toEqual([['n', 'n'], 2]);
    expect(sets(true)).toEqual(sets(false));
  });
});

describe('arrow text with a dash after H2', () => {
  it('is not an ion', () => {
    expect(textRuns('under H2-').filter((r) => r.sup)).toEqual([]);
    expect(textRuns('N3-').some((r) => r.sup)).toBe(true);
  });
});

describe('an energy diagram\'s species of two molecules whose first atoms were all deleted by hand', () => {
  it('keeps what their labels were drawn out to', () => {
    const t = new Doc();
    t.edit('d', () => [0, 1].forEach((i) => { const a = [0, 1, 2].map((j) => t.addAtom(i * 80 + j * L, (j % 2) * 4).id); t.addBond(a[0], a[1]); t.addBond(a[1], a[2]); }));
    const doc = new Doc(), d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'S0', g: 0, drawn: t.contents() }, { label: 'TS1', g: 20, ts: true }] }] } as EnergyData;
    const id = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), d, { x: 100, y: 100 }));
    const mine = [...doc.shapes.get(id)!.frame!.speciesAtoms![0]];
    const grow = (on: number, n: number) => { const more: number[] = []; let last = on; for (let i = 0; i < n; i++) { const p = doc.atoms.get(last)!, a = doc.addAtom(p.x + 10, p.y + (i % 2 ? 6 : -6)); doc.addBond(last, a.id); more.push(a.id); last = a.id; } return more; };
    let made: number[][] = [];
    // (as Expand Label does: the new atoms are listed with the species)
    doc.edit('Expand Label', () => {
      made = [grow(mine[2], 2), grow(mine[5], 2)];
      const f = doc.shapes.get(id)!.frame!, all = [...mine, ...made.flat()];
      doc.updateShape(id, { frame: { ...f, atoms: [...new Set([...f.atoms, ...all])], speciesAtoms: [all, ...f.speciesAtoms!.slice(1)] } });
    });
    doc.edit('Delete', () => { for (const a of mine) doc.removeAtom(a); });
    doc.edit('Draw', () => { for (const m of made) grow(m[1], 2); });
    doc.edit('re', () => putEnergy(doc, plainMeasure(doc), doc.shapes.get(id)!.energy!, { x: 100, y: 100 }, id));
    // (two molecules of four carbons, still the species')
    expect(doc.shapes.get(id)!.frame!.speciesAtoms![0]).toHaveLength(8);
    expect(doc.atoms.size).toBe(8);
  });
  it('is not a longer chain of yours that two of them were joined to, with all the first ones deleted', () => {
    const t = new Doc();
    t.edit('d', () => { const a = [0, 1, 2].map((j) => t.addAtom(j * L, (j % 2) * 4).id); t.addBond(a[0], a[1]); t.addBond(a[1], a[2]); });
    const doc = new Doc(), d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'S0', g: 0, drawn: t.contents() }, { label: 'TS1', g: 20, ts: true }] }] } as EnergyData;
    const id = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), d, { x: 100, y: 100 }));
    const mine = [...doc.shapes.get(id)!.frame!.speciesAtoms![0]], at = doc.atoms.get(mine[2])!;
    let yours: number[] = [];
    doc.edit('Draw', () => {
      yours = Array.from({ length: 12 }, (_, i) => doc.addAtom(at.x + 10 + i * 10, at.y + (i % 2 ? 6 : 0)).id);
      yours.slice(1).forEach((x, i) => doc.addBond(yours[i], x));
      const f = doc.shapes.get(id)!.frame!, pair = [0, 1].map((k) => doc.addAtom(at.x + k * 10, at.y - 40).id), all = [...mine, yours[0], yours[1], ...pair];
      doc.addBond(pair[0], pair[1]);
      doc.updateShape(id, { frame: { ...f, atoms: [...new Set([...f.atoms, ...all])], speciesAtoms: [all, ...f.speciesAtoms!.slice(1)] } });
    });
    doc.edit('Delete', () => { for (const a of mine) doc.removeAtom(a); });
    doc.edit('re', () => putEnergy(doc, plainMeasure(doc), doc.shapes.get(id)!.energy!, { x: 100, y: 100 }, id));
    // (the other two are still the species', and your chain is as it was)
    expect(doc.shapes.get(id)!.frame!.speciesAtoms![0]).toHaveLength(2);
    expect(yours.every((x) => doc.atoms.has(x))).toBe(true);
  });
  it('is not a molecule of yours that two of those atoms were put on, while its own first atoms are there', () => {
    const t = new Doc();
    t.edit('d', () => { const a = [0, 1, 2].map((j) => t.addAtom(j * L, (j % 2) * 4).id); t.addBond(a[0], a[1]); t.addBond(a[1], a[2]); });
    const doc = new Doc(), d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'S0', g: 0, drawn: t.contents() }, { label: 'TS1', g: 20, ts: true }] }] } as EnergyData;
    const id = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), d, { x: 100, y: 100 }));
    const mine = [...doc.shapes.get(id)!.frame!.speciesAtoms![0]], at = doc.atoms.get(mine[2])!;
    let yours: number[] = [];
    doc.edit('Draw', () => {
      yours = Array.from({ length: 12 }, (_, i) => doc.addAtom(at.x + 30 + i * 10, at.y + (i % 2 ? 6 : 0)).id);
      yours.slice(1).forEach((x, i) => doc.addBond(yours[i], x));
      const f = doc.shapes.get(id)!.frame!, all = [...mine, yours[0], yours[1]];
      doc.updateShape(id, { frame: { ...f, atoms: [...new Set([...f.atoms, ...all])], speciesAtoms: [all, ...f.speciesAtoms!.slice(1)] } });
    });
    doc.edit('re', () => putEnergy(doc, plainMeasure(doc), doc.shapes.get(id)!.energy!, { x: 100, y: 100 }, id));
    expect(doc.shapes.get(id)!.frame!.speciesAtoms![0].filter((x) => yours.includes(x))).toEqual([]);
    expect(yours.every((x) => doc.atoms.has(x))).toBe(true);
  });
});

describe('rows of different widths pasted past the end of an R-Group Table', () => {
  it('go into the columns they would if all the rows fitted', () => {
    const notes = (rows: number) => {
      const g = rGroupGrid(['R1'], [], {}, [{ kind: 'formula', on: true }, { kind: 'custom', name: 'Notes', on: true }] as never);
      document.body.append(g.el);
      // (number, R1, the calculated formula, Notes: only the last row, the one left out, is as wide as the table)
      const text = [...Array.from({ length: rows - 1 }, (_, i) => `${i}\tMe\tCH4`), 'x\tEt\tC2H6\tpure'].join('\n');
      const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: (t: string) => string } };
      e.clipboardData = { getData: () => text };
      g.el.querySelector<HTMLInputElement>('tbody input')!.dispatchEvent(e);
      return [...g.el.querySelectorAll('tbody tr')[0].querySelectorAll('input')].map((i) => i.value);
    };
    expect(notes(20)).toEqual(['0', 'Me', '']);
    expect(notes(ROWS_MAX + 1)).toEqual(['0', 'Me', '']);
  });
});

describe('Paste ▸ Keep Source Formatting on a SMILES that came with no formatting', () => {
  it('pastes the structure, as Paste does', () => {
    const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n'), at = main.indexOf('  const asText = plain ||');
    const asText = (html: string, keep = true) => new Function('plain', 'keep', 'html', 'text', 'looksLikeChemistry', 'isReactionSmiles', 'cxSmiles', 'htmlToRich', 'hasFormatting',
      `${ts.transpileModule(main.slice(at, main.indexOf('\n', at)), {}).outputText}; return asText;`)(false, keep, html, 'CCO', looksLikeChemistry, isReactionSmiles, cxSmiles, htmlToRich, hasFormatting) as boolean;
    expect(asText('<meta charset="utf-8"><span>CCO</span>')).toBe(false);
    expect(asText('<p><b>CCO</b></p>')).toBe(true);
    for (const html of ['<p style="font-family:Georgia">CCO</p>', '<span style="color: rgb(0, 0, 0)">CCO</span>', '<ul><li>CCO</li></ul>', '<p align="center">CCO</p>', '<span title="a>b" style="font-weight:bold">CCO</span>']) expect(asText(html), html).toBe(true);
  });
});

describe('a CML bond with a dictRef mark and an MDL value that say different things', () => {
  it('is the same bond opened as a file and read from a Word file', () => {
    const both = (mark: string, order = '1') => {
      const cml = `<?xml version="1.0"?><cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.5" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="${order}">${mark.includes('>') ? `<bondStereo ${mark}>` : `<bondStereo ${mark}/>`}</bond></bondArray></molecule></cml>`;
      return [readCml(cml)!.bonds[0].display, [...sceneToDoc(readCmlFile(cml)!, new Doc().style).doc.bonds.values()][0].display];
    };
    expect(both('dictRef="cml:S" convention="MDL" conventionValue="1"')).toEqual(['wavy', 'wavy']);
    expect(both('dictRef="cml:H" convention="MDL" conventionValue="1"')).toEqual(['hashWedge', 'hashWedge']);
    expect(both('dictRef="W"')).toEqual(['wedge', 'wedge']);
    expect(both('convention="H"')).toEqual(['hashWedge', 'hashWedge']);
    // (3 is a crossed double bond, whatever wedge the text beside it says)
    expect(both('convention="MDL" conventionValue="3">W</bondStereo', '2')[0]).toBe('wavy');
    // (one alone, as before: BIOVIA CTfile Formats, bond stereo 1 wedge, 6 hash, 4 either)
    expect(both('convention="MDL" conventionValue="1"')).toEqual(['wedge', 'wedge']);
    expect(both('convention="MDL" conventionValue="6"')).toEqual(['hashWedge', 'hashWedge']);
    expect(both('convention="MDL" conventionValue="4"')).toEqual(['wavy', 'wavy']);
  });
});

describe('an atom label H2+, H3+ or D2+', () => {
  it('is flagged and kept as text, not written as one hydrogen with that charge', () => {
    for (const label of ['H2+', 'H3+', 'H2-', 'D2+', 'H2++']) {
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label }).id; });
      const out = savedMolfile(doc, [id], '');
      expect([label, out.unknownLabels, /M {2}CHG/.test(out.molblock), out.molblock.includes(label)]).toEqual([label, [label], false, true]);
      expect(atomWarnings(doc, doc.atoms.get(id)!).join()).toContain(label);
    }
    // (H+ and He2+ are what they were)
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => { ids = ['H+', 'He2+'].map((label, k) => doc.addAtom(40 * k, 0, 6, { label }).id); });
    expect(savedMolfile(doc, ids, '').molblock).toContain('M  CHG  2   1   1   2   2');
  });
});
