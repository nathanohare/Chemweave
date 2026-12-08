// @vitest-environment jsdom
//
// Coordination batch 938: structure chemistry low-severity fixes. One describe per topic; every
// expected chemistry value has its source beside it (never taken from running the code).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { SPECIES_ENTRIES } from '../src/chem/species-list';
import { captionChemWarning, readSpecies, speciesFormula } from '../src/chem/species';
import { textRuns } from '../src/chem/arrow-text';
import { genericSites, buildVariant } from '../src/chem/markush';
import { addStructures, CompoundLibraryWindow, type CompoundLibraryHost, type StructureIn } from '../src/ui/compound-library';
import { emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';
import { rGroupGrid } from '../src/ui/rgroup-grid';
import { foundIn } from '../src/library/structures';

vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

/** A module that may not exist yet, loaded when the test runs (so a missing one fails its own test, not the whole file). */
const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const read = (f: string): string => readFileSync(join(__dirname, '..', f), 'utf8');

describe('Electron count: labels with several donors or a contracted group', () => {
  it('gives a dppm drawn between two metals one L each, not L2 to both', () => {
    // dppm, Ph2PCH2PPh2, has two P donors; bridging two metals (μ-dppm) it gives one to each
    // (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., section 13.3.1 on L-type donors).
    const doc = new Doc();
    let first = 0;
    doc.edit('bridge', () => {
      const a = doc.addAtom(0, 0, 46), b = doc.addAtom(80, 0, 46);
      const l = doc.addAtom(40, 0, 6, { label: 'dppm' });
      doc.addBond(a.id, l.id, 1);
      doc.addBond(l.id, b.id, 1);
      first = a.id;
    });
    const counts = countElectrons(doc, first);
    expect(counts).toHaveLength(2);
    expect(counts.map((c) => c.ligands.map((r) => r.type))).toEqual([['L'], ['L']]);
  });

  it('counts a contracted label named Ind by the group it keeps, not as the library indenyl', () => {
    // A propyl group on Pd is one X ligand, a σ-alkyl (Green, J. Organomet. Chem. 1995, 500, 127,
    // covalent bond classification); the same label over the indenyl group stays η5-indenyl, L2X.
    const on = (group: string) => {
      const doc = new Doc();
      let pd = 0;
      doc.edit('c', () => {
        const m = doc.addAtom(0, 0, 46);
        const l = doc.addAtom(40, 0, 6, { label: 'Ind', group });
        doc.addBond(m.id, l.id, 1);
        pd = m.id;
      });
      return countElectrons(doc, pd)[0].ligands.map((r) => r.type);
    };
    expect(on('CCC')).toEqual(['X']);
    expect(on('C1C=Cc2ccccc12')).toEqual(['L2X']);
  });
});

describe('Curated reagent names', () => {
  it('use American spelling for aluminum', () => {
    expect(SPECIES_ENTRIES.filter((e) => /aluminium/i.test(e.name ?? '')).map((e) => e.name)).toEqual([]);
    expect(SPECIES_ENTRIES.some((e) => e.name === 'lithium aluminum hydride')).toBe(true);
  });
});

describe('Counterion valence warning', () => {
  it('names the Settings tab and option that exist', () => {
    const doc = new Doc();
    const cap = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: textRuns('BF4'), justify: 'left' }));
    const w = captionChemWarning(doc, cap) ?? '';
    expect(w).toContain('Settings ▸ Structure Drawing ▸ Add charges to counterions typed as text.');
    // (the Settings window's own wording for that option)
    expect(read('src/main.ts')).toContain("label: 'Add charges to counterions typed as text");
  });
});

describe('Copy as SMILES', () => {
  const steps = (over: Partial<import('../src/chem/copy-smiles').CopySmilesSteps> = {}): import('../src/chem/copy-smiles').CopySmilesSteps => ({
    toSmiles: async () => 'CCO', problem: () => null, confirmLoose: async () => true, left: () => false, whyNot: 'no structure', ...over,
  });

  it('says why when the engine refuses the structure, instead of throwing', async () => {
    const { smilesToCopy } = await later('chem/copy-smiles');
    const got = await smilesToCopy('mol', steps({ toSmiles: () => Promise.reject(new Error('This structure has more atoms in a row than the engine can handle.')) }));
    expect(got).toMatchObject({ say: expect.stringContaining('more atoms in a row') });
  });

  it('says why when the loose form is refused too', async () => {
    const { smilesToCopy } = await later('chem/copy-smiles');
    const got = await smilesToCopy('mol', steps({
      toSmiles: (_mb, loose) => (loose ? Promise.reject(new Error('refused')) : Promise.resolve(null)),
      problem: () => ['Carbon has too many bonds.'],
    }));
    expect(got).toMatchObject({ say: expect.stringContaining('refused') });
  });

  it('copies nothing when another drawing came up while it waited', async () => {
    const { smilesToCopy } = await later('chem/copy-smiles');
    expect(await smilesToCopy('mol', steps({ left: () => true }))).toBeNull();
    expect(await smilesToCopy('mol', steps({ toSmiles: () => Promise.reject(new Error('x')), left: () => true }))).toBeNull();
  });

  it('gives the SMILES when the engine answers', async () => {
    const { smilesToCopy } = await later('chem/copy-smiles');
    expect(await smilesToCopy('mol', steps())).toEqual({ smiles: 'CCO' });
  });
});

describe('Contract Label nicknames', () => {
  it('asks the engine again after a call failed, instead of keeping the failure', async () => {
    const { nicknameFinder } = await later('chem/nickname-names');
    let failing = true;
    const find = nicknameFinder({
      ready: () => true,
      signature: () => 'C2',
      nicknames: () => [['Et', 'CC']],
      key: async (smiles) => { if (failing && smiles === 'CC') throw new Error('The chemistry engine restarted.'); return smiles; },
    });
    expect(await find('CC')).toEqual([]);
    failing = false;
    expect(await find('CC')).toEqual(['Et']);
  });
});

describe('Match Focal Points', () => {
  /** A two-atom structure with its first atom at (x, y). */
  const pair = (doc: Doc, x: number, y: number): Set<number> => {
    const a = doc.addAtom(x, y), b = doc.addAtom(x + 10, y);
    doc.addBond(a.id, b.id, 1);
    return new Set([a.id, b.id]);
  };

  it('picks the same reference whatever order the structures are given in', async () => {
    const { focalReference } = await later('chem/focal');
    const doc = new Doc();
    const bl = doc.style.bondLength;
    let a = new Set<number>(), b = new Set<number>(), c = new Set<number>();
    doc.edit('s', () => { a = pair(doc, 5 * bl, 0); b = pair(doc, 2 * bl, 1.5 * bl); c = pair(doc, 0, 3 * bl); });
    // the top row is A and B (within two bond lengths of the highest); B is the leftmost of them
    expect(focalReference(doc, [a, b, c])).toBe(b);
    expect(focalReference(doc, [c, b, a])).toBe(b);
    expect(focalReference(doc, [b, c, a])).toBe(b);
  });

  it('accepts only a spot a focal point can be: bonded atoms or a whole ring', async () => {
    const { validFocalSpot } = await later('chem/focal');
    const doc = new Doc();
    let chain: number[] = [], ring: number[] = [], other = 0;
    doc.edit('s', () => {
      chain = [0, 1, 2].map((i) => doc.addAtom(i * 20, 0).id);
      doc.addBond(chain[0], chain[1], 1); doc.addBond(chain[1], chain[2], 1);
      ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(200 + Math.cos(i * Math.PI / 3) * 20, Math.sin(i * Math.PI / 3) * 20).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 6], 1));
      other = doc.addAtom(400, 0).id;
    });
    expect(validFocalSpot(doc, [chain[0]])).toBe(true);
    expect(validFocalSpot(doc, [chain[0], chain[1]])).toBe(true);
    expect(validFocalSpot(doc, [chain[0], chain[2]])).toBe(false); // not bonded to each other
    expect(validFocalSpot(doc, ring)).toBe(true);
    expect(validFocalSpot(doc, ring.slice(0, 5))).toBe(false); // part of a ring
    expect(validFocalSpot(doc, [chain[0], other])).toBe(false); // two structures
  });
});

describe('Compound Library: salts in the canvas files', () => {
  it('finds a drawn salt as one structure with both ions, as the library keeps it', () => {
    // Methylammonium bromide, CH3NH3+ Br− (PubChem CID 11616). The bromide is drawn beside the
    // cation, grouped with it.
    const d = new Doc();
    d.edit('salt', () => {
      const n = d.addAtom(0, 0, 7, { charge: 1, grp: 1 }), c = d.addAtom(14, 0, 6, { grp: 1 });
      d.addBond(n.id, c.id, 1);
      d.addAtom(-28, 0, 35, { charge: -1, grp: 1 });
    });
    const found = foundIn(d, { kind: 'drawing' });
    expect(found).toHaveLength(1);
    const symbols = found[0].molblock.split('\n').filter((l) => /^\s*-?\d+\.\d+\s+-?\d+\.\d+\s+-?\d+\.\d+\s+[A-Z]/.test(l)).map((l) => l.trim().split(/\s+/)[3]).sort();
    expect(symbols).toEqual(['Br', 'C', 'N']);
  });

  it('is what the open canvas tab reads', () => {
    const src = read('src/main.ts');
    const at = src.indexOf('function foundInTab(');
    expect(src.slice(at, at + 900)).toContain("return foundIn(ws.docOf(t), { kind: 'drawing' });");
  });
});

describe('Compound Library: SD file export', () => {
  const MOL = 'x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n';

  it('says so when the file cannot be written, with no failed promise left behind', async () => {
    let data: LibraryData = addStructures(emptyLibrary(), [{ molfile: MOL, smiles: 'C', formula: 'CH4', mw: 16.04, label: '1' } as StructureIn], '', 1).lib;
    const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' } as unknown as Library;
    const flash = vi.fn();
    const host = {
      flash, selected: vi.fn(), numbered: vi.fn(), fromText: vi.fn(), fromMolfiles: vi.fn(), insert: vi.fn(() => ''), insertsInto: () => 'the drawing',
      picture: vi.fn(() => null), contains: vi.fn(), openFile: vi.fn(), pickSdf: vi.fn(), saveSdf: vi.fn(() => Promise.reject(new Error('The disk is full.'))),
      fileName: () => '', location: vi.fn(async () => {}),
    } as unknown as CompoundLibraryHost;
    await new CompoundLibraryWindow(lib, host).open([]);
    const d = document.querySelector('dialog.compound-library')!;
    [...d.querySelectorAll('button')].find((b) => b.textContent === 'Export SD File…')!.click();
    await tick(10);
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('The disk is full.'), expect.anything());
    expect(read('src/main.ts')).toMatch(/saveSdf: async[\s\S]{0,500}Could not save \$\{target\.name\}/);
  });
});

describe('Text-box metal formulas with donor ligands', () => {
  // Formulas counted from each compound's name: the metal salt plus the neutral ligands, with
  // acetonitrile C2H3N, pyridine C5H5N, tetrahydrofuran C4H8O, dimethyl sulfoxide C2H6OS,
  // 2,2'-bipyridine C10H8N2 and 1,2-dimethoxyethane C4H10O2 (PubChem CIDs 6342, 1049, 8028, 679,
  // 1474, 8071).
  const cases: [string, string][] = [
    ['PdCl2(MeCN)2', 'C4H6Cl2N2Pd'],
    ['PdCl2(py)2', 'C10H10Cl2N2Pd'],
    ['MgBr2(THF)2', 'C8H16Br2MgO2'],
    ['PtCl2(DMSO)2', 'C4H12Cl2O2PtS2'],
    ['Pd(bpy)Cl2', 'C10H8Cl2N2Pd'],
    ['NiCl2(DME)', 'C4H10Cl2NiO2'],
  ];
  it('reads each as the metal salt with its ligands', () => {
    for (const [text, formula] of cases) {
      const sp = readSpecies(text);
      expect(sp, text).not.toBeNull();
      expect(sp ? speciesFormula(sp) : '', text).toBe(formula);
    }
  });

  it('reads a σ-bonded mesityl beside a mesitylene as the mesityl', () => {
    // RuCl(Mes)(mes): Ru, Cl, 2,4,6-trimethylphenyl C9H11 and mesitylene C9H12 (PubChem CID 7947)
    // make C18H23ClRu.
    const sp = readSpecies('RuCl(Mes)(mes)');
    expect(sp ? speciesFormula(sp) : null).toBe('C18H23ClRu');
  });
});

describe('R-group grid paste', () => {
  const box = (g: HTMLElement, label: string) => g.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const paste = (i: HTMLInputElement, text: string) => {
    const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: (t: string) => string } };
    e.clipboardData = { getData: () => text };
    i.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it('pastes a row that ends with an empty cell as cells', () => {
    const g = rGroupGrid(['R1', 'R2'], [], (i) => String(i + 1));
    document.body.append(g.el);
    expect(paste(box(g.el, 'Compound 1 R1'), 'Me\t')).toBe(true);
    expect(box(g.el, 'Compound 1 R1').value).toBe('Me');
    expect(box(g.el, 'Compound 1 R2').value).toBe('');
    // one cell copied from a table, with its line break, is still typed into the box
    expect(paste(box(g.el, 'Compound 2 R1'), 'Me\r\n')).toBe(false);
    g.el.remove();
  });

  it('tells cells from one cell the same way for the SI Project tables', async () => {
    const { isCellBlock } = await later('ui/paste-cells');
    expect([isCellBlock('Me\t'), isCellBlock('\tCl'), isCellBlock('a\nb'), isCellBlock('Me\n'), isCellBlock('Me')]).toEqual([true, true, true, false, false]);
  });
});

describe('SD file import', () => {
  it('fills each empty detail from the record, whatever the others hold', async () => {
    const { fillDetails } = await later('ui/compound-library');
    const c = { cas: '', notes: 'kept note', synonyms: [] as string[], tags: [] as string[] };
    const got = fillDetails(c, { cas: '64-17-5', notes: 'from the file', synonyms: ['ethyl alcohol'], tags: ['solvent'] }, 7);
    // (ethanol's CAS Registry Number is 64-17-5)
    expect(got).toMatchObject({ cas: '64-17-5', notes: 'kept note', synonyms: ['ethyl alcohol'], tags: ['solvent'], modified: 7 });
    expect(fillDetails(got, { cas: 'x', notes: 'y', synonyms: ['z'], tags: ['w'] }, 8)).toBe(got);
  });
});

describe('Expand Generic Structure: a group on a ring atom that has a substituent', () => {
  it('draws the new group beside the drawn substituent, not on it', () => {
    // cyclohexane with an OMe on one carbon; a variable Me over three positions put on that same carbon
    const L = 14;
    const doc = new Doc();
    let r: number[] = [], ome = 0, me = 0;
    doc.edit('d', () => {
      r = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
      r.forEach((id, i) => doc.addBond(id, r[(i + 1) % 6], 1));
      ome = doc.addAtom(2 * L, 0, 0, { label: 'OMe' }).id;
      doc.addBond(r[0], ome);
      const p = doc.addAtom(0, 0, 0, { multi: [r[0], r[1], r[2]], variable: true, ringOf: r });
      me = doc.addAtom(-L, -L, 0, { label: 'Me' }).id;
      doc.addBond(p.id, me);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const v = buildVariant(doc, doc.atoms.keys(), sites, [r[0]]);
    const m = v.atoms.get(me)!, o = v.atoms.get(ome)!, c = v.atoms.get(r[0])!;
    // still one bond length from its ring atom, and a bond length or so from the OMe
    expect(Math.hypot(m.x - c.x, m.y - c.y)).toBeCloseTo(L, 3);
    expect(Math.hypot(m.x - o.x, m.y - o.y)).toBeGreaterThan(0.9 * L);
  });
});
