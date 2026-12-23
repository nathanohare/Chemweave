// @vitest-environment jsdom
// Document sweep (batch 4), Insert and References dialogs: the Cross-reference list offers a
// caption inside a table's cell too.
import { describe, expect, it, vi } from 'vitest';

type Field = { name: string; value?: string; options?: { value: string; label: string }[] };
const asked: { title: string; fields: Field[] }[] = [];
let answers: Record<string, string> = {};
vi.mock('../src/ui/ask', () => ({
  ask: vi.fn(async (title: string, fields: Field[]) => { asked.push({ title, fields }); return { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...answers }; }),
}));

import { DocInsertUI, type DocInsertHost } from '../src/ui/doc-insert-ui';
import { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';

function setup(t: Partial<DocText> = {}) {
  const f = new DocFile({ ...newDocument(), ...t } as DocText);
  const inserted: DocObject[] = [];
  const host = {
    file: () => f, ed: () => f.ed, insertObject: (o: DocObject) => { inserted.push(o); return 1; }, stopBox: () => {}, flash: () => {}, focus: () => {},
    quickParts: () => [], setQuickParts: () => {}, author: () => 'A',
  } as unknown as DocInsertHost;
  return { f, inserted, ui: new DocInsertUI(host) };
}

describe('Cross-reference list, captions in table cells', () => {
  const doc = (): Partial<DocText> => ({
    runs: [{ text: 'Intro.\n' }, objectRun(1, {}), { text: '\nFigure ' }, objectRun(3, {}), { text: '. Outside' }] as never,
    paras: [{}, {}, {}],
    objects: {
      1: { kind: 'table', table: { cols: [200], rows: [[{ runs: [{ text: 'Table ' }, objectRun(2, {}), { text: '. Yields' }] as never }]], head: 0, lines: 'grid' } },
      2: { kind: 'seq', name: 'Table' },
      3: { kind: 'seq', name: 'Figure' },
    } as never,
  });

  it('lists the caption in a cell, with its number, among the others in order', async () => {
    answers = {};
    const { ui } = setup(doc());
    asked.length = 0;
    await ui.crossReference();
    expect(asked[0].fields[0].options!.map((x) => x.label)).toEqual(['Caption: Table 1. Yields', 'Caption: Figure 1. Outside']);
  });

  it('inserts a reference to it, by its text and by its page (bookmarked at the caption in the cell)', async () => {
    const { ui, f, inserted } = setup(doc());
    answers = { target: 'c:2', what: 'text' };
    await ui.crossReference();
    expect(inserted).toEqual([{ kind: 'ref', target: 2 }]);
    answers = { target: 'c:2', what: 'page' };
    await ui.crossReference();
    expect(inserted[1]).toMatchObject({ kind: 'field', code: 'pageref', target: '_Cap2' });
    // the bookmark is on the caption's own paragraph: its row can be on a later page than the table starts on
    const table = f.t.objects[1] as Extract<DocObject, { kind: 'table' }>;
    expect(table.table.rows[0][0].paras![0].marks).toEqual(['_Cap2']);
    expect(f.t.paras[1].marks).toBeUndefined();
  });
});
