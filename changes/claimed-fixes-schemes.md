Fixed: Energy diagrams: an ORCA method with an auxiliary basis set (def2/J, def2-TZVP/C) is written into the input file as typed, not replaced by the usual method.
Fixed: Energy diagrams: the ORCA input's memory per core never adds up to more than the memory asked for.
Fixed: Energy diagrams: a Gaussian log of several jobs no longer puts one molecule's energy with another molecule's free energy, and an ORCA output of several jobs gives each number at the level of the job it came from, with a note, whether or not its first job has a job-number banner.
Fixed: Energy diagrams: a geometry of more than 999 atoms is laid out in 2-D, and Gaussian geometries name elements past bismuth.
Fixed: Analysis: a dative metal–metal bond (Os→W) counts as an L ligand on the metal taking the pair and a Z ligand on the one giving it, and a partial metal–metal bond adds no half electrons.
Fixed: Canvas: Check Arrows says an arrow starting in the gap between two unbonded atoms has no electrons to move, no longer reports a made-up octet error beside an arrow it can't read on an aromatic or dative bond, and leaves a catalytic cycle's curved arrows alone.
Fixed: Canvas: a singlet or triplet carbene that gains a bond is drawn as a carbanion, no longer marked as a carbene.
Fixed: Canvas: a curved arrow ending between two bonds goes on the nearer one.
Fixed: Canvas: Arrange Scheme keeps a later step's second starting material out of the products of the step before it.
Fixed: Canvas: Arrange Scheme lays an arrow that was a Bézier curve straight, and Clean Up Reaction leaves such curved arrows as they are.
Fixed: Canvas: in a snake, Arrange Scheme starts each row below the conditions under the arrows of the row above.
Fixed: Canvas: Clean Up Reaction keeps a + sign between the products on the products' side.
Fixed: Canvas: an RXN file cut short is no longer pasted with its agents missing.
Fixed: Canvas: Smart Scheme: moving a species takes the drawn reagents and reagent placeholders of its steps along with their arrows (once, when they were dragged with it), leaves arrows that don't join it where they are, and removing a species leaves things outside the scheme in place.
Fixed: Canvas: Smart Scheme: the gap between arrows and text set in its format applies below the arrows too.
Fixed: Canvas: a catalytic cycle whose steps branch and join many times no longer freezes the program, and a step apart from the loops is not drawn as a branch of them.
Fixed: Canvas: the Mizoroki–Heck cycle shows the alkylpalladium that gives the linear product, and the Wacker cycle's reoxidation takes the two chlorides it needs.
Fixed: Spreadsheet: a Hammett core whose marked positions are on a saturated ring is refused, and one that fits a structure two ways with different groups says so instead of picking one.
Fixed: Canvas: Animate Reaction no longer shows bonds made or broken where a ring is drawn in its Kekulé form in one structure and as aromatic (dashed or with a circle) in the next.
Fixed: Copy and paste: pasting a reaction SMILES with enhanced stereo or other CXSMILES extras now says what was left out, instead of dropping it silently.
Fixed: Spreadsheet: the Stoichiometry Table reads a reagent typed with real subscripts and superscripts (SO₄²⁻) as that species, and such a text box opened from a CDXML file is read as chemistry by itself rather than set to Chemical by hand.
