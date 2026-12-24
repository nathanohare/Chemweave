// @vitest-environment jsdom
// Something typed on the SI page that another program changed too: whose version stays is asked.
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { ChangedOutsideError, SiProject } from '../src/si/project';
import { SiMode } from '../src/ui/si-mode';
import { SiRichBox } from '../src/ui/si-rich';

const proto = HTMLDialogElement.prototype as { showModal?: () => void; close?: () => void };
proto.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
proto.close ??= function (this: HTMLDialogElement) { this.open = false; };
afterEach(() => document.body.replaceChildren());

const settled = (): Promise<void> => new Promise((r) => { setTimeout(r, 5); });
async function press(label: string): Promise<void> {
  // (a "careful" button isn't pressed by the second click of a double-click)
  await new Promise((r) => { setTimeout(r, 600); });
  [...document.querySelectorAll('dialog button')].find((b) => b.textContent === label)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  await settled();
}

/** A section's text open in a box, changed by another program and typed in here. */
async function typedOver() {
  const disk = new MemoryFolder('Example'), p = await SiProject.create(new JournalFolder(disk), 'Example'), s = await p.addSection('text', 'Notes'), file = `${s.folder}/content.txt`;
  await p.writeSectionText(s, 'As it was.');
  let drawn = 0;
  const m = Object.create(SiMode.prototype) as SiMode;
  Object.defineProperty(m, 'project', { value: p });
  Object.assign(m, { kept: () => ({ stale: false }), refresh: () => { drawn++; } });
  let saving: Promise<void> = Promise.resolve();
  const box: SiRichBox = new SiRichBox('As it was.', { label: (r) => r, changed: (v, knew) => {
    saving = p.writeSectionText(s, v, knew).catch((e: unknown) => { (m as unknown as { whoseBox(p: SiProject, e: unknown, b: SiRichBox): void }).whoseBox(p, e as ChangedOutsideError, box); });
  } }, true);
  document.body.append(box.el);
  await disk.writeText(file, 'Theirs.');
  box.el.textContent = 'Mine.';
  box.commit(); await saving;
  return { box, text: () => disk.readText(file), drawn: () => drawn, again: async () => { box.commit(); await saving; } };
}

describe('a text typed here that another program changed too', () => {
  it('is saved with Keep Mine', async () => {
    const t = await typedOver();
    expect(await t.text()).toBe('Theirs.');
    await press('Keep Mine'); await settled();
    expect([await t.text(), document.querySelector('dialog')]).toEqual(['Mine.', null]);
  });
  it('is given up with Use the Other Version, and the page is drawn again', async () => {
    const t = await typedOver();
    await press('Use the Other Version'); await t.again();
    expect([await t.text(), t.drawn(), document.querySelector('dialog')]).toEqual(['Theirs.', 1, null]);
  });
  it('stays in its box with Cancel, and is asked about again', async () => {
    const t = await typedOver();
    await press('Cancel');
    expect([await t.text(), t.box.text, t.drawn()]).toEqual(['Theirs.', 'Mine.', 0]);
    await t.again();
    expect(await t.text()).toBe('Theirs.');
    expect(document.querySelector('dialog')).not.toBeNull();
    await press('Keep Mine'); await settled();
    expect(await t.text()).toBe('Mine.');
  });
});

/** The SI page itself. */
function page(): SiMode {
  document.body.innerHTML = '<div id="work"></div>';
  localStorage.setItem('si.livePreview', 'off');
  const host: Record<string, unknown> = { contentsOf: () => null, pictureOf: () => '', analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null };
  return new SiMode(new Proxy(host, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
}

describe('a figure pasted in a text that another program changed', () => {
  it('is saved with the text by Keep Mine, also after Cancel', async () => {
    const disk = new MemoryFolder('Example'), p = await SiProject.create(new JournalFolder(disk), 'Example'), s = await p.addSection('text', 'Notes'), file = `${s.folder}/content.txt`;
    await disk.writeBytes(`${s.folder}/figures/a.png`, new Uint8Array([1, 2, 3]));
    await p.setFigureEntry(s, 'f-1', { file: 'figures/a.png' });
    await p.writeSectionText(s, '!figure{f-1}');
    const m = page() as unknown as { show(d: unknown): void; pasteCopies(...a: unknown[]): void };
    m.show({ id: 1, mode: 'si', name: 'x', si: p, sheetState: { pick: { kind: 'project' } } });
    const box: SiRichBox = new SiRichBox('!figure{f-1}\n!figure{f-2}', { label: (r) => r, changed: () => { throw new Error('the text alone'); } }, true);
    document.body.append(box.el);
    await disk.writeText(file, 'Theirs.');
    m.pasteCopies(s, '!figure{f-1}\n!figure{f-2}', [{ from: 'f-1', id: 'f-2', caption: '' }], new Set(), () => box, ['!figure{f-1}']);
    await press('Cancel');
    expect(await disk.readText(file)).toBe('Theirs.');
    box.commit(); await settled();
    await press('Keep Mine'); await press('');
    expect([await disk.readText(file), Object.keys(s.data.figures as object)]).toEqual(['!figure{f-1}\n!figure{f-2}', ['f-1', 'f-2']]);
  });
});

describe('a box of the page with the keys in it', () => {
  it('shows a value that changed meanwhile when it was only clicked in, and keeps what was typed', async () => {
    const p = await SiProject.create(new JournalFolder(new MemoryFolder('Example')), 'Example');
    p.settings.title = 'Before'; await p.saveSettings();
    const m = page();
    const draw = async (): Promise<void> => { (m as unknown as { shownKey: string }).shownKey = ''; m.refresh(); await new Promise((r) => { setTimeout(r, 100); }); };
    const box = (): HTMLInputElement => document.querySelector('.si-page input[aria-label="Title"]')!;
    m.show({ id: 1, mode: 'si', name: 'x', si: p, sheetState: { pick: { kind: 'project' } } } as never);
    await draw();
    box().focus();
    p.settings.title = 'Theirs'; await draw();
    expect([box().value, document.activeElement === box()]).toEqual(['Theirs', true]);
    box().value = 'Typed'; await draw();
    expect(box().value).toBe('Typed');
  });
});
