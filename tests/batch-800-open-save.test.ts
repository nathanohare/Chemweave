// @vitest-environment jsdom
//
// Chemistry file formats, medium batch 1 (coordinators #800): opening and saving. A molfile whose
// name line starts with "PK" is text, not a ZIP (a ZIP starts PK\x03\x04, or PK\x05\x06 when empty:
// PKWARE's APPNOTE.TXT, 4.3.7 and 4.3.16); a Save As to another .json name writes ChemDoodle JSON and
// the next Save keeps it so; a SMILES typed in Import Structures without Enter is the one placed.

import { describe, it, expect, vi } from 'vitest';

const disk = new Map<string, string>();
let nextSave: { ref: { kind: 'path'; path: string }; name: string } | null = null;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'write_text_file') { disk.set(a.path, a.contents); return; }
    if (cmd === 'file_stamp') return disk.has(a.path) ? { modified: 1, size: disk.get(a.path)!.length } : null;
    throw new Error('unexpected ' + cmd);
  },
}));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  saveFileDialog: async () => nextSave,
  showError: async (m: string) => { throw new Error(m); },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { openReview } from '../src/ui/import-review';
import type { ReadResult } from '../src/recognise/reader';
import type { Checked } from '../src/recognise/check';

function workspace() {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  };
  const host = new Doc();
  return { ws: new Workspace(host, hooks), host };
}

// methane as a V2000 molfile whose name line reads PK11195 (a name that starts like a ZIP)
const MOL = 'PK11195\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';

describe('opening a molfile whose title starts with PK', () => {
  it('opens it as a drawing, not as PowerPoint', async () => {
    const { ws, host } = workspace();
    expect(await ws.openBytes(new TextEncoder().encode(MOL), 'pk.mol')).toBe(true);
    expect(ws.active.mode).toBe('drawing');
    expect(host.atoms.size).toBe(1);
  });
});

describe('Save As to another .json name', () => {
  it('writes ChemDoodle JSON, and the next Save writes ChemDoodle JSON again', async () => {
    const { ws, host } = workspace();
    host.edit('draw', () => host.addAtom(0, 0));
    ws.noteChange();
    const tab = ws.active;
    tab.ref = { kind: 'path', path: '/w/a.json' };
    tab.name = 'a.json';
    tab.ketJson = true;
    nextSave = { ref: { kind: 'path', path: '/w/b.json' }, name: 'b.json' };
    expect(await ws.saveAs(tab)).toBe(true);
    // ChemDoodle JSON has an "m" list of molecules; Ketcher's KET a "root"
    expect(JSON.parse(disk.get('/w/b.json')!)).toHaveProperty('m');
    expect(tab.ketJson).toBeFalsy();
    host.edit('draw', () => host.addAtom(20, 0));
    ws.noteChange();
    expect(await ws.save(tab)).toBe(true);
    expect(JSON.parse(disk.get('/w/b.json')!)).toHaveProperty('m');
  });
});

describe('Import Structures: a SMILES typed without Enter', () => {
  it('is the structure placed', async () => {
    // (jsdom has no canvas or dialog: enough of each for the window to open)
    HTMLCanvasElement.prototype.getContext = (() => ({ putImageData() {} })) as never;
    (globalThis as { ImageData?: unknown }).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const checked = (smiles: string): Checked => {
      const doc = new Doc();
      doc.edit('b', () => doc.addAtom(0, 0));
      return { doc, smiles, problems: [], molblock: null } as Checked;
    };
    const placed: string[] = [];
    const done = new Promise<void>((resolve) => {
      openReview({
        title: 'Import Structures', note: '', tickDoubtful: true,
        found: [{ where: 'p.png', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never }],
        read: async () => ({ kind: 'smiles', smiles: 'C', note: '', ms: 0 }),
        check: async (r: ReadResult) => checked(r.kind === 'smiles' ? r.smiles : '?'),
        typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
        place: (chosen) => { placed.push(...chosen.map((c) => c.checked.smiles ?? '')); resolve(); },
      });
    });
    // the background reading first ("C", methane)
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    const box = document.querySelector<HTMLInputElement>('.import-smiles')!;
    expect(box.value).toBe('C');
    // ethanol typed, no Enter, then Place
    box.value = 'CCO';
    const place = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^Place/.test(b.textContent ?? ''))!;
    place.click();
    await done;
    expect(placed).toEqual(['CCO']);
  });
  it('keeps the window open when a correction typed without Enter can\'t be read', async () => {
    const checked = (smiles: string | null): Checked => {
      const doc = new Doc();
      if (smiles) doc.edit('b', () => doc.addAtom(0, 0));
      return { doc, smiles, problems: [], molblock: null } as Checked;
    };
    const placed: string[] = [];
    openReview({
      title: 'Import Structures', note: '', tickDoubtful: true,
      found: [{ where: 'q.png', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never }],
      read: async () => ({ kind: 'smiles', smiles: 'C', note: '', ms: 0 }),
      check: async (r: ReadResult) => checked(r.kind === 'smiles' && r.smiles !== 'not-a-smiles' ? r.smiles : null),
      typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place: (chosen) => { placed.push(...chosen.map((c) => c.checked.smiles ?? '')); },
    });
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    const box = [...document.querySelectorAll<HTMLInputElement>('.import-smiles')].at(-1)!;
    box.value = 'not-a-smiles';
    const place = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => /^Place/.test(b.textContent ?? '')).at(-1)!;
    place.click();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    // the old reading (methane) is not placed, and the window stays for the person to correct it
    expect(placed).toEqual([]);
    expect(box.isConnected).toBe(true);
  });
  it('keeps the window open when a correction that can\'t be read was checked on leaving the box, before Place (review of PR #1074)', async () => {
    const checked = (smiles: string | null): Checked => {
      const doc = new Doc();
      if (smiles) doc.edit('b', () => doc.addAtom(0, 0));
      return { doc, smiles, problems: [], molblock: null } as Checked;
    };
    const placed: string[] = [];
    openReview({
      title: 'Import Structures', note: '', tickDoubtful: true,
      found: [{ where: 'r.png', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never }],
      read: async () => ({ kind: 'smiles', smiles: 'C', note: '', ms: 0 }),
      check: async (r: ReadResult) => { if (r.kind === 'smiles' && r.smiles === 'bad') throw new Error('Not a SMILES'); return checked(r.kind === 'smiles' ? r.smiles : null); },
      typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place: (chosen) => { placed.push(...chosen.map((c) => c.checked.smiles ?? '')); },
    });
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    const box = [...document.querySelectorAll<HTMLInputElement>('.import-smiles')].at(-1)!;
    // typed, then the box left (its change event), the check done, and only then Place
    box.value = 'bad';
    box.dispatchEvent(new Event('change'));
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    const place = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => /^Place/.test(b.textContent ?? '')).at(-1)!;
    place.click();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    expect(placed).toEqual([]);
    expect(box.isConnected).toBe(true);
  });
  it('places the reading put back while a correction was still being checked, not the correction (review of PR #1074)', async () => {
    const checked = (smiles: string): Checked => {
      const doc = new Doc();
      doc.edit('b', () => doc.addAtom(0, 0));
      return { doc, smiles, problems: [], molblock: null } as Checked;
    };
    let release: () => void = () => undefined;
    const slow = new Promise<void>((r) => { release = r; });
    const placed: string[] = [];
    openReview({
      title: 'Import Structures', note: '', tickDoubtful: true,
      found: [{ where: 's.png', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never }],
      read: async () => ({ kind: 'smiles', smiles: 'C', note: '', ms: 0 }),
      check: async (r: ReadResult) => { const t = r.kind === 'smiles' ? r.smiles : ''; if (t === 'CCO') await slow; return checked(t); },
      typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place: (chosen) => { placed.push(...chosen.map((c) => c.checked.smiles ?? '')); },
    });
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    const box = [...document.querySelectorAll<HTMLInputElement>('.import-smiles')].at(-1)!;
    box.value = 'CCO';
    box.dispatchEvent(new Event('change'));
    // put back before ethanol's check ends
    box.value = 'C';
    box.dispatchEvent(new Event('change'));
    release();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    const place = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => /^Place/.test(b.textContent ?? '')).at(-1)!;
    place.click();
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    expect(placed).toEqual(['C']);
  });
  it('lets a second Place go ahead with the other rows after a correction can\'t be read, and keeps an unticked row out (review of PR #1074)', async () => {
    // (as the real check does: a typed SMILES it can't read comes back as null, and a reading comes back canonical)
    const checked = (smiles: string | null): Checked => {
      const doc = new Doc();
      if (smiles) doc.edit('b', () => doc.addAtom(0, 0));
      return { doc, smiles, problems: [], molblock: null } as Checked;
    };
    const canon = (t: string) => (t === 'OCC' ? 'CCO' : t === 'bad' ? null : t);
    const placed: string[][] = [];
    openReview({
      title: 'Import Structures', note: '', tickDoubtful: true,
      found: ['t1.png', 't2.png', 't3.png'].map((where) => ({ where, pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never })),
      read: async () => ({ kind: 'smiles', smiles: 'C', note: '', ms: 0 }),
      check: async (r: ReadResult) => checked(r.kind === 'smiles' ? canon(r.smiles) : null),
      typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place: (chosen) => { placed.push(chosen.map((c) => c.checked.smiles ?? '')); },
    });
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
    await settle();
    const boxes = [...document.querySelectorAll<HTMLInputElement>('.import-smiles')].slice(-3);
    const ticks = boxes.map((b) => b.closest('.import-row')!.querySelector<HTMLInputElement>('input[type=checkbox]')!);
    // row 1: a correction the engine writes another way, then unticked; row 2: one it can't read
    boxes[0].value = 'OCC';
    boxes[0].dispatchEvent(new Event('change'));
    boxes[1].value = 'bad';
    boxes[1].dispatchEvent(new Event('change'));
    await settle();
    expect(boxes[1].value).toBe('bad');
    ticks[0].checked = false;
    ticks[0].dispatchEvent(new Event('change'));
    const place = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => /^Place/.test(b.textContent ?? '')).at(-1)!;
    place.click();
    await settle();
    expect(placed).toEqual([]);
    place.click();
    await settle();
    expect(placed).toEqual([['C']]);
  });
});
