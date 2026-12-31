// The growth check (tests/growth.ts) itself: every reader of Office and other binary files is in it or
// says why not, its samples hold what they say, and it tells work in step with the copies from work
// that isn't. The kinds of files are tried in tests/growth-*.test.ts.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { JSDOM } from 'jsdom';
import { growthOf } from './growth';
import { fileCases, ownCopyCases } from './growth-cases';
import { OPEN, type Parts } from './growth-files';
import { SAMPLES } from './growth-samples';
import { KNOWN } from './growth-suite';

const ROOT = join(__dirname, '..');

// (not a jsdom test: esbuild, which tests/growth.ts bundles the worker with, doesn't run in one)
const { window: win } = new JSDOM('');
for (const k of ['DOMParser', 'XMLSerializer', 'Node', 'Element', 'Document', 'document'] as const) (globalThis as Record<string, unknown>)[k] = win[k];

/** The reader each kind opens with (the word before the comma of a sample's name). */
const READERS: Record<string, string> = {
  'src/io/docx-read.ts#readDocx': 'docx', 'src/io/odt.ts#readOdt': 'odt', 'src/io/ods.ts#readOds': 'ods', 'src/io/rtf.ts#readRtf': 'rtf',
  'src/io/pptx-read.ts#readPptx': 'pptx', 'src/io/xlsx.ts#readXlsx': 'xlsx', 'src/io/cdx.ts#cdxToCdxml': 'cdx',
  'src/si/si-import-read.ts#readSiDocx': 'si', 'src/si/ms-read.ts#readDocx': 'si',
};
/** Readers of bytes that aren't in it, by why. */
const NOT_HERE: Record<string, string[]> = {
  'hands the bytes to a reader above or to a text reader by the file\'s name': ['src/io/sheet-files.ts#readSheetFile', 'src/io/doc-files.ts#readDocumentFile', 'src/si/ms-reports.ts#readReport', 'src/si/ms-reports.ts#readReportBytes', 'src/si/ms-reports.ts#readBytes', 'src/si/report-files.ts#readInBackground', 'src/ui/window-drop.ts#readDropped',
    'src/si/ms-read.ts#readFile', 'src/si/ms-read.ts#readCdxml', 'src/si/si-import-read.ts#readSiFile', 'src/si/si-import-read.ts#readSiDocxSteps', 'src/io/batch-convert.ts#readBatchFile', 'src/io/ole-object.ts#readEmbedded', 'src/cli/office.ts#readOffice', 'src/cli/ops.ts#readDrawings'],
  'PDF, read by PDF.js': ['src/si/ms-read.ts#readPdf', 'src/si/si-import-read.ts#readSiPdf', 'src/render/pdf-page.ts#openPdf'],
  'binary records, which this check has no way to repeat (its samples are texts)': ['src/render/emf-read.ts#emfToSvg', 'src/io/xls.ts#readXls', 'src/io/doc-binary.ts#readDoc', 'src/io/chemdraw-object.ts#readChemdrawObject', 'src/si/ms-reports.ts#readNetcdf', 'src/si/ms-reports.ts#readNetcdfVariables', 'src/recognise/native-read.ts#parseDecoded', 'src/keep/shared.ts#parseOfficeOwner'],
  'reads only a few cells of a workbook, for a mass spectrum': ['src/si/ms-reports.ts#readXlsx'],
  'files Chemweave writes for a shared SI project, checked before use': ['src/si/share/change-file.ts#readChangeFile', 'src/si/share/change-file.ts#readStart'],
};
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('.d.ts') ? [p] : []; });
/** The exported read…, parse…, open… and …To… functions of a source file that take a file's bytes. */
const byteReaders = (path: string, code: string): string[] => [...code.matchAll(/^export (?:(?:async )?function|const) ((?:read|parse|open)[A-Z]\w*|\w+To(?:Cdxml|Svg|Doc))\s*(?:=\s*(?:async\s*)?)?\([^)]*?:\s*(?:Uint8Array|ArrayBuffer|Blob|File)\b/gm)].map((m) => `${path}#${m[1]}`);

const partsOf = async (kind: string): Promise<Parts> => { const { parts } = SAMPLES[kind]; return typeof parts === 'function' ? parts() : parts; };

describe('the growth check', () => {
  it('has every reader of a file\'s bytes, or says why not', () => {
    const found = walk(join(ROOT, 'src')).flatMap((p) => byteReaders(relative(ROOT, p).replace(/\\/g, '/'), readFileSync(p, 'utf8')));
    const listed = [...Object.keys(READERS), ...Object.values(NOT_HERE).flat()];
    expect(found.filter((f) => !listed.includes(f)).sort()).toEqual([]);
    expect(listed.filter((f, i) => !found.includes(f) || listed.indexOf(f) !== i)).toEqual([]);
    const kinds = Object.keys(SAMPLES).map((k) => k.split(',')[0]);
    expect(Object.values(READERS).filter((k) => !kinds.includes(k) || !OPEN[k])).toEqual([]);
  });

  it('has a test for each kind of file', () => {
    const tested = readdirSync(__dirname).filter((f) => /^growth-.*\.test\.ts$/.test(f)).flatMap((f) => [.../checkGrowth\(\[([^\]]*)\]/.exec(readFileSync(join(__dirname, f), 'utf8'))![1].matchAll(/'([^']*)'/g)].map((m) => m[1]));
    expect(tested.sort()).toEqual([...Object.keys(SAMPLES), 'label', 'text'].sort());
    expect(Object.keys(KNOWN).filter((k) => !tested.includes(k))).toEqual([]);
  });

  // (what each sample holds, seen in what its reader gives: a sample nothing is read of would try nothing)
  const HOLDS: Record<string, string[]> = {
    'docx, text': ['Heading', 'bold', 'new', 'item', 'One', '中文文字'], 'docx, notes': ['a note', 'an end note', 'a comment'], 'docx, tables and references': ['Yields', 'tall', 'aspirin'],
    'docx, objects': ['image/svg+xml', 'box', 'three'], 'docx, chart': ['Yield'], 'docx, fields and shared parts': ['CH', 'Scheme ', 'embedded', 'Example Font'], 'odt, text': ['Heading', 'bold', 'a note', 'item'], 'odt, tables and references': ['Yields', 'tall', 'aspirin'], 'odt, objects': ['image/svg+xml', 'box'],
    rtf: ['Heading', 'bold', 'a note', 'item', 'box'], 'pptx, shapes': ['one', 'two', 'appear'], 'pptx, objects': ['image/svg+xml', 'Yield'], 'pptx, written here': ['rect'], xlsx: ['Yield', 'note', 'total', 'T1'], ods: ['Yield', 'a note', 'total'],
    html: ['Title', 'item', 'inner'], 'own copy': ['Aspirin ', 'bold', 'a note', 'a cell', 'a paper'], cdxml: ['OMe', 'OH'], cdx: ['OMe', 'OH'], si: ['Heading', 'bold', 'item'],
  };
  for (const kind of Object.keys(SAMPLES)) {
    it(`has a sample that is read whole: ${kind}`, async () => {
      const [open, show] = OPEN[kind.split(',')[0]](await partsOf(kind)), got = await open();
      await show?.(got as never);
      const seen = new WeakSet(), said = JSON.stringify(got, (_k, v: unknown) => { if (v instanceof Map || v instanceof Set) return [...v]; if (v && typeof v === 'object') { if (seen.has(v)) return undefined; seen.add(v); } return v; });
      expect(HOLDS[kind].filter((w) => !said.includes(w))).toEqual([]);
    });
  }

  it('repeats each part, alone and beside long texts, and each count', () => {
    const cases = fileCases({ 'a.xml': '<r><a><b id="1">word</b><c gridSpan="2"/></a></r>' }), at = (name: string) => cases.find((c) => c.name === `a.xml: ${name}`)!.make(2)['a.xml'];
    expect(at('r/a/b')).toBe('<r><a><b id="1">word</b><b id="1">word</b><c gridSpan="2"/></a></r>');
    expect(at('what is in r/a')).toBe('<r><a><b id="1">word</b><c gridSpan="2"/><b id="1">word</b><c gridSpan="2"/></a></r>');
    expect(at('r/a/c, each with its own id, beside long texts')).toMatch(/^<r><a><b id="1">word many words in a row .{30,}<\/b><c gridSpan="2"\/><c gridSpan="2"\/><\/a><\/r>$/);
    expect(at('r/a/b, each with its own id, beside long texts')).toContain('<b id="1001">');
    expect(at('gridSpan="2" as the count')).toContain('gridSpan="4"');
    expect(ownCopyCases('{"runs":[1]}').map((c) => c.make(3)[''])).toEqual(['{"runs":[1,1,1]}']);
  });

  it('finds work that grows with the square of the copies, and passes work in step with them; and what keeps much in memory or is refused', async () => {
    const alone = (name: string) => name.endsWith('a/b');
    expect((await growthOf('made up, in step', [], undefined, alone)).filter((g) => g.problem)).toEqual([]);
    expect((await growthOf('made up, out of step', [], undefined, alone)).filter((g) => g.problem).map((g) => g.name)).toEqual(['a/b']);
    expect((await growthOf('made up, kept', [], undefined, alone)).map((g) => g.problem)).toEqual([expect.stringMatching(/ MB kept in memory$/)]);
    expect((await growthOf('made up, refused', [], undefined, alone)).map((g) => g.problem)).toEqual(['500 copies: too much']);
  }, 400_000);
});
