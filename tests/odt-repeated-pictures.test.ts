// @vitest-environment jsdom
//
// An OpenDocument text stores a picture once, and any number of frames may show it (draw:image xlink:href, ODF 1.3 Part 3,
// 10.4.4): it is read as one piece of data, and saved once.

import { describe, it, expect, vi } from 'vitest';
import { unzipSync } from 'fflate';

import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject } from '../src/document/document';
import { readOdt, writeOdt } from '../src/io/odt';
import * as rt from '../src/richtext';

const PNG = new Uint8Array(5000);
PNG.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);

describe('a picture shown in many places of an OpenDocument text', () => {
  it('is saved once and read as one piece of data', async () => {
    const d = newDocument(), look = runStyleOf(d.styles.Normal), objects: Record<number, DocObject> = {};
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
    for (let i = 1; i <= 10; i++) objects[i] = { kind: 'picture', src, w: 50, h: 25 } as DocObject;
    const file = await writeOdt({ ...d, runs: rt.normalizeRuns(Array.from({ length: 10 }, (_, i) => objectRun(i + 1, look))), paras: [paraFromStyle(d.styles.Normal, {})], objects });
    expect(Object.keys(unzipSync(file)).filter((k) => /^Pictures\//.test(k))).toHaveLength(1);
    const coded = vi.spyOn(globalThis, 'btoa');
    expect(Object.values(readOdt(file).doc.objects).filter((o) => o.kind === 'picture' && o.src === src)).toHaveLength(10);
    expect(coded.mock.calls.reduce((n, [text]) => n + text.length, 0)).toBe(5000);
    coded.mockRestore();
  });
});
