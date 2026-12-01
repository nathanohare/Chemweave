Fixed: Canvas: Shift+A and typing Ac on an atom make an acetyl label, not actinium (Pr, Np and Ts typed on a chain end are propyl, naphthyl and tosyl too); typed on an atom with more bonds they stay elements, text Ac turned into an atom is acetyl too, and picking actinium from the periodic table still makes actinium.
Fixed: Canvas: typing a label such as C2H3 or O2H keeps the label instead of turning the atom into a single carbon or oxygen.
Fixed: Canvas: relabeling an atom shown with a radical cation or radical anion sign keeps its charge.
Fixed: Canvas: an atom with a mass number (¹³C, ¹⁸O) shows the number raised before its symbol, so it no longer looks like the natural element.
Fixed: Canvas: a radical read from a file or a SMILES with no dot drawn now shows its radical dot (a singlet carbene its pair of electrons, a triplet carbene two separate dots); a dot drawn by hand is used instead, and a dot beside a neighboring atom no longer hides it.
Fixed: Canvas: Contract Label on a charge-separated group such as a nitro group no longer adds the charge a second time, and the charge signs drawn on the group's atoms go with them.
Fixed: Canvas: an attached systematic name is worked out again when a stereocenter is inverted or the structure is mirrored (a chair drawing too), so an (R) name no longer stays on the (S) structure.
Fixed: Canvas: Flip Horizontal and Flip Vertical, Preserve Stereochemistry (and Match Orientation of First, flipped Clean Up layouts and 3-D Rotation) turn a ring-fusion H-Dot into an H-Dash and back, so the ring fusion keeps its configuration.
Fixed: Canvas: drawing a ring with one stereocenter (such as 2-methylcyclohexanone) as a chair or boat shows an undefined group with a wavy bond instead of giving it a configuration.
Fixed: Copy and paste: Copy Reaction as SMILES keeps AND and OR stereo groups, so a racemate is no longer copied as one enantiomer (the reaction SMILES offered to the Assistant keeps them too).
Fixed: Copy and paste: pasting a reaction, or pasting or copying a structure into a drawing that already has stereo groups, keeps each structure's AND and OR groups separate instead of merging them.
Fixed: Design: the energy diagram's structure of a transition state no longer draws a moving hydrogen twice, and one left out of the drawing is still counted in its atom's label.
