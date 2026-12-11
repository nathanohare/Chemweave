Fixed: Draw Next Intermediate keeps the stereocenters of a structure it brings alongside: one with a plain bold, hashed or dashed bond is never mirrored, and one with wedges or an H dot is mirrored only with them turned over, so it is no longer drawn as the other enantiomer.
Fixed: Draw Next Intermediate draws a carbene adding to an alkene as a cyclopropane with both new bonds a bond long.
Fixed: Hiding or locking an energy diagram or Newman projection also hides or locks the structures drawn in it, with their highlights: they are no longer drawn, copied as a picture or as chemistry with nothing selected, clicked, dragged round, picked with Tab or selected with Select All.
Fixed: The tooltip of a label such as PPh3 joined to a metal only by a dative bond gives the label's own formula (C18H15P), with no extra hydrogen.
Fixed: A contracted label with a charged group, such as BF4−, opened from a CDXML file saved again in another program keeps one charge, instead of two.
Fixed: An RXN V3000 file from another program whose lines wrap keeps the space that starts a wrapped line, so a charge or other value on it is read.
Fixed: Pasting an RXN V3000 file from another program keeps each species' AND and OR stereo groups apart, as such a file numbers them species by species, instead of joining groups that share a number; a file Chemweave wrote keeps its groups shared across the reaction, also with spaces before it.
Fixed: A Newman projection writes a group it spells out with its charges (NH3+, NH3²+), instead of dropping them.
Fixed: Copy Reaction as RXN writes each species as it was when the command was given, even if the drawing is edited or another tab is brought forward while the chemistry engine works.
