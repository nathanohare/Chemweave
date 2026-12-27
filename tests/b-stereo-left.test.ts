// @vitest-environment jsdom
//
// Stereo labels Chemweave placed, saved and opened again (coordinators #2081): they follow Settings, as before they were saved.

import { afterEach, describe, expect, it } from 'vitest';
import { atomStereoPlace, atomStereoText, ownStereoLabel, setStereoSize, setStereoText } from '../src/chem/stereo';
import { stereoLook } from '../src/chem/stereo-look';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc, type Atom, type StereoInfo } from '../src/model';
import { arialWidth } from '../src/text-metrics';

afterEach(() => { Object.assign(stereoLook, { parens: true, size: 75 }); });

const rules: StereoInfo = { atom: (id) => (id ? 'R' : null), bond: () => null, asFirst: () => true };
/** A carbon with three neighbors that shows its label. */
function drawn(): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const c = doc.addAtom(100, 100).id;
    for (const [x, y] of [[87.5, 107.2], [112.5, 107.2], [100, 85.6]]) doc.addBond(c, doc.addAtom(x, y).id, 1);
    doc.updateAtom(c, { showStereo: true });
  });
  doc.stereo = { ...rules, atom: (id) => (id === labeled(doc).id ? 'R' : null) };
  return doc;
}
const labeled = (doc: Doc): Atom => [...doc.atoms.values()].find((a) => a.showStereo)!;
const reopened = (text: string): Doc => { const { doc } = readCdxml(text); doc.stereo = { ...rules, atom: (id) => (id === labeled(doc).id ? 'R' : null) }; return doc; };
/** The label as drawn: its text, size and place from its atom. */
const shown = (doc: Doc) => { const a = labeled(doc), text = atomStereoText(a, doc.stereo)!, p = atomStereoPlace(doc, a, text, arialWidth); return { text, size: p.size, dx: p.x - a.x, dy: p.y - a.y }; };
const near = (a: ReturnType<typeof shown>, b: ReturnType<typeof shown>) => { expect(a.text).toBe(b.text); for (const k of ['size', 'dx', 'dy'] as const) expect(a[k], k).toBeCloseTo(b[k], 1); };

describe('a stereo label Chemweave placed, saved and opened again', () => {
  it('has the size and place Settings gives it, before and after another save', () => {
    const doc = drawn(), at75 = shown(doc), file = writeCdxml(doc);
    const back = reopened(file);
    near(shown(back), at75);
    stereoLook.size = 120;
    const at120 = shown(doc);
    expect(at120.size).toBeCloseTo(at75.size * 1.6, 6);
    near(shown(back), at120);
    // (saved with nothing else changed)
    const again = reopened(writeCdxml(back));
    near(shown(again), at120);
    stereoLook.size = 75;
    near(shown(again), at75);
    stereoLook.parens = false;
    near(shown(again), { ...shown(doc) });
  });
  it('is written the same again while nothing changed', () => {
    const file = writeCdxml(drawn());
    expect(writeCdxml(reopened(file))).toBe(file);
  });
  it('follows Settings again when a text typed over it is cleared, saved in between or not', () => {
    for (const start of [drawn(), reopened(writeCdxml(drawn()))]) for (const saved of [false, true]) {
      stereoLook.size = 75;
      let doc = start;
      doc.edit('Type', () => setStereoText(doc, 'a', labeled(doc).id, '(R*)', arialWidth));
      if (saved) doc = reopened(writeCdxml(doc));
      stereoLook.size = 120;
      expect(shown(doc)).toMatchObject({ text: '(R*)', size: 7.5 });
      doc.edit('Clear', () => setStereoText(doc, 'a', labeled(doc).id, '', arialWidth));
      const like = drawn();
      near(shown(doc), shown(like));
      near(shown(reopened(writeCdxml(doc))), shown(like));
    }
  });
  it('stays where another program put it', () => {
    const file = writeCdxml(drawn()), was = shown(reopened(file));
    const moved = file.replace(/(<objecttag[^>]*Name="stereo"[^>]*>\s*<t[^>]* p=")([\d.]+)/, (_, head: string, x: string) => `${head}${(Number(x) + 20).toFixed(2)}`);
    expect(moved).not.toBe(file);
    const doc = reopened(moved);
    stereoLook.size = 120;
    expect(shown(doc).size).toBe(was.size);
    expect(shown(doc).dx).toBeCloseTo(was.dx + 20, 1);
  });
  it('keeps its place on a scaled bond, whose line width the file has to the hundredth', () => {
    // (4.72 points as placed, 4.75 as the scale read back gives it)
    expect(ownStereoLabel({ s: 0.6333, stereoLabel: { text: '(E)', dx: 1, dy: 2, size: 4.72, auto: true } }, 10)).toBeDefined();
    expect(ownStereoLabel({ s: 0.6333, stereoLabel: { text: '(E)', dx: 1, dy: 2, size: 4.5, auto: true } }, 10)).toBeUndefined();
  });
  it('keeps a size given by hand', () => {
    const doc = reopened(writeCdxml(drawn()));
    doc.edit('Size', () => setStereoSize(doc, [labeled(doc).id], [], 9, arialWidth));
    stereoLook.size = 120;
    expect(shown(doc).size).toBe(9);
    expect(shown(reopened(writeCdxml(doc))).size).toBe(9);
  });
  it('is another program’s once that gave it another size, and one from a file without the mark stays as it is', () => {
    const file = writeCdxml(drawn());
    const size = /Name="stereo"[\s\S]*?<s [^>]*size="([\d.]+)"/.exec(file)![1];
    const other = file.replace(/(Name="stereo"[\s\S]*?<s [^>]*size=")[\d.]+/, '$16');
    const bare = file.replace(/<objecttag [^>]*Chem Illustrator settings[^>]*(?:\/>|>\s*<\/objecttag>)/g, '');
    expect(bare).not.toBe(file);
    stereoLook.size = 120;
    expect(shown(reopened(other)).size).toBe(6);
    expect(shown(reopened(bare)).size).toBe(Number(size));
  });
});
