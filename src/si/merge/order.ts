// The order of things people add and move apart: each has a node in a tree that only ever grows,
// hung after (or before) the one it was put beside. A node never moves, so a place says the same
// whatever else happened, also when what it was beside is gone. Two put in one place apart come
// one after the other, the first first; several added together stay together. (The tree is the
// one of Fugue: M. Weidner, M. Kleppmann, "The Art of the Fugue", arXiv:2305.00583.)

export type Side = 'L' | 'R';
interface Node { ref: string; ord: number; L: Node[]; R: Node[] }

export class Tree {
  private nodes = new Map<string, Node>([['', { ref: '', ord: -1, L: [], R: [] }]]);
  private seq: string[] | null = null;
  private index = new Map<string, number>();
  has(ref: string): boolean { return this.nodes.has(ref); }
  /** A node, made by the entry that is `ord`th in the project's order (one made twice is one). */
  add(ref: string, parent: string, side: Side, ord: number): void {
    if (this.nodes.has(ref)) return;
    const up = this.nodes.get(parent) ?? this.nodes.get('')!, n: Node = { ref, ord, L: [], R: [] };
    const kids = up.ref ? up[side] : up.R;
    let i = kids.length;
    while (i > 0 && (kids[i - 1].ord > ord || (kids[i - 1].ord === ord && kids[i - 1].ref > ref))) i--;
    kids.splice(i, 0, n);
    this.nodes.set(ref, n);
    this.seq = null;
  }
  private all(): string[] {
    if (this.seq) return this.seq;
    const out: string[] = [], stack: (Node | string)[] = [this.nodes.get('')!];
    while (stack.length) {
      const n = stack.pop()!;
      if (typeof n === 'string') { out.push(n); continue; }
      for (let i = n.R.length - 1; i >= 0; i--) stack.push(n.R[i]);
      stack.push(n.ref);
      for (let i = n.L.length - 1; i >= 0; i--) stack.push(n.L[i]);
    }
    this.index = new Map(out.map((r, i) => [r, i]));
    return (this.seq = out);
  }
  /** Where a node is among all of them (after everything when it isn't there). */
  at(ref: string | undefined): number { this.all(); return (ref === undefined ? undefined : this.index.get(ref)) ?? Infinity; }
  /** What to hang a new node on for it to come right after `ref` ('' for the beginning). */
  after(ref: string): { parent: string; side: Side } {
    const n = this.nodes.get(ref) ?? this.nodes.get('')!;
    return n.R.length ? { parent: this.all()[this.at(n.ref) + 1], side: 'L' } : { parent: n.ref, side: 'R' };
  }
}
