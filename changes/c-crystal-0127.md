Fixed: Crystal structures: a CIF file without element symbols of its own reads atoms named Np1 or Cf1, or Ac, Th or Pu with no number, as these elements where the file's formula has them, not as carbon, nitrogen or phosphorus.
Fixed: Crystal structures: bonds from thorium, plutonium and other actinides up to curium to carbon are drawn at the lengths they have, such as in cyclopentadienyl complexes, also in calculation output files. Atoms at 2.8 Å were left unconnected.
Fixed: Crystal structures: the table prints a space group that SHELXL writes with brackets, P2(1)/c or Pna2(1), with its screw axis lowered, and P121/c1 as P2₁/c.
Fixed: Crystal structures: the table's "Final R indexes" row says I > 2σ(I) for a CIF file that SHELXL-97 wrote, not >2sigma(I).
