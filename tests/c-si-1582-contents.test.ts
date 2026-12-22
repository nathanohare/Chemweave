// The SI's Live Preview leaves the Spectra section out (it is shown on its own), so its contents
// and page numbers have to be told of it (coordinators issue 1582). On the example project (made by
// hand for the tests, tests/fixtures/si-example). No chemistry values.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { compileSi, type CompileHost } from '../src/si/compile-doc';
import { DocLayouter } from '../src/document/doc-layout';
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
  counts: { pages: async () => [pdf, pdf, pdf], laid: async (d: DocText) => layout(d).pages.length },
} as CompileHost);

describe('the contents in the Live Preview', () => {
  /** The contents as printed and in the preview, of the example with two PDF spectra (three pages each) and `edit` made to it. */
  async function both(edit: (f: MemoryFolder) => void = () => {}, spectra = true): Promise<{ printed: string[]; preview: string[] }> {
    const f = folder();
    if (spectra) for (const n of ['2a_1H.pdf', '2a_13C.pdf']) f.files.set(`${C2A}/spectra/${n}`, new Uint8Array([37, 80, 68, 70]));
    edit(f);
    const p = await SiProject.open(f);
    return { printed: contents((await compileSi(p, host())).doc), preview: contents((await compileSi(p, host(), { kind: 'whole' })).doc) };
  }
  const lines = (c: string[]): string[] => c.filter((l) => /^(?:\d+\. )?(Spectra|References|HRMS)/.test(l));
  const project = (change: (o: Json) => void) => (f: MemoryFolder): void => { const o = json(f, 'project.json'); change(o); put(f, 'project.json', o); };
  /** An HRMS report (a PDF) on compound 2a. */
  const report = (f: MemoryFolder): void => {
    const rel = `${C2A}/compound.json`;
    const c = json(f, rel);
    ((c.values as Json).hrms as Json).reports = [{ file: '2a_hrms.pdf' }];
    ((c.values as Json).hrms as Json).print_reports = true;
    put(f, rel, c);
    f.files.set(`${C2A}/hrms/2a_hrms.pdf`, new Uint8Array([37, 80, 68, 70]));
  };

  it('lists Spectra and gives what comes after it its printed page', async () => {
    const { printed, preview } = await both();
    expect(lines(printed)).toEqual(['Spectra S7', 'References S13']);
    expect(preview).toEqual(printed);
  });
  it('is right with HRMS reports after the spectra', async () => {
    const { printed, preview } = await both(report);
    expect(lines(printed).length).toBe(3);
    expect(preview).toEqual(printed);
  });
  it('is right with HRMS reports and no spectra', async () => {
    const { printed, preview } = await both(report, false);
    expect(lines(printed).length).toBeGreaterThan(1);
    expect(preview).toEqual(printed);
  });
  it('is right with the Spectra section left out of the SI', async () => {
    const { printed, preview } = await both(project((o) => { o.export_excluded = ['spectra']; }));
    expect(lines(printed)).toEqual(['References S7']);
    expect(preview).toEqual(printed);
  });
  it('is right in a project with no Spectra section, whose spectra print at the end', async () => {
    const { printed, preview } = await both(project((o) => { o.section_tree = (o.section_tree as Json[]).filter((s) => s.id !== 's-d79a6040'); }));
    expect(preview).toEqual(printed);
  });
  /** The Spectra section moved to before the compounds, or to the very start. */
  const spectraAt = (i: number) => project((o) => { const t = (o.section_tree as Json[]).filter((s) => s.id !== 's-d79a6040'); t.splice(i, 0, { id: 's-d79a6040' }); o.section_tree = t; });
  it('is right for a section after the Spectra section that starts no page of its own', async () => {
    const { printed, preview } = await both(spectraAt(1));
    expect(preview).toEqual(printed);
  });
  it('is right for one that goes on below the last HRMS report', async () => {
    const { printed, preview } = await both((f) => { spectraAt(1)(f); report(f); });
    // (how much room the report leaves on that page isn't known here, so only the section's own page is sure)
    const upTo = (c: string[]): string[] => c.slice(0, c.findIndex((l) => l.startsWith('Synthesis')) + 1);
    expect(upTo(preview)).toEqual(upTo(printed));
  });
  it('is right with nothing printed before the Spectra section, and counts the pages left out in the number of pages', async () => {
    const f = folder();
    for (const n of ['2a_1H.pdf', '2a_13C.pdf']) f.files.set(`${C2A}/spectra/${n}`, new Uint8Array([37, 80, 68, 70]));
    project((o) => { o.export_excluded = ['front', 'cover', 'toc', 'general']; })(f);
    spectraAt(0)(f);
    const p = await SiProject.open(f);
    const print = layout((await compileSi(p, host())).doc), pre = layout((await compileSi(p, host(), { kind: 'whole' })).doc);
    expect(pre.pages[0].n).toBe(7);
    expect(pre.pages.map((x) => x.n)).toEqual(print.pages.slice(6).map((x) => x.n));
  });
  it('is right with numbered headings', async () => {
    const { printed, preview } = await both(project((o) => { o.heading_format = { ...(o.heading_format as Json), numbered: true }; }));
    expect(preview).toEqual(printed);
  });
});
