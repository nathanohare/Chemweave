// @vitest-environment jsdom
//
// The time Zotero's move of many citations takes with changes tracked (apart from zotero-tracked-notes-2575.test.ts, which runs on
// the code before too, where this takes minutes).
import { expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun, type DocObject, type DocText } from '../src/document/document';
import { blankRef, type Reference } from '../src/document/references';
import type { TextRun } from '../src/model';

const ref = (id: string, who: string, title: string, year: string): Reference => ({ ...blankRef('article', id), authors: [who], title, year });
const refs = [ref('a', 'Doe, J.', 'On acids', '2001'), ref('b', 'Roe, R.', 'On bases', '2002')];
const cite = (ref: string): DocObject => ({ kind: 'cite', refs: [ref] });
const base = (runs: TextRun[], objects: DocText['objects'], more: Partial<DocText> = {}): Partial<DocText> => ({ track: true, references: refs, runs, paras: [{}], objects, ...more });
type Step = [string, unknown[]] | ((last: unknown) => [string, unknown[]]);

/** The document window with `t`, and Zotero's commands run in it. */
async function open(t: Partial<DocText>) {
  let steps: Step[] = [];
  const answers: unknown[] = [];
  const zoteroPost = async (endpoint: string, body: string) => {
    if (endpoint === 'respond') answers.push(JSON.parse(body));
    const next = steps.shift()!;
    const [command, args] = typeof next === 'function' ? next(answers[answers.length - 1]) : next;
    return { status: 200, text: JSON.stringify({ command, arguments: ['doc', ...args] }) };
  };
  const { dm, f } = await docMode(t, { zoteroPost, flash: () => {} });
  const run = async (...s: Step[]): Promise<void> => { steps = [...s, ['Document.complete', []]]; await (dm as unknown as { zotero(c: string): Promise<void> }).zotero('setDocPrefs'); };
  const move = (ids: string[], note: number) => run(['Document.convert', [ids, 'Http', ids.map(() => note)]]);
  return { f, run, move, answers, t: () => f.t as DocText };
}

it('moves two thousand citations in step with their number', async () => {
  const time = async (n: number): Promise<number> => {
    const runs: TextRun[] = [], objects: DocText['objects'] = {};
    for (let i = 1; i <= n; i++) { runs.push({ text: 'word ' }, objectRun(i)); objects[i] = cite(i % 2 ? 'a' : 'b'); }
    const w = await open(base(runs, objects));
    const at = performance.now();
    await w.move(Object.keys(objects), 1);
    expect(w.t().runs.filter((r) => r.obj !== undefined)).toHaveLength(2 * n);
    return performance.now() - at;
  };
  await time(100);
  const one = await time(500), four = await time(2000);
  expect(four / Math.max(one, 5)).toBeLessThan(12);
}, 60_000);
