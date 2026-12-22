// Counting the pictures left out of a file or printout of several pages.

/** A picture left out: its data, and where it stood on its page. */
export interface LeftOutPicture { src: string; x: number; y: number; w: number; h: number }

/**
 * How many pictures were left out of several pages. One that several pages show in the same place (a slide
 * layout's or master's, a document header's) is one picture to the person, so it counts once, not once a page.
 */
export class LeftOutPictures {
  /** By picture, then by place: the most of it left out of one page. */
  private readonly most = new Map<string, Map<string, number>>();

  /** The pictures left out of one page (all of it at once); `origin`: where the page starts, when its places are the whole document's. */
  page(pictures: readonly LeftOutPicture[], origin = { x: 0, y: 0 }): void {
    const here = new Map<string, Map<string, number>>();
    for (const p of pictures) {
      const at = [p.x - origin.x, p.y - origin.y, p.w, p.h].map((v) => Math.round(v * 10)).join();
      const places = here.get(p.src) ?? new Map<string, number>();
      here.set(p.src, places.set(at, (places.get(at) ?? 0) + 1));
    }
    for (const [src, places] of here) {
      const kept = this.most.get(src) ?? new Map<string, number>();
      this.most.set(src, kept);
      for (const [at, n] of places) kept.set(at, Math.max(kept.get(at) ?? 0, n));
    }
  }

  get count(): number {
    let n = 0;
    for (const places of this.most.values()) for (const k of places.values()) n += k;
    return n;
  }
}
