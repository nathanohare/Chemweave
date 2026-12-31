// How the Chairs panel shows a ring's chairs, and the values typed over the published ones: kept with
// the settings.

export interface ChairPrefs {
  /** The Chairs tab is in the Side Panel. */
  open: boolean;
  /** Axial H atoms an axial group runs into, and an arc for each contact. */
  axialH: boolean; contacts: boolean;
  numbers: boolean; rs: boolean;
  /** Each axial group's cost beside it. */
  costs: boolean;
  /** °C, for the percentages. */
  celsius: number;
  /** The solvent last chosen, where values differ by it. */
  solvent: string;
  /** Values typed over the published ones (kcal/mol), by row key (chair-energy.ts). */
  own: Record<string, number>;
}

export const DEFAULT_CHAIR_PREFS: ChairPrefs = { open: false, axialH: true, contacts: true, numbers: true, rs: true, costs: false, celsius: 25, solvent: '', own: {} };

/** The largest cost that can be typed (kcal/mol), and the temperatures (°C) A-values are any guide at. */
export const MOST_COST = 20, COLDEST = -150, HOTTEST = 200;
const MOST_OWN = 200;

/** The settings as saved, keeping only what makes sense. */
export function parseChairPrefs(raw: unknown): ChairPrefs {
  const out: ChairPrefs = { ...DEFAULT_CHAIR_PREFS, own: {} };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  for (const k of ['open', 'axialH', 'contacts', 'numbers', 'rs', 'costs'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  if (typeof r.celsius === 'number' && r.celsius >= COLDEST && r.celsius <= HOTTEST) out.celsius = r.celsius;
  if (typeof r.solvent === 'string' && r.solvent.length <= 20) out.solvent = r.solvent;
  if (r.own && typeof r.own === 'object') {
    for (const [k, v] of Object.entries(r.own as Record<string, unknown>).slice(0, MOST_OWN)) {
      if (/^(?:a|gauche|diaxial):/.test(k) && k.length <= 200 && typeof v === 'number' && Math.abs(v) <= MOST_COST) out.own[k] = v;
    }
  }
  return out;
}
