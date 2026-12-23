// @vitest-environment jsdom
//
// A PDF whose scan could not be read because a decoder file did not load is tried again by the Live
// Preview. PDF.js is a stand-in here, asking for its decoder as the real one does.
import { expect, it, vi } from 'vitest';

let opened = 0;
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: { workerSrc: 'stand-in' },
  getDocument: (o: { BinaryDataFactory: new () => { fetch(x: { kind: string; filename: string }): Promise<Uint8Array> } }) => {
    opened++;
    const objs = new Map<string, unknown>();
    const page = {
      objs, commonObjs: [], cleanup: () => undefined,
      getViewport: ({ scale }: { scale: number }) => ({ width: 10 * scale, height: 10 * scale }),
      render: () => ({ promise: new o.BinaryDataFactory().fetch({ kind: 'wasmUrl', filename: 'openjpeg.wasm' }).then(() => objs.set('img', {}), () => objs.set('img', null)) }),
    };
    return { promise: Promise.resolve({ numPages: 1, getPage: async () => page }), destroy: async () => undefined };
  },
}));

it('a scanned PDF is drawn again after a decoder could not be loaded, and then kept', async () => {
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    const c = create(tag);
    if (tag === 'canvas') Object.assign(c, { getContext: () => ({ fillRect: () => undefined, getImageData: () => ({ data: new Uint8ClampedArray(64).fill(255) }) }), toDataURL: () => 'data:image/png;base64,AAAA' });
    return c;
  }) as typeof document.createElement);
  const { pdfPagesKept } = await import('../src/render/pdf-page');
  let online = false;
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(4), { status: online ? 200 : 404 }));
  const draw = async (): Promise<boolean | undefined> => { const got = await pdfPagesKept(new Uint8Array([1, 2, 3])); await new Promise((ok) => setTimeout(ok, 0)); return got![0].failed; };
  expect(await draw()).toBe(true);
  online = true;
  expect(await draw()).toBeUndefined();
  expect(await draw()).toBeUndefined();
  expect(opened).toBe(2);
});
