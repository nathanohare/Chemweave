// @vitest-environment jsdom
//
// Canvas and other screens: coordinators #2635, for changes/b-screens-2635.md (its video fix: b-video-2635.test.ts).
// (Plumbing tests with invented drawings and texts: which atoms, places and settings each command is given, no chemistry value worked out.)

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawThings, type InkThing } from '../src/ai/ink-draw';
import { pastedLabelClashes } from '../src/chem/compound-numbers';
import * as knownPeaks from '../src/chem/nmr/known-peaks';
import { plainMeasure } from '../src/chem/reaction';
import { ACS_1996 } from '../src/style';
import { slideDifferences, type SlideView } from '../src/deck/compare';
import { newAnim, type Anim } from '../src/deck/animation';
import { Deck } from '../src/deck/deck';
import { notesPagesSvg } from '../src/deck/notes-pages';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile } from '../src/io/chem-formats';
import { sharedStereoGroups } from '../src/io/ole-kept';
import { declaresEntities } from '../src/io/xml';
import * as leftOut from '../src/library/left-out';
import { Doc, type Caption, type Contents } from '../src/model';
import { enlargeText } from '../src/preflight-fix';
import * as st from '../src/settings';
import { arialWidth } from '../src/text-metrics';
import { layoutTable } from '../src/table';
import { plainText } from '../src/richtext';
import { AnimationUI } from '../src/ui/animation-ui';
import { splitPasteLine } from '../src/ui/energy-dialog';
import type { KbTable } from '../src/kb/tables';
import { followLink, setLinkHost } from '../src/ui/links-ui';
import { macKeys } from '../src/ui/mac-keys';
import { OutlineView } from '../src/ui/outline-view';
import { SheetMode } from '../src/ui/sheet-mode';

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const main = read('src/main.ts');
/** The text of a file from one place to the end of the next `to`. */
const part = (from: string, to = '\n}\n', of = main) => { const at = of.indexOf(from); if (at < 0) throw new Error(`not found: ${from}`); return of.slice(at, of.indexOf(to, at) + to.length); };
/** A function of a source file, run with these in place of what it uses. */
const made = <T>(code: string, name: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}; return ${name};`)(...Object.values(deps)) as T;

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('a pasted energy line with a number between quotes', () => {
  it('has that number counted, so the energies after it are cells of their own', () => {
    expect(splitPasteLine('TS,"12.5",1,5e-3')).toEqual(['TS', '12.5', '1', '5e-3']);
    expect(splitPasteLine('TS,"12,5",1,5e-3')).toEqual(['TS', '12,5', '1', '5e-3']);
    // (with only a quoted name the pair is one decimal-comma energy, as before)
    expect(splitPasteLine('"TS, anti",1,5e-3')).toEqual(['TS, anti', '1,5e-3']);
  });
});

describe('a pasted energy before a name such as 2\'-biotinyl', () => {
  it('stays a cell of its own', () => {
    expect(splitPasteLine("SM,12,2'-biotinyl-UTP,0")).toEqual(['SM', '12', "2'-biotinyl-UTP", '0']);
    expect(splitPasteLine("SM,3,2'-bis(hydroxymethyl),0")).toEqual(['SM', '3', "2'-bis(hydroxymethyl)", '0']);
    expect(splitPasteLine("SM,12,2'-bipyridine,0")).toEqual(['SM', '12', "2'-bipyridine", '0']);
    expect(splitPasteLine("SM,2,2'-biotinyl-UTP,0")).toEqual(['SM', '2', "2'-biotinyl-UTP", '0']);
  });
  it('and the names of two joined rings stay whole', () => {
    for (const name of ["3,2'-bipyridine", "4,2'-biphenyldiol", "2,1'-binaphthyl", "3,2'-bithiophene", "1,1'-bi-2-naphthol", "3,2'-biindole", "3,2'-bipiperidine", "4,2'-bimorpholine", "3,2'-bianiline", "3,2'-bioxirane", "2,2'-bis(diphenylphosphino)-1,1'-binaphthyl"]) expect(splitPasteLine(`SM,${name},0`), name).toEqual(['SM', name, '0']);
  });
});

describe('the Knowledge Base\'s NMR solvent filter', () => {
  const kb = read('src/ui/knowledge-base.ts');
  const col = (cells: string[], label = 'Solvent') => made<(t: KbTable) => { key: string } | undefined>(part('function solventColumn(', '\n}\n', kb), 'solventColumn', { ...knownPeaks })({
    id: 't', title: 'T', columns: [{ key: 's', label }, { key: 'h', label: '1H (ppm)', shift: '1H' }], rows: cells.map((s) => ({ s, h: '1.0' })),
  } as unknown as KbTable)?.key;
  it('is there for a first column of NMR solvents with a plain name or a dash among them', () => {
    expect(col(['CDCl3', 'DMSO', 'CD3OD'])).toBe('s');
    expect(col(['CDCl3', '-', 'D2O'])).toBe('s');
    expect(col(['CDCl3', 'n/a', 'CD3NO2'])).toBe('s');
    expect(col(['CDCl3', 'DMSO'])).toBe('s');
  });
  it('and not for one of impurities', () => {
    expect(col(['acetone', 'ethyl acetate', 'water (D2O)'])).toBeUndefined();
    expect(col(['CDCl3', 'CD3OD', 'grease'])).toBeUndefined();
    expect(col(['-', '-'])).toBeUndefined();
  });
});

describe('an XML part whose DOCTYPE only mentions an entity in a comment', () => {
  it('is not taken for one that declares it', () => {
    expect(declaresEntities('<!DOCTYPE a [<!-- <!ENTITY x "y"> --><!ELEMENT a ANY>]><a/>')).toBe(false);
    expect(declaresEntities('<!DOCTYPE a [<?note <!ENTITY x "y"> ?>]><a/>')).toBe(false);
  });
  it('and one that declares it still is', () => {
    expect(declaresEntities('<!DOCTYPE a [<!-- it\'s "]" --><!ENTITY x "y">]><a/>')).toBe(true);
    expect(declaresEntities('<!DOCTYPE a [<?p ?><!entity % x "y"><!-- z -->]><a/>')).toBe(true);
  });
});

describe('Keep Same Number for a pasted structure with an Abs flag beside a racemic one', () => {
  // BIOVIA CTfile Formats 2020, V3000: MDLV30/STEABS and MDLV30/STERACn collections; chiral flag 0
  const mol = ['', '  Chemweave', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 10 8 0 0 0', 'M  V30 BEGIN ATOM',
    ...[0, 10].flatMap((x, k) => ['C 0 0', 'C 0.866 0.5', 'O 0.866 1.5', 'C 1.732 0', 'C 2.598 0.5'].map((a, i) => { const [el, ax, y] = a.split(' '); return `M  V30 ${5 * k + i + 1} ${el} ${Number(ax) + x} ${y} 0 0`; })),
    'M  V30 END ATOM', 'M  V30 BEGIN BOND', ...[0, 5].flatMap((o, k) => [`1 ${1 + o} ${2 + o}`, `1 ${2 + o} ${3 + o} CFG=1`, `1 ${2 + o} ${4 + o}`, `1 ${4 + o} ${5 + o}`].map((b, i) => `M  V30 ${4 * k + i + 1} ${b}`)),
    'M  V30 END BOND', 'M  V30 BEGIN COLLECTION', 'M  V30 MDLV30/STEABS ATOMS=(1 2)', 'M  V30 MDLV30/STERAC1 ATOMS=(1 7)', 'M  V30 END COLLECTION', 'M  V30 END CTAB', 'M  END', ''].join('\n');
  const groups = (opts: object) => { const d = new Doc(); d.edit('p', () => { addMolfile(d, mol, 0, 0, { fromFile: true, ...opts }); }); return [...d.atoms.values()].flatMap((a) => (a.enhStereo?.type === 'and' ? [a.enhStereo.group] : [])); };
  it('keeps the group', () => {
    expect(groups({ keepGroups: true })).toEqual([1]);
  });
  it('is asked about, for a molfile pasted on the page or in a species box', () => {
    // (what the question looks at has the group)
    const doc = new Doc(), probe = new Doc();
    doc.edit('b', () => { doc.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }); });
    probe.bulk(() => { addMolfile(probe, mol, 0, 0, { keepGroups: true }); });
    expect(sharedStereoGroups(doc, probe)).toHaveLength(1);
    expect(part('async function pasteChemistry(')).toContain('addMolfile(probe, molblocks[0], 0, 0, { keepGroups: true })');
    expect(part('async function pasteIntoSpeciesBox(')).toContain('askStereoGroups(doc, keeping ?? drawing)');
  });
  it('is what Paste Reaction asks for too', () => {
    expect(part('async function pasteReaction(').match(/addMolfile\([^\n]*keepGroups: pick === 'keep'/g)).toHaveLength(2);
  });
});

describe('a compound label that another cell with a copy of the same structure has', () => {
  function labelled(z: number, text = '1'): Doc {
    const d = new Doc();
    d.edit('build', () => { const a = d.addAtom(-6, 0), b = d.addAtom(6, 0, z); d.addBond(a.id, b.id); d.addCaption({ x: -3, y: 14, runs: [{ text, bold: true }], justify: 'left' }); });
    return d;
  }
  const analyze = async (mols: { molblock: string }[]) => ({ results: mols.map((x) => ({ smiles: x.molblock.split('\n').slice(3).join('\n') })) });
  const code = [part('async function withinSeconds('), part('function readOnce('), part('async function clashesInFile(')].join('\n');
  it('is asked about when a cell\'s structure is drawn anew', async () => {
    const was = labelled(6).contents(), wasDoc = labelled(6), asked: string[][] = [], tab = { book: {} };
    const run = made<(d: Doc) => Promise<boolean>>(`${code}\n${part('async function labelsAllowPaste(')}`, 'labelsAllowPaste', {
      chem: { ready: true, smiles: analyze }, labelsWarned: () => true, askLabelClash: async (l: string[]) => { asked.push(l); return !l.length; }, plainText, plainMeasure, pastedLabelClashes, window,
      placedDrawings: () => [{ where: 'Sheet1!A1', doc: wasDoc }, { where: 'Sheet1!A2', doc: wasDoc }],
      doc: new Doc(), editor: { measure: () => plainMeasure(new Doc()) }, ws: { active: tab }, focusTab: () => tab, pastedElsewhere: () => {}, cellEdit: { from: was }, checkedDocs: new WeakMap([[was, wasDoc]]),
    });
    await run(labelled(8));
    expect(asked).toEqual([['1']]);
  });
  it('is looked for once for each label, not once for each pasted structure', async () => {
    let read = 0;
    const srcs = Array.from({ length: 300 }, (_, k) => labelled(8, `s${k}`)), placed = Array.from({ length: 300 }, (_, k) => ({ where: `A${k}`, doc: labelled(6, `p${k}`) }));
    // (each set of a structure's labels, counted as it is asked)
    class Counted extends Set<string> { override has(v: string): boolean { read++; return super.has(v); } }
    const run = made<(...a: unknown[]) => Promise<void>>(code, 'clashesInFile', { chem: { smiles: analyze }, plainText, plainMeasure, pastedLabelClashes, placedDrawings: () => placed, window, Set: Counted });
    await run({ book: {} }, srcs, () => false, new Set<string>(), () => false);
    expect(read).toBeLessThan(3000);
  });
});

describe('a link to a file whose name ends in the flag of a part of a country', () => {
  it('goes to that file', async () => {
    const flag = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}', said: string[] = [];
    setLinkHost({ goTo: (l) => { said.push(l); return true; }, flash: () => {} });
    await followLink(`#Notes ${flag}`);
    expect(said).toEqual([`#Notes ${flag}`]);
    // (tag characters after anything else, or not ended, show as nothing and go, as before)
    await followLink('#Notes\u{E0067}\u{E007F}');
    await followLink('#Notes \u{1F3F4}\u{E0067}');
    expect(said.slice(1)).toEqual(['#Notes', '#Notes \u{1F3F4}']);
  });
});

describe('a tool tip on a Mac with a file\'s name that has Ctrl+ in it', () => {
  it('shows the name as it is', () => {
    for (const t of ['Ctrl+Experiment.cdxml', 'C:/Example/Ctrl+Notes.docx', 'Notes/Ctrl+C.docx', 'My Ctrl+Z.cdxml']) expect(macKeys(t, true), t).toBe(t);
  });
  it('and a key\'s name as a Mac has it', () => {
    for (const t of ['Undo (Ctrl+Z)', 'Shift+Ctrl+Z', 'Ctrl+Shift+V pastes', 'Ctrl+click follows it', 'Ctrl+clicking a cell', 'Press Ctrl+Z.', 'Ctrl+= and Ctrl+Shift+=', 'Ctrl+F1', 'Or Ctrl+wheel. Only', 'Ctrl+Page Up', 'Ctrl+→', 'Ctrl+/', 'Ctrl+Enter', 'Ctrl+drag copies', 'Copy\nCtrl+C', 'or Ctrl+C/Ctrl+V. Documents']) expect(macKeys(t, true), t).toBe(t.replaceAll('Ctrl+', 'Cmd+'));
  });
  it('covers every Ctrl+ in the app\'s own texts', () => {
    // (each place in the page's markup, as its tool tips are written)
    const titles = [...read('index.html').matchAll(/(?:title|aria-label|data-info)="([^"]*Ctrl\+[^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
    expect(titles.length).toBeGreaterThan(20);
    for (const t of titles) expect(macKeys(t, true), t).not.toContain('Ctrl+');
  });
});

describe('Copy as SMILES in a spreadsheet when the chemistry engine fails on a polymer', () => {
  const copy = async (polymerSmiles: () => Promise<string | null>) => {
    const said: string[] = [], contents = (): Contents => { const d = new Doc(); d.edit('a', () => { d.addAtom(0, 0); }); return d.contents(); };
    const cells = new Map([[0, { structure: { contents: contents() } }], [1, { structure: { contents: contents() } }]]);
    const s = { clip: () => true, hiddenRows: new Set(), hiddenCols: new Set(), cells, wb: { drawingStyle: ACS_1996 } };
    let n = 0;
    const fake = { view: { sheet: s, areas: () => [{}] }, finishTyping: () => true, keysSelected: () => cells.keys(), book: {}, chem: { structure: () => ({ smiles: 'CC' }) }, host: { flash: (m: string) => said.push(m), polymerSmiles: () => (n++ ? polymerSmiles() : Promise.resolve(undefined)) } };
    const left: string[] = [];
    return { got: await SheetMode.prototype.copySmiles.call(fake as never, (x) => left.push(x)), said, left };
  };
  it('copies nothing and says so', async () => {
    const r = await copy(async () => { throw new Error('The chemistry engine stopped.'); });
    expect(r.got).toBeNull();
    expect(r.said).toEqual(['The chemistry engine stopped. No SMILES were copied.']);
  });
  it('and leaves out one too large for it, with the reason', async () => {
    const r = await copy(async () => { throw new Error('This structure is too long.'); });
    expect([r.got, r.left]).toEqual(['CC', ['1 structure was left out (This structure is too long).']]);
  });
  it('is told by the app of the failure', () => {
    expect(part('      polymerSmiles: async (c, style)', '\n')).not.toContain('catch');
  });
});

describe('a ChemDraw file with a structure extremely far from the page', () => {
  const file = (at: number, more = '') => `<?xml version="1.0"?><CDXML BondLength="14.4"><page id="1" BoundingBox="0 0 540 720">${more}<fragment id="2"><n id="3" p="${at} ${at + 100}"/><n id="4" p="${at + 14.4} ${at + 100}"/><n id="5" p="${at + 21.6} ${at + 112.5}"/><b id="6" B="3" E="4"/><b id="7" B="4" E="5"/></fragment></page></CDXML>`;
  const lengths = (d: Doc) => [...d.bonds.values()].map((b) => { const p = d.atoms.get(b.a1)!, q = d.atoms.get(b.a2)!; return Math.round(Math.hypot(p.x - q.x, p.y - q.y) * 10) / 10; });
  it('keeps the structure\'s shape', () => {
    const { doc, stats } = readCdxml(file(5e6));
    expect(lengths(doc)).toEqual([14.4, 14.4]);
    expect(stats.notes?.join(' ')).toContain('extremely far from the page');
    // (saved and opened again, it is the same, near the page now)
    const again = readCdxml(writeCdxml(doc));
    expect(lengths(again.doc)).toEqual([14.4, 14.4]);
    expect(again.stats.notes).toBeUndefined();
  });
  it('and leaves the rest of the drawing where it is', () => {
    const near = '<fragment id="20"><n id="21" p="100 100"/><n id="22" p="114.4 100"/><n id="23" p="121.6 112.5"/><n id="24" p="136 112.5"/><b id="25" B="21" E="22"/><b id="26" B="22" E="23"/><b id="27" B="23" E="24"/></fragment>';
    const { doc } = readCdxml(file(-8e9, near));
    expect(lengths(doc)).toEqual([14.4, 14.4, 14.4, 14.4, 14.4]);
    expect([...doc.atoms.values()].filter((a) => a.x === 100 && a.y === 100)).toHaveLength(1);
    expect([...doc.atoms.values()].every((a) => Math.abs(a.x) <= 1e6 && Math.abs(a.y) <= 1e6)).toBe(true);
  });
  it('and leaves one bond near the page where it is, beside more atoms far off', () => {
    const { doc } = readCdxml(file(5e6, '<fragment id="20"><n id="21" p="100 300"/><n id="22" p="114.4 300"/><b id="23" B="21" E="22"/></fragment>'));
    expect(lengths(doc)).toEqual([14.4, 14.4, 14.4]);
    expect([...doc.atoms.values()].filter((a) => a.y === 300).map((a) => a.x)).toEqual([100, 114.4]);
    expect([...readCdxml(writeCdxml(doc)).doc.atoms.values()].filter((a) => a.y === 300).map((a) => a.x)).toEqual([100, 114.4]);
  });
  it('also in a group with a structure near the page, and with its places in 3-D', () => {
    const near = '<fragment id="20"><n id="21" p="100 300"/><n id="22" p="114.4 300"/><b id="23" B="21" E="22"/></fragment>';
    const text = file(5e6).replace('<fragment id="2">', `<group id="30">${near}<fragment id="2">`).replace('</fragment></page>', '</fragment></group></page>').replace('p="5000000 5000100"', 'p="5000000 5000100" xyz="5000000 5000100 0"');
    expect(text).toContain('</group>');
    const { doc } = readCdxml(text), with3d = [...doc.atoms.values()].find((a) => a.xyz)!;
    expect(lengths(doc)).toEqual([14.4, 14.4, 14.4]);
    expect(with3d.xyz!.slice(0, 2)).toEqual([with3d.x, with3d.y]);
  });
});

describe('a ChemDraw file with commas between a place\'s numbers', () => {
  it('has its text at a sound place when it is moved and saved', () => {
    const { doc } = readCdxml('<?xml version="1.0"?><CDXML><page id="1" BoundingBox="0,0,540,720"><t id="2" p="100,200" BoundingBox="100,190,130,203"><s font="3" size="10">Note</s></t></page></CDXML>');
    const c = [...doc.captions.values()][0];
    doc.edit('move', () => { doc.updateCaption(c.id, { x: c.x + 50, y: c.y }); });
    const xml = writeCdxml(doc);
    expect(xml).not.toContain('NaN');
    expect([...readCdxml(xml).doc.captions.values()][0].x).toBeCloseTo(c.x + 50, 1);
  });
});

describe('two retrosynthetic arrows read from ink, one close over the other', () => {
  it('are drawn with their open heads clear of each other', () => {
    const arrow = (y: number): InkThing => ({ item: { marks: [1], note: '', sure: true, kind: 'arrow', arrow: 'retro', direction: null, above: '', below: '' }, box: { x1: 0, y1: y - 3, x2: 200, y2: y + 3 }, line: { tail: { x: 0, y }, head: { x: 200, y }, sweep: 0 } } as unknown as InkThing);
    const doc = new Doc();
    // (a drawing style with wide arrows)
    doc.style = { ...doc.style, arrowWidth: 2 };
    doc.edit('c', () => { drawThings(doc, [arrow(0), arrow(7)]); });
    const [p, q] = [...doc.arrows.values()];
    // (each head reaches out by half the distance between its two lines and the head's own width)
    const reach = (r: typeof p) => (r.shaftSpacing ?? 0) / 2 + r.headWidth;
    expect(Math.abs(q.tail.y - p.tail.y)).toBeGreaterThanOrEqual(reach(p) + reach(q));
    // (and one near the top edge stays inside it)
    const page = new Doc();
    page.style = { ...page.style, arrowWidth: 2 };
    page.edit('c', () => { drawThings(page, [arrow(5)], { y1: 0 }); });
    const [r] = [...page.arrows.values()];
    expect(r.tail.y - reach(r)).toBeGreaterThanOrEqual(0);
  });
});

describe('Compare Presentations on a text box dragged to another height', () => {
  const view = (more: Partial<Caption>): SlideView => { const d = new Doc(); d.edit('b', () => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo' }], justify: 'left', ...more }); }); return { layout: 'blank', contents: d.contents(), notes: '' }; };
  it('says that it was resized', () => {
    expect(slideDifferences(view({ fit: 'fixed', boxH: 40 }), view({ fit: 'fixed', boxH: 200 }))).toEqual(['Resized: 1 object']);
    expect(slideDifferences(view({ ph: 'title', boxH: 40 }), view({ ph: 'title', boxH: 200 }))).toEqual(['Resized: 1 object']);
    // (a box that grows with its text has no height of its own)
    expect(slideDifferences(view({ boxH: 40 }), view({ boxH: 200 }))).toEqual([]);
  });
});

describe('Enlarge Small Text on a table of thousands of cells', () => {
  it('looks at each place found a few times, not once for each cell', () => {
    const rows = 400, doc = new Doc(), base = doc.style.captionSize;
    const table = { cols: [60, 60], rows: Array.from({ length: rows }, (_, r) => [{ runs: [{ text: `a${r}`, size: 3 }] }, { runs: [{ text: `b${r}`, size: 3 }] }]) };
    const layout = (t: never) => layoutTable(t, base, (x, s) => arialWidth(x, s));
    const lay = layout(table as never), id = doc.edit('t', () => doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table } as never)).id;
    let looked = 0;
    const where = lay.cells.flatMap((row) => row.map((p) => { const x = p!.x + (p!.lay.box.x1 + p!.lay.box.x2) / 2, y = p!.y + (p!.lay.box.y1 + p!.lay.box.y2) / 2; return { get x1() { looked++; return x - 1; }, x2: x + 1, y1: y - 1, y2: y + 1 }; }));
    expect(enlargeText(doc, { where, sizes: where.map(() => 3), want: 6 } as never, { captionBox: () => null, shapeBox: () => null, tableLayout: layout } as never)).toBe(true);
    expect(doc.shapes.get(id)!.table!.rows.every((r) => r.every((c) => c.runs[0].size === 6))).toBe(true);
    expect(looked).toBeLessThan(20 * where.length);
  });
});

describe('Outline View on a slide with thousands of lines', () => {
  it('cuts the text into its lines a few times for an edit, not once for each line', () => {
    const doc = new Doc(), d = Deck.blank(doc);
    d.attach();
    d.insertSlide(1, 'title-content', (x) => { const b = [...x.captions.values()].find((c) => c.ph === 'body')!; x.updateCaption(b.id, { runs: [{ text: Array.from({ length: 300 }, (_, k) => `line ${k}`).join('\n') }] }); }, 'New Slide');
    const parent = document.createElement('div');
    document.body.append(parent);
    new OutlineView(parent, { deck: () => d, go: (i) => d.go(i), focusSlide: () => {} }).show(true);
    const el = [...parent.querySelectorAll<HTMLElement>('.ol-body')].at(-1)!;
    el.focus();
    el.textContent = `first\n${el.textContent}`;
    el.dispatchEvent(new Event('input'));
    let cut = 0;
    const own = String.prototype.split;
    vi.spyOn(String.prototype, 'split').mockImplementation(function (this: string, ...a: unknown[]) { if (this.length > 2000 && a[0] === '\n') cut++; return (own as (...x: unknown[]) => string[]).apply(this, a); });
    el.dispatchEvent(new Event('change'));
    vi.restoreAllMocks();
    expect(plainText([...d.docOf(1).captions.values()].find((c) => c.ph === 'body')!.runs).startsWith('first\n')).toBe(true);
    expect(cut).toBeLessThan(100);
  });
});

describe('the animation marks of a slide with many animated shapes', () => {
  const noSel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
  it('are put down without each being compared with every other', () => {
    const doc = new Doc(), anims: Anim[] = [];
    doc.edit('s', () => { for (let k = 0; k < 300; k++) anims.push(newAnim({ kind: 'shape', id: doc.addShape({ kind: 'rect', x1: 20 * k, y1: 0, x2: 20 * k + 10, y2: 10 }).id }, 'fade')); });
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
    let looked = 0;
    const own = Array.prototype.findIndex;
    vi.spyOn(Array.prototype, 'findIndex').mockImplementation(function (this: unknown[], f: (...a: unknown[]) => unknown) { return own.call(this, (...a: unknown[]) => { looked++; return f(...a); }); } as never);
    const fake = { showsMarkers: true, anims: () => anims, current: () => [], hooks: { doc: () => doc, deck: () => null, selection: noSel } };
    (AnimationUI.prototype as unknown as { drawMarkers(c: CanvasRenderingContext2D, s: number): void }).drawMarkers.call(fake, ctx, 1);
    vi.restoreAllMocks();
    expect(looked).toBeLessThan(5000);
  });
});

describe('a word one browser tab added to the dictionary and took out again', () => {
  type Tab = { s: st.Settings; save: (more: Partial<st.Settings>) => Promise<void> };
  const copies: (typeof st)[] = [];
  beforeAll(async () => { for (let k = 0; k < 2; k++) { vi.resetModules(); copies.push(await import('../src/settings')); } }, 60_000);
  beforeEach(() => localStorage.clear());
  async function tab(m: typeof st): Promise<Tab> {
    const t: Tab = { s: await m.loadSettings(), save: async (more) => { t.s = { ...t.s, ...more }; m.saveSettings(t.s); await m.flushSettings(); } };
    m.settingsInUse(t.s);
    return t;
  }
  const stored = () => st.parseSettings(localStorage.getItem('chem-illustrator.settings'));
  it('does not come back with another tab\'s next change', async () => {
    await (await tab(copies[0])).save({ dictionary: ['base'] });
    const a = await tab(copies[0]), b = await tab(copies[1]);
    await b.save({ dictionary: ['base', 'other'] });
    await a.save({ dictionary: ['base', 'mine'] });
    expect(stored().dictionary).toEqual(['base', 'other', 'mine']);
    // (the other tab, opened again, takes both out)
    const again = await tab(copies[1]);
    await again.save({ dictionary: ['base'] });
    await a.save({ snapAngleStep: 30 });
    expect(stored()).toMatchObject({ dictionary: ['base'], snapAngleStep: 30 });
  });
  it('and thousands of one word are put together quickly', async () => {
    const many = Array.from({ length: 6000 }, () => 'word');
    await (await tab(copies[0])).save({ dictionary: many });
    const a = await tab(copies[0]), b = await tab(copies[1]);
    await b.save({ dictionary: [...many, 'b'] });
    let looked = 0;
    const has = Map.prototype.has;
    // (not a spy, which keeps every one of millions of calls)
    Map.prototype.has = function (this: Map<unknown, unknown>, k: unknown) { looked++; return has.call(this, k); };
    try { await a.save({ dictionary: [...many, 'a'] }); } finally { Map.prototype.has = has; }
    expect(stored().dictionary.slice(-2)).toEqual(['b', 'a']);
    expect(looked).toBeLessThan(200_000);
  });
});

describe('a structure with more than 500 atoms in a row added to the Compound Library', () => {
  it('is said to be too long, not to have wrong valences', async () => {
    const weigh = made<(m: string[], said: object) => Promise<unknown[]>>(part('async function weighMolfiles('), 'weighMolfiles', {
      isEngineMessage: () => false, withoutMasses: (r: unknown) => r, chem: { analyze: async () => ({ results: [{ smiles: '', formula: 'C600H1202', tooDeep: true }, { smiles: '', error: 'no' }, { smiles: 'CCC' }] }) },
    });
    const none = () => null, each = [{ atoms: [1] }, { atoms: [2] }, { atoms: [3] }], said = { stopped: '' };
    const structuresFor = made<(d: unknown, given: unknown[], said: object) => Promise<unknown[]>>(part('async function structuresFor('), 'structuresFor', {
      withSalts: () => each, repeatGroups: none, everyRepeatGroup: none, saltMolfile: () => '', flagOwners: none, copiedDrawing: () => ({ contents: none }), libraryPart: none, repeatsDrawnOut: () => each.map(() => ({ x: null, left: false })), genericNamesOf: () => [],
      polymerForm: none, placeSpecies: none, polymerFrom: async () => null, weighMolfiles: weigh, stoppedBy: leftOut.stoppedBy,
    });
    expect(await structuresFor(null, each, said)).toHaveLength(1);
    const notes = leftOut.leftOutNotes(said);
    expect(notes).toHaveLength(2);
    expect(notes[0]).toBe('1 structure wasn\'t added: it couldn\'t be read (check the valences).');
    expect(notes[1]).toContain('more than 500 atoms in a row');
  });
  it('is said by Add to Compound Library in the Chemistry menu too', () => {
    expect(part('async function addToCompoundLibrary(')).toContain('leftOutNotes(said)');
  });
});

describe('long speaker notes scaled to fit their page', () => {
  it('are gone through only as far as they are laid out at each size', () => {
    const text = Array.from({ length: 20_000 }, (_, k) => `word${k % 10}`).join(' ');
    let got = 0;
    const own = Array.prototype.flatMap;
    Array.prototype.flatMap = function (this: unknown[], ...a: unknown[]) { got += this.length; return (own as (...x: unknown[]) => unknown[]).apply(this, a); } as never;
    notesPagesSvg({} as never, { w: 960, h: 540 }, '<svg/>', { text }, 1, (s, z) => s.length * z * 0.5, (s) => s, { long: 'shrink', formatted: false });
    Array.prototype.flatMap = own;
    expect(got).toBeLessThan(200_000);
  });
});

describe('a presentation closed with an animation of it picked', () => {
  it('is not held by the Animation Pane', () => {
    const deck = { current: { id: 1 } }, now: { deck: unknown } = { deck };
    const ui = Object.assign(Object.create(AnimationUI.prototype) as { picked: number | null; pick0: object }, { hooks: { deck: () => now.deck } });
    ui.picked = 2;
    expect(ui.picked).toBe(2);
    now.deck = null;
    expect(ui.picked).toBeNull();
    expect(Object.values(ui.pick0)).not.toContain(deck);
  });
});
