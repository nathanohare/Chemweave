// @vitest-environment jsdom
// What Copy Table writes for a value the table marks, what the Knowledge Base makes of a triple point, and the Sources
// card in a short window. Every number below is read back: it is either written in the text handed to the reader, or
// stored in the table the copy is made from (no source needed: nothing here asserts a value of its own).
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { tableTsv } from '../src/kb/tables';
import { SOLVENTS_TABLE } from '../src/kb/solvents';
import { constantsRow, PHYSICAL_CONSTANTS, tempCell } from '../src/kb/compounds';
import { GLOSSARY } from '../src/kb/glossary';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';

const row = (t: typeof SOLVENTS_TABLE, name: string) => t.rows.filter((r) => r.name === name).map((r) => ({ row: r }));
const lines = (text: string) => text.split('\n').map((l) => l.split('\t'));

describe('Copy Table and a value the table marks', () => {
  it('writes a vapor pressure marked as measured at another temperature as a plain number, and says so in a column of its own', () => {
    // 2-Butanol's VP carries the Solvents table's *, which means 25 °C where the column is at 20 °C
    const [head, values] = lines(tableTsv(SOLVENTS_TABLE, row(SOLVENTS_TABLE, '2-Butanol') as never));
    expect(values[head.indexOf('VP (hPa)')]).toBe('24.4');
    expect(head[head.length - 1]).toBe('Marked');
    expect(values[values.length - 1]).toBe('VP (hPa) *');
  });

  it('leaves the Marked column out where no row of the copy carries a mark', () => {
    const [head] = lines(tableTsv(SOLVENTS_TABLE, row(SOLVENTS_TABLE, '2-Butanone') as never));
    expect(head).not.toContain('Marked');
  });

  it('says which of a compound\u2019s values the app worked out rather than measured', () => {
    // Dicyclohexylcarbodiimide's boiling point is worked out at 1 atm from one measured under vacuum
    const [head, values] = lines(tableTsv(PHYSICAL_CONSTANTS, row(PHYSICAL_CONSTANTS as never, 'Dicyclohexylcarbodiimide') as never));
    expect(head[head.length - 1]).toBe('Estimated');
    expect(values[values.length - 1]).toBe('bp (\u00b0C)');
  });

  it('leaves the Estimated column out where no row of the copy holds one', () => {
    const [head] = lines(tableTsv(PHYSICAL_CONSTANTS, row(PHYSICAL_CONSTANTS as never, 'Acetone') as never));
    expect(head).not.toContain('Estimated');
  });
});

describe('Copy Table and a temperature a compound sublimes or decomposes at', () => {
  const PC = PHYSICAL_CONSTANTS as never as typeof SOLVENTS_TABLE;
  const end = (name: string, col: string) => { const [head, values] = lines(tableTsv(PC, row(PC, name) as never)); return [values[head.indexOf(col)], values[head.indexOf('Sublimes or Decomposes')]]; };
  // (no source needed: each is what the table's own source text says beside the number, "Sublimes at 3642 °C")
  it('says so beside the number, in a column of its own', () => {
    const carbon = constantsRow({ name: 'Carbon', cid: 5462310, formula: 'C', mw: 12.011, smiles: '[C]', bp: { text: 'Sublimes at 3642 \u00b0C; triple point (graphite-liquid-gas), 4492 \u00b0C at a pressure of 101.325 kPa', source: 'HSDB' } } as never);
    const [head, values] = lines(tableTsv(PC, [{ row: carbon }] as never));
    expect([values[head.indexOf('bp (\u00b0C)')], values[head.indexOf('Sublimes or Decomposes')]]).toEqual(['3642', 'bp (\u00b0C): sublimes']);
    // said after the pressure, "599 °F at 760 mmHg (sublimes)"
    expect(end('Selenium dioxide', 'bp (\u00b0C)')).toEqual(['315', 'bp (\u00b0C): sublimes']);
    expect(end('Silver nitrate', 'bp (\u00b0C)')).toEqual(['440', 'bp (\u00b0C): decomposes']);
    expect(end('Sodium azide', 'mp (\u00b0C)')).toEqual(['275', 'mp (\u00b0C): decomposes']);
  });
  it('leaves the column out for a compound that only boils there', () => {
    for (const name of ['Acetone', 'Osmium tetroxide']) expect(lines(tableTsv(PC, row(PC, name) as never))[0], name).not.toContain('Sublimes or Decomposes');
  });
});

describe('a triple point in a source\u2019s words', () => {
  it.each([
    ['is neither the value nor part of its note', 'Sublimes at 3642 \u00b0C; triple point (graphite-liquid-gas), 4492 \u00b0C at a pressure of 101.325 kPa', 3642, 'Sublimes at 3642 \u00b0C'],
    ['is not read as the boiling point', 'Sublimes at 3642 \u00b0C; triple point, 4492 \u00b0C', 3642, 'Sublimes at 3642 \u00b0C'],
    ['leaves a plain boiling point with nothing to note', '100 \u00b0C at 760 mm Hg; triple point, 0.01 \u00b0C at 611 Pa', 100, null],
  ])('%s', (_what, text, value, note) => {
    const cell = tempCell(text, 'bp');
    expect([cell?.value ?? null, cell?.note ?? null]).toEqual([value, note]);
  });

  it('keeps a boiling point written with no triple point beside it', () => {
    expect(tempCell('Sublimes at 3642 \u00b0C', 'bp')?.value).toBe(3642);
  });

  // (no source needed: each text is handed to the reader, which must give back the number written in it)
  it.each([
    ['a melting point given as the triple point', '-56.558 \u00b0C (triple point)', -56.558],
    ['one with something else said in the same brackets', '520.1 (triple point; decomposes)', 520.1],
    ['one written between slashes', 'MP: -37.6 \u00b0C @ > 1 atm /triple point/', -37.6],
  ])('is still the melting point, where a source gives it as one: %s', (_what, text, value) => {
    const cell = tempCell(text, 'mp');
    expect([cell?.value ?? null, cell?.note ?? null]).toEqual([value, text]);
  });
});

describe('the explanation of an abbreviation', () => {
  it('leaves the unit to the column heading, which is not the same in every table', () => {
    const vp = GLOSSARY.find((g) => g.term === 'VP')!;
    expect(String(vp.meaning)).not.toMatch(/\bin (?:mmHg|hPa)\b/);
    expect(String(vp.meaning)).toMatch(/column heading/);
  });

  it('gives parts per million both of its meanings, since it is a shift here and what is in the air there', () => {
    const ppm = GLOSSARY.find((g) => g.term === 'ppm')!;
    expect(String(ppm.meaning)).toMatch(/chemical shift/);
    expect(String(ppm.meaning)).toMatch(/air/);
  });
});

describe('the Sources card in a short window', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('is given the room there is above its button, and scrolls inside it', async () => {
    if (!HTMLDialogElement.prototype.show) HTMLDialogElement.prototype.show = function () { this.open = true; };
    if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
    const host: KnowledgeBaseHost = {
      flash: () => {}, readImported: async () => null, writeImported: async () => {}, pickTable: async () => null, copyText: async () => {}, openUrl: () => {},
      canonical: async () => null,
      layout: { get: () => undefined, set: () => {} },
    };
    await new KnowledgeBaseWindow(host).open();
    const card = document.querySelector<HTMLElement>('.kb-sources')!;
    const btn = document.querySelector<HTMLElement>('.kb-sources-btn')!;
    const dialog = document.querySelector<HTMLElement>('.kb-window')!;
    // a window 375 px high: its top at 56, the Sources button near its foot
    dialog.getBoundingClientRect = () => ({ top: 56, bottom: 431, left: 0, right: 740, width: 740, height: 375, x: 0, y: 56, toJSON: () => ({}) });
    btn.getBoundingClientRect = () => ({ top: 400, bottom: 420, left: 0, right: 80, width: 80, height: 20, x: 0, y: 400, toJSON: () => ({}) });
    btn.click();
    expect(card.hidden).toBe(false);
    expect(card.style.maxHeight).toBe('332px');
    const css = readFileSync(`${__dirname}/../src/app.css`, 'utf8');
    expect(css).toMatch(/\.kb-sources \{[^}]*overflow-y: auto;/);
  });
});
