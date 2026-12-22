// @vitest-environment jsdom
//
// Number Compounds under a structure that has a yield already: the number goes below the yield, or above it with
// the setting (Scheme Settings, "Number a structure that has a yield").
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachFromTag, attachTag, attachWhereItIs } from '../src/editor/attached';
import { Editor } from '../src/editor/editor';
import { plainMeasure } from '../src/chem/reaction';
import { DEFAULT_SCHEME_PREFS, parseSchemePrefs, setSchemePrefs } from '../src/chem/scheme-layout';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Renderer } from '../src/render/renderer';
import { plainText } from '../src/richtext';
import { Doc, type Attachment } from '../src/model';

vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } unobserve() { /* nor here */ } disconnect() { /* nor here */ } });
window.requestAnimationFrame = () => 0;

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const pm = plainMeasure(doc);
  // (jsdom has no canvas to measure text on)
  const renderer = Object.assign(new Renderer(scene, overlay), { captionBox: pm.captionBox });
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  return ed;
}

afterEach(() => setSchemePrefs(DEFAULT_SCHEME_PREFS));

/** Two bonds side by side, a yield (`tied` to it, or typed there) under the first. */
function scheme(tied: boolean, role: Attachment['role'] = 'caption') {
  const doc = new Doc(), ed = editorOf(doc);
  const at: number[] = [];
  doc.edit('structures', () => { for (const x of [0, 100]) { const a = doc.addAtom(x - 12, 0), b = doc.addAtom(x + 12, 0); doc.addBond(a.id, b.id); at.push(a.id, b.id); } });
  const yieldId = doc.edit('yield', () => {
    const c = doc.addCaption({ x: -10, y: 14, runs: [{ text: '95%' }], justify: 'center' });
    if (tied) doc.updateCaption(c.id, { attach: attachWhereItIs(doc, c, new Set(at.slice(0, 2)), plainMeasure(doc), role)! });
    return c.id;
  });
  const box = (id: number) => plainMeasure(doc).captionBox(doc.captions.get(id)!);
  const numbers = () => [...doc.captions.values()].filter((c) => c.id !== yieldId).sort((p, q) => p.x - q.x).map((c) => c.id);
  return { doc, ed, at, yieldId, box, numbers };
}

describe.each([['typed under the structure', false], ['tied to the structure', true]] as const)('a yield %s', (_name, tied) => {
  it('stays where it is, with the number below it', () => {
    const { doc, ed, yieldId, box, numbers } = scheme(tied);
    const was = box(yieldId);
    expect(ed.numberCompounds({ start: 1 })).toBe(2);
    expect(box(yieldId)).toEqual(was);
    const [one, two] = numbers();
    expect(plainText(doc.captions.get(one)!.runs)).toBe('1');
    expect(box(one).y1).toBeGreaterThan(was.y2);
    // (the row's numbers on one line)
    expect(box(two).y1).toBeCloseTo(box(one).y1, 3);
    doc.undo();
    expect(doc.captions.size).toBe(1);
  });

  it('moves down with the number above it, when that is chosen, in one step', () => {
    const { doc, ed, yieldId, box, numbers } = scheme(tied);
    const was = box(yieldId);
    expect(ed.numberCompounds({ start: 1, above: true })).toBe(2);
    const [one, two] = numbers();
    expect(box(one).y1).toBeGreaterThan(0);
    expect(box(one).y1).toBeLessThan(was.y2);
    expect(box(yieldId).y1).toBeGreaterThan(box(one).y2);
    expect(box(two).y1).toBeCloseTo(box(one).y1, 3);
    doc.undo();
    expect(doc.captions.size).toBe(1);
    expect(box(yieldId)).toEqual(was);
  });
});

it('the order is kept when the structure moves, and in a saved file', () => {
  const { doc, ed, at, yieldId, box, numbers } = scheme(true);
  ed.numberCompounds({ start: 1 });
  doc.edit('move', () => { for (const id of at) doc.updateAtom(id, { y: 50 }); });
  const [one] = numbers();
  expect(box(yieldId).y1).toBeGreaterThan(50);
  expect(box(one).y1).toBeGreaterThan(box(yieldId).y2);
  const attach = doc.captions.get(one)!.attach!;
  expect(attachFromTag(attachTag(attach))).toEqual({ ...attach, atoms: [] });
  // (the order is kept in the file, so a later change to the structure keeps it)
  const again = readCdxml(writeCdxml(doc)).doc;
  expect([...again.captions.values()].filter((c) => c.attach?.outer).map((c) => plainText(c.runs))).toEqual(['1']);
});

it('descriptors under a structure stay nearest it too', () => {
  const { ed, yieldId, box, numbers } = scheme(true, 'descriptors');
  const was = box(yieldId);
  ed.numberCompounds({ start: 1 });
  expect(box(yieldId)).toEqual(was);
  expect(box(numbers()[0]).y1).toBeGreaterThan(was.y2);
});

it('the setting is kept, and is below the yield unless chosen', () => {
  expect(parseSchemePrefs({}).numberAbove).toBe(false);
  expect(parseSchemePrefs({ numberAbove: true }).numberAbove).toBe(true);
  expect(parseSchemePrefs({ numberAbove: 'yes' }).numberAbove).toBe(false);
});

describe('other text under a structure', () => {
  /** One bond with these texts under it, each tied to it or typed there. */
  function under(...texts: { text: string; y: number; tied?: boolean }[]) {
    const doc = new Doc(), ed = editorOf(doc);
    const at = doc.edit('structure', () => { const a = doc.addAtom(-12, 0), b = doc.addAtom(12, 0); doc.addBond(a.id, b.id); return [a.id, b.id]; });
    const ids = texts.map((t) => doc.edit('text', () => {
      const c = doc.addCaption({ x: 0, y: t.y, runs: [{ text: t.text }], justify: 'center' });
      if (t.tied) doc.updateCaption(c.id, { attach: attachWhereItIs(doc, c, new Set(at), plainMeasure(doc), 'caption')! });
      return c.id;
    }));
    const box = (id: number) => plainMeasure(doc).captionBox(doc.captions.get(id)!);
    const number = () => [...doc.captions.keys()].find((id) => !ids.includes(id))!;
    return { doc, ed, at, ids, box, number };
  }

  it.each(['95% yield', '95%, 99% ee', '95%\n99% ee'])('a longer typed yield (%s) is not written over, either way', (text) => {
    for (const above of [false, true]) {
      const { ed, ids, box, number } = under({ text, y: 14 });
      ed.numberCompounds({ start: 1, above });
      const n = box(number()), y = box(ids[0]);
      if (above) expect(y.y1).toBeGreaterThan(n.y2); else expect(n.y1).toBeGreaterThan(y.y2);
    }
  });

  it('a tied yield and a line typed below it both make room, in their order', () => {
    for (const above of [false, true]) {
      const { ed, ids, box, number } = under({ text: '95%', y: 14, tied: true }, { text: '99% ee', y: 28 });
      ed.numberCompounds({ start: 1, above });
      const [a, b] = ids.map(box), n = box(number());
      expect(b.y1).toBeGreaterThan(a.y2);
      if (above) expect(a.y1).toBeGreaterThan(n.y2); else expect(n.y1).toBeGreaterThan(b.y2);
    }
  });

  it('a tied yield dragged well away no longer decides where the number goes', () => {
    const { doc, ed, ids, box, number } = under({ text: '95%', y: 14, tied: true });
    doc.edit('drag', () => { const c = doc.captions.get(ids[0])!; doc.updateCaption(c.id, { x: c.x + 60, y: c.y + 80 }); });
    ed.numberCompounds({ start: 1 });
    expect(box(number()).y1).toBeLessThan(20);
  });

  it('a number typed below a tied yield stays below it when renumbered', () => {
    const { doc, ed, ids, box } = under({ text: '95%', y: 14, tied: true }, { text: '7', y: 28 });
    const was = box(ids[0]);
    ed.numberCompounds({ start: 1 });
    expect(plainText(doc.captions.get(ids[1])!.runs)).toBe('1');
    expect(box(ids[0])).toEqual(was);
    expect(box(ids[1]).y1).toBeGreaterThan(was.y2);
  });

  it('a number dragged back over the yield stays over it, and takes its place there', () => {
    const { doc, ed, ids, box, number } = under({ text: '95%', y: 14, tied: true });
    ed.numberCompounds({ start: 1 });
    const id = number();
    expect(doc.captions.get(id)!.attach!.outer).toBe(true);
    doc.edit('drag', () => { doc.updateCaption(id, { y: doc.captions.get(ids[0])!.y - 8 }); });
    expect(doc.captions.get(id)!.attach!.outer).toBeUndefined();
    // (and the yield makes room at once)
    expect(box(ids[0]).y1).toBeGreaterThanOrEqual(box(id).y2 - 0.01);
  });

  it('a yield makes room when the row\'s other numbers bring the one above it down', () => {
    // a structure numbered above its yield, then a taller one beside it numbered too: the numbers line up lower
    const { doc, ed, ids, box, number } = under({ text: '95%', y: 14 });
    ed.numberCompounds({ start: 1, above: true });
    const one = number(), was = box(one);
    doc.edit('taller', () => { const a = doc.addAtom(100, 14), b = doc.addAtom(124, -14); doc.addBond(a.id, b.id); });
    ed.clearSelection();
    ed.numberCompounds({ start: 1, above: true });
    expect(box(one).y1).toBeGreaterThan(was.y1 + 5);
    expect(box(ids[0]).y1).toBeGreaterThan(box(one).y2);
  });

  it('a yield between two close structures belongs to the nearer one', () => {
    const { doc, ed, at, ids, box } = under({ text: '95% yield', y: 14 });
    const far = doc.edit('neighbor', () => { const a = doc.addAtom(-42, 0), b = doc.addAtom(-18, 0); doc.addBond(a.id, b.id); return a.id; });
    const was = box(ids[0]);
    ed.sel.atoms.clear(); for (const id of doc.fragmentOf(far)) ed.sel.atoms.add(id);
    ed.numberCompounds({ start: 1, above: true });
    expect(box(ids[0])).toEqual(was);
    ed.clearSelection(); for (const id of at) ed.sel.atoms.add(id);
    ed.numberCompounds({ start: 2, above: true });
    expect(box(ids[0]).y1).toBeGreaterThan(was.y1);
  });

  it('an arrow\'s conditions under a reagent drawn over it stay where they are, above or below', () => {
    for (const above of [false, true]) {
      const doc = new Doc(), ed = editorOf(doc);
      const { text, n } = doc.edit('step', () => {
        for (const x of [-120, 120]) { const a = doc.addAtom(x - 12, 40), b = doc.addAtom(x + 12, 40); doc.addBond(a.id, b.id); }
        const a = doc.addAtom(-12, 0), b = doc.addAtom(12, 0); doc.addBond(a.id, b.id);
        doc.addArrow({ tail: { x: -80, y: 40 }, head: { x: 80, y: 40 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 });
        return { text: doc.addCaption({ x: 0, y: 16, runs: [{ text: 'NaOH' }], justify: 'center' }).id, n: doc.captions.size };
      });
      const m = plainMeasure(doc), was = m.captionBox(doc.captions.get(text)!);
      ed.numberCompounds({ start: 1, reagents: true, above });
      expect(doc.captions.size).toBe(n + 3);
      expect([above, m.captionBox(doc.captions.get(text)!)]).toEqual([above, was]);
    }
  });

  it('an ID the drawing style puts above its structure stays close to it', () => {
    const { doc, ed, box, number } = under({ text: '95%', y: 14 });
    doc.edit('style', () => doc.setStyle({ ...doc.style, idLook: { ...doc.style.idLook, side: 'above' } }));
    ed.numberCompounds({ start: 1 });
    expect(box(number()).y2).toBeLessThan(0);
    expect(box(number()).y2).toBeGreaterThan(-15);
  });
});
