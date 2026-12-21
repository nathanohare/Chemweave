Fixed: Analysis panel, NMR: Check Data no longer jumps back to the nucleus of the pasted list (or closes an open paste box) each time a structure with a diastereotopic CH2 is selected again.
Fixed: NMR Spectrum window: Esc closes the window without also deselecting the structure, and Delete or Backspace pressed in it no longer deletes the selected structure; the template window and the reference list keep Delete from the drawing too.
Fixed: Analysis panel: the Properties section writes its boiling, melting and critical temperatures and its vapor pressure in the units chosen in Settings, as the panel's own rows do.
Fixed: Analysis panel: a lab calculation saved with its amount or reaction scale empty or zero keeps the one it had, instead of becoming 0.5 (the amount) or 1 mmol (the scale).
Fixed: Lab Calculator: picking another compound sets the purity back to 100%, so its mass isn't worked out with the last compound's purity. A purity typed before any compound was picked is kept.
Fixed: Lab Calculator: calculated equivalents are cleared when the amount they came from is cleared or can't be worked out, or the limiting reagent is 0, instead of staying at the old value.
Fixed: Lab Calculator: equivalents taken as the known value with the Equiv button stay while the limiting reagent is retyped.
Fixed: Lab Calculator: a dilution value typed over the calculated one is no longer marked "= solved".
Fixed: Analysis panel, NMR: Copy as SI Text, Save to Library and the Peak Report name the solvent the shifts were predicted for, also just after another solvent is chosen, and a list checked meanwhile is checked again for the new solvent.
Fixed: NMR Spectrum window: a solvent chosen there is predicted and shown also while the structure's NMR section is folded.
Fixed: Analysis panel, NMR: folding one structure's NMR section leaves the shifts and hover marks of the other selected structures on the drawing.
Fixed: Analysis panel, NMR: the SI text of a compound with no predicted ¹H or ¹³C signals (hexafluorobenzene has no ¹H signals) leaves that nucleus out instead of writing an empty shift list.
Fixed: NMR Spectrum window: the MHz list follows the frequency chosen in NMR Settings.
Fixed: Desktop app: quitting during xTB Refine ends the running xtb program and removes its temporary folder, instead of leaving it on every core of the computer.
Fixed: Desktop app: xTB Refine works when xtb writes a letter that isn't UTF-8 (an accent in its folder's name on Windows), instead of saying "xtb finished without an energy", and a failed run still gives its reason.
Fixed: Mass Fragmentation: the captions of two or more pieces on the same side of the line are no longer printed on top of each other when the line ends within the structure.
Fixed: Desktop app: Stop (or closing the 3-D Model window) pressed before xtb has started, such as while "Run This xtb Program?" is open, keeps xtb from starting, instead of leaving it to run to the end.
