// Which cell, compound or figure a structure drawn in a box over its document, sheet or SI project
// belongs to, so what is kept with it (Check Data's pasted peak list) comes back when it is opened
// again and never shows on another cell's drawing of the same molecule.

/** Titles that name no one place: a figure on a page is told by its contents instead. */
const PLAIN_TITLES: ReadonlySet<string> = new Set(['Figure', 'Structure', 'New Structure', 'Search Structure', 'Draw Group', 'Structure in the conditions']);

export class BoxOwners {
  private titled = new WeakMap<object, Map<string, object>>();
  private drawn = new WeakMap<object, object>();

  /** The owner of the structure opened from a tab: by its title ("Structure in B3 (Sheet1)", "3a Aspirin"), else by the contents it is drawn from. */
  open(tab: object, title: string, contents: object | null): object {
    if (PLAIN_TITLES.has(title)) {
      const owner = (contents && this.drawn.get(contents)) ?? {};
      if (contents) this.drawn.set(contents, owner);
      return owner;
    }
    let titles = this.titled.get(tab);
    if (!titles) this.titled.set(tab, (titles = new Map()));
    let owner = titles.get(title);
    if (!owner) titles.set(title, (owner = {}));
    return owner;
  }

  /** What was drawn takes the place of what it was drawn from. */
  keep(owner: object, contents: object): void { this.drawn.set(contents, owner); }
}
