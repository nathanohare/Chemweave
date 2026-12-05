// @vitest-environment jsdom
//
// The SI tab's page (src/ui/si-mode.ts) as a person uses it: typing in a compound's fields, moving
// between tabs and projects, the tree's keys and drops, and what is saved when. Each of these was
// a fault found in review; the tests say how it should behave.
import { beforeEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf, type Json } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { SiMode } from '../src/ui/si-mode';
import { SiRichBox } from '../src/ui/si-rich';
import { cleanPastedHtml, hasFormatting } from '../src/ui/si-paste-html';
import { ALL_FIELDS } from '../src/si/fields';

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
function exampleFolder(name: string, slowMs = 0): MemoryFolder {
  const f = new MemoryFolder(name);
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n !== 'README.md') f.files.set(relative(FIXTURE, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(FIXTURE);
  if (slowMs) {
    // (a slow disk: each write lands later, the earlier-started ones latest, as unordered saves would cross)
    const write = f.writeText.bind(f);
    let n = 0;
    f.writeText = async (rel, text) => { const wait = Math.max(0, slowMs - 10 * n++); await tick(wait); await write(rel, text); };
  }
  return f;
}
async function openProject(name = 'Example', opts: { readOnly?: boolean; slowMs?: number } = {}) {
  const f = exampleFolder(name, opts.slowMs);
  const j = new JournalFolder(f);
  const p = await SiProject.open(j, { readOnly: opts.readOnly });
  return { f, j, p };
}
const flashes: string[] = [];
function makeMode(over: Record<string, unknown> = {}): SiMode {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Record<string, unknown> = {
    flash: (m: string) => { flashes.push(m); }, hint: () => {}, changed: () => {},
    contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null),
    sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
    ...over,
  };
  const host = new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) });
  return new SiMode(host as never);
}
interface FakeTab { id: number; mode: string; name: string; si: SiProject; sheetState: unknown }
const tabOf = (p: SiProject, id = 1): FakeTab => ({ id, mode: 'si', name: p.title, si: p, sheetState: null });
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const show = (mode: SiMode, tab: FakeTab): void => mode.show(tab as never);
const compoundJson = (f: MemoryFolder, c: { folder: string }): string => new TextDecoder().decode(f.files.get(c.folder + '/compound.json')!);
const partInputs = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.si-page .si-parts input')];

beforeEach(() => { flashes.length = 0; });

describe('typing on a compound page', () => {
  it('saving one field leaves the others, the keys and what is half typed where they are', async () => {
    const { p, f } = await openProject();
    const mode = makeMode();
    const tab = tabOf(p);
    const c = p.compounds[0];
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    show(mode, tab);
    await tick(50);
    const [a, b] = partInputs();
    a.value = 'changed A';
    a.dispatchEvent(new Event('change', { bubbles: true }));
    b.focus();
    b.value = 'half typed B';
    b.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(50);
    expect(compoundJson(f, c)).toContain('changed A');
    expect(b.isConnected).toBe(true);
    expect(document.activeElement).toBe(b);
    expect(b.value).toBe('half typed B');
    // and B is saved by itself once typing stops
    await tick(800);
    expect(compoundJson(f, c)).toContain('half typed B');
    expect(b.isConnected).toBe(true);
  });

  it('a text box is still there after its text was saved', async () => {
    const { p } = await openProject();
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: p.compounds[0].id } };
    show(mode, tab);
    await tick(50);
    const box = document.querySelector<HTMLElement>('.si-page .si-rich')!;
    box.focus();
    box.append(document.createTextNode(' more'));
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(900);
    expect(box.isConnected).toBe(true);
  });

  it('the header follows a changed name in place', async () => {
    const { p } = await openProject();
    const mode = makeMode();
    const tab = tabOf(p);
    const c = p.compounds[0];
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    show(mode, tab);
    await tick(50);
    const name = document.querySelector<HTMLInputElement>('.si-page .si-field[data-key="name"] input')!;
    name.value = 'A New Name';
    name.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(50);
    expect(name.isConnected).toBe(true);
    expect(document.querySelector('.si-cpd-name')!.textContent).toBe('A New Name');
    expect(document.querySelector('.si-tree .si-row.on')!.textContent).toContain('A New Name');
  });
});

describe('what is typed is saved when the tab, or the window, goes', () => {
  it('an input that still has the keys is saved to its own project on a tab switch', async () => {
    const A = await openProject('A');
    const B = await openProject('B');
    const mode = makeMode();
    const tab = tabOf(A.p);
    const c = A.p.compounds[0];
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    show(mode, tab);
    await tick(30);
    const input = partInputs()[0];
    input.focus();
    input.value = 'TYPED-NOT-LEFT';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    show(mode, tabOf(B.p, 2));
    await mode.saved(A.p);
    expect(compoundJson(A.f, c)).toContain('TYPED-NOT-LEFT');
    expect(compoundJson(B.f, B.p.compound(c.id))).not.toContain('TYPED-NOT-LEFT');
  });

  it('saved() is done only when the writes have landed, in the order they were made', async () => {
    const { p, f } = await openProject('slow', { slowMs: 60 });
    const mode = makeMode();
    const tab = tabOf(p);
    const c = p.compounds[0];
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    show(mode, tab);
    await tick(30);
    const [a, b] = partInputs();
    a.value = 'FIRST';
    a.dispatchEvent(new Event('change', { bubbles: true }));
    b.value = 'SECOND';
    b.dispatchEvent(new Event('change', { bubbles: true }));
    await mode.saved();
    const text = compoundJson(f, c);
    expect(text).toContain('FIRST');
    expect(text).toContain('SECOND');
  });

  it('Undo waits for what is being typed and takes back one step at a time', async () => {
    const { p, f, j } = await openProject();
    const mode = makeMode();
    const tab = tabOf(p);
    const c = p.compounds[0];
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    show(mode, tab);
    await tick(30);
    const before = compoundJson(f, c);
    const input = partInputs()[0];
    input.value = 'TO-BE-UNDONE';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // (two Undos at once: the second finds nothing left, it never runs into the first)
    await Promise.all([mode.undo(), mode.undo()]);
    expect(compoundJson(f, c)).toBe(before);
    expect(j.history(false)).toBeNull();
    expect(flashes.some((m) => /Wait for the change/.test(m))).toBe(false);
  });
});

describe('two SI projects in two tabs', () => {
  it('a copy of a project (the same compound ids) keeps its own structures', async () => {
    const A = await openProject('A');
    const B = await openProject('B (a copy)');
    const cA = A.p.compounds.find((c) => A.p.hasStructure(c))!;
    const cB = B.p.compound(cA.id);
    const molA = await A.p.readStructure(cA);
    await B.p.setStructure(cB, molA.replace(/ C /, ' N '));
    const molB = await B.p.readStructure(cB);
    expect(molB).not.toBe(molA);
    const mode = makeMode();
    const m = mode as unknown as { mols: Map<string, string> };
    show(mode, tabOf(A.p, 1));
    await tick(50);
    expect(m.mols.get(cA.id)).toBe(molA);
    show(mode, tabOf(B.p, 2));
    await tick(50);
    expect(m.mols.get(cB.id)).toBe(molB);
    show(mode, tabOf(A.p, 1));
    await tick(20);
    expect(m.mols.get(cA.id)).toBe(molA);
  });

  it('a project shown while another one’s structures are being read is still checked', async () => {
    const A = await openProject('A');
    const B = await openProject('B');
    const mode = makeMode({ siFacts: async (ms: string[]) => { await tick(60); return ms.map(() => null); } });
    const m = mode as unknown as { warnings: Map<string, unknown[]> };
    show(mode, tabOf(A.p, 1));
    await tick(5);
    show(mode, tabOf(B.p, 2));
    await tick(400);
    const withStructure = B.p.compounds.filter((c) => B.p.hasStructure(c));
    expect(withStructure.length).toBeGreaterThan(0);
    expect(withStructure.filter((c) => m.warnings.has(c.id)).length).toBe(withStructure.length);
  });
});

describe('the tree', () => {
  it('Alt+ArrowDown in a field is the field’s own key; on a row it moves the compound and the keys stay in the tree', async () => {
    const { p } = await openProject();
    const mode = makeMode();
    const tab = tabOf(p);
    const sec = p.dataSections[0];
    const loose = sec.items.filter((x) => x.kind === 'compound');
    const c = loose[0];
    const at = sec.items.indexOf(c);
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    show(mode, tab);
    await tick(30);
    const input = partInputs()[0];
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    await tick(50);
    expect(sec.items.indexOf(c)).toBe(at);
    const row = document.querySelector<HTMLElement>('.si-tree .si-row.on')!;
    row.focus();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    await tick(50);
    expect(sec.items.indexOf(c)).toBe(at + 1);
    const on = document.querySelector<HTMLElement>('.si-tree .si-row.on')!;
    expect(document.activeElement).toBe(on);
    // and again, without clicking
    on.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    await tick(50);
    expect(sec.items.indexOf(c)).toBe(at + 2);
  });

  it('keeps its rows when only a field’s value changed', async () => {
    const { p } = await openProject();
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: p.compounds[0].id } };
    show(mode, tab);
    await tick(50);
    const rows = [...document.querySelectorAll('.si-tree .si-row')];
    const notes = document.querySelector<HTMLElement>('.si-page .si-rich')!;
    notes.append(document.createTextNode('x'));
    notes.dispatchEvent(new Event('blur'));
    await tick(50);
    const after = [...document.querySelectorAll('.si-tree .si-row')];
    expect(after.length).toBe(rows.length);
    expect(after.filter((r, i) => r === rows[i]).length).toBeGreaterThan(rows.length - 2);
  });

  it('a pick that Undo took away falls back to the project’s page, and its row is the one marked', async () => {
    const { p } = await openProject();
    const mode = makeMode();
    const tab = tabOf(p);
    show(mode, tab);
    await tick(20);
    await mode.run('new-compound');
    await tick(20);
    expect((tab.sheetState as { pick: { kind: string } }).pick.kind).toBe('compound');
    await mode.undo();
    await tick(20);
    expect((tab.sheetState as { pick: { kind: string } }).pick.kind).toBe('project');
    expect(document.querySelector('.si-tree .si-row.on')!.classList.contains('si-root')).toBe(true);
  });

  it('a drop on a scheme page’s row never lands past the scheme’s compounds', async () => {
    const { p } = await openProject();
    const mode = makeMode();
    show(mode, tabOf(p));
    await tick(20);
    const m = mode as unknown as { dropPlace(d: unknown, t: unknown, f: number): { where: string; run(): Promise<void> } | null };
    const sec = p.dataSections[0];
    const k = sec.items.find((x) => x.kind === 'scheme' && x.children.length)!;
    if (k.kind !== 'scheme') throw new Error('no scheme page with compounds in the example');
    const child = k.children[0];
    const loose = sec.items.find((x) => x.kind === 'compound')!;
    // its own compound: stays (the lower part), or moves out before the scheme (the top edge)
    expect(m.dropPlace({ kind: 'compound', id: child.id }, { kind: 'scheme', id: k.id }, 0.8)).toBeNull();
    expect(m.dropPlace({ kind: 'compound', id: child.id }, { kind: 'scheme', id: k.id }, 0.1)?.where).toBe('before');
    // another compound: into the scheme
    const got = m.dropPlace({ kind: 'compound', id: loose.id }, { kind: 'scheme', id: k.id }, 0.8)!;
    expect(got.where).toBe('in');
    await got.run();
    expect(k.children.some((x) => x.id === loose.id)).toBe(true);
    // onto itself, and a section into itself
    expect(m.dropPlace({ kind: 'compound', id: child.id }, { kind: 'compound', id: child.id }, 0.2)).toBeNull();
    expect(m.dropPlace({ kind: 'section', id: sec.id }, { kind: 'section', id: sec.id }, 0.5)).toBeNull();
  });
});

describe('commands', () => {
  it('a command that fails says so and leaves the tab usable', async () => {
    const { p } = await openProject();
    const mode = makeMode({ pickFiles: async () => { throw new Error('the file window could not open'); } });
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: p.compounds[0].id } };
    show(mode, tab);
    await tick(20);
    await expect(mode.run('add-files')).resolves.toBeUndefined();
    expect(flashes.some((m) => m.includes('the file window could not open'))).toBe(true);
    await mode.run('new-compound');
    expect((tab.sheetState as { pick: { kind: string } }).pick.kind).toBe('compound');
  });

  it('a read-only project’s values are not changed in memory either', async () => {
    const { p } = await openProject('ro', { readOnly: true });
    const c = p.compounds[0];
    const before = JSON.stringify(valuesOf(c));
    await expect(p.setPart(c, 'name', 'text', 'changed')).rejects.toThrow(/read-only/);
    expect(JSON.stringify(valuesOf(c))).toBe(before);
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    show(mode, tab);
    await tick(30);
    expect(partInputs().every((i) => i.readOnly)).toBe(true);
  });
});

describe('a compound’s files', () => {
  it('removing one takes only its own original to the Trash, not another file of the same stem', async () => {
    const { p, f } = await openProject();
    const c = p.compounds[0];
    const def = ALL_FIELDS.get('spectra')!;
    const dir = `${c.folder}/${def.subdir || 'spectra'}`;
    await p.addField(c, { key: 'spectra' }).catch(() => {});
    const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
    // "1H.svg" pasted with its original "1H.emf"; "1H (2).pdf" with no original, beside another spectrum's "1H (2).emf"
    f.files.set(`${dir}/1H.svg`, enc('<svg/>'));
    f.files.set(`${dir}/1H.emf`, enc('emf-1'));
    f.files.set(`${dir}/1H (2).pdf`, enc('pdf'));
    f.files.set(`${dir}/1H (2).emf`, enc('emf-of-another'));
    const list: Json[] = [{ file: '1H.svg', type: '1H', original: '1H.emf' }, { file: '1H (2).pdf', type: '1H' }, { file: 'other.svg', type: '13C', original: '1H (2).emf' }];
    valuesOf(c).spectra = list;
    await p.saveCompound(c);
    await p.removeAttachment(c, def, '1H (2).pdf');
    expect(f.files.has(`${dir}/1H (2).pdf`)).toBe(false);
    expect(f.files.has(`${dir}/1H (2).emf`)).toBe(true);
    await p.removeAttachment(c, def, '1H.svg');
    expect(f.files.has(`${dir}/1H.svg`)).toBe(false);
    expect(f.files.has(`${dir}/1H.emf`)).toBe(false);
    expect([...f.files.keys()].some((k) => k.startsWith('trash/') && k.endsWith('/1H.emf'))).toBe(true);
  });
});

describe('SI text boxes', () => {
  const box = (text = '', multiline = true): SiRichBox => {
    const b = new SiRichBox(text, { label: (r) => r, changed: () => {} }, multiline);
    document.body.append(b.el);
    return b;
  };

  const pasteEvent = (data: Record<string, string> = {}): Event => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: (t: string) => data[t] ?? '', files: [] } });
    return e;
  };
  const caretIn = (node: Node, offset = 0): void => {
    const r = document.createRange();
    r.setStart(node, offset);
    r.collapse(true);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  };

  it('a paste with no text (a drawing) goes to the host as an object, on the caret’s empty line', () => {
    let placed = '';
    const b = new SiRichBox('First paragraph\n\nLast', {
      label: (r) => r, changed: () => {},
      pasteObject: (_e, place) => { placed = place({ figure: 'f-1', runs: [{ text: 'Caption of the figure' }] }); },
    });
    document.body.append(b.el);
    caretIn(b.el.children[1]);
    const e = pasteEvent();
    b.el.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(placed).toBe('First paragraph\n!figure{f-1} Caption of the figure\nLast');
    expect(b.text).toBe(placed);
    // on a line with text, after it
    caretIn(b.el.children[0].firstChild!, 3);
    b.el.dispatchEvent(pasteEvent());
    expect(placed.split('\n')[1]).toBe('!figure{f-1} Caption of the figure');
    // text is still pasted as text
    placed = '';
    const typed: string[] = [];
    const exec = document.execCommand;
    document.execCommand = ((_c: string, _u: boolean, v: string) => { typed.push(v); return true; }) as typeof document.execCommand;
    try { b.el.dispatchEvent(pasteEvent({ 'text/plain': 'words' })); } finally { document.execCommand = exec; }
    expect(placed).toBe('');
    expect(typed).toEqual(['words']);
  });

  it('a line break inside a paragraph is a new line, not lost', () => {
    const b = box();
    b.el.innerHTML = '<div>first<br>second<br></div><div><b>third<br>fourth</b></div><div><br></div><div>last</div>';
    expect(b.text.split('\n').map((l) => l.replace(/\*\*/g, ''))).toEqual(['first', 'second', 'third', 'fourth', '', 'last']);
    const one = box('', false);
    one.el.innerHTML = '<div>a<br>b</div>';
    expect(one.text).toBe('a b');
  });

  it('keeps a non-breaking space between words, and reads the browser’s own as spaces', () => {
    const b = box();
    b.el.innerHTML = '<div>400\u00a0MHz and\u00a0 two, end\u00a0</div>';
    expect(b.text).toBe('400\u00a0MHz and  two, end ');
  });

  it('pasted text keeps underline, mentions and citations', () => {
    const html = '<p><u>under</u> <span style="text-decoration: underline">lined</span> see <span class="si-mention" contenteditable="false" data-ref="c:c-12345678">2b</span> and <span class="si-cite" data-ref="cite:r-1,r-2">[1,2]</span> <a href="x" style="text-decoration: underline">link</a> <span data-ref="javascript:alert(1)">x</span></p>';
    const clean = cleanPastedHtml(html, true);
    expect(hasFormatting(clean)).toBe(true);
    expect(clean).toContain('<u>under</u>');
    expect(clean).toContain('<u>lined</u>');
    expect(clean).toContain('data-ref="c:c-12345678"');
    expect(clean).toContain('data-ref="cite:r-1,r-2"');
    expect(clean).not.toContain('<u>link</u>');
    expect(clean).not.toContain('javascript');
    expect(cleanPastedHtml('<p>400\u00a0MHz</p>', true)).toBe('400\u00a0MHz');
    // and the box reads the pasted links back as links
    const b = box();
    b.el.innerHTML = `<div>${clean}</div>`;
    expect(b.text).toContain('@{c-12345678}');
  });
});

describe('a Custom section’s text and its figures', () => {
  const pasteEvent = (): Event => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => '', files: [] } });
    return e;
  };

  it('Ctrl+V of a drawing makes a figure on the caret’s line; caption lines open their figure only with Ctrl+click; each Label box shows its own number', async () => {
    Element.prototype.scrollIntoView ??= function () { /* (jsdom has none) */ };
    const { p, f } = await openProject();
    const s = await p.addSection('text', 'Optimization Studies');
    await p.writeSectionText(s, 'Intro text.\n\nMore text.');
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const mode = makeMode({ readClipboard: async () => ({ kind: 'picture', mime: 'image/png', bytes: png }) });
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'section', id: s.id } };
    show(mode, tab);
    await tick(80);
    const box = document.querySelector<HTMLElement>('.si-page .si-rich')!;
    const r = document.createRange();
    r.setStart(box.children[1], 0);
    r.collapse(true);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    box.dispatchEvent(pasteEvent());
    await tick(300);
    const text = new TextDecoder().decode(f.files.get(`${s.folder}/content.txt`)!);
    // (its line in the text is its place; the caption is the figure's own: object-captions.ts)
    const m = /^Intro text\.\n!figure\{(f-[^}]+)\}\nMore text\.\s*$/.exec(text);
    expect(m, text).not.toBeNull();
    const sec = JSON.parse(new TextDecoder().decode(f.files.get(`${s.folder}/section.json`)!));
    expect(sec.figures[m![1]].file).toMatch(/^images\/pasted picture\.png$/);
    expect(sec.figures[m![1]].caption).toBe('Caption of the figure');
    // the page was drawn again with the figure under the text, its Label box numbered as it prints
    await tick(300);
    const card = document.querySelector<HTMLElement>(`.si-figure-card[data-figure="${m![1]}"]`)!;
    expect(card).not.toBeNull();
    expect(card.querySelector<HTMLInputElement>('.si-label-input')!.placeholder).toMatch(/^Figure S\d+ \(automatic\)$/);
    // a double-click on the caption line (and so a triple-click) stays in the text; Ctrl+click goes to the figure
    const caption = document.querySelector<HTMLElement>(`.si-page .si-rich [data-figure="${m![1]}"]`)!;
    // (made just now, the figure has the focus, as with Insert ▸ Paste Picture)
    expect(document.activeElement).toBe(card);
    card.blur();
    caption.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(document.activeElement).toBe(document.body);
    caption.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    expect(document.activeElement).toBe(card);
    // the line is the figure's tag; a double-click on the tag goes to the figure too
    const tag = caption.querySelector<HTMLElement>('.si-object-tag')!;
    expect(tag.textContent).toBe('[Figure] - Caption of the figure');
    card.blur();
    tag.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(document.activeElement).toBe(card);
    // the figure's Caption box, next to its Label box: typed there, saved with the figure and said by the tag
    const capBox = card.querySelector<HTMLElement>('.si-caption-part .si-rich')!;
    capBox.textContent = 'Screening of the ligands';
    capBox.dispatchEvent(new FocusEvent('blur'));
    await tick(50);
    const sec2 = JSON.parse(new TextDecoder().decode(f.files.get(`${s.folder}/section.json`)!));
    expect(sec2.figures[m![1]].caption).toBe('Screening of the ligands');
    expect(tag.textContent).toBe('[Figure] - Screening of the ligands');
    expect(new TextDecoder().decode(f.files.get(`${s.folder}/content.txt`)!)).toBe(text);
    // Go To Text, on the figure's heading, lights up its tag in the text
    card.querySelector<HTMLButtonElement>('.si-go-text')!.click();
    expect(caption.classList.contains('si-found')).toBe(true);
  });

  it('an older project’s table caption, on its line in the text, shows in the table’s Caption box, and moves there with the first change to the text', async () => {
    Element.prototype.scrollIntoView ??= function () { /* (jsdom has none) */ };
    const { p: p0, f } = await openProject();
    const s0 = await p0.addSection('text', 'Optimization Studies');
    await p0.writeTable(s0, { id: 't-1', label: '', header_rows: 1, columns: ['center'], rows: [['Entry'], ['1']], footnotes: [] });
    await p0.writeSectionText(s0, 'Intro text.\n!table{t-1} Screening of **bases**');
    // (opened again, as an older project is)
    const j = new JournalFolder(f);
    const p = await SiProject.open(j);
    const s = p.section(s0.id);
    const mode = makeMode({});
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'section', id: s.id } };
    show(mode, tab);
    await tick(200);
    // (only looked at: nothing written, nothing to undo)
    expect(new TextDecoder().decode(f.files.get(`${s.folder}/content.txt`)!)).toBe('Intro text.\n!table{t-1} Screening of **bases**');
    expect(j.history(false)).toBeNull();
    expect(document.querySelector('.si-page .si-rich .si-object-tag')!.textContent).toBe('[Table] - Screening of bases');
    const card = document.querySelector<HTMLElement>('.si-table-card[data-table="t-1"]')!;
    expect(card.querySelector('.si-caption-part .si-rich b')!.textContent).toBe('bases');
    // the text typed in: the caption moves to the table in the same step
    const box = document.querySelector<HTMLElement>('.si-page .si-rich')!;
    box.firstElementChild!.textContent = 'Intro text, typed.';
    box.dispatchEvent(new FocusEvent('blur'));
    await tick(100);
    expect(new TextDecoder().decode(f.files.get(`${s.folder}/content.txt`)!)).toBe('Intro text, typed.\n!table{t-1}');
    expect(JSON.parse(new TextDecoder().decode(f.files.get(`${s.folder}/tables/t-1.json`)!)).caption).toBe('Screening of **bases**');
    j.settle();
    expect(j.history(false)).toBe('Edit');
  });
});

describe('Store additional files and folders', () => {
  it('a file dropped on the field is stored and listed with a note box; Insert ▸ Stored Files… picks any file', async () => {
    const { p, f } = await openProject();
    const c = p.compounds.find((x) => !x.schemeId)!;
    await p.addField(c, { key: 'private_files' });
    const picked: string[][] = [];
    const mode = makeMode({ pickFiles: async (_l: string, exts: string[]) => { picked.push(exts); return [{ name: 'photo.jpg', bytes: new Uint8Array([9]) }]; } });
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    show(mode, tab);
    await tick(80);
    const box = (): HTMLElement => document.querySelector<HTMLElement>('.si-page .si-stored')!;
    expect(box().textContent).toContain('None yet');
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    const file = new File([new Uint8Array([1, 2])], 'H1.mnova');
    // (jsdom's File has no arrayBuffer)
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array([1, 2]).buffer });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [file], types: ['Files'] } });
    box().dispatchEvent(drop);
    await tick(150);
    expect(f.files.has(`${c.folder}/private/H1.mnova`)).toBe(true);
    expect(box().querySelector('.si-report-name')!.textContent).toBe('H1.mnova');
    const note = box().querySelector<HTMLInputElement>('.si-report input')!;
    note.value = 'processed';
    note.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(150);
    expect(compoundJson(f, c)).toContain('"note": "processed"');
    document.querySelector<HTMLButtonElement>('[data-si="add-stored"]')!.click();
    await tick(150);
    expect(picked).toEqual([[]]);
    expect(f.files.has(`${c.folder}/private/photo.jpg`)).toBe(true);
  });
});

describe('New Section ▸ X-ray structure', () => {
  it('makes an X-ray structure section as SI Assistant does, and its page opens without a CIF', async () => {
    const { p, f } = await openProject();
    const s = await p.addSection('xray', 'X-ray Crystal Structure');
    expect(JSON.parse(new TextDecoder().decode(f.files.get(`${s.folder}/section.json`)!))).toMatchObject({ type: 'xray', name: 'X-ray Crystal Structure', file: null, block: '', view: {}, compound: '', anchored: false, caption: '', table: true, table_caption: '', table_values: {}, table_hidden: [] });
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'section', id: s.id } };
    show(mode, tab);
    await tick(80);
    expect(document.querySelector('.si-page')!.textContent).toContain('X-ray structure');
    expect(document.querySelector('.si-page')!.textContent).not.toMatch(/could not|can.t be read/i);
    // and it is offered in the New Section window
    expect(readFileSync(join(__dirname, '..', 'src', 'ui', 'si-mode.ts'), 'utf8')).toMatch(/value: 'xray', label: 'X-ray structure/);
  });
});
