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
type Mark = 'del' | 'ins' | 'both' | 'none';
const revOf = (m: Mark) => (m === 'none' ? {} : { rev: revisions.revText(m === 'both' ? { kind: 'del', ...who, over: who } : { kind: m, ...who }) });
/** `n` paragraphs of `words` differently formatted words, each after a section break deleted (or put in, or both) with Track Changes. */
function many(n: number, mark: Mark = 'del', words = 1): DocText {
  const runs: TextRun[] = [{ ...N, text: 'Start' }], paras: ParaStyle[] = [{}];
  for (let i = 0; i < n; i++) { runs.push({ ...N, text: '\n', ...revOf(mark) }); for (let k = 0; k < words; k++) runs.push({ ...N, text: `Text ${i} `, bold: (i + k) % 2 === 0 }); paras.push({ section: { kind: 'nextPage' } }); }
  return { ...newDocument(), runs, paras };
}

describe('an RTF file with many section breaks deleted with Track Changes', () => {
  /** How long saving takes, as a share of how long it does without tracked changes; and the sections in the file. */
  const saved = async (mark: Mark): Promise<{ share: number; sections: number }> => {
    const time = async (m: Mark): Promise<[number, Uint8Array]> => { const t0 = performance.now(), bytes = await writeRtf(many(300, m, 40), {}); return [performance.now() - t0, bytes]; };
    await time('none');
    const [plain] = await time('none'), [took, bytes] = await time(mark);
    return { share: took / plain, sections: (await readRtf(bytes)).doc.paras?.filter((p) => p.section).length ?? 0 };
  };
  // (a whole pass over the text for each took many times as long)
  it('is saved about as soon as without them, with each break', async () => { const got = await saved('del'); expect(got.share).toBeLessThan(6); expect(got.sections).toBe(300); }, 200_000);
  it('is saved as soon where the breaks were put in with Track Changes', async () => { const got = await saved('ins'); expect(got.share).toBeLessThan(6); expect(got.sections).toBe(300); }, 200_000);
  it('is saved as soon where they were put in and deleted', async () => { expect((await saved('both')).share).toBeLessThan(6); }, 200_000);
  it('has the same text as with the changes decided one by one', () => {
    const all = (revisions as Partial<typeof revisions>).decideAt;
    const t = many(6);
    t.runs.splice(3, 0, { ...N, text: 'cut', rev: revisions.revText({ kind: 'del', ...who }) });
    t.runs[5] = { ...t.runs[5], fmt: JSON.stringify({ old: { ...N, italic: true }, ...who }) } as TextRun;
    const places: number[] = [];
    let at = 0;
    for (const r of t.runs) { for (const [k, ch] of [...r.text].entries()) if (ch === '\n') places.push(at + k); at += r.text.length; }
    expect(places).toHaveLength(6);
    for (const some of [places, places.slice(1, 4), places.slice(-1), []]) for (const accept of [true, false]) expect(all!(t, accept, some.map((x) => [x, x + 1]))).toEqual([...some].reverse().reduce((d, x) => revisions.decide(d, accept, x, x + 1), t));
  });
});

describe('a row of a table brought back', () => {
  const headings = (...l: string[]) => { const f = knownBy([['Name', 'Yield'], ...l.map((t) => t.split('|'))].map((r) => [r[0], r[1] ?? ''].map((text) => JSON.stringify([{ text }]))), 1, () => true); return l.map((_, i) => f(i + 1).rows.map((x) => l[x - 1])); };
  it('comes with the heading that is between rows with no yield yet', () => {
    expect(headings('Method A', 'indole|60', 'pyrrole', 'Method B', 'furan', 'phenol|82').at(-1)).toEqual(['pyrrole', 'Method B', 'furan']);
    expect(headings('Method A', 'indole|60', 'Method B', 'furan', 'pyrrole', 'Method C', 'thiophene', 'phenol|82').at(-1)).toEqual(['Method B', 'Method C', 'thiophene']);
    // (not the names in between)
    expect(headings('Method A', 'indole|60', 'pyrrole', 'thiazole', 'oxazole', 'furan', 'phenol|82').at(-1)).toEqual(['pyrrole', 'furan']);
    // (nor names that start alike, or labels that fuller rows have too)
    expect(headings('indole|60', 'Sodium acetate', 'pyrrole|70', 'Sodium chloride', 'Sodium bromide', 'Sodium iodide', 'furan|80').at(-1)).toEqual(['Sodium chloride', 'Sodium iodide']);
    expect(headings('Compound 1|60', 'Compound 2', 'Compound 3|70', 'Compound 4', 'Compound 5', 'Compound 6', 'Compound 7|82').at(-1)).toEqual(['Compound 4', 'Compound 6']);
    expect(headings('indole|60', 'Compound 4', 'Compound 5', 'Compound 6', 'furan|82').at(-1)).toEqual(['Compound 4', 'Compound 6']);
    // (also where the first heading has a name with no yield yet under it)
    expect(headings('Method A', 'thiazole', 'indole|60', 'pyrrole', 'Method B', 'furan', 'phenol|82').at(-1)).toEqual(['pyrrole', 'Method B', 'furan']);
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
        // (and says whose it is: "Yours" only for one's own)
        for (const x of cards) {
          const [text, by] = x.here.text === 'Deleted' ? [x.other.text, x.otherBy] : [x.here.text, x.hereBy || 'ABC'[i]];
          expect(text, `${kind}, ${'ABC'[i]}`).toContain(`typed by ${by}`);
          expect(!!x.isHereTheirs, `${kind}, ${'ABC'[i]}`).toBe(x.here.text !== 'Deleted' && by !== 'ABC'[i]);
        }
      }
    }
  });
});
