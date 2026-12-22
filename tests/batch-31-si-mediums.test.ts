// @vitest-environment jsdom
//
// SI Project mediums (coordinators batch #942). The new functions are imported inside the tests, so
// this file loads on the code before them.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'module';
import { Doc } from '../src/model';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { textRuns } from '../src/chem/arrow-text';
import { ACS_1996 } from '../src/style';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { SiFigureEditor, type SiFigureHost } from '../src/ui/si-figure';

const L = 14.4;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

const formats = async () => await import('../src/io/chem-formats') as Record<string, unknown>;

describe('a racemic SI structure stays racemic to the chemistry engine', () => {
  it('writes the Rac flag\'s stereo group into the engine molfile, so its SMILES is not one enantiomer', async () => {
    const m = await formats();
    const keep = m.molfileToKeep as (d: Doc, ids: number[]) => string;
    const engine = m.engineMolfileOf as (mol: string, style: typeof ACS_1996) => string;
    // alanine, C3H7NO2 (CRC Handbook of Chemistry and Physics, 97th ed.), drawn with a hashed wedge and a Rac flag
    const d = new Doc();
    d.edit('Ala', () => {
      const ca = d.addAtom(0, 0), me = d.addAtom(-L * 0.87, L / 2), n = d.addAtom(0, -L, 7), c = d.addAtom(L * 0.87, L / 2), o1 = d.addAtom(L * 1.73, 0, 8), o2 = d.addAtom(L * 0.87, L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      addChiralFlag(d, [ca.id, me.id, n.id, c.id, o1.id, o2.id], 'Racemic');
    });
    const mol = engine(keep(d, [...d.atoms.keys()]), ACS_1996);
    expect(mol).toMatch(/STERAC1/);
    const rd = RDKit.get_mol(mol);
    // (the CXSMILES of a racemate names its stereo group, &1: Daylight / ChemAxon CXSMILES)
    try { expect(rd.get_cxsmiles()).toMatch(/&1:/); } finally { rd.delete(); }
  });
});

describe('an SI structure keeps a counterion typed as text', () => {
  it('writes a BF4− text box into the kept molfile with the cation', async () => {
    const m = await formats();
    expect(typeof m.drawingMolfileToKeep).toBe('function');
    // tetramethylammonium tetrafluoroborate, C4H12BF4N (CRC Handbook, 97th ed.)
    const d = new Doc();
    d.edit('salt', () => {
      d.addAtom(0, 0, 7, { charge: 1, label: 'NMe4' });
      d.addCaption({ x: 40, y: 0, runs: textRuns('BF4−'), justify: 'left' });
    });
    const mol = (m.drawingMolfileToKeep as (d: Doc) => string)(d);
    const rd = RDKit.get_mol((m.engineMolfileOf as (mol: string, style: typeof ACS_1996) => string)(mol, ACS_1996));
    try { expect(JSON.parse(rd.get_descriptors()).NumHeavyAtoms).toBe(10); } finally { rd.delete(); }
  });

  it('leaves out text that is not an ion: a compound number or the compound\'s own name', async () => {
    const m = await formats();
    // ethanol, C2H6O, three heavy atoms (CRC Handbook, 97th ed.), with "IV" and "EtOH" typed under it
    const d = new Doc();
    d.edit('EtOH', () => {
      const a = d.addAtom(0, 0), b = d.addAtom(L, 0), o = d.addAtom(2 * L, 0, 8);
      d.addBond(a.id, b.id); d.addBond(b.id, o.id);
      d.addCaption({ x: 0, y: 40, runs: textRuns('IV'), justify: 'left' });
      d.addCaption({ x: 0, y: 60, runs: textRuns('EtOH'), justify: 'left' });
    });
    const mol = (m.drawingMolfileToKeep as (d: Doc) => string)(d);
    const rd = RDKit.get_mol((m.engineMolfileOf as (mol: string, style: typeof ACS_1996) => string)(mol, ACS_1996));
    try { expect(JSON.parse(rd.get_descriptors()).NumHeavyAtoms).toBe(3); } finally { rd.delete(); }
  });
});

describe('a figure whose new picture can\'t be saved keeps its edited copy', () => {
  it('leaves an older project\'s edited copy where it is when saving the new picture fails', async () => {
    const f = new MemoryFolder();
    const project = await SiProject.create(f, 'Example project');
    const section = await project.addSection('text', 'Example section');
    const copy = 'images/photo (edited).png';
    await project.setFigureEntry(section, 'f-1', { file: copy, chemweave_picture: { original: 'images/photo.png', copy } });
    let removed = 0;
    const proxy = new Proxy(project, {
      get(t, k) {
        if (k === 'setFigureEntry') return async () => { throw new Error('disk full'); };
        if (k === 'removeEditedCopy') return async () => { removed++; };
        const v = (t as unknown as Record<string | symbol, unknown>)[k];
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
    const host = { project: proxy, section, flash: () => {}, chosen: () => {} } as unknown as SiFigureHost;
    const fig = new SiFigureEditor(host, 'f-1', 'Figure');
    (fig as unknown as { pics: { fromClipboard: () => Promise<string> } }).pics.fromClipboard = async () => 'images/new.png';
    await fig.command('paste-picture');
    expect(removed).toBe(0);
  });
});

describe('AutoSave waits while the Save Changes question is open', () => {
  it('says the question is open while it is asked, and closed again after', async () => {
    const files = await import('../src/io/files') as Record<string, unknown>;
    expect(typeof files.saveQuestionOpen).toBe('function');
    const open = files.saveQuestionOpen as () => boolean;
    let during = false;
    const was = window.confirm;
    window.confirm = () => { during = open(); return false; };
    try {
      expect(await (files.askSaveChanges as (n: string) => Promise<string>)('Example SI')).toBe('cancel');
    } finally { window.confirm = was; }
    expect(during).toBe(true);
    expect(open()).toBe(false);
  });

  it('holds AutoSave off while the window\'s close asks tab after tab', async () => {
    const files = await import('../src/io/files') as Record<string, unknown>;
    const open = files.saveQuestionOpen as () => boolean;
    const release = (files.holdSaveQuestion as () => () => void)();
    expect(open()).toBe(true);
    release(); release();
    expect(open()).toBe(false);
  });
});

describe('an SI structure takes only its own counterions', () => {
  const heavy = async (d: Doc): Promise<number> => {
    const m = await formats();
    const mol = (m.drawingMolfileToKeep as (d: Doc) => string)(d);
    const rd = RDKit.get_mol((m.engineMolfileOf as (mol: string, style: typeof ACS_1996) => string)(mol, ACS_1996));
    try { return JSON.parse(rd.get_descriptors()).NumHeavyAtoms; } finally { rd.delete(); }
  };

  it('adds no ion to a neutral structure, though a note beside it reads Na+', async () => {
    // ethanol, C2H6O, three heavy atoms (CRC Handbook, 97th ed.), with an unrelated "Na+" note
    const d = new Doc();
    d.edit('EtOH', () => {
      const c1 = d.addAtom(0, 0), c2 = d.addAtom(L * 0.87, -L / 2), o = d.addAtom(L * 1.73, 0, 8);
      d.addBond(c1.id, c2.id); d.addBond(c2.id, o.id);
      d.addCaption({ x: 60, y: 0, runs: textRuns('Na+'), justify: 'left' });
    });
    expect(await heavy(d)).toBe(3);
  });

  it('keeps the anion and a cation typed beside a cation, as drawn', async () => {
    // (tests/decisions/1609-ions-as-drawn.test.ts) tetramethylammonium tetrafluoroborate, C4H12BF4N, ten heavy atoms
    // (CRC Handbook, 97th ed.), and the Na+
    const d = new Doc();
    d.edit('salt', () => {
      d.addAtom(0, 0, 7, { charge: 1, label: 'NMe4' });
      d.addCaption({ x: 30, y: 0, runs: textRuns('Na+'), justify: 'left' });
      d.addCaption({ x: 40, y: 20, runs: textRuns('BF4−'), justify: 'left' });
    });
    expect(await heavy(d)).toBe(11);
  });
});

describe('a web SI project file keeps the hidden files it was opened with', () => {
  it('saves the hidden files that were in the file, and none made since', async () => {
    const { zipSync, unzipSync, strToU8 } = await import('fflate');
    const um = await import('../src/si/unpack-memory');
    const folder = um.unpackToMemory(zipSync({ 'project.json': strToU8('{}'), '.notes/a.txt': strToU8('a'), 'run.saving/log.txt': strToU8('b'), '.lock': strToU8('l') }), 'Example.chemsi');
    folder.files.set('.swap', strToU8('new'));
    folder.files.set('.DS_Store', strToU8('x'));
    const names = Object.keys(unzipSync(um.packMemory(folder))).sort();
    expect(names).toEqual(['.notes/a.txt', 'project.json', 'run.saving/log.txt']);
  });

  it('keeps none in a project made in memory', async () => {
    const { unzipSync, strToU8 } = await import('fflate');
    const um = await import('../src/si/unpack-memory');
    const folder = new MemoryFolder('New');
    folder.files.set('project.json', strToU8('{}'));
    folder.files.set('.notes/a.txt', strToU8('a'));
    expect(Object.keys(unzipSync(um.packMemory(folder)))).toEqual(['project.json']);
  });
});

describe('the ion typed beside the charged end of a large structure', () => {
  it('is kept with one typed further along the drawing, as drawn', async () => {
    const m = await formats();
    // 1-butylpyridinium-style chain end: a charged N at one end of a long carbon chain; bromide typed by the
    // N, a tetrafluoroborate by the chain's far end (one anion balances it: the charge left is said, not put right;
    // tests/decisions/1609-ions-as-drawn.test.ts)
    const d = new Doc();
    d.edit('chain', () => {
      const n = d.addAtom(0, 0, 7, { charge: 1, label: 'NMe3' });
      let prev = n.id;
      for (let i = 1; i <= 8; i++) { const c = d.addAtom(i * L, 0); d.addBond(prev, c.id); prev = c.id; }
      d.addCaption({ x: -L * 1.5, y: 0, runs: textRuns('Br−'), justify: 'left' });
      d.addCaption({ x: L * 5, y: L * 2, runs: textRuns('BF4−'), justify: 'left' });
    });
    const mol = (m.drawingMolfileToKeep as (d: Doc) => string)(d);
    expect(mol).toMatch(/\bBr\b/);
    expect(mol).toMatch(/\bB\b/);
  });
});

describe('a web SI project file never saves the AI keys', () => {
  it('leaves out a hidden key file that came in the file', async () => {
    const { zipSync, unzipSync, strToU8 } = await import('fflate');
    const um = await import('../src/si/unpack-memory');
    const folder = um.unpackToMemory(zipSync({ 'project.json': strToU8('{}'), '.cfg/ai-keys.json': strToU8('k'), '.cfg/a.txt': strToU8('a') }), 'Example.chemsi');
    expect(Object.keys(unzipSync(um.packMemory(folder))).sort()).toEqual(['.cfg/a.txt', 'project.json']);
  });
});

describe('a charge written in a label counts for the counterion', () => {
  it('keeps BF4− typed beside a drawn NH3+ label', async () => {
    const m = await formats();
    // methylammonium tetrafluoroborate, CH6N+ BF4−: 7 heavy atoms (C, N, B, 4 F; CRC Handbook, 97th ed.)
    const d = new Doc();
    d.edit('salt', () => {
      const c = d.addAtom(0, 0), n = d.addAtom(L, 0, 7, { label: 'NH3+' });
      d.addBond(c.id, n.id);
      d.addCaption({ x: L * 2.5, y: 0, runs: textRuns('BF4−'), justify: 'left' });
    });
    const mol = (m.drawingMolfileToKeep as (d: Doc) => string)(d);
    const rd = RDKit.get_mol((m.engineMolfileOf as (mol: string, style: typeof ACS_1996) => string)(mol, ACS_1996));
    try { expect(JSON.parse(rd.get_descriptors()).NumHeavyAtoms).toBe(7); } finally { rd.delete(); }
  });
});

describe('the counterions typed are saved as drawn (tests/decisions/1609-ions-as-drawn.test.ts)', () => {
  it('keeps sulfate and a chloride typed beside a dication', async () => {
    const m = await formats();
    // magnesium sulfate, MgSO4: 6 heavy atoms (CRC Handbook, 97th ed.), and a Cl− nearer the Mg2+
    const d = new Doc();
    d.edit('salt', () => {
      d.addAtom(0, 0, 12, { charge: 2 });
      d.addCaption({ x: L, y: 0, runs: textRuns('Cl−'), justify: 'left' });
      d.addCaption({ x: L * 3, y: 0, runs: textRuns('SO₄²⁻'), justify: 'left' });
    });
    const mol = (m.drawingMolfileToKeep as (d: Doc) => string)(d);
    const rd = RDKit.get_mol((m.engineMolfileOf as (mol: string, style: typeof ACS_1996) => string)(mol, ACS_1996));
    try { expect(JSON.parse(rd.get_descriptors()).NumHeavyAtoms).toBe(7); } finally { rd.delete(); }
  });
});

describe('the counterions typed beside the charge the kept molfile writes', () => {
  const kept = async (d: Doc): Promise<{ heavy: number; charge: number }> => {
    const m = await formats();
    const mol = (m.drawingMolfileToKeep as (d: Doc) => string)(d);
    const rd = RDKit.get_mol((m.engineMolfileOf as (mol: string, style: typeof ACS_1996) => string)(mol, ACS_1996));
    try {
      const smi: string = rd.get_smiles();
      const charge = [...smi.matchAll(/\[[^\]]*?([+-])(\d*)\]/g)].reduce((t, x) => t + (x[1] === '+' ? 1 : -1) * (x[2] ? Number(x[2]) : 1), 0);
      return { heavy: JSON.parse(rd.get_descriptors()).NumHeavyAtoms, charge };
    } finally { rd.delete(); }
  };

  it('keeps two chlorides and a sulfate typed beside a dication, as drawn', async () => {
    // magnesium chloride, MgCl2: 3 heavy atoms, neutral (CRC Handbook, 97th ed.), and SO4 2−: 5 more and −2
    // (tests/decisions/1609-ions-as-drawn.test.ts)
    const d = new Doc();
    d.edit('salt', () => {
      d.addAtom(0, 0, 12, { charge: 2 });
      d.addCaption({ x: L, y: 0, runs: textRuns('Cl−'), justify: 'left' });
      d.addCaption({ x: -L, y: 0, runs: textRuns('Cl−'), justify: 'left' });
      d.addCaption({ x: L * 4, y: 0, runs: textRuns('SO₄²⁻'), justify: 'left' });
    });
    expect(await kept(d)).toEqual({ heavy: 8, charge: -2 });
  });

  it('takes many ions when more than a dozen are typed', async () => {
    // sodium chloride, NaCl, drawn as 13 ion pairs: 26 heavy atoms, neutral (CRC Handbook, 97th ed.)
    const d = new Doc();
    d.edit('salt', () => {
      for (let i = 0; i < 13; i++) {
        d.addAtom(i * L * 3, 0, 11, { charge: 1 });
        d.addCaption({ x: i * L * 3, y: L, runs: textRuns('Cl−'), justify: 'left' });
      }
    });
    expect(await kept(d)).toEqual({ heavy: 26, charge: 0 });
  });

  it('balances a contracted group\'s charge', async () => {
    // methylammonium tetrafluoroborate again, its NH3+ a contracted label: 7 heavy atoms, neutral (CRC Handbook, 97th ed.)
    const d = new Doc();
    d.edit('salt', () => {
      const c = d.addAtom(0, 0), n = d.addAtom(L, 0, 7);
      d.addBond(c.id, n.id);
      d.updateAtom(n.id, { label: 'NH3', group: '[NH3+]' });
      d.addCaption({ x: L * 2.5, y: 0, runs: textRuns('BF4−'), justify: 'left' });
    });
    expect(await kept(d)).toEqual({ heavy: 7, charge: 0 });
  });

  it('balances a carboxylate label', async () => {
    // sodium acetate, C2H3NaO2: 5 heavy atoms, neutral (CRC Handbook, 97th ed.), its CO2− a label
    const d = new Doc();
    d.edit('salt', () => {
      const c = d.addAtom(0, 0), o = d.addAtom(L, 0, 6, { label: 'CO2−' });
      d.addBond(c.id, o.id);
      d.addCaption({ x: L * 2.5, y: 0, runs: textRuns('Na+'), justify: 'left' });
    });
    expect(await kept(d)).toEqual({ heavy: 5, charge: 0 });
  });

  it('balances a label written with a charge of its own too', async () => {
    // methylammonium tetrafluoroborate, CH6N+ BF4−: 7 heavy atoms, neutral (CRC Handbook, 97th ed.)
    const d = new Doc();
    d.edit('salt', () => {
      const c = d.addAtom(0, 0), n = d.addAtom(L, 0, 7, { label: 'NH3+' });
      d.addBond(c.id, n.id);
      d.addCaption({ x: L * 2.5, y: 0, runs: textRuns('BF4−'), justify: 'left' });
    });
    expect(await kept(d)).toEqual({ heavy: 7, charge: 0 });
  });
});
