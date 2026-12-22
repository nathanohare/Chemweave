// @vitest-environment jsdom
//
// Format Favorites: a complete look kept under a name, given to the selection with one click,
// kept in the settings so it is there in every mode.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { paintObjects, pickObjectLook } from '../src/format-painter';
import { parseSettings } from '../src/settings';
import { cellFavoriteLook, favoriteCellLook } from '../src/favorites';
import { FAVORITES_MAX, favoritesFull, favoriteSummary, favoriteThumb, freshFavoriteName, parseFavorites, ribbonFavorites, withFavorite, type FormatFavorite } from '../src/ui/format-favorites';

const none = () => ({ atoms: [] as number[], bonds: [] as number[], captions: [] as number[], arrows: [] as number[], shapes: [] as number[] });

/** A box with a full look: gradient fill, pattern, shadow, transparency, line and effects. */
function styledBox(doc: Doc): number {
  let id = 0;
  doc.edit('box', () => {
    const s = doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 80, y2: 40, filled: true, fillColor: '#ffcc00', color: '#aa2200' });
    doc.updateShape(s.id, { lineWidth: 2.5, dashed: true, transparency: 0.3, shadow: true, pattern: 'dkDnDiag', glow: { color: '#00ff00', size: 4 } } as never);
    id = s.id;
  });
  return id;
}

describe('a favorite', () => {
  it('is the whole look of what is selected, and gives it to something else in one step', () => {
    const doc = new Doc();
    const from = styledBox(doc);
    const look = pickObjectLook(doc, { ...none(), shapes: [from] })!;
    expect(look.shape).toBeTruthy();
    const fav: FormatFavorite = { name: 'Highlight box', look: JSON.parse(JSON.stringify(look)) };
    let to = 0;
    doc.edit('plain', () => { to = doc.addShape({ kind: 'geo', geo: 'ellipse', x1: 100, y1: 0, x2: 160, y2: 40 }).id; });
    doc.edit(`Format Favorite “${fav.name}”`, () => { paintObjects(doc, { ...none(), shapes: [to] }, fav.look); });
    const a = doc.shapes.get(from)!, b = doc.shapes.get(to)!;
    for (const k of ['fillColor', 'color', 'lineWidth', 'dashed', 'transparency', 'shadow', 'pattern', 'glow'] as const) expect(b[k]).toEqual(a[k]);
    // the shape's own kind and place stay
    expect(b.geo).toBe('ellipse');
    expect(b.x1).toBe(100);
    // one undo takes it back
    doc.undo();
    expect(doc.shapes.get(to)!.fillColor).not.toBe('#ffcc00');
  });

  it('says what it covers, and draws a small picture of itself', () => {
    const doc = new Doc();
    const look = pickObjectLook(doc, { ...none(), shapes: [styledBox(doc)] })!;
    const words = favoriteSummary(look);
    expect(words).toContain('pattern');
    expect(words).toContain('30% transparent');
    expect(words).toContain('shadow');
    expect(words).toContain('dashed line');
    expect(words).toContain('effects');
    expect(favoriteThumb(look)).toMatch(/^<svg/);
  });
});

describe('the list of favorites', () => {
  const look = { shape: { filled: true, fillColor: '#123456' } } as FormatFavorite['look'];

  it('keeps only well-formed favorites, names unique, at most the limit', () => {
    expect(parseFavorites('nope')).toEqual([]);
    const got = parseFavorites([{ name: ' A ', look }, { name: 'A', look }, { name: '', look }, { name: 'B', look: [] }, { name: 'C' }, null, { name: 'D', look }]);
    expect(got.map((f) => f.name)).toEqual(['A', 'D']);
    expect(parseFavorites(Array.from({ length: FAVORITES_MAX + 5 }, (_, i) => ({ name: `F${i}`, look })))).toHaveLength(FAVORITES_MAX);
  });

  it('replaces one of the same name in its place, and names new ones', () => {
    const list = [{ name: 'A', look }, { name: 'B', look }];
    const other = { shape: { filled: false } } as FormatFavorite['look'];
    const after = withFavorite(list, { name: 'A', look: other });
    expect(after.map((f) => f.name)).toEqual(['A', 'B']);
    expect(after[0].look).toBe(other);
    expect(withFavorite(list, { name: 'C', look }).map((f) => f.name)).toEqual(['A', 'B', 'C']);
    expect(freshFavoriteName(list)).toBe('Favorite 3');
    expect(freshFavoriteName([{ name: 'Favorite 2', look }])).toBe('Favorite 3');
  });

  it('a full list keeps every favorite: a new one is refused, one of the same name is replaced', () => {
    const list = Array.from({ length: FAVORITES_MAX }, (_, i) => ({ name: `F${i}`, look }));
    expect(favoritesFull(list.slice(1), 'New')).toBeNull();
    expect(favoritesFull(list, 'New')).toMatch(/^There are already 60 favorites/);
    expect(withFavorite(list, { name: 'New', look })).toEqual(list);
    expect(favoritesFull(list, ' F0 ')).toBeNull();
    const other = { shape: { filled: false } } as FormatFavorite['look'];
    const after = withFavorite(list, { name: 'F0', look: other });
    expect(after).toHaveLength(FAVORITES_MAX);
    expect(after[0].look).toBe(other);
  });

  it('is kept in the settings, so it is there in every mode', () => {
    const s = parseSettings(JSON.stringify({ formatFavorites: [{ name: 'Mine', look }] }));
    expect(s.formatFavorites).toEqual([{ name: 'Mine', look }]);
    expect(parseSettings(null).formatFavorites).toEqual([]);
    expect(parseSettings(JSON.stringify({ formatFavorites: 7 })).formatFavorites).toEqual([]);
  });
});

describe('the Home tab gallery', () => {
  it('shows a card for each favorite; clicking gives its look, + saves a new one', () => {
    const host = document.createElement('div');
    let list: FormatFavorite[] = [];
    const applied: string[] = [];
    let saved = 0;
    const g = ribbonFavorites(host, { list: () => list, apply: (f) => applied.push(f.name), save: () => saved++, menu: () => {} });
    expect(host.querySelector('.rbf-empty')).toBeTruthy();
    list = [{ name: 'Blue', look: { shape: { filled: true, fillColor: '#0000ff' } } as FormatFavorite['look'] }];
    g.refresh();
    const card = host.querySelector<HTMLButtonElement>('.rbf-card')!;
    expect(card.textContent).toContain('Blue');
    card.click();
    expect(applied).toEqual(['Blue']);
    host.querySelector<HTMLButtonElement>('.rbs-all')!.click();
    expect(saved).toBe(1);
  });

  it('a favorite gives cells its fill, font and outline, and cells give one back', () => {
    const got = favoriteCellLook({ shape: { filled: true, fillColor: '#ffd966', color: '#c00000', lineWidth: 1 }, text: { run: { bold: true, color: '#1f4e79', size: 12 }, justify: 'center' } })!;
    expect(got.patch).toEqual({ fill: '#ffd966', bold: true, size: 12, color: '#1f4e79', align: 'center' });
    expect(got.borders?.top).toEqual({ style: 'thin', color: '#c00000' });
    // a black outline is the default line of a shape: cells keep their own borders
    expect(favoriteCellLook({ shape: { filled: true, fillColor: '#eeeeee', color: '#000000' } })!.borders).toBeUndefined();
    expect(favoriteCellLook({ bond: { color: '#000000' } as never })).toBeNull();
    const back = cellFavoriteLook({ fill: '#ffd966', bold: true, color: '#1f4e79', align: 'right' });
    expect(back.shape).toMatchObject({ filled: true, fillColor: '#ffd966' });
    expect(back.text?.run).toMatchObject({ bold: true, color: '#1f4e79' });
    expect(favoriteCellLook(back)!.patch).toMatchObject({ fill: '#ffd966', bold: true, color: '#1f4e79', align: 'right' });
  });
});

describe('a favorite saved from cells with borders', () => {
  it('gives those borders back to cells, automatic and black ones included', () => {
    // a cell's own border with no color is Excel's "Automatic" border
    const auto = cellFavoriteLook({ bold: true, borders: { top: { style: 'thin' }, right: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' } } });
    expect(favoriteCellLook(auto)!.borders).toEqual({ top: { style: 'thin' }, right: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' } });
    const black = cellFavoriteLook({ borders: { bottom: { style: 'double', color: '#000000' } } });
    // every side is kept, so the sides the cell had no border on take the cells' borders off
    expect(black.cellBorders).toStrictEqual({ top: null, right: null, bottom: { style: 'double', color: '#000000' }, left: null });
    expect(favoriteCellLook(black)!.borders).toStrictEqual({ top: undefined, right: undefined, bottom: { style: 'double', color: '#000000' }, left: undefined });
    // its outline as a shape is still what a shape takes from it
    expect(black.shape).toMatchObject({ color: '#000000', lineWidth: 1 });
  });

  it('keeps its borders through the settings, and reads old favorites as before', () => {
    const look = cellFavoriteLook({ fill: '#ffd966', borders: { top: { style: 'medium', color: '#c00000' }, left: { style: 'thin' } } });
    const back = parseSettings(JSON.stringify({ formatFavorites: [{ name: 'Boxed', look }] })).formatFavorites[0].look;
    expect(back).toEqual(look);
    expect(favoriteCellLook(back)!.borders).toStrictEqual({ top: { style: 'medium', color: '#c00000' }, right: undefined, bottom: undefined, left: { style: 'thin' } });
    // a cell with no borders keeps none, so cells given it keep their own
    expect(cellFavoriteLook({ fill: '#ffd966' }).cellBorders).toBeUndefined();
    // a favorite saved before cells kept their borders: its black outline still gives cells none, a colored one thin borders
    const old = parseSettings(JSON.stringify({ formatFavorites: [{ name: 'Old', look: { shape: { filled: true, fillColor: '#eeeeee', color: '#000000', lineWidth: 1 } } }, { name: 'Red', look: { shape: { color: '#c00000', lineWidth: 1 } } }] })).formatFavorites;
    expect(favoriteCellLook(old[0].look)!.borders).toBeUndefined();
    expect(favoriteCellLook(old[1].look)!.borders?.left).toEqual({ style: 'thin', color: '#c00000' });
  });

  it('leaves out borders edited by hand into something cells cannot take', () => {
    const look = { shape: { color: '#000000', lineWidth: 1 }, cellBorders: { top: { style: 'wavy' }, left: { style: 'thin', color: 'red' }, right: 'x' } } as never;
    expect(favoriteCellLook(look)?.borders).toStrictEqual({ top: undefined, right: undefined, bottom: undefined, left: { style: 'thin' } });
    expect(favoriteCellLook({ shape: { color: '#c00000', lineWidth: 1 }, cellBorders: { top: null, right: null, bottom: null, left: null } } as never)!.borders?.top).toEqual({ style: 'thin', color: '#c00000' });
    expect(favoriteCellLook({ shape: { filled: true, fillColor: '#eeeeee', color: '#000000' }, cellBorders: [] } as never)!.borders).toBeUndefined();
  });
});
