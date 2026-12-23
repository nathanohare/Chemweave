// @vitest-environment jsdom
//
// The audience's window is sent how chiral axes are written, so it shows what the presenter's screen does.

import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { deckData } from '../src/deck/show-link';
import { axialStyle } from '../src/chem/stereo';

afterEach(() => { axialStyle.helicity = false; });

it('the audience\'s window writes chiral axes as P and M when Settings does', () => {
  const deck = Deck.blank(new Doc());
  deck.attach();
  const sent = () => (deckData(deck) as { stereo?: { helicity?: boolean } }).stereo?.helicity;
  expect(sent()).toBe(false);
  axialStyle.helicity = true;
  expect(sent()).toBe(true);
});
