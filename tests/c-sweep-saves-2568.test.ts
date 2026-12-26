// What an SI project holds after a save that failed, or was refused for another program's change
// (coordinators #2568): every project is made here, in memory.
import { describe, expect, it, vi } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { ChangedOutsideError, SiProject, type Json, type SiScheme, type SiSection } from '../src/si/project';

type Fn = (...a: unknown[]) => Promise<unknown>;
const text = (p: SiProject, path: string): Promise<string> => p.folder.readText(path).then((t) => t ?? '');
const json = async (p: SiProject, path: string): Promise<Json> => JSON.parse(await text(p, path)) as Json;
/** Every write of a file whose path ends so (after the first `after` ones) fails, until the function given back is called. */
const failing = (p: SiProject, end: string, after = 0): (() => void) => {
  const folder = p.folder as unknown as Record<string, Fn>, real = folder.writeText;
  let n = 0;
  const mine = vi.spyOn(folder, 'writeText').mockImplementation((...a: unknown[]) => (String(a[0]).endsWith(end) && n++ >= after ? Promise.reject(new Error('The disk is full.')) : real.apply(folder, a)));
  return () => mine.mockRestore();
};
/** Another program saves a JSON file. */
const elsewhere = async (p: SiProject, path: string, change: (o: Json) => void): Promise<void> => { const o = await json(p, path); change(o); await p.folder.writeText(path, JSON.stringify(o)); };
const folders = (p: SiProject): string[] => [...new Set([...(p.folder as MemoryFolder).files.keys()].filter((k) => !k.startsWith('build/')).map((k) => k.slice(0, k.lastIndexOf('/'))))].sort();
async function page(): Promise<{ p: SiProject; one: SiSection; two: SiSection; scheme: SiScheme }> {
  const p = await SiProject.create(new MemoryFolder('example'), 'Example SI');
  const one = await p.addSection('data', 'Synthesis'), two = await p.addSection('data', 'Products');
  const scheme = await p.addScheme(one.id, undefined, 'Amide Formation');
  await p.addSchemeCompound(scheme, 0, 'Acetanilide');
  return { p, one, two, scheme };
}
const PX = 'Phenylacetamide';

describe('A scheme page moved to another section', () => {
  it('stays where it was, with its folders, when a section can’t be saved', async () => {
    const { p, one, two, scheme } = await page(), was = folders(p);
    for (const after of [0, 1]) {
      const works = failing(p, 'section.json', after);
      await expect(p.moveScheme(scheme.id, two.id, 0)).rejects.toThrow('The disk is full.');
      works();
      expect(folders(p)).toEqual(was);
      expect([one.items.map((x) => x.id), two.items.map((x) => x.id), scheme.sectionId, scheme.children[0].sectionId]).toEqual([[scheme.id], [], one.id, one.id]);
    }
    await p.moveScheme(scheme.id, two.id, 0);
    const again = await SiProject.open(p.folder);
    expect(again.section(two.id).items.map((x) => x.id)).toEqual([scheme.id]);
    expect(again.section(one.id).items).toEqual([]);
  });
});

describe('A section or a scheme page deleted', () => {
  it('stays when the project or its section can’t be saved', async () => {
    const { p, one, two, scheme } = await page(), was = folders(p);
    let works = failing(p, 'section.json');
    await expect(p.deleteScheme(scheme.id)).rejects.toThrow('The disk is full.');
    works();
    expect([folders(p), one.items.map((x) => x.id)]).toEqual([was, [scheme.id]]);
    works = failing(p, 'project.json');
    await expect(p.deleteSection(two.id)).rejects.toThrow('The disk is full.');
    works();
    expect([folders(p), p.sections.includes(two)]).toEqual([was, true]);
    await p.deleteScheme(scheme.id);
    await p.deleteSection(two.id);
    const again = await SiProject.open(p.folder);
    expect([again.sections.some((x) => x.id === two.id), again.section(one.id).items.length]).toEqual([false, 0]);
  });
});

describe('A change refused because another program changed the same thing', () => {
  it('leaves the references as that program has them', async () => {
    const { p } = await page();
    const id = await p.addReference({ type: 'article', title: PX, year: '1998' });
    const theirs = (await json(p, 'references.json')) as unknown as Json[];
    theirs[0].year = '2001';
    await p.folder.writeText('references.json', JSON.stringify(theirs));
    await expect(p.updateReference({ ...p.references[0], year: '1999' })).rejects.toBeInstanceOf(ChangedOutsideError);
    expect(p.references.map((r) => [r.id, r.year])).toEqual([[id, '2001']]);
  });
  it('leaves an X-ray structure’s place as that program has it', async () => {
    const { p, scheme } = await page(), x = await p.addSection('xray', 'X-ray Structure');
    x.data.compound = scheme.children[0].id;
    await p.saveSection(x);
    await elsewhere(p, `${x.folder}/section.json`, (o) => { o.anchored = false; o.anchor_order = 7; });
    await expect(p.setXrayUnderCompound(x.id, true)).rejects.toBeInstanceOf(ChangedOutsideError);
    expect([x.data.anchored, x.data.anchor_order]).toEqual([false, 7]);
  });
});

describe('Captions moved from a section’s text to its figures', () => {
  it('are taken off again when the text can’t be saved, and what another program changed in a figure stays', async () => {
    const { p } = await page(), s = await p.addSection('text', 'Notes');
    const id = await p.addTextFigure(s, new Uint8Array([0x89, 0x50, 0x4e, 0x47]), '.png');
    await p.writeSectionText(s, `!figure{${id}} Crystals of the product.`);
    await elsewhere(p, `${s.folder}/section.json`, (o) => { ((o.figures as Json)[id] as Json).width = 210; });
    const works = failing(p, '.txt');
    await expect(p.liftSectionCaptions(s)).rejects.toThrow('The disk is full.');
    works();
    const fig = ((await json(p, `${s.folder}/section.json`)).figures as Json)[id] as Json;
    expect(fig).toMatchObject({ width: 210 });
    expect(JSON.stringify(fig)).not.toContain('Crystals');
  });
});

describe('A deletion or a move refused because the file is half written by another program', () => {
  it.each(['section', 'scheme', 'compound'] as const)('writes nothing over that file, and everything stays (%s)', async (act) => {
    const { p, one, two, scheme } = await page(), was = folders(p), c = scheme.children[0], half = '{"id": "half';
    const path = act === 'compound' ? `${scheme.folder}/scheme.json` : `${one.folder}/section.json`;
    expect(await text(p, path)).not.toBe('');
    await p.folder.writeText(path, half);
    await expect(act === 'section' ? p.moveScheme(scheme.id, two.id, 0) : act === 'scheme' ? p.deleteScheme(scheme.id) : p.deleteCompound(c.id)).rejects.toBeInstanceOf(ChangedOutsideError);
    expect(await text(p, path)).toBe(half);
    expect([folders(p), one.items.map((x) => x.id), two.items.length, scheme.children.map((x) => x.id)]).toEqual([was, [scheme.id], 0, [c.id]]);
    // (the scheme editor is loaded for a compound's deletion)
  }, 60_000);
});

describe('A deletion whose last step fails', () => {
  it('leaves the page where it was', async () => {
    const { p, one, scheme } = await page(), was = folders(p), works = failing(p, 'entry.json', 1);
    await expect(p.deleteScheme(scheme.id)).rejects.toThrow();
    works();
    expect([folders(p), one.items.map((x) => x.id)]).toEqual([was, [scheme.id]]);
  });
});

describe('A page moved within its section', () => {
  it('stays where it was when the section can’t be saved', async () => {
    const { p, one, scheme } = await page(), other = await p.addScheme(one.id, undefined, 'Ester Formation');
    const works = failing(p, 'section.json');
    await expect(p.moveScheme(other.id, one.id, 0)).rejects.toThrow('The disk is full.');
    works();
    expect(one.items.map((x) => x.id)).toEqual([scheme.id, other.id]);
  });
});
