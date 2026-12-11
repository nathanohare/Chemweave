// @vitest-environment jsdom
// Import Structures: typing more while a correction is being checked (outside review of #802's PR).
// SMILES of textbook molecules: ethane CC, ethanol CCO (OpenSMILES specification).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { openReview } from '../src/ui/import-review';
import type { ReadResult } from '../src/recognise/reader';
import type { Checked } from '../src/recognise/check';

describe('Import Structures: typing more while a correction is checked', () => {
  it('keeps the newer typing in the box and places it', async () => {
    HTMLCanvasElement.prototype.getContext = (() => ({ putImageData() {} })) as never;
    (globalThis as { ImageData?: unknown }).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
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
      check: async (r: ReadResult) => { const s = r.kind === 'smiles' ? r.smiles : '?'; if (s === 'CC') await slow; return checked(s); },
      typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place: (chosen) => { placed.push(...chosen.map((c) => c.checked.smiles ?? '')); },
    });
    const ticks = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
    await ticks();
    const box = [...document.querySelectorAll<HTMLInputElement>('.import-smiles')].at(-1)!;
    // ethane typed and Enter pressed: its check is slow
    box.value = 'CC';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    // ethanol typed on while it is checked
    box.value = 'CCO';
    release();
    await ticks();
    expect(box.value).toBe('CCO');
    const place = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => /^Place/.test(b.textContent ?? '')).at(-1)!;
    place.click();
    await ticks();
    expect(placed).toEqual(['CCO']);
  });
  it('keeps typing made while the picture is still being read', async () => {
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
      found: [{ where: 't.png', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never }],
      read: async () => { await slow; return { kind: 'smiles', smiles: 'C', note: '', ms: 0 }; },
      check: async (r: ReadResult) => checked(r.kind === 'smiles' ? r.smiles : '?'),
      typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place: (chosen) => { placed.push(...chosen.map((c) => c.checked.smiles ?? '')); },
    });
    const ticks = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
    await ticks();
    const box = [...document.querySelectorAll<HTMLInputElement>('.import-smiles')].at(-1)!;
    box.value = 'CCO';
    release();
    await ticks();
    expect(box.value).toBe('CCO');
    const place = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => /^Place/.test(b.textContent ?? '')).at(-1)!;
    place.click();
    await ticks();
    expect(placed).toEqual(['CCO']);
  });
  it('places what the box says after typing done while Place waited for a check', async () => {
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
      found: [{ where: 'u.png', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never }],
      read: async () => ({ kind: 'smiles', smiles: 'C', note: '', ms: 0 }),
      check: async (r: ReadResult) => { const s = r.kind === 'smiles' ? r.smiles : '?'; if (s === 'CC') await slow; return checked(s); },
      typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place: (chosen) => { placed.push(...chosen.map((c) => c.checked.smiles ?? '')); },
    });
    const ticks = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
    await ticks();
    const box = [...document.querySelectorAll<HTMLInputElement>('.import-smiles')].at(-1)!;
    box.value = 'CC';
    const place = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => /^Place/.test(b.textContent ?? '')).at(-1)!;
    place.click();
    await ticks();
    box.value = 'CCO';
    release();
    await ticks();
    expect(placed).toEqual(['CCO']);
  });
});
