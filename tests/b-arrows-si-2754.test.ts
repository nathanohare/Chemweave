// @vitest-environment jsdom
//
// Lows of the chemistry files, SI Project, resonance and curved arrow lists (coordinators #2754 and #2757). Drawings and projects are built here;
// the structures are textbook ones and only bonds, formal charges and texts are checked.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc, type Shape } from '../src/model';
import { laterCentre, labelBridge } from '../src/chem/diatomic-bridge';
import { cleanUpArrow, handStart, pushArrow } from '../src/chem/mechanism';
import { readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { parseRxn } from '../src/chem/reaction-io';
import { resonanceOf, type Resonance } from '../src/chem/resonance';
import { checkAttempt } from '../src/chem/resonance-check';
import { graftGroup } from '../src/chem/rgroup-draw';
import { allWarnings } from '../src/si/checks';
import { adductDisplay, molFacts, type MolFacts } from '../src/si/chem';
import { MemoryFolder } from '../src/si/folder';
import { chargeRuns } from '../src/si/format';
import { isContent } from '../src/si/merge/items';
import { sameDr } from '../src/si/ms-check';
import { fillSentence } from '../src/si/procedures';
import { SiProject, STRUCTURE_FILE, valuesOf, type SiCompound } from '../src/si/project';
import { C, C2 } from './si-merge-helpers';
import { settle } from './si-share-cloud';
import { two } from './si-share-program';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const L = new Doc().style.bondLength;
type A = [x: number, y: number, z?: number, more?: object];
type B = [a: number, b: number, order?: 1 | 2 | 3 | 1.5, display?: string];
/** Atoms in bond lengths; bonds by the atoms' places in the list. */
function build(atoms: A[], bonds: B[]) {
  const doc = new Doc();
  const ids = doc.edit('Draw', () => {
    const at = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 + y * L, z, more).id);
    for (const [a, b, order = 1, display = 'solid'] of bonds) doc.addBond(at[a], at[b], order, display as never);
    return at;
  });
  return { doc, ids };
}

describe('Canvas files', () => {
  it('a design shape ungrouped in another program stays ungrouped', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { for (const x of [0, 60]) doc.addShape({ kind: 'geo', geo: 'star5', x1: x, y1: 0, x2: x + 40, y2: 40, z: 1, grp: 7 } as unknown as Shape); });
    const text = writeCdxml(doc), grouped = (t: string): number[] => [...readCdxml(t).doc.shapes.values()].flatMap((s) => (s.grp === undefined ? [] : [s.grp]));
    expect(new Set(grouped(text)).size).toBe(1);
    expect(grouped(text)).toHaveLength(2);
    // (each star is a group of its curves too: only the one round both goes)
    const end = text.lastIndexOf('</group>'), apart = (text.slice(0, end) + text.slice(end + 8)).replace(/<group\b[^>]*>/, '');
    expect(apart).not.toBe(text);
    expect([...readCdxml(apart).doc.shapes.values()]).toHaveLength(2);
    expect(grouped(apart)).toEqual([]);
  });

  it('an RXN file with a block of a strange name is read without it', () => {
    const lines = (name: string): string => ['$RXN V3000', '', '', '', 'M  V30 COUNTS 0 0', `M  V30 BEGIN ${name}`, 'M  V30 BEGIN CTAB', 'M  V30 END CTAB', `M  V30 END ${name}`, 'M  END', ''].join('\n');
    expect(() => parseRxn(lines('constructor'))).not.toThrow();
    expect(parseRxn(lines('toString'))).toEqual(parseRxn(lines('OTHER')));
  });
});

describe('labels', () => {
  /** Whether a drawn group whose atom has this label is put on an R1 with two single bonds. */
  const put = (label: string, inner: 1 | 2 = 1): boolean => {
    const drawing = new Doc(), doc = new Doc();
    drawing.edit('Draw', () => { const l = drawing.addAtom(14, 0, 6, { label }).id; drawing.addBond(drawing.addAtom(0, 0, 6, { attach: 'Wavy' }).id, l, 1); drawing.addBond(l, drawing.addAtom(28, 0, 6).id, inner); });
    let r = 0, ok = false;
    doc.edit('Draw', () => { r = doc.addAtom(0, 0, 6, { label: 'R1' }).id; for (const x of [-14, 14]) doc.addBond(r, doc.addAtom(x, 0, 6).id, 1); });
    const { atoms, bonds } = drawing;
    doc.edit('Put', () => { ok = graftGroup(doc, r, { drawing: { atoms: [...atoms.values()], bonds: [...bonds.values()], captions: [], arrows: [], shapes: [] } }, 14); });
    return ok;
  };
  it('a drawn R group’s carbon is not given five bonds', () => {
    // no source needed: carbon’s four bonds, the group’s own bond counted with the two of the R
    expect([put('CH2'), put('CHMe')]).toEqual([false, false]);
    expect(put('CH')).toBe(true);
  });

  it('a carbon with a double bond in a label has no R or S', () => {
    const centre = (label: string): number | undefined => {
      const { doc, ids } = build([[-1, 0], [0, 0, 6, { label }], [1, 0], [2, 0]], [[0, 1], [1, 2], [2, 3]]);
      const link = labelBridge(doc, doc.atoms.get(ids[1])!);
      expect(link, label).not.toBeNull();
      return laterCentre(link!);
    };
    // no source needed: a stereocenter has four different groups on single bonds
    for (const label of ['CH2C(O)', 'CH2C(=O)', 'CMe2C(O)', 'CH2NMe', 'CH2B(OH)']) expect(centre(label), label).toBeUndefined();
    for (const label of ['CH2CH(OH)', 'NMeCH(OH)']) expect(centre(label), label).toBeDefined();
  });
});

describe('curved arrows', () => {
  it('a full arrow does not start at a radical’s single dot', () => {
    const { doc, ids: [n, c] } = build([[0, 0, 7], [3, 0, 6, { charge: 1 }], [-0.5, 0.87], [-0.5, -0.87]], [[0, 2], [0, 3]]);
    const dot = doc.edit('Dot', () => doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 200 + 0.4 * L, y1: 200, x2: 200 + 0.4 * L + 2, y2: 200} as unknown as Shape).id);
    const ends = (fishhook: boolean): number[] => {
      const h = handStart(doc, plainMeasure(doc), { kind: 'atom', id: n }, { x: 200 + 3 * L, y: 200 }, fishhook);
      return h?.start.kind === 'pair' ? [h.start.id] : [];
    };
    expect(ends(true)).toEqual([dot]);
    expect(ends(false)).toEqual([]);
    const from = (fishhook: boolean) => pushArrow(doc, plainMeasure(doc), { kind: 'atom', id: n }, { kind: 'atom', id: c }, { fishhook })!.tail;
    expect(from(false)).not.toEqual(from(true));
    // (nor does Clean Up Arrow put it back there)
    const { tail, head, sweep } = pushArrow(doc, plainMeasure(doc), { kind: 'atom', id: n }, { kind: 'atom', id: c }, { fishhook: false })!;
    const tidy = (headStyle: 'full' | 'halfLeft') => cleanUpArrow(doc, plainMeasure(doc), { tail, head, sweep, headStyle })!.tail;
    expect(tidy('full')).not.toEqual(tidy('halfLeft'));
  });

  it('an arrow between two bonds that can’t be read gives only their messages', () => {
    const { doc, ids } = build(Array.from({ length: 6 }, (_, k): A => [Math.cos(k * Math.PI / 3), Math.sin(k * Math.PI / 3)]), Array.from({ length: 6 }, (_, k): B => [k, (k + 1) % 6, 1.5]));
    const m = plainMeasure(doc), bond = (k: number) => ({ kind: 'bond' as const, id: doc.bondBetween(ids[k], ids[k + 1])!.id }), p = pushArrow(doc, m, bond(0), bond(1))!;
    const r = doc.edit('Arrow', () => doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}) } as never));
    const said = readPushes(doc, m, [r]).issues.map((i) => i.text);
    expect(said.length).toBeGreaterThan(0);
    expect(said.filter((t) => !t.startsWith('Arrows can\'t be read around an aromatic ring'))).toEqual([]);
    // (nor do two arrows, one after the other round the ring)
    const q = pushArrow(doc, m, bond(1), bond(2))!, next = doc.edit('Arrow', () => doc.addArrow({ ...r, tail: q.tail, head: q.head, sweep: q.sweep, bez: q.bez } as never));
    expect(readPushes(doc, m, [r, next]).issues.map((i) => i.text).filter((t) => !t.startsWith('Arrows can\'t be read around an aromatic ring'))).toEqual([]);
  });

  it('a bond that can’t be read gives one message, not a second one about its atoms', () => {
    // an arrow from the hydrogen bond into the bond next to it
    const { doc, ids: [o, h, c] } = build([[0, 0, 8], [1.5, 0], [3, 0], [3.5, 0.87, 8]], [[0, 1, 1, 'hydrogen'], [1, 2, 2], [2, 3]]);
    const m = plainMeasure(doc), bond = doc.bondBetween(o, h)!.id, pi = doc.bondBetween(h, c)!.id;
    const said = (from: Parameters<typeof pushArrow>[2], to: Parameters<typeof pushArrow>[3]): string[] => {
      const p = pushArrow(doc, m, from, to)!;
      const r = doc.edit('Arrow', () => doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}) } as never));
      return readPushes(doc, m, [r]).issues.filter((i) => i.level === 'error').map((i) => i.text);
    };
    expect(said({ kind: 'bond', id: bond }, { kind: 'bond', id: pi })).toEqual([expect.stringMatching(/^Arrows into or out of a partial, dative/)]);
  });
});

describe('resonance practice', () => {
  const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
  it('says what is wrong with a carbocation given four bonds', () => {
    // the 1,1-dimethylallyl cation, its new double bond drawn with the charge left where it was
    const cation = () => build([[0, 0], [0.87, 0.5], [1.73, 0, 6, { charge: 1 }], [2.6, 0.5], [1.73, -1]], [[0, 1, 2], [1, 2], [2, 3], [2, 4]]);
    const { doc, ids } = cation(), r = res(doc), attempt = cation(), at = attempt.ids;
    attempt.doc.edit('Answer', () => { attempt.doc.updateBond(attempt.doc.bondBetween(at[0], at[1])!.id, { order: 1 }); attempt.doc.updateBond(attempt.doc.bondBetween(at[1], at[2])!.id, { order: 2 }); });
    const v = checkAttempt(r, attempt.doc, new Map(ids.map((id, k) => [id, at[k]])) as never);
    expect(JSON.stringify(v)).not.toContain('label can');
    expect(JSON.stringify(v)).toContain('can’t have these bonds with this charge');
  });

  it('does not only call a sulfonate’s S=O structures equal, but says they break the octet', () => {
    // S=O drawn with more than an octet: IUPAC 2008 recommendations on graphical representation, Pure Appl. Chem. 2008, 80, 277, GR-8
    const { doc } = build([[0, 0, 16, { charge: 2 }], [-1, 0], [1, 0, 8, { charge: -1 }], [0, 1, 8, { charge: -1 }], [0, -1, 8, { charge: -1 }]], [[0, 1], [0, 2], [0, 3], [0, 4]]);
    const equal = JSON.stringify(res(doc)).match(/[^"]*contribute equally[^"]*/g) ?? [];
    expect(equal.length).toBeGreaterThan(0);
    // sulfate with two S=O, no structure with an octet beside it
    const { doc: sulfate } = build([[0, 0, 16], [-1, 0, 8, { charge: -1 }], [1, 0, 8, { charge: -1 }], [0, 1, 8], [0, -1, 8]], [[0, 1], [0, 2], [0, 3, 2], [0, 4, 2]]);
    equal.push(...(JSON.stringify(res(sulfate)).match(/[^"]*contribute equally[^"]*/g) ?? ['none']));
    expect(equal.filter((t) => !t.includes('more than an octet on phosphorus or sulfur'))).toEqual([]);
    const { doc: ion } = build([[0, 0], [0.87, -0.5], [0.87, -1.5, 8], [1.73, 0, 8, { charge: -1 }]], [[0, 1], [1, 2, 2], [1, 3]]);
    expect(JSON.stringify(res(ion))).not.toContain('more than an octet on');
  });
});

describe('SI Project', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
  const compound = async (): Promise<{ p: SiProject; c: SiCompound; disk: MemoryFolder; mol: string; facts: MolFacts }> => {
    const disk = new MemoryFolder('Example'), p = await SiProject.create(disk, 'Example'), s = await p.addSection('data', 'Data'), c = await p.addCompound(s.id, undefined, 'Methyl benzoate');
    const m = RDKit.get_mol('COC(=O)c1ccccc1'), mol = m.get_molblock() as string;
    m.delete();
    return { p, c, disk, mol, facts: molFacts(RDKit, mol)! };
  };

  it('a DEPT or 2D report’s signals are not counted as a 13C or 1H spectrum’s', async () => {
    const { p, c, mol, facts } = await compound();
    await p.setStructure(c, mol);
    const said = (nucleus: string, text: string): string[] => {
      valuesOf(c).nmr = [{ id: 'r-1', nucleus, label: '', text }];
      return allWarnings(p, c, p.idReport(), facts).filter((w) => /signals|integrat|coupling|\bH\b/i.test(w.message) && /^(c13|c-count|carbon|h1|h-count|proton|coupling|integration)/.test(w.check)).map((w) => w.check);
    };
    // no source needed: methyl benzoate has six kinds of carbon and eight hydrogens; two signals and 2 H are too few of either
    const c13 = '(101 MHz, CDCl3) δ 133.0, 52.1.', h1 = '(400 MHz, CDCl3) δ 7.55 (d, J = 90.0 Hz, 1H), 3.90 (s, 1H).';
    for (const n of ['13C', '13C{1H}', '13C NMR', '13C-NMR', '¹³C{¹H}{¹⁹F}', '13C (101 MHz)', '13C APT', '13C (D2O)', '13C (CDCl3, 298K)']) expect(said(n, `13C NMR ${c13}`), n).not.toEqual([]);
    expect(said('1H', `1H NMR ${h1}`).length).toBeGreaterThan(1);
    expect(said('13C DEPT-135', `13C DEPT-135 ${c13}`)).toEqual([]);
    for (const n of ['1H-13C HSQC', '1H-1H COSY', '1H,13C 2D']) expect(said(n, `${n} ${h1}`), n).toEqual([]);
  });

  it('an ion’s charge typed raised is shown as one typed plain', () => {
    // no source needed: only how the ion is written
    for (const [raised, plain] of [['[M+H]⁺', '[M+H]+'], ['[M+2H]²⁺', '[M+2H]2+'], ['[M-H]⁻', '[M-H]-']]) {
      expect(adductDisplay(raised), raised).toBe(adductDisplay(plain));
      expect(chargeRuns(raised), raised).toEqual(chargeRuns(plain));
    }
  });

  it('a dr with the minor isomer first agrees with the same dr out of 100', () => {
    // no source needed: 14/86 is 1/6.1, and 25/75 is 1/3
    expect([sameDr('1:6', '14:86'), sameDr('14:86', '1:6'), sameDr('1:6', '25:75'), sameDr('1:6', '1:7'), sameDr('6:1', '14:86')]).toEqual([true, true, false, false, false]);
  });

  it('a mention in a value typed for a general procedure is not taken for typed text', () => {
    const runs = fillSentence('Made from {acid}.', { acid: '@{c-1} (1.0 g)' }, {}, undefined, (k) => `src:${k}`);
    const mention = runs.filter((r) => r.ref);
    expect(mention).toHaveLength(1);
    expect(mention[0].src).toBeUndefined();
    expect(runs.some((r) => !r.ref && r.src === 'src:acid')).toBe(true);
  });

  it('a structure that couldn’t be saved leaves another program’s structure file', async () => {
    const { p, c, disk, mol } = await compound(), file = `${c.folder}/${STRUCTURE_FILE}`;
    await disk.writeText(file, mol);
    await p.dropStructure(c, undefined, false);
    expect(await disk.readText(file)).toBe(mol);
  });

  it('a hidden file named in another person’s changes is refused however its path is written', () => {
    for (const path of ['compounds/.git/config', '.history/x.json', 'a/~$notes.docx']) expect(isContent(path.replace(/\//g, '\\')), path).toBe(isContent(path));
    expect(isContent('compounds\\.git\\config')).toBe(false);
    expect(isContent('compounds/c-1/compound.json')).toBe(true);
  });

  it('a change that arrives while the project file is saved is taken at the next look', async () => {
    const { cloud, a, b } = await two();
    await b.set(C2, '83'); await b.live.session.keep();
    b.pc.syncAll();
    await a.set(C, '71');
    const write = a.pc.writeProject.bind(a.pc);
    a.pc.writeProject = async (files, over) => { const s = await write(files, over); for (const p of a.pc.due) if (p.startsWith('changes/')) a.pc.sync(p); return s; };
    await a.live.save();
    a.pc.writeProject = write;
    expect(a.get(C2)).not.toBe('83');
    expect(await a.live.session.isCurrent()).toBe(false);
    await a.live.sync();
    expect([a.get(C), a.get(C2)]).toEqual(['71', '83']);
    settle(cloud);
  });
});
