# ChemDraw clipboard test drawing

`clip-props.cdxml` is our own test drawing for copy and paste with ChemDraw and PowerPoint, written by
`scripts/chemdraw-bench/make-fixture.mjs`: ring fills (`ColoredMolecularArea`), per-fragment
`LineWidth`/`HashSpacing`/`BoldWidth`/`MarginWidth`, wedges and hashed wedges, bold formula labels
(`face="97"`), a right-aligned PCy3 label, gray bonds crossing behind black ones (`Z`,
`CrossingBonds`), a rounded shadowed frame, a plain frame, bold, italic and formula captions.

Some tests need files that are not part of this repository. They run only where a copy sits in
`tests/fixtures/chemdraw-private/` (or the folder the `CHEMDRAW_FIXTURES` variable names), and are
skipped everywhere else.
