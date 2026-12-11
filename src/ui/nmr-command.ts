import { engineDownText } from '../chem/engine-down';
import type { NmrPanel } from './nmr-panel';

type NmrAction = Parameters<NmrPanel['ribbon']>[0];

/** Name the requested command even when its Analysis section cannot be opened. */
export function nmrCommandTitle(act: NmrAction): string {
  if (act === '1H') return 'Predict ¹H NMR';
  if (act === '13C') return 'Predict ¹³C NMR';
  if (act === 'check') return 'Check NMR Data';
  if (act === 'window') return 'NMR Spectrum Window';
  if (act === 'marks') return 'Show NMR on Drawing';
  if (typeof act === 'object') return 'NMR Solvent';
  return 'Predict NMR';
}

/** What an NMR command says where NMR prediction is not available (the browser and iPad versions). */
export const NMR_DESKTOP_ONLY = 'NMR prediction is available in the desktop app for Windows, Mac, and Linux.';

/** Explain a command that cannot yet open its NMR section (choosing a solvent is a setting, so it is never held up). */
export function nmrCommandBlock(
  act: NmrAction,
  available: boolean,
  engine: { readonly ready: boolean; readonly error?: string },
): { title: string; message: string } | null {
  const title = nmrCommandTitle(act);
  if (!available) {
    return { title, message: NMR_DESKTOP_ONLY };
  }
  if (!engine.ready && typeof act !== 'object') return { title, message: engineDownText(engine) };
  return null;
}

/** The windows open on screen: dialogs, and floating windows (FloatBox, a div with role="dialog") that are not hidden. */
const OPEN_WINDOWS = 'dialog[open], [role="dialog"]:not(dialog):not([hidden])';

/**
 * The NMR commands' messages, one window at a time: a click while one is open does not stack another,
 * and a new command stops the wait of the one before.
 */
export class NmrCommandNotes {
  private showing = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private show: (title: string, message: string) => Promise<unknown>) {}

  /** Show a message, unless one is already open. */
  say(title: string, message: string): void {
    if (this.showing) return;
    this.showing = true;
    void this.show(title, message).finally(() => { this.showing = false; });
  }

  /**
   * Try `act` now and every 100 ms for about 3 s (the Analysis panel may take a moment to draw the
   * structure's section). If it never works, say `message`, unless a window opened meanwhile (the
   * message would cover it: a dialog, or a floating window such as the Lab Calculator) or `message` is null.
   */
  retry(act: () => boolean, title: string, message: string | null): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const open = () => document.querySelectorAll(OPEN_WINDOWS);
    const before = new Set(open());
    let tries = 0;
    const go = (): void => {
      this.timer = undefined;
      if (act()) return;
      if (++tries < 30) { this.timer = setTimeout(go, 100); return; }
      if (message === null || [...open()].some((d) => !before.has(d))) return;
      this.say(title, message);
    };
    go();
  }
}
