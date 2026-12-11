Fixed: SI Project: Import SI reads a melting point below zero with its sign ("−20 °C"), not as 20 °C.
Fixed: SI Project: Import SI keeps a yield written as "<5%" instead of reading it as exactly 5%.
Fixed: SI Project: Import SI reads an EI result with no adduct printed as the radical cation, [M]⁺•, so it no longer prints as [M+H]⁺ with a protonated calculated mass.
Fixed: SI Project: Import SI keeps a counter-ion drawn as one label (OTf⁻, BF₄⁻) with its salt, instead of dropping it.
Fixed: SI Project: HRMS adducts that name a solvent (MeOH, MeCN, ACN, DMSO, FA) are read, as the Analysis panel reads them, so the calculated m/z is no longer dropped.
Fixed: SI Project: an HRMS report that lists only calculated values no longer has one of them taken as the found m/z.
Fixed: SI Project: an HRMS PDF report on a turned (landscape) page is read in the right order.
Fixed: SI Project: Manuscript Check and Update SI Fields no longer count tables, notes and fields deleted from the manuscript since it was last saved.
Fixed: SI Project: a reference cited only in an X-ray section's captions or a General Information figure caption is no longer shown as not cited.
Fixed: SI Project: in Live Preview, typing next to a literal asterisk or underscore in a compound name, as in (1R*), lands where it was typed.
Fixed: SI Project: in Live Preview, typing into an empty stretch of your own text keeps what was typed.
Fixed: NMR: the NMR panel's check reads headings written with a space after the mass number, "1 H NMR" and "13 C NMR".
Fixed: SI Project: Import SI names a "1D NOESY" title a ¹H spectrum and a "2D NMR" title a 2-D one, as file names are named.
Fixed: SI Project: a change an AI model makes through the live link is checked again for typing, open windows and the tab in front just before it is written.
Fixed: SI Project: after an AI model's change fails to save, the project is read back from its files, so the refused value is neither shown nor saved later.
Fixed: SI Project: pasting a spectrum while Undo (or another change) reads the project again no longer saves the compound as it was before.
