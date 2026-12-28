// @vitest-environment jsdom
//
// Zotero moving a citation out of a footnote under Track Changes: rejecting the changes gives the footnote back, with
// its citation.
import { describe, expect, it } from 'vitest';
import { newDocument, objectOffsets, objectRun, type DocObject, type DocText } from '../src/document/document';
import { decideEverywhere, trackedReplace } from '../src/document/revisions';
import { runZotero, type ZoteroHost, type ZoteroPost } from '../src/document/zotero-live';
import type { TextRun } from '../src/model';

const who = { author: 'Researcher', date: '2026-01-01T00:00:00Z' };

class Tracked implements ZoteroHost {
  readonly docId = 'test-doc';
  constructor(public t: DocText) {}
  text(): DocText { return this.t; }
  change(t: DocText): void { this.t = t; }
  replaceObject(id: number, runs: TextRun[]): void {
    const at = objectOffsets(this.t.runs).get(id);
    if (at !== undefined) this.t = trackedReplace(this.t, at, at + 1, runs, undefined, who).t;
  }
  picked(): number | null { return null; }
  canInsert(): boolean { return true; }
  insert(): number { return 0; }
  ownParagraph(): void {}
  select(): void {}
  async choose(): Promise<number> { return 0; }
  activate(): void {}
}


describe('a citation moved out of a footnote with changes tracked', () => {
  const move = async (host: Tracked, to: number): Promise<void> => {
    const steps = [['Document.convert', ['test-doc', ['1', '3'].slice(0, host.t.objects[3] ? 2 : 1), 'Http', host.t.objects[3] ? [to, to] : [to]]], ['Document.complete', ['test-doc']]];
    const post: ZoteroPost = async () => { const [command, args] = steps.shift()!; return { status: 200, text: JSON.stringify({ command, arguments: args }) }; };
    await runZotero('setDocPrefs', host, post);
  };
  const cites = (t: DocText): (number | undefined)[] => t.runs.map((r) => r.obj).filter((x) => x !== undefined);
  for (const [what, words, two] of [['alone', '', false], ['with words', 'As shown in ', false], ['with another', '', true]] as const) it(`is not lost on Reject All or Accept All: ${what}`, async () => {
    const note: DocObject = { kind: 'note', runs: [...(words ? [{ text: words }] : []), objectRun(1), ...(two ? [objectRun(3)] : [])] };
    const cite: DocObject = { kind: 'cite', refs: [] };
    const host = new Tracked({ ...newDocument(), track: true, runs: [{ text: 'Text.' }, objectRun(2, { sup: true })], objects: { 1: cite, 2: note, ...(two ? { 3: cite } : {}) } } as DocText);
    await move(host, 0);
    const want = [...(words ? [2] : []), 1, ...(two ? [3] : [])];
    for (const accept of [false, true]) expect(cites(decideEverywhere(host.t, accept))).toEqual(want);
    // (and back into a footnote while nothing is decided yet)
    await move(host, 1);
    expect(cites(host.t)).not.toContain(1);
    for (const accept of [false, true]) expect(cites(decideEverywhere(host.t, accept))).toHaveLength(words || two ? 2 : 1);
  });
});
