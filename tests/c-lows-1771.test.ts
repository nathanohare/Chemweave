// @vitest-environment jsdom
//
// Lows left from earlier reviews (coordinators #1771): NMR reports, Replace in the Live Preview, the list of an SI Project beside a
// folded preview, Chem4Word and ChemDraw files, and Home and End in a spreadsheet with hidden rows and columns.
//
// Outside facts used:
// - 13C shifts of ethyl acetate in CDCl3 (171.36, 60.49, 21.04, 14.19 ppm): G. R. Fulmer et al., Organometallics 2010, 29, 2176, Table 2;
//   rounded in the tests as a report may write them. Residual CHCl3 in CDCl3: 7.26 ppm, same reference.
// - 293 K is 20 °C and 287 K is 14 °C (0 °C = 273.15 K: The International System of Units, 9th edition, 2.3.1).
// - A curve's CurveType bits (closed 1) and FillType: the CDX/CDXML format specification published with ChemDraw.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePeakLists } from '../src/chem/nmr/check';
import { couplings, frequency, headerWritten, peaks, solventOf } from '../src/si/nmr';
import { SiPreview } from '../src/ui/si-preview';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCml, writeCml } from '../src/io/cml';
import { rig, stubBrowser } from './review-batch12-harness';

const shifts = (text: string) => peaks(text).map((p) => p.shift);
const checked = (text: string) => parsePeakLists(text).flatMap((l) => l.peaks.map((p) => p.value));

describe('NMR reports', () => {
  it('2H: the solvent after "TMS (v/v) in" is named', () => {
    expect(headerWritten('2H NMR (61 MHz, 0.03% TMS (v/v) in CHCl3) δ 7.26')).toBe('CHCl3');
    expect(headerWritten('2H NMR (61 MHz, 0.03% (v/v) TMS in CHCl3) δ 7.26')).toBe('CHCl3');
    // (TMS alone is no solvent)
    expect(headerWritten('2H NMR (61 MHz, 0.03% TMS (v/v)) δ 7.26')).toBe('');
  });

  it('the header after "as reported" is read where another is the literature value\'s', () => {
    for (const lit of ['literature value', 'literature data', 'lit. values']) {
      const t = `1H NMR as reported (400 MHz, CDCl3); ${lit} (300 MHz, C6D6) δ 7.26 (s, 1H)`;
      expect([solventOf(t), frequency(t)], lit).toEqual(['CDCl3', 400]);
    }
    // (the only header is the report's, whatever stands before it)
    expect(solventOf('1H NMR, matches literature data (400 MHz, CDCl3) δ 7.26 (s, 1H)')).toBe('CDCl3');
    // (and the report's own first header still beats one after "reported")
    expect(solventOf('1H NMR (400 MHz, CDCl3); reported (300 MHz, C6D6) δ 7.26 (s, 1H)')).toBe('CDCl3');
  });

  it('a journal\'s J and year after a peak are no couplings', () => {
    const js = (t: string) => couplings(t).map((c) => c.value);
    expect(js('1H NMR (400 MHz, CDCl3) δ 7.26 (d, J = 8.0 Hz, 1H), see J 2019, 7 Hz')).toEqual([8]);
    expect(js('1H NMR (400 MHz, CDCl3) δ 7.26 (d, J = 8.0 Hz, 1H); J 2019, 7 Hz')).toEqual([8]);
    expect(js('31P NMR (162 MHz, CDCl3) δ 5.1 (s), JPtP 2012, 35 Hz')).toEqual([2012, 35]);
    // (in a peak's details a large value is one, in brackets or without)
    expect(js('195Pt NMR (86 MHz, CDCl3) δ -4500 (d, J 2012, 35 Hz)')).toEqual([2012, 35]);
    expect(js('195Pt NMR (86 MHz, CDCl3) δ -4500, d, J 2012, 35 Hz')).toEqual([2012, 35]);
  });

  it('a solvent ratio before the list is no shift', () => {
    const list = [171, 60, 21, 14];
    expect(shifts('13C NMR (δ, CDCl3/CD3OD: 9:1): 171.4, 60.5, 21.0, 14.2')).toEqual([171.4, 60.5, 21, 14.2]);
    for (const ratio of ['9/1', '9:1', '9 : 1']) expect(shifts(`13C NMR 101 MHz, CDCl3/CD3OD ${ratio}, 171, 60, 21, 14`), ratio).toEqual(list);
    for (const ratio of [': 9:1', ': 9/1']) expect(shifts(`13C NMR (101 MHz) CDCl3/CD3OD${ratio}, 171, 60, 21, 14`), ratio).toEqual(list);
    // (a label's number and colon are no ratio's: the shift after it is one)
    for (const label of ['Compound 3: 171, 60, 21, 14 (13C NMR, 101 MHz, CDCl3)', '13C NMR (101 MHz, CDCl3) for compound 3 : 171, 60, 21, 14', '13C NMR (101 MHz, CDCl3) C-1: 171, 60, 21, 14']) expect(shifts(label), label).toEqual(list);
    // (with no ratio the list starts at its first number)
    expect(shifts('13C NMR 101 MHz, CDCl3, 171, 60, 21, 14')).toEqual(list);
  });

  it('a last shift with its temperature in a list in brackets is kept', () => {
    const t = '13C NMR (101 MHz, CDCl3) (δ 171.4, 60.5, 21.0, 14 (287 K))';
    expect(shifts(t)).toEqual([171.4, 60.5, 21, 14]);
    expect(checked(t)).toEqual([171.4, 60.5, 21, 14]);
    // (a heading's temperature is still none, whatever stands before it)
    expect(checked('13C NMR (CDCl3, 101; 25 (298 K)): 171.4, 60.5')).toEqual([171.4, 60.5]);
    expect(shifts('13C NMR (101 MHz, CDCl3) (δ 14 (287 K)): 171.4, 60.5')).toEqual([171.4, 60.5]);
  });

  it('Check NMR Data: a heading\'s temperature with "ppm" after it is no shift', () => {
    for (const h of ['(δ 20 (293 K), ppm)', '(δ 20.0 (293.15 K), ppm)', '(δ 20 (293 K) ppm)']) expect(checked(`13C NMR (101 MHz, CDCl3) ${h}: 171.4, 60.5`), h).toEqual([171.4, 60.5]);
  });
});

describe('SI Project', () => {
  it('Replace in the Live Preview with the same text makes no step and counts nothing', async () => {
    const text = 'Dry over MgSO4, then MgSO4 again.';
    const written: unknown[] = [], said: string[] = [];
    let stored = text;
    const src = 'c:1|procedure|0';
    const self = Object.assign(Object.create(SiPreview.prototype) as object, {
      replaced: new Map(), file: { ed: { text } }, editable: true, why: '', dirty: new Map(), fresh: new Map(), written: new Map(), shownGen: 1, editGen: 1, owner: null, ownCaptions: undefined,
      spans: [{ start: 0, end: text.length, src }], bumpWritten: () => {},
      api: { read: async () => stored, writeFormat: async (f: unknown) => { written.push(f); }, flash: (t: string) => { said.push(t); } },
    });
    const replace = (from: string, to: string): Promise<number> => {
      const at = text.indexOf(from), all: [number, number][] = [[at, at + from.length], [text.lastIndexOf(from), text.lastIndexOf(from) + from.length]];
      return (SiPreview.prototype as unknown as { replaceEach: (i: unknown, w: string) => Promise<number> }).replaceEach.call(self, all.map(([a, b]) => ({ a, b, with: to })), 'Replace');
    };
    expect(await replace('MgSO4', 'MgSO4')).toBe(0);
    expect(written).toEqual([]);
    expect(said).toEqual(['Nothing replaced: the text already reads so.']);
    expect(await replace('MgSO4', 'Na2SO4')).toBe(2);
    expect(written).toHaveLength(1);
    // (a word stored with formatting keeps it)
    stored = 'Dry over Mg**SO**4, then MgSO4 again.';
    expect(await replace('MgSO4', 'MgSO4')).toBe(0);
    expect(written).toHaveLength(1);
  });

  it('the list keeps the width it was given beside a folded Live Preview', () => {
    const css = readFileSync(join(__dirname, '..', 'src', 'app.css'), 'utf8');
    // the list's width worked out as a browser does, from the rule for the folded preview, else the pane's own
    const width = (pane: number, tree: number): number => {
      const rules = [/^#si-pane\.si-live-off \{([^}]*)\}/m, /^#si-pane \{([^}]*)\}/m].map((r) => r.exec(css)?.[1] ?? '');
      const rule = rules.map((r) => /--si-tree:\s*([^;]+);/.exec(r)?.[1]).find(Boolean)!;
      const js = rule.replace(/var\(--si-tree-w, 260px\)/g, `${tree}px`).replace(/\b(min|max)\(/g, 'Math.$1(').replace(/([\d.]+)%/g, (_m, n: string) => String((Number(n) / 100) * pane)).replace(/([\d.]+)px/g, '$1');
      return Number(new Function(`return ${js}`)());
    };
    expect(width(780, 260)).toBe(260);
    expect(width(780, 350)).toBe(350);
    // (the page keeps its 380 px beside the 22 px strip)
    expect(width(700, 640)).toBe(700 - 380 - 22);
    expect(width(400, 260)).toBe(160);
  });
});

describe('chemistry files', () => {
  it('Chem4Word: a chair\'s bond with no face given stays noted when it is made bold or wavy', () => {
    const d = new Doc();
    d.edit('Draw', () => {
      const a = d.addAtom(0, 0).id, b = d.addAtom(14, 0).id, c = d.addAtom(28, 0).id;
      d.addBond(a, b, 1, 'bold', { faceGuessed: true }); d.addBond(b, c, 1, 'wavy', { faceGuessed: true });
    });
    const xml = writeCml({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] } as never, 'one');
    const back = readCml(xml)!.bonds;
    expect(back.map((b) => [b.display, b.faceGuessed])).toEqual([['bold', true], ['wavy', true]]);
  });

  it('ChemDraw: a shape whose outline was deleted there keeps only the lines left inside it', () => {
    for (const [geo, filled] of [['labStirPlate', true], ['labStirPlate', false], ['can', true], ['labFunnel', true]] as const) {
      const d = new Doc();
      d.edit('Shape', () => { d.addShape({ x1: 20, y1: 20, x2: 120, y2: 80, kind: 'geo', geo, filled, ...(filled ? { fillColor: '#3366cc' } : {}), color: '#aa0000', lineWidth: 2 } as never); });
      const dom = new DOMParser().parseFromString(writeCdxml(d), 'application/xml');
      const lines = [...dom.getElementsByTagName('curve')].filter((c) => !c.getAttribute('FillType'));
      // (what ChemDraw leaves when the outline is picked and deleted: the group without that curve)
      lines[0].remove();
      const back = [...readCdxml(new XMLSerializer().serializeToString(dom)).doc.shapes.values()];
      expect(back.filter((s) => s.geo === geo), `${geo} with its outline again`).toEqual([]);
      expect(back.filter((s) => s.lineWidth === 2), `${geo}: the lines left`).toHaveLength(lines.length - 1);
    }
  });
});

describe('Spreadsheet', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('Home, Ctrl+Home and Ctrl+End pass over hidden rows and columns', () => {
    const r = rig(), view = r.priv.view, s = r.wb.sheet;
    r.wb.edit('Typing', () => { s.setInput(5, 4, 'last'); });
    r.wb.edit('Hide', () => { s.setColHidden(0, true); s.setColWidth(1, 0); s.setRowHidden(0, true); s.setRowHidden(5, true); s.setColHidden(4, true); });
    const key = (k: string, init: KeyboardEventInit = {}) => { view.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })); return view.sel.active; };
    view.selectCell(3, 3);
    expect(key('Home')).toEqual({ r: 3, c: 2 });
    expect(key('Home', { ctrlKey: true })).toEqual({ r: 1, c: 2 });
    expect(key('End', { ctrlKey: true })).toEqual({ r: 4, c: 3 });
    // (with Shift the selection still takes in the hidden ones, as before)
    view.selectCell(3, 3);
    key('Home', { ctrlKey: true, shiftKey: true });
    expect(view.sel.range).toEqual({ r1: 0, c1: 0, r2: 3, c2: 3 });
  }, 30_000);
});
