// @vitest-environment jsdom
// Spelling, grammar and chemical formatting as warnings (src/warnings/text.ts): the slips found in a drawing's and a
// document's text, how one is ignored in a file, and that the choices of Typing and Proofing and of Settings ▸
// Warnings are one. (The checks themselves: spelling.test.ts, docx-proofing.test.ts. The chemistry is textbook.)
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { plainText } from '../src/richtext';
import { setTypingPrefs, typingPrefs, FORMAT_TYPE } from '../src/text/typing';
import { DEFAULT_CHEM_CHECK_RULES } from '../src/text/chemtext';
import { setWarningSwitches, switchOn, warningPrefs, withOffEverywhere, withSwitch, type FileChoices } from '../src/warnings/control';
import { loadSpeller } from '../src/text/spelling';
import { ReviewWarnings } from '../src/ui/review-warnings';
import { grammarIssues } from '../src/text/grammar';
import { documentSlips, drawingSlips, fixDrawingText, formatRules, hasText, readySpeller } from '../src/warnings/text';
import { structureWarnings, type WarnedDrawing } from '../src/ui/structure-warnings';

beforeAll(async () => {
  vi.stubGlobal('fetch', async (f: string) => ({ ok: true, text: async () => readFileSync(`public/${f.replace('./', '')}`, 'utf8') }));
  await new Promise<void>((done) => readySpeller(done));
});
afterEach(() => { setWarningSwitches({}); setTypingPrefs({ dictionary: [], spelling: true, chemCheck: true, chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES } }); });

const caption = (doc: Doc, text: string, more: object = {}) => doc.addCaption({ x: 0, y: 0, runs: [{ text }], ...more } as never);

/** A drawing with these texts, and the host its Warnings list has. */
function drawing(...texts: string[]) {
  const doc = new Doc();
  doc.edit('texts', () => { for (const t of texts) caption(doc, t); });
  let choices: FileChoices = {};
  const d: WarnedDrawing = { doc, list: () => [], ignored: () => [], on: () => [] };
  const steps: string[] = [];
  const host = structureWarnings({
    drawings: () => [d], choices: () => choices, goTo: () => {}, measure: () => (() => 0) as never, addWord: (w) => setTypingPrefs({ dictionary: [...typingPrefs.dictionary, w] }),
    change: (label, changes, own) => { steps.push(label); doc.edit(label, () => { for (const c of changes.values()) c(doc); }); choices = { ...choices, ...own }; },
  }, { setOffEverywhere: (type, off) => setWarningSwitches(withOffEverywhere(warningPrefs.switches, type, off)), settings: () => {}, review: () => {} });
  const said = () => host.items('list').map((x) => x.text);
  return { doc, host, said, steps, choices: () => choices };
}

describe('the slips in a drawing\'s text', () => {
  it('are found with what to change, by type', () => {
    const { host } = drawing('A stirrd solution of PdCl2 in the the flask', 'Heated for a hour , then cooled to 25°C');
    expect(host.items('list').map((x) => [x.type, x.text, x.fix?.label])).toEqual([
      ['text.misspelled', '“stirrd” is not in the dictionary', undefined],
      ['text.formula', 'Formula without subscripts: “PdCl2”', 'Change to PdCl₂'],
      ['text.repeated-word', '“the” twice: “the the”', 'Remove One'],
      ['text.article', '“an” before a vowel sound: “a hour”', 'Change to “an”'],
      ['text.space-before', 'Space before “,”: “hour ,”', 'Remove Space'],
      ['text.unit-space', expect.stringContaining('25°C'), 'Change to 25 °C'],
    ]);
  });

  it('leaves alone what is right, words lined up with spaces, and what Chemweave wrote itself', () => {
    expect(drawing('(a) NaOH, MeOH, rt, 2 h', 'reagent      yield', 'Suzuki coupling, 85%').said()).toEqual([]);
    const doc = new Doc();
    doc.edit('texts', () => { for (const role of ['label', 'descriptors']) caption(doc, 'C9H8O4 xqzv', { attach: { atoms: [], side: 'below', gap: 1, shift: 0, role } }); });
    expect(drawingSlips(doc)).toEqual([]);
    expect(hasText(doc)).toBe(false);
  });

  it('are corrected in a text box, a shape and a table cell, and keep the look of the rest', () => {
    const { doc, host } = drawing();
    doc.edit('b', () => { doc.addCaption({ x: 0, y: 0, runs: [{ text: 'Add ', bold: true }, { text: 'PdCl2' }] } as never); });
    host.items('list')[0].fix!.run();
    const [c] = doc.captions.values();
    expect(plainText(c.runs)).toBe('Add PdCl2');
    expect(c.runs[0].bold).toBe(true);
    expect(c.runs.find((r) => r.sub)?.text).toBe('2');
    expect(host.items('list')).toEqual([]);
    doc.undo();
    expect(host.items('list')).toHaveLength(1);

    let id = 0;
    doc.edit('s', () => { id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, text: { runs: [{ text: 'the the' }] }, table: { cols: [10], head: 0, title: [{ text: 'Table 1. the the yields' }], notes: [{ text: 'after a hour' }], rows: [[{ runs: [{ text: 'a hour' }] }]] } } as never).id; });
    const at = drawingSlips(doc).filter((x) => x.on.id === id && x.on.kind === 'shape');
    expect(at.map((x) => x.on.cell)).toEqual([undefined, { r: 0, c: 0 }, undefined, undefined]);
    expect(at.map((x) => x.on.table)).toEqual([undefined, undefined, 'title', 'notes']);
    doc.edit('fix', () => { for (const x of at) fixDrawingText(doc, x.on, x.slip.fix!.edits); });
    const s = doc.shapes.get(id)!;
    expect([plainText(s.text!.runs), plainText(s.table!.rows[0][0].runs)]).toEqual(['the', 'an hour']);
    expect([plainText(s.table!.title!), plainText(s.table!.notes!)]).toEqual(['Table 1. the yields', 'after an hour']);
  });

  it('offers a misspelled word\'s corrections and the dictionary', () => {
    const { doc, host, said } = drawing('A stirrd solution');
    const choices = host.items('review')[0].choices!();
    expect(choices.at(-1)!.label).toBe('Add to Dictionary');
    choices.find((c) => c.label === 'stirred')!.run();
    expect(plainText([...doc.captions.values()][0].runs)).toBe('A stirred solution');
    doc.undo();
    expect(said()).toHaveLength(1);
    host.items('list')[0].choices!().at(-1)!.run();
    expect(said()).toEqual([]);
  });
});

describe('text typed in after its warnings were listed', () => {
  const box = (doc: Doc) => [...doc.captions.values()][0];
  const type = (doc: Doc, text: string) => doc.edit('type', () => doc.updateCaption(box(doc).id, { runs: [{ text } as never] }));

  it('has a fix made where the words are now, or not at all', () => {
    const { doc, host } = drawing('We added 5mL of stirrd water.');
    const [spelling, unit] = ['text.misspelled', 'text.unit-space'].map((t) => host.items('list').find((x) => x.type === t)!), stirred = spelling.choices!().find((c) => c.label === 'stirred')!;
    type(doc, 'Then we added 5mL of stirrd water.');
    unit.fix!.run();
    stirred.run();
    expect(plainText(box(doc).runs).replace(/\s/g, ' ')).toBe('Then we added 5 mL of stirred water.');
    type(doc, 'Nothing.');
    unit.fix!.run();
    expect(plainText(box(doc).runs)).toBe('Nothing.');
  });

  it('and the review goes on to the second of the same words once the first is put right', async () => {
    const { host } = drawing('Add 5mL now and 5mL later.');
    let went = 0;
    const review = new ReviewWarnings();
    review.start({ ...host, items: (place) => host.items(place).map((x) => ({ ...x, goTo: () => { went++; } })) });
    expect(went).toBe(1);
    document.querySelector<HTMLElement>('.review-warnings [data-a="fix"]')!.click();
    review.refresh();
    await new Promise((r) => setTimeout(r, 5));
    expect(went).toBe(2);
    expect(host.items('review')).toHaveLength(1);
    review.close();
  });
});

it('the word lists are for every editor: the same words given again change nothing', async () => {
  const sp = (await loadSpeller())!;
  sp.setPersonal(['zqx', 'qzx']);
  const given = sp.personal;
  sp.setPersonal(['QZX', 'zqx']);
  expect(sp.personal).toBe(given);
  sp.setPersonal([]);
  expect(sp.personal.size).toBe(0);
});

describe('ignoring a slip', () => {
  it('is for its words in that file: every one of them, and not another', () => {
    const { host, said, choices, steps } = drawing('A stirrd solution', 'Stirrd and wormed');
    host.ignore([host.items('list')[0]]);
    expect(choices().textIgnored).toEqual(['text.misspelled|stirrd']);
    // (a capital makes it another word: it is flagged where it is written so)
    expect(said()).toEqual(['“Stirrd” is not in the dictionary']);
    host.ignore(host.items('list'));
    expect(said()).toEqual([]);
    expect(host.ignored()).toHaveLength(2);
    host.restore([host.ignored()[0]]);
    expect(said()).toHaveLength(1);
    host.restoreAll();
    expect(said()).toHaveLength(2);
    expect(choices()).toEqual({ textIgnored: undefined });
    expect(steps).toEqual(['Ignore Warning', 'Ignore Warning', 'Restore Warning', 'Restore All Warnings']);
  });

  it('a type is turned off for the file, and on again with Restore All', () => {
    const { host, said, choices } = drawing('A stirrd solution of PdCl2');
    host.setOffHere('text.misspelled', true);
    expect(said()).toEqual(['Formula without subscripts: “PdCl2”']);
    expect(formatRules('list', { warningsOff: Object.values(FORMAT_TYPE) })).toBeNull();
    host.restoreAll();
    expect(choices().warningsOff).toBeUndefined();
    expect(said()).toHaveLength(2);
  });
});

describe('a document\'s words', () => {
  const run = (text: string, more: object = {}) => ({ text, ...more }) as never;
  it('are looked through by paragraph, with places in the whole text', () => {
    const got = documentSlips({}, [run('All is well.\nUse PdCl2\nin a hour')]);
    expect(got.map((x) => [x.type, x.start, x.end])).toEqual([['text.formula', 17, 22], ['text.article', 26, 27]]);
  });
  it('are read without what is tracked as deleted', () => {
    const del = { rev: 'del|Researcher|' };
    expect(documentSlips({}, [run('the '), run('the ', del), run('flask')]).map((x) => x.type)).toEqual([]);
  });
});

describe('one choice in two places', () => {
  it('Typing and Proofing changes the List boxes of Settings ▸ Warnings', () => {
    setTypingPrefs({ spelling: false });
    expect([switchOn('text.misspelled', 'list'), switchOn('text.misspelled', 'review')]).toEqual([false, false]);
    setTypingPrefs({ spelling: true });
    expect(warningPrefs.switches).toEqual({});
    setTypingPrefs({ chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES, range: false } });
    expect([switchOn('text.number-range', 'list'), switchOn('text.formula', 'list')]).toEqual([false, true]);
    setTypingPrefs({ chemCheck: false });
    expect(switchOn('text.formula', 'list')).toBe(false);
    setTypingPrefs({ chemCheck: true });
    expect([switchOn('text.number-range', 'list'), switchOn('text.formula', 'list')]).toEqual([false, true]);
  });

  it('and the other way round', () => {
    setWarningSwitches(withSwitch(withSwitch({}, 'text.misspelled', { list: false }), 'text.unit-space', { list: false }));
    expect(typingPrefs.spelling).toBe(false);
    expect(typingPrefs.chemCheck).toBe(true);
    expect(typingPrefs.chemCheckRules).toEqual({ ...DEFAULT_CHEM_CHECK_RULES, unit: false });
    setWarningSwitches({});
    expect([typingPrefs.spelling, typingPrefs.chemCheckRules!.unit]).toEqual([true, true]);
    // (all off: turned on again in Typing and Proofing, the rules are those that were on)
    setWarningSwitches(Object.values(FORMAT_TYPE).reduce((s, id) => withSwitch(s, id, { list: false }), {}));
    expect([typingPrefs.chemCheck, typingPrefs.chemCheckRules!.formula]).toEqual([false, true]);
  });

  it('a review can have a type that is not underlined', () => {
    setWarningSwitches(withSwitch({}, 'text.misspelled', { list: false }));
    // (and the settings read again, which say the same, leave it)
    setTypingPrefs({ spelling: false });
    const { host, said } = drawing('A stirrd solution');
    expect(said()).toEqual([]);
    expect(host.items('review')).toHaveLength(1);
  });
});


describe('"a" and "an"', () => {
  const wrong = (text: string) => grammarIssues(text).filter((g) => g.kind === 'article').map((g) => g.fix);
  it('are left before what can be said either way, and flagged where only one is right', () => {
    for (const t of ['an sp³ carbon', 'a FASTA file', 'an mL of water', 'a mL of water', 'an SiMe₂ group', 'a NaCl plate', 'a SUM formula', 'an NMR tube', 'a hexane wash', 'an EtOH wash']) expect(wrong(t), t).toEqual([]);
    expect(['a NMR tube', 'a HPLC trace', 'an DFT study', 'an solution', 'a SEM image', 'a oven', 'a EtOH wash'].flatMap(wrong)).toEqual(['an', 'an', 'a', 'a', 'an', 'an', 'an']);
  });
  it('a sentence can start with a symbol', () => {
    expect(grammarIssues('It is absorbed. λ is the wavelength. δH is in ppm. λmax is in nm. \u00b5max is a rate.')).toEqual([]);
  });
});
