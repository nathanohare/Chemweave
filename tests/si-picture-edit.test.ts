// Picture Format ▸ Crop and Rotate on SI figures: the edit kept with the figure (no second file),
// turns that keep the same part cropped, an SVG picture turned and cropped as SVG, the compiled
// SI drawing the figure so, and older projects' edited copies still shown as they are.
import { describe, expect, it } from 'vitest';
import { cleanCrop, editRecord, editSvg, isPlain, orientation, pictureEditOf, showsCopy, shownEdit, shownWidth, svgSize, turned, type PictureEdit } from '../src/si/picture-edit';

const plain: PictureEdit = { original: 'images/a.png', rotate: 0, flip: false, crop: { l: 0, t: 0, r: 0, b: 0 } };
const apply = (m: number[], x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

describe('turning', () => {
  it('maps the corners where a turn or a flip puts them', () => {
    // a 4 × 2 picture turned right: 2 wide, 4 tall; its top left corner goes to the top right
    const r = orientation(4, 2, 1, false);
    expect([r.w, r.h]).toEqual([2, 4]);
    expect(apply(r.m, 0, 0)).toEqual([2, 0]);
    expect(apply(r.m, 4, 2)).toEqual([0, 4]);
    const f = orientation(4, 2, 0, true);
    expect(apply(f.m, 0, 0)).toEqual([4, 0]);
    const half = orientation(4, 2, 2, false);
    expect(apply(half.m, 0, 0)).toEqual([4, 2]);
  });

  it('four turns, or two flips, are the original again, crop and all', () => {
    const e = { ...plain, crop: { l: 0.1, t: 0.2, r: 0.3, b: 0 } };
    let x = e;
    for (let i = 0; i < 4; i++) x = turned(x, 'right');
    expect(x).toEqual(e);
    expect(turned(turned(e, 'right'), 'left')).toEqual(e);
    expect(turned(turned(e, 'flipH'), 'flipH')).toEqual(e);
    expect(turned(turned(e, 'flipV'), 'flipV')).toEqual(e);
  });

  it('a turn as shown is the same as the original turned and flipped as recorded', () => {
    // the shown picture's corners, after each kind of turn, match orientation() of the record
    const w = 4, h = 2;
    const shown = (e: PictureEdit, x: number, y: number) => apply(orientation(w, h, e.rotate, e.flip).m, x, y);
    for (const start of [plain, { ...plain, rotate: 1 as const }, { ...plain, flip: true }, { ...plain, rotate: 3 as const, flip: true }]) {
      const o = orientation(w, h, start.rotate, start.flip);
      const right = turned(start, 'right');
      const [px, py] = shown(start, 0, 0);
      // turning the shown picture right moves (px, py) to (H - py, px)
      expect(shown(right, 0, 0)).toEqual([o.h - py, px]);
      const fh = turned(start, 'flipH');
      expect(shown(fh, 0, 0)).toEqual([o.w - px, py]);
      const fv = turned(start, 'flipV');
      expect(shown(fv, 0, 0)).toEqual([px, o.h - py]);
    }
  });

  it('the crop keeps the same part through a turn', () => {
    // 10% off the left, turned right: 10% off the top
    expect(turned({ ...plain, crop: { l: 0.1, t: 0, r: 0, b: 0 } }, 'right').crop).toEqual({ l: 0, t: 0.1, r: 0, b: 0 });
    expect(turned({ ...plain, crop: { l: 0.1, t: 0, r: 0, b: 0 } }, 'flipH').crop).toEqual({ l: 0, t: 0, r: 0.1, b: 0 });
  });
});

describe('a width set by hand', () => {
  // (geometry only: the width shown, as a share of the original's, after a rotation or a crop)
  it('follows the part kept and a quarter turn', () => {
    const plain: PictureEdit = { original: 'a.png', rotate: 0, flip: false, crop: { l: 0, t: 0, r: 0, b: 0 } };
    expect(shownWidth(200, 100, plain)).toBeCloseTo(1);
    expect(shownWidth(200, 100, { ...plain, crop: { l: 0.25, t: 0, r: 0.25, b: 0 } })).toBeCloseTo(0.5);
    expect(shownWidth(200, 100, { ...plain, rotate: 1 })).toBeCloseTo(0.5);
    expect(shownWidth(200, 100, { ...plain, rotate: 1, crop: { l: 0.5, t: 0, r: 0, b: 0 } })).toBeCloseTo(0.25);
  });
  it('reads an SVG’s size from the file', () => {
    expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30"/>')).toBeNull();
    expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30"></svg>')).toEqual({ w: 40, h: 30 });
  });
});

describe('the record', () => {
  it('reads safely, keeps only what differs, and never crops everything away', () => {
    expect(pictureEditOf({ file: 'x.png' })).toBeNull();
    const rec = { original: 'images/a.png', rotate: 5, crop: { l: 'x', r: 0.2 } };
    // (the figure shows its picture, drawn cropped and turned as recorded)
    const entry = { file: 'images/a.png', chemweave_picture: rec };
    expect(pictureEditOf(entry)).toEqual({ original: 'images/a.png', rotate: 1, flip: false, crop: { l: 0, t: 0, r: 0.2, b: 0 } });
    expect(shownEdit(entry)).toEqual({ original: 'images/a.png', rotate: 1, flip: false, crop: { l: 0, t: 0, r: 0.2, b: 0 } });
    expect(showsCopy(entry)).toBe(false);
    // (the picture changed elsewhere, or by hand: the record is left behind)
    expect(pictureEditOf({ file: 'images/new.png', chemweave_picture: rec })).toBeNull();
    expect(shownEdit({ file: 'images/new.png', chemweave_picture: rec })).toBeNull();
    // (nothing to apply: shown as the file is)
    expect(shownEdit({ file: 'images/a.png', chemweave_picture: { original: 'images/a.png' } })).toBeNull();
    expect(editRecord(plain)).toEqual({ original: 'images/a.png' });
    // (a copy is never written into the record now)
    expect(editRecord({ ...plain, rotate: 2, copy: 'images/a (edited).png' })).toEqual({ original: 'images/a.png', rotate: 2 });
    expect(isPlain(plain)).toBe(true);
    const c = cleanCrop({ l: 0.8, t: 0, r: 0.8, b: 0 });
    expect(c.l + c.r).toBeLessThanOrEqual(0.99);
  });

  it('an older project’s edited copy is shown as it is, not cropped a second time', () => {
    const rec = { original: 'images/a.png', copy: 'images/a (edited).png', rotate: 1, crop: { l: 0.1, t: 0, r: 0, b: 0 } };
    const old = { file: 'images/a (edited).png', chemweave_picture: rec };
    expect(pictureEditOf(old)).toEqual({ original: 'images/a.png', copy: 'images/a (edited).png', rotate: 1, flip: false, crop: { l: 0.1, t: 0, r: 0, b: 0 } });
    expect(showsCopy(old)).toBe(true);
    expect(shownEdit(old)).toBeNull();
    // (after an older Reset Picture: the original shown, the copy's name kept, nothing applied)
    const reset = { file: 'images/a.png', chemweave_picture: { original: 'images/a.png', copy: 'images/a (edited).png' } };
    expect(showsCopy(reset)).toBe(false);
    expect(shownEdit(reset)).toBeNull();
    expect(pictureEditOf(reset)?.copy).toBe('images/a (edited).png');
    // (the original shown again outside Chemweave while the record still says how the copy was made: shown whole, as before)
    const back = { file: 'images/a.png', chemweave_picture: rec };
    expect(shownEdit(back)).toBeNull();
    expect(isPlain(pictureEditOf(back)!)).toBe(true);
  });
});

describe('an SVG picture', () => {
  const svg = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="40pt" height="20pt" viewBox="10 5 40 20"><rect x="10" y="5" width="40" height="20"/></svg>';
  // (40 pt = 53.333333 px and 20 pt = 26.666667 px, at 96 px and 72 pt to the inch)
  it('rotated right: the size swapped in the same units, the drawing with its own view box in a rotated group', () => {
    const got = editSvg(svg, { ...plain, rotate: 1 })!;
    expect(got).toContain('width="20pt"');
    expect(got).toContain('height="40pt"');
    expect(got).toContain('viewBox="0 0 26.666667 53.333333"');
    expect(got).toContain('<svg x="0" y="0" width="53.333333" height="26.666667" viewBox="10 5 40 20" overflow="visible">');
    // the original's top left goes to the rotated picture's top right
    const m = /matrix\(([^)]*)\)/.exec(got)![1].split(' ').map(Number);
    expect(apply(m, 0, 0)).toEqual([26.666667, 0]);
    expect(got.startsWith('<?xml')).toBe(true);
    expect(got.endsWith('</svg></g></svg>')).toBe(true);
  });
  it('cropped: the view box is the part kept, and the size follows', () => {
    const got = editSvg(svg, { ...plain, crop: { l: 0.25, t: 0, r: 0.25, b: 0.5 } })!;
    expect(got).toContain('viewBox="13.333333 0 26.666667 13.333333"');
    expect(got).toContain('width="20pt"');
    expect(got).toContain('height="10pt"');
  });
  it('finds the root past comments and the prolog, with a ">" in a value, and keeps preserveAspectRatio', () => {
    const tricky = '<?xml version="1.0"?><!-- made <svg width="1" height="1"> --><svg xmlns="http://www.w3.org/2000/svg" data-x="a>b" preserveAspectRatio="none" width="40" height="20" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>';
    const got = editSvg(tricky, { ...plain, rotate: 1 })!;
    expect(got).toContain('<!-- made <svg width="1" height="1"> -->');
    expect(got).toContain('data-x="a>b"');
    expect(got).toContain('preserveAspectRatio="none"');
    expect(got.indexOf('<g transform')).toBeGreaterThan(got.indexOf('data-x="a>b"'));
  });
  it('with no view box, the size in centimeters is read in pixels', () => {
    // 10 cm = 377.95 px (96 px to the inch, 2.54 cm to the inch)
    const got = editSvg('<svg xmlns="http://www.w3.org/2000/svg" width="10cm" height="5cm"><rect width="300" height="100"/></svg>', { ...plain, rotate: 1 })!;
    expect(got).toContain('width="5cm"');
    const [w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(got)!.slice(1).map(Number);
    expect(w).toBeCloseTo(188.976, 2);
    expect(h).toBeCloseTo(377.953, 2);
  });
  it('a picture whose size can’t be read is left as it is', () => {
    expect(editSvg('<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>', plain)).toBeNull();
    expect(editSvg('not a picture', plain)).toBeNull();
  });
});

async function exampleProject() {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join, relative } = await import('node:path');
  const { MemoryFolder } = await import('../src/si/folder');
  const { SiProject } = await import('../src/si/project');
  const root = join(__dirname, 'fixtures', 'si-example');
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p))); } };
  walk(root);
  const p = await SiProject.open(f);
  const s = p.sections.find((x) => x.type !== 'data' && x.type !== 'spectra')!;
  return { f, p, s, SiProject };
}

/** A figure of the section, its mark at the end of the section's text. */
async function figureIn(p: Awaited<ReturnType<typeof exampleProject>>['p'], s: Awaited<ReturnType<typeof exampleProject>>['s'], bytes: Uint8Array, ext: string, stem: string): Promise<string> {
  const id = await p.addTextFigure(s, bytes, ext, { stem });
  await p.writeSectionText(s, `${await p.readSectionText(s)}\n\n!figure{${id}} A figure.\n`);
  return id;
}

/** The pictures in a compiled document. */
const picturesOf = (doc: { objects: Record<number, unknown> }) => Object.values(doc.objects).filter((o): o is { kind: 'picture'; src: string; w: number; h: number } => !!o && (o as { kind?: string }).kind === 'picture');

// a 40 × 20 pt SVG with a 40 × 20 view box (made here for the test)
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40pt" height="20pt" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>';
const svgOf = (src: string): string => decodeURIComponent(src.slice(src.indexOf(',') + 1)).includes('<svg') ? decodeURIComponent(src.slice(src.indexOf(',') + 1)) : new TextDecoder().decode(Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (c) => c.charCodeAt(0)));

describe('in a project', () => {
  it('finds a figure’s text and keeps how its picture is edited in its entry, the picture file unchanged', async () => {
    const { f, p, s, SiProject } = await exampleProject();
    const id = await p.addTextFigure(s, new Uint8Array([1, 2, 3]), 'png', { stem: 'photo' });
    const got = await p.figureOwnerOf(id);
    expect(got?.owner).toBe(s);
    expect(got?.entry.file).toBe('images/photo.png');
    await p.setFigureEntry(s, id, { ...got!.entry, chemweave_picture: editRecord({ ...plain, original: 'images/photo.png', rotate: 2 }) });
    const again = await SiProject.open(f);
    const entry = (await again.figureOwnerOf(id))!.entry;
    expect(entry.file).toBe('images/photo.png');
    expect(shownEdit(entry)?.rotate).toBe(2);
    expect([...f.files.keys()].filter((k) => k.includes('(edited)'))).toEqual([]);
    expect([...(f.files.get(`${s.folder}/images/photo.png`) ?? [])]).toEqual([1, 2, 3]);
  });

  it('moves an older project’s edited copy to the Trash only when nothing else shows it, never the original', async () => {
    const { f, p, s } = await exampleProject();
    const id = await p.addTextFigure(s, new Uint8Array([1]), 'png', { stem: 'photo' });
    const copy = 'images/photo (edited).png';
    f.files.set(`${s.folder}/${copy}`, new Uint8Array([2]));
    // (another figure that shows the same copy: it stays)
    const other = await p.addTextFigure(s, new Uint8Array([3]), 'png', { stem: 'other' });
    await p.setFigureEntry(s, other, { file: copy });
    await p.removeEditedCopy(s, id, copy, 'images/photo.png');
    expect(f.files.has(`${s.folder}/${copy}`)).toBe(true);
    await p.setFigureEntry(s, other, { file: 'images/other.png' });
    // (never the original, nor a file outside images/)
    await p.removeEditedCopy(s, id, 'images/photo.png', 'images/photo.png');
    await p.removeEditedCopy(s, id, 'section.json', 'images/photo.png');
    expect(f.files.has(`${s.folder}/images/photo.png`)).toBe(true);
    expect(f.files.has(`${s.folder}/section.json`)).toBe(true);
    await p.removeEditedCopy(s, id, copy, 'images/photo.png');
    expect(f.files.has(`${s.folder}/${copy}`)).toBe(false);
    // (moved to the Trash, not deleted)
    const { listTrash } = await import('../src/si/trash');
    expect((await listTrash(p)).map((e) => e.kind)).toContain('edited_picture');
  });

  it('a deleted cropped figure comes back from the Trash cropped', async () => {
    const { p, s } = await exampleProject();
    const { listTrash, restoreFromTrash } = await import('../src/si/trash');
    const id = await figureIn(p, s, new TextEncoder().encode(SVG), 'svg', 'drawing');
    const entry = (await p.figureOwnerOf(id))!.entry;
    await p.setFigureEntry(s, id, { ...entry, chemweave_picture: editRecord({ ...plain, original: String(entry.file), rotate: 1, crop: { l: 0.25, t: 0, r: 0, b: 0 } }) });
    await p.deleteTextObject(s, 'figure', id);
    expect(await p.figureOwnerOf(id)).toBeNull();
    const t = (await listTrash(p)).find((e) => e.kind === 'figure')!;
    await restoreFromTrash(p, t.id);
    const figs = await p.ownerFigures(s);
    const back = Object.values(figs)[Object.values(figs).length - 1];
    expect(shownEdit(back)).toEqual({ original: (back as { file: string }).file, rotate: 1, flip: false, crop: { l: 0.25, t: 0, r: 0, b: 0 } });
  });
});

describe('the compiled SI', () => {
  const host = { contentsOf: () => null, sizeOf: () => null, facts: async (m: string[]) => m.map(() => null) };

  it('draws an SVG figure cropped and turned from its picture, and an older edited copy as it is', async () => {
    const { compileSi } = await import('../src/si/compile-doc');
    const { p, s } = await exampleProject();
    const id = await figureIn(p, s, new TextEncoder().encode(SVG), 'svg', 'drawing');
    const plainPics = picturesOf((await compileSi(p, host)).doc);
    const entry = (await p.figureOwnerOf(id))!.entry;
    // (turned right and the left half of the turned picture cut off)
    await p.setFigureEntry(s, id, { ...entry, chemweave_picture: editRecord({ ...plain, original: String(entry.file), rotate: 1, crop: { l: 0.5, t: 0, r: 0, b: 0 } }) });
    const got = await compileSi(p, host);
    const pics = picturesOf(got.doc);
    expect(pics.length).toBe(plainPics.length);
    const pic = pics.find((x) => svgOf(x.src).includes('<g transform'))!;
    expect(pic).toBeTruthy();
    // (the same scale as the whole picture: as wide as half its height, as tall as its width)
    const whole = plainPics.find((x) => svgOf(x.src).includes('viewBox="0 0 40 20"') && !svgOf(x.src).includes('<g transform'))!;
    expect(pic.w).toBeCloseTo(whole.h / 2, 1);
    expect(pic.h).toBeCloseTo(whole.w, 1);
    // (an older project: the figure shows its edited copy, which is printed as it is)
    const copy = 'images/drawing (edited).svg';
    await p.folder.writeBytes(`${s.folder}/${copy}`, new TextEncoder().encode(SVG));
    await p.setFigureEntry(s, id, { ...entry, file: copy, chemweave_picture: { original: String(entry.file), copy, rotate: 1 } });
    const old = picturesOf((await compileSi(p, host)).doc);
    expect(old.some((x) => svgOf(x.src).includes('<g transform'))).toBe(false);
  });

  it('a photo is cropped by the host, or printed whole and said so without one', async () => {
    const { compileSi } = await import('../src/si/compile-doc');
    const { p, s } = await exampleProject();
    // (a 1 × 1 PNG, made here: the signature, IHDR, IDAT and IEND chunks)
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const id = await figureIn(p, s, png, 'png', 'photo');
    const entry = (await p.figureOwnerOf(id))!.entry;
    await p.setFigureEntry(s, id, { ...entry, chemweave_picture: editRecord({ ...plain, original: String(entry.file), flip: true }) });
    const without = await compileSi(p, host);
    expect(without.notes.some((n) => n.includes('could not be cropped or rotated here, so it is printed whole'))).toBe(true);
    const asked: unknown[] = [];
    const withHost = await compileSi(p, { ...host, editPicture: async (name: string, _b: Uint8Array, e: PictureEdit) => { asked.push([name, e.flip]); return { bytes: png, mime: 'image/png' }; } });
    expect(asked).toEqual([['photo.png', true]]);
    expect(withHost.notes.some((n) => n.includes('could not be cropped'))).toBe(false);
  });
});
