// @vitest-environment jsdom
//
// Small faults of shared SI projects and of SI Project's pages. The projects, reports and names are made up; no
// chemistry values are checked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { itemsOf, type Files } from '../src/si/merge/items';
import { KEEP_DAYS, newWho, Session, type Problem } from '../src/si/share/session';
import { Reviewer } from '../src/si/share/review';
import { valuesOf, type Json } from '../src/si/project';
import { spectrumItems } from '../src/si/spectra';
import { deleteColumn, deleteRow, tableIds } from '../src/si/tables';
import { markIds } from '../src/si/table-ids';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { SiSchemePage } from '../src/ui/si-scheme';
import * as schemeEdit from '../src/si/scheme-edit';
import * as spell from '../src/ui/si-spell';
import { sharedWords, type Said } from '../src/ui/si-share';
import { browserParts, inside } from './c-si-helpers';
import { makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';
import { C, C2, dec, enc, Person, read } from './si-merge-helpers';
import { fixture } from './si-merge-fixture';
import { Cloud, Computer, settle } from './si-share-cloud';
import { two as programs } from './si-share-program';

beforeAll(browserParts);
beforeEach(() => { document.body.replaceChildren(); });

let opened = 0;
/** Someone at a computer, with the shared project open. */
class User {
  session!: Session; files!: Files; days = 0;
  constructor(readonly pc: Computer, readonly by: string) {}
  async open(): Promise<this> {
    const got = await Session.open(this.pc, { read: async () => this.files, backUp: async () => {}, apply: async (f) => { this.files = f; return true; } }, { by: this.by, computer: this.pc.name, device: `id${this.pc.name}` }, { who: newWho(this.pc.name, String(++opened).padEnd(40, 'x')), now: () => new Date(Date.UTC(2026, 0, 1 + this.days)) });
    this.session = got!.session; this.files = got!.files;
    return this;
  }
  yield(id: string, v: string): this { const p = Object.assign(Object.create(Person.prototype) as Person, { files: new Map(this.files) }); p.compound(id, (o) => { o.values.yield = { percent: v }; }); this.files = p.files; return this; }
}
const two = async (base = fixture()) => {
  const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
  one.put('P.chemsi', base); settle(cloud);
  return { cloud, a: await new User(one, 'A').open(), b: await new User(other, 'B').open() };
};

describe('a shared SI project', () => {
  it('leaves a second version of the file that was written again while it was being taken in', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').session.save(); await b.yield(C2, '82').session.save(); b.pc.syncAll(); settle(cloud);
    expect(await b.pc.copies()).toEqual(['-LAPTOP']);
    // (what that computer saved next comes as the same second version, right after it was read)
    const next = await two(b.pc.here.get('P-LAPTOP.chemsi')!.value as Files);
    await next.a.yield(C, '99').session.save();
    const newer = next.a.pc.here.get('P.chemsi')!.value as Files, real = b.pc.readCopy.bind(b.pc);
    let reads = 0;
    b.pc.readCopy = async (n) => { const got = await real(n); if (!reads++) b.pc.put('P-LAPTOP.chemsi', newer); return got; };
    await b.session.save();
    expect(read(b.files, C).values.yield.percent).toBe('71');
    expect(await b.pc.copies()).toEqual(['-LAPTOP']);
    // (the next save takes it in, and puts it away)
    await b.session.save();
    expect(await b.pc.copies()).toEqual([]);
    expect(b.pc.here.get('put away/P-LAPTOP.chemsi')!.value).toBe(newer);
  });

  it('is not another one saved over it, when neither has a section', async () => {
    const plain = (title: string, more: Json = {}): Files => new Map([['project.json', enc(JSON.stringify({ format_version: 1, title, ...more, section_tree: [] }))], ['references.json', enc('[]')]]);
    const over = async (now: Files): Promise<{ problems: Problem['what'][]; settings: Json }> => {
      const { cloud, a, b } = await two(plain('Alpha')), files = new Map(a.files);
      files.set('project.json', enc(dec(files.get('project.json')).replace('"Alpha"', '"Alpha", "authors": "Example Lab"')));
      a.files = files; await a.session.save(); settle(cloud); await b.session.save();
      b.pc.put('P.chemsi', now);
      const got = await b.session.save();
      return { problems: got.problems.map((p) => p.what), settings: JSON.parse(dec(b.files.get('project.json'))) as Json };
    };
    const other = await over(plain('Beta', { subtitle: 'Another project' }));
    expect(other.problems).toContain('other');
    expect(other.settings).toMatchObject({ title: 'Alpha', authors: 'Example Lab' });
    // (saved by a program that knows of no history: with another title only, or with other settings under its own)
    for (const its of [plain('Beta', { authors: 'Example Lab' }), plain('Alpha', { subtitle: 'New' })]) expect((await over(its)).problems).not.toContain('other');
  });

  it('leaves nothing in the Changes folder once every change has been in the file long enough', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').session.save(); await b.yield(C2, '82').session.keep(); settle(cloud);
    a.days = KEEP_DAYS + 1; await a.session.save();
    // (another computer's change file still names what the history started from)
    settle(cloud); await a.session.save();
    expect(await b.pc.changeFiles()).toHaveLength(1);
    expect(await b.pc.files()).not.toEqual([]);
    await b.session.save(); settle(cloud);
    b.days = 2 * KEEP_DAYS + 3; await b.session.save(); settle(cloud);
    expect([await b.pc.changeFiles(), await b.pc.files()]).toEqual([[], []]);
    // (and it is there again with the next change)
    await b.yield(C2, '83').session.save();
    expect([(await b.pc.changeFiles()).length, (await b.pc.files()).length]).toEqual([1, 1]);
  });

  it('says what was wrong with a change file for as long as it can’t be read again', () => {
    const where = 'B 1 (LAPTOP).chemchanges', look = (what: Problem['what'] | null, was: Said[]) => sharedWords({ isChanged: false, brought: [], missing: [], problems: what ? [{ what, where }] : [] } as never, 'My SI.chemsi', was, false);
    const first = look('damaged', []);
    expect(first.shown).toHaveLength(1);
    const later = look('later', first.shown);
    expect([later.shown.map((x) => x.text), later.gone]).toEqual([first.shown.map((x) => x.text), []]);
    expect(look(null, later.shown)).toMatchObject({ shown: [], gone: [first.shown[0].text] });
  });

  it('tells the value where a deleted row and a deleted column met', async () => {
    const t = await programs(), path = (): string => `${t.b.project.section('s-c1aa3466').folder}/tables/t-1ece4eb2.json`;
    const o = JSON.parse((await t.b.folder.readText(path()))!) as { rows: { text: string }[][] };
    tableIds(o as never);
    const met = o.rows[3][5].text;
    expect(met).toBe('90');
    deleteRow(o as never, 3); deleteColumn(o as never, 5); markIds(o as never);
    await t.b.folder.writeText(path(), JSON.stringify(o, null, 2) + '\n');
    for (let i = 0; i < 2; i++) for (const p of [t.b, t.a]) { await p.live.save(); settle(t.cloud); }
    const cards = new Reviewer(t.a.live.session.state, t.a.live.session.who, { compound: () => null, isMine: (e) => e.who === t.a.live.session.who }).open({ base: {}, cards: {} });
    const old = cards.flatMap((c) => (c.type === 'update' ? c.parts.map((x) => x.old?.text ?? '') : [])).filter((x) => x.includes(' | '));
    expect(old.filter((x) => x.split(' | ').includes(met) && x.startsWith('3 |'))).toEqual(['3 | NaBH4 (1.5) | EtOH | 0 °C | 30 min | 90']);
  });
});

describe('a command given while something is still being saved', () => {
  it('on the Spectra page moves the spectrum that was chosen when it was given', async () => {
    const { p } = await openProject(), c = p.compounds.find((k) => spectrumItems(k).length)!;
    const x = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
      act: (g: () => Promise<unknown>) => tick(5).then(g).catch(() => {}), chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.replaceChildren(x.el);
    await vi.waitFor(() => expect(inside(x).loading).toBe(false), { timeout: 3000 });
    const names = (): string[] => (inside(x).files() as [string, string][]).map(([k, f]) => `${k}/${f}`), was = names();
    expect(was).toHaveLength(2);
    const list = (): HTMLButtonElement[] => [...x.el.querySelectorAll<HTMLButtonElement>('.si-spectra-list button')];
    list()[0].click();
    const moved = x.command('down');
    list()[1].click();
    await moved;
    expect(names()).toEqual([was[1], was[0]]);
  });

  it('on a scheme’s page is for the box that was selected when it was given', async () => {
    const { p, j } = await openProject(), scheme = p.schemes.find((k) => schemeEdit.editorData(k).steps.length)!;
    const x = new SiSchemePage({
      project: p, scheme, flash: () => {}, label: (r: string) => r, mentionable: () => [], contentsOf: () => null, molfileOf: () => ({ molblock: 'mol\n' }), pictureOf: () => null, drawingSvg: () => null, editStructure: () => {},
      readClipboard: async () => ({}), idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {}, step: (l: string, f: () => Promise<unknown>) => tick(5).then(() => j.step(l, f)),
    } as never);
    document.body.append(x.el);
    await x.paint();
    const step = schemeEdit.editorData(scheme).steps[0], first = String(step.products[0].id), second = String((await schemeEdit.addBox(p, scheme, step.id)).id);
    await x.paint();
    x.picked = { kind: 'box', id: second, where: step.id };
    const done = x.command('move-left');
    x.picked = { kind: 'box', id: first, where: step.id };
    await done; await tick(40);
    expect(schemeEdit.editorData(scheme).steps[0].products.map((b) => b.id)).toEqual([second, first]);
  });
});

describe('typing on SI Project’s pages', () => {
  it('in the first of two equal NMR reports changes that one, once it was given an ID elsewhere', async () => {
    const { p } = await openProject(), c = p.compounds[0], mode = makeMode(), body = document.createElement('div');
    show(mode, tabOf(p));
    await tick(20);
    const typed = async (before: Json[], now: Json[], at: number): Promise<unknown[]> => {
      await p.setValue(c, 'nmr', before);
      body.replaceChildren();
      inside(mode).nmrEditor(body, c);
      const boxes = inside(mode).boxes as unknown as { el: HTMLElement; commit(): void }[], box = boxes.slice(-before.length)[at];
      await p.setValue(c, 'nmr', now);
      box.el.textContent = 'typed'; box.commit();
      await tick(40);
      return (valuesOf(c).nmr as Json[]).map((r) => [r.id ?? '', r.text]);
    };
    const same: Json = { nucleus: '1H', text: 'one' };
    expect(await typed([same, same], [{ ...same, id: 'n-1' }, same], 0)).toEqual([['n-1', 'typed'], ['', 'one']]);
    expect(await typed([same, same], [{ ...same, id: 'n-1', label: 'major' }, same], 0)).toEqual([['n-1', 'typed'], ['', 'one']]);
    // (the second one's box, and one of a list that got shorter)
    expect(await typed([same, same], [{ ...same, id: 'n-1' }, same], 1)).toEqual([['n-1', 'one'], ['', 'typed']]);
  });

  it('a formula leaves the non-breaking space after the same formula in another paragraph', () => {
    // (as Chromium's insertHTML does it)
    document.execCommand = ((cmd: string, _ui?: boolean, value = '') => {
      const r = getSelection()!.getRangeAt(0), t = document.createElement('template');
      r.deleteContents();
      if (cmd === 'insertText') t.content.append(value); else t.innerHTML = value;
      r.insertNode(t.content);
      return true;
    }) as never;
    const box = document.createElement('div');
    box.contentEditable = 'true';
    // (no source needed: how sulfuric acid is written)
    box.innerHTML = '<div>H2SO4 </div><div>H<sub>2</sub>SO<sub>4</sub>\u00a0solution</div>';
    document.body.append(box);
    getSelection()!.collapse(box.firstChild!.firstChild, 6);
    spell.formatTyped(box, ' ');
    expect((box.firstChild as HTMLElement).innerHTML).toContain('<sub>4</sub>');
    expect(box.lastChild!.textContent).toBe('H2SO4\u00a0solution');
    // (nor when more is typed)
    box.firstChild!.lastChild!.textContent += 'was';
    box.dispatchEvent(new Event('input'));
    expect([box.firstChild!.textContent!.replace(/\u00a0/g, ' '), box.lastChild!.textContent]).toEqual(['H2SO4 was', 'H2SO4\u00a0solution']);
  });
});
