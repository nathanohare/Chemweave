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
