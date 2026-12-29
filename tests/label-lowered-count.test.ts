// @vitest-environment jsdom
//
// A label's count lowered before a minus on the line, O₂- or O₂−, is a count, not the charge's digit. (IUPAC Red Book 2005, Table
// IX: superoxide is dioxide(1−), O2 with one −; oxide is O with 2−. Decision #1753: O2- typed on the line is oxide.)

import { describe, expect, it } from 'vitest';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Editor } from '../src/editor/editor';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { plainText } from '../src/richtext';

// (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
const canvas: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : () => undefined), set: () => true });
HTMLCanvasElement.prototype.getContext = (() => canvas) as never;
window.requestAnimationFrame = () => 0;
interface Typing {
  applyLabel(id: number, text: string): void;
  applyTypedLabel(id: number, text: string, marks?: string): void;
  newCaption(at: { x: number; y: number }): void;
  closeCaption(): void;
  say: (message: string) => void;
  captionEd: { ed: { type(text: string): void; toggle(key: 'sub'): void } } | null;
}
function editorOf(doc: Doc): Editor & Typing {
  const scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, over);
  return new Editor(doc, new Renderer(scene, over), host) as unknown as Editor & Typing;
}
/** The atoms' symbols and total charge in the molfile. */
function structure(doc: Doc): string {
  const lines = toMolfile(doc, [...doc.atoms.keys()]).molblock.split('\n');
  const n = Number(lines[3].slice(0, 3));
  const atoms = lines.slice(4, 4 + n).map((l) => l.slice(31, 34).trim()).sort().join('');
  const charge = lines.filter((l) => l.startsWith('M  CHG')).flatMap((l) => l.slice(9).trim().split(/\s+/).map(Number)).filter((_, i) => i % 2).reduce((a, b) => a + b, 0);
  return `${atoms} ${charge}`;
}
function labeled(text: string, marks?: string) {
  const doc = new Doc(), ed = editorOf(doc);
  let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6).id; });
  doc.edit('Label', () => { if (marks === undefined) ed.applyLabel(id, text); else ed.applyTypedLabel(id, text, marks); });
  return { doc, id, label: doc.atoms.get(id)!.label, marks: doc.atoms.get(id)!.labelMarks, is: structure(doc) };
}

describe('a count lowered before a sign on the line', () => {
  it('stays a count: O₂- and O₂− are superoxide', () => {
    for (const text of ['O₂-', 'O₂−', 'O₂–', 'O₂⁻']) expect([text, labeled(text).label, labeled(text).is]).toEqual([text, text, 'OO -1']);
    // (S2 with one −, disulfide(•1−), and S3 with one −, trisulfide(•1−): Table IX)
    expect(labeled('S₂-').is).toBe('SS -1');
    expect(labeled('S₃−').is).toBe('SSS -1');
  });
  it('is never one atom with that charge, where the ion has no structure to read', () => {
    // (H3+ is trihydrogen(1+), Hg2 with 2+ dimercury(2+), not one atom with 3+ or 2+: Table IX; aluminum's ion is 3+, not 2+)
    for (const text of ['H₃+', 'Hg₂+', 'Al₂+', 'Cl₂-']) {
      const { doc, id, label } = labeled(text);
      expect(label, text).toBe(text);
      expect(atomWarnings(doc, doc.atoms.get(id)!).join(), text).toMatch(/can't be read as chemistry/);
    }
  });
  it('leaves oxide, peroxide and the ions whose count is read as one as they were', () => {
    // (oxide and peroxide, azide, sulfate, nitrite, ammonium, tetrahydridoborate: Table IX; two atoms and 2− in O2 2−)
    for (const [text, label, is] of [['O2-', 'O2-', 'O -2'], ['O₂2-', 'O22-', 'OO -2'], ['O₂²⁻', 'O22-', 'OO -2'], ['N₃-', 'N3-', 'NNN -1'], ['SO₄2-', 'SO42-', 'OOOOS -2'], ['NO₂-', 'NO2-', 'NOO -1'], ['NH₄+', 'NH4+', 'N 1'], ['BH₄−', 'BH4−', 'B -1']] as const) {
      expect([text, labeled(text).label, labeled(text).is]).toEqual([text, label, is]);
    }
    // (its charge lowered with its count by mistake: sulfate, which has no 42 oxygens)
    expect([labeled('SO₄₂-').label, labeled('SO₄₂-').is]).toEqual(['SO42-', 'OOOOS -2']);
  });
  it('is the usual charge of a metal alone, lowered by mistake', () => {
    // (the ions of calcium, magnesium, iron, aluminum and praseodymium in their salts: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., chs. 5, 7, 25 and 30)
    for (const [text, label, is] of [['Ca₂+', 'Ca2+', 'Ca 2'], ['Mg₂+', 'Mg2+', 'Mg 2'], ['Fe₂+', 'Fe2+', 'Fe 2'], ['Fe₃+', 'Fe3+', 'Fe 3'], ['Al₃+', 'Al3+', 'Al 3'], ['Pr₃+', 'Pr3+', 'Pr 3']] as const) {
      expect([text, labeled(text).label, labeled(text).is]).toEqual([text, label, is]);
    }
    // (lowered with Subscript, its look is kept as set by hand)
    expect(labeled('Fe2+', '.._.')).toMatchObject({ label: 'Fe2+', marks: '.._.', is: 'Fe 2' });
  });
  it('is one step to undo', () => {
    const { doc, id } = labeled('O₂-');
    doc.undo();
    expect(doc.atoms.get(id)!.label).toBeNull();
  });
});

describe('a count lowered with Subscript', () => {
  it('in the label box is a count too: O2- with its 2 lowered', () => {
    expect(labeled('O2-', '._.')).toMatchObject({ label: 'O₂-', marks: undefined, is: 'OO -1' });
    // (its other look stays: a bold 2, lowered)
    expect(labeled('O2-', '.D.')).toMatchObject({ label: 'O₂-', marks: '.B.', is: 'OO -1' });
    expect(labeled('O2-', '...')).toMatchObject({ label: 'O2-', is: 'O -2' });
    expect(labeled('NH4+', '.._.')).toMatchObject({ label: 'NH4+', is: 'N 1' });
  });
  it('in text typed at the end of a bond stays text, not an oxide', () => {
    const typed = (lowered: boolean, symbol = 'O') => {
      const doc = new Doc(), ed = editorOf(doc), said: string[] = [];
      ed.say = (m) => said.push(m);
      doc.edit('Draw', () => { doc.addBond(doc.addAtom(100, 100, 6).id, doc.addAtom(80, 100, 6).id, 1); });
      ed.newCaption({ x: 100, y: 100 });
      const box = ed.captionEd!.ed;
      box.type(symbol);
      if (lowered) box.toggle('sub');
      box.type('2');
      if (lowered) box.toggle('sub');
      box.type(symbol === 'O' ? '-' : '+');
      ed.closeCaption();
      return [[...doc.captions.values()].map((c) => plainText(c.runs)), [...doc.atoms.values()].map((a) => a.label).filter((l) => l), said.join()];
    };
    expect(typed(true)).toEqual([['O2-'], [], expect.stringMatching(/“O₂-” stays text/)]);
    expect(typed(false)).toEqual([[], ['O2-'], expect.stringMatching(/^O2- is now an atom/)]);
    expect(typed(true, 'Fe')).toEqual([[], ['Fe2+'], expect.stringMatching(/^Fe2\+ is now an atom/)]);
  });
});

it('keeps the lowered charge of a metal’s ion', () => {
  // (ions of one atom: calcium(2+), gold(3+), manganese(3+), ruthenium(3+), named as in the Red Book, IR-5.3.2.2; Al2+ is none of aluminum's in a salt, so it stays as typed)
  for (const [text, is] of [['Ca₂+', 'Ca 2'], ['Au₃+', 'Au 3'], ['Mn₃+', 'Mn 3'], ['Ru₃+', 'Ru 3']]) expect(labeled(text).is, text).toBe(is);
});
