// @vitest-environment jsdom
//
// Small faults found by reading over the whole program: a curved arrow dragged onto a charge, stereo labels of a mirrored structure,
// fields in RTF files, names in .ods files, AutoFilter and headings in the spreadsheet, recovery copies, the manuscript's yields and
// notes given on saving. The names, numbers and drawings are made up; the molecules are textbook ones.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { makePin } from '../src/chem/pins';
import { mirrorFileLabels } from '../src/chem/stereo';
import { writeDrawing } from '../src/cli/ops';
import type { DocText } from '../src/document/document';
import { Editor } from '../src/editor/editor';
import type { Vec } from '../src/geom';
import { readOds } from '../src/io/ods';
import { isPictureNote, PICTURE_WORKED_IN_NOTE } from '../src/io/picture-note';
import { readRtf } from '../src/io/rtf';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { memoryStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import * as rt from '../src/richtext';
import type { Range } from '../src/sheet/refs';
import { writtenAsSmiles } from '../src/sheet/smiles-cells';
import { newTable } from '../src/sheet/table-styles';
import type { Sheet } from '../src/sheet/workbook';
import { MemoryFolder } from '../src/si/folder';
import { checkManuscript } from '../src/si/ms-check';
import type { Source } from '../src/si/ms-read';
import { SiProject } from '../src/si/project';
import { askDiagram } from '../src/ui/diagram-dialog';
import { SheetFormulas } from '../src/ui/sheet-formulas-ui';
import type { Tab, Workspace } from '../src/workspace';
import { rig, stubBrowser } from './review-batch12-harness';

const latin = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));
const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const fill = (s: Sheet, rows: string[][]) => rows.forEach((line, r) => line.forEach((t, c) => { if (t) s.setInput(r, c, t); }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('a curved mechanism arrow dragged by its end', () => {
  beforeAll(() => {
    const noop = () => undefined;
    Object.assign(Element.prototype, { setPointerCapture: noop, releasePointerCapture: noop, hasPointerCapture: () => false });
  });
  function editor(doc: Doc) {
    const noop = () => undefined;
    const ctx: unknown = new Proxy({}, {
      get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
      set: () => true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    document.body.append(host);
    host.append(scene, overlay);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = ed as any;
    p.r.view.scale = 1; p.r.view.x = 0; p.r.view.y = 0;
    const fire = (type: string, q: Vec, more: object = {}) => {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: q.x, clientY: q.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...more });
      Object.defineProperty(e, 'pointerId', { value: 1 }); Object.defineProperty(e, 'pointerType', { value: 'mouse' });
      overlay.dispatchEvent(e);
    };
    const place = (q: Vec) => { const s = p.docPoint({ clientX: 0, clientY: 0 }), t = p.docPoint({ clientX: 100, clientY: 0 }), k = 100 / (t.x - s.x); return { x: (q.x - s.x) * k, y: (q.y - s.y) * k }; };
    return { p, fire, place };
  }
  it('and stays where it is put down free, with Alt, though its other end is on an atom', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    const arrow = doc.edit('d', () => {
      const c = doc.addAtom(100, 200), o1 = doc.addAtom(100 + L, 200, 8), n = doc.addAtom(160, 190, 7);
      doc.updateAtom(o1.id, { charge: 1 });
      doc.addBond(c.id, o1.id, 1);
      const tail = { x: 160, y: 190 };
      return doc.addArrow({ tail, head: { x: 180, y: 130 }, sweep: -1.2, bent: true, pin: { tail: makePin(doc, 'atom', [n.id], tail)! }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as never).id;
    });
    const { p, fire, place } = editor(doc);
    p.sel.arrows = new Set([arrow]);
    const to = { x: 110.4, y: 193 }, at = () => { const r = doc.arrows.get(arrow)!; return [r.head, r.tail, r.sweep]; };
    fire('pointerdown', place({ x: 180, y: 130 })); fire('pointermove', place({ x: 160, y: 160 }), { altKey: true }); fire('pointermove', place(to), { altKey: true });
    const drawn = at();
    fire('pointerup', place(to), { altKey: true });
    expect(at()).toEqual(drawn);
    expect(doc.arrows.get(arrow)!.pin?.head).toBeUndefined();
    expect(doc.shapes.size).toBe(0);
  });
  it('makes the charge on the atom it now points to make way, in one step', () => {
    // (protonated methanol, CH3OH2+; the arrow comes in over the + up and right of the oxygen)
    const doc = new Doc(), L = doc.style.bondLength;
    const { o, arrow } = doc.edit('d', () => {
      const c = doc.addAtom(100, 200), o1 = doc.addAtom(100 + L, 200, 8);
      doc.updateAtom(o1.id, { charge: 1 });
      doc.addBond(c.id, o1.id, 1);
      return { o: o1.id, arrow: doc.addArrow({ tail: { x: 180, y: 100 }, head: { x: 180, y: 130 }, sweep: 0.2, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as never).id };
    });
    const { p, fire, place } = editor(doc);
    p.sel.arrows = new Set([arrow]);
    const to = { x: 101 + L, y: 199 };
    fire('pointerdown', place({ x: 180, y: 130 })); fire('pointermove', place({ x: 160, y: 160 })); fire('pointermove', place(to)); fire('pointerup', place(to));
    expect(doc.arrows.get(arrow)!.pin?.head?.ref).toContain(o);
    // (its charge is a sign of its own now, clear of the arrow)
    expect(doc.atoms.get(o)!.hideCharge).toBe(true);
    expect([...doc.shapes.values()].map((s) => s.symbol)).toEqual(['Plus']);
    doc.undo();
    expect([doc.atoms.get(o)!.hideCharge, doc.shapes.size, doc.arrows.get(arrow)!.head]).toEqual([undefined, 0, { x: 180, y: 130 }]);
  });
});

describe('a file\'s stereo label on a structure that is mirrored', () => {
  const mirrored = (text: string) => {
    const doc = new Doc();
    const a = doc.edit('d', () => { const x = doc.addAtom(0, 0); doc.updateAtom(x.id, { stereoLabel: { dx: 0, dy: 0, text, fromFile: true } as never }); return x.id; });
    doc.edit('flip', () => mirrorFileLabels(doc, new Set([a]), [a], () => true));
    return doc.atoms.get(a)!.stereoLabel!.text;
  };
  it('changes its R and S and keeps its r, s, E and Z', () => {
    // (IUPAC 2013 recommendations, P-92.1.4: r, s, E and Z are the same in the mirror image)
    expect(['(2R,3s,4S)', '(R,E)', '2S,3Z', '(1r,4S)', '(m,R)'].map(mirrored)).toEqual(['(2S,3s,4R)', '(S,E)', '2R,3Z', '(1r,4R)', '(m,S)']);
    expect(['(1r,4r)', '(E)', '(2R,x)', '(R)'].map(mirrored)).toEqual(['(1r,4r)', '(E)', '(2R,x)', '(S)']);
  });
});

describe('fields in an RTF file', () => {
  const text = (d: DocText) => rt.plainText(d.runs).trimEnd();
  it('a reference to a caption whose number field is in small letters goes on following it', () => {
    const live = (seq: string, before = '') => {
      const { doc } = readRtf(latin(String.raw`{\rtf1\ansi See {\field{\*\fldinst{ REF _Ref7 \\h }}{\fldrslt{Figure 1}}}.\par {\*\bkmkstart _Ref7}${before}Figure {\field{\*\fldinst{ ${seq} Figure \\* ARABIC }}{\fldrslt{1}}}{\*\bkmkend _Ref7} Benzene\par}`));
      return Object.values(doc.objects).some((o) => o.kind === 'ref');
    };
    expect([live('SEQ'), live('seq'), live('Seq')]).toEqual([true, true, true]);
    // ("RNA-seq" in a heading is a word)
    const { doc } = readRtf(latin(String.raw`{\rtf1\ansi See {\field{\*\fldinst{ REF _Ref7 \\h }}{\fldrslt{RNA-seq}}}.\par {\*\bkmkstart _Ref7}RNA-seq{\*\bkmkend _Ref7}\par}`));
    expect(Object.keys(doc.objects)).toEqual([]);
    expect(text(doc)).toBe('See RNA-seq.\nRNA-seq');
  });
  it('a SYMBOL field for a no-break or a thin space gives that space', () => {
    // (160 is a no-break space in Windows-1252; 8201 is U+2009, a thin space, given as Unicode by \u)
    const shown = (ins: string, result = '') => rt.plainText(readRtf(latin(`{\\rtf1\\ansi 5{\\field{\\*\\fldinst SYMBOL ${ins}}{\\fldrslt ${result}}}mL\\par}`)).doc.runs).trimEnd();
    expect(shown('160')).toBe('5\u00a0mL');
    expect(shown('8201 \\\\u')).toBe('5\u2009mL');
    expect(shown('160', ' ')).toBe('5\u00a0mL');
    expect(shown('169', ' ')).toBe('5©mL');
  });
});

describe('names in an .ods file', () => {
  it('with a character no formula can use in a name are left out and said', () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const names = ['CO₂', 'x²', 'Größe', 'Good'].map((n) => `<table:named-range table:name="${n}" table:base-cell-address="$Data.$A$1" table:cell-range-address="$Data.$A$1"/>`).join('');
    const { book, warnings } = readOds(zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
      'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:spreadsheet><table:table table:name="Data"><table:table-row><table:table-cell office:value-type="float" office:value="3"><text:p>3</text:p></table:table-cell></table:table-row></table:table><table:named-expressions>${names}</table:named-expressions></office:spreadsheet></office:body></office:document-content>`),
    }));
    expect(book.names.map((n) => n.name)).toEqual(['Größe', 'Good']);
    expect(warnings.join(' ')).toContain('2 names were left out');
  });
});

describe('the spreadsheet', () => {
  beforeEach(() => { stubBrowser(); });
  /** A table of a heading and three records, its header row deleted, and a filter from its first record on. */
  const headless = (free: boolean) => {
    const r = rig(), s = r.wb.sheet, at = free ? 1 : 0;
    r.wb.edit('t', () => {
      for (const [k, line] of [['1', '2'], ['3', '4'], ['5', '6']].entries()) line.forEach((t, c) => s.setInput(at + k, c, t));
      s.setTables([{ ...newTable(R(at, 0, at + 2, 1), []), header: false, columns: [{ name: 'Run' }, { name: 'Mass' }] } as never]);
      s.setFilter({ range: R(at, 0, at + 2, 1), conditions: { 0: { kind: 'values', allowed: ['5'] } } });
    });
    r.priv.view.select(R(at, 0));
    const box = document.querySelector<HTMLInputElement>('[data-table-opt="header"]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    return { ...r, s };
  };
  // (a test each: most of their time is the building of the spreadsheet's screen)
  for (const free of [true, false]) {
    it(`Header Row turned on takes the AutoFilter of the table up to the new row, ${free ? 'a free one above it' : 'one put in'}`, () => {
      const { wb, s } = headless(free);
      expect(s.shownText(0, 0)).toBe('Run');
      expect(s.tables[0].range).toEqual(R(0, 0, 3, 1));
      expect(s.filter).toEqual({ range: R(0, 0, 3, 1), conditions: { 0: { kind: 'values', allowed: ['5'] } } });
      // (the first record is one now: hidden, as the filter says)
      expect([0, 1, 2, 3].map((r) => s.hiddenRows.has(r))).toEqual([false, true, true, false]);
      wb.undo();
      expect(s.filter!.range).toEqual(free ? R(1, 0, 3, 1) : R(0, 0, 2, 1));
      document.body.replaceChildren();
    });
  }
  it('going to a name whose sheet is gone gives its formula as Name Manager shows it', () => {
    const { wb, priv, flashes } = rig(['Sheet1']);
    wb.edit('names', () => wb.setNames([{ name: 'Beside', formula: '=Gone!B1' }]));
    const formulas = Object.values(priv).find((x) => x instanceof SheetFormulas) as SheetFormulas;
    priv.view.selectCell(4, 2);
    expect(formulas.goToName('Beside')).toBe(true);
    const shown = (formulas as unknown as { shownFormula(n: object): string }).shownFormula(wb.names[0]);
    expect(shown).not.toBe('=Gone!B1');
    expect(flashes.join(' ')).toContain(`isn't there (${shown})`);
  });
  it('a heading in capitals over structures is a heading, not the first compound', () => {
    const { wb, priv } = rig(), s = wb.sheet;
    const header = (head: string) => {
      wb.edit('t', () => { fill(s, [[head], ['x'], ['y']]); for (const r of [1, 2]) s.setCell(r, 0, { ...s.cell(r, 0), structure: { contents: { atoms: [], bonds: [] } } } as never); });
      return (priv as unknown as { hasHeader(s: Sheet, r: Range): boolean }).hasHeader(s, R(0, 0, 2, 0));
    };
    expect(['ION', 'CONC', 'INFO', 'NO'].map(header)).toEqual([true, true, true, true]);
    expect(['CCO', 'ClCCl', 'CCBr'].map(header)).toEqual([false, false, false]);
    // (NO as a later compound is hydroxylamine)
    expect((() => { wb.edit('t', () => { for (const r of [0, 1, 2]) s.setCell(r, 0, { input: ['CCO', 'NO', 'CCN'][r] }); s.setInput(1, 1, '1'); }); return (priv as unknown as { hasHeader(s: Sheet, r: Range): boolean }).hasHeader(s, R(0, 0, 2, 1)); })()).toBe(false);
    expect(['CCO', 'ClCCl', 'BrCCBr', 'CCI', 'FC', 'II', 'NCCO', 'C=O'].map(writtenAsSmiles)).not.toContain(false);
  });
});

describe('with recovery copies switched off', () => {
  it('a tab reopened from a copy, saved and then edited again no longer keeps the old copy', async () => {
    const tab = (id: number) => ({ id, name: `${id}.cdxml`, ref: { kind: 'none' }, stamp: null, dirty: true, mode: 'drawing' }) as unknown as Tab;
    const saved = tab(1), waiting = tab(2), tabs = [saved, waiting];
    const ws = { tabs, fileTabs: tabs, token: () => 1, copyOf: async () => ({ name: 'a.cdxml', data: strToU8('<CDXML/>') }) } as unknown as Workspace;
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: 0, autosave: false }), setPrefs: () => {}, flash: () => {}, refresh: () => {} } as never, memoryStore());
    await keeper.copyNow();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const k = keeper as any;
    k.lastCopy = 0;
    k.recovery.reopened.add(1); k.recovery.reopened.add(2);
    expect(k.recovery.count).toBe(2);
    saved.dirty = false;
    keeper.saved(saved, strToU8('x'), 'saved', saved.ref);
    saved.dirty = true;
    await k.tick();
    expect([...k.recovery.tabs.keys()]).toEqual([2]);
    // (one being reopened keeps its copy, also while it is still being written)
    tabs.push(tab(3));
    const written = k.recovery.adopt({ id: 3, name: '3.cdxml', mode: 'drawing', path: null, stamp: null, token: 1 }, 'tab-1.cdxml', strToU8('<CDXML/>'));
    await Promise.all([k.tick(), written]);
    expect([...k.recovery.tabs.keys()]).toEqual([2, 3]);
  });
});

describe('Manuscript Check', () => {
  it('shows a yield typed with its percent sign with one sign', async () => {
    const ROOT = join(__dirname, 'fixtures', 'si-example'), f = new MemoryFolder('si-example');
    const walk = (d: string): void => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p); else if (name !== 'README.md') f.files.set(relative(ROOT, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
      }
    };
    walk(ROOT);
    const p = await SiProject.open(f);
    const c = [...p.compounds.values()].find((x) => (x.data as { values?: { yield?: { percent?: unknown } } }).values?.yield?.percent)!;
    (c.data as { values: { yield: { percent: string } } }).values.yield.percent = '94%';
    const src = { file: 'ms.pdf', kind: 'pdf', records: [{ id: p.idReport().ids.get(c.id)!, yield: '71', where: 'Table 1' }], names: [], mentioned: [], tokens: [], notes: [], error: '', figure_text: true, pages: 1, transient: false } as unknown as Source;
    const said = JSON.stringify(await checkManuscript(p, [src], { files: 1 }));
    expect(said).toContain('the SI 94%.');
    expect(said).not.toContain('%%');
  });
});

describe('what is said on saving', () => {
  it('a picture saved without its original is said by AutoSave too', () => {
    expect(isPictureNote(PICTURE_WORKED_IN_NOTE)).toBe(true);
    expect(isPictureNote('Something else.')).toBe(false);
  });
  it('a PNG picture whose kind is in capitals is not said to be left out of a ChemDraw file', async () => {
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const doc = new Doc();
    doc.edit('d', () => doc.addShape({ kind: 'picture', src: `data:image/PNG;base64,${PNG}`, x1: 10, y1: 10, x2: 60, y2: 60 } as never));
    const w = await writeDrawing({ name: 'x', doc }, 'cdxml');
    expect(w.notes.join(' ')).not.toContain('left out');
    expect(typeof w.data === 'string' ? w.data : strFromU8(w.data)).toMatch(/ PNG="/);
  });
});

describe('the diagram window\'s help', () => {
  it('says what Tab and Shift+Tab do', () => {
    const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    void askDiagram(null, { preview: () => '<svg xmlns="http://www.w3.org/2000/svg"/>', scale: 1 });
    const html = document.body.innerHTML;
    expect(html).toContain('Tab moves an item a level down (under the one above it) and Shift+Tab moves it up.');
  });
});
