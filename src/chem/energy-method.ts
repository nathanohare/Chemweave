// What conformer energies can be worked out with, and how each is named.

/** The force field in the app, the built-in 3-D engine, or the person's own xtb. */
export type EnergyMethod = 'mmff' | 'engine' | 'xtb';
export const ENERGY_METHODS: EnergyMethod[] = ['mmff', 'engine', 'xtb'];

/** The engine's name and version, as results and drawings say what gave their energies. */
export const ENGINE_NAME = '3-D engine v1';
export const METHOD_NAMES: Record<EnergyMethod, string> = { mmff: 'MMFF94s+', engine: ENGINE_NAME, xtb: 'GFN2-xTB' };

/** The method a result's text names, or null for text that names none of them ("as drawn"). */
export function methodNamed(text: unknown): EnergyMethod | null {
  if (typeof text !== 'string') return null;
  return ENERGY_METHODS.find((m) => (m === 'engine' ? text.startsWith('3-D engine') : text.startsWith(m === 'mmff' ? 'MMFF' : METHOD_NAMES[m]))) ?? null;
}

/** Said where the engine can't run: the web version, and the Mac app, which doesn't carry the ONNX Runtime it needs. */
export const NO_ENGINE = 'The 3-D engine runs in the desktop app for Windows and Linux.';
