// Page numbers of an SI Project's Live Preview round its Spectra section, which it shows on its own (coordinators
// #1748). On the example project (made by hand for the tests, tests/fixtures/si-example). No chemistry values.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { compileSi, spectraPagesBefore, type CompileHost } from '../src/si/compile-doc';
import { DocLayouter } from '../src/document/doc-layout';
import { SI_STYLES_FILE } from '../src/si/si-styles';
import type { DocText } from '../src/document/document';

function folder(): MemoryFolder {
  const root = join(__dirname, 'fixtures', 'si-example');
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return f;
}
const json = (f: MemoryFolder, rel: string): Json => JSON.parse(new TextDecoder().decode(f.files.get(rel)));
const put = (f: MemoryFolder, rel: string, v: unknown): void => { f.files.set(rel, new TextEncoder().encode(JSON.stringify(v))); };
const layout = (t: DocText) => new DocLayouter({ measure: (s: string, size: number) => s.length * size * 0.5, sizeOf: () => ({ w: 10, h: 10 }) }).layout(t);
/** The contents' lines as "text page" on the laid out pages. */
const contents = (t: DocText): string[] => {
  const lay = layout(t);
  const page = lay.pages[1];
  return lay.text.lines.slice(page.first, page.end).map((l) => l.pieces.map((p) => p.text).join('')).filter((s) => /\.{3}/.test(s)).map((s) => s.replace(/\.{3,}/, ' '));
};
const C2A = 'sections/s-972b3c47_synthesis-and-charac/compounds/c-26c39a99_1-phenylethan';
const pdf = { src: 'data:image/png;base64,AAAA', w: 792, h: 612 };
const host = (): CompileHost => ({
  contentsOf: () => null, sizeOf: () => ({ w: 108, h: 79.2 }), facts: async (mols) => mols.map(() => null),
  pdfPages: async () => [pdf, pdf, pdf],
  counts: { pages: async () => [pdf, pdf, pdf], laid: async (d: DocText, para?: number) => pagesUpTo(d, para) },
} as CompileHost);

const project = (change: (o: Json) => void) => (f: MemoryFolder): void => { const o = json(f, 'project.json'); change(o); put(f, 'project.json', o); };
/** The Spectra section moved to place `i` of the sections. */
const spectraAt = (i: number) => project((o) => { const t = (o.section_tree as Json[]).filter((s) => s.id !== 's-d79a6040'); t.splice(i, 0, { id: 's-d79a6040' }); o.section_tree = t; });
const nothingBefore = project((o) => { o.export_excluded = ['front', 'cover', 'toc', 'general']; });
/** The example with two PDF spectra of three pages each, and `edits` made to it. */
async function open(...edits: ((f: MemoryFolder) => void)[]): Promise<SiProject> {
  const f = folder();
  for (const n of ['2a_1H.pdf', '2a_13C.pdf']) f.files.set(`${C2A}/spectra/${n}`, new Uint8Array([37, 80, 68, 70]));
  for (const e of edits) e(f);
  return SiProject.open(f);
}
/** An HRMS report (a PDF) on compound 2a. */
const report = (f: MemoryFolder): void => {
  const rel = `${C2A}/compound.json`, c = json(f, rel);
  Object.assign((c.values as Json).hrms as Json, { reports: [{ file: '2a_hrms.pdf' }], print_reports: true });
  put(f, rel, c);
  f.files.set(`${C2A}/hrms/2a_hrms.pdf`, new Uint8Array([37, 80, 68, 70]));
};
/** The pages of a document, or up to the one a paragraph starts on (as the app counts them). */
function pagesUpTo(d: DocText, para?: number): number {
  const lay = layout(d);
  if (para === undefined) return lay.pages.length;
  const at = lay.text.lines.findIndex((l) => l.para === para);
  return lay.pages.findIndex((q) => at >= q.first && at < q.end) + 1;
}
const laid = async (d: DocText) => layout(d);
/** The printed SI and the Live Preview of all but its Spectra section, laid out. */
const both = async (p: SiProject, h: CompileHost = host()) => [layout((await compileSi(p, h)).doc), layout((await compileSi(p, h, { kind: 'whole' })).doc)];
/** The number of the page a heading is on. */
const pageOf = (lay: ReturnType<typeof layout>, text: string): number | undefined => {
  const at = lay.text.lines.findIndex((l, i) => i >= lay.pages[Math.min(2, lay.pages.length - 1)].first && l.pieces.map((q) => q.text).join('') === text);
  return lay.pages.find((q) => at >= q.first && at < q.end)?.n;
};

describe('Live Preview page numbers round the Spectra section', () => {
  for (const h of [100, 500, 560, 580, 612, 630, 660, 792, 1200]) it(`a section after HRMS reports of ${h} points is on the page it prints on`, async () => {
    const tall = { src: 'data:image/png;base64,AAAA', w: 612, h };
    const own = { ...host(), pdfPages: async () => [tall, tall], counts: { pages: async () => [tall, tall], laid: async (d: DocText, para?: number) => pagesUpTo(d, para) } } as CompileHost;
    const [printed, preview] = await both(await open(spectraAt(1), report), own);
    const name = 'Synthesis and Characterization';
    expect(pageOf(printed, name)).toBeGreaterThan(0);
    expect(pageOf(preview, name)).toBe(pageOf(printed, name));
  });

  it('a heading too large for the spectra\'s first page takes a page of its own, and one that fits none', async () => {
    const look = (h: Json) => (f: MemoryFolder): void => put(f, SI_STYLES_FILE, { version: 1, styles: { Heading1: h } });
    const cases: [Json, number][] = [[{}, 0], [{ size: 14 }, 0], [{ size: 18 }, 0], [{ spaceAfter: 18 }, 0], [{ size: 24, spaceBefore: 18, spaceAfter: 18 }, 1]];
    for (const [h, own] of cases) {
      const name = JSON.stringify(h), p = await open(look(h));
      const [printed, preview] = await both(p);
      expect(pageOf(printed, 'References'), name).toBeGreaterThan(0);
      expect(pageOf(preview, 'References'), name).toBe(pageOf(printed, 'References'));
      // (and the first compound's spectra, shown on their own, start on the page they print on)
      expect(await spectraPagesBefore(p, host(), 'c-26c39a99', async () => 3), name).toBe(own);
    }
  });

  it('a landscape section after the Spectra section with HRMS reports, with nothing before them', async () => {
    const landscape = (f: MemoryFolder): void => { const rel = 'sections/s-c1aa3466_reaction-optimizatio/section.json'; put(f, rel, { ...json(f, rel), orientation: 'landscape' }); };
    const [printed, preview] = await both(await open(nothingBefore, spectraAt(0), report, landscape));
    expect(preview.pages[0].w).toBeGreaterThan(preview.pages[0].h);
    expect(preview.pages[0].n).toBe(printed.pages[printed.pages.length - preview.pages.length].n);
  });

  it('the Spectra section\'s own preview starts at S1 when nothing prints before it, and goes on from the page before it', async () => {
    const last = async (p: SiProject) => (await import('../src/si/spectra-pages')).lastPageBeforeSpectra(p, host(), laid);
    expect(await last(await open(nothingBefore, spectraAt(0)))).toBe(0);
    const p = await open(), [printed] = await both(p);
    const first = printed.pages.find((q) => printed.text.lines.slice(q.first, q.end).some((l) => l.pieces.map((x) => x.text).join('') === 'Spectra') && q.n! > 2)!.n!;
    expect(await last(p)).toBe(first - 1);
  });

  it('"of {pages}" on the spectra\'s own preview is the whole SI\'s number of pages', async () => {
    const m = await import('../src/si/spectra-pages');
    const p = await open(project((o) => { o.page = { footer: { left: '', center: '', right: '{page} of {pages}' } }; }));
    const [printed] = await both(p);
    expect(await m.siPageCount(p, host(), laid)).toBe(printed.pages.length);
    const { doc } = await compileSi(p, host(), { kind: 'spectra', id: 'c-26c39a99' });
    expect(m.writesPageCount(doc)).toBe(true);
    const shown = m.withPageCount(doc, printed.pages.length, layout(doc).pages.length);
    // (counted in the number of pages, with no page or number changed)
    expect(layout(shown).pages.map((q) => q.n)).toEqual(layout(doc).pages.map((q) => q.n));
    expect(layout(doc).pages.length + shown.paras.reduce((n, x) => n + (x.leftOut?.pages ?? 0), 0)).toBe(printed.pages.length);
  });
});
