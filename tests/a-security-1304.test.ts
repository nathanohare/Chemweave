// @vitest-environment jsdom
//
// Security lows: what counts as a color written into a style, the journal check's color reading,
// characters that show as nothing before a link's address, the SI project's build/ and snapshots/
// folders stored with capital letters, and undoing a write over a file read as absent (a link).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { safeColor } from '../src/render/css-string';
import { isColour } from '../src/preflight';
import { hexOf } from '../src/accessibility';
import { allowedLink } from '../src/text/own-copy';
import { followLink, setLinkHost } from '../src/ui/links-ui';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { snapshotFiles } from '../src/si/snapshot';
import { packMemory, unpackToMemory } from '../src/si/unpack-memory';
import { rewriteRenamedRefs } from '../src/si/renamed-refs';
import { normalizeLink } from '../src/links';
import { JournalFolder } from '../src/si/journal';

afterEach(() => vi.restoreAllMocks());

// (the grammar is CSS Color Module Level 4, §5.1 rgb() and §7.1 hsl(): https://www.w3.org/TR/css-color-4/)
describe('safeColor takes a color only as CSS writes one', () => {
  it('refuses texts that are no color: empty parts, a minus between numbers, a line break, a bare word', () => {
    for (const t of ['rgb(,)', 'rgb(1-2)', 'rgb(1\u20282 3)', 'rgb(1\u00a02 3)', 'rgb(1 2)', 'rgb(1, 2 3)', 'expression', 'notacolor', '#12345']) expect(safeColor(t), t).toBeNull();
  });

  // (CSS Syntax 3, §4.2 "whitespace": a space, a tab or a line break (LF, CR, FF), and no other)
  it('takes CSS\'s white space between the parts, line breaks too', () => {
    for (const t of ['rgb(255,\n0,\n0)', 'rgb(255\r\n0\f0)', 'hsl(0\n100%\n50% /\n0.5)']) expect(safeColor(t), JSON.stringify(t)).toBe(t);
  });

  // (CSS Color 4 §5.1: with commas, rgb() takes three numbers or three percentages, never a mix)
  it('refuses rgb() with commas that mixes numbers and percentages', () => {
    for (const t of ['rgb(255, 0%, 0)', 'rgba(100%, 0, 0%, 0.5)']) expect(safeColor(t), t).toBeNull();
    expect(safeColor('rgb(100%, 0%, 0%)')).toBe('rgb(100%, 0%, 0%)');
    expect(safeColor('rgba(255, 0, 0, 50%)')).toBe('rgba(255, 0, 0, 50%)');
    // (with spaces they may be mixed)
    expect(safeColor('rgb(255 0% 0)')).toBe('rgb(255 0% 0)');
  });

  it('takes an angle unit on hsl()\'s hue only', () => {
    expect(safeColor('rgb(1deg 2 3)')).toBeNull();
    expect(safeColor('rgba(1turn, 2, 3)')).toBeNull();
    expect(safeColor('hsl(0 50deg 50%)')).toBeNull();
    expect(safeColor('hsl(0 50% 50turn)')).toBeNull();
    expect(safeColor('hsl(0deg 50% 50%)')).toBe('hsl(0deg 50% 50%)');
    // (with commas, hsl()'s saturation and lightness are percentages, §7.1's legacy syntax)
    expect(safeColor('hsl(0, 50, 50)')).toBeNull();
  });

  it('still takes color names, system colors, keywords and every form of rgb() and hsl()', () => {
    for (const t of ['red', 'RebeccaPurple', 'transparent', 'currentColor', 'none', 'windowtext', 'Canvas', '#abc', '#abcd', '#a1b2c3', '#a1b2c3d4',
      'rgb(255 0 0)', 'rgb(255, 0, 0)', 'rgba(255, 0, 0, 0.5)', 'rgb(100% 0% 0% / 50%)', 'rgb(none 0 0)', 'hsl(120 50% 50% / 0.5)', 'hsl(-120deg, 50%, 50%)', 'hsl(0.5turn 50 50)']) {
      expect(safeColor(t), t).toBe(t);
    }
  });
});

describe('the journal check reads rgb() and hsl() as CSS does', () => {
  it('reads a percentage alpha as a fraction: red at 1% is too faint to be a color', () => {
    expect(isColour('rgb(255 0 0 / 1%)')).toBe(false);
    expect(isColour('rgb(255 0 0 / 100%)')).toBe(true);
  });

  it('takes no color from rgb() with a word in it', () => {
    expect(isColour('rgb(255 0 0 junk)')).toBe(false);
    expect(isColour('rgb(255, 0, 0, x)')).toBe(false);
  });

  it('reads hsl() and color names: pure red, hsl(0 100% 50%), is a color; grey, hsl(0 0% 50%), is not', () => {
    expect(isColour('hsl(0 100% 50%)')).toBe(true);
    expect(isColour('hsl(0 0% 50%)')).toBe(false);
    expect(isColour('crimson')).toBe(true);
    expect(isColour('gray')).toBe(false);
  });
});

describe('colors past what CSS writes or what a number holds', () => {
  it('takes no number that ends in a point: CSS writes digits after one (CSS Syntax 3, "consume a number")', () => {
    for (const t of ['rgb(1. 2 3)', 'rgb(1, 2., 3)', 'hsl(1.deg 50% 50%)']) expect(safeColor(t), t).toBeNull();
    expect(safeColor('rgb(1.5 2 3)')).toBe('rgb(1.5 2 3)');
  });

  it('reads no channels from a hue past what a number holds', () => {
    expect(isColour('hsl(1e999 100% 50%)')).toBe(false);
  });
});

// (CSS Color Module Level 4, §7.1: hsl(120 100% 25%) is green, #008000 in §6.1 "Named Colors"; and
// hsl(0 0% 100%) is white)
describe('Check Accessibility reads a color as the figure check does', () => {
  it('reads hsl() and #rgba, and still leaves out a see-through color', () => {
    expect(hexOf('hsl(120 100% 25%)')).toBe('#008000');
    expect(hexOf('hsl(0, 0%, 100%)')).toBe('#ffffff');
    expect(hexOf('#f00f')).toBe('#ff0000');
    expect(hexOf('hsl(0 0% 100% / 0.5)')).toBeNull();
    expect(hexOf('rgb(1, 2 3)')).toBeNull();
  });
});

describe('a link with a character that shows as nothing before another program\'s address', () => {
  // (U+034F COMBINING GRAPHEME JOINER and U+3164 HANGUL FILLER: Default_Ignorable_Code_Point,
  // Unicode's DerivedCoreProperties.txt, though neither is a format character)
  // (and, judged the same way when kept and when followed: U+3000 IDEOGRAPHIC SPACE (Zs), U+2028
  // LINE SEPARATOR (Zl), U+2029 PARAGRAPH SEPARATOR (Zp), U+2800 BRAILLE PATTERN BLANK, drawn blank)
  const LEADS = ['\u034f', '\u3164', '\ufe0f', '\u3000', '\u2028', '\u2029', '\u2800'];

  it('is not kept as a link from a copied file', () => {
    for (const l of LEADS) {
      expect(allowedLink(`${l}javascript:alert(1)`)).toBe(false);
      expect(allowedLink(`javascript:alert(1)${l}`)).toBe(false);
    }
    expect(allowedLink('https://example.org/')).toBe(true);
  });

  it('is no file link when it is nothing but such characters, and is not followed as one', async () => {
    for (const t of ['\u2800', '\u0001', '\u2800\u034f']) expect(normalizeLink(t, 'file'), JSON.stringify(t)).toBeNull();
    const flash = vi.fn();
    const openHere = vi.fn(async () => true);
    setLinkHost({ goTo: () => false, flash, openHere });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await followLink('\u2800');
    await followLink('file:\u2800');
    expect(openHere).not.toHaveBeenCalled();
  });

  it('is not followed', async () => {
    const flash = vi.fn();
    const openHere = vi.fn(async () => true);
    setLinkHost({ goTo: () => false, flash, openHere });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    for (const l of LEADS) await followLink(`${l}ms-msdt:/id x`);
    expect(openHere).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledTimes(LEADS.length);
  });
});

describe('an SI project whose build/ and snapshots/ folders are stored with capital letters', () => {
  /**
   * A folder in memory read as a disk that doesn't tell case apart reads it (Windows, macOS as set
   * up out of the box): a folder stored as Build/ is there by the name build too.
   */
  class CaseBlindFolder extends MemoryFolder {
    async exists(rel: string): Promise<boolean> {
      const r = rel.toLowerCase();
      return [...this.files.keys()].some((k) => k.toLowerCase() === r || k.toLowerCase().startsWith(r + '/'));
    }
  }

  async function project(f = new MemoryFolder('P')): Promise<[SiProject, MemoryFolder]> {
    const p = await SiProject.create(f, 'P');
    f.files.set('Build/undo.json', new TextEncoder().encode('{}'));
    // (as Save Snapshot names one: date, time to the second, the label made a slug)
    f.files.set('Snapshots/2026-01-01_120000_old.zip', new Uint8Array([1, 2, 3]));
    return [p, f];
  }

  // (Chemweave never makes a Build/ or Snapshots/ itself: one there is the person's own, kept,
  // though Chemweave's build/ and snapshots/ files land in it on such a disk; only those are left out)
  it('keeps the person\'s own Build/ and Snapshots/ in a snapshot on a disk that doesn\'t tell case apart, but for Chemweave\'s files in them', async () => {
    const [p, f] = await project(new CaseBlindFolder('P'));
    f.files.set('Build/chemweave-undo/u1/sections/a.json', new TextEncoder().encode('{}'));
    f.files.set('Snapshots/list.txt', new TextEncoder().encode('own'));
    f.files.set('Snapshots/2026-01-01_120000 (2).zip', new Uint8Array([1]));
    // (the person's own zip, named by date as people often do, but not as Save Snapshot names one)
    f.files.set('Snapshots/2025-03-01_1200 raw.zip', new Uint8Array([1]));
    const got = await snapshotFiles(p);
    expect(got).toEqual(expect.arrayContaining(['project.json', 'Build/undo.json', 'Snapshots/list.txt', 'Snapshots/2025-03-01_1200 raw.zip']));
    expect(got.some((x) => /chemweave-undo/.test(x))).toBe(false);
    expect(got).not.toContain('Snapshots/2026-01-01_120000_old.zip');
    expect(got).not.toContain('Snapshots/2026-01-01_120000 (2).zip');
  });

  it('leaves JSON files in the person\'s own Build/ as they are when a file is renamed, and those held for Undo, on a disk that doesn\'t tell case apart', async () => {
    const f = new CaseBlindFolder('P');
    await SiProject.create(f, 'P');
    f.files.set('data/new.txt', new TextEncoder().encode('x'));
    f.files.set('Build/list.json', new TextEncoder().encode('{"file":"data/old.txt"}'));
    f.files.set('Build/chemweave-undo/u1/held.json', new TextEncoder().encode('{"file":"data/old.txt"}'));
    const changed = await rewriteRenamedRefs(f, [['data/old.txt', 'data/new.txt']]);
    // (what the person keeps in the project's folder is theirs: only the project's own files are changed)
    expect(changed).toEqual([]);
    expect(await f.readText('Build/list.json')).toBe('{"file":"data/old.txt"}');
  });

  // (a disk that tells case apart, and the web's folder in memory: Chemweave writes build/ and
  // snapshots/ by those very names, so a Build/ or Snapshots/ there is the person's own)
  it('keeps them, the person\'s own folders, in a snapshot where case is told apart', async () => {
    const [p] = await project();
    const got = await snapshotFiles(p);
    expect(got).toEqual(expect.arrayContaining(['project.json', 'Build/undo.json', 'Snapshots/2026-01-01_120000_old.zip']));
  });

  it('keeps Build/ in the project file, and still on the next save of one that had build/ beside it', async () => {
    const [, f] = await project();
    const names = Object.keys(unzipSync(packMemory(f)));
    expect(names.some((n) => /(^|\/)project\.json$/.test(n))).toBe(true);
    expect(names.some((n) => /(^|\/)Build\/undo\.json$/.test(n))).toBe(true);
    // (saved with build/ beside it, then opened again: only Build/ is there now)
    f.files.set('build/undo.json', new TextEncoder().encode('{}'));
    const again = unpackToMemory(packMemory(f), 'P.chemsi');
    const names2 = Object.keys(unzipSync(packMemory(again)));
    expect(names2.some((n) => /(^|\/)Build\/undo\.json$/.test(n))).toBe(true);
    expect(names2.some((n) => /(^|\/)build\//.test(n))).toBe(false);
  });

  // (on a disk that tells case apart, or the web's folder in memory, a Build/ beside build/ is the
  // person's own folder, and a file named BUILD or Snapshots is a file: they are kept)
  async function beside(): Promise<[SiProject, MemoryFolder]> {
    const f = new MemoryFolder('P');
    const p = await SiProject.create(f, 'P');
    f.files.set('build/undo.json', new TextEncoder().encode('{}'));
    f.files.set('Build/notes.txt', new TextEncoder().encode('own'));
    f.files.set('snapshots/2026-01-01_1200_old.zip', new Uint8Array([1, 2, 3]));
    f.files.set('Snapshots/list.txt', new TextEncoder().encode('own'));
    f.files.set('BUILD', new TextEncoder().encode('a file'));
    return [p, f];
  }

  it('keeps a Build/ or Snapshots/ folder that sits beside build/ or snapshots/, and a file named BUILD, in a snapshot', async () => {
    const [p] = await beside();
    const got = await snapshotFiles(p);
    expect(got).toEqual(expect.arrayContaining(['Build/notes.txt', 'Snapshots/list.txt', 'BUILD']));
    expect(got.some((x) => /^(build|snapshots)\//.test(x))).toBe(false);
  });

  it('keeps them in the project file', async () => {
    const [, f] = await beside();
    const names = Object.keys(unzipSync(packMemory(f)));
    expect(names).toEqual(expect.arrayContaining(['Build/notes.txt', 'BUILD']));
    expect(names.some((n) => /^build\//.test(n))).toBe(false);
  });

  it('keeps a file named BUILD when there is no build/ at all', async () => {
    const f = new MemoryFolder('P');
    await SiProject.create(f, 'P');
    f.files.set('BUILD', new TextEncoder().encode('a file'));
    const names = Object.keys(unzipSync(packMemory(f)));
    expect(names).toContain('BUILD');
  });
});

describe('undoing a write over a file in a linked folder (read as absent, never read through)', () => {
  /**
   * A folder in memory whose `linked/` folder is a link to a folder elsewhere, and whose
   * `notes/linked.txt` is a link to a file elsewhere, as the desktop app reads them below the
   * project folder: what is in them is there (exists) but reads as absent, being reached through a
   * link (folder.ts DiskFolder.readOrLink). A write in `linked/` goes through the link, to the file
   * it leads to; a write over `notes/linked.txt` puts the project's own file in the link's place
   * (the desktop write moves its temporary file there), which reads as any file does.
   */
  class LinkFolder extends MemoryFolder {
    leafLink = true;
    private isLink(rel: string): boolean { return rel.startsWith('linked/') || (rel === 'notes/linked.txt' && this.leafLink); }
    async readOrLink(rel: string): Promise<Uint8Array | null | 'link'> { return this.isLink(rel) ? 'link' : super.readBytes(rel); }
    async readBytes(rel: string): Promise<Uint8Array | null> { return this.isLink(rel) ? null : super.readBytes(rel); }
    async writeText(rel: string, text: string): Promise<void> { await super.writeText(rel, text); if (rel === 'notes/linked.txt') this.leafLink = false; }
  }

  it('leaves the file the link leads to in its place', async () => {
    const f = new LinkFolder('P');
    f.files.set('linked/notes.txt', new TextEncoder().encode('elsewhere'));
    const j = new JournalFolder(f);
    await j.step('Save', async () => {
      await j.writeText('notes/own.txt', 'own');
      await j.writeText('linked/notes.txt', 'new');
    });
    expect(await j.undo()).toBe('Save');
    expect(f.files.has('notes/own.txt')).toBe(false);
    expect(f.files.has('linked/notes.txt')).toBe(true);
  });

  it('undoes a step that made a new file in a linked folder, leaving that file where the link leads', async () => {
    const f = new LinkFolder('P');
    const j = new JournalFolder(f);
    await j.step('Save', async () => {
      await j.writeText('notes/own.txt', 'own');
      await j.writeText('linked/new.txt', 'new');
    });
    expect(await j.undo()).toBe('Save');
    expect(f.files.has('notes/own.txt')).toBe(false);
    expect(f.files.has('linked/new.txt')).toBe(true);
  });

  it('undoes a write over a file that is itself a link with the rest of its step', async () => {
    const f = new LinkFolder('P');
    f.files.set('notes/linked.txt', new TextEncoder().encode('elsewhere'));
    f.files.set('notes/meta.json', new TextEncoder().encode('old'));
    const j = new JournalFolder(f);
    await j.step('Save', async () => {
      await j.writeText('notes/meta.json', 'new');
      await j.writeText('notes/linked.txt', 'new');
    });
    expect(await j.undo()).toBe('Save');
    expect(f.text('notes/meta.json')).toBe('old');
    // (the project's own file that took the link's place is taken away with the step)
    expect(f.files.has('notes/linked.txt')).toBe(false);
  });
});
