// Small SI fixes (bug sweep, batch 4): text read from Word figures, and others below.
import { beforeAll, describe, expect, it, vi } from 'vitest';

let svg = '';
vi.mock('../src/render/emf-read', () => ({ emfToSvg: () => ({ svg }) }));
const { emfSpans, loadEmfReader } = await import('../src/si/ms-read');

const figure = (text: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="100pt" height="50pt" viewBox="0 0 100 50">${text}</svg>`;

describe('text read from a Word figure (EMF)', () => {
  it('a text placed by its end or middle ends or centers at its point', async () => {
    await loadEmfReader();
    svg = figure('<text x="50" y="20" font-size="10" text-anchor="end">abcd</text><text x="50" y="30" font-size="10" text-anchor="middle">abcd</text><text x="50" y="40" font-size="10">abcd</text>');
    const [end, middle, start] = emfSpans(new Uint8Array(4));
    // (abcd: four characters at 0.55 em of 10 = 22 wide)
    expect(end.x1).toBeCloseTo(50, 3);
    expect(end.x0).toBeCloseTo(28, 3);
    expect(middle.x0).toBeCloseTo(39, 3);
    expect(middle.x1).toBeCloseTo(61, 3);
    expect(start.x0).toBeCloseTo(50, 3);
    expect(start.x1).toBeCloseTo(72, 3);
  });

  it('a text turned half way round has a box that is not inverted', async () => {
    await loadEmfReader();
    svg = figure('<text x="50" y="20" font-size="10" transform="translate(100 40) rotate(180)">abcd</text>');
    const [s] = emfSpans(new Uint8Array(4));
    expect(s.x1).toBeGreaterThan(s.x0);
    expect(s.x1 - s.x0).toBeCloseTo(22, 3);
  });
});

import { newTable, pasteCells, rowsOf } from '../src/si/tables';
import { quickestMs, scalesLinearly } from './matrix';

describe('pasting a tall table into an SI table', () => {
  it('adds the rows at once, not one at a time over the whole table', () => {
    const paste = (n: number) => {
      const t = newTable('t-1', 2, 3);
      pasteCells(t, 1, 0, Array.from({ length: n }, (_, i) => [{ text: `a${i}` }, { text: `b${i}` }, { text: `c${i}` }]));
      return t;
    };
    // (eight times the rows take about eight times as long, on a slow machine too; one at a time they took 64 times)
    expect(scalesLinearly((n) => quickestMs(() => { paste(n); }, 0), 750, 6000)).toMatchObject({ ok: true });
    // (and no paste is slow as such: about a tenth of a second here)
    expect(quickestMs(() => { paste(6000); }, 5000)).toBeLessThan(5000);
    const t = paste(6000);
    expect(rowsOf(t).length).toBe(6001);
    expect((rowsOf(t)[6000][2] as { text: string }).text).toBe('c5999');
  }, 60000);
});

import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';

describe('Undo of a file that could not be read before it was written', () => {
  it('does not take the file away', async () => {
    const f = new MemoryFolder('Example');
    f.files.set('project.json', new TextEncoder().encode('{}'));
    f.files.set('notes.txt', new TextEncoder().encode('old'));
    const read = f.readBytes.bind(f);
    f.readBytes = async (rel: string) => { if (rel === 'notes.txt') throw new Error('Access denied'); return read(rel); };
    const j = new JournalFolder(f);
    await j.step('Edit', async () => { await j.writeText('notes.txt', 'new'); await j.writeText('other.txt', 'made'); });
    expect(new TextDecoder().decode(f.files.get('notes.txt'))).toBe('new');
    await j.undo();
    // (the file made in the step is taken away, as always; the one that could not be read stays)
    expect(f.files.has('other.txt')).toBe(false);
    expect(f.files.has('notes.txt')).toBe(true);
  });
});

describe('Undo of a file that cannot be read as it is put back', () => {
  it('does not make Redo take the file away', async () => {
    const f = new MemoryFolder('Example');
    f.files.set('project.json', new TextEncoder().encode('{}'));
    f.files.set('notes.txt', new TextEncoder().encode('old'));
    const j = new JournalFolder(f);
    await j.step('Edit', async () => { await j.writeText('notes.txt', 'new'); });
    // (readable when Undo checks the file is as the step left it; then not, when it is put back)
    const read = f.readBytes.bind(f);
    let reads = 0;
    f.readBytes = async (rel: string) => { if (rel === 'notes.txt' && ++reads > 1) throw new Error('Access denied'); return read(rel); };
    await j.undo();
    expect(new TextDecoder().decode(f.files.get('notes.txt'))).toBe('old');
    f.readBytes = read;
    await j.redo().catch(() => null);
    // (what the file held when it was put back is not known: Redo does not delete it as a file that was not there)
    expect(f.files.has('notes.txt')).toBe(true);
  });
});

describe('an extreme crop of a small bitmap', () => {
  // (loaded before the test: on a busy computer that alone can take the test's 5 seconds)
  beforeAll(() => import('../src/ui/si-crop'), 30000);
  it('keeps at least the last pixel, not a blank one beyond it', async () => {
    const { pixelBox } = await import('../src/ui/si-crop');
    // (a crop that starts 0.4 pixel from the right edge of a 10 pixel picture rounds to pixel 10: the picture has pixels 0 to 9)
    expect(pixelBox(10, 10, { x: 9.6, y: 0, w: 0.4, h: 10 })).toEqual({ x: 9, y: 0, w: 1, h: 10 });
    expect(pixelBox(10, 10, { x: 0, y: 9.7, w: 10, h: 0.3 })).toEqual({ x: 0, y: 9, w: 10, h: 1 });
    expect(pixelBox(10, 10, { x: 2.4, y: 3.6, w: 4.2, h: 3.1 })).toEqual({ x: 2, y: 4, w: 4, h: 3 });
  });
});

import * as chem from '../src/si/chem';

describe('an oversized HRMS formula', () => {
  it('has no isotope pattern worked out, and does not hang', () => {
    const counts = chem.parseFormula('C2000000H4000000O');
    const info = { formula: chem.hillFormula(counts), mw: 0, exact: 0, charge: 0, counts } as unknown as chem.MolInfo;
    const start = Date.now();
    expect(chem.isotopePattern(info, '[M+H]+', 1, 12)).toEqual([]);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

import * as nmr from '../src/si/nmr';

describe('an NMR range written with a Unicode minus sign', () => {
  it('is one range, not two peaks', () => {
    const got = nmr.peaks('1H NMR (400 MHz, CDCl3) δ 7.30−7.25 (m, 2H), 1.20 (s, 3H), −0.05 (s, 9H)');
    expect(got.map((p) => [p.shift, p.end])).toEqual([[7.3, 7.25], [1.2, null], [-0.05, null]]);
  });
});

import { readMzml } from '../src/si/ms-reports';

describe('an mzML file whose array settings are in a group at the top', () => {
  it('reads the peaks, as when the settings are written in each array', () => {
    const b64 = (v: number[]): string => { const f = new Float64Array(v); return Buffer.from(f.buffer).toString('base64'); };
    const array = (head: string, v: number[]): string => `<binaryDataArray encodedLength="1">${head}<binary>${b64(v)}</binary></binaryDataArray>`;
    const mz = [100.5, 200.25], inten = [10, 50];
    const file = (arrays: string, groups: string): string => `<?xml version="1.0"?><mzML>${groups}<run><spectrumList count="1"><spectrum index="0" id="s1"><cvParam accession="MS:1000511" name="ms level" value="1"/><cvParam accession="MS:1000127" name="centroid spectrum"/><binaryDataArrayList count="2">${arrays}</binaryDataArrayList></spectrum></spectrumList></run></mzML>`;
    const direct = file(array('<cvParam accession="MS:1000523"/><cvParam accession="MS:1000514"/>', mz) + array('<cvParam accession="MS:1000523"/><cvParam accession="MS:1000515"/>', inten), '');
    const groups = '<referenceableParamGroupList count="2"><referenceableParamGroup id="mzArray"><cvParam accession="MS:1000523"/><cvParam accession="MS:1000514"/></referenceableParamGroup><referenceableParamGroup id="intArray"><cvParam accession="MS:1000523"/><cvParam accession="MS:1000515"/></referenceableParamGroup></referenceableParamGroupList>';
    const viaGroups = file(array('<referenceableParamGroupRef ref="mzArray"/>', mz) + array('<referenceableParamGroupRef ref="intArray"/>', inten), groups);
    const want = readMzml(direct);
    expect(want.mz).toEqual(mz);
    expect(readMzml(viaGroups)).toEqual(want);
  });
});

import { lineUp, applyPrintedChange } from '../src/si/preview-edit';

describe('replacing a whole long field in the Live Preview', () => {
  it('is worked out at once, not by holding every round of a diff of thousands of changes', () => {
    // (two different texts of 12000 characters each: every character a change)
    const a = Array.from({ length: 12000 }, (_, i) => String.fromCharCode(97 + ((i * 7) % 13))).join('');
    const b = Array.from({ length: 12000 }, (_, i) => String.fromCharCode(110 + ((i * 5) % 13))).join('');
    const start = Date.now();
    const map = lineUp(a, b);
    expect(Date.now() - start).toBeLessThan(2000);
    expect(map.length).toBe(b.length);
    // (stored as it was printed: the whole field is the one change)
    expect(applyPrintedChange(a, a, b, false)).toBe(b);
    // (a small change is still lined up character by character)
    expect(lineUp('abcdef', 'abXdef').slice(0, 2)).toEqual([0, 1]);
  });
});

import { SiProject } from '../src/si/project';

describe('a dismissed finding in a project with no user name set (the web version)', () => {
  it('says who dismissed it, not an empty name', async () => {
    const f = new MemoryFolder('Example');
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join, relative } = await import('node:path');
    const root = join(__dirname, 'fixtures', 'si-example');
    const walk = (d: string): void => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p))); } };
    walk(root);
    const p = await SiProject.open(new JournalFolder(f));
    p.authorName = () => '';
    const c = p.compounds[0];
    await p.dismissWarning(c, { key: 'k1', fingerprint: 'x', message: 'A finding' }, 'Placeholder reason');
    const d = (c.data.dismissed as Record<string, { by: string }>).k1;
    expect(d.by).not.toBe('');
    p.authorName = () => 'Researcher';
    await p.dismissWarning(c, { key: 'k2', fingerprint: 'x', message: 'Another' }, '');
    expect((c.data.dismissed as Record<string, { by: string }>).k2.by).toBe('Researcher');
  });
});

import { isotopePattern as analysisPattern } from '../src/chem/analysis';

describe('the isotope pattern of the Analysis panel and spreadsheet', () => {
  it('a formula with an absurd atom count has no pattern, at once, not after minutes', () => {
    const t0 = Date.now();
    expect(analysisPattern(new Map([['C', 2_000_000], ['H', 4_000_000]]), 1)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
    // (an ordinary one is worked out as before)
    expect(analysisPattern(new Map([['C', 2], ['H', 6], ['O', 1]]), 1)?.length).toBeGreaterThan(0);
  });
});
