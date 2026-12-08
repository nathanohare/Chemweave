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

/** Explain a command that cannot yet open its NMR section. */
export function nmrCommandBlock(
  act: NmrAction,
  available: boolean,
  engine: { readonly ready: boolean; readonly error?: string },
): { title: string; message: string } | null {
  const title = nmrCommandTitle(act);
  if (!available) {
    return { title, message: 'NMR prediction is available in the desktop app for Windows, Mac, and Linux.' };
  }
  if (!engine.ready) return { title, message: engineDownText(engine) };
  return null;
}
