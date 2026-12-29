// @vitest-environment jsdom
//
// Shared SI projects (coordinators #2614) and a tracked section break in Rich Text Format (coordinators #2226). The texts are
// made up: no chemistry values (no source needed: placeholder yields and names).

import { describe, expect, it } from 'vitest';
import { newDocument, runStyleOf, type DocText } from '../src/document/document';
import { revText } from '../src/document/revisions';
import { readRtf, RTF_CHANGES_NOTE, RTF_SECTION_NOTE, writeRtf } from '../src/io/rtf';
import { withoutHistory } from '../src/si/merge/history';
import type { Files } from '../src/si/merge/items';
import { knownBy } from '../src/si/merge/tables';
import { newWho, Session } from '../src/si/share/session';
import { Reviewer } from '../src/si/share/review';
import { markIds } from '../src/si/table-ids';
import { deleteColumn, deleteRow, tableIds } from '../src/si/tables';
import type { ParaStyle, TextRun } from '../src/model';
import { fixture } from './si-merge-fixture';
import { C, dec, enc, Person, read } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';
import { Program } from './si-share-program';

const T = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';

describe('a project saved by a program that knows no history', () => {
  /** The project's files with something changed by hand. */
  const plain = (files: Files, f: (p: Person) => unknown): Files => { const p = Object.assign(Object.create(Person.prototype) as Person, { files: new Map(withoutHistory(files)) }); f(p); return p.files; };
  const inFile = (pc: Computer): Files => pc.here.get('P.chemsi')!.value as Files;
  async function one(base = fixture()) {
    const cloud = new Cloud(), pc = new Computer(cloud, 'LAPTOP'), at = { files: new Map() as Files };
    pc.put('P.chemsi', base); settle(cloud);
    const got = await Session.open(pc, { read: async () => at.files, backUp: async () => {}, apply: async (f) => { at.files = f; return true; } }, { by: 'A', computer: 'LAPTOP', device: 'id' }, { who: newWho('LAPTOP', 'x'.repeat(40)), now: () => new Date(Date.UTC(2026, 0, 1)) });
    at.files = got!.files;
    return { cloud, pc, at, session: got!.session };
  }

  it('does not count what was only AutoSaved after the last save as in it', async () => {
    const { cloud, pc, at, session } = await one();
    const put = (v: string): void => { at.files = plain(at.files, (p) => p.compound(C, (o) => { o.values.yield = { percent: v }; })); };
    put('71'); await session.save(); settle(cloud);
    expect(session.isOwnIn).toBe(true);
    put('82'); await session.keep();
    expect(session.isOwnIn).toBe(false);
    pc.put('P.chemsi', plain(inFile(pc), (p) => p.compound(C, (o) => { o.values.yield = { percent: '55' }; }))); settle(cloud);
    await session.keep();
    // (82 is not in the file, which says 55)
    expect([session.isOwnIn, read(at.files, C).values.yield.percent, read(inFile(pc), C).values.yield.percent]).toEqual([false, '82', '55']);
    await session.save();
    expect([session.isOwnIn, read(inFile(pc), C).values.yield.percent]).toEqual([true, '82']);
  });

  it('brings back only the row someone changed, where each row says one thing only', async () => {
    const at = (files: Files): string => [...files.keys()].find((k) => k.endsWith(`/${TABLE}`))!;
    const rowsOf = (files: Files): string[] => (JSON.parse(dec(files.get(at(files)))) as { rows: { text: string }[][] }).rows.map((r) => r[0].text);
    const table = (files: Files, f: (rows: { text: string }[][]) => { text: string }[][]): Files => { const o = JSON.parse(dec(files.get(at(files)))) as { rows: { text: string }[][] }; o.rows = f(o.rows); return new Map([...files, [at(files), enc(JSON.stringify(o, null, 2) + '\n')]]); };
    const names = Array.from({ length: 12 }, (_, i) => `sample ${'abcdefghijkl'[i]}`);
    for (const row of [1, 6, 12]) {
      const { cloud, pc, at: mine, session } = await one(table(fixture(), () => ['Compound', ...names].map((text, i) => [{ text }, { text: i ? '' : 'Notes' }])));
      mine.files = table(mine.files, (rows) => { rows[row][0].text = 'edited'; return rows; }); await session.save(); settle(cloud);
      pc.put('P.chemsi', table(withoutHistory(inFile(pc)), (rows) => rows.slice(0, 1))); settle(cloud);
      await session.keep();
      expect(rowsOf(mine.files), `row ${row}`).toEqual(['Compound', 'edited']);
    }
  });

  it('takes no more than the headings of a changed row back, where some rows say more', async () => {
    const at = (files: Files): string => [...files.keys()].find((k) => k.endsWith(`/${TABLE}`))!;
    type Table = { rows: { text: string }[][] };
    const table = (files: Files, f: (rows: Table['rows']) => Table['rows']): Files => { const o = JSON.parse(dec(files.get(at(files)))) as Table; o.rows = f(o.rows); return new Map([...files, [at(files), enc(JSON.stringify(o, null, 2) + '\n')]]); };
    // (every third row with a yield, or with a note: a blank note can be meant as the one above)
    for (const [says, most] of [['5', 3], ['a note', 4]] as const) {
      const { cloud, pc, at: mine, session } = await one(table(fixture(), () => [['Compound', 'Notes'], ...Array.from({ length: 30 }, (_, i) => [`sample ${String.fromCharCode(97 + (i % 26))}${i}`, i % 3 ? '' : says])].map((r) => r.map((text) => ({ text })))));
      mine.files = table(mine.files, (rows) => { rows[29][0].text = 'edited'; return rows; }); await session.save(); settle(cloud);
      pc.put('P.chemsi', table(withoutHistory(inFile(pc)), (rows) => rows.slice(0, 1))); settle(cloud);
      await session.keep();
      const got = (JSON.parse(dec(mine.files.get(at(mine.files)))) as Table).rows.map((r) => r[0].text);
      expect(got).toContain('edited');
      expect(got.length, says).toBeLessThanOrEqual(most + 1);
    }
  });

  it('takes the first and last of several rows as headings, not a chain of them', () => {
    // (as src/si/merge/record.ts asks it: the rows that say what a row is)
    const rows = (...l: string[]) => { const f = knownBy([['Name', 'Yield'], ...l.map((t) => t.split(' '))].map((r) => [r[0], r[1] ?? ''].map((text) => JSON.stringify([{ text }]))), 1, () => true); return l.map((_, i) => f(i + 1).rows.map((x) => l[x - 1])); };
    expect(rows('MethodA', 'indole 5', 'furan')).toEqual([[], ['MethodA'], ['MethodA']]);
    expect(rows('MethodA', 'indole 5', 'MethodB', 'furan', 'pyrrole', 'phenol 6')).toEqual([[], ['MethodA'], [], ['MethodB'], ['MethodB'], ['MethodB', 'pyrrole']]);
    expect(rows('furan', 'pyrrole', 'phenol')).toEqual([[], [], []]);
  });
});

describe('a row or column one person deleted while two typed in the same cell', () => {
  it('has a card for each of them, with what that person typed', async () => {
    for (const kind of ['row', 'column']) {
      const cloud = new Cloud(), pcs = ['ONE', 'TWO', 'THREE'].map((n) => new Computer(cloud, n));
      pcs[0].put('P.chemsi', fixture()); settle(cloud);
      const all: Program[] = [];
      for (const [i, pc] of pcs.entries()) all.push(await new Program(pc, 'ABC'[i]).open());
      const [a, b, c] = all;
      const edit = async (p: Program, f: (o: { rows: { text: string }[][] }) => void): Promise<void> => { const at = `${p.project.section(T).folder}/${TABLE}`, o = JSON.parse((await p.folder.readText(at))!); tableIds(o); f(o); markIds(o); await p.folder.writeText(at, JSON.stringify(o, null, 2) + '\n'); };
      await edit(a, (o) => { if (kind === 'row') deleteRow(o as never, 2); else deleteColumn(o as never, 1); });
      await edit(b, (o) => { o.rows[2][1].text = 'typed by B'; }); await edit(c, (o) => { o.rows[2][1].text = 'typed by C'; });
      for (let i = 0; i < 2; i++) for (const p of all) { await p.live.save(); settle(cloud); }
      const s = a.live.session, cards = new Reviewer(s.state, s.who, { compound: () => null, isMine: (e) => e.who === s.who }).conflicts();
      expect(cards.map((x) => [x.otherBy, /typed by [BC]/g.exec(x.other.text)?.[0], x.other.text.split('typed by').length]), kind).toEqual([['B', 'typed by B', 2], ['C', 'typed by C', 2]]);
    }
  });
});

// Rich Text Format Specification 1.9.1, Section Text: \sect ends a section and its paragraph
describe('a section break deleted with Track Changes in an RTF file', () => {
  const N = runStyleOf(newDocument().styles.Normal);
  const doc = (runs: TextRun[], paras: ParaStyle[]): DocText => ({ ...newDocument(), runs, paras });
  const saved = async (t: DocText) => { const notes: string[] = [], b = await writeRtf(t, { warn: (n) => notes.push(n) }); return { notes, back: (await readRtf(b)).doc }; };

  it('is kept, with its section’s settings, and said so', async () => {
    const rev = revText({ kind: 'del', author: 'Researcher', date: '2026-01-02T03:04:05Z' });
    for (const cut of ['\n', ' gone\n']) for (const kind of ['nextPage', 'continuous'] as const) {
      const { notes, back } = await saved(doc([{ ...N, text: 'One' }, { ...N, text: cut, rev }, { ...N, text: 'Two\nThree' }], [{}, { section: { kind, page: { ...newDocument().page, w: 500, h: 700 } } }, {}]));
      expect(back.runs.map((r) => r.text).join('')).toBe(`One${cut}Two\nThree`);
      expect(back.paras?.map((p) => p.section?.kind)).toEqual([undefined, kind, undefined]);
      expect(back.paras?.[1].section?.page).toMatchObject({ w: 500, h: 700 });
      // (the words before it are still marked as deleted)
      expect(back.runs.filter((r) => r.rev).map((r) => r.text)).toEqual(cut === '\n' ? [] : [' gone']);
      expect(notes).toEqual([RTF_SECTION_NOTE]);
    }
  });

  it('is not kept where it was put in with Track Changes too, or moved', async () => {
    const at = { author: 'Researcher', date: '2026-01-02T03:04:05Z' }, brk: ParaStyle = { section: { kind: 'nextPage' } };
    const both = await saved(doc([{ ...N, text: 'One' }, { ...N, text: '\n', rev: revText({ kind: 'del', ...at, over: at }) }, { ...N, text: 'Two' }], [{}, brk]));
    expect(both.back.runs.map((r) => r.text).join('')).toBe('OneTwo');
    const moved = await saved(doc([{ ...N, text: 'One' }, { ...N, text: '\n', rev: revText({ kind: 'del', ...at, move: 'm1' }) }, { ...N, text: 'Two' }, { ...N, text: '\n', rev: revText({ kind: 'ins', ...at, move: 'm1' }) }, { ...N, text: 'Three' }], [{}, brk, brk]));
    expect(moved.back.runs.map((r) => r.text).join('')).toBe('OneTwo\nThree');
  });

  it('is not said of one that was put in', async () => {
    const rev = revText({ kind: 'ins', author: 'Researcher', date: '2026-01-02T03:04:05Z' });
    const { notes, back } = await saved(doc([{ ...N, text: 'One' }, { ...N, text: '\n', rev }, { ...N, text: 'Two' }], [{}, { section: { kind: 'nextPage' } }]));
    expect([notes, back.paras?.map((p) => p.section?.kind)]).toEqual([[RTF_CHANGES_NOTE], [undefined, 'nextPage']]);
  });
});
