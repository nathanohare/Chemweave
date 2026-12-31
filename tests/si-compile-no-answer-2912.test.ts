// @vitest-environment jsdom
//
// Compiling an SI whose folder is on a drive that stopped answering: a picture that never opens was waited for without end.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { plainText } from '../src/richtext';
import { compileSi } from '../src/si/compile-doc';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type SiSection } from '../src/si/project';

/** A folder that gives no answer for the paths `dead` tells. */
class SilentFolder extends MemoryFolder {
  dead: (path: string) => boolean = () => false;
  override readBytes(rel: string): Promise<Uint8Array | null> { return this.dead(rel) ? new Promise(() => undefined) : super.readBytes(rel); }
  override readText(rel: string): Promise<string | null> { return this.dead(rel) ? new Promise(() => undefined) : super.readText(rel); }
}
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

async function project(captions = ['Apparatus', 'Flask']) {
  const f = new SilentFolder('Example');
  const p = await SiProject.create(f, 'Example');
  const s = await p.addSection('text', 'Custom') as SiSection;
  const figures: string[] = [];
  for (let i = 0; i < captions.length; i++) figures.push(await p.addTextFigure(s, PNG, 'png'));
  for (const [i, id] of figures.entries()) await p.setFigureEntry(s, id, { ...(s.data.figures as Record<string, object>)[id], caption: captions[i] });
  await p.writeSectionText(s, figures.map((id) => `!figure{${id}}`).join('\nBetween.\n'));
  return { f, p };
}
const host = { contentsOf: () => null, sizeOf: () => null, facts: async (m: string[]) => m.map(() => null) };
/** What the compile came to within `minutes`, or 'waits'. */
async function within(minutes: number, p: SiProject) {
  let got: Awaited<ReturnType<typeof compileSi>> | Error | 'waits' = 'waits';
  void compileSi(p, host).then((x) => { got = x; }, (e: Error) => { got = e; });
  for (let i = 0; i < minutes * 12; i++) await vi.advanceTimersByTimeAsync(5000);
  return got as Awaited<ReturnType<typeof compileSi>> | Error | 'waits';
}

describe('compiling an SI on a drive that stopped answering', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('goes on without a picture that never opens, and says so', async () => {
    const { f, p } = await project();
    f.dead = (path) => path.endsWith('.png');
    vi.useFakeTimers();
    const got = await within(4, p);
    if (got === 'waits' || got instanceof Error) throw new Error(`The compile ${String(got)}`);
    expect(got.notes.filter((n) => /did not open, as the drive it is on gave no answer/.test(n))).toHaveLength(2);
    expect(plainText(got.doc.runs)).toMatch(/Picture missing\n.*Apparatus[\s\S]*Flask/);
  });
  it('does not ask for each of many pictures once several gave no answer', async () => {
    const { f, p } = await project(Array.from({ length: 40 }, (_, i) => `Flask ${i + 1}`));
    f.dead = (path) => path.endsWith('.png');
    vi.useFakeTimers();
    const got = await within(2, p);
    if (got === 'waits' || got instanceof Error) throw new Error(`The compile ${String(got)}`);
    expect(got.notes.filter((n) => /gave no answer/.test(n))).toHaveLength(40);
  });
  it('ends with a message where a file of the text never opens, rather than print without it', async () => {
    const { f, p } = await project();
    vi.useFakeTimers();
    for (const [file, says] of [['front/general_information.txt', 'General Information'], ['.txt', 'The project’s dictionary']]) {
      f.dead = (path) => path.endsWith(file);
      const got = await within(4, p);
      expect(got).toBeInstanceOf(Error);
      expect(String(got)).toContain(`${says} did not open: the drive it is on gave no answer`);
    }
  });
});
