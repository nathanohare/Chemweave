// @vitest-environment jsdom
//
// Zotero moving a citation out of a footnote under Track Changes: rejecting the changes gives the footnote back, with
// its citation.
import { describe, expect, it } from 'vitest';
import * as rt from '../src/richtext';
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
  for (const words of ['', 'As shown in ']) it(`is back in the footnote on Reject All${words ? ', which has words of its own' : ''}`, async () => {
    const steps = [['Document.convert', ['test-doc', ['1'], 'Http', [0]]], ['Document.complete', ['test-doc']]];
    const post: ZoteroPost = async () => { const [command, args] = steps.shift()!; return { status: 200, text: JSON.stringify({ command, arguments: args }) }; };
    const note: DocObject = { kind: 'note', runs: [...(words ? [{ text: words }] : []), objectRun(1)] };
    const host = new Tracked({ ...newDocument(), runs: [{ text: 'Text.' }, objectRun(2, { sup: true })], objects: { 1: { kind: 'cite', refs: [] }, 2: note } });
    await runZotero('setDocPrefs', host, post);
    const inNote = (t: DocText): boolean => { const n = t.objects[2]; return n?.kind === 'note' && n.runs.some((r) => r.obj === 1); };
    const back = decideEverywhere(host.t, false), kept = decideEverywhere(host.t, true);
    expect([back.runs.filter((r) => r.obj !== undefined).map((r) => r.obj), inNote(back)]).toEqual([[2], true]);
    expect(rt.plainText(back.runs)).toContain('Text.');
    expect(kept.runs.some((r) => r.obj === 1)).toBe(true);
    if (words) expect(inNote(kept)).toBe(false);
  });
});
