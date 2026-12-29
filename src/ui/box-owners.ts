// Which cell, compound or figure a structure drawn in a box over its document, sheet or SI project
// belongs to, so what is kept with it (Check Data's pasted peak list) comes back when it is opened
// again and never shows on another cell's drawing of the same molecule.

import type { Contents } from '../model';
import type { Vec } from '../geom';

/** Titles that name no one place: such a drawing is told by its contents instead. */
const PLAIN_TITLES: ReadonlySet<string> = new Set(['Figure', 'Structure', 'New Structure', 'New structure', 'Search Structure', 'Draw Group', 'Structure in the conditions', 'Scheme structure', 'Table cell picture']);
/** Titles that every Smart Scheme, Energy Diagram, reading of ink or sheet of a tab uses alike. */
const SHARED_TITLE = /\((?:Smart Scheme|Energy Diagram)\)$|^Item \d+$|^Draw the part to look for in column /;

export class BoxOwners {
  private titled = new WeakMap<object, Map<string, object>>();
  private drawn = new WeakMap<object, object>();
  /** The tab and title that an owner told by its contents was opened with. */
  private places = new WeakMap<object, { tab: object; title: string }>();
  /** The drawings of a tab's structures told by their contents, by title and what is bonded to what, each with where its atoms are. */
  private spots = new WeakMap<object, Map<string, { at: Vec[]; owner: object }[]>>();

  /** The owner of the structure opened from a tab: by its `place` where that is given, or its title ("Structure in B3 (Sheet1)", "3a Aspirin"), else by the contents it is drawn from. */
  open(tab: object, title: string, contents: object | null, place?: string): object {
    if (place) return this.named(tab, `place ${place}`) ?? this.name(tab, `place ${place}`, {});
    if (!PLAIN_TITLES.has(title) && !SHARED_TITLE.test(title)) return this.named(tab, title) ?? this.name(tab, title, {});
    // (contents read again, after an Undo or from the file, are another object with the same drawing in it)
    const same = contents && this.drawn.get(contents);
    const owner = same ?? (contents && (this.named(tab, drawingKey(title, contents)) ?? this.near(tab, title, contents))) ?? {};
    this.places.set(owner, { tab, title });
    if (contents) this.keep(owner, contents);
    return owner;
  }

  /** What was drawn takes the place of what it was drawn from. */
  keep(owner: object, contents: object): void {
    this.drawn.set(contents, owner);
    const place = this.places.get(owner);
    if (!place) return;
    this.name(place.tab, drawingKey(place.title, contents), owner);
    const s = structureOf(contents);
    if (!s) return;
    let known = this.spots.get(place.tab);
    if (!known) this.spots.set(place.tab, (known = new Map()));
    const key = `${place.title}\n${s.key}`;
    known.set(key, [{ at: s.at, owner }, ...(known.get(key) ?? []).filter((x) => x.owner !== owner)]);
  }

  /** The owner of the same structure drawn the same way: a figure read again from its file has other ids, rounded places, and can have moved on its page. */
  private near(tab: object, title: string, contents: object): object | undefined {
    const s = structureOf(contents);
    return s ? this.spots.get(tab)?.get(`${title}\n${s.key}`)?.find((x) => x.at.every((p, i) => Math.hypot(p.x - s.at[i].x, p.y - s.at[i].y) < SAME_PLACE))?.owner : undefined;
  }

  private named(tab: object, key: string): object | undefined { return this.titled.get(tab)?.get(key); }

  private name(tab: object, key: string, owner: object): object {
    let names = this.titled.get(tab);
    if (!names) this.titled.set(tab, (names = new Map()));
    names.set(key, owner);
    return owner;
  }
}

/** How far apart (points) an atom of a drawing read again can be: files keep two decimals or more, and a bond is some 14 long. */
const SAME_PLACE = 0.25;

/** What a drawing's structure is told by when it is read again: its atoms, bonds and words in order, without their ids, and its atoms' places from their middle. */
function structureOf(contents: object): { key: string; at: Vec[] } | null {
  const c = contents as Partial<Contents>, atoms = c.atoms ?? [];
  if (!atoms.length || atoms.some((a) => typeof a?.x !== 'number' || typeof a.y !== 'number')) return null;
  const nth = new Map(atoms.map((a, i) => [a.id, i])), mid = { x: 0, y: 0 };
  for (const a of atoms) { mid.x += a.x / atoms.length; mid.y += a.y / atoms.length; }
  const bonds = (c.bonds ?? []).map((b) => { const p = nth.get(b.a1), q = nth.get(b.a2); return `${p}-${q}:${b.order}${b.display}`; }).sort();
  const words = (c.captions ?? []).map((x) => (x.runs ?? []).map((r) => r.text).join('')).sort();
  return { key: JSON.stringify([atoms.map((a) => [a.z, a.label, a.charge, a.isotope]), bonds, words]), at: atoms.map((a) => ({ x: a.x - mid.x, y: a.y - mid.y })) };
}

/** A title with everything the drawing holds, so two figures share one only when they are the same drawing. */
const drawingKey = (title: string, contents: object): string => `${title}\n${JSON.stringify(contents)}`;
