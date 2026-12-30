// @vitest-environment jsdom
//
// Many section breaks deleted with Track Changes in an RTF file, and shared SI projects: the heading over a row brought back,
// and what each person typed in a deleted row (coordinators #2856). The texts are made up: placeholder names and yields.
import { describe, expect, it } from 'vitest';
import { newDocument, runStyleOf, type DocText } from '../src/document/document';
import * as revisions from '../src/document/revisions';
import { readRtf, writeRtf } from '../src/io/rtf';
import type { ParaStyle, TextRun } from '../src/model';
import { knownBy } from '../src/si/merge/tables';
import { Reviewer } from '../src/si/share/review';
import { markIds } from '../src/si/table-ids';
import { deleteColumn, deleteRow, tableIds } from '../src/si/tables';
import { fixture } from './si-merge-fixture';
import { Cloud, Computer, settle } from './si-share-cloud';
import { Program } from './si-share-program';

const N = runStyleOf(newDocument().styles.Normal), who = { author: 'Researcher', date: '2026-01-02T03:04:05Z' };
/** `n` paragraphs, each after a section break deleted with Track Changes. */
function many(n: number): DocText {
  const runs: TextRun[] = [{ ...N, text: 'Start' }], paras: ParaStyle[] = [{}];
  for (let i = 0; i < n; i++) { runs.push({ ...N, text: '\n', rev: revisions.revText({ kind: 'del', ...who }) }, { ...N, text: `Text ${i}`, bold: i % 2 === 0 }); paras.push({ section: { kind: 'nextPage' } }); }
  return { ...newDocument(), runs, paras };
}

describe('an RTF file with many section breaks deleted with Track Changes', () => {
  it('is saved soon, with each break', async () => {
    const t0 = performance.now(), bytes = await writeRtf(many(1000), {});
    // (a whole pass over the text for each took over a minute)
    expect(performance.now() - t0).toBeLessThan(8000);
    expect((await readRtf(bytes)).doc.paras?.filter((p) => p.section)).toHaveLength(1000);
  }, 200_000);
  it('has the same text as with the breaks put back one by one', () => {
    const all = (revisions as Partial<typeof revisions>).rejectDeletedAt;
    const t = many(6);
    t.runs.splice(3, 0, { ...N, text: 'cut', rev: revisions.revText({ kind: 'del', ...who }) });
    t.runs[5] = { ...t.runs[5], fmt: JSON.stringify({ old: { ...N, italic: true }, ...who }) } as TextRun;
    const places: number[] = [];
    let at = 0;
    for (const r of t.runs) { for (const [k, ch] of [...r.text].entries()) if (ch === '\n') places.push(at + k); at += r.text.length; }
    expect(places).toHaveLength(6);
    for (const some of [places, places.slice(1, 4), places.slice(-1), []]) expect(all!(t, some)).toEqual(some.reduce((d, x) => revisions.decide(d, false, x, x + 1), t));
  });
});

describe('a row of a table brought back', () => {
  const headings = (...l: string[]) => { const f = knownBy([['Name', 'Yield'], ...l.map((t) => t.split('|'))].map((r) => [r[0], r[1] ?? ''].map((text) => JSON.stringify([{ text }]))), 1, () => true); return l.map((_, i) => f(i + 1).rows.map((x) => l[x - 1])); };
  it('comes with the heading that is between rows with no yield yet', () => {
    expect(headings('Method A', 'indole|60', 'pyrrole', 'Method B', 'furan', 'phenol|82').at(-1)).toEqual(['pyrrole', 'Method B', 'furan']);
    expect(headings('Method A', 'indole|60', 'Method B', 'furan', 'pyrrole', 'Method C', 'thiophene', 'phenol|82').at(-1)).toEqual(['Method B', 'Method C', 'thiophene']);
    // (not the names in between)
    expect(headings('Method A', 'indole|60', 'pyrrole', 'thiazole', 'oxazole', 'furan', 'phenol|82').at(-1)).toEqual(['pyrrole', 'furan']);
  });
});

describe('a row or column one person deleted while two typed in the same cell', () => {
  it('shows each what each of them typed, whoever looks', async () => {
    for (const kind of ['row', 'column']) {
      const cloud = new Cloud(), pcs = ['ONE', 'TWO', 'THREE'].map((n) => new Computer(cloud, n)), T = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
      pcs[0].put('P.chemsi', fixture()); settle(cloud);
      const all: Program[] = [];
      for (const [i, pc] of pcs.entries()) all.push(await new Program(pc, 'ABC'[i]).open());
      const [a, b, c] = all;
      const edit = async (p: Program, f: (o: { rows: { text: string }[][] }) => void): Promise<void> => { const at = `${p.project.section(T).folder}/${TABLE}`, o = JSON.parse((await p.folder.readText(at))!); tableIds(o); f(o); markIds(o); await p.folder.writeText(at, JSON.stringify(o, null, 2) + '\n'); };
      await edit(a, (o) => { if (kind === 'row') deleteRow(o as never, 2); else deleteColumn(o as never, 1); });
      await edit(b, (o) => { o.rows[2][1].text = 'typed by B'; }); await edit(c, (o) => { o.rows[2][1].text = 'typed by C'; });
      for (let i = 0; i < 2; i++) for (const p of all) { await p.live.save(); settle(cloud); }
      for (const [i, p] of all.entries()) {
        const s = p.live.session, cards = new Reviewer(s.state, s.who, { compound: () => null, isMine: (e) => e.who === s.who }).conflicts();
        const typed = cards.map((x) => [x.otherBy, ...[x.here.text, x.other.text].flatMap((t) => t.match(/typed by [BC]/g) ?? [])]);
        expect(typed.map((x) => x[1]).sort(), `${kind}, ${'ABC'[i]}`).toEqual(['typed by B', 'typed by C']);
      }
    }
  });
});
