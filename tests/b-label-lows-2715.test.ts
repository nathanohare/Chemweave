// @vitest-environment jsdom
//
// Boiling points, densities, vapor pressures and refractive indices as sources write them, sulfur and dioxygen ligands typed in a
// metal's label, and commands on a picked frame or beside locked structures (coordinators #2715, #2716, #2719).
// no source needed: the values are made up for the readers, which copy what is written; the ligands' sources stand beside them
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readDensity, readRefractiveIndex } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { cleanUpOptions } from '../src/chem/cleanup';
import { countElectrons } from '../src/chem/electrons';
import { readVaporPressure } from '../src/chem/source-values';
import { molfileToSave } from '../src/io/chem-formats';
import { framePicked, withFrameMembers } from '../src/io/extract-drawing';
import { densityCell, tempCell } from '../src/kb/compounds';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

interface Mol { get_smiles(): string; delete(): void }
let rdkit: { get_mol(s: string): Mol | null };
beforeAll(async () => { rdkit = await createRequire(import.meta.url)('@rdkit/rdkit')() as typeof rdkit; }, 30000);

describe('a vapor pressure or a pressure beside a boiling point', () => {
  it.each(['100 °C: 40 mm Hg at -20 °C', '100 °C [40 mm Hg at -20 °C]', '100 °C - 40 mm Hg at -20 °C', '100 °C, 10 mm Hg, at 25 °C', '100 °C: 40-50 mm Hg at 20 °C'])('%s boils at 100 °C, in the panel and the table', (text) => {
    expect(readBoilingPoint([text])).toEqual({ c: 100, estimate: false });
    expect(tempCell(text, 'bp')?.value).toBe(100);
  });
  it('is still the boiling point’s own where no temperature follows, or a slash stands before it', () => {
    expect(readBoilingPoint(['100 °C [40 mm Hg]'])?.estimate).toBe(true);
    expect(readBoilingPoint(['100 °C: 40 mm Hg'])?.estimate).toBe(true);
    expect(readBoilingPoint(['100 °C/40 mm Hg at 25 °C'])?.c).not.toBe(100);
  });
  it('a space between thousands is read as a comma', () => {
    expect(readBoilingPoint(['100 °C at 1 333 Pa'])?.c).toBe(readBoilingPoint(['100 °C at 1,333 Pa'])?.c);
    expect(tempCell('100 °C at 1 333 Pa', 'bp')?.value).toBe(tempCell('100 °C at 1,333 Pa', 'bp')?.value);
  });
  it('in every unit and after a comma, but not a temperature before a pressure', () => {
    const at = (text: string) => readVaporPressure(text)?.v;
    expect([at('1 333 Pa at 20 °C'), at('101 325 Pa'), at('Vapor pressure at 25 100 Pa'), at('at 20 133 Pa')]).toEqual([1333, 101325, 100, 133]);
    for (const text of ['100 °C, 1 333 Pa', '100 °C at 1 013 mbar', '100 °C at 1 013 mm Hg']) expect(readBoilingPoint([text]), text).toEqual(readBoilingPoint([text.replace(/1 (?=\d{3})/, '1,')]));
  });
  it('says neither with no mark between, where the pressure is taken for its own', () => {
    expect(readBoilingPoint(['65 °C 15 torr at 25 °C'])?.estimate).toBe(true);
  });
  it('one that a colon gives to the next value is that one’s after a full stop too', () => {
    expect(readBoilingPoint(['100 °C. 10 mm Hg: 50 °C'])).toEqual({ c: 100, estimate: false });
    expect(tempCell('100 °C. 10 mm Hg: 50 °C', 'bp')?.value).toBe(100);
  });
  it('a temperature that a colon gives to another pressure says nothing of the one before it', () => {
    for (const text of ['100 °C, 10 mm Hg, at 25 °C: 1 mm Hg', '118 °C, 10 mm Hg, at 20 °C: 2.3 kPa', ...[': <1 mm Hg', ' VP 1 mm Hg', ', VP: <1 mm Hg', ' - 1 mm Hg', ' -> 1 mm Hg', ' → ~1 mm Hg', ' = 1 mm Hg'].map((t) => `100 °C, 10 mm Hg, at 25 °C${t}`)]) {
      expect(readBoilingPoint([text])?.estimate, text).toBe(true);
      expect(tempCell(text, 'bp')?.value ?? null, text).toBeNull();
    }
  });
  it('a number after "at" that no temperature comes before may be one itself', () => {
    const at = (text: string) => { const r = readVaporPressure(text); return `${r?.v} ${r?.unit}`; };
    expect([at('Vapor pressure at 100 760 mm Hg'), at('at 5 123 Pa')]).toEqual(['760 mm Hg', '123 Pa']);
    expect([at('Vapor pressure 1 333 Pa'), at('VP = 1 333 Pa'), at('[1 333 Pa]')]).toEqual(['1333 Pa', '1333 Pa', '1333 Pa']);
  });
  it('a long run of numbers is read in a moment', () => {
    const from = performance.now();
    readBoilingPoint([`100 °C${',123 456'.repeat(16_000)}`]);
    expect(performance.now() - from).toBeLessThan(1500);
  });
  it.each([['40 mm Hg at minus 20 °C', -20], ['40 mm Hg at –20 °C', -20], ['40 mm Hg at 25,0 °C', 25], ['40 mm Hg, at 20 °C', 20], ['40 mm Hg at 20 °C', 20]])('%s was measured at %s °C', (text, c) => {
    expect(readVaporPressure(text)?.atC).toBe(c);
  });
});

describe('a vapor pressure and the temperature of the next one', () => {
  it.each([['At 20 °C: 2.3 kPa, at 50 °C: 12 kPa', 20], ['Vapor pressure at 20 °C 10 mm Hg, at 50 °C 40 mm Hg', null], ['10 mm Hg, at 25 °C: 20 mm Hg', null], ['10 mm Hg, at 100 °C 200 mm Hg', null], ['At –20 °C: 40 mm Hg', -20], ['(20 °C) 10 mm Hg, at 50 °C, >40 mm Hg', 20], ['10 mm Hg, at 50 °C, >40 mm Hg', null], ['At 25,0 °C: 40 mm Hg', 25]])('%s: %s °C', (text, c) => {
    expect(readVaporPressure(text)?.atC).toBe(c);
  });
});

describe('a solution’s density and refractive index', () => {
  it.each(['1.23 for 70% at 20 °C', '1.23 for 70% w/w', '1.23 for 70-72%', '1.23, 70 percent solution', '1.23, 70 wt% solution'])('%s is no density of the compound', (text) => {
    expect(readDensity([text])).toBeNull();
    expect(densityCell(text)?.value ?? null).toBeNull();
  });
  it('how pure it is says nothing of a solution', () => {
    expect(densityCell('1.23 for 99% purity')?.value).toBe(1.23);
    expect(readRefractiveIndex(['n20/D 1.4500 (99% purity, insoluble in water)'])).toBe(1.45);
    for (const text of ['1.4500 for 99%', '1.4500 for 99.5 wt.%', '1.4500 for 80% technical grade', '1.4500 for 80% cis', 'n20/D 1.4500, purity of 85%', '1.4500 (assay of 70%)', '1.4500 for 70% ee', '1.4500, 100 wt% solution', '1.4500, 100.0 wt% solution', '1.4500 (pure), 1.3442 for 70% w/w', '1.4500 for 80%, cis isomer', '1.4500 for 80%, mixed isomers', '1.4500 for 80%, technical grade', '1.4500 for 80%, (E)-isomer', '1.4500 for 95-99%']) expect(readRefractiveIndex([text]), text).toBe(1.45);
    expect(readDensity(['1.23, 100 percent solution'])).toBe(1.23);
    for (const joined of [' and ', ', ']) expect(readDensity([`0.98 g/mL (pure)${joined}1.23 g/mL, 70 wt% solution`]), joined).toBe(0.98);
  });
  it.each(['1.3330 for 70%', '1.3330 for solution of 70%', '1.3442; 10% solution', '1.3442, 10 wt% solution', '1.3442, 10 percent solution', '1.3442 of a 1 M solution', '1.3442; 1 M solution', '1.3442 for 1 mol/L solution', '1.3330 for 70-72%', '1.3330 for 70% w/w.', '1.3330 for 70% w/w (20 °C)', '1.3330 for 70% w/w (NTP, 1992)', '1.3330 FOR 70% W/W', '1.3442 of a 1 M SOLUTION', '1.3330 for 70%, at 20 °C', '1.3330 for 70%, n20/D', '1.3330 for 70%, w/w', '10% solution, 1.3442', '70% aqueous solution, 1.3442', 'nD of 10% aq. solution, 1.3442', '1.4500, 10% solution, 1.3442', '1.4500, 10% solution in ethanol, 1.3442', '1.4500, 10% solution (w/w), 1.3442', '1.3442 10% solution, 1.4500', '1.4500, 1 M solution, 1.3442', '1.4500, 0.1 N solution, 1.3442', '1.4500, 1 mol/L solution, 1.3442', '1.4500, 2 molar solution, 1.3442', '1.4500, 1 M aq. solution, 1.3442', '1.4500, 1M aq. solution, 1.3442', '1 M solution, 1.3442'])('%s is no index of the compound', (text) => {
    expect(readRefractiveIndex([text])).toBeNull();
    // (the compound's own from another source still is)
    expect(readRefractiveIndex([text, '1.4500 at 20 °C'])).toBe(1.45);
  });
});

/** A drawing of one typed label. */
const typed = (label: string): Doc => { const doc = new Doc(); doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label })); return doc; };
const state = (label: string): number | null => countElectrons(typed(label), 1)[0].oxidation;
const saved = (label: string): string => { const doc = typed(label), m = rdkit.get_mol(molfileToSave(doc, doc.atoms.keys()).molblock), s = m?.get_smiles() ?? 'refused'; m?.delete(); return s; };

describe('sulfur and dioxygen in a metal’s label', () => {
  it('a chain of sulfur beside two cyclopentadienyls is held by its two ends', () => {
    // Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 15.2.1: Cp2Ti(S5) holds the chain by its two ends, titanium(IV)
    for (const label of ['Cp2TiS5', 'TiS5Cp2', '(C5H5)2TiS5']) {
      expect(state(label), label).toBe(4);
      expect(saved(label), label).toBe(saved('Cp2Ti(S5)'));
    }
    // (tetrathiomolybdate keeps its four sulfides)
    expect(state('[MoS4]2-')).toBe(6);
  });
  it('a sulfide beside a disulfide and dithiocarbamates is Mo=S, as with an oxide', () => {
    // S2 with 2− is disulfide(2−), a ligand of two electrons: IUPAC Red Book 2005, Table IX
    expect([state('Mo(S)(S2)(dtc)2'), state('MoO(S2)(dtc)2')]).toEqual([6, 6]);
    // (the two S before a carbon group are an ethenedithiolate's, not sulfides)
    expect([state('Mo(S2)S2C2H4'), state('W(S2)S2C2H4')]).not.toContain(6);
  });
  it('an oxide after the sulfides is on the metal', () => {
    expect(state('[MoS2O(S2)]2-')).toBe(state('[MoOS2(S2)]2-'));
    expect(saved('[MoS2O(S2)]2-')).toBe(saved('[MoOS2(S2)]2-'));
  });
  it('one O2 on cobalt(II) beside an organic peroxide is a superoxide in files as in Electron Count', () => {
    // Jones, Summerville and Basolo, Chem. Rev. 1979, 79, 139: the 1:1 adducts of cobalt(II) are Co(III) superoxides, bound end-on
    expect(saved('CoCl(O2)(OOMe)')).not.toMatch(/O\]1/);
  });
  it('saloph is salophen', () => {
    // no source needed: two names of one ligand of the library
    expect(saved('Co(saloph)(O2)')).toBe(saved('Co(salophen)(O2)'));
    expect(state('Co(saloph)(O2)')).toBe(3);
  });
});

it('Clean Up leaves a double bond uncrossed whose end has two long chains alike', () => {
  const crossed = (long: number, other: number) => {
    const doc = new Doc(), L = 14.4, r = Math.PI / 180;
    let db = 0;
    doc.edit('Draw', () => {
      const p = doc.addAtom(0, 0, 6).id, q = doc.addAtom(L, 0, 6).id;
      db = doc.addBond(p, q, 2).id;
      for (const [angle, n] of [[30, long], [70, other]]) {
        let last = p;
        for (let k = 1; k <= n; k++) { const at = doc.addAtom(-k * L * Math.cos(angle * r), -k * L * Math.sin(angle * r), 6).id; doc.addBond(last, at, 1); last = at; }
      }
      doc.addBond(q, doc.addAtom(L * 1.5, L * 0.87, 17).id, 1);
    });
    return cleanUpOptions(doc, new Set(doc.atoms.keys()))[0].displays.get(db) ?? 'solid';
  };
  expect([crossed(110, 110), crossed(60, 60), crossed(60, 59)]).toEqual(['solid', 'solid', 'wavy']);
});

describe('commands on a picked frame and beside locked structures', () => {
  const main = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
  const runnable = (start: string, name: string, deps: Record<string, unknown>) => {
    const at = main.indexOf(start), js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return (new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as () => unknown);
  };
  it('a frame whose structures are all hidden gives Export Molfile nothing, not the rest of the drawing', () => {
    const doc = new Doc();
    let frame = 0, other = 0;
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 7).id;
      other = doc.addAtom(200, 0, 8).id;
      doc.updateAtom(a, { ole: { id: 'o', hidden: true } } as never);
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 30, frame: { atoms: [a], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never).id;
    });
    const none = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
    const asked = (shapes: number[]) => {
      const sel = { ...none(), shapes: new Set(shapes) };
      return (runnable('function chemistryInSelection(', 'chemistryInSelection', {
        doc, editor: { sel, measure: () => null }, withFrameMembers, framePicked, pickedWithFrames: () => withFrameMembers(doc, sel, true), selectedSpecies: () => [], loneAtomStructure: () => null,
        drawnAtomIds: () => [other], drawingSpecies: () => [], groupedIons: () => [], placeSpecies: () => [],
      })() as { atoms: number[] }).atoms;
    };
    expect(asked([frame])).toEqual([]);
    expect(asked([])).toEqual([other]);
  });
  it('Show Stereo Labels works on a structure drawn since the others were locked', () => {
    const shown = (free: number[]) => {
      const said: string[] = [], doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6).id; });
      runnable('function toggleStereoLabels(', 'toggleStereoLabels', {
        doc, editor: { sel: { atoms: new Set(), bonds: new Set() }, structuresLocked: true, shownAtoms: () => free.map(() => id), changed: () => {} }, live: { atom: () => 'R', bond: () => null },
        flash: (m: string) => said.push(m), LOCKED_WHY: 'locked', setStereoShown: () => {}, chem: { ready: true }, WHY: {}, engineDownText: () => '',
      })();
      return said[0];
    };
    expect(shown([])).toBe('locked');
    expect(shown([1])).toBe('Showing 1 stereo label.');
  });
});
