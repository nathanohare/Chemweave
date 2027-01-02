// @vitest-environment jsdom
//
// Batch 937: Canvas low-severity fixes (schemes, curved arrows, paste, guides, ring fills, and the
// small texts in main.ts). One describe per topic. Every chemistry value has its source in a
// comment beside it. Drawings are built here; the functions of main.ts are taken from its source
// and run with what they use passed in (the pattern of tests/shell-mediums.test.ts).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { arrangeSmart, formatSmart, makeSmart, readSmart, resizeSmart } from '../src/chem/smart-scheme';
import { formatDefaults } from '../src/chem/smart-format';
import { chemRuns } from '../src/text/chemtext';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import type { Selection } from '../src/editor/arrange';
import { polymersInOneUnit } from '../src/chem/polymer-smiles';

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');

/** The text of a top-level function of main.ts, to its closing brace. */
function mainBody(start: string): string {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
}
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** Three species in a line, joined by two arrows, as a Smart Scheme with no format of its own. */
function line() {
  const doc = new Doc();
  const m = plainMeasure(doc);
  const s = sel();
  let id = 0;
  doc.edit('make', () => {
    const caps = ['ArBr', 'ArAr′', 'ArCHO'].map((t, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text: t }], justify: 'center' }));
    for (const c of caps) s.captions.add(c.id);
    const cond = doc.addCaption({ x: 60, y: -10, runs: chemRuns('Pd(PPh3)4'), justify: 'center' });
    s.captions.add(cond.id);
    for (let i = 0; i < 2; i++) {
      const r = doc.addArrow({
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
        tail: { x: i * 120 + 35, y: 0 }, head: { x: i * 120 + 85, y: 0 },
        step: { reactants: ['c' + caps[i].id], products: ['c' + caps[i + 1].id], above: i === 0 ? ['c' + cond.id] : [], below: [], manual: true },
      });
      s.arrows.add(r.id);
    }
    id = makeSmart(doc, m, s)!;
  });
  return { doc, m, id };
}
const arrowLengths = (doc: Doc) => [...doc.arrows.values()].map((r) => Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y));

describe('Smart Scheme sizes and looks', () => {
  it('Smart Scheme sizes and looks ▸ resizing a scheme with no format of its own keeps its spacing at the next layout', () => {
    // a scheme given the drawing's own spacing by hand is the reference: resized the same way, a
    // scheme with no format of its own must lay out the same, not snap back to the unscaled spacing
    const resizedAndLaidOut = (explicit: boolean) => {
      const { doc, m, id } = line();
      if (explicit) {
        const d = formatDefaults(doc);
        doc.edit('format', () => { formatSmart(doc, m, id, { arrowLength: d.arrowLength, structGap: d.structGap, textGap: d.textGap }); });
      } else expect(doc.shapes.get(id)!.smart?.fmt).toBeUndefined();
      const s0 = doc.shapes.get(id)!;
      doc.edit('resize', () => { expect(resizeSmart(doc, m, id, (s0.x2 - s0.x1) * 1.5, (s0.y2 - s0.y1) * 1.5)).toBe(true); });
      doc.edit('arrange', () => { arrangeSmart(doc, m, id); });
      return arrowLengths(doc);
    };
    const reference = resizedAndLaidOut(true), plain = resizedAndLaidOut(false);
    plain.forEach((len, i) => expect(len).toBeCloseTo(reference[i], 1));
  });

  it('Smart Scheme sizes and looks ▸ resizing a scheme whose format sets only its text size keeps its spacing at the next layout', () => {
    // as above, with a format that sets the conditions' size and no spacing: the spacing still
    // follows the drawing at the old size unless the resize writes it out
    const resizedAndLaidOut = (explicit: boolean) => {
      const { doc, m, id } = line();
      const d = formatDefaults(doc);
      doc.edit('format', () => { formatSmart(doc, m, id, explicit ? { textSize: 9, arrowLength: d.arrowLength, structGap: d.structGap, textGap: d.textGap } : { textSize: 9 }); });
      const s0 = doc.shapes.get(id)!;
      doc.edit('resize', () => { expect(resizeSmart(doc, m, id, (s0.x2 - s0.x1) * 1.5, (s0.y2 - s0.y1) * 1.5)).toBe(true); });
      doc.edit('arrange', () => { arrangeSmart(doc, m, id); });
      return arrowLengths(doc);
    };
    const reference = resizedAndLaidOut(true), partial = resizedAndLaidOut(false);
    partial.forEach((len, i) => expect(len).toBeCloseTo(reference[i], 1));
  });

  it('Smart Scheme sizes and looks ▸ resizing keeps a drawing style\'s own gap below the arrows apart from the gap above', async () => {
    const { formatPrefs } = await later('chem/smart-format');
    const { doc, m, id } = line();
    doc.style = { ...doc.style, scheme: { ...doc.style.scheme, textGap: 4, textGapBelow: 10 } };
    const s0 = doc.shapes.get(id)!;
    const k = 1.5;
    doc.edit('resize', () => { expect(resizeSmart(doc, m, id, (s0.x2 - s0.x1) * k, (s0.y2 - s0.y1) * k)).toBe(true); });
    const prefs = formatPrefs(doc, doc.shapes.get(id)!.smart?.fmt);
    expect(prefs?.textGap).toBeCloseTo(4 * k, 1);
    expect(prefs?.textGapBelow).toBeCloseTo(10 * k, 1);
  });

  it('Smart Scheme sizes and looks ▸ the format window and Use Drawing Style give an arrow head the style head length', () => {
    const { doc, m, id } = line();
    doc.style = { ...doc.style, arrowHeadLength: 14 };
    expect(formatDefaults(doc).headLength).toBe(14);
    doc.edit('format', () => { formatSmart(doc, m, id, { headLength: 5 }); });
    expect(doc.arrows.values().next().value!.headLength).toBeCloseTo(5, 1);
    doc.edit('format', () => { formatSmart(doc, m, id, undefined); });
    expect(doc.arrows.values().next().value!.headLength).toBeCloseTo(14, 1);
  });

  it('Smart Scheme sizes and looks ▸ a new catalytic cycle gives its arrows the style head length', async () => {
    const { blankCycle, buildCycle } = await later('chem/cycles');
    const doc = new Doc();
    doc.style = { ...doc.style, arrowHeadLength: 14, arrowHeadWidth: 4 };
    buildCycle(doc, plainMeasure(doc), blankCycle(3), { names: 'none', reagentArrows: false }, { x: 600, y: 600 });
    expect(doc.arrows.size).toBeGreaterThan(0);
    for (const r of doc.arrows.values()) { expect(r.headLength).toBeCloseTo(14, 6); expect(r.headWidth).toBeCloseTo(4, 6); }
  });
});

describe('Curved-arrow messages', () => {
  const atom = (id: number): PushEnd => ({ kind: 'atom', id });
  const errors = (doc: Doc) => readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())).issues.filter((i) => i.level === 'error').map((i) => i.text);
  const L = new Doc().style.bondLength;
  function pushFromBond(display: 'hydrogen' | 'ionic'): Doc {
    const doc = new Doc();
    const m = plainMeasure(doc);
    doc.edit('build', () => {
      const a = doc.addAtom(100, 100, 8).id, b = doc.addAtom(100 + L, 100, 1).id, n = doc.addAtom(100 + 2 * L, 100, 7, { charge: -1 }).id;
      doc.addBond(a, b, 1, display);
      const bd = doc.bondBetween(a, b)!;
      const p = pushArrow(doc, m, { kind: 'bond', id: bd.id }, atom(n))!;
      doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 });
    });
    return doc;
  }

  it('Curved-arrow messages ▸ a hydrogen or ionic bond is named, and hapto is not', () => {
    for (const d of ['hydrogen', 'ionic'] as const) {
      const text = errors(pushFromBond(d)).join(' ');
      expect(text, d).toMatch(/partial, dative, hydrogen or ionic bond/);
      expect(text, d).not.toMatch(/hapto/);
    }
  });

  it('Curved-arrow messages ▸ the message for a bond without enough electrons is plain', () => {
    const src = readFileSync(join(__dirname, '..', 'src/chem/push-electrons.ts'), 'utf8');
    expect(src).not.toContain("hasn't the electrons");
    expect(src).toContain("This bond doesn't have enough electrons");
  });
});

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);

describe('Newman projection of the drawing as drawn', () => {
  it('Newman projection of the drawing as drawn ▸ the as-drawn pose keeps each atom\'s charge from the molfile', async () => {
    const { poseMol } = await later('chem/newman');
    const { readMolfile } = await import('../src/io/chem-formats');
    // methylammonium: N carries the formal charge +1 (a "M  CHG" line, as the CTfile format writes one)
    const mb = ['', '  made for a test', '',
      '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.5000    0.0000    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0', 'M  CHG  1   2   1', 'M  END', ''].join('\n');
    const mol = poseMol([6, 7], [[0, 1]], readMolfile(mb));
    expect(mol.atoms.map((a: { charge: number }) => a.charge)).toEqual([0, 1]);
    // and the drawn pose Newman builds from the 3-D model's atoms keeps those charges (the method of newmanWork, run here)
    const at = mainText.indexOf('    async drawn(rev: boolean): Promise<NewmanConformer | string> {');
    const method = mainText.slice(at, mainText.indexOf('\n    },\n', at) + 7);
    let seen: { atoms: { charge: number }[] } | null = null;
    const src = 'const o = {\n' + method + '\n};';
    const drawn = runnable<{ drawn(rev: boolean): Promise<unknown> }>(src.replace(/Promise<NewmanConformer \| string>/, 'Promise<unknown>'), 'o', {
      model3d: { pose: async () => ({ pose: { z: [6, 7], bonds: [[0, 1]], pts: [[0, 0, 0], [1.5, 0, 0]] } }) },
      depthCues: () => [], srcDoc: { style: { bondLength: 14.4 } }, ex: { molblock: mb }, stereoReady: Promise.resolve(),
      readMolfile, poseMol, sameAtomOrder: () => true, mismatch: 'mismatch', modelFor: async () => null, ends: () => [0, 1], conformerRuns: { want: () => {} },
      newmanView: (m: { atoms: { charge: number }[] }) => { seen = m; return {}; }, drawn: () => null,
    }).drawn;
    await drawn(false);
    expect(seen!.atoms.map((a) => a.charge)).toEqual([0, 1]);
    // a 3-D model that numbers its atoms differently is refused, as before
    const refused = runnable<{ drawn(rev: boolean): Promise<unknown> }>(src.replace(/Promise<NewmanConformer \| string>/, 'Promise<unknown>'), 'o', {
      model3d: { pose: async () => ({ pose: { z: [6, 7], bonds: [[0, 1]], pts: [[0, 0, 0], [1.5, 0, 0]] } }) },
      depthCues: () => [], srcDoc: { style: {} }, ex: { molblock: mb }, stereoReady: Promise.resolve(),
      readMolfile, poseMol, sameAtomOrder: () => false, mismatch: 'mismatch', modelFor: async () => null, ends: () => [0, 1], conformerRuns: { want: () => {} }, newmanView: () => ({}), drawn: () => null,
    }).drawn;
    expect(await refused(false)).toBe('mismatch');
  });
});

describe('Pasting text that only looks like chemistry', () => {
  it('Pasting text that only looks like chemistry ▸ prose with M  END is left for a text box without a message', async () => {
    const sd = await import('../src/io/sd-paste');
    const chemFormats = await import('../src/io/chem-formats');
    const flashes: string[] = [];
    const doc = new Doc();
    const pasteChemistry = runnable<(t: string, quiet?: boolean) => Promise<boolean>>(mainBody('async function pasteChemistry('), 'pasteChemistry', {
      chem: { ready: true }, engineDownText: () => '', pastePoint: () => ({ x: 0, y: 0 }), isRxn: () => false, isReactionSmiles: () => false,
      pasteReaction: async () => true, sameDrawing: () => ({ left: () => false }), pastedRecords: sd.pastedRecords, pastedRecordsNote: sd.pastedRecordsNote,
      is3D: () => false, flatten3D: async () => ({}), flattenNote: () => '', cxSmiles: () => null, cxSmilesLeftOut: () => [], Doc, addMolfile: chemFormats.addMolfile,
      askStereoGroups: async () => 'renumber', addMolfileRow: sd.addMolfileRow, doc, editor: { placeClear: () => {} }, selectNewAtoms: () => {},
      queryNotes: chemFormats.queryNotes, molfileQueryNotes: chemFormats.molfileQueryNotes, keepPasteInside: async () => {}, placingPage: () => undefined,
      flash: (m: string) => flashes.push(m),
    });
    const prose = 'The file ends with the line\nM  END\nwhich is how a molfile finishes.';
    // quiet (a paste that may become a text box): not taken, nothing said
    expect(await pasteChemistry(prose, true)).toBe(false);
    expect(flashes).toEqual([]);
    expect(doc.atoms.size).toBe(0);
    // not quiet (the Paste Chemistry command): the error is still said
    expect(await pasteChemistry(prose, false)).toBe(true);
    expect(flashes.join(' ')).toMatch(/could not be read/);
    // a real molfile (its fourth line the counts line) cut short is answered even on a quiet paste
    flashes.length = 0;
    const cut = 'Example\n  Chemweave\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
    expect(await pasteChemistry(cut, true)).toBe(true);
    expect(flashes.length).toBe(1);
    expect(doc.atoms.size).toBe(0);
  });

  it('Pasting text that only looks like chemistry ▸ a molfile with no atoms is pasted as text', async () => {
    const sd = await import('../src/io/sd-paste');
    const chemFormats = await import('../src/io/chem-formats');
    const flashes: string[] = [];
    const doc = new Doc();
    const pasteChemistry = runnable<(t: string, quiet?: boolean) => Promise<boolean>>(mainBody('async function pasteChemistry('), 'pasteChemistry', {
      chem: { ready: true }, engineDownText: () => '', pastePoint: () => ({ x: 0, y: 0 }), isRxn: () => false, isReactionSmiles: () => false,
      pasteReaction: async () => true, sameDrawing: () => ({ left: () => false }), pastedRecords: sd.pastedRecords, pastedRecordsNote: sd.pastedRecordsNote,
      is3D: () => false, flatten3D: async () => ({}), flattenNote: () => '', cxSmiles: () => null, cxSmilesLeftOut: () => [], Doc, addMolfile: chemFormats.addMolfile,
      askStereoGroups: async () => 'renumber', addMolfileRow: sd.addMolfileRow, doc, editor: { placeClear: () => {} }, selectNewAtoms: () => {},
      queryNotes: chemFormats.queryNotes, molfileQueryNotes: chemFormats.molfileQueryNotes, keepPasteInside: async () => {}, placingPage: () => undefined,
      flash: (m: string) => flashes.push(m),
    });
    const empty = 'Example\n  Chemweave\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n';
    // quiet: nothing was added, so the text is pasted as text (false), with nothing said
    expect(await pasteChemistry(empty, true)).toBe(false);
    expect(flashes).toEqual([]);
    expect(doc.atoms.size).toBe(0);
  });

  it('Pasting text that only looks like chemistry ▸ A>B>C style text is pasted without a false reaction error', async () => {
    const reaction = await import('../src/chem/reaction-io');
    const chemFormats = await import('../src/io/chem-formats');
    const flashes: string[] = [];
    const doc = new Doc();
    const text = 'Menu>Edit>Settings';
    expect(reaction.isReactionSmiles(text)).toBe(true);
    const pasteReaction = runnable<(t: string, c: { x: number; y: number }, quiet?: boolean) => Promise<boolean>>(mainBody('async function pasteReaction('), 'pasteReaction', {
      is3D: () => false, flatten3D: async (m: string) => ({ molblock: m, failed: false }),
      askStereoGroups: async () => 'renumber', reactionFileGroups: reaction.reactionFileGroups,
      isRxn: reaction.isRxn, parseRxn: reaction.parseRxn, splitReactionSmiles: reaction.splitReactionSmiles, readMolfile: chemFormats.readMolfile,
      countQueries: chemFormats.countQueries, queryNotes: chemFormats.queryNotes, addMolfile: chemFormats.addMolfile, doc,
      chem: { smilesToMol: async () => null }, sameDrawing: () => ({ left: () => false }), flash: (m: string) => flashes.push(m),
      finishTyping: () => {}, renderer: { useStyle: () => {} }, editor: {}, placingPage: () => null,
    });
    // quiet: left for a text box (false), with nothing said
    expect(await pasteReaction(text, { x: 0, y: 0 }, true)).toBe(false);
    expect(flashes).toEqual([]);
    // the paste command passes its quiet flag on
    expect(mainBody('async function pasteChemistry(')).toContain('pasteReaction(text.trim(), c, quiet)');
  });

  it('Pasting text that only looks like chemistry ▸ a reaction SMILES pasted while the engine is down says so, even quietly', async () => {
    const reaction = await import('../src/chem/reaction-io');
    const chemFormats = await import('../src/io/chem-formats');
    const flashes: string[] = [];
    const doc = new Doc();
    const pasteReaction = runnable<(t: string, c: { x: number; y: number }, quiet?: boolean) => Promise<boolean>>(mainBody('async function pasteReaction('), 'pasteReaction', {
      is3D: () => false, flatten3D: async (m: string) => ({ molblock: m, failed: false }),
      askStereoGroups: async () => 'renumber', reactionFileGroups: reaction.reactionFileGroups,
      isRxn: reaction.isRxn, parseRxn: reaction.parseRxn, splitReactionSmiles: reaction.splitReactionSmiles, readMolfile: chemFormats.readMolfile,
      countQueries: chemFormats.countQueries, queryNotes: chemFormats.queryNotes, addMolfile: chemFormats.addMolfile, doc,
      chem: { smilesToMol: async () => { throw new Error('The chemistry engine stopped.'); } }, sameDrawing: () => ({ left: () => false }), flash: (m: string) => flashes.push(m),
      finishTyping: () => {}, renderer: { useStyle: () => {} }, editor: {}, placingPage: () => null,
    });
    // ethene and hydrogen to ethane (a textbook hydrogenation)
    expect(await pasteReaction('C=C.[H][H]>>CC', { x: 0, y: 0 }, true)).toBe(true);
    expect(flashes).toEqual(['The chemistry engine stopped.']);
  });
});

describe('Add ID Label and Add Caption', () => {
  it('Add ID Label and Add Caption ▸ a structure deleted while the engine works gets no caption at the corner', async () => {
    const tied = await import('../src/editor/tied-look');
    const attached = await import('../src/editor/attached');
    const text = await import('../src/richtext');
    const doc = new Doc();
    const m = plainMeasure(doc);
    const { f } = doc.edit('build', () => {
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(30, 0, 6).id;
      doc.addBond(a, b, 1);
      return { f: new Set([a, b]) };
    });
    const typed: number[] = [];
    const addTiedText = runnable<(role: 'label' | 'caption') => Promise<void>>(mainBody('async function addTiedText('), 'addTiedText', {
      chosenStructures: () => [f], flash: () => {}, WHY: { structure: '' }, editor: { measure: () => m, nextCompoundNumber: () => 1, changed: () => {}, typeInto: (id: number) => typed.push(id), clearSelection: () => {}, sel: { captions: new Set() } },
      sameDrawing: () => ({ left: () => false }), numbering: { same: true, style: 'numbers', prefix: '', suffix: '' },
      // (the structure is deleted while its key is being worked out)
      structureKeys: async () => { doc.edit('Delete', () => { for (const a of [...f]) doc.removeAtom(a); }); return new Map(); },
      doc, oneBySalt: (await import('../src/ui/shell-guards')).oneBySalt, saltFragment: (await import('../src/chem/species')).saltFragment, plainText: text.plainText, idText: (await import('../src/chem/compound-numbers')).idText, lookCaption: tied.lookCaption, placeAttached: attached.placeAttached,
    });
    await addTiedText('label');
    expect(doc.atoms.size).toBe(0);
    expect(doc.captions.size).toBe(0);
    expect(typed).toEqual([]);
  });
});

describe('Small texts in main.ts', () => {
  it('Small texts in main.ts ▸ the Map Atoms message reads plainly when numbers or highlights were kept', async () => {
    const { mapNotes } = await later('morph/atom-map-note');
    const res = { numbers: new Map([[1, 1], [2, 2], [3, 2]]), steps: 1, made: [1], broken: [], unmatched: 0, errors: [] };
    expect(mapNotes(res, { keptNumbers: 1, keptColours: 0 })).toBe('Mapped 2 atoms across 1 step. 1 bond made, 0 broken. 1 atom number you added was kept.');
    expect(mapNotes(res, { keptNumbers: 3, keptColours: 2 })).toBe('Mapped 2 atoms across 1 step. 1 bond made, 0 broken. 3 atom numbers you added were kept. 2 highlights you added were kept.');
    expect(mapNotes({ ...res, steps: 2, unmatched: 2, errors: ['x'] }, { keptNumbers: 0, keptColours: 1 }))
      .toBe('Mapped 2 atoms across 2 steps. 1 bond made, 0 broken. 2 product atoms have no starting-material atom (from a reagent?). 1 highlight you added was kept. Pairs saved in Animate Reaction omitted: x.');
    expect(mapNotes(res, { keptNumbers: 0, keptColours: 0 })).not.toContain('kept');
  });

  it('Small texts in main.ts ▸ the Chain window note has no dangling phrase and says toolbar', async () => {
    const at = mainText.indexOf('editor.askChainLength = async (last) => {');
    expect(at).toBeGreaterThan(-1);
    const src = 'const askChainLength = ' + mainText.slice(at + 'editor.askChainLength = '.length, mainText.indexOf('\n};\n', at) + 2);
    const asked: { note?: string; name?: string }[] = [];
    const run = (answer: unknown) => runnable<(last: number) => Promise<number | null>>(src, 'askChainLength', {
      ask: async (_t: string, fields: { name: string }[], o: { note: string }) => { asked.push({ note: o.note, name: fields[0].name }); return answer; },
      sameDrawing: () => ({ left: () => false }),
    });
    expect(await run({ n: '7' })(5)).toBe(7);
    expect(asked[0]).toEqual({ name: 'n', note: 'Clicking an atom adds a chain of this many atoms. Alt+click draws the same number again without asking.' });
    // a cancelled window, and a count under 1, draw nothing
    expect(await run(null)(5)).toBeNull();
    expect(await run({ n: '0' })(5)).toBeNull();
  });
});

describe('3-D Rotation key views', () => {
  it('3-D Rotation key views ▸ nothing is set when the slide changes while the real shape is made', async () => {
    const at = mainText.indexOf('  keyViews: async (atom, views, dur) => {');
    expect(at).toBeGreaterThan(-1);
    const src = 'const keyViews = ' + mainText.slice(at + '  keyViews: '.length, mainText.indexOf('\n  },\n});', at) + 4);
    const doc = new Doc();
    const atom = doc.edit('build', () => doc.addAtom(0, 0, 6).id);
    let leftChecks = 0;
    let slideChanged = false;
    const flashes: string[] = [];
    const keyViews = runnable<(a: number, v: unknown[], d: number) => Promise<{ views: unknown[]; dur: number } | null>>(src, 'keyViews', {
      doc, Doc, flash: (m: string) => flashes.push(m),
      sameDrawing: () => ({ left: () => { leftChecks++; return slideChanged; } }),
      askKeyViews: async () => ({ views: [{}], dur: 1, real: true }),
      editor: { perspectiveHost: null, realShape: async () => { slideChanged = true; return null; }, },
    });
    expect(await keyViews(atom, [], 1)).toBeNull();
    expect(leftChecks).toBeGreaterThanOrEqual(2);
  });

  it('3-D Rotation key views ▸ the real shape is not made on another slide that came up meanwhile, and the person is told', async () => {
    const at = mainText.indexOf('  keyViews: async (atom, views, dur) => {');
    const src = 'const keyViews = ' + mainText.slice(at + '  keyViews: '.length, mainText.indexOf('\n  },\n});', at) + 4);
    const doc = new Doc();
    const atom = doc.edit('build', () => doc.addAtom(0, 0, 6).id);
    let slideChanged = false;
    const flashes: string[] = [];
    let made = 0;
    // (realShape as the editor has it: the shape is built while the engine works, then put on the drawing unless told not to)
    const realShape = async (_a: number, _d?: Doc, still: () => boolean = () => true) => { slideChanged = true; if (!still()) return 'gone'; made++; return null; };
    const keyViews = runnable<(a: number, v: unknown[], d: number) => Promise<unknown>>(src, 'keyViews', {
      doc, Doc, flash: (m: string) => flashes.push(m), sameDrawing: () => ({ left: () => slideChanged }),
      askKeyViews: async () => ({ views: [{}], dur: 1, real: true }), editor: { perspectiveHost: null, realShape },
    });
    expect(await keyViews(atom, [], 1)).toBeNull();
    expect(made).toBe(0);
    expect(flashes.join(' ')).toMatch(/another slide came up/);
  });
});

describe('Settings that change how labels are drawn', () => {
  it('Settings that change how labels are drawn ▸ the axial chirality style drops the painted tiles', () => {
    const doc = new Doc();
    const axialStyle = { helicity: false };
    let scenes = 0;
    const showHelicity = runnable<(on: boolean) => void>(mainBody('function showHelicity('), 'showHelicity', { axialStyle, doc, stylePanel: { refresh: () => {} }, editor: { requestScene: () => { scenes++; } } });
    doc.allDirty = false;
    showHelicity(true);
    expect(axialStyle.helicity).toBe(true);
    expect(doc.allDirty).toBe(true);
    expect(scenes).toBe(1);
    // an unchanged choice leaves the tiles alone
    doc.allDirty = false;
    showHelicity(true);
    expect(doc.allDirty).toBe(false);
  });

  /**
   * A function of main.ts run with the names it uses taken from `deps`, and the other names of the app
   * listed in `standIns` each a harmless stand-in (anything read from it, called or assigned is accepted),
   * so a settings function that touches the whole app can be run for the few things a test looks at.
   * Any other name of the app it reaches is an error: a change to the function that makes it use
   * something new shows here, rather than being quietly stood in for.
   */
  function runWithStandIns<T>(src: string, name: string, deps: Record<string, unknown>, standIns: readonly string[]): T {
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const stand: unknown = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? (done?: (v: unknown) => unknown) => Promise.resolve().then(() => done?.(undefined)) : k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? () => ({ next: () => ({ done: true, value: undefined }) }) : typeof k === 'symbol' ? undefined : stand), apply: () => stand, construct: () => stand as object, set: () => true });
    const allowed = new Set(standIns);
    const scope = new Proxy({}, {
      has: (_t, k) => typeof k === 'string' && (k in deps || !(k in globalThis)),
      get: (_t, k) => {
        if (k === Symbol.unscopables) return undefined;
        if (typeof k !== 'string') return undefined;
        if (k in deps) return deps[k];
        if (allowed.has(k)) return stand;
        throw new Error(`${name} uses ${k}, which the test neither passes in nor lists as a stand-in`);
      },
    });
    return new Function('scope', `with (scope) { ${js}; return ${name}; }`)(scope) as T;
  }
  /** The names of the app drawingPreferences and applySettings reach that the tests below need nothing from. */
  const PREF_STAND_INS = [
    'GROUP_ANSWERS', 'GROUP_CHOICES', 'PASTE_MODES', 'answersStyle', 'cleanAnswers', 'pasteQuestions', 'setFileAnswers',
    'ALKYL_LOOK_CHOICES', 'ARROW_GAP_MAX', 'STEREO_SIZE_MAX', 'STEREO_SIZE_MIN', 'showStereoLook', 'stereoLook', 'BOND_END_CHOICES', 'FOCAL_LOOKS', 'LENGTH_UNITS', 'alkylPrefs', 'arrowGap',
    'arrowGaps', 'arrowRules', 'autoArrowGap', 'axialStyle', 'chiralPrefs', 'donorStereo', 'labelTips', 'linkLook', 'matchStructure', 'parseAlkylLook', 'resonanceTips',
    'refreshKeys', 'setFocalDefault', 'setWarnLook', 'showArrowProducts', 'showDonorStereo', 'showGroupTips', 'showHelicity',
    'storeSettings', 'straightenLinear'
  ];
  const APPLY_STAND_INS = [
    'chairPrefs', 'chairPanel', 'view3dPrefs', 'viewer3d',
    'pasteQuestions',
    'withRenamedTools', 'RENAMED_TOOLS', 'setNudge', 'showStereoLook', 'wheelPref',
    'showInk',
    '$', 'addNicknames', 'alkylPrefs', 'applyModeColours', 'applyRibbons', 'applySlidePanes', 'applySplitWidth',
    'arrowGaps', 'arrowRules', 'resonanceTips', 'autoFoldRibbon', 'chemPanes', 'chemText', 'chiralPrefs', 'dark', 'docBoxPrefs', 'docMode',
    'docPagePrefs', 'docRead', 'docRulerPrefs', 'electronPrefs', 'favoriteStrips', 'formulaBarPrefs', 'guidesOn',
    'haptoLook', 'iPadApp', 'keymap', 'labelPrefs', 'liveLink', 'livePrefs', 'matchStructure', 'modeColours',
    'modeStyles', 'ownNicknames', 'ownStyles', 'parseDocPins', 'placeSidePanel', 'placeTabs', 'placeTextBar',
    'placeTitleBar', 'quickBar', 'refreshAlignTips', 'refreshDistributeTips', 'refreshKeys', 'renderRecent', 'ribbonChosen', 'rulerPrefs',
    'setAnalysisPrefs', 'setAppTheme', 'setDensity', 'setFocalDefault', 'setIconLook', 'setIconSet', 'setMenusInFile',
    'setMotion', 'setWarningSwitches', 'refreshWarnings', 'setNewDocDesign', 'setOneColumnTools', 'setOrient', 'setPageLook', 'setPalettes',
    'setPreferredStyle', 'setReviewAuthor', 'setRibbonCollapsed', 'setRibbonLook', 'setSchemePrefs', 'setShadows',
    'setShapesInk', 'setToolCells', 'setToolboxScale', 'setTouchMode', 'setTypingPrefs', 'setUiScale', 'setWarnLook',
    'contextBoxes', 'sheetMode', 'showAllRoles', 'showArrowProducts', 'showAssistantMenu', 'showChemPanes', 'showDark', 'showDevTools',
    'showDonorStereo', 'showGroupTips', 'showGuides', 'showHelicity', 'showScrollBars', 'showToolTips', 'siPreviewPrefs', 'slideLook',
    'slidePanes', 'sheetPrefs', 'smilesPrefs', 'straightenLinear', 'styleNamed', 'tickAutoSave', 'tickMethylStyle', 'tickToolboxes',
    'toolboxes', 'unitPrefs', 'useOwnTemplates', 'withoutRetired', 'ws'
  ];
  const stand: unknown = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? () => ({ next: () => ({ done: true }) }) : typeof k === 'symbol' ? undefined : stand), apply: () => stand, set: () => true });
  const looks = [{ value: 'plain' }, { value: 'boxed' }];

  it('Settings that change how labels are drawn ▸ hapto delocalization and the map-number look drop the painted tiles when changed in the Settings window', async () => {
    const doc = new Doc();
    const haptoLook = { delocalized: false };
    const mapLookPrefs = { look: 'plain' };
    let invalidated = 0, scenes = 0;
    const answer: Record<string, string> = {};
    const run = runWithStandIns<() => Promise<void>>(mainBody('async function drawingPreferences('), 'drawingPreferences', {
      doc, haptoLook, mapLookPrefs, MAP_LOOKS: looks, ask: async () => ({ ...answer }),
      renderer: { invalidate: () => { invalidated++; } }, editor: new Proxy({ requestScene: () => { scenes++; }, options: {}, focalLook: '', aids: {}, sel: { atoms: new Set() } } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : () => {}) }),
      parseFocalPrefs: () => ({}), focalPrefs: {}, bondEndPrefs: { round: 1 }, chargePrefs: { clear: false, outside: false }, depthShadePrefs: { on: false }, bondRoomPrefs: { on: true }, piTiltPrefs: { on: true }, chemText: {},
    }, PREF_STAND_INS);
    // nothing changed: the tiles are left alone
    answer.haptoDeloc = 'false';
    answer.mapLook = 'plain';
    doc.allDirty = false;
    await run();
    expect(doc.allDirty).toBe(false);
    expect(invalidated).toBe(0);
    // hapto look switched on: every tile is painted again and the caches brought up to date
    answer.haptoDeloc = 'true';
    await run();
    expect(haptoLook.delocalized).toBe(true);
    expect(doc.allDirty).toBe(true);
    expect(invalidated).toBe(1);
    // a new map-number look
    doc.allDirty = false;
    answer.mapLook = 'boxed';
    await run();
    expect(mapLookPrefs.look).toBe('boxed');
    expect(doc.allDirty).toBe(true);
    // a look the list does not have is not taken
    doc.allDirty = false;
    answer.mapLook = 'nonsense';
    await run();
    expect(mapLookPrefs.look).toBe('boxed');
    expect(doc.allDirty).toBe(false);
  });

  it.each([[false], [true]])('Settings that change how labels are drawn ▸ the methyls of a drawing that came up under the Settings window are left as they are (another drawing: %s)', async (another) => {
    let doc = new Doc();
    const first = doc, second = new Doc(), chosen: unknown[] = [];
    const run = runWithStandIns<() => Promise<void>>(mainBody('async function drawingPreferences('), 'drawingPreferences', {
      doc: new Proxy({}, { get: (_t, k) => Reflect.get(doc, k, doc) as unknown, set: (_t, k, v) => Reflect.set(doc, k, v) }), haptoLook: { delocalized: false }, mapLookPrefs: { look: 'plain' }, MAP_LOOKS: looks,
      ask: async () => { if (another) doc = second; return { methyl: 'CH3', haptoDeloc: 'false', mapLook: 'plain' }; }, chooseMethylStyle: (...a: unknown[]) => { chosen.push(a); },
      renderer: { invalidate: () => {} }, editor: new Proxy({ options: { methylStyle: 'Me' }, focalLook: '', aids: {}, sel: { atoms: new Set() } } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : () => {}) }),
      parseFocalPrefs: () => ({}), focalPrefs: {}, bondEndPrefs: { round: 1 }, chargePrefs: { clear: false, outside: false }, depthShadePrefs: { on: false }, bondRoomPrefs: { on: true }, piTiltPrefs: { on: true }, chemText: {},
    }, PREF_STAND_INS);
    await run();
    expect(chosen).toEqual([['CH3', another ? [] : undefined]]);
    doc = first;
  });

  it('Settings that change how labels are drawn ▸ the stand-ins refuse a name of the app that is not listed', () => {
    const run = runWithStandIns<() => unknown>('function f() { listed.x = 1; return notListed(); }', 'f', {}, ['listed']);
    expect(() => run()).toThrow('f uses notListed');
    // (and names of the page, such as Math, are the page's own)
    expect(runWithStandIns<() => number>('function g() { return Math.max(1, 2); }', 'g', {}, [])()).toBe(2);
  });

  it('Settings that change how labels are drawn ▸ loaded settings drop the painted tiles', () => {
    const doc = new Doc();
    const mapLookPrefs = { look: 'plain', custom: {} };
    const run = runWithStandIns<(s: unknown) => void>(mainBody('function applySettings('), 'applySettings', {
      doc, mapLookPrefs, structuredClone: (v: unknown) => v, JSON: { parse: () => ({}), stringify: () => '' }, editor: { options: {}, focalLook: '', aids: {} }, bondEndPrefs: { round: 1 }, chargePrefs: {}, depthShadePrefs: {}, bondRoomPrefs: { on: true }, piTiltPrefs: { on: true }, focalPrefs: {},
    }, APPLY_STAND_INS);
    doc.allDirty = false;
    // (every other setting is whatever the stand-in gives)
    const own: Record<string, unknown> = { mapLook: 'boxed', mapBox: { fill: '#fff' }, bondEnds: 2, depthShade: {}, focal: {} };
    run(new Proxy(own, { get: (t, k) => (k in t ? t[k as string] : stand) }));
    expect(mapLookPrefs.look).toBe('boxed');
    expect(mapLookPrefs.custom).toEqual({ fill: '#fff' });
    expect(doc.allDirty).toBe(true);
  });
});

describe('Aligning a detached ring fill', () => {
  it('Aligning a detached ring fill ▸ its outline points move with its box', async () => {
    const { moveUnit } = await import('../src/editor/arrange');
    const doc = new Doc();
    const id = doc.edit('build', () => doc.addShape({ kind: 'ring', ring: [101, 102, 103], x1: 100, y1: 90, x2: 130, y2: 100, filled: true, poly: [{ x: 100, y: 100 }, { x: 115, y: 90 }, { x: 130, y: 100 }] } as never).id);
    doc.edit('align', () => moveUnit(doc, { atoms: [], captions: [], arrows: [], shapes: [id], box: { x1: 100, y1: 90, x2: 130, y2: 100 } }, { x: 10, y: -5 }));
    const s = doc.shapes.get(id)!;
    expect([s.x1, s.y1, s.x2, s.y2]).toEqual([110, 85, 140, 95]);
    expect(s.poly).toEqual([{ x: 110, y: 95 }, { x: 125, y: 85 }, { x: 140, y: 95 }]);
  });

  // (a fill read from a file with no ring under its corners keeps only its outline)
  const detachedFill = (doc: Doc) => doc.edit('build', () => doc.addShape({ kind: 'ring', x1: 100, y1: 90, x2: 130, y2: 100, filled: true, poly: [{ x: 100, y: 100 }, { x: 115, y: 90 }, { x: 130, y: 100 }] } as never).id);

  it('Aligning a detached ring fill ▸ Flip Horizontal mirrors its outline points with its box', async () => {
    const { mirrorX, snapshot, transform } = await later('editor/arrange');
    const doc = new Doc();
    const id = detachedFill(doc);
    const picked = { ...sel(), shapes: new Set([id]) };
    // mirrored about x = 150: x goes to 300 - x
    doc.edit('flip', () => transform(doc, snapshot(doc, picked, plainMeasure(doc)), mirrorX(150), true));
    const s = doc.shapes.get(id)!;
    expect(s.poly).toEqual([{ x: 200, y: 100 }, { x: 185, y: 90 }, { x: 170, y: 100 }]);
    expect([s.x1, s.y1, s.x2, s.y2]).toEqual([170, 90, 200, 100]);
  });

  it('Aligning a detached ring fill ▸ Rotate turns its outline points with its box', async () => {
    const { rotation, snapshot, transform } = await later('editor/arrange');
    const doc = new Doc();
    const id = detachedFill(doc);
    const picked = { ...sel(), shapes: new Set([id]) };
    // a quarter turn about (100, 100): (x, y) goes to (100 - (y - 100), 100 + (x - 100))
    doc.edit('rotate', () => transform(doc, snapshot(doc, picked, plainMeasure(doc)), rotation({ x: 100, y: 100 }, Math.PI / 2), false));
    const s = doc.shapes.get(id)!;
    const want = [{ x: 100, y: 100 }, { x: 110, y: 115 }, { x: 100, y: 130 }];
    s.poly!.forEach((p, i) => { expect(p.x).toBeCloseTo(want[i].x, 6); expect(p.y).toBeCloseTo(want[i].y, 6); });
    expect(s.x1).toBeCloseTo(100, 6); expect(s.x2).toBeCloseTo(110, 6); expect(s.y1).toBeCloseTo(100, 6); expect(s.y2).toBeCloseTo(130, 6);
  });

  it('Aligning a detached ring fill ▸ Scale grows its outline points with its box', async () => {
    const { Editor } = await later('editor/editor');
    const { Renderer } = await later('render/renderer');
    window.requestAnimationFrame = () => 0;
    const doc = new Doc();
    const id = detachedFill(doc);
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
    ed.sel.shapes = new Set([id]);
    const b = ed.selBox();
    const c = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    expect(ed.scaleSelection(2)).toBe(true);
    const s = doc.shapes.get(id)!;
    // doubled about the middle of the selection, as its box is
    const at = (p: { x: number; y: number }) => ({ x: c.x + (p.x - c.x) * 2, y: c.y + (p.y - c.y) * 2 });
    const want = [{ x: 100, y: 100 }, { x: 115, y: 90 }, { x: 130, y: 100 }].map(at);
    s.poly!.forEach((p, i) => { expect(p.x).toBeCloseTo(want[i].x, 6); expect(p.y).toBeCloseTo(want[i].y, 6); });
    expect(s.x1).toBeCloseTo(at({ x: 100, y: 90 }).x, 6);
  });
});

describe('Guide snapping', () => {
  it('Guide snapping ▸ snapping to both kinds of tick takes a nearer major tick that is off the minor grid', async () => {
    const { tickNear } = await import('../src/editor/guides');
    const g = { major: 10, minor: 6, snap: 'both' as const, snapOff: false };
    // majors at 0, 10, 20; minors at 0, 6, 12, 18: 10.4 is 0.4 from the major at 10 and 1.6 from the minor at 12
    expect(tickNear(10.4, 0, g)).toBe(10);
    // a point nearer a minor tick still goes to it, and ticks that divide evenly are unchanged
    expect(tickNear(12.5, 0, g)).toBe(12);
    expect(tickNear(10.4, 0, { ...g, major: 12, minor: 6 })).toBe(12);
  });
});

describe('Fill Rings', () => {
  it('Fill Rings ▸ a selected ring is found when a bond that was not selected cuts across it', async () => {
    const { ringsIn, fillRings } = await import('../src/chem/ring-fill');
    const doc = new Doc();
    const { perimeter, ids } = doc.edit('build', () => {
      // a four-membered ring A-B-C-D with a diagonal A-C (cyclobutane drawn with a cross bond, a bicyclo[1.1.0]butane skeleton)
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(30, 0, 6).id, c = doc.addAtom(30, 30, 6).id, d = doc.addAtom(0, 30, 6).id;
      const perimeter = [doc.addBond(a, b, 1).id, doc.addBond(b, c, 1).id, doc.addBond(c, d, 1).id, doc.addBond(d, a, 1).id];
      doc.addBond(a, c, 1);
      return { perimeter, ids: [a, b, c, d] };
    });
    const rings = ringsIn(doc, perimeter);
    expect(rings).toHaveLength(1);
    expect([...rings[0]].sort()).toEqual([...ids].sort());
    const made = doc.edit('fill', () => fillRings(doc, perimeter));
    expect(made).toHaveLength(1);
  });
});

describe('Aligning a hapto ligand', () => {
  it('Aligning a hapto ligand ▸ a ligand and its metal are one unit when its center point is not selected', async () => {
    const { units } = await import('../src/editor/arrange');
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ids = doc.edit('build', () => {
      const r = [doc.addAtom(0, 0, 6).id, doc.addAtom(L, 0, 6).id, doc.addAtom(L / 2, L * 0.8, 6).id];
      for (let i = 0; i < 3; i++) doc.addBond(r[i], r[(i + 1) % 3]);
      const c = doc.addAtom(L / 2, L * 0.27, 0, { multi: [...r], ringOf: [...r] }).id;
      const fe = doc.addAtom(L / 2, -L, 26).id;
      doc.addBond(fe, c);
      return [...r, c, fe];
    });
    const m = plainMeasure(doc);
    // the ring's three atoms and the iron, without the point at the ring's middle
    const picked = { ...sel(), atoms: new Set([ids[0], ids[1], ids[2], ids[4]]) };
    const us = units(doc, picked, m);
    expect(us).toHaveLength(1);
    expect(new Set(us[0].atoms)).toEqual(new Set([ids[0], ids[1], ids[2], ids[4]]));
    // and still one unit with the point selected too
    expect(units(doc, { ...sel(), atoms: new Set(ids) }, m)).toHaveLength(1);
  });
});

describe('Ring keys on a ring picked with Tab', () => {
  it('Ring keys on a ring picked with Tab ▸ the message does not offer Tab or Shift+Tab for the ring', async () => {
    const { Editor } = await import('../src/editor/editor');
    const { Renderer } = await import('../src/render/renderer');
    window.requestAnimationFrame = () => 0;
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    doc.edit('build', () => {
      for (let k = 0; k < 6; k++) { const t = (-90 + 60 * k) * Math.PI / 180; ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id); }
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
    });
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
    // picked with Tab (Select the Next Structure), then a ring key acts on it
    expect(ed.selectNextStructure(1)).toBe(true);
    const picked = ed.ringStep('chair');
    expect(picked).not.toMatch(/Tab/);
    expect(picked).toContain('draws it flat');
    // chosen another way (the whole drawing selected by hand), Tab does go on with the ring
    ed.sel.atoms = new Set([...doc.atoms.keys()].slice(0, 6));
    (ed as unknown as { tabPicked: string | null }).tabPicked = null;
    expect(ed.ringStep('chair')).toMatch(/Tab/);
  });
});

describe('Copy as RXN keeps AND and OR groups', () => {
  /** 2-butanol-like species: a stereocentre with an AND group (racemic), and ethanol beside it with none. */
  function build() {
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const a = doc.addAtom(0, 0, 6).id, c = doc.addAtom(20, 10, 6, { enhStereo: { type: 'and', group: 1 } } as never).id, o = doc.addAtom(20, 30, 8).id, e = doc.addAtom(40, 0, 6).id;
      doc.addBond(a, c, 1); doc.addBond(c, o, 1, 'wedge'); doc.addBond(c, e, 1);
      const x = doc.addAtom(200, 0, 6).id, y = doc.addAtom(220, 0, 6).id;
      doc.addBond(x, y, 1);
      return { first: [a, c, o, e], second: [x, y] };
    });
    return { doc, ...ids };
  }
  const roles = ['Starting material', 'Product'];
  async function run(doc: Doc, groups: number[][], roleOf = (i: number) => roles[i]) {
    const { toMolfile, savedMolfile, speciesMolfiles } = await import('../src/chem/molfile');
    const reaction = await import('../src/chem/reaction-io');
    let v3000Builds = 0;
    const said: string[] = [];
    const copied: string[] = [];
    const stepSpecies = runnable<(got: unknown, maps?: boolean, enhanced?: boolean, v3000?: boolean) => Promise<unknown[]>>(mainBody('async function stepSpecies('), 'stepSpecies', {
      doc, speciesMolfiles, toMolfile: (...a: Parameters<typeof toMolfile>) => { if (a[3]?.v3000) v3000Builds++; return toMolfile(...a); },
      savedMolfile: (...a: Parameters<typeof savedMolfile>) => { if (a[3]?.v3000) v3000Builds++; return savedMolfile(...a); }, plainText: (await import('../src/richtext')).plainText, polymerForm: () => null, isPolymer: () => false, repeatGroups: () => [], hasWildcard: () => false,
      stepMembers: () => groups.map((atoms, i) => ({ role: roleOf(i), atoms, cap: null, species: undefined })),
      chem: { analyze: async (mols: unknown[]) => ({ results: mols.map(() => ({ formula: 'C4H10O', charge: 0, mw: 74.12, smiles: 'CCO' })) }) },
    });
    const copyReaction = runnable<(as: 'smiles' | 'rxn') => Promise<void>>(mainBody('async function copyReaction('), 'copyReaction', { stepArrowNotes: () => [], polymersInOneUnit,
      chem: { ready: true }, chemistryFrom: () => undefined, editor: { hasSelection: () => true }, WHY: { copySelect: 'Select something to copy.' }, engineDownText: () => '', flash: (m: string) => said.push(m), pickedStep: () => ({ step: {}, items: [], m: {} }), stepSpecies,
      reactionSmiles: reaction.reactionSmiles, rxnBlock: reaction.rxnBlock, rxnBlockV3000: reaction.rxnBlockV3000, molNoteSentences: (await import('../src/io/chem-formats')).molNoteSentences, copyText: async (t: string, m: string) => { copied.push(t); said.push(m); },
    });
    await copyReaction('rxn');
    return { text: copied[0], said, reaction, v3000Builds };
  }

  it('Copy as RXN keeps AND and OR groups ▸ a step with an AND group is copied as RXN V3000 with its collection, and says why', async () => {
    const { doc, first, second } = build();
    const { text, said, reaction } = await run(doc, [first, second]);
    expect(text.startsWith('$RXN V3000')).toBe(true);
    // BIOVIA CTfile Formats, V3000 collections: an AND group is MDLV30/STERACn over its atoms
    expect(text).toContain('M  V30 MDLV30/STERAC1 ATOMS=(1 2)');
    // (the reason as the molfile writer gives it, the same words as Save As MOL's message)
    expect(said.join(' ')).toMatch(/RXN V3000.*V2000 can't hold and\/or stereo groups/);
    // and Paste reads it back: one starting material, one product, the group on the same atom
    const back = reaction.parseRxn(text)!;
    expect(back.reactants).toHaveLength(1);
    expect(back.products).toHaveLength(1);
    const { readMolfile } = await import('../src/io/chem-formats');
    expect(readMolfile(back.reactants[0])!.atoms).toHaveLength(4);
  });

  // An RXN V3000 file laid out as BIOVIA's "CTfile Formats" (V3000 Rxnfile) gives it: "$RXN V3000", the
  // reaction's name, the program line and a comment, then the counts on line 5 (M  V30 COUNTS reactants
  // products), each part's connection tables between M  V30 BEGIN REACTANT and END REACTANT (and PRODUCT),
  // and M  END. Written by hand here (not by this program), with more spaces after "M  V30" on some lines.
  // Butan-2-ol to 2-chlorobutane, the stereocentre (C2) in AND group 1 in both (a textbook substitution).
  const ctab = (x: string) => [
    'M  V30 BEGIN CTAB', 'M  V30 COUNTS 5 4 0 0 0', 'M  V30 BEGIN ATOM',
    'M  V30 1 C 0 0 0 0', 'M  V30 2 C 0.866 0.5 0 0', `M  V30 3 ${x} 0.866 1.5 0 0`, 'M  V30 4 C 1.732 0 0 0', 'M  V30 5 C 2.598 0.5 0 0',
    'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 2 3 CFG=1', 'M  V30 3 1 2 4', 'M  V30 4 1 4 5', 'M  V30 END BOND',
    'M  V30  BEGIN COLLECTION', 'M  V30   MDLV30/STERAC1 ATOMS=(1 2)', 'M  V30 END COLLECTION', 'M  V30  END CTAB',
  ];
  const handWritten = ['$RXN V3000', 'Example substitution', '      Example', 'Written by hand',
    'M  V30 COUNTS 1 1', 'M  V30  BEGIN REACTANT', ...ctab('O'), 'M  V30 END REACTANT', 'M  V30 BEGIN PRODUCT', ...ctab('Cl'), 'M  V30  END PRODUCT', 'M  END', ''].join('\n');

  it('Copy as RXN keeps AND and OR groups ▸ Paste reads an RXN V3000 file laid out as the CTfile documentation gives it', async () => {
    const reaction = await later('chem/reaction-io');
    const { readMolfile } = await later('io/chem-formats');
    const back = reaction.parseRxn(handWritten);
    expect(back).not.toBeNull();
    expect(back.reactants).toHaveLength(1);
    expect(back.products).toHaveLength(1);
    for (const [mb, x] of [[back.reactants[0], 'O'], [back.products[0], 'Cl']] as const) {
      const m = readMolfile(mb)!;
      expect(m.atoms.map((a: { sym: string }) => a.sym)).toEqual(['C', 'C', x, 'C', 'C']);
      expect(m.atoms[1].enh).toEqual({ type: 'and', group: 1 });
    }
  });

  it('Copy as RXN keeps AND and OR groups ▸ an AND group named in two species of an RXN V3000 file this program wrote is pasted as one group', async () => {
    const groups = await pasteBoth(handWritten.replace('      Example', '      Chemweave'));
    expect(groups).toHaveLength(2);
    expect(groups[0]).toBe(groups[1]);
    expect(groups[0]).not.toBe(1);
  });

  async function pasteBoth(text: string): Promise<number[]> {
    const reaction = await later('chem/reaction-io');
    const chemFormats = await later('io/chem-formats');
    const model = await later('model');
    const doc = new Doc();
    // the drawing already has an AND group 1 of its own, so the pasted group is numbered anew
    doc.edit('build', () => { doc.addAtom(-200, 0, 6, { enhStereo: { type: 'and', group: 1 } } as never); });
    const said: string[] = [];
    const pasteReaction = runnable<(t: string, c: { x: number; y: number }, quiet?: boolean) => Promise<boolean>>(mainBody('async function pasteReaction('), 'pasteReaction', {
      is3D: () => false, flatten3D: async (m: string) => ({ molblock: m, failed: false }),
      askStereoGroups: async () => 'renumber', reactionFileGroups: reaction.reactionFileGroups,
      isRxn: reaction.isRxn, parseRxn: reaction.parseRxn, splitReactionSmiles: reaction.splitReactionSmiles, readMolfile: chemFormats.readMolfile,
      countQueries: chemFormats.countQueries, queryNotes: chemFormats.queryNotes, addMolfile: chemFormats.addMolfile, doc, reactionGroupNames: reaction.reactionGroupNames,
      enhancedGroupsFor: model.enhancedGroupsFor, enhancedGroupsFrom: model.enhancedGroupsFrom, usedStereoGroups: model.usedStereoGroups, rxnWrittenHere: reaction.rxnWrittenHere, chem: { smilesToMol: async () => null }, sameDrawing: () => ({ left: () => false }), flash: (m: string) => said.push(m),
      finishTyping: () => {}, renderer: { useStyle: () => {}, captionFrame: () => ({ x1: 0, y1: 0, x2: 5, y2: 5 }) },
      editor: { measure: () => plainMeasure(doc), placeClear: () => {}, cleanUpReaction: () => {}, changed: () => {} },
      placingPage: () => null, atomsBox: (await later('editor/arrange')).atomsBox, newArrowSizes: (await later('style')).newArrowSizes, selectPastedReaction: () => {}, keepPasteInside: async () => {}, keepPasteInsideTold: async () => null,
      pastedReactionNote: (await later('editor/can-run')).pastedReactionNote,
      moveStructure: (await later('chem/move-structure')).moveStructure,
    });
    expect(await pasteReaction(text, { x: 0, y: 0 })).toBe(true);
    expect(said).toEqual([]);
    return [...doc.atoms.values()].filter((a) => a.enhStereo && a.x !== -200).map((a) => a.enhStereo!.group ?? 1);
  }

  // (another program's file numbers each species' groups from 1, as a molfile does: BIOVIA CTfile Formats, V3000
  // collections belong to their own connection table; the two species' AND 1 groups are two groups; outside review of #1110)
  it('Copy as RXN keeps AND and OR groups ▸ the AND groups of two species of an RXN V3000 file from another program stay two groups', async () => {
    const groups = await pasteBoth(handWritten);
    expect(groups).toHaveLength(2);
    expect(groups[0]).not.toBe(groups[1]);
    expect(groups).not.toContain(1);
  });

  it('Copy as RXN keeps AND and OR groups ▸ a step of more than 999 starting materials is copied as RXN V3000', async () => {
    const doc = new Doc();
    const species = doc.edit('build', () => Array.from({ length: 1001 }, (_, i) => [doc.addAtom(i * 30, 0, 6).id]));
    const { text, said } = await run(doc, species, () => 'Starting material');
    expect(text.startsWith('$RXN V3000')).toBe(true);
    expect(text).toContain('M  V30 COUNTS 1001 0');
    expect(said.join(' ')).toMatch(/RXN V3000.*V2000 can't hold more than 999 molecules/);
  });

  it('Copy as RXN keeps AND and OR groups ▸ a step with none is still copied as RXN V2000', async () => {
    const doc = new Doc();
    const ids = doc.edit('build', () => { const x = doc.addAtom(0, 0, 6).id, y = doc.addAtom(20, 0, 8).id; doc.addBond(x, y, 1); const p = doc.addAtom(200, 0, 6).id, q = doc.addAtom(220, 0, 8).id; doc.addBond(p, q, 2); return [[x, y], [p, q]]; });
    const { text, said, v3000Builds } = await run(doc, ids);
    expect(text.startsWith('$RXN\n')).toBe(true);
    // (no V3000 molfile is made for a step that doesn't need one)
    expect(v3000Builds).toBe(0);
    expect(said.join(' ')).toBe('Copied the reaction as an RXN file.');
  });
});

describe('Smart Scheme gallery height', () => {
  // (loaded first, on its own time: on a busy machine the gallery's modules alone can take most of a test's 5 s)
  beforeAll(async () => { await later('ui/smart-gallery'); }, 60000);
  it('Smart Scheme gallery height ▸ the gallery is fitted again when a taller tab is shown, keeping where it was scrolled to', async () => {
    const { showSmartGallery, closeSmartGallery } = await later('ui/smart-gallery');
    const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    const realTop = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    // (jsdom has no layout: the gallery is 200 px tall on the Layouts tab and 640 px on the Cycles tab, and keeps a scroll place)
    const cyclesShown = (g: HTMLElement) => !(g.querySelector('[data-sg-page="cycles"]') as HTMLElement | null)?.hidden;
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.classList.contains('smart-gallery') ? (cyclesShown(this) ? 640 : 200) : 0; } });
    const scrolled = new WeakMap<Element, number>();
    Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get(this: Element) { return scrolled.get(this) ?? 0; }, set(this: Element, v: number) { scrolled.set(this, (this as HTMLElement).style?.maxHeight ? v : 0); } });
    const was = innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
    try {
      void showSmartGallery({ anchor: { getBoundingClientRect: () => ({ bottom: 300 }) } as unknown as HTMLElement, work: { left: 0, top: 0, right: 800 }, preview: () => '<svg xmlns="http://www.w3.org/2000/svg"/>', selected: 0, canConvert: false, styleKey: 'test-937', initialTab: 'layouts' });
      const el = document.querySelector('.smart-gallery') as HTMLElement;
      expect(el.style.top).toBe('304px');
      for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
      el.scrollTop = 30;
      // (as a browser has it: taking the height limit off lets the gallery grow to its content, which has nothing to scroll,
      // so the place it was scrolled to is lost for good; the gallery has to put it back after the limit is set again)
      let limit = el.style.maxHeight;
      Object.defineProperty(el.style, 'maxHeight', { configurable: true, get: () => limit, set: (v: string) => { if (!v) scrolled.set(el, 0); limit = v; } });
      (el.querySelector('[data-sg-tab="cycles"]') as HTMLButtonElement).click();
      // now 640 px tall in a 600 px window: it moves up and may use the room there is
      expect(el.style.top).toBe('8px');
      expect(el.style.maxHeight).toBe('584px');
      expect(el.scrollTop).toBe(30);
    } finally {
      closeSmartGallery();
      document.body.innerHTML = '';
      if (real) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', real); else delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight;
      if (realTop) Object.defineProperty(Element.prototype, 'scrollTop', realTop);
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: was });
    }
  });
});

describe('Highlight effects in the CDXML writer', () => {
  it('Highlight effects in the CDXML writer ▸ a glowing highlight adds no shape of its own to the file', async () => {
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const make = (glow: boolean) => {
      const doc = new Doc();
      doc.edit('build', () => {
        const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(30, 0, 8).id;
        doc.addBond(a, b, 1);
        doc.updateAtom(a, { highlight: '#ffd966', hl: { glow, shadow: glow } });
      });
      return writeCdxml(doc);
    };
    const shapes = (x: string) => (x.match(/<(graphic|curve|arrow|rectangle|oval|polygon)\b/g) ?? []).length;
    // (ChemDraw draws the highlight from highlightColor itself; the look rides in a hidden tag, so nothing is drawn twice)
    expect(shapes(make(true))).toBe(shapes(make(false)));
    expect(make(true)).toContain('highlightColor=');
  });
});

describe('Drawing Style redraw everything', () => {
  it('Drawing Style redraw everything ▸ clears the widths and spacings that new work only left on each bond', async () => {
    const { applyStyle } = await import('../src/drawing-styles');
    const { ACS_1996, bondWidths } = await import('../src/style');
    // (plumbing: the style numbers are invented, as in tests/drawing-styles-818.test.ts)
    const NEXT = { ...ACS_1996, name: 'Other', lineWidth: 1, boldWidth: 4, hashSpacing: 3.5, marginWidth: 2.5, bondLength: 20, bondSpacing: 25 };
    const d = new Doc();
    d.style = { ...ACS_1996 };
    const wedge = d.edit('make', () => { const c = d.addAtom(0, 0, 6), n = d.addAtom(14.4, 0, 7); return d.addBond(c.id, n.id, 1, 'hashWedge').id; });
    // first a style for new work only: the bond keeps its old look as its own settings
    d.edit('style', () => applyStyle(d, NEXT, 'new-only'));
    const own = d.bonds.get(wedge)!;
    expect(own.hashSpacing).toBeDefined();
    expect(own.bondSpacing).toBeDefined();
    // then the old look is redrawn in a style for everything: the bond follows it
    const third = { ...ACS_1996, name: 'Third', lineWidth: 0.8, boldWidth: 3, hashSpacing: 2.5, marginWidth: 1.7, bondLength: 17, bondSpacing: 22 };
    d.edit('style', () => applyStyle(d, third, 'restyle'));
    const b = d.bonds.get(wedge)!;
    for (const k of ['boldWidth', 'hashSpacing', 'marginWidth', 'bondLength', 'bondSpacing'] as const) expect(b[k], k).toBeUndefined();
    expect(bondWidths(d.style, b).hashSpacing).toBe(2.5);
    expect(bondWidths(d.style, b).bondSpacing).toBe(22);
  });

  it('Drawing Style redraw everything ▸ clears the label font and bold that new work only left on each atom', async () => {
    const { applyStyle } = await later('drawing-styles');
    const { ACS_1996 } = await later('style');
    // (plumbing: the fonts and faces are invented)
    const d = new Doc();
    d.style = { ...ACS_1996, labelFont: 'Arial', labelFace: 0 };
    const n = d.edit('make', () => { const c = d.addAtom(0, 0, 6), x = d.addAtom(14.4, 0, 7); d.addBond(c.id, x.id, 1); return x.id; });
    d.edit('style', () => applyStyle(d, { ...ACS_1996, name: 'Other', labelFont: 'Times New Roman', labelFace: 1 }, 'new-only'));
    expect(d.atoms.get(n)!.font).toBe('Arial');
    expect(d.atoms.get(n)!.face).toBe(0);
    d.edit('style', () => applyStyle(d, { ...ACS_1996, name: 'Third', labelFont: 'Helvetica', labelFace: 1 }, 'restyle'));
    expect(d.atoms.get(n)!.font).toBeUndefined();
    expect(d.atoms.get(n)!.face).toBeUndefined();
  });
});

describe('Pane edges and the ruler', () => {
  it('Pane edges and the ruler ▸ a Control-click on a Mac does not start a drag of a toolbox by its title, and a plain click does', async () => {
    const { Toolboxes } = await later('ui/toolboxes');
    const was = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform');
    Object.defineProperty(Navigator.prototype, 'platform', { configurable: true, get: () => 'MacIntel' });
    try {
      // (only the toolbox's frame is made, with its drag counted instead of done)
      let drags = 0;
      const tb = Object.create(Toolboxes.prototype) as { frame(d: unknown): HTMLElement; drag(): void; hooks: unknown };
      tb.hooks = { get: () => ({ places: {}, locked: false }), set: () => {}, work: () => document.body, customize: () => {} };
      tb.drag = () => { drags++; };
      const f = tb.frame({ id: 'own-test', title: 'Test', build: () => {} });
      const head = f.querySelector('.tb-title')!;
      const press = (init: PointerEventInit) => head.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, ...init }));
      press({ button: 0, ctrlKey: true });
      expect(drags).toBe(0);
      press({ button: 0 });
      expect(drags).toBe(1);
    } finally {
      if (was) Object.defineProperty(Navigator.prototype, 'platform', was); else delete (Navigator.prototype as unknown as Record<string, unknown>).platform;
    }
  });

  it('Pane edges and the ruler ▸ a Control-click on a Mac does not start a ruler drag, and a plain click does', async () => {
    const { Ruler } = await import('../src/ui/ruler');
    const seen = { ResizeObserver: (globalThis as { ResizeObserver?: unknown }).ResizeObserver };
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
    const was = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform');
    Object.defineProperty(Navigator.prototype, 'platform', { configurable: true, get: () => 'MacIntel' });
    try {
      let reads = 0;
      const host = { geometry: () => { reads++; return null; }, setParas: () => {}, focus: () => {} };
      const el = document.createElement('div');
      const ruler = new Ruler(el, host);
      void ruler;
      const canvas = el.querySelector('canvas')!;
      const press = (init: PointerEventInit) => canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, ...init }));
      // (a Control-click is the Mac's right-click: its menu takes the release, so the drag would never end)
      press({ button: 0, ctrlKey: true });
      expect(reads).toBe(0);
      press({ button: 2 });
      expect(reads).toBe(0);
      press({ button: 0 });
      expect(reads).toBe(1);
    } finally {
      if (was) Object.defineProperty(Navigator.prototype, 'platform', was); else delete (Navigator.prototype as unknown as Record<string, unknown>).platform;
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = seen.ResizeObserver;
    }
  });
});

describe('The Live Preview grip', () => {
  // (the SI Project code is large: loading it is not part of the first test's time)
  beforeAll(async () => { await import('../src/ui/si-mode'); }, 60000);
  const pointer = (type: string, x: number, o: { button?: number; buttons?: number } = {}) => {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, button: o.button ?? 0, buttons: o.buttons ?? 0 }) as MouseEvent & { pointerId: number };
    Object.assign(e, { pointerId: 1 });
    return e;
  };
  async function gripOf() {
    const { SiMode } = await import('../src/ui/si-mode');
    localStorage.removeItem('si.livePreviewWidth');
    const pane = document.createElement('div');
    document.body.replaceChildren(pane);
    pane.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, x: 0, y: 0, toJSON: () => ({}) });
    const self = { pane, live: { view: null }, pageCollapsed: false, syncScroll: false, setLive: () => {}, setPageCollapsed: () => {}, setSyncScroll: () => {} };
    const made = (SiMode.prototype as unknown as { livePane: (this: unknown) => { el: HTMLElement } }).livePane.call(self);
    pane.append(made.el);
    // (the preview itself is the right-hand 400 px of the pane: a drag measures from its right edge, not the pane's,
    // which the Reviewing Pane's width stands in front of while that pane is open)
    const wrap = made.el;
    wrap.getBoundingClientRect = () => ({ left: 600, top: 0, right: 1000, bottom: 700, width: 400, height: 700, x: 600, y: 0, toJSON: () => ({}) }) as DOMRect;
    const grip = made.el.querySelector<HTMLElement>('.si-live-grip')!;
    grip.setPointerCapture = () => {};
    return { pane, grip };
  }

  it('The Live Preview grip ▸ is not moved by a right-click', async () => {
    const { pane, grip } = await gripOf();
    grip.dispatchEvent(pointer('pointerdown', 700, { button: 2, buttons: 2 }));
    grip.dispatchEvent(pointer('pointermove', 500, { buttons: 2 }));
    expect(pane.style.getPropertyValue('--si-live-w')).toBe('');
  });

  it('The Live Preview grip ▸ moves by the arrow keys from the width the preview has, not the whole pane’s', async () => {
    const { pane, grip } = await gripOf();
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    expect([pane.style.getPropertyValue('--si-live-w'), localStorage.getItem('si.livePreviewWidth')]).toEqual(['416px', '416px']);
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(pane.style.getPropertyValue('--si-live-w')).toBe('');
  });

  it('The Live Preview grip ▸ keeps its width, and saves none, when the browser calls the drag off', async () => {
    const { pane, grip } = await gripOf();
    grip.dispatchEvent(pointer('pointerdown', 700, { buttons: 1 }));
    grip.dispatchEvent(pointer('pointermove', 500, { buttons: 1 }));
    // (the preview is as wide as the pane's right edge is from the pointer)
    expect(pane.style.getPropertyValue('--si-live-w')).toBe('500px');
    grip.dispatchEvent(pointer('pointercancel', 500));
    expect(pane.style.getPropertyValue('--si-live-w')).toBe('');
    expect(localStorage.getItem('si.livePreviewWidth')).toBeNull();
  });

  it('The Live Preview grip ▸ is dragged from the preview’s own edge while the Reviewing Pane is open', async () => {
    const { pane, grip } = await gripOf();
    // (the Reviewing Pane stands between the preview and the right of the pane: 200 px of it)
    pane.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1200, bottom: 700, width: 1200, height: 700, x: 0, y: 0, toJSON: () => ({}) });
    grip.dispatchEvent(pointer('pointerdown', 700, { buttons: 1 }));
    grip.dispatchEvent(pointer('pointermove', 700, { buttons: 1 }));
    expect(pane.style.getPropertyValue('--si-live-w')).toBe('300px');
  });

  it('The Live Preview grip ▸ goes no wider than the page leaves it, with End and for a screen reader', async () => {
    const { pane, grip } = await gripOf();
    // (a 1280 px window with a 260 px list: app.css leaves the preview 640 px, the page keeping 380)
    Object.defineProperty(pane, 'clientWidth', { value: 1280, configurable: true });
    const tree = document.createElement('div');
    tree.className = 'si-tree';
    tree.getBoundingClientRect = () => ({ left: 0, top: 0, right: 260, bottom: 700, width: 260, height: 700, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    pane.prepend(tree);
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect([pane.style.getPropertyValue('--si-live-w'), grip.getAttribute('aria-valuemax')]).toEqual(['640px', '640']);
  });

  it('The Live Preview grip ▸ keeps the width it was dragged to', async () => {
    const { pane, grip } = await gripOf();
    grip.dispatchEvent(pointer('pointerdown', 700, { buttons: 1 }));
    grip.dispatchEvent(pointer('pointermove', 500, { buttons: 1 }));
    grip.dispatchEvent(pointer('pointerup', 500));
    expect(pane.style.getPropertyValue('--si-live-w')).toBe('500px');
    expect(localStorage.getItem('si.livePreviewWidth')).toBe('500px');
  });
});

describe('Hotkeys after the hovered item is deleted', () => {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  async function editorFor(doc: Doc) {
    const { Editor } = await import('../src/editor/editor');
    const { Renderer } = await import('../src/render/renderer');
    window.requestAnimationFrame = () => 0;
    (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
    (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    document.body.innerHTML = '';
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.setTool('select');
    return ed as unknown as { hover: unknown; onKey(e: KeyboardEvent): void; ringStep(s: string): string; sel: { atoms: Set<number> } };
  }
  function ringDoc() {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring = doc.edit('build', () => {
      const r: number[] = [];
      for (let k = 0; k < 6; k++) { const t = (-90 + 60 * k) * Math.PI / 180; r.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id); }
      r.forEach((id, k) => doc.addBond(id, r[(k + 1) % 6], 1));
      return r;
    });
    return { doc, ring };
  }

  it('Hotkeys after the hovered item is deleted ▸ ring shape stepping says what is wrong instead of failing', async () => {
    const { doc, ring } = ringDoc();
    const ed = await editorFor(doc);
    ed.hover = { kind: 'atom', id: ring[0] };
    doc.edit('Delete', () => { for (const a of ring) doc.removeAtom(a); });
    expect(() => ed.ringStep('chair')).not.toThrow();
    expect(doc.atoms.size).toBe(0);
  });

  it('Hotkeys after the hovered item is deleted ▸ an atom hotkey does not change or fail on the deleted atom', async () => {
    const { doc, ring } = ringDoc();
    const ed = await editorFor(doc);
    ed.hover = { kind: 'atom', id: ring[0] };
    doc.edit('Delete', () => { doc.removeAtom(ring[0]); });
    for (const key of ['n', 'o', '+', '-', '1']) {
      expect(() => ed.onKey(new KeyboardEvent('keydown', { key, code: key.length === 1 && /[a-z]/.test(key) ? `Key${key.toUpperCase()}` : key }))).not.toThrow();
    }
    expect(doc.atoms.has(ring[0])).toBe(false);
    expect(doc.atoms.size).toBe(5);
    expect([...doc.atoms.values()].every((a) => a.z === 6 && a.charge === 0)).toBe(true);
  });
});

describe('Flip with a partly selected pin', () => {
  it('Flip with a partly selected pin ▸ an arrow pinned to a flipped and an unflipped atom keeps the first pin and lets the other go', async () => {
    const { snapshot, transform } = await import('../src/editor/arrange');
    const doc = new Doc();
    const m = plainMeasure(doc);
    const { a, b, arrow } = doc.edit('build', () => {
      const a = doc.addAtom(0, 0, 8, { charge: -1 }).id, b = doc.addAtom(60, 0, 6).id;
      const p = pushArrow(doc, m, { kind: 'atom', id: a }, { kind: 'atom', id: b })!;
      const arrow = doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }).id;
      return { a, b, arrow };
    });
    const before = structuredClone(doc.arrows.get(arrow)!.pin!);
    expect(before.tail?.ref).toEqual([a]);
    expect(before.head?.ref).toEqual([b]);
    // only the first atom and the arrow are chosen, and flipped left to right about x = 30
    const chosen = { ...sel(), atoms: new Set([a]), arrows: new Set([arrow]) };
    doc.edit('Flip', () => transform(doc, snapshot(doc, chosen, m), (p) => ({ x: 60 - p.x, y: p.y }), true));
    const pin = doc.arrows.get(arrow)!.pin!;
    // the atom that moved: its pin's remembered place went with it. The atom that stayed is no longer
    // under the arrow's flipped head, so that pin is let go (as when an end is dragged off by hand),
    // not left naming an atom the head is far from
    expect(pin.tail!.ref).toEqual([a]);
    expect(pin.tail!.was.x).toBeCloseTo(60 - before.tail!.was.x, 6);
    expect(pin.head).toBeUndefined();
  });
});

describe('Centered wavy wedge double bonds', () => {
  it('Centered wavy wedge double bonds ▸ a centered double bond with a wavy wedge is drawn as a wave, not two plain lines', async () => {
    const { Renderer } = await import('../src/render/renderer');
    const { VecPath } = await import('../src/render/vector');
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const draw = (display: string) => {
      const d = new Doc();
      const id = d.edit('build', () => d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(30, 0, 6).id, 2, display as never, { dpos: 'center' }).id);
      const r = new Renderer(noCanvas, noCanvas);
      r.makePath = () => new VecPath() as unknown as Path2D;
      const bb = { thin: new VecPath(), bold: new VecPath(), dashed: new VecPath(), fills: new VecPath(), tips: new VecPath() };
      const bond = d.bonds.get(id)!;
      (r as unknown as { bondPaths: (...a: unknown[]) => void }).bondPaths(d, bond, d.atoms.get(bond.a1), d.atoms.get(bond.a2), bb);
      return bb.thin.segs as { k: string; x: number; y: number; y1?: number; y2?: number }[];
    };
    const plain = draw('solid'), wavy = draw('wavyWedge');
    // two plain lines have no curves; the wave is curves that widen toward the second atom
    expect(plain.some((s) => s.k === 'C')).toBe(false);
    expect(wavy.some((s) => s.k === 'C')).toBe(true);
    // (one line is the wave, the other the plain line, as for a centered wedge)
    expect(wavy.filter((s) => s.k === 'M')).toHaveLength(2);
    const swing = (from: number, to: number) => Math.max(...wavy.filter((s) => s.k === 'C' && s.x >= from && s.x <= to).map((s) => Math.max(Math.abs(s.y1 ?? 0), Math.abs(s.y2 ?? 0))));
    expect(swing(15, 30)).toBeGreaterThan(swing(0, 15));
  });

  it('Centered wavy wedge double bonds ▸ the wave stops short of a label at the second atom and keeps off the plain line', async () => {
    const { Renderer } = await later('render/renderer');
    const { VecPath } = await later('render/vector');
    // (a canvas whose text is measured 5 px a letter, 10 px tall, so the O's label has a box)
    const ctx: unknown = new Proxy({}, {
      get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        : k === 'getTransform' ? () => new DOMMatrix() : () => ({ addColorStop: () => {} })),
      set: () => true,
    });
    const noCanvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
    (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
    // C=O with the wavy wedge's wide end at the oxygen, which shows its label
    const d = new Doc();
    const id = d.edit('build', () => d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(30, 0, 8).id, 2, 'wavyWedge' as never, { dpos: 'center' }).id);
    const r = new Renderer(noCanvas, noCanvas);
    r.makePath = () => new VecPath() as unknown as Path2D;
    const bb = { thin: new VecPath(), bold: new VecPath(), dashed: new VecPath(), fills: new VecPath(), tips: new VecPath() };
    const bond = d.bonds.get(id)!;
    (r as unknown as { bondPaths: (...a: unknown[]) => void }).bondPaths(d, bond, d.atoms.get(bond.a1), d.atoms.get(bond.a2), bb);
    const segs = bb.thin.segs as { k: string; x: number; y: number; x1?: number; y1?: number; x2?: number; y2?: number }[];
    const starts = segs.flatMap((sg, i) => (sg.k === 'M' ? [i] : []));
    expect(starts).toHaveLength(2);
    const wave = segs.slice(starts[0], starts[1]), plain = segs.slice(starts[1]);
    const waveEnd = Math.max(...wave.map((sg) => sg.x)), plainEnd = Math.max(...plain.map((sg) => sg.x));
    // the wave ends before the plain line does, clear of the O
    expect(waveEnd).toBeLessThan(plainEnd - 1);
    // and no swing of the wave reaches the plain line: each curve's middle (a cubic's, t = 1/2) stays on the wave's side
    const base = wave[0].y, other = plain[0].y, side = Math.sign(base - other);
    let at = wave[0];
    for (const c of wave.slice(1)) {
      if (c.k !== 'C') { at = c; continue; }
      const mid = (at.y + 3 * c.y1! + 3 * c.y2! + c.y) / 8;
      expect(side * (mid - other)).toBeGreaterThan(d.style.lineWidth / 2);
      at = c;
    }
  });
});
