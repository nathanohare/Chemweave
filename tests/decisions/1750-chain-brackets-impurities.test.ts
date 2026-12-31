// @vitest-environment jsdom
//
// Decision (#1750): the Chain tool takes its angle steps from Settings, with 15° while Alt is held; a
// labeled repeat bracket with no partner is said not to count, in the Analysis panel and as a warning; the
// R-Group Table shows ? for brackets with no number or letter and a formula such as (C2H4)n for a letter; an
// impurity table without the NMR solvent chosen shows no shifts and names the solvents it has.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Shape } from '../../src/model';
import { Editor } from '../../src/editor/editor';
import { Renderer } from '../../src/render/renderer';
import { modifierHints } from '../../src/editor/cursor-aids';
import { StructureChecks } from '../../src/chem/warnings';
import { shownProblems } from '../../src/live/visible';
import { checkDrawings } from '../../src/ui/mode-problems';
import { unpairedRepeatAtoms, unpairedRepeats } from '../../src/chem/polymer';
import { analysisHtml, countedRow, withNotes } from '../../src/ui/analysis-panel';
import { rGroupCells, rowMasses, rowMolfiles, type RowExport, type RowMass } from '../../src/chem/rgroup';
import { bracketsAround } from '../../src/objects';
import { respond } from '../../src/worker/chem-respond';
import type { FragmentResult } from '../../src/worker/chem-worker';
import { readCdxml } from '../../src/io/cdxml';
import { writeCdxml } from '../../src/io/cdxml-write';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../../src/ui/knowledge-base';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  localStorage.clear();
});

describe('decision: Chain tool', () => {
  /** An editor with the chain tool, `drag` from (100, 100) and the chain's own direction, start to second-next atom. */
  function chainEditor(step: 10 | 15 | 30) {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    overlay.setPointerCapture = () => {};
    const doc = new Doc(), renderer = new Renderer(scene, overlay), editor = new Editor(doc, renderer, host);
    editor.setTool('chain');
    editor.options.snapAngleStep = step;
    const start = { x: 100, y: 100 };
    const pointer = (type: string, deg: number | null, keys: PointerEventInit = {}) => {
      const at = deg === null ? start : { x: start.x + 90 * Math.cos(deg * Math.PI / 180), y: start.y + 90 * Math.sin(deg * Math.PI / 180) };
      const pos = renderer.toScreen(at);
      overlay.dispatchEvent(new PointerEvent(type, { clientX: pos.x, clientY: pos.y, pointerType: 'mouse', bubbles: true, buttons: type === 'pointerup' ? 0 : 1, ...keys }));
    };
    const way = () => {
      const [a, , c] = [...doc.atoms.values()];
      return Math.atan2(c.y - a.y, c.x - a.x) * 180 / Math.PI;
    };
    return { doc, pointer, way };
  }

  it.each([[30, 19, 30], [30, 14, 0], [10, 19, 20], [15, 19, 15]] as const)('points in %i° steps: a drag at %i° gives %i°', (step, at, want) => {
    const { pointer, way } = chainEditor(step);
    pointer('pointerdown', null);
    pointer('pointermove', at);
    pointer('pointerup', at);
    expect(way()).toBeCloseTo(want, 4);
  });

  it('points in 15° steps while Alt is held, pressed before the drag or during it', () => {
    for (const first of [true, false]) {
      const { pointer, way } = chainEditor(30);
      pointer('pointerdown', null, { altKey: first });
      pointer('pointermove', 14);
      if (!first) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true, cancelable: true }));
      pointer('pointerup', 14, { altKey: true });
      expect(way()).toBeCloseTo(15, 4);
      document.body.replaceChildren();
    }
  });

  it('goes back to the setting when Alt is let go before the button', () => {
    const { pointer, way } = chainEditor(30);
    pointer('pointerdown', null, { altKey: true });
    pointer('pointermove', 14, { altKey: true });
    pointer('pointerup', 14);
    expect(way()).toBeCloseTo(0, 4);
  });

  it('says what Alt does beside the pointer, only where it changes something', () => {
    const base = { tool: 'chain', drag: 'draw', fixedAngles: true, fixedLength: true, snapping: false, asksChain: true } as const;
    const none = { shift: false, alt: false, ctrl: false };
    expect(modifierHints({ ...base, chainStep: 30 }, none).map((h) => h.text)).toEqual(['15° steps']);
    expect(modifierHints({ ...base, chainStep: 15 }, none).map((h) => h.text)).toEqual(['no length question']);
    expect(modifierHints({ ...base, drag: 'none', chainStep: 30 }, none).map((h) => h.text)).toEqual(['no length question']);
  });
});

/** H–O–[CH2–CH2–O]–R1 with a bracket either side of the unit; `text` on the closing one, `halves` which are drawn. */
function glycol(text: string | undefined, halves: 'both' | 'left' | 'right' = 'both') {
  const doc = new Doc();
  const shapes: Shape[] = [];
  doc.edit('Draw', () => {
    const at = [doc.addAtom(0, 0, 6, { label: 'R2' }), doc.addAtom(20, 0, 8), doc.addAtom(40, 0), doc.addAtom(60, 0), doc.addAtom(80, 0, 8), doc.addAtom(100, 0, 6, { label: 'R1' })];
    for (let i = 1; i < at.length; i++) doc.addBond(at[i - 1].id, at[i].id);
    const [left, right] = bracketsAround({ x1: 30, y1: -12, x2: 90, y2: 12 }, 'square');
    if (halves !== 'right') shapes.push(doc.addShape(halves === 'left' ? { ...left, repeat: text } : left));
    if (halves !== 'left') shapes.push(doc.addShape({ ...right, repeat: text }));
  });
  return { doc, shapes };
}

describe('a repeat bracket with no partner', () => {
  it('is a warning on the bracket, and none once its partner is back', () => {
    const { doc, shapes } = glycol('n');
    const checks = new StructureChecks(doc);
    const lone = () => { checks.update(); return checks.list().filter((w) => w.kind === 'shape'); };
    expect(lone()).toEqual([]);
    const version = checks.version;
    doc.edit('Delete', () => doc.removeShape(shapes[0].id));
    expect(lone().map((w) => [w.id, w.text])).toEqual([[shapes[1].id, ["The repeat bracket labeled n has no partner facing it, so it isn't counted."]]]);
    expect(checks.version).toBeGreaterThan(version);
    expect(checks.bracketsChanged).toEqual([shapes[1].id]);
    doc.undo();
    expect(lone()).toEqual([]);
  });

  it('is listed for slides, documents and sheets too, but not when it is hidden or ignored', () => {
    const { doc, shapes } = glycol('n', 'right');
    expect(checkDrawings([{ where: 'Slide 2', doc }]).problems.map((p) => p.where + ': ' + p.text)).toEqual(["Slide 2: The repeat bracket labeled n has no partner facing it, so it isn't counted."]);
    const checks = new StructureChecks(doc);
    checks.update();
    doc.edit('Ignore Warning', () => doc.updateShape(shapes[0].id, { ignoreWarnings: true }));
    checks.update();
    expect(checks.list().filter((w) => w.kind === 'shape')).toEqual([]);
    expect(checks.ignored()).toMatchObject([{ kind: 'shape', id: shapes[0].id }]);
    doc.edit('Hide', () => doc.updateShape(shapes[0].id, { ignoreWarnings: undefined, hidden: true }));
    checks.update();
    expect(shownProblems(doc, checks.list())).toEqual([]);
  });

  it('says nothing about brackets with no label, a pair drawn as one, or a page with no structure', () => {
    expect(unpairedRepeats(glycol(undefined, 'right').doc)).toEqual([]);
    const pair = new Doc();
    pair.edit('Draw', () => { pair.addAtom(5, 0); pair.addShape({ kind: 'bracket', bracket: 'square', pair: true, repeat: 'n', x1: 0, y1: 10, x2: 0, y2: -10 }); });
    expect(unpairedRepeats(pair)).toEqual([]);
    const empty = new Doc();
    empty.edit('Draw', () => { empty.addShape({ ...bracketsAround({ x1: 0, y1: 0, x2: 20, y2: 20 }, 'square')[1], repeat: 'n' }); });
    const checks = new StructureChecks(empty);
    checks.update();
    expect(checks.list()).toEqual([]);
  });

  it('keeps the choice to ignore it in the file', () => {
    const { doc, shapes } = glycol('n', 'right');
    doc.edit('Ignore Warning', () => doc.updateShape(shapes[0].id, { ignoreWarnings: true }));
    const back = readCdxml(writeCdxml(doc)).doc;
    const s = [...back.shapes.values()].find((x) => x.kind === 'bracket')!;
    expect(s.repeat).toBe('n');
    expect(s.ignoreWarnings).toBe(true);
    // (and an ordinary bracket has none)
    const plain = readCdxml(writeCdxml(glycol('n', 'right').doc)).doc;
    expect([...plain.shapes.values()].map((x) => x.ignoreWarnings)).toEqual([undefined]);
  });

  it('is noted in the Analysis panel under the structure it is on', () => {
    const { doc, shapes } = glycol('n', 'right');
    let far = 0;
    // (nearer the bracket's lower end than anything of its own structure, but no bond of it runs through the bracket)
    doc.edit('Draw', () => { far = doc.addAtom(90, 20).id; });
    const at = unpairedRepeatAtoms(doc, shapes[0])[0];
    expect(doc.fragmentOf(at).size).toBe(6);
    expect(doc.fragmentOf(at).has(far)).toBe(false);
    // (one bracket drawn across two structures is on both)
    const two = glycol('n', 'right').doc;
    let second: number[] = [];
    two.edit('Draw', () => {
      const [a, b] = [two.addAtom(70, 8), two.addAtom(110, 8)];
      two.addBond(a.id, b.id);
      second = [a.id, b.id];
    });
    const on = unpairedRepeatAtoms(two, [...two.shapes.values()][0]);
    expect(on.map((id) => two.fragmentOf(id).size).sort()).toEqual([2, 6]);
    expect(rowMolfiles(two, second, [], [{ values: [] }])).toEqual([null]);
    expect(rowMolfiles(two, [...two.fragmentOf(1)], ['R1', 'R2'], [{ values: ['H', 'H'] }])).toEqual([null]);
    const html = analysisHtml({ error: 'No answer' } as FragmentResult, 0, '[M+H]+', {});
    const box = document.createElement('div');
    box.innerHTML = withNotes(html, ['The bracket <n>', 'The bracket <n>']);
    expect([...box.querySelectorAll('.frag > p.muted')].map((p) => p.textContent)).toEqual(['The bracket <n>']);
    expect(withNotes(html, [])).toBe(html);
  });
});

describe('R-Group Table with repeat brackets', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

  async function masses(doc: Doc, values: string[][], labels = ['R1', 'R2']): Promise<RowMass[]> {
    const mols = rowMolfiles(doc, [...doc.atoms.keys()], labels, values.map((v) => ({ values: v })));
    return rowMasses(mols, mols.map((m) => !!m), async (sent) => {
      const a = respond(RDKit, { type: 'analyze', id: 1, mols: sent.map((m) => ({ molblock: m!.molblock, map: m!.map })) });
      return { results: a.type === 'analyze' ? a.results : [] };
    }, (m, r: FragmentResult) => (m!.left.length ? countedRow(doc, m as RowExport, r, async (molblock, cuts, joins) => {
      const f = respond(RDKit, { type: 'fragments', id: 2, molblock, cuts, joins });
      return f.type === 'fragments' ? f.results : null;
    }) : undefined));
  }
  const text = (rows: string[][], m: RowMass[]) => rGroupCells(['R1', 'R2'], rows.map((values, i) => ({ number: String(i + 1), values })), m, [{ kind: 'formula', on: true }, { kind: 'mw', on: true }, { kind: 'exact', on: true }])
    .slice(1).map((r) => r.slice(3).map((c) => c.runs.map((x) => x.text).join('')));

  it('gives a polymer\'s formula as its end groups and unit, (C2H4O)n, and no mass', async () => {
    // poly(ethylene glycol), H–(OCH2CH2)n–OH: (C2H4O)n·H2O (PubChem SID/CAS 25322-68-3); its methyl ether
    // has a methyl for one H (CAS 9004-74-4)
    const rows = [['H', 'H'], ['Me', 'H']];
    const m = await masses(glycol('n').doc, rows);
    expect(text(rows, m)).toEqual([['H2O(C2H4O)n', '?', '?'], ['CH4O(C2H4O)n', '?', '?']]);
    const cell = rGroupCells(['R1', 'R2'], [{ number: '1', values: rows[0] }], m, [{ kind: 'formula', on: true }])[1][3];
    expect(cell.runs.at(-1)).toEqual({ text: 'n', sub: true, italic: true });
  }, 30000);

  it('still counts a number, and gives ? where the brackets say nothing', async () => {
    // diethylene glycol, HOCH2CH2OCH2CH2OH: C4H10O3, 106.12 g/mol (PubChem CID 8117)
    expect(text([['H', 'H']], await masses(glycol('2').doc, [['H', 'H']]))[0].slice(0, 2)).toEqual(['C4H10O3', '106.12']);
    for (const d of [glycol(undefined), glycol('n', 'right'), glycol('2', 'left')]) expect(await masses(d.doc, [['H', 'H']])).toEqual([null]);
    // (a labeled bracket drawn elsewhere on the page, or one hidden, says nothing of this structure)
    for (const [d, change] of [[glycol('2', 'left').doc, { x1: 900, x2: 900 }], [glycol('2', 'left').doc, { hidden: true }], [glycol(undefined).doc, { hidden: true }]] as [Doc, Partial<Shape>][]) {
      d.edit('Change', () => { for (const s of d.shapes.values()) d.updateShape(s.id, change); });
      expect((await masses(d, [['H', 'H']]))[0]?.formula, JSON.stringify(change)).toBe('C2H6O2');
    }
    // (one whose warning is ignored too when it is drawn beside the structure, but not across a bond of it)
    const ignored = glycol('2', 'left').doc;
    ignored.edit('Ignore Warning', () => { for (const s of ignored.shapes.values()) ignored.updateShape(s.id, { ignoreWarnings: true }); });
    expect(await masses(ignored, [['H', 'H']])).toEqual([null]);
    const left = Math.min(...[...ignored.atoms.values()].map((a) => a.x)) - 4;
    ignored.edit('Move', () => { for (const s of ignored.shapes.values()) ignored.updateShape(s.id, { x1: left, x2: left }); });
    expect((await masses(ignored, [['H', 'H']]))[0]?.formula).toBe('C2H6O2');
    // (a pair labeled with only spaces, as a file may have it, says as little as one with no label)
    expect(await masses(glycol(' ').doc, [['H', 'H']])).toEqual([null]);
    // (brackets round the whole structure, an ion's or a transition state's, repeat nothing: ethylene glycol, C2H6O2, 62.07 g/mol, PubChem CID 174)
    const whole = glycol(undefined, 'left').doc;
    whole.edit('Draw', () => {
      for (const id of [...whole.shapes.keys()]) whole.removeShape(id);
      for (const b of bracketsAround({ x1: -20, y1: -12, x2: 120, y2: 12 }, 'square')) whole.addShape(b);
    });
    expect(text([['H', 'H']], await masses(whole, [['H', 'H']]))[0].slice(0, 2)).toEqual(['C2H6O2', '62.07']);
  }, 30000);
});

describe('Knowledge Base impurity table without the solvent chosen', () => {
  it('shows no shifts, says which solvents it has, and shows them once one is picked', async () => {
    const col = [{ key: 'c', label: 'Compound' }, { key: 's', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }];
    // acetone CH3: CDCl3 2.17, DMSO-d6 2.09, C6D6 1.55 (J. Org. Chem. 1997, 62, 7512-7515, Table 1)
    const tables = [
      { id: 'user-a', title: 'Benzene Table', columns: col, about: '', sources: [], rows: [{ c: 'Acetone', s: 'C6D6', h: '1.55' }] },
      { id: 'user-b', title: 'Other Table', columns: col, about: '', sources: [], rows: [{ c: 'Acetone', s: 'CDCl3', h: '2.17' }, { c: 'Acetone', s: 'DMSO-d6', h: '2.09' }] },
    ];
    localStorage.setItem('chem-illustrator.kb.nmrSolvent', 'C6D6');
    const host: KnowledgeBaseHost = {
      flash: () => {}, readImported: async () => JSON.stringify(tables), writeImported: async () => {}, pickTable: async () => null, copyText: async () => {}, openUrl: () => {},
      canonical: async () => null, layout: { get: () => undefined, set: () => {} },
    };
    const kb = new KnowledgeBaseWindow(host);
    await kb.open();
    const openTab = (title: string) => [...document.querySelectorAll<HTMLButtonElement>('.kb-tab')].find((b) => b.firstElementChild?.textContent === title)!.click();
    const pick = () => [...document.querySelectorAll<HTMLLabelElement>('.kb-filters label')].find((l) => l.querySelector('span')?.textContent === 'NMR taken in')!.querySelector('select')!;
    const rows = () => document.querySelectorAll('.kb-table tbody tr').length;
    openTab('Benzene Table');
    expect(rows()).toBe(1);
    openTab('Other Table');
    expect(rows()).toBe(0);
    expect(document.querySelector('.kb-empty')!.textContent).toBe('Other Table has no shifts in C₆D₆. It has them in CDCl₃, DMSO-d₆: choose one under NMR taken in.');
    expect(pick().selectedOptions[0].textContent).toBe('C₆D₆ (not in this table)');
    pick().value = 'CDCl3';
    pick().dispatchEvent(new Event('change'));
    expect(rows()).toBe(1);
    expect([...pick().options].map((o) => o.textContent)).toEqual(['All', 'CDCl₃', 'DMSO-d₆']);
    pick().value = '';
    pick().dispatchEvent(new Event('change'));
    expect(rows()).toBe(2);
    kb.close();
  }, 60000);

  it('keeps the rows where the column says nothing of the solvent, and a search goes to a table that has it', async () => {
    const col = (first: string) => [{ key: 'c', label: first }, { key: 's', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }];
    // shifts in CDCl3 and DMSO-d6 from J. Org. Chem. 1997, 62, 7512-7515, Table 1
    const tables = [
      { id: 'user-a', title: 'Impurities', columns: [{ key: 's', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }], about: '', sources: [], rows: [{ s: 'Acetone', h: '2.17' }, { s: 'Chloroform', h: '7.26' }, { s: 'Water (D2O)', h: '1.56' }] },
      { id: 'user-b', title: 'Blank', columns: col('Compound'), about: '', sources: [], rows: [{ c: 'Acetone', h: '2.17' }] },
      { id: 'user-e', title: 'Dashes', columns: col('Compound'), about: '', sources: [], rows: [{ c: 'Acetone', s: '—', h: '2.17' }] },
      { id: 'user-c', title: 'In DMSO', columns: col('Compound'), about: '', sources: [], rows: [{ c: 'Examplane', s: 'DMSO-d6', h: '2.09' }] },
      { id: 'user-d', title: 'In Chloroform', columns: col('Compound'), about: '', sources: [], rows: [{ c: 'Examplane', s: 'CDCl3', h: '2.17' }] },
    ];
    localStorage.setItem('chem-illustrator.kb.nmrSolvent', 'CDCl3');
    const copied: string[] = [], said: string[] = [];
    const kb = new KnowledgeBaseWindow({
      flash: (m: string) => { said.push(m); }, readImported: async () => JSON.stringify(tables), writeImported: async () => {}, pickTable: async () => null, copyText: async (t: string) => { copied.push(t); }, openUrl: () => {},
      canonical: async () => null, layout: { get: () => undefined, set: () => {} },
    } as KnowledgeBaseHost);
    await kb.open();
    const openTab = (title: string) => [...document.querySelectorAll<HTMLButtonElement>('.kb-tab')].find((b) => b.firstElementChild?.textContent === title)!.click();
    const rows = () => document.querySelectorAll('.kb-table tbody tr').length;
    openTab('Impurities');
    expect(rows()).toBe(3);
    for (const t of ['Blank', 'Dashes']) { openTab(t); expect(rows(), t).toBe(1); }
    const search = document.querySelector<HTMLInputElement>('dialog input[type="search"], .kb-search')!;
    search.value = 'Examplane';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(document.querySelector('.kb-tab.on')!.firstElementChild!.textContent).toBe('In Chloroform'));
    openTab('In DMSO');
    [...document.querySelectorAll('button')].find((b) => /^Copy/.test(b.textContent ?? ''))!.click();
    await vi.waitFor(() => expect(said.at(-1)).toContain('has no shifts in CDCl₃'));
    expect(copied).toEqual([]);
    kb.close();
  }, 60000);
});
