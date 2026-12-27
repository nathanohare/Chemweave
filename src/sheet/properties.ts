// The chemistry a sheet can work out from a structure: formula, masses, HRMS m/z, cLogP, TPSA,
// hydrogen-bond donors and acceptors, rotatable bonds, SMILES and InChIKey, and whether the same
// compound is in another row. Each is a sheet function (MW(B2)) and can fill a whole column by itself.
//
// Definitions (as RDKit works them out):
// - cLogP: Wildman and Crippen, J. Chem. Inf. Comput. Sci. 1999, 39, 868–873.
// - TPSA: Ertl, Rohde and Selzer, J. Med. Chem. 2000, 43, 3714–3717 (N and O only, as published).
// - H-bond donors and acceptors: as in Lipinski's rule of five (Adv. Drug Deliv. Rev. 1997, 23,
//   3–25): donors are the OH and NH hydrogens, acceptors the N and O atoms.
// - Rotatable bonds: RDKit's standard (strict) definition: single bonds outside rings between
//   two non-terminal heavy atoms, leaving out amide C–N bonds and the like.
// - Estimates (see src/chem/analysis.ts and src/chem/pka.ts): logS by Delaney's ESOL equation,
//   boiling and melting points by Joback and Reid's groups, pKa and pKaH by Perrin, Dempsey and
//   Serjeant's Hammett and Taft rules.

import { CellError, ERR, isError, Value } from './values';
import { ionMz, parseAdduct, type Adduct } from '../chem/hrms';
import { formulaCounts, labeledIon } from '../chem/analysis';
import { hasWildcard, withoutCharge } from '../chem/formula';

/** Everything worked out for one molecule. */
export interface MolProps {
  /** Hill formula with charge, e.g. C9H8O4. */
  formula: string;
  /** Average molecular weight, g/mol. */
  mw: number;
  /** Monoisotopic mass, u. */
  exact: number;
  charge: number;
  /** The structure has a wildcard (*) or other atom of no known element: it has no one formula, mass or isotope pattern. */
  unknownAtoms?: boolean;
  /** Canonical SMILES; a CXSMILES naming its and/or stereo groups for a racemate or relative configuration (C[C@H](N)C(=O)O |&1:1|). */
  smiles: string;
  /** Standard InChIKey, which says nothing of and/or groups: a racemate's is its drawn enantiomer's. */
  inchikey: string;
  /** What its drawing says of its isomer that neither of those does (chem/left-out-stereo.ts): cis or trans at a metal, which way round an allene or a biaryl is. */
  isomer?: string;
  /** Null for a salt or mixture (more than one molecule or ion). */
  clogp: number | null;
  tpsa: number;
  hbd: number;
  hba: number;
  rotb: number;
  /** Estimated: water solubility (log mol/L), boiling and melting points (K), most acidic pKa and most basic pKaH. */
  logS?: number;
  bp?: number | null;
  mp?: number | null;
  pka?: number | null;
  pkaH?: number | null;
}

/**
 * What makes two molecules the same compound for DUPLICATE: the InChIKey (the same however it was
 * drawn), or, for a racemate or a relative configuration, its CXSMILES with its and/or groups, as
 * a standard InChIKey gives a racemate its enantiomer's key (IUPAC InChI Technical Manual: standard
 * InChI has absolute stereo only); and after it, on a line of its own, the isomer its drawing says that
 * the key leaves out (cisplatin's and transplatin's keys are one), to compare with differentIsomers.
 */
export function molIdentity(m: Pick<MolProps, 'smiles' | 'inchikey' | 'isomer'>): string {
  const id = /\|[^|]*[&o]\d+:/.test(m.smiles) ? m.smiles : m.inchikey || m.smiles;
  return m.isomer ? `${id}\n${m.isomer}` : id;
}

/** An identity from molIdentity as its two parts: what the compound is told by, and its isomer where the drawing says one. */
export function identityParts(id: string): { id: string; isomer: string } {
  const i = id.indexOf('\n');
  return i < 0 ? { id, isomer: '' } : { id: id.slice(0, i), isomer: id.slice(i + 1) };
}

export interface PropertyDef {
  /** Shown in the column header and lists. */
  label: string;
  /** What it is, for the Insert Property Column list. */
  help: string;
  /** Number format for a column of it. */
  format: string;
  /** Extra arguments after the structure (HRMS takes the adduct). */
  extra: number;
  /** Shown as a chemical formula (numbers lowered). */
  chem?: boolean;
}

export const PROPERTIES: Record<string, PropertyDef> = {
  FORMULA: { label: 'Formula', help: 'Molecular formula (Hill order)', format: 'General', extra: 0, chem: true },
  MW: { label: 'MW', help: 'Molecular weight, g/mol (average masses)', format: '0.00', extra: 0 },
  EXACTMASS: { label: 'Exact mass', help: 'Monoisotopic mass', format: '0.0000', extra: 0 },
  HRMS: { label: 'HRMS m/z', help: 'm/z of an ion, [M+H]⁺ unless you give another: HRMS(B2,"[M+Na]+")', format: '0.0000', extra: 1 },
  CLOGP: { label: 'cLogP', help: 'Calculated logP (atomic contributions: J. Chem. Inf. Comput. Sci. 1999, 39, 868); #N/A for a lone ion or more than one molecule or ion', format: '0.00', extra: 0 },
  TPSA: { label: 'TPSA', help: 'Topological polar surface area, Å² (Ertl)', format: '0.0', extra: 0 },
  HBD: { label: 'H-bond donors', help: 'OH and NH hydrogens (Lipinski)', format: '0', extra: 0 },
  HBA: { label: 'H-bond acceptors', help: 'N and O atoms (Lipinski)', format: '0', extra: 0 },
  ROTB: { label: 'Rotatable bonds', help: 'Rotatable bonds (RDKit)', format: '0', extra: 0 },
  LOGS: { label: 'logS', help: 'Estimated water solubility, log mol/L (ESOL: J. Chem. Inf. Comput. Sci. 2004, 44, 1000); #N/A for a lone ion or more than one molecule or ion', format: '0.00', extra: 0 },
  PKA: { label: 'pKa', help: 'Estimated pKa of the most acidic proton (Perrin–Dempsey–Serjeant rules)', format: '0.0', extra: 0 },
  PKAH: { label: 'pKaH', help: 'Estimated pKa of the conjugate acid of the most basic atom', format: '0.0', extra: 0 },
  BP: { label: 'bp (est.)', help: 'Estimated boiling point, °C (Joback–Reid)', format: '0', extra: 0 },
  MP: { label: 'mp (est.)', help: 'Estimated melting point, °C (Joback–Reid)', format: '0', extra: 0 },
  SMILES: { label: 'SMILES', help: 'Canonical SMILES (RDKit)', format: 'General', extra: 0 },
  INCHIKEY: { label: 'InChIKey', help: 'Standard InChIKey (the same for a racemate as for the enantiomer drawn)', format: 'General', extra: 0 },
  DUPLICATE: { label: 'Duplicate of', help: 'Another row with the same compound (same InChIKey, and not drawn as another isomer), or blank: DUPLICATE(B2,B:B)', format: 'General', extra: 1 },
};

/** One property of a molecule (extra arguments as given in the formula). */
export function propertyValue(name: string, m: MolProps, extra: Value[] = []): Value | CellError {
  for (const x of extra) if (isError(x)) return x;
  const unknown = hasWildcard(m);
  switch (name) {
    case 'FORMULA': return unknown ? ERR.value('This structure has a wildcard or unknown atom (*), so it has no formula') : m.formula;
    case 'MW': return unknown ? ERR.value('This structure has a wildcard or unknown atom (*), so it has no molecular weight') : m.mw;
    case 'EXACTMASS': return unknown ? ERR.value('This structure has a wildcard or unknown atom (*), so it has no exact mass') : m.exact;
    case 'HRMS': {
      if (unknown) return ERR.value('This structure has a wildcard or unknown atom (*), so it has no HRMS m/z');
      const a = extra[0];
      const text = a === undefined || a === null || a === '' ? '[M+H]+' : String(a);
      // a charged molecule is its own ion, whatever adduct is asked for (as ISOMZ and the Analysis panel)
      if (m.charge) return m.exact / Math.abs(m.charge);
      let adduct: Adduct;
      try {
        adduct = parseAdduct(text);
      } catch (e) {
        return ERR.value((e as Error).message);
      }
      // isotope labels placed as the Analysis panel and ISOMZ place them: a loss that takes a
      // labeled atom (C[18OH] losing water) takes its mass too
      const base = formulaCounts(withoutCharge(m.formula, 0));
      if (base) {
        const lab = labeledIon(base, adduct, m.smiles);
        if (!lab) return ERR.value(`${adduct.label} removes atoms the molecule does not have, or every atom of it`);
        if (lab.loss === null) return ERR.na('The ion loses atoms of an isotope label that can\'t be weighed');
        return ionMz(m.exact, adduct) - lab.loss / Math.abs(adduct.z);
      }
      return ionMz(m.exact, adduct);
    }
    case 'CLOGP': return m.clogp ?? ERR.na('No logP estimate for a lone ion or a structure of more than one molecule or ion');
    case 'TPSA': return m.tpsa;
    case 'HBD': return m.hbd;
    case 'HBA': return m.hba;
    case 'ROTB': return m.rotb;
    case 'LOGS': return m.logS ?? ERR.na('No estimate (no rule covers the structure, it is a lone ion or has more than one molecule or ion, or it is beyond the equation\'s range)');
    case 'PKA': return m.pka ?? ERR.na('No acidic group the rules cover');
    case 'PKAH': return m.pkaH ?? ERR.na('No basic group the rules cover');
    case 'BP': return m.bp == null ? ERR.na('No Joback estimate for this structure') : m.bp - 273.15;
    case 'MP': return m.mp == null ? ERR.na('No Joback estimate for this structure') : m.mp - 273.15;
    case 'SMILES': return m.smiles;
    case 'INCHIKEY': return m.inchikey || ERR.na('No InChIKey for this structure');
  }
  return ERR.name();
}
