Fixed: Draw Next Intermediate never mirrors a structure it brings alongside when that structure has a bold or dashed bond, an H dot or another stereo mark, so its stereocenters are no longer drawn as the other enantiomer.
Fixed: Draw Next Intermediate draws a carbene adding to an alkene as a cyclopropane with both new bonds a bond long.
Fixed: Hiding or locking an energy diagram or Newman projection also hides or locks the structures drawn in it: they are no longer drawn, sent to an assistant, picked or selected while it is hidden or locked.
Fixed: The tooltip of a label such as PPh3 joined to a metal only by a dative bond gives the whole molecule's formula, with no extra hydrogen.
Fixed: A label with its own charged group read from a file, such as BF4−, keeps one charge when it is turned into its group (Contract Label, its SMILES), instead of two.
Fixed: An RXN V3000 file from another program whose lines wrap keeps the space that starts a wrapped line, so a charge or other value on it is read.
Fixed: The molecules of an RXN V3000 file from another program no longer name Chemweave as the program that wrote them.
Fixed: Pasting an RXN V3000 file from another program keeps each species' AND and OR stereo groups apart, as such a file numbers them species by species, instead of joining groups that share a number.
Fixed: A Newman projection writes a group it spells out with its charges (NH3+), instead of dropping them.
Fixed: Copy Reaction as RXN writes each species as it was when the command was given, even if the drawing is edited or another tab is brought forward while the chemistry engine works.
