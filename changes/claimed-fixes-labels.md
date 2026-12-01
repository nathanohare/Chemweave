Fixed: Canvas: labels written backwards on the left of a bond, such as (CH3)2CH, H3CO, HOCH2, O2C, H3CCO, H2NCO, NCCH2 and (NC)2CH, are read as the groups they stand for (H3CCO and H2NCO as acyl groups, with their C=O).
Fixed: Canvas: CN, N3, NO2, C6H5 and C6H11 inside a longer label (CH2CN, OC6H5, CH2NO2, and after O2, S2 or a halogen count, as in SO2N3 and CF2CN) are read as those groups, not as saturated chains; NCO and NCS are read as isocyanate and isothiocyanate.
Fixed: Canvas: labels with a bond written out (CH=CH2, C≡CH, N=NPh), SSMe, PO3H2, Fe++ and PtBu3+ are read as the right structures.
Fixed: Canvas: label text such as "constructor" or (CH2)1000000, or a nickname whose rings can't be drawn with alternating bonds, no longer stops or freezes the program, and "constructor" on a metal no longer makes its electron count unreadable.
Fixed: Canvas: tritium shows as T, and R1 or Ar1 on the left of a bond meets the bond at its letter rather than its small number.
Fixed: Canvas: MeOH and MeNH2 on a metal give it their O or N lone pair, and an IMes or other carbene label on a metal no longer gains two hydrogens.
Fixed: Canvas: a charge at the end of a label on the left of its bond (CO2−, NMe3+) and in Newman projections stays at the end.
Fixed: Canvas: a contracted label keeps the group it was made from when a nickname of the same name is defined in another drawing, and is read by that group in the electron count, the warnings and when drawn out with two bonds, even when its text can't be read as chemistry.
Fixed: Files: molfiles with atom-atom map numbers over 999 are saved as V3000, and saving a quadruple bond, which molfiles can't hold, says it was written as a single bond.
Fixed: Files: a line break in a structure's name or a label no longer breaks a saved molfile, and a CO label on a metal is saved as carbon monoxide, not a formyl group.
Fixed: Canvas: AlCl3 with a THF label, and charged rings of aromatic bonds with an O in them, are given to the chemistry engine in a form it accepts.
Fixed: Canvas: text boxes reading MgCl2, ZnCl2, CaCl2, PhCN, tBu, or sulfate typed with real subscripts and superscripts are read as those species, and a salt written with a huge count no longer freezes the program. A salt or formula with a count of 0 (Na0Cl0) is not read as one.
Fixed: Canvas: O2CMe, O2CPh and O2SMe on the right of a bond are read as an ester's O joined to the structure (O2CMe is acetoxy, not a peroxide or a carboxyl joined at its methyl), and CD=CD2 puts its double bond between the carbons.
