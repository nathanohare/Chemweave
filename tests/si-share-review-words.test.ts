// What the Review tab says of others' changes in a shared SI project (src/si/share/review.ts).
import { describe, expect, it } from 'vitest';
import type { Json } from '../src/si/project';
import { compoundAnchor } from '../src/si/flag-threads';
import { markSeen, readSeen, Reviewer, seenAll, type Said, type Seen, type UpdateCard } from '../src/si/share/review';
import { C, C2, enc, GP, S } from './si-merge-helpers';
import { markIds } from '../src/si/table-ids';
import { deleteColumn, deleteRow, insertColumn, tableIds } from '../src/si/tables';
import { settle } from './si-share-cloud';
import { type Program, two } from './si-share-program';

const T = 's-c1aa3466', IDS: Record<string, string> = { [C]: '2c', [C2]: '2d' };
const nothing = (): Seen => ({ base: {}, cards: {} });
const reviewer = (p: Program): Reviewer => new Reviewer(p.live.session.state, p.live.session.who, { compound: (id) => IDS[id] ?? null, isMine: (e) => e.who === p.live.session.who });
const words = (s: Said | null): string => s?.text ?? '-';
/** Each card in a line. */
const list = (p: Program, seen = nothing()): string[] => reviewer(p).open(seen).map((c) => `${c.name} ▸ ${c.what} (${c.by}): ${c.type === 'conflict' ? `${words(c.here)} / ${words(c.other)}` : c.did !== 'changed' ? c.did : c.parts.map((x) => `${x.what ? `${x.what}: ` : ''}${words(x.old)} → ${words(x.now)}`).join('; ')}`);
type Do = (p: Program) => Promise<unknown>;
async function apart(fa: Do, fb: Do) {
  const t = await two();
  await fa(t.a); await fb(t.b);
  for (let i = 0; i < 2; i++) for (const p of [t.a, t.b]) { await p.live.save(); settle(t.cloud); }
  return t;
}
const none: Do = async () => {};
const compound = (id: string, f: (values: Record<string, Json & { [k: number]: Json }>) => void): Do => async (p) => { const c = p.project.compound(id); f(c.data.values as never); await p.project.saveCompound(c); };
const file = (id: string, rel: string, f: (t: string) => string): Do => async (p) => { const at = `${id.startsWith('c-') ? p.project.compound(id).folder : p.project.section(id).folder}/${rel}`; await p.folder.writeText(at, f((await p.folder.readText(at)) ?? '')); };
const table = (f: (o: { rows: { text: string }[][] }) => void): Do => file(T, 'tables/t-1ece4eb2.json', (t) => { const o = JSON.parse(t) as { rows: { text: string }[][] }; f(o); return JSON.stringify(o, null, 2) + '\n'; });
/** The table as the program itself saves it: with what its rows are called. */
const edited = (f: (o: { rows: { text: string }[][]; columns: string[] }) => void): Do => table((o) => { tableIds(o); f(o as Parameters<typeof f>[0]); markIds(o); });

describe('what others changed, in words', () => {
  it('says a mass pasted with its unit once', async () => {
    const { a } = await apart(none, async (p) => { await compound(C, (v) => { v.yield = { percent: '91', mass: '55.6 mg', mass_unit: 'mg' }; })(p); });
    expect(list(a)).toEqual(['2c ▸ Yield (B): 96%, 67.3 mg → 91%, 55.6 mg']);
  });
  it('says a compound’s fields as they print', async () => {
    const { a } = await apart(none, async (p) => {
      await compound(C, (v) => { v.yield = { percent: '91', mass: '55.6', mass_unit: 'mg' }; v.hrms.found = '163.0531'; v.rf = { value: '0.3', eluent: 'n-hexane/EtOAc 4:1', visualization: '' }; (v.procedure.values as Json).ketone = 'another one'; })(p);
      await p.folder.writeBytes(`${p.project.compound(C).folder}/notes.txt`, enc('A note.'));
    });
    expect(list(a)).toEqual([
      '2c ▸ Notes (B): - → A note.',
      '2c ▸ HRMS (B): ESI, [M+Na]+, 163.0532 → ESI, [M+Na]+, 163.0531',
      '2c ▸ Experimental procedure (B): Ketone: 4′-fluoroacetophenone → Ketone: another one',
      '2c ▸ Rf (B): 0.13, n-hexane/EtOAc 4:1 → 0.3, n-hexane/EtOAc 4:1',
      '2c ▸ Yield (B): 96%, 67.3 mg → 91%, 55.6 mg',
    ].sort((x, y) => list(a).indexOf(x) - list(a).indexOf(y)));
    expect(reviewer(a).open(nothing()).map((c) => [c.owner, c.field])).toContainEqual([C, 'yield']);
  });

  it('says what came, went and was moved as one thing each, not by its files', async () => {
    const { a } = await apart(none, async (p) => { const n = await p.project.addCompound(S, undefined, 'Benzyl alcohol'); expect(n.id).toBeTruthy(); await p.project.deleteCompound(C2); });
    expect(list(a).sort()).toEqual(['2d ▸ Compound (B): deleted', 'Benzyl alcohol ▸ Compound (B): added']);
  });

  it('says a text that starts with a bracket, a JSON file and pictures for what they are', async () => {
    const { a, b } = await apart(none, async (p) => { await p.folder.writeBytes(`${p.project.compound(C).folder}/notes.txt`, enc('[1] A note.')); });
    expect(list(a)).toEqual(['2c ▸ Notes (B): - → [1] A note.']);
    const r = reviewer(b), at = (rel: string): string => `${C}:${rel}@file`, hash = 'ab'.repeat(32);
    for (const t of ['[1] A note.', '[see the ESI]', '["quoted"]', '[["a","b"]]', '[]', '@jdoe', 'json']) expect(r.say(at('notes.txt'), t)).toEqual({ text: t, markup: true });
    expect(r.say(at('compound.json'), '["{}","1"]')).toEqual({ text: 'The whole file', isNote: true });
    expect(r.say(at('spectra/a.pdf'), JSON.stringify([['a.pdf', hash, 4]]))).toEqual({ text: 'a.pdf', files: [['a.pdf', hash, 4]] });
  });

  it('says a comment that one person resolved and another opened again as that', async () => {
    const { a } = await two(), r = reviewer(a), key = ':chemweave-flags.json#/threads/x@resolved';
    expect([r.say(key, '{"by": "B", "at": "2", "flag": {"comment": "Weigh again", "by": "A", "at": "1"}}'), r.say(key, null)]).toEqual([{ text: 'Resolved', isNote: true }, { text: 'Reopened', isNote: true }]);
    // (two who each resolved another one are told apart by what it said)
    const [x, y] = ['Weigh again', 'Dry it'].map((comment) => JSON.stringify({ by: 'B', at: '2', flag: { comment, by: 'A', at: '1' } }));
    expect([x, y].map((t) => r.say(key, t, undefined, [x, y]).text)).toEqual(['Resolved: Weigh again', 'Resolved: Dry it']);
  });

  it('lists a paragraph that is gone and said “@thread”, and a picture that is a text now once', async () => {
    const at = (p: Program): string => `${p.project.compound(C).folder}/notes.txt`;
    const t = await apart(none, async (p) => { await file(T, 'content.txt', (x) => `${x}\n@thread`)(p); await p.folder.writeBytes(at(p), Uint8Array.of(0xff, 0xfe, 0, 0x80)); }), was = seenAll(t.a.live.session.state);
    await later(t, [t.b, async (p) => { await file(T, 'content.txt', (x) => x.replace('\n@thread', ''))(p); await p.folder.writeBytes(at(p), enc('One.\nTwo.')); }]);
    expect(list(t.a, was).sort()).toEqual(['2c ▸ Notes (B): - → One.; - → Two.', 'Reaction Optimization ▸ Text (B): @thread → -']);
  });

  it('lists a paragraph that starts with @, or that only says “text” or “json”', async () => {
    for (const t of ['@jdoe: see the ESI', 'text', 'json']) {
      const { a } = await apart(none, async (p) => { await file(T, 'content.txt', (x) => `${x}\n${t}`)(p); });
      expect(list(a)).toEqual([`Reaction Optimization ▸ Text (B): - → ${t}`]);
    }
  });

  it('says a deleted row by its cells, when someone typed in it and when it was put back, and a file put back by what is in it', async () => {
    const row = '3 | NaBH4 (1.5) | EtOH | 0 °C | 30 min', both = await apart(edited((o) => { deleteRow(o, 3); }), edited((o) => { o.rows[3][5].text = '91'; }));
    for (const p of [both.a, both.b]) { const said = list(p).join('; '); expect(said).toContain(row); expect(said).not.toMatch(/(: |\/ )1( |$)/); }
    const { a, b, cloud } = await apart(none, async (p) => { await p.folder.writeBytes(`${p.project.compound(C).folder}/notes.txt`, enc('A note.')); }), was = seenAll(a.live.session.state);
    await edited((o) => { deleteRow(o, 3); })(b); await b.folder.remove(`${b.project.compound(C).folder}/notes.txt`);
    for (let i = 0; i < 2; i++) for (const p of [b, a]) { await p.live.save(); settle(cloud); }
    for (const c of reviewer(a).open(was)) if (c.type === 'update') await a.live.review(c.reject);
    expect(reviewer(a).done(was).map((c) => `${c.what}: ${words(c.now)}`).sort()).toEqual(['Notes: A note.', `Table: ${row} | 90`]);
  });

  const later = async (t: Awaited<ReturnType<typeof apart>>, ...did: [Program, Do][]): Promise<void> => {
    for (const [p, f] of did) await f(p);
    for (let i = 0; i < 2; i++) for (const p of [t.b, t.a]) { await p.live.save(); settle(t.cloud); }
  };
  const rejectAll = async (t: Awaited<ReturnType<typeof apart>>, was: Seen): Promise<void> => {
    for (const c of reviewer(t.a).open(was)) if (c.type === 'update') await t.a.live.review(c.reject);
    await later(t);
  };
  const done = (p: Program, was: Seen): string[] => reviewer(p).done(was).map((c) => `${c.what}: ${words(c.now)}`).sort();

  it('says a deleted column by its cells, where it waits for a decision and when it was put back, and an alignment as that', async () => {
    const both = await apart(edited((o) => { deleteColumn(o, 3); }), edited((o) => { o.rows[1][3].text = '−78 °C'; }));
    for (const p of [both.a, both.b]) { const said = list(p).join('; '); expect(said).toContain('−78 °C'); expect(said).toMatch(/Deleted/); expect(said).not.toMatch(/center|Not there/i); }
    const t = await apart(none, none), was = seenAll(t.a.live.session.state);
    await later(t, [t.b, edited((o) => { deleteColumn(o, 3); })]);
    await rejectAll(t, was);
    expect(done(t.a, was).join()).toMatch(/^Table: .* \| 0 °C/);
    const x = await apart(edited((o) => { o.columns[3] = 'left'; }), edited((o) => { o.columns[3] = 'right'; }));
    expect(list(x.a)).toEqual(['Reaction Optimization ▸ Table (B): Alignment: Left / Alignment: Right']);
    const open = reviewer(x.a).open(nothing())[0];
    await x.a.live.review([{ decide: open.id, choice: 'accept' }]);
    expect(done(x.a, nothing())).toEqual(['Table: Alignment: Right']);
    const y = await apart(none, edited((o) => { o.columns[3] = 'right'; }));
    expect(list(y.a)).toEqual(['Reaction Optimization ▸ Table (B): Column: Alignment: Center → Alignment: Right']);
    await rejectAll(y, nothing());
    expect(done(y.a, nothing())).toEqual(['Table: Alignment: Center']);
  });

  it('says a deleted row with the columns there are, in their order, and what was typed as it was typed', async () => {
    const t = await apart(none, edited((o) => { insertColumn(o, 1); o.rows.forEach((r, i) => { r[1].text = `new ${i}`; }); deleteColumn(o, 3); o.rows[3][2].text = '\\*a\\*'; }));
    const was = seenAll(t.a.live.session.state);
    await later(t, [t.b, edited((o) => { deleteRow(o, 3); })]);
    expect(list(t.a, was)).toEqual(['Reaction Optimization ▸ Table (B): Row: 3 | new 3 | *a* | 0 °C | 30 min | 90 → Deleted']);
    const row = reviewer(t.a).open(was)[0] as UpdateCard;
    expect(row.parts[0].old).toEqual({ text: '3 | new 3 | *a* | 0 °C | 30 min | 90' });
    // (in the table's order, and not what was typed and put back before)
    const z = await apart(none, edited((o) => { insertColumn(o, 1); o.rows.forEach((r, i) => { r[1].text = `n${i}`; }); })), had = seenAll(z.a.live.session.state);
    await later(z, [z.b, edited((o) => { o.rows[3][6].text = '12'; })]); await rejectAll(z, had);
    const then = seenAll(z.a.live.session.state);
    await later(z, [z.b, edited((o) => { deleteRow(o, 3); })]);
    expect(list(z.a, then)).toEqual(['Reaction Optimization ▸ Table (B): Row: 3 | n3 | NaBH4 (1.5) | EtOH | 0 °C | 30 min | 90 → Deleted']);
    const w = await apart(edited((o) => { insertColumn(o, 1); o.rows.forEach((r, i) => { r[1].text = `n${i}`; }); }), none);
    await edited((o) => { deleteColumn(o, 1); deleteRow(o, 3); })(w.a); await edited((o) => { o.rows[3][1].text = 'typed'; })(w.b);
    for (let i = 0; i < 2; i++) for (const p of [w.a, w.b]) { await p.live.save(); settle(w.cloud); }
    expect(list(w.a).join('; ')).toContain('Deleted / 3 | typed | NaBH4');
    // (what someone typed where a row and a column go is in the question about the row)
    const x = await apart(edited((o) => { deleteColumn(o, 5); deleteRow(o, 3); }), edited((o) => { o.rows[3][5].text = '91'; }));
    expect(list(x.a).join('; ')).toContain('Deleted / 3 | NaBH4 (1.5) | EtOH | 0 °C | 30 min | 91');
  });

  it('says what became of a comment without replies: resolved, edited, opened again, put back or deleted', async () => {
    const at = compoundAnchor(C, 'yield'), flag = (text: string): Do => async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, text); };
    const resolve = (isDone: boolean): Do => async (p) => { await p.project.resolveFlag(at, isDone); };
    const t = await apart(none, flag('Weigh again')), open = seenAll(t.a.live.session.state);
    await later(t, [t.b, resolve(true)]);
    expect(list(t.a, open).join()).toContain('Resolved');
    const seen = structuredClone(open);
    for (const c of reviewer(t.a).open(open)) if (c.type === 'update') markSeen(seen, c);
    expect(done(t.a, seen)).toEqual(['Comment on Yield: Resolved']);
    await rejectAll(t, open);
    expect(done(t.a, open)).toEqual(['Comment on Yield: Reopened']);
    const answered = seenAll(t.a.live.session.state);
    await later(t, [t.b, async (p) => { await p.project.replyToFlag(at, 'Did it'); }]);
    expect(list(t.a, answered)).toEqual(['2c ▸ Comment on Yield (B): Reply: - → Did it']);
    await rejectAll(t, answered);
    expect(done(t.a, answered)).toEqual(['Comment on Yield: Deleted', 'Comment on Yield: Reopened']);
    const u = await apart(none, async (p) => { await flag('Weigh again')(p); await resolve(true)(p); }), had = seenAll(u.a.live.session.state);
    await later(u, [u.b, resolve(false)]);
    expect(list(u.a, had).join()).toContain('Reopened');
    const v = await apart(none, async (p) => { await flag('Weigh again')(p); await resolve(true)(p); }), then = seenAll(v.a.live.session.state);
    await later(v, [v.b, async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', false); }]);
    expect(list(v.a, then)).toEqual(['2c ▸ Comment on Yield (B): - → Deleted']);
  });

  it('says what became of a resolved comment over several saves, and when that was put back', async () => {
    const at = compoundAnchor(C, 'yield'), flag = (text: string): Do => async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, text); };
    const resolve = (isDone: boolean): Do => async (p) => { await p.project.resolveFlag(at, isDone); }, edit = (text: string): Do => async (p) => { await p.project.editFlagNote(at, null, text); };
    const start = async () => { const t = await apart(none, async (p) => { await flag('Weigh again')(p); await resolve(true)(p); }); return { t, was: seenAll(t.a.live.session.state) }; };
    const x = await start();
    await later(x.t, [x.t.b, edit('Dry it')]); await later(x.t, [x.t.b, resolve(false)]);
    expect(list(x.t.a, x.was).join()).not.toContain('Resolved');
    expect(list(x.t.a, x.was).join()).toContain('Dry it');
    const y = await start();
    await later(y.t, [y.t.b, resolve(false)]);
    await rejectAll(y.t, y.was);
    expect(done(y.t.a, y.was)).toEqual(['Comment on Yield: Resolved']);
    const z = await start();
    await later(z.t, [z.t.b, flag('Another matter')]);
    expect(list(z.t.a, z.was).join()).toContain('Another matter');
    expect(list(z.t.a, z.was).join()).not.toContain('Reopened');
  });

  it('says what became of a comment when several saves were put back at once, and when that was taken back', async () => {
    const at = compoundAnchor(C, 'yield'), flag: Do = async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again'); };
    const resolve = (isDone: boolean): Do => async (p) => { await p.project.resolveFlag(at, isDone); }, edit = (text: string): Do => async (p) => { await p.project.editFlagNote(at, null, text); };
    const x = await apart(none, flag), open = seenAll(x.a.live.session.state);
    await later(x, [x.b, resolve(true)]); await later(x, [x.b, edit('Dry it')]);
    expect(list(x.a, open).join()).toContain('Resolved: Dry it');
    await rejectAll(x, open);
    expect(done(x.a, open)).toEqual(['Comment on Yield: Reopened']);
    const y = await apart(none, async (p) => { await flag(p); await resolve(true)(p); }), had = seenAll(y.a.live.session.state);
    await later(y, [y.b, resolve(false)]); await later(y, [y.b, edit('Dry it')]);
    await rejectAll(y, had);
    expect(done(y.a, had)).toEqual(['Comment on Yield: Resolved: Weigh again']);
    // (put back, opened again, and then deleted by the other one)
    const z = await apart(none, async (p) => { await flag(p); await resolve(true)(p); }), was = seenAll(z.a.live.session.state);
    await later(z, [z.b, edit('Dry it')]); await rejectAll(z, was);
    const [card] = reviewer(z.a).done(was);
    await z.a.live.review(card.reopen!); await later(z);
    const then = seenAll(z.a.live.session.state);
    await later(z, [z.b, async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', false); }]);
    expect(list(z.a, then)).toEqual(['2c ▸ Comment on Yield (B): - → Deleted']);
    // (resolved again with the same comment: nothing to say)
    const w = await apart(none, async (p) => { await flag(p); await resolve(true)(p); }), same = seenAll(w.a.live.session.state);
    await later(w, [w.b, async (p) => { await resolve(false)(p); await p.project.resolveFlag(at, true, { by: 'B', at: '2031-01-01T00:00:00' }); }]);
    expect(list(w.a, same)).toEqual([]);
  });

  it('says a comment that is open as open, and one’s own resolving as nobody else’s', async () => {
    const at = compoundAnchor(C, 'yield'), flag: Do = async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again'); };
    const resolve = (isDone: boolean): Do => async (p) => { await p.project.resolveFlag(at, isDone); }, reply: Do = async (p) => { await p.project.replyToFlag(at, 'Did it'); };
    // (deleted, and put back)
    const x = await apart(none, flag), was = seenAll(x.a.live.session.state);
    await later(x, [x.b, async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', false); }]); await rejectAll(x, was);
    expect(done(x.a, was)).toEqual(['Comment on Yield: Weigh again']);
    // (they answered, and this person resolved it)
    const y = await apart(none, flag), had = seenAll(y.a.live.session.state);
    await later(y, [y.b, reply]); await later(y, [y.a, resolve(true)]);
    expect(list(y.a, had)).toEqual(['2c ▸ Comment on Yield (B): Reply: - → Did it']);
    // (edited in one save and resolved in the next)
    const z = await apart(none, flag), open = seenAll(z.a.live.session.state);
    await later(z, [z.b, async (p) => { await p.project.editFlagNote(at, null, 'Dry it'); }]); await later(z, [z.b, resolve(true)]);
    expect(list(z.a, open).join()).toContain('Resolved: Dry it');
    // (answered in one save and resolved in the next: put back, neither is there)
    const w = await apart(none, flag), then = seenAll(w.a.live.session.state);
    await later(w, [w.b, reply]); await later(w, [w.b, resolve(true)]); await rejectAll(w, then);
    expect(list(w.a, then)).toEqual([]);
    expect(done(w.a, then)).toEqual(['Comment on Yield: Reopened']);
    const v = await apart(none, none), before = seenAll(v.a.live.session.state);
    await later(v, [v.b, edited((o) => { insertColumn(o, 1); })]); await rejectAll(v, before);
    expect(done(v.a, before)).toEqual(['Table: Deleted']);
  });

  it('says a resolved comment as resolved, deleted or open after a change to it was put back', async () => {
    const at = compoundAnchor(C, 'yield'), flag: Do = async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again'); }, gone: Do = async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', false); };
    const resolve = (isDone: boolean): Do => async (p) => { await p.project.resolveFlag(at, isDone); };
    // (resolved by the other, put back, and resolved again)
    const x = await apart(none, flag), open = seenAll(x.a.live.session.state);
    await later(x, [x.b, resolve(true)]); await rejectAll(x, open); await later(x, [x.b, resolve(true)]);
    expect(done(x.a, open)).toEqual(['Comment on Yield: Resolved']);
    // (a resolved one deleted, put back, and then deleted again or opened)
    for (const [then, said] of [[gone, 'Deleted'], [resolve(false), 'Weigh again']] as const) {
      const y = await apart(none, async (p) => { await flag(p); await resolve(true)(p); }), was = seenAll(y.a.live.session.state);
      await later(y, [y.b, gone]); await rejectAll(y, was);
      expect(done(y.a, was)).toEqual(['Comment on Yield: Resolved']);
      await later(y, [y.b, then]);
      expect(done(y.a, was)).toEqual([`Comment on Yield: ${said}`]);
    }
  });

  it('lists nothing where both resolved one comment at the same time', async () => {
    const at = compoundAnchor(C, 'yield'), resolve = (by: string, when: string): Do => async (p) => { await p.project.resolveFlag(at, true, { by, at: when }); };
    const t = await apart(none, async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again'); }), wasA = seenAll(t.a.live.session.state), wasB = seenAll(t.b.live.session.state);
    await resolve('A', '2031-01-01T00:00:00')(t.a); await resolve('B', '2031-01-01T00:00:05')(t.b);
    await later(t);
    expect([list(t.a, wasA), list(t.b, wasB)]).toEqual([[], []]);
  });

  it('says which comment was kept, and one opened again against an edit of it as opened again', async () => {
    const at = compoundAnchor(C, 'yield'), edit = (text: string): Do => async (p) => { await p.project.editFlagNote(at, null, text); };
    const start = async () => apart(none, async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again'); await p.project.resolveFlag(at, true); });
    const x = await start();
    await edit('Dry it')(x.a); await later(x, [x.b, edit('Filter it')]);
    const [c] = reviewer(x.a).open(nothing()).filter((k) => k.type === 'conflict');
    await x.a.live.review([{ decide: c.id, choice: 'accept' }]);
    expect(done(x.a, nothing()).join()).toMatch(/Resolved: (Dry|Filter) it/);
    const y = await start();
    await y.a.project.resolveFlag(at, false); await later(y, [y.b, edit('Dry it')]);
    const said = list(y.a).filter((k) => k.includes(' / ')).join();
    expect(said).toContain('Reopened');
    expect(said).toContain('Resolved: Dry it');
    expect(said).not.toMatch(/Deleted|Kept/);
    // (an open one deleted, or a reply to it, against a reply: nothing was opened again)
    const gone: Do = async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', false); }, reply: Do = async (p) => { await p.project.replyToFlag(at, 'Done'); };
    const flag: Do = async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again'); };
    const both: Do = async (p) => { await flag(p); await reply(p); }, cut: Do = async (p) => { await p.project.removeFlagReply(at, 0); }, other: Do = async (p) => { await p.project.editFlagNote(at, 0, 'Not yet'); };
    for (const [first, fa, fb, text] of [[flag, gone, reply, 'Deleted / Kept, with what was changed in it'], [flag, reply, gone, 'Kept, with what was changed in it / Deleted'], [both, cut, other, 'Deleted / Kept, with what was changed in it']] as const) {
      const z = await apart(none, first);
      await fa(z.a); await later(z, [z.b, fb]);
      expect(list(z.a).filter((k) => k.includes(' / ')).join()).toContain(text);
    }
  });

  it('lists an edit of a reference that two added as the edit alone', async () => {
    const write = (id: string, title: string): Do => async (p) => { await p.folder.writeText('references.json', JSON.stringify([{ id, title, doi: '10.1000/one' }], null, 2) + '\n'); };
    const t = await apart(write('r-aaaaaa1', 'A title'), write('r-bbbbbb2', 'A title')), was = seenAll(t.a.live.session.state);
    await later(t, [t.b, async (p) => { await p.folder.writeText('references.json', ((await p.folder.readText('references.json')) ?? '').replaceAll('A title', 'Another title')); }]);
    expect(list(t.a, was).join()).toContain('Another title');
    expect(list(t.a, was).join()).not.toMatch(/→ -/);
  });

  it('lists a reference that two added, taken out by one of them, once', async () => {
    const all = (...ids: string[]): Do => async (p) => { await p.folder.writeText('references.json', JSON.stringify(ids.map((id) => ({ id, title: 'A title', doi: '10.1000/one' })), null, 2) + '\n'); };
    const t = await apart(all('r-aaaaaa1'), all('r-bbbbbb2')), was = seenAll(t.a.live.session.state);
    await later(t, [t.b, all()]);
    expect(list(t.a, was).join().match(/→ -/g)).toHaveLength(1);
    // (taken out before the other person saw the first: that is still said)
    const u = await apart(all('r-aaaaaa1'), all('r-bbbbbb2')), none = nothing();
    await later(u, [u.a, all()]);
    expect(list(u.b, none).join()).toMatch(/→ -/);
  });

  it('says what each of two people gave a reference that both added', async () => {
    const ref = (o: object): Do => async (p) => { await p.folder.writeText('references.json', JSON.stringify([{ title: 'A title', doi: '10.1000/one', ...o }], null, 2) + '\n'); };
    const t = await apart(ref({ id: 'r-aaaaaa1', volume: '7' }), ref({ id: 'r-bbbbbb2', pages: '11-19' })), { state, who } = t.a.live.session;
    expect(state.aliases.size).toBe(1);
    // (as a third person sees it)
    const said = new Reviewer(state, `${who}x`, { compound: () => null, isMine: () => false }).open(nothing()).flatMap((c) => (c.type === 'conflict' ? [] : c.parts.map((x) => words(x.now)))).join(' | ');
    expect([said.includes('7'), /11.19/.test(said)], said).toEqual([true, true]);
  });

  it('says a decision about a comment opened again by what it was then, and not by what it became later', async () => {
    const at = compoundAnchor(C, 'yield'), edit = (text: string): Do => async (p) => { await p.project.editFlagNote(at, null, text); }, resolve = (isDone: boolean): Do => async (p) => { await p.project.resolveFlag(at, isDone); };
    const t = await apart(none, async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again'); await resolve(true)(p); }), was = seenAll(t.a.live.session.state);
    await resolve(false)(t.a); await edit('Dry it')(t.b); await later(t);
    const c = reviewer(t.a).open(was).find((x) => x.type === 'conflict')!;
    await t.a.live.review(c.type === 'conflict' ? c.accept : []); await later(t);
    await later(t, [t.b, edit('Soak it')]); await later(t, [t.b, resolve(true)]);
    expect(done(t.a, was)).toEqual(['Comment on Yield: Resolved: Dry it']);
  });

  it('lists a file that is an empty list now, and no column whose alignment says the same', async () => {
    const at = (p: Program): string => `${p.project.compound(C).folder}/extra.json`;
    const t = await apart(none, async (p) => { await p.folder.writeBytes(at(p), Uint8Array.of(0xff, 0xfe, 0, 0x80)); }), was = seenAll(t.a.live.session.state);
    await later(t, [t.b, async (p) => { await p.folder.writeText(at(p), '{}\n'); }]);
    expect(list(t.a, was).join()).toContain('The whole file');
    const u = await apart(none, edited((o) => { o.columns.length = 2; })), had = seenAll(u.a.live.session.state);
    await later(u, [u.b, edited((o) => { while (o.columns.length < 6) o.columns.push('center'); })]);
    expect(list(u.a, had)).toEqual([]);
  });

  it('says a text that someone replaced by another kind of file, after an edit and against one', async () => {
    const at = (p: Program): string => `${p.project.compound(C).folder}/notes.txt`, text = (t: string): Do => async (p) => { await p.folder.writeBytes(at(p), enc(t)); }, other: Do = async (p) => { await p.folder.writeBytes(at(p), Uint8Array.of(0xff, 0xfe, 0, 0x80)); };
    const t = await apart(none, text('One.')), was = seenAll(t.a.live.session.state);
    await later(t, [t.b, text('Two.')]); await later(t, [t.b, other]);
    expect(list(t.a, was)).toEqual(['2c ▸ Notes (B): - → notes.txt']);
    const u = await apart(none, text('One.')), mine = u.a.folder.writeBytes(at(u.a), enc('One, and more.'));
    await mine; await other(u.b);
    for (let i = 0; i < 2; i++) for (const p of [u.a, u.b]) { await p.live.save(); settle(u.cloud); }
    const card = list(u.a).find((x) => x.includes(' / '));
    expect(card).toContain('Kept, with what was changed in it');
    expect(card).toContain('notes.txt');
  });

  it('lists a reference another person added that is one with one’s own', async () => {
    const add = (id: string, title: string): Do => async (p) => { await p.folder.writeText('references.json', JSON.stringify([{ id, title, doi: '10.1000/one' }], null, 2) + '\n'); };
    const t = await apart(add('r-aaaaaa1', 'A title'), add('r-bbbbbb2', 'A title'));
    expect(list(t.a).join()).toMatch(/A title/);
    expect(list(t.b).join()).toMatch(/A title/);
    expect([...list(t.a), ...list(t.b)].join()).not.toMatch(/→ -/);
  });

  it('says a resolved comment that was edited, and lists a text that is another kind of file now', async () => {
    const t = await apart(none, async (p) => { await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again'); await p.project.resolveFlag(compoundAnchor(C, 'yield'), true); await p.folder.writeBytes(`${p.project.compound(C).folder}/notes.txt`, enc('A note.')); });
    const was = seenAll(t.a.live.session.state);
    await later(t, [t.b, async (p) => { await p.project.editFlagNote(compoundAnchor(C, 'yield'), null, 'Dry it'); await p.folder.writeBytes(`${p.project.compound(C).folder}/notes.txt`, Uint8Array.of(0xff, 0xfe, 0, 0x80)); }]);
    const said = list(t.a, was);
    expect(said).toContain('2c ▸ Comment on Yield (B): Resolved: Weigh again → Resolved: Dry it');
    expect(said.find((x) => x.includes('Notes'))).toContain('notes.txt');
  });

  it('says a table’s rows, a text’s paragraphs, a setting and a comment', async () => {
    const { a } = await apart(none, async (p) => {
      await table((o) => o.rows.splice(3, 1))(p);
      await file(T, 'content.txt', (t) => `${t}\nMore of it.`)(p);
      p.project.settings.journal_style = 'RSC'; await p.project.saveSettings();
      await p.project.setFlag(p.project.compound(C), 'yield', true, 'Weigh again');
      await p.project.setFlag(p.project.compound(C2), 'yield', true);
    });
    expect(list(a).sort()).toEqual([
      '2c ▸ Comment on Yield (B): - → Weigh again', '2d ▸ Comment on Yield (B): - → Flagged for checking', 'Project ▸ Journal style (B): ACS → RSC',
      'Reaction Optimization ▸ Table (B): Row: 3 | NaBH4 (1.5) | EtOH | 0 °C | 30 min | 90 → Deleted', 'Reaction Optimization ▸ Text (B): - → More of it.',
    ]);
  });

  it('leaves out what is made of it since, and what waits in a conflict', async () => {
    const t = await apart(compound(C, (v) => { v.hrms.found = '1'; }), compound(C, (v) => { v.hrms.found = '2'; v.yield = { percent: '82' }; }));
    expect(list(t.a)).toEqual(['2c ▸ HRMS (B): ESI, [M+Na]+, 1 / ESI, [M+Na]+, 2', '2c ▸ Yield (B): 96%, 67.3 mg → 82%']);
    expect(list(t.b)).toEqual(['2c ▸ HRMS (A): ESI, [M+Na]+, 2 / ESI, [M+Na]+, 1']);
    await t.a.set(C, '85'); await t.a.live.save();
    expect(list(t.a)).toEqual(['2c ▸ HRMS (B): ESI, [M+Na]+, 1 / ESI, [M+Na]+, 2']);
  });

  it('says a conflict in a text, a list’s order, a deleted compound, a general procedure and a structure', async () => {
    const both = async (fa: Do, fb: Do): Promise<string[][]> => { const t = await apart(fa, fb); return [list(t.a), list(t.b)]; };
    expect(await both(file(T, 'content.txt', (t) => t.replace(/^.*$/m, 'First A')), file(T, 'content.txt', (t) => t.replace(/^.*$/m, 'First B')))).toEqual([['Reaction Optimization ▸ Text (B): First A / First B'], ['Reaction Optimization ▸ Text (A): First B / First A']]);
    expect(await both((p) => p.project.moveCompound(C, S, 0), (p) => p.project.moveCompound(C, S, 5))).toEqual([['Synthesis and Characterization ▸ Order of compounds (B): The order on your page / Moved 2c'], ['Synthesis and Characterization ▸ Order of compounds (A): The order on your page / Moved 2c']]);
    expect(await both((p) => p.project.deleteCompound(C), compound(C, (v) => { v.hrms.found = '1'; }))).toEqual([['2c ▸ Compound (B): Deleted / Kept, with what was changed in it'], ['2c ▸ Compound (A): Kept, with what was changed in it / Deleted']]);
    expect(await both((p) => p.project.updateGeneralProcedure(GP, { name: 'GP X' }), (p) => p.project.updateGeneralProcedure(GP, { name: 'GP Y' }))).toEqual([['Synthesis and Characterization ▸ GP X (B): Name: GP X / Name: GP Y'], ['Synthesis and Characterization ▸ GP Y (A): Name: GP Y / Name: GP X']]);
    expect(await both(file(C, 'structure.mol', () => 'A'), file(C, 'structure.mol', () => 'B'))).toEqual([['2c ▸ Structure (B): structure.mol / structure.mol'], ['2c ▸ Structure (A): structure.mol / structure.mol']]);
  });

  it('asks to look at a structure and data that were changed apart, with nothing to keep one of', async () => {
    const t = await apart(file(C, 'structure.mol', () => 'A'), compound(C, (v) => { v.hrms.found = '1'; })), [c] = reviewer(t.a).open(nothing());
    expect(c).toMatchObject({ type: 'conflict', kind: 'check', name: '2c', what: 'Structure and data', field: 'structure', reject: null });
    expect((await t.a.live.review(c.type === 'conflict' ? c.accept : [])).isIn).toBe(true);
    expect(list(t.a)).toEqual(['2c ▸ HRMS (B): ESI, [M+Na]+, 163.0532 → ESI, [M+Na]+, 1']);
  });
});

describe('reviewing them', () => {
  it('takes the other version with Accept and keeps one’s own with Reject, whoever was first', async () => {
    for (const who of ['a', 'b'] as const) for (const choice of ['accept', 'reject'] as const) {
      const t = await apart(compound(C, (v) => { v.hrms.found = 'A'; }), compound(C, (v) => { v.hrms.found = 'B'; })), p = t[who], own = who.toUpperCase(), other = own === 'A' ? 'B' : 'A';
      const [c] = reviewer(p).open(nothing());
      if (c.type !== 'conflict') throw new Error('no conflict');
      expect([c.hereBy, c.otherBy]).toEqual(['', other]);
      await p.live.review(c[choice]!);
      expect((p.project.compound(C).data.values as Record<string, Json>).hrms.found).toBe(choice === 'accept' ? other : own);
      const [d] = reviewer(p).done(nothing());
      expect([d.of, d.isMine, words(d.now)]).toEqual(['conflict', true, `ESI, [M+Na]+, ${choice === 'accept' ? other : own}`]);
      await p.live.review(d.reopen!);
      expect(list(p)).toHaveLength(1);
    }
  });

  it('puts back an added, a deleted and a changed one with Reject, and lists that as reviewed', async () => {
    const t = await apart(none, async (p) => { await p.project.addCompound(S, undefined, 'Benzyl alcohol'); await p.live.save(); await p.project.deleteCompound(C2); await p.set(C, '82'); }), { a, b } = t;
    const count = a.project.compounds.length;
    for (const c of reviewer(a).open(nothing())) if (c.type === 'update') expect([c.did, (await a.live.review(c.reject)).isIn]).toEqual([c.did, true]);
    expect([a.project.compounds.length, a.project.compounds.some((c) => c.id === C2), a.get(C)]).toEqual([count, true, '96']);
    const done = reviewer(a).done(nothing());
    expect(done.map((d) => [d.name, d.choice, d.of]).sort()).toEqual([['2c', 'rejected', 'update'], ['2d', 'rejected', 'update'], ['Benzyl alcohol', 'rejected', 'update']].sort());
    expect(list(a)).toEqual([]);
    for (let i = 0; i < 2; i++) for (const p of [a, b]) { await p.live.save(); settle(t.cloud); }
    expect([b.get(C), b.project.compounds.some((c) => c.id === C2)]).toEqual(['96', true]);
    await a.live.review(done.find((d) => d.name === '2c')!.reopen!);
    expect([a.get(C), list(a)]).toEqual(['82', ['2c ▸ Yield (B): 96%, 67.3 mg → 82%']]);
  });

  it('keeps what was seen until it is changed again, and tells the others only what is said about it', async () => {
    const t = await apart(none, async (p) => { await p.set(C, '82'); }), { a, b, cloud } = t, seen = nothing();
    const [c] = reviewer(a).open(seen) as UpdateCard[];
    markSeen(seen, c);
    expect([list(a, seen), reviewer(a).done(seen).map((d) => [d.choice, d.unsee, words(d.now)])]).toEqual([[], [['accepted', c.id, '82%']]]);
    expect(list(a, readSeen(JSON.stringify(seen))!)).toEqual([]);
    await b.set(C, '83'); await b.live.save(); settle(cloud); await a.live.sync();
    expect(list(a, seen)).toEqual(['2c ▸ Yield (B): 82% → 83%']);
    expect(list(a, seenAll(a.live.session.state))).toEqual([]);
    await a.live.review([{ note: { text: 'Thanks', about: [`${C}:compound.json#/values/yield`] } }]);
    await a.live.save(); settle(cloud); await b.live.sync();
    expect(reviewer(b).open(nothing()).map((x) => [x.what, x.remarks.map((r) => `${r.by}: ${r.text}`)])).toEqual([['Yield', ['A: Thanks']]]);
  });

  it('reads nothing from what is no list of what was seen', () => {
    for (const t of [null, '', '[]', '{"base":{"a":"1"},"cards":{}}', '{"base":{}}', '{"base":{},"cards":{"x":1}}']) expect(readSeen(t)).toBeNull();
  });
});
