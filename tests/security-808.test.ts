// @vitest-environment jsdom
//
// Security mediums, coordinators batch #808 (picked up from the other account): values from a file
// written into copied HTML, a link with a space before another program's address, and SI snapshots
// that follow links or grow past what can be made.

import { describe, expect, it, vi, afterEach } from 'vitest';
import type { TableData } from '../src/model';
import { emptyTable } from '../src/table';
import { tableHtml } from '../src/io/table-clip';
import { applyTableTag } from '../src/io/cdxml-table';
import { runsHtml, richToHtml } from '../src/text/html';
import { followLink, setLinkHost } from '../src/ui/links-ui';
import type { FolderEntry } from '../src/si/folder';

afterEach(() => vi.restoreAllMocks());

const HOSTILE = 'red;}</style><img src=x onerror=alert(1)>"';

/** Every style attribute in some HTML, and whether the HTML has an element other than the expected ones. */
function styles(html: string): string[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  expect(doc.querySelector('img, script, style')).toBeNull();
  return [...doc.querySelectorAll('[style]')].map((e) => e.getAttribute('style')!);
}

describe('a table from a file copied as HTML (#808, from #742)', () => {
  it('writes no alignment, fill or size into a style attribute that isn\'t one', () => {
    const t: TableData = emptyTable(1, 2, 10);
    t.rows[0][0] = { runs: [{ text: 'a' }], fill: HOSTILE, align: HOSTILE as never, paras: [{ align: HOSTILE as never }, {}] };
    t.rows[0][1] = { runs: [{ text: 'b\nc' }], paras: [{ align: HOSTILE as never }, {}] };
    t.align = [HOSTILE as never, 'right'];
    t.size = HOSTILE as never;
    for (const s of styles(tableHtml(t))) {
      expect(s).not.toContain('onerror');
      expect(s).not.toMatch(/red;|NaN/);
    }
  });

  it('keeps a table tag\'s alignments and fills only when they are alignments and colors', () => {
    const t = emptyTable(1, 2, 10);
    const lines = { lines: 'grid' as const, head: 0 };
    const out = applyTableTag(t, { v: 1, head: 0, lines: 'grid', align: [HOSTILE, 'left'], fills: [[0, 0, HOSTILE], [0, 1, '#ffcc00']] } as never, lines);
    expect(out.align).toBeUndefined();
    expect(out.rows[0][0].fill).toBeUndefined();
    expect(out.rows[0][1].fill).toBe('#ffcc00');
    expect(applyTableTag(t, { v: 1, head: 0, lines: 'grid', align: ['center', 'right'] } as never, lines).align).toEqual(['center', 'right']);
  });

  it('writes a run\'s colors and a paragraph\'s alignment only when they are ones (the same writer, for text)', () => {
    const html = runsHtml([{ text: 'x', color: HOSTILE, highlight: HOSTILE, underline: true, ucolor: HOSTILE }]);
    for (const s of styles(html)) expect(s).not.toContain('onerror');
    const para = richToHtml({ runs: [{ text: 'a\nb' }], paras: [{ align: HOSTILE as never }, {}] });
    for (const s of styles(para)) expect(s).not.toContain('onerror');
    expect(runsHtml([{ text: 'x', color: '#336699' }])).toContain('color:#336699');
  });
});

describe('a link with spaces or invisible characters before another program\'s address (#808, from #908)', () => {
  it('is not followed, as the same address without them isn\'t', async () => {
    const flash = vi.fn();
    const openHere = vi.fn(async () => true);
    setLinkHost({ goTo: () => false, flash, openHere });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    for (const link of [' ms-msdt:/id x', '\tsearch-ms:query=x', '\u200bms-msdt:/id x', '\u202ems-msdt:x', 'file:ms-msdt:/id x', 'file:ms-msdt%3A/id']) await followLink(link);
    expect(openHere).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledTimes(6);
  });
});

describe('a web link with a space before it (#808)', () => {
  it('still opens as a web page, not refused as another program\'s address', async () => {
    const flash = vi.fn();
    setLinkHost({ goTo: () => false, flash });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await followLink(' https://example.org/');
    expect(flash).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith('https://example.org/', '_blank', 'noopener');
  });
});

describe('a file link (#808, round 2)', () => {
  it('to another program\'s address written as file: is refused with a document folder too', async () => {
    const flash = vi.fn();
    const openHere = vi.fn(async () => true);
    setLinkHost({ goTo: () => false, flash, openHere, folder: () => '/data/Example' } as never);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await followLink('file:ms-msdt:/id x');
    expect(openHere).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledTimes(1);
    ask.mockRestore();
  });

  it('to a file whose name starts with a space and # is a file, not a place in this file', async () => {
    const openHere = vi.fn(async (_p: string) => true);
    const goTo = vi.fn(() => true);
    setLinkHost({ goTo, flash: vi.fn(), openHere } as never);
    await followLink(' #notes.cdxml');
    expect(goTo).not.toHaveBeenCalled();
    expect(openHere).toHaveBeenCalledTimes(1);
  });

  it('to a file whose name starts with a space opens that file, space and all', async () => {
    const openHere = vi.fn(async (_p: string) => true);
    setLinkHost({ goTo: () => false, flash: vi.fn(), openHere } as never);
    await followLink(' notes.txt');
    expect(openHere).toHaveBeenCalledTimes(1);
    expect(openHere.mock.calls[0][0]).toMatch(/(^|[\\/]) notes\.txt$/);
  });
});

describe('the Trash window (#808, round 2)', () => {
  it('lists no link in the trash, to a folder elsewhere', async () => {
    const { listTrash } = await import('../src/si/trash');
    const read: string[] = [];
    const folder = {
      where: '/data/Example SI',
      entries: async (rel: string) => (rel === 'trash' ? [{ name: 'away', folder: true, link: true }, { name: '2026-01-01-a', folder: true }] : []),
      readText: async (rel: string) => { read.push(rel); return JSON.stringify({ name: 'x' }); },
      readBytes: async () => null,
      exists: async () => true,
    };
    const list = await listTrash({ readOnly: false, folder } as never);
    expect(read.some((r) => r.includes('away'))).toBe(false);
    expect(list.length).toBe(1);
  });

  it('lists nothing when the trash folder itself is a link to a folder elsewhere', async () => {
    const { listTrash } = await import('../src/si/trash');
    const read: string[] = [];
    const folder = {
      where: '/data/Example SI',
      entries: async (rel: string) => (rel === '' ? [{ name: 'trash', folder: true, link: true }] : rel === 'trash' ? [{ name: '2026-01-01-a', folder: true }] : []),
      readText: async (rel: string) => { read.push(rel); return JSON.stringify({ name: 'x' }); },
      readBytes: async () => null,
      exists: async () => true,
    };
    expect(await listTrash({ readOnly: false, folder } as never)).toEqual([]);
    expect(read).toEqual([]);
  });
});

describe('a fill color with a slash (#808, round 2)', () => {
  it('is a color, as CSS writes one with an opacity', async () => {
    const { safeColor } = await import('../src/render/css-string');
    expect(safeColor('rgb(255 0 0 / 50%)')).toBe('rgb(255 0 0 / 50%)');
    expect(safeColor('hsl(120 50% 50% / 0.5)')).toBe('hsl(120 50% 50% / 0.5)');
    expect(safeColor('rgb(1 2 3 / 4)"><x')).toBeNull();
  });
});

describe('a pen\'s swatch in the table borders menu (#808)', () => {
  it('draws only a color that is one', async () => {
    const { penSwatch } = await import('../src/ui/doc-tables-ui');
    const svg = penSwatch({ style: 'single', w: 1, color: '"/><img src=x onerror=alert(1)>' } as never);
    expect(svg).not.toContain('onerror');
    expect(svg).toContain('stroke="#000000"');
  });
});

describe('Save Snapshot (#808, from #585)', () => {
  /** A project folder of listed entries, read as one byte each unless sized. */
  function project(tree: Record<string, FolderEntry[]>) {
    const written = new Map<string, Uint8Array>();
    const read: string[] = [];
    const folder = {
      where: '/data/Example SI',
      entries: async (rel: string) => tree[rel] ?? [],
      readBytes: async (rel: string) => { read.push(rel); return new Uint8Array(1); },
      exists: async (rel: string) => written.has(rel),
      writeBytes: async (rel: string, b: Uint8Array) => { written.set(rel, b); },
    };
    return { p: { readOnly: false, folder } as never, written, read };
  }

  it('leaves out links to files and folders elsewhere, as packing does', async () => {
    const { snapshotFiles } = await import('../src/si/snapshot');
    const { p } = project({
      '': [{ name: 'project.json', folder: false }, { name: 'data', folder: true, link: true }, { name: 'notes.txt', folder: false, link: true }, { name: 'sections', folder: true }],
      sections: [{ name: 'a.md', folder: false }],
      data: [{ name: 'outside.txt', folder: false }],
    });
    expect(await snapshotFiles(p)).toEqual(['project.json', 'sections/a.md']);
  });

  it('leaves out a portable copy\'s data folder, the AI keys and Office owner files, as packing does', async () => {
    const { snapshotFiles } = await import('../src/si/snapshot');
    const { p } = project({
      '': [{ name: 'project.json', folder: false }, { name: 'Chemweave Data', folder: true, appData: true }, { name: 'AI-Keys.json.bak', folder: false }, { name: '~$report.docx', folder: false }],
      'Chemweave Data': [{ name: 'settings.json', folder: false }],
    });
    expect(await snapshotFiles(p)).toEqual(['project.json']);
  });

  it('leaves out a name with a backslash that would be read through a link, and keeps a file of the live link\'s name outside a data folder', async () => {
    const { snapshotFiles } = await import('../src/si/snapshot');
    const { p } = project({
      '': [{ name: 'project.json', folder: false }, { name: 'external', folder: true, link: true }, { name: 'external\\notes.txt', folder: false }, { name: 'live-link.json', folder: false }],
      external: [{ name: 'notes.txt', folder: false }],
    });
    expect(await snapshotFiles(p)).toEqual(['live-link.json', 'project.json']);
  });

  it('holds no more entries than a zip without ZIP64 can count', async () => {
    const { SNAPSHOT_MAX_FILES } = await import('../src/si/snapshot');
    expect(SNAPSHOT_MAX_FILES).toBeLessThanOrEqual(65_535);
  });

  it('is refused, before anything is read, for a project past the size it can be made at', async () => {
    const { saveSnapshot, SNAPSHOT_MAX_BYTES } = await import('../src/si/snapshot');
    const { p, written, read } = project({ '': [{ name: 'project.json', folder: false }, { name: 'raw.dat', folder: false, size: SNAPSHOT_MAX_BYTES + 1 }] });
    await expect(saveSnapshot(p, 'x')).rejects.toThrow(/too large for a snapshot/);
    expect(read).toEqual([]);
    expect(written.size).toBe(0);
  });

  it('is refused for a project of more files than a project file may hold', async () => {
    const { saveSnapshot, SNAPSHOT_MAX_FILES } = await import('../src/si/snapshot');
    const many = Array.from({ length: SNAPSHOT_MAX_FILES + 1 }, (_, i): FolderEntry => ({ name: `f${i}.txt`, folder: false, size: 1 }));
    const { p, written, read } = project({ '': many });
    await expect(saveSnapshot(p, 'x')).rejects.toThrow(/too large for a snapshot/);
    expect(read).toEqual([]);
    expect(written.size).toBe(0);
  });
});

describe('a project folder on disk (#808, round 2)', () => {
  // (the link test itself is the Rust one, folders.rs through_link: here, that every read asks it)
  it('reads every file through the project-aware read, and a file reached through a link reads as not there', async () => {
    const { DiskFolder } = await import('../src/si/folder');
    const calls: [string, Record<string, unknown>][] = [];
    const invoke = async (cmd: string, args: Record<string, unknown>) => {
      calls.push([cmd, args]);
      if (cmd === 'path_exists') return true;
      if (cmd === 'si_list_dir') return [{ name: 'own.cdxml', folder: false }, { name: 'away.cdxml', folder: false, link: true }];
      if (cmd === 'si_read_file') {
        if (String(args.path).includes('away')) throw new Error(`${String(args.path)} is reached through a link to another place, so it isn't read as part of the project (through a link).`);
        return new Uint8Array([1]).buffer;
      }
      throw new Error(cmd);
    };
    const folder = new DiskFolder('/data/Example SI', invoke as never);
    // (every entry is listed, links too: emptiness and taken names go by all of them)
    expect((await folder.entries('editor')).map((e) => e.name)).toEqual(['away.cdxml', 'own.cdxml']);
    expect(await folder.readBytes('editor/own.cdxml')).toEqual(new Uint8Array([1]));
    expect(await folder.readBytes('editor/away.cdxml')).toBeNull();
    expect(calls.filter(([c]) => c === 'si_read_file').every(([, a]) => a.root === '/data/Example SI')).toBe(true);
    expect(calls.some(([c]) => c === 'read_binary_file')).toBe(false);
  });
});
