// Files dropped on the Linux desktop app. WebKitGTK gives the page no file and no path, so the app
// catches file drops itself there and hands the page their paths and the pointer's place
// (src/main.ts). The parts of the page that take dropped files (an SI Project's report boxes and
// stored-files boxes, Manuscript Check, Attachment stages) listen for the page's own drag events,
// so the element under the pointer is sent the same events here: dragover while the files are
// dragged over it (it lights up when it takes files), and drop with the files read when it does.
// Files no part of the page takes are left to the window (opened by where they are, or placed).

import { filesTaken } from './window-drop';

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

/** One dropped path, and how to read it as a file when a part of the page takes it (null when it can't be read: the reader says why). */
export interface NativeDropped { name: string; path: string; read(): Promise<File | null> }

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
   * The files were dropped at `at`. When a part of the page there takes files, the files are read
   * and it is handed them as a page drop hands them. True when it used them (or none could be read,
   * each reader having said why); false leaves them to the window.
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
    // (still on the page: the box may have gone while the files were read)
    if (!t.isConnected) return false;
    const e = dragEvent('drop', at, read);
    t.dispatchEvent(e);
    return filesTaken(e);
  }
}
