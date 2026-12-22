// @vitest-environment jsdom
//
// Number the First Page, Different First Page and Different Odd & Even Pages in a document with
// sections, as in Word: the first two are each section's own and leave it linked to the one before;
// the last is the whole document's (ECMA-376 Part 1, 17.10.6 titlePg and 17.10.1 evenAndOddHeaders).

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { DocFile } from '../src/document/doc-file';
import { newDocument, type DocText, type HeaderFooter } from '../src/document/document';
import { changeSection, sectionsOf } from '../src/document/sections';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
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
    const { set, input } = panel(f);
    set('Different odd and even pages', true);
    expect(sectionsOf(f.t).map((s) => !!s.hf.oddEven)).toEqual([true, true, true]);
    expect(linked(f)).toEqual([false, true, false]);
    set('Different odd and even pages', false);
    expect(sectionsOf(f.t).some((s) => s.hf.oddEven)).toBe(false);
    // (on in one section only, as older documents can have it: shown on, and turned off everywhere)
    f.ed.update(changeSection(f.t, 2, { hf: { ...sectionsOf(f.t)[2].hf, oddEven: true } }), 'change');
    const again = panel(f);
    expect(again.input('Different odd and even pages').checked).toBe(true);
    expect(input).toBeDefined();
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
});
