// What a source of pKa values gives for one molecule, whichever it is: the trained model with its list
// of measured acids, or the rules of src/chem/pka.ts where the model isn't loaded. The Analysis panel's
// list and its explanations (src/chem/pka-sites.ts) are built from this alone.

import type { PkaSite } from './pka';

/** Where a value comes from. `rules`: src/chem/pka.ts. */
export type PkaFrom =
  | { how: 'predicted' }
  | { how: 'rules' }
  | { how: 'measured'; /** The compound measured, this one. */ name: string; paper: string; /** Its sources disagree, or it was extrapolated. */ approx: boolean; /** Its PubChem number. */ cid?: number };

export interface PkaSiteValue {
  /** For a base, the value is the pKa of its conjugate acid (pKaH). */
  kind: 'acid' | 'base';
  /** The atom that loses or takes the H⁺, as RDKit's JSON numbers it. */
  atom: number;
  /** The atoms equivalent to it by symmetry, itself among them. */
  alike: number[];
  /** What the group is, in plain words. */
  group: string;
  value: number;
  /** About four in five true values fall inside. */
  range?: [number, number];
  /** Values in one solvent are never converted to the other, or compared with it. */
  solvent: 'water' | 'DMSO';
  from: PkaFrom;
}

/** A site that could lose or take an H⁺ but has no value, and why, in a sentence. */
export interface PkaLeftOut { kind: 'acid' | 'base'; atom: number; alike: number[]; group: string; why: string }

export interface PkaAnswer {
  sites: PkaSiteValue[];
  leftOut: PkaLeftOut[];
  /** Something to say of the whole molecule: an element the source doesn't know, a counterion set aside. */
  note?: string;
}

/** A source of values: from RDKit's JSON for one molecule, or null where it can't answer. */
export type PkaSource = (json: string) => PkaAnswer | null;

/** The rules' own sites as an answer. */
export const answerFromRules = (rules: readonly PkaSite[]): PkaAnswer => ({
  sites: rules.map((s) => ({ kind: s.kind, atom: s.atom, alike: [s.atom], group: s.group, value: s.pka, solvent: 'water', from: { how: 'rules' } })),
  leftOut: [],
});
