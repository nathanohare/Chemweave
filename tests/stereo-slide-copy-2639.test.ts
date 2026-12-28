// A slide duplicated or pasted kept a ChemDraw file's stereo label that had been changed since.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';

function deck(): { host: Doc; d: Deck } {
  const host = new Doc(), d = Deck.blank(host);
  d.attach();
  let at = 0;
  host.edit('Draw', () => {
    const c = host.addAtom(0, 0);
    for (const [x, y] of [[14, 0], [-7, 12], [-7, -12]]) host.addBond(c.id, host.addAtom(x, y).id);
    at = c.id;
  });
  host.atoms.get(at)!.stereoLabel = { label: 'S', fromFile: true } as never;
  host.firstLabels = new Map([['a' + at, 'S']]);
  return { host, d };
}

describe('a copied slide', () => {
  it('keeps what was first read of its labels when duplicated', () => {
    const { host, d } = deck();
    const first = [...host.firstLabels!];
    d.duplicate();
    expect([...(d.docOf(1).firstLabels ?? [])]).toEqual(first);
  });

  it('keeps it when pasted', () => {
    const { host, d } = deck();
    const first = [...host.firstLabels!];
    d.pasteSlides(d.copySlides());
    expect([...(d.docOf(1).firstLabels ?? [])]).toEqual(first);
  });
});
