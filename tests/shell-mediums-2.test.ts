// @vitest-environment jsdom
// App shell medium fixes from the outside review, second batch. main.ts runs the whole app when
// imported, so its checks read its source (the pattern of triage-app-shell.test.ts); the rest are
// tested for real.
import { ANSWER_MS, inTime } from '../src/keep/store';
import { webSaving } from './si-web-saves-helpers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const answers: ('save' | 'discard' | 'cancel')[] = [];
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  askSaveChanges: async () => answers.shift() ?? 'cancel',
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';
import { htmlToRich } from '../src/text/html';
import ts from 'typescript';
import * as ids from '../src/si/ids';
import { plainText } from '../src/richtext';
import { planOf } from '../src/morph/clip';
import { schemeCopy } from '../src/morph/scheme-clip';
import { withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

// (modules new in this branch, loaded inside the tests that use them, so this file loads where they don't exist yet)
const OWN_COPY = '../src/text/own-copy', OWN_CLIP = '../src/document/own-clip';
const ownCopyModule = (): Promise<typeof import('../src/text/own-copy')> => import(/* @vite-ignore */ OWN_COPY);
const ownClipModule = (): Promise<typeof import('../src/document/own-clip')> => import(/* @vite-ignore */ OWN_CLIP);


const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The text of a top-level function of main.ts, to its closing brace. */
function body(start: string): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
}

/** HTML as Chemweave copies it: our own copy of the runs in the attribute, the HTML for other programs. */
const ownHtml = (own: unknown, html = '<p>Example text</p>') => `<div data-chem-illustrator-text="${JSON.stringify(own).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${html}</div>`;

describe('pasted HTML carrying our own copy of the text', () => {
  it('reads an own copy whose runs are not text as the HTML instead', () => {
    for (const own of [
      { runs: [{ text: 5 }] },
      { runs: [{ text: 'Example', size: 'huge' }] },
      { runs: [{ text: 'Example', bold: 'yes' }] },
      { runs: [{ text: 'Example' }], paras: [{ level: 'deep', list: 'bullet' }] },
      { runs: [{ text: 'Example' }], paras: [{ tabs: 'left' }] },
      { runs: [{ text: 'Example' }], paras: { list: 'bullet' } },
    ]) {
      const r = htmlToRich(ownHtml(own));
      expect(r, JSON.stringify(own)).not.toBeNull();
      expect(plainText(r!.runs), JSON.stringify(own)).toBe('Example text');
      for (const run of r!.runs) expect(typeof run.text).toBe('string');
    }
  });

  it('still reads a good own copy, with its styles and paragraphs', () => {
    const r = htmlToRich(ownHtml({ runs: [{ text: 'H' }, { text: '2', sub: true }, { text: 'O\nnext', bold: true }], paras: [{ list: 'bullet', level: 1 }, { align: 'center', tabs: [{ pos: 36, kind: 'left' }] }] }));
    expect(plainText(r!.runs)).toBe('H2O\nnext');
    expect(r!.runs.find((x) => x.text === '2')?.sub).toBe(true);
    expect(r!.paras[0]).toMatchObject({ list: 'bullet', level: 1 });
    expect(r!.paras[1]).toMatchObject({ align: 'center', tabs: [{ pos: 36, kind: 'left' }] });
  });
});

describe('own copies of text: what is kept from the clipboard', () => {
  const docMode = readFileSync(join(__dirname, '..', 'src/ui/doc-mode.ts'), 'utf8');

  it('leaves out Word\'s and PowerPoint\'s own properties, which are written into a saved file as they are', async () => {
    const { ownCopy } = await ownCopyModule();
    const raw = { wrx: '{"a":"<w:b/></w:rPr><x>"}', wfx: '{}', pfx: '{}' };
    for (const from of ['html', 'own'] as const) {
      const r = ownCopy({ runs: [{ text: 'Example', bold: true, ...raw }], paras: [{ wpx: '{"a":"<"}', ppx: '{}', align: 'center' }] }, from)!;
      expect(r.runs[0], from).toEqual({ text: 'Example', bold: true });
      expect(r.paras[0], from).toEqual({ align: 'center' });
    }
    const pasted = htmlToRich(ownHtml({ runs: [{ text: 'Example', ...raw }] }))!;
    for (const k of ['wrx', 'wfx', 'pfx']) expect(pasted.runs[0]).not.toHaveProperty(k);
  });

  it('a document\'s own clipboard type is checked unless it is the copy made here', async () => {
    const { checkedOwn } = await ownClipModule();
    expect(docMode).toContain("own = j === this.clipJson ? this.clip ?? JSON.parse(j) : checkedOwn(JSON.parse(j));");
  });

  it('a tracked formatting change keeps only a look that checks, and none comes from HTML', async () => {
    const { ownCopy } = await ownCopyModule();
    const good = 'Researcher|2026-01-01T00:00:00Z|{"bold":true,"size":12,"wrx":"<x>"}';
    expect(ownCopy({ runs: [{ text: 'Example', fmt: good }] }, 'own')!.runs[0].fmt).toBe('Researcher|2026-01-01T00:00:00Z|{"bold":true,"size":12}');
    expect(ownCopy({ runs: [{ text: 'Example', fmt: 'Researcher|2026-01-01T00:00:00Z|{"size":"big"}' }] }, 'own')).toBeNull();
    expect(ownCopy({ runs: [{ text: 'Example', fmt: good }] }, 'html')!.runs[0]).not.toHaveProperty('fmt');
  });

  it('HTML copies bring no figure ids, no ids of the copying document\'s items, and links only to web, mail and file places', async () => {
    const { ownCopy } = await ownCopyModule();
    const run = { text: 'Example', obj: 3, rev: 'ins|Researcher|2026-01-01T00:00:00Z', cmt: '2', cc: '1', cite: '4', cstyle: 'Strong' };
    expect(ownCopy({ runs: [run], paras: [{ cc: '1' }] }, 'html')).toEqual({ runs: [{ text: 'Example' }], paras: [{}] });
    // (comments never come with a copy: one that has them is made up)
    const { cmt: _cmt, ...kept } = run;
    expect(ownCopy({ runs: [run] }, 'own')!.runs[0]).toEqual(kept);
    const link = (l: string) => ownCopy({ runs: [{ text: 'Example', link: l }] }, 'html')!.runs[0].link;
    expect(link('https://example.org/')).toBe('https://example.org/');
    expect(link('mailto:researcher@example.org')).toBe('mailto:researcher@example.org');
    expect(link('javascript:alert(1)')).toBeUndefined();
    expect(link('#chapter')).toBeUndefined();
  });

  it('brings a number out of its range into it, instead of dropping the copy', async () => {
    const { ownCopy } = await ownCopyModule();
    const r = ownCopy({ runs: [{ text: 'a', size: 1e308 }, { text: 'b', size: -3 }], paras: [{ line: 500, list: 'number', startAt: 5e9, level: 1e9 }] }, 'html')!;
    expect(r.runs.map((x) => x.size)).toEqual([4000, 0.5]);
    // (132 is the largest line spacing multiple Word's Paragraph box takes)
    expect(r.paras[0]).toEqual({ line: 132, list: 'number', startAt: 2_147_483_647, level: 8 });
  });

  it('rebuilds a numbering look and a frame from the settings they have', async () => {
    const { ownCopy } = await ownCopyModule();
    const r = ownCopy({ runs: [{ text: 'a' }], paras: [{ numLook: { bold: true, extra: '<x>' }, frame: { w: 100, gap: 9, align: 'left', wrap: 'square', more: 1 } }] }, 'html')!;
    expect(r.paras[0]).toEqual({ numLook: { bold: true }, frame: { w: 100, gap: 9, align: 'left', wrap: 'square' } });
  });
});

describe('own copies of text: second review', () => {
  it('HTML copies leave out the character that stood for a figure, and a run that was only that', () => {
    const r = htmlToRich(ownHtml({ runs: [{ text: 'A' }, { text: '\uFFFC', obj: 3 }, { text: 'B\uFFFCC' }] }))!;
    expect(plainText(r.runs)).toBe('ABC');
    expect(r.runs.every((x) => x.text.length > 0)).toBe(true);
  });

  it('leaves out hidden text\'s mark, which is only ever set while text is laid out', async () => {
    const { ownCopy } = await ownCopyModule();
    for (const from of ['html', 'own'] as const) expect(ownCopy({ runs: [{ text: 'Example', hide: true }] }, from)!.runs[0], from).toEqual({ text: 'Example' });
  });

  it('HTML copies bring no bookmarks, index entries or table-of-authorities entries; a document\'s own copy keeps them', async () => {
    const { ownCopy } = await ownCopyModule();
    const para = { marks: ['Intro'], xe: [{ main: 'ethanol' }], ta: [{ short: 'Example v. Example', cat: 1 }] };
    expect(ownCopy({ runs: [{ text: 'Example' }], paras: [para] }, 'html')!.paras[0]).toEqual({});
    expect(ownCopy({ runs: [{ text: 'Example' }], paras: [para] }, 'own')!.paras[0]).toEqual(para);
  });

  it('keeps links to files by their paths, as links to files are written (links.ts)', async () => {
    const { ownCopy } = await ownCopyModule();
    const link = (l: string) => ownCopy({ runs: [{ text: 'Example', link: l }] }, 'html')!.runs[0].link;
    for (const path of ['C:\\Example Lab\\si.pdf', 'C:/Example Lab/si.pdf', './si.pdf', '/home/jdoe/si.pdf', 'file:///home/jdoe/si.pdf']) expect(link(path), path).toBe(path);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x']) expect(link(bad), bad).toBeUndefined();
  });
});

describe('links with spaces or control characters before their scheme', () => {
  it('are read as a browser reads them: " javascript:" is javascript:', async () => {
    const { ownCopy } = await ownCopyModule();
    for (const from of ['html', 'own'] as const) {
      const link = (l: string) => ownCopy({ runs: [{ text: 'Example', link: l }] }, from)!.runs[0].link;
      for (const bad of [' javascript:alert(1)', '\tjavascript:alert(1)', '\u0001javascript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', ' data:text/html,x']) expect(link(bad), JSON.stringify(bad)).toBeUndefined();
      expect(link(' https://example.org/')).toBe(' https://example.org/');
    }
  });
});

describe('Add to Compound Library (Chemistry menu)', () => {
  it('takes the file and the structures before waiting for the library to load', () => {
    const b = body('async function addToCompoundLibrary(');
    const tab = b.indexOf('const t = ws.mainOf(focusTab());'), read = b.indexOf('selectedForLibrary(said)'), wait = b.indexOf('await useLibrary()');
    expect(tab).toBeGreaterThan(-1);
    expect(read).toBeGreaterThan(-1);
    expect(tab).toBeLessThan(wait);
    expect(read).toBeLessThan(wait);
  });
});

describe('a document\'s own clipboard type from another window or program', () => {
  const base = { runs: [{ text: 'Example \uFFFC' }], paras: [] };
  it('leaves out figures and fields that are not objects of a known kind, instead of failing the paste', async () => {
    const { checkedOwn } = await ownClipModule();
    const got = checkedOwn({ ...base, objects: { 1: null, 2: { kind: 'table' }, 3: { kind: 'nonsense' }, 4: { kind: 'math', tex: 'x^2' }, x: { kind: 'math', tex: 'y' } }, references: [null, 5, { title: 'No id' }, { id: 'r1', title: 'Example' }] })!;
    expect(got).not.toBeNull();
    expect(got.objects).toEqual({ 4: { kind: 'math', tex: 'x^2' } });
    expect(got.references!.map((r) => r.id)).toEqual(['r1']);
  });

  it('checks the text inside text boxes, notes and table cells as the text itself', async () => {
    const { checkedOwn } = await ownClipModule();
    const runs = [{ text: 'Example', size: -5, wrx: '{"a":"<x>"}', cmt: '1' }];
    const cell = { runs, paras: [{ wpx: '{}' }] };
    const got = checkedOwn({ ...base, objects: {
      1: { kind: 'textbox', runs, w: 100, float: { wrap: 'square', x: 1, y: 2, wordPr: '<x>' } },
      2: { kind: 'note', runs },
      3: { kind: 'table', table: { cols: [50, 50], rows: [[cell, cell]], head: 0, lines: 'grid', edges: 'x' } },
      4: { kind: 'table', table: { cols: [50, 50], rows: [[cell]], head: 0, lines: 'grid' } },
    } })!;
    const clean = [{ text: 'Example', size: 0.5 }];
    expect(got.objects[1]).toEqual({ kind: 'textbox', runs: clean, w: 100, float: { wrap: 'square', x: 1, y: 2 } });
    expect(got.objects[2]).toEqual({ kind: 'note', runs: clean });
    const t = got.objects[3] as { table: { rows: { runs: unknown; paras: unknown }[][] } };
    expect(t.table.rows[0][1]).toEqual({ runs: clean, paras: [{}] });
    expect(t.table).not.toHaveProperty('edges');
    // (a row short of cells is no table)
    expect(got.objects[4]).toBeUndefined();
  });

  it('takes at most 10,000 figures and fields', async () => {
    const { checkedOwn } = await ownClipModule();
    const objects: Record<number, unknown> = {};
    for (let i = 0; i < 10_050; i++) objects[i] = { kind: 'math', tex: 'x' };
    expect(Object.keys(checkedOwn({ ...base, objects })!.objects)).toHaveLength(10_000);
  });

  it('is not a copy without its text and objects', async () => {
    const { checkedOwn } = await ownClipModule();
    expect(checkedOwn({ runs: [{ text: 5 }], paras: [], objects: {} })).toBeNull();
    expect(checkedOwn({ runs: [], paras: [], objects: [] })).toBeNull();
    expect(checkedOwn(null)).toBeNull();
  });
});

describe('Save of a web SI project with no file yet', () => {
  const fn = (tab: unknown, st: unknown) => saveName()(tab, st);
  const saveName = () => new Function('siIds', 'CHEMSI', `${ts.transpileModule(body('function siWebSaveName('), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText}; return siWebSaveName;`)(ids, { extension: 'chemsi' }) as (tab: unknown, st: unknown) => string;
  it('suggests the title typed for a project that has no file yet', () => {
    expect(fn({ name: 'Final SI', si: { fileName: null } }, { name: 'Draft.chemsi' })).toBe('Final SI.chemsi');
  });
  it('keeps the file\'s name once the project has one, and the name it was made with while no title was typed', () => {
    expect(fn({ name: 'Final SI', si: { fileName: 'Draft.chemsi' } }, { name: 'Draft.chemsi' })).toBe('Draft.chemsi');
    expect(fn({ name: 'Draft.chemsi', si: { fileName: null } }, { name: 'Draft.chemsi' })).toBe('Draft.chemsi');
  });
  it('the Reload Project question and error name the file', () => {
    const b = body('async function reloadSiWeb(');
    expect(b).toContain('Reload ${st.name} from the last saved version');
    expect(b).toContain('`${st.name} could not be read again');
  });
});

describe('a web SI project keeps its file name when its title is edited', () => {
  it('Save writes to the file name kept for the project, not the tab\'s title', () => {
    const b = body('async function saveSiWeb(');
    expect(b).toContain('let ref = st.ref, name = siWebSaveName(tab, st)');
    expect(b).toContain('name = siWebSaveName(tab, st); }');
    expect(b).not.toMatch(/name = tab\.name/);
  });
  it('Reload reads the project file again by its file name', () => {
    const b = body('async function reloadSiWeb(');
    expect(b).toContain('const name = st.name;');
    expect(b).toContain('await openSiWeb(bytes, name, ref, undefined, false, undefined, stamp);');
  });
});

describe('Add Numbered to the Compound Library', () => {
  it('reads every slide\'s drawing before waiting for the weights', () => {
    const b = body('async function numberedForLibrary(');
    expect(b).toContain('await Promise.all(docs.map((d) => structuresFor(');
    expect(b).not.toContain('for (const d of docs) out.push(...await structuresFor(');
  });
});

describe('closing the window', () => {
  const measure = (t: string, s: number) => t.length * s * 0.5;
  function workspace(discarded: Tab[]) {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure,
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
      si: {
        dirty: () => false, save: async () => true, saveAs: async () => true, open: async () => {}, flush: async () => {},
        discarded: (t: Tab) => { discarded.push(t); },
      } as unknown as WorkspaceHooks['si'],
    };
    return new Workspace(new Doc(), hooks);
  }

  it('Don\'t Save on one tab and then Cancel on a later one discards nothing', async () => {
    const discarded: Tab[] = [];
    const ws = workspace(discarded);
    const a = ws.active, b = ws.newDrawing();
    a.dirty = true; b.dirty = true;
    answers.length = 0;
    answers.push('discard', 'cancel');
    expect(await ws.closeAll()).toBe(false);
    expect(discarded).toEqual([]);
    // (the window stays, so AutoSave goes on)
    const q = await import('../src/io/files') as Record<string, unknown>;
    expect((q.saveQuestionOpen as () => boolean)()).toBe(false);
  });

  it('Don\'t Save on every tab discards them once all are answered', async () => {
    const discarded: Tab[] = [];
    const ws = workspace(discarded);
    const a = ws.active, b = ws.newDrawing();
    a.dirty = true; b.dirty = true;
    answers.length = 0;
    answers.push('discard', 'discard');
    expect(await ws.closeAll()).toBe(true);
    expect(discarded).toEqual([a, b]);
    // (AutoSave stays held while the window goes: a Don't Save is not undone by a save meanwhile)
    const q = await import('../src/io/files') as Record<string, unknown>;
    expect((q.saveQuestionOpen as () => boolean)()).toBe(true);
    // (and goes on if the window doesn't close after all)
    ws.cancelClose();
    expect((q.saveQuestionOpen as () => boolean)()).toBe(false);
  });
});

describe('Whole Scheme', () => {
  const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
  /**
   * The acid-catalysed dehydration of ethanol to ethene, sulfuric acid drawn above the arrow
   * (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford, 2012, ch. 17: E1
   * elimination of alcohols with H2SO4).
   */
  function dehydration() {
    const doc = new Doc();
    const B = doc.style.bondLength, lw = doc.style.lineWidth;
    return doc.edit('build', () => {
      const at = (x: number, y: number, z = 6) => doc.addAtom(x * B, y * B, z).id;
      const c1 = at(0, 0), c2 = at(0.87, -0.5), o = at(1.73, 0, 8);
      doc.addBond(c1, c2); doc.addBond(c2, o);
      doc.addArrow({ tail: { x: 3 * B, y: 0 }, head: { x: 8 * B, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
      const e1 = at(9.5, 0), e2 = at(10.37, -0.5);
      doc.addBond(e1, e2, 2);
      // H2SO4 above the arrow: S with two OH and two =O
      const s = at(5.5, -1.6, 16);
      const acid = [s];
      for (const [dx, dy, order] of [[-0.9, 0, 1], [0.9, 0, 1], [0, -0.9, 2], [0, 0.7, 2]] as const) {
        const ox = at(5.5 + dx, -1.6 + dy, 8);
        doc.addBond(s, ox, order);
        acid.push(ox);
      }
      return { doc, acid, ethanol: [c1, c2, o], ethene: [e1, e2] };
    });
  }

  it('keeps the structure drawn above the arrow', arial(() => {
    const { doc, acid, ethanol, ethene } = dehydration();
    const plan = planOf(doc);
    expect(plan.groups).toEqual([ethanol, ethene]);
    const copy = schemeCopy(doc, plan);
    for (const id of [...ethanol, ...ethene, ...acid]) expect(copy.atoms.has(id), `atom ${id}`).toBe(true);
    expect(copy.atoms.get(acid[0])!.z).toBe(16);
  }));

  it('leaves out a structure above the arrow when only the reaction\'s own structures are picked', arial(() => {
    const { doc, acid, ethanol, ethene } = dehydration();
    const plan = planOf(doc, { atoms: new Set([...ethanol, ...ethene]) });
    expect(plan.groups).toEqual([ethanol, ethene]);
    expect(plan.still).toBeUndefined();
    expect(schemeCopy(doc, plan).atoms.has(acid[0])).toBe(false);
  }));
});

describe('high-severity app fixes (set app)', () => {
  /** Code of main.ts made runnable, with what it uses from the rest of the app passed in. */
  const run = <T>(src: string, deps: Record<string, unknown>): T =>
    new Function(...Object.keys(deps), `return (${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText.replace(/^"use strict";\n/, '').trim().replace(/;$/, '')});`)(...Object.values(deps)) as T;

  it('leaving a slide while a structure is drawn in a box over it keeps that structure, as Done does', () => {
    // the slide's drawing is put away by Deck.detach, which calls onLeave first: the structure being
    // drawn has to be finished there, or the slide is put away holding it
    const line = main.split('\n').find((l) => l.trimStart().startsWith('deck.onLeave = () =>'))!;
    expect(line).toContain('finishCellStructure(true)');
  });

  /**
   * The app's drawing, `doc`, as main.ts has it: one object whose contents (its atoms map, the
   * contentsKey) are swapped when another slide or tab shows. `leave` shows another slide's.
   */
  const appDrawing = () => {
    const slide = { atoms: new Map(), shapes: new Map<number, { energy?: object; diagram?: object }>([[7, { energy: {}, diagram: {} }]]) };
    const other = { atoms: new Map(), shapes: new Map<number, { energy?: object; diagram?: object }>([[7, { energy: {}, diagram: {} }]]) };
    let on = slide;
    const doc = { style: { bondLength: 14.4 }, get contentsKey() { return on.atoms; }, get shapes() { return on.shapes; } };
    return { doc, leave: () => { on = other; }, back: () => { on = slide; } };
  };
  const sameDrawingOf = (doc: unknown, flash: (m: string) => void) => run<(what?: string, done?: string) => { left: () => boolean }>(body('function sameDrawing('), { doc, flash });

  it('an Energy Diagram or Diagram whose slide was left while its window was open is neither changed nor added on the slide showing', async () => {
    for (const fn of ['energyDiagram', 'smartDiagram'] as const) {
      for (const id of [7, null]) {
        const { doc, leave } = appDrawing();
        const told: string[] = [];
        const flash = (m: string) => { told.push(m); };
        const put = vi.fn();
        // (the window's answer comes back after another slide came up, as when its structure was drawn and the slide changed)
        const ask = async () => { leave(); return { w: 10, h: 10 }; };
        const f = run<(id: number | null) => Promise<void>>(body(`${fn === 'energyDiagram' ? 'async function energyDiagram(' : 'async function smartDiagram('}`), {
          finishTyping: () => {}, doc, flash, sameDrawing: sameDrawingOf(doc, flash),
          askEnergy: ask, askDiagram: ask, paintEnergyPreview: null, chem: {}, energyStructureHooks: {}, diagramSvg: null,
          readDiagramStructures: () => ({}), renderDiagramDoc: () => ({ shapes: new Map() }),
          editor: { putEnergyDiagram: put, putDiagramAt: put, energyPreview: () => ({ box: { x1: 0, y1: 0, x2: 1, y2: 1 } }), fullMeasure: () => null },
          pasteCentre: () => ({ x: 0, y: 0 }), deckNow: () => null, placeWithPointer: async () => ({ x: 0, y: 0 }), centerForBox: () => ({ x: 0, y: 0 }), shapeBox: () => ({ x1: 0, y1: 0, x2: 1, y2: 1 }),
        });
        await f(id);
        expect(put, `${fn} ${id}`).not.toHaveBeenCalled();
        expect(told, `${fn} ${id}`).toHaveLength(1);
      }
    }
    // (and with the slide still showing, the diagram is changed as before)
    const { doc } = appDrawing();
    const put = vi.fn();
    const f = run<(id: number | null) => Promise<void>>(body('async function energyDiagram('), {
      finishTyping: () => {}, doc, flash: () => {}, sameDrawing: sameDrawingOf(doc, () => {}), askEnergy: async () => ({ w: 10, h: 10 }), paintEnergyPreview: null, chem: {}, energyStructureHooks: {},
      editor: { putEnergyDiagram: put }, pasteCentre: () => ({ x: 0, y: 0 }), deckNow: () => null,
    });
    await f(7);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('a diagram item\'s structure drawn while its slide was left is not put in a diagram of the slide showing', async () => {
    const at = main.indexOf('editDiagramStructure: (frameId, line) => {');
    expect(at).toBeGreaterThan(-1);
    const src = main.slice(at + 'editDiagramStructure: '.length, main.indexOf('\n  },', at) + '\n  }'.length);
    const { doc, leave } = appDrawing();
    const told: string[] = [];
    const flash = (m: string) => { told.push(m); };
    const edit = vi.fn();
    const f = run<(frameId: number, line: number) => void>(src, {
      readDiagramStructures: () => ({}), sameDrawing: sameDrawingOf(doc, flash), flash,
      energyStructureHooks: { edit: async () => { leave(); return { atoms: [{}], bonds: [], captions: [], arrows: [], shapes: [] }; } },
      editor: { doc: Object.assign(doc, { edit }), fullMeasure: () => null, changed: () => {} }, applyDiagramStructures: () => {},
    });
    f(7, 1);
    await new Promise((r) => setTimeout(r, 0));
    expect(edit).not.toHaveBeenCalled();
    expect(told).toHaveLength(1);
  });

  it('a label being typed is kept on its own slide when the mouse wheel, Zotero or an issue goes to another slide', () => {
    const order: string[] = [];
    const deck = { index: 0, slides: [{ id: 1 }, { id: 2 }], current: {}, go: (i: number) => { order.push(`go ${i}`); } };
    const scroll = run<(dir: 1 | -1) => boolean>(main.slice(main.indexOf('editor.onScrollPast = ') + 'editor.onScrollPast = '.length, main.indexOf('\n};\n', main.indexOf('editor.onScrollPast = ')) + 2), {
      deckNow: () => deck, orientPrefs: { slideScroll: true }, leaveSlideBox: () => { order.push('leave box'); }, finishTyping: () => { order.push('finish typing'); },
    });
    expect(scroll(1)).toBe(true);
    expect(order).toEqual(['leave box', 'finish typing', 'go 1']);
    // Zotero's Go To and an issue's place on a slide too
    expect(main).toMatch(/goTo: \(id\) => \{ const i = d\.slides\.findIndex\(\(s\) => s\.id === id\); if \(i >= 0 && deckNow\(\) === d\) \{ leaveSlideBox\(\); finishTyping\(\); d\.go\(i\); \} \},/);
    expect(body('function goToIssue(')).toContain('{ leaveSlideBox(); finishTyping(); closeMasterView(); deck.go(p.slide); }');
  });

  it('an SI compound\'s structure is kept as the molfile written for files, so its labels come back as labels', async () => {
    const { keptMolfileDoc, molfileToKeep, drawingMolfileToKeep } = await import('../src/io/chem-formats');
    const { structureDoc, structureMolfile } = await import('../src/sheet/structure-doc');
    const { ACS_1996 } = await import('../src/style');
    const at = main.indexOf('molfileOf: (c) => {');
    expect(at).toBeGreaterThan(-1);
    const src = main.slice(at + 'molfileOf: '.length, main.indexOf('\n      },', at) + '\n      }'.length);
    const molfileOf = run<(c: unknown) => { molblock: string | null; problem?: string }>(src, { structureMolfile, structureDoc, molfileToKeep, drawingMolfileToKeep, siStyleNow: () => ACS_1996 });
    // methyl acetate, CH3C(=O)OCH3 (IUPAC, Nomenclature of Organic Chemistry, 2013, P-65.6.3.2), its methoxy group drawn as the label OMe
    const L = 14.4, d = new Doc();
    d.edit('ester', () => {
      const me = d.addAtom(0, 0, 6), c = d.addAtom(L, -L / 2, 6), o = d.addAtom(L, -1.5 * L, 8), ome = d.addAtom(2 * L, 0, 8, { label: 'OMe' });
      d.addBond(me.id, c.id, 1);
      d.addBond(c.id, o.id, 2);
      d.addBond(c.id, ome.id, 1);
    });
    const m = molfileOf(d.contents());
    expect(m.molblock).toMatch(/M {2}SMT +\d+ OMe/);
    const back = keptMolfileDoc(m.molblock!, ACS_1996)!;
    expect([...back.atoms.values()].map((a) => a.label).filter(Boolean)).toEqual(['OMe']);
    // nothing drawn still says why
    expect(molfileOf({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [] }).molblock).toBeNull();
    // and the engine is given the molfile worked out from that drawing (engineMolfileOf), for every
    // formula, weight, SMILES, name and check of an SI structure
    const host = body('function loadSiMode(');
    expect(host).toContain('chem.analyze([{ molblock: engineMolfileOf(mol, siStyleNow()), map: [] }])');
    expect(host).toContain('smiles: async (mol) => (keptNumberedLeft(mol, siStyleNow()) ? null : chem.molToSmiles(engineMolfileOf(mol, siStyleNow()))),');
    expect(host).toContain('const mol = engineMolfileOf(kept, siStyleNow());');
    expect(main.match(/chem\.siFacts\((?!siEngineMols\()/g)).toBeNull();
  });

  it('Reload Project (web) holds AutoSave off while it asks whether to discard the changes', async () => {
    const p = {}, tab = { id: 1 };
    const st: { ref: { kind: string }; counter: { dirty: boolean; saved: number; changes: number }; autoPaused: boolean; discarded: boolean; name: string } = { ref: { kind: 'handle' }, counter: { dirty: true, saved: 0, changes: 2 }, autoPaused: false, discarded: false, name: 'Example.chemsi' };
    let pausedWhileAsked: boolean | null = null;
    const reload = run<(p: unknown) => Promise<void>>(body('async function reloadSiWeb('), {
      siTabOf: () => tab, siWebStates: new Map([[p, st]]), flash: () => {}, siMode: { saved: async () => {} },
      askChoice: async () => { pausedWhileAsked = st.autoPaused; return 'cancel'; },
      inTime, ANSWER_MS, SHARE_MS: 1000, webSlowNote: () => '', stampOf: async () => null, readRef: async () => null, showError: async () => {}, ws: { ...webSaving(tab), noteChange: () => {}, close: async () => true }, openSiWeb: async () => {},
      siWebReloading: new WeakSet(),
    });
    await reload(p);
    expect(pausedWhileAsked).toBe(true);
    // Cancel: AutoSave goes on as before
    expect(st.autoPaused).toBe(false);
  });

  it('Reload Project (web) puts AutoSave back however it ends, and a second Reload while one is open does nothing', async () => {
    const p = {}, tab = { id: 1 };
    const st = { ref: { kind: 'handle' }, counter: { dirty: true, saved: 0, changes: 2 }, autoPaused: false, discarded: false, name: 'Example.chemsi' };
    let answer!: (v: string) => void;
    const asked: number[] = [], said: string[] = [];
    const reload = run<(p: unknown) => Promise<void>>(body('async function reloadSiWeb('), {
      siTabOf: () => tab, siWebStates: new Map([[p, st]]), flash: () => {}, siMode: { saved: async () => {} },
      askChoice: () => { asked.push(1); if (asked.length > 1) throw new Error('asked twice'); return new Promise<string>((r) => { answer = r; }); },
      inTime, ANSWER_MS, SHARE_MS: 1000, webSlowNote: () => '', stampOf: async () => null, readRef: async () => { throw new Error('the file is gone'); }, showError: async (m: string) => { said.push(m); }, ws: { ...webSaving(tab), noteChange: () => {}, close: async () => true }, openSiWeb: async () => {},
      siWebReloading: new WeakSet(),
    });
    const first = reload(p);
    await new Promise((r) => setTimeout(r, 0));
    // (pressed again while the question is up: the first Reload goes on, and AutoSave stays paused for it)
    await reload(p);
    expect(asked).toHaveLength(1);
    expect(st.autoPaused).toBe(true);
    answer('reload');
    await first;
    expect(said).toEqual(['Example.chemsi could not be read again, so the project was left as it is: the file is gone']);
    expect(st.autoPaused).toBe(false);
  });

  it('an AutoSave waiting on the browser\'s permission when Reload Project pauses it saves nothing', async () => {
    const p = {}, tab = { si: p };
    const st = { ref: { kind: 'handle', handle: {} }, counter: { dirty: true, saved: 0, changes: 2 }, autoPaused: false, stamp: null, name: 'Example.chemsi' };
    let allow!: (v: boolean) => void;
    const saving = webSaving(tab);
    const wrote = vi.fn();
    const save = run<(tab: unknown, how: string, as: boolean) => Promise<boolean>>(body('async function saveSiWeb('), {
      siWebStates: new Map([[p, st]]), flash: () => {}, siWebSaveName: () => st.name, canSaveBack: () => true,
      webStampSoon: async () => ({ now: null, missing: false }), mayWrite: () => new Promise<boolean>((r) => { allow = r; }),
      ws: { ...saving, discardChosen: () => false }, siAutoSaveOn: () => true, saveQuestionOpen: () => false, siMode: { saved: async () => { wrote(); } }, stampOf: async () => { wrote(); return null; }, packWeb: async () => { wrote(); return 1; },
    });
    const autosave = save(tab, 'autosaved', false);
    await new Promise((r) => setTimeout(r, 0));
    // (Reload Project starts while the browser is asked, and pauses AutoSave for its question)
    st.autoPaused = true;
    allow(true);
    expect(await autosave).toBe(false);
    expect(wrote).not.toHaveBeenCalled();
    expect(saving.saves.isSaving(tab)).toBe(false);
  });
});
