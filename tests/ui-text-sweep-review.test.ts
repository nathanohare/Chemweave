// @vitest-environment jsdom
//
// Review of the UI text sweep (#1039): the behavior its wording changes touched.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { versionStamp } from '../src/keep/keeper';
import { parsePeakLists, plainDigits } from '../src/chem/nmr/check';
import { nmrRows, siText } from '../src/ui/nmr-panel';
import type { NamerGraph } from '../src/chem/namer-graph';
import { Deck } from '../src/deck/deck';
import { Doc } from '../src/model';
import { SLIDE_TEMPLATES, applyTemplate, templateName } from '../src/deck/templates';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { unzipSync, strFromU8 } from 'fflate';
import { hammettWhat, orthoAsPara, HAMMETT_QUANTITIES } from '../src/sheet/hammett-fn';

describe('a version opened from Version History', () => {
  it('is named with nothing a Windows file name cannot hold', () => {
    // Windows file names can't hold < > : " / \ | ? * (Microsoft, "Naming Files, Paths, and Namespaces")
    for (const at of [new Date(2026, 11, 4, 14, 5).getTime(), new Date(2026, 0, 31, 0, 0).getTime(), new Date(2026, 6, 9, 23, 59).getTime()]) {
      expect(versionStamp(at)).not.toMatch(/[<>:"/\\|?*]/);
    }
    expect(versionStamp(new Date(2026, 11, 4, 14, 5).getTime())).toBe('Dec 4, 14.05');
  });
});

describe('Check NMR Data reads what Copy as SI Text writes', () => {
  const atom = (el: string, h: number) => ({ el, q: 0, iso: 0, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
  const bond = (u: number, v: number) => ({ u, v, o: 1, ez: null, ring: false });
  // ethanol: C0 (CH3), C1 (CH2), O2 (OH); made-up predicted shifts, only to be copied and read back
  const ethanol: NamerGraph = { atoms: [atom('C', 3), atom('C', 2), atom('O', 1)], bonds: [bond(0, 1), bond(1, 2)] };
  const hit = (value: number) => ({ value, spread: 0.1, radius: 3, n: 12 });
  const rows = nmrRows(ethanol, [
    { atom: 0, c13: hit(18.4), h1: hit(1.22), hCount: 3 },
    { atom: 1, c13: hit(58.3), h1: hit(3.70), hCount: 2 },
    { atom: 2, c13: null, h1: hit(1.5), hCount: 1 },
  ]);

  for (const [id, label] of [['CDCl3', 'CDCl₃'], ['DMSO-d6', 'DMSO-d₆']] as const) {
    it(`keeps the solvent (${label})`, () => {
      const text = siText(rows, id);
      expect(text).toContain(label);
      const [h, c] = parsePeakLists(text);
      expect(h).toMatchObject({ nuc: '1H', sf: 400, solvent: id });
      expect(h.peaks.map((p) => p.value)).toEqual([3.7, 1.5, 1.22]);
      expect(c).toMatchObject({ nuc: '13C', sf: 101, solvent: id });
      expect(c.peaks.map((p) => p.value)).toEqual([58.3, 18.4]);
    });
  }

  it('reads superscript and subscript digits as plain ones', () => {
    expect(plainDigits('¹⁹F NMR (376 MHz, CD₂Cl₂)')).toBe('19F NMR (376 MHz, CD2Cl2)');
  });

  it('stops a ¹³C list at a ³¹P one', () => {
    const lists = parsePeakLists('¹³C NMR (101 MHz, CDCl₃) δ 130.1, 125.4; ³¹P NMR (162 MHz, CDCl₃) δ 25.3.');
    expect(lists.length).toBe(1);
    const [c] = lists;
    expect(c.peaks.map((p) => p.value)).toEqual([130.1, 125.4]);
  });

  it('keeps a superscript footnote mark after a shift out of the number', () => {
    // (placeholder shifts, not chemistry)
    const [c] = parsePeakLists('¹³C NMR (101 MHz, CDCl₃) δ 130.1, 125.4¹, 20.2.');
    expect(c.peaks.map((p) => p.value)).toEqual([130.1, 125.4, 20.2]);
  });
});

describe('slide themes renamed', () => {
  it('maps the former names to the current ones', () => {
    expect(templateName('Oxford')).toBe('Academic Navy');
    expect(templateName('Cambridge Blue')).toBe('Sage Green');
    expect(templateName('Midnight')).toBe('Midnight');
    expect(templateName(undefined)).toBeUndefined();
    for (const now of ['Academic Navy', 'Sage Green']) expect(SLIDE_TEMPLATES.some((t) => t.name === now)).toBe(true);
  });

  it('opens a presentation saved as Oxford under the current name', async () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    // a deck saved before the rename: its master keeps the old name
    d.setMaster({ ...applyTemplate(d.master, SLIDE_TEMPLATES.find((x) => x.id === 'oxford')!), template: 'Oxford', templateCustom: undefined });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
    expect(strFromU8(unzipSync(bytes)['ppt/theme/theme1.xml'])).toContain('name="Academic Navy"');
    expect(readPptx(bytes).master.template).toBe('Academic Navy');
  });
});

describe('Hammett constants', () => {
  it('labels σm and σp as the rest of the app does, and still reads σₘ and σₚ', () => {
    expect(HAMMETT_QUANTITIES.map((q) => q.label)).toEqual(['Group', 'σ', 'F', 'R', 'σm', 'σp', 'σp⁺', 'σp⁻']);
    expect(hammettWhat('σₘ')).toBe('sm');
    expect(hammettWhat('σₚ')).toBe('sp');
    expect(hammettWhat('σₚ⁺')).toBe('spPlus');
    expect(orthoAsPara('σₚ')).toBe(true);
  });
});

describe('the drawing bar\'s "i"', () => {
  it('is an info icon built from data-info, not a static title', () => {
    const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
    const bar = html.slice(html.indexOf('<div id="structure-bar"'), html.indexOf('</div>', html.indexOf('<div id="structure-bar"')));
    expect(bar).toContain('data-info="Draw with the tools on the left."');
    expect(bar).not.toContain('class="info-icon"');
    const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    expect(main).toContain("infoFromAttrs($('#structure-bar'))");
  });
});
