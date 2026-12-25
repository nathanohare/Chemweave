Fixed: Canvas: alkoxides, thiolates and hydroxides typed after a metal without brackets, such as TiOiPr₄, PdOMe₂, AuPPh₃SPh or CuOH₂, read as Ti(OiPr)₄, Pd(OMe)₂, Au(PPh₃)SPh and Cu(OH)₂. They were read as an oxide or sulfide with the groups on the metal. PdCl₂SMe₂, AuClSMe₂ and ZnCl₂OEt₂ still have one sulfide or ether.
Fixed: Canvas: cyanides typed without brackets, such as PdCN₂, ZnCN₂ or PdPPh₃CN₂, read as the cyanides, not as a hydrazine on the metal. CaCN₂, which is calcium cyanamide's formula, gets a warning.
Fixed: Canvas: PdOTFA and PdOTFA₂ read as trifluoroacetates, with no oxide.
Fixed: Canvas: more ligands typed with their phosphorus or sulfur last read as they are, such as PdCl₂((*t*-BuO)₃P)₂, PdCl₂(BnOPPh₂)₂, PdCl₂(PhP(tBu)₂)₂, MePd(Me₂SO)₂Cl and (*o*-Tol)PtBu₂.
Fixed: Canvas: groups in brackets typed from their far end, such as (O₂N)₂CH₂, (F₅C₆)₂CO, (MeO₂S)₂NH, (MeOC)₂CH₂ or (CH₃O₂C)₂CH₂, read as that group. They were read as one long chain, most with no warning.
Fixed: Canvas: O₂NArC(O), O₂NAr(O) and NCArC(O) keep their nitro or nitrile group.
Fixed: Canvas: a hydrogen or ionic bond on a label between two bonds, such as CH₂CH(OH) in a ring, no longer takes away the second bond's place on its other end.
