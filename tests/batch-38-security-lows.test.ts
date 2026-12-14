// Security lows, coordinators #1193 ([C] batch 38): colors from files, links and a linked trash folder.
import { describe, expect, it } from 'vitest';
import type { TableData } from '../src/model';
import { emptyTable } from '../src/table';
import * as css from '../src/render/css-string';
import * as shapeStyles from '../src/ui/shape-styles';
import * as ownCopy from '../src/text/own-copy';
import * as links from '../src/links';
import * as cdxmlTable from '../src/io/cdxml-table';

describe('colors: CSS angles and signs are colors, and the Shape Styles swatches take only colors', () => {
  // (CSS Color 4 §7: an hsl() hue is an angle, with deg, grad, rad or turn, and may be negative)
  it('reads an hsl() hue with an angle unit or a sign as a color', () => {
    expect(css.safeColor('hsl(-120deg 50% 50%)')).toBe('hsl(-120deg 50% 50%)');
    expect(css.safeColor('hsl(0.5turn, 50%, 50%)')).toBe('hsl(0.5turn, 50%, 50%)');
    expect(css.safeColor('hsl(+1.2rad 40% 40% / 0.5)')).toBe('hsl(+1.2rad 40% 40% / 0.5)');
    expect(css.safeColor('rgb(1 2 3);background:url(x)')).toBeNull();
    expect(css.safeColor('hsl(10deg url(x))')).toBeNull();
  });

  it('reads a long run of digits at once', () => {
    const t0 = performance.now();
    expect(css.safeColor('rgb(' + '1'.repeat(3000) + 'x)')).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  // (a deck's accent read from a file, with a ';' that would add a rule to the swatch's style)
  it('writes no rule but colors into a swatch, whatever the deck\'s colors', () => {
    const style = shapeStyles.swatchCss('fill', 'red;background-image:url(https://example.com/x)');
    expect(style).not.toContain('url(');
    expect(style).not.toContain('example.com');
    expect(shapeStyles.swatchCss('fill', '#2f6fb0')).toContain('#2f6fb0');
  });
});

describe('links: an invisible character before a scheme, and a file name starting with a space', () => {
  it('reads a link with a zero-width space or other format character before javascript: as that scheme', () => {
    expect(ownCopy.allowedLink('​javascript:alert(1)')).toBe(false);
    expect(ownCopy.allowedLink('﻿data:text/html,x')).toBe(false);
    expect(ownCopy.allowedLink('​https://example.com')).toBe(true);
    expect(ownCopy.allowedLink('notes/a.pdf')).toBe(true);
  });

  it('keeps a typed leading space in a file link', () => {
    expect(links.normalizeLink(' report.pdf', 'file')).toBe(' report.pdf');
    expect(links.normalizeLink('report.pdf  ', 'file')).toBe('report.pdf');
    expect(links.normalizeLink('   ', 'file')).toBeNull();
  });
});

describe('files: a table style from a drawing is a short name, and a trash folder linked elsewhere in another case', () => {
  it('drops a table style longer than a name from a ChemDraw table tag', () => {
    const t: TableData = emptyTable(2, 2, 10);
    const long = cdxmlTable.applyTableTag(t, { v: 1, head: 0, lines: 'none', style: 'x'.repeat(100000) } as never, { lines: 'none', head: 0 });
    expect(long.style).toBeUndefined();
    const named = cdxmlTable.applyTableTag(t, { v: 1, head: 0, lines: 'none', style: 'Medium Style 2' } as never, { lines: 'none', head: 0 });
    expect(named.style).toBe('Medium Style 2');
  });

  it('lists nothing when a link named Trash stands for the trash folder', async () => {
    const { listTrash } = await import('../src/si/trash');
    const read: string[] = [];
    const folder = {
      where: '/data/Example SI',
      entries: async (rel: string) => (rel === '' ? [{ name: 'Trash', folder: true, link: true }] : rel === 'trash' ? [{ name: '2026-01-01-a', folder: true }] : []),
      readText: async (rel: string) => { read.push(rel); return JSON.stringify({ name: 'x' }); },
      readBytes: async () => null,
      exists: async () => true,
    };
    expect(await listTrash({ readOnly: false, folder } as never)).toEqual([]);
    expect(read).toEqual([]);
  });
});
