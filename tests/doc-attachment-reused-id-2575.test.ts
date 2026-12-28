// @vitest-environment jsdom
//
// An attached file opened in its program belongs to the object it was opened from. Undo frees that object's number,
// and another attachment put in after takes it: a save of the first file must not go into the second.
import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { DocumentMode } from '../src/ui/doc-mode';
import { embedFile, fileInside } from '../src/io/ole-object';
import { newDocument, type DocObject, type DocText } from '../src/document/document';

const attachment = (name: string, text: string): DocObject => ({ kind: 'picture', src: 'data:image/png;base64,', w: 32, h: 32, embed: embedFile(name, strToU8(text), true) });

describe('a file opened from an attachment', () => {
  it('is not saved into another attachment that took the same number', async () => {
    let save = async (_: Uint8Array): Promise<boolean | void> => {};
    const said: string[] = [];
    const file = { t: { ...newDocument(), objects: { 1: attachment('a.txt', 'first') } } as DocText, ed: { update: () => true } };
    const mode = Object.assign(Object.create(DocumentMode.prototype), {
      saveCount: new WeakMap(),
      host: { flash: (m: string) => said.push(m), openObjectFile: async (_f: unknown, got: typeof save) => { save = got; return null; } },
      putObject: (id: number, next: DocObject) => { file.t = { ...file.t, objects: { ...file.t.objects, [id]: next } }; return true; },
    });
    Object.defineProperty(mode, 'file', { get: () => file });
    await mode.openEmbedded(1);
    expect(await save(strToU8('first, edited'))).not.toBe(false);
    // (its own later saves still go in)
    expect(await save(strToU8('first, edited again'))).not.toBe(false);
    file.t = { ...file.t, objects: { 1: attachment('b.txt', 'second') } };
    expect(await save(strToU8('first, once more'))).toBe(false);
    const got = file.t.objects[1];
    expect(got.kind === 'picture' && new TextDecoder().decode(fileInside(got.embed!)!.bytes)).toBe('second');
    expect(said.at(-1)).toContain('a.txt');
    // (nor into one with the same contents under another name; and with no object left there, the file is still kept)
    file.t = { ...file.t, objects: { 1: attachment('c.txt', 'first, edited again') } };
    expect(await save(strToU8('once more'))).toBe(false);
    file.t = { ...file.t, objects: {} };
    expect(await save(strToU8('once more'))).toBe(false);
  });
});
