// Which cell, compound or figure a structure drawn in a box over its document, sheet or SI project
// belongs to, so what is kept with it (Check Data's pasted peak list) comes back when it is opened
// again and never shows on another cell's drawing of the same molecule.

/** Titles that name no one place: such a drawing is told by its contents instead. */
const PLAIN_TITLES: ReadonlySet<string> = new Set(['Figure', 'Structure', 'New Structure', 'New structure', 'Search Structure', 'Draw Group', 'Structure in the conditions', 'Scheme structure', 'Table cell picture']);
/** Titles that every Smart Scheme, Energy Diagram, reading of ink or sheet of a tab uses alike. */
const SHARED_TITLE = /\((?:Smart Scheme|Energy Diagram)\)$|^Item \d+$|^Draw the part to look for in column /;

export class BoxOwners {
  private titled = new WeakMap<object, Map<string, object>>();
  private drawn = new WeakMap<object, object>();
  /** The tab and title that an owner told by its contents was opened with. */
  private places = new WeakMap<object, { tab: object; title: string }>();

  /** The owner of the structure opened from a tab: by its title ("Structure in B3 (Sheet1)", "3a Aspirin"), else by the contents it is drawn from. */
  open(tab: object, title: string, contents: object | null): object {
    if (!PLAIN_TITLES.has(title) && !SHARED_TITLE.test(title)) return this.named(tab, title) ?? this.name(tab, title, {});
    // (contents read again, after an Undo or from the file, are another object with the same drawing in it)
    const same = contents && this.drawn.get(contents);
    const owner = same ?? (contents && this.named(tab, drawingKey(title, contents))) ?? {};
    this.places.set(owner, { tab, title });
    if (contents) this.keep(owner, contents);
    return owner;
  }

  /** What was drawn takes the place of what it was drawn from. */
  keep(owner: object, contents: object): void {
    this.drawn.set(contents, owner);
    const place = this.places.get(owner);
    if (place) this.name(place.tab, drawingKey(place.title, contents), owner);
  }

  private named(tab: object, key: string): object | undefined { return this.titled.get(tab)?.get(key); }

  private name(tab: object, key: string, owner: object): object {
    let names = this.titled.get(tab);
    if (!names) this.titled.set(tab, (names = new Map()));
    names.set(key, owner);
    return owner;
  }
}

/** A title with everything the drawing holds, so two figures share one only when they are the same drawing. */
const drawingKey = (title: string, contents: object): string => `${title}\n${JSON.stringify(contents)}`;
