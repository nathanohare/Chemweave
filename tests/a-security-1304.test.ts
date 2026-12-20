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
import { packMemory } from '../src/si/unpack-memory';
import { JournalFolder } from '../src/si/journal';

afterEach(() => vi.restoreAllMocks());

// (the grammar is CSS Color Module Level 4, §5.1 rgb() and §7.1 hsl(): https://www.w3.org/TR/css-color-4/)
describe('safeColor takes a color only as CSS writes one', () => {
  it('refuses texts that are no color: empty parts, a minus between numbers, a line break, a bare word', () => {
    for (const t of ['rgb(,)', 'rgb(1-2)', 'rgb(1\n2 3)', 'rgb(1 2)', 'rgb(1, 2 3)', 'expression', 'notacolor', '#12345']) expect(safeColor(t), t).toBeNull();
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
  async function project(): Promise<[SiProject, MemoryFolder]> {
    const f = new MemoryFolder('P');
    const p = await SiProject.create(f, 'P');
    f.files.set('Build/undo.json', new TextEncoder().encode('{}'));
    f.files.set('Snapshots/2026-01-01_1200_old.zip', new Uint8Array([1, 2, 3]));
    return [p, f];
  }

  it('leaves them out of a snapshot, as build/ and snapshots/ are', async () => {
    const [p] = await project();
    const got = await snapshotFiles(p);
    expect(got).toContain('project.json');
    expect(got.some((x) => /^build\//i.test(x))).toBe(false);
    expect(got.some((x) => /^snapshots\//i.test(x))).toBe(false);
  });

  it('leaves Build/ out of the project file', async () => {
    const [, f] = await project();
    const names = Object.keys(unzipSync(packMemory(f)));
    expect(names.some((n) => /(^|\/)project\.json$/.test(n))).toBe(true);
    expect(names.some((n) => /(^|\/)build\//i.test(n))).toBe(false);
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
   * A folder in memory whose `linked/` folder is a link to a folder elsewhere, as the desktop app
   * reads one below the project folder: what is in it is there (exists, and a write goes through
   * the link to the file it leads to) but reads as absent (folder.ts DiskFolder.readBytes).
   */
  class LinkFolder extends MemoryFolder {
    async readBytes(rel: string): Promise<Uint8Array | null> { return rel.startsWith('linked/') ? null : super.readBytes(rel); }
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
});
