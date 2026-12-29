// @vitest-environment jsdom
//
// The medium findings of the sweep of the Slides, Canvas, app and other screens (coordinators
// #2619): Copy as SVG, racemic captions, RTF metafile pictures, compound numbers moved by hand,
// drawn groups, generic structures and the R-Group Table with counterions, Map Atoms on a polymer,
// animated paragraphs, reaction SMILES beside a polymer, hidden Word text under a phonetic guide,
// and settings changed in two browser tabs. src/main.ts is too large to run whole, so its own
// parts are read from its source, as the other guards on it are.
//

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ask } from '../src/cli/engine';
import { Doc, type Atom } from '../src/model';
import { ACS_1996 } from '../src/style';
import { addChiralFlag, isChiralFlag, structureFlag } from '../src/chem/chiral-flag';
import { addLookups } from '../src/chem/lookup-smiles';
import { toMolfile } from '../src/chem/molfile';
import { groupOnly, attachmentStart, type DrawnGroup } from '../src/chem/rgroup-draw';
import { rowMolfiles, withGroups } from '../src/chem/rgroup';
import { buildVariant, drawCopies, genericSites, variantMolfile } from '../src/chem/markush';
import { plainMeasure } from '../src/chem/reaction';
import { groupedIons, placeSpecies, saltFragment } from '../src/chem/species';
import { structureDoc } from '../src/sheet/structure-doc';
import { dibInWmf } from '../src/render/wmf-read';
import { followParas, type Anim } from '../src/deck/animation';
import { reactionSmiles } from '../src/chem/reaction-io';
import { acylTransfer } from '../src/morph/condense';
import { MScene, sceneOf } from '../src/morph/scene';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { addNicknames } from '../src/chem/labels';
import { withoutGuides } from '../src/io/phonetic';
import * as st from '../src/settings';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const src = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const main = src('src/main.ts');
/** The body of a function of a file, up to the line that closes it. */
const body = (text: string, head: string, end = '\n}\n'): string => { const i = text.indexOf(head); expect(i, head).toBeGreaterThan(-1); return text.slice(i, text.indexOf(end, i)); };

describe('Copy as SVG', () => {
  it('writes the drawing inside the picture with the stereo labels the picture shows', () => {
    const copy = body(main, 'async function copySvgOfSelection');
    const stereo = copy.indexOf('carryStereo(copy, doc.stereo)'), cdxml = copy.indexOf('writeCdxml(copy');
    // (taken again after the wait for the labels, before the drawing is written into the picture)
    expect(stereo).toBeGreaterThan(copy.indexOf('await drawingSvgToShare'));
    expect(cdxml).toBeGreaterThan(stereo);
    // (and only where the same drawing is still showing, unchanged, with labels of its own)
    expect(copy).toMatch(/if \(copy && doc\.stereo && doc\.contentsKey === was && doc\.version === version\) carryStereo/);
  });
});

/** Alanine drawn with a wedge at (x, 0), and a label under it where one is given. */
function alanine(doc: Doc, x: number, label?: string): number[] {
  const ids: number[] = [];
  const add = (...args: Parameters<Doc['addAtom']>) => { const a = doc.addAtom(...args); ids.push(a.id); return a.id; };
  const c = add(x, 0, 6), acid = add(x + 12.5, 7.2, 6);
  doc.addBond(c, add(x - 12.5, 7.2, 6), 1);
  doc.addBond(c, acid, 1);
  doc.addBond(acid, add(x + 12.5, 21.6, 8), 2);
  doc.addBond(acid, add(x + 25, 0, 8), 1);
  doc.addBond(c, add(x, -14.4, 7), 1, 'wedge');
  if (label) doc.addCaption({ x: x + 6, y: 42, runs: [{ text: label }], justify: 'center' });
  return ids;
}
const analyze = (mols: { molblock: string; map: number[] }[]) => ask<'analyze'>({ type: 'analyze', mols });
/** What the structure of these atoms is looked up by, with the drawing's captions read. */
async function lookup(doc: Doc, atoms: number[]): Promise<string | undefined> {
  const m = toMolfile(doc, atoms), [r] = (await analyze([{ molblock: m.molblock, map: m.map }])).results;
  await addLookups(doc, [{ r, atoms, species: undefined }], [], analyze);
  return r.lookup;
}

describe('a caption that says a compound is racemic', () => {
  it('is not read for a part whose configuration is in a bold bond or in its label', async () => {
    // (an abbreviation someone added, menthyl: (-)-menthol, PubChem CID 1254, has three stereocenters)
    addNicknames({ Mnt: '[C@@H]1C[C@H](C)CC[C@H]1C(C)C' });
    for (const how of ['bold', 'label'] as const) {
      const two = new Doc();
      let ids: number[] = [];
      two.bulk(() => {
        ids = alanine(two, 0, '(\u00b1)');
        const c = two.addAtom(300, 0), o = two.addAtom(300, 14.4, how === 'bold' ? 9 : 8), e = two.addAtom(312.5, -7.2), f = two.addAtom(325, 0), m = two.addAtom(287.5, -7.2, 6, how === 'label' ? { label: 'Mnt' } : {});
        ids.push(c.id, o.id, e.id, f.id, m.id);
        two.addBond(c.id, o.id, 1, how === 'bold' ? 'bold' : 'solid'); two.addBond(c.id, e.id); two.addBond(e.id, f.id);
        if (how === 'bold') two.addBond(c.id, m.id); else two.addBond(o.id, m.id);
      });
      expect((await lookup(two, ids)) ?? '', how).not.toMatch(/&1:/);
    }
  }, 60_000);
  it('is read for the salt it names, and not where another part shows a configuration of its own', async () => {
    // alanine has one stereocenter (L-alanine, PubChem CID 5950, "Defined Atom Stereocenter Count" 1, read 2026-11-30)
    const one = new Doc();
    let said: number[] = [];
    one.bulk(() => { said = alanine(one, 0, '(\u00b1)'); });
    expect(await lookup(one, said)).toMatch(/\|&1:\d/);
    // the same label under a salt of it: a chloride says nothing about stereochemistry, so the group still stands
    const salt = new Doc();
    let withIon: number[] = [];
    salt.bulk(() => { withIon = alanine(salt, 0, '(\u00b1)'); withIon.push(salt.addAtom(60, 0, 17, { charge: -1 }).id); });
    expect(await lookup(salt, withIon)).toMatch(/\|&1:\d/);
    // but another compound beside it that shows a configuration of its own is not spoken for by that label
    const two = new Doc();
    let labeled: number[] = [], other: number[] = [];
    two.bulk(() => { labeled = alanine(two, 0, '(\u00b1)'); other = alanine(two, 300); });
    expect((await lookup(two, [...labeled, ...other])) ?? '').not.toMatch(/&1:/);
  }, 60_000);
});

/** A metafile record: its size in words, its function, and its bytes after that. */
const record = (fn: number, rest: number[] = []): number[] => {
  const words = 3 + Math.ceil(rest.length / 2);
  return [words & 255, words >> 8, 0, 0, fn & 255, fn >> 8, ...rest];
};
/** A metafile of these records, with the 18-byte header before them. */
const wmf = (records: number[][]): Uint8Array => {
  const head = [1, 0, 9, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  return new Uint8Array([...head, ...records.flat()]);
};

describe('an RTF file with a cut-short metafile picture', () => {
  it('is read, with the picture left out, instead of throwing', () => {
    // a 6-byte StretchDIBits record at the end of the file: nothing of it but its size and its function is there
    const cut = wmf([record(0x0f43)]);
    expect(() => dibInWmf(cut)).not.toThrow();
    expect(dibInWmf(cut)).toBeNull();
    // (and one with the end record after it, which is as far as the file is read)
    expect(() => dibInWmf(wmf([record(0x0f43), record(0)]))).not.toThrow();
  });
});

describe('metafile pictures in one RTF file', () => {
  it('are unpacked within one budget for the file, which says when one was too large', () => {
    const rtf = src('src/io/rtf.ts');
    // (one budget on the reader itself, shared by its pictures, and lowered by what each one takes)
    expect(rtf).toMatch(/private wmfBudget = unpackBudget\(MOST_UNPACKED_IN_ALL\)/);
    expect(rtf).toMatch(/this\.wmfBudget\.left -= pixels \* 6/);
    expect(rtf).toMatch(/this\.warnings\.add\(WMF_LARGE_NOTE\)/);
    // the reader's side of it: a picture larger than what is left is refused, and said to be
    let told = 0, spent = 0;
    // one 4,000 by 4,000 picture drawn whole (SRCCOPY), where only four pixels are left
    const SIDE = [0xa0, 0x0f];
    const one = (pixels: number[]) => wmf([record(0x0f43, [
      0, 0, 0xcc, 0, 0, 0, ...SIDE, ...SIDE, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0,
      12, 0, 0, 0, ...SIDE, ...SIDE, 1, 0, 24, 0, ...pixels,
    ]), record(0)]);
    expect(dibInWmf(one([0, 0, 0, 0]), 4, (px) => { spent += px; }, () => { told++; })).toBeNull();
    expect(told).toBe(1);
    expect(spent).toBe(0);
    // the same picture where there is room: what it takes is counted against the budget
    expect(dibInWmf(one([0, 0, 0, 0]), 50e6, (px) => { spent += px; }, () => { told++; })).not.toBeNull();
    expect(spent).toBe(4000 * 4000);
    expect(told).toBe(1);
    // (a width below zero, which a BITMAPINFOHEADER can state, is no picture, and gives no pixels back)
    const wide = [0x18, 0xfc], negative = wmf([record(0x0f43, [
      0, 0, 0xcc, 0, 0, 0, ...SIDE, ...wide, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0,
      40, 0, 0, 0, 0x18, 0xfc, 0xff, 0xff, 0xa0, 0x0f, 0, 0, 1, 0, 24, 0, ...Array<number>(24).fill(0),
    ]), record(0)]);
    expect(dibInWmf(negative, 50e6, (px) => { spent += px; })).toBeNull();
    expect(spent).toBe(4000 * 4000);
  });
});

describe('a compound number moved by hand', () => {
  it('stays where it was put when its species is redrawn after atoms are deleted', () => {
    const live = body(src('src/design/energy.ts'), 'function liveText(');
    // (found by what it says, where one text of the diagram says that and nothing else does)
    expect(live).toMatch(/texts\.filter\(\(x\) => !taken\?\.has\(x\) && plainText\(x\.runs\) === plainText\(t\.runs\)\)/);
    expect(live).toMatch(/same\.length === 1 \? same\[0\] : undefined/);
  });
});

/** A group drawn from an attachment point, `draw` adding to its first atom. */
function drawnGroup(draw: (d: Doc, first: Atom) => void, flag?: 'Racemic'): DrawnGroup {
  const d = structureDoc(attachmentStart(ACS_1996), ACS_1996);
  const first = [...d.atoms.values()].find((a) => !a.attach)!;
  d.edit('draw', () => {
    draw(d, first);
    if (flag) addChiralFlag(d, [...d.atoms.keys()].filter((id) => !d.atoms.get(id)!.attach), flag);
  });
  return { drawing: groupOnly(d.contents()) };
}

/** A benzene ring with these labels round it. */
function core(at: Record<number, string>): { doc: Doc; ids: number[] } {
  const doc = new Doc(), L = doc.style.bondLength;
  doc.edit('core', () => {
    const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
    ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2));
    for (const [i, label] of Object.entries(at)) doc.addBond(ring[+i], doc.addAtom(Math.cos((+i * Math.PI) / 3) * 2 * L, Math.sin((+i * Math.PI) / 3) * 2 * L, 6, { label }).id);
  });
  return { doc, ids: [...doc.atoms.keys()] };
}

describe('a group drawn for an R group', () => {
  const racemicGroup = () => drawnGroup((d, c1) => {
    const L = d.style.bondLength;
    const c2 = d.addAtom(c1.x + L, c1.y, 6).id, o = d.addAtom(c1.x + L, c1.y - L, 8).id;
    d.addBond(c1.id, c2, 1, 'wedge');
    d.addBond(c2, o, 1);
    d.addBond(c2, d.addAtom(c1.x + 2 * L, c1.y, 6).id, 1);
  }, 'Racemic');

  it('keeps the flag drawn beside it, and gives it to the compound it is put into', () => {
    const g = racemicGroup();
    expect(g.drawing.shapes.filter(isChiralFlag).length).toBe(1);
    // (and nothing else of what was drawn beside the group)
    expect(g.drawing.captions.length).toBe(0);
    // the table's own way of putting a group on a core: a core with no configuration of its own
    const { doc, ids } = core({ 0: 'R1' });
    const made = withGroups(doc, ids, { R1: g });
    expect(structureFlag(made, made.atoms.keys())?.symbol).toBe('Racemic');
    expect(variantMolfile(made).molblock).toMatch(/STERAC1/);
    // and the copies Expand Generic Structure draws are drawn with it
    const sites = genericSites(doc, ids, true);
    const v = buildVariant(doc, ids, sites, [{ drawing: g.drawing }]);
    const out = new Doc();
    out.edit('copies', () => drawCopies(out, [], [v], { right: 0, top: 0 }, () => plainMeasure(out)));
    expect([...out.shapes.values()].filter(isChiralFlag).map((x) => x.symbol)).toEqual(['Racemic']);
  });

  it('leaves a core that shows a configuration of its own saying what it said', () => {
    const { doc, ids } = core({ 0: 'R1' });
    // a wedge on the core itself: the group's flag would speak for its center too
    doc.edit('wedge', () => {
      const ring = [...doc.atoms.values()].find((a) => !a.label)!;
      doc.addBond(ring.id, doc.addAtom(ring.x, ring.y + doc.style.bondLength, 8).id, 1, 'wedge');
    });
    const made = withGroups(doc, [...doc.atoms.keys()], { R1: racemicGroup() });
    expect(structureFlag(made, made.atoms.keys())).toBeUndefined();
  });
});

describe('the chiral flags of a core and of the groups drawn for it', () => {
  type Flag = 'Racemic' | 'Absolute' | 'Relative';
  /** CH(OH)(CH3) by its carbon, the OH on a wedge; `on`: the wedge on the bond it is joined by instead. */
  const hydroxyethyl = (flag?: Flag, on = false): DrawnGroup => {
    const d = structureDoc(attachmentStart(ACS_1996), ACS_1996), L = d.style.bondLength;
    const c = [...d.atoms.values()].find((a) => !a.attach)!, point = [...d.atoms.values()].find((a) => a.attach)!;
    d.edit('draw', () => {
      const o = d.addAtom(c.x + L * 0.5, c.y - L * 0.87, 8), m = d.addAtom(c.x + L * 0.5, c.y + L * 0.87, 6);
      if (on) { const b = [...d.bonds.values()][0]; d.removeBond(b.id); d.addBond(c.id, point.id, 1, 'wedge'); }
      d.addBond(c.id, o.id, 1, on ? 'solid' : 'wedge'); d.addBond(c.id, m.id, 1);
      if (flag) addChiralFlag(d, [c.id, o.id, m.id], flag);
    });
    return { drawing: groupOnly(d.contents()) };
  };
  const said = (d: Doc) => ({ flags: [...d.shapes.values()].filter(isChiralFlag).map((x) => x.symbol).sort(), marks: [...d.atoms.values()].flatMap((a) => (a.enhStereo ? [`${a.enhStereo.type}${a.enhStereo.group ?? ''}`] : [])).sort() });
  /** The compound by the R-Group Table and by Expand Generic Structure. */
  const both = (doc: Doc, groups: Record<string, DrawnGroup>) => {
    const ids = [...doc.atoms.keys()], sites = genericSites(doc, ids, true);
    const v = buildVariant(doc, ids, sites, sites.map((s) => (s.kind === 'rgroup' ? groups[s.label] : '')));
    const out = structureDoc(doc.contents(), doc.style), before = new Set([...out.shapes.keys(), ...out.atoms.keys()]);
    out.edit('copies', () => drawCopies(out, out.atoms.keys(), [v], { right: 0, top: 0 }, () => plainMeasure(out)));
    const copy = said(out), source = said(structureDoc(doc.contents(), doc.style));
    void before;
    return [said(withGroups(doc, ids, groups)), { flags: copy.flags.slice(source.flags.length ? 1 : 0), marks: copy.marks }];
  };

  it('are the same whichever group is put on first', () => {
    // an AND group and centers known to be absolute in one compound: each marked as it was drawn (BIOVIA CTfile Formats, Enhanced Stereochemistry)
    const [r1, r2] = [hydroxyethyl('Absolute'), hydroxyethyl('Racemic')];
    for (const got of [...both(core({ 0: 'R1', 3: 'R2' }).doc, { R1: r1, R2: r2 }), ...both(core({ 0: 'R1', 3: 'R2' }).doc, { R1: r2, R2: r1 })]) expect(got).toEqual({ flags: [], marks: ['abs', 'and1'] });
    // two racemic groups are racemic each by itself, and a group with no flag has nothing said of it
    for (const got of both(core({ 0: 'R1', 3: 'R2' }).doc, { R1: r2, R2: r2 })) expect(got).toEqual({ flags: [], marks: ['and1', 'and2'] });
    for (const got of both(core({ 0: 'R1', 3: 'R2' }).doc, { R1: r2, R2: hydroxyethyl() })) expect(got).toEqual({ flags: [], marks: ['and1'] });
    // both absolute is an absolute compound
    for (const got of both(core({ 0: 'R1', 3: 'R2' }).doc, { R1: r1, R2: r1 })) expect(got).toEqual({ flags: ['Absolute'], marks: [] });
  });

  it('keep the flag of a group whose wedge is on the bond it is joined by', () => {
    for (const got of both(core({ 0: 'R1' }).doc, { R1: hydroxyethyl('Racemic', true) })) expect(got).toEqual({ flags: ['Racemic'], marks: [] });
  });

  /** A tetrahydrofuran with R1 on a carbon by a bond drawn `display`. */
  const oxolane = (display: 'bold' | 'dash' | 'wedge', flag?: Flag): Doc => {
    const d = new Doc(), L = d.style.bondLength;
    d.edit('core', () => {
      const ring = [8, 6, 6, 6, 6].map((z, i) => d.addAtom(Math.cos((i * 2 * Math.PI) / 5) * L * 0.85, Math.sin((i * 2 * Math.PI) / 5) * L * 0.85, z).id);
      ring.forEach((a, i) => d.addBond(a, ring[(i + 1) % 5], 1));
      const p = d.atoms.get(ring[2])!, k = 2.18;
      d.addBond(ring[2], d.addAtom(p.x * k, p.y * k, 6, { label: 'Me' }).id, 1, display);
      const q = d.atoms.get(ring[4])!;
      d.addBond(ring[4], d.addAtom(q.x * k, q.y * k, 6, { label: 'R1' }).id, 1);
      if (flag) addChiralFlag(d, [...d.atoms.keys()], flag);
    });
    return d;
  };
  it('never speak for a core with a configuration of its own, a bold or a dashed bond\'s too', () => {
    for (const display of ['wedge', 'bold', 'dash'] as const) for (const got of both(oxolane(display), { R1: hydroxyethyl('Racemic') })) expect(got, display).toEqual({ flags: [], marks: ['and1'] });
  });
  it('stay with the core that has one, the group\'s centers marked where it says otherwise', () => {
    for (const got of both(oxolane('wedge', 'Racemic'), { R1: hydroxyethyl('Absolute') })) expect(got).toEqual({ flags: ['Racemic'], marks: ['abs'] });
    for (const got of both(oxolane('wedge', 'Absolute'), { R1: hydroxyethyl('Absolute') })) expect(got).toEqual({ flags: ['Absolute'], marks: [] });
  });
  it('stay each with its own ion of a salt', () => {
    const d = oxolane('wedge', 'Racemic');
    let anion: number[] = [];
    d.edit('ion', () => {
      const c = d.addAtom(80, 20), o = d.addAtom(80, 34, 8, { charge: -1 }), m = d.addAtom(68, 13), n = d.addAtom(92, 13, 9);
      d.addBond(c.id, n.id, 1, 'wedge'); d.addBond(c.id, o.id); d.addBond(c.id, m.id);
      anion = [c.id, o.id, m.id, n.id];
      addChiralFlag(d, anion, 'Absolute');
    });
    const ids = [...d.atoms.keys()], v = buildVariant(d, ids, genericSites(d, ids, true), ['Et']);
    let made: number[][] = [];
    d.edit('copies', () => { made = drawCopies(d, ids, [v], { right: 120, top: 0 }, () => plainMeasure(d)); });
    const f = made[0].find((id) => d.atoms.get(id)!.z === 9)!, me = made[0].find((id) => d.atoms.get(id)!.label === 'Me')!;
    expect([structureFlag(d, [f])?.symbol, structureFlag(d, [me])?.symbol]).toEqual(['Absolute', 'Racemic']);
    expect([...d.shapes.values()].filter(isChiralFlag)).toHaveLength(4);
  });
  it('leave out one that is hidden', () => {
    const d = structureDoc(attachmentStart(ACS_1996), ACS_1996);
    d.edit('flag', () => { const f = addChiralFlag(d, [...d.atoms.keys()], 'Absolute')!; d.updateShape(f, { hidden: true }); });
    expect(groupOnly(d.contents()).shapes).toEqual([]);
  });
});

describe('a counterion typed as text beside a structure with R groups', () => {
  /** A trimethylammonium with R1 on it and BF4− typed beside it, grouped. */
  const salt = () => {
    const doc = new Doc();
    doc.edit('salt', () => {
      const n = doc.addAtom(0, 0, 7, { charge: 1, grp: 1 }).id;
      for (let k = 0; k < 3; k++) doc.addBond(n, doc.addAtom(14 * Math.cos(k), 14 * Math.sin(k), 6, { grp: 1 }).id, 1);
      doc.addBond(n, doc.addAtom(0, -14, 6, { label: 'R1', grp: 1 }).id, 1);
      doc.addCaption({ x: 40, y: 0, runs: [{ text: 'BF4−' }], justify: 'left', grp: 1 });
    });
    return doc;
  };
  it('is in each row\'s compound and beside each copy, grouped with it', () => {
    const doc = salt(), ids = [...doc.atoms.keys()], m = plainMeasure(doc), ions = groupedIons(doc, ids, m);
    expect(ions).toHaveLength(1);
    const row = rowMolfiles(doc, ids, ['R1'], [{ values: ['Me'] }], placeSpecies(doc, ions, m))[0]!;
    expect(row.molblock).toMatch(/ B /);
    const sites = genericSites(doc, ids, true), vs = ['Me', 'Et'].map((x) => buildVariant(doc, ids, sites, [x]));
    let made: number[][] = [];
    doc.edit('copies', () => { made = drawCopies(doc, ids, vs, { right: 60, top: 0 }, () => plainMeasure(doc), undefined, ions); });
    for (const atoms of made) expect(groupedIons(doc, atoms, m).map((c) => c.runs[0].text)).toEqual(['BF4−']);
    expect(new Set([...doc.captions.values()].map((c) => c.grp)).size).toBe(3);
    // (and both commands take the typed ones with the drawn ones)
    expect(body(main, 'async function expandGeneric')).toMatch(/ions = typedIonsOf\(root, ids\)/);
    expect(body(main, '  const massesOf =', '\n  };\n')).toMatch(/typedIonsOf\(root, ids\)/);
  });
});

describe('Expand Generic Structure and the R-Group Table', () => {
  it('start from the structure with the counterions grouped with it', () => {
    const held = body(main, 'function withGroupedIons(');
    expect(held).toMatch(/groupedIonFragments\(doc, held\)/);
    // both commands start from it, so a salt is one compound in each
    expect(body(main, 'async function expandGeneric')).toMatch(/const ids = withGroupedIons\(root\)/);
    expect(body(main, 'async function rGroupTable')).toMatch(/const ids = withGroupedIons\(root\)/);
    // (the formulas and masses are of those same atoms)
    expect(body(main, '  const massesOf =', '\n  };\n')).toMatch(/rowMolfiles\(doc, ids,/);
  });

  it('draw each copy of a salt as a salt, its counterion grouped with it', () => {
    // a quaternary ammonium cation with R1 on it, and a bromide grouped with it
    const doc = new Doc();
    let ids: number[] = [], ion = 0;
    doc.edit('salt', () => {
      const n = doc.addAtom(0, 0, 7, { charge: 1, grp: 1 }).id;
      ids = [n];
      for (let k = 0; k < 3; k++) ids.push(doc.addAtom(14 * Math.cos(k), 14 * Math.sin(k), 6, { grp: 1 }).id);
      for (const x of ids.slice(1)) doc.addBond(n, x, 1);
      const r = doc.addAtom(0, -14, 6, { label: 'R1', grp: 1 }).id;
      doc.addBond(n, r, 1);
      ids.push(r);
      ion = doc.addAtom(60, 0, 35, { charge: -1, grp: 1 }).id;
      ids.push(ion);
    });
    const sites = genericSites(doc, ids, true);
    const v = buildVariant(doc, ids, sites, ['Et']);
    const out = new Doc();
    let made: number[][] = [];
    out.edit('copies', () => { made = drawCopies(out, [], [v], { right: 0, top: 0 }, () => plainMeasure(out)); });
    const copied = made[0].map((id) => out.atoms.get(id)!);
    const bromide = copied.find((a) => a.z === 35)!;
    const nitrogen = copied.find((a) => a.z === 7)!;
    expect(bromide.grp).toBeDefined();
    expect(bromide.grp).toBe(nitrogen.grp);
    // (so the copy is read as the salt, not as a cation with a loose ion beside it)
    expect(saltFragment(out, nitrogen.id).has(bromide.id)).toBe(true);
  });
});

describe('Map Atoms', () => {
  it('leaves a polymer to the plain search instead of filling the memory', () => {
    // CH3-[C(=O)-O-CH2]n-CH3 and its product the same but for the last group: a chain with a leaving group on every unit
    const chain = (n: number, end: number): MScene => {
      const d = new Doc();
      d.bulk(() => {
        let last = d.addAtom(0, 0).id;
        const next = (z: number) => { const a = d.addAtom(d.atoms.size * 12, 0, z).id; d.addBond(last, a); last = a; };
        for (let k = 0; k < n; k++) { next(6); d.addBond(last, d.addAtom(d.atoms.size * 12, 12, 8).id, 2); next(8); next(6); }
        next(end);
      });
      return withMeasure((t, size) => arialWidth(t, size), () => sceneOf(d, d.atoms.keys(), new Renderer(noCanvas, noCanvas)));
    };
    const A = chain(720, 17), B = chain(720, 8), side = vi.spyOn(MScene.prototype, 'nbr', 'get');
    try {
      expect(acylTransfer(A, B, new Map())).toBeNull();
      // (each atom gone through asks for its neighbors: all the walks together are cut short, where one for every leaving group is 2 million)
      expect(side.mock.calls.length).toBeLessThan(1_300_000);
    } finally { side.mockRestore(); }
    // (nor is a lopsided pair searched, however small the product of the two)
    const map = src('src/morph/atom-map.ts');
    expect(map).toMatch(/const large = A\.nodes\.size \* B\.nodes\.size > MADE_LIMIT \|\| Math\.max\(A\.nodes\.size, B\.nodes\.size\) > MADE_SIDE;/);
    expect(map).toMatch(/\|\| large \? null : acylTransfer/);
    // (nor are its cis and trans forms told apart)
    expect(map).toMatch(/const own = large \|\| [^?]+ \? mapped : isomersApart/);
  });
});

/** An animation of one paragraph of a text box. */
const para = (id: number, p: number, start: Anim['start'] = 'click'): Anim =>
  ({ target: { kind: 'caption', id, para: p }, effect: 'appear', start, dur: 0, delay: 0 });

describe('the paragraphs of an animated text box', () => {
  it('keep their animations when the text they are replaced by starts with blank lines', () => {
    const anims = [para(1, 0), para(1, 1)];
    const out = followParas(anims, () => ({ was: ['alpha', 'beta'], now: ['', '', 'new'] }));
    expect(out.filter((a) => a.target.id === 1).length).toBeGreaterThan(0);
    expect(out.some((a) => a.target.para === 2)).toBe(true);
  });
});

describe('Copy As Reaction SMILES', () => {
  it('keeps a stereo group shared by two compounds beside a polymer numbered on its own', () => {
    const shared = reactionSmiles({
      reactants: [{ smiles: 'C[C@H](N)C(=O)O |&1:1|' }, { smiles: 'C[C@H](O)C |&1:1|' }],
      agents: [],
      products: [{ smiles: 'CC |&1:0,Sg:n:0,1:n:ht|', own: true }],
    }, true);
    // the two compounds' &1 is one group, counted across the reaction; the polymer's own is another
    expect(shared).toBe('C[C@H](N)C(=O)O.C[C@H](O)C>>CC |&1:1,7,&2:10,Sg:n:10,11:n:ht|');
  });
});

/** A Word part: a run of hidden text with a phonetic guide over it. */
function hiddenGuide(looks: number): Document {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const pad = Array.from({ length: looks }, (_, i) => `<w:rStyle w:val="s${i}"/>`).join('');
  return new DOMParser().parseFromString(
    `<w:p xmlns:w="${W}"><w:r><w:rPr><w:vanish/>${pad}</w:rPr><w:ruby><w:rt><w:r><w:t>guide</w:t></w:r></w:rt>`
    + '<w:rubyBase><w:r><w:t>SECRET</w:t></w:r></w:rubyBase></w:ruby></w:r></w:p>', 'application/xml');
}

describe('Word text hidden under a phonetic guide', () => {
  it('stays hidden when the file holds more looks than are copied whole', () => {
    const roomy = hiddenGuide(2);
    expect(withoutGuides(roomy)).toBe(true);
    expect(roomy.getElementsByTagNameNS('*', 'vanish').length).toBe(1);
    // the same text where there is no room left for the look: it is hidden all the same
    const full = hiddenGuide(8);
    expect(withoutGuides(full, 3)).toBe(true);
    const runs = Array.from(full.getElementsByTagNameNS('*', 'r')).filter((r) => r.getElementsByTagNameNS('*', 't').length);
    const base = runs.find((r) => r.textContent === 'SECRET')!;
    expect(base.getElementsByTagNameNS('*', 'vanish').length).toBe(1);
    // (what is kept past the budget is the hiding alone, not the rest of the look)
    expect(base.getElementsByTagNameNS('*', 'rStyle').length).toBe(0);
  });
});

type Tab = { s: st.Settings; m: typeof st; save: (more: Partial<st.Settings>) => Promise<void> };
const copies: (typeof st)[] = [];
beforeAll(async () => { for (let k = 0; k < 2; k++) { vi.resetModules(); copies.push(await import('../src/settings')); } }, 60_000);
async function tab(m: typeof st): Promise<Tab> {
  const t: Tab = { s: await m.loadSettings(), m, save: async (more) => { t.s = { ...t.s, ...more }; m.saveSettings(t.s); await m.flushSettings(); } };
  m.settingsInUse?.(t.s);
  return t;
}
const KEY = 'chem-illustrator.settings';
const stored = () => st.parseSettings(localStorage.getItem(KEY));

describe('settings changed in two browser tabs', () => {
  beforeEach(() => localStorage.clear());
  it('never mix one tab\u2019s assistant service with the other\u2019s choice of what is sent to it', async () => {
    const [a, b] = [await tab(copies[0]), await tab(copies[1])];
    // one tab picks a service in the cloud
    await a.save({ ai: { ...a.s.ai, provider: 'anthropic', localOnly: false } });
    // the other, still showing a model on this computer, says to send the whole document
    await b.save({ ai: { ...b.s.ai, sendDocument: true } });
    const ai = stored().ai;
    expect(ai.sendDocument).toBe(true);
    // what is sent goes with the service it was chosen for: this tab's, not the other's
    expect(ai.provider).toBe(b.s.ai.provider);
    // the other way round, a tab that said to keep everything on this computer is not undone by one that didn't
    localStorage.clear();
    const [c, d] = [await tab(copies[0]), await tab(copies[1])];
    await c.save({ ai: { ...c.s.ai, localOnly: true } });
    await d.save({ ai: { ...d.s.ai, sendDocument: true } });
    expect(stored().ai.localOnly).toBe(true);
  }, 60_000);
});
