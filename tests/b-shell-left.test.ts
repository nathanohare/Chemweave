// @vitest-environment jsdom
//
// Small things left in boxes that take a length or a number format, and in what Office files keep. Files are made
// up here.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { docMode } from './doc-mode-harness';
import { rig, stubBrowser } from './review-batch12-harness';
import { DAMAGED_KEPT, readKeptParts } from '../src/io/kept-parts';
import { PackageReader } from '../src/io/ooxml';
import { setLengthUnit } from '../src/ui/length-unit';
import { keepInRange } from '../src/ui/num-range';

afterEach(() => { setLengthUnit('in'); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const box = (id: string) => document.querySelector<HTMLInputElement>(id)!;
const enter = (el: HTMLElement) => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };

describe('Document ▸ a length box in centimeters, with Enter and nothing typed', () => {
  it('keeps the header’s distance as it is', async () => {
    setLengthUnit('cm');
    const { dm, f } = await docMode({ runs: [{ text: 'Text' }], paras: [{}] });
    f.t.page.header = 40;
    (dm as never as { startHf(page: number, kind: string): boolean }).startHf(0, 'header');
    // (40 points are 1.411 cm)
    expect(box('#doc-hf-top').value).toBe('1.41 cm');
    enter(box('#doc-hf-top'));
    expect(f.t.page.header).toBe(40);
  }, 60_000);
  it('keeps the indents as they are', async () => {
    setLengthUnit('cm');
    const { f } = await docMode({ runs: [{ text: 'Text' }], paras: [{ indent: 18, indentRight: 18 }] });
    // (18 points are 0.635 cm: 0.64 as shown is 18.14)
    expect(box('#doc-ind-left').value).toBe('0.64');
    for (const id of ['#doc-ind-left', '#doc-ind-right']) enter(box(id));
    expect(f.t.paras![0]).toMatchObject({ indent: 18, indentRight: 18 });
    // (and what is typed is still taken: 1.27 cm is half an inch, 36 points)
    const el = box('#doc-ind-left');
    el.focus(); el.value = '1.27'; enter(el);
    expect(f.t.paras![0].indent).toBeCloseTo(36, 6);
  }, 60_000);
});

describe('a number box whose smallest number is no whole number of steps', () => {
  it('lets the browser’s arrows step on tenths, and still keeps the smallest', () => {
    const el = document.createElement('input');
    el.type = 'number';
    el.value = '2.54';
    keepInRange(el, 1.27, 7.62, 'cm', 0.1);
    // (HTML, 4.10.5.3.8: a step is counted from the min attribute, or from 0 without one)
    el.stepUp();
    expect(el.value).toBe('2.6');
    el.value = '1';
    el.dispatchEvent(new Event('change'));
    expect(el.value).toBe('1.27');
    const inches = document.createElement('input');
    inches.type = 'number';
    keepInRange(inches, 0.5, 3, 'in', 0.05);
    expect(inches.min).toBe('0.5');
  });
});

describe('Spreadsheet ▸ the Cell panel’s Format box', () => {
  const setUp = () => {
    stubBrowser();
    const r = rig();
    const mode = r.priv as unknown as { view: { select(R: object, a: object): void }; renderPanel(): void; panel: HTMLElement };
    r.wb.edit('Fill', () => { for (const c of [0, 1]) r.wb.sheet.setInput(0, c, '1'); });
    const cell = (c: number) => { mode.view.select({ r1: 0, c1: c, r2: 0, c2: c }, { r: 0, c }); };
    cell(0);
    mode.renderPanel();
    return { wb: r.wb, cell, fmt: mode.panel.querySelector<HTMLInputElement>('.cp-format')! };
  };
  it('puts a format typed on its cells when the box is left, another cell being picked already', () => {
    const { wb, cell, fmt } = setUp();
    fmt.value = '0.00';
    cell(1);
    fmt.dispatchEvent(new Event('change'));
    expect([0, 1].map((c) => wb.sheet.styleAt(0, c)?.numFmt)).toEqual(['0.00', undefined]);
    wb.undo();
    expect(wb.sheet.styleAt(0, 0)?.numFmt).toBeUndefined();
  });
  it('once with Enter, and not at all with Escape', () => {
    const { wb, fmt } = setUp();
    const edit = vi.spyOn(wb, 'edit');
    fmt.value = '0.0%';
    fmt.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fmt.dispatchEvent(new Event('change'));
    expect(edit).not.toHaveBeenCalled();
    fmt.value = '0.0%';
    fmt.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fmt.dispatchEvent(new Event('change'));
    expect(edit).toHaveBeenCalledTimes(1);
    expect(wb.sheet.styleAt(0, 0)?.numFmt).toBe('0.0%');
  });
});

describe('Spreadsheet ▸ the Cell panel while a format typed is put in', () => {
  it('keeps the button pressed until the click is through, and the focus where Tab went', async () => {
    stubBrowser();
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
    const run = () => { for (const f of frames.splice(0)) f(); };
    const r = rig();
    const mode = r.priv as unknown as { renderPanel(): void; schedulePanel(): void; panel: HTMLElement; panelQueued: boolean };
    r.wb.edit('Fill', () => r.wb.sheet.setInput(0, 0, '1'));
    run(); mode.panelQueued = false;
    mode.renderPanel();
    const body = mode.panel, first = body.firstElementChild!;
    if (!body.isConnected) document.body.append(body);
    first.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    mode.schedulePanel(); run();
    expect(first.isConnected).toBe(true);
    window.dispatchEvent(new Event('pointerup'));
    await new Promise((ok) => setTimeout(ok, 1));
    run();
    expect(first.isConnected).toBe(false);
    body.querySelector<HTMLInputElement>('.cp-format')!.focus();
    mode.schedulePanel(); run();
    expect(document.activeElement).toBe(body.querySelector('.cp-format'));
  });
});

describe('Office files ▸ damaged document properties', () => {
  const T = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const read = (core: string) => {
    const pkg = new PackageReader(zipSync({
      '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': strToU8(`<Relationships xmlns="${T}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${T}/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
      'xl/workbook.xml': strToU8('<d/>'), 'docProps/core.xml': strToU8(core),
    }));
    const notes: string[] = [];
    const kept = readKeptParts(pkg, { main: 'xl/workbook.xml', damaged: (n) => notes.push(n) });
    return { title: kept?.docProps?.core.title, notes };
  };
  const core = '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Aldol</dc:title></cp:coreProperties>';
  it('are left out with a note', () => {
    expect(read(core)).toEqual({ title: 'Aldol', notes: [] });
    expect(read(core.slice(0, -20))).toEqual({ title: undefined, notes: [DAMAGED_KEPT] });
  });
});
