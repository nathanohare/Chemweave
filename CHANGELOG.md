# Changelog

<!-- Made by scripts/changelog.mjs from changes/ each time a version is published. Edit the files in changes/, not this one. -->

Every version of Chemweave, newest first: 185 versions and 893 pull requests so far. Each version's installers are on the [Releases](https://github.com/nathanohare/Chemweave/releases) page, and the app shows what's new in **Help ▸ What's New**. Found a problem? **Help ▸ Send Feedback**, or [open an issue](https://github.com/nathanohare/Chemweave/issues); the fix's entry here names the issue it fixes.

## 0.1.349 (2026-12-07)

### Added

- Settings: Added a searchable categorized command chooser, live Canvas shortcut sandbox, "(Canvas)" labels and Numpad preview on Keyboard Shortcuts; central circle and dot sizing on Newman Projections; relative font-size ratios in Drawing Style; and bond snap step, export DPI/background, page size, ruler units, citation style, and Reset Page.

### Changed

- Files: a molfile with thousands of abbreviations, or a Marvin file that uses one abbreviation thousands of times, opens in a fraction of a second instead of taking up to half a minute. ([#1031](https://github.com/nathanohare/Chemweave/pull/1031))
- Files: a file that brings its own abbreviation, or uses one of your abbreviation names for its own group, on many atoms no longer slows down by adding or checking that group again for every atom. ([#1031](https://github.com/nathanohare/Chemweave/pull/1031))
- Files: saving a large drawing with thousands of abbreviations as a molfile, SD, Marvin, CML or Ketcher file takes about a second instead of up to half a minute or more. ([#1033](https://github.com/nathanohare/Chemweave/pull/1033))
- Canvas: Clean Up Options and pressing Clean Up again call the small turns "Rotated 30° left" and "Rotated 30° right" (they were "Turned 30°"). ([#1035](https://github.com/nathanohare/Chemweave/pull/1035))
- SI Project: a compound's number in small letters after "SI", "ESI" or "Fig" counts only when the name names no other nucleus, so "SI_1h_13c.pdf" is read as 13C, and a file typed Other NMR named "SI_15n_13C.pdf" no longer takes 15N from its name. A prefix word after a named nucleus starts nothing new: "13c_SI11b.pdf" is read as 11B. ([#1040](https://github.com/nathanohare/Chemweave/pull/1040))
- SI Project: an adduct longer than 100 characters (spaces not counted) is refused with a message, as in the Analysis panel and the spreadsheet, instead of being worked out. ([#1040](https://github.com/nathanohare/Chemweave/pull/1040))
- Canvas: Clean Up Options finds its layouts faster in a big drawing again, as fast as before the last Clean Up changes. ([#1057](https://github.com/nathanohare/Chemweave/pull/1057))
- Spreadsheet: a long column of DUPLICATE or running SUM formulas next to INDIRECT, OFFSET or arrays that spill no longer reads its whole block again for every row. ([#1061](https://github.com/nathanohare/Chemweave/pull/1061))
- Settings: Reorganized Settings from 21 tabs into 13 pages in four logical groups, consolidating Appearance and Colors, Canvas Page and Navigation, Documents, Sheets and Export (including Documents from Other Programs), and AI and Online while folding per-style scheme overrides in Drawing Style into a collapsible section.
- Settings: Split Typing and Proofing into independent spelling and chemistry formatting checks with per-rule switches, before-and-after examples, a live proofing preview, and unified 30 px inline option swatches across Settings.
- Settings: Reorganized Newman Projections into categorical sections with compact inline controls, color presets, explanatory info tooltips, staggered/sawhorse/eclipsed/ring-fused live previews (showing R/S labels and the viewing-direction eye symbol on sawhorses), and a full-width torsional energy diagram preview at the bottom of the pane.
- Spreadsheet: Get Data ▸ From Workbook now previews each sheet or table lazily (up to 20 rows) when opened in the Navigator. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: Print Preview and printing of a long sheet are faster. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- SI Project: a figure or table in a section's text now shows there as one tag, "[Table] - " or "[Figure] - " and its caption, that you drag to move it in the text; double-click the tag (or Ctrl+click it) to go to the figure or table. Typing never deletes a tag: Delete Table and Delete Figure take one out. ([#1049](https://github.com/nathanohare/Chemweave/pull/1049))
- SI Project: a figure's or table's caption is now typed in its own Caption box, next to its Label box (or in the Live Preview), and each figure and table has a Go To Text button that shows where it is in the text. Older projects show their captions there at once; they move there for good with the next change to the section's text, and print the same as before. ([#1049](https://github.com/nathanohare/Chemweave/pull/1049))
- Command line: writing a V3000 molfile or SD file of a structure with very many stereo groups is faster. ([#1060](https://github.com/nathanohare/Chemweave/pull/1060))

### Fixed

- Files: an abbreviation such as CHCH₃ whose atoms carry a radical is kept as its label only when the radical is on the atom the label shows it on; otherwise its atoms stay drawn out. ([#1031](https://github.com/nathanohare/Chemweave/pull/1031))
- Files: a file that uses one of your abbreviation names for the same group, written with its rings in another order or with a ring's double bonds the other way round, no longer gets a note saying it defines a different group, even when the group has many rings. ([#1033](https://github.com/nathanohare/Chemweave/pull/1033))
- Files: saving, copying or adding a chiral flag to a structure of a few hundred thousand atoms no longer fails. ([#1033](https://github.com/nathanohare/Chemweave/pull/1033))
- Canvas: a ring nitrogen labeled NH in an aromatic ring drawn with 1½ bonds, as in pyrrole, no longer warns that it has too many bonds. ([#1034](https://github.com/nathanohare/Chemweave/pull/1034))
- Canvas: a charged carbon in an aromatic ring keeps its hydrogen when another ring carbon carries a label such as CMe, in a nine-membered ring (cyclononatetraenide), and when the charge is on a carbon shared by two rings, whatever order the bonds were drawn in; saved files, SMILES and Chemistry ▸ Aromatic Rings: Circle or Kekulé agree with the drawing about that hydrogen. ([#1034](https://github.com/nathanohare/Chemweave/pull/1034))
- Canvas: a ring drawn with a circle keeps its circle on screen, in a morph and in a saved file when a bond is drawn across the ring. ([#1034](https://github.com/nathanohare/Chemweave/pull/1034))
- Canvas: a valence warning on an atom of an aromatic ring now clears or comes back when a bond or label elsewhere in the ring is changed, and after Undo. ([#1034](https://github.com/nathanohare/Chemweave/pull/1034))
- Slides: a morph that takes in only part of a ring drawn with a circle no longer tries to draw that ring's circle. ([#1034](https://github.com/nathanohare/Chemweave/pull/1034))
- Canvas: Clean Up Options no longer drops a flipped layout that differs only in how a label or bond is styled, such as a bold, stacked or recolored label, a label run the other way, a colored, wider or highlighted bond, or a shown R/S label. ([#1035](https://github.com/nathanohare/Chemweave/pull/1035))
- Canvas: Convert to Smart Scheme takes each selected structure's compound number into the scheme, even when the number itself wasn't selected. ([#1035](https://github.com/nathanohare/Chemweave/pull/1035))
- Files: a Smart Scheme format with an arrow length or arrowhead length of 0 is no longer read in, and the Format box no longer accepts 0 for them. ([#1035](https://github.com/nathanohare/Chemweave/pull/1035))
- Canvas: with several structures selected, each Clean Up choice lays them all out the same way, so a flip or rotation applies to every one of them, and each structure's own other layouts can still be picked. ([#1035](https://github.com/nathanohare/Chemweave/pull/1035))
- Canvas: Convert to Smart Scheme leaves a short condition with its own arrow, even when it sits just under a selected structure, and takes only text that reads like a compound number (2a, S1, B, iv), not words such as rt or THF. ([#1035](https://github.com/nathanohare/Chemweave/pull/1035))
- Canvas: changing a Smart Scheme's format from an older file that saved an arrowhead length of 0 gives its arrows the drawing style's arrowheads again. ([#1035](https://github.com/nathanohare/Chemweave/pull/1035))
- Spreadsheet: a formula that reads a data table's results through INDIRECT or OFFSET, such as =SUM(INDIRECT("C4:C5")), now shows their sum instead of 0. ([#1036](https://github.com/nathanohare/Chemweave/pull/1036))
- Spreadsheet: a data table whose formula or values to try read another data table's results, directly or through INDIRECT or OFFSET, now uses those results instead of blank cells, whichever table was made first. ([#1036](https://github.com/nathanohare/Chemweave/pull/1036))
- Spreadsheet: an array that would spill over a data table's results now shows #SPILL!, as in Excel, instead of covering them. ([#1036](https://github.com/nathanohare/Chemweave/pull/1036))
- Spreadsheet: a formula on another sheet that reads data table results beyond the sheet's last filled row or column now updates with them. ([#1036](https://github.com/nathanohare/Chemweave/pull/1036))
- Spreadsheet: an array spilled from a data table's results through INDIRECT or OFFSET, and the formulas that read it, now update when the table's results change. ([#1036](https://github.com/nathanohare/Chemweave/pull/1036))
- Spreadsheet: a data table in the first row or column of a sheet, as a file can hold, now shows #REF! instead of reading values from the far end of the sheet. ([#1036](https://github.com/nathanohare/Chemweave/pull/1036))
- SI Project: a spectrum file named with a compound number after "SI_", "ESI-", "Fig ", "Fig." or a leading underscore, such as "SI_13c_1H.pdf", is read as the nucleus it names (1H), not as the compound's number. ([#1040](https://github.com/nathanohare/Chemweave/pull/1040))
- SI Project: "SI" run on from an accented letter or a rare script letter in a file name is no longer read as the word Supporting Information. ([#1040](https://github.com/nathanohare/Chemweave/pull/1040))
- SI Project: a file typed Other NMR named like "batch_SI2H_13C.pdf" no longer takes the compound's number (2H) as its nucleus. ([#1040](https://github.com/nathanohare/Chemweave/pull/1040))
- Command line and MCP server: a structure with a numbered repeat group, such as CH3–[CH2CH2]3–CH3, is described as the whole molecule (octane): its formula, mass and SMILES are of the molecule drawn out, as in the Analysis panel. ([#1042](https://github.com/nathanohare/Chemweave/pull/1042))
- Files: an H-Dot or H-Dash on a ring-fusion carbon is saved to MOL and SD files and sent to the chemistry engine as its stereochemistry, so cis- and trans-decalin drawn with them are no longer the same molecule. ([#1042](https://github.com/nathanohare/Chemweave/pull/1042))
- Canvas: a label written backwards with groups in brackets, such as (MeO)3Si or (EtO)3Si on a bond to its right, joins each group through its O, as Si(OMe)3 does, not through its methyl. ([#1042](https://github.com/nathanohare/Chemweave/pull/1042))
- Command line and MCP server: a numbered repeat group too big to draw out has its formula and mass counted unit by unit, as in the Analysis panel, with no SMILES. In both, a count over 1,000,000, a group inside or across another that is repeated, or a structure whose element counts can't be worked out gives no formula rather than a wrong one. ([#1042](https://github.com/nathanohare/Chemweave/pull/1042))
- Command line: a structure left out of a SMILES file says why, and a MOL, SD, RXN, MRV, CML or KET file written from the command line says when it holds a numbered repeat group as one unit. ([#1042](https://github.com/nathanohare/Chemweave/pull/1042))
- Files: an H-Dot or H-Dash on a carbon with two of its bonds drawn one over the other is saved with the right stereochemistry. ([#1042](https://github.com/nathanohare/Chemweave/pull/1042))
- Analysis panel, command line and MCP server: a numbered repeat group of charged units counted unit by unit has its charge counted that many times too, so [CH2NH2+]5000 has a charge of +5000, not +1; in a polymer, the charge of a charged unit (n) is written with the unit, not the end groups. ([#1042](https://github.com/nathanohare/Chemweave/pull/1042))
- Spreadsheet: DUPLICATE no longer shows an out-of-date answer when it looks in cells filled by INDIRECT or OFFSET (including a data table's results read that way) that change after it first looked, and formulas that read the cells an INDIRECT or OFFSET array spills into update when only those cells change. ([#1061](https://github.com/nathanohare/Chemweave/pull/1061))
- Spreadsheet: while Goal Seek, Solver or a data table tries a value that makes an array spill into more or fewer cells, DUPLICATE and the other formulas that read the cells the array now covers or left see their new values, even when they were worked out before the array or don't read the cell being tried. ([#1061](https://github.com/nathanohare/Chemweave/pull/1061))
- Document: under tracked-changes protection, another reviewer can no longer delete part of your tracked insertion or formatting change. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: opening a text box, footnote, or table cell now finishes any open header, footer, or box editing session so plain headers collapse back and no extra undo step is left behind. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: right, center, and decimal tab stops on the first line of a wrapped paragraph now align against that line's text instead of text on later lines, and a left tab on a later line keeps its text at its stop. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: grammar fixes for spaces before punctuation and sentence capitalization no longer split supplementary Unicode letters such as mathematical italic symbols. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: multi-paragraph headers and footers now apply paragraph space-after between paragraphs so footer lines do not overlap or sit too high. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: pressing Enter or Shift+Enter over a tracked selection that spans a line break now updates the newly created paragraph instead of the deleted one. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Equations: SVG export now escapes the equation color attribute so special characters cannot break the image. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: moving the last heading upward in the Navigation pane, sorting paragraphs, Convert Table to Text, Merge Cells, or inserting a picture into the center or right part of a header or footer no longer gives the line break, tab, or separator it adds the tracked change, comment, link, content control, field, or picture of the text next to it. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: Quick Parts no longer keep the content controls, fields, and citations of the document they came from. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: PDF export and page rendering now fill the shape outline rather than a white bounding box behind shadowed non-rectangular shapes. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Chemistry formatting: Raise Charge Digits now leaves multi-digit organic C/H ions and non-formula words alone and treats deuterium and tritium as non-metals. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: Compare Documents now accepts pending formatting revisions and nested changes before comparing so identical documents report zero differences. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: clicking inside a multi-column section now resolves to the column on the page and section clicked rather than a matching band on an earlier page. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: joining two paragraphs now keeps bookmarks from the second paragraph so cross-references to them stay intact. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: cyclic object references from the clipboard are rejected, and internal document walks guard against cycles so they cannot overflow the stack. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Equations: parsing equations with many LaTeX commands now runs in linear time instead of copying the remaining text at every backslash. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Files: reading ChemDraw text tags now checks link schemes and validates each paragraph's formatting and the line spacing before applying them, keeping the paragraphs that are valid with their bookmarks and index entries. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Copy and paste: a pasted paragraph or table border whose color isn't a real color is left out, and Word export writes only real border colors (a border color with transparency keeps its color). ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: equations and fields inside text boxes now measure, lay out, and paint on screen and in PDF export. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: rejecting a formatting change or switching to Original view now keeps content controls, fields, and citations on the text, and puts the text's language, and whether spelling and grammar are checked, back as they were before the change. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Export: shadowed outlined text in PDF and SVG export no longer disables shadows on later text on the same page. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: pressing Enter in a restarted numbered list now continues the numbering instead of restarting every new item at 1. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Files: reading Word DOCPROPERTY fields now matches only the exact Company property name instead of names starting with Company. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: grammar checks for "a" and "an" now recognize vowel-sound Greek letters and Å so phrases like "an α-amino acid" are not flagged. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Document: captions and compound numbers inside text boxes and footnotes are now numbered in their place in the document instead of being left without a number. ([#1045](https://github.com/nathanohare/Chemweave/pull/1045))
- Energy Diagram: pasting a line such as "A1,5" (a name, a comma, an energy) now fills the name and the energy instead of putting the whole line in one cell. ([#1059](https://github.com/nathanohare/Chemweave/pull/1059))
- Settings: Replaced coarse ±1.0 spinners with precision step intervals and −/+ buttons, rounded Drawing Style font sizes to one decimal place, fixed clipped preview structures and added the Results gap callout, kept the Newman font menu opening downward, and improved Keyboard Shortcuts contrast across themes.
- Files: a Word comment added with no text selected (a comment on a point) is no longer lost when a .docx file is opened: it goes on the character next to the point, or for an empty paragraph on the nearest text, table or text box (with a note). Saving to Word puts it back as a point beside that character; a point at a line's end or in an empty paragraph is saved beside the text it went on. ([#1058](https://github.com/nathanohare/Chemweave/pull/1058))
- Canvas: energies a quantum chemistry program prints with an exponent (Gaussian's AM1, PM6 and PM7 jobs print their energy as -0.95E-01, sometimes with D or a lower-case letter) are read with the exponent in energy diagrams, for Gaussian's and ORCA's energy lines alike, and a number too big to be an energy is not read as one. ([#1058](https://github.com/nathanohare/Chemweave/pull/1058))
- Files: PowerPoint files saved as Strict Open XML open with their font sizes, line and paragraph spacing, subscripts, gradients, picture crops, brightness and transparency, reflections and tiled backgrounds right, instead of losing them; Word Strict files' picture crops and picture settings too. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Files: a PowerPoint file whose slide master has a picture can no longer fail to open as "not readable XML" while its Title Slide layout is looked for. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Slides: a hidden chart or Slide Zoom stays hidden after a save, and keeps the name it was given in the Selection Pane. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Files: a chart's data no longer overwrites an embedded Excel worksheet in the same PowerPoint or Word file when it is saved. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Design: text boxes and a table's title and footnotes come back as text boxes when a saved file is reopened, not as plain shapes. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Slides: a PowerPoint template's layout artwork is kept when a slide using that layout has Unlock Layout Items. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Slides: structures saved as ChemDraw objects from a reopened file get their preview again, so Edit works in PowerPoint. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Slides: a structure in a group turned or flipped in PowerPoint is saved turned as PowerPoint showed it, not with its old upright picture. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Files: a PowerPoint table from a program that writes merged cells as "true" opens with them merged. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Slides: a structure pasted into PowerPoint as a picture comes in turned and flipped as PowerPoint shows it, with its enhanced-stereo groups numbered clear of the slide's others. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Slides: When you open a PowerPoint file, structures pasted into it from Chemweave and ChemDraw objects keep their stereochemistry groups apart from the structures saved with the slide, whatever their order on the slide. ([#1051](https://github.com/nathanohare/Chemweave/pull/1051))
- Spreadsheet: Text to Columns, PivotTables, and Data Analysis tools no longer wrap past the last column (XFD) into the next row. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: refreshing a query table keeps hand-added column headers accurate when columns shift position and renames real duplicates reliably. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: Remove Duplicates and Advanced Filter distinguish case-sensitive ion, bracketed complex, and hydrate formulas such as CO+ vs Co+ and CoCl2·6H2O. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: FORMULA, MW, EXACTMASS, and HRMS report an error on wildcard structures, HRMS rejects adducts that lose atoms the molecule lacks and propagates argument errors, ISOMZ rejects formulas with unsigned trailing numbers, and Hammett ΣF/ΣR ignores unsubstituted attachment sites alongside real groups. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: typing a value with the same unit into an mM, L, or g column stores a number instead of text, and COUNTIF/SUMIF criteria no longer strip units from text. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: list Data Validation with relative references, formulas such as =INDIRECT(A2), or a defined name that depends on the cell (=OFFSET(Sheet1!$H$1,ROW()-1,0,1,3)) resolves per cell across multi-cell ranges. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: formulas such as =TODAY()-A1 no longer receive a date format automatically (a date plus or minus a number of days, such as =TODAY()+30, =30+TODAY() or =TODAY()+7*2, keeps one), and DATE gives #NUM! when a negative month count takes the year below 1900 (DATE(1900,-22000,1)) instead of wrapping it into the 1900s. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: SUBTOTAL respects hidden rows, nested subtotals inside larger formulas, and text in single-cell references; IFERROR catches non-finite intermediates such as EXP(1000); and ROUND/PERCENTRANK handle very large digit counts and tied ranks accurately. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: empty text in arithmetic and in functions that want a number gives #VALUE! (=""+1, =ABS(""), =SUM("")), while an argument left empty, as in MOD(5,), NPV(0.1,100,,200) or SUBTOTAL(9,A1,,A2), still counts as 0. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: a value left empty in IF, CHOOSE, IFERROR, IFNA, IFS, SWITCH or LET (IF(A1,,1), CHOOSE(1,,5)) gives 0, as in Excel. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: very large numbers and formats with many decimal places format cleanly without throwing; exponential and power trendlines stay accurate for large x values such as dates; z-Test p-values and T.INV stay accurate far into the tail; and GRG Solver handles domain boundaries without falsely reporting an optimal solution. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: lookup formulas spill and round-trip cleanly with dynamic arrays, @ wraps full operands such as array constants when saved, and renaming a defined name leaves LET and LAMBDA parameters alone. ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: PivotTables showing percentages of totals, binary XMATCH/VLOOKUP lookups, and sparklines over huge ranges run faster without hanging (a sparkline reads at most 10,000 cells; a range larger than that is first cut to the cells in use). ([#1043](https://github.com/nathanohare/Chemweave/pull/1043))
- Spreadsheet: Fill ▸ Series now requires a non-empty step value and accepts date stop values such as 2026-01-31. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: typing a formula in the formula bar and clicking a cell now inserts that cell's reference instead of committing the formula. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: double-clicking the fill handle of a cell in the last column no longer fills down as far as the data in column A. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: Analysis tools, PivotTables, Text to Columns, Advanced Filter, Fitted Line in Cells, Insert Data, Isotope Pattern, Structure from Name, Insert Property Columns, Format as Table and Get Data now refuse to write past the edge of a sheet instead of wrapping into other cells. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: choosing `#N/A` (or another error code) or text starting with an apostrophe from a data validation drop-down list now keeps it as plain text. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: the structure side panel and property formulas no longer report molecular formula, molecular weight, exact mass or HRMS for structures containing wildcard (`*`) atoms, and sorting by a column of structures puts those structures last instead of using a weight for them. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: canceling the Query Editor after choosing Change Source… no longer replaces the browser's cached file for later refreshes. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: a delayed paste or Paste Special now writes into the sheet and selection where it was invoked, even if you switch sheets while the clipboard is being read. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: pasting a block the same size as a multi-cell selection now anchors at the selection's top-left cell even when the selection was dragged upward or leftward. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: pressing Ctrl+Enter with multiple cells selected now fills all selected cells even when the active cell's text was not edited; the hidden cells inside merged cells are left empty, and cells of a calculated column keep calculating. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: Copy as SMILES now outputs structures in row-by-row order and skips hidden rows and columns. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: color swatches in the spreadsheet ribbon and conditional formatting list, and dashboard backgrounds, tiles and text, now ignore color values from files that are not plain colors. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: pressing Enter or Tab inside a multi-cell selection now skips the interior cells of merged blocks instead of allowing hidden typing there. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: chart marker sizes (and related chart size fields) no longer accept negative values, and drawing a chart no longer throws an error if a negative marker size is encountered. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: PivotTable Grand Totals for Rows and Grand Totals for Columns in the Fields pane now match Excel's convention and the ribbon's Grand Totals menu. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: live conditional-formatting previews no longer alter the sheet's saved rule list, preventing AutoSave from saving temporary preview rules. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: in split panes, cell editors, notes and filter buttons now check the right and bottom bounds of each pane so they appear in the visible pane instead of off-screen. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: switching to a non-sheet tab while a filter waits for chemistry calculations no longer causes an error. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: Insert Property Columns now escapes quotes in a typed HRMS adduct so the generated formula stays valid. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: a chart series with a marker size of 0 is now saved to .xlsx with no markers, so Excel no longer shows small circles for it. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: pressing Ctrl+Enter with no edit no longer retypes the active cell, which turned 1.2 in a percent-formatted cell into 0.012 and could drop a structure card. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Spreadsheet: Sort and Remove Duplicates no longer treat the first cell of the next row as a neighbor of an empty cell in the last column. ([#1044](https://github.com/nathanohare/Chemweave/pull/1044))
- Slides: importing a PowerPoint slide with more than one paragraph-by-paragraph animation on the same text box (such as an entrance followed by an exit) keeps all of them instead of dropping the second animation. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: attached labels and captions now follow structures when a diagram re-centers them in their item boxes. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: TLC plates with decimal-comma Rf values (such as 0,45) keep each spot intact when reopened in the TLC Plate dialog instead of splitting it into two spots. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: Lock Layout Items keeps tables whose cells were edited and arrows whose style or curve was edited in place instead of deleting them. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: Lock Layout Items keeps a layout table or arrow copy that was changed on the slide (a table's cell fill, border, column width or text formatting, black fill or black text included; an arrow's color, width or head size) instead of deleting it, and still takes off an untouched arrow copy with no notch in its head after the file is saved and opened again. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: redrawing or clearing an energy diagram containing a multicenter complex (such as a cyclopentadienyl metal complex) cleanly replaces or removes the previous copy instead of duplicating it. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: resizing slides now scales and moves canvas keyframe spotlights along with the rest of the slide. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: hyperlinks and animation triggers on hidden text boxes or shapes are no longer clickable during a slide show. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: paragraph-by-paragraph animations and Morph transitions no longer clip text boxes to a narrow box during playback. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: changing Slide Size while Slide Master view is open now closes Slide Master view first so the presentation's slides are resized properly, and one Undo takes back the new size together with the master changes applied on closing. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: amending the latest slide edit now clears Redo cleanly so Redo no longer gets stuck. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: applying a drawing-style-only or layout-item lock change from the Slide Master no longer resets moved placeholders or re-adds deleted empty placeholders. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: exporting a canvas slide keyframe keeps text boxes whose text extends into the keyframe even when their starting anchor lies outside it. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: Newman and sawhorse insets on torsion energy charts now show the exact idealized dihedral angles instead of shifting them by up to 30° when the starting dihedral is not a multiple of 60°, and stand upright as a Newman projection drawn on its own does. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: torsion chart insets keep planar two-group centers at 180° instead of snapping them to 240°, and keep distorted three-group centers separated. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: molecular orbital diagrams now recognize Unicode asterisks and homonuclear antibonding symmetry labels (σ_u, π_g) as antibonding when calculating bond order and drawing orbital phases. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: step-based Gantt and timeline axes no longer draw a tick mark to the left of the plot when milestones sit on half-steps. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: swimlane, Gantt and dated-timeline items keep bold, italic, subscript and superscript formatting after the lane name or date is split off. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: the Storyboard poster template now numbers its six panels left-to-right, top-to-bottom to match its description, and the Research Group Overview template numbers its four quadrants in reading order. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: equation SVGs now escape color values, and PowerPoint equation tags validate colors before use. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: notes, handout and slide date fields now allow only valid PowerPoint date formats when writing XML. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Files: media type detection and crystal structure rendering now ignore JavaScript prototype property names when looking up file-supplied extensions, element symbols and atom labels. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Files: Word and PowerPoint files that give a picture's file type, a style name or style ID, a text or paragraph setting, an alignment, a tab stop, a preset color or an arrowhead size as a word the program uses for itself now open and save correctly instead of taking it for a known value; X-ray label positions in SI Projects and in the X-ray Structure dialog work for atom labels like that too. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: opening a canvas slide with a malformed non-array camera moves tag no longer fails. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: molecular orbital diagrams for heteronuclear pairs with neon or argon now treat the closed-shell noble gas as non-interacting (bond order 0) instead of building covalent bonds. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: sawhorse projections now treat a substituent labeled Ar as an aryl group on carbon rather than an argon atom. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Design: crystal structure C(1)-style atom labels now split uppercase SHELX labels (such as CL1) using the atom's element (CL(1) instead of C(L1)). ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: importing PowerPoint media with a percentage volume string (such as 50%) or invalid volume value no longer produces NaN volume. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: importing PowerPoint motion paths with scientific-notation coordinates (such as 1.04167E-6) no longer truncates the path at the exponent. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: paragraph-by-paragraph animations set to Start With Previous with a delay now apply that delay to every paragraph so later paragraphs do not start before the first. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Slides: importing a PowerPoint paragraph-by-paragraph animation set to Reverse Order keeps it as one animation instead of splitting it into one animation per paragraph. ([#1046](https://github.com/nathanohare/Chemweave/pull/1046))
- Canvas: a structure in a table cell is no longer deleted by a later change to the table, such as Bring to Front or drawing elsewhere, after rows or columns were inserted and deleted so the table kept its size. ([#1060](https://github.com/nathanohare/Chemweave/pull/1060))
- Command line: a record of an SD file with data fields now keeps any change that leaves its atoms and bonds as they are, such as a chiral flag or stereo groups, when saved as an SD file. A 3-D record keeps its hydrogen atoms and atom numbering, so data fields numbered by atom still match; only a changed bond loses that numbering, with a note. ([#1060](https://github.com/nathanohare/Chemweave/pull/1060))
- Files: a file Chemweave saves stays readable when a kept part's relationship or content type holds characters such as & or a quote.
- Files: a chart's label or series name in a Word or PowerPoint file that starts with = or reads as a number stays text in its data, instead of turning into a formula or a number.
- Files: a Word or PowerPoint chart whose data has no point count, or a damaged one, opens with its points instead of none or failing to open.
- Spreadsheet: a dashboard saved for Excel keeps text like 00123 as text, not the number 123.
- Spreadsheet: once every picture placed in a cell is deleted, the saved Excel file no longer carries those pictures.
- Spreadsheet: a PivotTable with the same field twice in Values is saved with a name of its own for each, as Excel needs, and opens again the same.
- Spreadsheet: ODS text cells that give their text only as a value (no paragraph) open with their text instead of empty.
- Spreadsheet: a long text cell in an old Excel (.xls) file, split across records, opens as written instead of with a stray character in it.
- Spreadsheet: a damaged .xls file with very many split records, or an .ods file with many repeated rows of styled empty cells, no longer takes very long or much memory to open; what an .ods file's limit leaves out is said.
- Spreadsheet: a damaged Excel PivotTable that names a field past its source's columns opens without that field instead of with an empty one.

### Removed

- Settings: Removed the Chain angle field and "1 pt smaller" button from Drawing Style (keeping chain angle at 120°) and removed the standalone Apps and System tab.

### Under the hood

- Clean Up works out double-bond geometry without squaring bond lengths, so structures drawn very small or very large don't run out of number range, and its crowding check looks at every pair when its grid can't hold a drawing instead of finding nothing. ([#1035](https://github.com/nathanohare/Chemweave/pull/1035))
- SI Project: isotope patterns for an adduct written with many spaces no longer keep a cache key the size of the text. ([#1040](https://github.com/nathanohare/Chemweave/pull/1040))
- New checks for common kinds of bugs: shared jobs kept to one function, a pinned test for each design decision, file readers run on damaged and huge files, and npm run precheck to run the pull request checks before pushing.

## 0.1.348 (2026-12-04)

### Fixed

- the Drawing Tools toolbox no longer shows an empty strip down the left of its tools when its title is wider than the two columns of tools; the tools now fill the box. ([#1047](https://github.com/nathanohare/Chemweave/pull/1047))

## 0.1.347 (2026-12-04)

### Added

- Command line: make figure objects without opening the window (TLC plates, gels, MO diagrams, energy diagrams, torsional energy charts, Newman projections, crystal structures from a CIF file and charts), each the same object the Insert commands make, and equations from LaTeX, kept as a picture that holds its LaTeX. AI assistants can make them too. ([#913](https://github.com/nathanohare/Chemweave/pull/913))
- Command line: set a structure's chiral flag and enhanced stereo groups (absolute, AND and OR groups on chosen atoms, numbered as in the structure's molfile; a 3-D molfile's hydrogen atoms, left out when it is laid flat, are not counted). ([#913](https://github.com/nathanohare/Chemweave/pull/913))
- Command line: save a drawing as a PowerPoint or Word file (with the same pictures, ChemDraw objects, alt text and fonts the app puts in), or as a V3000 molfile, SD file or RXN file, and read the drawings back out of PowerPoint and Word files, slide by slide. ([#913](https://github.com/nathanohare/Chemweave/pull/913))
- Command line: compare a drawing with a copy another program saved, object by object, to see which came back the same, changed, lost, added, or as something else (a TLC plate back as loose shapes); the exit code says if they differ. Reversed one-headed arrows, chart title, axis, font and series changes, moved crystal atoms, and figures resized, rotated or flipped in Word are changes. ([#913](https://github.com/nathanohare/Chemweave/pull/913))
- Command line: list a drawing's objects with their kinds and places, and write the CDXML sampler and a figure sampler into a folder for testing other programs. ([#913](https://github.com/nathanohare/Chemweave/pull/913))

### Changed

- Files: the File view now uses a single left column (New, Open, Save, Save As, Export, Print, Share and Settings, then the Edit, View, Insert, Format and Chemistry menus, and Help) with the chosen section's commands on the right, which scroll vertically without overflowing narrow windows. ([#1032](https://github.com/nathanohare/Chemweave/pull/1032))
- Menus, ribbons, dialogs, tooltips, and status messages across Canvas, Document, Presentation, Spreadsheet, Design, and SI Project use clearer, more concise standard wording and consistent American spelling. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))
- Standalone helper notes in many dialogs and Side Panel sections are now behind info ("i") tooltips beside their headings. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))
- Most ribbon buttons in Canvas, Document, Presentation, Spreadsheet, and Design drop their trailing ellipses (the SI Project ribbon keeps them), and ribbon field labels use Title Case, such as Header Rows, Column Width, Distribute Columns, and Reset Colors. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))
- Rotate Right 90° and Rotate Left 90° (Office's names) are now used everywhere, including the Edit menu, and Insert ▸ Structure from Name or SMILES has that one name in menus, ribbons, shortcuts, and Undo. Search Commands finds Rotate Left 90° for counterclockwise (or counter-clockwise) and Rotate Right 90° for clockwise. The user toolbox is named Custom Toolbox throughout. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))
- Many dialogs and notices name their action on the confirming button (such as Save, Close, Dismiss, Replace, Insert, or Keep Solution) instead of OK. The drawing bar in Document and Spreadsheet mode now finishes a structure with Apply, and its "i" tip closes when the structure is applied or canceled. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))
- Chemistry text uses IUPAC typography: italic m/z, J, R/S, E/Z, Ra/Sa, P/M, and Rf; superscript isotopes (¹H, ¹³C) and Fsp³; subscript T₁, IC₅₀, L₂, and CDCl₃; and true minus signs. Copy as SI Text in the NMR pane writes ¹H, ¹³C, and CDCl₃, and Check NMR Data reads that text back. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))
- A kept version opened from Version History is named with a US-style date, such as "Report (Dec 4, 14.05).docx"; the dot between hour and minute keeps the name valid as a Windows file name. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))
- The citation-style previews, DOI examples, and diagram timeline sample use fictional or generic examples. The Oxford and Cambridge Blue slide themes are now Academic Navy and Sage Green, and presentations saved with the old names still show their theme as in use. A custom theme keeps its own name, even one called Oxford or Cambridge Blue. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))

### Fixed

- Compound Library: importing or opening an SD file no longer lays out, or counts in its progress, 3-D records that couldn't be read. ([#1028](https://github.com/nathanohare/Chemweave/pull/1028))
- SI Project: a compound labeled with ¹⁸F, ³²P or ¹⁰B is no longer asked for a ¹⁹F, ³¹P or ¹¹B NMR spectrum, told its large couplings may be to fluorine or phosphorus, or offered ¹⁹F first when a spectrum is pasted. ([#1028](https://github.com/nathanohare/Chemweave/pull/1028))
- Canvas: the Stoichiometry Table leaves the formula and weight of a starting material, reagent or product drawn with an R group or an element list for you to type, instead of filling in its core's; a product's yield is worked out once its weight and equivalents are typed, and such a starting material is still the row the others are counted from. ([#1028](https://github.com/nathanohare/Chemweave/pull/1028))
- Canvas: lone pairs drawn as a bar (Drawn as: Bar) now work like ones drawn as two dots: curved arrows start at them, they move with their atom, and Draw Next Intermediate turns them with their structure, keeps each atom's bars or dots, and draws new lone pairs as bars when every pair in the step is a bar. ([#1029](https://github.com/nathanohare/Chemweave/pull/1029))
- SI Project: an mzML or mzXML report with many packed data arrays stops unpacking once the whole file's arrays reach 4 GB, not only when one array is too large. ([#1029](https://github.com/nathanohare/Chemweave/pull/1029))
- Canvas: Check Arrows and Draw Next Intermediate now stop with a message when a step would bond an atom of an aromatic ring (drawn with a circle or aromatic bonds) to four or more atoms, as in protonating cyclopentadienide, instead of drawing a ring that stays aromatic. Draw the starting ring with single and double bonds to go on. ([#1029](https://github.com/nathanohare/Chemweave/pull/1029))
- A pinned "i" tip now closes when the floating panel, folded toolbox or window section it belongs to closes or is hidden, instead of staying on screen. ([#1032](https://github.com/nathanohare/Chemweave/pull/1032))
- Canvas: Check NMR Data no longer reads the number of an atom label, such as C1 or H1, in a pasted peak list as a shift. ([#1039](https://github.com/nathanohare/Chemweave/pull/1039))
- Files: Chemweave recognizes 3-D structures in molfiles and SD files even when the bond count is damaged. ([#1023](https://github.com/nathanohare/Chemweave/pull/1023))
- Files: a wedged drawing with slight depth variation keeps its layout even when its bond count is damaged. ([#1023](https://github.com/nathanohare/Chemweave/pull/1023))
- Files: when a molfile's bond count isn't a whole number (for example "1.5"), the checks of whether it is 3-D, its R groups and its heavy atoms read the bond lines that follow the atoms (up to 999) instead of guessing a count from it. ([#1023](https://github.com/nathanohare/Chemweave/pull/1023))
- Files: lines that aren't bonds (an atom line with a very large coordinate, a date, negative or zero atom numbers, numbers out of their columns, or a bond to an atom the file hasn't got) are no longer read as bonds when checking whether a molfile is 3-D or how large it is. ([#1023](https://github.com/nathanohare/Chemweave/pull/1023))

### Under the hood

- Chemistry: the molfile readers for generic atoms, NMR heavy atoms, axial chirality, label expansion, stereo labels and 3-D detection read only the atom and bond lines a file has, however many its counts line claims, and stereo labels find a V3000 bond's atoms by their IDs, which may skip numbers. ([#1023](https://github.com/nathanohare/Chemweave/pull/1023))
- Canvas: Map Atoms is faster on reaction steps with many unmatched atom labels or isotopes, or with many different group labels attached through the same element. ([#1026](https://github.com/nathanohare/Chemweave/pull/1026))

## 0.1.341 (2026-12-04)

### Added

- Canvas: save Lab Calculator results to a calculation history to copy or print together. ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))
- Canvas: setup and edit windows for MO and d-orbital splitting diagrams with nine coordination geometries, textbook complex presets, d-electron warnings, and a floating quick-controls card. ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))
- Canvas: redesigned Energy Diagram into an interactive studio with draggable energy levels and Max ΔG‡ / Overall ΔG spans (both in the studio and on the canvas), ghost + state insertion, independent axis label toggles, a collapsible bulk table, and a simplified bulk-table mini-pane with a gear settings flyout. ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))
- Design & Slides: redesigned Diagram into a studio with category and theme pills, attached structure thumbnails in the outline and live preview, hierarchy-aware indent controls, a focused two-column Edit Diagram view, and a live outline mini-pane (removed from Canvas mode). ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))
- Canvas: new diagrams and cycles follow the pointer as a zoom-synced preview to click into place, and Newman and Sawhorse projections render carbonyl double bonds and CIP (R)/(S) stereocenter labels. ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))

### Changed

- Canvas: the Lab Calculator is now a floating pane with Guided, Two-column, and Compact views, live structure sync with Freeze, structure hover tooltips, and translucent idle fade. ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))
- Canvas: reorganized Insert ▸ Diagrams into categorized two-column thumbnail cards and moved single-atom Orbital… and Transition State Brackets into Insert ▸ Mechanism. ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))
- Canvas: unified Smart Schemes and catalytic cycles with headless tangential incoming arrows, per-step reagent arrow toggles, physical scheme sizing (px, mm, in), full step names by default, collapsible step cards with drag drop-line indicators, split-button add actions, mini-canvas structure drawing, ungroup confirmation, and a two-column catalytic cycle studio. ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))

### Fixed

- Files: opening a ChemDraw file or a molfile whose contracted label has the same name as an abbreviation you defined no longer replaces your abbreviation or reads the label as yours; the file's group stays on its own labels, and a ChemDraw file notes when the two differ (not for the same group in another atom order). ([#979](https://github.com/nathanohare/Chemweave/pull/979))
- Files: a group abbreviated in a molfile, SD, reaction, Ketcher or Marvin file stays drawn out unless it has the abbreviation's atoms, bonds, attachment, charges and isotopes, and such files with very large or deeply nested groups open quickly. ([#979](https://github.com/nathanohare/Chemweave/pull/979))
- Files: a ChemDraw file with many large compressed pictures no longer unpacks all of them; past 128 MB in all, the rest are left out without being unpacked (or shown from an uncompressed copy the file keeps), with a note that counts them. ([#979](https://github.com/nathanohare/Chemweave/pull/979))
- Files: opening a PDF exported with its drawing gives only a drawing the PDF still lists as attached (in its attachments, a page's attachment or its associated files) when its cross-reference data can be read, so one removed in a later save no longer comes back. ([#979](https://github.com/nathanohare/Chemweave/pull/979))
- Files: a contracted group in a Marvin file whose label can't be read as atoms is drawn out as its atoms instead of left as a label; a group joined at two points stays a label. ([#979](https://github.com/nathanohare/Chemweave/pull/979))
- Files: an unlabeled group in a molfile, SD, reaction, Ketcher or Marvin file no longer contracts into a same-named abbreviation that has a carbon-13 or other isotope, and one with an isotope on another atom stays drawn out. ([#979](https://github.com/nathanohare/Chemweave/pull/979))
- Canvas: Ring Flip, Flipped Chair and Tab on a chair that was turned on the page now always put its axial groups equatorial and its equatorial groups axial; at some turns (about 60° to 105°, 150° to 225° and 300° to 315°) they drew the same conformer again. ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Catalytic cycles: a loop joined to another by a shared stretch of two species is no longer drawn many times too large when the shared step needs more room than the straight line between them. ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Canvas: Clean Up Structure no longer stalls for a minute or more on a large chain that curls round on itself (600 atoms now takes a few seconds). ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Canvas: fusing a ring onto a chair drawn in 3-D no longer takes an exocyclic =CH2 into the new ring. ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Canvas: redrawing a ring as a chair or boat, and Ring Flip, are refused for a ring with a variable attachment over it, as they are for a ring bonded to a metal through its middle, instead of redrawing the ring under it. ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Canvas: Clean Up Structure puts a variable attachment's group just outside its ring, on the side the attachment is drawn, instead of leaving it about two bonds away. ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Catalytic cycles: a species box large enough to cover a whole arc of the loop no longer lets the other species be drawn inside it. ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Catalytic cycles: Insert Catalytic Cycle with selected structures moves their compound numbers with them and makes them part of the new scheme, so they move with it, instead of leaving them where the structures were. ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Canvas: Clean Up Structure's layout choices no longer drop a flipped layout that differs only by which end carries a label, a charge, an isotope, a radical, an attachment point's number or another mark drawn on an atom. ([#964](https://github.com/nathanohare/Chemweave/pull/964))
- Knowledge Base: Physical Constants shows a vapor pressure below 0.001 mmHg in powers of ten with raised digits (9.8 × 10⁻¹¹) instead of 0, sorts it by its size and pastes it into a sheet as a number. ([#958](https://github.com/nathanohare/Chemweave/pull/958))
- Canvas: File ▸ Import ▸ Import Structures from Picture and Paste Picture as Structure read SVG and EMF (Windows metafile) pictures, as Make Editable does, in the browser and the desktop app; a metafile that can't be drawn gets a message saying so. ([#958](https://github.com/nathanohare/Chemweave/pull/958))
- Canvas: Import Structures from Picture reads a selected picture flipped or rotated the way it is shown, so a picture flipped with Rotate ▸ Flip Horizontal no longer gives the mirror-image structure. ([#958](https://github.com/nathanohare/Chemweave/pull/958))
- Canvas: Flip Horizontal keeps rotated captions (including Energy Diagram Y-axis labels) centered. ([#1019](https://github.com/nathanohare/Chemweave/pull/1019))
- Canvas: an aryl iodine(III) or iodine(V) compound written as one label (PhICl2, PhIF2, PhIFCl, PhIO, PhIO2, PhI(OAc)2, PhI(OH)2, ArI(OAc)2), on its own or on a structure, now has its Cl, F, O or acetate groups on the iodine; before, they were put on the phenyl carbon, joined O to O, or left unbonded. ([#970](https://github.com/nathanohare/Chemweave/pull/970))
- Canvas: an ICl2, IF2, I(OAc)2 or IO2 label on a structure now joins it by the iodine with both groups on the iodine, and ClO4, ClO3, BrO3, IO4 or IO3 on a structure joins it by one O, as OClO3 does; before, a Cl was left unbonded or the oxygens were joined in a chain. ([#970](https://github.com/nathanohare/Chemweave/pull/970))
- Canvas: a pyrrole, indole, imidazole, purine or other ring drawn with aromatic bonds and no label on its N now shows the H on its pyrrole-type N, and on the N next to a C=O in guanine, xanthine or a pyridone; Show/Hide Explicit Hydrogens adds it. The pyridine-type N of pyridine, imidazole, pyrazole, triazoles, tetrazole, oxazole and thiazole still gets none, and a typed NH still wins. ([#970](https://github.com/nathanohare/Chemweave/pull/970))
- Analysis: a pyrrole, imidazole, indole, guanine or other such ring drawn with aromatic bonds now gets its formula and mass, and a molfile written from it, or Kekulize, puts the NH on the same N the drawing shows; before, the chemistry engine couldn't read it. ([#970](https://github.com/nathanohare/Chemweave/pull/970))
- Canvas: a halogen repeated in brackets after an atom, as in N(Cl)2 or PhI(Cl)2, now bonds each halogen to that atom instead of joining the halogens in a chain. ([#970](https://github.com/nathanohare/Chemweave/pull/970))
- Canvas: Draw Next Intermediate keeps a circled charge its full size when its structure is turned to make the new bond. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Canvas: the curved-arrow checks count the electrons of a nitrogen in an aromatic ring right (one lone pair on a pyridine nitrogen, none on a pyridinium or pyridine N-oxide nitrogen), so arrows that would give it more than an octet are caught. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Canvas: a charged carbon in a cyclopentadienide or tropylium ring drawn with a circle keeps its hydrogen, and the curved-arrow checks count its electrons and those of tellurium in an aromatic ring right. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Canvas: the curved-arrow checks see that a hydrogen drawn on its own is H₂, so an arrow can't give it a second bond. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Canvas: a curved arrow from a lone pair starts just outside its dots whichever way round the lone pair was drawn. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Canvas: a lone pair drawn near a point of attachment or a multicenter point belongs to the atom next to it. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Canvas: a charge sign drawn beside a point of attachment belongs to the atom next to it, so Contract Label takes it away with the atom's charge. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Text read as chemistry: a charge written after a space or a ^ following a formula with brackets, such as B(C₆F₅)₄ −, is read. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Text read as chemistry: NaTFA and other trifluoroacetate salts are read as the salt (sodium trifluoroacetate), not as a plain formula. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Files: an RXN file with a negative count of reactants, products or agents, or missing a molecule it counts, is no longer read as a smaller reaction, whether opened or pasted. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Settings: the scheme previews follow the distances set for how far a starting material or product can be from its arrow. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Arrange Scheme: in a snake with only one step in a row, a tall structure stays clear of the conditions under the row above. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Arrange Scheme: an arrow down the page that was drawn backwards keeps its conditions on the side they were on. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Smart Schemes: Remove Loop takes out a loop that has no species of its own left (its one step back) instead of doing nothing, and keeps a caption another step still uses. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Schemes: a row of a wrapped scheme goes on from the row above when the step above names its product by another atom of the structure. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Smart Schemes: a species with no steps is no longer taken as a branching scheme's main route. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Smart Schemes: the + buttons on the steps two loops share sit on the curved arrows, not beside them. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Smart Schemes: clearing a scheme's own text size goes back to the scheme text size set in Settings, and the Results line to its own Results size. ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Smart Schemes: a text size or line width of 0 in a scheme's format (typed, or from a saved file or the clipboard) is not used; the drawing style's is (for the line, the reaction-arrow width). ([#978](https://github.com/nathanohare/Chemweave/pull/978))
- Smart Schemes: clearing a step's conditions, or making them a placeholder, keeps a caption another step also uses. ([#978](https://github.com/nathanohare/Chemweave/pull/978))

### Under the hood

- the automatic checks on each proposed change run the app's tests in four parts of about equal length instead of two uneven halves, and time start-up beside the other speed checks, so they finish several minutes sooner. ([#1037](https://github.com/nathanohare/Chemweave/pull/1037))

## 0.1.340 (2026-12-04)

### Added

- Analysis panel and spreadsheets: the adduct lists include [M−Cl]⁺, [M−Br]⁺, [M−I]⁺, [M−BF₄]⁺, [M−PF₆]⁺, [M−OTf]⁺, [M−OTs]⁺ and [M−NTf₂]⁺. ([#1017](https://github.com/nathanohare/Chemweave/pull/1017))
- Copy and paste: pasting a structure whose compound label (such as **1**) a different compound in the drawing already has says so, and the paste can be cancelled; the same compound with the same label pastes without a question. ([#984](https://github.com/nathanohare/Chemweave/pull/984))
- SI Project: a field one compound doesn't need, such as HRMS for a known compound, can be removed from that compound's page alone (its ⊖ button, or Insert ▸ Remove Field…). It is left out of the SI, the completeness counts and the warnings, Apply Default Fields leaves it off, and what was typed in it is kept to add back from the page's Removed line. ([#1015](https://github.com/nathanohare/Chemweave/pull/1015))
- SI: the Adduct list has [M−Cl]⁺, [M−Br]⁺, [M−I]⁺, [M−BF₄]⁺, [M−PF₆]⁺, [M−OTf]⁺, [M−OTs]⁺ and [M−NTf₂]⁺, and typed adducts read OTf, OTs, OMs, NTf2, OAc, TFA, BArF and BPh4. A counter-ion drawn in parts (BF₄⁻ as BF₃ and F⁻) counts as one. ([#1016](https://github.com/nathanohare/Chemweave/pull/1016))
- SI: a salt still on [M+H]⁺ is offered the adduct that names its counter-ion (Use [M−Br]⁺, [M−2Br]²⁺, [M−Na]⁻…); it is never changed by itself. ([#1016](https://github.com/nathanohare/Chemweave/pull/1016))
- SI: Project Settings ▸ Output ▸ HRMS formula prints the formula after "calcd for" plain (the default), with its charge or in brackets ([C₁₂H₁₂N]⁺). ([#1016](https://github.com/nathanohare/Chemweave/pull/1016))
- SI: warnings when a structure's charges don't add up to zero, when an adduct names a counter-ion that isn't drawn, and when a typed cation formula is combined with a counter-ion loss such as [M−Br]⁺ (with what to do). ([#1016](https://github.com/nathanohare/Chemweave/pull/1016))

### Changed

- Spreadsheet and Compound Library: opening or importing an SD file with 50 or more 3-D structures shows how many have been laid out so far. ([#1012](https://github.com/nathanohare/Chemweave/pull/1012))
- Help: Files says that an SD file opened as a Spreadsheet saves unchanged structures with their 3-D coordinates. ([#939](https://github.com/nathanohare/Chemweave/pull/939))
- Copy and paste: closing the "Stereo Group Already Used" question with Esc cancels the paste, and the question has a Cancel button. ([#984](https://github.com/nathanohare/Chemweave/pull/984))
- SI Project: a field removed from a compound's page is now ignored everywhere else too: general procedure and reference uses, Dashboard columns and flag counts, the Canvas SI card, import of spectra and naming. Restoring a removed field's file from the Trash puts the field back. ([#1018](https://github.com/nathanohare/Chemweave/pull/1018))

### Fixed

- Spreadsheet: a duration format with words between the hours and minutes, such as h"h "mm"m", shows minutes instead of the month. ([#930](https://github.com/nathanohare/Chemweave/pull/930))
- Spreadsheet: a print area of whole columns or rows from an Excel file prints only as far as the sheet is in use, not over a million blank rows. ([#930](https://github.com/nathanohare/Chemweave/pull/930))
- Slides: a PowerPoint file can no longer make Chemweave spend a long time expanding a huge list of structure ids written in a tiny file. ([#1008](https://github.com/nathanohare/Chemweave/pull/1008))
- Slides: two structures that look alike but were saved with different pictures no longer end up sharing one picture when the deck is saved again. ([#1008](https://github.com/nathanohare/Chemweave/pull/1008))
- Files: a PDF no longer brings back a drawing attached to it after a later save removed the attachment. ([#1008](https://github.com/nathanohare/Chemweave/pull/1008))
- Files: a drawing kept uncompressed inside a PNG or PDF is held to the same 32 MiB limit as a compressed one. ([#1008](https://github.com/nathanohare/Chemweave/pull/1008))
- Copy and paste: an SVG with an XML comment before its first element is recognized again, when pasted as text and when opened. ([#1008](https://github.com/nathanohare/Chemweave/pull/1008))
- Files: a molfile whose title line starts with GIF8 opens as a structure instead of being taken for a GIF picture. ([#1008](https://github.com/nathanohare/Chemweave/pull/1008))
- SI Project: a spectrum file named like SI13C.pdf is read as a 13C spectrum, not a 1H one ("SI" before the nucleus no longer reads as sulfur and iodine). ([#1013](https://github.com/nathanohare/Chemweave/pull/1013))
- Canvas: pasting the text of an SD file with several structures pastes them all side by side (up to 100, saying how to get the rest and how many records could not be read), not only the first. ([#1010](https://github.com/nathanohare/Chemweave/pull/1010))
- NMR: two groups of hydrogens that differ only in a nearby isotope label (the two CH₂ of FCH₂CH₂¹⁸F) now get rows and multiplets of their own, so each gets its own couplings whatever order the atoms were drawn in. ([#1010](https://github.com/nathanohare/Chemweave/pull/1010))
- Slides: Lock Layout Items no longer takes off an atom a slide changed to another isotope, charge or radical, taking it for the layout's copy. ([#1011](https://github.com/nathanohare/Chemweave/pull/1011))
- Slides: Morph no longer pairs two structures that differ only in an isotope, charge or radical as the same structure. ([#1011](https://github.com/nathanohare/Chemweave/pull/1011))
- Canvas: a structure with an element list such as [Cl, Br, I] shows no masses in the Analysis panel, since it stands for several compounds, and the panel points to Expand Generic Structure… instead of R-Group Table…. ([#1011](https://github.com/nathanohare/Chemweave/pull/1011))
- Compound Library: Import SD File… shows in one message how many compounds it added, which records it skipped and which 3-D structures couldn't be laid out flat; before, each note replaced the one before it, and a skipped 3-D record was counted in both notes. ([#1012](https://github.com/nathanohare/Chemweave/pull/1012))
- Canvas: raising or lowering letters in a label of an opened ChemDraw file (a superscript or subscript made by hand) is now saved back into the file. Bold, italic and underline set on single characters of a label, and a new label color, are saved too, and the label's own fonts, sizes and colors in the file stay as they were. ([#1003](https://github.com/nathanohare/Chemweave/pull/1003))
- Canvas: a label with every character raised or lowered no longer gets a broken box when saved, and a label typed to run left keeps its raised or lowered characters on the right letters. ([#1003](https://github.com/nathanohare/Chemweave/pull/1003))
- Word documents: a singlet carbene in a structure saved by Chemweave, including an N-heterocyclic carbene drawn with aromatic bonds, is read back as a singlet instead of losing its spin state (Chem4Word drops the hydrogen count when it saves the structure again, so one it saved cannot be told apart). ([#1006](https://github.com/nathanohare/Chemweave/pull/1006))
- Word documents: reading and rewriting a Chem4Word structure with a very large molecule no longer slows down sharply as the molecule grows. ([#1006](https://github.com/nathanohare/Chemweave/pull/1006))
- Files: opening a CML file (Marvin or plain CML) reads a singlet carbene marked with spin multiplicity 1 as a singlet, and an ordinary atom with that mark stays ordinary. ([#1006](https://github.com/nathanohare/Chemweave/pull/1006))
- Command line: an SD record with data fields is written back with its hydrogen atoms kept and its atoms in the record's own order, so fields numbered by atom (partial charges and the like) still match the right atoms. Where that can't be done, a note says atom-numbered fields may no longer match. Pictures and other formats are unchanged. ([#1006](https://github.com/nathanohare/Chemweave/pull/1006))
- Opening files: Opening or dropping a pipe, a device or a folder in place of a file no longer hangs the app or shows the system's own error. Anything that isn't an ordinary file is skipped with a plain message, on every platform, and files over 2 GB are refused instead of read. ([#1001](https://github.com/nathanohare/Chemweave/pull/1001))
- SI Project on Linux: Files dropped on a compound's report box, its stored files, Manuscript Check or an attachment now go there, as on Windows and macOS. The box under the pointer lights up, a file too large for it is refused unread, and a dropped folder or unreadable file is named in the box's message. ([#1001](https://github.com/nathanohare/Chemweave/pull/1001))
- Linux app: A drawing, presentation, spreadsheet or document dropped on the window now opens as if picked with File ▸ Open: Save writes back to it, it is added to Recent Files, and dropping it again goes to its tab. SI project and workspace files dropped on the window now open instead of being refused, and when several dropped files can't be opened, one message names them all. ([#1001](https://github.com/nathanohare/Chemweave/pull/1001))
- SI Project: Saving a project file no longer deletes the temporary file of another save running at the same moment. ([#1001](https://github.com/nathanohare/Chemweave/pull/1001))
- SI Project: A project file saved at the top of its own project folder, under any name, or in one of its folders under its own name, is no longer packed into the next save, where it made the file grow with every save. ([#1001](https://github.com/nathanohare/Chemweave/pull/1001))
- Structure reader on Windows: Loading the faster built-in reader no longer changes where the whole app looks for its libraries while it loads. ([#1001](https://github.com/nathanohare/Chemweave/pull/1001))
- Recent Files: An entry whose file can't be opened just now (it is now a folder, or too large) shows why and stays on the list; only a file that is really gone comes off it. ([#1001](https://github.com/nathanohare/Chemweave/pull/1001))
- Canvas: Insert Row Above, Insert Column Left and deleting a row or column in a drawing table no longer move a structure out of its cell into the new blank row or column; it stays with its own cell, and a structure in a deleted row or column is deleted with it (one Undo brings both back). ([#999](https://github.com/nathanohare/Chemweave/pull/999))
- Canvas: a table or curve saved to a ChemDraw file stays in the group it was in and keeps its place in front of or behind other objects, including after you edit its text and save again. ([#999](https://github.com/nathanohare/Chemweave/pull/999))
- Canvas: a closed curve from a ChemDraw file opens closed, even when the file marks it only as Closed. ([#999](https://github.com/nathanohare/Chemweave/pull/999))
- Canvas: a cell joined across rows and columns in a table no longer has a line through it when saved to a ChemDraw file or PowerPoint, and the heading rule no longer runs through a cell merged across it. ([#999](https://github.com/nathanohare/Chemweave/pull/999))
- Canvas: attached descriptors are worked out again when a structure changes into an isomer with the same atoms and bonds (o-xylene into m-xylene), when a dative bond is turned round, or when a repeat bracket is moved onto other atoms. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Canvas: a 3-D rotation that has to draw a stereocenter's hydrogen, wedged, is no longer taken back as if it had changed the stereochemistry. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Canvas: a circled + or − (or a radical cation or anion sign) clicked on an atom that already has a charge now shows the new charge as the + and − keys do: one sign for a charge of one, the charge in the label for more, and no sign for none, and the sign of an atom beside it stays. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Canvas: deleting a radical cation or anion sign that an earlier version left on an atom it had made neutral (or −2 made −1) takes the radical away and gives the atom its charge back. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Canvas: the previews of Newman projections, torsional energy charts, energy diagrams, TLC plates and the Smart Scheme gallery's cycles, and the MO diagram's Fit Width, are no longer laid out with the label sizes of the drawing's own atoms. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Canvas: the arrows of MO diagrams, torsional energy charts, TLC plates, Newman projections and SmartArt-style diagrams are no longer taken for reaction steps by Clean Up Reaction, Arrange Scheme, the reaction tools or CDXML files, and no longer show text guides. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Canvas: a mechanism arrow drawn with a swing of the pointer bends to the side swung out to, not the other side. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Canvas: dragging an atom no longer joins it to a multicenter point or a point of attachment, nor joins an atom that only moves along with a picked frame to another atom. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Canvas: the . key on a ring atom puts a point of attachment on a new bond out from it and selects it, as Attachment Point does, and does nothing on a multicenter point. ([#987](https://github.com/nathanohare/Chemweave/pull/987))
- Exports: the drawing kept inside a picture file (Export Picture, Export PDF, Copy as SVG, Batch Convert, and the picture in a copy for Word or a Slides file) now holds only what the picture shows, so hidden notes, shapes and diagram labels are left out. The drawing you edit again (Ctrl+C, Word objects, Slides files, SI table cells) still keeps them. ([#1002](https://github.com/nathanohare/Chemweave/pull/1002))
- Export Picture and Export PDF: the drawing and picture are taken before the Save As window opens, and a PNG or TIFF is painted after it from that copy, so switching tabs while it is open no longer saves another tab's drawing. ([#1002](https://github.com/nathanohare/Chemweave/pull/1002))
- Export PDF: a drawing with a cropped picture no longer keeps the drawing inside the PDF, as for the other pictures, so the cropped-away part is not in the file. ([#1002](https://github.com/nathanohare/Chemweave/pull/1002))
- Copy and paste: pasting a picture with its drawing inside offers Insert as Picture, which takes back exactly the paste and places the picture where the drawing went. ([#1002](https://github.com/nathanohare/Chemweave/pull/1002))
- Analysis panel and spreadsheets: HRMS adducts that take away a salt's counter-anion by its usual name, such as [M−OTf]⁺, [M−OTs]⁺, [M−OMs]⁺, [M−NTf₂]⁺, [M−AcO]⁺, [M−TFA]⁺ and [M−SbF₆]⁺, are now read with the right mass (they said "not a formula Chemweave can weigh", or read AcO as actinium and TFA as the acid), and any counter-anion loss is +1 when its charge isn't written. ([#1017](https://github.com/nathanohare/Chemweave/pull/1017))
- Spreadsheet: Insert ▸ Isotope Pattern and the ISOMZ and ISOABUND functions now say that a structure with a wildcard atom (such as *CC) has no isotope pattern, instead of giving numbers as if the wildcard were not there. ([#1009](https://github.com/nathanohare/Chemweave/pull/1009))
- Analysis panel: a structure with a wildcard atom (such as *CC) no longer shows an ion m/z, isotope pattern or elemental analysis. ([#1009](https://github.com/nathanohare/Chemweave/pull/1009))
- Spreadsheet: when the chemistry engine fails to load or stops for good, Insert ▸ Isotope Pattern says so at once instead of waiting forever, and a slow engine is still waited for. If the engine starts after all, the results are calculated again. ([#1009](https://github.com/nathanohare/Chemweave/pull/1009))
- Spreadsheet: with a failed chemistry engine, Sort, Copy SMILES and Keep Values say why and change nothing, and saving as CSV, SD or Excel refuses instead of writing empty or error values where chemistry results should be. ([#1009](https://github.com/nathanohare/Chemweave/pull/1009))
- Spreadsheet: a formula or SMILES typed into Insert ▸ Isotope Pattern is kept in the table's Compound cell (a typed SMILES now shows as the SMILES itself there), and the peaks follow that cell when you edit it. ([#1009](https://github.com/nathanohare/Chemweave/pull/1009))
- Canvas: the R-Group Table no longer sends compounds with an empty or open-ended group to the chemistry engine to be analyzed; they show ? as before. ([#1009](https://github.com/nathanohare/Chemweave/pull/1009))
- Slides: Lock Layout Items keeps the whole structure when you edit an atom, bond, attachment point, stereo group or map number on the slide, or delete part of it. ([#1011](https://github.com/nathanohare/Chemweave/pull/1011))
- Analysis: Polymers with element lists or R groups show why their masses are unavailable, and Find CAS RN and Look Up on PubChem say why there is no one compound to look up. ([#1011](https://github.com/nathanohare/Chemweave/pull/1011))
- Analysis: Attach Descriptors no longer adds an empty caption, and an attached caption keeps its text, when a structure has only a formula to show and Formula is turned off. ([#1011](https://github.com/nathanohare/Chemweave/pull/1011))
- Canvas: Map Atoms no longer pairs different group labels (such as Ph and Boc) with each other, or a group label (Ph or C₆H₅) with a skeleton carbon while the atom it stands for is drawn there. ([#926](https://github.com/nathanohare/Chemweave/pull/926))
- Canvas: Map Atoms pairs a group label with another way of writing it (TMS and SiMe₃), with its drawn-out form, and a label written with its own atom (OMe, N3, CN) with that atom drawn plainly. ([#926](https://github.com/nathanohare/Chemweave/pull/926))
- Canvas: Map Atoms no longer pairs a deuterium written as D with a hydrogen, or an isotope written in the label (18OH) with an unlabeled atom, and no longer reads a label such as Py as the element its first letters spell. ([#926](https://github.com/nathanohare/Chemweave/pull/926))
- Canvas: Animate Reaction no longer turns an isotope-labeled atom (¹⁸O, or deuterium written as D) into an unlabeled one, and no longer turns a molecule end for end to avoid doing so. ([#926](https://github.com/nathanohare/Chemweave/pull/926))
- Canvas: Map Atoms keeps the pairs chosen by hand in its pairing editor, pairs a group label in the product (Ph) with the drawn ring carbon it came from, benzophenone's second phenyl included, and no longer gives a group's number to another group drawn in its place (Boc and an isopropyl, C₆H₅ and C₂H₅), while C₆H₅ still pairs with C₆H₄NO₂. ([#926](https://github.com/nathanohare/Chemweave/pull/926))
- Canvas: Map Atoms tells apart groups that differ only in their bonds or isotopes (Ph and Cy, allyl and propyl, CD₃ and CH₃), reads a contracted label by the group it keeps and a nickname as it is now, counts written as subscripts (SiMe₃) and isotopes in labels it can't read, gives a written group label (MeO₂C) the drawn atom it came from, and reads very long labels quickly. ([#926](https://github.com/nathanohare/Chemweave/pull/926))
- Canvas: Animate Reaction no longer turns an isotope in a group label (¹⁸OMe) into a plain one, nor lands an ¹⁸O on a plain oxygen when a group turns about a bond. ([#926](https://github.com/nathanohare/Chemweave/pull/926))
- Analysis: the pKa estimate no longer treats an azide, azo, isocyanate, nitroso, diazonium or benzylideneamino nitrogen on a ring as an amino group, which moved the estimate several units the wrong way; each now has its own published Hammett constant, and a group with none gets no ring estimate. ([#960](https://github.com/nathanohare/Chemweave/pull/960))
- Substructure search: a structure searched for with an N–H ring nitrogen, a charged NH3⁺ or a drawn stereocenter now finds the same structure with other groups on those atoms (indole now finds N-methylindole). ([#960](https://github.com/nathanohare/Chemweave/pull/960))
- NMR: the predicted table and spectrum no longer give a terminal =CH2 both the cis and the trans coupling, since each of its two protons has only one of them; at one shift the table lists it as a multiplet, and split in two rows each proton has its own coupling. ([#960](https://github.com/nathanohare/Chemweave/pull/960))
- Energy Diagram: the level of theory read from a Gaussian output no longer takes an IOp(…) option for the method and basis, and now names composite methods (CBS-QB3, G4) and methods with options in brackets, such as CCSD(T,MaxCyc=100). ([#960](https://github.com/nathanohare/Chemweave/pull/960))
- Analysis: the boiling and melting point estimates no longer count N(OH)2 or nitric acid as a nitro group, an OH on nitrogen as an alcohol, or give a halogen group to a hypervalent iodine or a halogen not bonded to carbon. ([#960](https://github.com/nathanohare/Chemweave/pull/960))
- Analysis: the pKa estimate for an acid on a cyclopropane ring no longer counts the acid group itself a second time by walking round the ring. ([#960](https://github.com/nathanohare/Chemweave/pull/960))
- NMR and SI Project: Check Data and the SI checks read the number of hydrogens of a peak written with an assignment label, such as (m, C3H, 1H), as 1H, not 3. ([#960](https://github.com/nathanohare/Chemweave/pull/960))
- Energy Diagram: a Gaussian G3MP2B3, CBS-4O or CBS-LQ log gives its composite energies, not the lower-level SCF and thermal ones, and a composite method is named when the route separates its keywords with commas, as in G4,NoSymm. ([#960](https://github.com/nathanohare/Chemweave/pull/960))
- Document: BMP and WebP pictures in an OpenDocument text (.odt) file are opened and saved instead of being left out, and a WebP picture is saved as a PNG where it can be, so other programs show it. ([#995](https://github.com/nathanohare/Chemweave/pull/995))
- Document: a table's title and notes are saved to an OpenDocument text (.odt) file, above and below the table, and come back as the title and notes when it is opened. ([#995](https://github.com/nathanohare/Chemweave/pull/995))
- Document: numbered lists in an OpenDocument text (.odt) file keep where their numbering starts again or goes on, including an item with its own start number (0 too), a list that carries on from an earlier one, lists that follow each other, and a list that starts at a number other than 1; numbered lists in table cells and footnotes are saved as lists. ([#995](https://github.com/nathanohare/Chemweave/pull/995))
- Document: page number and page count fields in the text of an OpenDocument text (.odt) file stay fields, so they show the right page instead of the number they had when the file was saved; headers and footers are not read or saved in this kind of file yet. ([#995](https://github.com/nathanohare/Chemweave/pull/995))
- Document: numbered lists in an old Word (.doc) file open as numbered lists, with their start numbers and number styles (letters and Roman numerals), instead of as bullets. ([#995](https://github.com/nathanohare/Chemweave/pull/995))
- Spreadsheet: Insert ▸ Isotope Pattern no longer reads text past the sheet's edges, such as XFE2, as a cell (it read the cell at the end of the row above), and no longer inserts a lone proton peak for C0, which has no atoms. ([#938](https://github.com/nathanohare/Chemweave/pull/938))
- Spreadsheet: Insert ▸ Isotope Pattern reads C10 as the cell when that cell's formula is still being worked out, and waits for its value, instead of reading ten carbon atoms or saying the cell has no compound. ([#938](https://github.com/nathanohare/Chemweave/pull/938))
- Analysis panel: a structure with an isotope label but no SMILES, such as a very long chain or one with a numbered repeat group, shows no isotope pattern rather than one for natural abundance, and no m/z for an ion that loses atoms, since which atoms leave can't be told. ([#938](https://github.com/nathanohare/Chemweave/pull/938))
- Analysis panel: an ion that loses the labeled atom, such as C[18OH] with [M+H-H2O]+, now gets its isotope pattern and its right m/z. ([#938](https://github.com/nathanohare/Chemweave/pull/938))
- Analysis panel: an isotope label on an aromatic tellurium, written in lowercase SMILES as c1cc[130te]c1, is read for the isotope pattern. ([#938](https://github.com/nathanohare/Chemweave/pull/938))
- Spreadsheet: HRMS() takes labeled atoms in a loss as the Analysis panel and ISOMZ do, so C[18OH] with [M+H-H2O]+ gives 15.0229, not 17.0272. ([#938](https://github.com/nathanohare/Chemweave/pull/938))
- SI Project: the HRMS check of a labeled compound whose ion loses the labeled atom, such as C[18OH] with [M+H-H2O]+, works out its m/z instead of saying the ion removes atoms the structure does not have. ([#938](https://github.com/nathanohare/Chemweave/pull/938))
- Analysis panel and Spreadsheet: a loss of H from a deuterated compound with no other H, such as D2O with [M-H]-, takes a D instead of giving no ion. ([#938](https://github.com/nathanohare/Chemweave/pull/938))
- Files: a 3-D molfile with a crossed "either" double bond now keeps the stereocenters given by its geometry when it is opened or pasted, instead of being read as a flat drawing. ([#939](https://github.com/nathanohare/Chemweave/pull/939))
- Files: a 3-D V3000 molfile whose atom lines go on to the next line, or a molfile with old Mac line endings, is now laid out flat with its stereochemistry kept, whether it is opened, pasted, typed into a cell, converted with Batch Convert or read on the command line. ([#939](https://github.com/nathanohare/Chemweave/pull/939))
- Files: laying out a 3-D molfile flat keeps hydrogens that carry an atom-map number or are deuterium or tritium, and tries the other layout when the first one fails, instead of leaving the 3-D coordinates in place; Clean Up and drawing from SMILES also skip a layout that failed. ([#939](https://github.com/nathanohare/Chemweave/pull/939))
- Files: opening the same file twice in quick succession (a molfile, an SD file, a spreadsheet, a document or a presentation) opens one tab, not two copies of the file; a molfile with a damaged counts line no longer stalls the app. ([#939](https://github.com/nathanohare/Chemweave/pull/939))
- Canvas: hiding explicit hydrogens keeps an H atom that has an atom-map number. ([#939](https://github.com/nathanohare/Chemweave/pull/939))
- SI Project: an Excel mass-spec report with one sheet too large to read is refused before any of its other sheets are unpacked. ([#940](https://github.com/nathanohare/Chemweave/pull/940))
- Spreadsheet: in Add Series, a name such as T2 or TcO2 stays the name typed when that cell is empty; a cell on another sheet (Sheet2!C10, or =Sheet2!C10 even before that sheet exists) is read as a cell, but a name such as Sample!A1 stays a name when there is no such sheet; and a cell holding a formula, or in a property column, is read as a cell even while it gives empty text. ([#940](https://github.com/nathanohare/Chemweave/pull/940))
- Spreadsheet: Insert ▸ Isotope Pattern reads TcO2 and T2 as formulas, not as cells, and says that an element with no stable isotopes has no isotope pattern. ([#940](https://github.com/nathanohare/Chemweave/pull/940))
- SI Project: Import SI reads an HRMS formula whose only numbers are isotope labels, such as [13C]O, and takes the adduct off an ion that writes its atom with a mass number, such as [2H] for the D of [M+D]+ or [23Na] for the Na of [M+Na]+. ([#940](https://github.com/nathanohare/Chemweave/pull/940))
- SI Project: when an HRMS line gives the m/z of a natural isotope peak, such as "calcd for C2H5[81Br]", Import SI gives the compound its ordinary formula and says so. The label is kept when the name or line says the compound is labeled or enriched, and when no m/z is printed; ¹⁰B and ⁶Li labels, often enriched on purpose, are kept with a note. ([#940](https://github.com/nathanohare/Chemweave/pull/940))
- Files: saving a CDX file again as CDX keeps each color exactly as it was, instead of moving a color that sits just beside a standard 8-bit shade onto that shade. ([#942](https://github.com/nathanohare/Chemweave/pull/942))
- Files: an oval type in a CDXML file with spaces before or after it (such as " Plain Dashed ") keeps its styles when saved as CDX, and "Plain" in a bond's order no longer turns an unreadable bond order into a double bond in CDX. ([#942](https://github.com/nathanohare/Chemweave/pull/942))
- Canvas: a nickname defined under a name that looks like a generic label (Ar', Het1, PG, R1) stands for its group again, so Chemistry ▸ Expand Label draws it out. ([#943](https://github.com/nathanohare/Chemweave/pull/943))
- Canvas: Delete on an atom next to another atom's radical-ion sign or circled charge deletes the atom and leaves the neighbor's sign, charge and radical as they were. ([#943](https://github.com/nathanohare/Chemweave/pull/943))
- Spreadsheet: a structure pasted into a cell, and the chart of Insert ▸ Isotope Pattern…, go on the sheet they were asked for even if another sheet is showing by the time they are ready; the chart is placed clear of that sheet's charts. ([#943](https://github.com/nathanohare/Chemweave/pull/943))
- Slides: Compare tells stereoisomers apart more surely: a stereocenter drawn as a T (two bonds in a straight line, or within a few degrees of one) and centers round a ring (cyclobutanes, decalins, 1,3,5-trimethylcyclohexane) are compared by their configuration, so the same molecule drawn another way is no change and a different diastereomer is one. ([#944](https://github.com/nathanohare/Chemweave/pull/944))
- Slides: Compare tells a metal's five or six ligands apart by which are cis and which trans: swapping two ligands, or an axial for an equatorial one, is a change; the mirror image of a complex that is its own mirror image (PF₅, mer-MA₃B₃) is not, and that of a chiral one (all-cis MA₂B₂C₂) is. ([#944](https://github.com/nathanohare/Chemweave/pull/944))
- SI Project: a spectrum file named with a compound number ending in d (11d_NOESY, 1d_13C_HSQC) is 2D NMR again, and one with 1D right before the experiment (3a_1D NOESY) is not 2D NMR. ([#944](https://github.com/nathanohare/Chemweave/pull/944))
- SI Project: spectrum file names give the right nucleus with a space before a decoupling brace (2H {1H}), with superscript mass numbers (²⁹Si{¹H}) and after a formula (CF2=CHCO2H_19F), and a compound number such as 2h or 1B no longer overrides the compound's own NMR report or reads as an impossible isotope. Names are read up to 255 characters, at once. ([#944](https://github.com/nathanohare/Chemweave/pull/944))
- Canvas: a straight highlight far from the page's origin no longer disappears, filled shapes far from it keep their direction, and an oval opened from a ChemDraw file with a negative shadow size has none. ([#944](https://github.com/nathanohare/Chemweave/pull/944))
- Predict NMR keeps equivalent atoms together in aromatic rings with isotope labels. ([#1010](https://github.com/nathanohare/Chemweave/pull/1010))
- Paste checks the stereo group of the structure being pasted when earlier SD records are skipped. ([#1010](https://github.com/nathanohare/Chemweave/pull/1010))
- Pasting a 3-D SD record preserves its stereochemistry when a data field contains molfile text. ([#1010](https://github.com/nathanohare/Chemweave/pull/1010))
- Incomplete molfile records are reported as unreadable instead of adding extra carbon atoms or dropping bonds. ([#1010](https://github.com/nathanohare/Chemweave/pull/1010))
- Predict NMR assigns fluorine and phosphorus signals only to atoms matching the predicted isotope. ([#1010](https://github.com/nathanohare/Chemweave/pull/1010))
- Slides: a slide on a second slide master in a PowerPoint file now takes that master's title and body text sizes, bullets, colors and placeholder boxes, and its equations in that master's text color, not the first master's. ([#998](https://github.com/nathanohare/Chemweave/pull/998))
- Slides: an equation in a PowerPoint table cell, in the way PowerPoint saves it, now comes in as text in the cell, with a note that it did, instead of disappearing. ([#998](https://github.com/nathanohare/Chemweave/pull/998))
- Slides: an equation in a PowerPoint title or content box that takes its place from the slide layout now comes in as an equation, not as lost text. ([#998](https://github.com/nathanohare/Chemweave/pull/998))
- Slides: a PowerPoint chart on a slide, or with a color map of its own (a dark variant), now shows its Text 1, Background 1, Text 2 and Background 2 colors as PowerPoint does, and a deck whose color map names a color that doesn't exist opens instead of failing. ([#998](https://github.com/nathanohare/Chemweave/pull/998))
- Slides: a table you named "Table 3" (or another name PowerPoint also gives its tables) keeps its name when the file is opened again. ([#998](https://github.com/nathanohare/Chemweave/pull/998))
- Slides: a comment's position written in inches or another unit ("2in") in a PowerPoint file is read where it is, not at the corner. ([#998](https://github.com/nathanohare/Chemweave/pull/998))
- Document: pictures in a Word group whose positions or sizes are written in inches or another unit ("2in") are placed where they are, not at zero. ([#998](https://github.com/nathanohare/Chemweave/pull/998))
- Document: long numbered lists in a Word file (more than 200 items in a table cell, or thousands that each start again) are numbered as Word numbers them all the way down. ([#998](https://github.com/nathanohare/Chemweave/pull/998))
- A numbered list from PowerPoint that starts at a number other than 1 (Start at) numbers on through the list, instead of starting again at every other item; a list PowerPoint starts again at 1 partway through starts again here too; and a very long numbered list opens quickly. ([#977](https://github.com/nathanohare/Chemweave/pull/977))
- Text in a PowerPoint file that happens to read like a link to a slide ("#slide=1") stays exactly as typed when the file opens. ([#977](https://github.com/nathanohare/Chemweave/pull/977))
- Bold, italic or underlined words added in the Notes pane to speaker notes that PowerPoint had formatted are saved, instead of the notes going back to PowerPoint's formatting. ([#977](https://github.com/nathanohare/Chemweave/pull/977))
- A text box from a PowerPoint file moved here is saved where it was moved to, also when the file writes the box's position in another form (such as in inches). ([#977](https://github.com/nathanohare/Chemweave/pull/977))
- An elbow connector moved, resized, flipped or rotated in PowerPoint opens as PowerPoint has it. ([#977](https://github.com/nathanohare/Chemweave/pull/977))
- Text realigned in a shape in PowerPoint (left, right, top or bottom) opens aligned that way. ([#977](https://github.com/nathanohare/Chemweave/pull/977))
- Table rows keep the height PowerPoint gives them: a row made taller or shorter in PowerPoint keeps its new height, and a table made in PowerPoint opens with each row at least as tall as it is there, as PowerPoint's row height is a minimum. A table's name and Hide in the Selection Pane are kept through PowerPoint too. ([#977](https://github.com/nathanohare/Chemweave/pull/977))
- A Summary Zoom pasted from another presentation keeps going to the pasted copy of its last slide. ([#977](https://github.com/nathanohare/Chemweave/pull/977))
- Spreadsheet: when the table a query loads into is taken away (Convert to Range, Delete, its rows deleted, or its sheet deleted), the query now becomes a connection only, as in Excel, instead of loading into a new sheet the next time it is edited; one Undo brings both back. ([#1005](https://github.com/nathanohare/Chemweave/pull/1005))
- Document: an RTF file whose pictures are stored as binary data now shows them, and a wrong data size no longer swallows the rest of the file. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: links in an RTF file (web addresses, file links and places in the file) open as links, also when another field is inside the link's text. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: saving to RTF writes links (to web pages, files and places in the file, on text or on a picture, and in bibliography entries) as links that Word and WordPad follow, without adding a color and underline of their own. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: saving to RTF keeps the pictures and citations inside a footnote instead of leaving them out. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: saving to RTF writes the bibliography, one reference to a line, instead of leaving it out. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: text boxes in an RTF file open as text boxes with their text, size, place and wrapping, also after a table or with a footnote or a line break in them, and a shape that is only a picture shows its picture. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: saving to RTF keeps text boxes, with their lists and their own left-aligned, unspaced paragraphs, and says so when a note, text box or table inside another one can't be kept. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: bulleted and numbered lists in RTF files made by Word and WordPad keep their levels, number styles and starting numbers, and numbering that goes on past other paragraphs or starts again where Word's does. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: saving to RTF writes each list as a list of its own (in table cells and text boxes too), so Word shows the numbers, levels and starting numbers each list had. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: a paragraph in an RTF file takes the alignment its own style gives (left only where nothing says), and a paragraph set to left stays left through a save instead of turning justified or centered. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Document: bookmarks in an RTF file are kept on their paragraphs, and saving to RTF writes them, so links to a place in the document work in Word. ([#989](https://github.com/nathanohare/Chemweave/pull/989))
- Spreadsheet saves and copies stop when the chemistry engine has stopped and a calculation failed, even when its formula shows a fallback value; the cells sent to the Assistant show the error, not the fallback. Ordinary formula errors can still be saved, and Convert Column to Values protects failed chemistry formulas while preserving manually entered overrides. ([#1020](https://github.com/nathanohare/Chemweave/pull/1020))
- Spreadsheet: Advanced Filter with Copy to Another Location no longer copies blanks when the place copied to overlaps the list; the list is read before the old contents of that place are cleared. ([#996](https://github.com/nathanohare/Chemweave/pull/996))
- Spreadsheet: Paste Special with an operation (such as Add) on a whole copied column no longer freezes the sheet working through a million empty rows, whatever the size of the block: only places with something in them are changed, and an empty cell added to an empty cell stays empty. ([#996](https://github.com/nathanohare/Chemweave/pull/996))
- Spreadsheet: pasting plain text such as "500 uL" (a plain paste, or Paste Special) into a column formatted in another unit (mL) now converts it as typing it does, instead of leaving it unconverted. ([#996](https://github.com/nathanohare/Chemweave/pull/996))
- Spreadsheet: Insert Row, Insert Column and the other commands that insert rows or columns (such as Subtotal and Format as Table) now refuse, as Excel does, when they would push a cell with something in it off the end of the sheet; before, such a cell could land in the next row's first columns. Widths, merged cells and tables pushed past the edge now stop there. ([#996](https://github.com/nathanohare/Chemweave/pull/996))
- Spreadsheet: renaming a table that a query loads into keeps the query attached to it, so Refresh still updates that table (a query that was left pointing at the new name becomes a connection only, so two queries never load into one table). ([#996](https://github.com/nathanohare/Chemweave/pull/996))
- Spreadsheet: Insert ▸ All Charts and Insert Chart with a blank sheet selected no longer freeze making a chart of every row and column; the gallery shows example numbers and Insert Chart asks for numbers. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: a cell holding a comma or semicolon copied in the Chart Pane and pasted back there or on a sheet stays one cell instead of splitting over its neighbor, and is copied without quotes, as Excel copies it. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: the Chart Pane's update a moment after a change no longer ends the typing of the next cell. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: a chart with a fitted line still takes rows and columns typed beside its data in the Chart Pane. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: a Data Analysis, PivotTable or sparkline window whose sheet is renamed while it is open still reads that sheet's cells, not the sheet showing. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: the Format Painter clicked on the sheet's last row with a block of several rows paints as far as the sheet goes instead of past its end. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: OK in the drawing window with a structure unchanged changes nothing, so a structure read from an SD file, one that couldn't be drawn included, keeps the record it was read from. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: saving as an SD file, a renamed structure column header with the data columns' headers left blank is the header row, not a frozen title row above it. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: a substructure filter that hid rows and was cleared in Excel stays cleared when the file is opened again here. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: a date or formatted number typed on a long drop-down list's hidden sheet in Excel shows in the list as the cell shows it, not its stored value (a number in General keeps every digit). ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: a LET variable or LAMBDA parameter named like a defined name that uses chemistry, and a sheet's own name of the same spelling as a workbook name, no longer make a formula count as chemistry when saving for Excel. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Spreadsheet: a file saved with two tables of the same id opens with an id for each. ([#980](https://github.com/nathanohare/Chemweave/pull/980))
- Charts: in the Chart Pane, changing a list, check box or button in the settings (Type, Fitted line, Error bars, Remove Series) now shows the settings that depend on it at once, instead of leaving the old ones until you click elsewhere. A box you are typing in is still never redrawn under you. ([#988](https://github.com/nathanohare/Chemweave/pull/988))
- Charts: a Chart Pane width saved on a big screen no longer squeezes the page in a smaller window; the pane is held to 70 percent of the window when it opens and as the window is resized, and goes back to the saved width when the window grows. ([#988](https://github.com/nathanohare/Chemweave/pull/988))
- Document: Undo or Redo with Ctrl+Z, Ctrl+Y or the History list just after changing a chart in the Chart Pane now undoes that change as one step, and Redo still works. ([#988](https://github.com/nathanohare/Chemweave/pull/988))
- Spreadsheet: a molfile typed into a structure cell keeps a blank title line, so its atoms are read from the right lines. ([#988](https://github.com/nathanohare/Chemweave/pull/988))
- Spreadsheet: LET, LAMBDA and newer functions such as XLOOKUP in conditional-formatting and data-validation formulas are saved as Excel spells them (its prefixes on the names, cell references in capitals), so Excel works them out instead of showing #NAME?, and a newer function Excel wrote there keeps its prefix when saved again here. ([#988](https://github.com/nathanohare/Chemweave/pull/988))
- Spreadsheet: typing an error such as #N/A (in any capitals), and opening a file with an error in a cell, now gives a real error (so ISNA and the like see it); text that only looks like an error stays text and saves as text. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Spreadsheet: a value typed in Excel into a cell that a chemistry formula had spilled into is no longer erased when the file is opened again. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Spreadsheet: a dashboard scatter or bubble chart saved for Excel keeps each series' own X values instead of using the first series' for all of them. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Files: opening an OpenDocument spreadsheet whose sheet name had to be changed no longer breaks the formulas that read that sheet. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Files: opening an Excel 5 or 95 workbook now reads its text and sheet names in the language it was saved in (Cyrillic, Greek, Japanese, Chinese, Korean, Mac and DOS code pages and others). ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Spreadsheet: dates that a formula in a 1904-date workbook worked out, but this program can't, are no longer moved four years when the file is saved. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Spreadsheet: a ChemDraw object changed in another program no longer overwrites text, a number or a formula typed in its cell in Excel; the object stays over the cell and what was typed is kept. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Files: OpenDocument durations of a day or more show all their hours (25:30:00, not 1:30:00). ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Files: an OpenDocument percentage cell with no stored value now reads the percentage it shows instead of 0%, and keeps text it can't read as a percentage as text. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Files: OpenDocument column widths, hidden columns and column looks apply to runs of more than 1,024 columns; a hidden run (such as every column after the data) stays hidden to the end. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Spreadsheet: bold, italic and other formatting on part of text typed with a leading apostrophe (such as 123 kept as text) is no longer lost when the workbook is saved. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Spreadsheet: threaded comments from two people with the same display name stay two people when the workbook is saved. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Files: OpenDocument formulas that read a sheet whose name contains a closing bracket are read correctly. ([#992](https://github.com/nathanohare/Chemweave/pull/992))
- Copy and paste: a damaged or made-up Chemweave copy of pasted text, in HTML or in a document's own clipboard format from another window or program, is checked first, so it can't break the layout or a saved Word file. Its links go only to web, mail and file addresses (and, in a document's own copy, to places in the document); its section breaks and comments are left out. ([#1000](https://github.com/nathanohare/Chemweave/pull/1000))
- SI Project: in the web version, editing a project's title no longer changes the name of its file, so Save keeps the .chemsi extension and Reload Project still reads the file it was opened from; a project not saved yet is offered under its new title. ([#1000](https://github.com/nathanohare/Chemweave/pull/1000))
- Compound Library: Add Numbered no longer adds a slide's structures from another slide or tab you switched to while their formulas and weights were worked out, and Add Selected and Add Numbered record the file the structures came from, not one you switched to meanwhile. ([#1000](https://github.com/nathanohare/Chemweave/pull/1000))
- Files: when the window closes, choosing Don't Save for an SI project and then Cancel for a later tab no longer throws away the project's unsaved changes later. ([#1000](https://github.com/nathanohare/Chemweave/pull/1000))
- Slides: the Whole Scheme style of Animate Reaction now shows the structures drawn above and below a reaction arrow, such as a catalyst, in its preview and in the files it saves (only those of the picked structures, when some are picked). ([#1000](https://github.com/nathanohare/Chemweave/pull/1000))
- Chemistry: Structure to Name no longer puts the old name under a structure you edited (an element changed, a group moved along the chain) while the name was being worked out. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Chemistry: switching a Newman Projection's energy chart from GFN2-xTB to MMFF94s+ while a scan runs no longer keeps the MMFF94s+ energies as the xTB chart, and an xTB chart is worked out again after the xTB solvent changes. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Chemistry: changing how far a structure can be from an arrow (Scheme Settings) now changes the reaction roles at once, in Copy Reaction as RXN and Check Balance, in which text counts as an arrow's, and in the guides for new arrow text. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- SI Project: if the note that a project has unsaved changes can't be written, it is tried again on its own every few seconds (then up to once a minute), at the next change and a last time when the project closes, so a crash after it is written can't make Chemweave throw away the unsaved work. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Compound Library: a charged structure added with counterions grouped with it, drawn (Br−) or typed as text (BF4−), keeps them in its structure, formula and weight as one entry, as the Analysis panel counts it; structures found in files are read the same way (Find Structure in Files reads each file again once). ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Document: page numbers from a linked SI project now count the pages of its spectrum PDFs, as the compiled SI does, without drawing the PDFs each time. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Document: a linked SI project whose ID table was changed in another program is noticed when you come back to Chemweave or switch to the linked document. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Compound Library: Library Location now takes the PDFs attached to references to the new place; the PDFs at the old place are kept, a PDF that can't be read (here or there) or written stops the move and is named, and an empty or cut-short copy left there before is replaced. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Chemistry: a structure edited while Attach Descriptors works out its masses gets its formula and masses worked out again, instead of keeping the old ones. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Copy and paste: pasting an RXN reaction with a structure that can't be read no longer leaves the structures before it on the page, or the file's text in a text box; a reaction paste that fails part way is taken back whole. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Chemistry: Clear Atom Map on a large selected structure is quick again. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Chemistry: Map Atoms no longer slows down on a large structure. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Chemistry: Number Compounds no longer stops responding, or gives two compounds one ID, when Start at is an enormous number; a start past a billion, or roman numerals that would run past MMMCMXCIX, is refused with a message. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- SI Project: Fill from Pattern refuses a start too large to count from (a number of hundreds of digits gave "Infinity" IDs). ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Chemistry: Copy Reaction as RXN now copies a reaction with a structure too large to write as SMILES. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Assistant: a structure too large to write as SMILES is sent as its name in a reaction, instead of being left out. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Canvas: a WebP picture is no longer inserted on another slide or tab you switched to while it was being read. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- Files: Batch Convert no longer writes an empty file over the one you chose when nothing could be converted. ([#990](https://github.com/nathanohare/Chemweave/pull/990))
- SI Project: a NOESY, TOCSY, ROESY, HOESY or DOSY spectrum file of a compound numbered 1d ("1d_NOESY.pdf") is taken as a 2D NMR spectrum, not a 1D one; only a capital "1D" next to it, as in "1D NOESY", marks a 1D experiment. ([#991](https://github.com/nathanohare/Chemweave/pull/991))
- SI Project: an HRMS report table now takes each m/z from its own column, also when its header is pasted from a PDF with single spaces, so an intensity, area or score column before, between or after the m/z columns is no longer read as a calculated or measured m/z. Headers such as m/z (found) and m/z (calc) are read as one column each. ([#981](https://github.com/nathanohare/Chemweave/pull/981))
- SI Project: adding or changing a General Information figure, or importing an SI that adds General Information figures, when the figure list file is damaged no longer wipes the list; Chemweave says the file could not be read and changes nothing. While that list can't be read, a picture's edited copy is not sent to the Trash and the warnings about General Information figure PDFs are kept. ([#981](https://github.com/nathanohare/Chemweave/pull/981))
- SI Project: the fragment peaks of an MS/MS spectrum in an MGF or JCAMP-DX file, also of a multiply charged precursor, are no longer offered as the measured molecular ion; its precursor m/z is. ([#981](https://github.com/nathanohare/Chemweave/pull/981))
- Manuscript Check: a structure drawn with a second compound beside it is no longer reported as agreeing as a salt. Salts of any acid, ammonium salts drawn as the amine and the acid, and salts of organic ions still agree; a hydrate or solvate agrees with a note that only the solvent differs. ([#981](https://github.com/nathanohare/Chemweave/pull/981))
- Import SI: a spectrum next to a drawing of one enantiomer is no longer given to the compound that is the other enantiomer, and a drawing with stereo goes to the compound with the same stereo rather than its racemate; a drawing without wedges still finds its compound drawn with them, and the other way round. ([#981](https://github.com/nathanohare/Chemweave/pull/981))
- Manuscript Check: every drawing of a compound in the manuscript is compared with the SI structure, not only the first three, each structure once in each place. ([#981](https://github.com/nathanohare/Chemweave/pull/981))
- SI Project: deleting a reference now counts its citations in a compound's procedure and SI text, the cover page, tables, general procedures' compound sentences and scheme conditions, instead of saying it is not cited; citations in private notes are not counted. ([#981](https://github.com/nathanohare/Chemweave/pull/981))
- SI Project: Import SI no longer stalls for seconds on a reference with a long hyphenated or accented name or a long run of initials. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: Import SI reads NMR data whose header is typed with superscript digits ("¹H NMR", "¹³C NMR") as peak reports, not as procedure text or notes, and keeps such a header as the spectrum's title. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: Import SI no longer assigns a spectrum to a compound from a figure number ("Figure S1") or from the mass number of a spaced "1 H NMR" in its header. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: a peak report with a label keeps the compound mentions and citations in its text, and its label goes after a citation that ends the header's brackets. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: in Live Preview, typing at the start of a heading or figure caption that is not the first paragraph goes into the heading or caption instead of breaking it. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: in Live Preview, deleting italic text no longer leaves markers behind that make the rest of the paragraph bold. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: importing into an existing compound whose HRMS Found box is empty keeps its attached HRMS reports and their print setting. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: Import SI reads the text of turned (landscape) PDF pages and cuts their pictures in the right place. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: Use SI Value no longer replaces the scale in a yield cell such as "quant. (1 mmol)" or a mass such as "85 mg"; a yield with a footnote letter ("85a") can still be replaced. ([#985](https://github.com/nathanohare/Chemweave/pull/985))
- SI Project: importing a Word Supporting Information file again reads isotope labels in the formulas of HRMS and elemental analysis lines (a superscript 13 before C comes back as [13C]); the text shown for procedures, tables and names keeps its superscripts as written. ([#1005](https://github.com/nathanohare/Chemweave/pull/1005))
- SI: the HRMS of a salt drawn with its counter-ion, with an adduct such as [M−Br]⁺, now takes away the drawn counter-ion instead of an atom of the compound (1-(4-bromobenzyl)pyridinium bromide gives C₁₂H₁₁BrN⁺ 248.0069, not 169.0886), and the HRMS box shows its calculated m/z. ([#1016](https://github.com/nathanohare/Chemweave/pull/1016))
- SI Project: text you type in the Live Preview where no field is, take out and type again before it is saved, is now saved. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: pressing Enter on a figure's or table's caption line in a section's text no longer makes a second copy of the figure or table. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: the Font and Font Size boxes on the Home tab can be clicked into and typed in again for text selected in the Live Preview. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: the Live Preview shows the whole SI again after visiting a Spectra page that has no spectra, instead of staying on "No spectra yet". ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: when a change (such as a new structure) makes Chemweave fill a compound's HRMS found m/z from its report again, the first Undo takes back that fill and the next Undo takes back the change itself; before, the fill came straight back after each Undo, so the change could not be undone. A fill that an Undo took back is made again after the next change to the project. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: a change that can't be saved is no longer tried again and again while its box is still selected; that box shows what is saved, and text typed in other boxes is kept. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: a COSY, HSQC, HMBC, HMQC or HETCOR spectrum file is always taken as a 2D NMR spectrum, also for a compound numbered like 1d ("1d_HSQC"); a NOESY, TOCSY or ROESY file with a capital "1D" just before or after it ("1D NOESY", "NOESY_1D") is a 1D one. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: a table or figure named twice in a section's text gets one editor, so edits to it are no longer lost to a second copy. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: Save now includes what is still being typed in an Attachment section's heading or caption, a crystal structure's data table values and table width, and a scheme's name, ID labels and yields; an Attachment heading or caption that could not be saved is saved again at the next Save. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: a crystal structure's automatic caption follows a CCDC number typed in its data table, and leaves it out when that row is left out of the table, as it prints; unticking Automatic caption keeps the caption as shown. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- SI Project: Move Up on a spectrum in a compound's Spectra field now moves it in the order the spectra print in, also when that order was set by hand. ([#982](https://github.com/nathanohare/Chemweave/pull/982))
- Spreadsheet: a SUM of a data table's results is marked as failed when those results stand in for chemistry calculations that failed, so it is no longer copied as 0 or saved on its own from another sheet as if it had worked. ([#1022](https://github.com/nathanohare/Chemweave/pull/1022))
- Spreadsheet: renaming a table now also renames it in the PivotTables that were made from it, on any sheet, in the same step, so they keep reading it. A table name that reads as a cell, such as Run1 or R1C1, is now refused, as in Excel. ([#1004](https://github.com/nathanohare/Chemweave/pull/1004))
- Spreadsheet: renaming a table now also renames it in the dashboard tiles and slicers that read it, in the same step, so the slicers keep filtering the other tiles. ([#1004](https://github.com/nathanohare/Chemweave/pull/1004))
- Canvas: the Twistane template draws twistane; before, it drew protoadamantane. ([#993](https://github.com/nathanohare/Chemweave/pull/993))
- Files: a molfile whose counts claim far more atoms than it holds no longer makes Chemweave reserve memory for all of them before working on it. ([#993](https://github.com/nathanohare/Chemweave/pull/993))
- Canvas: Clean Up on a drawing of many thousands of small pieces no longer pauses while it checks for large rings. ([#993](https://github.com/nathanohare/Chemweave/pull/993))
- Canvas: a large ring in a V3000 molfile whose atom numbers skip, or whose atom lines run on over two lines, is found, so Clean Up doesn't stall laying it out. ([#993](https://github.com/nathanohare/Chemweave/pull/993))
- Energy Diagram: dragging a species to another row takes its Position along the reaction coordinate with it. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Energy Diagram: changing the energy unit, in a diagram with energies both read from files and typed by hand, says that the typed ones are kept as typed (only those from files are converted), instead of changing the unit under them without a word. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Energy Diagram: Import Gaussian/ORCA and + Bracket go to the pathway last worked in (its name, an energy, a structure, or one just added with + Pathway), even after + Species, instead of the first pathway. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Energy Diagram: importing files into a new diagram drops the starting table's positions and brackets along with its example numbers. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Energy Diagram: energies read from files keep three decimals, so a diagram set to three decimal places shows them exactly. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Energy Diagram: adding ‡ to a species (with the ‡ button or typed) after its 2-D structure was drawn lays the structure out again with the bonds being made and broken. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Energy Diagram: each bracket's row shows the change as energies, names and decimal places are typed, and reads energies typed with a decimal comma or with thousands separated by commas or spaces (1,234.5). ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Energy Diagram: Gaussian or ORCA files are put in the reaction's order by the step their names start with, so ts1_in_thf is a transition state and in_thf an intermediate. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Newman Projection: when a conformer search fails, the conformers found before (perhaps looking from the other end of the bond) are no longer shown, and Insert is unavailable. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Newman Projection: when a GFN2-xTB conformer search fails, the window searches again with MMFF94s+, as its Energies menu then says, and tells you why (unless the MMFF94s+ search under it was what failed). ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Newman Projection: Reverse Direction on the Energy Chart tab reverses the view once, not twice. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Analysis: a vapor pressure measured at another temperature (from PubChem) is labeled with that temperature, not 25 °C, in the Analysis panel and the ribbon. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Knowledge Base: the Physical Constants table shows the temperature each vapor pressure was measured at, instead of calling them all about 25 °C. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Compound Library: a compound the search or tag filter hides is no longer selected, so Insert and Edit act only on compounds shown; a compound you ask to see is shown, with the filter cleared. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Compound Library: tags are read back from an SD file, so they survive Export SD File and Import SD File. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Compound Library: importing a large SD file is much faster. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Knowledge Base: a structure drawn or selected to search for is always searched as a structure, even a simple one such as ethanol (CCO), until other text is typed. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Knowledge Base: importing or removing a table keeps the tables imported in another window or session since this one opened. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Knowledge Base: when the imported tables kept on this computer can't be read, importing or removing a table no longer writes over them; a damaged file is kept as a dated copy, and you are told where. ([#994](https://github.com/nathanohare/Chemweave/pull/994))
- Document: in Word files, an isotope's mass or a charge's number set in superscript inside Word's Chemical Formula style stays raised (¹³CO₂, Fe²⁺), instead of being lowered with the formula's counts, and keeps the Chemical Formula style when saved again. ([#983](https://github.com/nathanohare/Chemweave/pull/983))
- Document: changes tracked inside an equation in a Word file are kept as tracked changes, the equation before them deleted and the equation after them inserted, so Accept and Reject work, and they are saved back the way Word marks them (before, the changes were accepted without asking or the deleted text came back). A display equation stays one when saved. ([#983](https://github.com/nathanohare/Chemweave/pull/983))
- Document: a section after the first with a blank header or footer of its own is saved with it, and a section without Different Odd & Even Pages in a document where another section has it keeps its own header and footer on even pages, so Word no longer shows another section's there. ([#983](https://github.com/nathanohare/Chemweave/pull/983))
- Document: tables sized in percent and pictures in a later section of a Word file are measured against that section's own page (a landscape section, say), not the first section's, when opened and when saved. ([#983](https://github.com/nathanohare/Chemweave/pull/983))

### Under the hood

- Canvas: the Analysis panel keeps each structure's ion and isotope pattern for each adduct, instead of working them out again each time the panel is drawn. ([#1014](https://github.com/nathanohare/Chemweave/pull/1014))
- the check that files are unpacked only within size limits now takes a name filter as a size check only in the zip readers that add up and check the sizes first, and counts each of their other unpacking calls. ([#1010](https://github.com/nathanohare/Chemweave/pull/1010))
- tests check that label direction, caption justification, raised and lowered text, curve handles and text added to a shape of an opened ChemDraw file (CDXML and CDX) are written back. ([#1003](https://github.com/nathanohare/Chemweave/pull/1003))
- Checks: the Fix tests check strips nested HTML comments in the pull request description and treats an unclosed comment as hiding the rest, as GitHub shows it; it escapes backslashes in its summary table; and the menu mode test parses the page directly instead of stripping script tags with a regular expression. ([#997](https://github.com/nathanohare/Chemweave/pull/997))
- the CDXML picture limit is checked with a real picture padded past it, and the check that every unpack is capped also runs on Windows. ([#938](https://github.com/nathanohare/Chemweave/pull/938))

## 0.1.337 (2026-12-01)

### Added

- Canvas: electron counting adds a note in the Analysis panel when a bare O, S or N drawn with too small a charge (O⁻ rather than O²⁻) on a metal drawn with a + charge is read as an oxide, sulfide or nitride, and says how to count it as a ligand with its own charge instead. ([#953](https://github.com/nathanohare/Chemweave/pull/953))
- SI Project mode's ribbon can be customized like the other modes' (View ▸ Ribbon ▸ Customize the Ribbon, the gear at the end of its tabs, or a right-click on its tabs). ([#933](https://github.com/nathanohare/Chemweave/pull/933))

### Changed

- Canvas: the label check sends only the structures that have a label to the chemistry engine, so big drawings stay quick to edit. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: Check Structure is faster on drawings with thousands of problems. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Knowledge Base: a boiling point estimated at 1 atm from one measured at reduced pressure now uses Trouton's rule with a correction fitted to compounds whose boiling points are known at both pressures, so it is no longer about 20 °C too high (usually within about 10 °C from 5 mmHg or more). ([#972](https://github.com/nathanohare/Chemweave/pull/972))
- Files: Ar and Het labels are saved to ChemDraw files (and copied to ChemDraw) as generic nicknames (like R), instead of as abbreviations with a structure inside. ([#924](https://github.com/nathanohare/Chemweave/pull/924))
- Copy and paste: pasting a structure (a drawing, a SMILES string or a molfile, also into a Smart Scheme species box) or putting one in with the split view's Insert asks, when its AND (&) or OR stereo group number is already used in the drawing, whether to renumber its group or keep the same number. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Files: a cyclopentadienyl ring on a metal drawn with alternating single and double bonds is saved as one drawn with a circle, so it opens again with a circle. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: Marvin, CML, Ketcher and ChemDoodle files, which have no hapto bond, get such complexes as ions, and the save says so. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Copy and paste: Copy as SMILES, reaction SMILES, SMILES lists and the SMILES from the command line and for AI assistants now include atom-atom map numbers, such as [CH3:1], when the drawing has them. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Knowledge Base: Physical Constants shows melting point, boiling point, density and flash point as plain numbers in °C and g/mL (named in the headings) wherever the source gives one, so they sort and paste as numbers. The source's own words (a pressure, "decomposes", open cup, a value first given in °F) are behind a small "i" on the cell, and the search box still finds them. ([#966](https://github.com/nathanohare/Chemweave/pull/966))
- Knowledge Base: a boiling point measured only at reduced pressure (1 mmHg or more) is shown in italics as an estimate at 1 atm, worked out as a boiling point nomograph does, with the measured temperature and pressure behind its "i". ([#966](https://github.com/nathanohare/Chemweave/pull/966))
- The "i" info buttons throughout the app are drawn at 70% of their former size, with the "i" centered in its circle. In touch mode they take a fingertip-sized tap. ([#966](https://github.com/nathanohare/Chemweave/pull/966))
- Knowledge Base: the window opens on Physical Constants, and its rows link to PubChem and EROS but no longer to the NIOSH Pocket Guide. ([#945](https://github.com/nathanohare/Chemweave/pull/945))
- Desktop app: reopening unsaved tabs after an update no longer writes each one out again for its recovery copy. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Design: a sawhorse or torsional energy chart made before this version still shows carbon at both ends of the bond; open it again with Edit Projection… (or make the chart again from the Newman Projection window) to show the right atoms. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Spreadsheet: the Isotope Pattern window and its message say that the masses and heights follow the structure, while the list of peaks stays as it was made. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- SI Project: the cover page's spacing moved to a new Cover Page tab on the ribbon, which appears while you edit the cover page. ([#933](https://github.com/nathanohare/Chemweave/pull/933))
- SI Project: Affiliations are now Author Notes, so the same superscript letters can mark an affiliation or a note such as "These authors contributed equally" (Insert ▸ Author Note). ([#933](https://github.com/nathanohare/Chemweave/pull/933))
- SI Project: the table of contents' Lists show which kinds sit under which (sub-sections, procedures and compounds under Sections; HRMS reports under Spectra). A kind is listed only when the one it sits under is, so compounds with Sections off are no longer listed; the text block's headings have a switch of their own. ([#933](https://github.com/nathanohare/Chemweave/pull/933))
- SI Project: the General Information card is now a Text block; its Heading (General Information by default) names it, in the table of contents, warnings and Go To too. ([#933](https://github.com/nathanohare/Chemweave/pull/933))
- SI Project: the project's facts (journal style, sections, compounds, references) are on one line, and the "i" about SI Project mode is at the right end of the ribbon's tab row. ([#933](https://github.com/nathanohare/Chemweave/pull/933))
- SI Project: gray text is a shade darker, the cover page's inner headings (Authors, Author Notes, Extra text) are in italics, the card headings sit closer to the top of their card, the bar between the page and the Live Preview is darker with a shadow, and "i" tips that only repeated a heading are gone. ([#933](https://github.com/nathanohare/Chemweave/pull/933))
- SI Project mode's color is now plum instead of crimson (red read as a mistake), and it marks only the chosen tab, the contextual tabs and the main buttons; ticks, compound numbers (also in the Canvas SI card and the Document Linked SI panel), links and the chosen row are in the text color. A color chosen in View ▸ Mode Colors stays. ([#933](https://github.com/nathanohare/Chemweave/pull/933))
- Dark Gray theme: the ribbon is the darker gray and the area round the pages (presentations, documents, designs, SI projects) the lighter one; the ribbon's colored icon parts are a shade deeper so they stay easy to see. ([#933](https://github.com/nathanohare/Chemweave/pull/933))

### Fixed

- Analysis: an anionic ligand drawn with its charge on the atom bonding to the metal (cyanide as C⁻≡N, by an arrow, a bond or a label) now counts as an X ligand, so the oxidation state and electron count are right; [Fe(CN)₆]⁴⁻ shows Fe(II) and 18 electrons, not Fe(−IV) and 24. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Copy and paste: Paste SMILES takes a molfile whose title line is blank (such as one made by Copy as Molfile). ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Copy and paste: in the web version, pasting a structure copied from Chemweave into a Document or Spreadsheet gives the editable drawing instead of its SMILES text (a table copied from Chemweave still pastes as cells), and the Paste menu asks the browser for the clipboard's other formats only when the text may have a drawing beside it or inside it (a structure's SMILES, or SVG text). ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: a linked Newman projection that is recalculated after the structure changed again no longer keeps the old conformer. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: closing the Newman Projection window while an xTB energy chart or conformer search runs now stops xTB, instead of leaving it running. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- 3-D Model: the window still opens when the structure can't be turned into a SMILES string, and an older request no longer replaces the model shown for a newer one. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Files: Find Structure in Files selects the structure on the slide it opens (leaving Slide Master view if it is open), and Check Figure for Journal checks the right keyframe of a canvas slide. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- SI Project: Compile to PDF and Print wait for Document mode to load, and drawing commands run from a shortcut or Command Search no longer change the hidden drawing behind an SI Project tab. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: an object opened in its own program from a document stops being watched once its tab closes, and SVG objects now ask before they open. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: Open Workspace no longer loops when a workspace lists a workspace that lists the first again, and on Linux it no longer takes two workspaces whose names differ only in capital letters for the same one. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: Reuse Slides keeps the references that the slides it brings in cite. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Copy and paste: when several files are dropped at once, a picture dropped after a document or spreadsheet goes into that tab, not onto the drawing behind it. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Spreadsheet: saving an Excel file with a structure in a very large merged cell no longer fails. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Settings: Drawing Style on an SI Project tab says where an SI project's style is set, instead of doing nothing. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: Orient Like First no longer fails when the drawing is edited while it works. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: pressing Enter at the very start of the speaker notes no longer adds a bullet. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: recording a slide show with a microphone that gave no sound says so once, and no longer claims narration was added. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- SI Project: a Save started while Save As is still running no longer reports a change made elsewhere or writes to the old file. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Document: a linked SI notices a structure that was redrawn in SI Assistant when Chemweave comes to the front. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: the Lab Calculator fills in the structure selected now, not an earlier one. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: Skip blank pages prints the pages that a curved arrow or a tall text box reaches into. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Files: Batch Convert into a folder writes each file as it is made, so a big batch no longer runs out of memory. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: Save Workspace, Open Workspace and closing the web page keep a structure still being drawn in a cell or figure. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Split screen: Reload from disk and Restore Version on a canvas shown beside a document keep the document showing with the canvas beside it. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: Open Workspace fits the canvas beside the document when the document is the last tab. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Split screen: the width of the two sides leaves room for the slide list, Chart Data and the Slide Master panel. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: Change Existing Alkyl Groups marks the file as unsaved at once. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: R-Group Table, Attach Descriptors, the Analysis panel and the Fragmentation tool no longer fail when the drawing is edited or another tab is opened while they work. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: a command from a key or the ribbon no longer acts on an atom or bond that was right-clicked earlier. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: the check for ChemDraw objects when saving as PowerPoint, and the note about pictures, look at the slides while Slide Master view is open. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Split screen: dragging a document beside a canvas fits the canvas to its side. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: the problems list is checked again when a cell's drawing is replaced by one with the same number of atoms. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Files: Print finishes a structure still being drawn in a cell or figure first, as Save does. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: a command picked from the right-click menu on an atom or bond still acts on it when a key was pressed while the menu was open. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: going to a slide from a link, or to a problem in the problems list, while Slide Master view is open leaves that view first, so the slide shown is the one asked for. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Files: Export Molfile finishes a structure still being drawn in a cell or figure first, as the other exports do. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: Find Structure in Files and Open Compound compare the file's path as the computer does (capital letters, and on Windows \ and /), so a compound found in a file open under another spelling is still found. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: when two tabs show the same file under two spellings of its path, closing both takes away the lock file beside it. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides and Canvas: undoing a 3-D rotation or an Arrange preview now goes through the presentation's own history, so Undo and Redo stay in step afterward. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: Place on Page from the 3-D model no longer undoes your own earlier edit when the rotation changed nothing, and a stereo edit made while the model window was open no longer makes the rotation count as a change. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Chemistry: the first Contract Label no longer waits while hundreds of built-in abbreviations are laid out; only the ones with the same atoms are compared. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Chemistry: a charged label such as CO2- now counts as an anion when a typed ion is grouped with its counterion into a salt. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Review: a compound label used for two different structures is now reported even when the drawing was opened before the chemistry engine finished starting. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: a link to End Show or Last Slide Viewed no longer jumps to the previous slide when you follow it outside the slide show; it says it works only in the show. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: closing the "Canvas Slides Changed in PowerPoint" window now keeps PowerPoint's changes instead of throwing them away. Choose Keep Canvas to keep the canvas instead. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: a guide drag the system interrupts (a touch gesture, say) now stops cleanly instead of leaving the guide stuck to the pointer. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Chemistry: Name to Structure leaves a text box alone when you changed its text while the name was being read. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Chemistry: adding a structure to the Compound Library always takes the drawing that belongs to that compound, even if you switch drawings while its mass is worked out. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: timings, narration and ink from a slide show go into the presentation that was shown, even if you switched to another tab while it played. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: saving a drawing that has pages before the first one no longer leaves it marked as having unsaved changes. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: AutoSave no longer writes a structure drawn for a cell, a figure, the Knowledge Base search or an Energy Diagram over the drawing's file. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- SI Project: a project you answered "Don't Save" for is no longer treated as discarded when you then cancel closing the window. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Chemistry: Expand Generic Structure no longer merges choices that were left as Ar, Het, OAr or OR. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: Picture Format, Remove White Background and Alt Text now mark the drawing as changed, so it is saved and you are asked before closing. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: a comment you are still typing is kept when you save or switch tabs. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: the key view of an animated structure is no longer set on another drawing if you switch drawings while its window is open. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Canvas: when Place on Page can't draw a stereocenter clearly and the rotation made no step of its own, the message no longer tells you to undo a rotation that isn't there. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- AI Model (web app): with Local only on, a model that answers with a redirect can no longer pass your question on to another address. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Assistant: a reply with ordinary JSON in it (a table of numbers, say) is no longer cut out of the answer as if it were a proposal, and a proposal whose text contains backticks or a code block is now read. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Assistant: a question is not sent, and a proposal is not accepted, when you have gone to another tab, slide or page in the meantime. Proposed text is added as plain text, so a word that looks like a SMILES string stays a word. In an SI Project the Assistant sends nothing from the project and copies its text and structures instead of writing into a hidden drawing. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- AI Model (web app): a key is matched to the server address it was typed for everywhere. Removing a key no longer asks for an address, a key kept for another address no longer hides the one remembered for this address, and the Remember box reflects the address now chosen. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Send Feedback: a report that is public on GitHub is no longer filed twice when the private note with your email could not be saved. Reports that arrive together are held to the hourly limit, a very large request is refused even when it does not say its size, and text over the limit is cut with a note on the issue instead of silently. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Send Feedback: the window says when your report was filed but your email could not be saved for a reply, and when a long report was shortened. A first report is no longer refused as over the hourly limit when the service is slow to record it. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Send Feedback: when the relay's list is slow to show a report just filed, it waits a moment and looks again before deciding whether the hour's limit is reached. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Spreadsheet: a structure read from an SD file keeps its own molfile (3-D coordinates and all) through a save to Excel and back, so saving as an SD file again writes the record as it was read. ([#931](https://github.com/nathanohare/Chemweave/pull/931))
- Spreadsheet: a chart's first-order, second-order, Hammett, Arrhenius or Eyring fit comes back when an Excel file saved here is opened again, instead of Excel's nearest trendline or none. ([#931](https://github.com/nathanohare/Chemweave/pull/931))
- Spreadsheet: saving to Excel no longer turns built-in functions, or names outside their own LET or LAMBDA, into LET names, which Excel showed as #NAME?. ([#931](https://github.com/nathanohare/Chemweave/pull/931))
- Document and Slides: a Word or PowerPoint chart whose series come from several sheets shows each series' own numbers, and blocks written bottom to top or several columns wide are read in full. ([#931](https://github.com/nathanohare/Chemweave/pull/931))
- Canvas: Export Picture as PNG or TIFF makes large drawings at the resolution asked for, up to its 64-megapixel limit, instead of stopping at 12 megapixels. ([#931](https://github.com/nathanohare/Chemweave/pull/931))
- Slides: a canvas slide keeps its references, their look and list, and its notes' formatting when a PowerPoint file saved here is opened again. ([#931](https://github.com/nathanohare/Chemweave/pull/931))
- Spreadsheet: a very small negative number in a scientific format (−1.6E−19) keeps its minus sign. ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Spreadsheet: Paste Special with Add, Subtract, Multiply or Divide no longer empties a cell when the copied cell or the cell pasted onto holds a structure; that cell is left as it was. ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Spreadsheet: Get Data reads date and time text such as 2024-03-02 18:30 as the new Date/Time type and keeps the time of day, where it used to keep only the date. ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Spreadsheet: opening or pasting comma- or semicolon-separated text with a tab in one of its fields, with quoted fields holding commas, or with a quote mark inside a field such as 12" bolt, no longer picks the wrong separator. A last line holding only "" is kept as a row. ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Spreadsheet: COUNTBLANK, SUMIF, SUMIFS, AVERAGEIF and similar functions, TEXTJOIN with empty cells kept, SUMPRODUCT, SLOPE, CORREL and other paired functions, and paired T.TEST now count the empty cells past the last row or column in use, so they give Excel's answers instead of 0 or #N/A. ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Spreadsheet: polynomial trendlines on x values such as years or dates are fitted accurately; before, their equation and R² could be wrong. ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Spreadsheet: Data ▸ Subtotal with Replace current subtotals groups and labels the rows correctly (no more "North Total Total"). ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Spreadsheet: pasting cells (cut or copied, Paste or Paste Special) where they would run past the edge of the sheet is refused with a message, as in Excel, instead of placing only the cells that fit; a cut no longer loses the rest. ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Document: the note after saving as RTF or OpenDocument says that any structures are kept only as pictures. ([#932](https://github.com/nathanohare/Chemweave/pull/932))
- Desktop app: on Mac and Linux, File ▸ Open Recent and the Insert Link window keep a backslash that is part of a file's name instead of cutting the name there. ([#910](https://github.com/nathanohare/Chemweave/pull/910))
- Analysis panel and Lab Calculator: a PubChem temperature, density or vapor pressure written with thousands commas ("2,550 °C", "1,310 mm Hg") is read whole, not from its last digits. ([#972](https://github.com/nathanohare/Chemweave/pull/972))
- Analysis panel, Lab Calculator and Knowledge Base: a value written with a tolerance ("326 +/- 4 °C", "326 +- 4 °C", "20.8 ± 1 mm Hg") is read as the value, not the tolerance. ([#972](https://github.com/nathanohare/Chemweave/pull/972))
- Analysis panel and Lab Calculator: a gas's or vapor's density ("2.898 g/L", "(GAS)", "(air = 1)") is no longer taken as the liquid's density for mass and volume calculations, and a liquid's density written beside a gas's is found. ([#972](https://github.com/nathanohare/Chemweave/pull/972))
- Analysis panel and Lab Calculator: a density written as a number with its temperature ("0.81 at 20 °C/4 °C"), as a range, or in kg/L or g/cu-cm is now read; many of PubChem's densities are written this way, so many compounds had none. ([#972](https://github.com/nathanohare/Chemweave/pull/972))
- Analysis panel and Knowledge Base: a vapor pressure in millipascals ("4.5 mPa") is no longer read as megapascals or skipped. ([#972](https://github.com/nathanohare/Chemweave/pull/972))
- Copy and paste: a new color, and any color sent to ChemDraw as CDX, now comes back in ChemDraw in exactly the same shade instead of sometimes one step darker. Colors already in a CDXML file saved by an earlier version keep their entry as saved. ([#923](https://github.com/nathanohare/Chemweave/pull/923))
- Files: an oval whose type in a CDXML file includes "Plain" beside other styles (such as "Plain Dashed") keeps those styles when saved as CDX. ([#923](https://github.com/nathanohare/Chemweave/pull/923))
- Copy and paste: an SVG copied from Chemweave as text pastes as its drawing from the Paste menu in a browser and on Windows, and a molfile, SD record or CXSMILES with a tab in it pastes as a structure, not a table. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Files: a ChemDraw file with a comment before its content, or a DOCTYPE with declarations of its own, saved again or exported to a picture that keeps the drawing, opens again as a drawing and keeps its opening lines. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Canvas: a picture with a drawing inside, dropped on the canvas while a Smart Scheme species box is selected, goes where it was dropped instead of into the box. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Files: a picture saved at a lower resolution than asked (a very large page) still says when the drawing was left out of it. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Files: ring fills keep their name, hidden state and animation step when saved as CDXML. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Files: an abbreviation label written differently from how it was typed (OMe shown as MeO, or with a charge) keeps its structure when a CDXML file is opened again, also after it is saved again, and only the name it was typed as is added to the abbreviations. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Files: page guides and other page settings survive ChemDraw grouping the object that carries them, and a label with a subscript edited in ChemDraw comes back without stray marks or lost letters, even when the edit runs from one subscript into the next. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Files: a CDXML file with a damaged table cell opens, keeping the cell when its other box can be read, and a very large custom page keeps its paper size. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Files: a PDF whose attached drawing was replaced when it was saved again opens with the newer drawing, also when the newer one was saved under the same object number. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- Analysis panel: formic acid and formates such as methyl formate and ethyl formate get boiling points and other estimates close to the measured ones. ([#906](https://github.com/nathanohare/Chemweave/pull/906))
- Analysis panel: compounds with a very high estimated boiling point no longer show an infinite, absurd or zero vapor pressure; the estimate is left out where the method does not apply. ([#906](https://github.com/nathanohare/Chemweave/pull/906))
- Analysis panel: carbodiimides such as DCC are no longer listed as strong bases in the pKa estimate. ([#906](https://github.com/nathanohare/Chemweave/pull/906))
- NMR: protons next to a CF3 or CF2 group are split by its fluorines with realistic couplings, so 2,2,2-trifluoroethanol's CH2 is a quartet instead of a singlet. ([#906](https://github.com/nathanohare/Chemweave/pull/906))
- NMR: the plotted 1H spectrum shows couplings to fluorine, matching the multiplets in the table (fluoromethane is a doublet). ([#906](https://github.com/nathanohare/Chemweave/pull/906))
- NMR: on Balanced and Accurate quality, the CH of a terminal vinyl group shows both its cis and trans couplings instead of only one. ([#906](https://github.com/nathanohare/Chemweave/pull/906))
- Canvas: labels written backwards on the left of a bond, such as (CH3)2CH, H3CO, HOCH2, O2C, H3CCO, H2NCO, NCCH2 and (NC)2CH, are read as the groups they stand for (H3CCO and H2NCO as acyl groups, with their C=O). ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: CN, N3, NO2, C6H5 and C6H11 inside a longer label (CH2CN, OC6H5, CH2NO2, and after O2, S2 or a halogen count, as in SO2N3 and CF2CN) are read as those groups, not as saturated chains; NCO and NCS are read as isocyanate and isothiocyanate. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: labels with a bond written out (CH=CH2, C≡CH, N=NPh), SSMe, PO3H2, Fe++ and PtBu3+ are read as the right structures. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: label text such as "constructor" or (CH2)1000000, or a nickname whose rings can't be drawn with alternating bonds, no longer stops or freezes the program, and "constructor" on a metal no longer makes its electron count unreadable. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: tritium shows as T, and R1 or Ar1 on the left of a bond meets the bond at its letter rather than its small number. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: MeOH and MeNH2 on a metal give it their O or N lone pair, and an IMes or other carbene label on a metal no longer gains two hydrogens. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a charge at the end of a label on the left of its bond (CO2−, NMe3+) and in Newman projections stays at the end. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a contracted label keeps the group it was made from when a nickname of the same name is defined in another drawing, and is read by that group in the electron count, the warnings and when drawn out with two bonds, even when its text can't be read as chemistry. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Files: molfiles with atom-atom map numbers over 999 are saved as V3000, and saving a quadruple bond, which molfiles can't hold, says it was written as a single bond. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Files: a line break in a structure's name or a label no longer breaks a saved molfile, and a CO label on a metal is saved as carbon monoxide, not a formyl group. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: AlCl3 with a THF label, and charged rings of aromatic bonds with an O in them, are given to the chemistry engine in a form it accepts. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: text boxes reading MgCl2, ZnCl2, CaCl2, PhCN, tBu, or sulfate typed with real subscripts and superscripts are read as those species, and a salt written with a huge count no longer freezes the program. A salt or formula with a count of 0 (Na0Cl0) is not read as one. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: O2CMe, O2CPh and O2SMe on the right of a bond are read as an ester's O joined to the structure (O2CMe is acetoxy, not a peroxide or a carboxyl joined at its methyl), and CD=CD2 puts its double bond between the carbons. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Chemistry ▸ Expand Generic Structure: with "The R-Group Table's compounds" chosen, the R boxes are dimmed and can't be typed in, since the table's rows are what get drawn. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Chemistry ▸ R-Group Table and Expand Generic Structure: the compounds typed for one set of R groups are offered again only for the same R groups by name (R1 and R2), not for any other structure that happens to have as many R groups. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Analysis: a bracket labeled with a number (a repeat of 3, say) now stands for the structure repeated that many times in everything the panel shows, so the name, SMILES, CAS number and NMR match the formula and mass instead of describing the single unit. A repeat that can't be drawn out (more than 2,000 atoms, or more than two bonds crossing a bracket) shows its formula and mass only. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Chemistry ▸ Attach Descriptors: the formula and masses now include the counterion in a text box grouped with the structure and the numbered repeats, as the Analysis panel does, and are worked out again when a repeat's count or the grouped counterion's text changes. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Settings ▸ Analysis: resetting the rows keeps a row for each lab calculation you added, and a saved settings file can no longer add a row or line named after a built-in word such as constructor. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Settings ▸ Analysis: adding a 21st lab calculation now says that 20 is the most kept, instead of letting you fill it in and then quietly dropping it. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Chemistry ▸ Expand Generic Structure: a lone pair, radical dot or charge on an atom stays stuck to that atom in each copy, even when an atom that set its direction (a variable attachment point) is not in the copy. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Analysis: a polymer's n bracket right beside a numbered repeat is weighed as its own unit. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Aromatic Circles no longer takes a ring's circle off by giving a neutral ring oxygen (drawn or labeled O) a third bond; such a ring says it can't be given alternating double bonds. A ring atom's bonds to a metal and its dative bonds leave it room for its double bond, as for a pyridine on palladium or giving its lone pair to BF₃. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a five-membered ring whose nitrogen or sulfur has no lone pair to give (N⁺ with two groups, SO₂) is no longer drawn with an aromatic circle. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: live R/S labels show on rings drawn as chairs and boats, which show their stereo by their shape. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a stereocenter that carries an R group (or another undefined group) gets no R/S label, since what the group is decides it; structures of more than 999 atoms are checked the same way. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a benzene drawn on a saturated ring carbon, or fused with Shift onto a ring drawn with a circle, no longer gives a carbon five bonds. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a chain drawn with the Chain tool along a double bond leaves it double. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a drawing whose chain angle was read as 0 from a file no longer makes the Chain tool hang. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: fusing a chair or other 3-D ring onto a ring drawn in perspective no longer offers atoms with no room for another bond (a ring oxygen, a carbon with a C=O or two groups on it). ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a ring fill goes when a bond round its ring is erased, Fill Rings fills rings of up to 30 atoms, and a fill opened from a file is tied only to atoms bonded round its corners. A variable attachment round a ring of up to 30 atoms in a ChemDraw file keeps its ring. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Clean Up on a large tangled ring system no longer takes memory in proportion to the square of its atoms. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: deleting a radical cation or radical anion symbol takes away the charge and the radical it gave its atom, and deleting a radical's dot takes away the radical once no other dot or radical-ion symbol shows it. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: straightening a bond beside a ring bonded to a metal (η⁵) keeps the ring on its metal. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Clean Up keeps a ring bonded to a metal (as in ferrocene, and both rings of an ansa-metallocene tied by a bridge) at the end of its bond to the metal. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: drawing a chair flat again leaves a C=O or a dative bond on it as it was, instead of making it a wedge. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: walking a boat round no longer moves a ring bond across the ring. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Energy diagrams: an ORCA method with an auxiliary basis set (def2/J, def2-TZVP/C) is written into the input file as typed, not replaced by the usual method. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Energy diagrams: the ORCA input's memory per core never adds up to more than the memory asked for. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Energy diagrams: a Gaussian log of several jobs no longer puts one molecule's energy with another molecule's free energy, and an ORCA output of several jobs gives each number at the level of the job it came from, with a note, whether or not its first job has a job-number banner. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Energy diagrams: a geometry of more than 999 atoms is laid out in 2-D, and Gaussian geometries name elements past bismuth. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Analysis: a dative metal–metal bond (Os→W) counts as an L ligand on the metal taking the pair and a Z ligand on the one giving it, and a partial metal–metal bond adds no half electrons. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Check Arrows says an arrow starting in the gap between two unbonded atoms has no electrons to move, no longer reports a made-up octet error beside an arrow it can't read on an aromatic or dative bond, and leaves a catalytic cycle's curved arrows alone. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a singlet or triplet carbene that gains a bond is drawn as a carbanion, no longer marked as a carbene. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a curved arrow ending between two bonds goes on the nearer one. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Arrange Scheme keeps a later step's second starting material out of the products of the step before it. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Arrange Scheme lays an arrow that was a Bézier curve straight, and Clean Up Reaction leaves such curved arrows as they are. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: in a snake, Arrange Scheme starts each row below the conditions under the arrows of the row above. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Clean Up Reaction keeps a + sign between the products on the products' side. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: an RXN file cut short is no longer pasted with its agents missing. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Smart Scheme: moving a species takes the drawn reagents and reagent placeholders of its steps along with their arrows (once, when they were dragged with it), leaves arrows that don't join it where they are, and removing a species leaves things outside the scheme in place. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Smart Scheme: the gap between arrows and text set in its format applies below the arrows too. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: a catalytic cycle whose steps branch and join many times no longer freezes the program, and a step apart from the loops is not drawn as a branch of them. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: the Mizoroki–Heck cycle shows the alkylpalladium that gives the linear product, and the Wacker cycle's reoxidation takes the two chlorides it needs. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Spreadsheet: a Hammett core whose marked positions are on a saturated ring is refused, and one that fits a structure two ways with different groups says so instead of picking one. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Canvas: Animate Reaction no longer shows bonds made or broken where a ring is drawn in its Kekulé form in one structure and as aromatic (dashed or with a circle) in the next. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Spreadsheet: the Stoichiometry Table reads a reagent typed with real subscripts and superscripts (SO₄²⁻) as that species, and such a text box opened from a CDXML file is read as chemistry by itself rather than set to Chemical by hand. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Command line and MCP server: names must be systematic (IUPAC) names, and the tools now say so; a common or drug name that can't be read asks for its SMILES in a plain message. ([#907](https://github.com/nathanohare/Chemweave/pull/907))
- Command line: a 3-D molfile keeps the stereochemistry its coordinates give (such a structure is laid out again in 2-D); atoms left out of a CML or Marvin file are reported; a title line containing "M  END" or a name containing "$" no longer corrupts SD records; salts given as one input stay one record. ([#907](https://github.com/nathanohare/Chemweave/pull/907))
- Command line: one structure too large for SMILES no longer stops an analysis; InChI is skipped for structures too large for it; a failed chemistry engine is reloaded for the next request; large rings no longer block the MCP server for minutes. ([#907](https://github.com/nathanohare/Chemweave/pull/907))
- Command line: CXSMILES is read without --smiles, empty .sdf/.smi files are no longer written, PDF and EMF exports say when pictures were left out, and pictures fit text in non-Arial and Wingdings fonts. ([#907](https://github.com/nathanohare/Chemweave/pull/907))
- MCP server: reading or picturing a record of an SD file keeps each record's place in the file and lay out only the requested page; a bad record number or a failed picture is reported as an error. ([#907](https://github.com/nathanohare/Chemweave/pull/907))
- Live Link: assistants can no longer edit during a slide show, Presenter View, Slide Master, Slide Sorter, Notes Page, an open atom label or a structure being drawn in a window, and text sent to a protected document is refused instead of reported as added. ([#907](https://github.com/nathanohare/Chemweave/pull/907))
- Live Link: hidden captions are left out of reads, inserts stay inside fixed page edges, saving Live Link settings keeps an assistant just allowed, and a listener that fails to start is left off. ([#907](https://github.com/nathanohare/Chemweave/pull/907))
- Desktop app: Live Link no longer wakes ten times a second while idle, times out slow connections, and retries renaming its settings file on Windows. ([#907](https://github.com/nathanohare/Chemweave/pull/907))
- Desktop app: A model linked on this computer (Ollama or LM Studio) is now always reached directly, even when the computer uses a system proxy, so nothing meant to stay on this computer goes through it. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: When two copies of the app open the same shared file at the same moment, only one takes the lock; the other leaves it alone and shows who has the file open. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: Settings ▸ AI Model: a saved key can be cleared even when the address box is empty. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: Find Structure no longer says its search was complete when it had to skip a folder it could not read. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: A structure reader download that is damaged but happens to be the right size is now noticed and downloaded again. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: A failed xTB run is no longer ranked as a success because it printed an energy, and an energy that is not a number is refused. xTB now works in a private temporary folder. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: The app now asks, in a window of its own, before it first runs an xtb program chosen by its path, and an out-of-range charge can no longer slip past the check. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: A picture read while the structure reader is switching to its fallback is no longer lost with an error, a read that never answers is given up after a while, and a reading problem inside the native reader no longer stops it until the app is restarted. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: Switching the title bar quickly back and forth on Linux no longer leaves the window and the program out of step. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: setting aside a damaged settings or keys file, and saving a downloaded recognition model, try again when Windows briefly holds the file. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: a lock file left empty or unreadable beside a shared file (an interrupted write, or a sync tool's leftover) no longer stops the file from being locked: once it is ten seconds old it is replaced, and two copies of the app that find it at the same moment cannot both take the file. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: an xtb program is asked about again if it was replaced by another file after you allowed it. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: setting a downloaded structure reader or an update in place waits and tries again when Windows holds a file, without stopping the rest of the app. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: an xtb program replaced while its confirmation window was open, or just before it runs, is asked about again. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Document: Delete in the right-click menu, and Strikethrough, Small Caps, All Caps, Change Case and Clear Formatting, while you are typing in a table cell, text box, footnote or header, now work on the text there instead of changing text in the body, and leave you typing in it. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Document: in a document protected so that only tracked changes can be made, Accept and Reject (one change or all of them) are refused, as in Word, and so is deleting another reviewer's tracked insertion. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: Accept All, Reject All and the count of changes include tracked changes in headers and footers. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: Change Case, Clear Formatting and Format Painter are tracked while Track Changes is on. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: equations in footnotes, endnotes, headers and footers are laid out and printed. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: after Review ▸ Compare, cross-references from the original point at their caption in the result. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: pasting formatted paragraphs at the start of a section keeps the section break, and a page or column break before the paragraph. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: Raise Charge Digits leaves carbon with two digits and a charge, such as the fullerene cation C78+, as typed (and says why) instead of raising 8+; acetylide, C22-, is still raised. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: the table of contents and the table of figures leave out text marked as deleted. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: in a page with columns under a full-width title, clicking the second column puts the cursor there. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Copy and paste: copying a cropped picture in a document copies only the part that is shown. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Copy and paste: text copied from a document, its text boxes, headers or notes leaves out deletions the markup view hides. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Copy and paste: a table copied from a document to another program keeps its compound numbers and other fields as text. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Copy and paste: a structure cut from a document and pasted back keeps its frame, picture and look. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Copy and paste: HTML with several tables pastes into a document as all of its tables, undone in one step. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Copy and paste: a paste still reading the clipboard when another document is shown no longer lands in that document. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: a linked SI project named in a document opened from a file is read only when asked, showing where it is (References ▸ Update from SI, Ctrl+click on an SI field, or Read SI in the Side Panel), as Word asks before updating links to other files. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: the Page panel changes the section of the page whose header or footer is being typed in, not the section the body's cursor is in, and the change is kept when typing in the header ends. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Document: after a structure is put into a table cell from split view, typing goes after it instead of replacing it. ([#956](https://github.com/nathanohare/Chemweave/pull/956))
- Canvas: electron counting gives a charge-separated azide drawn M–N⁻–N⁺≡N the same oxidation state and count as M–N=N⁺=N⁻ (Co(III) and 18 electrons in [Co(NH₃)₅(N₃)]²⁺, not Co(II) and 19). ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- Canvas: electron counting no longer stalls on a file whose atom has a huge charge. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- Canvas: setting a positive donor such as H₃N⁺– to L by hand in the electron count keeps the oxidation state right. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- Canvas: a Na⁺ drawn by an ionic bond on an oxide no longer takes part of the oxide's charge from the metal in the electron count. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- Canvas: an oxide bridging two unlike metals (Fe²⁺–O⁻–Fe³⁺) gives the same oxidation states whatever order they were drawn in. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- Canvas: an oxide bridging two metals no longer shows notes about a charge away from the metal. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- an HRMS adduct with a decimal in its charge, such as [M+H]1.5+, is refused instead of being read as a different charge. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- an HRMS adduct with its charge half raised, M²+ or M2⁺, is read as 2+ again. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- a very long text given as an HRMS adduct is refused at once instead of slowing the program. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- SI Project: importing an SI links a citation number written after a formula's subscript, as in CDCl₃³. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- SI Project: importing an HRMS line whose ion has no hydrogen no longer warns that it could be an [M+H]+ ion. ([#965](https://github.com/nathanohare/Chemweave/pull/965))
- Analysis panel: very polar large molecules, salts drawn as ions and oligosaccharides no longer show a water solubility of billions of mol/L, or the Henry's law constant worked out from it; both are left out above the molarity of water itself, and the Spreadsheet's LOGS gives #N/A for them. A mass solubility past 1000 mg/mL is shown as "> 1000 mg/mL". ([#918](https://github.com/nathanohare/Chemweave/pull/918))
- Chemistry ▸ Expand Generic Structure: a group that carries a metal bonded through the middle of a ring (a ferrocenyl group, for example) now moves to the new ring position together with its metal and the metal's other ring, instead of leaving them behind. The ring being varied keeps its own metal where it was drawn. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Chemistry ▸ Expand Generic Structure: long labels (CO2tBu, TBDPS) on neighboring copies no longer run into each other, because the copies are spaced by their size with their labels. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Chemistry ▸ Expand Generic Structure: each copy now has its own chiral flag when the structure had one, and keeps the circled charges, lone pairs, radical dots, orbitals and ring fills that were stuck to the structure's atoms. A charged atom drawn with a circled plus or minus no longer loses its charge on the copies. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Chemistry ▸ Expand Generic Structure: a structure drawn with longer or shorter bonds than the drawing's bond length (scaled by hand, or pasted from a bigger drawing) now gets its group at the right distance and its copies spaced to match, instead of using the drawing's bond length. ([#917](https://github.com/nathanohare/Chemweave/pull/917))
- Document: a PDF page that could not be drawn now keeps its "could not be drawn" box when the document is saved as a Word (.docx), OpenDocument (.odt) or Rich Text (.rtf) file, instead of being left out. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Canvas: Chemistry ▸ Labels and Numbers ▸ Number Compounds and Add ID Label no longer give a structure with R1 and the same structure with R2 (or Ar) one compound ID, and the ID label check no longer takes them for the same compound; copies with the same R group still share their ID, also when the group is written in another label (OR1 and a drawn O–R1, CO2R and COOR). ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Canvas: Map Atoms on a big structure whose rarest element leaves in the step (a lone chlorine replaced, say) maps the rest of its atoms instead of leaving all of them unmapped. ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- Canvas: Map Atoms on one reaction step keeps the map numbers its starting materials already have from the step before, keeps the number of a product atom it doesn't pair, and gives new atoms numbers after every number in the drawing, so the steps no longer clash; its message counts the atoms mapped rather than the highest number. ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- Slides: Animate Reaction shows the charge of an atom whose charge is drawn as a circled sign (⊕, ⊖ or a radical-ion sign), in the Morph animation and in the Whole Scheme animation; Whole Scheme now also shows the other signs drawn on the structures, such as lone pairs, radical dots and partial charges. ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- Slides: Animate Reaction ends with the right label when a label that keeps its atom changes (BnO to HO no longer ends reading "HBn"). ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- SI Project: a general procedure whose text can't be read is shown locked, so typing in the empty box can no longer save over its file. ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- Files: while a structure is drawn in a Canvas tab's place (for the Knowledge Base's Draw window, an Energy Diagram, a cell or a figure), the tab's recovery copy is no longer made from that structure. ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- SI Project: an AI assistant's change that fails before anything is saved no longer undoes the change before it that has the same name. ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- Document: Open PDF in the References window opens only PDF files from your library, so a shared library file can no longer name a program for it to start. ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- Document: EndNote citations from two EndNote libraries that happen to share a record number are kept as separate references, and a citation of the same record whose DOI is written another way still finds its reference. ([#950](https://github.com/nathanohare/Chemweave/pull/950))
- Analysis: electron counting reads an O, S or N bonded only to metals as oxide, sulfide or nitride, so permanganate and chromate drawn with O⁻ on single bonds get Mn(VII) and Cr(VI), and Fe⁺ with an O⁻ is an Fe(II) oxo. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- Analysis: electron counting leaves a charged group out on a ligand's arm (the sulfonate of a water-soluble phosphine, a carboxylate on a ferrocene ring, a charge-separated perchlorate or mesylate) out of the metal's oxidation state and electron count; the complex's full charge is still shown, with a note. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- Spreadsheet: the Hammett functions read hydrogen at a marked position, as 0, when another atom of the core differs from the structure's, instead of failing. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- Energy diagrams: open-shell and R-prefixed double hybrids in a Gaussian log (UB2PLYP, ROB2PLYP, UmPW2PLYP) give their full energy, not the SCF energy. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- Energy diagrams: a double hybrid in a Gaussian log that the program doesn't read is flagged as not read, instead of its SCF energy being taken. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- SI Project: a bracketed ion that starts with a group, such as [(C5H5)2Fe]2+, is read with its charge instead of as two ions with one charge, so its calculated m/z is right. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- SI Project: importing HRMS with only a sodium, potassium or lithium ion formula, such as C8H8NaO2+, reads it as the [M+Na]+, [M+K]+ or [M+Li]+ adduct of the formula without the metal, not as [M+H]+, and warns that both readings fit. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- SI Project: importing an adduct written without brackets and with a plain charge, such as M−H+, keeps the charge as written ([M−H]+), not the opposite. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- Analysis: an adduct with a raised mass number, such as [M+⁷Li]+, is weighed with that isotope instead of being read as seven lithium atoms. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- SI Project: importing text with superscripts such as sp³, 10⁴, η⁵ or t₂g⁶ no longer turns them into citations of the reference with that number. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- Analysis: electron counting never gives an automatic oxidation state above the metal's group number (fewer than no d electrons); a drawing that would is shown at the group number with a note. ([#952](https://github.com/nathanohare/Chemweave/pull/952))
- Canvas: Shift+A and typing Ac on an atom make an acetyl label, not actinium (Pr, Np and Ts typed on a chain end are propyl, naphthyl and tosyl too); typed on an atom with more bonds they stay elements, text Ac turned into an atom is acetyl too, and picking actinium from the periodic table still makes actinium. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Canvas: typing a label such as C2H3 or O2H keeps the label instead of turning the atom into a single carbon or oxygen. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Canvas: relabeling an atom shown with a radical cation or radical anion sign keeps its charge. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Canvas: an atom with a mass number (¹³C, ¹⁸O) shows the number raised before its symbol, so it no longer looks like the natural element. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Canvas: a radical read from a file or a SMILES with no dot drawn now shows its radical dot (a singlet carbene its pair of electrons, a triplet carbene two separate dots); a dot drawn by hand is used instead, and a dot beside a neighboring atom no longer hides it. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Canvas: Contract Label on a charge-separated group such as a nitro group no longer adds the charge a second time, and the charge signs drawn on the group's atoms go with them. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Canvas: an attached systematic name is worked out again when a stereocenter is inverted or the structure is mirrored (a chair drawing too), so an (R) name no longer stays on the (S) structure. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Canvas: Flip Horizontal and Flip Vertical, Preserve Stereochemistry (and Match Orientation of First, flipped Clean Up layouts and 3-D Rotation) turn a ring-fusion H-Dot into an H-Dash and back, so the ring fusion keeps its configuration. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Canvas: drawing a ring with one stereocenter (such as 2-methylcyclohexanone) as a chair or boat shows an undefined group with a wavy bond instead of giving it a configuration. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Copy and paste: Copy Reaction as SMILES keeps AND and OR stereo groups, so a racemate is no longer copied as one enantiomer (the reaction SMILES offered to the Assistant keeps them too). ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Copy and paste: pasting a reaction, or pasting or copying a structure into a drawing that already has stereo groups, keeps each structure's AND and OR groups separate instead of merging them. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Design: the energy diagram's structure of a transition state no longer draws a moving hydrogen twice, and one left out of the drawing is still counted in its atom's label. ([#951](https://github.com/nathanohare/Chemweave/pull/951))
- Charts: a chart change undone with Undo on the ribbon while the chart pane is open no longer comes back, when you save or a moment after a change still being made in the pane. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Charts: Copy and Cut in the chart pane's data grid with a whole column, a whole row or the whole sheet selected work at once instead of freezing the app. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Energy Diagram: free and electronic energies are never mixed on one axis: importing a second pathway's files without frequency jobs changes every pathway to electronic energies, and choosing ΔG or ΔH on the axis when a file has none leaves every pathway, and the axis, as they were. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Lab Calculator: typing the limiting reagent's amount no longer changes the amount already typed for the reagent; the equivalents follow it instead. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Gel: adding a marker lane to a gel that has bands keeps their sizes (a 3 kb band stays 3 kb): the marker's sizes are given in the gel's unit, and a protein marker is not added to a gel whose bands are in bp or kb, nor a DNA ladder to one in kDa. A gel with no bands yet takes the marker's unit. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Spreadsheet: Format Painter onto whole columns, whole rows or the whole sheet works at once instead of freezing the app. A format of one look covers them to the end of the sheet; a block of different formats is repeated over the rows and columns in use. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Library: Attach PDF… always keeps the PDF inside the library's PDF folder, even when a shared library file gives a reference an odd id, and Open PDF never reads a file outside that folder. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Files: Word 97-2003 documents, Excel 97-2003 workbooks and embedded objects are read from the file's own contents, not from those of another object embedded inside it. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- AutoSave: after a file changed on disk, Open Their Version keeps AutoSave paused, so the next save asks before writing over their version, and the notice stays so you can still choose once you have compared the two. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- AutoSave: a file that goes missing for a moment (a sync, a drive briefly offline) pauses AutoSave, even in the first seconds, and if it comes back changed you are asked what to do instead of having it overwritten. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Files: reloading a file changed on disk no longer throws away edits made while it was being read, or reopens a tab closed meanwhile, and Reload on the notice asks again if you have made changes since the notice appeared. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Library: Sync with Zotero no longer puts your API key in the web address, so it never shows in an error message or a log, and the desktop app never sends it on to another site. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Spreadsheet: saving an SD file whose first record has no structure keeps the column headers and that record, also after Unfreeze Panes or with a title row typed above the headers. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Spreadsheet: data items in an SD file (such as 1.50, 00123, a date or text starting with =) are kept exactly as written when the file is opened and saved again, and numbers among them still sort and add up as numbers. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Canvas: after saving a CDXML file, later changes to the document style or background are written by the next save. ([#946](https://github.com/nathanohare/Chemweave/pull/946))
- Canvas: Chemistry ▸ Contract Label no longer drops the wedges, hashed bonds or E/Z double bond of a group; it now says it can't keep them and leaves the group drawn out. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: Chemistry ▸ Contract Label no longer deletes atoms joined to the group only by a dative, hydrogen or ionic bond; it asks for a group joined by ordinary bonds instead. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: Chemistry ▸ Contract Label on a pyrrole, indole or imidazole ring drawn with aromatic bonds keeps the ring aromatic, with its NH, instead of saving it as a saturated ring. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Files: a molfile's abbreviation (superatom group) whose atoms carry a mass number or a radical the label doesn't show opens drawn out, so the isotope or radical is kept. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: Chemistry ▸ Expand Label on a salt written as one label (KOtBu, NaBH₄, LiAlH₄) draws both ions, not only the metal. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Files: structures made from SMILES (File ▸ Export ▸ Batch Convert… and other structures the chemistry engine draws) no longer get a Rac flag when Preferences reads wedges without a flag as one enantiomer. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: changing an atom's Charge in the Style panel now updates a charge shown in a circle (⊕ becomes ⊖, and the circle goes when the charge is 0 or more than one), instead of leaving the old circled sign showing the opposite charge. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Files: opening a CML file that marks ordinary atoms with a spin multiplicity of 1 no longer turns them into radicals. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: templates saved with Chemistry ▸ Abbreviations and Templates ▸ Save as Template keep their atoms' isotopes (such as ¹³C) and radicals. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: the Ra/Sa labels of biaryls, allenes and alkylidenecycloalkanes now rank groups whose first atoms tie by looking at their higher-ranked branches first, so the label no longer depends on the order the bonds were drawn in. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: the S of a thiophene (and Se or Te) drawn with aromatic bonds no longer shows an H, and Add Explicit Hydrogens no longer gives it one. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: a P(=O)(OR)₂ or SO₂R group bonded to a metal (such as Pd) no longer shows a hydrogen that isn't there on its P or S. ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: group labels that begin like a metal's symbol, such as PtBu2, MOMO or Ala, are no longer treated as metals (in electron counts and in bonds written to files). ([#948](https://github.com/nathanohare/Chemweave/pull/948))
- Canvas: Import Structures from Picture reads only the part of a cropped picture that shows, so the part cut off is never read or sent to a linked AI model. ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- Import Structures: a wedge or hashed wedge read from a picture now starts at the atom that can be its stereocenter (one with three or more bonds and no double bond; between two stereocenters, the one without another wedge), whichever atom the reader found first. ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- Import Structures: hydrogens written in brackets are kept, so a radical such as the ethyl radical is placed as a radical instead of ethane; a stereocenter read with a bond missing is flagged for checking instead of being made a radical. ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- Import Structures: a D or T read in a structure from a picture is placed as deuterium or tritium instead of ordinary hydrogen. ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- Web version: Make Editable can read the text of a scheme again; the text reader's model was saved under a name it could not find. ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- Insert ▸ Structure from Sequence: the example beside the "Small letters are D-amino acids" box now matches what is drawn (AfA is L-Ala, D-Phe, L-Ala). ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- NMR: a CH₂ shown as two rows no longer gets a second geminal coupling when its protons already couple to each other. ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- NMR: the two rows of a terminal =CH₂ each show one coupling across the double bond (trans or cis), without an invented 12.5 Hz geminal coupling. ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- Analysis panel: a density or vapor pressure written as a range (0.86-0.88 g/cm³, 10-12 mm Hg) or with its uncertainty (1.2±0.1 g/cm³) is read by its first value, not as a negative number or the uncertainty. ([#947](https://github.com/nathanohare/Chemweave/pull/947))
- Spreadsheet: an Excel PivotTable whose report filter shows one item opens showing that item, not another one, when Excel had sorted the filter's list. ([#949](https://github.com/nathanohare/Chemweave/pull/949))
- Design: rotated thermal ellipsoids in a copied or saved vector picture stay rotated, as on the screen. ([#949](https://github.com/nathanohare/Chemweave/pull/949))
- Spreadsheet: a number typed with another unit into a cell that shows a unit (500 µL into an mL cell) is converted to the cell's unit; a unit the cell can't show stays as text, as in Excel, instead of being used as the wrong number. ([#949](https://github.com/nathanohare/Chemweave/pull/949))
- Spreadsheet: Paste Values of a spilled array pastes every value it showed, not only the first. ([#949](https://github.com/nathanohare/Chemweave/pull/949))
- Spreadsheet: Paste Formatting or Paste Values after Cut no longer empties the cut cells; as in Excel, they ask you to copy the cells instead. ([#949](https://github.com/nathanohare/Chemweave/pull/949))
- Spreadsheet: Flash Fill no longer types over a drawn structure (or a formula showing nothing) in the column it fills. ([#949](https://github.com/nathanohare/Chemweave/pull/949))
- Spreadsheet: Remove Duplicates no longer removes different structures or results that are still calculating; it keeps them and says so. ([#949](https://github.com/nathanohare/Chemweave/pull/949))
- Spreadsheet: Insert ▸ Isotope Pattern reads text such as C10 that is both a cell and a formula as the formula when that cell holds no structure or text, instead of reading the empty cell. ([#919](https://github.com/nathanohare/Chemweave/pull/919))
- Analysis panel: the isotope pattern of a compound labeled with 13C, 15N, 18O or another stable isotope starts at its labeled mass, matching the m/z shown; one labeled with tritium is weighed at tritium's own mass rather than as ordinary hydrogen; one labeled with an isotope the table has no mass for (14C) shows no pattern instead of a wrong one, and ISOMZ and ISOABUND say so too. ([#919](https://github.com/nathanohare/Chemweave/pull/919))
- Files: a ChemDraw file with a compressed picture that would unpack to an enormous size no longer stalls the app while opening; the picture is left out. ([#919](https://github.com/nathanohare/Chemweave/pull/919))
- Canvas: typing a new label over a contracted label (Chemistry ▸ Contract Label…), or changing it in the Style panel, now makes the atom stand for what the new label says, instead of still expanding, naming and weighing it as the old group. Delete on an atom now also clears its contracted group and isotope, and Delete on a carbon with a radical takes the radical off. ([#924](https://github.com/nathanohare/Chemweave/pull/924))
- Canvas: Ar and Het labels are now treated as groups that could be anything, like R: the Analysis panel shows the core's formula without masses and no longer looks these structures up on PubChem or names them by itself, and Chemistry ▸ Polymers and R-Groups ▸ R-Group Table… offers Ar and Het as columns. ([#924](https://github.com/nathanohare/Chemweave/pull/924))
- Spreadsheet: a small ring written as SMILES, such as oxaziridine (C1NO1), in a structure cell or typed as text is no longer read as a molecular formula, so ISOMZ and ISOABUND give its right mass and isotope pattern. Typed formulas such as C₂H₆O still work, and Insert ▸ Isotope Pattern… now also takes SMILES typed as the compound. ([#924](https://github.com/nathanohare/Chemweave/pull/924))
- Canvas: Delete on an atom with a radical dot, a radical-ion symbol or a circled charge beside it now takes the symbol away with the radical or charge, instead of leaving it drawn beside a plain atom. A contracted label typed over no longer passes its group's isotope on to the new label. ([#924](https://github.com/nathanohare/Chemweave/pull/924))
- Canvas: numbered and primed Ar and Het labels (Het1, Ar') are treated as groups that could be anything, as Ar and Het are. Chemistry ▸ Expand Label no longer turns Ar or Het into a * atom, and a contracted label whose group has an open position (OR1) no longer gets masses in the Analysis panel. ([#924](https://github.com/nathanohare/Chemweave/pull/924))
- Spreadsheet: formulas typed as C10NO10, Na[37Cl] or [37Cl]- are read as formulas by ISOMZ, ISOABUND and Insert ▸ Isotope Pattern…. The Isotope Pattern table now goes on the sheet it was asked for even if another sheet is showing when it is ready, shows typed SMILES as their formula, and takes CXSMILES and formulas typed with real subscripts. ([#924](https://github.com/nathanohare/Chemweave/pull/924))
- Files: a molfile or SD file whose stereochemistry is given only by 3-D coordinates (a conformer from a modeling program, with no wedges) keeps its stereocenters and double-bond geometry when it is opened, pasted, opened as a Spreadsheet, converted with Batch Convert or typed into a structure cell; the structure is laid out flat with wedges. ([#920](https://github.com/nathanohare/Chemweave/pull/920))
- Document: a picture whose embedded data names its type in capital letters (such as IMAGE/PNG) is now kept when the document is saved as a Word (.docx) file, instead of being left out. ([#968](https://github.com/nathanohare/Chemweave/pull/968))
- Spreadsheet: a picture whose embedded data carries an extra setting such as a character set, or an SVG picture not stored in base64, is now kept when the workbook is saved as an Excel (.xlsx) file, instead of being left out. Excel may show such an SVG picture blank, since it looks for a PNG copy beside it. ([#968](https://github.com/nathanohare/Chemweave/pull/968))
- Spreadsheet: Find, Replace All and SEARCH with a wildcard such as `a*b` now answer at once in very long cells, instead of taking about half a second for each cell of 32,767 characters. ([#968](https://github.com/nathanohare/Chemweave/pull/968))
- Spreadsheet: a "" typed where a number or TRUE or FALSE is wanted now gives #VALUE! as in Excel, so MATCH(x, range, "") no longer turns into an exact match, and VLOOKUP, TEXTJOIN, INDEX, XMATCH, TAKE, DROP and OFFSET no longer read a "" as 0 or FALSE. ([#968](https://github.com/nathanohare/Chemweave/pull/968))
- Spreadsheet: AND(TRUE,) and OR(FALSE,) now give FALSE instead of #VALUE!, and SUMIF(…, "") and AVERAGEIF(…, "") no longer use the tested range as if the sum range were left out: they give 0 and #DIV/0!, as with a cell holding "". ([#968](https://github.com/nathanohare/Chemweave/pull/968))
- Spreadsheet: a picture set inside its box in Excel (a crop with a negative side) now shows, prints and saves back inset instead of stretched over the whole box, a crop written with percent signs is no longer lost, and a damaged crop can no longer move a picture out of sight. ([#968](https://github.com/nathanohare/Chemweave/pull/968))
- NMR: on Balanced quality, cyclohexane and other rings with many protons at the same shift no longer plot as a wide multiplet; equivalent protons give one line, as on Accurate. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- Analysis panel: cyanoguanidine and other N-cyano, N-nitro or N-nitroso guanidines, amidines and imines, and N-nitroso amines, are no longer listed as strong bases in the pKa estimate. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- Analysis panel: ammonia's missing boiling-point estimate now says why in plain words instead of mentioning a ring nitrogen. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- Analysis panel: very large molecules no longer show a negative or absurdly high critical temperature, critical pressure or vapor pressure, or a negative melting point or heat of vaporization or fusion; each estimate is left out where the method does not apply. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- NMR: on Balanced and Accurate quality, both ends of a symmetric molecule, such as a chain with a CF3 group at each end, are simulated alike. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- NMR: pointing at or clicking a multiplet in the plotted 1H spectrum highlights all of it, including the outer lines of quartets and other wide multiplets. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- NMR: fluorine drawn as 18F no longer splits the 1H signals as if it were 19F. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- Analysis panel: Joback estimates for formic anhydride count it as an ester and an aldehyde, not as two aldehydes and an ether. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- NMR: on Balanced and Accurate quality, a branched molecule is simulated the same whatever order its atoms were drawn in, also when its neighboring groups have the same coupling but different numbers of protons. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- NMR: pointing at or clicking a wide multiplet labeled m, such as the CH next to three CF₃ groups, highlights all of its lines. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- NMR: the plotted 1H spectrum of a very long fluorinated chain is computed many times faster. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- Analysis panel: an N-nitroso hydrazine or N-nitroso hydroxylamine no longer gets a hydrazine or hydroxylamine base site in the pKa estimate. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- SI Project: a spectrum file added to a compound gets the nucleus its name gives, for every nucleus in the NMR lists (²⁹Si, ¹⁵N, ²H, ⁷⁷Se, ¹¹⁹Sn, ¹⁹⁵Pt too) and another isotope followed by "NMR" (7Li NMR), so a ²⁹Si{¹H} spectrum is no longer added as ¹H. A formula or a name's indicated hydrogen (1H-indole) in the file name is not read as a nucleus. ([#925](https://github.com/nathanohare/Chemweave/pull/925))
- SI Project: spectrum files named for COSY, HSQC, HMBC, HMQC, NOESY, ROESY, TOCSY, HOESY, DOSY, INADEQUATE or HETCOR (also gCOSY, edHSQC, HSQCAD and dqfCOSY), or "2D NMR", are added as 2D NMR; a 1D NOESY is not. ([#925](https://github.com/nathanohare/Chemweave/pull/925))
- Slides: Review ▸ Compare tells a stereocenter from its mirror image by the way its groups go around it, so a structure flipped with its wedges turned to hashes, drawn with its wedge on another bond, or drawn with a hollow wedge for a filled one no longer shows as changed, while a mirror image, two groups swapped or a diastereomer still does. ([#925](https://github.com/nathanohare/Chemweave/pull/925))
- Canvas: a highlight's shadow with a large blur no longer stops the drawing from being drawn, and the shadow looks the same in pictures and copies as on screen. ([#925](https://github.com/nathanohare/Chemweave/pull/925))
- Canvas: a rounded box whose file gives it a negative corner radius or shadow size opens and draws, as a box with square corners. ([#925](https://github.com/nathanohare/Chemweave/pull/925))
- Document: an OpenDocument text (.odt) table with more than 5,000 rows opens whole; only a table past a million cells is cut short, and the app says so. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Files: a small damaged or hostile Office file whose parts point many times at the same stored data is refused before it is unpacked, instead of filling memory. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: a Word 97 (.doc) file no longer reads a formatting setting from the bytes past the end of its run's settings. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: a page break right after a table in a Word 97 (.doc) or RTF file goes before the next paragraph, not before the table. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: text deleted with Track Changes inside a cross-reference or form field in Word is no longer added to the text it shows. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: a table drawn here keeps its cell shading in Word, and shading taken off in Word is taken off here when the file is opened again. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: a watermark in a Word header whose first paragraph holds a text box goes in the header paragraph itself, not inside the text box. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: OpenDocument styles of different kinds with the same name (a paragraph style and a character style) no longer replace each other. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: an OpenDocument list numbered by its paragraphs' style opens as a numbered list, not a bulleted one. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: saving as OpenDocument text with a picture of a kind it can't hold (such as WebP) leaves the picture out and says so, instead of leaving it out silently. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: text and highlight colors are written safely into OpenDocument files. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Files: a file packaged in a Word or PowerPoint object whose icon caption has no file type is named by its file name, so it opens in the right program. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Files: an embedded object whose packaged file is damaged is still opened from its other parts when it can be. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Slides: in PowerPoint comments, a reply to a reply stays under its comment. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Slides: a PowerPoint comment with an @mention keeps its bold, italic and other text looks. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Slides: a change made here to the number of columns of a text box from PowerPoint is saved back to PowerPoint. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Slides: a first-line indent set in PowerPoint without a left indent is kept when the slide is saved again. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Slides: numbered lists saved to PowerPoint renumber there when an item is added or removed, instead of keeping the old numbers. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Files: an embedded object's file type is checked before it is written into a saved Word or PowerPoint file. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Document: a Chem4Word structure copied in Word and changed here no longer shows the old structure in Chem4Word. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Files: File ▸ Export ▸ Export Picture…, File ▸ Export ▸ Batch Convert… and Copy as SVG put only the shown part of a cropped picture in an SVG, not the whole picture. ([#937](https://github.com/nathanohare/Chemweave/pull/937))
- Files: a PDF with a very long run of digits in it no longer makes Chemweave stop responding while it looks for an attached drawing. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Files: a PDF with many attachments finds an attached drawing among the first ones again, and one whose other attachment holds text that looks like part of a PDF still opens with its drawing. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Copy and paste: pasting text that starts with a great many DOCTYPE lines no longer makes Chemweave slow to respond. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Files: a ChemDraw or SVG file whose DOCTYPE has declarations of its own, with brackets, quoted text or comments in them, is told as a drawing when pasted or opened as a picture, and is read by SI projects and the manuscript check. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Copy and paste: a molfile with no tab in it pastes as a structure again when the clipboard also holds a web page's table around it, such as a numbered code listing. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Copy and paste: on the canvas, an old molfile without a version stamp and a reaction SMILES with CXSMILES extras after a tab paste as structures, not tables, and cells that only start with a molfile's last line paste as cells. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Copy and paste: a CXSMILES with a tab in it, copied from another Chemweave window, pastes as its drawing again instead of as its SMILES text. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Document: a CXSMILES or reaction SMILES with a tab before its extras pastes as text, not as a two-cell table. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Files: an abbreviation saved by an older version and written turned round in a CDXML file (SCl written as ClS) adds only the name it was typed as to the abbreviations when the file is opened. ([#941](https://github.com/nathanohare/Chemweave/pull/941))
- Files: a crossed double bond (E or Z not known) is saved in molfiles, SD, RXN and Ketcher files as "cis or trans", and a file that marks a double bond so opens with it crossed, rather than as a plain double bond whose geometry the drawing seemed to give. Structures made from SMILES or names still get plain double bonds. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: crossed double bonds also stay crossed in SD files read into the Compound Library and in structures kept in an SI project (drawn crossed, or from another program's file). ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: an atom with a typed label (such as CH2) keeps its isotope and its radical in molfiles and in the SMILES and formulas worked out from it. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: ferrocene and other hapto (η) complexes are saved in molfiles, SD and RXN files with their hapto bonds (V3000 multicenter bonds), so the metal stays bonded to its rings with no made-up charges, and they open again that way; variable attachment points too. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: a variable attachment point over an odd number of ring atoms no longer gives the ring and its group made-up charges in formulas, SMILES and saved files. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Copy and paste: Copy as Molfile, Export Molfile and converting a folder to molfiles write what File ▸ Save As MOL writes, keeping labels, dative and hapto bonds, enhanced stereo and the chiral flag. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Copy and paste: a structure with an "and" or "or" stereo group (a racemic center, say) is copied and saved as SMILES with the group kept, written as extended SMILES (CXSMILES, such as C[C@H](N)C(=O)O |&1:1|), rather than as one enantiomer; SMILES list files with such lines open again with the group. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Copy and paste: a reaction SMILES with an "and" or "or" stereo group pastes back with the group on its structure; other extended SMILES fields of a reaction that belong to no one structure are named in a note. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- SI Project: after a crash, the unsaved changes to a project opened from a zip of its folder are offered back instead of being deleted, and a working copy whose project could not be found is kept instead of being deleted, unless everything in it was saved. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- SI Project: a leftover working copy with no project in it and no record of what it was (an unpack cut short) is deleted once it is more than 14 days old; one recorded as having unsaved changes is always kept. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: chemweave convert never writes over a file it has yet to read in the same run, or over the file being read under another name, even with --force. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Desktop app: saving a drawing, document or SI project keeps the file's permissions on Mac and Linux, so a file only you could read stays private. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- SI Project: saving a project as a file never includes the saved AI keys, and moving files in a project never touches them. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: changes made while a file is being saved or AutoSaved stay marked as unsaved, two saves of one file finish in order so the newer one is kept, a presentation saved while you go to another slide or tab keeps its own slides, and an AutoSave that comes round while Save As is writing saves to the new file (or not at all, when the new file is one AutoSave leaves alone) instead of to the old one. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- SI Project: Project ▸ Reload Project waits for a save in progress, keeps a read-only project read-only, no AutoSave runs while it asks whether to drop your changes, and closing a project waits for its save before letting the project go; Save As never saves a read-only project over its own file. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: Clean Up Structure no longer turns a trans double bond in a large ring (such as (E)-cyclooctene) into cis; when no tidy layout keeps it, the structure is left as drawn. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: Clean Up Structure and Clean Up Options keep stereocenters drawn with plain bold, hashed or dashed bonds, the flipped options included. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: Clean Up Structure no longer gives cis or trans to a double bond drawn straight on, whose configuration wasn't given. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: in a structure with two rings drawn as chairs, the second chair's stereochemistry is now kept when the structure is read, copied or saved. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: drawing a cyclohexane as a chair reads plain dashed bonds as stereo bonds, as the rest of the app does, and a group drawn without a wedge, on a ring carbon that makes cis or trans with another, is drawn with a wavy bond on the chair instead of being given a face (a group that makes no cis or trans, as in 4-methylcyclohexanone, stays a plain bond). ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: a chair turned half round on the page is no longer read as its mirror image. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a wedge that ChemDraw saved from its wide end is saved the right way round after it is edited (recolored, for example), and the label character it meets stays with its atom. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: Flip, Preserve Stereochemistry with an auto-fit frame selected now swaps the wedges and hashes of the structures inside the frame too, and a plain flip of the frame says that it made the mirror image. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Document: Make Editable on a picture that is rotated or flipped on the page makes the structure turned and flipped as the picture is shown, so a mirrored picture gives the structure that is seen. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: Flip with Preserve Stereochemistry, Orient Like and the flipped choices in Clean Up Options turn a plain dashed stereo bond into a bold one, as they turn hashed bonds, so the molecule stays the same; a bold or hashed bond that is an edge of a ring (the front of a Haworth drawing) stays as it is. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: when Clean Up Structure leaves a structure as drawn to keep the geometry of a double bond in a large ring, it says so instead of saying the structure is already tidy. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: Clean Up keeps a stereocenter shown only by a bold or hashed ring bond: when the new layout puts that center the other way round, the ring bond is turned over (bold to hashed) so the molecule stays the same. Only a mirror image of the whole structure keeps a ring's bold edge as it is. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Spreadsheet: Remove Duplicates and Advanced Filter's unique records no longer treat different molecules as repeats: a drawn structure matches only itself, and so does an entry that reads as a molecule in a column of molecules, so benzene (c1ccccc1) and cyclohexane (C1CCCCC1), or Co and CO under a Formula heading, stay apart. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Spreadsheet: Remove Duplicates still ignores capitals, as Excel does, in words, single letters and IDs such as Sample1 and sample1 or Lot3 and LOT3, and in any column without a SMILES, structure or formula heading or plain SMILES in most of its entries. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Spreadsheet: the Stock solution calculator template keeps its purity as a percentage, so 95% and 95 both mean 95%, 1 means 1%, and 99.5% shows as 99.5% instead of 100%; a purity of 95 pasted, or set from the command line or by an AI assistant, is read as 95% too. Typing a number into any cell already formatted as a percentage now works as in Excel: 95 becomes 95%. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Spreadsheet: font names, colors and alignment read from a workbook can no longer add their own HTML or styles to Print Preview, printed pages or copied cells. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: saving a sheet as CSV puts an apostrophe before text that starts with =, @, a tab or a return, or with + or - followed by what reads as a formula (+A1, -SUM(...)), so a spreadsheet program opening the file shows it instead of running it. Text such as -, +/- or -OH, and numbers such as -5, are saved as they are. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: an atom label typed with its hydrogens first (HN, H2C) is saved and copied as that atom with the hydrogens it shows, as NH and CH2 are, not with the hydrogens the valence rule gives and not as an abbreviation. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Canvas: Insert as Picture, offered after placing the drawing kept inside a picture, no longer undoes steps in a document, spreadsheet, SI project or presentation, or in another drawing; once something else has changed it says so and changes nothing. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a reaction step saved in a ChemDraw file is kept as the one step when the file is saved again, instead of a new copy being added beside it each time (and changes to it being lost when the file was opened again). ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a Chem4Word structure in a Word file with an atom that has no place on the page stays as Chem4Word's own picture instead of opening without that atom (and losing it from the file when saved), and a bond is never joined to an atom of another molecule that has the same name. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: Chem4Word structures saved from here keep quadruple bonds quadruple when the file is opened here again instead of making them triple; Chem4Word, which has no quadruple bond, shows them as triple bonds, and saving says so. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: Chem4Word structures saved from here keep labels of several atoms (C6H5, N3) as groups instead of a single carbon or nitrogen, write attachment points as R groups and leave a ring's bond to a metal out instead of writing a carbon atom, and no longer give hydrogens to phosphines and bridging halides bonded to metals. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: Chem4Word's names for its molecules are kept for each of two molecules of the same chemistry instead of one losing its name and the other taking it, are dropped when a double bond is changed between E and Z or a stereocenter is turned into its mirror image, and are written as well-formed XML in their own namespaces. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: Chem4Word structures in Word files can no longer declare XML entities, and very large ones open and save much faster. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Copy and paste: in a browser, a drawing copied in another Chemweave window now pastes whole, with its text, arrows and shapes, instead of only its structures read from the SMILES copied beside it. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Copy and paste: in a browser, pasting a picture from another program that happens to be the same size as a drawing copied earlier now pastes that picture, not the earlier drawing; the same SMILES copied as text from somewhere else now pastes as that text. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Copy and paste: Cut no longer deletes a ChemDraw picture that can't be shown or copied here; it is left in place and the message says so. ChemDraw bracketed groups and chemical properties kept with a drawing now go with a copy and paste. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Copy and paste: drawings from ChemDraw files with large object numbers, and energy diagrams with an empty column, now paste whole between windows instead of falling back to the plainer copy. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a ChemDraw atom with no label that states its own hydrogen count (a carbene carbon, say) keeps that count instead of the usual one. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: ChemDraw CDX files with very long text, text in a non-Western font's character set, a property given twice or an object tag's value written before its type now open with the right text and values. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a ChemDraw reaction's atom-to-atom map is read along a chain of steps whatever order they come in, alongside map numbers set here, and with the hand-set and automatic maps each read in pairs; deleting a mapped atom no longer shifts the rest of the map. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a curved reaction arrow keeps its reaction step when saved as ChemDraw CDXML. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a damaged ChemDraw file opened anyway no longer brings back its unreadable part when saved; a deleted text that ChemDraw kept as a label no longer comes back as methane; a deleted structure in a table cell no longer comes back. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a new SVG or WebP picture that is still loading when you save as CDXML or CDX is waited for, so it isn't left out. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: ChemDraw tables whose cells don't line up no longer take seconds and much memory to open; no rule is drawn through a cell merged with the row under it; border widths set in ChemDraw stay after you edit a cell's text. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a filled ChemDraw curve with no arrowheads opens as a closed, filled shape. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: changes to a ChemDraw file's drawing style (bond length, line widths, fonts) and background color are now saved back to it. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a Word file with a table style whose name has an ampersand (such as "R&D") is saved so Word can open it again. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a damaged old Word document (.doc) no longer makes opening it hang. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: footnotes whose numbers are in a table cell or a text box are kept when saving as Word. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: table rows that sit inside a Word content control are no longer left out when the file is opened. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a structure whose picture was replaced in Word (Change Picture) opens as the new picture, not as the old structure, even when the new picture has the same shape; a structure whose picture Word only compressed still opens as the structure. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: Word files keep a finer record of each structure's picture, so a similar drawing of the same size put in its place (cyclohexane for benzene, say) is told apart too, and saving many structures stays quick. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: changing one copy of a Chem4Word structure no longer changes the other copies when the file is opened in Chem4Word. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: saving as RTF or OpenDocument saves tracked changes as accepted, so deleted text is no longer saved as ordinary text. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: saving as RTF or OpenDocument keeps only the part of a cropped picture that is shown, so the cropped-away part is not in the file; cropped SVG pictures are kept this way too. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a line break (Shift+Enter) in a Word list item stays a line break when the file is saved, instead of becoming a new paragraph. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: OpenDocument tables with repeated cells or rows open with every cell in its own column, and empty rows repeated at the end of a table are left out. Very wide or damaged tables from other programs open at most 63 columns wide (Word's limit), with a note saying so; a table made in Chemweave opens with all its columns from Word, RTF and OpenDocument files. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: a table from a Word, RTF or OpenDocument file marked as made in Chemweave opens at most 1024 columns wide and with at most a million cells, with a note, so a damaged or made-up file can't stop the program responding. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: Word text with strikethrough keeps it when double strikethrough is turned off beside it, text that turns off its style's double strikethrough shows none, and a document password's spin count of 0 is kept. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Documents: OpenDocument (.odt) files saved here open in LibreOffice again; the file's first entry was packed in a way LibreOffice refuses. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Slides: a damaged PowerPoint file whose saved data says it has billions of pieces no longer hangs while opening. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Slides: an Excel worksheet, Word document or other program's object in a PowerPoint file is saved back as that object, with its turn, flips and link, so it still opens in its program, instead of becoming only its picture. A Word or Excel object that holds a ChemDraw drawing stays that Word or Excel object. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Slides: a ChemDraw object whose program name PowerPoint recorded wrongly is still read as its structure. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Slides: text with a picture fill no longer makes a saved PowerPoint file point at the wrong part, and shapes filled with a BMP, TIFF, EMF, WMF or SVG picture keep their picture fill when saved. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Slides: two ChemDraw objects on one slide, each with its own "&1" stereo group, keep separate groups instead of being merged into one, and structures saved in Chemweave keep their own group numbers when the file is opened again. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Slides: a PowerPoint file with damaged Chemweave data in a text box or table, or an embedded file with a very long name, still opens, and slides with many shapes, or many structures saved in pieces, open faster. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Slides: a box or oval with a shaded or see-through fill comes back as the same box or oval after saving and reopening, instead of turning into a different kind of shape; it is see-through in PowerPoint too, and keeps its shading or transparency when recolored in PowerPoint. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Slides: transparencies and gradients written as percentages in PowerPoint files (such as "50%") are read correctly. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: saving an Excel file with pictures placed in cells keeps each picture in its own cell, instead of sometimes losing or swapping them. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: in a saved Excel file, two cells with the same partly bold text no longer share the wrong formatting when only one of them is struck through, raised or lowered, or double underlined. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Files: saving a spreadsheet with formatting over a very large area (such as from B2 to the end of the sheet) is quick and no longer runs out of memory: the formatting is saved on whole columns or rows, as Excel does. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- Spreadsheet: Excel filters that show cells beginning with, ending with or not containing some text, or two such conditions together, now filter those cells instead of looking for the text with the * and ? in it. ([#904](https://github.com/nathanohare/Chemweave/pull/904))
- SI Project: Import SI now fills the HRMS, IR and enantiomeric excess of a compound page that only holds the program's own choices (ESI, [M+H]+, ATR, HPLC), instead of reporting them as kept. ([#928](https://github.com/nathanohare/Chemweave/pull/928))
- SI Project: typing in the Live Preview of a long field with a great deal of formatting puts the text where it was typed instead of putting it near the start of the formatting. Where the change can't be placed for certain, it is refused rather than misplaced. ([#928](https://github.com/nathanohare/Chemweave/pull/928))
- Document: No Markup and Original no longer show, print or export a table that the view leaves out, in the body or in headers and footers, so a table changed by Compare appears once, not twice. Tracked changes in header and footer text now show in each view as they do in the body. ([#928](https://github.com/nathanohare/Chemweave/pull/928))
- Document: the chemistry check no longer offers to turn an atom count into a charge in a formula that is already formatted, such as C₁₂H₂₅⁻. ([#928](https://github.com/nathanohare/Chemweave/pull/928))
- Spreadsheet: refreshing a query, or Refresh All, while switching to another workbook no longer writes the results into the workbook now showing. ([#928](https://github.com/nathanohare/Chemweave/pull/928))
- Slides: Presenter View no longer stops responding when a slide with a set time is the last slide. ([#928](https://github.com/nathanohare/Chemweave/pull/928))
- Canvas: a single Cl, Br, F or I in a label now bonds to the atom before it, and the groups after it bond to that atom too: ClPPh2, ClNH2 and ClOH bond to the P, N or O, and CH2ClCH3, NClMe, CHClBr and CH2ClOH no longer chain through the halogen. Labels already drawn this way read differently when opened. ([#928](https://github.com/nathanohare/Chemweave/pull/928))
- Spreadsheet: deleting, loading or making a query while switching to another workbook no longer acts on the workbook now showing. ([#928](https://github.com/nathanohare/Chemweave/pull/928))
- Energy diagrams: an excited-state energy from a TD job that follows a ground-state frequency job no longer takes that job's enthalpy and free energy (a note says so), so a diagram with it uses electronic energies; an excited state with its own frequencies keeps its free energy. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- Energy diagrams: adding files to a pathway of a diagram being edited, a file that can't be read leaves its step empty instead of moving the later species up a step. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- Canvas: Number Compounds keeps distinct generic groups separate in large batches. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- Files: MOL, SDF and RXN export uses V3000 when an R-group or isotope number is over 999, which V2000 can't hold. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- Spreadsheet: a filter reports when a wildcard pattern is too long and lets you correct it. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- Files: pictures cropped to narrow strips (down to a tenth of a percent) keep their crop when opened, displayed, or exported. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- Design: sawhorse projections keep isotopes from chemical abbreviations. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- Energy diagrams show the correct basis set when a Gaussian excited-state keyword wraps to the next line. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- Document: Clear All Formatting and Clear Text Formatting remove font and size overrides from text in text boxes, table cells, notes and headers, and keep formulas and the look of links, as in the body. ([#961](https://github.com/nathanohare/Chemweave/pull/961))
- An audience window opened (or reopened) during a slide show shows every animation step the presenter has already shown, a step still playing included, and keeps its place in a custom show that shows a slide twice. ([#967](https://github.com/nathanohare/Chemweave/pull/967))
- Timings, narration and ink kept at the end of a slide show, and the slide to carry on editing, go to the presentation that was shown and onto the slides they were made on, even when another presentation was opened, another show started, or slides were added or moved in the meantime; that presentation is marked as having unsaved changes. ([#967](https://github.com/nathanohare/Chemweave/pull/967))
- Zooming with the mouse wheel or the + and - keys while looking round a canvas slide in the slide show zooms about the pointer, or the middle of the view, instead of a point off to the side, and stops moving at the nearest and furthest zoom. ([#967](https://github.com/nathanohare/Chemweave/pull/967))
- Slides pasted from another presentation keep their citations pointing at their references, instead of showing [?]. ([#967](https://github.com/nathanohare/Chemweave/pull/967))
- Changes to a canvas slide's fills, lines, shape types, turns, paragraph alignment or text formatting made in PowerPoint are noticed when the file is opened again, instead of being replaced by the canvas as it was. ([#967](https://github.com/nathanohare/Chemweave/pull/967))
- Undo and Redo while drawing a structure in a box over a presentation take back the box's drawing, not the slide's, and drawing in the box no longer adds steps to the slide's undo list. ([#967](https://github.com/nathanohare/Chemweave/pull/967))
- PowerPoint files with more than one slide master: slides on a second master's layouts show that master's theme colors, instead of the first master's. ([#971](https://github.com/nathanohare/Chemweave/pull/971))
- A PowerPoint slide or layout that maps its theme colors its own way (a dark variant) shows its background in those colors, the master's background included. ([#971](https://github.com/nathanohare/Chemweave/pull/971))
- Each slide keeps its own footer text: a PowerPoint file whose slides have different footers opens with each slide's footer, and Header & Footer ▸ Apply puts the footer typed on the selected slides only, as PowerPoint does (Apply to All still sets it on every slide). ([#971](https://github.com/nathanohare/Chemweave/pull/971))
- A PowerPoint text box holding several equations, one per line, opens with all of them, one under another, instead of only the first. ([#971](https://github.com/nathanohare/Chemweave/pull/971))
- Canvas slides saved to PowerPoint keep Set Up Show's From and To slides and custom shows: the range and each custom show take in every slide a canvas slide is saved as, and opening the file again counts the canvas as one slide and keeps a slide a custom show plays twice. ([#971](https://github.com/nathanohare/Chemweave/pull/971))
- Comments added in PowerPoint to several of a canvas slide's keyframe slides all come back on the canvas slide as separate comments. ([#971](https://github.com/nathanohare/Chemweave/pull/971))
- Document: Delete Chart in the chart pane now deletes a chart that sits in a table cell, a text box or a footnote, as one step of Undo (before, it only worked for a chart in the text, and told you to click the chart and press Delete). ([#971](https://github.com/nathanohare/Chemweave/pull/971))
- The Notes Page view shows notes that Undo or Redo brought back, so clicking out of a notes box no longer writes the undone text back. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- Indenting or outdenting several lines at once in the Outline View keeps their bold, italic and subscript text. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- Header & Footer opened on a title slide ticks the slide number and footer that slide shows, so Apply to All from it no longer turns slide numbers off, and Apply on a title slide still hides them when "Don't show on title slide" is ticked. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- Header & Footer's Apply on one slide no longer shows a newly typed footer on the other slides, and Undo takes it back in one step. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- A Summary Zoom comes back after a section whose last slide is hidden. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- In Presenter View, clicking a video or trigger, or zooming, on the presenter's screen does the same on the audience screen even when the two windows have different shapes. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- A chart kept from Office is updated when its number formats, theme colors or other settings were changed in Office. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- A black or white screen in the slide show stays black or white while animations run, pictures or fonts finish loading, or the show's time runs out, videos are hidden under it (on the presenter's screen too), and going to another slide by number, Home or End brings the slide back. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- PDF and EPS export show CMYK JPEG pictures in their own colors: only pictures saved by Adobe programs have their colors inverted. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- Choosing black in the Font box or the text toolbar for text whose default color is white now keeps the text black. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- Leaving a comment's edit box without changing the text brings back its Reply and Edit buttons. ([#963](https://github.com/nathanohare/Chemweave/pull/963))
- Energy diagrams: a Gaussian TD-DFT, TDA, TD-HF or CIS excited-state job now gives the excited state's energy instead of the ground state's, even when its route is wrapped over lines; its level of theory reads TD-B3LYP (and so on), and when the file has no excited-state energy, or the job is CIS(D), the diagram says so. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Knowledge Base: Physical Constants no longer lists five reagents (hydrogen fluoride pyridine, urea hydrogen peroxide, Raney nickel, borane THF complex, petroleum ether) with the formula and data of other compounds. ([#945](https://github.com/nathanohare/Chemweave/pull/945))
- Desktop app: when an update can't install and Chemweave can't restart by itself, the window now offers only Close Chemweave (your tabs come back at the next start), instead of letting you go on working with AutoSave and recovery copies switched off and no question about unsaved changes on closing. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: a failed Install and Restart no longer deletes unsaved changes kept from an earlier update that couldn't be reopened. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: the portable Windows app downloads and checks an update before it gets ready to restart, so the download's progress shows and a failed download (when offline, say) leaves the app working as it was. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: when the tabs kept over an update can't be reopened after several tries, it is said once and the unsaved changes are put in a folder of their own, instead of the message coming back at every start. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: after an update, a reopened tab keeps saving a V3000 molfile, SD or RXN file as V3000, a Ketcher file named .json as Ketcher, and a macro-enabled workbook's macros. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: after an update, documents and workbooks come back at their zoom, a canvas beside a document comes back at its own zoom, a presentation left in Slide Master view comes back on its slide, other windows of a document come back in their place in the tab row, and a tab without a file (a dropped file) comes back too. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: the start after an update reopens the kept tabs before offering unsaved work to recover, and no longer offers the copies of those same tabs again. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: on Windows and macOS, opening a file by another spelling of its path (capital letters, and on Windows \ or /) goes to its tab instead of opening it twice, in Open Workspace, in the lock kept beside a file when two tabs show it, and in Recover Unsaved Work; after an update, unsaved changes to a file open already come back as a separate copy, and the message says so. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: after an update, AutoSave waits for a Save by hand before writing unsaved changes to a file (or SI project) that was moved, deleted or changed since, and unsaved changes to an SI project open somewhere else come back apart from its file. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: a file that is there but can't be opened after an update is no longer reported as not found. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Files: reloading a file that has been damaged since it was opened opens what can be read as a new drawing, so Save can't write it over the original. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Files: AutoSave leaves RTF and OpenDocument files alone, since they keep a document's structures only as pictures; Save still saves them. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: if keeping the tabs for an update fails, closing the window asks about unsaved changes again, and a downloaded portable update that won't be installed is let go. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: a change typed while the tabs reopen after an update is still copied for recovery, instead of being taken for part of the reopened copy. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: when keeping the tabs for an update fails, the tabs kept by an earlier update that couldn't be reopened keep their count of tries (also when the next update is kept) and the note about why the update didn't install. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Desktop app: on Mac and Linux, a backslash in a file's name is no longer taken for a folder break, so lock files, workspaces, links, Find in Files, the compound library, SI project folders and CSV sheet names use the real file. A link written on Windows with backslashes still opens on a Mac, and a link beside a file at the top of a Windows drive keeps its backslashes. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Slides: saving while Slide Master view is open now saves the changes made to the master and layouts, so closing the presentation afterwards no longer loses them. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Design: a sawhorse projection of a bond to oxygen, nitrogen or another atom (including one written as a label such as OMe, NMe2 or NH3+) now draws those atoms with their charge and isotope, and with no extra hydrogens, instead of showing both ends of the bond as carbon, including the small sawhorse in a torsional energy chart. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Spreadsheet: a "" given as an argument, typed or from a cell holding ="", is now empty text rather than left out, so XLOOKUP(…, "") and FILTER(…, "") show a blank cell when nothing is found, REDUCE("", …) starts from empty text, and ROW(""), INDIRECT(…, "") and LEFT(text, "") no longer use their default. An empty slot, as in ROUND(A1,), still counts as left out. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Spreadsheet: a formula typed in Excel into a cell where a chemistry formula, a structure or a property value was saved is kept on opening, even when it shows the same value. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: cells added or changed in Excel on a dashboard's sheet are no longer lost on opening: the sheet as Excel saved it goes beside the dashboard, and the app says so. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: a table, PivotTable, data table or chart made in Excel no longer shares an internal number with one made here, so Convert to Range or a PivotChart can't act on the wrong one. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: a dashboard chart with error bars of different sizes up and down keeps them different when saved for Excel. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: polynomial trendlines of order 4, 5 and 6 can be added and are kept through Excel files, instead of opening as order 2, and fit x values far from zero (such as temperatures in kelvin) accurately. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: a formula that uses chemistry through a defined name (a name standing for =MW(A1)), or uses SIGMA, is saved for Excel as its value, as other chemistry formulas are, instead of as a formula Excel shows as an error. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: an AutoFilter changed in Excel opens as Excel left it, instead of going back to the copy saved here. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: a PivotTable whose source or hidden items were changed in Excel opens as Excel left it, instead of going back to the copy saved here. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: a long drop-down list edited in Excel opens with Excel's items, instead of going back to the copy saved here. ([#955](https://github.com/nathanohare/Chemweave/pull/955))
- Spreadsheet: refreshing a query whose new results have a column with the same name as a column you added by hand keeps your column (its header is numbered, as Excel does for repeats) instead of writing the results over it. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: Copy leaves out the rows a filter or Hide Rows hides, so pasting in the same workbook no longer brings the hidden records back; formulas still move by each cell's own distance. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: Copy works on several selected areas that share their rows or columns, and says so when they don't line up, instead of copying only the first area. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: the Simplex LP method in Solver no longer stops at the starting point when the costs are very small numbers or of very different sizes. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: typing, pasting text from another program, Flash Fill and picking from a drop-down list put 00123 or a formula into a cell formatted as Text as text, and data validation checks what was typed in such a cell as text. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: formulas that pointed at a deleted sheet show #REF! and stay that way when a new sheet is given the same name. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: text on the clipboard from another program that happens to match cells you just cut is pasted as text; the cut cells stay where they were until you paste them (in the desktop app, and in a browser that lets the page read the clipboard's HTML). ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: sorting or filtering a table made with Format as Table uses only the table's records, not its Total Row or cells below it. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: a Custom data validation rule is checked with the value you typed in the cell, not the one it held before. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: choosing an identifier such as 00123, 1E5 or 1.50 from a drop-down list keeps it as text instead of turning it into a number; a list from cells uses the cell's own value. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: charts are redrawn when calculated chemistry results arrive, instead of staying stale. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: Format as Table gives each table a name that no other table or defined name has, and the Table Name box and the Name Manager refuse a name another table or name already uses. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: in a browser, a query refreshes from the file picked for it, not one of the same name picked for another query or workbook. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: Enter and Tab in a selected block skip hidden rows and columns. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: printing shows conditional formatting colors, data bars, icon sets and sparklines, and the printer is asked to keep background colors. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: Conditional Formatting applies to every cell you select, including empty ones below the data, so data typed there later is formatted; whole columns and rows still stop at the cells in use. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: pasting more than 2 million cells at once, as one block or repeated over a large selection, is refused with a message instead of freezing the sheet. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: Paste Special (Formulas, Transpose, Column Widths, Validation) after copying cells with hidden rows or several areas puts formulas, widths and rules where the cells copied belong. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: a sparkline of cells on another sheet is redrawn when their values change. ([#935](https://github.com/nathanohare/Chemweave/pull/935))
- Spreadsheet: opening an Excel or OpenDocument file no longer changes a quoted sheet name, a table column name or text in quotes that happens to hold an Excel function prefix, and an array reference (A1#) on a quoted sheet opens correctly. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Spreadsheet: LINEST, LOGEST and the Regression tool keep a predictor whose values are large but vary a little (such as timestamps or large counts) instead of dropping it. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Spreadsheet: Solver refuses a huge block of variable cells, or a constraint over more than 10,000 cells, at once with a message, instead of freezing while it lists them. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Spreadsheet: a long weekday series (Series with Weekday) fills quickly, however many rows it has. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Spreadsheet: Fitted Line in Cells says, when the data has hidden rows or columns, that its formulas count them as Excel does, while the chart leaves them out. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Spreadsheet: changing the workbook theme keeps Bold, Italic, Size, fonts and borders you set by hand on a cell with a cell style, and changes only its theme colors. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Spreadsheet: Compound on a very large selection no longer scans every empty cell of it. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Spreadsheet: pictures of a workbook that has been closed are no longer kept in memory. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Pictures: text and shapes set to be partly or fully transparent are see-through in SVG and PDF exports of a drawing, not drawn solid (EPS and EMF blend them with white; pictures are not made see-through yet). ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Pictures: a damaged EMF picture with a line that claims more points than it holds no longer draws a stray line to the next record's numbers. ([#934](https://github.com/nathanohare/Chemweave/pull/934))
- Spreadsheet: SD files whose records repeat a data item keep every value, each in a column of its own, and save them back as separate items; items past column XFD are left out with a note. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet: an SD file's Name data item stays a data item when saved, instead of becoming the records' titles and disappearing (the file opens with an empty Name column for the titles beside it). ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet and Compound Library: an SD file whose last record is cut short opens with a note saying a record was left out, instead of skipping it silently. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet and Compound Library: saving an SD file no longer breaks it when a cell's text starts with blank lines or has a line starting $$$$, a title starts $$$$, or a column header runs over two lines. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet: a CSV file with more than 16,384 fields in a row leaves out the ones past column XFD, with a note, instead of putting them in the next row's cells. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet: saving a sheet as CSV with a few cells far apart no longer looks at, or builds a row for, every empty cell between them. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Copy and paste: a table pasted from a web page with huge column or row spans is held to the table's real size instead of making millions of cells. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Copy and paste: a table pasted from a web page or Word keeps cells merged down over several rows, on drawings, slides, documents and in SI tables. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- SI Project: merged cells pasted into an SI table no longer gain an extra empty column. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet: a chart template's data is never typed into the hidden cells of a merged range. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet: a chart template placed near column XFD keeps its whole chart on the sheet. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet: a chart template's data is never typed into an old-style array formula's block while it is blocked. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet: a formatted empty cell far down no longer pushes a chart template's data to the end of the sheet. ([#957](https://github.com/nathanohare/Chemweave/pull/957))
- Spreadsheet: the Format Painter and Paste on many whole rows go only as far across as the cells in use, instead of through every column of each row, so they no longer hang; formatting of empty cells further across is still replaced and copied. ([#962](https://github.com/nathanohare/Chemweave/pull/962))
- Spreadsheet: the Format Painter paints only the selected cells when a copied look is repeated across a whole column or row, instead of spilling into the next column. ([#962](https://github.com/nathanohare/Chemweave/pull/962))
- Spreadsheet: the Format Painter on a whole sheet with one cell far away paints the cells that hold something without making a cell for every empty one in between. ([#962](https://github.com/nathanohare/Chemweave/pull/962))
- Spreadsheet: the Format Painter paints every cell of a small selection on the sheet's last rows, and a long run down to the foot of the sheet no longer makes a cell for every empty row. ([#962](https://github.com/nathanohare/Chemweave/pull/962))
- Spreadsheet: an SD file record whose structure can't be read keeps its molfile and is saved back with it, instead of as an empty structure. ([#962](https://github.com/nathanohare/Chemweave/pull/962))
- Spreadsheet: saving an SD file with a frozen title row above the header row takes the data item names from the header row, and a frozen header row over a first record with no structure is still the header. ([#962](https://github.com/nathanohare/Chemweave/pull/962))
- Spreadsheet: Copy and Cut, on the sheet and in the Chart Data pane, take the whole selection, blank cells included, and only cut whole columns, whole rows and huge selections down to the cells in use. ([#962](https://github.com/nathanohare/Chemweave/pull/962))
- Spreadsheet: a data table whose input cell was changed in Excel opens with Excel's input cell, instead of the one saved before. ([#974](https://github.com/nathanohare/Chemweave/pull/974))
- Spreadsheet: a PivotTable changed in Excel (its layout, subtotals, grand totals, sort, text for empty cells or value names) opens as Excel left it, instead of as saved before. ([#974](https://github.com/nathanohare/Chemweave/pull/974))
- Spreadsheet: conditional formatting changed in Excel (a limit, a color or a look) opens as Excel left it, instead of as saved before. ([#974](https://github.com/nathanohare/Chemweave/pull/974))
- Spreadsheet: a chart's title and error bars changed in Excel open as Excel left them, instead of as saved before. ([#974](https://github.com/nathanohare/Chemweave/pull/974))
- Spreadsheet: conditional formatting and data validation rules whose formulas use chemistry are left out of the copy Excel reads, where every entry would be turned away, and come back when the file is opened here. ([#974](https://github.com/nathanohare/Chemweave/pull/974))
- Spreadsheet: Paste Special of many whole rows goes only through the cells in use, instead of every column of each row. ([#974](https://github.com/nathanohare/Chemweave/pull/974))
- Spreadsheet: the Format Painter picking up whole rows, whole columns or the whole sheet with one cell far away reads only the cells in use, instead of every empty cell between them. ([#974](https://github.com/nathanohare/Chemweave/pull/974))
- Spreadsheet: a picture, chart or shape reaching past the last column or row of a sheet is saved moved back to end there, at its own size, as Excel places it, instead of with a position past the sheet's end. ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- Spreadsheet: a structure in merged cells, saved as a ChemDraw object and changed in ChemDraw from Excel, comes back into its own cell instead of staying unchanged beside a leftover object. ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- Spreadsheet: old Excel (.xls) workbooks whose shared text splits exactly at a record boundary open with every cell's text in place. ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- Spreadsheet: formulas over a range of sheets (Sheet1:Sheet3!A1) in OpenDocument and old Excel workbooks keep every sheet instead of reading only the first, and are saved that way for Excel. They show an error here, since this program doesn't work out formulas over several sheets yet. ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- Spreadsheet: a bubble chart on a dashboard is saved for Excel with its x values and the bubble sizes the dashboard shows, and dashboards never combine a bubble chart's rows by label. ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- Spreadsheet: the Function Arguments window puts SUMIFS, COUNTIFS, IFS, SWITCH, LET and LAMBDA arguments in the right boxes (criteria in pairs, the calculation last) and numbers them name1, name2. ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- Spreadsheet: Merge & Center keeps a lone value that isn't in the top-left cell, moving it there as Excel does. ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- Spreadsheet: changing a Data Validation rule's "Applies to" to fewer cells takes the rule off the others, and a formula left in the boxes no longer blocks saving a rule set to "Any value". ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- Spreadsheet: Text to Columns asks before replacing cells to the right that already hold something, structures included. ([#954](https://github.com/nathanohare/Chemweave/pull/954))
- SI Project: switching to another SI tab with a cover-page box still selected (Ctrl+Tab) no longer copies that box's text into the other project, and a title typed just before the switch now renames its own tab instead of the one switched to; the same goes for any page both projects show (a compound with the same ID, for example). ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- SI Project: in the desktop app, Empty Trash, deleting an item in the Trash window, deleting into the Trash and restoring from it no longer delete or move anything outside the project when the project's trash or undo folder is a link (or a Windows junction) to a folder somewhere else; the app refuses instead. ([#975](https://github.com/nathanohare/Chemweave/pull/975))
- SI Project: in the desktop app, saving a project file that would hold more than 200,000 files or more than 64 GB, more than the app opens, is refused, and the project file already on disk is kept as it was. ([#975](https://github.com/nathanohare/Chemweave/pull/975))
- SI Project: an Excel mass-spec report whose parts together would unpack to more than 1 GB is refused instead of filling the memory. ([#921](https://github.com/nathanohare/Chemweave/pull/921))
- Spreadsheet: in Add Series, a name such as C10 or CO2 stays the name typed unless that cell has something in it; a name written with = or $ (=C10, $C$10), or one that can't be a formula (A1), is always read as a cell. ([#921](https://github.com/nathanohare/Chemweave/pull/921))
- SI Project: Import SI reads an HRMS ion formula with an isotope label, such as C[13C]H5O2, and gives the compound its labeled formula. ([#921](https://github.com/nathanohare/Chemweave/pull/921))
- Slides: Lock Layout Items no longer deletes a slide's own picture or shape that sits in the same place as a different layout item (a full-slide photo over a full-slide background), and it takes off the copies after the file was saved and opened again; a copy moved or given other content stays as the slide's own. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Slides: Unlock Layout Items on a slide whose master holds a diagram (a Smart Scheme or energy diagram) gives the slide's copy its own members and reaction roles, so editing the copy can no longer change or delete other things on the slide. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Slides: a video or sound hidden in the Selection Pane no longer shows or plays in the slide show. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Slides: an object that starts off the slide and is brought onto it by a motion path, or by the Morph transition, is now drawn as it comes on, instead of staying invisible. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Slides: videos and sounds set to Loop until Stopped now start again when they reach the end of their file, instead of stopping after one play. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Slides: Reverse Path Direction (Animations) with several motion paths selected now turns each path round, instead of giving them all the first one's path. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Slides: in Presenter View, media on the first slide no longer play with sound in both windows; the sound comes from the audience's window, and from the presenter's again once that window is closed. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Files: pictures in EMF files that hold a compressed bitmap without a stated size (some Office files) are now shown instead of left out. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Files: JPEG pictures with padding bytes before their size, and WebP pictures, now report their size, so they are inserted as pictures rather than icons. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Export: Export PDF, Print, Export Picture and Batch Convert wait (up to five seconds) for pictures with effects (Crop to Shape, Remove Background, color changes) that are still loading, so the effects are not left out. ([#959](https://github.com/nathanohare/Chemweave/pull/959))
- Canvas: Clean Up, Clean Up Options' flipped layouts, Flip Keeping Configuration and Orient Like keep a stereocenter shown only by a ring's bold or hashed bond, on carbon, phosphorus, sulfur or a quaternary nitrogen, instead of drawing its mirror image. ([#927](https://github.com/nathanohare/Chemweave/pull/927))
- Canvas: rings drawn as chairs or boats (the decalin, hydrindane, steroid and sugar chair templates, Fuse a Ring Here trans or cis, and a ring turned into a chair) keep their configuration in stereo labels, SMILES and molfiles, and keep it through Clean Up, which redraws them flat with wedges. ([#927](https://github.com/nathanohare/Chemweave/pull/927))
- Canvas: Flip Keeping Configuration, Orient Like and a template placed mirrored keep the configuration a chair, boat or other 3-D drawing shows by its depth, and a Haworth sugar or nucleoside template placed mirrored is the same molecule; a plain Flip of one with stereocenters warns that it made the mirror image. ([#927](https://github.com/nathanohare/Chemweave/pull/927))
- Canvas: drawing a ring as a chair, boat or flat again keeps a configuration shown by a bold or hashed ring bond, through undo and redo; the chair's wavy bonds go back to plain when it is drawn flat, a wavy bond drawn by hand stays, and a chair no longer draws a group beside a double bond wavy (which lost its E or Z). ([#927](https://github.com/nathanohare/Chemweave/pull/927))
- Slides: Turn in 3-D keeps the configuration of a chair or other structure drawn with depth as it turns, and of a flat drawing's bold or hashed ring bond seen from behind. ([#927](https://github.com/nathanohare/Chemweave/pull/927))
- Document: Compare with Original and the Original Pictures notes show a rotated or flipped picture as the page shows it. ([#927](https://github.com/nathanohare/Chemweave/pull/927))
- Charts: on a log axis, error bars that reach zero now run to the bottom of the plot instead of disappearing, a straight trendline bends with the axis as it should, and a zero or negative value no longer hides the points below 1. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Charts: a trendline on a horizontal bar chart runs along the bars instead of being drawn sideways, and its equation is placed by the right corner. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Charts: axis labels for very small steps (such as 1E-12) tell the ticks apart instead of all reading 0.0000000000. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Narrow window: on a touch screen the tool palette keeps its single narrow column. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: Triple ▸ Bold now draws the bold line it promised, in animation frames too. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: an atom-map number set in a bold face no longer loses its font when the map box is bold too. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: the gaps where a bond crosses a hapto bond drawn to each atom follow the ring when you move it. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Export: a translucent radial gradient in a picture is the same strength all over instead of nearly solid in the middle. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Export: a picture exported from an SVG or EMF that already held its drawing keeps one copy of the drawing, and a PDF whose attachment has the word stream in its description still gives the drawing back. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: a structure that a table moves back to the middle of its cell takes its label, frame and ring fill with it. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: the formula and mass captions beside a structure update when you change a bond to ionic or hydrogen. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: a label moved far from its structure stays tied to the structure the file names when the file is opened again, as long as no other structure is near the label. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: Import places new structures clear of a long straight arrow, not on its shaft. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: guide ticks include every major tick that Snap to Major goes to, even when the major spacing is not a multiple of the minor one. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Canvas: a very large change to a drawing no longer makes redrawing slow. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Files: a picture with a damaged part (an EMF+ record cut short, or an EMF arc with an absurd sweep) no longer loses the whole picture or freezes. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Files: a PDF whose only page could not be drawn is tried again instead of staying blank. ([#909](https://github.com/nathanohare/Chemweave/pull/909))
- Document: a cross-reference to a caption inside a table cell shows only that cell's caption, not the text of the cell before it. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: when Zotero sets a citation's text, that text is kept and shown even if the file was last saved in Word with another order of references. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Find finds formulas written with Unicode subscript digits (CH₂Cl₂) whether you type CH2Cl2 or CH₂Cl₂. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Sort by number reads .5e3 as 500 instead of 0.5. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Bring Forward and Send Backward on a group of floating figures move the whole group past the figure next to it, instead of undoing themselves. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: double-clicking a chart or an embedded file inside a table cell opens it, as it does in the text. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: a Zotero citation inserted in a table cell no longer leaves superscript on for the next text typed in the cell. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: the spelling, grammar and chemistry checks skip text marked as deleted by Track Changes, so a replaced word is not flagged as the old and new words run together. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Cut on a figure with nothing drawn in it leaves the figure in place when there is nothing to copy. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Find and Replace that only changes how text looks is tracked as a formatting change when Track Formatting Changes is on. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: changing the columns of an index keeps the header, footer and page numbering of the section it is in, whether that section starts on a new page or continues the page. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: the Spelling and Grammar list opens quickly in documents with thousands of problems, and applying a paragraph border to many paragraphs is one change instead of one per paragraph. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Use SI Value no longer writes over text you are typing in a table cell or into the wrong characters of a cell that was changed since the check. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Thesaurus looks up one word at a time and no longer sends a selected sentence to the thesaurus service. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: formulas of lanthanides and actinides (Gd2O3, Yb(OTf)3, UO2) are recognized and formatted, and an anion's charge written after its formula (SO42-) is raised instead of being made a second subscript. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: equations written as \frac {a}{b} with a space before the braces are read correctly. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: a footnote on the last lines of a paragraph stays with its line when widow control moves a line to the next page. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Text to Table keeps the bookmarks of the paragraphs it turns into the table. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Compare sees a structure that changed inside a table cell, and Combine keeps both reviewers' figures inserted in the same place. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: No Markup and Original views leave out figures in deleted (or inserted) text, on the page and when printed or saved as a PDF. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Remove Cover Page leaves the tracked changes and comments in the text after it as they were. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: a Word file with a very large list start number or protection setting no longer freezes opening or unlocking it. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: an embedded file saved in its program after the object changed no longer overwrites the object's newer file. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: pasting a cross-reference from another document no longer points it at an unrelated caption or compound number here. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Copy and paste: opening a ChemDraw file with unreadable Chemweave text data no longer stops the import. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: a hyphen after a formula is a charge only at the end of the word, so C6H12-based is not turned into an ion, and B12H122- is read as B12H12 with a 2- charge. (Typing still lowers every digit; Raise Charge Digits raises a charge.) ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: the U2OS cell line, UV lamps and wavelengths (UV254) and Ho2C are no longer taken for formulas, and the Supporting Information engine knows the same elements as the Document. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: when two quick saves of an embedded file finish out of order, the one saved last is the one kept. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: No Markup also leaves out deleted floating figures and deleted footnotes when counting room and numbering notes. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Stop Protection with a password counted over a very long run of rounds no longer freezes the page. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Find for 2 no longer finds the 2 in m², while H2O still finds H₂O. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: a citation changed by Zotero's window shows the right numbers even when Zotero does not send its text. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Replace All with a look change while tracking formatting is quick in long documents. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Compare of long documents with pictures in tables is lighter on memory. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: Use SI Value works again in a cell like "quant. (99%)". ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: equations written as \sqrt [3]{x} with a space before the bracket are read correctly. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: the Cross-reference list offers captions inside table cells. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Document: the Spelling and Grammar pane moves on to the next problem faster in long documents. ([#912](https://github.com/nathanohare/Chemweave/pull/912))
- Spreadsheet: turning on a table's Total Row no longer writes over a drawn structure or a Compound card in the row under the table; the row is made below them instead. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: COUNTIF, SUMIF and the other conditions now match text that starts with # (such as "[#101](https://github.com/nathanohare/Chemweave/issues/101)"); only a real error code such as "#N/A" looks for errors. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: Solver (Simplex LP) reports an error when the model gives an error away from its starting point, instead of calling it a solution, and a whole-number answer that would break a limit once rounded is no longer accepted: the Solver looks for the nearest whole-number answer that keeps the limits (also for GRG Nonlinear). ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: a tool window (Solver, Data Analysis, Create PivotTable, Change PivotTable Data Source, Subtotal, Create and Edit Sparklines, the Query Editor and Queries & Connections) and Find and Replace opened for one workbook no longer act on another workbook shown since, and a note being typed when another sheet comes to the front is saved on the sheet it was typed on. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: a Compound look-up that was still running no longer puts its card on a drawing that replaced the one it looked up. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: a picture-heavy sheet with more than about 400 structures on screen no longer stays gray while it redraws over and over. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: Data Validation turns away times with impossible seconds or hours (01:00:60, 25:00 AM), keeps the seconds of a time limit in its window, compares every operator to 15 significant figures as Excel does (0.1+0.2 equals 0.3 and is not above it), and no longer works out limit formulas for text or error cells. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: SUMIF and AVERAGEIF line up a one-cell sum range correctly when that cell holds an error. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: a trendline with a fixed intercept no longer reports R² of 1 when all the y values are the same but the line misses them. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: Get Data from text with another delimiter keeps a quoted line break inside its field; "does not equal" keeps blank cells; greater-than and less-than with words on a number column match nothing; Split Column no longer makes two columns with the same name. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: refreshing a query shows a column that changed from dates or percentages to plain numbers as plain numbers, and an empty result no longer leaves a placeholder column that later counts as one you added. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: refreshing a PivotTable over cells that held something no longer lets their old contents show through blank cells of the report. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: PivotTable fields, JSON paths, query columns and number-format colors named like built-in object words (toString, constructor, __proto__) no longer break the PivotTable, the query or the format. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: isotope patterns keep atoms labeled with a mass number (a [13C] in a drawn structure or a formula) as that isotope, the Isotope Pattern table starts at the first peak of 0.5 % or more (M+1 or later for a very large molecule) with each peak's own number, and for very large molecules M stays the lightest isotopologue when its peak is too small to list. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: HAMMETT reads "sp -" as σp⁻, and an unsubstituted ortho position no longer turns the sum into #N/A; SIGMA accepts t-Bu with a plain hyphen and gives nothing for a position that is not one; Hammett reference marks are drawn only on benzene rings. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: COMBIN with huge numbers answers #NUM! at once, COUNTA counts the empty text a formula gives, AND and OR report an error anywhere in their arguments and #VALUE! when they find no TRUE or FALSE, and SUBTOTAL accepts only 1 to 11 and 101 to 111. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: VSTACK stacks an error value, TEXTSPLIT gives back an error delimiter and refuses an answer too big to hold, and XLOOKUP over one cell can return a whole row. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: fraction number formats with many question marks in the denominator, array functions over huge explicit ranges, a chart's log axis with an infinite value, and chart references cached in a Word, PowerPoint or Excel file with impossible row numbers no longer hang or run out of memory. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: a Compound card edited by hand with a list in one of its fields is no longer read as a card. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: the Regression tool counts the residual degrees of freedom correctly when a column is a combination of the others, two-factor ANOVA never shows a negative sum of squares from rounding, and Random Number Generation with a Patterned distribution no longer drifts from rounding, no longer hangs on an endless Binomial request and turns away settings that are not numbers. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: F.TEST gives the two-tailed probability for either tail, F.INV answers correctly for probabilities below one half, box plots keep their whiskers at the data when rounding makes a quartile land just outside it, and sparkline limits ignore values that are not numbers. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: renaming a defined name leaves a built-in function of the same spelling alone (unless the name is a LAMBDA), and a LET variable wins over a defined name with the same spelling when a reference is wanted, as in ROW. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: a number format with @ shows text containing a dollar sign as typed, ISOWEEKNUM of 1 January 1900 is week 52 rather than 0, and typed units no longer read a number glued to a bare C or h (13C, 1H, 3h, 25C) as a temperature or a time: write 25 C, 25°C or 3 h (a signed -78C is still a temperature). ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: inserting rows or columns near the end of the sheet stops whole-column ranges at the last row and turns a cell pushed off the sheet into #REF!, and names such as SN2 or PC12 are no longer drawn with subscripts. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: dark Table Styles show the body in a dark fill that suits their white text when banded rows are off. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: Import Data into an existing worksheet whose name contains an apostrophe finds the sheet, and Data Analysis results written to another existing worksheet bring that worksheet to the front. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: refreshing a query takes the date or percentage format off a column that is no longer one only where the previous load put it there, so a format you chose by hand stays; refreshing a PivotTable over cells you had formatted or added notes to no longer clears those formats and notes. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: PivotTables with a field named like a built-in object word (toString, __proto__) keep their filters and hidden items when saved to and opened from an Excel file or changed in the Filter window. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: a PivotTable report, a query load, a Total Row and Data Analysis results ask before covering a cell that holds only a link, a Compound card or an array formula, not only typed text and drawings. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: Hammett reference marks are drawn on any aromatic benzene ring, including a ring of a naphthalene drawn with either set of double bonds, and not on a cyclohexadiene or a quinone; SIGMA gives t-Bu its own values (σm -0.10, σp -0.20), not the general alkyl ones. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- Spreadsheet: a chart's log axis whose largest value is Infinity no longer draws hundreds of ticks or a tick at Infinity, and a very wide log range is labeled every few powers of ten. ([#914](https://github.com/nathanohare/Chemweave/pull/914))
- SI Project tables: a column fitting its text keeps a usable width when the typed columns fill the page, a wide picture in a merged cell takes room from the other columns instead of overflowing, and a picture changed in a table cell is measured again instead of keeping the old width. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project tables: a citation next to a word is kept with it when the column is narrowed, and pasting a very tall table no longer slows down with every row. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project Live Preview: a column border dragged in a merged cell, between narrow columns, on the page beside another one or twice before the preview redraws now moves the right widths, and General Information tables no longer offer a border that can't be dragged. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project Live Preview: a change that couldn't be saved is no longer taken for saved, and a column resize made as another project's tab opens is dropped instead of being saved under that project. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project read-only: text boxes can be selected and copied, the ribbon's Copy and Select All work in the rich text boxes, the cover page's buttons lock when a project becomes read-only while open, and Manuscript Check, Manage References, Page Setup and Styles open. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: Insert Spectra, Insert Files and Add NMR Report add their field only once the files are chosen, as one step of Undo, and keep the reports a new NMR field starts with. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project cover page: the Extra text and General Information are saved again when a save failed, instead of being skipped as already saved. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: Keep Source Formatting keeps a pasted table's empty first cell, a Custom width cleared on an older project's figure goes back to the picture's own size, a far-out crop of a small picture keeps its last pixel, and a drawing that can't be saved no longer leaves the command waiting. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: the HRMS calculation line shows an isotope's mass number as a superscript, a ²⁹Si spectrum file is no longer taken for a proton spectrum, and an NMR range written with a minus sign is one range. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: Undo no longer takes away a file whose earlier contents could not be read, and replacing a long field in the Live Preview no longer freezes it. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: a project file too big for the web version, or a Word file with parts said to be huge, is refused before anything is unpacked, a web project with more files than the desktop app can open is refused when saving (one over what the web version can open again is saved, with a warning that it can't be reopened there), and an mzML file with its array settings in a group at the top is read. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project import: a field the compound already has partly typed (a yield with only the percent) is kept, and an oversized HRMS formula no longer hangs the isotope pattern. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project manuscript check: text read from a Word figure honors its centering and half-turn rotation. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: a flag, comment, dismissed finding or deletion made with no user name set says "Unnamed" instead of recording a blank name. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project Live Preview: dragging a column border on a table set to AutoFit Window or shrunk to the text now moves it from the widths shown, and a column is held to the narrowest width instead of the drag being dropped. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project tables: typed columns that leave less than the narrowest columns need no longer squeeze the others to nothing, and a table shrunk to the text stays inside it. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: a spectrum file named like a compound number (2h_IR.pdf, 2H-chromene IR.pdf) is no longer taken for a deuterium NMR spectrum. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: a Word paragraph pasted with Keep Source Formatting no longer starts with a stray tab, and a drawing in a table cell no longer slows AutoFit down. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: a failed save of an NMR report's text, a compound's references, an X-ray caption, a table cell or a scheme's conditions is tried again when the box is left. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- Isotope pattern: an absurd atom count in the Analysis panel or a spreadsheet no longer hangs the app. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- SI Project: a Word file too large to read says so instead of "damaged or locked", and Undo followed by Redo no longer deletes a file that could not be read while it was put back. ([#911](https://github.com/nathanohare/Chemweave/pull/911))
- Slides: Change Slide Size and pasting slides from a deck of another size now move and scale freeform shapes and tables (columns, rows and line widths) with the slide. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: pasting slides into another presentation keeps links between the pasted slides (in text, shapes and tables) pointing at the copies, and lets go of links to slides that were not pasted instead of pointing at some other slide; Accept in Compare keeps links to slides in your deck. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: Compare no longer reports slides as changed when two text boxes share their words but differ only in style, tells a wedge from its mirror image, and reports a reversed or moved reaction arrow; arrows are compared by how they look and point, not by the numbers a deck gives them. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: Compare also reports changed transitions, animations (and what they act on) and hidden slides. Accept Change brings the references the slide shows, and accepting inserted slides one by one in any order keeps the other version's order. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: in a slide show, an animation trigger that has not appeared yet is no longer clicked, and an object in front of an animated one stays in front of it while it plays, in the drawing order set by Order, with its glow and shadow, and without being painted twice. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: reference lines at the foot of a slide line up correctly when right-aligned or centered, and a motion path or color imported from a file can no longer break the saved animation timing. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: rulers and gridlines at zero zoom, a very large step number on a timeline axis and odd path data in an imported icon no longer hang the program. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: Change Slide Size also scales rounded corners, shadows and the line widths of arrows. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: dated timelines and Gantt charts no longer roll an impossible date such as February 31 into the next month, and bars stay visible when many spans overlap. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: a canvas fly-over now pulls back far enough to show both keyframes when their zooms differ, and keyframe slides made at a zoom scale their text, rounded corners and shadows with it. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: a pattern fill with an odd name in an imported file no longer fails when drawn. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Design: crystal drawings keep bonds to atoms with an unusual thermal ellipsoid and no longer outline balls that have no outline; clicking a sawhorse in a torsion chart selects the chart; restyling labels in a drawn frame can remove bold and keeps marks after unusual characters. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Design: renaming one side's orbital in a Molecular Orbital diagram keeps its lines; Thin-Layer Chromatography lane text such as 0,45 or 0,45,0,62 reads as spots (0,01 too), and moving one spot leaves the others as typed. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: Comments: a new comment being written can be moved, and Delete Comment removes it. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Slides: in the slide list, Shift-click after dragging slides picks from the dropped slide, and Enter on a section or keyframe fold button folds it instead of adding a slide. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Presenter View: slides that advance by themselves also advance in the audience window, which stays at the same step even when it was in the middle of an animation; a Black Screen holds the automatic timer; Show without Narration also silences the audience window; and two shows open in two browser tabs no longer pick up each other's slides. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Reaction Animation: a lone ion beside a chain is paired, a 1,2-shift draws the new double bond and wedge on the right side whichever way the bond is stored, Map Atoms no longer swaps hydrogen with deuterium or reads a generic label as carbon, a saved pairing file with the wrong shape is refused instead of clearing the pairings, and the pairing of an earlier turn step is kept. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Reaction Animation: Save GIF keeps all 256 colors of a picture that has exactly 256 and no white, and the window stays responsive during the second pass. ([#915](https://github.com/nathanohare/Chemweave/pull/915))
- Spreadsheet: a wildcard with many asterisks (for example `***************x` in COUNTIF, SUMIF, MATCH, VLOOKUP, SEARCH, AutoFilter, Advanced Filter or Find and Replace) no longer freezes the app; it is answered at once and matches the same cells as before, and a pattern with more than 255 runs of asterisks gives #VALUE! or a message instead of an error. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Spreadsheet: a picture cropped in Excel now shows, prints and saves back only the part kept, instead of the whole picture squeezed into its box. ([#936](https://github.com/nathanohare/Chemweave/pull/936))
- Canvas: an ylide drawn with a plain bond to a metal, such as Pd–CH₂⁻–P⁺Me₃, keeps its CH₂ and counts in the electron count as a lone-pair donor like a phosphine, instead of as a CH with a charge away from the metal; CML files give it CH₂ too. ([#969](https://github.com/nathanohare/Chemweave/pull/969))

### Removed

- Knowledge Base: the Reagent Safety table, with its hazard tiers, badges, Have ready and Incident columns, Rate from PubChem, and the abbreviations only it used (IDLH, LD50, Tier and others). Physical Constants and pKa in Water stay, and their data no longer carries hazard values. ([#945](https://github.com/nathanohare/Chemweave/pull/945))

### Under the hood

- Developer: the Round-Trip Check no longer reports custom slide shows as changed. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Developer: commands run while an SI Project tab shows no longer search the menus again each time. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- Developer: a menu rebuilt for the layouts or the custom toolboxes is read again when a command is checked for the SI Project tab. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- the build and check scripts run when the checkout is reached through a symlinked folder, instead of silently doing nothing. ([#922](https://github.com/nathanohare/Chemweave/pull/922))
- The self-test now compares the bonds, including wedges and hashes, of the native and WebAssembly structure readings, not only the atoms. ([#905](https://github.com/nathanohare/Chemweave/pull/905))
- new checks that every Analysis panel estimate stays finite and in range over small to very large molecules, that the plotted 1H spectrum matches the table's first-order multiplets on every quality, that Balanced stays close to the exact simulation, and that look-alikes of amines, amidines and guanidines are not read as strong bases. ([#916](https://github.com/nathanohare/Chemweave/pull/916))
- The Fix tests check now looks at each fix on its own: a pull request lists, for every fix, the test that fails without it or the reason none can, so one good test no longer covers a whole batch of fixes. ([#929](https://github.com/nathanohare/Chemweave/pull/929))
- A pull request with more than 25 fixes now gets a warning to split it into smaller ones that are reviewed one at a time. ([#929](https://github.com/nathanohare/Chemweave/pull/929))
- The pull request template has a Fix tests section for listing each fix's test. ([#929](https://github.com/nathanohare/Chemweave/pull/929))

## 0.1.316 (2026-11-30)

### Added

- SI Project, Analysis and Spreadsheet: the HRMS ion [M−H]⁺ (a cation made by losing a hydride) is in the lists of ions, is read from typed and imported reports (also written [M-H]+), gets its calculated m/z as M − H − e⁻, and is kept apart from [M−H]⁻. Requested in [#891](https://github.com/nathanohare/Chemweave/issues/891). ([#893](https://github.com/nathanohare/Chemweave/pull/893))
- Live Link: an AI assistant can read an open SI Project (sections, general procedures, compounds with their fields and flags, warnings) and fill in the one in front: set a field, add NMR reports to one compound or many, and flag a field or resolve its flag, each one Undo step that never replaces text you typed unless it says so. Requested in [#891](https://github.com/nathanohare/Chemweave/issues/891). ([#896](https://github.com/nathanohare/Chemweave/pull/896))

### Changed

- Live Link: the first time an AI assistant uses the open window, it is told at once that Chemweave is waiting for your approval, so it can tell you in its chat instead of waiting minutes and timing out; nothing it asked for is done until you allow it and it tries again. If Chemweave isn't in front when it asks, its taskbar button flashes (on a Mac, its Dock icon bounces). Requested in [#891](https://github.com/nathanohare/Chemweave/issues/891). ([#894](https://github.com/nathanohare/Chemweave/pull/894))
- SI Project: with many flags and comments, the Live Preview took about two seconds to update after each change; the comments are now put on the text in one pass, so an update takes about a quarter of a second. Compile to Document and PDF with comments build faster too. ([#897](https://github.com/nathanohare/Chemweave/pull/897))
- SI Project: the type offered for a pasted spectrum goes ¹H, then ¹³C, then ¹⁹F for a compound with fluorine, whether or not its NMR reports are typed yet. ([#895](https://github.com/nathanohare/Chemweave/pull/895))

### Fixed

- Files: a polymer bracket's repeat pattern and flip type are saved in .cdx files in the two bytes ChemDraw's own file code writes for them, and .cdx files Chemweave saved before still open with them. ([#899](https://github.com/nathanohare/Chemweave/pull/899))
- In a narrow window (760 pixels wide or less), the slide list now runs across the top as a row of slides, the Slide Master panel goes under the slide, and with Split Screen the second tab goes under the page instead of being squeezed into a narrow column beside it. ([#898](https://github.com/nathanohare/Chemweave/pull/898))
- SI Project: an HRMS adduct imported as "M−H", "M−H⁻", "[M−H]⁻" or "(M−H)−" is read as [M−H]⁻ (an anion), not as [M−H]⁺; when a report gives no charge, it comes from the ions (a lost H or an added Cl or HCOO is an anion, an added H, Na, K, NH4 or Li a cation). ([#893](https://github.com/nathanohare/Chemweave/pull/893))
- Spreadsheet and Analysis: an ion typed with a raised charge, such as [M−H]⁺ or [M+H]⁺, is read. ([#893](https://github.com/nathanohare/Chemweave/pull/893))
- In a narrow window with Split Screen open, the Chart Data pane keeps the larger share of the space under the page and scrolls, so its settings stay reachable; the Slide Master panel also shares the space with Split Screen. ([#903](https://github.com/nathanohare/Chemweave/pull/903))
- In a narrow window (760 pixels wide or less) with Split Screen and the Chart Data pane both open, the two panes now share the space under the page, so the page itself stays visible instead of shrinking to nothing. ([#902](https://github.com/nathanohare/Chemweave/pull/902))
- SI Project: the guide for AI assistants now has them ask which fields and NMR nuclei are required before they build anything, and put a "[MISSING: 1H NMR peak list]" entry for each missing nucleus on every compound, so the editor shows the NMR boxes to fill in instead of none. Its check script now notes a compound whose NMR list is empty. Fixes [#891](https://github.com/nathanohare/Chemweave/issues/891). ([#892](https://github.com/nathanohare/Chemweave/pull/892))
- SI Project: spectra can be pasted one after another into a compound's Spectra list: after each paste the list is ready for the next Ctrl+V, with no need to click it again or use Insert ▸ Spectra. A compound whose section requires spectra always shows a place to paste them, even when its page was written without a Spectra field. Fixes [#891](https://github.com/nathanohare/Chemweave/issues/891). ([#895](https://github.com/nathanohare/Chemweave/pull/895))

### Under the hood

- Checks: a fix's own tests must fail on the code before the fix, every file of the ChemDraw library the CDX check builds must carry the licence the third-party notices give it, the CDX length test must list every property Chemweave writes, and the pull request from staging into main tries the key the release uses to update the changelog. ([#899](https://github.com/nathanohare/Chemweave/pull/899))
- A check fails when a narrow-window, dark-mode or print style is written before the ordinary style it is meant to change, which would make it never take effect. ([#898](https://github.com/nathanohare/Chemweave/pull/898))
- Linux: each release now starts the desktop app in a headless KDE Plasma window manager and checks that it shows one title bar and fills the screen when maximized, at 100%, 150% and 200%. ([#900](https://github.com/nathanohare/Chemweave/pull/900))
- a check list of what to try by hand on real Linux, Mac and Windows desktops and graphics drivers before a release. ([#900](https://github.com/nathanohare/Chemweave/pull/900))

## 0.1.312 (2026-11-29)

### Fixed

- The command line package goes to npm again with each release ("npm install -g chemweave"); version 0.1.308 was built but not published there. ([#889](https://github.com/nathanohare/Chemweave/pull/889))

## 0.1.308 (2026-11-29)

### Added

- Command line: convert ChemDraw, molfile, SD, SMILES, RXN, Marvin, Ketcher and CML files to each other or to SVG, EMF and PDF pictures, draw structures from SMILES or names, and list each structure's formula, masses, SMILES, InChI and InChIKey, without opening the window (run from the source code for now). ([#874](https://github.com/nathanohare/Chemweave/pull/874))
- MCP server (`chemweave mcp`), so Claude and other AI assistants can read, convert and draw chemistry files with Chemweave. ([#874](https://github.com/nathanohare/Chemweave/pull/874))
- Command line: each release now has a Claude Desktop extension (open it to add Chemweave's tools to Claude) and a package for installing the command line with Node's `npm install -g`, so it no longer needs a copy of the source code. ([#882](https://github.com/nathanohare/Chemweave/pull/882))
- Command line: PNG pictures (`--to png`, with `--dpi` and `--background`), drawn with the same fonts the app puts in PDFs (Times New Roman and Courier New text keeps its look, and arrows, signs and Greek letters come out right), and the MCP server shows Claude and other AI assistants a picture of what they drew or of any drawing, so they can check it. ([#879](https://github.com/nathanohare/Chemweave/pull/879))
- Canvas: Expand Generic Structure (Chemistry ▸ Polymers and R-Groups, and Insert ▸ Lab) draws every real structure a generic one stands for, numbered. It takes R groups from typed choices or the R-Group Table, element lists such as [Cl, Br, I], and groups on a variable attachment, drawing duplicates once in one undo step.
- Command line: a live link (Edit ▸ Settings ▸ Live Link, desktop app) lets an AI assistant such as Claude Desktop or Claude Code see your open tabs, read their drawings with a picture, and add structures, drawings and text to the tab in front, each as one Undo step. It is off until you turn it on, and Chemweave asks before each new assistant connects. ([#884](https://github.com/nathanohare/Chemweave/pull/884))
- Charts ▸ Templates ▸ Sensitivity Screen: a condition-based sensitivity screen as a radar chart (each condition changed on its own, and how far the yield moved from the standard conditions), after the method published in Angew. Chem. Int. Ed. 2019, 58, 8572. In the chart pane's Templates menu and in Spreadsheet mode's Charts gallery, with example numbers to type over. ([#877](https://github.com/nathanohare/Chemweave/pull/877))
- Canvas: PNG, SVG and EMF pictures and PDFs exported from the Canvas (and SVG and PNG pictures from Batch Convert) keep the drawing inside them, so File ▸ Open opens them again as an editable drawing, and pasting, dropping or inserting one places the drawing (Insert as Picture places the picture instead). Turn it off in Export Picture or in Settings ▸ General. ([#876](https://github.com/nathanohare/Chemweave/pull/876))
- Web version: flags, comments and deleted items in an SI project carry the name set in Edit ▸ Settings (User name for tracked changes), as the desktop app uses the computer's user name. ([#886](https://github.com/nathanohare/Chemweave/pull/886))
- Web version: SI projects can be made and edited in the browser, not only opened read-only. File ▸ New ▸ SI Project (Supporting Information)… makes one, and Save writes the .chemsi file. ([#885](https://github.com/nathanohare/Chemweave/pull/885))
- Web version: in Chrome and Edge, saving an SI project writes back to the file you opened (the browser asks once for permission), and AutoSave then keeps it saved. In Safari and Firefox, each Save downloads the project as a new file. ([#885](https://github.com/nathanohare/Chemweave/pull/885))
- Web version: SI projects (.chemsi files, or a zip of a project folder) open read-only with File ▸ Open SI Project…, File ▸ Open… or by dropping the file on the window. Every page, the Live Preview, the checks and Compile to Document or PDF work as in the desktop app; making, editing and saving SI projects still need the desktop app. ([#883](https://github.com/nathanohare/Chemweave/pull/883))
- Web version: an SI project with unsaved changes is also kept as a recovery copy in the browser a few seconds after you stop typing. If the tab closes or the browser crashes, the next start offers to open it again. ([#886](https://github.com/nathanohare/Chemweave/pull/886))

### Changed

- Chemistry ▸ Expand Generic Structure: looking for structures that come out the same is faster, because it only works out each structure's SMILES instead of a full analysis. ([#887](https://github.com/nathanohare/Chemweave/pull/887))
- Command line: the guide now shows installing it with `npm install -g chemweave` or running it with `npx chemweave`. ([#884](https://github.com/nathanohare/Chemweave/pull/884))
- Canvas, Presentation, Design and Document: Insert ▸ Chart and double-clicking a chart now open the chart's data and every Spreadsheet chart setting in a pane beside the page, in place of the Chart window. The chart on the page changes as you type (each change is one step of Undo, and Ctrl+Z in the pane is Undo for the page); the ▸ folds the pane to a strip along the right. ([#877](https://github.com/nathanohare/Chemweave/pull/877))
- Web version: Snapshots, the warning that someone else has the file open, and links from documents to an SI project still need the desktop app. ([#885](https://github.com/nathanohare/Chemweave/pull/885))

### Fixed

- Canvas: drawings copied to ChemDraw (CDX) keep closed curves closed, shaded fills, atom geometry, annotations, the document's sequence settings, template grid heights and chemical property names, and atom label styles no longer turn on every font style; colors pasted from ChemDraw go back to it in the same shade, and ovals with no style no longer turn into circles. ([#880](https://github.com/nathanohare/Chemweave/pull/880))
- Document: deleting a chart (Delete, Cut, or Undo of its insertion) now closes the chart pane, which used to stay open and keep editing a chart that was gone. ([#887](https://github.com/nathanohare/Chemweave/pull/887))
- Spreadsheet: Charts ▸ Templates no longer types a template over cells that hold a structure, a link, a compound card or an array formula, or that a formula's array fills (a spill, or an old-style array block); it goes below the data instead. At the very end of the sheet it says there is no room, instead of wrapping past the last column. ([#887](https://github.com/nathanohare/Chemweave/pull/887))
- Charts: in a narrow window (760 pixels wide or less) the chart pane now sits under the page, and folds to a strip along its width, as intended (also with the Split pane on the right), and its fold button now says the strip goes along the bottom; the pane's ordinary layout was overriding it. ([#887](https://github.com/nathanohare/Chemweave/pull/887))
- Charts: dragging the chart pane's width (or double-clicking its edge to reset it) now moves a toolbox kept at the window's corner clear of the pane as you go, instead of leaving it under the pane. ([#887](https://github.com/nathanohare/Chemweave/pull/887))
- Chemistry ▸ Expand Generic Structure: two variable attachments over the same ring can no longer put their groups on the same ring atom, which drew a carbon with too many bonds. A ring atom takes only as many groups as it has hydrogens to give up. ([#887](https://github.com/nathanohare/Chemweave/pull/887))
- Chemistry ▸ Expand Generic Structure: a group on a variable attachment that is also bonded to a ring atom no longer drags the whole ring along when it moves to a ring position; only the group moves, and its extra bond stretches. ([#887](https://github.com/nathanohare/Chemweave/pull/887))
- Desktop app: on Linux, dragging a file from the file manager onto the window opens it (or places a picture) instead of replacing the app with the file's text. ([#881](https://github.com/nathanohare/Chemweave/pull/881))
- Linux: file managers now recognize ChemDraw (.cdxml, .cdx), Molfile, SD, RXN, Marvin, CML and Ketcher (.ket) files and offer Chemweave to open them, and Chemweave is listed under Education in the applications menu. ([#872](https://github.com/nathanohare/Chemweave/pull/872))
- Linux: on KDE Plasma under Wayland the window no longer shows two title bars (the system's and Chemweave's own in the menu bar). ([#871](https://github.com/nathanohare/Chemweave/pull/871))
- Desktop app: on Linux PCs whose NVIDIA graphics card uses the open-source nouveau driver, maximizing the window no longer freezes or crashes the whole desktop. Chemweave draws without the graphics card there, which is slower; the NVIDIA driver avoids this. ([#875](https://github.com/nathanohare/Chemweave/pull/875))
- SI Project: a project open read-only (open elsewhere, or saved by a newer version) no longer lets you type on its cover page, in its table cells or in its scheme boxes, and its text shows as text rather than as boxes to fill in. Its Live Preview, Find, Go To, Copy, Select All and view commands now work instead of saying the project is read-only. ([#883](https://github.com/nathanohare/Chemweave/pull/883))

## 0.1.299 (2026-11-29)

### Added

- SI Project: in the ID table, drag a row's handle (or press Alt+↑ or Alt+↓) to move its ID to another row, Insert Row and Delete Row, Fill from Pattern, and the compound's structure when the mouse rests on its name. ([#860](https://github.com/nathanohare/Chemweave/pull/860))
- SI Project: the project's Default Fields: the fields new Data sections start with, and Apply to Every Data Section. ([#860](https://github.com/nathanohare/Chemweave/pull/860))
- SI Project: when the Live Preview of the Spectra section shows only its first spectra, a bar over it says so, with a Preview All Spectra button to show them all. It warns, and asks first, that this may be slow with many spectra; Show First Spectra goes back. ([#864](https://github.com/nathanohare/Chemweave/pull/864))
- SI Project: Go To Spectra on a compound's data page opens its spectra page, and Go To Data Page on the spectra page goes back. ([#864](https://github.com/nathanohare/Chemweave/pull/864))
- SI Project: drag a table's column border in the Live Preview to change the column's width, as in Word; double-click a border to fit that column to its text again. The widths are kept in the project and printed in the compiled PDF and Word file. ([#863](https://github.com/nathanohare/Chemweave/pull/863))

### Changed

- Files: saving a large ChemDraw drawing is faster. ([#855](https://github.com/nathanohare/Chemweave/pull/855))
- SI Project: a Data section's page is now in tabs: Dashboard, ID Table, Default Fields and General Procedures. The project's Dashboard has Dashboard, ID Tables (every Data section's) and Default Fields tabs. ([#860](https://github.com/nathanohare/Chemweave/pull/860))
- SI Project: the Dashboard on a Data section's page and on the project's Dashboard shows every row at full height, so the page scrolls once instead of the grid scrolling inside it; the column headers stay in sight as the page scrolls, and a second sideways scroll bar sits over a wide grid. ([#860](https://github.com/nathanohare/Chemweave/pull/860))
- SI Project: Default Fields lists every field with separate "Use by Default" and "Required" boxes, one ▲ and ▼ (or Alt+↑ and Alt+↓) to move the selected field, and Add Custom Field; a custom field that is not used stays in the list. ([#860](https://github.com/nathanohare/Chemweave/pull/860))
- SI Project: the Status Colors window's explanation is now behind the "i" beside its title, as in other windows. ([#860](https://github.com/nathanohare/Chemweave/pull/860))
- SI Project: on the General Procedures tab the title box takes the full width; which compounds use a procedure is one line at its foot, with View Compounds to list them and go to one. ([#860](https://github.com/nathanohare/Chemweave/pull/860))
- SI Project: tables fit their columns to their text, as Word's AutoFit to Contents does, in the Live Preview, the compiled PDF and the Word file: short columns (entry numbers, ratios) stay narrow and long names get the room, wrapping only when the page is too narrow. Table Layout ▸ AutoFit Window, with no widths typed, shares the width out by how much text each column holds. ([#863](https://github.com/nathanohare/Chemweave/pull/863))

### Fixed

- Files: ChemDraw opens .cdx files with TLC plates, spectra, 3D query geometry, tables or brackets saved by Chemweave, and a copied TLC plate pastes into ChemDraw. ([#851](https://github.com/nathanohare/Chemweave/pull/851))
- Files: a table in a ChemDraw drawing keeps its rows as tall as ChemDraw made them, so a structure in a cell stays in its table when the file is saved. ([#857](https://github.com/nathanohare/Chemweave/pull/857))
- Files: saving a ChemDraw file keeps what ChemDraw writes on a table's cells and their text, its empty reaction steps, and its stereo marks on structures in table cells. ([#857](https://github.com/nathanohare/Chemweave/pull/857))
- Files: a ChemDraw file with crossing bonds saves the same way every time. ([#857](https://github.com/nathanohare/Chemweave/pull/857))
- Slides: a deck opened and saved again without changes saves the same file as before. Its text, shapes, structures, ChemDraw objects and groups keep the numbers the file knows them by, where a second save used to give them new ones. ([#862](https://github.com/nathanohare/Chemweave/pull/862))
- Slides: a PowerPoint deck saved here keeps its template's layouts: the ones no slide uses, and Section Header, Comparison and the other kinds slides use, which no longer turn into Title Slide or Two Content. They stay in PowerPoint's New Slide list, and they now show in New Slide here too. ([#856](https://github.com/nathanohare/Chemweave/pull/856))
- Slides: an empty notes page on a slide from PowerPoint is kept when the deck is saved. ([#856](https://github.com/nathanohare/Chemweave/pull/856))
- Slides: ChemDraw objects in a PowerPoint deck keep their place in the file when it is saved, and an object two slides share (as on a duplicated slide) is saved once, not twice. ([#856](https://github.com/nathanohare/Chemweave/pull/856))
- SI Project: text or an equation typed in the Live Preview after a section's words now stays where it was typed when figures or tables are added below it, instead of moving to the end of the last caption.
- SI Project: picking a table or figure on the SI page scrolls the Live Preview to it, and Synchronous Scrolling follows the tables and figures under a section's text instead of staying at the section's top. ([#859](https://github.com/nathanohare/Chemweave/pull/859))
- SI Project: the Live Preview of the Spectra section, or of one compound's spectra pages, now numbers its first page as the compiled SI does. Upright spectra pages showed no number on the first page shown, so a compound with one spectra page showed none at all. ([#861](https://github.com/nathanohare/Chemweave/pull/861))
- SI Project: on a compound's spectra page, the structure box can be dragged whatever its Place, including On blank space when it fits none and sits above the spectrum (as on an HPLC trace), and Above or Beside. A dragged box goes onto the spectrum where it is dropped, and Place shows Manual until another place is chosen. ([#861](https://github.com/nathanohare/Chemweave/pull/861))
- SI Project: spectra pages in the Live Preview are numbered on from the last page before the Spectra section, so they match the compiled SI when references or other sections print after the spectra. ([#861](https://github.com/nathanohare/Chemweave/pull/861))

### Under the hood

- The release job now pushes its changelog update to main with a deploy key, since main only takes changes from staging. ([#867](https://github.com/nathanohare/Chemweave/pull/867))
- Only the staging branch can merge into main: a pull request into main from any other branch fails a required check (and is moved to staging when it is opened), while repository admins can still bypass it on purpose. ([#865](https://github.com/nathanohare/Chemweave/pull/865))
- the speed check opens its 100-slide deck with a jsdom window of its own for each run, so the "open .pptx" timing no longer climbs from one run to the next (0.6 s rising to 2.7 s over eight) and flags slowdowns nobody made; its budget is lowered to match. ([#866](https://github.com/nathanohare/Chemweave/pull/866))
- the PowerPoint test files' second save is checked in full, numbers included, and the last known problems on that check are off its list. ([#862](https://github.com/nathanohare/Chemweave/pull/862))
- the real-file check lists the few parts of an Office file a save leaves out on purpose, each with its reason: PowerPoint's co-authoring history, which is out of date once the deck is changed here and which PowerPoint starts again. ([#856](https://github.com/nathanohare/Chemweave/pull/856))
- Checks: the browser smoke test and the quick undo sweep now run only on the pull request from staging into main, so pull requests into staging finish sooner; the privacy check, type checks and web build still run on every pull request.

## 0.1.295 (2026-11-29)

### Fixed

- Slides and Design: text in a shape flipped vertically is now drawn upside down, as PowerPoint draws it, so a flipped callout looks the same in both programs. ([#854](https://github.com/nathanohare/Chemweave/pull/854))

## 0.1.294 (2026-11-29)

### Fixed

- Spreadsheet: with Ignore blank on, a data validation limit that is an empty cell no longer lets every value through. The limits are skipped but the type still counts, as in Excel (a whole number rule still turns away 5.5 and text). ([#854](https://github.com/nathanohare/Chemweave/pull/854))

## 0.1.292 (2026-11-29)

### Added

- Developer ▸ Inspect Element (Ctrl+Alt+Shift+I, with View ▸ Developer Tools on) names any part of the window you point at, such as Split Button or Side Panel, and shows where it sits, its size, padding, margin and font. Click to pin a card; Copy Description copies a description that names the part exactly. It works over open windows and the File page too. ([#836](https://github.com/nathanohare/Chemweave/pull/836))
- Developer ▸ Annotate Window (Ctrl+Alt+Shift+N) marks parts of the window with numbered boxes that name themselves. Add a note to each mark, take a screenshot with your system's own tool, and Copy Notes for the matching numbered list. ([#836](https://github.com/nathanohare/Chemweave/pull/836))
- Developer ▸ Style Check marks what breaks the style guide in the window as it is now: text cut off, essential controls squeezed or covered, British spellings, commands not in Title Case, and type sizes or corners off the standard sizes. Copy List gives a numbered list with each problem's place. ([#836](https://github.com/nathanohare/Chemweave/pull/836))
- Inspect Element also names what is drawn: point at an atom, bond, arrow, text or shape to see its id and stored values, and copy just that object as CDXML text. ([#836](https://github.com/nathanohare/Chemweave/pull/836))
- Developer ▸ Round-Trip Check… saves the open drawing, presentation, document or spreadsheet in its own file type, reads it straight back and lists what was lost or changed, without writing anything to disk. ([#836](https://github.com/nathanohare/Chemweave/pull/836))
- Developer ▸ Command Log lists each command as it runs, with how it was run, how long it took and how many undo steps it made, beside the drawing's Undo History. A command that made more than one undo step, or changed the drawing with none, is marked. ([#836](https://github.com/nathanohare/Chemweave/pull/836))
- Developer ▸ Window Size… sets the window to a size people use (a laptop, an iPad, the smallest allowed) or one you type, to see how Chemweave looks there. In a browser it opens a new window of that size. ([#836](https://github.com/nathanohare/Chemweave/pull/836))
- SI Project: a PDF page that could not be drawn (a gray box in the SI), or a PDF that can't be read, is also a warning naming the file and pages: on the compound for its attachments, HRMS reports, figures and structure picture, and in the project's warnings for section figures, table pictures and Attachment sections. It goes when the file draws again or is taken off.
- Canvas: a warning on a text box read as an antiaromatic ring ion (C₅H₅⁺ or C₇H₇⁻), which is seldom what is meant.
- Canvas: a warning on a listed ion written with a charge of the other sign, such as BF₄⁺ or NH₄⁻ (“listed as an anion (tetrafluoroborate): check the charge”); such text is not counted as that ion.
- Documents: Paragraph ▸ Tabs has Word's Default tab stops box, setting how far apart the tab stops after a paragraph's own fall. Word, RTF and OpenDocument files keep their own default tab stops, and tabs are laid out with them on the page, in print and PDF, in contents and indexes, and on the ruler.
- Canvas: text read as the trityl anion (Ph₃C⁻, Tr⁻) gets a warning to check its charge; it is still read as the trityl anion.
- Spreadsheet: whole rows keep their own formatting: a row formatted in Excel opens with its formatting in every cell, empty ones too, and is saved back, and formatting whole rows here (fill, borders, Increase Indent, the Format Painter) does the same. New cells in the row start with it, and where it crosses a formatted column the cell has both.
- Charts: error bars can run both ways, or up only (Plus) or down only (Minus), with Direction in the chart's series settings. One-way error bars in Excel, Word and PowerPoint charts open as drawn there and are saved back the same way, also from dashboards.
- Insert ▸ Import with AI on the SI Project tab copies a guide for AI assistants, with a starting message to paste into your AI's chat, and adds a short note for AI assistants (AGENTS.md) to the project. New SI projects get the note too.
- Help ▸ Copy Guide for AI Assistants and Help ▸ Save Guide for AI Assistants… give the same guide in any kind of tab, to paste or as a Markdown file.
- the user guide has a page for AI assistants that import a Supporting Information into an SI project: the file format, the rules for missing and conflicting data, and a script that checks the result.
- SI Project: Structure from Name makes a compound's structure (Home ▸ Structure) or a new figure (Insert ▸ Figures) from a name, SMILES or CAS RN, read as Document mode reads it; it asks before replacing a structure, and is one step of Undo.
- SI Project: Insert ▸ Equation puts an equation typed in LaTeX into the Live Preview's text, in Document mode's equation window; double-click it to change it. It shows in the preview and PDF and is a Word equation in the compiled Word file.
- SI Project: Insert ▸ Link (Ctrl+K) links words selected in the Live Preview to a web page, DOI, email address, file, or a compound, figure, table or scheme of the SI. Ctrl+click follows it, right-click edits or removes it, and the compiled Word file gets a real link.
- SI Project: Paste ▾ in the Live Preview has Word's Keep Source Formatting (bold, italics, underline, subscripts and superscripts kept across compiles, and what Ctrl+V does now), Keep Text Only (Ctrl+Shift+V) and Paste as Picture (a new figure from a copied picture or drawing).
- SI Project: the Font group's corner button opens Document mode's Font box for the words selected in the Live Preview: All Caps, character spacing and kerning, and Change Case, which changes the words in the fields they come from as one step of Undo.
- SI Project: Home ▸ Paragraph has Bullets and Numbering with Document mode's bullet library and number formats, Tabs…, and a corner button for Word's Paragraph settings (indents, first line, spacing, line spacing, Keep with next, Keep lines together); Increase and Decrease Indent move a list item a level.
- SI Project: View ▸ Ruler shows Document mode's ruler over the Live Preview, to drag indents and set tab stops. Everything set in the Live Preview's paragraphs is kept across compiles and goes into the Word file.
- Document: the Paragraph settings have Keep lines together, as Word's: a paragraph that won't fit on what is left of the page goes to the next page whole.
- SI Project: a Table Design tab for SI tables, with Shading and No Shading, and Borders as in Word (line, weight and pen color, the Borders menu and Border Painter) for the selected cells or the whole table; they show on the SI page and in the Live Preview and are in the compiled Word file.
- SI Project: Table Layout has Select Table, View Gridlines, Top, Middle and Bottom alignment in cells, Cell Margins, a column Width box, AutoFit Contents, AutoFit Window and Distribute Columns. Each is one step of Undo.

### Changed

- Canvas: new CDXML files record Chemweave instead of Chem Illustrator as the program that made them; files saved before keep the name they had. ([#843](https://github.com/nathanohare/Chemweave/pull/843))
- The example rows on the New Spreadsheet window's template cards, and the Header & Footer window's example footer, now use made-up names, initials and places. ([#839](https://github.com/nathanohare/Chemweave/pull/839))
- Help ▸ Send Feedback sends reports to the feedback relay's new address. ([#839](https://github.com/nathanohare/Chemweave/pull/839))
- Reading structures from pictures and PDFs (Import Structures, Make Editable) is about three times faster in the Windows and Linux apps: the slow part now runs natively on all the computer's cores instead of one. Macs keep the earlier speed for now, and a portable copy that updates itself gets the speed-up after downloading the portable zip once more.
- Slides: opening a deck with many pictures and typing or dragging in Outline View on a long deck are faster.
- Copy and paste: copying large drawings and opening ChemDraw files with large pictures or many kept objects is faster.
- Canvas: the Smart Scheme, Arrange and Align previews and the text helpers beside reaction arrows respond faster in large drawings.
- SI Project: importing spectra matches them to compounds faster, the X-ray checks keep their results for more structures, opening a project no longer reads attached text files, and pasting a large block into a table is quicker.
- Document: References ▸ Mark Entry's Mark All now says it marks every paragraph with the selected text, or the word at the cursor when nothing is selected (which is what it always did).
- Newman Projections: a torsion energy chart made before this version keeps its angles with the old, opposite sign (and its projections mirrored for a chiral bond); make the chart again from the Newman Projection window to show them with IUPAC's sign.
- Document: in long documents, Replace All, Accept All Changes, tracked formatting, Sort, Delete Style, Promote and Demote, dragging headings in the Navigation pane, change bars, formatted headers and footers, typing in a protected document and Zotero's Refresh do their work in one pass over the text instead of once for each change, place or paragraph.
- Spreadsheet: long running totals over formula columns, long banded tables, filters on long tables or long value lists, DUPLICATE down a long list, and Copy or Format Painter on whole columns are much quicker.
- Compound Library: clicking, arrowing and typing in a long library are much faster. Pictures are drawn only as their rows scroll into view, and rows are kept as you search.
- Knowledge Base: typing a structure searches faster, because each row's structure is worked out once, including rows of tables imported later.
- NMR: an NMR section opened with the panel is predicted once, not twice, and moving over the spectrum strip no longer redraws the structure when the same peak stays under the pointer.
- Spreadsheet: ribbon menus (Borders, Insert, Delete, Fill Color, filter buttons), the fitted-line names, conditional formatting presets, Data Validation, PivotTable layout, Sparklines, chart panel and Solver buttons use Excel's names in Title Case; Manage Rules has Edit Rule….
- Spreadsheet, Document, Slides and Canvas: help sentences that sat on a line of their own (Data Table, Remove Duplicates, Outline Settings, Custom Views, Create Sparklines, Charts pane, Dashboard panel, Find and Replace, Equation, Insert Link, Format Background, Picture Format, Theme, Figure and Style panels) now sit behind an "i" tip.
- Slides and Document: Replace All, Playback options, Decrease Indent and Increase Indent, Picture Format, Style panel table buttons, Link to buttons, Footnote and Endnote and other buttons and window titles use Office's names in Title Case.
- Slides, Spreadsheet and Document: Edit ▸ Undo and Redo name steps (Add Section, New Slide, Set Up Show, Row Height, Reset to Calculated, Clear Slicer and so on) in Title Case, the same whichever way the command is run.
- Spreadsheet: formula error tips say "Chemweave" and "Formulas ▸ Name Manager"; Flash Fill says "capitalized"; highlight animations say "gray".
- Files: old Excel workbooks, and Excel files with many formulas, embedded objects or sorted structure tables, open faster.
- Slides: Reuse Slides and View ▸ Notes Page open at once and draw their slide pictures a few at a time.
- Spreadsheet: Insert ▸ All Charts opens at once and draws its charts a few at a time, waiting until you stop changing the selection. Tables on a dashboard sort long text columns faster.
- Picture Format: moving the Brightness, Contrast, Recolor and Transparency settings on a picture with Remove Background or sharpening is quicker, sharpening and softening use less memory, and a large photo shown small is worked out at about the size it is shown (exports and large views still get the full picture).
- Canvas, Slides: blurred shadows, dot and line patterns and highlight effects are worked out once rather than for every part of the screen they cross.
- Spreadsheet: Flash Fill, large PivotTables, box and whisker charts, Circle Invalid Data, Go To Special ▸ Dependents and sheets with many sparklines are faster.
- Canvas: Animate Reaction plays, scrubs and saves GIF animations of large schemes faster.
- Canvas: the Stoichiometry Table (Insert ▸ Schemes) has a row for each species, named in its first column, Reagent. Reagents written together on the arrow are a row each, with the equivalents, mol % or molarity written beside them filled in; temperatures, times and the atmosphere go on one Conditions line below the table. A reagent that can't be read works out once its weight is typed in.
- Text formatting: (R) Stereodescriptors in Italics keeps locants upright, as IUPAC prints them: (4aR,8aS) has only the R and S in italics, not the a of 4a.
- Canvas: Center alignment stacks the label of an atom with no bond going up or down (a lone atom, or one with level bonds) below it, as before, but above it when a label below would run into a bond, another atom or its label, or text, or sit inside a ring, and less is in the way above. Home ▸ Center and the Style panel's Label alignment now stack a label the same way.
- Spreadsheet: clicking a bar or slice of a dashboard chart that has no label column (Horizontal axis set to 1, 2, 3…) now says why it can't filter the other tiles and how to give it labels.
- Documents: Paragraph ▸ Tabs in a text box, table cell, footnote or header sets the tab stops of the paragraphs there, instead of leaving it for the document's text.
- Spreadsheet: formatting a large block of cells (more than 50,000) now keeps the format in its empty cells too, as smaller blocks already did and as in Excel, so a number typed in later shows it. Large blocks are kept as one formatted block (not a cell each), are undone in one step, move with inserted and deleted rows and columns, and save to and open from .xlsx files as Excel keeps them.
- Spreadsheet: the Format Painter picked up from a whole column and clicked on one cell formats that column from the clicked cell down, each row taking the look of the same row of the picked column (so a header's look stays in the header row), and leaves the rows above as they were; clicked in the first row it still formats the whole column.
- Spreadsheet: Cell Value rules in Conditional Formatting count an empty cell as 0, as in Excel's "less than" rules, so "not equal to 50" shades blanks in the range. To keep blanks unshaded, put an Empty Cells rule with Stop If True above it. Rules on whole columns and rows, formula rules too, shade empty cells all the way down or across the sheet, as in Excel.
- Spreadsheet: View ▸ Freeze Panes on a sheet scrolled down or across freezes from the top left cell in view, as in Excel, instead of counting the frozen rows and columns from row 1 and column A; the rows above stay out of sight until Unfreeze Panes. Freeze Top Row and Freeze First Column freeze the top row and left column in view. Kept in .xlsx files both ways.
- Canvas: a damaged CDXML file (cut off by a failed copy, say) now says it is damaged and asks Cancel or Open Anyway. Open Anyway shows what could be read as a new, unsaved drawing named "(Recovered)", with a warning that it is incomplete; Save asks for a new name, so it can't replace the original by accident.
- Canvas ▸ 3-D Model ▸ Export ▸ Gaussian/ORCA Input…: picking the other program changes the Method box at once to that program's usual method, so you see the change before you save. A method typed in the wrong program's spelling is still swapped when saving, with a message.
- Style: the first choice in every color menu is called Automatic.
- Document: the figure commands are named alike everywhere (right-click menu, Keyboard Shortcuts and Search): Convert Structure to Figure, Convert Figure to Structure and Convert All Structures to Figures…
- Document: Convert All Structures to Figures… moved from the right-click menu to the Insert tab (Chemistry group, All Structures to Figures), since it works on the whole document. The bar that offers figures on opening a file now says Convert to Figures.
- Flip Horizontal and Flip Vertical now mirror design shapes, glassware and pictures as well as structures, in every mode (Canvas, Slides, Design and drawings in documents), and the flips are kept in ChemDraw files and Word files. Equations, ChemDraw objects, TLC plates, gels, crystal structures and videos still only move, so they stay readable.
- SI Project: Picture Format ▸ Crop and Rotate no longer save a second, edited copy of a figure's picture. The figure keeps how it is cropped and rotated, and the SI page, the Live Preview and the compiled SI show it that way; the picture's file is never changed. ([#844](https://github.com/nathanohare/Chemweave/pull/844))
- SI Project: a figure from an older project that shows an edited copy (named "(edited)") still opens as it was; its next Crop, Rotate or Reset Picture goes back to the original and moves the copy to the Trash. ([#844](https://github.com/nathanohare/Chemweave/pull/844))
- SI Live Preview: compiling an SI with much formatting or custom text is faster, and the Word snapshot no longer re-reads every spectrum PDF on the main thread. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Project: Split Cells gives the new cells the merged cell's alignment, text size, shading and the borders of the edges they are on.
- SI Project: the SI guide no longer mentions an older program that is no longer developed. ([#842](https://github.com/nathanohare/Chemweave/pull/842))
- Small text that was below the smallest standard type size is now 11 px, so it is easier to read. This covers the Analysis panel's source and estimate notes, toolbox names in Settings, the keys on the Hotkeys keyboard, count badges such as a comment's initials, Smart Scheme step numbers, Format Favorites names, NMR source marks and Settings tags. ([#838](https://github.com/nathanohare/Chemweave/pull/838))
- The Analysis box on the Classic Canvas ribbon and the Periodic Table window now use the standard type sizes, so the Analysis box's rows and formula are slightly smaller, and the Periodic Table's title and symbols match the rest of the app. ([#838](https://github.com/nathanohare/Chemweave/pull/838))
- Subscripts and superscripts on formula buttons, in the MO diagram text and in the Smart Scheme pane are now three quarters of the text around them, so they grow with it. ([#838](https://github.com/nathanohare/Chemweave/pull/838))

### Fixed

- A label that turns by itself to face away from its bonds (OH, NH2) still does so after the drawing is saved as CDXML and opened again. Before, it stayed facing the way it faced when saved. A label direction set by hand stays set, even when it is the way the label would face by itself. ([#837](https://github.com/nathanohare/Chemweave/pull/837))
- A chemical label drawn on its own with no bonds, such as OMe or Ph, opens again from a CDXML file saved now as an atom label, not as a text box. This includes a label whose bonds were deleted after the file was opened. ([#837](https://github.com/nathanohare/Chemweave/pull/837))
- The Alt+Q shortcut in the search box at the top of the window uses the standard small type size. ([#837](https://github.com/nathanohare/Chemweave/pull/837))
- Opening a damaged ChemDraw file with a long, broken DOCTYPE no longer freezes the app while it looks for the part that can be read. ([#846](https://github.com/nathanohare/Chemweave/pull/846))
- Computational chemistry: a species file name ending in a long run of job words glued onto a number (such as 1optfreqoptfreq…) no longer slows the import. ([#846](https://github.com/nathanohare/Chemweave/pull/846))
- SI Project: a file dropped or pasted on a compound's report box, the manuscript or the attachments is added once, instead of also landing on the hidden drawing or opening in a new tab. A picture dropped elsewhere on the SI Project says where it can go; drawings, documents and other files dropped there still open in a tab.
- Copy and paste: a pasted reaction stays selected whole, so its arrow and + signs move with it and are kept inside a page's fixed edge, and wrap onto new rows beside its structures.
- Copy and paste: Cut deletes what it copied, even when something else is clicked or another slide or tab comes up while the copy is made.
- Copy and paste: CDXML text on the clipboard that can't be read is pasted as text in a document or a spreadsheet, instead of nothing happening.
- Copy and paste: Copy as Molfile Text on an empty drawing says there is nothing to copy instead of copying an empty molfile.
- Slides: a guide being dragged, or dragged out of a ruler, is drawn where the pointer takes it.
- Slides: Fit Keyframe to Selection keeps the keyframe's title, zone color, spotlight and detour.
- Slides: Slide Show ▸ Clear acts on the slides selected in Slide Sorter.
- Slides: narration recorded with Record Slide Show is undone with its timings in one step, and is not lost without a word when the presentation is closed while the recording is being kept.
- Slides: Lock Structures says it works on slides when used elsewhere, instead of claiming a lock it doesn't apply.
- Slides: Insert ▸ Action Settings is grayed out for the frames of TLC plates, Smart Schemes, Newman projections and torsion charts, which it can't change.
- Slides: Export Picture works on a canvas slide whose selected keyframe was deleted.
- Settings: choosing the style that is already the default for new files in File ▸ Drawing Style, with its box left alone, no longer changes that default.
- Files: Batch Convert to a SMILES list offers a .smi file name instead of .zip, and converting into a folder never writes over a file already there (the new file gets a " (2)" name; a folder that can't be checked stops the save and says why).
- Canvas: Picture Style shows at once and marks the file as changed.
- Canvas: the Analysis panel stays cleared when the selection is cleared while a structure is still being analyzed.
- Canvas: Place on Page in the 3-D Model window works only on the drawing and structure the model was made from, and its check of the stereocenters never undoes an edit made meanwhile.
- Canvas: a picture waiting to be placed goes away when another tab or slide comes up, and the next click works as usual.
- Canvas: a linked Newman projection whose slide or tab was left before it was worked out again is worked out when it shows again.
- Canvas: Expand Label, Contract Label, Number Compounds, Clean Up Structure, Smart Clean, Clean Up Options and Orient Like First are not applied to another drawing that comes up while the chemistry engine works.
- Canvas: Map Atoms is undone in one step when its number box style was changed, and changes nothing when there is no reaction step to map.
- Canvas: Name to Structure skips a text box deleted while its name was looked up, and puts the structure where the box is now.
- Canvas: Scale works when the bond length box is cleared and a size is typed.
- Canvas: Orient Like First says only that the structures could not be compared when that happens, and Clean Up and Orient Reaction is undone in one step.
- Canvas: the Undo button shown after a flip that inverts stereocenters undoes only the flip, and says so when something else has changed since.
- Canvas: Text Guides can be turned off for a plain reaction arrow selected with other straight arrows.
- Canvas: Chemistry ▸ Check Structure goes to the text box problems the Warnings box lists, such as an ion without its charge.
- Canvas: changing Outline the rest of a group in Settings ▸ General shows at once.
- SI Project: Add to SI Project with several structures is undone in one step.
- Document: documents linked to two SI projects changed close together both follow the changes.
- Help ▸ Send Feedback: the page picture of a very large drawing keeps to 2000 pixels a side.
- View ▸ Reading Mode Colors: a palette chosen and saved under a new name keeps that palette's colors.
- Format Favorites: renaming a favorite to the name of another one is refused instead of deleting the other favorite.
- Files: AutoSave and recovery copies keep running while a tool window such as Symbol or a PivotTable's fields stays open beside your work.
- Files: AutoSave no longer stops for a file, with no notice, when a check for changes on disk happens while the app is saving it. On a slow folder (OneDrive, a network drive) the app no longer takes its own save for a change made elsewhere.
- Files: a recovery copy that can't be reopened at the next start is kept, so File ▸ Versions and Recovery ▸ Recover Unsaved Work can try again. Before, it was deleted.
- Files: AutoSave and Recovery Options keeps each number within its limits as soon as you press Save. AutoSave can no longer be set to save every 0 seconds, and a field left empty keeps its value.
- Files: closing a tab no longer closes another tab's notices, such as tab 12's "changed on disk" notice when tab 1 closes.
- Files: Restore Version stops, and says why, when what the tab has now can't be kept as a version first. Your unsaved changes are no longer replaced.
- Files: one tab that can't be copied no longer stops the recovery copies of every other tab.
- Desktop app: after an update's restart, the copy of an unsaved tab is kept until that tab's recovery copy has been made, and then let go.
- Web version: saving, and listing versions and recovery copies, no longer reads every kept copy into memory.
- Assistant: an answer that shows a SMILES or a scheme in a block of its own before its proposal keeps the proposal, and Accept is offered.
- Assistant: an answer cut off at the AI service's length limit now says so, instead of ending without a word.
- Knowledge Base: Reagent Safety finds harmonized hazard codes written with their EU letter (H360D, H360FD, H350i). DMF, NMP and similar solvents now show "May damage fertility or the unborn child", and nickel salts with H350i get the Carcinogen 1A/1B badge.
- Knowledge Base: the lowest LD50 for each route compares doses in mg/kg, so 50 mg/kg is shown ahead of 0.2 g/kg.
- Knowledge Base: nitrobenzene, the nitroanilines, pyridine N-oxide and other neutral compounds with charges written apart now get a skin permeability estimate. Salts and zwitterions such as glycine still get none.
- Knowledge Base: "Ca" on calcium (the Electronegativity table's symbols, Ca²⁺) no longer shows NIOSH's carcinogen note. "(Ca)" after an IDLH still does.
- Knowledge Base: Hammett Constants files styryl, (E)-prop-1-enyl, phenylazo and the other groups written with a double bond's geometry under the atom they're attached through, not Other.
- Knowledge Base: in Hard and Soft Acids and Bases, the negative electron affinities sort before the positive ones, and Copy Table pastes them into Excel as numbers.
- Library: syncing with Zotero keeps a reference's own collections, PubMed ID and abstract when Zotero has the same paper. A tag taken off in Zotero is taken off here too, and tags you added here stay.
- Library: changes you make while Sync with Zotero is still reading your Zotero library are no longer undone when it finishes. An item Zotero lists twice no longer makes two references, and a collection deleted in Zotero no longer comes back.
- Library: the PubMed ID box in References and the Library takes a pasted citation or PubMed link and adds only its PMIDs ("PMID: 31234567", "PMIDs 1, 2 and 3", pubmed.ncbi.nlm.nih.gov/…), not the year, volume and pages. A group author such as "ATLAS Collaboration CERN" stays as written, and a Zotero group's web address with the group's name in it is accepted.
- Library: an item without an id in the library file no longer appears twice after a save. Changes made to the library on another computer show in the open Library windows. A save that failed is tried again, including when the app closes.
- Find Structure in Files: a second search of a large folder no longer reads thousands of files again, and "contains" searches check the indexed structures in one go.
- NMR: a terminal vinyl CH (styrene, 1-hexene) is predicted as dd, not tt.
- NMR: Check Data stops reading a peak list at the next nucleus's list (19F, 31P) or at HRMS, IR, mp, [α]D or Rf, so those numbers are no longer taken for peaks. A solvent written (CD₃)₂SO or (CD₃)₂CO in the header is recognized.
- NMR: after a background prediction or simulation fails once, the next one runs in the background again instead of on the main thread.
- Import From Picture and Make Editable: Ts, Ac, Pr, Ar and Y written as groups stay groups, instead of becoming tennessine, actinium, praseodymium, argon or yttrium atoms. Iodine labels written as a bare I are found.
- Import From Picture: a reader that stops partway now says so, instead of waiting forever. An AI model's answer in words gives its SMILES, not its first word, and a SMILES with a stereo backslash is read.
- Make Editable: caption words NaCI and AcCI become NaCl and AcCl, while CIP, CIS, compound labels such as S10, and formulas such as C10H21 and C10H20 are left as written. Boc20, Ag20 and the like still become Boc₂O and Ag₂O.
- NMR: predicted spectra no longer use 3-D coupling constants for bonds next to a three- or four-membered ring (cyclopropanes, oxetanes), and the two protons of a CH₂ with different shifts share the mean of their couplings, so their multiplets match.
- Find Structure in Files: hits from files already indexed show at once, before the search reads a file that takes a while.
- NMR: Check Data also ends a peak list at a melting point written M.p. or Mp.
- Files: a CDXML file that is damaged or cut short is refused with a message instead of opening as part of its drawing (padding after the drawing's end, as in ChemDraw objects inside PowerPoint files, is still fine), and a file crafted with many unclosed DOCTYPE declarations is refused at once instead of freezing the app.
- Files: ChemDraw labels that show a negative charge as a hyphen and a number (O-2) keep showing it, and older ChemDraw captions with accented letters break their lines in the right places.
- Files: a table with a heading joined across most of its columns keeps all its heading rows when reopened, and a one-column table with All Borders keeps its lines.
- Files: an aromatic ring's circle is resized with its ring when the structure is scaled and moves with its ring where ChemDraw put it, and a ChemDraw file saved without changes is saved exactly as it was.
- Files: a ring fill or curve that loses its shadow or other effects no longer leaves a second copy of itself in the CDXML file.
- Files: curved and elbow arrows keep their Auto-Animate piece through CDXML, and an arc arrow made straight takes ChemDraw's older copy of it along.
- Files: a page added to a CDXML file that had none no longer takes an id another object already has.
- Files: Marvin files write the reaction's own arrow as its arrow even when another arrow was drawn first, keep wavy bonds and text with "]]>" in it, and Marvin, CML and ChemDoodle saves say when hydrogen or dative bonds are written as single bonds.
- Copy and paste: pasted variable attachments, glued connectors and reagent arrows point at the pasted copies instead of the originals, and pasted arrows keep their Animate Reaction shifts and slides.
- Copy and paste: a one-cell table copied here pastes as a table, and a single word, file name or web address copied beside a picture or cells no longer pastes as a structure, in the desktop app and in the browser.
- Copy and paste: pasted drawings resized to fit keep bold and dashed arrows in proportion, and HTML tables with a table inside a cell keep their joined-down cells in place.
- Files: CML and Marvin atoms with no coordinates are left out instead of being piled up in one place, and opening such a file says how many were left out.
- Files: saving a singlet radical as ChemDoodle JSON says that it opens again as a triplet.
- Files: File ▸ Export ▸ Batch Convert counts damaged SD file records as failed, makes names Windows can use (no CON or NUL, no dot or space at the end), and names many records of the same name quickly.
- Desktop app: a name with a dot in it, such as "Compound 1.5", gets its file extension when saved.
- Files: a workspace file with an empty entry opens the right tab and split.
- Files: two subscripts side by side in a ChemDraw TLC plate's Rf label sit level.
- Canvas: putting a second finger down while reshaping a curved arrow puts the arrow back, and Undo keeps working.
- Canvas: clicking a bond with the Partial Bond tool makes it a partial bond, as drawing one with the tool does, not an ordinary dashed bond.
- Canvas: Arrange in a Row, Column or Grid with nothing selected leaves hidden and locked objects where they are.
- Slides and Design: Text Direction, Columns and AutoFit while typing in a shape or table cell no longer change the text box typed in before, and no frame shows round that text box.
- Canvas: structures placed in free space (Import Structures, paste) no longer land on the far part of a long caption or across a long bond.
- Canvas: 3-D Perspective builds the shape again after a structure is flipped or its double bond turned the other way round, instead of snapping back to the old one.
- Canvas: Copy as Picture, export and Fit to Window include every line of a caption with several lines.
- Canvas: dragging the axis handles of an elliptical arc arrow no longer sends its head to the other side of the ellipse.
- Next File and Previous File go on past a canvas shown beside a document or sheet in split screen.
- Canvas: the right-click menu opens for a long press, the Menu key or Ctrl+click after a right-button pan.
- Canvas: a mouse's Back and Forward buttons no longer draw on the canvas.
- Canvas: clicking an atom again quickly after an Undo no longer undoes an earlier change.
- Canvas: the Smart Scheme branch marks follow every atom selected, not only the first four.
- Canvas: a chain of one atom drawn in empty space is one atom.
- Canvas: Select All leaves out hidden text boxes, and leaves out structures while they are locked.
- Canvas: Rotate in 3-D and Rotate in Perspective turn a structure changed while its shape was being built as it is then.
- Canvas: Delete after Select All deletes everything selected, even when a curved arrow's join was pressed before.
- Canvas: the rotate handle and Flip use the box of the objects selected now, not that of an earlier selection.
- Canvas: Align Left, Center or Right with atom labels and text selected is undone in one step.
- Canvas: a frame read from a file keeps following its structure after an atom of it is deleted.
- Canvas: up to 1,000 guides are kept when a file is opened again (none past the 200th were before); at that number the Guides toolbox's add buttons are turned off, with the reason in their tips.
- Canvas: pinch-zoom goes on after a third finger touches and lifts.
- Canvas: Redo no longer brings back an undone change after a paste or other change made since.
- Canvas: the far side of an arc arrow bent far round is repainted when it moves.
- Canvas: a long bond can be picked again after an Undo makes it long.
- Design and Slides: connectors glued to a shape with a shadow or frame end on the shape's sides.
- Canvas: a half-headed (fishhook) arrow bent through straight to the other side keeps its barb on the outside of the curve.
- Settings: a damaged settings file that couldn't be moved aside is never written over; the message says how to get settings saved again.
- Settings: a setting changed just before the window closes or the page is left (such as the file just saved on File ▸ Recent) is saved.
- Files: opening a file no longer closes an untouched new tab that has another window open, an SI project, or a file opened with a name like a new one's (such as Document 1.docx in a browser).
- Canvas: saving a drawing on a fixed page that is moved back onto the page leaves the tab saved, and recovery copies no longer move the drawing.
- Files: Save Workspace leaves a drawing being edited from Word or PowerPoint going back there.
- Files: Open Workspace restores the split screen with the right tab when a listed file is already open beside a document.
- Canvas: Distribute Horizontally and Vertically keep the objects reaching furthest out where they are.
- Canvas: Scale also scales arrows' own line widths and shaft spacing and shapes' line widths.
- Canvas: Esc during a drag puts what was dragged back where it started.
- SI Project: a peak report typed with superscript digits ("¹H NMR (400 MHz, CDCl₃) …") no longer gets a second header in the compiled SI; its header is bold and linked to its spectrum as usual.
- SI Project: the Live Preview of a landscape section, or of a compound's spectra, shows its first page on its side.
- SI Project: the Live Preview of one section, sub-section or compound uses the heading level and heading number Compile prints.
- SI Project: the Live Preview numbers a compound's spectra pages without counting spectra that are left out of the SI (such as TIFF pictures), and no longer reads every earlier spectrum file again on each change.
- SI Project: the automatic X-ray caption names stick, space-filling and wireframe drawings as such, not as a ball-and-stick model.
- SI Project: the dashboard shows the spectrum type "2D NMR" as typed, not with a superscript 2.
- SI Project: stereodescriptors with lettered or primed locants, such as (3aR,7aS) or (1′R,2S), are printed in italics in compound titles.
- SI Project: the residual chloroform peak in CD₃OD is checked at δ 7.90.
- SI Project: the HRMS field's M can be set to any piece of a very large salt, not only the first.
- SI Project: the warning about a reference whose authors are typed on one line names the reference by its first author.
- SI Project: pasting nothing into a table no longer splits a merged cell.
- SI Project: a label font chosen in Project Settings with the default sizes is saved for SI Assistant too.
- SI Project: saving page settings keeps settings written by SI Assistant or a later version.
- SI Project: restoring a spectrum from the Trash when its name is taken again keeps its original file with it, so removing it later can't take another spectrum's original to the Trash; an original that can't be put back stays in the Trash as files to move back by hand.
- SI Project: deleting a section while another section's file can't be read keeps the deleted section's place and sub-sections for Restore.
- SI Project: a picture added to a section never writes over a picture of the same name with another extension.
- SI Project: replacing an X-ray section's CIF file when the new one can't be put in place leaves the old one in place.
- SI Project: Apply Default Fields lists Notes once when Notes is one of the default fields.
- SI Project: moving a compound of a scheme page to another section, when its folder can't be moved, leaves the scheme box as it was; drawing a structure over a box's picture, when it can't be saved, keeps the picture.
- SI Project: Undo waits for a save, move or deletion that is still under way, so it is never recorded into the wrong step.
- SI Project: Import SI keeps the first letters of numbered sub-headings ending in ":" or ".", such as "2.1 Solvents:".
- SI Project: Import SI no longer splits plain-numbered reference lists at a year (such as the "2" of "2010"), and still starts an entry at "2 (a)", a lower-case name such as "van der Waals" or a quoted title.
- SI Project: Import SI no longer turns ring locants in names or reaction orders, such as benzo[d][1,3]dioxole, [3,3]-sigmatropic or a [1,2] shift, into citations.
- SI Project: Import SI reads an optical rotation written without "=", such as "[α]D20 +12.3 (c 1.0, CHCl₃)", with its whole value, and one measured at a temperature with decimals, such as "[α]D 22.5 = +10.2".
- SI Project: Import SI gives compounds their structures from drawings labeled with a stereo prefix, such as "(S)-3a", and from unlabeled drawings of a salt; a reagent salt drawn beside a compound, such as AgOTf, is not taken for a compound.
- SI Project: Import SI keeps pictures and drawings placed in Word tables, and reads the text of tables nested three deep once.
- SI Project: Import SI reads Word paragraphs marked as body text (outline level 9) as text, not as headings.
- SI Project: Import SI keeps underlining in text it splits, and keeps short lines above a PDF figure's caption when the figure is cut from below it.
- SI Project: importing into an existing section keeps typed values of fields taken off a compound's page, and two general procedures of the same name get the right note.
- SI Project: the manuscript check no longer reports table cells without a value ("–", "n.d.", "trace") as differing from an empty SI value, nor bold numbers in headings and the reference list as compounds.
- SI Project: the manuscript check reports a compound number linked to an SI compound that was deleted, and manuscript data for a scheme label with no compound page.
- SI Project: Use SI Value in the manuscript check no longer doubles a sign or a % sign (">>99", "quant.%").
- SI Project: the Manuscript Check reads "r.t." as room temperature, and tries a structure comparison again after the chemistry engine has restarted.
- SI Project: an mzXML HRMS report with an empty scan can be read, an Excel listing says how many lines are really left out, and a report whose file name differs only in case is found.
- SI Project: an HRMS report read in the web version stays readable after its first read.
- SI Project: a spectra section's Frame, Caption and Look settings now show and hide their Width, Caption Size and Color boxes as you change them.
- SI Project: choosing a general procedure no longer wipes the placeholder values you had typed.
- SI Project: a double-click on an NMR report's ✕ removes that report only.
- SI Project: Move Up and Move Down on a scheme page move the page among its section's pages, not the whole section, and say what to select when nothing movable is picked.
- SI Project: Enter in the Search box of Cite from My Library adds the ticked references instead of cancelling.
- SI Project: Cite from My Library works on a compound that had no References value yet.
- SI Project: Tab through the ID table keeps the keyboard focus, and the characters you type in the next row, after each entry.
- SI Project: the project's dictionary is read again after you leave the tab before it was read.
- SI Project: Add by DOI keeps a comma or semicolon that is part of a DOI.
- SI Project: Add by DOI adds nothing to a project you have left while the DOIs were looked up.
- SI Project: the browser's spelling check stays on when Chemweave's own speller can't be loaded.
- SI Project: two changes made quickly to the default fields of a Data section both stay.
- SI Project: the arrow keys scroll the page when a button on it has the focus; they still move between rows in the tree.
- SI Project: Add Field ▸ A custom field now gives names with no letters or digits a field each; before, it refused the second one.
- SI Project: Paste Spectrum reads the clipboard before waiting for earlier saves.
- SI Project: Paste Spectrum, Structure to Name and Name from PubChem no longer say they changed something when the change could not be saved.
- SI Project: dropping report files on a compound writes the HRMS field and the report as one step of Undo.
- SI Project: Live Preview compiles again after a failed compile.
- SI Project: the numbers of tables, figures and schemes are worked out only when the project's files change, so big projects stay quick.
- SI Project: the tree looks up the open flags once, not once for each compound.
- SI Project: Insert Structure in a scheme's conditions is one step of Undo.
- SI Project: changing an ID or yield on a scheme page no longer redraws the whole strip, so your keys and structures stay put.
- SI Project: a file dropped on the Attachment preview or the Manuscript Check page is no longer also opened by the window, and the window's dashed drop outline goes away.
- SI Project: Remove File keeps the file and the section as they were when the section can't be saved.
- SI Project: a replaced PDF of the same name and size shows its new pages, and a long PDF is not read through again each time the page is drawn.
- SI Project: Manuscript Check no longer runs two checks at once.
- SI Project: Manuscript Check says that the check failed, instead of "Reading the manuscript…", when it could not be made.
- SI Project: on the cover page a Spacing over the most shows the value that was kept.
- SI Project: a double-click on an author's ✕ on the cover page takes off that author only.
- SI Project: a double-click on a row in Trash starts one Restore, not two.
- SI Project: pasted HTML keeps the cells of a table row apart, keeps blank paragraphs, and a list item holding a paragraph stays on one line.
- SI Project: the progress window no longer waits for animation frames while the window is hidden.
- SI Project: Move Up and Move Down of a spectrum no longer read and check every file again.
- SI Project: a structure box made smaller on blank space keeps the place where it is dropped.
- SI Project: a spectrum set to "(not matched)" in Import SI can be found again.
- SI Project: what you type in the references of Import SI while Crossref is asked is kept, also in rows still waiting for their turn.
- SI Project: a section name cleared and left in Import SI comes back in its box.
- SI Project Settings: a dictionary that can't be read is no longer shown as empty and written over.
- SI Project Settings: an empty NMR tolerance box keeps the tolerance it had.
- SI Project Settings: changing Normal moves the styles that follow it without saving the old Normal into them, and a value you typed in one of them stays.
- SI Project: a double-click in a figure's Label box selects a word instead of opening the drawing tools.
- SI Project: Paste Picture says so when the clipboard holds only text.
- Document: Insert ▸ Quick Parts ▸ Field ▸ Time now shows the time (it showed today's date).
- Document: Make Editable reads a cropped EMF or SVG picture at its own proportions, and a crop that rounds past the picture's edge or reaches outward no longer reads wrong pixels.
- Document: changing the style of a structure made editable keeps what you corrected by hand (atoms, colors, arrows, shapes and captions), drawn at the other style's bond length, and keeps its size, turn, tracing and cleared alt text, instead of going back to the first reading.
- Document: right-clicking the body text while typing in a table cell, text box or note now works on the body text clicked, not on the box's text.
- Document: the Text Highlight Color menu highlights the text in the table cell, text box or note you are typing in, and with Select Text with Similar Formatting it highlights every place found.
- Document: on a Mac, Option+Left, Option+Right, Option+Backspace and Option+Delete work by word.
- Document: Paste from the Home tab or the right-click menu brings the structures, citations, fields and tables of text copied in the document, as Ctrl+V does.
- Document: dragging a structure's top-right corner handle resizes it from the left edge instead of shrinking it to a sliver.
- Document: the Spelling and Grammar pane no longer changes text at the wrong place after you edit the document or switch documents, and each step is much faster in long documents.
- Document: the Navigation pane no longer searches the whole document again and rebuilds every result when the caret moves; very long result lists show the first 500 (Enter still goes through all of them), folded headings stay folded when paragraphs are added above them, new searches start at the first result, and Shift+Enter starts at the last.
- Document: Web Layout, Draft and Outline draw only the part of the document on the screen, so they stay quick in long documents.
- Document: Use SI Values, linking an SI project and inserting a letter of a compound number are each one step of Undo.
- Document: Insert ▸ Link to a heading is one step of Undo.
- Document: Table Design ▸ Cell Margins ▸ OK with nothing changed changes nothing; the table style gallery no longer swallows the next Escape; Sort with "The first row is a heading" unchecked sorts that row too and the table no longer has a heading row.
- Document: Cross-reference lists a caption that follows a picture on the same line with its own number; Compound Number and Insert Citation in a table cell no longer leave the next text bold or raised.
- Document: Shift+F3 (Change Case) keeps cycling with the cursor in a word; Insert Table with 0 rows or columns gives 1; the Thesaurus works in table cells and text boxes and keeps the spaces round a selected word; clearing First page number leaves the numbering alone (0 still works, to leave a cover page unnumbered).
- Document: Read Mode comes back on the page you were reading after switching tabs; a new split window shows View Gridlines as the first one does; Wrap Text keeps a figure where it was in documents whose sections have different page sizes; the figure panel uses the margins of the figure's own section.
- Document: the Style controls of the Paragraph and Style panels are off while you type in a table cell, text box or note (they used to restyle the paragraph that holds it); the Line Spacing boxes work on the cell's own paragraph.
- Canvas: Clean Up Structure keeps stereocenters drawn with hollow or wavy wedges as it keeps ones drawn with plain wedges, and Clean Up, Flip, Orient Like, mirrored templates, 3-D placement and Perspective treat a hollow wedge as a wedge (a hollow wedge turned over becomes a hashed wedge).
- Canvas: Contract Label refuses a selection in more than one piece instead of deleting the atoms that aren't joined to the group.
- Canvas: Show Terminal Methyls on a selection with no chain end no longer takes every written-out CH₃ and Me off the rest of the drawing.
- Canvas: the t-Bu or tBu look leaves ligand abbreviations such as tBuDavePhos, ItBu, iPr-MACHO and t-Bu-Xantphos as they are spelled, so they are still read as the ligand, and still restyles labels that read the same either way (CO₂tBu, PnBu₃, P(t-Bu)₃).
- Canvas: clearing a stereo label typed by hand takes the typed text off the drawing where the rules can't decide a label, and brings back the label a file had before it was typed over.
- Canvas: Expand Label keeps deuterium in CD₃ and OCD₃ labels and keeps the charge set on the label: PPh₃ with a + on phosphorus, CO₂ and SO₃ with a − on oxygen, as the label is read.
- Canvas: redrawing a chair flat keeps a wedge that starts at a substituent's own stereocenter as well as the ring's cis or trans, and a substituent's far atoms, and a second chair in it, move in depth with the rest of it.
- Canvas: Clean Up Structure counts a ring one atom bigger than its limit as a macrocycle, so a 37-membered ring no longer stalls it.
- Canvas: Kekulize and saving report quickly that a circled ring system has no Kekulé structure (one carbon too many, or carbons that can't be paired off), instead of searching for a long time.
- Canvas: a two-species catalytic cycle is drawn as a round loop instead of two crossing curves.
- Newman Projections: torsion angles follow IUPAC's sign, so the projections drawn on a torsion energy chart show the right rotamer for a chiral bond.
- 3-D Model: finding more conformers by turning a bond, and xTB Refine, keep each conformer's count of equivalent forms in its population.
- 3-D Model: Place on Page and Best View no longer hold up the window for seconds on large models, nor without end on a damaged model whose atoms are all in one place.
- Analysis: a saved m/z or exact-mass line with no decimal places set keeps its own default of 4, and vapor pressures from 99.5 to 100 read 100 instead of 1.0e+2.
- Analysis: deuterated compounds (CDCl₃, DMSO-d₆) get a density estimate.
- CAS RN lookups stop with a message when PubChem or NCI CACTUS stalls after starting to answer, and the message names the service that failed.
- Files: a CIF value with an exponent and an uncertainty (1.5e-3(2)) gets the right uncertainty.
- Files: a crystal structure with contacts longer than 4 Å (cesium salts) draws those bonds, and a molecule written wrapped across a cell face is grown once, without slowing down large structures.
- Files: a stereocenter that carries a text label keeps its enhanced stereo group (and, or) when saved as MOL or SDF.
- Files: a damaged nickname SMILES in a settings or ChemDraw file (an unclosed bracket, a ring number before any atom) no longer freezes or breaks label reading.
- Energy diagrams: Gaussian routes written as #B3LYP or #CBS-QB3, with em=gd3bj, or with scrf(smd,solvent=thf), also where a long route runs on to the next line, give the right level of theory and energy.
- Energy diagrams: species names keep locants (2-naphthol) and endings such as Ser-Asp, still lose a file's order number (01-int1, 2-TS1 and 3_int become int1, TS1 and int), and lose every job word (INT2_opt_freq and int1opt become INT2 and int1).
- Lab Calculator: very small values such as a 2 nM concentration show their figures instead of 0.
- NMR prediction: the methyl protons of fluoromethane couple to fluorine (46.4 Hz).
- Text and paste: a CXSMILES with its |…| extras is read as a structure.
- Document: Word files keep more of what Word showed. Cross-references in text boxes, footnotes and headers keep their text, theme-colored text box fills keep their color, percentage table widths, merged cell borders, drop caps set to None, pictures placed from the top margin, emoji under comments, and each section's own first-page and even-page headers all come in as Word shows them.
- Document: page breaks and section breaks next to tables, and in paragraphs with line breaks, are no longer lost or repeated when a Word file is opened.
- Document: opening a Word file now says so when pictures, equations or fields such as page numbers in footnotes, sections with more than four columns, or pictures in a format that can't be shown are left out.
- Document: saving as Word now keeps the file's own default tab stop, saves WebP pictures as PNG, gives each text box's numbered list its own numbering, closes comments over a table of contents in the right place, and shows a watermark in every section's header.
- Document: saving as RTF keeps tables' titles and notes, merged cells, list numbers (each level counted on its own, Start At and continuation lines), endnotes, and GIF and SVG pictures (saved as PNG), and says so when a picture can't be kept.
- Document: opening RTF files keeps line breaks inside a paragraph (in a list, the next line stays in its item, with no number of its own), section breaks, endnotes, merged cells, and text in other code pages (Cyrillic, Greek and others).
- Document: OpenDocument (.odt) files keep merged table cells, lists inside lists, line breaks inside a paragraph (in a list, the next line stays in its item), and an empty first paragraph in a table cell, and open long documents with many tables much faster.
- Document: old Word (.doc) files show fields in footnotes as their text, keep bold and italic that a heading's style turns off, keep paragraphs whose numbering was taken off out of lists, and open damaged files without hanging.
- Slides: in PowerPoint files, the right-hand box of a Two Content slide stays on the right, flipped lines read as flipped, shadows with no distance stay right under the shape, links to slides after a canvas slide go to the right slide, and comments on every keyframe of a canvas are kept. Opening one now says when flipped arrows or pictures come in unflipped.
- Slides: saving to PowerPoint numbers third-level list items i., ii., iii. (not ix., ccxliii.), and keeps every part of a Summary Zoom when one of its pictures can't go in the zoom.
- Document: typing into a shape's text puts the caret and the typed words in the middle of the shape, where its text is drawn, and a click lands on the letter under it.
- Document: double-clicking a plain header in a protected document no longer takes away the last step of Undo.
- Document: Outline view's Promote and Promote to Heading 1 no longer turn body text hidden by Show Level or a folded heading into headings.
- Document: applying a style or deleting one keeps a paragraph's index entries, marked citations, Set Numbering Value, Shift+Enter lines and content controls; Home ▸ Clear All Formatting keeps its index entries, marked citations and content controls, and the text's language, content control and tracked formatting changes.
- Document: Select Text with Similar Formatting no longer takes in a single different character, line break or figure between two matching stretches.
- Document: Remove Cover Page no longer deletes the document's own text after the cover's page break was joined away, and it puts back the first page's header and page number only if the document had them before.
- Document: Accept All Changes, Reject All Changes and the count of changes now include footnotes and endnotes, and a reviewer can type tracked changes in a footnote of a document protected for tracked changes.
- Document: Home ▸ Sort changes only the paragraphs sorted: tracked changes, comments and the look of the paragraph breaks elsewhere stay as they were.
- Document: Sort by Date no longer reads text such as "see note 2" as a date, and the same day written two ways sorts together; Case sensitive puts capitals first, as its label says.
- Document: Word Count counts each table cell's words and paragraphs on their own, and no longer counts a footnote or text box that was deleted.
- Document: Save Selection to Quick Part Gallery leaves out words deleted as tracked changes and their marks.
- Document: Convert to Text keeps a section break, page break or bookmark on the table's paragraph; Split Table no longer copies them to the new table; Merge Cells with an empty first cell no longer starts with an empty line.
- Document: text in a table cell after a heading takes its own paragraph's font and size.
- Document: a PAGEREF field in a header or footer shows the bookmark's page, and a table of authorities with nothing marked in its category says how to mark citations.
- Document: in an exported PDF, links in table cells, footnotes and endnotes can be clicked, and the labels of a flipped structure sit where the screen shows them.
- References: BibTeX import reads \url, \ce and \underline as commands instead of accents; a RIS record with only an end page has no stray dash, and one with no ER line is no longer lost.
- References: a damaged file naming a citation style such as "constructor" no longer stops the reference list from showing.
- Review ▸ Compare keeps characters such as mathematical italic letters and emoji whole.
- Spreadsheet: a semicolon-separated file whose numbers use decimal commas (1,5;2,5) opens and pastes into the right columns with the separator on Auto.
- Spreadsheet: a formula that read cells on another sheet that were then deleted shows #REF!, not #NAME?, and still follows later row and column changes.
- Spreadsheet: references such as AB5 or AA1:AD40 typed without $ work in Solver, Change Data Source and defined names.
- Spreadsheet: a workbook asking for more than 20,000 chemistry answers no longer keeps working them out again forever.
- Spreadsheet: a structure filter that can't be finished (the part drawn can't be read, or the chemistry engine can't check some structures) says how many structures it couldn't search and leaves those rows showing, instead of hiding them as if they didn't match.
- Spreadsheet: Borders reach the empty cells of a selection, so an Outside Border on empty cells draws the whole box; borders on whole rows past the data are drawn, and borders on whole columns show on cells typed there later.
- Spreadsheet: Clear Formats and Clear All on whole columns clear formatted empty columns past the data too.
- Spreadsheet: Copy, Cut, Paste, Paste Special and Fill keep a cell's Compound data type and an array formula, and copying a whole array formula pastes it as one array instead of #SPILL!; Fill keeps bold or colored words inside a cell; Clear Formats no longer turns a Compound back into plain text.
- Spreadsheet: Data ▸ Filter leaves rows you hid yourself, or in a collapsed group, hidden when it is turned on, changed or turned off.
- Spreadsheet: Format Painter from a whole column onto other whole columns gives them the column's formatting, empty cells included, without a long wait.
- Spreadsheet: two defined names that use each other no longer stop the sheets from working out; the cells show an error.
- Spreadsheet: Home ▸ Cell Styles such as Good or Heading 1 keep the cells' number format (dates stay dates); Normal still puts back General.
- Spreadsheet: formatting a block of up to 50,000 cells keeps the format in its empty cells, so numbers typed there later show in it.
- Spreadsheet: merging cells over a spilled array shows #SPILL! straight away, and unmerging lets it spill again.
- Spreadsheet: conditional formatting that reads another sheet updates when a value is typed there.
- Spreadsheet: STEYX gives 0 for points on a straight line, LOG(1000) is exactly 3, COUNT of one cell skips TRUE and text as a range does, SORT and SORTBY keep empty cells last when sorting largest first, and COUNTIF, SUMIF and AVERAGEIF accept a single cell.
- Spreadsheet: SUMIF and AVERAGEIF with a smaller sum range use one as large as the range tested, as Excel does, also when the range is a LET name.
- Spreadsheet: OFFSET and FIELDVALUE on a LET name for cells on another sheet read that sheet; DUPLICATE no longer finds a cell itself when the range names its own sheet.
- Spreadsheet: WORKDAY with a huge number of days gives #NUM! instead of freezing the program.
- Spreadsheet: small numbers joined to text are written with two-digit exponents (1E-07), as in Excel.
- Spreadsheet: Insert Property Column no longer takes a column of names such as Aspirin, THF or Boc, element symbols, or reagent abbreviations such as NBS for SMILES.
- Spreadsheet: a Total Row goes into the row under the table when it is free, and otherwise makes a whole row so merges, tables, rules and formulas under the table follow; when cells beside the table would have to move, it says so and changes nothing.
- Spreadsheet: removing a Total Row only clears it when nothing is directly under it, and leaves the cells where they are when others sit beside the table.
- Spreadsheet: Increase and Decrease Indent reach every empty cell of a block of up to 50,000 cells, say so when a bigger block's empty cells are left as they are, and keep each cell's own level in a long column.
- Spreadsheet: Fill Down and Fill Right fill the cells selected below or beside the data, and no longer replace the first cell with the one above it.
- Spreadsheet: unchecking one value in a filter's list of more than 1,000 values no longer hides every row whose value isn't listed, and with (Select all) unchecked only the values checked show; the list says how many it shows.
- Spreadsheet: Strikethrough and a lowered or raised cell show in copied cells and in printouts.
- Spreadsheet: Cut then Paste on another sheet moves the cells in one step, and formulas that pointed at them follow.
- Spreadsheet: Cut then Paste into another workbook pastes there and clears the cells where they were, and says that Undo in each workbook takes back its part.
- Spreadsheet: Fit Height and Fit Width to Contents on several rows or columns undo in one step.
- Spreadsheet: Row Height, Column Width, Fit to Contents and Hide work on rows and columns below or right of the data, and on every row that holds data however many, and say when a selection is cut short.
- Spreadsheet: Delete Rows below the data takes out every row selected, and a cleared size box no longer collapses the rows.
- Spreadsheet: switching sheet, adding one or deleting one while a cell's data validation alert is waiting, or while typing, no longer puts the typing on the wrong sheet.
- Spreadsheet: text running over empty cells shows over their fill colors without hiding a sparkline there, and keeps showing when its own cell is scrolled out of view or frozen beside them.
- Spreadsheet: selecting a whole column or the whole sheet no longer makes the grid lay out a million rows, and Ctrl+Shift+Down or Right to the end of the sheet still scrolls there; later edits and zooming stay quick.
- Spreadsheet: Ctrl+Enter in a block of more than 500,000 cells says so and keeps what you typed, instead of freezing the app.
- Spreadsheet: resizing a column or row past the data sets every column or row selected, including those beyond the one you dragged.
- Spreadsheet: dragging a column border no longer measures every wrapped cell for each step.
- Spreadsheet: double-clicking the fill handle counts on (1, 2 then 3, 4; S1 then S2), as dragging it does.
- Spreadsheet: a pasted column of SMILES strings draws at most 500 structures and says so, instead of working through every row.
- Spreadsheet: structures drawn from pasted SMILES no longer finish the cell you are typing in.
- Spreadsheet: a Sort, a pasted structure or a pasted SMILES column that finishes after you change sheet goes to the sheet it was started on, and a deleted sheet is left alone.
- Spreadsheet: Convert Column to Values keeps error results as text (and says so) instead of emptying the cells, and waits for results still being calculated.
- Spreadsheet: Insert Link links every cell selected.
- Spreadsheet: Copy leaves hidden rows and columns out of the text for Excel.
- Spreadsheet: Print Titles refuses columns typed as rows (and rows as columns).
- Spreadsheet: a picture converted after you change sheet is not put on the wrong sheet.
- Spreadsheet: Conditional Formatting: the Data Bars preview matches the entry pointed at.
- Spreadsheet: changing a fill-only Conditional Formatting rule keeps it fill-only and keeps its underline.
- Spreadsheet: the up and down arrows in Manage Rules move a rule past the next rule shown.
- Spreadsheet: a touch that the browser takes over no longer leaves a column resize or other drag stuck.
- Spreadsheet: arrow keys stay put when only hidden rows lie above, and the border under a hidden row resizes the row above it.
- Spreadsheet: Page Down moves by the rows that fill the window, and zooming keeps the same cells at the top left.
- Spreadsheet: wrapped text in merged cells doesn't make the row tall.
- Slides: Accept All Changes in Compare Slides is one step in Undo, the list of changes no longer redraws every picture each time one changes, and closing the window lets go of the two decks it was comparing.
- Slides: Compare Slides now notices a structure whose atoms or bonds changed without moving (a different isomer, however far from the ends of a chain, a cis double bond turned trans, a wedge turned into a hash, an isotope) and a shape that was resized.
- Slides: the slide pictures on the left no longer all redraw when one slide is edited, a section you folded stays folded while you edit inside it, and dropping a slide on its own section no longer moves it.
- Slides: the layout items of a new Summary Zoom, References or Canvas slide are no longer drawn twice, and slides keep their references and the numbering of later slides when a slide is added, removed, replaced or its section is changed (also with Undo).
- Slides: Slide Size now also scales what is drawn on the slide master and its layouts, and the guides, so they stay where they were relative to the slide.
- Slides: Undo no longer stops at an entry that cannot be undone, and replacing a slide from another file keeps its place in custom shows and links.
- Slides: bold in the master's body text is kept (and written to the master's body style in PowerPoint files), shapes drawn on the master follow a change of the master's drawing style, and your own themes keep the footer color of their title slide.
- Slide Show: a sound that plays across slides goes on playing when the slide changes, stops with the show, and does not start a second copy when you come back to its slide.
- Slide Show: a custom show that plays a slide twice goes through its whole order and shows the right slide number, a Fade over a part that is already see-through keeps the see-through, and a timed slide after a keyframe fly moves on at the right time.
- Slide Show: Morph with Show Without Animation keeps the first slide's parts that come in by animation, a link on a shape or in text that has not come in yet is not clickable (and is once its trigger has played, or its paragraph is in), and moving the pointer over text no longer lays all the text out again.
- Slide Show: the audience window now shows the references of the slides, their own look and layout items.
- Canvas slides: a table on a canvas slide is the right size on the slide made for each keyframe in PowerPoint and PDF, and so are the shaft spacing and line widths of arrows; Auto-Animate Steps keeps the title, tint and spotlight and never zooms past what the canvas allows; a fly-over after a move that starts by itself moves on after that move's delay.
- Slides: Compare Slides' Go to it on a slide that goes in first now goes to the first slide, and a slide of your deck that you edit while the window is open gets its picture there redrawn.
- Slide Show: an animation that makes a part disappear no longer leaves the clipping and position of the drawing changed for what is drawn after it, and a Morph on a big slide no longer freezes for a moment before its first frame.
- PowerPoint files: the keyframe moves of a canvas slide stay in their places among its animations when an animation of a deleted object is left out of the file.
- PowerPoint files: how long an entrance or exit animation takes is read correctly, and a motion path with a number after its closing Z no longer freezes the app when opened.
- Slides: your own reference look on a slide (the same as the presentation's default, or no color over the presentation's color) is kept when the file is saved and opened again.
- Slides: Slide Size keeps the width when only the height is typed, Esc in the Font or Size box gives up what was typed, black picked on a slide whose text is white stays black, the ruler shows eighths as 2.25 and 1.375, and a guide typed in Grid and Guides is read in the units shown in the window.
- Slides: speaker notes bullets are put on the right lines when the selection ends at the start of a line or the caret is at the start of an empty first line, a time just under a minute reads 1:00.0 and not 0:60.0, and a narration recording keeps what was said when the microphone stops by itself.
- Slides: the objects of a ChemDraw object that is only text come in reading order in PowerPoint, and a tiled background with mirrored tiles no longer rebuilds its tile on every redraw.
- Settings ▸ Analysis: changing which places a lab calculation shows in, or pressing Reset, is no longer undone by a stale read of the form.
- Settings ▸ Analysis: editing a lab calculation no longer changes its significant figures when it was set to 1 or 6.
- Analysis: solubility is no longer written with an exponent near 100 mg/mL, and a value just under 1 mg/mL reads as 1.0 mg/mL.
- Lab Calculator: typing the limiting reagent's amount now works out the equivalents of the others.
- Compound Library: Enter, Delete and the arrow keys on a focused button press that button instead of inserting, deleting or moving the selection, and Enter no longer inserts while Insert is dimmed. Ctrl+A still selects every compound shown.
- Ligand Library: Enter on the PubChem link follows the link, and the arrow keys on a family tab no longer step the ligand cards or use the template.
- Crystal Structure: pressing Enter in the atom Find box searches instead of placing the figure and closing the window.
- Import Review: Select All no longer ticks the hidden "not a structure" pictures, so they are not placed.
- Import Review: a SMILES you typed for a row is no longer overwritten when an older reading of that row finishes.
- Knowledge Base: opening it again starts with an empty search, with every table's rows showing.
- Knowledge Base: "Looking for compounds containing it" is added once, not again on every scroll, and removing an imported table drops its filters and sort.
- Newman Projection: an older search for conformers can no longer replace the newest one.
- Newman Projection: a touch that the system cancels no longer leaves a drag behind that closes the window and inserts the structure on the next move.
- Energy Diagram: changing the axis quantity or the unit keeps the energies you typed over values from a file, and the zero stays the first file's energy of the kind shown.
- Energy Diagram: From Name or SMILES asks in the program's own window, naming the species, which works in the desktop app.
- Energy Diagram: Insert and Redraw say what is missing when no energy has been typed, instead of doing nothing. Flat 2-D structures are laid out once and kept.
- 3-D Model: Stop during xTB Refine keeps the conformers already refined and says it was stopped. Closing the window with × or Esc stops a running search.
- 3-D Model: Gaussian input from the window uses a Gaussian method instead of an ORCA one, and says so when it swaps the method.
- 3-D Model: the method buttons are off while a new model is being built, and the Spin button shows when spinning has stopped.
- 3-D Model: Copy Picture draws element letters and lines at the same relative size as the window, and a second click on Export no longer leaves a menu behind that swallows Esc.
- 3-D Model: typing 0 in the count of conformers to refine means one, and the saved count is no longer lowered by a small molecule.
- NMR: Check Data runs again when the solvent changes, so its note to select the solvent clears, and the list stays on the nucleus you were looking at.
- NMR: the peak label size in Settings ▸ NMR Prediction now applies on screen and in pictures, and Copy as Picture and Put on Canvas keep the label leader lines.
- NMR: the panel's list follows a quality change made in the Spectrum window, and dragging the Spectrum window by its title bar ends when the system cancels the pointer.
- NMR: Copy as Picture says the picture could not be made when that is the problem, not that the copy was refused.
- Build Step by Step: the Animate Steps offer appears or goes away when you add or remove structures and captions from the selection, not only when the arrows change.
- Energy Diagram geometry window: fading or hiding an atom of a molecule and then undoing it no longer shows other hidden atoms again.
- Group tooltips: a drawing that could not be made before the chemistry engine loaded is tried again on the next hover.
- Group tooltips: a charge such as the 2+ of [Cu(NH3)4]2+ or Ca2+ is shown raised, not as a subscript.
- Canvas: Undo and Redo name their step in Title Case everywhere (Undo Flip Horizontal, Undo Add Frame, Undo Bend Arrow, Undo Insert Chart and so on), and adding a hapto bond has one name whether you use the tool or the menu.
- Canvas: choosing Reset on a reaction arrow's Text Guides is now named Reset Text Guides in Undo, not Show Text Guides.
- Canvas: pressing a sprout key on an atom says Undo Add Bond or Undo Add Group, and a bond key says Undo Change Bond, in place of Undo Hotkey.
- Settings: Navigation calls the first check box Document Map, like the rest of the page.
- Canvas: the Show Terminal Methyls question, the style sheet question, the page size windows and the Keep Source Formatting button now use Title Case, and the menu path reads Edit ▸ Settings ▸ General.
- Design: the Problems box no longer says problems are marked on a slide.
- Files: the AutoSave message gives the number of seconds from your AutoSave setting instead of "a few seconds", and the "changed on disk" notice has a space before "You also have unsaved changes."
- Files: saving a Word or PowerPoint file no longer says the structures are pictures when Settings ▸ General saves them as ChemDraw objects.
- Settings: Keyboard Shortcuts names Zoom In, Interface Size: Smaller, Interface Size: Reset to 100% and Edit Note properly, and the NMR commands write ¹H and ¹³C.
- Canvas: American spelling in the Wacker cycle, the Block list diagram and the catalyzed energy pathway, and the Bevel menu calls its first choice Circle as PowerPoint does.
- Canvas: the warning for an ion typed without its charge gives the Settings path in the order you click it.
- Canvas: negative torsions in Newman Projection, and negative values on the NMR spectrum's axis and cursor, use the minus sign.
- Canvas: Remove Geometry in the Energy Diagram window removes only the geometry read from a file and keeps a structure you drew, and the × beside a species is dimmed, with the reason, when only two are left.
- Canvas: Check Balance, Key Views, Geometry View, the Analysis panel's PubChem table, the journal check, the ribbon editing bar, the group name in Customize the Ribbon, Recover Unsaved Work, Version History and the picture import window keep their explanations behind an "i" instead of on a line of their own.
- Canvas: buttons, window titles and tips in Title Case and plain wording: Attach Descriptors, CAS Caption, Try Again, More Colors…, Edit Palettes…, Standard Key, Reset Colors, Largest Red, Choose an Abbreviation, + Co-Spot Lane, Insert Property Columns, Fade All but the Reacting Atoms, and "rotate" in place of "turn" in the status bar hints, 3-D viewer and Geometry View.
- Settings: Name structures automatically and Look up measured values on PubChem automatically replace "by themselves", and the Assistant's Settings tip uses ▸.
- Canvas: the ruler's tooltips name the tab stop command instead of saying where to click.
- Canvas: a toolbox you rename shows the new name on its close button's tip.
- SI Project: Status Colors toggles "No color" when you click its words, the HRMS list says a file is too large instead of damaged, messages say Chemweave instead of "this program", the Trash message for items it can't put back reads correctly, the Spectra link setting is called Link Style, the X-ray tip reads correctly, and the spectrum and optical rotation hints show real subscripts.
- Spreadsheet: the active cell is no longer tinted when several cells are selected, as in Excel.
- Spreadsheet: a fitted line through the origin reads "y = 2x" instead of "y = 2x + 0".
- Spreadsheet: Fit Line ▸ Through the Origin shows a check mark when it is on.
- Spreadsheet: loading a query as Only Create Connection says it is a connection only, not that rows were loaded.
- Spreadsheet: sorting left to right on one column says "only one column to sort", and a Data Analysis message that ran two words together now has its space.
- Spreadsheet: the XMATCH help describes match modes −1 and 1 as next smaller and next larger, and explains the search modes.
- Document: marking a citation again with a new category says "Updated the citation" instead of "Marked".
- Canvas: the linked-text gap tip says 30% of the bond length, which is what is used.
- Slides: Compare words added and removed text the same way when the text holds a double quote.
- Spreadsheet: the "i" beside the Charts pane title opens when clicked or tapped instead of starting to drag the pane.
- Spreadsheet: number formats that scale by thousands after the decimals (such as 0.0,,"M") show the scaled number, as Excel does.
- Spreadsheet: Increase Decimal and Decrease Decimal change the number in formats with a currency, locale or condition in brackets (such as [$€-407] #,#[#0](https://github.com/nathanohare/Chemweave/issues/0).00), not the bracketed code.
- Spreadsheet: formats with the word General in them (such as General" mg") show the number with their text.
- Spreadsheet: formats with text between digit groups (000-0000, 000-00-0000) put the digits on both sides of the text.
- Files: OpenDocument spreadsheets keep values in every copy of a row repeated more than 1000 times (rows a file repeats are read up to 2,000,000 cells in all, and the file says what was left out), the height and hiding of repeated empty rows, and the bold, fill and alignment of named cell styles such as Heading 1.
- Files: in old Excel workbooks (.xls) with a chart sheet, formulas and sheet names point at the right sheet, and references into other workbooks keep their values.
- Files: Excel charts with Standard Error bars no longer show bars of 1; these are named when the file opens.
- Files: Excel scatter charts drawn with lines keep their lines, and a chart's text size is no longer taken from one axis title.
- Files: Excel charts placed at a fixed position on the sheet open, and a chart resized in Excel opens at its new size.
- Files: shape text colored by an Excel shape style shows in that color instead of white.
- Files: pictures, shapes and text boxes named "Structure ..." in Excel are kept in workbooks saved here.
- Files: a filter's range follows rows inserted or deleted inside it in Excel.
- Files: Contains filters for text with * or ? are saved so Excel matches the characters themselves, and open again as Contains.
- Files: date cells with a time but no time zone open at the time written, whatever the computer's time zone.
- Files: links on ranges larger than 1000 rows or 100 columns cover the whole range, and a block of cells with the same link is saved to Excel as one link.
- Files: names on a sheet stay on that sheet when the hidden sheet of drop-down lists was moved in Excel.
- Files: sparklines with no empty-cell setting show empty cells as zero, as Excel does, and custom views open the sheet they were made on.
- Files: freezing panes in a sheet that was saved scrolled down no longer freezes the wrong row in Excel.
- Files: a structure in a hidden column saved as a ChemDraw object no longer makes a damaged Excel file.
- Files: in a dashboard saved for Excel, a chart's numbers no longer run into the tile below it, and a short table tile no longer writes a row past its edge.
- Files: CSV and SD files saved as UTF-16 big-endian open with the right characters.
- Files: SD files saved from a sheet with a blank row under the header keep the field names, and keep a second column with the same header as the title column.
- Assistant: turning on an item that starts off under Will Send, such as the whole document's text, now sends it with your question instead of switching it off again.
- Assistant: asking a second question before the first answer arrives now shows both answers and no longer leaves a Thinking line behind.
- Assistant: each answer stays under its own question when two are out at once, Accept and Reject can be used again after an Accept that could not be carried out (unless it had already drawn something), and a card's Undo only takes back its own proposal, never a later change.
- Slides: dragging a picture or shape in the Selection Pane to a new place puts it where you drop it, even when the slide has text boxes, structures and arrows listed above it.
- Design: the Layers panel no longer rebuilds its whole list on every step of a drag on a page with many shapes.
- Format: renaming a palette in Edit Palettes keeps the new name when you then change, add or take out a color in that row.
- Spreadsheet, Document: the first Esc after choosing an item from a right-click menu now reaches the window or edit it opened, instead of being swallowed.
- View: choosing a smaller grid in Customize Toolboxes and answering Take Them Out now makes the grid smaller for toolboxes and fly-outs that were never customized, and deleting a toolbox of your own no longer says Restore Deleted Toolboxes brings it back.
- Help: What's New opens after the update notice was dismissed with Later or Skip This Version.
- Settings: the AI Model window keeps a key you typed when the Other server address is missing, and the Esc key answers the Apply Your Changes question instead of being ignored.
- Settings: Apps and System no longer saves an empty Open With list when the current list could not be read.
- Canvas: Arrange in a Grid corrects the Rows box to the number of rows the columns really make.
- Canvas: Name to Structure no longer draws the structure after you press Cancel while the name is being read.
- Canvas: the Guides toolbox puts the old tick spacing back when you press Esc or type a value that is not a length.
- Slides: a keyframe drag no longer writes back the keyframes from before an Undo pressed during the drag, and a drag cancelled by the system lets go cleanly.
- Document: a plain click on an existing tab stop in the ruler leaves it where it is and adds no Undo step, and a cancelled click on the ruler no longer leaves a new tab stop drawn.
- Dragging floating boxes, tool windows, rows in lists, Selection Pane rows, toolbox buttons, toolboxes and Knowledge Base columns now stops cleanly when the system cancels the touch or pen, and a cancelled drag no longer moves anything.
- Customize Ribbon: moving groups in a tab keeps hidden groups where they were instead of sending them to the end of the tab.
- Customize Quick Access Toolbar: adding a command that is already on the bar puts it right after the selected button.
- Drop-down lists: pressing a list's scrollbar no longer closes it, and the first key typed after it was closed already narrows it.
- Search Commands starts on its first row each time it opens.
- Insert: clicking Shapes or Icons again while its menu is open closes the menu.
- New spreadsheet: the sample pictures on template cards show drawn structures once the chemistry engine has finished loading.
- Help: emptying the User Guide's search box keeps the cursor in it, so you can type a new search at once.
- Help: links in the User Guide to files outside its pages (such as the contributing notes) open the right page on GitHub, and a comment line inside a code block no longer shows up as a search result.
- Help: following a link to a heading on the page already open no longer adds an extra step to Back.
- Slides: Apply to All on the Notes and Handouts tab of Header & Footer changes the notes pages and handouts, and no longer rewrites every slide's date, number and footer (unless you also changed the Slide tab, which is then applied too).
- References: Tags and Collections on several references leaves a collection alone unless you change its box, and renaming a collection keeps it where it is (Collections… starts on "a new one" and has a "keep where it is" choice for its parent).
- References: a reference deleted or edited in Manage References is no longer left checked in Insert Citation or Insert Reference (also when two open files have the same name), and Add by DOI adds to the file it names even if you click another file while it looks up.
- References: the keyboard works in the References window (Enter on a button presses that button instead of also running Edit, and the arrow keys and Delete keep working after a button was used), dragging a row that is not selected starts a drag, custom bibliography text can be cleared, and the list reacts faster to clicks and arrow keys in large libraries.
- Canvas: typing a custom name for a drawing style and clicking Save keeps the style even if you then cancel the window, and a Margin width of 0 is applied.
- Canvas: Escape in the Font, Size and spacing boxes cancels what you typed, Enter applies it once, and a spacing number that is out of range goes back to what was applied.
- Canvas: right-clicking a misspelled word or formatting slip in turned text offers the right fix, and the Charge and attachment Number boxes keep whole numbers.
- Canvas: Expected Count ▸ Other… puts the list back when you press Enter or click away without typing a number, and the count stays on Auto unless you typed one.
- Smart Scheme: text fields no longer break input-method typing (accents, Chinese, Japanese) and handle emoji and other characters outside the basic plane correctly.
- Document: the Styles pane's Modify and Delete act on the style highlighted at the cursor, not one clicked earlier (a character style clicked stays the one to modify or delete only while the cursor is still where it was).
- Comments: bold, italic and other formatting stays on the right words after an emoji, and an empty Reply box that loses focus goes away.
- Files: Find Structure in Files no longer runs two searches at once when Search is pressed twice, and a long search no longer slows as finds pile up.
- Links: Edit Link keeps the cc, body and other fields of an email link, and opens for an address containing a stray percent sign.
- Pictures: a Crop to proportions chosen before the picture finishes loading is applied, and Reset Picture also resets the background tolerance.
- Insert Symbol: typing a symbol with the keyboard keeps the cursor in the symbol list, and a window drag canceled by the system lets go of the window.
- Settings: Use the Standard List in Typing and Spelling asks before replacing custom replacements.
- Slides: changing the effect of an animation picked in the Animation pane keeps its trigger (On Click of …) and its by-paragraph setting. The Animation Painter no longer paints an object onto itself, and clearing the After box under Transitions no longer leaves a 0:00 timing behind.
- Slides: in Slide Master view the panel shows right away what a click in it changed (Bold, Italic, Align, Own colors, Logo, ↺ buttons), and the ↺ beside Style is one Undo step.
- Slides: pressing OK in a sound or video's Playback window keeps its narration mark and every other setting the window does not show, so narration is still found by Clear Narration, Show without narration and the Slide Sorter.
- Slides: in Outline View, Ctrl+Enter and Shift+Tab to a new slide now show the new row and leave every row on its own slide (the old rows could write one slide's text into another). Shift+Tab to a new slide is one Undo step.
- Slides: in the slide show one scroll of a trackpad (however long it coasts), or one notch of a wheel, moves one slide or animation instead of running through many, and the wheel over rehearsal notes and the show bars scrolls them as before.
- Slides: Rehearse Timings stops timing the last slide when you go past it, not when you leave the End of Slide Show screen; a slide visited twice keeps the time of its last visit, and the total matches. Stopping a show while the microphone opens, or starting a rehearsal just after another one, no longer leaves a rehearsal clock or Keep Timings question behind.
- Slides: Repeat on the End of Slide Show screen of a rehearsal does nothing, and a slide shown again from a black or white screen is timed again.
- Slides: at a kiosk a number then Enter no longer jumps to a slide; only Esc and clicks on links and buttons do anything.
- Slides: Set Up Show gives back your Loop and Manually choices when you pick another show type after trying Kiosk.
- Slides: following a link out of a zoomed section no longer plays the zoom back out on the next click; the laser pointer dot goes when the mouse leaves the slide; a pen stroke being drawn when the slide changes stays on the slide it began on.
- Slides: Presenter View with one screen opens the audience window as a window instead of covering the presenter's own screen when the app can't tell which screen it is on.
- Slides: editing a theme keeps the title slide's own footer color and picture or gradient background when you leave its colors alone.
- Slides: Animate Reaction's Import Pairing is one Undo step, and the window no longer says "Saved" when the file could not be written.
- Canvas: a number typed in Scheme Format is applied when you click on the drawing to close the window; + Add in the Smart Scheme species list no longer uses a row last typed in on another scheme, and dragging its title stops when the drag is cancelled.
- Spreadsheet: duplicating a chart tile on a dashboard no longer makes both charts save the same data to Excel; typing more than 24 Columns keeps the tiles inside the grid; the last column of a table tile can't be unchecked (that showed every column).
- Spreadsheet: on stacked column, bar and area charts, data labels and error bars sit at the end of each series' own piece of the stack, not partway down it.
- Spreadsheet: series names, category labels and data labels in charts are drawn as typed: an underscore or caret (run_1, NJ_023) no longer turns the next letter into a subscript or superscript. Titles still take k_{obs} and s^{-1}.
- Spreadsheet: a chart axis given the same minimum and maximum (or a maximum below the minimum) still shows its points and bars, on a widened range.
- Spreadsheet: Scatter with Lines joins the points in the order of the rows, as Excel does, so a loop such as a cyclic voltammogram is drawn as a loop.
- Spreadsheet: a bubble chart with a very long series draws instead of failing.
- Spreadsheet: a crowded Sankey column stays inside the chart; a decomposition tree keeps the expanded node (with its lines) when its column is cut short, never draws over its column titles, and a node with nothing under it no longer expands to an empty column.
- Document, Slides: a chart too big for a full-resolution picture for other programs gets a smaller picture instead of a blank one, and one that can't be drawn at all shows a note saying so.
- Picture Format: Remove Background on a picture with a see-through background keeps black ink that touches it.
- Picture Format: pages and slide strips with many pictures with effects no longer work every picture out again on each repaint.
- Design, Slides: a tall shape's reflection is no longer cut off in a straight line part way down, and the second half of a bracket pair is drawn in every part of the screen it reaches.
- Design, Slides: Soft Edges on a shape with no fill keeps its outline instead of hiding the shape. On a picture fill it fades the picture on the screen and in bitmap pictures, as it fades a color fill; in copies for other programs the picture keeps its edge and its outline.
- Design, Slides: Shape Effects ▸ Glow presets, and a new glow in Glow Options, are 60% transparent, as PowerPoint's Glow Variations are.
- Canvas: drawings are sharp at browser zooms such as 110% and 90%, with no faint seams every few inches.
- Canvas: long atom labels (and labels on structures scaled up) are no longer cut off at the edge of a part of the screen, or left behind after an edit.
- Canvas: a curved arrow bent more than half way round is drawn in full when scrolled.
- Canvas: the charge on a lone carbon (CH₃⁺), or on a carbon with Show Carbon, can be picked up where it is drawn.
- Canvas: open arrowheads and box corners have the same sharp point wherever they are drawn, and a very short arrow's head no longer reaches back past its tail.
- Canvas: dot and line patterns on very large shapes spread out instead of disappearing.
- Document: the picture of an embedded workbook draws merged cells as one cell, and cuts text off at the first filled cell beside it.
- Pictures: SVG pictures come in at the size their width and height give, in millimeters, points or inches, instead of their drawing units.
- Canvas: after Draw Next Intermediate, the lone pairs and charges of atoms the curved arrows don't change stay stuck to their atoms, so they move with them.
- Canvas: Arrange Scheme no longer fails on a catalytic cycle when another structure on the page is in no step; that structure is left where it is and the cycle is not laid over it (a Smart Scheme made of both reads as the cycle).
- Canvas: a Smart Scheme's own Shortest arrow length no longer carries over to Clean Up Reaction, Arrange Scheme and other schemes for the rest of the session.
- Canvas: Clean Up Reaction no longer puts a starting material on top of the product of the step before when that product is not the one nearest the arrow; the two sit side by side with a + between them.
- Canvas: Arrange Scheme, Smart Schemes, catalytic cycles and Clean Up Cycle use the drawing style's own scheme distances, as Clean Up Reaction does, so the commands no longer undo each other's spacing.
- Canvas: a new species added to a Smart Scheme whose first step is an equilibrium arrow gets an ordinary reaction arrow, not one shaft with half heads at both ends.
- Canvas: a fused loop can no longer be added along the whole of a cycle; some of the cycle is always left for the loop already there (a cycle of two species can still share its one step).
- Canvas: a Smart Scheme whose species have all been deleted no longer stops the drawing from being shown when it is selected.
- Canvas: selection changes no longer slow down on a drawing with a large Smart Scheme and another large structure.
- Canvas: deleting one atom of a focal bond or ring sends the focal point back to the middle of the box, instead of leaving it on the atoms that are left.
- Analysis: a metal labeled with its ligands written first (LnPd, L2Pd) is counted in Electron Count, and a metal label that can't be read but starts with a metal ([Pd]) is counted from its drawn bonds, with its note shown; a generic metal (M) is still left out.
- Analysis: an impossible isotope is flagged on atoms with a partial bond or in a transition state, and on an unlabeled metal it no longer hides the stereo label warning.
- Analysis: an atom sitting on a bond more than four bond lengths long is flagged.
- Lab Calculator: amounts that round up to a power of ten show the number of significant figures asked for (10.0 mg, not 10.00 mg).
- Spreadsheet: in a Stoichiometry Table, a concentration of 0 or text such as "neat" no longer gives an error in Volume (µL); the volume comes from the density instead.
- Spreadsheet: in a Stoichiometry Table, E-factor and PMI count a row typed just under the table, and the note under the table says how to add solvents and work-up.
- Slides: exporting or copying a canvas slide, or a slide from a PowerPoint template whose slide size was changed, as a PDF, SVG or picture no longer fails.
- Document and Slides: pictures flipped with Arrange ▸ Flip stay flipped in SVG pictures, printing and template thumbnails.
- File ▸ Export ▸ Export Picture as EMF keeps photos and other pictures, cropped, turned, flipped and rounded as they show, at up to 300 dpi, instead of leaving them out; a picture that can't be read is named in the message after saving.
- Copy and paste: on Windows, photos and other pictures in a copied drawing now come along when it is pasted into Word or PowerPoint, and the picture kept with a structure saved as a ChemDraw object in a Word or PowerPoint file shows them too.
- Copy and paste: text with No fill and an outline stays hollow in the EMF picture Word and PowerPoint paste, and in EPS files, instead of coming out as solid letters.
- Export Picture as EPS keeps a picture's rotation, flip and rounded corners.
- Export ▸ PDF keeps see-through text colors and the rounded corners of pictures, and no longer fails on a link address with a broken character in it.
- SI Project: the live preview of a project with more than 40 PDF spectra no longer draws every PDF again after each change.
- SI Project: a PDF with one page that can't be drawn still shows its other pages; the page that failed keeps its place (so the pages after it keep their numbers and settings), is marked by a box in the compiled SI and named in the notes, and is tried again next time. A spectrum PDF that failed to load once is tried again too.
- Inserting a large-format PDF (a poster) as an object shows its first page instead of a blank picture.
- Pasted and opened EMF pictures: see-through bitmaps, cropped bitmaps, centered and right-aligned text, outlined text, clip regions and shapes with no outline now show as in the program that made them, and text in a font whose name has an apostrophe keeps its font.
- Export Picture as TIFF: every strip ends in a way strict TIFF readers accept.
- Opening a ChemDraw file with a damaged picture inside shows the picture's other copy instead of failing.
- Desktop app: a portable copy no longer registers file types or changes the ones already set on the computer when it starts.
- Desktop app: starting the app no longer makes Windows refresh every desktop icon and folder window when the file types have not changed.
- Desktop app: on Windows, the full screen slide show window is no longer shrunk to the work area, showing the taskbar, when the main window is maximized.
- Desktop app: opening and saving big files, and loading the structure reader's model file, no longer freezes the window while the disk is read or written.
- Desktop app: a portable copy that updates itself now restarts reliably instead of sometimes closing and not coming back.
- Desktop app: on a Mac, choosing Cancel when quitting with unsaved work no longer closes the slide show's audience window.
- Settings: saved AI keys are written so that only you can read the file from the first moment, and a keys file that cannot be read is never written over: you are told, and a damaged one is kept aside.
- Settings: for an Other AI model, changing the address no longer leaves the key shown as saved: a key is only sent to the address it was saved for, so you are asked before saving without one.
- Files: Find Structure in Files now says the list is partial when folders were nested too deeply or the folder held too many items, and stops sooner in a huge tree with few drawings.
- Data ▸ Get Data ▸ From Web no longer cuts off a big file that is still arriving, and an answer that is too large is refused as it arrives instead of after all of it was received. The same goes for AI and Zotero answers.
- 3-D Model: when the program chosen for xtb does not answer the check, the message no longer blames a conformer taking 15 minutes.
- SI Project: a portable copy keeps its working copies of opened projects in its Chemweave Data folder, not on the computer it is plugged into, and still offers back the ones an earlier version left there.
- Canvas: Format Painter and Format Favorites now take the whole look of drawings, so a plain shape, atom or arrow painted over a colored, filled, dashed or shadowed one makes it plain.
- Canvas: text in Arial is measured correctly for primes, arrows, math signs, Greek letters and special spaces, and marks that take no room (combining accents, zero-width spaces) add none, so exported pictures, CDXML boxes and centering match Word and PowerPoint.
- Document: Change Case now capitalizes a word that follows an opening straight quote.
- Document: a rule under a heading merged across several rows no longer cuts through the merged cell, and inserting or deleting the first column no longer changes the other columns' alignment.
- Spreadsheet: links, PivotChart series and sparklines on a sheet whose name looks like a cell (S1, Q1, FY2024) are written with the quotes Excel needs.
- Canvas: the Thicken Lines fix in Check Figure for Journal no longer thickens every bond when two thin arrows or shapes overlap.
- Canvas: Check Accessibility sees alt text given to a structure that starts with a point of attachment, and is much faster on workbooks with thousands of merged cells.
- Canvas: choosing U-turn for an arrow whose handles were dragged now puts the U-turn back, and the Shape box shows Own path for it.
- Canvas: scaling a drawing style as a whole now scales its Results text size, and a drawing in the Elsevier style opens Drawing Style on Elsevier, not Wiley.
- Help: Send Feedback no longer fails to open a page when long text is cut inside an emoji, gives up when the answer stalls after it starts, and hides account folder names that contain spaces, with the cause of a stalled send said plainly.
- Help: a problem report for an error that was pushed out of the log by newer entries still includes that error.
- Files: in the web version, a failed attempt to open the list of recent files is retried instead of failing until the page is reloaded, and a file opened just after another is no longer dropped from Open Recent.
- Canvas: NMR predictions and PDF export of Hebrew, Arabic, Chinese and Japanese text try again after a failed download instead of staying switched off until restart.
- Text boxes, captions, Document and the SI Live Preview: Increase Font Size and Decrease Font Size on a selection with text of different sizes now steps each part from its own size, instead of making it all one size, and one Undo takes it back.
- Typing with an input method (Chinese, Japanese, accents) over selected text now takes one Undo, and the selected text stays in place until the new text is confirmed.
- Text with both an outline and a shadow: every word now has its shadow in justified text and in text with character spacing, not only the first.
- Copy and paste: font names with quotes no longer break the copied text's formatting, tabs are copied as tabs, and numbered lists keep their letters and roman numbers (A., I., i., (a)) when pasted into Word.
- Copy and paste: pasted web text no longer starts the line after a line break with a space, and preformatted text keeps its line breaks and indents.
- Document: the rest of a long word broken at soft hyphens or by automatic hyphenation is broken again where it still does not fit the line (as is such a word that starts a paragraph), and words with digits after their letters (such as triethylamine-d₁₅) are not hyphenated.
- Document: Word's character effects (border, emphasis marks, emboss, hollow letters) now show in right-to-left text, glows in a theme color are drawn (in Office's standard theme colors), and the caret and selection after a soft hyphen are in the right place.
- Typing and Spelling: a locant is no longer made bold after "compound" while a name is typed (compound 4-nitrophenol), and a word finished with Tab gets the same italic and bold formatting as one finished with a space.
- Typing and Spelling: words left as written or kept in the dictionary are no longer formatted again as you type, an R number after an alkyl dash (t-BuCO₂R¹) is raised, and typing in a very long text with no spaces is no longer slowed down.
- Spelling and Grammar: Ignore and Leave as Written now count for typing and for every check in Document, captions and SI Project text.
- Spelling and Grammar: words with a curly apostrophe (O’Neil) can be added to the dictionary or ignored, a failed load of the word lists is tried again later instead of turning the check off until restart, and a label such as the A in "Figure 1A" or "Compound A" is no longer reported as a wrong article.
- Insert ▸ Symbol: typing a single capital letter in the search box offers that capital, not its small letter.
- Spreadsheet: Find and Replace no longer fails on ~~ (a literal tilde), and Replace with a * wildcard replaces the whole run it matches, as Excel does ("Pd*" replaced by X turns Pd(OAc)2 into X).
- Spreadsheet: Go To Special ▸ Notes finds only the notes inside the selection, Row and Column Differences tell apart formulas that point at different cells, and Precedents selects the whole block a formula reads instead of stopping after 5,001 rows.
- Spreadsheet: Paste Special ▸ Validation puts each copied rule over its own cells instead of the first rule over the whole pasted block.
- Spreadsheet: Text to Columns takes a quote inside a field (5" pipe) as an ordinary character, and Advanced Filter shows every record when the criteria range has a blank row.
- Spreadsheet: PivotCharts of PivotTables in Tabular or Outline form leave out the subtotal rows, and Add Series and dashboard filters read all of their categories.
- Spreadsheet: refreshing a query table that has a Total Row keeps the totals under the new records instead of turning the last record into the totals row, with the Total label in the first column and each total under its own column.
- Spreadsheet: column sparklines whose values are all negative hang from zero the right way up, right-to-left sparklines mark the first and last points correctly, and sparklines reading a sheet named like a cell (Q1) keep their data when saved to Excel.
- Spreadsheet: LINEST keeps an x column whose scale is much smaller than another's (time in seconds beside its cube) instead of setting it to 0.
- Spreadsheet: Data Validation lists whose source is a defined name or formula now work, Text Length and List rules test the value rather than its number format, impossible dates such as 2/31/2026 are not accepted as limits, and a limit reading an empty cell counts it as 0.
- Spreadsheet: histogram charts that would need more than 1,000 bins use wider bins instead of piling the rest into the last bin, and the Histogram analysis tool no longer puts the largest value under More.
- Spreadsheet: an icon set with Show Icon Only hides the value even when a data bar rule comes first, and Blanks, Text That Does Not Contain and formula rules on smaller ranges shade empty cells past the last row or column in use.
- Spreadsheet: dashboard tiles reading a table without a header row keep its first record.
- Spreadsheet: trendlines no longer draw a meaningless line when every x is the same, and R² for a line with a fixed intercept other than 0 (or a first-order decay with y₀ fixed at 1) is taken about the mean.
- Spreadsheet: Solver's Answer Report shows the real solution time and the status and slack of constraints whose limit is a formula; a whole-number GRG answer reports its own objective value; Solver no longer saves a blank objective or variable cells as an empty name; the Evolutionary engine keeps to its time limit while it starts.
- Spreadsheet: Remove All and Replace in Data ▸ Subtotal leave rows hidden by hand hidden, and Go To Special ▸ Precedents counts overlapping blocks once.
- Spreadsheet: Data Analysis ▸ Moving Average and Exponential Smoothing work when the input is on another sheet, and no longer hang when the whole column is typed as the input range.
- Spreadsheet: Goal Seek and Solver show their answer while the window is open, and Cancel puts the cells back without touching anything typed meanwhile (Goal Seek leaves nothing to undo; Solver keeps only the model, as one step). OK keeps the answer, model and Answer Report as one step. Solver says "Solving…", cannot be started twice, and refuses a Constraint Precision of 0 or 1 or more.
- Spreadsheet: undoing a Solver answer while its results show no longer changes what the Answer Report says, and canceling a Goal Seek or Solver answer leaves nothing of it to redo.
- Spreadsheet: Data Table, Sparklines (Insert and Edit Group) and Subtotal act on the sheet their window was opened on, and Subtotal says so when another sheet is showing; Edit Group no longer leaves two sparklines in one cell.
- Spreadsheet: Solver's Constraint box follows the Relation of the constraint picked in the list; Number of Samples and Number of Random Numbers typed as words are refused with a message.
- Spreadsheet: Freeze Panes and Freeze Header Row no longer fill the window with frozen rows when used far down a sheet, and Split on a sheet with frozen panes undoes in one step.
- Spreadsheet: Data ▸ Clear shows rows an Advanced Filter hid even when the sheet has a filter, and says how many rows show again; Series keeps Step Value open for Date, and Custom Sort starts again on a sensible row or column when Sort Left to Right is ticked.
- Spreadsheet: Subtotal reads the first row as the headings when no header row is found, and says so (it no longer subtotals that row); it ticks a column of numbers even when its first row is blank, and is not applied to a table that has grown since the window opened.
- Spreadsheet: Insert Function on a formula with two calls (=IF(…)+IF(…)) opens the function list instead of rewriting the formula and dropping arguments.
- Spreadsheet: Esc in New Name leaves nothing behind, Enter in the Name Manager's Filter box no longer closes it, renaming a name changes only the formulas that use that name (not a same-named name of another scope), and Create Names from Selection asks before replacing a name.
- Spreadsheet: Compound look-ups still work for names with a space at the end and say how many cells were made; Refresh Compound Data leaves cells that were changed meanwhile alone.
- Spreadsheet: a chart of a table of more than 10,000 rows covers all of it and is made quickly; changing a chart to Pie and back keeps its grid lines; the Insert into Cells note lists only what is written.
- Spreadsheet: Refresh All is one step to undo, lays PivotTables out from the data the queries just brought in, and no longer writes a grown PivotTable over cells without asking; Refresh in Queries & Connections says when the replace question was answered Cancel.
- Spreadsheet: the PivotTable Fields window stays on when it is replaced by another window, shows the PivotTable as Undo and Redo leave it, and shows a refused change as refused.
- Spreadsheet: in the Query Editor, Change Source… keeps the delimiter, Records or Item chosen and leaves the editor as it was when the file can't be read, the preview is quicker on big files, and editing a query that is only a connection keeps it a connection.
- Design: a diagram line that starts with a word in square brackets, such as [Pd] oxidative addition or [M]-H complex, keeps its words in every layout but the icon list, where the brackets still choose the icon; changing an icon list to another layout in the Diagram window takes its icon names out of the text.
- Design: a structure dropped into a diagram's item stays with that item when a line is added or taken out above it in the Diagram window.
- Design: an icon list redrawn before its icons have loaded (as when a diagram changed in Word is opened) keeps its icons instead of turning them into plain circles.
- Design: an energy diagram species whose structure holds two or more separate molecules is no longer drawn again on top of itself each time the diagram is redrawn.
- Design: in an energy diagram, two pathways' species in one column at different energies, or with different names, each get their structure, and a later pathway's own name for a species at the same energy as another's is written under it.
- Design: an energy diagram's name shared by two pathways in a column goes under the lower of their levels, levels keep their width when two species are given the same position, dotted curves take the join line width, and the level of theory takes the diagram's font.
- Design: a sawhorse projection draws Ac (acetyl) and Pr (propyl) as groups instead of actinium and praseodymium atoms, and draws labels in italics when Settings ▸ Newman Projections says so.
- Design: an MO diagram with orbital pictures, drawn again after a change, has one set of p-orbital and hybrid lobes instead of a new set over the old ones.
- Design: an MO diagram of lithium or beryllium beside a 2p orbital no longer joins the bonding orbitals to the atom's empty 2p.
- Design: a TLC or gel spot typed with a word such as "constructor" is read as no color.
- Design: faded atoms are faded in ORTEP style too, and a very large ORTEP crystal drawing with principal ellipses can be fitted and placed on the page.
- Canvas: Animate Reaction pairs each product atom once when an atom of a symmetric molecule is paired by hand on an equivalency-sign step, and the rest of the molecule follows the hand pair.
- Canvas: Animate Reaction finds a group turning about a bond in a starting material drawn beside another molecule, and animates a second reaction drawn apart from the first instead of leaving it out: the first fades out and the second fades in, with no made-up step between them.
- Canvas: Animate Reaction no longer counts an aromatic bond as a double bond when marking the bonds that break and form in the Whole Scheme style, as for a ring drawn with a circle.
- Canvas: Animate Reaction and Map Atoms no longer freeze on large steps or on two drawings joined by an equivalency sign that are not the same molecule, and Map Atoms on a large step with a pair chosen by hand uses just the hand pairs.
- Canvas: Save MP4 shows the video encoder's own error when it fails, and Import Pairing says when a one-step file with only slides or a malformed step can't be used.
- The problem report filled in after an error no longer starts its title with "Error: Error:".
- The table Style box in the Side Panel now reads "No style: ACS style" instead of "No style: aCS style".
- Canvas: each change to a drawing's guides (View ▸ Toolboxes ▸ Guides) is one step of Undo: adding a guide, Clear All Guides, the grid, tick spacing, snapping, color, a drag of the Transparency slider, and a guide moved with the Select tool or dropped off the drawing.
- Canvas: a text box with a charge is read only as an ion of that sign. NO₂⁺ is now nitronium (not nitrite with a wrong-charge warning), NO⁺ nitrosonium, Ph₃C⁻ or Tr⁻ the trityl anion, C₇H₇⁻ the cycloheptatrienyl anion and C₅H₅⁻ cyclopentadienide, so their formula, mass, SMILES and charge balance are right.
- Canvas: Chemistry ▸ Animate Reaction: a pairing edited by hand or imported for a step across an equivalency sign (a turn) is kept with the drawing and saved in the file, instead of going back to automatic when the window is closed. It stays with the structure when the atom it is kept on is deleted or the structure is split, and when structures are copied.
- Spreadsheet: a Format Favorite saved from cells with borders gives those borders back when applied to other cells, exactly as they were: each side's style and color (automatic color included), and no border on the sides that had none. A favorite saved from a shape with the default black outline still leaves the cells' borders as they are.
- Documents, text boxes and captions: a long word that doesn't fit on its line and is moved to the next one, where it is still wider than the whole line, is broken at its last soft hyphen or hyphenation point that fits, instead of running past the right edge.
- Documents, text boxes, captions and the SI Live Preview: on a line that breaks after a hyphen, slash or dash, at a soft hyphen or at a hyphenation point, End and a click past the end of the line put the cursor after the line's last character, on that line, instead of one character early; Up and Down keep to the line the cursor is on.
- Spreadsheet: a Data Validation rule whose limit points to an empty cell lets any value through while Ignore Blank is ticked, as in Excel; with it cleared, the empty cell counts as 0.
- Spreadsheet: Data ▸ Outline ▸ Show Detail on a group with groups inside it brings the inner groups back as they were: one that was open before Hide Detail shows again instead of staying folded. Which groups are folded is kept in .xlsx files (as Excel's collapsed rows and columns).
- Help: reporting an error from its notice no longer throws away feedback you had written but not sent. The problem report starts clean, and your earlier text is back when the report is sent, copied or closed.
- Slides: in Insert ▸ Header & Footer ▸ Notes and Handouts, unticking Header or Footer hides it but keeps what was typed, so ticking it again brings the text back. The text is kept in saved PowerPoint files too, with the header or footer turned off as PowerPoint marks it.
- Slides: arrows, callouts, other shapes and pictures flipped in PowerPoint open facing the way they did there, with their text in the right part of the shape, and are saved flipped. Cropping a flipped picture cuts the side that is dragged.
- Document: Insert ▸ Quick Parts ▸ Save Selection to Quick Part Gallery is available when text is selected (it was greyed out exactly then). ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Document: Previous, Next, Link to Previous, Insert Alignment Tab, Different First Page, Different Odd & Even Pages and Go to Footer on the Header & Footer tab now act on the header being edited instead of closing it. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Document: pressing Enter again in the Navigation pane's search box goes to the next result instead of replacing the found word with a new paragraph. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Document: equations, fields and pictures inside text boxes (and inside tables in text boxes) are kept when a document is opened, saved, copied, pasted or compared. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Document: Find and the Navigation search no longer freeze when the search starts with an emoji or another character outside the basic set. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Document: citations from Mendeley Desktop of different papers stay separate references instead of all becoming the first paper. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Files: bracketed groups and chemical properties kept from a ChemDraw file are saved again, and are never written into another tab's file. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Files: moving a ChemDraw curve or freeform shape is saved; it no longer jumps back to its old place when the file is reopened. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Spreadsheet: an Excel 97-2003 (.xls) sheet with a chart in it is read whole, with its merged cells, and the chart's numbers no longer overwrite the top-left cells. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Spreadsheet: chemistry formulas showing #FIELD!, #SPILL!, #CALC! or #BUSY! survive saving as .xlsx and reopening. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Spreadsheet: Data ▸ Advanced Filter refuses a "Copy to" place above the list in the same columns, which used to erase the list. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Spreadsheet: a dashboard Structure Gallery with hundreds of structures settles instead of redrawing forever and dropping clicks. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- AutoSave: restoring a version while Version History is switched off no longer deletes the other kept versions. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Library: a change made while the Library is being saved is no longer lost. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Design: deleting an arrow of a torsion energy chart works and undoes in one step. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Slides: the Title, References and Title Slide Colors checkboxes in Slide Master view change the layout instead of giving the slide a broken layout. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Touch Mode: after a long press that the browser turns into a scroll, taps and clicks work again. ([#833](https://github.com/nathanohare/Chemweave/pull/833))
- Spreadsheet: a sheet with structures whose pictures can't be made no longer redraws itself on every frame, and the pictures after them fill in. ([#834](https://github.com/nathanohare/Chemweave/pull/834))
- SI Project: a new figure (Insert ▸ Picture, Draw Structure, Paste Picture, Compound or Structure from Name, or Ctrl+V of a drawing or picture in the text) is one step of Undo with its picture file; before, the picture was saved as a step of its own.
- SI Project: pasting text copied from a document with a picture or equation in it no longer leaves a hidden character in a box on the SI page.
- SI Live Preview: pressing Backspace at the start of a field's second paragraph (or Delete at the end of its first) no longer deletes an extra character from the stored text, and what you type right after it is kept. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Live Preview: a selection that runs over the paragraph mark between two paragraphs of one field can be deleted or typed over (it was refused with "Change one field at a time"). ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Live Preview: two quick edits in different places of one field no longer remove the subscripts, bold and mentions between them, and a formula retyped over another keeps the subscripts of the letters that stay. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Live Preview: bold or italic put on words that Chemweave writes inside a procedure or NMR field now stays. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Live Preview: typing soon after formatting a selection no longer saves the earlier typing into the field twice. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Live Preview: Replace no longer says "still updating" after a letter was typed and taken out again. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Live Preview: your own text at the top of a page now belongs to that page only, and text typed after a field printed in two pieces stays after the right piece. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Live Preview: a "#" or "!image{" at the start of a paragraph, whether typed there or left there by an edit, stays text instead of turning the paragraph into a heading. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI Live Preview: when a field can't be read while your typing is saved, Chemweave says so instead of dropping the typing silently. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- SI pages: a one-line box holding a value of several lines (from SI Assistant) keeps the extra lines when you edit it, and the Front Matter boxes can't be typed into until their text has loaded. ([#827](https://github.com/nathanohare/Chemweave/pull/827))
- Document and SI Project: Change Case leaves the micro sign (µL, µmol) as it is, instead of turning it into a Greek capital letter.
- SI Project: column widths typed for a table in Chem SI Assistant are now used in the compiled SI, and stay with their columns when columns are added or deleted.
- Document: a Border Painter drag along several cell edges is one step of Undo, not one step for each edge.
- The "Search" and "Alt+Q" text in the search box is now vertically centered. ([#838](https://github.com/nathanohare/Chemweave/pull/838))

### Removed

- Spreadsheet: the "Red border-free bold text" highlight format (it is not one of Excel's); Custom Format… still makes red bold text.
- Canvas: the E-factor and PMI under the Stoichiometry Table. The yield stays, and tables made before keep what they were saved with.

### Under the hood

- A weekly report counts what each automatic check stopped before a merge, so checks that never fire can be reviewed. ([#845](https://github.com/nathanohare/Chemweave/pull/845))
- Personal names, initials, usernames, home folders and an institution's name are gone from code comments, tests and docs, and a new check stops them coming back. ([#839](https://github.com/nathanohare/Chemweave/pull/839))
- the Analysis panel asks for a structure's name once when asked twice at once, and a descriptor text box whose structure the engine can't weigh is not sent to it again until the structure changes; Print splits each canvas slide once.
- the safety-data build script loads the PubChem reader in Node again.
- the SI engine's Python-style patterns treat "]" in a character class as Python does, and compound IDs in spectrum headers are found by a plain text search.
- tests for the SI builder findings of the 2026-11-26 code review (batch 05).
- new tests for the SI tab's pages and windows, and the SI project's Undo history counts its file changes so work done from the folder can be cached.
- tests for the Document mode review findings in this batch; the split window's view now lets go of its window and picture watchers when it is closed, and a cancelled pointer ends a drag in the page and on the split bar.
- the chemistry engine's requests are answered with an error when a restarted engine can't start, Knowledge Base substructure searches always search the set they asked about, stereo labels worked out for a structure edited meanwhile are not shown, and a Hammett reference written with 〰 is named as a wavy bond in messages.
- regression tests for the Word, RTF, OpenDocument, .doc and PowerPoint findings of the 2026-11-26 code review (batch 09), with the files they open built in the tests; the check for lists spread into Math.min and Math.max now follows each call's parentheses, over several lines, and the places it found use the safe helpers.
- Document: regression tests for the document engine fixes from the November 2026 code review.
- tests for review batch 11 (spreadsheet engine).
- the notes layer no longer writes every note out each time the grid is drawn.
- tests for spreadsheet grid editing.
- Slides: tests for the presentation review findings (slide list and compare window drawing, the deck's undo and references, the slide show's player, files and the audience window, and the smaller controls).
- regression tests for each fix in this batch.
- New tests (tests/review-batch15-*.test.ts) check each of these wordings and behaviors.
- tests for the wording and logic fixes (review-batch16-*).
- Tests for the Excel, OpenDocument and number-format fixes of review batch 17.
- Tests for each of these fixes, from the 2026-11-26 code review.
- Tests for each of these fixes.
- new tests check each of these fixes.
- tests for the rendering, chart and picture fixes from the November 2026 code review.
- Arrange Scheme lays out a branch of a branching scheme once for each side, not again for every side and slant it might take.
- Long PDF attachments free each page's memory as soon as its picture is taken, and EMF+ clipping records are read by their published numbers.
- Added tests for these fixes and for the Rust parts, which now also check the folder listing limits, the AI keys file, the file type refresh and reading oversized answers.
- More tests for text layout, typing, spelling and clipboard HTML.
- Spreadsheet: regression tests for the data tool fixes from the November 2026 code review.
- tests for the spreadsheet analysis, data, formulas, chart, compound, sparkline, PivotTable and query windows; the workbook can take back the preview step of a canceled Goal Seek or Solver without touching earlier steps.
- tests for code review batch 28 (Design diagrams and the reaction animation).
- SI Project: code notes no longer say an X-ray structure's view and a spectrum's own page settings must be set in another program; both are set in Chemweave. ([#841](https://github.com/nathanohare/Chemweave/pull/841))
- The UI style guide's rules each have their own number again (the essential-controls rule is now S100), and a test fails if two rules share one.

## 0.1.281 (2026-11-26)

### Added

- SI Assistant projects: flags get replies, @mentions, Resolve and Reopen, and Delete, as Word's comments do; replies and resolved flags are kept beside SI Assistant's own files, which stay as SI Assistant writes them.
- SI Assistant projects: Review ▸ New Comment puts a comment or a flag (Flag for checking) on the words at the Live Preview's caret: on a field, or on the nearest heading for other text. Review ▸ Previous, Next, Show Comments and Show Resolved go through them.
- SI Assistant projects: flags and comments show as cards beside the Live Preview (small markers when the pane is narrow), and a field's flag button on the SI page opens its flags and comments to reply or resolve there.
- SI Assistant projects: compiled documents and Word snapshots carry the flags' and comments' replies, and flags on section headings, as Word comments.
- SI projects: Layout ▸ Watermark puts words such as DRAFT or CONFIDENTIAL (or your own) across every page of the compiled SI, behind the text, in the Live Preview, Word document and PDF.
- SI projects: Layout ▸ Hyphenation turns automatic hyphenation of the compiled SI on or off.
- SI projects: Layout ▸ Orientation turns the pages of one section to landscape, for wide tables and schemes; the pages after it turn back.
- SI projects: Layout ▸ Breaks ▸ Section: Next Page starts a compound or section on a new page, the same setting as SI Assistant's Start on a new page.
- SI Assistant projects: Picture Format ▸ Crop, Rotate (Rotate Right or Left 90°, Flip Vertical or Horizontal) and Reset Picture for figures, on the SI page and in the Live Preview. The edited picture is saved as a copy beside the original, so SI Assistant prints it the same way, and each edit is made again from the original.
- SI Project: format words in the Live Preview with Home ▸ Font or Ctrl+B, Ctrl+I and Ctrl+U. Bold, italics, underline, subscripts and superscripts go into the field itself; the rest, and formatting on words the program writes, is kept in the project folder and comes back every time the SI is compiled. ([#816](https://github.com/nathanohare/Chemweave/pull/816))
- SI Project: Project Settings ▸ Styles (also Layout ▸ Styles) sets the font, size, color, alignment and spacing of the compiled SI's Normal text, headings, compound titles and captions, with Use for New SI Projects. ([#816](https://github.com/nathanohare/Chemweave/pull/816))
- SI Project: Project Settings ▸ Page sets the paper size (Letter or A4) and the margins of the compiled SI. ([#816](https://github.com/nathanohare/Chemweave/pull/816))
- SI Project: Home ▸ Format Painter copies the formatting of words in the Live Preview to the words you click or drag over next; double-click it to keep painting until Esc. ([#818](https://github.com/nathanohare/Chemweave/pull/818))
- SI Project: Home ▸ Font has Small Caps and Highlight for words selected in the Live Preview. ([#818](https://github.com/nathanohare/Chemweave/pull/818))
- SI Project: Home ▸ Paragraph aligns, indents and sets the line spacing of paragraphs in the Live Preview, kept every time the SI is compiled. ([#818](https://github.com/nathanohare/Chemweave/pull/818))
- SI Project: Home ▸ Replace (Ctrl+H) changes found words in the Live Preview in the fields they come from, one place or all, in one step of Undo. ([#818](https://github.com/nathanohare/Chemweave/pull/818))
- SI Project: Insert ▸ Page Break starts the Live Preview paragraph the cursor is in on a new page, kept every time the SI is compiled. ([#818](https://github.com/nathanohare/Chemweave/pull/818))

### Changed

- Document, Spreadsheet, Presentation and Design: the template window for a new file now opens on All, every template in one scrolling list with a divider before each category, and the blank file at the top, already chosen, so Enter keeps it. The categories on the left still show one category at a time. ([#811](https://github.com/nathanohare/Chemweave/pull/811))
- Desktop app: on a Mac, Title Bar in Menu Bar keeps the Mac's own red, yellow and green window buttons at the top left, instead of Windows-style buttons at the right. ([#821](https://github.com/nathanohare/Chemweave/pull/821))
- In the browser, the welcome card now shows each time Chemweave opens on an empty drawing, until you tick "Don't show this again" on it; Settings ▸ Preferences can turn it back on. The desktop app still shows it once. ([#820](https://github.com/nathanohare/Chemweave/pull/820))

### Fixed

- Desktop app: File ▸ Print works again on a Mac; it stopped with "Command plugin:webview|print not allowed by ACL". ([#821](https://github.com/nathanohare/Chemweave/pull/821))
- Slides: Slide Show ▸ Record asks for the microphone on a Mac (it was refused without asking, so narration could not be recorded). ([#821](https://github.com/nathanohare/Chemweave/pull/821))
- Slides: ⌘Q quits during a full-screen slide show on a Mac; the show ends first, so the question about unsaved work can be seen. ([#821](https://github.com/nathanohare/Chemweave/pull/821))
- Desktop app: with Title Bar in Menu Bar on, every empty part of the menu bar moves the window, not just thin strips at its edges. ([#821](https://github.com/nathanohare/Chemweave/pull/821))
- Slides: narration recorded with Slide Show ▸ Record on a Mac keeps the whole of each slide, not just its first 3 seconds. ([#824](https://github.com/nathanohare/Chemweave/pull/824))
- Slides: each slide recorded with Slide Show ▸ Record keeps its own narration; later slides no longer get the first slide's sound. ([#824](https://github.com/nathanohare/Chemweave/pull/824))
- On macOS 12 with "Show scroll bars: Always", scroll bar thumbs are easy to see in every theme (some could not be seen at all). ([#819](https://github.com/nathanohare/Chemweave/pull/819))
- The welcome card goes away when you switch to another tab, as the Start screen does. ([#820](https://github.com/nathanohare/Chemweave/pull/820))

### Under the hood

- a check that every desktop-app command the app's code can reach is allowed by its permissions and registered. ([#821](https://github.com/nathanohare/Chemweave/pull/821))
- the Mac installer (.dmg) is notarized and stapled too, not just the app inside it. ([#821](https://github.com/nathanohare/Chemweave/pull/821))

## 0.1.273 (2026-11-26)

### Added

- Desktop app: installing an update reopens every tab afterward as it was: the same tabs in the same order, the tab showing, Split Screen, other windows of a document, each tab's zoom and slide, and SI projects. Tabs with unsaved changes, and ones never saved, come back unsaved, so the update no longer asks you to save or lose them; your files on disk aren't changed. ([#810](https://github.com/nathanohare/Chemweave/pull/810))
- SI Project: the ribbon has Document mode's Layout, References, Review and View tabs, and Home has Clipboard (Paste, Cut, Copy) and Editing (Find, Go To, Select All). They act on the SI page's boxes or the Live Preview, wherever you were typing. ([#806](https://github.com/nathanohare/Chemweave/pull/806))
- SI Project: Find lights up every place a word appears in the Live Preview; Go To jumps to a page of the compiled SI or a compound by its ID. ([#806](https://github.com/nathanohare/Chemweave/pull/806))
- SI Project: View ▸ Multiple Pages, Show/Hide ¶, Navigation Pane and Hide SI Page for the Live Preview and the list of sections and compounds. ([#806](https://github.com/nathanohare/Chemweave/pull/806))
- SI Project: double-click a compound's structure in the Live Preview to change it with the drawing tools. ([#806](https://github.com/nathanohare/Chemweave/pull/806))

### Changed

- Document, Slides and Design: the I-beam is black with a white outline, so it shows on any page color, shading, picture or gray. ([#813](https://github.com/nathanohare/Chemweave/pull/813))
- The Quick Access Toolbar starts with Save, Undo and Redo in the desktop app too, the same in every kind of tab. A list you have chosen stays as it is, and the other usual commands (New, Open, Print and more) are one click away on the bar's ▾ button. ([#801](https://github.com/nathanohare/Chemweave/pull/801))
- In a very short window (under 420 pixels tall) the ribbon folds to its tabs, as Office's does, so the menus, the file tabs and the status bar still fit; click a tab to use its buttons. ([#801](https://github.com/nathanohare/Chemweave/pull/801))
- SI Project: Spelling is now Review ▸ Review (F7), beside Dictionary, Warnings and Manuscript Check; the reference list's commands moved from their own tab to the References tab. ([#806](https://github.com/nathanohare/Chemweave/pull/806))
- SI Project: the SI page has half the space around its boxes, and each box has a soft shadow, as the Live Preview's pages do. ([#806](https://github.com/nathanohare/Chemweave/pull/806))
- SI Project: the Home tab keeps the commands used most, in more groups; the rest (moving pages, the ID table, the libraries, Project Settings, snapshots) are on a new Project tab. Small ribbon buttons are aligned left, as in the other modes. ([#806](https://github.com/nathanohare/Chemweave/pull/806))

### Fixed

- Animations no longer make the window pulse. Switching ribbon tabs or Settings pages fades only what changes, and backgrounds and parts that stay on screen keep still. Switching to another kind of file (canvas, document, presentation, spreadsheet) now shows it at once, ribbon and colors included. ([#814](https://github.com/nathanohare/Chemweave/pull/814))
- Opening Settings (or any dialog) no longer flashes the window buttons in the wrong place; dialogs now fade in without growing. ([#814](https://github.com/nathanohare/Chemweave/pull/814))
- Document: the pointer is the I-beam only over the pages; on the gray around them it is the usual arrow again, so it no longer disappears into the Dark Gray background. It is worked out again when the page scrolls under a still mouse. The same goes for the SI Live Preview. ([#813](https://github.com/nathanohare/Chemweave/pull/813))
- With the menus in the File tab, the open files' tabs, their ▾ list and New Tab no longer get squeezed out of a narrow window, and the desktop app's window buttons are never pushed off it; when the row is too short, the file tabs move onto a line of their own. The same holds for the menu bar. ([#801](https://github.com/nathanohare/Chemweave/pull/801))
- The open file's tab stays in view when the row of tabs gets narrower, and the side panel no longer ends up off the window's right edge after switching between kinds of tab. ([#801](https://github.com/nathanohare/Chemweave/pull/801))
- In a narrow window the ribbon's tabs go onto a second line instead of off the edge, and the status bar drops its zoom slider and Go to Selection so its buttons stay in reach. ([#801](https://github.com/nathanohare/Chemweave/pull/801))
- A floating toolbox no longer hangs over the status bar in a short window (it gets a scroll bar instead), and it keeps its place in the drawing when the ribbon folds or the file tabs move to a line of their own. ([#801](https://github.com/nathanohare/Chemweave/pull/801))
- With the file tabs on a row of their own, Quick Access, Search and the desktop app's window buttons no longer run off a narrow window or cover one another. ([#801](https://github.com/nathanohare/Chemweave/pull/801))
- Desktop app: the Knowledge Base's imported tables are kept between sessions (they couldn't be written to the app's data folder). ([#810](https://github.com/nathanohare/Chemweave/pull/810))

### Removed

- SI Project: ribbon commands that only repeated a click, a double-click or another command: Edit Structure and Draw Structure (click or double-click the structure, figure or box), Edit Reference and Open Compound (double-click the row), Header, Footer and Page Number (Page Setup), Bibliography, and Project ▸ Cite from My Library. ([#806](https://github.com/nathanohare/Chemweave/pull/806))

### Under the hood

- the smoke test checks the animations for pulses and flashing parts, and that the fades that should run still do. ([#814](https://github.com/nathanohare/Chemweave/pull/814))
- Release notes and the changelog remove HTML comments completely, even ones that removing another comment puts together. ([#807](https://github.com/nathanohare/Chemweave/pull/807))

## 0.1.269 (2026-11-26)

### Added

- Equations: matrices (matrix, pmatrix, bmatrix and the other LaTeX matrix environments), drawn in rows and columns. ([#773](https://github.com/nathanohare/Chemweave/pull/773))
- Settings: a new Animations choice under Settings ▸ Preferences ▸ Interface (Off, Fast or Normal). The desktop app starts on Fast; the web version, and any computer set to reduce motion, starts on Off. ([#800](https://github.com/nathanohare/Chemweave/pull/800))
- Short, subtle animations throughout: dialogs, menus, tooltips, the Side Panel, toolboxes, ribbon tabs (the selected tab slides to the one clicked), mode changes, the File page, folding sections, status messages and slides being added or reordered. Nothing waits for them: everything is usable at once. ([#800](https://github.com/nathanohare/Chemweave/pull/800))
- Jumping to an item, such as a link in Help or a field the program points you to, now glides there when animations are on. ([#800](https://github.com/nathanohare/Chemweave/pull/800))
- SI Project: double-click between two pages of the Live Preview to hide the white space between them (each page's top and bottom margins), as in Word; double-click again to show it. Also in Preferences ▸ SI Live Preview. ([#804](https://github.com/nathanohare/Chemweave/pull/804))
- SI Project: with Synchronous Scrolling on, scrolling the SI page keeps the Live Preview on the same field, and scrolling on past the end of a page opens the next one (above its start, the one before) after a soft barrier, so you never slip onto another compound by accident. ([#804](https://github.com/nathanohare/Chemweave/pull/804))
- SI Project: an arrow on the bar beside the Live Preview hides the SI page so the preview takes its width (the list of pages stays); click it again to bring the page back. ([#804](https://github.com/nathanohare/Chemweave/pull/804))
- Split Screen: drag any tab down from the tab row into the window to show it beside the tab you are working on, as with Snap in Windows; an outline shows the split while you hold the tab there. Any two kinds of tab can go side by side, and the ribbon, Side Panel and status bar follow the side you click. ([#802](https://github.com/nathanohare/Chemweave/pull/802))
- Split Screen: the two tabs sit next to each other in the tab row, and the other side's tab is shaded. Drag the divider to share the width (double-click it for half each), or right-click a tab for Split Screen Left or Right. ([#802](https://github.com/nathanohare/Chemweave/pull/802))

### Changed

- Slides: File ▸ Export ▸ PDF leaves out hidden slides, as PowerPoint's Save as PDF does. ([#775](https://github.com/nathanohare/Chemweave/pull/775))
- Check boxes have a clearer checked look (filled with the mode's accent color) and the check mark draws in. ([#800](https://github.com/nathanohare/Chemweave/pull/800))
- Every existing animation now uses the same timings and follows the Animations setting, including the slide show's buttons, comment cards, the SI progress bar and highlights. ([#800](https://github.com/nathanohare/Chemweave/pull/800))
- The oldest macOS supported is now 12.3. On macOS 12, Structure to Name and reading structures or text from pictures don't work: that system lacks what they need. ([#797](https://github.com/nathanohare/Chemweave/pull/797))
- SI Project: Page Width makes the Live Preview's pages fill the whole pane, with no grey at the sides, and keeps them so as the pane is resized. A bar with a grip now sets the preview apart from the SI page; drag it to change the preview's width. ([#804](https://github.com/nathanohare/Chemweave/pull/804))
- Scroll bars everywhere (the canvas, documents, spreadsheets, SI pages, panels and lists) are a thin line until you use them: they grow while you scroll or move the pointer near them, and go thin again a couple of seconds later or as soon as the pointer leaves that pane. With Animations on, the canvas bars grow smoothly. ([#805](https://github.com/nathanohare/Chemweave/pull/805))

### Fixed

- Documents: paragraph and table borders from a Word file in Word's other line kinds (thick, triple, dot-dash, wave, 3-D...) keep their kind when saved, instead of becoming single, dashed or double. ([#762](https://github.com/nathanohare/Chemweave/pull/762))
- Documents: a character style from a Word file stays based on the style it was based on when saved, and keeps its underline's kind (dotted, wave...) instead of a single underline. ([#766](https://github.com/nathanohare/Chemweave/pull/766))
- Document: pictures and structures in a Word file keep the names and hidden marks they have in Word's Selection Pane when saved. ([#738](https://github.com/nathanohare/Chemweave/pull/738))
- Word: floating pictures, shapes and text boxes keep their front-to-back order numbers, with no two sharing one, and charts are stored the same way, when a file is opened and saved again here. ([#780](https://github.com/nathanohare/Chemweave/pull/780))
- Documents: a link's words from a Word file keep Word's Hyperlink (or followed link) style when saved, instead of becoming plain blue underlined text. ([#760](https://github.com/nathanohare/Chemweave/pull/760))
- Word documents: a table of figures, contents or index field in the middle of a paragraph, showing plain text, stays where it was with that text, instead of being moved into a paragraph of its own. ([#789](https://github.com/nathanohare/Chemweave/pull/789))
- Documents: text from a Word file keeps Word's kerning size (Font ▸ Advanced ▸ Kerning for fonts, from N points) when saved. ([#759](https://github.com/nathanohare/Chemweave/pull/759))
- Documents: a paragraph style from a Word file stays linked to its character style (Quote and Quote Char) when saved. ([#764](https://github.com/nathanohare/Chemweave/pull/764))
- Documents and slides: an equation's arrow over its text (Word's group character on top) keeps the text under the arrow when saved, instead of moving it above. ([#772](https://github.com/nathanohare/Chemweave/pull/772))
- Documents and slides: an equation's matrix from a Word file is kept as a matrix when saved, instead of its entries run together. ([#773](https://github.com/nathanohare/Chemweave/pull/773))
- Document: a non-breaking hyphen in a Word file is saved as Word's own non-breaking hyphen. ([#751](https://github.com/nathanohare/Chemweave/pull/751))
- Word documents: a page or column break in the middle of a paragraph is saved back where it was, in the same paragraph, instead of splitting the paragraph in two. ([#788](https://github.com/nathanohare/Chemweave/pull/788))
- Documents: a paragraph mark's own formatting from a Word file (such as a bold or larger mark) is kept when saved (not yet on list items, or on a document's last paragraph). ([#761](https://github.com/nathanohare/Chemweave/pull/761))
- Word: a file with a legacy form field, a table of contents, figures, an index or a table of authorities, opened and saved again here, no longer gets a second bookmark for the form field, a rewritten "toc 1" style or the list styles written twice. ([#779](https://github.com/nathanohare/Chemweave/pull/779))
- Documents: a shape in line with text from a Word file stays in line when saved (until it is moved, hidden, named, grouped or positioned here), and a shape's gradient fill is kept (shown here as its first colour, or none where that shows through) instead of being lost. ([#774](https://github.com/nathanohare/Chemweave/pull/774))
- Documents: a paragraph style's borders and shading from a Word file stay in the style when saved (and a paragraph put in that style takes them; one changing style trades the old style's for the new one's). ([#763](https://github.com/nathanohare/Chemweave/pull/763))
- Documents: a paragraph style from a Word file stays based on the style it was based on (a chain of styles) when saved, instead of on Normal. ([#765](https://github.com/nathanohare/Chemweave/pull/765))
- Documents: a paragraph style's own numbering from a Word file stays in the style when saved (its paragraphs stay numbered; one taken out of the list here isn't numbered by Word), and a list style comes out the same on a second save. ([#767](https://github.com/nathanohare/Chemweave/pull/767))
- Document: a figure in a Word file keeps the side its text wraps on (left only, right only or both sides) when saved. ([#728](https://github.com/nathanohare/Chemweave/pull/728))
- Chemweave now starts on macOS 12.3 and later, and in web browsers as old as Safari 15.4 (older iPads and school computers). Before, it showed an empty window there. ([#797](https://github.com/nathanohare/Chemweave/pull/797))
- On those older systems, toolbar icons now show, PDF files open, and the Drawing Tools box is its normal width. ([#797](https://github.com/nathanohare/Chemweave/pull/797))
- Mac: quitting (⌘Q, the Quit menu item or the Dock) now asks about unsaved work first. ([#797](https://github.com/nathanohare/Chemweave/pull/797))
- Mac: the welcome window shows ⌥ where it said Alt. ([#797](https://github.com/nathanohare/Chemweave/pull/797))
- Reference and SI import no longer hang on text with emoji or italic math letters. ([#797](https://github.com/nathanohare/Chemweave/pull/797))
- Word and PowerPoint charts show in the file's theme colors (series without their own color take its accents, a series in a theme color shows it), and a chart title keeps its own text size.
- PDF export: Chinese, Japanese, Hebrew and Arabic text, and symbol bullets and Wingdings characters, are drawn with the free Noto Sans fonts that come with the app instead of printing as "?". Hebrew and Arabic still come out left to right with Arabic letters unjoined (F-V-02). ([#783](https://github.com/nathanohare/Chemweave/pull/783))
- PDF export: text in a font the PDF stands in for (Georgia, a font missing on this computer) has its letters scaled to the widths it was laid out with, instead of spaced out letter by letter. ([#787](https://github.com/nathanohare/Chemweave/pull/787))
- Pictures: brightness and contrast from Word and PowerPoint (Picture Format ▸ Corrections) look as Office shows them, not stronger. ([#786](https://github.com/nathanohare/Chemweave/pull/786))
- Slides: a line or connector from a PowerPoint file keeps its name in the Selection Pane when saved, instead of becoming "Straight Arrow Connector N". ([#768](https://github.com/nathanohare/Chemweave/pull/768))
- PowerPoint: table cell borders keep their width (2 pt borders were saved at 1.2 pt), and are drawn at that width. ([#791](https://github.com/nathanohare/Chemweave/pull/791))
- PowerPoint: a text box in a flipped group is saved where PowerPoint shows it. ([#793](https://github.com/nathanohare/Chemweave/pull/793))
- PowerPoint: text running down or up in a flipped group keeps its direction and frame.
- PowerPoint: a text box in a group whose inside coordinates differ from its place is saved where it shows on the slide. ([#790](https://github.com/nathanohare/Chemweave/pull/790))
- Slides: a group from a PowerPoint file keeps its name in the Selection Pane when saved, instead of becoming "Group N". ([#769](https://github.com/nathanohare/Chemweave/pull/769))
- Slides: a plain box or oval from a PowerPoint file keeps its outline's width and its Round Dot dashes, on the slide and when saved. ([#752](https://github.com/nathanohare/Chemweave/pull/752))
- Slides: a link on a picture (a click goes to a web page, a file, a slide or the next or previous slide) is kept when the deck is saved; and a link to a slide on the slide master or a layout no longer points at a part that isn't there. ([#770](https://github.com/nathanohare/Chemweave/pull/770))
- Slides: a rounded rectangle from a PowerPoint file keeps its corner size when saved (and other shapes their adjustments, such as an arrow's head), and a corner dragged in PowerPoint on a shape saved here is kept with the rest of the shape. Chemweave still draws these shapes with their usual corner and head. ([#757](https://github.com/nathanohare/Chemweave/pull/757))
- Slides: an A4 (or other) slide size from a PowerPoint file is saved exactly, not rounded to whole points. ([#771](https://github.com/nathanohare/Chemweave/pull/771))
- PowerPoint: saving a deck again writes the same text box positions, shape settings and charts in Chemweave's own tags (the shapes' id numbers still change on the first re-save). ([#792](https://github.com/nathanohare/Chemweave/pull/792))
- Slides: a PowerPoint text box with vertical or turned text stays where it was when the file is opened and saved again (it moved down a little more with each save before). ([#778](https://github.com/nathanohare/Chemweave/pull/778))
- Documents: a right-to-left paragraph (Hebrew, Arabic; Word's right-to-left setting) is laid out from the right, with Latin words and numbers in it in their own order, the caret and selection where the letters are, and its PDF letters in the order they are seen, Arabic joined. ([#784](https://github.com/nathanohare/Chemweave/pull/784))
- Word and Slides: a chart's data workbook inside a saved file is the same each time the file is saved, and every file saved here dates its zip entries as Office does (1 January 1980), not with the time of the save. ([#777](https://github.com/nathanohare/Chemweave/pull/777))
- Sheets: fraction formats (# ?/?, # ??/16, with units, currency or a negative section) and minutes and seconds with tenths (mm:ss.0, Excel's built-in 47) show and print as Excel shows them; and [h]:mm shows minutes, not the month. ([#776](https://github.com/nathanohare/Chemweave/pull/776))
- File ▸ New ▸ SI Project, File ▸ Open SI Project, Convert SI Project Folder, the workspace commands, Batch Convert and View ▸ Auto-Collapse on Short Windows now work while a document or spreadsheet is showing, not only a canvas. ([#803](https://github.com/nathanohare/Chemweave/pull/803))
- Canvas: holding Shift with nothing selected no longer shows "Shift: add to the selection" beside the pointer. ([#803](https://github.com/nathanohare/Chemweave/pull/803))
- Canvas: no dashed page line is drawn along the top and left edges of the drawing, where scrolling stops. ([#803](https://github.com/nathanohare/Chemweave/pull/803))
- Documents: Word's hollow (outline), embossed and engraved letters, emphasis marks, character borders and the Word 2010 glow are drawn, and outlined text and shadows show in PDFs and pictures too. ([#785](https://github.com/nathanohare/Chemweave/pull/785))
- Spreadsheet: a carriage return in an Excel cell's text or a formula's text result (as Windows line breaks are written) stays a carriage return when the file is saved. ([#741](https://github.com/nathanohare/Chemweave/pull/741))
- Spreadsheet: a line break in a data validation message is kept when the file is saved. ([#741](https://github.com/nathanohare/Chemweave/pull/741))
- Spreadsheet: a collapsed group of columns stays collapsed in Excel after saving. ([#731](https://github.com/nathanohare/Chemweave/pull/731))
- Spreadsheet: threaded comments and their people keep the ids an Excel file gave them, so saving the same workbook again doesn't change them. ([#746](https://github.com/nathanohare/Chemweave/pull/746))
- Spreadsheet: a row Excel fitted to its text keeps its height when the workbook is saved here a second time. ([#748](https://github.com/nathanohare/Chemweave/pull/748))
- Spreadsheet: every table on a sheet keeps its filter buttons when saved for Excel, and Data ▸ Filter off stays off. ([#730](https://github.com/nathanohare/Chemweave/pull/730))

### Removed

- View ▸ Split View: Canvas Beside, which Split Screen replaces; View ▸ Close Split ends a split. Workspaces saved with a canvas beside a document still open with it beside. ([#802](https://github.com/nathanohare/Chemweave/pull/802))

### Under the hood

- a test checks that every animation uses the shared timings and never animates a size or position; the motion rules are in the UI style guide (S91 to S97). ([#800](https://github.com/nathanohare/Chemweave/pull/800))
- a check that every File menu command shown in a document or spreadsheet runs there. ([#803](https://github.com/nathanohare/Chemweave/pull/803))

## 0.1.268 (2026-11-25)

### Added

- Settings: Preferences ▸ Electron Counting Method shows the electron count of a metal complex as Both columns, Neutral Ligand only or Donor Pair (Ionic) only, in the Side Panel, the Analysis panel and Insert as Table.
- Canvas: the Lab Calculator has a button at the right end of the ribbon's tabs, on every tab.
- Canvas: Chemistry ▸ NMR in the menus (desktop app), with every NMR command (Predict NMR, ¹H and ¹³C, Show on Drawing, Spectrum Window, Solvent…, Check Data… and NMR Settings…).
- A changelog for every version, from the first line of code to today, linked from the top of the README.
- NMR: the Spectrum window has a bar at its top with the solvent, Check Data…, NMR Settings, and Decrease Intensity, Increase Intensity and Reset View buttons; dragging up or down on the spectrum's left edge and the Up and Down arrows also change the peak height, for a mouse without a wheel.
- Settings ▸ NMR Prediction: Spectrum color, Maroon or Blue.
- Desktop app: SI project files (.chemsi) have their own icon in Explorer, Finder and Linux file managers (.deb and .rpm installs): the page with tabs that was the Chem SI Assistant's icon, redrawn sharp at the small sizes.
- Web version: when a newer version is published while Chemweave is open, a notice offers to reload; unsaved work is copied first and offered again as soon as the page is back. ([#782](https://github.com/nathanohare/Chemweave/pull/782))

### Changed

- Web version: starts in the Dark Gray theme with the one-row (Simplified) Canvas ribbon. Settings saved in a browser before this move to that look once (a Light or Dark theme you chose is kept); both can still be changed in Settings.
- Canvas: the ribbon is reorganized into four tabs. Home now has Smart Clean, Number Compounds and four drop-down buttons, Align, Rotate, Order and Focal Point, in place of the Arrange tab; Insert has Structure From…, Schemes, Diagrams, Mechanism and Lab; Chemistry has Structure, Reaction, Predict NMR and Look Up; the 3-D group moved to View.
- Canvas: Insert ▸ Diagrams opens a pane of pictures (energy diagrams, transition state brackets, torsional energy charts, Newman projections, text diagrams, MO diagrams of two atoms, water and ammonia, d-orbital splitting and orbitals) to look over first; nothing is put on the page until you choose one.
- Canvas toolboxes: buttons start at the size of the ribbon's small buttons, and Settings ▸ Toolboxes and Ribbon ▸ Toolbox Button Size makes the toolboxes' buttons alone larger or smaller.
- Canvas toolboxes: a thin gray line frames each toolbox in place of the padding there was, the corners are nearly square, and the fill behind a pressed or pointed-at button is a darker gray.
- Canvas toolboxes: every toolbox fills its grid with no empty cells, and the Templates toolbox is one button for each family of templates instead of a long scrolling list.
- Canvas toolboxes: commands that only edit or set up one selected object (Edit Energy Diagram, Depth Shading Settings, Convert Diagram to Shapes and the like) are no longer in the toolboxes; they stay on the right-click menu.
- Help ▸ What's New lists every change in each version under Added, Changed, Fixed and Removed, and names the issue each fix closes.
- Web app: the menus (File, Edit, View, Insert, Format, Chemistry, Help) move into a File tab at the start of the ribbon, as in Office. Alt and a menu's letter open its page, Esc closes it, and View ▸ Window and Colors ▸ Menu Bar brings the menu bar back. The desktop app keeps its menu bar; clearing Menu Bar there gives it the same look, with the window's buttons at the end of the ribbon's row. ([#781](https://github.com/nathanohare/Chemweave/pull/781))
- Web app: the row above the ribbon is gone. Quick Access (just after the ribbon's tabs), the open files' tabs and Search sit in the ribbon's row of tabs. ([#781](https://github.com/nathanohare/Chemweave/pull/781))
- Web app: the Quick Access Toolbar starts with only Save, Undo and Redo. Its ▾ button still adds others. ([#781](https://github.com/nathanohare/Chemweave/pull/781))
- Web app: Drawing Tools starts floating at the top left of the Canvas instead of docked down the left side. ([#781](https://github.com/nathanohare/Chemweave/pull/781))
- Dark Gray: the space around the pages is darker, so the ribbon and the pages stand out from it; on the Canvas, the room to add more pages is a light gray. ([#781](https://github.com/nathanohare/Chemweave/pull/781))
- NMR: in the Spectrum window, drag across the spectrum to zoom to that range (the tallest peak in it is drawn at about three quarters of the height), double-click to show everything again, and use the mouse wheel or a pinch for the peak height only, keeping the baseline in place. Shift+drag, dragging the ppm scale or the arrow keys move along when zoomed in.
- NMR: the spectrum is drawn in maroon, slightly thicker and just above the ppm axis so the two no longer overlap.
- Web version: reloading the page with unsaved work offers the recovery copies straight away, instead of only from File ▸ Versions and Recovery after two minutes. ([#782](https://github.com/nathanohare/Chemweave/pull/782))

### Fixed

- Canvas: selecting a whole MO diagram (or d-Orbital Splitting diagram) shows its settings in the Side Panel.
- Canvas toolboxes: the Highlight toolbox is laid out properly, with its switches in even columns above the styles. It is no longer rearranged in Customize Toolboxes, so a layout saved for it earlier is not used.
- Canvas toolboxes: with Button Cells set to Grid Lines, every cell is ruled the same way.
- Document: a paragraph in a Word file indented into the margin (a negative indent) keeps its indent, shown and saved. ([#750](https://github.com/nathanohare/Chemweave/pull/750))
- Document: each section of a Word file keeps its own Different First Page and page border when saved. ([#727](https://github.com/nathanohare/Chemweave/pull/727))
- Document: File ▸ Export ▸ PDF and File ▸ Print work for a document with a Word table row of exact height, which cuts off its text as Word does. ([#725](https://github.com/nathanohare/Chemweave/pull/725))
- Slides: a flowchart Connector shape (a small circle) in a PowerPoint file stays a circle with its text, instead of becoming a line. ([#736](https://github.com/nathanohare/Chemweave/pull/736))
- Slides: a placeholder placed by hand in a PowerPoint file keeps its place, size and text anchoring when saved. ([#734](https://github.com/nathanohare/Chemweave/pull/734))
- Desktop app: uninstalling on Windows now takes Chemweave off every file type it joined, including .cds, .rxn, .mrv, .ket, .cml and .chemsi.
- Web version: a page left open while a newer version was published could no longer open parts it hadn't used yet (such as Document mode or saving as .docx); it now keeps loading its own version's files, and says so if one is ever missing. ([#782](https://github.com/nathanohare/Chemweave/pull/782))
- Spreadsheet: Excel formulas that use @, and formulas whose result is empty text, are saved the same way every time. ([#740](https://github.com/nathanohare/Chemweave/pull/740))
- Spreadsheet: Excel opens a workbook saved here that has a sort by cell or font color (it refused the whole file before). ([#724](https://github.com/nathanohare/Chemweave/pull/724))

### Removed

- Canvas: the ribbon's Arrange tab, and the Rings and Arrows groups on the Chemistry tab. Their commands are still on the right-click menus, in the menus and in Search.

### Under the hood

- Every pull request now adds a short change file, which becomes the release notes, What's New and CHANGELOG.md.
- The speed check times dragging in a big drawing in a drawing area of the same size on both sides, so a shorter ribbon or narrower toolbox no longer reads as a slower redraw. ([#758](https://github.com/nathanohare/Chemweave/pull/758))
- Spreadsheet: an Excel file with a filter or a chart, saved twice, comes out the same both times. ([#742](https://github.com/nathanohare/Chemweave/pull/742))

## 0.1.257 (2026-11-24)

### Added

- Canvas: d-Orbital Splitting diagrams and inorganic reference tables. ([#721](https://github.com/nathanohare/Chemweave/pull/721))

### Changed

- SI Project: projects open and save as one .chemsi file, with AutoSave, crash recovery and File ▸ Convert SI Project Folder. ([#717](https://github.com/nathanohare/Chemweave/pull/717))
- Canvas: the Orbital window's Pointing box is now a plain Rotation box, and both phase colors can be picked. ([#719](https://github.com/nathanohare/Chemweave/pull/719))
- Canvas: MO diagrams are placed and edited on the page, with ready-made molecules and electron counts. ([#721](https://github.com/nathanohare/Chemweave/pull/721))
- Interface: clicking outside a window closes it, asking first if something changed. ([#733](https://github.com/nathanohare/Chemweave/pull/733))

### Fixed

- Interface: drop-down lists and right-click menus show over windows instead of under them. ([#718](https://github.com/nathanohare/Chemweave/pull/718))
- Desktop app: the title bar stays usable and windows stay on the screen while a window is open. ([#732](https://github.com/nathanohare/Chemweave/pull/732))

### Under the hood

- Checks that pop-ups show over windows. ([#720](https://github.com/nathanohare/Chemweave/pull/720))
- Word, PowerPoint and Excel sampler files with an ECMA-376 schema check. ([#722](https://github.com/nathanohare/Chemweave/pull/722))
- Tests are type-checked for duplicate, missing or misspelled names. ([#723](https://github.com/nathanohare/Chemweave/pull/723))

## 0.1.256 (2026-11-24)

### Added

- Files: ChemDraw TLC plates and spectra in CDXML files are now shown. ([#713](https://github.com/nathanohare/Chemweave/pull/713))

### Fixed

- Files: CDXML tables keep dashed and bold borders, saving the same file twice gives the same file, and CDX files keep 48 more properties. ([#714](https://github.com/nathanohare/Chemweave/pull/714))
- Files: spectra with more than about 125,000 points and very large drawings no longer fail to read or save. ([#715](https://github.com/nathanohare/Chemweave/pull/715))

### Under the hood

- A CDXML sampler file covering every object and property. ([#713](https://github.com/nathanohare/Chemweave/pull/713))

## 0.1.255 (2026-11-24)

### Added

- Canvas: Show Reaction Roles shows every step's roles, with quick fixes by click, right-click or Link Steps in Order. ([#706](https://github.com/nathanohare/Chemweave/pull/706))

### Fixed

- Canvas: a Results line stays clear of its arrow when there is no text below, with a settable minimum gap. ([#704](https://github.com/nathanohare/Chemweave/pull/704))
- Canvas: each reaction arrow is read as its own step, so redrawn ChemDraw schemes get correct roles. ([#706](https://github.com/nathanohare/Chemweave/pull/706))

### Under the hood

- Windows signing retries when the signing service refuses a request. ([#705](https://github.com/nathanohare/Chemweave/pull/705))
- Build workflows are tried on their pull requests, workflows are linted and outside-service calls are retried. ([#708](https://github.com/nathanohare/Chemweave/pull/708))
- Tighter speed checks, a redraw timing check for big drawings, and desktop builds signed only on main. ([#709](https://github.com/nathanohare/Chemweave/pull/709))
- A spreadsheet test checks relationship lines as plain text. ([#710](https://github.com/nathanohare/Chemweave/pull/710))
- The developer guide says to run CodeQL on a fix's branch before merging. ([#711](https://github.com/nathanohare/Chemweave/pull/711))

## 0.1.244 (2026-11-24)

### Added

- SI Project: Synchronous Scrolling in the Live Preview makes the SI page follow as you scroll. ([#701](https://github.com/nathanohare/Chemweave/pull/701))
- SI Project: Position and Wrap Text for compound structures and figures, with text wrapping beside structures by default. ([#702](https://github.com/nathanohare/Chemweave/pull/702))

### Fixed

- SI Project: the Live Preview no longer flickers when hovering between lines of a paragraph. ([#700](https://github.com/nathanohare/Chemweave/pull/700))

### Under the hood

- The web version deploys in its own build step. ([#699](https://github.com/nathanohare/Chemweave/pull/699))

## 0.1.243 (2026-11-23)

### Added

- SI Project: resting the mouse on a compound's ID in the text shows its name and structure. ([#696](https://github.com/nathanohare/Chemweave/pull/696))
- SI Project: the Live Preview shows the whole SI and can be typed into as in Word, with a Word snapshot and flags shown as comments. ([#697](https://github.com/nathanohare/Chemweave/pull/697))

### Fixed

- SI Project: pasting a drawing into section text makes a figure, Undo works in the structure window, and redrawn figures keep their own scale. ([#694](https://github.com/nathanohare/Chemweave/pull/694))

### Under the hood

- Cleared seven code scanning alerts in checks, the wiki build and Gaussian reading. ([#695](https://github.com/nathanohare/Chemweave/pull/695))

## 0.1.242 (2026-11-23)

### Added

- Canvas: Raise Charge Digits (Fe₃⁺ to Fe³⁺), a setting for wedges without a chiral flag, and copied reaction schemes as reaction SMILES. ([#693](https://github.com/nathanohare/Chemweave/pull/693))

### Fixed

- Files: bonded labels are written as drawn, and RXN files from other programs keep their layout. ([#693](https://github.com/nathanohare/Chemweave/pull/693))

## 0.1.241 (2026-11-23)

### Added

- Slides: a setting to scroll between slides, with slides scrolling only to their edges. ([#688](https://github.com/nathanohare/Chemweave/pull/688))
- SI Project: every project gets a Spectra section, exported PDF and Word files have working links, and salts can print their ion as [M−Br]⁺. ([#690](https://github.com/nathanohare/Chemweave/pull/690))
- Interface: Paste ▾ on every mode's Home tab, a Picture Format tab in Document, and rich text in the TLC Plate, Gel and Diagram windows. ([#691](https://github.com/nathanohare/Chemweave/pull/691))
- Spreadsheet: chart titles take bold and italic, Excel notes keep rich text, and undo works inside a cell being typed in. ([#691](https://github.com/nathanohare/Chemweave/pull/691))

### Changed

- SI Project: a resizable, foldable tree, live preview that follows every edit, full-width pages, dashboard columns, cover spacing, contents switches and compile progress. ([#689](https://github.com/nathanohare/Chemweave/pull/689))

### Fixed

- Document and Slides: clicks no longer make the view jump, slides switch without flicker and open fitted to the window. ([#688](https://github.com/nathanohare/Chemweave/pull/688))

## 0.1.240 (2026-11-22)

### Added

- Slides: canvas slides glide back to the previous keyframe in a slide show, and View ▸ Gridlines and snapping work on canvas slides. ([#659](https://github.com/nathanohare/Chemweave/pull/659))
- Spreadsheet: template cards show the real first sheet, template columns get number formats from their units, and SMILES are drawn as structures in cells. ([#660](https://github.com/nathanohare/Chemweave/pull/660))
- Document: Show/Hide ¶ (Ctrl+Shift+8) shows spaces, tabs and paragraph marks, and Insert ▸ Cover Page is a picture gallery. ([#663](https://github.com/nathanohare/Chemweave/pull/663))
- Document: Make Editable turns a pasted picture of a structure or scheme into an editable drawing, with a Compare window and a new Picture Format tab. ([#664](https://github.com/nathanohare/Chemweave/pull/664))
- Document: double-click a header or footer to edit it on the page, with a Header & Footer ribbon tab, and hide the white space between pages. ([#666](https://github.com/nathanohare/Chemweave/pull/666))
- Slides: Ctrl+Z and Ctrl+Y work inside Edit Layouts. ([#671](https://github.com/nathanohare/Chemweave/pull/671))
- Slides: View ▸ Slide Master opens a PowerPoint-style master view, layout items are locked on slides, and a References placeholder lists citations. ([#672](https://github.com/nathanohare/Chemweave/pull/672))
- Document: Convert to Figure replaces a picture Make Editable can't read with an empty figure beside the original, to draw the structure by hand. ([#678](https://github.com/nathanohare/Chemweave/pull/678))
- SI Project: add files to Store additional files and folders by Insert, drag or paste, and New Section makes X-ray structure sections. ([#681](https://github.com/nathanohare/Chemweave/pull/681))

### Changed

- Canvas: tilt handles show only while a Perspective tool is in use. ([#659](https://github.com/nathanohare/Chemweave/pull/659))
- Document: New Document cards show the template's first page as it prints. ([#660](https://github.com/nathanohare/Chemweave/pull/660))
- Slides: text boxes show PowerPoint's round handles and a move border, including when rotated, with no second box while typing. ([#662](https://github.com/nathanohare/Chemweave/pull/662))
- Interface: the ribbon runs the full width of the window in every mode. ([#663](https://github.com/nathanohare/Chemweave/pull/663))
- Interface: one Font group in every mode, greyed commands say why, menus grouped as in Office, and more readable Dark Gray text. ([#680](https://github.com/nathanohare/Chemweave/pull/680))
- Interface: every known wording and accessibility problem is fixed, including real subscripts in formulas such as CO₂Et and PPh₃. ([#684](https://github.com/nathanohare/Chemweave/pull/684))

### Fixed

- Document: Borders is a real split button, Line Spacing is its normal height, the Styles launcher opens the Styles pane and Margins pictures are drawn correctly. ([#661](https://github.com/nathanohare/Chemweave/pull/661))
- Help: the built-in User Guide finds the Libraries sections when searching. ([#667](https://github.com/nathanohare/Chemweave/pull/667))
- Slides: a text box's rotate stem no longer crosses its top handle. ([#668](https://github.com/nathanohare/Chemweave/pull/668))
- Document: resizing, inserting text boxes and notes, and page breaks each undo in one step, and undoing a delete keeps the drawing order. ([#671](https://github.com/nathanohare/Chemweave/pull/671))
- SI Project: correct automatic table and figure labels, pasting a drawing into section text, editing caption lines, shorter duplicate-ID warnings and NMR signal counts. ([#675](https://github.com/nathanohare/Chemweave/pull/675))
- Canvas: diagrams drawn from data keep bold, italic and color set on their labels when redrawn, and Format Painter, the Style panel and Action Settings handle every diagram kind. ([#676](https://github.com/nathanohare/Chemweave/pull/676))
- Canvas: the chemistry engine recovers from crashes, very large structures no longer hang it, and results stay with the drawing they started on. ([#677](https://github.com/nathanohare/Chemweave/pull/677))
- Files: Word, PowerPoint and Excel files keep embedded objects, styles, formatting and settings the app does not change, and copied formula text agrees everywhere. ([#679](https://github.com/nathanohare/Chemweave/pull/679))
- Files: MOL, SDF, RXN and other exchange files and the clipboard keep R-groups, abbreviations, charges, dative bonds, enhanced stereo and chiral flags. ([#682](https://github.com/nathanohare/Chemweave/pull/682))
- Files: settings ChemDraw has no place for, and links between a slide's parts, are kept through CDXML and PowerPoint, and remaining undo problems are fixed. ([#685](https://github.com/nathanohare/Chemweave/pull/685))
- Files: large Gaussian logs open as fast as before post-HF energies were added. ([#687](https://github.com/nathanohare/Chemweave/pull/687))

### Under the hood

- The GitHub wiki is built automatically from the user guide. ([#665](https://github.com/nathanohare/Chemweave/pull/665))
- The README's user guide links point to the wiki. ([#667](https://github.com/nathanohare/Chemweave/pull/667))
- The user guide's command names, Settings table and spelling are corrected. ([#669](https://github.com/nathanohare/Chemweave/pull/669))
- The user guide's Reactions and schemes sections have their own headings, and the wiki's A to Z list is fuller. ([#670](https://github.com/nathanohare/Chemweave/pull/670))
- The user guide covers the current window, missing Design, Presentation and Document features, shortcut tables and new pictures. ([#673](https://github.com/nathanohare/Chemweave/pull/673))
- The user guide gains an SI Project page and updated Windows install steps for the signed app. ([#674](https://github.com/nathanohare/Chemweave/pull/674))
- A UI style guide, a wording check, a pull request template and round-trip, undo, accessibility and speed checks. ([#683](https://github.com/nathanohare/Chemweave/pull/683))

## 0.1.239 (2026-11-21)

### Fixed

- Slides: layouts given title slide colors no longer draw a stray template bar across the slide. ([#658](https://github.com/nathanohare/Chemweave/pull/658))

## 0.1.238 (2026-11-21)

### Fixed

- Files: figures in Word documents no longer overlap the text around them, and raised or lowered text makes its line taller as in Word. ([#657](https://github.com/nathanohare/Chemweave/pull/657))

## 0.1.237 (2026-11-20)

### Changed

- Files: Word documents open with Word's line heights, line breaks, justified spacing and table row heights, so pages line up much more closely. ([#656](https://github.com/nathanohare/Chemweave/pull/656))

## 0.1.236 (2026-11-20)

### Under the hood

- Cleared four code scanning alerts in formula matching, SI reading and Word writing. ([#655](https://github.com/nathanohare/Chemweave/pull/655))

## 0.1.235 (2026-11-20)

### Changed

- Files: Word documents open with bold list numbers, kerning, hyphenation of chemical names, embedded fonts and header and footer placement as in Word. ([#654](https://github.com/nathanohare/Chemweave/pull/654))

## 0.1.234 (2026-11-20)

### Changed

- Files: Word documents use matching stand-ins for Calibri and Cambria, keep the file's own and embedded fonts, and keep the contents' look. ([#653](https://github.com/nathanohare/Chemweave/pull/653))

## 0.1.233 (2026-11-20)

### Changed

- Files: Word documents open closer to how Word shows them, including EMF+ pictures, grouped pictures, Word's own numbering, live contents and table cell margins. ([#652](https://github.com/nathanohare/Chemweave/pull/652))

## 0.1.232 (2026-11-20)

### Added

- SI Project: open and edit Chem SI Assistant projects in their own tab, with a tree of sections and compounds, compound pages, ID tables and field editors. ([#632](https://github.com/nathanohare/Chemweave/pull/632))

### Under the hood

- The iPad build uses the newest released Xcode. ([#651](https://github.com/nathanohare/Chemweave/pull/651))

## 0.1.230 (2026-11-20)

### Under the hood

- The feedback relay keeps error details in its log instead of sending them back. ([#650](https://github.com/nathanohare/Chemweave/pull/650))

## 0.1.229 (2026-11-19)

### Fixed

- Files: exported pictures measure Times New Roman and other fonts with their own widths, so caption text no longer spreads apart. ([#649](https://github.com/nathanohare/Chemweave/pull/649))

## 0.1.228 (2026-11-18)

### Fixed

- Canvas: a drawn counterion grouped with its ion counts as one salt in the Analysis panel. ([#647](https://github.com/nathanohare/Chemweave/pull/647))

## 0.1.227 (2026-11-18)

### Added

- Canvas: focal points mark the atom, bond or ring center that Align, Distribute, Arrange and Clean Up line structures up on. ([#636](https://github.com/nathanohare/Chemweave/pull/636))
- Canvas: the drawing style sets a default font, size, color, side and gap for ID labels and linked captions, and Link Text to Structure applies it. ([#637](https://github.com/nathanohare/Chemweave/pull/637))
- Canvas: 3-D Rotation opens a live-preview window, selected structures get tilt handles, and Perspective tools are on the Arrange tab and toolboxes. ([#639](https://github.com/nathanohare/Chemweave/pull/639))
- Canvas: reaction arrows get text alignment, a Results line, Reaction, Mechanism and Plain arrow types, smarter role detection and Smart Clean (Ctrl+Shift+K). ([#641](https://github.com/nathanohare/Chemweave/pull/641))
- Slides and Design: focal points with hover preview, Distribute options on the ribbon and focal-point Align commands. ([#643](https://github.com/nathanohare/Chemweave/pull/643))
- Canvas: Smart Schemes can branch (divergent and convergent routes) with a new Tree layout, and the species list is faster to type into. ([#644](https://github.com/nathanohare/Chemweave/pull/644))

### Changed

- Canvas: setting a linked caption to Center moves it back to the middle of its structure. ([#635](https://github.com/nathanohare/Chemweave/pull/635))
- Canvas: Smart Scheme and catalytic cycles are one tool with a gallery of layouts and ready-made cycles, cycles of any number of joined loops and off-cycle species. ([#638](https://github.com/nathanohare/Chemweave/pull/638))
- Canvas: Newman projections use textbook angles and labels that stay on their bonds, with a wedged sawhorse drawing and a new Newman window and energy chart layout. ([#640](https://github.com/nathanohare/Chemweave/pull/640))
- Interface: the side panel has one header row with section tabs that can be stacked, folded and reordered. ([#642](https://github.com/nathanohare/Chemweave/pull/642))

### Removed

- Canvas: the separate Catalytic Cycle command and its table window are removed. ([#638](https://github.com/nathanohare/Chemweave/pull/638))

## 0.1.226 (2026-11-17)

### Changed

- Interface: one status bar layout in every mode, dialogs that keep their buttons in view, tidier Settings, ribbons and right-click menus. ([#633](https://github.com/nathanohare/Chemweave/pull/633))
- Canvas: a compact two-column Drawing Tools toolbox with fly-outs for bond variants, and a floating side panel. ([#633](https://github.com/nathanohare/Chemweave/pull/633))

## 0.1.225 (2026-11-16)

### Changed

- Desktop app: a new app icon, an interlaced hexagon on a deep teal tile. ([#634](https://github.com/nathanohare/Chemweave/pull/634))

## 0.1.224 (2026-11-16)

### Changed

- Interface: about 1,000 tooltips, messages, labels and user guide texts are reworded to be clearer, shorter and consistent, with one menu path style. ([#631](https://github.com/nathanohare/Chemweave/pull/631))

## 0.1.223 (2026-11-16)

### Changed

- Knowledge Base: the pKa table shows the acidic H in red on its own bond, and table columns can be moved and resized. ([#630](https://github.com/nathanohare/Chemweave/pull/630))

## 0.1.222 (2026-11-16)

### Added

- Knowledge Base: a Key pKa Values table of 121 compounds in water and DMSO, each with its acidic H drawn and a cited source. ([#629](https://github.com/nathanohare/Chemweave/pull/629))
- Knowledge Base: tables can group rows under foldable headings with Collapse All and Expand All. ([#629](https://github.com/nathanohare/Chemweave/pull/629))

## 0.1.221 (2026-11-16)

### Fixed

- Canvas: numbered R groups, MTPA and ChemDraw's 1.5 bonds no longer give false valence warnings, and warning tooltips are shorter. ([#626](https://github.com/nathanohare/Chemweave/pull/626))

## 0.1.220 (2026-11-16)

### Added

- Slides: the status bar has PowerPoint-style view buttons (Normal, Slide Sorter, Reading View, Slide Show) and a zoom slider. ([#628](https://github.com/nathanohare/Chemweave/pull/628))

## 0.1.219 (2026-11-16)

### Fixed

- Knowledge Base: the structure card beside a compound name no longer stays stuck over the table. ([#625](https://github.com/nathanohare/Chemweave/pull/625))

## 0.1.218 (2026-11-16)

### Fixed

- Slides: the ribbon refits when the Keyframes group appears on a canvas slide, so groups no longer run off the window's edge. ([#627](https://github.com/nathanohare/Chemweave/pull/627))

## 0.1.217 (2026-11-16)

### Fixed

- Canvas: the Select tool's hints beside the pointer are hidden while panning. ([#624](https://github.com/nathanohare/Chemweave/pull/624))

## 0.1.216 (2026-11-08)

### Changed

- Help: links, update checks and feedback point to the renamed Chemweave repository and web address. ([#606](https://github.com/nathanohare/Chemweave/pull/606))

### Fixed

- Files: very large structures and pictures saved in PowerPoint are no longer cut short, and slide text line spacing, theme colors and picture placeholders match PowerPoint. ([#615](https://github.com/nathanohare/Chemweave/pull/615))
- Files: Excel workbooks keep their row heights, Power Query refresh and charts after a save, and the notice about values in cells counts only pictures. ([#616](https://github.com/nathanohare/Chemweave/pull/616))
- Files: Word documents keep list start numbers, fields in headers and footers, comments, the Table Grid style and glow effects when saved. ([#617](https://github.com/nathanohare/Chemweave/pull/617))

## 0.1.215 (2026-11-08)

### Fixed

- Files: ChemDraw objects in PowerPoint carry their own picture, so they open at the right size instead of as an empty frame. ([#622](https://github.com/nathanohare/Chemweave/pull/622))

## 0.1.214 (2026-11-08)

### Fixed

- Files: replies to comments in a Word document show as threaded replies in Word 365. ([#621](https://github.com/nathanohare/Chemweave/pull/621))

## 0.1.213 (2026-11-08)

### Fixed

- Files: ChemDraw objects saved in PowerPoint and Word open in the ChemDraw installed on the computer. ([#620](https://github.com/nathanohare/Chemweave/pull/620))
- Canvas: energy diagrams get more room, ion charges and neater bonds to labels, and Save, Open and Print shortcuts work while typing speaker notes. ([#620](https://github.com/nathanohare/Chemweave/pull/620))

## 0.1.212 (2026-11-08)

### Fixed

- Files: rows that Excel sized to fit keep their height when the workbook is saved here and opened in Excel again. ([#619](https://github.com/nathanohare/Chemweave/pull/619))

## 0.1.211 (2026-11-08)

### Fixed

- Files: re-saving a CDXML file from an older version gives atoms and bonds their drawing order, so ChemDraw no longer draws them at the very back. ([#609](https://github.com/nathanohare/Chemweave/pull/609))

## 0.1.210 (2026-11-08)

### Fixed

- Files: brings the PowerPoint, Excel and Word saving fixes for long tags, line spacing, row heights, list numbering and header fields to the main release. ([#618](https://github.com/nathanohare/Chemweave/pull/618))

## 0.1.209 (2026-11-08)

### Fixed

- Canvas: fixes to energy diagrams, ring SMILES in sheet cells, copying a diagram picked by its frame, cut-off turned axis titles in pictures and printing to a file printer. ([#614](https://github.com/nathanohare/Chemweave/pull/614))

## 0.1.208 (2026-11-08)

### Added

- Slides: speaker notes take bold, italic, underline, strikethrough and bullets, saved to PowerPoint and shown in Presenter View. ([#613](https://github.com/nathanohare/Chemweave/pull/613))

## 0.1.207 (2026-11-08)

### Fixed

- Files: a PowerPoint box or oval with text typed in it comes in and saves back as one shape, and Wingdings bullets are saved in Wingdings. ([#612](https://github.com/nathanohare/Chemweave/pull/612))

## 0.1.206 (2026-11-08)

### Fixed

- Settings: Save structures as ChemDraw objects for PowerPoint takes effect without restarting the app. ([#611](https://github.com/nathanohare/Chemweave/pull/611))

## 0.1.205 (2026-11-08)

### Fixed

- Files: a comment on text in a Word table cell is saved once, so Word opens the file without an unreadable-content error. ([#610](https://github.com/nathanohare/Chemweave/pull/610))

## 0.1.204 (2026-11-08)

### Added

- Help: Help ▸ Send Feedback can send a report without a GitHub account, with a choice of public or private and an optional reply email and picture. ([#608](https://github.com/nathanohare/Chemweave/pull/608))

## 0.1.203 (2026-11-08)

### Under the hood

- Cleared a code scanning alert in the analysis label. ([#607](https://github.com/nathanohare/Chemweave/pull/607))

## 0.1.202 (2026-11-08)

### Under the hood

- Cleared two code scanning alerts in icon switching and the analysis label. ([#605](https://github.com/nathanohare/Chemweave/pull/605))

## 0.1.201 (2026-11-08)

### Added

- Canvas: atom labels and other text can mix formatting within one label. ([#583](https://github.com/nathanohare/Chemweave/pull/583))
- Design: a template categories window, 113 templates and refined glassware drawings. ([#588](https://github.com/nathanohare/Chemweave/pull/588))
- Settings: magnifiers on distance settings in the arrow and scheme previews. ([#591](https://github.com/nathanohare/Chemweave/pull/591))
- Interface: the template window opens over new files, with more document and spreadsheet templates and 30 more slide themes. ([#593](https://github.com/nathanohare/Chemweave/pull/593))
- Canvas: customize the Analysis panel in place or in Settings ▸ Analysis, with bench values and lab calculations. ([#594](https://github.com/nathanohare/Chemweave/pull/594))
- Settings: separate settings for text below arrows, allowed ranges, and magnifiers on structure previews. ([#595](https://github.com/nathanohare/Chemweave/pull/595))
- Help: Help ▸ Support Chemweave and a GitHub Sponsors button. ([#602](https://github.com/nathanohare/Chemweave/pull/602))

### Changed

- Interface: clearer wording for the items in the New menu. ([#585](https://github.com/nathanohare/Chemweave/pull/585))
- Canvas: the Analysis panel shows the name after the formula and an ion list in the m/z row, drops SMILES, and the Lab Calculator is on the ribbon. ([#586](https://github.com/nathanohare/Chemweave/pull/586))
- Interface: a new title bar, a ribbon that fits the window, a Problems box in every mode and padlocks on toolboxes. ([#589](https://github.com/nathanohare/Chemweave/pull/589))
- Canvas: smoother bond joins, a cleaner selection highlight and a tighter selection box around arrows. ([#590](https://github.com/nathanohare/Chemweave/pull/590))
- Design: New Design opens in the shared template window. ([#596](https://github.com/nathanohare/Chemweave/pull/596))
- Canvas: the name from the Analysis panel attaches as a descriptor line, replacing the Name caption button. ([#597](https://github.com/nathanohare/Chemweave/pull/597))
- Interface: a new icon set, with the Classic icons still available in Settings. ([#598](https://github.com/nathanohare/Chemweave/pull/598))
- Interface: more redrawn icons. ([#599](https://github.com/nathanohare/Chemweave/pull/599))
- The app is renamed from Chem Illustrator to Chemweave; old files, settings and installs keep working. ([#600](https://github.com/nathanohare/Chemweave/pull/600))
- Knowledge Base: safety data is looked up by PubChem compound, and CAS number columns are removed; typing a CAS number in search still works. ([#600](https://github.com/nathanohare/Chemweave/pull/600))
- Interface: redrawn icons for labels, homolysis arrows, shape fill and 3-D models. ([#601](https://github.com/nathanohare/Chemweave/pull/601))

### Fixed

- Design: date ranges such as "3 – 7 Mar 2026" get a bar in timelines, and a treemap box drills in on a single click. ([#581](https://github.com/nathanohare/Chemweave/pull/581))
- Interface: a folded ribbon group no longer loses its icon after groups are rearranged. ([#584](https://github.com/nathanohare/Chemweave/pull/584))
- Settings: a round of fixes to layout, wording and previews. ([#587](https://github.com/nathanohare/Chemweave/pull/587))
- Canvas: bold bonds join without notches in reaction animations. ([#592](https://github.com/nathanohare/Chemweave/pull/592))

### Removed

- Canvas: Chain Ends and Hydrogens taken off the toolboxes. ([#599](https://github.com/nathanohare/Chemweave/pull/599))
- Web version: the Freeform pen is left out of the web version. ([#603](https://github.com/nathanohare/Chemweave/pull/603))

### Under the hood

- Diagram, timeline, Sankey, treemap and decomposition tree code rewritten, with no change to the look or saved files. ([#581](https://github.com/nathanohare/Chemweave/pull/581))

## 0.1.200 (2026-11-06)

### Added

- Canvas: Animate Reaction has a Whole Scheme style, π-only coloring and colors for breaking and forming bonds. ([#566](https://github.com/nathanohare/Chemweave/pull/566))
- Canvas: MO diagrams get rich-text orbital names, Autofill, electron arrows, mixing pictures and Fit Width. ([#568](https://github.com/nathanohare/Chemweave/pull/568))
- Canvas: drag TLC spots to change their Rf, lock spots in place, and edit them in a reworked spots table. ([#569](https://github.com/nathanohare/Chemweave/pull/569))
- Canvas: catalytic cycle arrows stay on one smooth path, and a Clean Up Cycle command tidies them. ([#571](https://github.com/nathanohare/Chemweave/pull/571))
- Canvas: crystal structures get an atom list and automatic label placement and are placed as one live picture, and they can be copied as SVG. ([#572](https://github.com/nathanohare/Chemweave/pull/572))
- Canvas: Space selects the whole molecule and Tab moves to the next one; the Join hint shows only across molecules. ([#576](https://github.com/nathanohare/Chemweave/pull/576))

### Changed

- Interface: the New dialog has icons and colors for each mode, with Open at the bottom left. ([#570](https://github.com/nathanohare/Chemweave/pull/570))
- Interface: status bar hints follow the current tool, selection and drag. ([#574](https://github.com/nathanohare/Chemweave/pull/574))
- Canvas: the mode starts on the Select (marquee) tool. ([#578](https://github.com/nathanohare/Chemweave/pull/578))

### Fixed

- Canvas: the three-line Analysis group is back on the full-size ribbon. ([#558](https://github.com/nathanohare/Chemweave/pull/558))
- Canvas: an element symbol typed on its own with the Text tool becomes a real atom label. ([#559](https://github.com/nathanohare/Chemweave/pull/559))
- Canvas: several bugs in editing arrows, bonds and orbitals. ([#560](https://github.com/nathanohare/Chemweave/pull/560))
- Canvas: Newman projection labels on drawn H atoms are fixed, and new diagrams are placed in view. ([#561](https://github.com/nathanohare/Chemweave/pull/561))
- Canvas: reaction animations start from every starting material, left to right. ([#562](https://github.com/nathanohare/Chemweave/pull/562))
- Canvas: the My Templates "+" button and Settings ▸ Drawing work and look as they should. ([#564](https://github.com/nathanohare/Chemweave/pull/564))
- Canvas: fixes to arrows, the stereo toolbox, bracket pairs and the previews in Settings. ([#565](https://github.com/nathanohare/Chemweave/pull/565))
- 3-D Model: salts with a counterion and conformers with missing energies now work. ([#577](https://github.com/nathanohare/Chemweave/pull/577))

### Removed

- Canvas: the ribbon's contextual tabs. ([#563](https://github.com/nathanohare/Chemweave/pull/563))

## 0.1.199 (2026-11-06)

### Under the hood

- Cleared three code scanning alerts in tests and file reading. ([#580](https://github.com/nathanohare/Chemweave/pull/580))

## 0.1.198 (2026-11-05)

### Fixed

- Canvas: a label tied to a structure, such as a compound number, stays with its own structure when the file is opened again. ([#575](https://github.com/nathanohare/Chemweave/pull/575))

## 0.1.197 (2026-11-05)

### Changed

- Interface: Dark Gray shows the selected ribbon tab, title bar and status bar with readable contrast, and narrow windows fold the ribbon and file tabs more cleanly. ([#557](https://github.com/nathanohare/Chemweave/pull/557))

### Fixed

- Spreadsheet: the Page Layout tab has its Page Setup group again (Margins, Orientation, Size, Print Area, Print Titles). ([#557](https://github.com/nathanohare/Chemweave/pull/557))

## 0.1.196 (2026-11-05)

### Changed

- Interface: tooltips, info tips and messages are rewritten to be clearer and more standard. ([#555](https://github.com/nathanohare/Chemweave/pull/555))

## 0.1.195 (2026-11-05)

### Added

- Files (Word, PowerPoint): choose to save structures as ChemDraw objects or as pictures. ([#545](https://github.com/nathanohare/Chemweave/pull/545))
- Canvas: atom labels can have their own font and size, structure by structure. ([#552](https://github.com/nathanohare/Chemweave/pull/552))

### Changed

- Canvas: bond gaps, double bond spacing and double bond side match ChemDraw. ([#549](https://github.com/nathanohare/Chemweave/pull/549))

### Fixed

- Files (Word, Excel): tracked moves, comments in table cells, soft hyphens and Excel row heights are handled correctly. ([#551](https://github.com/nathanohare/Chemweave/pull/551))
- Files (Word): line breaks, kept structure pictures, cropped and recolored pictures, and structures in files saved by LibreOffice are handled correctly. ([#553](https://github.com/nathanohare/Chemweave/pull/553))

### Under the hood

- NMR prediction taken out of test builds too, so they match the released app. ([#550](https://github.com/nathanohare/Chemweave/pull/550))

## 0.1.194 (2026-11-05)

### Removed

- NMR: NMR prediction, spectra, Check Data and NMR data files are taken out of the app while the predictor is re-evaluated. ([#548](https://github.com/nathanohare/Chemweave/pull/548))

## 0.1.193 (2026-11-05)

### Fixed

- NMR: Check Data no longer fails in the Spectrum window when the predicted rows change after a check. ([#547](https://github.com/nathanohare/Chemweave/pull/547))

## 0.1.192 (2026-11-05)

### Added

- Files (Word): on open, choose whether to keep EndNote, Mendeley and Zotero bibliographies as Word had them. ([#535](https://github.com/nathanohare/Chemweave/pull/535))

### Fixed

- Files (Word, PowerPoint, Excel): Strict Open XML files, UTF-16 text, password-protected files, EndNote citations, placeholder pictures, transparency and Excel subscripts are handled correctly. ([#533](https://github.com/nathanohare/Chemweave/pull/533))
- Files (Excel): saving keeps 1904 dates, external links, legacy array formulas and moved rows intact. ([#534](https://github.com/nathanohare/Chemweave/pull/534))
- Files (PowerPoint): opened decks keep template artwork, stacking order, groups, structure pictures and text. ([#538](https://github.com/nathanohare/Chemweave/pull/538))
- Files (Word): tables and floating pictures keep their row heights, widths, cell styles, floating positions and wrap distances. ([#539](https://github.com/nathanohare/Chemweave/pull/539))
- Files (Word, PowerPoint, Excel): saving keeps structure tags, Excel features, file properties, themes and templates. ([#540](https://github.com/nathanohare/Chemweave/pull/540))
- Files (Word): saving keeps fields, hidden text, list numbering, comments, building blocks and proofing settings. ([#541](https://github.com/nathanohare/Chemweave/pull/541))
- Files (Excel): saving keeps cell formats, the Normal style, named styles, row heights and chart positions. ([#542](https://github.com/nathanohare/Chemweave/pull/542))
- Files (Excel, PowerPoint): newer Excel functions, the Office default theme and more file types in Reuse Slides are handled. ([#543](https://github.com/nathanohare/Chemweave/pull/543))

## 0.1.191 (2026-11-05)

### Added

- NMR: predicted ¹H spectra with coupling constants and exact spin simulation. ([#487](https://github.com/nathanohare/Chemweave/pull/487))
- NMR: Accurate mode simulates up to 12 coupled protons, and Check Data compares a spectrum with a structure. ([#488](https://github.com/nathanohare/Chemweave/pull/488))
- NMR: Check Data names extra peaks from imported impurity tables. ([#493](https://github.com/nathanohare/Chemweave/pull/493))
- NMR: Check Data opens JCAMP-DX and zipped Bruker spectra. ([#496](https://github.com/nathanohare/Chemweave/pull/496))
- NMR: Accurate mode predicts both shifts of diastereotopic CH₂ protons. ([#521](https://github.com/nathanohare/Chemweave/pull/521))

### Changed

- NMR: OH, NH and SH shifts are left out of the prediction. ([#500](https://github.com/nathanohare/Chemweave/pull/500))
- NMR: shift predictions use networks retrained on checked reference data. ([#516](https://github.com/nathanohare/Chemweave/pull/516))
- NMR: Accurate spectra use Karplus couplings from 3-D conformers. ([#517](https://github.com/nathanohare/Chemweave/pull/517))
- NMR: shift predictions use networks trained with NMRexp peak lists. ([#518](https://github.com/nathanohare/Chemweave/pull/518))

## 0.1.190 (2026-11-05)

### Added

- Knowledge Base: Murov solvent table, a solvent miscibility chart, and Acids and Bases. ([#529](https://github.com/nathanohare/Chemweave/pull/529))
- Canvas: orbitals can be changed after they are placed, and a single-lobe orbital has its own button. ([#530](https://github.com/nathanohare/Chemweave/pull/530))

### Changed

- Interface: the ribbon has one height in every mode, Canvas Home has Clipboard, Font and Paragraph groups, and the floating toolbox keeps its width. ([#526](https://github.com/nathanohare/Chemweave/pull/526))

### Fixed

- Spreadsheet: a cell's structure box stays white and no longer shows the Document Map, and Insert Structure is readable in the Dark Gray theme. ([#524](https://github.com/nathanohare/Chemweave/pull/524))
- Canvas: lone pairs and orbitals turn with the atom or bond they sit on. ([#525](https://github.com/nathanohare/Chemweave/pull/525))
- Canvas: selecting a bond no longer makes the view jump, and guides are kept per canvas. ([#527](https://github.com/nathanohare/Chemweave/pull/527))
- Settings: settings saved before the Canvas teal color was introduced now show the teal. ([#528](https://github.com/nathanohare/Chemweave/pull/528))

### Removed

- Canvas: the old alignment guides. ([#527](https://github.com/nathanohare/Chemweave/pull/527))
- Knowledge Base: five little-used tabs removed. ([#529](https://github.com/nathanohare/Chemweave/pull/529))

## 0.1.189 (2026-11-04)

### Fixed

- Canvas: dragging from the cursor in a text box selects text, so Bold, Italic, Font, Size and Color can be applied to it. ([#523](https://github.com/nathanohare/Chemweave/pull/523))

## 0.1.188 (2026-11-04)

### Fixed

- Canvas: the H of a stacked NH label moves to the open side when a structure is rotated or flipped, instead of sitting on its bonds. ([#522](https://github.com/nathanohare/Chemweave/pull/522))

## 0.1.187 (2026-11-03)

### Changed

- Canvas: warning marks are back to a red box. ([#514](https://github.com/nathanohare/Chemweave/pull/514))

### Fixed

- Files (CDXML): custom line widths, dash lengths and placed labels are kept on a new save. ([#513](https://github.com/nathanohare/Chemweave/pull/513))
- Files (CDXML): filled circles recolored in ChemDraw keep their new color. ([#514](https://github.com/nathanohare/Chemweave/pull/514))

## 0.1.186 (2026-11-03)

### Added

- Canvas: new bond types, and a bond right-click menu organized into groups. ([#490](https://github.com/nathanohare/Chemweave/pull/490))
- Canvas: radical ion and dagger symbols, lone pair bar, ring-fusion H, shadowed ovals and label alignment options. ([#492](https://github.com/nathanohare/Chemweave/pull/492))
- Canvas: arrow marks, an arrow right-click menu, elliptical arc arrows and a Freeform pen. ([#495](https://github.com/nathanohare/Chemweave/pull/495))
- Canvas: stereo labels from ChemDraw are kept, with a warning where the CIP rules give a different answer. ([#509](https://github.com/nathanohare/Chemweave/pull/509))
- Spreadsheet: bold, italic or underline part of a cell's text. ([#511](https://github.com/nathanohare/Chemweave/pull/511))

### Changed

- Canvas: the side panel no longer shows the Warnings and Analysis panes. ([#458](https://github.com/nathanohare/Chemweave/pull/458))
- Canvas: symbols and arrow marks are drawn as ChemDraw draws them, and open curves from ChemDraw open as Freeform curves. ([#498](https://github.com/nathanohare/Chemweave/pull/498))

### Fixed

- Copy and paste: frames pasted from ChemDraw keep their line width. ([#452](https://github.com/nathanohare/Chemweave/pull/452))
- Files (CDX): print settings, bracket usage, per-object styles, orbital and stereo types and atom lists are kept. ([#453](https://github.com/nathanohare/Chemweave/pull/453))
- Copy and paste: frames keep their own line width when copied to ChemDraw. ([#454](https://github.com/nathanohare/Chemweave/pull/454))
- Files (CDXML, CDX): saving keeps print settings and margins, repeat groups as ChemDraw listed them, special bond types, dotted lines and non-English characters. ([#455](https://github.com/nathanohare/Chemweave/pull/455))
- Files (CDXML, CDX): equations and SVG or WebP pictures are saved for ChemDraw as pictures, and formula or bracket links to deleted objects are cleaned up. ([#456](https://github.com/nathanohare/Chemweave/pull/456))
- Files (CDXML): reading now follows label direction, counter-ion charges, picture order and rotation, and wedge bonds in rings. ([#457](https://github.com/nathanohare/Chemweave/pull/457))
- Files (CDXML): atom maps are saved as ChemDraw's own map on the reaction step. ([#459](https://github.com/nathanohare/Chemweave/pull/459))
- Files (CDXML): rotated pictures and label directions are saved the way ChemDraw reads them. ([#460](https://github.com/nathanohare/Chemweave/pull/460))
- Copy and paste: ChemDraw label expansions (abbreviations) are kept when copied back to ChemDraw. ([#462](https://github.com/nathanohare/Chemweave/pull/462))
- Copy and paste: Copy Reaction as SMILES reads reagent text written above and below the arrow. ([#463](https://github.com/nathanohare/Chemweave/pull/463))
- Files (CDXML): saving leaves ChemDraw's nested groups as they were. ([#464](https://github.com/nathanohare/Chemweave/pull/464))
- Files (CDXML): Chemweave's own page and step information survives a re-save in ChemDraw. ([#465](https://github.com/nathanohare/Chemweave/pull/465))
- Files (CDXML): nested groups, curves inside structures and aromatic bonds drawn as one line are read correctly. ([#466](https://github.com/nathanohare/Chemweave/pull/466))
- Copy and paste: nested groups, closed curves and dashed aromatic bonds are kept when copying to ChemDraw. ([#467](https://github.com/nathanohare/Chemweave/pull/467))
- Files (CDXML): orbital types, plain bracketed groups and ChemDraw's calculated properties are kept. ([#468](https://github.com/nathanohare/Chemweave/pull/468))
- Copy and paste: orbitals, plain bracketed groups and calculated properties are kept when copying to ChemDraw. ([#469](https://github.com/nathanohare/Chemweave/pull/469))
- Files (CDXML): arc arrows drawn on an ellipse follow the ellipse. ([#470](https://github.com/nathanohare/Chemweave/pull/470))
- Copy and paste: arc arrows on an ellipse stay ChemDraw arc arrows when copied. ([#471](https://github.com/nathanohare/Chemweave/pull/471))
- Files (CDXML): text line starts are read correctly, and carbons written out as labels stay shown. ([#472](https://github.com/nathanohare/Chemweave/pull/472))
- Files (CDXML): changes made in ChemDraw to shapes, arrows, group labels, rotation and colors now win over the settings Chemweave saved with them. ([#474](https://github.com/nathanohare/Chemweave/pull/474))
- Copy and paste: copies to ChemDraw record what was written alongside Chemweave's own settings, so later edits in ChemDraw are respected. ([#475](https://github.com/nathanohare/Chemweave/pull/475))
- Files (CDXML): bonds attach to the right character of a label, lone pairs get the right default and oval shadows the right size. ([#476](https://github.com/nathanohare/Chemweave/pull/476))
- Canvas: crossed (E or Z) double bonds, radical ion and dagger symbols and oval shadows from ChemDraw are drawn, and bonds meet the label character ChemDraw chose. ([#477](https://github.com/nathanohare/Chemweave/pull/477))
- Files (CDXML): captions without a stored width are measured, and formula and mass captions refresh when the structure was changed in ChemDraw. ([#477](https://github.com/nathanohare/Chemweave/pull/477))
- Files (CDXML): stacked labels and poster-size documents from ChemDraw open correctly. ([#478](https://github.com/nathanohare/Chemweave/pull/478))
- Copy and paste: stacked labels, poster pages and bond attach points stay as they were when copied to ChemDraw. ([#479](https://github.com/nathanohare/Chemweave/pull/479))
- Files (CDXML): arrowhead notches, hidden charges (Cl instead of Cl⁻) and Arial text runs are read as ChemDraw shows them. ([#480](https://github.com/nathanohare/Chemweave/pull/480))
- Copy and paste: arrowhead notches, curved-arrow heads and older graphic-only arrows are kept when copying to ChemDraw. ([#481](https://github.com/nathanohare/Chemweave/pull/481))
- Files (CDXML): arrows in older files that were saved as plain graphics are read as ChemDraw reads them. ([#482](https://github.com/nathanohare/Chemweave/pull/482))
- Files (CDXML): dashed aromatic bonds and variable line spacing are read as ChemDraw saves them. ([#483](https://github.com/nathanohare/Chemweave/pull/483))
- Copy and paste: variable caption line spacing is kept, and separate pieces stay in their fragment when copied to ChemDraw. ([#484](https://github.com/nathanohare/Chemweave/pull/484))
- Files (CDXML): arc arrows keep their ellipse, and curved arrowheads point the way ChemDraw points them. ([#485](https://github.com/nathanohare/Chemweave/pull/485))
- Copy and paste: elliptical arc arrows stay ChemDraw arc arrows on new saves and copies. ([#486](https://github.com/nathanohare/Chemweave/pull/486))
- Copy and paste: highlights are kept through CDX, the format ChemDraw uses on the clipboard. ([#489](https://github.com/nathanohare/Chemweave/pull/489))
- Copy and paste: hollow and wavy wedges, hydrogen and ionic bonds, second-line styles and variable attachments are kept when copying to ChemDraw. ([#491](https://github.com/nathanohare/Chemweave/pull/491))
- Files (CDXML): the new bond types are read from ChemDraw, and double bonds sit on the same side ChemDraw puts them. ([#494](https://github.com/nathanohare/Chemweave/pull/494))
- Copy and paste: ring-fusion H, stacked labels, radical ions, lone pair bars, crossed-out arrows, dipole arrows and open curves are kept when copying to ChemDraw. ([#497](https://github.com/nathanohare/Chemweave/pull/497))
- Files (CDXML): a ChemDraw file is left unchanged when nothing was edited, and grouped arrows are no longer duplicated on save. ([#501](https://github.com/nathanohare/Chemweave/pull/501))
- Files (CDXML): forced label directions, label sizes, italics, attachment colors and tints are kept on a new save. ([#502](https://github.com/nathanohare/Chemweave/pull/502))
- Files (CDXML): files record which way their labels ran, in drawing order, so ChemDraw shows them the same way. ([#504](https://github.com/nathanohare/Chemweave/pull/504))
- Copy and paste: atom number color and weight, faded objects, Symbol-font spaces and stacked line height are kept when copying to ChemDraw. ([#508](https://github.com/nathanohare/Chemweave/pull/508))
- Copy and paste: labels ChemDraw could not interpret stay as they were, and minus signs keep their own font when copied to ChemDraw. ([#510](https://github.com/nathanohare/Chemweave/pull/510))
- Files (CDXML): labels with mixed styles and labels set to run left are drawn as ChemDraw draws them. ([#512](https://github.com/nathanohare/Chemweave/pull/512))

### Under the hood

- ChemDraw's own clipboard contents are checked by a test. ([#451](https://github.com/nathanohare/Chemweave/pull/451))

## 0.1.185 (2026-11-03)

### Fixed

- Canvas: the Cloud shape is drawn with rounded bumps instead of a spiky starburst. ([#473](https://github.com/nathanohare/Chemweave/pull/473))
- Files: compound numbers linked to a structure stay as text when a canvas slide is saved to PowerPoint, keeping their link. ([#473](https://github.com/nathanohare/Chemweave/pull/473))

## 0.1.184 (2026-11-03)

### Fixed

- Files: CDXML files list objects in their drawing order, so ChemDraw shows a structure brought to the front in front of the shapes behind it. ([#461](https://github.com/nathanohare/Chemweave/pull/461))

## 0.1.183 (2026-11-03)

### Added

- Copy and paste: ChemDraw objects pasted from PowerPoint, or found in an opened PowerPoint file, become editable structures. ([#436](https://github.com/nathanohare/Chemweave/pull/436))

### Fixed

- Files (CDXML): bold bond width, hash spacing and bond margin set on single bonds in ChemDraw are kept, and filled rings come through CDX files. ([#435](https://github.com/nathanohare/Chemweave/pull/435))
- Copy and paste: copying to ChemDraw keeps ring fills, settings on single bonds, bond stacking order and label fonts. ([#437](https://github.com/nathanohare/Chemweave/pull/437))
- Files (CDXML): ChemDraw drawings open looking the way ChemDraw shows them. ([#438](https://github.com/nathanohare/Chemweave/pull/438))
- Files (Word, PowerPoint): reagent text inside ChemDraw objects stays text when the file is saved and reopened. ([#439](https://github.com/nathanohare/Chemweave/pull/439))
- Files (CDXML): ChemDraw's crossing bonds and centered element labels are read correctly. ([#440](https://github.com/nathanohare/Chemweave/pull/440))
- Copy and paste: crossing bonds and centered element labels are kept when copying to ChemDraw. ([#441](https://github.com/nathanohare/Chemweave/pull/441))
- Files (CDXML): ChemDraw highlights, faded shapes and shapes drawn over structures open as they look in ChemDraw. ([#442](https://github.com/nathanohare/Chemweave/pull/442))
- Copy and paste: highlights and faded shapes are kept when copying to ChemDraw. ([#443](https://github.com/nathanohare/Chemweave/pull/443))
- Files (CDXML): turned boxes (diamonds) and hash and dash bonds are drawn the way ChemDraw draws them. ([#444](https://github.com/nathanohare/Chemweave/pull/444))
- Copy and paste: turned boxes (diamonds) stay turned when copied to ChemDraw. ([#445](https://github.com/nathanohare/Chemweave/pull/445))
- Files (CDXML): a stray lone carbon in a ChemDraw drawing no longer shows up as a stray atom. ([#446](https://github.com/nathanohare/Chemweave/pull/446))
- Copy and paste: a stray lone carbon no longer turns into CH₄ when copied to ChemDraw. ([#447](https://github.com/nathanohare/Chemweave/pull/447))
- Canvas: the wavy attachment line is sized the way ChemDraw sizes it. ([#448](https://github.com/nathanohare/Chemweave/pull/448))

### Under the hood

- Test drawings for checking what ChemDraw puts on the clipboard. ([#434](https://github.com/nathanohare/Chemweave/pull/434))

## 0.1.182 (2026-11-02)

### Fixed

- Canvas: a B(OH)₂ label joined on the right reads (HO)₂B, as do similar groups like (EtO)₃Si. ([#433](https://github.com/nathanohare/Chemweave/pull/433))

## 0.1.181 (2026-11-02)

### Added

- Slides: Auto-Animate Steps can follow the camera on a copy of a canvas slide that has its own keyframes. ([#419](https://github.com/nathanohare/Chemweave/pull/419))
- Document: the Make Figures offer has Don't Ask for This File and a Preferences setting. ([#421](https://github.com/nathanohare/Chemweave/pull/421))

### Changed

- Canvas: Bring to Front and Send to Back work on every object as in PowerPoint, and the order is saved in CDXML. ([#410](https://github.com/nathanohare/Chemweave/pull/410))
- Interface: the app starts faster by drawing the shapes library and loading some windows only when first needed. ([#417](https://github.com/nathanohare/Chemweave/pull/417))
- Canvas: Clean Up leaves tidy structures alone, \ switches a six-membered ring between flat and chair, and the atom menu is shorter. ([#418](https://github.com/nathanohare/Chemweave/pull/418))
- Canvas: the map number box look is saved with each drawing. ([#420](https://github.com/nathanohare/Chemweave/pull/420))
- Assistant: in a browser the request log lasts only until the tab closes, and sending the whole document is off by default. ([#426](https://github.com/nathanohare/Chemweave/pull/426))
- Interface: new installs start in the Dark Gray theme, and Office ribbons name each group under it again while the Canvas ribbon shows none. ([#430](https://github.com/nathanohare/Chemweave/pull/430))

### Fixed

- Slides: Smart Schemes survive PowerPoint round trips, cycle arcs stay curved, and Turn in 3-D views stay in order. ([#411](https://github.com/nathanohare/Chemweave/pull/411))
- Files: V3000 SD files open, map numbers and animation pieces are kept when saving, Chem4Word CML reads the right way up and CIF crystals grow faster. ([#412](https://github.com/nathanohare/Chemweave/pull/412))
- Knowledge Base typing is much faster, the Assistant replaces the right structure, and 3-D Model searches can be stopped cleanly. ([#413](https://github.com/nathanohare/Chemweave/pull/413))
- Canvas: chiral ligands draw as their named enantiomers, Map Atoms maps every product of a step that splits up, and formulas like Me₂CO read correctly. ([#414](https://github.com/nathanohare/Chemweave/pull/414))
- Document and Spreadsheet: Esc no longer throws away a structure being drawn in the structure editor. ([#415](https://github.com/nathanohare/Chemweave/pull/415))
- Canvas: big drawings and Clean Up are much faster, products stay on their arrows, and Copy As on a right-clicked atom copies its whole structure. ([#416](https://github.com/nathanohare/Chemweave/pull/416))
- Canvas: Check Balance names missing HCl, HBr, HF and SO₂, and Newman projections label a benzoate OBz. ([#422](https://github.com/nathanohare/Chemweave/pull/422))
- Document and Spreadsheet: Hammett columns stay responsive, figures grow on save, Format Favorites apply to shapes and pictures, and print area fixes. ([#423](https://github.com/nathanohare/Chemweave/pull/423))
- Files: Find in Files searches MOL, SDF, RXN, MRV, KET and CML files, unreadable labels are kept as aliases, and Zotero leaves no empty citation. ([#424](https://github.com/nathanohare/Chemweave/pull/424))
- Canvas: Repeat Label goes on just the atom clicked, Space no longer sticks as the free-angle key, and Align is faster on big drawings. ([#425](https://github.com/nathanohare/Chemweave/pull/425))
- Interface: Strong shadows are deeper than Light in the system dark theme. ([#426](https://github.com/nathanohare/Chemweave/pull/426))
- Slides: Auto-Animate Steps is one undo step, long Gaussian logs and Turn in 3-D run faster, and the Smart Scheme pane stays live. ([#428](https://github.com/nathanohare/Chemweave/pull/428))

### Removed

- Spreadsheet: atom economy is removed from the Stoichiometry Table. ([#420](https://github.com/nathanohare/Chemweave/pull/420))
- Settings: the option for where ribbon group names go is removed. ([#430](https://github.com/nathanohare/Chemweave/pull/430))

## 0.1.180 (2026-11-02)

### Fixed

- Canvas: Align and Distribute treat a group as one object, and a typed ring NH puts its H below the N. ([#409](https://github.com/nathanohare/Chemweave/pull/409))

## 0.1.179 (2026-11-02)

### Changed

- Knowledge Base: each table's description moves behind an "i" and the filters sit in the title row. ([#396](https://github.com/nathanohare/Chemweave/pull/396))

### Fixed

- Canvas: saving a big drawing as a molfile is quick again, which also fixes the Windows desktop build. ([#398](https://github.com/nathanohare/Chemweave/pull/398))
- Canvas: Smart Scheme cycles keep their place on the page when laid out again. ([#403](https://github.com/nathanohare/Chemweave/pull/403))

### Under the hood

- Code scanning runs on pushes to main, weekly and by hand. ([#400](https://github.com/nathanohare/Chemweave/pull/400))
- Faster automatic checks, a cached signing tool and two tests fixed. ([#401](https://github.com/nathanohare/Chemweave/pull/401))

## 0.1.178 (2026-11-02)

### Added

- Canvas: Chemistry ▸ Mechanism Arrows ▸ Draw Next Intermediate reads curved arrows as moving electrons, checks them and draws the structure they make. ([#296](https://github.com/nathanohare/Chemweave/pull/296))
- References: My Library keeps one reference library for every file, with collections, tags, attached PDFs, Add by PubMed ID and read-only Zotero sync. ([#301](https://github.com/nathanohare/Chemweave/pull/301))
- Canvas: a Compound Library (Chemistry ▸ Compound Library) records your compounds and the files they are in, and Find Structure in Files searches your drawings. ([#301](https://github.com/nathanohare/Chemweave/pull/301))
- Canvas: Chemistry ▸ Reactions and Schemes ▸ Check Balance counts elements and charge on each side and names the likely missing by-product. ([#302](https://github.com/nathanohare/Chemweave/pull/302))
- Spreadsheet: the Stoichiometry Table adds yield, atom economy, E-factor and PMI, and charts fit first-order, second-order, Arrhenius, Eyring and Hammett data. ([#302](https://github.com/nathanohare/Chemweave/pull/302))
- Copy and paste: copy reactions as reaction SMILES or RXN, plus a lab calculator and batch file conversion. ([#302](https://github.com/nathanohare/Chemweave/pull/302))
- Canvas: Format ▸ Align ▸ Arrange in a Row, Arrange in a Column and Arrange in a Grid, and Clean Up evens out rows and schemes. ([#303](https://github.com/nathanohare/Chemweave/pull/303))
- Knowledge Base: Chemistry ▸ Look Up ▸ Knowledge Base opens a searchable window with NMR impurity shifts, a solvent table, abbreviation tooltips and your own tables. ([#306](https://github.com/nathanohare/Chemweave/pull/306))
- Canvas: Insert ▸ Lab Figures draws TLC plates with stains and Rf values, gels with ladder markers, orbitals and MO diagrams. ([#307](https://github.com/nathanohare/Chemweave/pull/307))
- Document: cite live with the Zotero desktop app: Add/Edit Citation, Add/Edit Bibliography, Refresh, Document Preferences and Unlink Citations. ([#308](https://github.com/nathanohare/Chemweave/pull/308))
- Canvas: Chemistry ▸ Reactions and Schemes ▸ Map Atoms maps atoms across reaction steps and shows bonds made and broken; map numbers are saved in CDXML and molfiles. ([#309](https://github.com/nathanohare/Chemweave/pull/309))
- Knowledge Base: Reagent Safety (hazard tiers from measured data, incompatibilities) and Physical Constants tables, with online lookups. ([#310](https://github.com/nathanohare/Chemweave/pull/310))
- Knowledge Base: add your own PDFs and search them page by page in the Knowledge Base window. ([#311](https://github.com/nathanohare/Chemweave/pull/311))
- Knowledge Base: Purify and Store table (how to purify, dry, store and check 40 common compounds) and a Techniques table. ([#312](https://github.com/nathanohare/Chemweave/pull/312))
- Canvas: Insert ▸ Lab Figures ▸ Crystal Structure (CIF) shows X-ray structures as ORTEP ellipsoids or ball-and-stick, with the crystal data table, and places them on the page. ([#313](https://github.com/nathanohare/Chemweave/pull/313))
- Knowledge Base: Solvents (with CHEM21 rankings and properties), pKa in Water, Solubility and skin permeability tables. ([#314](https://github.com/nathanohare/Chemweave/pull/314))
- Files: open and save MOL, SDF, RXN, Marvin, Ketcher, CML and ChemDoodle JSON files as drawings. ([#315](https://github.com/nathanohare/Chemweave/pull/315))
- Slides: Insert ▸ Zotero cites live on slides with a Zotero-made References slide, and Zotero note styles put citations in footnotes. ([#316](https://github.com/nathanohare/Chemweave/pull/316))
- Canvas: Smart Schemes keep a reaction scheme or catalytic cycle as one editable object, with a species pane, + buttons between steps and switchable layouts. ([#318](https://github.com/nathanohare/Chemweave/pull/318))
- Canvas: an angle readout and Shift, Alt and Ctrl hints appear beside the pointer while drawing, and new arrows can have their own line and head sizes. ([#319](https://github.com/nathanohare/Chemweave/pull/319))
- Settings: every page has Apply and Set as Default, with previews and a keyboard picture of the hotkeys. ([#319](https://github.com/nathanohare/Chemweave/pull/319))
- Canvas: look up a structure from a CAS RN (check digit verified), and see a structure's CAS RN in the Analysis panel. ([#320](https://github.com/nathanohare/Chemweave/pull/320))
- Canvas: the Energy Diagram window imports Gaussian and ORCA output files into a reaction pathway. ([#321](https://github.com/nathanohare/Chemweave/pull/321))
- Knowledge Base: Hammett Constants table for 124 substituents, ICH Q3C solvent classes, a Not rated safety tier and live PubChem ratings. ([#322](https://github.com/nathanohare/Chemweave/pull/322))
- 3-D Model: Search Conformers, xTB refining, Gaussian and ORCA input files, and Boltzmann populations for each conformer. ([#324](https://github.com/nathanohare/Chemweave/pull/324))
- Slides: during a slide show, pan and zoom around a canvas slide, press G for a grid of every slide and M for the canvas map. ([#325](https://github.com/nathanohare/Chemweave/pull/325))
- Canvas: a Ligand Library of 291 ligands in 17 families, each drawn on a metal, searchable and usable as a template or typed label. ([#328](https://github.com/nathanohare/Chemweave/pull/328))
- Slides: Animations ▸ Auto-Animate Steps builds a scheme up one arrow and species at a time in the slide show. ([#329](https://github.com/nathanohare/Chemweave/pull/329))
- Slides: Insert ▸ Action Button shows a gallery of buttons with an action drop-down, and can add a back, home and next set at once. ([#330](https://github.com/nathanohare/Chemweave/pull/330))
- Files: save V3000 molfiles, SD and RXN files, and the 3-D Model window shows conformers' relative energies. ([#333](https://github.com/nathanohare/Chemweave/pull/333))
- Canvas: View ▸ Toolboxes ▸ Text Formatting (formulas, italic stereodescriptors, chemists' symbols) and Guides (crosshairs and ruled guides that atoms snap to). ([#334](https://github.com/nathanohare/Chemweave/pull/334))
- Settings: drawing style presets grouped for journals, presentations, posters and theses, shown as cards with thumbnails. ([#335](https://github.com/nathanohare/Chemweave/pull/335))
- Canvas: Tab takes a selected cyclohexane through flat, chair, flipped chair and boat, and a chair can be walked round or flipped keeping its stereochemistry. ([#337](https://github.com/nathanohare/Chemweave/pull/337))
- Slides: the slide show has a right-click menu, L and buttons to look around a canvas slide, and offers a build for a selected scheme. ([#338](https://github.com/nathanohare/Chemweave/pull/338))
- Canvas: a ligand name on its own expands to its library drawing, and Expand Label Fully draws every group out. ([#339](https://github.com/nathanohare/Chemweave/pull/339))
- Canvas: Newman projections from a toolbox tool or a bond's right-click menu, linked to the structure, with a Settings page. ([#342](https://github.com/nathanohare/Chemweave/pull/342))
- Canvas: energy diagrams switch between ΔG, ΔH and ΔE, add brackets between any two species, line styles, 2-D structures and transition-state bond distances. ([#344](https://github.com/nathanohare/Chemweave/pull/344))
- Interface: resting the pointer on some tools shows a short demo of how to use them. ([#345](https://github.com/nathanohare/Chemweave/pull/345))
- Slides: Turn in 3-D emphasis effect turns a structure smoothly between key views set in a Key Views window. ([#346](https://github.com/nathanohare/Chemweave/pull/346))
- Canvas: the Newman Projection window has an Energy Chart tab that plots torsional energy for a bond from a relaxed scan. ([#347](https://github.com/nathanohare/Chemweave/pull/347))
- Interface: Right-click ▸ Save Format as Favorite keeps a whole look under a name, applied in one click from the Format Favorites gallery on the Home tab. ([#348](https://github.com/nathanohare/Chemweave/pull/348))
- Assistant: Settings ▸ AI Model gains Local only, shows what will be sent before a request, and keeps a request log. ([#351](https://github.com/nathanohare/Chemweave/pull/351))
- Knowledge Base: Green Solvents in NMR table of 47 green solvents, acids and bases as trace impurities in eight NMR solvents. ([#352](https://github.com/nathanohare/Chemweave/pull/352))
- Assistant: Edit ▸ Assistant (Ctrl+/) opens a prompt bar in every mode to ask your own AI model, off until you turn it on. ([#353](https://github.com/nathanohare/Chemweave/pull/353))
- Document: double-click a structure to edit it in place on the page, and Insert ▸ Figure makes an area for structures that text wraps around. ([#356](https://github.com/nathanohare/Chemweave/pull/356))
- Settings: Preferences can show alkyl prefixes in italics and with a dash (tBu, t-Bu, iPr) without changing the label's text. ([#357](https://github.com/nathanohare/Chemweave/pull/357))
- Settings: a new Preferences page, with an option for Enter to finish typing a text box and Alt+Enter for a new line. ([#358](https://github.com/nathanohare/Chemweave/pull/358))
- Settings: Drawing Style has a Reaction arrows section with a live preview laid out by Clean Up Reaction. ([#363](https://github.com/nathanohare/Chemweave/pull/363))
- Canvas: the Energy Diagram window has a Structure column for drawing each species, and Smart Scheme panes gain formatting and structure boxes. ([#366](https://github.com/nathanohare/Chemweave/pull/366))
- Document: new structures can be drawn in place on the page too. ([#371](https://github.com/nathanohare/Chemweave/pull/371))
- Spreadsheet: the Home tab has the Format Favorites gallery for cells and shapes. ([#373](https://github.com/nathanohare/Chemweave/pull/373))
- Spreadsheet: Hammett σ, F and R columns filled in from an attachment point, set with Right-click ▸ Attachment Point. ([#374](https://github.com/nathanohare/Chemweave/pull/374))
- Canvas: guides can have their own color and transparency. ([#378](https://github.com/nathanohare/Chemweave/pull/378))
- Canvas: Chemistry ▸ Reactions and Schemes ▸ Map Number Format sets your own box look; map numbers use gray outlined boxes by default. ([#380](https://github.com/nathanohare/Chemweave/pull/380))
- Canvas: a compact ribbon with Arrow, Ring and Bond tabs, Analysis and Warnings boxes, context toolboxes, warning marks and a zooming page edge. ([#381](https://github.com/nathanohare/Chemweave/pull/381))
- Slides: Insert ▸ Action Button offers four looks, and Smart Scheme cycles can add a second loop. ([#382](https://github.com/nathanohare/Chemweave/pull/382))
- Canvas: Energy diagrams have a Geometry View for each species' 3-D geometry, with styles, viewing angle and hidden or faded parts. ([#384](https://github.com/nathanohare/Chemweave/pull/384))
- Interface: soft shadows under the menus and toolboxes, with a Shadows setting to make them stronger or turn them off. ([#386](https://github.com/nathanohare/Chemweave/pull/386))

### Changed

- Canvas: Clean Up Reaction puts following steps on one line, makes arrows pointing the same way equally long and keeps a scheme's wrapped rows. ([#300](https://github.com/nathanohare/Chemweave/pull/300))
- Canvas: Alt or Space pressed mid-drag frees a bond's or arrow's angle, and Tab skips templates that would make the same molecule. ([#317](https://github.com/nathanohare/Chemweave/pull/317))
- Document and Spreadsheet: one Insert Structure button replaces the idle drawing tools; a docked side panel along the top or bottom is a short strip. ([#317](https://github.com/nathanohare/Chemweave/pull/317))
- Interface: View ▸ Navigator is now Document Map and Dark Page is Reading Mode; tooltips show keys and the status bar guides each step. ([#323](https://github.com/nathanohare/Chemweave/pull/323))
- Spreadsheet: print settings move from the Page Layout tab to File ▸ Print, and a single selected atom no longer shows a rotate handle. ([#331](https://github.com/nathanohare/Chemweave/pull/331))
- Interface: Office-mode ribbons get a new icon set, a Picture Format tab, an inline chart gallery, editable buttons and groups that shrink to fit. ([#340](https://github.com/nathanohare/Chemweave/pull/340))
- Knowledge Base: Reagent Safety grows to about 5,500 compounds, each with hazard data from an open source. ([#341](https://github.com/nathanohare/Chemweave/pull/341))
- 3-D Model: choose Quick, Full Search or xTB Refine, see conformers in a ranked list and a cleaner ball-and-stick view. ([#343](https://github.com/nathanohare/Chemweave/pull/343))
- Canvas: text set to Chemical reads lone groups and atoms (OH, CH₃, NO₂) and more simple formulas as chemistry. ([#349](https://github.com/nathanohare/Chemweave/pull/349))
- Interface: tool demos are off by default and can be turned on in Settings ▸ General. ([#350](https://github.com/nathanohare/Chemweave/pull/350))
- Canvas: Ligand Library drawings write groups short (NMe₂, OMe, Ph, t-Bu), put ring double bonds inside and draw arcs on η³ and η⁴ ligands. ([#354](https://github.com/nathanohare/Chemweave/pull/354))
- Interface: commands use standard Office and chemistry names (Align Center, Flip Horizontal, Keyboard Shortcuts) and American spelling; search still finds old names. ([#355](https://github.com/nathanohare/Chemweave/pull/355))
- Settings: finishing typing with Esc or Enter is now a pick list and applies to text from the Text tool in every mode. ([#359](https://github.com/nathanohare/Chemweave/pull/359))
- Canvas: Newman projection labels stay on their bonds, chart insets sit at ideal angles, and energy barriers can be dragged. ([#360](https://github.com/nathanohare/Chemweave/pull/360))
- Canvas: Ligand Library drawings follow hand-drawn layouts, write ethyl as Et and draw each chiral ligand as its named enantiomer. ([#362](https://github.com/nathanohare/Chemweave/pull/362))
- Canvas: Map Atoms draws map numbers in small rounded boxes beside the atoms, with a choice of fill. ([#364](https://github.com/nathanohare/Chemweave/pull/364))
- Canvas: Arrange in a Grid opens a window with a live preview, structures sharing a ring line up on it, and Clean Up Reaction again fits each arrow to its text. ([#372](https://github.com/nathanohare/Chemweave/pull/372))
- Canvas: Draw Next Intermediate keeps the starting layout, lines up the reaction center and draws tidier arrows, with a setting. ([#376](https://github.com/nathanohare/Chemweave/pull/376))
- Canvas: the Smart Scheme species list docks like a toolbox and is more compact; Auto-Animate Steps shows a preview. ([#377](https://github.com/nathanohare/Chemweave/pull/377))
- Canvas: the Text Formatting toolbox matches the bar shown while typing. ([#378](https://github.com/nathanohare/Chemweave/pull/378))
- Canvas: Smart Scheme and Energy Diagram windows are clearer, with step text marks and help behind an info icon. ([#385](https://github.com/nathanohare/Chemweave/pull/385))
- Interface: View ▸ Density offers Compact, Cozy (the new default) and Normal toolbox spacing, changing only the gap between buttons. ([#387](https://github.com/nathanohare/Chemweave/pull/387))
- Canvas: the Guides toolbox takes units in its boxes and has a snapping checkbox; the Drawing Style preview is wider. ([#388](https://github.com/nathanohare/Chemweave/pull/388))
- Interface: the dark theme's mode accent colors are muted so they no longer glow against the grays. ([#389](https://github.com/nathanohare/Chemweave/pull/389))
- Interface: help text in windows moves behind "i" tips, and dialogs are tighter. ([#390](https://github.com/nathanohare/Chemweave/pull/390))
- Canvas: Map Number Format has a shorter preview and standard names. ([#394](https://github.com/nathanohare/Chemweave/pull/394))

### Fixed

- Files: saving Word, PowerPoint and Excel files keeps data other programs put in them, and Chem4Word structures open as editable drawings. ([#304](https://github.com/nathanohare/Chemweave/pull/304))
- Interface: words on accent-colored buttons are readable in every mode and theme, and the Shapes and Icons menu uses the current mode's color. ([#317](https://github.com/nathanohare/Chemweave/pull/317))
- Canvas: Animate Reaction no longer twists a symmetric structure over (propane to acetone). ([#331](https://github.com/nathanohare/Chemweave/pull/331))
- Canvas: Bring to Front and Send to Back work on bonds, and a selected bond no longer shows a dashed box inside it. ([#336](https://github.com/nathanohare/Chemweave/pull/336))
- Document and Spreadsheet: the structure editor no longer shows the last structure edited when opened for another. ([#356](https://github.com/nathanohare/Chemweave/pull/356))
- Canvas: the Newman eye mark's cone now opens toward the bond, with settings for the ring arc and eye style. ([#365](https://github.com/nathanohare/Chemweave/pull/365))
- Knowledge Base: table fixes, including a picture of each group in Hammett Constants. ([#370](https://github.com/nathanohare/Chemweave/pull/370))
- Canvas: Check Figure for Journal fixes no longer leave a figure a hair over or under a limit. ([#375](https://github.com/nathanohare/Chemweave/pull/375))
- Interface: windows no longer open with an info tip already showing. ([#393](https://github.com/nathanohare/Chemweave/pull/393))

### Removed

- Interface: the tool demo clips on a long hover are taken out for now. ([#368](https://github.com/nathanohare/Chemweave/pull/368))
- Settings: the drawing style preset cards and their new presets are taken out for now. ([#369](https://github.com/nathanohare/Chemweave/pull/369))
- Knowledge Base: search of your own PDFs is taken out. ([#370](https://github.com/nathanohare/Chemweave/pull/370))

### Under the hood

- Scripts to build an NMR test set and score shift predictors. ([#361](https://github.com/nathanohare/Chemweave/pull/361))
- Ligand Library pictures are built safely, clearing two code-scanning alerts. ([#379](https://github.com/nathanohare/Chemweave/pull/379))
- NMR prediction scripts moved to their own branch until complete. ([#383](https://github.com/nathanohare/Chemweave/pull/383))
- The Windows desktop build passes its self-test again. ([#399](https://github.com/nathanohare/Chemweave/pull/399))

## 0.1.176 (2026-11-02)

### Fixed

- Canvas: right-clicking an atom or bond selects just that atom or bond, and color menus close without an error. ([#332](https://github.com/nathanohare/Chemweave/pull/332))

## 0.1.175 (2026-11-01)

### Changed

- Canvas: Clean Up Structure untangles cages and bridged ring systems pasted from SMILES into regular fused rings, with layout options. ([#298](https://github.com/nathanohare/Chemweave/pull/298))

## 0.1.174 (2026-11-01)

### Added

- Files: File ▸ Check Figure for Journal checks a drawing, design page or slide against ACS, RSC, Elsevier, Nature or Wiley guidelines and lists what to fix. ([#299](https://github.com/nathanohare/Chemweave/pull/299))

### Changed

- Slides: Rehearse Timings and Record are completed. ([#299](https://github.com/nathanohare/Chemweave/pull/299))

## 0.1.173 (2026-11-01)

### Added

- Canvas: Perspective and 3-D Perspective tools turn a structure as a flat sheet or in its real 3-D shape, keeping each stereocenter, with optional depth shading. ([#295](https://github.com/nathanohare/Chemweave/pull/295))

## 0.1.172 (2026-11-01)

### Added

- Canvas: Insert ▸ Structure from Sequence draws a peptide from one- or three-letter codes, alongside new Haworth sugar and nucleotide templates. ([#297](https://github.com/nathanohare/Chemweave/pull/297))

## 0.1.171 (2026-11-01)

### Added

- Canvas: the right-click menu offers to repeat the last typed atom label, for example Repeat “NHAc” Label. ([#294](https://github.com/nathanohare/Chemweave/pull/294))

## 0.1.170 (2026-11-01)

### Fixed

- Interface: rows in the right-click menu no longer stay highlighted after the mouse moves off them. ([#293](https://github.com/nathanohare/Chemweave/pull/293))

## 0.1.169 (2026-11-01)

### Under the hood

- The Windows signing step now actually signs the app. ([#292](https://github.com/nathanohare/Chemweave/pull/292))

## 0.1.166 (2026-11-01)

### Fixed

- Desktop app: the notice after an unexpected close stays until answered and shows even after a quick restart. ([#291](https://github.com/nathanohare/Chemweave/pull/291))

## 0.1.165 (2026-10-31)

### Added

- 3-D Model: a Best View button turns the model to its clearest view. ([#288](https://github.com/nathanohare/Chemweave/pull/288))

### Fixed

- 3-D Model: Place on Page turns the model slightly so atoms don't land on top of each other. ([#288](https://github.com/nathanohare/Chemweave/pull/288))

## 0.1.164 (2026-10-31)

### Changed

- Canvas: Fill Rings opens the Style panel, and the right-click menu has Show Style Panel. ([#290](https://github.com/nathanohare/Chemweave/pull/290))

## 0.1.163 (2026-10-30)

### Added

- Settings: Settings ▸ Drawing ▸ Ends of bond lines chooses Round, Half round, Slightly round (the new default) or Square. ([#287](https://github.com/nathanohare/Chemweave/pull/287))

### Fixed

- Canvas: exocyclic double bonds join the ring with no gap. ([#287](https://github.com/nathanohare/Chemweave/pull/287))

## 0.1.162 (2026-10-30)

### Fixed

- Canvas: the Structure from Name or SMILES window accepts SMILES and molfiles as well as names. ([#286](https://github.com/nathanohare/Chemweave/pull/286))

## 0.1.161 (2026-10-30)

### Changed

- Canvas: alkyne and allene carbons are drawn linear, and a bond made triple straightens its neighbors (a Settings ▸ General option turns this off). ([#285](https://github.com/nathanohare/Chemweave/pull/285))

## 0.1.160 (2026-10-30)

### Changed

- Interface: more room for work: file tabs move into the menu row, Documents and Spreadsheets show a narrow toolbox rail, and the side panel starts folded. ([#283](https://github.com/nathanohare/Chemweave/pull/283))
- Interface: one accent look for every mode, a teal Canvas, a dark area round the page in dark theme, sharper corners and a quick bar you can customize. ([#283](https://github.com/nathanohare/Chemweave/pull/283))

## 0.1.159 (2026-10-30)

### Added

- Canvas: Chemistry ▸ Look Up ▸ Structure to Name puts an offline IUPAC name under each selected structure, checked by reading it back. ([#284](https://github.com/nathanohare/Chemweave/pull/284))

## 0.1.158 (2026-10-30)

### Changed

- Canvas: after a hotkey edit, the highlight follows the mouse again as soon as it moves. ([#282](https://github.com/nathanohare/Chemweave/pull/282))

## 0.1.157 (2026-10-30)

### Under the hood

- The updater library is updated to clear security alerts. ([#281](https://github.com/nathanohare/Chemweave/pull/281))

## 0.1.156 (2026-10-30)

### Added

- Canvas: the Analysis panel estimates pKa, solubility, critical point, thermochemistry, vapor pressure and Henry's law constant. ([#280](https://github.com/nathanohare/Chemweave/pull/280))
- 3-D Model: a window shows the structure in 3-D to turn and view. ([#280](https://github.com/nathanohare/Chemweave/pull/280))

## 0.1.155 (2026-10-30)

### Added

- Document: one Reference Manager shows the references of every open file, and copies them between files. ([#279](https://github.com/nathanohare/Chemweave/pull/279))
- Slides: presentations keep their own references, and References on Slide puts chosen ones at the foot of a slide. ([#279](https://github.com/nathanohare/Chemweave/pull/279))

## 0.1.154 (2026-10-30)

### Changed

- Interface: the modes are renamed Canvas, Presentation, Spreadsheet and Document, and File ▸ New Drawing is now New Canvas. ([#278](https://github.com/nathanohare/Chemweave/pull/278))

## 0.1.153 (2026-10-30)

### Fixed

- Canvas: pages in use show white edge to edge with the page grid, instead of a box round the drawing. ([#277](https://github.com/nathanohare/Chemweave/pull/277))

## 0.1.152 (2026-10-29)

### Added

- Canvas: Page Edges on the right-click menu fixes or frees a page edge, and pasting past a fixed edge offers to add pages or wrap the structures. ([#276](https://github.com/nathanohare/Chemweave/pull/276))

### Changed

- Canvas: the drawing is shown as a grid of whole pages that grows and shrinks with the drawing, like ChemDraw. ([#276](https://github.com/nathanohare/Chemweave/pull/276))

## 0.1.151 (2026-10-29)

### Added

- Slides: canvas slides, endless slides shown through keyframes with camera moves, exported to PowerPoint and PDF as a slide per keyframe. ([#275](https://github.com/nathanohare/Chemweave/pull/275))
- Slides: show extras for canvas slides: spotlight, detours, a mini-map, compound-number jumps and a keyframe list in Presenter View. ([#275](https://github.com/nathanohare/Chemweave/pull/275))

## 0.1.150 (2026-10-29)

### Fixed

- Canvas: fused ring fills cast one shadow round their outer edge; a Shadow between fused rings checkbox brings back a shadow for each ring. ([#274](https://github.com/nathanohare/Chemweave/pull/274))

## 0.1.149 (2026-10-29)

### Fixed

- Canvas: a hashed wedge's hashes start a step away from the stereocenter, as ChemDraw draws them. ([#273](https://github.com/nathanohare/Chemweave/pull/273))

## 0.1.148 (2026-10-29)

### Changed

- Canvas: a new bond on an alkyne carbon carries straight on instead of zig-zagging. ([#269](https://github.com/nathanohare/Chemweave/pull/269))
- Canvas: a new bond on an alkyne carbon carries straight on instead of zig-zagging. ([#270](https://github.com/nathanohare/Chemweave/pull/270))

## 0.1.147 (2026-10-27)

### Fixed

- Files: security fixes for CDXML reading, notes pages and chart titles, so crafted files can't cause trouble. ([#268](https://github.com/nathanohare/Chemweave/pull/268))

## 0.1.146 (2026-10-27)

### Fixed

- Files: updated PDF and ZIP libraries close security holes, including one where a harmful PDF could run code when opened. ([#267](https://github.com/nathanohare/Chemweave/pull/267))

## 0.1.145 (2026-10-27)

### Added

- Help: the README and Getting Started explain how to install the iPad test version through TestFlight. ([#264](https://github.com/nathanohare/Chemweave/pull/264))

## 0.1.144 (2026-10-27)

### Under the hood

- Two stray files are removed from the repository. ([#263](https://github.com/nathanohare/Chemweave/pull/263))

## 0.1.143 (2026-10-27)

### Under the hood

- The staging branch is retired. ([#262](https://github.com/nathanohare/Chemweave/pull/262))

## 0.1.142 (2026-10-27)

### Fixed

- Canvas: deleting a charge sign removes the atom's charge with it. ([#253](https://github.com/nathanohare/Chemweave/pull/253))
- Document: icons in reopened documents draw at their own size, and a cover page saved in Word is recognized again. ([#258](https://github.com/nathanohare/Chemweave/pull/258))
- Desktop app: a window restored from maximized stays on a screen. ([#259](https://github.com/nathanohare/Chemweave/pull/259))
- Canvas: deleting a charge sign removes the atom's charge with it. ([#260](https://github.com/nathanohare/Chemweave/pull/260))

## 0.1.141 (2026-10-27)

### Fixed

- Word files: figures named in the Selection Pane keep that name in Word, Escape closes the page's right-click menu, and menus follow Interface Size. ([#254](https://github.com/nathanohare/Chemweave/pull/254))
- CDXML: rotated text from older files is turned on save, and ChemDraw's page count is kept. ([#255](https://github.com/nathanohare/Chemweave/pull/255))
- Document: cross-references keep their bookmark after Insert ▸ Cover Page. ([#256](https://github.com/nathanohare/Chemweave/pull/256))

## 0.1.140 (2026-10-26)

### Fixed

- Document: Tab and text fitting in diagrams, the save note, Word themes and scrolling work better. ([#247](https://github.com/nathanohare/Chemweave/pull/247))
- Spreadsheet: pivot field menus show over the Fields window, stray lock files are cleaned up, and interface text is no longer selected by accident. ([#248](https://github.com/nathanohare/Chemweave/pull/248))
- Slides: an equation in a line of a text box can be reached, and PowerPoint themed table styles keep their colors and lines. ([#249](https://github.com/nathanohare/Chemweave/pull/249))
- Slides: guides are saved where PowerPoint 2013 and later keep them, and reused slides keep their placeholders on their template. ([#250](https://github.com/nathanohare/Chemweave/pull/250))
- Interface: menus in short windows, Ctrl+Alt+0 on Windows, resizing the toolbox grid and arranging icons in documents work properly. ([#251](https://github.com/nathanohare/Chemweave/pull/251))

## 0.1.139 (2026-10-26)

### Added

- Spreadsheet: LAMBDA names can be called as dynamic array formulas, with improved PivotTable Fields menus and dragging and a PivotChart range. ([#235](https://github.com/nathanohare/Chemweave/pull/235))
- Spreadsheet: Formula Style ▸ Spot Formulas in Typed Text turns formula spotting on or off for each workbook. ([#236](https://github.com/nathanohare/Chemweave/pull/236))
- Slides: Summary Zoom, video fades and poster frames, Keep Source Formatting, and real elbow connectors. ([#240](https://github.com/nathanohare/Chemweave/pull/240))
- Slides: handout master and guides. ([#241](https://github.com/nathanohare/Chemweave/pull/241))

### Changed

- Interface: the app starts faster, loading Spreadsheet, Document and Slides only when first used. ([#234](https://github.com/nathanohare/Chemweave/pull/234))
- Slides: Compare follows Undo and docks on the right, and original pictures survive a trip through PowerPoint. ([#241](https://github.com/nathanohare/Chemweave/pull/241))

### Fixed

- Slides: videos and sounds on slides play in the desktop app. ([#231](https://github.com/nathanohare/Chemweave/pull/231))
- Spreadsheet: imported text and labels such as Q1 no longer get automatic subscripts, and Save As watches the new file for being open elsewhere. ([#236](https://github.com/nathanohare/Chemweave/pull/236))
- Slides: text typed beside a PowerPoint equation is kept, and double-click opens what's under the pointer. ([#237](https://github.com/nathanohare/Chemweave/pull/237))
- Diagrams: elbow lines are saved as shapes so PowerPoint no longer wipes org-chart slides, and diagram menu items are labeled. ([#238](https://github.com/nathanohare/Chemweave/pull/238))
- Slides: tables restyled in PowerPoint keep PowerPoint's look, the text box stays selected while using the ribbon, and pictures over empty placeholders can be clicked. ([#239](https://github.com/nathanohare/Chemweave/pull/239))
- Document: Escape in a gallery or drop-down only closes it, instead of leaving the table cell you were typing in. ([#242](https://github.com/nathanohare/Chemweave/pull/242))
- Document: the figure editor keeps its own right-click menu, double-click selects a word, and structures copy correctly between Word files. ([#243](https://github.com/nathanohare/Chemweave/pull/243))
- Word files: headings, links and footnote marks in Word 97-2003 .doc files look as they do in Word. ([#244](https://github.com/nathanohare/Chemweave/pull/244))
- Interface: floating boxes, popups and dialogs fit inside the window. ([#245](https://github.com/nathanohare/Chemweave/pull/245))

## 0.1.138 (2026-10-26)

### Fixed

- Document: Quick Parts and Date & Time are back on the Insert tab. ([#233](https://github.com/nathanohare/Chemweave/pull/233))

## 0.1.137 (2026-10-26)

### Changed

- Help: the user guide is read through and brought up to date with the current app. ([#232](https://github.com/nathanohare/Chemweave/pull/232))

## 0.1.136 (2026-10-26)

### Added

- Canvas: Chemistry ▸ Reactions and Schemes ▸ Stoichiometry Table builds a sheet of amounts for the selected step, and the Select button gains a lasso. ([#215](https://github.com/nathanohare/Chemweave/pull/215))
- Interface: a start view, View ▸ Focus View, a light or dark theme choice, a What's New card after updates, and recent files in the web version. ([#215](https://github.com/nathanohare/Chemweave/pull/215))
- Canvas: curved arrows can be drawn through clicked points and reshaped by dragging the line. ([#225](https://github.com/nathanohare/Chemweave/pull/225))
- Canvas: curved arrow shape presets (single, S, U-turn, loop), Reverse, and Smooth and Simplify for the path. ([#226](https://github.com/nathanohare/Chemweave/pull/226))
- Canvas: curved arrows can be drawn freehand, and take a longer way round when neither a curve nor an S gets past. ([#229](https://github.com/nathanohare/Chemweave/pull/229))

### Changed

- Interface: menus are regrouped so each fits in one column, pastes land under the mouse clear of other objects, and settings are backed up automatically. ([#215](https://github.com/nathanohare/Chemweave/pull/215))
- Canvas: curved arrows are paths with smooth joins: add and remove bends, step angles with Shift, set the end gap, with a grab cursor. ([#223](https://github.com/nathanohare/Chemweave/pull/223))
- Print: on Windows, printing goes through the system's print settings. ([#227](https://github.com/nathanohare/Chemweave/pull/227))

### Fixed

- Document: Insert ▸ Link works in footnotes, endnotes, text boxes and table cells. ([#220](https://github.com/nathanohare/Chemweave/pull/220))
- Links added in PowerPoint are kept, and Spreadsheet New Note works on another cell. ([#222](https://github.com/nathanohare/Chemweave/pull/222))
- Desktop app: the app reopens after installing an update, and discarded tabs are no longer offered for recovery. ([#224](https://github.com/nathanohare/Chemweave/pull/224))
- Help: the Error Console buttons (Inspector, Copy, Log Folder) work. ([#228](https://github.com/nathanohare/Chemweave/pull/228))

## 0.1.135 (2026-10-26)

### Added

- Document: a notice when Word lets go of a file. ([#216](https://github.com/nathanohare/Chemweave/pull/216))
- Canvas: drag an atom onto another to join them. ([#217](https://github.com/nathanohare/Chemweave/pull/217))

### Changed

- Files: Import Structures places structures in free space, and the web version says first when an AI model is needed. ([#218](https://github.com/nathanohare/Chemweave/pull/218))

### Fixed

- Spreadsheet: headings are readable in a dark window, and Developer Tools are gathered in one menu. ([#216](https://github.com/nathanohare/Chemweave/pull/216))
- Desktop app: the update installer waits for the app to close. ([#217](https://github.com/nathanohare/Chemweave/pull/217))

## 0.1.134 (2026-10-26)

### Added

- Files: Import Structures from PDF shows each page with the drawings found outlined, and reads only the ones you pick. ([#211](https://github.com/nathanohare/Chemweave/pull/211))
- Spreadsheet: CEILING, FLOOR, LOOKUP, PMT, NPV, FACT and COMBIN, and a warning when an Excel file uses a function the app lacks. ([#211](https://github.com/nathanohare/Chemweave/pull/211))

### Fixed

- Damaged Word, Excel, OpenDocument and RTF files no longer freeze the app, and long sheets, big drawings, posters and large scans are handled much faster. ([#211](https://github.com/nathanohare/Chemweave/pull/211))

## 0.1.133 (2026-10-26)

### Added

- Document: a notice when a OneDrive file is open in Word. ([#205](https://github.com/nathanohare/Chemweave/pull/205))
- Crash handling: errors are caught and kept in a local log, the app says when it closed unexpectedly, and an Error Console and Inspector help track problems down. ([#210](https://github.com/nathanohare/Chemweave/pull/210))

### Changed

- Document: comments show beside their own page in Read Mode and Side to Side. ([#206](https://github.com/nathanohare/Chemweave/pull/206))

### Fixed

- Document: pressing Escape keeps a new comment's text. ([#205](https://github.com/nathanohare/Chemweave/pull/205))
- Interface: fixes to the menu bar and to comments on slides. ([#206](https://github.com/nathanohare/Chemweave/pull/206))
- Canvas: when building from the keyboard, the highlight stays put while the mouse passes by, and Undo puts it back. ([#207](https://github.com/nathanohare/Chemweave/pull/207))

### Under the hood

- The iPad app is built only from the main branch, and outdated check runs are stopped. ([#209](https://github.com/nathanohare/Chemweave/pull/209))

## 0.1.132 (2026-10-26)

### Changed

- Desktop app: the first window fits the screen. ([#201](https://github.com/nathanohare/Chemweave/pull/201))

### Fixed

- Print: wide pages print landscape on Windows printers. ([#198](https://github.com/nathanohare/Chemweave/pull/198))
- CDXML: Design shapes keep their fill in ChemDraw, and the energy diagram's axis title stays turned. ([#199](https://github.com/nathanohare/Chemweave/pull/199))
- CDXML: rotated text, structures in table cells, paper size and text boxes now come through correctly, including files saved back from ChemDraw. ([#200](https://github.com/nathanohare/Chemweave/pull/200))
- Canvas: the tropylium and cyclopentadienide templates are read as ions in analysis instead of giving valence errors. ([#202](https://github.com/nathanohare/Chemweave/pull/202))
- CDXML: a structure in a table cell is saved inside ChemDraw's cell. ([#203](https://github.com/nathanohare/Chemweave/pull/203))

## 0.1.131 (2026-10-25)

### Fixed

- Interface: menus laid out in columns close again when you click away. ([#197](https://github.com/nathanohare/Chemweave/pull/197))

## 0.1.130 (2026-10-25)

### Added

- IPad: write into text boxes with Scribble. ([#195](https://github.com/nathanohare/Chemweave/pull/195))

### Fixed

- IPad: in Safari, Pencil sketch strokes are kept, hand-size letters are read, and menus are easier to use by touch. ([#193](https://github.com/nathanohare/Chemweave/pull/193))

### Under the hood

- One-command speed baselines, benchmarks for each mode, test coverage and strict type checking. ([#191](https://github.com/nathanohare/Chemweave/pull/191))
- IPad builds keep their version and raise only the build number, so testers get each new build sooner. ([#192](https://github.com/nathanohare/Chemweave/pull/192))
- Pen stroke timings in Developer Tools. ([#195](https://github.com/nathanohare/Chemweave/pull/195))

## 0.1.129 (2026-10-25)

### Changed

- Help: the README and Getting Started say the Mac installer is signed and notarized. ([#194](https://github.com/nathanohare/Chemweave/pull/194))

## 0.1.128 (2026-10-25)

### Added

- Slides: the slide list and speaker notes can be resized, and the notes can be hidden. ([#187](https://github.com/nathanohare/Chemweave/pull/187))
- IPad: a privacy policy page is published with the web version for TestFlight and the App Store. ([#190](https://github.com/nathanohare/Chemweave/pull/190))

## 0.1.127 (2026-10-25)

### Added

- Canvas: reagents and formulas typed in text boxes are read as chemistry. ([#188](https://github.com/nathanohare/Chemweave/pull/188))

### Fixed

- Interface: the window buttons and menus stay inside the window. ([#186](https://github.com/nathanohare/Chemweave/pull/186))

## 0.1.126 (2026-10-25)

### Changed

- Settings: AI keys are kept more safely, and opening files is better protected against damaged or harmful files. ([#182](https://github.com/nathanohare/Chemweave/pull/182))
- Web version: AI keys are forgotten when the tab closes unless you choose to remember them. ([#183](https://github.com/nathanohare/Chemweave/pull/183))

### Under the hood

- The iPad app icon has no transparency, so TestFlight accepts the upload. ([#184](https://github.com/nathanohare/Chemweave/pull/184))

## 0.1.125 (2026-10-25)

### Added

- Settings: Settings ▸ AI Model links an AI model of your choice, hosted or local, with your own key. ([#168](https://github.com/nathanohare/Chemweave/pull/168))
- Files: File ▸ Import Structures from Picture and File ▸ Paste Picture as Structure read structures from pictures and hand drawings, with a review screen to check and correct each one. ([#171](https://github.com/nathanohare/Chemweave/pull/171))
- Files: File ▸ Import Structures from PDF finds the drawings on each page and opens them on the review screen with the page they came from. ([#172](https://github.com/nathanohare/Chemweave/pull/172))
- IPad: a test version of the iPad app is built for TestFlight. ([#173](https://github.com/nathanohare/Chemweave/pull/173))
- Spreadsheet: treemap charts with drill-down, and decomposition trees. ([#178](https://github.com/nathanohare/Chemweave/pull/178))
- Diagrams: swimlane flowcharts, Gantt charts and timelines with dates. ([#179](https://github.com/nathanohare/Chemweave/pull/179))

### Removed

- Canvas: the Pen tool for Bézier arrows is taken out for now, to be rebuilt; curved and S-shaped arrows keep their own editing. ([#176](https://github.com/nathanohare/Chemweave/pull/176))

### Under the hood

- The Mac app is signed and notarized once the signing keys are set. ([#173](https://github.com/nathanohare/Chemweave/pull/173))
- The Windows app and installers can be signed with Azure Artifact Signing. ([#174](https://github.com/nathanohare/Chemweave/pull/174))
- IPad builds are uploaded to TestFlight only when that is switched on. ([#175](https://github.com/nathanohare/Chemweave/pull/175))
- The iPad build is fixed, with a clear message when the App Store Connect key is missing. ([#180](https://github.com/nathanohare/Chemweave/pull/180))

## 0.1.123 (2026-10-24)

### Added

- Interface: View ▸ Touch Mode gives bigger menus, ribbons and toolboxes, long press and double taps, and an atom keypad for the atom or bond last drawn. ([#169](https://github.com/nathanohare/Chemweave/pull/169))
- Canvas: the Sketch tool turns pen strokes into bonds, rings and benzene rings, erases with a scribble and reads handwritten atom labels; Pen Always Sketches works with any tool. ([#169](https://github.com/nathanohare/Chemweave/pull/169))

## 0.1.122 (2026-10-24)

### Added

- Canvas: pen and touch: two fingers pan and zoom, a finger pans once a pen has been used, and a long press opens the right-click menu. ([#166](https://github.com/nathanohare/Chemweave/pull/166))

### Changed

- Canvas: wheel scrolling stops at the edge of the drawing. ([#165](https://github.com/nathanohare/Chemweave/pull/165))

## 0.1.121 (2026-10-24)

### Added

- Files: ChemDraw style sheets (.cds) can be opened. ([#162](https://github.com/nathanohare/Chemweave/pull/162))
- Desktop app: View ▸ Interface Size zooms the whole window from 80% to 150%, with Ctrl+Alt+=, Ctrl+Alt+- and Ctrl+Alt+0. ([#163](https://github.com/nathanohare/Chemweave/pull/163))

### Changed

- Interface: the drawing toolbox looks the same in every mode, without the hint line that widened it in Spreadsheet and Document. ([#163](https://github.com/nathanohare/Chemweave/pull/163))

## 0.1.120 (2026-10-24)

### Added

- Diagrams: diagram items can hold chemical structures, and there are four new diagram layouts. ([#153](https://github.com/nathanohare/Chemweave/pull/153))
- Spreadsheet: Sankey charts, and clicking a chart on a dashboard filters the dashboard by what was clicked. ([#155](https://github.com/nathanohare/Chemweave/pull/155))
- Settings: Settings ▸ General ▸ Redraw ChemDraw objects in Word files as they open brings back the old redrawing. ([#157](https://github.com/nathanohare/Chemweave/pull/157))

### Changed

- Canvas: bold bonds and wedges join cleanly, and half arrowheads blend into their line. ([#156](https://github.com/nathanohare/Chemweave/pull/156))
- Word files: ChemDraw objects in a .docx keep their look and are saved back unchanged until you double-click one (or use Edit Drawing) to edit it. ([#157](https://github.com/nathanohare/Chemweave/pull/157))
- Word files: new bonds drawn on a ChemDraw structure from Word match that structure's style. ([#160](https://github.com/nathanohare/Chemweave/pull/160))

### Fixed

- Interface: toolboxes no longer keep empty cells where retired template palettes used to be. ([#158](https://github.com/nathanohare/Chemweave/pull/158))
- CDXML: saving no longer fails on a structure that has a charge sign but no ring circle. ([#159](https://github.com/nathanohare/Chemweave/pull/159))

## 0.1.119 (2026-10-23)

### Under the hood

- The README shows a Diels–Alder mechanism, an energy diagram, navigation and the dark interface, with links to the web version. ([#154](https://github.com/nathanohare/Chemweave/pull/154))

## 0.1.118 (2026-10-23)

### Changed

- Canvas: the 3-D template palettes are trimmed down. ([#151](https://github.com/nathanohare/Chemweave/pull/151))

## 0.1.117 (2026-10-23)

### Added

- Canvas: new ways to find your way around a drawing: a navigator, arrows at the edge pointing to what's off screen, a dot grid, a tint outside the page and Go to Selection. ([#146](https://github.com/nathanohare/Chemweave/pull/146))
- Canvas: a Pen tool draws and edits Bézier arrows. ([#148](https://github.com/nathanohare/Chemweave/pull/148))
- Web version: the browser version is published on GitHub Pages, so it runs without installing anything. ([#149](https://github.com/nathanohare/Chemweave/pull/149))

## 0.1.116 (2026-10-22)

### Changed

- Canvas: drawings are back on an endless canvas, with no page edge shown on screen. ([#144](https://github.com/nathanohare/Chemweave/pull/144))

### Fixed

- Word files: a Word file saved after editing a chart opens as a document, not as a spreadsheet. ([#141](https://github.com/nathanohare/Chemweave/pull/141))
- Files: histogram and box charts are saved with their chart style and color parts, as Office expects. ([#142](https://github.com/nathanohare/Chemweave/pull/142))
- Files: axis titles of histogram and box charts are saved in the form Office expects. ([#143](https://github.com/nathanohare/Chemweave/pull/143))

## 0.1.115 (2026-10-22)

### Changed

- Canvas: faster dragging, opening and saving of big drawings. ([#134](https://github.com/nathanohare/Chemweave/pull/134))
- Spreadsheet: changing the Drawing Style redraws every structure cell as one undo step. ([#136](https://github.com/nathanohare/Chemweave/pull/136))
- Interface: Customize Toolboxes shows each toolbox as a grid, cell by cell. ([#139](https://github.com/nathanohare/Chemweave/pull/139))

### Fixed

- Interface: editing a structure in a document or sheet beside a drawing no longer changes that drawing, and split view works beside a Design. ([#133](https://github.com/nathanohare/Chemweave/pull/133))
- Copy and paste: tables, text and structures paste correctly between Documents, Sheets and Slides, and copied charts and pictures paste as pictures. ([#133](https://github.com/nathanohare/Chemweave/pull/133))
- Slides: Undo and Redo name the step, and a Slide Master drawing-style change restyles existing structures. ([#133](https://github.com/nathanohare/Chemweave/pull/133))
- Files: a tropylium plus shows in ChemDraw, PowerPoint no longer repairs decks with edited pictures, and the Open dialog accepts files open in Word. ([#135](https://github.com/nathanohare/Chemweave/pull/135))
- Canvas: a gray box no longer shows at the top left of the canvas. ([#137](https://github.com/nathanohare/Chemweave/pull/137))
- Interface: folded toolboxes can be opened again, and View ▸ Reset Toolboxes restores the layout. ([#138](https://github.com/nathanohare/Chemweave/pull/138))

## 0.1.114 (2026-10-22)

### Changed

- Interface: faster startup, opening and dragging in big drawings, and AutoSave waits for a pause in typing. ([#131](https://github.com/nathanohare/Chemweave/pull/131))

### Fixed

- Spreadsheet: text with emoji no longer crashes drawing or saving, and CSV files starting with "PK" open. ([#131](https://github.com/nathanohare/Chemweave/pull/131))
- Canvas: changing a bond order in an opened CDXML file updates the hydrogens, and copies keep their tied captions and arrow pins. ([#131](https://github.com/nathanohare/Chemweave/pull/131))

## 0.1.113 (2026-10-22)

### Added

- Canvas: Bicyclic rings palette with named bridged scaffolds (norbornane, camphor, tropane, DABCO) and saturated benzene, pyridine, piperidine and morpholine bioisosteres. ([#128](https://github.com/nathanohare/Chemweave/pull/128))

### Changed

- Canvas: atoms from 3-D templates keep their depth so the bond further back gets the gap where bonds cross, and charge signs can be dragged anywhere, such as inside a ring. ([#128](https://github.com/nathanohare/Chemweave/pull/128))
- Slides: Design and Transitions share one ribbon tab. ([#129](https://github.com/nathanohare/Chemweave/pull/129))

## 0.1.112 (2026-10-22)

### Added

- Document: Insert ▸ Object and Paste as Object, with objects from Word files kept. ([#114](https://github.com/nathanohare/Chemweave/pull/114))
- Slides: motion paths, animation triggers, Animation Painter, header and footer, and slide show setup. ([#115](https://github.com/nathanohare/Chemweave/pull/115))
- Spreadsheet: cell styles, outlines and subtotals, sparklines, page views and themes. ([#116](https://github.com/nathanohare/Chemweave/pull/116))
- Document: Restrict Editing, form fields, an index and a table of authorities. ([#117](https://github.com/nathanohare/Chemweave/pull/117))
- Desktop app: choose Stable or Latest updates; test builds carry a Beta mark. ([#118](https://github.com/nathanohare/Chemweave/pull/118))
- Files: open and save .xls, .xlsm and .ods spreadsheets, and a template gallery. ([#119](https://github.com/nathanohare/Chemweave/pull/119))
- Slides: Compare Presentations, an accessibility checker and alt text. ([#119](https://github.com/nathanohare/Chemweave/pull/119))
- Document: paragraph borders and shading, Sort, date and cross-reference fields, cover pages, Go To and Select. ([#120](https://github.com/nathanohare/Chemweave/pull/120))
- Document: Spelling and Grammar pane, Thesaurus, Word Count and automatic hyphenation. ([#120](https://github.com/nathanohare/Chemweave/pull/120))
- Slides: shape styles and effects, ruler and guides, Outline view, Notes Page and masters. ([#121](https://github.com/nathanohare/Chemweave/pull/121))
- Spreadsheet: Get Data to import and shape outside data, and a Compound data type for cells. ([#122](https://github.com/nathanohare/Chemweave/pull/122))
- Document: headers and footers, markup views, Arrange tools and themes. ([#124](https://github.com/nathanohare/Chemweave/pull/124))
- Files: open and save RTF, ODT and DOC documents. ([#124](https://github.com/nathanohare/Chemweave/pull/124))
- Settings: Customize Toolboxes with phone-style editing, and Import and Export of all settings. ([#125](https://github.com/nathanohare/Chemweave/pull/125))
- Settings: Customize the Ribbon to reorder tabs and groups and add groups of your own. ([#127](https://github.com/nathanohare/Chemweave/pull/127))

### Changed

- Interface: compact window with a tighter ribbon, menu bar and tabs and its own title bar. ([#123](https://github.com/nathanohare/Chemweave/pull/123))

### Fixed

- Interface: icon fixes. ([#123](https://github.com/nathanohare/Chemweave/pull/123))

## 0.1.111 (2026-10-22)

### Added

- Document: Compare and Combine documents, and live Zotero, Mendeley and EndNote citations. ([#101](https://github.com/nathanohare/Chemweave/pull/101))
- Document: Picture Format with corrections, recolor, transparency, Remove Background and crop to shape. ([#102](https://github.com/nathanohare/Chemweave/pull/102))
- Spreadsheet: Page Layout tab with print area, print titles, breaks, headers and footers and Print Preview, plus pictures, shapes and text boxes saved to Excel files. ([#103](https://github.com/nathanohare/Chemweave/pull/103))
- Slides: sections, Slide Sorter, layouts in the slide master, your own themes and any slide size. ([#104](https://github.com/nathanohare/Chemweave/pull/104))
- Document: table styles, borders, cell margins, convert text to table and back, Split Table, and a Navigation pane. ([#105](https://github.com/nathanohare/Chemweave/pull/105))
- Spreadsheet: Find and Replace, Go To Special, Flash Fill, Paste Special, Text to Columns, Remove Duplicates, multi-level sort, Advanced Filter, and Freeze Panes. ([#106](https://github.com/nathanohare/Chemweave/pull/106))
- Document: more text, list and style options, a ruler and page look settings. ([#107](https://github.com/nathanohare/Chemweave/pull/107))
- Slides: rotation, Selection Pane, table styles and text options. ([#108](https://github.com/nathanohare/Chemweave/pull/108))
- Slides: ink, zooms, action buttons, video and audio, emphasis effects and Morph transitions. ([#109](https://github.com/nathanohare/Chemweave/pull/109))
- Spreadsheet: date functions, spilling arrays, LET and LAMBDA, named ranges and Insert Function. ([#110](https://github.com/nathanohare/Chemweave/pull/110))
- Spreadsheet: PivotTables, What-If analysis, Solver and the Analysis ToolPak. ([#111](https://github.com/nathanohare/Chemweave/pull/111))
- Interface: Format Painter in every mode and an Insert Symbol window. ([#112](https://github.com/nathanohare/Chemweave/pull/112))

## 0.1.110 (2026-10-22)

### Added

- Interface: hyperlinks in every mode, saved as Office's own links. ([#99](https://github.com/nathanohare/Chemweave/pull/99))

## 0.1.109 (2026-10-22)

### Added

- Help: a built-in User Guide that works offline, opened at the right section with F1. ([#84](https://github.com/nathanohare/Chemweave/pull/84))
- Document: table cells can be merged down a column, and tables can be placed inside cells. ([#86](https://github.com/nathanohare/Chemweave/pull/86))
- Slides: Hide Slide, copy and paste slides between decks, Reuse Slides, and equations on slides saved as PowerPoint equations. ([#88](https://github.com/nathanohare/Chemweave/pull/88))
- Spreadsheet: Excel lookup, conditional, text and statistics functions such as XLOOKUP, SUMIFS, TEXTJOIN, T.TEST and LINEST. ([#89](https://github.com/nathanohare/Chemweave/pull/89))
- Spreadsheet: combo, histogram, box and whisker, bubble and radar charts. ([#90](https://github.com/nathanohare/Chemweave/pull/90))
- Spreadsheet: cell notes, threaded comments and data validation. ([#91](https://github.com/nathanohare/Chemweave/pull/91))
- Document: footnotes, endnotes and a table of figures. ([#92](https://github.com/nathanohare/Chemweave/pull/92))
- Desktop app: double-click or Open With a file to open it in the app, and choose file types in Settings ▸ File Types. ([#93](https://github.com/nathanohare/Chemweave/pull/93))
- Document: Insert Caption position setting, and italic stereodescriptors and bold compound numbers as you type. ([#94](https://github.com/nathanohare/Chemweave/pull/94))
- Document: sections and line numbers. ([#96](https://github.com/nathanohare/Chemweave/pull/96))
- Desktop app: edit drawings placed in Word, PowerPoint and Excel on Windows. ([#97](https://github.com/nathanohare/Chemweave/pull/97))

### Changed

- Interface: scrolling file tabs with a list of open files, and Undo and Redo name the step they will take back. ([#84](https://github.com/nathanohare/Chemweave/pull/84))
- Settings: one Settings window (Ctrl+,) with all pages and a Find box. ([#87](https://github.com/nathanohare/Chemweave/pull/87))
- Interface: the side panel and ribbon fold to fit small windows. ([#87](https://github.com/nathanohare/Chemweave/pull/87))
- Document: spell check knows about 300 name-reaction names and common synthesis words. ([#94](https://github.com/nathanohare/Chemweave/pull/94))
- Slides: pasted structures fit the slide and use the slides' drawing style; typed reagent names become structures, and formulas work in cells. ([#95](https://github.com/nathanohare/Chemweave/pull/95))

### Fixed

- Desktop app: files open in Word can be opened on Windows, and a new empty Drawing tab no longer shows the previous drawing. ([#85](https://github.com/nathanohare/Chemweave/pull/85))

## 0.1.108 (2026-10-22)

### Added

- Copy and paste: structures travel inside pictures copied to Word and can be edited again, and pictures carry SMILES alt text. ([#68](https://github.com/nathanohare/Chemweave/pull/68))
- Canvas: faster keyboard building of structures, with new keys for Boc, hashed wedges, spiro rings and η-ligands, and ring keys that keep the highlight in a useful place. ([#69](https://github.com/nathanohare/Chemweave/pull/69))
- Interface: full keyboard access to menus, tabs, ribbon, toolbox and side panel (F10, Alt shortcuts, Ctrl+F6), and screen readers announce tools and the selection. ([#72](https://github.com/nathanohare/Chemweave/pull/72))
- Design: icon library of about 7,000 icons, including lab and hazard signs. ([#74](https://github.com/nathanohare/Chemweave/pull/74))
- Document: charts in Document and Slides modes, saved as native Word and PowerPoint charts. ([#75](https://github.com/nathanohare/Chemweave/pull/75))
- Document: Word-style views: Read Mode, Web Layout, Outline, Draft, Side to Side, Split and New Window. ([#76](https://github.com/nathanohare/Chemweave/pull/76))
- Canvas: Format ▸ Group and Ungroup, Link Text to Structure, and Bring to Front and Send to Back. ([#77](https://github.com/nathanohare/Chemweave/pull/77))
- Canvas: structures can sit inside table cells, and two-row schemes read as one scheme. ([#78](https://github.com/nathanohare/Chemweave/pull/78))
- Document: SmartArt-style diagrams in Documents and Slides. ([#79](https://github.com/nathanohare/Chemweave/pull/79))
- Canvas: File ▸ Page Setup with page sizes and orientation, a zoom box in the status bar, and a welcome card on first launch. ([#80](https://github.com/nathanohare/Chemweave/pull/80))
- Files: picture export to TIFF, EMF and EPS, and PDFs with embedded, searchable fonts. ([#80](https://github.com/nathanohare/Chemweave/pull/80))
- Canvas: Flip Keeping Configuration commands and Chemistry ▸ Orient Like First. ([#82](https://github.com/nathanohare/Chemweave/pull/82))

### Changed

- Interface: the same menu bar in every mode, with Chemistry and Format menus that have submenus, better command search, and Help ▸ About. ([#70](https://github.com/nathanohare/Chemweave/pull/70))
- Interface: clearer tool icons, transition-state and single brackets in the toolbox, core tools always in view, and new toolboxes opening clear of the others. ([#71](https://github.com/nathanohare/Chemweave/pull/71))
- Canvas: Undo and Redo select what they changed, and the text formatting bar docks along the top so it no longer covers structures. ([#77](https://github.com/nathanohare/Chemweave/pull/77))
- Canvas: smarter alignment guides, a live preview in the Energy Diagram window, curved arrows that route round other objects, and compound numbers that line up in rows. ([#78](https://github.com/nathanohare/Chemweave/pull/78))
- Canvas: Thieme, Wiley and Elsevier drawing styles follow the journals' published settings. ([#80](https://github.com/nathanohare/Chemweave/pull/80))
- Canvas: atom labels are typed in a box on the atom that shows subscripts and charges as you type, with hand-set superscripts and raised R-group numbers. ([#81](https://github.com/nathanohare/Chemweave/pull/81))
- Canvas: the Analysis panel handles R groups, the side panel no longer jumps, and Name to Structure errors show where the name could not be read. ([#82](https://github.com/nathanohare/Chemweave/pull/82))

### Fixed

- Canvas: new bonds never point into a ring, Esc keeps a typed label, and Copy as SMILES explains valence problems. ([#69](https://github.com/nathanohare/Chemweave/pull/69))
- Files: videos in saved decks play in PowerPoint, and comment times in Word and PowerPoint files are correct. ([#73](https://github.com/nathanohare/Chemweave/pull/73))

## 0.1.107 (2026-10-22)

### Added

- Files: AutoSave, crash recovery, Version History and checks for files in shared folders. ([#66](https://github.com/nathanohare/Chemweave/pull/66))

## 0.1.106 (2026-10-22)

### Added

- Slides: Format Background with solid color, gradient, picture or pattern fills. ([#67](https://github.com/nathanohare/Chemweave/pull/67))

## 0.1.105 (2026-10-22)

### Added

- Canvas: metallocene templates for sandwich, bent, ansa and half-sandwich complexes. ([#64](https://github.com/nathanohare/Chemweave/pull/64))

## 0.1.104 (2026-10-22)

### Added

- Canvas: S-shaped mechanism arrows, smarter snapping, and arrows that stay attached to structures when they move. ([#65](https://github.com/nathanohare/Chemweave/pull/65))

## 0.1.103 (2026-10-20)

### Added

- Canvas: isotope patterns for every stable element, including the transition metals. ([#62](https://github.com/nathanohare/Chemweave/pull/62))

## 0.1.102 (2026-10-20)

### Added

- Slides: reaction animations with 3-D turns, MP4 export and animation clips on slides. ([#63](https://github.com/nathanohare/Chemweave/pull/63))

## 0.1.101 (2026-10-20)

### Added

- Slides: highlight effects and looks, and animated highlights on slides. ([#61](https://github.com/nathanohare/Chemweave/pull/61))

## 0.1.100 (2026-10-20)

### Added

- Canvas: electron counting for metal complexes in the Analysis panel. ([#59](https://github.com/nathanohare/Chemweave/pull/59))

## 0.1.99 (2026-10-20)

### Added

- Canvas: conformer templates in textbook perspectives. ([#60](https://github.com/nathanohare/Chemweave/pull/60))

## 0.1.98 (2026-10-20)

### Added

- Canvas: catalytic cycles, energy diagrams, partial bonds and transition-state brackets. ([#56](https://github.com/nathanohare/Chemweave/pull/56))

## 0.1.97 (2026-10-20)

### Under the hood

- README shows metal complex and lone pair animations and see-through ring fills. ([#58](https://github.com/nathanohare/Chemweave/pull/58))

## 0.1.96 (2026-10-20)

### Under the hood

- Only the highest version number can be marked as the latest release. ([#57](https://github.com/nathanohare/Chemweave/pull/57))

## 0.1.95 (2026-10-20)

### Changed

- Canvas: highlights run straight along bonds and center on double bonds. ([#55](https://github.com/nathanohare/Chemweave/pull/55))

## 0.1.94 (2026-10-20)

### Added

- Canvas: Scheme ▸ Animate Reaction animates one structure turning into the next. ([#54](https://github.com/nathanohare/Chemweave/pull/54))

## 0.1.93 (2026-10-20)

### Added

- Canvas: hapto bonds, metal-aware valence and chemistry, and metal complex and ligand templates. ([#53](https://github.com/nathanohare/Chemweave/pull/53))

## 0.1.92 (2026-10-20)

### Added

- Canvas: conformer template palettes and ring fusing that respects 3-D shape. ([#52](https://github.com/nathanohare/Chemweave/pull/52))

## 0.1.91 (2026-10-20)

### Changed

- Canvas: charges keep clear of bonds, and lone pairs can be aimed by dragging them round the atom. ([#51](https://github.com/nathanohare/Chemweave/pull/51))

## 0.1.90 (2026-10-20)

### Changed

- Canvas: ring fill patterns are see-through, fills can have drop shadows, swatches show the real fill, and copies keep their fills. ([#50](https://github.com/nathanohare/Chemweave/pull/50))

## 0.1.89 (2026-10-20)

### Changed

- Canvas: highlight outlines are smooth. ([#48](https://github.com/nathanohare/Chemweave/pull/48))

## 0.1.88 (2026-10-20)

### Fixed

- Canvas: the drawing no longer flickers when selecting and deselecting. ([#47](https://github.com/nathanohare/Chemweave/pull/47))

## 0.1.87 (2026-10-18)

### Added

- Desktop app: a portable Windows copy that runs without installing. ([#44](https://github.com/nathanohare/Chemweave/pull/44))

### Fixed

- Desktop app: new releases publish again after the portable-copy change. ([#46](https://github.com/nathanohare/Chemweave/pull/46))

### Under the hood

- README rewritten as a showcase with new screenshots and animations. ([#45](https://github.com/nathanohare/Chemweave/pull/45))

## 0.1.84 (2026-10-17)

### Added

- Document: comments in Documents and Slides. ([#43](https://github.com/nathanohare/Chemweave/pull/43))

## 0.1.83 (2026-10-15)

### Added

- Canvas: reagent text on reaction arrows and a Scheme Settings window. ([#42](https://github.com/nathanohare/Chemweave/pull/42))

### Fixed

- Canvas: Drawing Style fonts are applied to the drawing. ([#42](https://github.com/nathanohare/Chemweave/pull/42))

## 0.1.82 (2026-10-15)

### Added

- Document: in-line structures and pictures can be dragged to another place in the text. ([#41](https://github.com/nathanohare/Chemweave/pull/41))

### Changed

- Interface: the side panel is a toolbox in every mode, folds and reopens reliably, and remembers its state per mode. ([#41](https://github.com/nathanohare/Chemweave/pull/41))

## 0.1.81 (2026-10-15)

### Fixed

- Canvas: rings added to the end of a chain point the right way. ([#40](https://github.com/nathanohare/Chemweave/pull/40))

## 0.1.80 (2026-10-15)

### Added

- Slides: Home tab Font and Paragraph groups, and Insert ▸ Shapes in Slides and Documents. ([#38](https://github.com/nathanohare/Chemweave/pull/38))

### Changed

- Canvas: mechanism arrows start from lone pairs, pick a clear side and snap to atoms and bonds; Scheme ▸ Clean Up Arrow tidies them. ([#38](https://github.com/nathanohare/Chemweave/pull/38))
- Interface: each toolbox has its own lock, and the side panel remembers folded or open for each mode. ([#38](https://github.com/nathanohare/Chemweave/pull/38))

### Under the hood

- README documentation. ([#39](https://github.com/nathanohare/Chemweave/pull/39))

## 0.1.79 (2026-10-15)

### Added

- Interface: drawing toolbox beside Word-style documents and Excel-style sheets, Ctrl+drag to copy, and pointers that show what a click will do. ([#35](https://github.com/nathanohare/Chemweave/pull/35))

### Changed

- Canvas: better contrast on the dark page. ([#35](https://github.com/nathanohare/Chemweave/pull/35))

## 0.1.78 (2026-10-14)

### Changed

- Interface: faster sheets, isotope patterns, typing in long documents, dragging in drawings and switching slides; editing one cell recalculates only what depends on it. ([#34](https://github.com/nathanohare/Chemweave/pull/34))

## 0.1.77 (2026-10-14)

### Fixed

- Canvas: formulas and m/z for charged ions and labels such as C(O)Me, CHCl₂ and NMe₃⁺ are correct, and undo during a drag no longer leaves atoms without bonds. ([#33](https://github.com/nathanohare/Chemweave/pull/33))
- Spreadsheet: cut and paste keeps formulas working, and newer functions open in Excel without #NAME? errors. ([#33](https://github.com/nathanohare/Chemweave/pull/33))
- Document: Track Changes records replacements, autocorrect and table cells, and a picture repeated on many slides is saved once. ([#33](https://github.com/nathanohare/Chemweave/pull/33))

## 0.1.76 (2026-10-14)

### Added

- Spreadsheet: isotope pattern table and mass spectrum chart. ([#32](https://github.com/nathanohare/Chemweave/pull/32))

## 0.1.75 (2026-10-14)

### Added

- Interface: recent files, command search, printing and presenter view. ([#29](https://github.com/nathanohare/Chemweave/pull/29))
- Desktop app: installers for macOS and Linux. ([#29](https://github.com/nathanohare/Chemweave/pull/29))

## 0.1.73 (2026-10-14)

### Added

- Interface: workspaces save and reopen all your open tabs together. ([#28](https://github.com/nathanohare/Chemweave/pull/28))

## 0.1.72 (2026-10-14)

### Added

- Canvas: first working drawing prototype with ChemDraw-style tools and hotkeys, CDXML opening, and formula, exact mass, MW, adduct ions and R/S labels for the selected structure. ([#1](https://github.com/nathanohare/Chemweave/pull/1))
- Desktop app: runs as a Windows desktop app, with a web version for Chrome and Edge. ([#1](https://github.com/nathanohare/Chemweave/pull/1))
- Files: save drawings as CDXML that keeps everything from the original file, plus New, Open, Save As, Export Molfile and an Edit menu with Undo, Redo, Cut, Copy and Paste. ([#2](https://github.com/nathanohare/Chemweave/pull/2))
- Copy and paste: structures copy into ChemDraw as structures and into Word or PowerPoint as sharp vector pictures; paste accepts ChemDraw structures, SMILES or a molfile. ([#2](https://github.com/nathanohare/Chemweave/pull/2))
- Canvas: reaction, equilibrium, retrosynthetic and curved arrows, boxes, brackets and shapes, a Style panel, align, flip and rotate commands, and rich-text captions. ([#3](https://github.com/nathanohare/Chemweave/pull/3))
- Canvas: ring, heterocycle, amino acid and sugar templates, and Clean Up Structure for even bond lengths and angles. ([#3](https://github.com/nathanohare/Chemweave/pull/3))
- Canvas: live structure warnings for valence, unreadable labels and overlapping atoms, and live R/S and E/Z labels. ([#4](https://github.com/nathanohare/Chemweave/pull/4))
- Canvas: Name to Structure turns a typed or selected chemical name into a drawing, working offline. ([#4](https://github.com/nathanohare/Chemweave/pull/4))
- Settings: every hotkey can be changed, exported and imported, with ChemDraw's keys as the defaults. ([#4](https://github.com/nathanohare/Chemweave/pull/4))
- Canvas: wrapping text boxes with bullets, numbering, alignment and spacing, and chemistry formatting as you type (CH₂Cl₂, ¹H NMR, °C). ([#5](https://github.com/nathanohare/Chemweave/pull/5))
- Canvas: spell check that knows chemistry words, with suggestions and fixes for formatting slips. ([#5](https://github.com/nathanohare/Chemweave/pull/5))
- Copy and paste: formatted text copies to and pastes from Word with bold, italic, subscripts, colors and lists kept. ([#5](https://github.com/nathanohare/Chemweave/pull/5))
- Slides: a Slides mode for building presentations with structures on slides. ([#6](https://github.com/nathanohare/Chemweave/pull/6))
- Spreadsheet: a Sheet mode with tables for working with compound data. ([#7](https://github.com/nathanohare/Chemweave/pull/7))
- Document: a Document mode for writing text with structures in it. ([#8](https://github.com/nathanohare/Chemweave/pull/8))
- Canvas: Scheme menu reads reaction steps, cleans up reactions, arranges whole schemes as lines, rows, snakes, cycles or trees, and numbers compounds. ([#9](https://github.com/nathanohare/Chemweave/pull/9))
- Canvas: snapping mechanism arrows, lone pairs and radicals, aromatic circles, dative and quadruple bonds, a periodic table, color fills, and your own templates and nicknames. ([#9](https://github.com/nathanohare/Chemweave/pull/9))
- Spreadsheet: unit formats for reaction conditions. ([#10](https://github.com/nathanohare/Chemweave/pull/10))
- Canvas: Analysis panel with ion masses, isotope pattern, elemental analysis, estimated properties and ready-to-paste HRMS text, plus fragment, stereo group, polymer bracket and R-group table tools. ([#11](https://github.com/nathanohare/Chemweave/pull/11))
- Document: reference manager with DOI lookup, BibTeX and RIS import, and journal-style bibliographies. ([#11](https://github.com/nathanohare/Chemweave/pull/11))
- Interface: View ▸ Split View puts a drawing beside a document, sheet or slides. ([#11](https://github.com/nathanohare/Chemweave/pull/11))
- Document: bibliographies in ten journal styles, with every detail of a style changeable. ([#12](https://github.com/nathanohare/Chemweave/pull/12))
- Interface: scroll bars on the drawing, tabs reorder by dragging, and Show R/S in the View menu. ([#13](https://github.com/nathanohare/Chemweave/pull/13))
- Design: a Design mode for graphics, posters and flowcharts. ([#14](https://github.com/nathanohare/Chemweave/pull/14))
- Canvas: right-click menu, Add Frame with padding that fits its contents, Show Terminal Methyls, and highlights, ring fills and hatched, stippled or gradient fills. ([#15](https://github.com/nathanohare/Chemweave/pull/15))
- Interface: custom color palettes shared by every mode, and extra toolboxes that float or dock. ([#15](https://github.com/nathanohare/Chemweave/pull/15))
- Canvas: ID labels, captions and formula or mass descriptors stay tied to their structure, and Number Compounds offers more numbering styles. ([#16](https://github.com/nathanohare/Chemweave/pull/16))
- Slides: an I-beam pointer over text boxes and a Lock Structures button. ([#17](https://github.com/nathanohare/Chemweave/pull/17))
- Spreadsheet: dashboards, charts with fitted lines, and conditional formatting. ([#18](https://github.com/nathanohare/Chemweave/pull/18))
- Canvas: tooltips on group labels show what OTBS, Boc or CO₂Me stands for. ([#19](https://github.com/nathanohare/Chemweave/pull/19))
- Canvas: axial chirality labels (Ra/Sa or P/M) for biaryls, allenes and alkylidenecycloalkanes. ([#20](https://github.com/nathanohare/Chemweave/pull/20))
- Canvas: drawing styles with journal presets, your own styles and defaults, and a dark page. ([#21](https://github.com/nathanohare/Chemweave/pull/21))
- Interface: free fonts in every font box, embedded when saving Office files, and alignment guides while dragging. ([#22](https://github.com/nathanohare/Chemweave/pull/22))
- Document: Layout tab, highlighter, text boxes, text wrapping, columns and Word-style tables. ([#24](https://github.com/nathanohare/Chemweave/pull/24))
- Desktop app: checks for updates and installs new releases; the program is now licensed under GPL version 3. ([#27](https://github.com/nathanohare/Chemweave/pull/27))

### Changed

- Canvas: highlights can be round, diamond or square with shadows or soft edges, and toolboxes and the side panel can be locked and folded. ([#16](https://github.com/nathanohare/Chemweave/pull/16))

### Fixed

- Interface: toolboxes no longer cover menus, and ring fills can be edited inside frames. ([#16](https://github.com/nathanohare/Chemweave/pull/16))
- Interface: font and size drop-downs show a full list; each kind of tab has its own icon, and ribbon buttons show icons. ([#17](https://github.com/nathanohare/Chemweave/pull/17))
- Interface: a stray box no longer appears, and the Slides ribbon is shorter. ([#27](https://github.com/nathanohare/Chemweave/pull/27))
