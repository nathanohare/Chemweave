// Opening a presentation of very many slides holds only some of the slides' parts at a time. The file is built in code.
// (a window of its own, as in tests/growth.ts: jsdom keeps every element with an id, and so its document, as a property of the window)
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readPptx } from '../src/io/pptx-read';
import { fileCases } from './growth-cases';
import { SAMPLES } from './growth-samples';

beforeAll(() => {
  const require = createRequire(import.meta.url), at = require.resolve('jsdom');
  const { JSDOM } = require(at) as { JSDOM: new (html: string) => { window: Record<string, unknown> } }, { window } = new JSDOM('');
  window.addEventListener = () => {};
  Object.assign(require(join(dirname(at), 'jsdom/living/window-properties.js')) as object, { elementAttached() {}, elementDetached() {}, elementAttributeModified() {} });
  for (const k of ['DOMParser', 'XMLSerializer', 'Node', 'Element', 'Document', 'document']) vi.stubGlobal(k, window[k]);
});

describe('a presentation of hundreds of slides', () => {
  it('is opened without holding every slide’s part until the end', async () => {
    const { parts } = SAMPLES['pptx, shapes'], files = typeof parts === 'function' ? await parts() : parts;
    const many = fileCases(files, false, /charts/).find((c) => c.name.includes('presentation.xml: files such as slides/slide1.xml, each named once'))!.make(400);
    const bytes = zipSync(Object.fromEntries(Object.entries(many).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])));
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void, heap: number[] = [];
    const parse = DOMParser.prototype.parseFromString;
    let slides = 0;
    // (not a spy, which would keep every document it gave)
    DOMParser.prototype.parseFromString = function (text, type) {
      if (/<p:sld[ >]/.test(text.slice(0, 200)) && ++slides % 100 === 0) { gc(); heap.push(process.memoryUsage().heapUsed / 1e6); }
      return parse.call(this, text, type);
    };
    try { expect(readPptx(bytes).slides).toHaveLength(401); } finally { DOMParser.prototype.parseFromString = parse; }
    expect(slides).toBeGreaterThanOrEqual(400);
    // (each slide's part takes about 0.3 MB here)
    expect(Math.max(...heap) - heap[0]).toBeLessThan(45);
  }, 90_000);
});
