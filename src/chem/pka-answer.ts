// What a source of pKa values gives for one molecule, whichever it is: the trained model with its list
// of measured acids, or the rules of src/chem/pka.ts where the model isn't loaded. The Analysis panel's
// list and its explanations (src/chem/pka-sites.ts) are built from this alone.

import type { PkaSite } from './pka';
import type { PkaNearest, PkaOrigin, PkaSiteValue as ModelSite } from './pka/pka-model';

/** Where a value comes from. `estimated`: the rules of src/chem/pka.ts. */
export type PkaFrom = PkaOrigin;

/** One site's value, as the model gives it. */
export type PkaSiteValue = Omit<ModelSite, 'range'> & {
  /** Predicted: about four in five true values fall inside. Estimated: the rules' usual error. Measured: the spread between sources. */
  range?: [number, number];
  /** The same site's measured value in DMSO, where the one above is for water. Never converted to it, or compared with it. */
  dmso?: { value: number; paper: string; approx: boolean };
};

/** A site that could lose or take an H⁺ but has no value, and why, in a sentence. */
export interface PkaLeftOut { kind: 'acid' | 'base'; atom: number; alike: number[]; group: string; why: string; nearest?: PkaNearest }

/** Values measured for the whole compound in one solvent, where no source says which site each belongs to. `parent`: they are the neutral compound's, of which an ion is drawn. */
export interface PkaCompound { name: string; solvent: 'water' | 'DMSO'; values: number[]; paper: string; approx?: boolean; note?: string; parent?: boolean }

export interface PkaAnswer {
  sites: PkaSiteValue[];
  leftOut: PkaLeftOut[];
  compound?: PkaCompound[];
  /** Something to say of the whole molecule: an element the source doesn't know, a counterion set aside. */
  note?: string;
}

/** A source of values: from RDKit's JSON for one molecule, or null where it can't answer. */
export type PkaSource = (json: string) => PkaAnswer | null;

/** The rules' own sites as an answer. */
export const answerFromRules = (rules: readonly PkaSite[]): PkaAnswer => ({
  sites: rules.map((s) => ({ kind: s.kind, atom: s.atom, alike: [s.atom], group: s.group, value: s.pka, solvent: 'water', from: { how: 'estimated' } })),
  leftOut: [],
});
