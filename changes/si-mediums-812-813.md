Fixed: SI Project: Import SI reads a melting point below zero with its sign ("−20 °C"), not as 20 °C; a dash after "mp", spaced or touching it ("mp–120–122 °C"), is still read as a dash.
Fixed: SI Project: Import SI keeps a yield written as "<5%" instead of reading it as exactly 5%.
Fixed: SI Project: Import SI reads an EI result with no adduct printed (EI, EI-TOF, GC-EI, EIMS, EI-70 eV) as the radical cation, [M]⁺•, unless it says the ion is negative, so it no longer prints as [M+H]⁺ with a protonated calculated mass.
Fixed: SI Project: Import SI keeps a counter-ion drawn as one label (OTf⁻, BF₄⁻) with its salt, instead of dropping it.
Fixed: SI Project: HRMS adducts that name a solvent (MeOH, MeCN, ACN, DMSO, FA) are read as the Analysis panel reads them, so the calculated m/z is no longer dropped.
Fixed: SI Project: an HRMS report that lists only calculated values no longer has one of them taken as the found m/z, in a CSV or text file or on any sheet of an Excel file; a found m/z written elsewhere in the file is still read, even one equal to the calculated value.
Fixed: SI Project: an HRMS PDF report on a turned (landscape) page, and a manuscript PDF with one, are read in the right order, while text written upright on such a page is read as before; manuscripts checked before are read again.
Fixed: SI Project: Manuscript Check and Update SI Fields no longer count tables, notes and fields deleted from the manuscript since it was last saved.
Fixed: SI Project: a reference cited only in an X-ray structure's captions (one under a compound too) or a General Information figure caption is no longer shown as not cited, while the captions of a structure the document can't draw cite nothing.
Fixed: SI Project: in Live Preview, editing a compound name types and deletes characters as they are, including the asterisk of (1R*) and underscores, instead of adding backslashes; deleting the character after that asterisk no longer turns it into italics.
Fixed: SI Project: in Live Preview, typing into an empty stretch of your own text keeps what was typed.
Fixed: NMR: the NMR panel's check reads headings written with a space after the mass number, "1 H NMR" and "13 C {1 H} NMR".
Fixed: SI Project: Import SI names a "1D NOESY" title a ¹H spectrum and a "2D NMR" title a 2-D one, as file names are named, while a title naming a nucleus first keeps it.
Fixed: SI Project: a change an AI model makes through the live link is checked again for typing, open windows and the tab in front just before it is written.
Fixed: SI Project: after an AI model's change fails to save, the project is read back from its files, so the refused value is neither shown nor saved later, not even by a change already waiting behind it; if it can't be read back, or Undo can't read it back, it becomes read-only.
Fixed: SI Project: pasting a spectrum or structure, or drawing or naming one, while Undo (or another change) reads the project again no longer saves the compound as it was before, and no change started before the project was read again is saved over it.
