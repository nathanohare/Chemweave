// @vitest-environment jsdom
// A document's figures are recorded once; when the icons arrive (a .docx with icons opened before
// they had loaded drew them empty and too small, laptop bench) they are recorded again.

import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/sheet/structure-doc', () => ({ structureDoc: (c: unknown) => ({ c }) }));
let w = 0;
vi.mock('../src/render/picture', () => ({
  recordPicture: () => (w ? { box: { x1: 0, y1: 0, x2: w, y2: w }, items: [] } : null),
  pictureCanvas: () => ({ canvas: document.createElement('canvas') }),
}));
let loading = false;
vi.mock('../src/render/images', () => ({ imageLoading: () => loading }));

import { FigurePictures } from '../src/document/figures';
import { newDocument } from '../src/document/document';

describe('FigurePictures', () => {
  it('records each drawing once, and again after forget()', () => {
    const f = new FigurePictures();
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const style = newDocument().drawingStyle;
    // nothing to draw yet (the icon's outline isn't loaded): the size of an empty drawing
    expect(f.size(contents, style)).toEqual({ w: 24, h: 24 });
    w = 60;
    expect(f.size(contents, style)).toEqual({ w: 24, h: 24 });
    f.forget();
    expect(f.size(contents, style)).toEqual({ w: 60, h: 60 });
  });

  // a figure recorded while a picture in it was still decoding left that picture out (an effects
  // picture is never given whole): that recording is not kept, so PDF export and print, which wait
  // for the pictures, record it again with the picture in it (#1147 outside review, round 3)
  it('does not keep a recording made while a picture in it was loading', () => {
    const f = new FigurePictures();
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AA==' }] } as never;
    const style = newDocument().drawingStyle;
    loading = true;
    w = 10;
    expect(f.size(contents, style)).toEqual({ w: 10, h: 10 });
    loading = false;
    w = 40;
    expect(f.size(contents, style)).toEqual({ w: 40, h: 40 });
    w = 0;
    loading = false;
  });

  it('draws a figure again once its picture has loaded, even when nothing else was drawn while it loaded', () => {
    const f = new FigurePictures();
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AA==' }] } as never;
    const style = newDocument().drawingStyle;
    // (a borderless picture cut to a shape, alone, while it decodes: nothing to draw)
    loading = true;
    w = 0;
    expect(f.bitmap(contents, style, 1, true)).toBeNull();
    loading = false;
    w = 40;
    expect(f.bitmap(contents, style, 1, true)).not.toBeNull();
    w = 0;
  });
});
