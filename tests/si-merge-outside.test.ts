// Ways two or three ordinary edits lost or misplaced something, each found from the outside of the
// merge engine, with the program's own commands: what anyone typed is in the shared project, or
// waits in a change that is open.

import { describe, expect, it } from 'vitest';
import { ALL_FIELDS } from '../src/si/fields';
import { MemoryFolder } from '../src/si/folder';
import { lostIn } from '../src/si/merge/check';
import type { Conflict } from '../src/si/merge/engine';
import { HistoryError, historyFiles, mergeChecked, openHistory, withoutHistory } from '../src/si/merge/history';
import { restoring } from '../src/si/merge/record';
import { addEntry, stateAt } from '../src/si/merge/history';
import { HISTORY_FILE, type Files } from '../src/si/merge/items';
import { SiProject } from '../src/si/project';
import { fixture } from './si-merge-fixture';
import { C, dec, enc, Person, S, shared, trash } from './si-merge-helpers';

const TEXT = 's-c1aa3466', T = 't-1ece4eb2', TABLE = `tables/${T}.json`;
const opened = async (files: Files): Promise<{ s: SiProject; folder: MemoryFolder }> => { const folder = new MemoryFolder(); folder.files = new Map(withoutHistory(files)); return { s: await SiProject.open(folder), folder }; };
/** Do something in the program, and save. */
async function app(p: Person, f: (s: SiProject) => Promise<unknown>): Promise<void> { const { s, folder } = await opened(p.files); await f(s); p.files = new Map(folder.files); p.save(); }
const team = (base: Files, ...who: string[]): Person[] => who.map((w) => new Person(w, base));
/** In the shared project, or in a change that is open. */
function isKept(s: Person, word: string): boolean {
  const said = (c: Conflict): boolean => JSON.stringify(c).includes(word) || [...c.accept, ...c.reject].some(([k, e]) => !!e && !!s.h.state.version(k, e)?.value?.includes(word));
  return [...shared(s)].some(([, b]) => dec(b).includes(word)) || s.open.some(said);
}
const kept = (s: Person, ...words: string[]): void => expect(words.filter((w) => !isKept(s, w))).toEqual([]);
/** Everyone's work put together in some order, and given back to all. */
function sync(s: Person, order: Person[]): void { s.get(...order); for (const p of order) p.get(s); }
const both = <X>(a: X, b: X): X[][] => [[a, b], [b, a]];

const cells = (...rows: string[][]) => rows.map((r) => r.map((text) => ({ text })));
const tableOf = (files: Files): string[][] => JSON.parse(dec([...files].find(([k]) => k.endsWith(`/${TABLE}`))![1])).rows.map((r: any[]) => r.map((c) => c?.text ?? ''));
const table = (p: Person, f: (o: any) => void): Person => p.json(p.path(TEXT, TABLE), f);
const withTable = (columns: string[], ...rows: string[][]): Files => table(new Person('x', fixture()), (o) => { o.columns = columns; o.header_rows = 1; o.rows = cells(...rows); }).files;

describe('a value stays under its heading', () => {
  const start = withTable(['left', 'right', 'right'], ['Substrate', 'Yield', 'Temp'], ['Benz', '', '']);
  const COLS = ['left', 'right', 'right', 'right'];
  /** `typed` is under `head`, or waits. */
  const under = (files: Files, change: (o: any) => void, at: number, head: string): void => {
    for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      table(a, change).save(); table(b, (o) => { o.rows[1][at].text = 'TYPED'; }).save();
      sync(s, both(a, b)[first]);
      const t = tableOf(shared(s)), i = t[1].indexOf('TYPED');
      expect(i < 0 ? s.open.length > 0 && isKept(s, 'TYPED') : t[0][i]).toBe(i < 0 ? true : head);
    }
  };
  it('when the columns were pasted in another order, with a new one', () => {
    for (const row of [['Benz', '', '', ''], ['Benz', '65', '80', '2']]) for (const [at, head] of [[1, 'Yield'], [2, 'Temp']] as const) under(start, (o) => { o.columns = COLS; o.rows = cells(['Substrate', 'Temp', 'Yield', 'Time'], row); }, at, head);
  });
  it('when two columns changed places', () => {
    for (const [at, head] of [[1, 'Yield'], [2, 'Temp']] as const) under(start, (o) => { o.rows = cells(['Substrate', 'Temp', 'Yield'], ['Benz', '', '']); }, at, head);
  });
  it('when one was taken out and another put in', () => {
    under(start, (o) => { o.rows = cells(['Substrate', 'Temp', 'Time'], ['Benz', '', '']); }, 2, 'Temp');
  });
  it('when an empty column was put in', () => {
    const two = withTable(['left', 'left'], ['H1', 'H2'], ['r', '']);
    for (const head of ['', 'New']) under(two, (o) => { o.columns.splice(1, 0, 'center'); o.rows = cells(['H1', head, 'H2'], ['r', '', '']); }, 1, 'H2');
  });
  it('a heading changed in its place stays the same column', () => {
    const [a, b, s] = team(start, 'a', 'b', 's');
    table(a, (o) => { o.rows[0][1].text = 'Yield (%)'; }).save(); table(b, (o) => { o.rows[1][1].text = 'TYPED'; }).save();
    sync(s, [a, b]);
    expect([tableOf(shared(s)), s.open.length]).toEqual([[['Substrate', 'Yield (%)', 'Temp'], ['Benz', 'TYPED', '']], 0]);
  });
});

describe('comments', () => {
  type On = 'flag' | 'note' | 'section' | 'resolved';
  const start = async (on: On): Promise<{ files: Files; anchor: string }> => {
    const p = new Person('x', fixture());
    let anchor = '';
    await app(p, async (s) => {
      if (on === 'note') anchor = await s.addFlagNote({ compound: C, field: 'yield' }, 'BEFORE', false);
      else if (on === 'section') anchor = await s.addFlagNote({ section: TEXT }, 'BEFORE', false);
      else { await s.setFlag(s.compound(C), 'yield', true, 'BEFORE'); anchor = s.allFlags()[0].anchor; if (on === 'resolved') await s.resolveFlag(anchor, true); }
    });
    return { files: p.files, anchor };
  };
  for (const on of ['flag', 'note', 'section', 'resolved'] as const) it(`the first answer to one that someone deletes waits (${on})`, async () => {
    const { files, anchor } = await start(on);
    for (const first of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      await app(a, (p) => p.deleteFlag(anchor)); await app(b, (p) => p.replyToFlag(anchor, 'ANSWER'));
      sync(s, both(a, b)[first]);
      const seen = (await opened(shared(s))).s.allFlags().some((f) => f.thread.replies.some((r) => r.text === 'ANSWER'));
      expect([seen, s.open.length]).toEqual([true, 1]);
    }
  });
  it('one deleted with no answer from anyone is gone', async () => {
    const { files, anchor } = await start('flag');
    const [a, b, s] = team(files, 'a', 'b', 's');
    await app(a, (p) => p.deleteFlag(anchor)); b.compound(C, (o) => { o.values.yield = { percent: '12' }; }).save();
    sync(s, [a, b]);
    expect([(await opened(shared(s))).s.allFlags().length, s.open.length]).toEqual([0, 0]);
  });
  it('opened again by one, with the other’s text of it waiting', async () => {
    const { files, anchor } = await start('flag');
    for (const first of [0, 1]) for (const who of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      for (const [p, w] of [[a, 'AAA'], [b, 'BBB']] as const) await app(p, async (x) => { await x.editFlagNote(anchor, null, w); await x.resolveFlag(anchor, true); });
      sync(s, both(a, b)[first]);
      await app([a, b][who], (x) => x.resolveFlag(anchor, false));
      sync(s, [[a, b][who], [b, a][who]]);
      kept(s, 'AAA', 'BBB');
    }
  });
  for (const on of ['compound', 'section'] as const) it(`on a ${on} that someone deletes`, async () => {
    for (const flag of [false, true]) for (const first of [0, 1]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      await app(a, (p) => (on === 'compound' ? p.deleteCompound(C) : p.deleteSection('s-c1aa3466')));
      await app(b, (p) => p.addFlagNote(on === 'compound' ? { compound: C, field: 'yield' } : { section: 's-c1aa3466' }, 'COMMENT', flag));
      sync(s, both(a, b)[first]);
      kept(s, 'COMMENT');
      expect(s.open.length).toBe(1);
    }
  });
  it('an answer that two people change apart', async () => {
    const { files, anchor } = await start('flag');
    const p = new Person('x', files);
    await app(p, (x) => x.replyToFlag(anchor, 'ANSWER'));
    const [a, b, s] = team(p.files, 'a', 'b', 's');
    await app(a, (x) => x.editFlagNote(anchor, 0, 'AAA')); await app(b, (x) => x.editFlagNote(anchor, 0, 'BBB'));
    sync(s, [a, b]);
    kept(s, 'AAA', 'BBB');
    expect([(await opened(shared(s))).s.allFlags()[0].thread.replies.map((r) => r.text), s.open.length]).toEqual([['AAA'], 1]);
  });
});

it('one paragraph that two people each wrote anew as several is not both one after the other', async () => {
  const p = new Person('x', fixture());
  await app(p, (x) => x.writeCompoundText(x.compound(C), 'procedure', 'The first way to do it.'));
  for (const first of [0, 1]) {
    const [a, b, s] = team(p.files, 'a', 'b', 's');
    await app(a, (x) => x.writeCompoundText(x.compound(C), 'procedure', 'AAA Heat overnight.\nFilter the solid.'));
    await app(b, (x) => x.writeCompoundText(x.compound(C), 'procedure', 'BBB Cool to zero.\nExtract the oil.'));
    sync(s, both(a, b)[first]);
    kept(s, 'AAA', 'BBB', 'Filter', 'Extract');
    expect(s.open.length).toBeGreaterThan(0);
  }
});

describe('a reference two people added', () => {
  const DOI = '10.1000/dup';
  const add = (id: string, title: string) => (p: SiProject) => p.updateReference({ id, title, doi: DOI, type: 'article' } as never);
  const edit = (what: object) => (p: SiProject) => p.updateReference({ ...p.references.find((r) => r.doi === DOI)!, ...what });
  it('changed by one, with what the other said still waiting', async () => {
    for (const first of [0, 1]) for (const who of [0, 1]) for (const what of [{ note: 'NOTE' }, { title: 'NOTE' }]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      await app(a, add('r-aaaa0001', 'AAA')); await app(b, add('r-bbbb0002', 'BBB'));
      sync(s, both(a, b)[first]);
      expect(s.open.length).toBe(1);
      await app([a, b][who], edit(what)); sync(s, [[a, b][who], [b, a][who]]);
      kept(s, 'NOTE', who ? 'AAA' : 'BBB');
    }
  });
  it('deleted by one goes, but not what the other said of it that waits', async () => {
    const said = [{ field: 'BBB' }, { title: 'BBB' }].map((x) => ({ id: 'r-bbbb0002', title: 'AAA', doi: DOI, type: 'article', ...x }));
    for (const [i, ref] of said.entries()) for (const first of [0, 1]) for (const who of [0, 1]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's');
      await app(a, add('r-aaaa0001', 'AAA')); await app(b, (p) => p.updateReference(ref as never));
      sync(s, both(a, b)[first]);
      const p = [a, b][who];
      await app(p, async (x) => { await x.deleteReference(x.references.find((r) => r.doi === DOI)!.id); });
      expect(p.h.state.entries.at(-1)!.exact).toBeUndefined();
      sync(s, [p, [b, a][who]]);
      expect([s.open.length, lostIn(s.h.state)]).toEqual([i, []]);
      if (i) kept(s, who ? 'AAA' : 'BBB'); else expect(dec(shared(s).get('references.json'))).not.toContain(DOI);
    }
  });
  it('decided, with a third one’s change to it still waiting', async () => {
    for (const choice of ['accept', 'reject'] as const) for (const first of [0, 1]) {
      const [a, b, c, s] = team(fixture(), 'a', 'b', 'c', 's');
      await app(a, add('r-aaaa0001', 'AAA')); await app(b, add('r-bbbb0002', 'BBB'));
      c.get(a); await app(c, edit({ title: 'CCC' })); await app(a, edit({ title: 'AA2' }));
      s.get(...(first ? [b, c, a] : [a, c, b]));
      const one = s.open.find((x) => x.accept.some((p) => p[2] !== undefined))!, others = s.open.filter((x) => x !== one), now = dec(shared(s).get('references.json'));
      // (what is shown, and what it says itself, is what this one is about)
      const words = ['CCC', 'AA2'].filter((w) => !now.includes(w) && !one.other!.includes(w) && others.some((x) => [...x.accept, ...x.reject].some(([k, e]) => !!e && !!s.h.state.version(k, e)?.value?.includes(w))));
      expect(words.length).toBe(1);
      s.decide(one, choice);
      kept(s, ...words);
    }
  });
});

describe('deciding one thing leaves the others open', () => {
  const toTrash = (p: Person, from: string): void => { p.files.set(`trash/t1/${T}.json`, p.files.get(from)!); p.files.delete(from); p.files.set('trash/t1/entry.json', enc('{}')); };
  it('a deleted table kept, whose caption two others changed', () => {
    const x = new Person('x', fixture()), content = x.path(TEXT, 'content.txt');
    x.text(content, () => `First line\n!table{${T}} Caption\nLast line`);
    for (const order of [['a', 'b', 'c'], ['c', 'b', 'a']]) {
      const [a, b, c, s] = team(x.files, 'a', 'b', 'c', 's'), all: Record<string, Person> = { a, b, c };
      toTrash(a, a.path(TEXT, TABLE)); a.text(content, (t) => t.replace(`!table{${T}} Caption\n`, '')).save();
      b.text(content, (t) => t.replace('Caption', 'BBB')).save(); c.text(content, (t) => t.replace('Caption', 'CCC')).save();
      s.get(...order.map((w) => all[w]));
      s.decide(s.open.find((o) => o.id.endsWith('|deleted'))!, 'reject');
      kept(s, 'BBB', 'CCC');
    }
  });
  it('a deleted comment kept, whose text two others changed', async () => {
    const x = new Person('x', fixture());
    let anchor = '';
    await app(x, async (p) => { await p.setFlag(p.compound(C), 'yield', true, 'BEFORE'); anchor = p.allFlags()[0].anchor; await p.replyToFlag(anchor, 'ANSWER'); });
    for (const order of [['a', 'b', 'c'], ['c', 'b', 'a']]) {
      const [a, b, c, s] = team(x.files, 'a', 'b', 'c', 's'), all: Record<string, Person> = { a, b, c };
      await app(a, (p) => p.deleteFlag(anchor)); await app(b, (p) => p.editFlagNote(anchor, null, 'BBB')); await app(c, (p) => p.editFlagNote(anchor, null, 'CCC'));
      s.get(...order.map((w) => all[w]));
      s.decide(s.open.find((o) => o.id.endsWith('|deleted'))!, 'reject');
      kept(s, 'BBB', 'CCC');
    }
  });
  it('a row or column that one lets go, while a third one typed in it', () => {
    const files = withTable(['left', 'left', 'left'], ['H1', 'H2', 'H3'], ['1a', '1b', '1c'], ['2a', '2b', '2c']);
    const cut = { row: (o: any) => { o.rows.splice(1, 1); }, column: (o: any) => { o.columns.splice(1, 1); for (const r of o.rows) r.splice(1, 1); } };
    for (const kind of ['row', 'column'] as const) for (const order of [['a', 'b', 'c'], ['c', 'b', 'a']]) for (const who of ['b', 'c']) {
      const [a, b, c, s] = team(files, 'a', 'b', 'c', 's'), all: Record<string, Person> = { a, b, c };
      table(a, cut[kind]).save();
      table(b, (o) => { o.rows[1][kind === 'row' ? 0 : 1].text = 'BBB'; }).save(); table(c, (o) => { o.rows[kind === 'row' ? 1 : 2][1].text = 'CCC'; }).save();
      s.get(...order.map((w) => all[w]));
      const p = all[who].get(s), mine = p.open.find((x) => x.id.includes(`+${who}|`));
      if (!mine) continue;
      p.decide(mine, 'reject'); s.get(p); for (const x of [a, b, c]) x.get(s);
      kept(s, who === 'b' ? 'CCC' : 'BBB');
    }
  });
});

it('a file attached again under the name of one that was removed, which someone changed meanwhile', async () => {
  const x = new Person('x', fixture());
  const attach = (text: string) => async (p: SiProject) => { const c = p.compound(C), n = await p.addAttachment(c, 'files', 'results.csv', enc(text)); ((c.data as any).values.files ??= []).push({ file: n }); await p.saveCompound(c); };
  await app(x, attach('BEFORE,1\n'));
  const path = [...x.files.keys()].find((k) => k.endsWith('files/results.csv'))!;
  for (const first of [0, 1]) {
    const [a, b, s] = team(x.files, 'a', 'b', 's');
    await app(a, (p) => p.removeAttachment(p.compound(C), ALL_FIELDS.get('files')!, 'results.csv'));
    b.files.set(path, enc('BBB,88\n')); b.save();
    sync(s, both(a, b)[first]);
    await app(a, attach('AAA,72\n'));
    sync(s, [a, b]);
    const texts = [...shared(s).values()].map(dec), waiting = s.open.flatMap((c) => [...c.accept, ...c.reject]).flatMap(([k, e]) => (e === null ? [] : [s.h.state.version(k, e)?.value ?? ''])).flatMap((v) => (v.startsWith('[[') ? (JSON.parse(v) as [string, string][]).map(([, h]) => dec(s.blobs.get(h))) : []));
    expect(['AAA', 'BBB'].filter((w) => ![...texts, ...waiting].some((t) => t.includes(w)))).toEqual([]);
  }
});

it('putting the project back to the version that is shown closes what waits', () => {
  const [a, b, s] = team(fixture(), 'a', 'b', 's');
  a.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save(); b.compound(C, (o) => { o.values.yield = { percent: '82' }; }).save();
  s.get(a).get(b);
  expect(s.open.length).toBe(1);
  addEntry(s.h.state, s.me, { ...restoring(s.h.state, 's', stateAt(s.h.state, 1), s.blobs), restored: 'a.1' });
  expect(s.open.length).toBe(0);
});

describe('damaged and hostile files', () => {
  const saved = (): { files: Files; s: Person } => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    a.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save(); b.compound(C, (o) => { o.values.yield = { percent: '82' }; }).save();
    s.get(b).get(a);
    return { files: new Map([...shared(s), ...historyFiles(s.h, s.blobs)]), s };
  };
  const changed = (files: Files, f: (o: any) => void): Files => { const o = JSON.parse(dec(files.get(HISTORY_FILE))); f(o); return new Map([...files, [HISTORY_FILE, enc(JSON.stringify(o))]]); };
  const damaged = (files: Files): void => expect(() => openHistory(files)).toThrow(HistoryError);
  it('a table with one very long row and very many empty ones is not filled up', () => {
    for (const columns of [['center'], Array(1600).fill('center')]) {
      const files = table(new Person('x', fixture()), (o) => { o.columns = columns; o.rows = [Array(1600).fill(null), ...Array.from({ length: 1599 }, () => [])]; }).files;
      const { history } = openHistory(files);
      expect([...history.state.regs()].length).toBeLessThan(50_000);
      const p = new Person('a', files);
      p.compound(C, (o) => { o.values.yield = { percent: '61' }; }).save();
    }
  });
  it('a history that names one thing many times in what it deleted', () => {
    const p = new Person('a', fixture());
    p.files.delete('front/cover_text.txt'); p.save();
    const files = new Map([...p.files, ...historyFiles(p.h, p.blobs)]);
    damaged(changed(files, (o) => { const [d] = o.entries[0].deletions, k = d.of[0]; o.entries[0].deletions = Array.from({ length: 40 }, () => ({ of: Array(40).fill(k), with: Array(40).fill(k), ids: [] })); }));
  });
  it('a history whose order was taken out or changed', () => {
    const { files } = saved();
    for (const ranks of [[], [null], [1], [2, 1]]) damaged(changed(files, (o) => { o.ranks = ranks; }));
  });
  it('a history that says someone replaced what they had not seen', () => {
    damaged(changed(saved().files, (o) => { const e = o.entries.find((x: any) => x.who === 'a'); e.changes[0].over.push('b.1'); }));
  });
  it('a history with a text where a value belongs', () => {
    damaged(changed(saved().files, (o) => { o.entries[0].exact = [[o.entries[0].changes[0].key.replace(/#.*/, '#/bad'), null, 'text', 'NOT JSON']]; }));
  });
  it('a waiting file whose contents are missing stops the merge', () => {
    const [a, b, s] = team(fixture(), 'a', 'b', 's'), mol = a.path(C, 'structure.mol');
    a.files.set(mol, enc('AAA')); a.save(); b.files.set(mol, enc('BBB')); b.save(); s.get(a).get(b);
    const files = new Map([...shared(s), ...[...historyFiles(s.h, s.blobs)].filter(([k]) => k === HISTORY_FILE)]);
    const { history, blobs } = openHistory(files);
    expect(() => mergeChecked(history, history, blobs)).toThrow('lose');
  });
  it('names that mean something to JavaScript are names like any other', () => {
    const own = JSON.parse('{"id":"r-bbbb0002","doi":"10.1000/dup","title":"B","type":"article","__proto__":"KEEP"}');
    const [a, b, s] = team(fixture(), 'a', 'b', 's');
    const add = (p: Person, r: unknown): void => { const l = p.files.get('references.json'); p.files.set('references.json', enc(JSON.stringify([...(l ? JSON.parse(dec(l)) : []), r]))); p.save(); };
    add(a, { id: 'r-aaaa0001', doi: '10.1000/dup', title: 'A', type: 'article' }); add(b, own);
    s.get(a).get(b);
    expect(isKept(s, 'KEEP')).toBe(true);
    expect(lostIn(s.h.state)).toEqual([]);
    expect(S).toBe('s-972b3c47');
  });
});

describe('what waits in something is not gone with it', () => {
  const two = (a: Person, b: Person): void => { for (const [p, w] of [[a, 'AAA'], [b, 'BBB']] as const) p.compound(C, (o) => { o.values.notes = { text: w }; }).save(); };
  it('when someone who has the other version deletes it', () => {
    for (const first of [0, 1]) for (const who of [0, 1]) {
      const [a, b, s] = team(fixture(), 'a', 'b', 's'), p = [a, b][who];
      two(a, b); sync(s, both(a, b)[first]);
      expect(s.open.length).toBe(1);
      trash(C)(p); p.save(); sync(s, [p, [b, a][who]]);
      kept(s, 'AAA', 'BBB');
      const del = s.open.find((c) => c.id.endsWith('|deleted'))!;
      s.decide(del, 'accept');
      // (in the Trash, with both)
      kept(s, 'AAA', 'BBB');
      expect([...shared(s).keys()].some((k) => k.startsWith('sections/') && k.includes(`/${C}_`))).toBe(false);
    }
  });
});
