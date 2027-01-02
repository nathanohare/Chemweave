// @vitest-environment jsdom
//
// Library and Knowledge Base checks of coordinators #2987: every value of a PubChem heading is read,
// the Knowledge Base stops asking the chemistry engine again about every row it can't read before each
// search, and Check Library only doubts the entries a structure it couldn't read may be.
// No chemistry value is checked here: the PubChem answers are hand-made in PubChem's own format with
// numbered placeholders for the sources' texts, and the structures are placeholder SMILES.

import { describe, expect, it } from 'vitest';
import { pubchemCompound, readValues, type Fetch } from '../src/chem/pubchem';
import { checkCompounds, type CheckDeps } from '../src/library/check';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { cleanCompound, type LibCompound } from '../src/library/library';
import { Doc } from '../src/model';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

/** PUG View's nesting for a heading, with one Information entry for each source. */
const view = (heading: string, texts: string[]) => ({
  Record: { RecordType: 'CID', RecordNumber: 1, RecordTitle: 'Benzoic acid', Section: [{ TOCHeading: heading, Information: texts.map((t) => ({ Value: { StringWithMarkup: [{ String: t }] } })) }] },
});


describe('a PubChem heading with more than twenty sources', () => {
  /** Twenty-four sources' texts, as they are written under one heading (their wording doesn't matter here). */
  const texts = Array.from({ length: 24 }, (_, i) => `value ${i + 1}`);

  it('is read to its end, so a value listed by a later source is not lost', async () => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const fetchFn = (async (url: string) => {
      if (/property/.test(url)) return json({ PropertyTable: { Properties: [{ Title: 'Compound', IUPACName: 'compound' }] } });
      if (/synonyms/.test(url)) return json({ InformationList: { Information: [{ Synonym: [] }] } });
      return json(view(/Vapor%20Pressure/.test(url) ? 'Vapor Pressure' : 'Melting Point', /Vapor%20Pressure/.test(url) ? texts : []));
    }) as unknown as Fetch;
    expect((await pubchemCompound(1, fetchFn)).vaporPressure).toEqual(texts);
  });

  it('still reads only the first few when a count is asked for', () => {
    expect(readValues(view('Melting Point', texts))).toEqual(['value 1', 'value 2', 'value 3']);
  });
});

describe('Check Library on a file with a structure the chemistry engine gave no answer for', () => {
  /** An entry whose own structure is the atoms at `xs` in a row, saved with the SMILES `smiles`. */
  const compound = (id: string, smiles: string, xs = [0, 20]): LibCompound => cleanCompound({ id, label: '', name: id, smiles, molfile: '', formula: '', mw: 0, files: [{ path: '/w/all.sdf', seen: 1 }], drawing: contents(row(xs)) } as never);
  const row = (xs: number[]): Doc => { const doc = new Doc(); doc.bulk(() => { for (const x of xs) doc.addAtom(x, 0); }); return doc; };
  const contents = (d: Doc) => ({ atoms: [...d.atoms.values()], bonds: [], captions: [], arrows: [], shapes: [] });

  /** An SD file's two records, which have no compound number; the engine says nothing of the first. `older`: the first is one older versions read otherwise, its atoms at those places. */
  const deps = (older?: number[], label?: string): CheckDeps => {
    const doc = row(older ?? [0]), other = row([0]);
    return {
      smiles: async (mbs) => mbs.map((mb) => (mb === 'one' ? undefined : mb === 'two' ? 'S2' : null)),
      structure: async () => null,
      file: async () => [
        { spot: { kind: 'drawing' as const }, atoms: [...doc.atoms.keys()], molblock: 'one', ...(older ? { older: doc } : {}) },
        { spot: { kind: 'drawing' as const }, atoms: [...other.atoms.keys()], molblock: 'two', ...(label ? { label } : {}) },
      ],
    };
  };
  const unanswered = async (entries: LibCompound[], d: CheckDeps) => (await checkCompounds(entries, d))!.unanswered ?? [];

  it('leaves out of doubt an entry whose own compound was read in the file, with no compound numbers there', async () => {
    expect(await unanswered([compound('c1', 'S1'), compound('c2', 'S2')], deps())).toEqual(['c1']);
  });

  it('still doubts one the silent structure is drawn as', async () => {
    // (twice as far apart is the same drawing at another scale; three atoms are another one)
    expect(await unanswered([compound('c2', 'S2')], deps([0, 40]))).toEqual(['c2']);
    expect(await unanswered([compound('c2', 'S2')], deps([0, 10, 20]))).toEqual([]);
  });

  it('doubts an entry the file was read without, whatever compound number it is saved with', async () => {
    const c = { ...compound('c3', 'S3'), label: '2' };
    expect(await unanswered([c], deps(undefined, '2'))).toEqual(['c3']);
  });
});

describe('a Knowledge Base whose rows the chemistry engine can\'t read', () => {
  /** An imported table of two structures, and a host that can read none of them. */
  const start = async (): Promise<{ kb: KnowledgeBaseWindow; asked: string[] }> => {
    const tables = [{
      id: 'user-unreadable',
      title: 'Unreadable Table',
      about: '',
      sources: [],
      columns: [{ key: 'name', label: 'Name', filter: true }, { key: 'smiles', label: 'SMILES' }],
      rows: [{ name: 'One', smiles: 'ZZ1' }, { name: 'Two', smiles: 'ZZ2' }],
    }];
    const asked: string[] = [];
    const host: KnowledgeBaseHost = {
      flash: () => {},
      readImported: async () => JSON.stringify(tables),
      writeImported: async () => {},
      pickTable: async () => null,
      copyText: async () => {},
      openUrl: () => {},
      canonical: async (s) => { asked.push(s); return s.startsWith('CC(') ? s : null; },
      layout: { get: () => undefined, set: () => {} },
    };
    const kb = new KnowledgeBaseWindow(host);
    return { kb, asked };
  };

  it('asks about them again at the next search, and then leaves the engine alone', async () => {
    const { kb, asked } = await start();
    const rows = () => asked.filter((s) => s.startsWith('ZZ')).length;
    const search = async (q: string) => {
      kb.close();
      await kb.open(q);
      for (let i = 0; i < 40; i++) await new Promise((r) => { setTimeout(r, 1); });
    };
    await search('CC(O)C');
    expect(rows()).toBe(2);
    // (the engine may only have been starting again: they are asked about once more)
    await search('CC(N)C');
    expect(rows()).toBe(4);
    // (it read none of them, so the next search doesn't ask about every one of them again)
    await search('CC(F)C');
    expect(rows()).toBe(4);
    kb.close();
  }, 30_000);
});
