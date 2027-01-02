// @vitest-environment jsdom
// App-shell fixes from an outside review (read, not run): each was checked against the code
// first. main.ts runs the whole app when imported, so its functions are taken from its source and
// run with what they use from the rest of the app passed in (the pattern of
// triage-app-shell.test.ts); the pure pieces are tested as they are. Each test fails on the code
// the review found.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc, type Caption } from '../src/model';
import { drawnOutMolfile, toMolfile } from '../src/chem/molfile';
import { POLYMER_NAME, REPEAT_LEFT_NAME, repeatGroups } from '../src/chem/polymer';
import { bracketsAround } from '../src/objects';
import { descriptorSig, nameSig, weighInputs } from '../src/editor/attached';
import { captionReading, placeSpecies } from '../src/chem/species';
import { textRuns } from '../src/chem/arrow-text';
import { patternIds } from '../src/si/compound-ids';
import { INDEX_VERSION, indexText, parseIndex } from '../src/library/file-index';
import { plainMeasure, setRoleLimits } from '../src/chem/reaction';
import { moveStructure } from '../src/chem/move-structure';
import { StepCache } from '../src/chem/step-cache';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { emptyLibrary, libraryText, parseLibrary } from '../src/library/library';
import { parseIdStart, planNumbers } from '../src/chem/compound-numbers';
import { addChiralFlag, flagOwners, isChiralFlag } from '../src/chem/chiral-flag';
import { genericNamesOf } from '../src/chem/markush';
import { readSdRecords } from '../src/io/sheet-files';
import { copiedDrawing } from '../src/io/clipboard';
import { foundInContents, libraryPart, repeatsDrawnOut, saltMolfile, structuresIn, withSalts } from '../src/library/structures';
import { pdfPageStandIns, type PdfPageReader } from '../src/render/pdf-page';
import { applyAtomMap } from '../src/morph/atom-map';
import { isReactionSmiles, isRxn, parseRxn, reactionFileGroups, reactionSmiles, rxnBlock, splitReactionSmiles } from '../src/chem/reaction-io';
import { addMolfile, addQueryCounts, countQueries, keptMolfileDoc, molNoteSentences, queryNotes, readMolfile } from '../src/io/chem-formats';
import { batchSummary } from '../src/io/batch-convert';
import { is3D } from '../src/io/molfile-3d';
import { sharedStereoGroups } from '../src/io/ole-kept';
import { addMolfileRow, pastedRecords, pastedRecordsNote } from '../src/io/sd-paste';
import { atomsBox } from '../src/editor/arrange';
import { newArrowSizes } from '../src/style';
import { chartTab, type ChartChoice } from '../src/ui/newman-chart-tab';
import { polymersInOneUnit } from '../src/chem/polymer-smiles';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');

/** The text of a top-level function of main.ts (from `start`) to its closing brace. */
function body(start: string): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
}
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const L = 14.4;

/** Ethanol, CH3CH2OH, drawn as its three heavy atoms. */
function ethanol(): { doc: Doc; o: number; frag: Set<number> } {
  const doc = new Doc();
  const o = doc.edit('ethanol', () => {
    const c1 = doc.addAtom(0, 0, 6), c2 = doc.addAtom(L, -L / 2, 6), o = doc.addAtom(2 * L, 0, 8);
    doc.addBond(c1.id, c2.id, 1);
    doc.addBond(c2.id, o.id, 1);
    return o.id;
  });
  return { doc, o, frag: doc.fragmentOf(o) };
}

describe('Structure to Name gives no name to a structure edited while it was named', () => {
  const src = body('async function structureToName(');
  const run = (edit: boolean | ((doc: Doc) => void), drawn = ethanol()) => {
    const { doc, o, frag } = drawn;
    const flashes: string[] = [];
    const structureToName = runnable<() => Promise<void>>(src, 'structureToName', {
      chosenStructures: () => [frag], WHY: { name: 'Select a structure.' }, flash: (m: string) => flashes.push(m),
      chem: { ready: true, molToSmiles: async () => 'CCO' }, toMolfile, drawnOutMolfile, REPEAT_LEFT_NAME, POLYMER_NAME, sameDrawing: () => ({ left: () => false }),
      namer: { ready: true }, scheduleAnalysis: () => {}, nameSig, repeatGroups, doc,
      // the oxygen made a nitrogen while the namer runs (the atom ids stay the same)
      nameOf: async () => {
        if (edit === true) doc.edit('N', () => doc.updateAtom(o, { z: 7 }));
        else if (edit) edit(doc);
        return { kind: 'found', name: 'ethanol' };
      },
      editor: { measure: () => plainMeasure(doc), changed: () => {} },
      lookCaption: () => ({ x: 0, y: 0, runs: textRuns('ethanol'), justify: 'left' }), nameRuns: () => [], placeAttached: () => {},
      weighInputs, placeSpecies,
    });
    return { doc, flashes, go: structureToName };
  };
  it('names the structure that was read', async () => {
    const r = run(false);
    await r.go();
    expect(r.doc.captions.size).toBe(1);
  });
  it('an element changed while the namer runs: no name is added', async () => {
    const r = run(true);
    await r.go();
    expect(r.doc.captions.size).toBe(0);
    expect(r.flashes.join(' ')).toMatch(/changed while it was being named/);
  });
  it('a methyl moved along the chain while the namer runs: no name is added', async () => {
    // 2-methylpentane made 3-methylpentane: the same atoms, elements and bond orders (C6H14 both)
    const doc = new Doc();
    const { chain, me, bond } = doc.edit('2-methylpentane', () => {
      const chain = [0, 1, 2, 3, 4].map((i) => doc.addAtom(i * L, i % 2 ? -L / 2 : 0, 6).id);
      for (let i = 1; i < 5; i++) doc.addBond(chain[i - 1], chain[i], 1);
      const me = doc.addAtom(L, -1.5 * L, 6).id;
      return { chain, me, bond: doc.addBond(chain[1], me, 1).id };
    });
    const r = run((d) => d.edit('move', () => { d.removeBond(bond); d.addBond(chain[2], me, 1); }), { doc, o: me, frag: doc.fragmentOf(me) });
    await r.go();
    expect(r.doc.captions.size).toBe(0);
  });
  // (outside review of #1243)
  it('a repeat group count changed while the namer runs: no name is added', async () => {
    // CH3–[CH2]4–CH3 (hexane) made CH3–[CH2]6–CH3 (octane): the same atoms and bonds
    const doc = new Doc();
    const { mid, label } = doc.edit('hexane', () => {
      const chain = [0, 1, 2].map((i) => doc.addAtom(i * L, i % 2 ? -L / 2 : 0, 6).id);
      for (let i = 1; i < 3; i++) doc.addBond(chain[i - 1], chain[i], 1);
      const [l, r] = bracketsAround({ x1: L * 0.5, y1: -L, x2: L * 1.5, y2: L * 0.5 }, 'square');
      doc.addShape(l);
      return { mid: chain[1], label: doc.addShape({ ...r, repeat: '4' }).id };
    });
    expect(repeatGroups(doc).map((g) => g.inner.length)).toEqual([1]);
    const r = run((d) => d.edit('count', () => d.updateShape(label, { repeat: '6' })), { doc, o: mid, frag: doc.fragmentOf(mid) });
    await r.go();
    expect(r.doc.captions.size).toBe(0);
  });
});

describe('a torsion scan is kept under the energy method it was asked with', () => {
  it('switching from the 3-D engine to MMFF during a scan leaves the first scan asked for the engine', async () => {
    const page = document.createElement('div');
    document.body.append(page);
    const asked: ChartChoice[] = [];
    let finish: (v: unknown) => void = () => {};
    chartTab(page, {
      pairs: async () => [{ label: 'CH3 (front) and CH3 (back)', a: 0, d: 3 }],
      scan: (_rev, c) => { asked.push(c); return new Promise((r) => { finish = r; }); },
      paint: () => {}, copy: () => {},
    }, { step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: true, method: 'engine', layout: 'rows' }, () => false, () => {}).open();
    await tick(); await tick();
    expect(asked).toHaveLength(1);
    const method = page.querySelector<HTMLSelectElement>('select[name=cmethod]')!;
    method.value = 'mmff';
    method.dispatchEvent(new Event('change'));
    await tick(); await tick();
    finish({});
    expect(asked).toHaveLength(2);
    expect(asked[0].method).toBe('engine');
    expect(asked[1].method).toBe('mmff');
  });
  it('goes back to MMFF94s+ when the engine can\'t give the energies, and says why', async () => {
    const page = document.createElement('div');
    document.body.append(page);
    const asked: string[] = [];
    chartTab(page, {
      pairs: async () => [{ label: 'CH3 (front) and CH3 (back)', a: 0, d: 3 }],
      scan: async (_rev, c) => { asked.push(c.method); if (c.method === 'engine') throw new Error('The 3-D engine can’t give energies for this structure: it takes a total charge of −1, 0 or +1 only.'); return {}; },
      paint: () => {}, copy: () => {},
    }, { step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: true, method: 'engine', layout: 'rows' }, () => false, () => {}).open();
    for (let i = 0; i < 6; i++) await tick();
    expect(asked).toEqual(['engine', 'mmff']);
    expect(page.querySelector<HTMLSelectElement>('select[name=cmethod]')!.value).toBe('mmff');
    expect(page.querySelector('.np-chart-status')!.textContent).toMatch(/only\. Using the force field scan instead\.$/);
  });
  it('does not go back to MMFF94s+ when the MMFF94s+ scan under the engine failed', async () => {
    const page = document.createElement('div');
    document.body.append(page);
    const asked: string[] = [];
    chartTab(page, {
      pairs: async () => [{ label: 'CH3 (front) and CH3 (back)', a: 0, d: 3 }],
      scan: async (_rev, c) => { asked.push(c.method); throw Object.assign(new Error('The 3-D model could not be built.'), { stage: 'mmff' }); },
      paint: () => {}, copy: () => {},
    }, { step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: true, method: 'engine', layout: 'rows' }, () => false, () => {}).open();
    for (let i = 0; i < 6; i++) await tick();
    expect(asked).toEqual(['engine']);
  });
  it('a Newman projection recalculated with the engine goes back to MMFF94s+ when the engine can\'t take the structure', () => {
    // (redoNewman runs inside main.ts, which runs the whole app when imported: its text is read here)
    const s = main.slice(main.indexOf('async function redoNewman('), main.indexOf('\n}\n', main.indexOf('async function redoNewman(')));
    expect(s).toMatch(/if \(method !== 'engine' \|\| .*'stopped' \|\| .*stage === 'mmff'\) throw e;\s*method = 'mmff';/);
    expect(s).toContain('was recalculated with ${used}');
  });
  it('going back to MMFF94s+ after the engine failed reuses the force field scan, and the engine\'s cautions go with its energies', () => {
    const s = main.slice(main.indexOf('    scan(rev: boolean,'), main.indexOf('    /** Each end named by its group'));
    expect(s).toContain('const rawKey = `${rev}|${c.a}|${c.d}|${c.step}`;');
    expect(s).toContain('await rawScans.get(rawKey,');
    expect(s).not.toMatch(/const r = await model3d\.scan\(/);
    expect(s).toMatch(/const caution = engineCaution\(m\);\s*if \(caution\) ran\.caution = caution;/);
  });
  it('the Newman list says how many force field conformers the engine left out', () => {
    const s = main.slice(main.indexOf('    async list(rev: boolean, method: NewmanMethod'), main.indexOf('    async drawn(rev: boolean)'));
    expect(s).toContain('the ${engineLeft} highest-energy force field conformers are left out');
    expect(main).toContain('engineLeft = m.conformers.length - chosen.length;');
  });
  it('the scan itself reads the choice once, before its key and its awaits', () => {
    const s = main.slice(main.indexOf('    scan(rev: boolean,'), main.indexOf('    /** Each end named by its group'));
    expect(s.indexOf('const c = { ...asked };')).toBeGreaterThan(-1);
    expect(s.indexOf('const c = { ...asked };')).toBeLessThan(s.indexOf('const key ='));
  });

});

describe('changing the role reach works the reaction roles out again', () => {
  it('a cached step is not used once Settings ▸ Schemes changes the reach', () => {
    const doc = new Doc();
    doc.edit('scheme', () => {
      doc.addAtom(100, 0);
      doc.addAtom(260, 0);
      doc.addArrow({ tail: { x: 140, y: 0 }, head: { x: 220, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
    });
    const cache = new StepCache();
    try {
      cache.get(doc, () => plainMeasure(doc));
      expect(cache.fresh(doc)).toBe(true);
      setRoleLimits({ reach: 6, lane: 2 });
      expect(cache.fresh(doc)).toBe(false);
      cache.get(doc, () => plainMeasure(doc));
      expect(cache.computed).toBe(2);
      expect(cache.fresh(doc)).toBe(true);
    } finally {
      setRoleLimits({});
    }
  });
  it('text over an arrow is read again when the reach changes (a structure past the head no longer stacked under it)', () => {
    // a long arrow; a four-carbon chain just past its head, across its line; NaOH above that
    const doc = new Doc();
    const cap = doc.edit('scheme', () => {
      doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 1000, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
      let prev = doc.addAtom(1060, -5);
      for (let i = 1; i < 4; i++) { const a = doc.addAtom(1060 + (i % 2) * 12, 5 - i * L * 0.9); doc.addBond(prev.id, a.id, 1); prev = a; }
      return doc.addCaption({ x: 1040, y: -44, runs: textRuns('NaOH'), justify: 'left' });
    });
    try {
      // within three bond lengths of the head the chain is not a product: it is stacked over the arrow, and the text with it
      setRoleLimits({ reach: 3 });
      expect(captionReading(doc, doc.captions.get(cap.id)!).why).toBe('arrow');
      // within six it is the product, and NaOH stands on its own, as a compound
      setRoleLimits({ reach: 6 });
      expect(captionReading(doc, doc.captions.get(cap.id)!).why).toBeUndefined();
    } finally {
      setRoleLimits({});
    }
  });
});

describe('a recovery note that could not be written is tried again', () => {
  type St = { notedDirty: boolean; counter: { dirty: boolean }; discarded: boolean; closed?: boolean; noteRetry?: { ms: number } };
  type Kit = { noteSiSource: (p: unknown, st: St, unsaved: boolean) => Promise<boolean>; closeSiProject: (p: unknown) => Promise<void> };
  /** noteSiSource, with the project open (or not) and a disk that answers as `note` says, and closing it. */
  const kit = (note: (unsaved: boolean) => void, open?: [unknown, St]): Kit => runnable<Kit>(
    [body('async function noteSiSource('), body('function stopNoteRetry('), body('async function closeSiProject(')].join('\n'), '{ noteSiSource, closeSiProject }', {
      siFiles: async () => ({ note: async (_w: unknown, n: { unsaved: boolean }) => note(n.unsaved), discard: async () => {} }),
      siFileStates: new Map(open ? [open] : []), siWebStates: new Map(), SI_NOTE_RETRY_MS: 2000, SI_NOTE_RETRY_MOST_MS: 60000,
      siSavesDone: async () => {}, siSettled: async () => {}, journalOf: () => null, siWebKept: async () => ({}),
    });
  const full = () => { throw new Error('The disk is full'); };
  const st = (): St => ({ notedDirty: true, counter: { dirty: true }, discarded: false, working: { root: 'work' }, stamp: null } as St);
  const p = { file: 'Example.chemsi', title: 'Example', readOnly: true };
  afterEach(() => { vi.useRealTimers(); });
  it('a failed note of unsaved changes leaves it to be noted again at the next change', async () => {
    const s = st();
    await kit(full).noteSiSource(p, s, true);
    expect(s.notedDirty).toBe(false);
  });
  it('a note written stays noted', async () => {
    const s = st();
    expect(await kit(() => {}).noteSiSource(p, s, true)).toBe(true);
    expect(s.notedDirty).toBe(true);
  });
  it('with no further change, the failed note is tried again on its own until it is written', async () => {
    vi.useFakeTimers();
    let tries = 0;
    const notes: boolean[] = [];
    const s = st();
    // (the disk refuses twice, then takes the note)
    const { noteSiSource } = kit((u) => { if (++tries <= 2) full(); notes.push(u); }, [p, s]);
    await noteSiSource(p, s, true);
    expect(notes).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(tries).toBe(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(notes).toEqual([true]);
    expect(s.notedDirty).toBe(true);
    // (and no more tries once it is written)
    await vi.advanceTimersByTimeAsync(120000);
    expect(tries).toBe(3);
  });
  it('closing the project tries the note a last time, then no more', async () => {
    vi.useFakeTimers();
    let tries = 0;
    const s = st();
    const { noteSiSource, closeSiProject } = kit(() => { tries++; full(); }, [p, s]);
    await noteSiSource(p, s, true);
    await closeSiProject(p);
    expect(tries).toBe(2);
    await vi.advanceTimersByTimeAsync(600000);
    expect(tries).toBe(2);
  });
  it('a note written that there is nothing unsaved starts the waits again from the shortest', async () => {
    vi.useFakeTimers();
    let fail = true;
    const s = st();
    const { noteSiSource } = kit(() => { if (fail) full(); }, [p, s]);
    await noteSiSource(p, s, true);
    expect(s.noteRetry?.ms).toBe(2000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.noteRetry?.ms).toBe(4000);
    // saved: the note says so, and the tries end
    fail = false;
    s.counter.dirty = false;
    await noteSiSource(p, s, false);
    expect(s.noteRetry).toBeUndefined();
  });
});

describe('the compound library keeps a charged structure\'s counterions', () => {
  const structuresFor = runnable<(d: Doc, parts: { atoms: number[] }[]) => Promise<{ molfile: string; drawing: { captions: Caption[] } }[]>>(body('async function structuresFor('), 'structuresFor', {
    withSalts, saltMolfile, copiedDrawing, libraryPart, flagOwners, genericNamesOf, repeatsDrawnOut, repeatGroups, everyRepeatGroup: repeatGroups, polymerForm: () => null, isPolymer: () => false, placeSpecies, polymerFrom: async () => null,
    weighMolfiles: async (mbs: string[]) => mbs.map(() => ({ smiles: 'x', formula: 'x', mw: 1 })),
  });
  const symbols = (mb: string) => readMolfile(mb)!.atoms.map((a) => a.sym).sort().join(' ');
  it('BF4− typed as text and grouped with a tetramethylammonium goes into the molfile and the drawing', async () => {
    // tetramethylammonium tetrafluoroborate, [N(CH3)4]+ BF4−: tetrafluoroborate is one boron and
    // four fluorines (IUPAC, Nomenclature of Inorganic Chemistry, 2005, IR-8)
    const d = new Doc();
    const n = d.edit('n', () => d.addAtom(0, 0, 7, { charge: 1, label: 'NMe4' }));
    const bf4 = d.edit('t', () => d.addCaption({ x: 30, y: 0, runs: textRuns('BF4−'), justify: 'left' }));
    d.edit('g', () => { d.updateAtom(n.id, { grp: 1 }); d.updateCaption(bf4.id, { grp: 1 }); });
    const [got] = await structuresFor(d, [{ atoms: [n.id] }]);
    const mol = readMolfile(got.molfile)!;
    expect(mol.atoms.filter((a) => a.sym === 'B')).toHaveLength(1);
    expect(mol.atoms.filter((a) => a.sym === 'F')).toHaveLength(4);
    expect(got.drawing.captions).toHaveLength(1);
  });
  it('a neutral structure grouped with ion text keeps its own formula', async () => {
    const { doc: d, frag } = ethanol();
    const bf4 = d.edit('t', () => d.addCaption({ x: 60, y: 0, runs: textRuns('BF4−'), justify: 'left' }));
    d.edit('g', () => { for (const id of frag) d.updateAtom(id, { grp: 1 }); d.updateCaption(bf4.id, { grp: 1 }); });
    const [got] = await structuresFor(d, [{ atoms: [...frag] }]);
    // ethanol, C2H6O: two carbons and an oxygen
    expect(symbols(got.molfile)).toBe('C C O');
    expect(got.drawing.captions).toHaveLength(0);
  });
  /** Methylammonium bromide, CH3NH3+ Br−, its bromide drawn as an atom and grouped with the cation. */
  function salt(): Doc {
    const d = new Doc();
    d.edit('salt', () => {
      const n = d.addAtom(0, 0, 7, { charge: 1, grp: 1 }), c = d.addAtom(L, 0, 6, { grp: 1 });
      d.addBond(n.id, c.id, 1);
      d.addAtom(-2 * L, 0, 35, { charge: -1, grp: 1 });
    });
    return d;
  }
  it('a drawn bromide grouped with a methylammonium is one entry, with both ions', async () => {
    const d = salt();
    const got = await structuresFor(d, structuresIn(d));
    expect(got).toHaveLength(1);
    expect(symbols(got[0].molfile)).toBe('Br C N');
  });
  it('keeps the molfile written for files, so a label such as OMe stays a label in the library and its SD file', async () => {
    // methyl acetate, CH3C(=O)OCH3, C3H6O2 (IUPAC, Nomenclature of Organic Chemistry, 2013, P-65.6.3.2),
    // drawn with its methoxy group as the label OMe
    const d = new Doc();
    d.edit('ester', () => {
      const me = d.addAtom(0, 0, 6), c = d.addAtom(L, -L / 2, 6), o = d.addAtom(L, -1.5 * L, 8), ome = d.addAtom(2 * L, 0, 8, { label: 'OMe' });
      d.addBond(me.id, c.id, 1);
      d.addBond(c.id, o.id, 2);
      d.addBond(c.id, ome.id, 1);
    });
    const [got] = await structuresFor(d, structuresIn(d));
    // (the methoxy group as a superatom group named OMe, as Save As MOL writes it, read back as the label)
    expect(got.molfile).toMatch(/M {2}SMT +\d+ OMe/);
    expect(symbols(got.molfile)).toBe('C C O OMe');
    expect([...keptMolfileDoc(got.molfile, d.style)!.atoms.values()].map((a) => a.label).filter(Boolean)).toEqual(['OMe']);
  });
  it('keeps a structure\'s chiral flag in the drawing it puts back, as in its molfile', async () => {
    // alanine, CH3CH(NH2)COOH (IUPAC, Nomenclature of Organic Chemistry, 2013, P-103.1.1), drawn with a hashed wedge and a Rac flag
    const d = new Doc();
    d.edit('Ala', () => {
      const ca = d.addAtom(0, 0), me = d.addAtom(-L * 0.87, L / 2), n = d.addAtom(0, -L, 7), c = d.addAtom(L * 0.87, L / 2), o1 = d.addAtom(L * 1.73, 0, 8), o2 = d.addAtom(L * 0.87, L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      addChiralFlag(d, [ca.id, me.id, n.id, c.id, o1.id, o2.id], 'Racemic');
    });
    const [got] = await structuresFor(d, structuresIn(d));
    expect(got.molfile).toMatch(/STERAC1/);
    expect((got.drawing as unknown as { shapes: Parameters<typeof isChiralFlag>[0][] }).shapes.filter(isChiralFlag).map((s) => s.symbol)).toEqual(['Racemic']);
  });
  it('keeps a label typed as $$$$ inside its record of an SD file, not as the record\'s end', async () => {
    // propane, C3H8, with a made-up label on its end carbon
    const d = new Doc();
    d.edit('x', () => { const a = d.addAtom(0, 0, 6), b = d.addAtom(L, -L / 2, 6), c = d.addAtom(2 * L, 0, 6, { label: '$$$$' }); d.addBond(a.id, b.id); d.addBond(b.id, c.id); });
    const [got] = await structuresFor(d, structuresIn(d));
    expect(got.molfile.split('\n').some((l) => l.startsWith('$$$$'))).toBe(false);
    const { records } = readSdRecords(`${got.molfile}\n$$$$\n`);
    expect(records).toHaveLength(1);
    expect(records[0].molblock).toMatch(/M {2}END/);
    expect(readMolfile(records[0].molblock)!.atoms.some((a) => a.alias === '$$$$' || a.sym === '$$$$')).toBe(true);
  });
  it('a file searched for library structures finds the salt as one structure too', () => {
    const found = foundInContents(salt().contents(), { kind: 'drawing' });
    expect(found).toHaveLength(1);
    expect(symbols(found[0].molblock)).toBe('Br C N');
  });
});

describe('a linked manuscript compiles the SI with its PDF pages', () => {
  /** A PDF reader that counts what it is asked: a letter-size page, then an A4 one. */
  const reader = (asked: { opened: number; drawn: number }) => async (): Promise<PdfPageReader> => {
    asked.opened++;
    const sizes = [{ w: 612, h: 792 }, { w: 595, h: 842 }];
    return { count: 2, size: async (n) => sizes[n - 1], picture: async () => { asked.drawn++; return null; }, close: () => {} };
  };
  it('each PDF page counts, at its own size, without any page being drawn', async () => {
    const asked = { opened: 0, drawn: 0 };
    const pages = await pdfPageStandIns(new Uint8Array([1, 2, 3]), undefined, reader(asked));
    expect(pages?.map((p) => [p.w, p.h, p.of])).toEqual([[612, 792, 2], [595, 842, 2]]);
    expect(asked.drawn).toBe(0);
  });
  it('the same file is read once however often the manuscript compiles it again', async () => {
    const asked = { opened: 0, drawn: 0 };
    const bytes = new Uint8Array([4, 5, 6, 7]);
    await pdfPageStandIns(bytes, undefined, reader(asked));
    expect(await pdfPageStandIns(bytes, 1, reader(asked))).toHaveLength(1);
    expect(asked.opened).toBe(1);
  });
  it('the linked compile is given the PDFs\' pages', () => {
    expect(body('async function compileForLink(')).toContain('pdfPages: (b, most) => import(\'./render/pdf-page\').then((m) => m.pdfPageStandIns(b, most))');
  });
});

describe('a linked SI project read again notices a changed ID table', () => {
  it('two reads that differ only in a section\'s ID table have different signatures', async () => {
    const make = () => runnable<(p: unknown) => Promise<string>>(body('function siSignature('), 'siSignature', { siSignatures: new WeakMap() });
    const project = (ids: string[]) => ({
      title: 'Example SI', settings: {}, references: [], compounds: [], readStructure: async () => '',
      sections: [{ id: 's1', type: 'data', name: 'Compounds', data: { id_table: ids }, items: [] }], anchored: new Map(),
    });
    const a = await make()(project(['1', '2']));
    const b = await make()(project(['2', '1']));
    expect(a).not.toBe(b);
  });
});

/** A library place in memory, with its PDFs. */
function memoryPlace(files: Record<string, Uint8Array> = {}, text: string | null = null): LibraryPlace & { files: Record<string, Uint8Array>; text: string | null } {
  const p = {
    files, text,
    async read() { return p.text; },
    async write(t: string) { p.text = t; },
    async readFile(name: string) { return p.files[name] ?? null; },
    async writeFile(name: string, data: Uint8Array) { p.files[name] = data; },
    async removeFile(name: string) { delete p.files[name]; },
    async where() { return 'memory'; }, async filePath() { return null; },
  };
  return p;
}
describe('Library Location takes the attached PDFs to the new place', () => {
  const withPdf = () => libraryText({ ...emptyLibrary(), references: [{ id: 'r-1', type: 'article', title: 'A textbook paper', authors: [], added: 1, modified: 1, pdf: 'r-1.pdf' } as never] });
  it('copies each PDF, and keeps the one at the old place', async () => {
    const from = memoryPlace({ 'r-1.pdf': new Uint8Array([1, 2, 3]) }, withPdf());
    const to = memoryPlace();
    const lib = new Library(from, 0);
    await lib.moveTo(to);
    expect(lib.place).toBe(to);
    expect([...to.files['r-1.pdf']]).toEqual([1, 2, 3]);
    expect(from.files['r-1.pdf']).toBeDefined();
    expect(parseLibrary(to.text).references[0].pdf).toBe('r-1.pdf');
  });
  it('a PDF that can\'t be copied leaves the library where it was, and says so', async () => {
    const from = memoryPlace({ 'r-1.pdf': new Uint8Array([1, 2, 3]) }, withPdf());
    const to = memoryPlace();
    to.writeFile = async () => { throw new Error('The folder is read-only'); };
    const lib = new Library(from, 0);
    await expect(lib.moveTo(to)).rejects.toThrow(/r-1\.pdf/);
    expect(lib.place).toBe(from);
    expect(to.text).toBeNull();
    expect(from.files['r-1.pdf']).toBeDefined();
  });
  it('a PDF here that can\'t be read stops the move, naming it', async () => {
    const from = memoryPlace({ 'r-1.pdf': new Uint8Array([1, 2, 3]) }, withPdf());
    from.findFile = async () => { throw new Error('The cloud file is not downloaded'); };
    const to = memoryPlace();
    const lib = new Library(from, 0);
    await expect(lib.moveTo(to)).rejects.toThrow(/r-1\.pdf/);
    expect(lib.place).toBe(from);
    expect(to.files['r-1.pdf']).toBeUndefined();
  });
  it('a file of that name there that can\'t be read is not written over', async () => {
    const from = memoryPlace({ 'r-1.pdf': new Uint8Array([1, 2, 3]) }, withPdf());
    const to = memoryPlace({ 'r-1.pdf': new Uint8Array([9]) });
    to.findFile = async () => { throw new Error('The file is locked'); };
    let writes = 0;
    to.writeFile = async () => { writes++; };
    const lib = new Library(from, 0);
    await expect(lib.moveTo(to)).rejects.toThrow(/r-1\.pdf/);
    expect(writes).toBe(0);
  });
  it('an empty or cut-short copy there is written over; another whole PDF there is kept', async () => {
    for (const [there, want] of [[[], [1, 2, 3]], [[1, 2], [1, 2, 3]], [[7, 7, 7, 7], [7, 7, 7, 7]]] as const) {
      const from = memoryPlace({ 'r-1.pdf': new Uint8Array([1, 2, 3]) }, withPdf());
      const to = memoryPlace({ 'r-1.pdf': new Uint8Array(there) });
      await new Library(from, 0).moveTo(to);
      expect([...to.files['r-1.pdf']]).toEqual(want);
    }
  });
});

describe('Attach Descriptors keeps the signature of the structure it weighed', () => {
  it('an edit while the masses are worked out leaves the text marked as for the old structure', async () => {
    const { doc, o, frag } = ethanol();
    const before = descriptorSig(doc, frag, plainMeasure(doc), [], false);
    const sigs: string[] = [];
    const attachDescriptors = runnable<(frags: Set<number>[]) => Promise<void>>(body('async function attachDescriptors('), 'attachDescriptors', {
      chosenStructures: () => [frag], oneBySalt: (f: Set<number>[]) => f, saltFragment: () => frag, WHY: {}, flash: () => {}, chem: { ready: true }, sameDrawing: () => ({ left: () => false }),
      repeatGroups: () => [], newDescriptors: () => ['formula'], descriptorSig, descriptorName: async () => null, doc,
      // ethanol, C2H6O, weighed; the oxygen made a nitrogen before the answer comes back
      weighed: async () => { doc.edit('N', () => doc.updateAtom(o, { z: 7 })); return { r: { formula: 'C2H6O' } }; },
      adductSel: { value: '' }, descriptorRuns: () => textRuns('C2H6O'), analysisPrefs: () => ({}), benchOf: () => undefined,
      lookCaption: (_d: Doc, _role: string, _f: Set<number>, runs: unknown, extra: { sig: string }) => { sigs.push(extra.sig); return { x: 0, y: 0, runs, justify: 'left' }; },
      placeAttached: () => {}, editor: { measure: () => plainMeasure(doc), clearSelection: () => {}, sel: { captions: new Set() }, changed: () => {} },
    });
    await attachDescriptors([frag]);
    expect(descriptorSig(doc, frag, plainMeasure(doc), [], false)).not.toBe(before);
    expect(sigs).toEqual([before]);
  });
});

/** Methane as a V2000 molfile. */
const METHANE = '\n  Example\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
describe('an RXN paste with a species that can\'t be read changes nothing', () => {
  it('the first species is not left on the page', async () => {
    const bad = '\n  Example\n\n  not a counts line\nM  END\n';
    expect(readMolfile(METHANE)).not.toBeNull();
    expect(readMolfile(bad)).toBeNull();
    const rxn = `$RXN\n\n      Example\n\n  1  1\n$MOL\n${METHANE}$MOL\n${bad}`;
    // (the starting material reads; the product doesn't)
    expect(readMolfile(parseRxn(rxn)!.reactants[0])).not.toBeNull();
    expect(readMolfile(parseRxn(rxn)!.products[0])).toBeNull();
    const doc = new Doc();
    const flashes: string[] = [];
    const pasteReaction = runnable<(t: string, c: { x: number; y: number }) => Promise<boolean>>(body('async function pasteReaction('), 'pasteReaction', {
      is3D: () => false, flatten3D: async (m: string) => ({ molblock: m, failed: false }),
      askStereoGroups: async () => 'renumber', reactionFileGroups,
      isRxn, parseRxn, splitReactionSmiles, readMolfile, countQueries, queryNotes, addMolfile, atomsBox, newArrowSizes, doc, chem: {}, sameDrawing: () => ({ left: () => false }),
      flash: (m: string) => flashes.push(m), finishTyping: () => {}, renderer: { useStyle: () => {} },
      editor: { measure: () => plainMeasure(doc), cleanUpReaction: () => {}, placeClear: () => {} },
      placingPage: () => null, selectPastedReaction: () => {}, keepPasteInside: async () => {},
      moveStructure,
    });
    // (handled: Paste doesn't go on to put the file's lines in a text box)
    expect(await pasteReaction(rxn, { x: 0, y: 0 })).toBe(true);
    expect(doc.atoms.size).toBe(0);
    expect(doc.arrows.size).toBe(0);
    expect(doc.captions.size).toBe(0);
    expect(flashes.join(' ')).toMatch(/could not be read/);
    expect(body('async function pasteChemistry(')).toContain('return pasteReaction(text.trim(), c, quiet);');
  });
  it('a paste that fails half-way for another reason is taken back whole', async () => {
    const rxn = `$RXN\n\n      Example\n\n  1  1\n$MOL\n${METHANE}$MOL\n${METHANE}`;
    const doc = new Doc();
    const flashes: string[] = [];
    const pasteReaction = runnable<(t: string, c: { x: number; y: number }) => Promise<boolean>>(body('async function pasteReaction('), 'pasteReaction', {
      is3D: () => false, flatten3D: async (m: string) => ({ molblock: m, failed: false }),
      askStereoGroups: async () => 'renumber', reactionFileGroups,
      isRxn, parseRxn, splitReactionSmiles, readMolfile, countQueries, queryNotes, addMolfile, atomsBox, newArrowSizes, doc, chem: {}, sameDrawing: () => ({ left: () => false }),
      flash: (m: string) => flashes.push(m), finishTyping: () => {}, renderer: { useStyle: () => {} },
      editor: { measure: () => plainMeasure(doc), cleanUpReaction: () => { throw new Error('Clean Up Reaction failed'); }, placeClear: () => {}, changed: () => {} },
      placingPage: () => null, selectPastedReaction: () => {}, keepPasteInside: async () => {},
      moveStructure,
    });
    await pasteReaction(rxn, { x: 0, y: 0 });
    expect(doc.atoms.size).toBe(0);
    expect(doc.arrows.size).toBe(0);
    expect(doc.canUndo()).toBe(false);
    expect(flashes.join(' ')).toMatch(/Clean Up Reaction failed/);
  });
});

describe('stereo groups in pasted SD records', () => {
  it.each(['unreadable record', 'record without a terminator'])('checks the surviving record after skipping an earlier %s', async (skipped) => {
    // 2-butanol connectivity: NIST Chemistry WebBook, 2-Butanol.
    // BIOVIA CTfile Formats (2020), V3000 enhanced stereo collection.
    const record = ['2-Butanol', '  Example', '', '  0  0  0     0  0            999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 5 4 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 C 0 0 0 0', 'M  V30 2 C 1.3 0.75 0 0', 'M  V30 3 O 1.3 2.25 0 0',
      'M  V30 4 C 2.6 0 0 0', 'M  V30 5 C 3.9 0.75 0 0', 'M  V30 END ATOM',
      'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 2 3 CFG=1',
      'M  V30 3 1 2 4', 'M  V30 4 1 4 5', 'M  V30 END BOND',
      'M  V30 BEGIN COLLECTION', 'M  V30 MDLV30/STERAC2 ATOMS=(1 2)', 'M  V30 END COLLECTION',
      'M  V30 END CTAB', 'M  END'].join('\n');
    const first = skipped === 'unreadable record'
      ? 'Unreadable\n  Example\n\nnot a counts line\nM  END'
      : record.replace('STERAC2', 'STERAC1').replace(/\nM  END$/, '');
    const doc = new Doc();
    doc.edit('Draw', () => { addMolfile(doc, record, 0, 0); });
    const before = [...doc.atoms.keys()];
    const clashes: string[][] = [];
    const pasteChemistry = runnable<(text: string) => Promise<boolean>>(body('async function pasteChemistry('), 'pasteChemistry', {
      chem: { ready: true }, Doc, doc, pastePoint: () => ({ x: 100, y: 0 }), sameDrawing: () => ({ left: () => false }),
      isRxn, isReactionSmiles, is3D, pastedRecords, pastedRecordsNote, addMolfile, addMolfileRow, flash: () => {},
      editor: { placeClear: () => {} }, placingPage: () => undefined, selectNewAtoms: () => {}, keepPasteInside: async () => {},
      askStereoGroups: async (target: Doc, probe: Doc) => {
        const shared = sharedStereoGroups(target, probe);
        clashes.push(shared);
        return shared.includes('&2') ? 'keep' : 'renumber';
      },
    });
    expect(await pasteChemistry(`${first}\n$$$$\n${record}\n$$$$\n`)).toBe(true);
    expect(clashes).toEqual([['&2']]);
    expect([...doc.atoms.values()].filter((a) => a.enhStereo?.type === 'and').map((a) => a.enhStereo!.group)).toEqual([2, 2]);
    expect(doc.undo()).toBe(true);
    expect([...doc.atoms.keys()]).toEqual(before);
  });
});

describe('Clear Atom Map walks each selected structure once', () => {
  it('a selected 300-atom chain is walked once, not once per atom', async () => {
    const doc = new Doc();
    const ids = doc.edit('chain', () => {
      const out = [doc.addAtom(0, 0).id];
      for (let i = 1; i < 300; i++) { const a = doc.addAtom(i * L, 0); doc.addBond(out[i - 1], a.id, 1); out.push(a.id); }
      for (const id of out) doc.updateAtom(id, { mapNo: 1 });
      return out;
    });
    let walks = 0;
    const fragmentOf = doc.fragmentOf.bind(doc);
    doc.fragmentOf = (id: number) => { walks++; return fragmentOf(id); };
    const src = body('async function clearAtomMapCommand(').replace("await import('./morph/atom-map')", 'await atomMap()');
    const clear = runnable<() => Promise<void>>(src, 'clearAtomMapCommand', {
      finishTyping: () => {}, sameDrawing: () => ({ left: () => false }), flash: () => {}, WHY: {}, doc,
      atomMap: async () => ({ clearAtomMap: (d: Doc, scope?: Set<number>) => { for (const id of scope ?? d.atoms.keys()) d.updateAtom(id, { mapNo: undefined }); } }),
      editor: { sel: { atoms: new Set(ids) }, changed: () => {} },
    });
    await clear();
    expect(walks).toBe(1);
    expect([...doc.atoms.values()].some((a) => a.mapNo)).toBe(false);
  });
});

describe('Number Compounds refuses a start it could never count from', () => {
  it('a 310-digit number, a roman numeral past 3999 and a long run of letters are not starts', () => {
    expect(parseIdStart('9'.repeat(310), 'numbers')).toBeNull();
    expect(parseIdStart('9'.repeat(310), 'roman')).toBeNull();
    expect(parseIdStart('5000', 'ROMAN')).toBeNull();
    expect(parseIdStart('z'.repeat(300), 'lower')).toBeNull();
    // (3999 is MMMCMXCIX, the largest written with the usual seven letters)
    expect(parseIdStart('3999', 'roman')).toBe(3999);
    expect(parseIdStart('mmmcmxcix', 'roman')).toBe(3999);
    expect(parseIdStart('12', 'numbers')).toBe(12);
    // (a start far below where counting on stops being exact: 2^53 − 1 is the largest exact whole number in JavaScript, ECMA-262 Number.MAX_SAFE_INTEGER)
    expect(parseIdStart('9007199254740991', 'numbers')).toBeNull();
    expect(parseIdStart('1000000000', 'numbers')).toBe(1e9);
  });
  it('the plan says how far it counted, so a roman run past MMMCMXCIX is refused', () => {
    const doc = new Doc();
    doc.edit('three', () => { for (let i = 0; i < 3; i++) doc.addAtom(i * 5 * L, 0); });
    expect(planNumbers(doc, plainMeasure(doc), new Set(), { start: 3998, style: 'roman' }).last).toBe(4000);
    expect(body('async function numberCompounds(')).toContain("n === 'past-roman'");
  });
});

describe('Copy Reaction as RXN takes a species whose SMILES was too deep to write', () => {
  const rows = [
    // (read by the engine, its SMILES left out as too deeply nested: a formula, no SMILES)
    { role: 'Starting material', name: 'A', atoms: [1], molblock: METHANE, formula: 'CH4', smiles: '', tooDeep: true },
    { role: 'Product', name: 'B', atoms: [2], molblock: METHANE, formula: 'CH4', smiles: 'C' },
  ];
  const make = (copied: string[], flashes: string[]) => runnable<(as: 'smiles' | 'rxn') => Promise<void>>(body('async function copyReaction('), 'copyReaction', { stepArrowNotes: () => [], polymersInOneUnit,
    chem: { ready: true }, chemistryFrom: () => undefined, editor: { hasSelection: () => true }, WHY: { copySelect: 'Select something to copy.' }, pickedStep: () => ({ step: {} }), stepSpecies: async () => rows, flash: (m: string) => flashes.push(m),
    reactionSmiles, rxnBlock, molNoteSentences, copyText: async (t: string) => { copied.push(t); },
  });
  it('copies it as an RXN file', async () => {
    const copied: string[] = [], flashes: string[] = [];
    await make(copied, flashes)('rxn');
    expect(copied).toHaveLength(1);
    expect(copied[0].startsWith('$RXN')).toBe(true);
  });
  it('as SMILES it says why it can\'t', async () => {
    const copied: string[] = [], flashes: string[] = [];
    await make(copied, flashes)('smiles');
    expect(copied).toHaveLength(0);
    expect(flashes.join(' ')).toMatch(/can't be written as SMILES/);
  });
  it('an empty SMILES for another reason is not called too deeply nested', async () => {
    const copied: string[] = [], flashes: string[] = [];
    const plain = rows.map((r) => ({ ...r, tooDeep: undefined }));
    await runnable<(as: 'smiles' | 'rxn') => Promise<void>>(body('async function copyReaction('), 'copyReaction', { stepArrowNotes: () => [], polymersInOneUnit,
      chem: { ready: true }, chemistryFrom: () => undefined, editor: { hasSelection: () => true }, WHY: { copySelect: 'Select something to copy.' }, pickedStep: () => ({ step: {} }), stepSpecies: async () => plain, flash: (m: string) => flashes.push(m),
      reactionSmiles, rxnBlock, molNoteSentences, copyText: async (t: string) => { copied.push(t); },
    })('smiles');
    expect(copied).toHaveLength(0);
    expect(flashes.join(' ')).not.toMatch(/too deeply nested/);
    expect(flashes.join(' ')).toMatch(/can't be read/);
  });
});

describe('a WebP picture goes only into the drawing it was inserted in', () => {
  it('another slide come up while it is read: nothing is placed', async () => {
    const shapes: unknown[] = [];
    let ready: (b: Uint8Array) => void = () => {};
    const doc = { contentsKey: {} as object, edit: (_l: string, f: () => void) => f(), addShape: (s: object) => { shapes.push(s); return { id: shapes.length, ...s }; } };
    const flashes: string[] = [];
    const sameDrawing = () => { const key = doc.contentsKey; return { left: () => doc.contentsKey !== key }; };
    const placePicture = runnable<(b: Uint8Array, mime: string, at: null) => void>(body('function placePicture('), 'placePicture', {
      webpToPng: () => new Promise((r) => { ready = r; }), sameDrawing, flash: (m: string) => flashes.push(m), doc,
      finishTyping: () => {}, imageSize: () => ({ w: 10, h: 10 }), deckNow: () => null, renderer: { width: 100, height: 100, view: { scale: 1 } },
      pasteCentre: () => ({ x: 0, y: 0 }), dataUrl: () => 'data:image/png;base64,', editor: { changed: () => {} }, showableSrc: () => true,
    });
    placePicture(new Uint8Array([1]), 'image/webp', null);
    doc.contentsKey = {};
    ready(new Uint8Array([2]));
    await tick();
    expect(shapes).toHaveLength(0);
  });
});

describe('Batch Convert writes nothing when every input failed', () => {
  it('a SMILES list with nothing converted leaves the chosen file alone', async () => {
    const written: unknown[] = [], flashes: string[] = [];
    const batchConvert = runnable<() => Promise<void>>(body('async function batchConvert('), 'batchConvert', {
      openManyBytesDialog: async () => [{ name: 'list.smi', bytes: new Uint8Array([1]) }], showError: async () => {}, isTauri: () => false, iPadApp: false,
      ask: async () => ({ format: 'smi', dpi: '300' }), batchChoices: {}, BATCH_FORMATS: [], BATCH_INPUTS: [], chem: { ready: true }, doc: { style: {} },
      pickFolder: async () => null, saveCopy: async (_n: string, _t: unknown, write: (t: unknown) => unknown) => write({ ref: { kind: 'none' }, name: 'list.smi' }), withExtension: (n: string) => n,
      pathExists: async () => false, joinPath: (a: string, b: string) => `${a}/${b}`, readBatchFile: async () => { throw new Error('unreadable'); },
      smilesLine: async () => null, writeBatchItem: async () => null, keepDrawingInPictures: false, freeBatchName: async () => 'x', writeNewBatchFile: async () => 'x', fileThereAlready: () => false, uniqueName: () => 'x',
      writeFile: async (...a: unknown[]) => { written.push(a); }, zipSync: () => new Uint8Array(), baseName: (p: string) => p, flash: (m: string) => flashes.push(m), queryNotes, addQueryCounts, batchSummary,
      sdProgress: () => {}, endSdProgress: () => {},
    });
    await batchConvert();
    expect(written).toHaveLength(0);
    expect(flashes.at(-1)).toMatch(/Nothing was converted/);
  });
});

describe('Map Atoms walks each mapped structure once', () => {
  it('a mapped 300-atom chain is walked once, not once per atom', () => {
    const doc = new Doc();
    const ids = doc.edit('chain', () => {
      const out = [doc.addAtom(0, 0).id];
      for (let i = 1; i < 300; i++) { const a = doc.addAtom(i * L, 0); doc.addBond(out[i - 1], a.id, 1); out.push(a.id); }
      return out;
    });
    let walks = 0;
    const fragmentOf = doc.fragmentOf.bind(doc);
    doc.fragmentOf = (id: number) => { walks++; return fragmentOf(id); };
    doc.edit('map', () => applyAtomMap(doc, { numbers: new Map(ids.map((id, i) => [id, i + 1])), made: [], broken: [], steps: 1 } as never, { numbers: true, colours: false, bonds: false } as never));
    expect(walks).toBe(1);
    expect(doc.atoms.get(ids[299])!.mapNo).toBe(300);
  });
});

describe('the Assistant marks a species whose SMILES was too deep to write', () => {
  it('an empty SMILES from the engine is sent as the species\' name, not as nothing', () => {
    // (assistantItems gathers the whole page for the Assistant: its line is read here)
    const b = body('async function assistantItems(');
    expect(b).toContain("map((r) => r.smiles || `[${r.name || 'unreadable structure'}]`)");
  });
});

describe('Fill from Pattern refuses a start it could never count from', () => {
  it('a 400-digit number, or a run of 300 letters, is not a start', () => {
    expect(() => patternIds('S', 'numbers', '9'.repeat(400), 2)).toThrow(/too far to start counting/);
    expect(() => patternIds('3', 'letters', 'z'.repeat(300), 2)).toThrow(/too far to start counting/);
    // (the message shows the start shortened)
    expect(() => patternIds('S', 'numbers', '9'.repeat(400), 2)).toThrow(/^.{0,80}$/);
    expect(patternIds('S', 'numbers', '1000000000', 2)).toEqual(['S1000000000', 'S1000000001']);
  });
});

describe('a linked SI is read again when its Document comes up in its tab', () => {
  const make = (rereads: string[], ws: { active: unknown }) => runnable<() => void>(body('function checkLinkedSi('), 'checkLinkedSi', {
    ws, siLinked: new Map([['A.chemsi', {}], ['B.chemsi', {}]]), siFocusAt: new Map(),
    rereadLinkedSi: async (path: string) => { rereads.push(path); return false; }, docModeLoading: null, docMode: null,
  });
  const linked = (path: string) => ({ document: { t: { siLink: { path } } } });
  it('showing the Document checks the SI, as the window coming to the front does', () => {
    const rereads: string[] = [];
    make(rereads, { active: linked('A.chemsi') })();
    expect(rereads).toEqual(['A.chemsi']);
    expect(body('function enterTab(')).toContain('if (tab.document?.t.siLink) window.setTimeout(() => checkLinkedSi(), 0);');
  });
  it('a Document linked to another SI is checked however lately the first was', () => {
    const rereads: string[] = [];
    const ws = { active: linked('A.chemsi') };
    const check = make(rereads, ws);
    check();
    ws.active = linked('B.chemsi');
    check();
    ws.active = linked('A.chemsi');
    check();
    expect(rereads).toEqual(['A.chemsi', 'B.chemsi']);
  });
});

describe('Find Structure in Files reads files again once salts are one structure', () => {
  it('an index written before (version 1) is not used, so its files are read again', () => {
    const old = JSON.stringify({ version: 1, files: { '/Example Lab/a.cdxml': { size: 10, modified: 1, read: 1, structures: [] } } });
    expect(Object.keys(parseIndex(old).files)).toEqual([]);
    const now = indexText({ version: INDEX_VERSION, files: { '/Example Lab/a.cdxml': { size: 10, modified: 1, read: 1, structures: [] } } });
    expect(Object.keys(parseIndex(now).files)).toEqual(['/Example Lab/a.cdxml']);
  });
});
