// Three people doing anything to one SI project, in any order, their changes put together in any
// order (src/si/merge). What must hold is checked on the project's files alone, never by asking
// the engine why:
//
// - Everything typed is a word of its own. A word may only go when someone who had it before
//   them took it away, or decided against it; otherwise it is in the project or waits.
// - A decision, and going back on a save, touches only what it is about.
// - Every computer with the same changes has the same project, the same conflicts, and the same
//   view for each person, whatever way the changes came.
//
//   SI_MERGE_RUNS=200 SI_MERGE_FROM=1000 npx vitest run tests/si-merge-random

import { describe, expect, it } from 'vitest';
import { viewOf, type Conflict, type State } from '../src/si/merge/engine';
import { undoing } from '../src/si/merge/record';
import { addEntry, combine, openHistory, restore, type History } from '../src/si/merge/history';
import { lostIn, unreadable } from '../src/si/merge/check';
import { filesOf, itemsOf, type Files } from '../src/si/merge/items';
import { deleteColumn, deleteRow, insertColumn, insertRow, pasteCells } from '../src/si/tables';
import { fixture } from './si-merge-fixture';
import { C, C2, dec, dice, enc, GP, inApp as asInApp, ownCopy, Person, read, reopen, S, sameItems, shared } from './si-merge-helpers';

const TEXT = 's-c1aa3466', T = 't-1ece4eb2', TABLE = `tables/${T}.json`, OTHER = 's-d79a6040', SCHEMES = ['k-730d7f01', 'k-95c635ac'];
const FLAGS = 'chemweave-flags.json', ON = `c:${C}/yield`;
const WORD = /\bw\d+w\b/g;
const words = (t: string): string[] => (t.replace(/\\[nrt]/g, ' ').match(WORD) ?? []);
const isText = (k: string) => /\.(json|txt|mol|csv)$/.test(k);
/** The words in a project's files that are not in the Trash. */
const wordsIn = (f: Files): Set<string> => new Set([...f].filter(([k]) => !k.startsWith('trash/') && isText(k)).flatMap(([, b]) => words(dec(b))));

/** A small project, so that people meet: two compounds, four paragraphs, a table of three by three. `bare`: the table still to be filled in, and nobody has answered the comment. */
function small(bare = false): Files {
  const p = new Person('x', fixture());
  p.text(p.path(TEXT, 'content.txt'), () => `First line w1w\nSecond line w2w\nThird line w3w\n!table{${T}} Caption w4w\nLast line w5w`);
  p.json(p.path(TEXT, TABLE), (o) => { o.columns = ['center', 'center', 'center']; o.header_rows = 1; o.rows = [0, 1, 2].map((i) => [0, 1, 2].map((j) => ({ text: bare && i && j ? '' : `w${10 + i * 3 + j}w` }))); });
  p.files.set('references.json', enc('[\n  {\n    "id": "r-00000001",\n    "title": "w20w",\n    "doi": "10.1000/one"\n  }\n]\n'));
  p.files.set(FLAGS, enc(`{"version": 1, "threads": {${bare ? '' : `"${ON}": {"replies": [{"text": "w50w", "by": "x", "at": "1"}]}`}}, "notes": {}}\n`));
  p.compound(C, (o) => { o.flags = { yield: { comment: 'w51w', by: 'x', at: '1' } }; });
  p.json(p.path(S, 'section.json'), (o) => { o.id_table = ['w60w', 'w61w']; });
  for (const [id, n] of [[C, 30], [C2, 40]] as const) p.compound(id, (o) => { o.values.yield = { percent: `w${n}w` }; o.values.name = { text: `w${n + 1}w` }; o.values.nmr = [{ id: 'r-n1', text: `w${n + 2}w` }]; });
  return p.files;
}

interface Written { by: string; knew: Set<string> }

class Run {
  count = 100;
  /** Words that someone who had them before them took away, and who wrote each, knowing which. */
  removed = new Set<string>(); written = new Map<string, Written>();
  seen = new Map<string, Set<string>>();
  /** The words each entry put in the project of the one who made it. */
  made = new Map<string, Set<string>>();
  people: Person[]; file: Person;
  r: () => number;
  /** Whether they change tables in Chemweave, with other programs, or both. */
  how: 'app' | 'other' | 'both';
  /** The references each one was added beside. */
  refs = new Map<string, Set<string>>();
  /** The heading a value was typed under. */
  under = new Map<string, string[]>();
  /** What was put under another heading since: it is under one of the two, as long as nobody typed over either. */
  moved = new Set<string>();
  /** What was said in the row a value was typed in, and in no other row. */
  beside = new Map<string, string[]>();
  isBeside(v: string, rows: readonly (readonly any[])[], row: readonly any[], at: number): void { const said = (l: readonly any[]): string[] => words(l.map((x) => x?.text ?? '').join(' ')), others = new Set(rows.filter((x) => x !== row).flatMap(said)); this.beside.set(v, said(row.filter((_, i) => i !== at)).filter((w) => !others.has(w))); }
  log: string[] = [];
  constructor(readonly seed: number, base: Files) {
    this.r = dice(seed); this.how = (['app', 'other', 'both'] as const)[Math.floor(seed / 8) % 3];
    this.people = ['a', 'b', 'c'].map((w) => new Person(w, base));
    this.file = new Person('s', base);
    for (const p of this.people) this.seen.set(p.who, new Set(this.has(p)));
  }
  pick<X>(l: readonly X[]): X { return l[Math.floor(this.r() * l.length)]; }
  word(): string { return `w${++this.count}w`; }
  /** What some text says, and the files it names by their hashes. */
  saidBy(p: Person, t: string): string[] { return [...words(t), ...[...p.blobs].filter(([h]) => t.includes(h)).flatMap(([, b]) => words(dec(b)))]; }
  waits(p: Person): string[] { return this.saidBy(p, JSON.stringify(p.open)); }
  /** What someone has before them: their files, and what the conflicts say, which are shown beside what everyone else has. */
  has(p: Person): Set<string> { return new Set([...wordsIn(p.files), ...this.waits(p), ...wordsIn(shared(p))]); }
  look(p: Person): void { const s = this.seen.get(p.who); if (s) for (const w of this.has(p)) s.add(w); }

  madeBy(p: Person, before: Set<string>, after: Set<string>): void {
    const id = p.h.state.entries.filter((e) => e.who === p.who).at(-1)?.id;
    if (id && !this.made.has(id)) this.made.set(id, new Set([...after].filter((w) => !before.has(w))));
  }
  /** One person changes their files and saves. */
  save(p: Person, act: () => string | void): void {
    p.save();
    const files = wordsIn(p.files), waits = this.waits(p), other = shared(p), open = p.open, before = new Map(p.files);
    const what = act();
    if (!what) return;
    this.log.push(`${p.who}: ${what}`);
    const now = wordsIn(p.files), knew = new Set(this.seen.get(p.who));
    for (const w of files) if (!now.has(w)) this.removed.add(w);
    for (const w of now) if (!files.has(w) && !this.written.has(w) && Number(w.slice(1, -1)) > 100) this.written.set(w, { by: p.who, knew });
    p.save();
    expect([...now].filter((w) => !wordsIn(p.files).has(w)), 'what was typed is there after saving').toEqual([]);
    this.madeBy(p, files, now);
    const all = this.has(p);
    // (who takes something out as a whole takes out both versions of what waited in it)
    const scheme = /^deletes the scheme (k-\w+)/.exec(what)?.[1], page = [...before.keys()].find((k) => k.includes(`/${scheme}_`) && k.endsWith('/scheme.json'));
    const whole = /^deletes ([cs]-\w+)/.exec(what)?.[1] ?? (/^(deletes the table|rows|columns)/.test(what) ? TABLE : /^deletes the procedure/.test(what) ? GP : null);
    // (what is deleted for good goes with what waited in it, which they had before them)
    const inTrash = (key: string): boolean => [...before.keys()].some((k) => k.startsWith('trash/') && (k.includes(`/${key.slice(0, key.indexOf(':'))}_`) || key.startsWith(`:${k}`)));
    for (const o of open) if (/(for good|the table|the procedure)$/.test(what) ? o.key.includes(whole!) : what === 'empties the Trash' && inTrash(o.key)) for (const w of this.saidBy(p, JSON.stringify(o))) if (!all.has(w)) this.removed.add(w);
    const ids = whole ? [whole] : scheme && page ? [scheme, ...((JSON.parse(dec(before.get(page))).children ?? []) as string[])] : [];
    // (and who deletes a thread, the answers in it that they had before them)
    if (what === 'deletes the comments') for (const w of [...words(dec(other.get(FLAGS))), ...open.filter((c) => c.key.includes(FLAGS)).flatMap((c) => this.saidBy(p, JSON.stringify(c)))]) if (!all.has(w)) this.removed.add(w);
    // (and who takes out a column, what waited in it in a row that they had taken out)
    if (/^(columns|a very long row)/.test(what)) for (const v of p.h.state.entries.flatMap((e) => e.changes.flatMap((c) => p.h.state.version(c.key, e.id) ?? []))) { const col = /^(.*@)x\/[^/]+\/([^/]+)$/.exec(v.key); if (col && p.h.state.view(p.who).val(`${col[1]}c/${col[2]}`) === null) for (const w of words(v.value ?? '')) if (!all.has(w)) this.removed.add(w); }
    if (ids.length) for (const w of wordsIn(new Map([...other].filter(([k]) => ids.some((x) => k.includes(x)))))) if (!all.has(w)) this.removed.add(w);
    expect(waits.filter((w) => !all.has(w) && !this.removed.has(w)), `what waited still waits after ${what}`).toEqual([]);
    this.look(p);
  }
  /** One entry made without typing (a decision, going back), which may only touch `about`. */
  entry(p: Person, what: string, about: Set<string>, make: () => void): void {
    p.save();
    this.log.push(`${p.who}: ${what}`);
    const before = this.has(p), refs = (): string[] => { try { return (JSON.parse(dec(p.files.get('references.json')) || '[]') as { id: string }[]).map((o) => o.id); } catch { return []; } }, had = refs();
    make();
    // (a reference put back is put beside the ones they have)
    for (const id of refs()) if (!had.includes(id)) this.refs.set(id, new Set([...(this.refs.get(id) ?? []), ...had]));
    const after = this.has(p), kept = words(dec(filesOf(p.h.state.items, p.blobs, p.files).files.get(FLAGS)));
    // (answers that they had deleted, and that came back with the comment they take back, are there for everyone still)
    const gone = [...before].filter((w) => !after.has(w) && !kept.includes(w));
    expect(gone.filter((w) => !about.has(w) && !this.removed.has(w)), `${what} touches only what it is about`).toEqual([]);
    for (const w of gone) this.removed.add(w);
    this.madeBy(p, before, after);
    this.look(p);
  }
  /** Two cells were joined, which was taken back, while someone else wrote over the one that had been joined in: they had its words in the joined one. */
  parted(s: State): Set<string> {
    const said = (id: string, key: string): string => s.entries.find((x) => x.id === id)?.changes.find((x) => x.key === key)?.after ?? s.version(key, id)?.value ?? '';
    const joined = s.entries.flatMap((e) => e.changes.filter((c) => c.undo !== undefined && c.key.includes('#/rows@x/')).flatMap((c) => { const was = said(c.undo!, c.key); return /"(col|row)span"/.test(was) ? words(was) : []; }));
    if (!joined.length) return new Set();
    // (only what someone did write over)
    const over = new Set(s.entries.flatMap((e) => e.changes.filter((c) => c.undo === undefined && c.key.includes('#/rows@x/')).flatMap((c) => c.over.flatMap((id) => words(s.version(c.key, id)?.value ?? '')).filter((w) => !words(c.after ?? '').includes(w)))));
    return new Set(joined.filter((w) => over.has(w)));
  }
  get(p: Person, from: Person): void {
    p.save(); from.save();
    this.log.push(`${p.who} gets ${from.who}`);
    const before = this.has(p);
    p.get(from);
    const after = this.has(p);
    expect([...before].filter((w) => !after.has(w) && !this.removed.has(w) && !this.parted(p.h.state).has(w)), `${p.who} has all they had after getting ${from.who}`).toEqual([]);
    expect(lostIn(p.h.state, p.who), `the merge's own check after ${p.who} got ${from.who}`).toEqual([]);
    this.look(p);
  }
  wordsOfConflict(p: Person, c: Conflict): Set<string> {
    const out = new Set(this.saidBy(p, JSON.stringify(c)));
    // (a deletion is about all that is in what was deleted)
    const line = /\|(.*#\/rows)@([rc])\/([^|]+)\|deleted$/.exec(c.id);
    if (line) for (const k of p.h.state.regs()) if (k.startsWith(`${line[1]}@x/`) && k.split('@x/')[1].split('/')[line[2] === 'r' ? 0 : 1] === line[3]) for (const v of p.h.state.versions(k)) for (const w of words(v.value ?? '')) out.add(w);
    for (const id of c.ids ?? []) for (const [k, b] of [...p.files, ...shared(p)]) if (isText(k) && k.includes(id)) for (const w of words(dec(b))) out.add(w);
    if (c.kind === 'deleted') { const f = shared(p); for (const [k, b] of f) if (k.endsWith('/content.txt') || k.endsWith('/section.json') || k === 'references.json') for (const line of dec(b).split('\n')) if ((c.ids ?? []).some((id) => line.includes(id))) for (const w of words(line)) out.add(w); }
    if (c.kind === 'deleted') for (const s of [p.h.state.items, viewOf(p.h.state, p.who)]) for (const w of words(s.get(c.key)?.value ?? '')) out.add(w);
    // (and what waits in there)
    if (c.kind === 'deleted') for (const o of p.open) if ((c.ids ?? []).some((id) => o.key.includes(id))) for (const w of this.saidBy(p, JSON.stringify(o))) out.add(w);
    // (and the versions it is between)
    for (const [key, entry, text] of [...c.accept, ...c.reject]) for (const w of this.saidBy(p, text ?? (entry === null ? '' : p.h.state.version(key, entry)?.value) ?? '')) out.add(w);
    return out;
  }

  /** One thing one person does. */
  act(p: Person): void {
    const { r } = this, id = this.pick([C, C2]), dir = (x: string) => [...p.files.keys()].find((k) => k.startsWith('sections/') && k.includes(`/${x}_`))?.split('/').slice(0, 4).join('/');
    const there = !!dir(id), path = (x: string, rel: string) => [...p.files.keys()].find((k) => k.startsWith('sections/') && k.includes(`/${x}_`) && k.endsWith(`/${rel}`));
    const sec = path(S, 'section.json')?.includes(`/${S}_`) ? [...p.files.keys()].find((k) => k.startsWith(`sections/${S}_`) && k.endsWith('/section.json')) : undefined;
    const content = path(TEXT, 'content.txt'), tab = path(TEXT, TABLE);
    // (a table changed in Chemweave, which keeps what its rows and columns are called, or by another program that knows nothing of that)
    const inApp = this.how === 'app' || (this.how === 'both' && r() < 0.5), change = (f: (o: any) => void): void => { p.json(tab!, inApp ? asInApp(f) : f); };
    const lines = (f: (l: string[]) => void) => { if (!content) return; p.text(content, (t) => { const l = t.split('\n'); f(l); return l.join('\n'); }); };
    // (the line a table is at is only taken out with the table)
    const free = (l: string[]) => l.map((x, i) => (x.startsWith('!table{') ? -1 : i)).filter((i) => i >= 0);
    const toTrash = (from: string, name: string): void => { const e = `trash/t${++this.count}`; for (const [k, b] of [...p.files]) if (k === from || k.startsWith(from + '/')) { p.files.delete(k); p.files.set(`${e}/${name}${k.slice(from.length)}`, b); } p.files.set(`${e}/entry.json`, enc('{}')); };
    const unlist = (x: string): void => { for (const k of [...p.files.keys()]) if (/^sections\/.*\/(section|scheme)\.json$/.test(k)) { const f = k.endsWith('section.json') ? 'compound_order' : 'children'; if (JSON.parse(dec(p.files.get(k)))[f]?.includes(x)) p.json(k, (o) => { o[f] = o[f].filter((v: string) => v !== x); }); } };
    const moveTo = (section: string): string | void => {
      const from = dir(id), to = [...p.files.keys()].find((k) => k.startsWith(`sections/${section}_`) && k.endsWith('/section.json'));
      if (!from || !to || to.startsWith(from.split('/').slice(0, 2).join('/'))) return;
      const name = from.split('/')[3];
      for (const [k, b] of [...p.files]) if (k.startsWith(from + '/')) { p.files.delete(k); p.files.set(`${to.replace(/section\.json$/, 'compounds/')}${name}${k.slice(from.length)}`, b); }
      unlist(id); p.json(to, (o) => { o.compound_order = [...(o.compound_order ?? []), id]; });
      return `moves ${id} to ${section}`;
    };
    const hasComment = (): boolean => !!path(C, 'compound.json') && (!!read(p.files, C).flags?.yield || !!JSON.parse(dec(p.files.get(FLAGS))).threads[ON]?.resolved);
    const acts: [weight: number, f: () => string | void][] = [
      [3, () => { if (!there) return; const v = this.word(); p.compound(id, (o) => { o.values.yield = { percent: v }; }); return `yield ${id} ${v}`; }],
      [2, () => { if (!there) return; const v = this.word(); p.compound(id, (o) => { o.values.hrms = { found: v }; }); return `hrms ${id} ${v}`; }],
      [2, () => { if (!there) return; const v = this.word(); p.files.set(`${dir(id)}/structure.mol`, enc(v)); return `structure ${id} ${v}`; }],
      [2, () => { if (!there) return; const v = this.word(), x = r(); p.compound(id, (o) => { const l = (o.values.nmr = o.values.nmr ?? []); if (x < 0.3) l.pop(); else if (x < 0.6 && l.length) l[0].text = v; else l.push({ id: `r-${v}`, text: v }); }); return `nmr ${id} ${x < 0.3 ? 'less' : v}`; }],
      [4, () => { const v = this.word(); lines((l) => { const f = free(l), i = this.pick(f); if (f.length) l[i] = r() < 0.5 ? `${l[i]} ${v}` : `Typed anew ${v}`; }); return `edits a line ${v}`; }],
      [2, () => { const v = this.word(); lines((l) => l.splice(Math.floor(r() * (l.length + 1)), 0, `A new line ${v}`)); return `adds a line ${v}`; }],
      [2, () => { lines((l) => { const f = free(l), i = this.pick(f); if (f.length > 1) l.splice(i, r() < 0.5 && f.includes(i + 1) ? 2 : 1); }); return 'takes lines out'; }],
      [2, () => { const v = this.word(), u = this.word(); lines((l) => { const f = free(l), i = f.length ? this.pick(f) : l.length; l.splice(i, f.includes(i + 1) ? 2 : 1, `Rewritten ${v}`, ...(r() < 0.5 ? [`and more ${u}`] : [])); }); return `rewrites lines ${v} ${u}`; }],
      [1, () => { lines((l) => { const f = free(l); if (f.length) l.push(...l.splice(this.pick(f), 1)); }); return 'moves a line'; }],
      [4, () => { if (!tab) return; const v = this.word(); change((o) => { const row = this.pick(o.rows as any[][]), i = Math.floor(r() * row.length); if (row[i] && row !== o.rows[0]) { this.under.set(v, words(o.rows[0][i]?.text ?? '')); this.isBeside(v, o.rows, row, i); } if (row[i]) row[i].text = r() < 0.5 ? `${row[i].text} ${v}` : v; }); return `types a cell ${v}`; }],
      [1, () => { if (!tab) return; const v = this.word(), x = r(); change((o) => { const l = o.rows as any[][], i = 1 + Math.floor(r() * (l.length - 1)); if (inApp && x < 0.8) { if (x < 0.5 || l.length < 3) { insertRow(o, i); for (const k of l[i]) if (k) k.text = v; } else deleteRow(o, i); } else if (x < 0.5 || l.length < 3) l.splice(i, 0, l[0].map(() => ({ text: v }))); else if (x < 0.8) l.splice(i, 1); else if (inApp) { const to = JSON.parse(JSON.stringify(l)) as any[][]; to.push(...to.splice(i, 1)); pasteCells(o, 1, 0, to.slice(1)); } else l.push(...l.splice(i, 1)); }); return `rows ${v}`; }],
      [1, () => { if (!tab) return; const v = this.word(), x = r(); change((o) => { if ((o.rows as any[][]).some((w) => w.some((k) => !k))) return; const at = Math.floor(r() * o.columns.length); if (inApp) { if (x < 0.6 || o.columns.length < 3) { insertColumn(o, at); for (const w of o.rows) if (w[at]) w[at].text = v; } else deleteColumn(o, at); return; } if (x < 0.6 || o.columns.length < 3) { o.columns.splice(at, 0, 'left'); for (const w of o.rows) w.splice(at, 0, { text: v }); } else { o.columns.splice(at, 1); for (const w of o.rows) w.splice(at, 1); } }); return `columns ${v}`; }],
      [1, () => { if (!tab) return; change((o) => { const w = this.pick(o.rows as any[][]); if (w.length > 1 && w[0] && w[1] && !w[0].colspan && !w[1].colspan) { w[0].colspan = 2; w[0].text += ` ${w[1].text}`; w[1] = null; } else if (w[0]?.colspan === 2) { delete w[0].colspan; w[1] = { text: '' }; } }); return 'joins or splits cells'; }],
      [1, () => { if (!tab || !content) return; toTrash(tab, `${T}.json`); lines((l) => { const i = l.findIndex((x) => x.startsWith('!table{')); if (i >= 0) l.splice(i, 1); }); return 'deletes the table'; }],
      [2, () => { const v = this.word(), x = this.seed % 8 === 5 ? 0.45 + r() * 0.3 : r(), l = JSON.parse(dec(p.files.get('references.json')) || '[]') as any[], ref = `r-0000${this.count}`;
        // (two added apart with one DOI are one, with what each says; a word of its own in a field of its own)
        this.refs.set(ref, new Set(l.map((o) => o.id))); l.push({ id: ref, ...(x < 0.5 ? { title: 'T', [`field-${this.count}`]: v } : { title: v }), doi: x < 0.7 ? '10.1000/two' : `10.1000/${v}` });
        p.files.set('references.json', enc(JSON.stringify(l, null, 2) + '\n')); return `adds a reference ${v}`; }],
      [2, () => { const l = JSON.parse(dec(p.files.get('references.json')) || '[]') as any[]; if (!l.length) return; if (r() < 0.6) l.splice(Math.floor(r() * l.length), 1); else this.pick(l).title = this.word(); p.files.set('references.json', enc(JSON.stringify(l, null, 2) + '\n')); return 'changes the references'; }],
      [1, () => { if (!there) return; const l = JSON.parse(dec(p.files.get('references.json')) || '[]') as any[]; if (!l.length) return; const x = this.pick(l).id, v = this.word(); p.compound(id, (o) => { o.values.notes = { text: `${v}\n${x} cited` }; }); return `cites ${x} ${v}`; }],
      [3, () => { const from = dir(id); if (!from) return; toTrash(from, from.split('/')[3]); unlist(id); return `deletes ${id}`; }],
      [1, () => { const from = dir(id); if (!from) return; for (const k of [...p.files.keys()]) if (k.startsWith(from + '/')) p.files.delete(k); unlist(id); return `deletes ${id} for good`; }],
      [0.4, () => { if (!sec) return; const d = sec.split('/').slice(0, 2).join('/'); toTrash(d, d.split('/')[1]); p.json('project.json', (o) => { o.section_tree = o.section_tree.filter((x: any) => x.id !== S); }); return `deletes ${S}`; }],
      [1, () => { let n = 0; for (const k of [...p.files.keys()]) if (k.startsWith('trash/')) { p.files.delete(k); n++; } return n ? 'empties the Trash' : undefined; }],
      [3, () => {
        // (not a scheme's, which has more in its entry)
        const d = [...p.files.keys()].map((k) => /^(trash\/[^/]+)\/([cs]-[^/]+)\/(compound|section)\.json$/.exec(k)).find((m) => m && ![...p.files.keys()].some((k) => k.startsWith(`${m[1]}/k-`)));
        if (!d) return;
        const [, e, name, kind] = d;
        if (kind === 'compound' && !sec) return;
        const to = kind === 'section' ? `sections/${name}` : `${sec!.replace(/section\.json$/, 'compounds/')}${name}`;
        for (const [k, b] of [...p.files]) if (k.startsWith(`${e}/`)) { p.files.delete(k); if (k !== `${e}/entry.json`) p.files.set(to + k.slice(e.length + 1 + name.length), b); }
        const x = name.split('_')[0];
        if (kind === 'section') p.json('project.json', (o) => { o.section_tree.push({ id: x }); }); else { unlist(x); p.json(sec!, (o) => { o.compound_order.push(x); }); }
        return `puts ${x} back`;
      }],
      [2, () => { if (!sec || !there) return; p.json(sec, (o) => { const l = o.compound_order as string[]; if (l.includes(id)) l.splice(l.indexOf(id), 1); else return; l.splice(Math.floor(r() * (l.length + 1)), 0, id); }); return `moves ${id} in the order`; }],
      [2, () => { const k = path(this.pick(SCHEMES), 'scheme.json'), from = dir(id); if (!k || !from || !from.startsWith(k.split('/').slice(0, 2).join('/'))) return; unlist(id); p.json(k, (o) => { o.children = [...(o.children ?? []), id]; }); return `puts ${id} in a scheme`; }],
      [1, () => moveTo(this.pick([S, OTHER]))],
      [1, () => { const g = path(S, `procedures/${GP}.txt`); if (!g || !sec) return; const v = this.word(); if (r() < 0.6) { p.text(g, (t) => `${t} ${v}`); return `procedure ${v}`; } toTrash(g, `${GP}.txt`); p.json(sec, (o) => { o.general_procedures = (o.general_procedures ?? []).filter((x: any) => x.id !== GP); }); return 'deletes the procedure'; }],
      [1, () => { const v = this.word(); p.json('project.json', (o) => { o.title = v; if (r() < 0.5) o.section_tree.push(...o.section_tree.splice(0, 1)); }); return `title ${v}`; }],
      // comments: answered, resolved, opened again, deleted; a field flagged
      [3, () => { if (!hasComment()) return; const v = this.word(); p.json(FLAGS, (o) => { (o.threads[ON] ??= { replies: [] }).replies.push({ text: v, by: p.who, at: v }); }); return `replies ${v}`; }],
      [1, () => { if (!dir(C)) return; const v = this.word(); p.compound(C, (o) => { (o.flags ??= {}).yield = { comment: v, by: p.who, at: v }; }); return `flags ${v}`; }],
      [1.5, () => { const k = path(C, 'compound.json'), flag = k ? read(p.files, C).flags?.yield : null; if (!flag) return; const x = r() < 0.8; if (x && JSON.parse(dec(p.files.get(FLAGS))).threads[ON]?.resolved) return; p.json(FLAGS, (o) => { if (!x) delete o.threads[ON]; else (o.threads[ON] ??= { replies: [] }).resolved = { by: p.who, at: String(this.count), flag }; }).compound(C, (o) => { delete o.flags.yield; }); return x ? 'resolves the comment' : 'deletes the comments'; }],
      [0.7, () => { const t = JSON.parse(dec(p.files.get(FLAGS))).threads[ON]; if (!t?.resolved?.flag || !path(C, 'compound.json') || read(p.files, C).flags?.yield) return; p.json(FLAGS, (o) => { delete o.threads[ON].resolved; }).compound(C, (o) => { (o.flags ??= {}).yield = t.resolved.flag; }); return 'opens the comment again'; }],
      [0.5, () => { if (!JSON.parse(dec(p.files.get(FLAGS))).threads[ON]) return; p.json(FLAGS, (o) => { delete o.threads[ON]; }); return 'deletes the comments'; }],
      // the ID table: a row named, emptied (the last ones are cut off), one put in
      [2, () => { if (!sec) return; const v = this.word(), x = r(); p.json(sec, (o) => { const l = (o.id_table ??= []) as string[], i = Math.floor(r() * (l.length + 1)); if (x < 0.6) l[i] = v; else if (x < 0.8) l[Math.min(i, l.length - 1)] = ''; else l.splice(i, 0, v); while (l.length && !l.at(-1)) l.pop(); }); return `names a row ${v}`; }],
      // the comment deleted, with its answers or before there are any
      [1.5, () => { const k = path(C, 'compound.json'); if (!k || !hasComment()) return; if (read(p.files, C).flags?.yield) p.compound(C, (o) => { delete o.flags.yield; }); p.json(FLAGS, (o) => { delete o.threads[ON]; }); return 'deletes the comments'; }],
      // the table pasted again, its columns in another order: with their cells, or still empty
      [2, () => { if (!tab) return; const v = this.word(), x = r(); let ok = false; change((o) => { const l = o.rows as any[][], n = o.columns.length; if (n < 2 || l.some((w) => w.some((k) => !k || k.colspan))) return; ok = true; const [i, j] = [Math.floor(r() * n), Math.floor(r() * n)]; if (inApp) { const to = JSON.parse(JSON.stringify(l)) as any[][]; for (const w of to) { w.splice(j, 0, ...w.splice(i, 1)); if (x < 0.4) w.push({ text: w === to[0] ? v : '' }); } pasteCells(o, 0, 0, to); return; } for (const w of [o.columns, ...l]) w.splice(j, 0, ...w.splice(i, 1)); if (x < 0.4) { o.columns.push('center'); l.forEach((w, q) => w.push({ text: q ? '' : v })); } }); return ok ? `pastes the table ${v}` : undefined; }],
      // its rows in another order, sometimes with a new column, or with what was still empty filled in
      [2, () => { if (!tab) return; const x = r(); let ok = false; change((o) => { const l = o.rows as any[][], body = l.slice(1), n = o.columns.length; if (body.length < 2 || l.some((w) => w.length !== n || w.some((k) => !k || k.colspan))) return; ok = true; for (let i = body.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [body[i], body[j]] = [body[j], body[i]]; } if (x < 0.4) for (const w of body) { const i = w.findIndex((k) => !k.text); if (i > 0) { const v = this.word(); this.under.set(v, words(l[0][i].text)); this.isBeside(v, l, w, i); w[i].text = v; } } if (inApp) pasteCells(o, 1, 0, JSON.parse(JSON.stringify(body))); else o.rows = [l[0], ...body]; if (x > 0.7) { if (!inApp) o.columns.push('center'); if (inApp) insertColumn(o, n); for (const w of o.rows) if (inApp) w[n].text = this.word(); else w.push({ text: this.word() }); } }); return ok ? 'sorts the table' : undefined; }],
      // what is in two columns exchanged, under their headings
      [0.7, () => { if (!tab) return; let ok = false; change((o) => { const l = o.rows as any[][], n = o.columns.length; if (n < 2 || l.some((w) => w.length !== n || w.some((k) => !k || k.colspan))) return; ok = true; const i = Math.floor(r() * n), j = (i + 1 + Math.floor(r() * (n - 1))) % n; for (const w of l.slice(1)) { for (const [k, to] of [[i, j], [j, i]]) for (const v of words(w[k].text)) if (this.under.has(v)) { this.under.set(v, [...this.under.get(v)!, ...words(l[0][to].text)]); this.moved.add(v); } [w[i], w[j]] = [w[j], w[i]]; } }); return ok ? 'exchanges two columns’ cells' : undefined; }],
      [0.7, () => { if (!tab) return; change((o) => { for (const w of (o.rows as any[][]).slice(1)) for (const k of w.slice(1)) if (k) k.text = ''; }); return 'empties the cells'; }],
      // one row very long, which makes the table one piece, and short again
      [0.7, () => { if (!tab) return; const v = this.word(); change((o) => { const l = o.rows as any[][], i = l.findIndex((w) => w.length > 100); if (i >= 0) l[i].splice(o.columns.length); else this.pick(l).push(...Array.from({ length: 150 }, () => ({ text: '' })), { text: v }); }); return `a very long row ${v}`; }],
      // the same words again and again
      [1.5, () => { if (!tab) return; change((o) => { const c = this.pick((o.rows as any[][]).slice(1).flat()); if (c) c.text = 'the same'; }); return 'types the same in a cell'; }],
      [1.5, () => { lines((l) => l.splice(Math.floor(r() * (l.length + 1)), 0, 'The same line')); return 'adds the same line'; }],
      // a row with nothing in it, and how an empty cell is set
      [1, () => { if (!tab) return; change((o) => { if (inApp) insertRow(o, o.rows.length); else o.rows.push(o.columns.map(() => ({ text: '' }))); }); return 'an empty row'; }],
      [1, () => { if (!tab) return; const v = this.word(); change((o) => { const c = (o.rows as any[][]).flat().find((k) => k?.text === ''); if (c) c.color = v; }); return `sets an empty cell ${v}`; }],
      [1.5, () => { if (!there) return; const k = `${dir(id)}/procedure.txt`, t = p.files.get(k), v = this.word(); p.files.set(k, enc(t && r() < 0.7 ? `${dec(t)}\nThen ${v}` : `First ${v}`)); return `writes a procedure ${v}`; }],
      [0.5, () => { const k = path(this.pick(SCHEMES), 'scheme.json'), x = k?.split('/')[3].split('_')[0]; if (!k || !x) return; const e = `trash/t${++this.count}`; for (const one of [x, ...(read(p.files, x, 'scheme.json').children ?? []) as string[]]) { const from = dir(one); if (from) for (const [q, b] of [...p.files]) if (q.startsWith(`${from}/`)) { p.files.delete(q); p.files.set(`${e}/${from.split('/')[3]}${q.slice(from.length)}`, b); } } p.files.set(`${e}/entry.json`, enc('{}')); for (const q of [...p.files.keys()]) if (/^sections\/[^/]+\/section\.json$/.test(q) && JSON.parse(dec(p.files.get(q))).compound_order?.includes(x)) p.json(q, (o) => { o.compound_order = o.compound_order.filter((z: string) => z !== x); }); return `deletes the scheme ${x}`; }],
      // a file attached, changed, taken out and attached again
      [3, () => { if (!there) return; const k = `${dir(id)}/files/results.csv`, v = this.word(); if (p.files.has(k) && r() < 0.4) { p.files.delete(k); return `takes the file of ${id} out`; } p.files.set(k, enc(v)); return `attaches a file ${v}`; }],
      // typed again where something of someone else waits beside it
      [p.open.length ? 5 : 0, () => {
        const about = [...this.wordsOfConflict(p, this.pick(p.open))], at = [...p.files].flatMap(([k, b]) => (k.startsWith('sections/') || k === 'references.json' || k === FLAGS || k === 'project.json') && isText(k) ? about.filter((w) => dec(b).includes(w)).map((w) => [k, w]) : []);
        if (!at.length) return;
        const [k, w] = this.pick(at), v = this.word(), own = this.under.get(w);
        if (own) this.under.set(v, own);
        const row = this.beside.get(w); if (row) this.beside.set(v, row);
        p.files.set(k, enc(dec(p.files.get(k)).replace(w, v))); return `types ${v} for ${w}, where something waits`;
      }],
      [0.5, () => { const v = this.word(); p.files.set('front/cover_text.txt', r() < 0.5 ? new Uint8Array([0xff, 0xfe, 0x00, Math.floor(r() * 256)]) : enc(`cover ${v}`)); return `the cover ${v}`; }],
    ];
    // (every fourth run is mostly about comments, the ID table, empty rows, procedures and schemes: they meet too seldom otherwise)
    if (this.seed % 4 === 0) for (const x of acts) if (!/ON\]|id_table|empty|procedure\.txt|SCHEMES|flags|FLAGS/.test(x[1].toString()) && !/p\.open/.test(x[1].toString())) x[0] *= 0.15;
    // (and the next one about one table, or about references)
    if (this.seed % 4 === 1) { const on = this.seed % 8 === 1 ? /\btab\b|p\.open/ : /references\.json|p\.open/; for (const x of acts) if (!on.test(x[1].toString())) x[0] *= 0.1; }
    let at = r() * acts.reduce((n, [w]) => n + w, 0);
    const chosen = acts.find(([w]) => (at -= w) < 0) ?? acts[0];
    this.save(p, chosen[1]);
  }
  decide(p: Person): void {
    p.save();
    if (!p.open.length) return;
    const c = this.pick(p.open), choice = this.r() < 0.5 ? 'accept' : 'reject', n = p.open.length;
    this.entry(p, `${choice}s ${c.id} (${c.kind})`, this.wordsOfConflict(p, c), () => p.decide(c, choice));
    if (c.kind !== 'deleted') expect(p.open.filter((x) => x.id === c.id && c.kind !== 'check').length < 1 || p.open.length < n, `the ${c.kind} conflict is decided`).toBe(true);
  }
  /** On second thought: another choice for something decided before. */
  again(p: Person): void {
    p.save();
    const old = p.h.state.conflicts.filter((c) => c.state !== 'open');
    if (!old.length) return;
    const c = this.pick(old), choice = c.state === 'accepted' ? 'reject' : 'accept';
    const about = this.wordsOfConflict(p, c);
    this.entry(p, `now ${choice}s ${c.id} (${c.kind})`, about, () => p.decide(c, choice));
  }
  undo(p: Person): void {
    p.save();
    const mine = p.h.state.entries.filter((e) => e.who === p.who && e.changes.length);
    if (!mine.length) return;
    const e = this.pick(mine.slice(-3));
    const u = undoing(p.h.state, p.who, e);
    if (!u.changes.length) return;
    // (only what that save itself wrote may go: what others typed since stays)
    this.entry(p, `goes back on ${e.id}`, new Set([...words(JSON.stringify(e.changes)), ...(this.made.get(e.id) ?? [])]), () => { addEntry(p.h.state, p.me, u); p.show(); });
  }
  restore(p: Person): void {
    p.save();
    const n = p.h.state.entries.length, to = Math.floor(this.r() * (n + 1));
    this.entry(p, `restores version ${to}`, this.has(p), () => { restore(p.h, p.me, to, p.blobs); p.show(); });
    expect(p.open.map((c) => c.id), 'nothing waits after restoring').toEqual([]);
  }

  /** What must hold for one computer's copy. */
  check(h: History, blobs: Person['blobs'], name: string): void {
    expect([lostIn(h.state), unreadable(h.state.items, blobs)], `${name}: the merge's own check`).toEqual([[], []]);
    const s = h.state, got = filesOf(s.items, blobs, new Map()), f = got.files;
    expect(got.missing, `${name}: all files`).toEqual([]);
    const open = s.conflicts.filter((c) => c.state === 'open'), say = (x: unknown): string[] => { const t = JSON.stringify(x); return [...words(t), ...[...blobs].filter(([h]) => t.includes(h)).flatMap(([, b]) => words(dec(b)))]; };
    const versions = open.flatMap((c) => [...c.accept, ...c.reject]).map(([k, e]) => (e === null ? null : s.version(k, e)?.value));
    const all = new Set([...wordsIn(f), ...say(open), ...say(versions)]), known = new Set(s.entries.flatMap((e) => say(e.changes)));
    const parted = this.parted(s);
    expect([...known].filter((w) => !all.has(w) && !this.removed.has(w) && !parted.has(w)), `${name}: nothing is lost`).toEqual([]);
    expect([...f.keys()].filter((k) => k.startsWith('recovered/')), name).toEqual([]);
    sameItems(itemsOf(f).items, s.items);
    const has = (x: string) => [...f.keys()].some((k) => k.startsWith('sections/') && k.includes(`/${x}_`));
    if (has(TEXT)) {
      const tab = [...f.keys()].some((k) => k.startsWith('sections/') && k.endsWith(TABLE)), text = read(new Map([...f].map(([k, b]) => [k, k.endsWith('content.txt') ? enc(JSON.stringify(dec(b))) : b])), TEXT, 'content.txt') as string;
      expect(text.includes(`!table{${T}}`), `${name}: a table is in the text when it is there`).toBe(tab);
      expect(text.split(`!table{${T}}`).length, name).toBeLessThan(3);
      if (tab) {
        const o = read(f, TEXT, TABLE), heads = o.rows[0].map((x: any) => words(x?.text ?? '')) as string[][];
        // (cells that were joined say what others said)
        const joined = this.log.some((l) => l.includes('joins or'));
        if (!joined && o.header_rows !== 0) for (const row of o.rows.slice(1)) row.forEach((x: any, i: number) => { for (const w of words(x?.text ?? '')) { const own = this.under.get(w) ?? []; if (this.moved.has(w) ? own.every((y) => heads.some((h) => h.includes(y))) : heads.some((h) => h.some((y) => own.includes(y)))) expect(heads[i]?.some((y) => own.includes(y)), `${name}: ${w} is under its heading ${own}`).toBe(true); } });
        const said = (o.rows as any[][]).slice(1).map((x) => words(x.map((k) => k?.text ?? '').join(' ')));
        if (!joined) for (const [w, own] of this.beside) { const at = said.filter((x) => x.includes(w)); if (at.length && said.some((x) => own.some((y) => x.includes(y)))) expect(at.some((x) => own.some((y) => x.includes(y))), `${name}: ${w} is in the row that says ${own}`).toBe(true); }
        if (!this.log.some((l) => l.includes('very long row'))) expect(o.rows.map((x: unknown[]) => x.length), `${name}: every row has all columns`).toEqual(o.rows.map(() => o.columns.length));
        for (const row of o.rows) row.forEach((x: any, i: number) => { if (x?.colspan === 2) expect(row[i + 1], `${name}: a joined cell covers nothing`).toBeNull(); else if (!x) expect(row[i - 1]?.colspan, `${name}: a hole in the table`).toBe(2); });
      }
    }
    const refs = JSON.parse(dec(f.get('references.json')) || '[]') as any[];
    // (twice only when the one who added the second had the first, or took it out and that waits for an answer)
    const knew = (x: any, z: any): boolean => !!this.refs.get(x.id)?.has(z.id);
    const waits = (x: any): boolean => open.some((c) => c.id.endsWith(`|:references.json#/${x.id}`));
    // (or taken back by who added it, before the second was added, while someone else changed it: that brings it back)
    const isBack = (x: any): boolean => s.versions(`:references.json#/${x.id}`).some((v) => !!v.undo);
    expect(refs.filter((x, i) => refs.some((z, j) => j < i && z.doi === x.doi && !knew(x, z) && !knew(z, x) && !waits(x) && !waits(z) && !isBack(x) && !isBack(z))), `${name}: a reference is there once`).toEqual([]);
    // an answer nobody can see is as good as lost
    if (has(C)) { const t = JSON.parse(dec(f.get(FLAGS))).threads[ON]; if (t?.replies.length) expect(!!t.resolved || !!read(f, C).flags?.yield, `${name}: answers go with a comment`).toBe(true); }
    // each compound is in one list, of the section it is in
    const lists = [...f].filter(([k]) => /^sections\/.*\/(section|scheme)\.json$/.test(k)).flatMap(([k, b]) => { const o = JSON.parse(dec(b)); return ((o.compound_order ?? o.children ?? []) as string[]).map((x) => [x, k.split('/')[1]]); });
    for (const id of [C, C2]) expect(lists.filter(([x]) => x === id).length, `${name}: ${id} is listed`).toBe(has(id) ? 1 : 0);
    // a structure and data typed apart are to be checked
    for (const id of [C, C2]) if (has(id)) {
      const m = words(dec(f.get([...f.keys()].find((k) => k.startsWith('sections/') && k.includes(`/${id}_`) && k.endsWith('/structure.mol'))!)))[0], x = words(read(f, id).values.hrms?.found ?? '')[0];
      const [wm, wx] = [this.written.get(m), this.written.get(x)];
      if (wm && wx && wm.by !== wx.by && !wm.knew.has(x) && !wx.knew.has(m)) expect(s.conflicts.some((c) => c.kind === 'check' && c.ids?.includes(id)), `${name}: ${id}'s ${m} and ${x} are to be checked`).toBe(true);
    }
  }
  finish(): void {
    // (a piece that is kept as it was written, as the engine would not write it, would hide what goes wrong)
    // (but for how cells are joined, once columns came between them: that is said as a whole)
    const joined = this.log.some((l) => l.includes('joins or'));
    for (const p of this.people) for (const e of p.h.state.entries) expect(e.exact?.filter(([k]) => !(joined && k.includes(TABLE))) ?? [], `${e.id} says all there is`).toEqual([]);
    const before = this.people.map((p) => { p.save(); return p.files; });
    const blobs = new Map(this.people.flatMap((p) => [...p.blobs]));
    const copies = [...this.people.map((p) => p.h), this.file.h];
    // everything put together in many orders
    const all = Array.from({ length: 4 }, () => { const l = [...copies]; let h = l.splice(Math.floor(this.r() * l.length), 1)[0]; while (l.length) { const o = l.splice(Math.floor(this.r() * l.length), 1)[0]; h = this.r() < 0.5 ? combine(h, o) : combine(o, h); } return h; });
    this.check(all[0], blobs, 'together');
    for (const h of all.slice(1)) {
      sameItems(h.state.items, all[0].state.items);
      expect(h.state.conflicts).toEqual(all[0].state.conflicts);
      for (const p of this.people) sameItems(viewOf(h.state, p.who), viewOf(all[0].state, p.who));
    }
    // nobody who has something before them deleted it (unless someone took back that it stays, which they get only now)
    const isDue = (id: string): boolean => all[0].state.versions(`${id}@in`).some((v) => !!v.undo);
    this.people.forEach((p, i) => { for (const c of all[0].state.conflicts) if (c.state === 'open' && c.kind === 'deleted' && c.who === p.who) for (const id of [C, C2]) if (c.ids?.includes(id) && !isDue(id)) expect([...before[i].keys()].some((k) => k.startsWith('sections/') && k.includes(`/${id}_`)), `${p.who} has ${id}, and does not delete it`).toBe(false); });
    // the shared project written and read again
    const p = new Person('t', small()); p.h = all[0]; p.blobs = blobs; p.files = new Map();
    const got = openHistory(reopen(p));
    expect(got.outside).toBeNull();
    sameItems(got.history.state.items, all[0].state.items);
    expect(got.history.state.conflicts).toEqual(all[0].state.conflicts);
  }
}

describe('three people doing anything', () => {
  const full = small(), bare = small(true), unheaded = new Person('x', small(true)).json([...bare.keys()].find((k) => k.endsWith(`/${TABLE}`))!, (o) => { o.header_rows = 0; }).files, from = Number(process.env.SI_MERGE_FROM) || 0;
  it.each(Array.from({ length: Number(process.env.SI_MERGE_RUNS) || 25 }, (_, i) => i + 1 + from))('lose nothing, and end with the same project (run %i)', (seed) => {
    const base = seed % 16 === 9 ? unheaded : seed % 8 < 2 ? bare : full;
    const run = new Run(seed, base), { r, people, file } = run;
    // by way of the shared project, or straight from each other; short runs, that are easy to read, and long ones
    const star = seed % 3 !== 0, steps = [6, 12, 25][seed % 7 === 0 ? 2 : seed % 2];
    try {
      for (let i = 0; i < steps; i++) {
        const p = run.pick(people), x = r();
        if (x < 0.68) run.act(p); else if (x < 0.8) run.decide(p); else if (x < 0.85) run.again(p); else if (x < 0.95) run.undo(p); else if (x < 0.97) run.restore(p);
        if (r() < 0.4) { if (star) { run.get(file, p); run.get(p, file); } else run.get(p, run.pick(people.filter((q) => q !== p))); }
        if (r() < 0.1) {
          const got = openHistory(ownCopy(p), p.who);
          expect(got.outside).toBeNull();
          run.check(got.history, got.blobs, `${p.who} reopened`);
        }
      }
      run.finish();
    } catch (e) { (e as Error).message += `\n${run.log.join('\n')}`; throw e; }
  }, 30_000);
});
