# Reaction animation test schemes

Textbook reactions drawn with Chemweave, with what [cdxmorph](https://github.com/rshenvi/cdxmorph)
1.47.0 by Ryan Shenvi, the program Animate Reaction is ported from, reports for each.

| Drawing | Reaction |
|---|---|
| `Aspirin synthesis` | salicylic acid to aspirin, the first drawn with its ring turned over and its double bonds in the other places |
| `Dieckmann condensation` | diethyl adipate to ethyl 2-oxocyclopentanecarboxylate |
| `Diels-Alder and methanolysis` | cyclopentadiene and maleic anhydride to the *endo* adduct, then its half ester with methanol |
| `Wagner-Meerwein rearrangement` | isoborneol to camphene, both drawn without stereochemistry: a bond moves along one carbon |
| `Cation-olefin cyclization` | W. S. Johnson's cyclization on the way to progesterone (*J. Am. Chem. Soc.* 1971, 93, 4332): four bonds form in one step |
| `Hajos-Parrish sequence` | 2-methylcyclopentane-1,3-dione to the Hajos-Parrish ketone (*J. Org. Chem.* 1974, 39, 1615), its alcohol and *tert*-butyl ether, in five steps |
| `turns/trans-decalone reduction` | *trans*-2-decalone turned in 3-D from a flat drawing into a chair (joined by an equivalency sign, each under a 3-D structure that guides it), then its equatorial alcohol and the acetate |

For each scheme:

- `*.cdxml`: the drawing. Its atoms are numbered (`AtomID`) so that the pairing files can name them.
- `*.mapping.json`: the right pairs of atoms, in cdxmorph's pairing file format.
- `*.check.json`: what `python -m cdxmorph check` reports with that pairing (for the scheme in
  `turns/`, for the whole page with no pairing file).
- `*.auto.json`: what it reports with automatic matching only (the scheme on its own in a folder).

`tests/morph.test.ts` checks that our port finds the same bonds breaking and forming and the same
unpaired atoms.
