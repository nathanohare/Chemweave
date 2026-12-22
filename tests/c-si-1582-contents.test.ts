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
  counts: { pdf: async () => 3, laid: async (d: DocText) => layout(d).pages.length },
} as CompileHost);

describe('the contents in the Live Preview', () => {
  it('lists Spectra and gives what comes after it its printed page', async () => {
    const f = folder();
    f.files.set(`${C2A}/spectra/2a_1H.pdf`, new Uint8Array([37, 80, 68, 70]));
    f.files.set(`${C2A}/spectra/2a_13C.pdf`, new Uint8Array([37, 80, 68, 70]));
    const p = await SiProject.open(f);
    const printed = contents((await compileSi(p, host())).doc);
    const preview = contents((await compileSi(p, host(), { kind: 'whole' })).doc);
    expect(preview).toEqual(printed);
  });
});
