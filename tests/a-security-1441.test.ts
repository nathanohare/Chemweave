// @vitest-environment jsdom
//
// Colors written in a way CSS doesn't take, read alike by every reader, and a link's two ends
// trimmed alike.

import { describe, expect, it } from 'vitest';
import { allowedLink } from '../src/text/own-copy';
import { isCssColor } from '../src/render/css-color';
import { blankEnd } from '../src/text/invisible';
import { parseColor, readColor } from '../src/render/vector';
import { hex6 } from '../src/io/ooxml';
import { htmlToRich } from '../src/text/html';
import { previewBackground } from '../src/cli/tool-args';
import type { Picture } from '../src/render/picture';
import { itemsToSvg } from '../src/render/svg';
import { runMarks } from '../src/io/cdxml-more';
import { DiskFolder, MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';

// CSS Color Module Level 4, §5.1 "The RGB functions": rgb() is written with spaces between its
// three parts (the modern syntax) or with commas between all of them (the legacy syntax), never
// with the two mixed; and a number has digits after its point when it has a point (CSS Syntax
// Module Level 3, §4.3.12 "Consume a number"). So "rgb(1, 2 3)" and "rgb(1.  2 3)" are no colors,
// and "rgb(200 0 0)" and "rgb(200, 0, 0)" are both #c80000 (200 = 0xc8).
const DAMAGED = ['rgb(1, 2 3)', 'rgb(1.  2 3)', 'rgb(1 2, 3)'];

describe('a color written in a way CSS does not take', () => {
  it('is no color to the vector picture writers (black, as any unknown color)', () => {
    for (const c of DAMAGED) {
      expect(readColor(c)).toBeNull();
      expect(parseColor(c)).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    }
    expect(readColor('rgb(200 0 0)')).toEqual({ r: 200, g: 0, b: 0, a: 1 });
    expect(readColor('rgb(200, 0, 0, 0.5)')).toEqual({ r: 200, g: 0, b: 0, a: 0.5 });
  });

  it('is black in an Office file, and a well-written one keeps its color', () => {
    for (const c of DAMAGED) expect(hex6(c)).toBe('000000');
    expect(hex6('rgb(200 0 0)')).toBe('C80000');
    expect(hex6('rgb(200, 0, 0)')).toBe('C80000');
    // (as before: a name of no color is black, and rgb(999, 0, 0) is red, as CSS clamps a part)
    expect(hex6('constructor')).toBe('000000');
    expect(hex6('rgb(999, 0, 0)')).toBe('FF0000');
  });

  it('gives pasted text no color, and a well-written one keeps its color', () => {
    const colorOf = (css: string): unknown => {
      const t = htmlToRich(`<p><span style="color: ${css}">x</span></p>`);
      return JSON.stringify(t).match(/"color":"([^"]*)"/)?.[1];
    };
    for (const c of DAMAGED) expect(colorOf(c)).toBeUndefined();
    expect(colorOf('rgb(200 0 0)')).toBe('#c80000');
    expect(colorOf('rgb(200, 0, 0)')).toBe('#c80000');
  });

  it('is no color name when a letter in it only turns into the right one in lower case', () => {
    // (U+212A KELVIN SIGN is k in lower case by Unicode's CaseFolding.txt; CSS matches names by
    // ASCII letters only, CSS Syntax Module Level 3 §2.2 and CSS Values 4 §2 "ASCII case-insensitive")
    for (const c of ['blac\u212a', 'pin\u212a']) {
      expect(isCssColor(c)).toBe(false);
      expect(readColor(c)).toBeNull();
    }
    expect(isCssColor('PINK')).toBe(true);
    expect(readColor('PINK')).toEqual({ r: 255, g: 192, b: 203, a: 1 });
  });

  it('leaves pasted text the color it was in, as CSS leaves out a value it cannot read', () => {
    const color = (inner: string) => htmlToRich(`<p><span style="color: #c80000">a<span style="color: ${inner}">x</span></span></p>`)!.runs.find((r) => r.text.includes('x'))!.color;
    for (const c of [...DAMAGED, 'nonsense']) expect(color(c), c).toBe('#c80000');
    // (black, and the system's text color as Word writes it, are read: the text is black again)
    for (const c of ['black', '#000', 'windowtext']) expect(color(c), c).toBeUndefined();
  });

  it('is not read as a light color when choosing what a preview picture is put on', () => {
    // (a drawing all in near-white is put on dark; one in a color that can't be read, on white)
    const picture = (fill: string) => ({ box: { x1: 0, y1: 0, x2: 10, y2: 10 }, items: [{ kind: 'path', segs: [], fill }] }) as unknown as Picture;
    expect(previewBackground(picture('rgb(250 250 250)'))).toBe('#202020');
    expect(previewBackground(picture('rgb(250, 250 250)'))).toBe('white');
  });
});

describe('the other color readers', () => {
  const svg = (fill: string): string => itemsToSvg([{ kind: 'path', segs: [{ k: 'M', x: 0, y: 0 }, { k: 'L', x: 1, y: 1 }], fill }], { x1: 0, y1: 0, x2: 1, y2: 1 });
  it('writes an SVG color that only newer readers take as a plain color, and an unreadable one as black', () => {
    // (CSS Color 4 §7: hsl(120, 100%, 25%) is rgb(0, 127.5, 0); §5.2: #ff000080 is red, 0x80 of 255 opaque)
    expect(svg('hsl(120, 100%, 25%)')).toContain('fill="#008000"');
    expect(svg('#ff000080')).toContain('fill="#ff0000" fill-opacity="0.5"');
    expect(svg('#ff0000zzz')).toContain('fill="#000000"');
    // (as written: what every SVG reader takes, and a color that depends on where it is shown)
    // (U+212A KELVIN SIGN is no k)
    expect(svg('blac\u212a')).toContain('fill="#000000"');
    for (const c of ['navy', '#1a2b3c', '#abc', 'currentcolor']) expect(svg(c)).toContain(`fill="${c}"`);
  });

  it('gives a color with something after it no color in an Office file', () => {
    expect(hex6('#ff0000zzz')).toBe('000000');
    expect(hex6('#ff0000')).toBe('FF0000');
    expect(hex6('ff0000')).toBe('FF0000');
    expect(hex6('#ff000080')).toBe('FF0000');
  });

  it("reads a highlight in a drawing as CSS does, with Word's own names kept", () => {
    const of = (highlight: string): unknown => runMarks([{ text: 'x', highlight }])[0]?.[2];
    expect(of('rgb(200 0 0)')).toBe('#c80000');
    expect(of('rgb(1, 2 3)')).toBeUndefined();
    // (Word's highlight "green" is #00FF00, ECMA-376 Part 1 §17.18.40 ST_HighlightColor; CSS's is #008000)
    expect(of('green')).toBe('#00ff00');
    expect(of('darkyellow')).toBe('#808000');
    expect(of('orange')).toBe('#ffa500');
    for (const c of ['transparent', 'constructor']) expect(of(c)).toBeUndefined();
  });
});

describe('a pasted style marked !important', () => {
  it('keeps its color and its other formatting', () => {
    const run = (css: string) => htmlToRich(`<p><span style="${css}">x</span></p>`, { keepFonts: true })!.runs.find((r) => r.text === 'x')!;
    for (const c of ['rgb(255, 0, 0) !important', 'rgb(255 0 0)!important', '#ff0000 ! IMPORTANT', 'red !important']) expect(run(`color: ${c}`).color).toBe('#ff0000');
    expect(run('font-weight: bold !important; font-size: 14pt !important')).toMatchObject({ bold: true, size: 14 });
  });
});

describe('a project file that is a link', () => {
  const root = '/data/Example SI';

  it('is named to both save commands as a file of the project, so they can refuse it', async () => {
    const calls: { cmd: string; path: string; root: string }[] = [];
    const invoke = async (cmd: string, args: Record<string, string>, opts?: { headers: Record<string, string> }) => {
      if (cmd === 'write_text_file') calls.push({ cmd, path: args.path, root: args.root });
      if (cmd === 'write_binary_file') calls.push({ cmd, path: decodeURIComponent(opts!.headers.path), root: decodeURIComponent(opts!.headers.root) });
    };
    const folder = new DiskFolder(root, invoke as never);
    await folder.writeText('notes/a.txt', 'x');
    await folder.writeBytes('notes/b.bin', new Uint8Array([1]));
    expect(calls).toEqual([
      { cmd: 'write_text_file', path: `${root}/notes/a.txt`, root },
      { cmd: 'write_binary_file', path: `${root}/notes/b.bin`, root },
    ]);
  });

  it('refused, leaves the step with its other changes only, and Undo puts those back', async () => {
    class Linked extends MemoryFolder {
      async readOrLink(rel: string): Promise<Uint8Array | null | 'link'> { return rel === 'notes/linked.txt' ? 'link' : this.readBytes(rel); }
      async writeText(rel: string, text: string): Promise<void> {
        if (rel === 'notes/linked.txt') throw new Error('is a link to another file');
        return super.writeText(rel, text);
      }
    }
    const inner = new Linked();
    await inner.writeText('notes/own.txt', 'before');
    const j = new JournalFolder(inner);
    await expect(j.step('Edit Notes', async () => {
      await j.writeText('notes/own.txt', 'after');
      await j.writeText('notes/linked.txt', 'new');
    })).rejects.toThrow('is a link to another file');
    expect(j.history(false)).toBe('Edit Notes');
    expect(await j.undo()).toBe('Edit Notes');
    expect(await inner.readText('notes/own.txt')).toBe('before');
    // (a step of nothing but the refused write is no step)
    await expect(j.step('Edit Link', () => j.writeText('notes/linked.txt', 'new'))).rejects.toThrow('is a link to another file');
    expect(j.history(false)).toBeNull();
  });
});

describe("a link's end", () => {
  // (U+E0020 TAG SPACE is a Default_Ignorable_Code_Point, Unicode's DerivedCoreProperties.txt,
  // and two UTF-16 units long)
  it('is trimmed of an invisible character beyond U+FFFF, as its start is', () => {
    expect(blankEnd('x\u{E0020}')).toBe(1);
    expect(blankEnd('x\u{E0020}\u200b \u{E007F}')).toBe(1);
    expect(blankEnd('x\u{1F600}')).toBe(3);
    expect(blankEnd('\u{E0020}')).toBe(0);
    // (a lone surrogate at the end is no character of the set, and stays)
    expect(blankEnd('x\udb40')).toBe(2);
    expect(allowedLink('javascript:x\u{E0020}')).toBe(false);
    expect(allowedLink('\u{E0020}https://example.org/\u{E0020}')).toBe(true);
  });
});
