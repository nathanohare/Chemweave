// An SI project taken apart into the pieces changes are merged by, and put together again
// (src/si/merge/items.ts).

import { describe, expect, it } from 'vitest';
import { filesOf, itemsOf, setBlob, type Files } from '../src/si/merge/items';
import { fixture } from './si-merge-fixture';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b);
const C = 'c-e2e36085';

describe('items of an SI project', () => {
  it('puts the example project back byte for byte, with nothing to start from', () => {
    const files = fixture();
    const { items, blobs } = itemsOf(files);
    const back = filesOf(items, blobs, new Map());
    expect([...back.files.keys()].sort()).toEqual([...files.keys()].sort());
    for (const [p, b] of files) expect(dec(back.files.get(p)), p).toBe(dec(b));
    expect(back.missing).toEqual([]);
  });

  it('keeps each field, NMR report, paragraph file and structure apart', () => {
    const { items } = itemsOf(fixture());
    expect(items.has(`${C}:compound.json#/values/yield`)).toBe(true);
    expect(items.has(`${C}:compound.json#/values/nmr/r-3d00389b`)).toBe(true);
    expect(items.has(`${C}:compound.json#/values/spectra/2c_1H.pdf`)).toBe(true);
    expect(items.has(`${C}:structure.*`)).toBe(true);
    expect(items.get('s-972b3c47:section.json#/id_table')?.kind).toBe('lines');
    expect(items.get(':project.json#/section_tree')?.kind).toBe('tree');
  });

  it('knows a compound by its ID when its folder is renamed or its section moves', () => {
    const files = fixture(), moved: Files = new Map();
    for (const [p, b] of files) moved.set(p.replace('s-972b3c47_synthesis-and-charac', 's-972b3c47_renamed').replace(/(c-e2e36085)_[^/]+/, '$1_other'), b);
    const a = itemsOf(files).items, b = itemsOf(moved).items;
    const changed = [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k)?.value !== b.get(k)?.value);
    expect(changed.sort()).toEqual([`${C}@at`, 's-972b3c47@at']);
  });

  it('rewrites only the files that changed, keeping decimals, unknown keys and their order', () => {
    const files = fixture();
    const p = [...files.keys()].find((k) => k.includes(C) && k.endsWith('compound.json'))!;
    files.set(p, enc(dec(files.get(p)).replace('"id_override": ""', '"zz_unknown": {"a": 5.0},\n  "id_override": ""')));
    const before = itemsOf(files);
    const items = new Map(before.items);
    items.set(`${C}:compound.json#/values/yield`, { kind: 'json', value: '{\n  "yield": {\n    "percent": "97"\n  }\n}\n' });
    const back = filesOf(items, before.blobs, files);
    for (const [q, b] of files) if (q !== p) expect(back.files.get(q), q).toBe(b);
    const text = dec(back.files.get(p));
    expect(text).toContain('"percent": "97"');
    expect(text).toContain('"a": 5.0');
    expect(text.indexOf('zz_unknown')).toBeLessThan(text.indexOf('id_override'));
  });

  it('keeps files it does not know, damaged JSON, text that is not UTF-8, and hidden and build files', () => {
    const files = fixture();
    files.set('odd.bin', new Uint8Array([0, 255, 1]));
    files.set('notes.txt', new Uint8Array([0x61, 0xff]));
    files.set('references.json', enc('[{"id": '));
    files.set('front/crlf.txt', enc('\ufeffone\r\ntwo'));
    files.set('.hidden', enc('x'));
    files.set('build/out.txt', enc('x'));
    const { items, blobs } = itemsOf(files);
    expect([...items.keys()].some((k) => k.includes('hidden') || k.includes('build/'))).toBe(false);
    const back = filesOf(items, blobs, files).files;
    expect([...back.keys()].sort()).toEqual([...files.keys()].sort());
    const fresh = filesOf(items, blobs, new Map()).files;
    for (const p of ['odd.bin', 'notes.txt', 'references.json', 'front/crlf.txt']) expect([...fresh.get(p)!], p).toEqual([...files.get(p)!]);
  });

  it('keeps both of two folders that share an ID', () => {
    const files = fixture();
    for (const [p, b] of [...files]) if (p.includes('c-26c39a99_')) files.set(p.replace(/c-26c39a99_[^/]+/, 'c-26c39a99_copy'), b);
    const { items, blobs } = itemsOf(files);
    expect([...filesOf(items, blobs, new Map()).files.keys()].sort()).toEqual([...files.keys()].sort());
  });

  it('says which pictures it has no bytes for, and leaves the file that is there', () => {
    const files = fixture();
    files.set('front/logo.png', new Uint8Array([1]));
    const { items, blobs } = itemsOf(files);
    items.set(':front/logo.png', setBlob([['logo.png', new Uint8Array([2, 3])]], new Map()));
    const back = filesOf(items, blobs, files);
    expect(back.missing).toEqual(['front/logo.png']);
    expect(back.files.get('front/logo.png')).toEqual(new Uint8Array([1]));
  });

  it('survives hostile keys in JSON', () => {
    const files: Files = new Map([['project.json', enc('{\n  "__proto__": 1,\n  "a/b~@#": {},\n  "": [],\n  "constructor": "x"\n}\n')]]);
    const { items, blobs } = itemsOf(files);
    expect(dec(filesOf(items, blobs, new Map()).files.get('project.json'))).toBe(dec(files.get('project.json')));
  });
});
