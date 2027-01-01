// Files dropped on the Linux desktop app. WebKitGTK gives the page no file and no path, so the app
// catches file drops itself there and hands the page their paths and the pointer's place
// (src/main.ts). The parts of the page that take dropped files (an SI Project's report boxes and
// stored-files boxes, Manuscript Check, Attachment stages) listen for the page's own drag events,
// so the element under the pointer is sent the same events here: dragover while the files are
// dragged over it (it lights up when it takes files), and drop with the files read when it does.
// Files no part of the page takes are left to the window (opened by where they are, or placed).

import { dropFailureReason, filesTaken } from './window-drop';
import { said } from '../error-text';

/** A point on the page (CSS pixels from the window's top left). */
export interface DropPoint { x: number; y: number }

/** The drag events sent here, so the window's own drag listeners leave them alone (they come back to the caller). */
const copies = new WeakSet<Event>();

/** Is this a drag event sent by `NativeDrag` (not one the webview gave the page)? */
export const isNativeDragCopy = (e: Event): boolean => copies.has(e);

/** A drag event as the page's drop zones read it: what is dragged (files), and where. */
function dragEvent(type: 'dragover' | 'dragleave' | 'drop', at: DropPoint, files: File[]): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  // (only what the zones use: a list of files, its kinds, and no text)
  const data = { types: ['Files'], files, items: [], dropEffect: 'copy', effectAllowed: 'copy', getData: () => '', setData: () => {}, clearData: () => {} };
  Object.defineProperties(e, {
    dataTransfer: { value: data },
    clientX: { value: at.x },
    clientY: { value: at.y },
    relatedTarget: { value: null },
  });
  copies.add(e);
  return e;
}

/**
 * One dropped path, and the file a part of the page that takes it is handed (null when there is
 * none there: the caller says why). Best a `lazyFile`, read only when the part of the page reads
 * it, as the files of a page drop are.
 */
export interface NativeDropped { name: string; path: string; read(): Promise<File | null> }

/**
 * A dropped path that can't be handed over as a file (a folder, a pipe, a file too large to read),
 * as a file that says why when it is read: the drop zone reports it with any others it couldn't
 * add, in its own one message.
 */
export function refusedFile(name: string, why: string): File {
  return lazyFile(name, 0, () => Promise.reject(new Error(why)));
}

/**
 * A file on disk as a page drop hands it over: its name and size known at once, its contents read
 * (by `read`) only when asked for, so a part of the page that refuses it by its size (an SI report
 * box takes at most 1 GB) never has it read, and the files of a drop aren't all held at once.
 * Only `size`, `arrayBuffer`, `bytes` and `text` give the contents (what the drop zones use).
 */
export function lazyFile(name: string, size: number, read: () => Promise<Uint8Array>, path?: string): File {
  const f = new File([], name);
  // (a read that fails says why in a few words, without the full path: the zone names the file)
  const got = async (): Promise<Uint8Array> => {
    try { return await read(); } catch (err) { throw new Error(dropFailureReason(err, path)); }
  };
  const buffer = async (): Promise<ArrayBuffer> => {
    const b = await got();
    return b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer as ArrayBuffer : b.slice().buffer as ArrayBuffer;
  };
  const unread = () => { throw said`${name} is read only whole (arrayBuffer)`; };
  Object.defineProperties(f, {
    size: { get: () => size },
    arrayBuffer: { value: buffer },
    bytes: { value: async () => new Uint8Array(await buffer()) },
    text: { value: async () => new TextDecoder().decode(await got()) },
    slice: { value: unread },
    stream: { value: unread },
  });
  return f;
}

/** The element under a point of the page. */
export type PickAt = (x: number, y: number) => Element | null;

/** A file drag the desktop app reports, followed over the page. */
export class NativeDrag {
  /** The element the pointer was last over. */
  private under: Element | null = null;

  constructor(private pick: PickAt = (x, y) => document.elementFromPoint(x, y)) {}

  /** The files are dragged at `at`: the element there is told, as a page drag tells it. True when a part of the page there takes files. */
  over(at: DropPoint): boolean {
    const t = this.pick(at.x, at.y);
    if (t !== this.under) this.leave(at);
    this.under = t;
    if (!t) return false;
    const e = dragEvent('dragover', at, []);
    t.dispatchEvent(e);
    return e.defaultPrevented;
  }

  /** The drag left the window (or the element the pointer was over). */
  leave(at: DropPoint = { x: 0, y: 0 }): void {
    const t = this.under;
    this.under = null;
    t?.dispatchEvent(dragEvent('dragleave', at, []));
  }

  /**
   * The files were dropped at `at`. When a part of the page there takes files, it is handed them
   * (from `read`) as a page drop hands them. True when it used them (or there were none to hand
   * it, the caller having said why); false leaves them to the window.
   */
  async drop(at: DropPoint, files: NativeDropped[]): Promise<boolean> {
    const takes = this.over(at);
    const t = this.under;
    this.under = null;
    if (!t || !takes) {
      t?.dispatchEvent(dragEvent('dragleave', at, []));
      return false;
    }
    const read: File[] = [];
    for (const f of files) {
      const got = await f.read();
      if (got) read.push(got);
    }
    if (!read.length) {
      t.dispatchEvent(dragEvent('dragleave', at, []));
      return true;
    }
    // (still on the page: the box may have gone meanwhile; the files are left to the window, unread)
    if (!t.isConnected) return false;
    const e = dragEvent('drop', at, read);
    t.dispatchEvent(e);
    return filesTaken(e);
  }
}
