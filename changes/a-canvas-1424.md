Fixed: Canvas: the outline shown while placing a chair or sawhorse template on a ring atom that is already full no longer shows the bond ends that placing it leaves out.
Fixed: Canvas: the pictures of saved templates in the template palettes now show their ring-fusion H-Dot and H-Dash marks, so saved cis- and trans-decalin look different.
Fixed: Canvas: the pictures of saved templates now show an atom's enhanced stereo label (abs, &1, or1).
Fixed: Canvas: a mirror image (Flip Keeping Configuration, Clean Up and the like) now treats a "ring" closed only by a hydrogen, ionic or partial bond as no ring, turning its plain bold and hashed bonds over as it does elsewhere.
Fixed: Crystal Structure: a site shared three ways whose shares each round to none (40%, 30%, 30%) now still counts as one atom in a molecule's formula.
Fixed: Smart Scheme: turning a species box back into text, or giving a species a structure, now also updates a step outside the scheme that names it in its conditions, instead of dropping it from them.
Fixed: Smart Scheme: filling a step's reagent box with a structure, or making a step's reagent box or structure text again, now updates every other step that names the same box or structure, instead of leaving them naming something that is gone.
Fixed: Analysis panel: a repeat group whose unit can't be weighed now says why (no bond crosses its brackets, a hapto bond crosses them, or the chemistry engine didn't answer) instead of one message for all three; the command line says the same.
Fixed: Energy Diagram: a cell marked as having no value ("-", "—", "n/a", "n.d.") is left out as an empty one is, without a note asking to correct it.
Fixed: Energy Diagram: two energies typed with a unit that come out the same in another unit now each keep their own value when the unit is changed back.
Fixed: Energy Diagram: calculation files read in for one pathway now go to that pathway even when another pathway is clicked while they are being read.
