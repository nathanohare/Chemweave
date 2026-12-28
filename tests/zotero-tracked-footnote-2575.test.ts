// @vitest-environment jsdom
//
// Zotero moving a citation out of a footnote under Track Changes: rejecting the changes gives the footnote back with its
// citation, accepting them leaves the citation in the text once, and a document restricted to tracked changes lets the
// move through whole.
import { describe, expect, it } from 'vitest';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { decideEverywhere } from '../src/document/revisions';
import { allowedEdit } from '../src/document/protect';
import { runZotero, zoteroFields, type ZoteroHost, type ZoteroPost } from '../src/document/zotero-live';

const who = { author: 'Researcher', date: '2026-01-01T00:00:00Z' };

class Host implements ZoteroHost {
  readonly docId = 'test-doc';
  refused = 0;
  constructor(public t: DocText) {}
  text(): DocText { return this.t; }
  change(t: DocText): void { if (this.t.protect && !allowedEdit(this.t, t)) { this.refused++; return; } this.t = t; }
  replaceObject(): void { throw new Error('a tracked move is one change'); }
  tracking() { return who; }
  picked(): number | null { return null; }
  canInsert(): boolean { return true; }
  insert(): number { return 0; }
  ownParagraph(): void {}
  select(): void {}
  async choose(): Promise<number> { return 0; }
  activate(): void {}
}

const out = async (host: Host, ids: string[]): Promise<void> => {
  const steps = [['Document.convert', ['test-doc', ids, 'Http', ids.map(() => 0)]], ['Document.complete', ['test-doc']]];
  const post: ZoteroPost = async () => { const [command, args] = steps.shift()!; return { status: 200, text: JSON.stringify({ command, arguments: args }) }; };
  await runZotero('setDocPrefs', host, post);
};
const cites = (t: DocText): (number | undefined)[] => t.runs.map((r) => r.obj).filter((x) => x !== undefined);
const inNote = (t: DocText): (number | undefined)[] => { const n = t.objects[2]; return n?.kind === 'note' ? n.runs.map((r) => r.obj).filter((x) => x !== undefined) : []; };

describe('a citation moved out of a footnote with changes tracked', () => {
  for (const protect of [false, true]) for (const [what, words, two] of [['alone', '', false], ['with words', 'As shown in ', false], ['with another', '', true]] as const) it(`is as it was on Reject All, and once in the text on Accept All: ${what}${protect ? ', restricted to tracked changes' : ''}`, async () => {
    const cite: DocObject = { kind: 'cite', refs: [] };
    const note: DocObject = { kind: 'note', runs: [...(words ? [{ text: words }] : []), objectRun(1), ...(two ? [objectRun(3)] : [])] };
    const start = { ...newDocument(), track: true, ...(protect ? { protect: { edit: 'trackedChanges' } } : {}), runs: [{ text: 'Text.' }, objectRun(2, { sup: true })], objects: { 1: cite, 2: note, ...(two ? { 3: cite } : {}) } } as unknown as DocText;
    const host = new Host(start);
    await out(host, two ? ['1', '3'] : ['1']);
    expect(host.refused).toBe(0);
    expect(zoteroFields(host.t).map((f) => [f.id, f.noteIndex])).toEqual(two ? [['1', 0], ['3', 0]] : [['1', 0]]);
    const back = decideEverywhere(host.t, false), kept = decideEverywhere(host.t, true);
    expect([cites(back), inNote(back)]).toEqual([[2], two ? [1, 3] : [1]]);
    expect(cites(kept)).toEqual([...(words ? [2] : []), 1, ...(two ? [3] : [])]);
    if (words) expect(inNote(kept)).toEqual([]);
    // (asked again, nothing is put in twice)
    await out(host, two ? ['1', '3'] : ['1']);
    expect(cites(decideEverywhere(host.t, true))).toEqual(cites(kept));
  });
});
