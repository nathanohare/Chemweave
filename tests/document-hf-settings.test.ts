// @vitest-environment jsdom
//
// Number the First Page, Different First Page and Different Odd & Even Pages in a document with
// sections, as in Word: the first two are each section's own and leave it linked to the one before;
// the last is the whole document's (ECMA-376 Part 1, 17.10.6 titlePg and 17.10.1 evenAndOddHeaders).

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { DocFile } from '../src/document/doc-file';
import { newDocument, type DocText, type HeaderFooter } from '../src/document/document';
import { contentKey, onlyWithoutNumber } from '../src/document/hf-bodies';
import { changeSection, newBreak, sectionsOf, type SectionPatch } from '../src/document/sections';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { DocPanel, type DocPanelHost } from '../src/ui/doc-panel';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };

/** Three sections, the later two linked to the first, the caret in the second. */
function three(hf: Partial<HeaderFooter> = {}): DocFile {
  const d = newDocument();
  const t: DocText = {
    ...d, runs: [{ text: 'One\nTwo\nThree' }],
    paras: [{}, { section: { kind: 'nextPage' } }, { section: { kind: 'nextPage' } }],
    hf: { ...d.hf, header: ['Running head', '', ''], numbers: 'footer-center', ...hf },
  };
  const f = new DocFile(t);
  f.ed.setCaret(5);
  return f;
}

function panel(f: DocFile) {
  document.body.replaceChildren();
  const host = { file: () => f, picked: () => null, focus: () => {}, run: () => false, flash: () => {} } as unknown as DocPanelHost;
  const body = document.createElement('div');
  document.body.append(body);
  const p = new DocPanel(body, host);
  p.update();
  const input = (label: string) => [...document.querySelectorAll<HTMLLabelElement>('label')].find((x) => x.textContent!.startsWith(label))!.querySelector('input')!;
  return { input, set: (label: string, v: boolean) => { const i = input(label); i.checked = v; i.dispatchEvent(new Event('change', { bubbles: true })); p.update(); } };
}

const linked = (f: DocFile) => sectionsOf(f.t).map((s) => s.linked);

describe('Header and Footer settings in a section linked to the one before', () => {
  it('Number the first page changes that section\'s first page only, and leaves it linked', () => {
    const f = three();
    const { set, input } = panel(f);
    set('Number the first page', false);
    expect(linked(f)).toEqual([false, true, true]);
    expect(sectionsOf(f.t).map((s) => s.hf.onFirst)).toEqual([true, false, true]);
    // (its first page keeps the header's text: only the number is off)
    expect(sectionsOf(f.t)[1].hf.firstPage).toBeFalsy();
    expect(input('Number the first page').checked).toBe(false);
    // what the first section's header says later still shows there
    f.ed.update(changeSection(f.t, 0, { hf: { ...f.t.hf, header: ['Changed', '', ''] } }), 'change');
    expect(sectionsOf(f.t)[1].hf.header[0]).toBe('Changed');
    set('Number the first page', true);
    expect(sectionsOf(f.t)[1].hf.onFirst).toBe(true);
    expect(linked(f)).toEqual([false, true, true]);
  });
  it('Number the first page on, where the section before has it off', () => {
    const f = three({ onFirst: false });
    panel(f).set('Number the first page', true);
    expect(linked(f)).toEqual([false, true, true]);
    expect(sectionsOf(f.t).map((s) => s.hf.onFirst)).toEqual([false, true, false]);
  });
  it('Different first page changes that section only, and leaves it linked', () => {
    const f = three();
    const { set } = panel(f);
    set('Different first page', true);
    expect(linked(f)).toEqual([false, true, true]);
    expect(sectionsOf(f.t).map((s) => !!s.hf.firstPage)).toEqual([false, true, false]);
    set('Different first page', false);
    expect(sectionsOf(f.t).map((s) => !!s.hf.firstPage)).toEqual([false, false, false]);
  });
  it('is one step to undo', () => {
    const f = three(), was = JSON.stringify(f.t);
    panel(f).set('Different odd and even pages', true);
    f.ed.undo();
    expect(JSON.stringify(f.t)).toBe(was);
  });
});

describe('Different odd and even pages', () => {
  it('is every section\'s, from the box and the ribbon, and unlinks none', async () => {
    const f = three();
    // (the third with a header of its own)
    f.ed.update(changeSection(f.t, 2, { hf: { ...f.t.hf, header: ['Own', '', ''] } }), 'change');
    const { set } = panel(f);
    set('Different odd and even pages', true);
    expect(sectionsOf(f.t).map((s) => !!s.hf.oddEven)).toEqual([true, true, true]);
    expect(linked(f)).toEqual([false, true, false]);
    set('Different odd and even pages', false);
    expect(sectionsOf(f.t).some((s) => s.hf.oddEven)).toBe(false);
    // (on in one section only, as older documents can have it: shown on, and turned off everywhere)
    f.ed.update(changeSection(f.t, 2, { hf: { ...sectionsOf(f.t)[2].hf, oddEven: true } }), 'change');
    const again = panel(f);
    expect(again.input('Different odd and even pages').checked).toBe(true);
    again.set('Different odd and even pages', false);
    expect(sectionsOf(f.t).some((s) => s.hf.oddEven)).toBe(false);

    const t = three().t;
    const { dm, f: g } = await docMode({ runs: t.runs, paras: t.paras, hf: t.hf });
    g.ed.setCaret(5);
    dm.run('hf-odd-even');
    expect(sectionsOf(g.t).map((s) => !!s.hf.oddEven)).toEqual([true, true, true]);
    expect(linked(g)).toEqual([false, true, true]);
  }, 60000);
});

describe('a linked section\'s own first page, saved and opened', () => {
  const shown = (t: DocText) => sectionsOf(t).map((s) => [s.linked, s.hf.header[0], !!s.hf.firstPage, s.hf.onFirst]);
  for (const [name, hf, label, on] of [
    ['number off', {}, 'Number the first page', false],
    ['number on', { onFirst: false }, 'Number the first page', true],
    ['first page of its own', {}, 'Different first page', true],
    ['first page of its own over one without its number', { onFirst: false }, 'Different first page', true],
  ] as const) {
    it(`${name}: the same in Word and RTF files, still linked`, async () => {
      const f = three(hf);
      panel(f).set(label, on);
      const want = shown(f.t);
      expect(want.map((x) => x[0])).toEqual([false, true, true]);
      expect(shown((await readDocx(await writeDocx(f.t, deps))).doc)).toEqual(want);
      expect(shown(readRtf(await writeRtf(f.t)).doc)).toEqual(want);
    });
  }
  // every first page a section can be linked to, with each setting of its own: looks the same, and still linked
  const zones = (a: string, b = '') => ({ header: [a, '', ''] as [string, string, string], footer: [b, '', ''] as [string, string, string] });
  const bold = { runs: [{ text: 'Running head', bold: true }] };
  const owners: Record<string, Partial<HeaderFooter>> = {
    plain: {}, 'number off': { onFirst: false }, 'own first page': { firstPage: true, first: zones('Title') }, 'own first page, no number': { firstPage: true, first: zones('Title'), onFirst: false },
    'blank first page': { firstPage: true, first: zones(''), onFirst: false }, 'kept first page': { first: zones('Kept') }, 'no numbers': { numbers: 'none' },
    'no numbers, own first page': { numbers: 'none', firstPage: true, first: zones('Title') },
    formatted: { header: ['', '', ''], bodies: { header: bold } }, 'formatted, number off': { header: ['', '', ''], bodies: { header: bold }, onFirst: false },
  };
  const page = (t: DocText) => sectionsOf(t).map((s) => {
    const { hf } = s, num = hf.numbers !== 'none';
    return [s.linked, hf.header[0] || hf.bodies?.header?.runs[0].text, !!hf.firstPage, hf.firstPage ? (hf.first?.header[0] ?? '') : '', num && hf.onFirst];
  });
  for (const [name, hf] of Object.entries(owners)) {
    it(`over ${name}`, async () => {
      const bad: string[] = [];
      for (const titlePg of [undefined, true, false]) for (const firstNumber of [undefined, true, false]) {
        const t = changeSection(three(hf).t, 1, { titlePg, firstNumber } as SectionPatch), want = JSON.stringify(page(t));
        for (const [kind, got] of [['docx', (await readDocx(await writeDocx(t, deps))).doc], ['rtf', readRtf(await writeRtf(t)).doc]] as const) {
          if (JSON.stringify(page(got)) !== want) bad.push(`${kind} ${titlePg} ${firstNumber}: ${JSON.stringify(page(got))} for ${want}`);
        }
      }
      expect(bad).toEqual([]);
    }, 30000);
  }
  it('a linked first page without its number has none in the Rich Text file, by the footer it kept', async () => {
    const t = changeSection(three({ first: zones('Kept') }).t, 1, { titlePg: true } as SectionPatch);
    expect(sectionsOf(t)[1].hf.onFirst).toBe(false);
    const rtf = String.fromCharCode(...await writeRtf(t));
    expect(rtf).toContain('Kept');
    // (the first section's footer has a page number, its first page footer none)
    expect(/\{\\footer [^]*?\n/.exec(rtf)![0]).toContain('PAGE');
    expect([...rtf.matchAll(/\{\\footerf [^]*?\n/g)].some((m) => /PAGE|\\chpgn/.test(m[0]))).toBe(false);
  });
  it('a first page with a page number typed into a header that is otherwise the other pages\' keeps it', () => {
    const read = (first: string) => readRtf(new TextEncoder().encode(`{\\rtf1\\ansi\\sectd\\titlepg{\\header\\pard {\\b Proof }\\par}{\\headerf\\pard {\\b Proof ${first}}\\par}{\\footer\\pard\\qc\\chpgn\\par}{\\footerf\\pard\\par}Text\\par}`)).doc;
    const d = read('\\chpgn');
    expect(d.hf.firstPage).toBe(true);
    expect(d.hf.bodies?.firstHeader?.runs.some((r) => r.obj !== undefined && (d.objects[r.obj] as { code?: string }).code === 'page')).toBe(true);
    expect(read('').hf.firstPage).toBeFalsy();
  });
  it('a first page header kept with the first section\'s number off, or with a field in it, opens still linked', async () => {
    const d = newDocument();
    const cases: [string, DocText][] = [
      ['number off', changeSection(three({ onFirst: false, first: zones('Kept') }).t, 1, { titlePg: true } as SectionPatch)],
      ['a field', changeSection({ ...three({ firstPage: true, onFirst: false, bodies: { firstHeader: { runs: [{ text: 'By ' }, { obj: 1, text: '\ufffc' }] } } }).t, objects: { ...d.objects, 1: { kind: 'field', code: 'numpages' } } }, 1, { firstNumber: true } as SectionPatch)],
    ];
    for (const [name, t] of cases) {
      const look = (x: DocText) => sectionsOf(x).map((s) => [s.linked, !!s.hf.firstPage, s.hf.firstPage ? s.hf.first?.header[0] || s.hf.bodies?.firstHeader?.runs[0].text : '', s.hf.onFirst]);
      const want = look(t);
      expect(look((await readDocx(await writeDocx(t, deps))).doc), `${name}, docx`).toEqual(want);
      expect(look(readRtf(await writeRtf(t)).doc), `${name}, rtf`).toEqual(want);
    }
  });
  it('a linked section with only its first page\'s number off stays so when the first section is given a first page of its own', async () => {
    const t = changeSection(three().t, 1, { titlePg: false, firstNumber: false } as SectionPatch);
    for (const got of [(await readDocx(await writeDocx(t, deps))).doc, readRtf(await writeRtf(t)).doc]) {
      const now = changeSection(got, 0, { hf: { ...got.hf, firstPage: true, first: zones('Title') } });
      expect([got.paras[1].section?.titlePg, sectionsOf(now)[1].linked, !!sectionsOf(now)[1].hf.firstPage, sectionsOf(now)[1].hf.onFirst]).toEqual([false, true, false, false]);
    }
  });
  it('compares headers with text boxes in text boxes without growing with each', () => {
    const objects: DocText['objects'] = {}, deep = (from: number): number => {
      for (let i = 0; i < 40; i++) objects[from + i] = { kind: 'textbox', w: 50, h: 50, runs: [{ text: '"' }, ...(i < 39 ? [{ obj: from + i + 1, text: '\ufffc' }] : [])] } as unknown as DocText['objects'][number];
      return from;
    };
    const a = { runs: [{ obj: deep(1), text: '\ufffc' }] }, b = { runs: [{ obj: deep(101), text: '\ufffc' }] };
    expect(contentKey(a, objects).length).toBeLessThan(6000);
    expect(onlyWithoutNumber(a, b, objects)).toBe(true);
    (objects[140] as unknown as { runs: { text: string }[] }).runs[0].text = 'x';
    expect(onlyWithoutNumber(a, b, objects)).toBe(false);
  });
  it('a first page header typed into a linked section is in the saved Rich Text file', async () => {
    const f = three();
    panel(f).set('Different first page', true);
    // (typed there, it is the first section's, kept: as Word has one first page header for linked sections)
    f.ed.update(changeSection(f.t, 0, { hf: { ...f.t.hf, first: zones('Appendix title') } }), 'Header');
    const got = readRtf(await writeRtf(f.t)).doc;
    expect(sectionsOf(got).map((s) => [s.linked, s.hf.firstPage ? s.hf.first!.header[0] : null])).toEqual([[false, null], [true, 'Appendix title'], [true, null]]);
  });
  it('OpenDocument says that a linked section\'s own first page is left out', async () => {
    const said: string[] = [];
    await writeOdt(three().t, { warn: (m) => said.push(m) });
    expect(said).toEqual([]);
    await writeOdt(changeSection(three().t, 1, { firstNumber: false }), { warn: (m) => said.push(m) });
    expect(said).toHaveLength(1);
  });
});

describe('a section after one whose first page goes without its number', () => {
  it('Insert Break and Link to Previous keep the header\'s text there', async () => {
    const t = changeSection(three().t, 1, { firstNumber: false });
    const again = (at: number, d: DocText): DocText => ({ ...d, paras: d.paras.map((p, i) => (i === 2 ? { section: newBreak(sectionsOf(d)[at], 'nextPage') } : p)) });
    for (const d of [again(1, t), again(0, three({ onFirst: false }).t)]) {
      expect([sectionsOf(d)[2].linked, !!sectionsOf(d)[2].hf.firstPage, sectionsOf(d)[2].hf.onFirst]).toEqual([true, false, false]);
    }
    const { dm, f } = await docMode({ runs: t.runs, paras: t.paras, hf: t.hf });
    const at = f.layout().pages.findIndex((p) => p.section === 1);
    (dm as unknown as { startHf(page: number, kind: 'header'): void }).startHf(at, 'header');
    for (const linkedNow of [false, true]) {
      dm.run('hf-link');
      const s = sectionsOf(f.t)[1];
      expect([s.linked, !!s.hf.firstPage, s.hf.onFirst]).toEqual([linkedNow, false, false]);
    }
  }, 60000);
});
