Fixed: Crystal structures: a CIF file without element symbols of its own reads atoms named Ac1, Th1, Np1, Pu1 or Cf1 as these elements where the file's formula has them, not as carbon, nitrogen or phosphorus.
Fixed: Crystal structures: bonds from thorium and other actinides to carbon are drawn at the lengths they have, such as in cyclopentadienyl complexes. Atoms at 2.8 Å were left unconnected.
Fixed: Crystal structures: the table prints a space group that SHELXL writes with brackets, P2(1)/c or Pna2(1), with its screw axis lowered, and P121/c1 as P2₁/c.
Fixed: Crystal structures: the table's "Final R indexes" row says I > 2σ(I) for a CIF file that SHELXL-97 wrote, not >2sigma(I).
