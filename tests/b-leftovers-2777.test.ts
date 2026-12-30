// @vitest-environment jsdom
//
// Leftovers of merged fixes: a pie's first slice, names of SD records, an ee, er or dr with its method in brackets, sentences that
// are cut at a shortened word, the carbon count, a transparent outline in Word, letters of long words, a column's Normal look.
// The compounds are placeholders (3a, 3b); every file is built here.

import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { sdRecords } from '../src/cli/ops';
import { readChartXml, chartXml } from '../src/io/xlsx-chart';
import { readLook } from '../src/io/docx-read';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { drawChart } from '../src/render/chart-draw';
import { cellsPicture } from '../src/render/object-picture';
import { fromDataUrl } from '../src/render/images';
import { VectorContext } from '../src/render/vector';
import { allWarnings } from '../src/si/checks';
import { molFacts } from '../src/si/chem';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf } from '../src/si/project';
import { sentenceRecords, parseValues } from '../src/si/ms-parse';
import { parseCompound, parseDr, parseEe } from '../src/si/si-import';
import { chartData, chartFromRange } from '../src/sheet/chart';
import { wrapWords } from '../src/sheet/numfmt';
import { Workbook } from '../src/sheet/workbook';
import { layoutText } from '../src/text/layout';
import { rig, stubBrowser } from './review-batch12-harness';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const xmlOf = (x: string) => new DOMParser().parseFromString(x, 'application/xml');
const imported = (text: string) => parseCompound('1', 'x', [{ runs: [{ text }], text } as never]);

describe('a pie chart', () => {
  const pie = () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('Fill', () => [['Product', 'mmol'], ['Major', '3'], ['Minor', '1']].forEach((r, i) => r.forEach((t, j) => s.setInput(i, j, t))));
    return { wb, s, chart: chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'pie') };
  };
  const turned = (x: string) => x.replace('<c:firstSliceAng val="0"/>', '<c:firstSliceAng val="90"/>');

  it('keeps the angle its first slice starts at', async () => {
    const { wb, s, chart } = pie();
    const read = readChartXml(xmlOf(turned(chartXml(chart, chartData(wb, s, chart)))), { row: 0, col: 0, dx: 0, dy: 0 }, chart.w, chart.h, 1)!.chart;
    const hits = drawChart(new VectorContext(), read, chartData(wb, s, read), read.w, read.h);
    // (90° clockwise from the top is to the right, where a canvas counts its angles from)
    const first = hits.parts![0] as { from: number };
    expect(first.from).toBeCloseTo(0, 9);
    expect(chartXml(read, chartData(wb, s, read))).toContain('<c:firstSliceAng val="90"/>');
    s.setCharts([read]);
    const file = unzipSync(await writeXlsx(wb, {} as never)), part = Object.keys(file).find((n) => /charts\/chart\d+\.xml$/.test(n))!;
    expect(strFromU8(file[part])).toContain('<c:firstSliceAng val="90"/>');
    file[part] = strToU8(strFromU8(file[part]).replace('firstSliceAng val="90"', 'firstSliceAng val="120"'));
    // (changed in Excel after)
    expect((await readXlsx(zipSync(file))).book.sheet.charts[0].firstSlice).toBe(120);
  });
  it('has it in its panel', () => {
    stubBrowser();
    const { chart } = pie(), r = rig(['Sheet1'], {});
    r.wb.edit('Chart', () => r.wb.sheet.setCharts([chart]));
    r.mode.view.pickChart(chart.id);
    const box = (r.mode as unknown as { charts: { panel(c: typeof chart): HTMLElement[] } }).charts.panel(r.wb.sheet.charts[0])
      .flatMap((el) => [el, ...el.querySelectorAll('label')]).find((el) => el.textContent!.includes('Angle of First Slice'))!.querySelector('input')!;
    const typed = (v: string) => { box.value = v; box.dispatchEvent(new Event('change')); return r.wb.sheet.charts[0].firstSlice; };
    expect(['45', '-90', '450'].map(typed)).toEqual([45, 270, 90]);
    expect(typed('0')).toBeUndefined();
    typed('360');
    expect(box.value).toBe('0');
  });
});

describe('the names of an SD file', () => {
  const record = (title: string, items: string) => `${title}\n  Example\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n${items}$$$$\n`;
  const long = `Compound ${'x'.repeat(90)}`;
  it('are read whole by the command line', () => {
    const got = sdRecords(record(long.slice(0, 80), `> <Full Name>\n${long}\n\n> <Yield>\n85\n\n`) + record('3b', '> <Yield>\n80\n\n'));
    expect(got.map((r) => r.name)).toEqual([long, '3b']);
    expect(got.map((r) => r.fields)).toEqual(['> <Yield>\n85', '> <Yield>\n80']);
  });
  it('leave the item after it, where no blank line stands between them', () => {
    expect(sdRecords(record(long.slice(0, 80), `> <Full Name>\n${long}\n> <Yield>\n85\n\n`))[0].fields).toContain('> <Yield>\n85');
  });
  it('are left as they are beside another program’s item of that name', () => {
    const got = sdRecords(record('3a', '> <Full Name>\nExample compound\n\n'));
    expect(got).toMatchObject([{ name: '3a', fields: '> <Full Name>\nExample compound' }]);
  });
});

describe('an ee, er or dr', () => {
  it('is read after its method in brackets', () => {
    for (const t of ['ee (HPLC), 94%', 'ee [HPLC] 94%', 'ee [HPLC]: 94%', 'ee (HPLC), 94% (major)', 'ee (HPLC), 94% after recrystallization', 'ee (chiral HPLC), 94% ee']) expect([t, parseValues(t).ee, parseEe(t).value]).toEqual([t, '94', '94% ee']);
    for (const t of ['er (HPLC),97:3', 'er (HPLC)-97:3', 'er (HPLC); 97:3', 'er [HPLC] 97:3']) expect([t, parseValues(t).er, parseEe(t).value]).toEqual([t, '97:3', '97:3 er']);
    for (const t of ['dr (NMR), 10:1', 'dr [NMR] 10:1', 'd.r. (1H NMR), 10:1']) expect([t, parseValues(t).dr, parseDr(t).value]).toEqual([t, '10:1', '10:1']);
    expect(parseValues('rr (NMR), 10:1').rr).toBe('10:1');
    expect(parseDr('dr (NMR), 10:1 (crude)').method).toBe('NMR, crude');
    expect(parseDr('d.r. (1H NMR), 10:1').method).toBe('1H NMR');
    const c = imported('White solid. er [HPLC] 97:3. dr [NMR] 10:1. mp 101-103 °C.');
    expect(c.values).toMatchObject({ ee: { value: '97:3 er', method: 'HPLC' }, dr: { value: '10:1', method: 'NMR' } });
    expect(c.unrecognised).toEqual([]);
  });
  it('that differs from the one before it leaves its text to see', () => {
    for (const t of ['ee (HPLC), 97%; ee (HPLC), 80%.', 'er (HPLC), 97:3, er = 80:20.']) expect(imported(`White solid. ${t}`).unrecognised).toEqual([t]);
  });
  it('is not taken from what is another value', () => {
    expect(parseEe('the er (GC), 12:30 h later').value).toBeUndefined();
    expect(parseEe('Er (NMR), 1:1').value).toBeUndefined();
    expect(parseValues('ee (HPLC), 85% yield')).toEqual({ yield: '85' });
    expect(parseEe('ee (HPLC), 85% yield').value).toBeUndefined();
    expect(parseEe('ee (HPLC) – 94%').value).toBeUndefined();
    expect(parseValues('97:3 er (HPLC), 10:1 dr')).toMatchObject({ er: '97:3', dr: '10:1' });
    expect(parseValues('10:1 dr (NMR), 97:3 er')).toMatchObject({ er: '97:3', dr: '10:1' });
  });
  it('is not the ratio of an eluent', () => {
    for (const t of ['er (HPLC) 90:10 hexanes/iPrOH', 'er (HPLC): 90:10 hexanes/iPrOH', 'er (HPLC) 90:10 scCO2/MeOH', 'er (HPLC) 90:10 DCM/MeOH', 'er (HPLC) 90:10 CH2Cl2/MeOH', 'er (HPLC) 90:10 hexanes/2-propanol', 'er (HPLC) 90:10 (v/v) hexanes/iPrOH']) expect([t, parseValues(t).er, imported(`White solid. ${t}.`).values.ee]).toEqual([t, undefined, undefined]);
    for (const t of ['er (HPLC) 97:3 THF adduct', 'er (HPLC) 97:3']) expect([t, parseValues(t).er, imported(`White solid. ${t}.`).values.ee]).toMatchObject([t, '97:3', { value: '97:3 er' }]);
    expect(parseValues('er (HPLC) 97:3, hexanes/iPrOH 90:10').er).toBe('97:3');
  });
  it('is the er where the solvents come after it in brackets', () => {
    for (const t of ['er (HPLC) 97:3 (hexanes/iPrOH)', 'er (HPLC) 97:3 (hexanes/iPrOH = 90:10)', 'er (HPLC): 97:3 (CO2/MeOH 85:15)', 'er (HPLC), 97:3 (hexanes/iPrOH 90:10)', 'er (chiral HPLC) 97:3 (n-hexane/iPrOH 95:5, 1 mL/min, 254 nm)']) expect([t, parseValues(t).er, imported(`White solid. ${t}.`).values.ee]).toMatchObject([t, '97:3', { value: '97:3 er' }]);
    expect(imported('White solid. dr (HPLC) 95:5 (MeCN/water 60:40).').values.dr).toMatchObject({ value: '95:5' });
  });
  it('is left as text where it may be the er or the eluent, or one of two', () => {
    for (const t of ['er (HPLC), 90:10 (hexanes/iPrOH).', 'er (HPLC); 90:10 (hexanes/iPrOH).', 'ee (HPLC), 80% before recrystallization, 98% after.', 'ee (HPLC), 94% (major), ee (HPLC), −80% (minor).']) {
      const c = imported(`White solid. ${t}`);
      expect([t, c.values.ee, c.unrecognised]).toEqual([t, undefined, [t]]);
    }
    expect(imported('White solid. er (HPLC), 90:10 (hexanes/iPrOH), 97:3 er.').values.ee).toMatchObject({ value: '97:3 er' });
  });
  it('with a nucleus in the brackets is no spectrum, and an ee no yield', () => {
    for (const t of ['dr [1H NMR] 10:1.', 'dr [HPLC analysis] 10:1.']) { const c = imported(`White solid. ${t}`); expect([t, c.values.dr?.value, c.values.nmr, c.unrecognised]).toEqual([t, '10:1', undefined, []]); }
    for (const t of ['ee [HPLC] 94%', 'ee (HPLC), 94%']) expect(imported(`White solid (45 mg, ${t}).`).values).toMatchObject({ yield: { mass: '45', mass_unit: 'mg' }, ee: { value: '94% ee' } });
    expect(imported('White solid (45 mg, ee (HPLC), 94%).').values.yield).not.toHaveProperty('percent');
  });
});

describe('sentences', () => {
  it('that each start with a compound’s number are read one by one', () => {
    expect(sentenceRecords('3a was obtained in 85% yield and 94% ee. 3b was obtained in 80% yield.')).toMatchObject([{ ids: ['3a'], yield: '85', ee: '94' }, { ids: ['3b'], yield: '80' }]);
    expect(sentenceRecords('3a gave 94% ee (HPLC). 3b afforded 80% ee.')).toMatchObject([{ ids: ['3a'], ee: '94' }, { ids: ['3b'], ee: '80' }]);
    expect(sentenceRecords('3a was obtained in 85% yield. 3b and 3c were obtained in 80% yield.')).toMatchObject([{ ids: ['3a'], yield: '85' }]);
    expect(sentenceRecords('3a was obtained in 85% yield and 94% ee. 3aa was obtained in 80% yield.')).toMatchObject([{ ids: ['3a'], yield: '85' }, { ids: ['3aa'], yield: '80' }]);
    expect(sentenceRecords('3a was obtained in 85% yield. 3b, 3c and 3d were obtained in 80% yield.')).toMatchObject([{ ids: ['3a'], yield: '85' }]);
    // (the point of a shortened word ends none)
    expect(sentenceRecords('As in ref. 3b was used, 3a had 94% ee.')).toMatchObject([{ ids: ['3a'], ee: '94' }]);
  });
  it('go on after a shortened word in brackets', () => {
    expect(sentenceRecords('3a was made (e.g. Run B), 94% ee.')).toMatchObject([{ ids: ['3a'], ee: '94' }]);
    expect(imported('White solid. Measured by the method of (Dr. Example), 97:3 er.').unrecognised).toEqual(['Measured by the method of (Dr. Example),']);
    expect(imported('White solid. 10:1 dr. The minor isomer decomposes.').values.dr).toMatchObject({ value: '10:1' });
  });
});

describe('a picture’s outline in a Word file', () => {
  const line = (alpha: string) => readLook(xmlOf(`<pic:spPr xmlns:pic="p" xmlns:a="a"><a:ln w="19050"><a:solidFill><a:srgbClr val="1F4E79">${alpha}</a:srgbClr></a:solidFill></a:ln></pic:spPr>`).documentElement);
  it('that is wholly transparent is none', () => {
    expect(line('<a:alpha val="0"/>')).toBeNull();
    expect(line('<a:alpha val="50000"/>')).toEqual({ frame: 1.5, frameColor: '#1f4e79' });
  });
});

describe('a word too long for its line', () => {
  it('is not divided inside a syllable', () => {
    const lines = (syllable: string) => layoutText({ runs: [{ text: syllable.repeat(12) }], justify: 'left', wrap: 50, boxes: true } as never, 10, ((t: string) => 10 * t.length) as never)
      .lines.map((l) => l.pieces.map((p) => p.text).join(''));
    // (Hangul han as its three letters, and Devanagari ksha: UAX #29, GB6 to GB8 and GB9c)
    for (const one of ['\u1112\u1161\u11ab', '\u0915\u094d\u0937']) {
      const got = lines(one);
      expect(got.length).toBeGreaterThan(3);
      for (const l of [...got, ...wrapWords(one.repeat(12), 50, (t) => 10 * t.length, true)]) expect([l, l.length % 3]).toEqual([l, 0]);
    }
  });
});

describe('a number format put on a whole column', () => {
  it('leaves the Normal style', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.normalStyle = { bold: true };
    wb.edit('Format', () => s.patchColumn(2, { numFmt: '0.0' }));
    expect(s.styleAt(3, 2)).toMatchObject({ bold: true, numFmt: '0.0' });
  });
});

describe('the check of the number of carbons', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
  it('counts a spectrum called 13C (1H decoupled)', async () => {
    const p = await SiProject.create(new MemoryFolder('Example'), 'Example'), s = await p.addSection('data', 'Data'), c = await p.addCompound(s.id, undefined, 'Methyl benzoate');
    const m = RDKit.get_mol('COC(=O)c1ccccc1'), mol = m.get_molblock() as string;
    m.delete();
    await p.setStructure(c, mol);
    const said = (nucleus: string) => {
      // no source needed: methyl benzoate has six kinds of carbon, and two signals are too few
      valuesOf(c).nmr = [{ id: 'r-1', nucleus, label: '', text: '13C NMR (101 MHz, CDCl3) δ 133.0, 52.1.' }];
      return allWarnings(p, c, p.idReport(), molFacts(RDKit, mol)!).filter((w) => /signals/.test(w.message)).length;
    };
    expect(said('13C')).toBe(1);
    for (const n of ['13C (1H decoupled)', '13C (101 MHz, 1H decoupled)', '13C [broadband 1H-decoupled]']) expect([n, said(n)]).toEqual([n, 1]);
    expect(said('1H-13C HSQC')).toBe(0);
  });
});

describe('cells shown as a picture', () => {
  it('leave room for what hangs under a lowered line', () => {
    const base = (input: string) => {
      const wb = new Workbook(), s = wb.sheet;
      wb.build(() => s.setCell(0, 0, { input, style: { pos: 'sub', size: 20 } }));
      return Number(/<text [^>]*? y="([\d.]+)"/.exec(strFromU8(fromDataUrl(cellsPicture(wb)!.src).bytes))![1]);
    };
    for (const t of ['a_b', 'a/b', 'a@b', 'a|b']) expect([t, base(t)]).toEqual([t, base('agb')]);
    expect(base('axb')).toBeGreaterThan(base('agb'));
  });
});
