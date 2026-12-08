// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NMR_DESKTOP_ONLY, NmrCommandNotes, nmrCommandBlock } from '../src/ui/nmr-command';

describe('NMR command availability', () => {
  it('identifies each requested command while the engine loads', () => {
    for (const [action, title] of [
      ['1H', 'Predict ¹H NMR'],
      ['13C', 'Predict ¹³C NMR'],
      ['check', 'Check NMR Data'],
    ] as const) {
      expect(nmrCommandBlock(action, true, { ready: false })).toEqual({
        title,
        message: 'The chemistry engine is still loading; try again in a moment.',
      });
    }
  });

  it('keeps the engine failure and explains where NMR is available', () => {
    const error = 'The chemistry engine could not load. Restart Chemweave to try again.';
    expect(nmrCommandBlock('check', true, { ready: false, error })).toEqual({
      title: 'Check NMR Data', message: error,
    });
    expect(nmrCommandBlock('1H', false, { ready: true })?.message)
      .toContain('desktop app');
    expect(nmrCommandBlock('13C', true, { ready: true })).toBeNull();
  });
});

describe('NMR command settings', () => {
  it('lets a solvent choice through while the engine loads (it is a setting)', () => {
    expect(nmrCommandBlock({ solvent: 'CDCl3' }, true, { ready: false })).toBeNull();
    expect(nmrCommandBlock({ solvent: 'CDCl3' }, false, { ready: true })?.message).toBe(NMR_DESKTOP_ONLY);
  });
});

describe('NMR command messages, one at a time', () => {
  afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });
  const notes = () => {
    const shown: string[] = [];
    let close = () => {};
    const n = new NmrCommandNotes((title) => { shown.push(title); return new Promise<void>((done) => { close = done; }); });
    return { n, shown, close: () => close() };
  };

  it('does not stack a second message while one is open', async () => {
    const { n, shown, close } = notes();
    n.say('Predict NMR', 'x');
    n.say('Predict NMR', 'x');
    expect(shown).toEqual(['Predict NMR']);
    close();
    await Promise.resolve(); await Promise.resolve();
    n.say('Check NMR Data', 'x');
    expect(shown).toEqual(['Predict NMR', 'Check NMR Data']);
  });

  it('runs one wait at a time, so repeated clicks give one message', () => {
    vi.useFakeTimers();
    const { n, shown } = notes();
    n.retry(() => false, 'Predict NMR', 'Select a structure.');
    vi.advanceTimersByTime(1000);
    n.retry(() => false, 'Predict NMR', 'Select a structure.');
    vi.advanceTimersByTime(5000);
    expect(shown).toEqual(['Predict NMR']);
  });

  it('drops the message when another window opened while it waited', () => {
    vi.useFakeTimers();
    const { n, shown } = notes();
    n.retry(() => false, 'Predict NMR', 'Select a structure.');
    const other = document.createElement('dialog');
    other.setAttribute('open', '');
    document.body.append(other);
    vi.advanceTimersByTime(5000);
    expect(shown).toEqual([]);
  });

  it('drops the message when a floating window (the Lab Calculator) opened while it waited', () => {
    vi.useFakeTimers();
    const { n, shown } = notes();
    // a FloatBox: a div with role="dialog", made hidden and shown by clearing hidden
    const calc = document.createElement('div');
    calc.className = 'float-box';
    calc.setAttribute('role', 'dialog');
    calc.hidden = true;
    document.body.append(calc);
    n.retry(() => false, 'Predict NMR', 'Select a structure.');
    calc.hidden = false;
    vi.advanceTimersByTime(5000);
    expect(shown).toEqual([]);
  });

  it('still says it when a floating window was already open before the command', () => {
    vi.useFakeTimers();
    const { n, shown } = notes();
    const calc = document.createElement('div');
    calc.setAttribute('role', 'dialog');
    document.body.append(calc);
    n.retry(() => false, 'Predict NMR', 'Select a structure.');
    vi.advanceTimersByTime(5000);
    expect(shown).toEqual(['Predict NMR']);
  });

  it('says nothing for a solvent choice that found no structure', () => {
    vi.useFakeTimers();
    const { n, shown } = notes();
    n.retry(() => false, 'NMR Solvent', null);
    vi.advanceTimersByTime(5000);
    expect(shown).toEqual([]);
  });
});

describe('NMR Settings in a browser', () => {
  it('says the same desktop-only message as the other NMR commands', async () => {
    const { readFileSync } = await import('node:fs');
    const main = readFileSync(`${__dirname}/../src/main.ts`, 'utf8');
    expect(main).toContain("'nmr-settings': () => (nmrHere ? settingsWindow.open('nmr') : nmrNotes.say('NMR Settings', NMR_DESKTOP_ONLY)),");
    expect(main).not.toContain('NMR prediction is available only in the desktop app.');
  });
});
