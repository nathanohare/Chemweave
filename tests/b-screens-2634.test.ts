// @vitest-environment jsdom
//
// Canvas and other screens: coordinators #2634. One describe for each line of changes/b-screens-2634.md, in its order.
// (Plumbing tests with invented drawings: which atoms, pictures and settings each command is given, no chemistry value worked out.)

import { structuresOf } from '../src/editor/perspective';
import { spaceOf } from '../src/chem/atom-place';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { followParas, type Anim } from '../src/deck/animation';
import { highlightDoc } from '../src/deck/playback';
import { refitNewman, structureKey } from '../src/design/newman';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { cxSmiles, isReactionSmiles } from '../src/chem/reaction-io';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import * as orbitals from '../src/chem/orbitals';
import { inPerspective } from '../src/chem/atom-frame';
import { showsStereo } from '../src/chem/off-screen-stereo';
import { looksLikeChemistry, readPasteEvent } from '../src/io/clipboard';
import { linkOfRecord } from '../src/io/xls-links';
import { hasFormatting, htmlToRich } from '../src/text/html';
import { checkCompounds, type CheckDeps } from '../src/library/check';
import { cleanCompound } from '../src/library/library';
import { notTilted } from '../src/editor/pi-tilt';
import { Doc, type Contents, type ParaStyle } from '../src/model';
import { resolve } from '../src/morph/mapping';
import { sceneOf } from '../src/morph/scene';
import { chartPictureNow } from '../src/render/chart-box-paint';
import { decodeDib } from '../src/render/emf-read';
import { Renderer, withMeasure } from '../src/render/renderer';
import { newChartBox, noteShared, type ChartBox } from '../src/sheet/chart-box';
import { arialWidth } from '../src/text-metrics';
import { PanelFields, buildParaRows } from '../src/ui/para-rows';
import { CALCULATE_AFTER, rGroupGrid, type RGroupGridHost } from '../src/ui/rgroup-grid';
import { CUSTOM_MAX } from '../src/chem/rgroup';
import { respond } from '../src/worker/chem-respond';
import { editorOn, polyene, snapshot, turn } from './orbital-kit';

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const main = read('src/main.ts');
/** The text of a file from one place to the end of the next `to`. */
const part = (from: string, to: string, of = main) => { const at = of.indexOf(from); if (at < 0) throw new Error(`not found: ${from}`); return of.slice(at, of.indexOf(to, at) + to.length); };
/** A function of main.ts, run with these in place of what it uses. */
const made = <T>(code: string, name: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}; return ${name};`)(...Object.values(deps)) as T;
const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Paste ▸ Keep Source Formatting on a word that could be a SMILES', () => {
  const html = '<p style="color:#ff0000"><b>CO</b></p>';
  it('is given the formatting that came with the word', async () => {
    const data = { getData: (t: string) => (t === 'text/html' ? html : t === 'text/plain' ? 'CO' : ''), files: [], items: [], types: ['text/plain', 'text/html'] };
    expect(await readPasteEvent({ clipboardData: data } as unknown as ClipboardEvent)).toEqual({ kind: 'text', text: 'CO', html });
  });
  it('pastes it as formatted text, and Paste as a structure as before', async () => {
    const run = async (text: string, keep: boolean, from: string | undefined = html) => {
      const put: string[] = [];
      const pasteText = made<(text: string, html?: string, plain?: boolean, keep?: boolean) => Promise<void>>(part('async function pasteText(', "  if (left) flash(note = [note, left]").replace(/ {2}if \(left\) flash\(note = \[note, left\]$/, '}'), 'pasteText', {
        sameDrawing: () => ({ left: () => false }), looksLikeChemistry, htmlToRich, hasFormatting, chem: { ready: true }, pasteChemistry: async () => { put.push('structure'); return true; }, leftOutNote: () => '', flash: () => {},
        engineDownText: () => '', isRxn: () => false, isReactionSmiles, cxSmiles, parasToPaste: () => undefined, finishTyping: () => {}, pastePoint: () => ({ x: 0, y: 0 }), slideContentArea: () => null, placingPage: () => null,
        renderer: { useStyle: () => {}, captionFrame: () => ({ x1: 0, x2: 1, y1: 0, y2: 1 }) }, editor: { placeClear: () => {}, changed: () => {} },
        doc: { style: { bondLength: 14.4 }, edit: (_l: string, f: () => void) => f(), addCaption: (c: { runs: { text: string; bold?: boolean }[] }) => { put.push(c.runs.map((r) => `${r.text}${r.bold ? ' bold' : ''}`).join('')); return { id: 1 }; } },
      });
      await pasteText(text, from, false, keep);
      return put;
    };
    expect(await run('CO', true)).toEqual(['CO bold']);
    expect(await run('CO', false)).toEqual(['structure']);
    // (a reaction or CXSMILES is no word)
    expect(await run('CCO>>CC=O', true)).toEqual(['structure']);
    expect(await run('CCO |$;;R1$|', true)).toEqual(['structure']);
    // (with no formatting to keep, or none but a picture, it is a structure as before)
    expect(await run('CO', true, '')).toEqual(['structure']);
    expect(await run('CO', true, '<img src="x.png">')).toEqual(['structure']);
  });
});

describe('changing the unit of molar energies', () => {
  it('paints the drawing and the slide list\'s pictures again', () => {
    const calls: string[] = [], say = (name: string) => () => { calls.push(name); };
    let unit = 'kJ/mol', told = () => {};
    made('let chartEnergy = fitEnergyUnit();\n' + part('onAnalysisPrefs(() => {\n  if (chartEnergy === fitEnergyUnit()) return;', '\n});\n'), 'chartEnergy', {
      onAnalysisPrefs: (f: () => void) => { told = f; }, fitEnergyUnit: () => unit, sheetMode: null, docMode: null,
      renderer: { repaintAll: say('tiles') }, editor: { requestScene: say('scene') }, slideList: { refreshAll: say('slides') }, sorterOn: true, sorterList: { refreshAll: say('sorter') }, notesView: { shown: true, rebuild: say('notes') },
    });
    told();
    expect(calls).toEqual([]);
    unit = 'kcal/mol';
    told();
    expect(calls.sort()).toEqual(['notes', 'scene', 'slides', 'sorter', 'tiles']);
  });
});

describe('an SI project\'s Paragraph box that is open when the unit of lengths is changed', () => {
  it('shows its indents in the new unit', () => {
    const line = part('onLengthUnit(() => {', '\n', read('src/ui/si-mode.ts'));
    for (const open of [true, false]) {
      let told = () => {}, updated = 0;
      const set = made<() => void>(`const set = function () { ${line} };`, 'set', { onLengthUnit: (f: () => void) => { told = f; } });
      set.call({ activeTable: null, activeFigure: null, paraBox: { box: { open }, update: () => { updated++; } } } as never);
      told();
      expect(updated).toBe(open ? 1 : 0);
    }
  });
});

describe('a Newman projection saved by an earlier version, linked to a structure with a Haworth ring', () => {
  it('is drawn again when a group is moved to the other side of the ring', () => {
    const doc = new Doc();
    doc.bulk(() => { placeTemplate(doc, templateById('b-glc')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)); });
    const arm = [...doc.atoms.values()].find((a) => a.label === 'CH2OH')!, b = doc.bonds.get(doc.adj.get(arm.id)![0])!, on = doc.atoms.get(b.a1 === arm.id ? b.a2 : b.a1)!;
    // (as saved before the sides counted: the key without them)
    const key = structureKey(doc, doc.atoms.keys()).replace(/,?\d+[\^_]/g, '').replace('2;^', '2;');
    let id = 0, stale: number[] = [];
    const link = { atoms: [...doc.atoms.keys()], front: on.id, back: arm.id, key };
    doc.edit('p', () => { id = doc.addShape({ kind: 'oval', x1: 0, y1: 0, x2: 9, y2: 9, newman: { link } as never }).id; });
    doc.beforeCommit = (before) => { stale = refitNewman(doc, before); };
    doc.edit('Move', () => doc.moveAtoms([...doc.atoms.keys()], 30, 10));
    expect(stale).toEqual([]);
    const at = doc.atoms.get(arm.id)!, ring = doc.atoms.get(on.id)!;
    doc.edit('Move', () => doc.updateAtom(arm.id, { y: 2 * ring.y - at.y }));
    expect(stale).toEqual([id]);
  });
});

describe('a link to a file with # in its name in an .xls workbook', () => {
  /** An HLINK record ([MS-XLS] 2.4.140) of a file moniker ([MS-OSHARED] 2.3.7.1, 2.3.7.8). */
  const record = (path: string): Uint8Array => {
    const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255], name = [...new TextEncoder().encode(path), 0];
    const FILE = '0303000000000000c000000000000046'.match(/../g)!.map((x) => parseInt(x, 16));
    return new Uint8Array([...Array(24).fill(0), ...u32(2), ...u32(3), ...FILE, 0, 0, ...u32(name.length), ...name, 0xff, 0xff, 0xad, 0xde, ...Array(20).fill(0), ...u32(0)]);
  };
  const ansi = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
  it('goes to that file, not to a bookmark in another', () => {
    const got = linkOfRecord(record('C:\\Work\\report.docx#Results'), ansi)!;
    expect(got).toContain('report.docx%23Results');
    expect(linkOfRecord(record('C:\\Work\\report.docx'), ansi)).not.toContain('#');
  });
});

describe('a triplet in a 3-D molfile that has text saying M  RAD', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let R: any;
  beforeAll(async () => { R = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
  it('is still one once flattened, whatever an atom\'s alias or the title says', () => {
    // (three carbons in a row, the first a carbene; CTfile Formats: M  RAD 3 is a triplet, 1 a singlet, and an A line's text is on the line after it)
    const atom = (x: number, y: number, z: number) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${z.toFixed(4).padStart(10)} C   0  0`;
    const mol = (title: string, alias: string[]) => [title, '  test', '', '  3  2  0  0  0  0  0  0  0  0999 V2000', atom(0, 0, 0), atom(1.3, 0.6, 0.4), atom(2.6, 0, -0.5), '  1  2  1  0', '  2  3  1  0', 'M  RAD  1   1   3', ...alias, 'M  END'].join('\n');
    const rad = (text: string) => {
      const out = (respond(R, { type: 'flatten3D', id: 1, molblock: text } as never) as unknown as { molblock: string }).molblock.split('\n');
      return out.slice(4).filter((l, i, a) => l.startsWith('M  RAD') && !a[i - 1].startsWith('A  ')).map((l) => l.trim().split(/\s+/).slice(2).join(' '));
    };
    expect(rad(mol('plain', []))).toEqual(['1 1 3']);
    expect(rad(mol('plain', ['A    3', 'M  RAD  1   1   1']))).toEqual(['1 1 3']);
    expect(rad(mol('M  RAD  1   1   1', []))).toEqual(['1 1 3']);
  });
});

describe('Check Library when the chemistry engine gives no answer', () => {
  it('names the compounds it could not check', async () => {
    const mb = ['', '  test', '', '  1  0  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0', 'M  END'].join('\n');
    const d = new Doc();
    d.edit('Draw', () => { d.addAtom(0, 0); });
    const entry = cleanCompound({ id: 'c1', smiles: 'C', molfile: mb, formula: 'CH4', mw: 16, drawing: d.contents(), added: 1, modified: 1, files: [] })!;
    const check = (answer: string | null | undefined) => checkCompounds([entry], { smiles: async (m) => m.map(() => answer), structure: async () => null, file: async () => [] } as unknown as CheckDeps);
    expect((await check(undefined))!.unanswered).toEqual(['c1']);
    // (answered, or refused as no structure: nothing to say)
    expect((await check('C'))!.unanswered).toBeUndefined();
    expect((await check(null))!.unanswered).toBeUndefined();
    // (the app passes on which it gave no answer for)
    expect(part('return checkCompounds(compounds, {', 'structure:')).not.toMatch(/\|\| null/);
  });
});

describe('a double bond\'s move set by hand, where two isomers swap places', () => {
  it('keeps the pairs it was set on', () => withMeasure((t, s) => arialWidth(t, s), () => {
    // but-1-ene and but-2-ene, and in the product but-2-ene and but-1-ene in the same places
    const doc = new Doc(), chain = (x: number, y: number, double: number) => {
      const ids = [0, 1, 2, 3].map((i) => doc.addAtom(x + 12.5 * i, y + (i % 2 ? 7.2 : 0)).id);
      [0, 1, 2].forEach((i) => doc.addBond(ids[i], ids[i + 1], i === double ? 2 : 1));
      return ids;
    };
    let a1: number[] = [], a2: number[] = [], b1: number[] = [], b2: number[] = [];
    doc.edit('x', () => { a1 = chain(0, 0, 0); a2 = chain(0, 80, 1); b1 = chain(300, 0, 1); b2 = chain(300, 80, 0); });
    const r = new Renderer(noCanvas, noCanvas), A = sceneOf(doc, [...a1, ...a2], r), B = sceneOf(doc, [...b1, ...b2], r), k = a1.map(String);
    const m = resolve({ slides: [[[k[0], k[1]], [k[1], k[2]]]] }, A, B);
    expect(m.slides).toHaveLength(1);
    expect(a1.map((id) => m.nmap.get(String(id)))).toEqual(b1.map(String));
  }));
});

describe('an energy diagram\'s species of two molecules, with a label of each drawn out by hand', () => {
  it('keeps all its atoms when the diagram is drawn again', () => {
    const t = new Doc();
    t.edit('d', () => [0, 1].forEach((i) => { const a = [0, 1, 2].map((j) => t.addAtom(i * 80 + j * 14.4, (j % 2) * 4).id); t.addBond(a[0], a[1]); t.addBond(a[1], a[2]); }));
    const drawn: Contents = t.contents(), doc = new Doc(), d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'S0', g: 0, drawn }, { label: 'S1', g: 10, drawn: { ...drawn, atoms: [], bonds: [] } }] }] };
    const id = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), d, { x: 100, y: 100 }));
    const mine = [...doc.shapes.get(id)!.frame!.speciesAtoms![0]];
    // (as Expand Label does: the new atoms take the label's place and are listed with the species)
    const grow = (on: number, n: number) => { const more: number[] = []; let last = on; for (let i = 0; i < n; i++) { const p = doc.atoms.get(last)!, a = doc.addAtom(p.x + 10, p.y + (i % 2 ? 6 : -6)); doc.addBond(last, a.id); more.push(last = a.id); } return more; };
    let all: number[] = [];
    doc.edit('Expand Label', () => {
      all = [...mine, ...grow(mine[2], 1), ...grow(mine[5], 1)];
      const f = doc.shapes.get(id)!.frame!;
      doc.updateShape(id, { frame: { ...f, atoms: [...new Set([...f.atoms, ...all])], speciesAtoms: [all, ...f.speciesAtoms!.slice(1)] } });
    });
    // (then as many atoms drawn onto one of them as it has)
    doc.edit('Draw', () => { all = [...all, ...grow(all[6], 4)]; });
    doc.edit('re', () => putEnergy(doc, plainMeasure(doc), doc.shapes.get(id)!.energy!, { x: 100, y: 100 }, id));
    expect(doc.shapes.get(id)!.frame!.speciesAtoms![0]).toHaveLength(all.length);
    expect(doc.shapes.get(id)!.energy!.paths[0].points[0].drawn!.atoms).toHaveLength(all.length);
  });
  it('leaves your own molecule alone when an atom drawn out of a label was put on it', () => {
    const t = new Doc();
    t.edit('d', () => { const a = [0, 1, 2].map((j) => t.addAtom(j * 14.4, (j % 2) * 4).id); t.addBond(a[0], a[1]); t.addBond(a[1], a[2]); });
    const drawn = t.contents(), doc = new Doc(), d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 300, h: 160, paths: [{ name: '', color: '#000000', points: [{ label: 'S0', g: 0, drawn }, { label: 'S1', g: 10, drawn: { ...drawn, atoms: [], bonds: [] } }] }] };
    const id = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), d, { x: 100, y: 100 }));
    const mine: number[] = [];
    doc.edit('Expand Label', () => {
      const f = doc.shapes.get(id)!.frame!, list = f.speciesAtoms![0], at = doc.atoms.get(list[2])!, torn = doc.addAtom(at.x + 30, at.y + 30).id;
      for (let i = 0, last = torn; i < 5; i++) { const p = doc.atoms.get(last)!, a = doc.addAtom(p.x + 10, p.y + (i % 2 ? 6 : -6), 7).id; doc.addBond(last, a); mine.push(last = a); }
      doc.updateShape(id, { frame: { ...f, atoms: [...f.atoms, torn], speciesAtoms: [[...list, torn], ...f.speciesAtoms!.slice(1)] } });
    });
    doc.edit('re', () => putEnergy(doc, plainMeasure(doc), doc.shapes.get(id)!.energy!, { x: 100, y: 100 }, id));
    expect(mine.every((x) => doc.atoms.has(x))).toBe(true);
    expect(doc.shapes.get(id)!.energy!.paths[0].points[0].drawn!.atoms.some((a) => a.z === 7)).toBe(false);
  });
});

/** The R-Group Table on the page. */
const grid = (host: RGroupGridHost, rows: Parameters<typeof rGroupGrid>[1] = [{ values: ['Me'] }], cols?: Parameters<typeof rGroupGrid>[3]) => { const g = rGroupGrid(['R1'], rows, host, cols); document.body.append(g.el); return g; };
const GROUP = { drawing: (() => { const d = new Doc(); d.edit('g', () => { d.addAtom(0, 0); }); return d.contents(); })() } as never;

describe('Draw in an R-Group Table just after typing in it', () => {
  it('leaves the calculated columns until the group is drawn', async () => {
    vi.useFakeTimers();
    let done: (g: null) => void = () => {};
    const calculate = vi.fn(async () => null), g = grid({ draw: () => new Promise((r) => { done = r as never; }), calculate, picture: () => document.createElement('i') }, [{ values: ['Me'] }], [{ kind: 'formula', on: true }] as never);
    const box = g.el.querySelector<HTMLInputElement>('input[aria-label="Compound 1 R1"]')!;
    box.value = 'Et';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    [...g.el.querySelectorAll('button')].find((b) => /^Draw/.test(b.title || b.getAttribute('aria-label') || ''))!.click();
    await vi.advanceTimersByTimeAsync(CALCULATE_AFTER * 4);
    expect(calculate).not.toHaveBeenCalled();
    done(null);
    await vi.advanceTimersByTimeAsync(CALCULATE_AFTER * 4);
    expect(calculate).toHaveBeenCalled();
  });
});

describe('a drawn group in an R-Group Table where none can be drawn now', () => {
  it('can\'t be opened, and says why', () => {
    const draw = vi.fn(async () => null), edit = (why: string | null) => { const g = grid({ draw, cantDraw: () => why, picture: () => document.createElement('i') }, [{ values: [GROUP] }]); return [...g.el.querySelectorAll('button')].find((b) => /Edit Drawing/.test(b.getAttribute('aria-label') ?? ''))!; };
    const no = edit('Close the cell first.');
    no.click();
    expect(draw).not.toHaveBeenCalled();
    expect([no.getAttribute('aria-disabled'), no.title]).toEqual(['true', 'Close the cell first.']);
    no.focus();
    expect(document.activeElement).toBe(no);
    edit(null).click();
    expect(draw).toHaveBeenCalledTimes(1);
  });
});

describe('a great many rows pasted into an R-Group Table', () => {
  it('fill it, and the rest are left out', () => {
    const g = grid({}), e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    e.clipboardData = { getData: () => 'Me\tEt\n'.repeat(200_000) };
    g.el.querySelector<HTMLInputElement>('input[aria-label="Compound 1 R1"]')!.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(g.el.querySelectorAll('input[aria-label$=" R1"]')).toHaveLength(1000);
  }, 60_000);
});

describe('Custom… in a calculated column\'s list, with as many custom columns as the table takes', () => {
  it('can\'t be chosen', () => {
    const custom = Array.from({ length: CUSTOM_MAX }, (_, i) => ({ kind: 'custom', name: `H${i}`, on: true }));
    const list = (n: number) => { const g = grid({}, [{ values: ['Me'] }], [{ kind: 'formula', on: true }, ...custom.slice(0, n)] as never); return g.el.querySelector<HTMLSelectElement>('select[aria-label^="Column value"]')!; };
    const option = (s: HTMLSelectElement) => [...s.options].find((o) => o.value === 'custom')!;
    expect(option(list(CUSTOM_MAX - 1)).disabled).toBe(false);
    document.body.replaceChildren();
    const s = list(CUSTOM_MAX);
    expect(option(s).disabled).toBe(true);
    s.value = 'custom';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    expect(s.value).toBe('formula');
  });
});

describe('an angle typed for a hybrid orbital on a tilted molecule', () => {
  it('is the one it is drawn at', () => {
    const { doc, atoms } = polyene(4);
    const spec = made<(v: Record<string, string>, atom: unknown) => orbitals.OrbitalSpec>(part('function orbitalSpec(', '\n}\n'), 'orbitalSpec', {
      ...orbitals, HYBRIDS: (orbitals as { HYBRIDS?: unknown }).HYBRIDS, doc, inPerspective, orbitalAngle: () => 30, orbitalSize: () => 1, phaseColours: () => ({}),
    });
    const lobes = (angle: string) => { const ids = doc.edit('Orbital', () => orbitals.putOrbital(doc, spec({ kind: 'sp2', angle }, doc.atoms.get(atoms[1])), doc.atoms.get(atoms[1])!, atoms[1])); const s = ids.map((id) => doc.shapes.get(id)!); doc.undo(); return s.map((x) => [Math.round(x.x1 + x.x2), Math.round(x.y1 + x.y2)].join()).join(' '); };
    // (flat, as before)
    expect(lobes('0')).not.toBe(lobes('90'));
    turn(doc, [1, 0, 0], 60);
    expect(new Set(['0', '90', '200'].map(lobes)).size).toBe(3);
    // (Auto still leans as the atom does)
    expect(spec({ kind: 'sp2', angle: 'Auto' }, doc.atoms.get(atoms[1])).fixed).toBeUndefined();
  });
});

describe('Tilt Molecule for orbitals on a slide with Lock Structures on', () => {
  it('leaves the structure as it is and says that structures are locked', async () => {
    const { doc, atoms } = polyene(4), editor = editorOn(doc), said: string[] = [];
    let crowded = false;
    const turned = { apply: (d: Doc) => { d.updateAtom(atoms[0], { depth: 5 }); } };
    const tilt = made<(ids: number[]) => Promise<void>>(part('async function tiltForOrbitals(', '\n}\n'), 'tiltForOrbitals', {
      doc, editor, flash: (t: string) => said.push(t), LOCKED_WHY: 'locked', sheetTurn: () => turned, structuresOf, turnKeepsStereo: async () => (crowded ? 'changed' : 'same'), notTilted, whileStill: (_: string, _atoms: number[], get: () => unknown) => get(), chemSmiles: null, clearTurn: () => 0, spaceOf, times: () => null, turnX: () => null, turnZ: () => null,
    });
    const was = snapshot(doc);
    editor.structuresLocked = true;
    await tilt(atoms);
    expect(snapshot(doc)).toBe(was);
    expect(said).toEqual(['locked']);
    editor.structuresLocked = false;
    crowded = true;
    await tilt(atoms);
    expect(snapshot(doc)).toBe(was);
    expect(said[1]).toMatch(/not tilted: a stereocenter/);
    crowded = false;
    await tilt(atoms);
    expect(snapshot(doc)).not.toBe(was);
  });
});

describe('paragraphs whose indents or spacing differ by less than the box shows', () => {
  it('show an empty box, which gives them all the value typed', () => {
    const said: Partial<ParaStyle>[] = [], sec = document.body.appendChild(document.createElement('div')), kit = new PanelFields(() => {});
    let given: ParaStyle[] = [{ indent: 18, spaceAfter: 6 }, { indent: 18.25, spaceAfter: 6 }];
    const show = buildParaRows(sec, kit, { para: () => given[0], all: () => given, apply: (patch) => said.push(patch) }, { linesId: 'lines' });
    const box = (key: string) => kit.fields.get(key) as HTMLInputElement;
    show();
    expect([box('p-indent').value, box('p-after').value]).toEqual(['', '6']);
    box('p-indent').value = '0.25';
    box('p-indent').dispatchEvent(new Event('change', { bubbles: true }));
    expect(said).toEqual([{ indent: 18 }]);
    // (the same length worked out two ways is one length)
    given = [{ indent: 0.1 + 0.2 }, { indent: 0.3 }];
    show();
    expect(box('p-indent').value).not.toBe('');
  });
});

describe('Highlight Style on atoms that were highlighted while its window was open', () => {
  it('keeps their new color', async () => {
    const doc = new Doc(), given: unknown[] = [];
    let id = 0;
    doc.edit('a', () => { id = doc.addAtom(0, 0).id; });
    const code = part('const anyHighlight = ', ';\n') + part('function applyHighlightLook(', '\n}\n') + part('async function chooseHighlightLook()', '\n}\n');
    const choose = made<() => Promise<void>>(code, 'chooseHighlightLook', {
      doc, editor: { sel: { atoms: new Set([id]), bonds: new Set() }, highlightLook: (color: unknown) => { given.push(color); return true; } }, allLooks: () => [{ name: 'Soft', style: {} }], BUILT_IN_LOOKS: [0],
      sameDrawing: () => ({ left: () => false }), tidyStyle: (x: unknown) => x, flash: () => {}, highlightSample: () => null, highlightColour: '#ffe680', highlightStyle: {},
      ask: async () => { doc.edit('h', () => doc.updateAtom(id, { highlight: '#ff0000' })); return { look: '0' }; },
    });
    await choose();
    // (no color given: each keeps its own)
    expect(given).toEqual([undefined]);
  });
});

describe('the R/S and E/Z labels of a slide show\'s highlights', () => {
  it('are kept only for the atoms and bonds of each', () => {
    const doc = new Doc(), ids: number[] = [];
    doc.edit('a', () => { for (let i = 0; i < 50; i++) ids.push(doc.addAtom(i * 14, 0).id); });
    const asked = new Set<number>();
    doc.stereo = { version: 1, atom: (id: number) => { asked.add(id); return 'R'; }, bond: () => null } as never;
    highlightDoc(doc, { atoms: new Set([ids[3]]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    expect([...asked].filter((id) => id !== ids[3])).toEqual([]);
  });
});

describe('exporting or showing slides with no R/S or E/Z labels', () => {
  it('does not split them into their pages to look for labels', () => {
    const split: number[] = [], docs = [0, 1].map((i) => { const d = new Doc(); d.edit('a', () => { d.addAtom(0, 0, 6, i ? { showStereo: true } as never : {}); }); return d; });
    const code = main.includes('const labeledPages = ') ? part('const labeledPages = ', '\n};\n') : '';
    const ready = made<(tab: unknown) => unknown>(code + part('const drawnLabelsReady = ', ';\n'), 'drawnLabelsReady', {
      showsStereo: (a: never, b: never, edited: boolean) => showsStereo(a, b, edited) || [...(a as Iterable<{ showStereo?: boolean }>)].some((x) => x.showStereo),
      slidePages: (_d: unknown, i: number) => { split.push(i); return [{ doc: docs[i] }]; }, stereoReady: async () => true, masterLabelsReady: (_d: unknown, x: unknown) => x, ws: {},
    });
    void ready({ deck: { slides: [0, 1], docOf: (i: number) => docs[i] } });
    expect(split).toEqual([1]);
  });
});

describe('a chart shown on many slides, each with colors of its own', () => {
  it('has at most 60 stand-in pictures', () => {
    let n = 0;
    const make = document.createElement.bind(document), ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 6 }) : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => {}), set: () => true });
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => ctx, toDataURL: () => `data:image/png;base64,${++n}` } : make(tag))) as typeof document.createElement);
    const b = newChartBox('histogram'), shared = { places: 300, pictures: [] as string[] };
    const look = (i: number): ChartBox => { const x = { ...b, chart: { ...b.chart, series: b.chart.series.map((s) => ({ ...s, color: `#0000${i.toString(16).padStart(2, '0')}` })) } }; noteShared(x, shared); return x; };
    for (let i = 0; i < 100; i++) expect(chartPictureNow(look(i), 300, 200, 'stored', true)).toMatch(/^data:/);
    expect(n).toBe(60);
  });
});

describe('a bitmap in a metafile that says it has millions of colors in its table', () => {
  it('is read with those its pixels can name', () => {
    // a BITMAPINFOHEADER ([MS-WMF] 2.2.2.3): 1 by 1 pixel, 1 bit a pixel, ColorUsed far past the two such a pixel can name
    const colors = 100_000, bmi = new Uint8Array(40 + 4 * colors), dv = new DataView(bmi.buffer);
    dv.setUint32(0, 40, true); dv.setInt32(4, 1, true); dv.setInt32(8, 1, true); dv.setUint16(12, 1, true); dv.setUint16(14, 1, true); dv.setUint32(32, colors, true);
    bmi.set([0, 0, 255, 0], 44);
    let reads = 0;
    const counted = new Proxy(bmi, { get: (t, k) => { if (typeof k === 'string' && Number(k) >= 48) reads++; const v = Reflect.get(t, k, t); return typeof v === 'function' ? v.bind(t) : v; } });
    const got = decodeDib(counted, new Uint8Array([0x80, 0, 0, 0]))!;
    expect(reads).toBe(0);
    expect([...got.rgba.slice(0, 3)]).toEqual([255, 0, 0]);
  });
});

describe('finding and turning the orbitals of a large drawing', () => {
  it('goes through the drawing\'s shapes a few times in all, not for each orbital or structure', () => {
    const doc = new Doc(), N = 60, atoms: number[] = [];
    doc.edit('a', () => { for (let i = 0; i < N; i++) atoms.push(doc.addAtom(i * 40, 0).id); });
    const ids = doc.edit('Orbital', () => atoms.flatMap((a) => orbitals.putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 12 }, doc.atoms.get(a)!, a)));
    let gone = 0;
    const values = doc.shapes.values.bind(doc.shapes);
    doc.shapes.values = () => { gone++; return values(); };
    expect(orbitals.orbitalsAmong(doc, ids)).toHaveLength(N);
    const found = gone;
    turn(doc, [1, 0, 0], 40);
    expect(found).toBeLessThan(6);
    expect(gone - found).toBeLessThan(N / 2);
  });
});

describe('many paragraphs added to an animated text box', () => {
  it('get their animations in the same order, without going through all of them for each', () => {
    const anim = (para: number): Anim => ({ target: { kind: 'caption', id: 1, para }, effect: 'fade', start: 'click', duration: 500, delay: 0 } as never);
    const n = 3000, was = Array.from({ length: n }, (_, i) => `a${i}`), now = [...was, ...Array.from({ length: n }, (_, i) => `b${i}`)];
    const index = vi.spyOn(Array.prototype, 'indexOf');
    const got = followParas(was.map((_, i) => anim(i)), () => ({ was, now }));
    const calls = index.mock.calls.filter(([x]) => typeof x === 'object' && x && 'target' in x).length;
    index.mockRestore();
    expect(got.map((a) => a.target.para)).toEqual(now.map((_, i) => i));
    expect(calls).toBeLessThan(5);
  });
});
