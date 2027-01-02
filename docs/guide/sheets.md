# Spreadsheet (Tables, Charts, and Dashboards)

This page covers Spreadsheet mode: cells and formulas, structures in cells, the chemistry functions, formatting, charts and isotope patterns, dashboards, and saving for Excel.

![A spreadsheet with structures and property columns](../images/sheet.png)

## Starting a spreadsheet

Click **+** at the end of the tab strip and pick **Spreadsheet (Tables, Charts, and Dashboards)**, or choose **File ▸ New ▸ Blank spreadsheet**. While a spreadsheet is showing, Ctrl+N starts another one.

**File ▸ New ▸ Blank spreadsheet** opens a blank workbook with a window of templates over it; click outside the window to keep the blank workbook, or pick one: **Reactions** (reaction table with the best entry found for you, substrate scope table, 24- and 96-well screening plates shaded by yield, kinetics time course with a chart, k and half-life), **Reagents and stock** (reagent sheet with the percent yield calculated, chemical inventory, stock solution calculator, gas cylinder and solvent still log), **Analysis** (HPLC/GC calibration curve, ee and er from HPLC peak areas, NMR yield with an internal standard, organolithium titration) and **Lab management** (order tracker, instrument booking, group duties schedule). Turn the window off with the checkbox at its bottom, or in **Edit ▸ Settings ▸ General ▸ Show templates when creating new spreadsheets**.

Spreadsheets open from .xlsx, .xlsm, .xls and .ods files as well as text and SD files; see [File types](files-and-sharing.md#file-types).

The ribbon has **Home**, **Insert**, **Page Layout**, **Formulas**, **Data**, **Review** and **View** tabs. **Table Design**, **Chart**, **PivotTable**, **Sparkline** and **Dashboard** tabs appear when you click in a table, a chart, a PivotTable, a sparkline or a dashboard. The **Spreadsheet** submenus of the **Edit**, **View**, **Insert** and **Format** menus hold many of the same commands.

## Working with cells

Cells work as in Excel:

- Type, then Enter or Tab. Enter moves down; **Edit ▸ Settings ▸ Documents, Sheets and Export** can make it move right, up, left or not at all. F2 or a double-click edits a cell. The arrow keys, Ctrl+arrow, Ctrl+Z and Ctrl+Y work as you expect.
- Drag column and row borders to resize them. One dragged shut (or given a size of 0) is hidden: select across it and choose **Show Hidden Columns** or **Show Hidden Rows** (Ctrl+Shift+0, Ctrl+Shift+9) to have it back at its size. The worksheet tabs at the bottom switch sheets; Shift+F11 adds one.
- Drag the small square at the corner of the selection to fill. Compound numbers count on: drag **2a** down for 2b, 2c…, or **S1** for S2, S3. Hold Ctrl while dragging to copy instead. Ctrl+D and Ctrl+R fill down and right.
- **Home** tab ▸ **Insert** and **Delete** add or remove rows, columns and worksheets.
- **Find…** (Ctrl+F) searches the text in cells.

## The chemistry toolbox

The drawing toolbox shows on the left in Spreadsheet mode too. Pick a drawing tool there and the selected cell's structure opens for editing with that tool; if the cell is empty, a new drawing starts for it. Press **Apply** above the drawing to put the structure in the cell.

When the pointer turns into a pointing hand over a cell, that cell holds a structure you can open: double-click it to change the drawing.

## Structures in cells

- **Draw one:** select a cell and click **Home** tab ▸ **Structure** (or **Insert ▸ Structure in Cell**). The drawing tools open in a 6 × 4 in drawing area over the sheet (**Enlarge** makes it 9 × 6 in, then the whole window, then back); draw, press **Apply** (or Ctrl+Enter), and the structure sits in the cell. **Cancel**, or Esc with nothing selected, leaves the cell as it was.
- **From names or SMILES:** type a column of names or SMILES, select them and click **From Name** (Ctrl+Shift+N). Each one is drawn in a new column beside it.
- **Paste:** copy a structure from a canvas tab, or from ChemDraw (Windows app), and paste it into a cell.
- **Labels already used:** if the structure has a compound label that a different compound in the workbook already has, you are asked before it goes in. Check **Don't ask again for this spreadsheet** to stop that for the file, or turn it off for all spreadsheets in **Edit ▸ Settings ▸ Structure Drawing** under **Pasting and inserting**.

### Property columns

Click in your table and choose **Home** tab ▸ **Properties** (or **Insert ▸ Property Columns…**). Check the columns you want:

Formula, MW, Exact mass, HRMS m/z, cLogP, TPSA, H-bond donors, H-bond acceptors, Rotatable bonds, logS, pKa, pKaH, bp (est.), mp (est.), SMILES, InChIKey and **Duplicate of**. The last five before SMILES are estimates from the structure, not measured values.

Each column fills itself in for every row and updates when you change a structure. **Duplicate of** names the first other row with the same compound (same InChIKey), so a compound entered twice shows immediately. Two drawings that show different isomers an InChIKey has no sign for are not the same compound: cisplatin and transplatin, *fac* and *mer*, or the two enantiomers of an allene or a hindered biaryl.

Any calculated value can be typed over, for example with a measured mass. The cell is marked as typed over, and **Reset to Calculated** puts the calculated value back.

### Reagent tables

**Home** tab ▸ **Reagent Table** (or **Insert ▸ Tables ▸ New Reagent Table**) adds a worksheet set up for a reaction. Type the limiting reagent's mmol, then for each reagent draw its structure (or type its SMILES or name into the **Structure** column, and it is drawn there) and its equivalents. MW, mmol and mass (mg) work themselves out; type a density (g/mL) or a concentration (M) and the volume (µL) appears. Any number can be typed over, for example the MW of a salt or hydrate, and the rest of the row follows.

## Formulas

Type `=` to start a formula. References with `$`, references to other sheets and **Σ AutoSum** (Alt+=) work as in Excel.

Common functions include `SUM`, `AVERAGE`, `MIN`, `MAX`, `MEDIAN`, `STDEV`, `COUNT`, `COUNTA`, `ROUND`, `IF`, `IFERROR`, `AND`, `OR`, `CONCATENATE`, `LN`, `LOG10`, `EXP`, `SQRT`, and the line-fit functions `SLOPE`, `INTERCEPT`, `RSQ`, `STEYX` and `FORECAST`. These Excel functions work too, with the same results as Excel:

- **Looking things up:** `VLOOKUP`, `HLOOKUP`, `XLOOKUP`, `INDEX`, `MATCH`, `XMATCH`, `CHOOSE`, `OFFSET`, `INDIRECT`, `ROWS`, `COLUMNS`.
- **Conditions:** `SUMIF`, `SUMIFS`, `COUNTIF`, `COUNTIFS`, `AVERAGEIF`, `AVERAGEIFS`, `MAXIFS`, `MINIFS`, `IFS`, `SWITCH`, `IFNA`. Conditions are written as in Excel: `">5"`, `"<>done"`, `"Pd*"` (`*` and `?` are wildcards; `~*` is a real star).
- **Text:** `LEFT`, `RIGHT`, `MID`, `FIND`, `SEARCH`, `SUBSTITUTE`, `REPLACE`, `TEXT`, `VALUE`, `CONCAT`, `TEXTJOIN`, `TEXTSPLIT`.
- **Statistics:** `STDEV.S`, `STDEV.P`, `VAR.S`, `VAR.P` (and the older `VAR`, `VARP`, `STDEVP`), `T.TEST`, `T.INV`, `T.INV.2T`, `T.DIST` (with `.2T` and `.RT`), `CONFIDENCE.NORM`, `CONFIDENCE.T`, `NORM.DIST`, `NORM.INV`, `NORM.S.DIST`, `NORM.S.INV`, `LINEST`, `LOGEST`, `PERCENTILE` (`.INC`, `.EXC`), `QUARTILE` (`.INC`, `.EXC`), `RANK` (`.EQ`, `.AVG`), `LARGE`, `SMALL`.
- **Dates and times:** `TODAY`, `NOW`, `DATE`, `TIME`, `YEAR`, `MONTH`, `DAY`, `HOUR`, `MINUTE`, `SECOND`, `WEEKDAY`, `WEEKNUM`, `ISOWEEKNUM`, `DATEDIF`, `DAYS`, `EDATE`, `EOMONTH`, `NETWORKDAYS`, `WORKDAY` (and their `.INTL` forms), `DATEVALUE`, `TIMEVALUE`. Dates are numbered as in Excel, so they copy both ways. Typing `2026-10-22`, `10/22/2026`, `22-Oct-26` or `13:30` makes a date or time, and the column widens to show it.

### Arrays that spill

A formula that gives several results fills the cells below and to the right of it, as in Excel 365: `=SORT(A2:B20, 2, -1)`, `=FILTER(A2:C40, C2:C40>80)`, `=UNIQUE(B2:B40)`, `=SEQUENCE(10)`, and `VSTACK`, `HSTACK`, `TAKE`, `DROP`, `CHOOSEROWS`, `CHOOSECOLS`, `TOCOL`, `TOROW`, `SORTBY` and `TRANSPOSE`. `LINEST`, `LOGEST` and `TEXTSPLIT` spill their whole result too. A blue outline shows the spilled cells when one is selected; the formula is typed in its first cell only. When something is in the way the formula shows `#SPILL!` until the cells are cleared. `A2#` refers to everything spilled from A2, and `@` takes one value where a block would spill. The arrays of a workbook fill at most six whole columns together; one past that shows `#SPILL!`. An array over a fixed block of cells, as older Excel files have them, is filled only while all arrays together stay within four million cells.

`LET` names parts of a formula (`=LET(n, B2/MW(A2), n*1000)`), and `LAMBDA` makes a function of your own. Give a LAMBDA a name in the Name Manager (for example `Mmol` for `=LAMBDA(mg, mw, mg/mw)`) and use it like any function: `=Mmol(C2, D2)`. `MAP`, `REDUCE`, `SCAN`, `BYROW`, `BYCOL` and `MAKEARRAY` take a LAMBDA too.

Not every Excel function is available; one that isn't shows an error in its cell.

### Insert Function and the Formulas tab

**Formulas** tab ▸ **Insert Function** (or the **fx** button by the formula bar, or Shift+F3) finds a function by name or by what it does ("working days", "molar mass"). Pick one to get a box for each of its arguments, with a line of help for the one you are in, what each argument evaluates to, and the formula's result before you press OK. On a cell that already holds one function, fx opens its arguments to change them. The Function Library buttons list the functions by category.

### Names

A name stands for cells, a number or a formula, so `=SUM(Yields)` can replace `=SUM($C$2:$C$40)`.

- **Define Name** names the selected cells (it suggests the column's heading). Typing a new name in the name box, left of the formula bar, does the same; typing an existing name there goes to its cells.
- **Create from Selection** names each column (or row) of the selection by its heading.
- **Name Manager** (Ctrl+F3) lists the names with their values, and adds, changes or deletes them. A name belongs to the workbook or to one sheet. Renaming one changes the formulas that use it. As in Excel, `$` in what a name refers to keeps the same cells in every formula; without it the cells depend on the cell using the name, counted from the active cell (`=Sheet1!A1`, defined with B1 active, is the cell to the left).
- **Use in Formula** (or F3 while typing) puts a name into the formula.

Names, spilling formulas and LAMBDAs are saved in .xlsx files the way Excel saves them, and read back from Excel's files.

### Chemistry functions

The first argument is a cell holding a structure, or SMILES in quotes.

| Function | Gives |
|---|---|
| `=FORMULA(B2)` | Molecular formula (Hill order) |
| `=MW(B2)` | Molecular weight, g/mol |
| `=EXACTMASS(B2)` | Monoisotopic mass |
| `=HRMS(B2,"[M+Na]+")` | m/z of an ion ([M+H]+ if you give none) |
| `=CLOGP(B2)`, `=TPSA(B2)` | cLogP (#N/A for a lone ion or a structure of more than one molecule or ion) and TPSA |
| `=HBD(B2)`, `=HBA(B2)`, `=ROTB(B2)` | H-bond donors, acceptors, rotatable bonds |
| `=LOGS(B2)` | Estimated water solubility, log mol/L (Delaney ESOL) |
| `=PKA(B2)`, `=PKAH(B2)` | Estimated pKa of the most acidic proton, and of the conjugate acid of the most basic atom (Perrin–Dempsey–Serjeant rules). #N/A for a compound whose only acids are weak C–H or N–H ones (acetone), which the Analysis panel lists as ranges |
| `=BP(B2)`, `=MP(B2)` | Estimated boiling and melting points, °C (Joback–Reid) |
| `=SMILES(B2)`, `=INCHIKEY(B2)` | Canonical SMILES, standard InChIKey |
| `=DUPLICATE(B2,B:B)` | Another row with the same compound, or blank |
| `=ISOMZ(B2,"[M+H]+",2)` | m/z of the M+2 peak of that ion |
| `=ISOABUND(B2,"[M+H]+",2)` | Height of that peak, as % of the tallest |
| `=ISOION(B2,"[M+H]+")` | The ion those two use: the one given, or a charged compound's own, such as `[M]2-` |
| `=SIGMA("NO2","para")` | Hammett substituent constant of a group (0.78 here) |
| `=HAMMETT(B2,"sigma","wavy")` | Hammett constants of the groups on a drawn aryl ring, added up (Σσ) |
| `=FIELDVALUE(A2,"Density")` | A field of a compound cell's card (see [The Compound data type](#the-compound-data-type)) |

For `ISOMZ`, `ISOABUND` and `ISOION`, the compound can also be a formula in quotes (`"C9H8O4"`). The last number of the first two is the peak: 0 for M, 1 for M+1 and so on. Past the last peak they give a blank. A charged structure is its own ion, whatever adduct you give.

You can combine them as usual: `=1000*D2/MW(B2)` turns mg into mmol.

`SIGMA(group, position)` gives a Hammett substituent constant (Hansch, Leo and Taft, *Chem. Rev.* 1991, 91, 165): `=SIGMA("NO2","para")` is 0.78. Positions are `"para"`, `"meta"` and `"para-"` (σp⁻, for a lone pair or negative charge the group takes through the ring, as in phenol and anilinium acidities). Groups are written as formulas or abbreviations: NO2, CN, CF3, Cl, Br, OMe, NMe2, CO2Me, Me, H, and any other group of the Knowledge Base's Hammett table by its name there (i-C3H7, CHF2, OCH=CH2). A group whose σp⁻ was never measured, such as NHMe, gives #N/A for `"para-"`, as `HAMMETT` does.

`HAMMETT(structure, quantity, reference)` reads the groups off a drawn structure instead. The reference is the position they are counted from: `"wavy"` for a wavy bond on the ring carbon, `"star"`, `"bead"` for a polymer bead, or a diamond's number. The quantity is `"sigma"` (σm for meta groups, σp for para), `"sm"`, `"sp"`, `"sp+"`, `"sp-"`, `"F"`, `"R"` or `"group"`. Several groups add up. Ortho groups give #N/A, since Hammett σ has no ortho values, unless you add `"ortho=sp"`.

`LOGS`, `PKA`, `PKAH`, `BP` and `MP` are estimates from the structure alone, for a first look. `CLOGP`, `LOGS`, `BP` and `MP` add up the atoms or groups of one compound, so they give #N/A for a structure of more than one molecule or ion (a salt drawn as its ions, or with a bond from Na, K or another alkali or alkaline earth metal to O, N, S or a halogen, or a mixture); `CLOGP` and `LOGS` also for a lone ion such as Na⁺. Where no rule covers the structure, or the estimate falls outside its method's range (`LOGS` above 55 mol/L, the molarity of water itself, as for long polyols, salts and oligosaccharides), they give #N/A. For measured values, use the Compound data type or the Knowledge Base.

## Formatting

- **Home** tab: font size, bold, italic, underline, borders, fill and text color, alignment, **Wrap**, **Merge**, and the number format with **+.0** and **−.0** for decimal places. **Other…** in the number format list takes your own Excel-style format, such as `0.00 "mg"`.
- **Whole rows and columns**: click a row or column heading and format it, and its empty cells show the formatting too, new cells typed there start with it, and it is saved for Excel. Where a formatted row crosses a formatted column, the cell has both, as in Excel. Formatting a block of whole rows down to the foot of the sheet formats the rows down to the last one in use.
- **Format Painter** (beside **Paste**) copies the formats of the selected cells, with their conditional formatting and merged cells, to the cells you click or drag over next; double-click it to keep painting until Esc. **Insert** tab ▸ **Symbol** types °, µ, Å and other signs into the cell.
- The **font box** takes any installed font; cells with no font of their own use the theme's body font. **Orientation** (ab↗) turns text up, down or to 45°, or stacks its letters, which suits narrow column headings. **⇤** and **⇥** indent text from the cell's edge.
- **Cell Styles** puts one of Excel's named styles on the selected cells: Good, Bad and Neutral; Input, Output, Calculation, Note and the rest; Title, Heading 1 to 4 and Total; the Accent colors; and the Comma, Currency and Percent number styles. Excel shows them under the same names.
- **Page Layout** tab ▸ **Themes** sets the workbook's colors and fonts together, with **Colors** and **Fonts** to change one part only. The color menus offer the theme's colors, and cells styled with Heading, Title, Total or Accent styles take the new theme's colors. The themes are Office (Excel's default) and a few of our own, including a color-blind safe one.
- **C₉H₈** sets formulas with proper subscripts. In a new workbook, formulas typed into text cells (Pd(PPh3)4, CH2Cl2) show this way on their own; click **C₉H₈** on such a cell to show it as typed. Labels like Q1 or B2 stay as typed. Text in a file from Excel or another program (.xlsx, .xls, .ods, .csv) shows exactly as it was written there; right-click a cell and choose **Formula Style ▸ AutoFormat Chemical Formulas** to turn the automatic subscripts on or off for the workbook.
- **Units:** the number format list has a **Units** group for reaction conditions: temperature (°C), catalyst loading (mol%), equivalents, concentration (M), density (g/mL), amount (mmol), mass (mg), volume (mL and µL), time (h and min), pressure (atm) and % ee. The cell keeps the plain number, so it still sorts and works in formulas. Typing "-78 °C" or "5 mol%" into a cell sets the unit for you. A number typed with another size of the cell's unit is converted to it ("500 µL" in an mL cell is 0.5). In a column with the unit only in its heading, such as "Yield (%)" or "Volume (mL)", typing or pasting from another program reads the heading's unit the same way: "85%" under "Yield (%)" is 85, like a plain 85 beside it. A number with a unit of another kind ("2 mg" under "Volume (mL)") is kept as text. The heading is the table's header row, or the nearest text above in the column (it must be a label with its unit in parentheses; other text in between, such as a plain heading or "n.d.", means no heading is used), or a row label such as "Target volume (mL)" to the left.

### Conditional formatting

Select some numbers and open **Home** tab ▸ **Conditional Formatting**. Choose a color scale, data bars, an icon set, or a rule that highlights cells (greater than a value, containing some text, top or bottom values, above or below average, duplicates, empty cells, or your own formula). **Manage Rules…** lists every rule so you can edit, reorder or delete them.

### Table styles

Click in your data and choose **Home** tab ▸ **Format as Table** (or **Insert** tab ▸ **Table**). The **Table Design** tab then offers the table's name, **Header Row**, **Totals Row**, **Banded Rows**, first and last column, banded columns, the **Table Style**, its colors, and **Convert to Range** to make it plain cells again. A table can't have merged cells, as in Excel: making one unmerges the cells in it, and **Merge** is refused inside one.

### Sparklines

Select a block of numbers, such as yields across five runs, and choose **Insert** tab ▸ **Sparklines** ▸ **Line**, **Column** or **Win/Loss**. Give the cells to put them in (one cell for each row of data), then click OK. Click a sparkline to open the **Sparkline** tab. It changes the type, marks the high, low, first, last or negative points, sets the colors and line width, sets the axis (each sparkline its own, the same for all, or a number you choose), sets how empty cells show, changes the data, and clears them. Sparklines are saved as Excel's own.

## Outlines and subtotals

**Data** tab ▸ **Outline**: **Group** (Shift+Alt+Right) puts the selected rows or columns in a group that folds away, up to seven levels deep, and **Ungroup** (Shift+Alt+Left) removes them. **Auto Outline** groups rows that a SUM just below adds up. The buttons beside the row numbers fold and open each group (− and +; opening one brings the groups inside it back folded or open as they were), and **1 2 3** show the outline to a level. **Subtotal…** adds a total row under each change in a column (each catalyst, each solvent) calculated with SUBTOTAL, plus a Grand Total, all grouped. SUBTOTAL leaves out other subtotals and, with function numbers 101 to 111, hidden rows. **Settings…** puts the summary rows above their details instead of below.

## Views

The **View** tab has **Normal**, **Page Break Preview** (what prints, page by page, with the breaks as blue lines you can drag) and **Page Layout** (the cells on sheets of paper with their margins, headers and footers; double-click a header to change it). **Gridlines**, **Headings** and **Formula Bar** show or hide those parts of the screen. **New Window** opens the workbook in a second tab (Book.xlsx:2), with its own sheet and place, and typing in either shows in both. **Custom Views…** saves how you are looking at the workbook under a name (the sheet, the view, and, if you like, hidden rows and columns, the filter and print settings) to go back to it in one step. All of these are saved in the .xlsx file.

## Sort, filter and freeze

- **Sort ↑** and **Sort ↓** sort the table by the current column. Structures move with their rows. Rows a filter hides stay where they are, as in Excel; **Sort…** can sort them too.
- **Filter** (Ctrl+Shift+L) puts buttons in the header row. Each one sorts, picks values to show, or keeps rows that match a condition such as "less than 500" or "containing Br". Records typed right under the list belong to it; a blank row ends it.
- **By Substructure** opens the drawing tools: draw the part to look for, and only rows whose structure contains it stay.
- **Freeze Header** keeps the header rows in view as you scroll.
- **Data** tab ▸ **Sort…** sorts by several levels (add, copy, delete and reorder them), in a custom order such as "Low, Medium, High", case sensitive or not, or left to right.
- **Data** tab ▸ **Advanced…** (Advanced Filter) uses a block of criteria typed above the table: tests on one row must all pass, and any row of tests may pass. It filters in place or copies the matching rows elsewhere, and can keep unique rows only. **Clear** shows every row again.
- **View** tab ▸ **Freeze Panes ▾** freezes the rows above and the columns left of the selected cell, or just the top row or first column. On a sheet scrolled down or across, as in Excel, the frozen part starts at the top row and left column in view, and the rows above and columns left of it stay out of sight until **Unfreeze Panes**. **View** tab ▸ **Split** splits the window into panes that scroll on their own; drag a bar to move it, double-click it to remove it. Both are saved in .xlsx files.

## Finding and changing data

- **Find & Select ▾** (Home tab): **Find** (Ctrl+F) and **Replace** (Ctrl+H) search the selection, the sheet or the whole workbook, in formulas, values or notes, with `?` and `*` wildcards. **Find** also matches superscripts and subscripts typed plainly (m2 finds m², Cl- finds Cl⁻) and takes a minus sign and a hyphen as the same; **Replace** changes only exactly what you type. **Find All** lists every match. **Go To** (Ctrl+G or F5) jumps to a cell or name, and **Go To Special…** selects blanks, constants, formulas, structures, differences, precedents, dependents and more. With blanks selected, type a value and press Ctrl+Enter to fill them all.
- **Fill ▾** ▸ **Series…** fills a linear, growth or date series (days, weekdays, months, years), with a step and a stop value. **Flash Fill** (Ctrl+E) learns from one or two examples typed beside a table (initials, a surname, parts joined with punctuation) and fills the rest of the column.
- **Paste ▾** ▸ **Paste Special…** (Ctrl+Alt+V) pastes values, formulas, formats, notes, validation or column widths only; adds, subtracts, multiplies or divides into the cells below (multiply a column of mmol by 1000 to get µmol); skips blanks; or transposes rows into columns. A plain paste of cells copied in the same window also brings their merged cells, conditional formatting and validation; pasting only formats leaves the validation out, and an operation or Skip blanks changes no rules.
- **Data** tab ▸ **Text to Columns** splits one column by delimiters or fixed widths, with a preview and a format for each new column. **Remove Duplicates** removes rows whose chosen columns repeat.

## Notes and comments

The **Review** tab has both kinds Excel has:

- **New Note** (Shift+F2) puts a yellow sticky note on the cell, with your name. A red triangle marks the cell, and the note shows when you point at it. **Show/Hide Note** keeps it on screen; **Show All Notes** (also in the View menu) shows every note on the sheet.
- **New Comment** (Ctrl+Alt+M) starts a conversation on the cell, marked with a purple triangle. Point at the cell to see it, then **Reply**, **Resolve**, **Edit** or **Delete**, as for comments in documents and slides. **Convert to Comments** turns a sheet's notes into comments.
- **Previous** and **Next** go through them all; **Delete** removes the ones in the selected cells. Right-click a cell for the same commands.

Notes and comments move with their cells when you sort, insert or delete rows, and cut and paste. They are saved as Excel's own notes and threaded comments, so Excel shows them too.

## Data validation

**Home** tab ▸ **Validation…** (or **Format ▸ Data Validation…**) sets what may be typed in the selected cells, as Excel's Data Validation does:

- **Settings:** allow a whole number, a decimal, a date or time, a text length (each between limits, or greater than, less than…), a **List**, or a **Custom** formula. A limit can be a number or a formula such as `=B1` or `=TODAY()`. A list is items separated by commas (`Pd(OAc)2, PdCl2, Pd(PPh3)4`) or a reference to cells that hold them (`=$H$2:$H$20`, or on another sheet, `=Reagents!$A$2:$A$40`).
- **Input Message:** a title and message shown beside the cell while it is selected.
- **Error Alert:** what happens when something else is typed. **Stop** asks you to type again, **Warning** asks whether to keep it, and **Information** says so and keeps it.

**Applies to** lists the cells the rule goes on: the selected ones and, when they have a rule already, the rest of its cells. A formula is written for the first cell in that box and moves along for the others. **Clear All** takes the rules off the selected cells only, or off the cells typed in the box.

A cell with a list shows a drop-down button beside it while selected; click it or press **Alt+Down** to pick. In any cell, **Pick From Drop-down List…** on the right-click menu (or Alt+Down) lists the entries already above and below it in its column. **Circle Invalid** rings the cells that break their rules in red (pasted values and formulas aren't checked as they go in, as in Excel). The rules are saved as Excel's own, so the drop-downs and alerts work in Excel too.

## Get Data and the Query Editor

**Data** tab ▸ **Get Data** reads data from outside the workbook into a table, as Excel's Power Query does (without its M language):

- **From Text/CSV…**: a CSV, TSV or other text file, split at commas, tabs, semicolons, vertical bars, spaces or another character you give. If accented letters or symbols such as ° come out wrong, pick the file's encoding under **File Origin** in the editor.
- **From JSON…**: a JSON file. Records (a list of objects) become rows; nested objects become columns of their own (`bp.value`, `bp.unit`). When the file has several lists, pick which in the editor.
- **From Web…**: a web page's tables (the **Navigator** previews each one), or a CSV or JSON file at a web address. Only the address is sent. In a browser only sites that allow it can be read; the desktop app reads any page.
- **From Workbook…**: a table or sheet of another Excel (.xlsx, .xlsm, .xls) or OpenDocument (.ods) workbook.

The **Query Editor** then shows a preview of the data. Click a column's header to pick it (Ctrl or Shift for more), then a button adds a step: **Use First Row as Headers**, **Remove Columns**, **Keep Only**, **Rename…**, **Data Type** (text, decimal or whole number, percentage, date, true/false), **Filter…**, **Split Column…** (at each, the left-most or the right-most delimiter), **Replace Values…**, **Trim**, **Sort**, **Remove Duplicates**, **Remove Blank Rows**, **Remove Top Rows…**, **Unpivot Columns** and **Unpivot Other Columns** (columns such as Run 1, Run 2, Run 3 become rows of Attribute and Value). New files start with their headers found and each column's type calculated.

**Applied Steps** lists the steps in order: click one to see the data after it (new steps go in after it), or **×** to remove it. A value that can't take a column's type shows as **Error** and loads as a blank cell. **Change Source…** points the query at another file (one that moved, or the next batch of results) with the same steps.

**Close & Load** puts the results on a new sheet as a table named after the query; **Close & Load To…** puts them at a cell you choose, or nowhere (**Only Create Connection**). **Refresh All** (or **Refresh** on the right-click menu of the table) reads the source again and runs the same steps, growing or shrinking the table; it asks before covering other cells. When a workbook you open has queries that read a web page or a file on another computer, Chemweave asks before it first connects to them. **Queries & Connections** lists the workbook's queries, with **Edit**, **Refresh**, **Go to** and **Delete**. Queries are saved in the .xlsx file: Excel shows the tables, and the queries come back when the file is opened here again. (In a browser, a query's file is asked for again after the file is reopened.)

### The Compound data type

Type names (aspirin, DMAP, THF, Pd(PPh3)4), or draw structures, down a column, pick them and choose **Data** tab ▸ **Compound**. Each is looked up on PubChem and becomes a compound cell, marked with a small ring, carrying a card of its properties: IUPAC name, formula, molecular weight, exact mass, CAS number, CID, SMILES, InChI and InChIKey, XLogP, TPSA, hydrogen-bond donors and acceptors, rotatable bonds, and (unless you choose **Data Types** ▸ **Compound, without measured properties**) its melting and boiling points, density and GHS hazards. Only the name or SMILES is sent.

Click a compound to see its card in the side panel. **+** beside a field, or **Insert Data**, adds a column of that field beside the compounds, as formulas such as `=FIELDVALUE(A2,"Molecular weight")` (FIELDVALUE takes a field's name in several forms: `"MW"`, `"CAS"`, `"Density"`). **Refresh Compound Data** looks the cards up again; **Convert to Text** keeps the names without their cards. Typing over a compound makes it plain text again. In a saved .xlsx file Excel sees the names and the values of the FIELDVALUE columns; the cards come back when it is opened here.

## Analysis: PivotTables, What-If and the Analysis ToolPak

The **Data** tab has Excel's analysis tools. Their windows float at the right of the sheet without blocking it, so you can click or drag over cells to fill the box that last had the cursor (cells on another sheet carry the sheet's name). Drag a window by its title.

### PivotTables

Click in a table of records with a header row (one row per run: catalyst, solvent, temperature, yield…) and choose **Insert** tab ▸ **PivotTable**. Pick the records and where the report goes (a new sheet, or a cell on this one). The **PivotTable Fields** window then builds it:

- Check a field to add it: numbers go to **Values** (summed), anything else to **Rows**. Or drag fields into **Filters**, **Columns**, **Rows** and **Values**, and between them.
- Click a field in an area for its menu: move it, **Filter Items…** (clear items to leave out), **Sort A to Z** or **Z to A**, **Value Field Settings…** (Sum, Count, Average, Max, Min, Product, StdDev, Var…; show as % of the grand total, of the row or of the column; its name and number format), or **Remove Field**.
- **Layout**: Compact, Outline or Tabular form; subtotals; grand totals for rows and columns; Σ Values on Rows; text for empty cells; the PivotTable's name.

Click in a report to show the **PivotTable** tab: **Field List**, **Refresh** (after the records change), **Refresh All**, **Change Data Source…**, **Report Layout**, **Subtotals**, **Grand Totals**, **PivotChart**, **Show Details** (the records behind the number in the active cell, on a new sheet; when they have changed since the last refresh, it asks you to refresh first), **Select** and **Clear**. The right-click menu on a report has the same, with **Summarize Values By** and **Show Values As**.

A **PivotChart** (Insert tab, or the PivotTable tab) charts the report and changes with it. PivotTables are saved as Excel's own, set to refresh when Excel opens the file.

### What-If Analysis

- **Goal Seek…**: the value of one cell that makes a formula give a target (the catalyst loading for 95% predicted conversion). The sheet shows the answer while the status window is open; **Cancel** puts the cell back.
- **Data Table…**: select a table with the values to try down its left column (or along its top row) and formulas along the top (or down the left), or a grid of values with one formula in its top-left corner, then give the input cell(s). The results are recalculated whenever the sheet changes, and are saved as Excel's own TABLE() data table.

### Solver

**Solver** makes the objective cell as large or small as it can be, or equal to a value, by changing the variable cells, subject to constraints (`<=`, `=`, `>=`, whole number, binary, all different). It stops after the **Max Time** (30 seconds unless you change it). **Simplex LP** solves linear models exactly, **GRG Nonlinear** smooth ones (curve fitting to a rate law), and **Evolutionary** models with jumps (IF, LOOKUP, rounding; it needs limits on every variable). The results window keeps the solution or restores the original values, and can write an **Answer Report** sheet. The model is saved with the sheet as Excel's Solver saves it, so Excel's Solver opens it too.

### Data Analysis (the Analysis ToolPak)

**Data Analysis** lists Excel's nineteen tools: Anova (single factor, two-factor with and without replication), Correlation, Covariance, Descriptive Statistics, Exponential Smoothing, F-Test, Fourier Analysis, Histogram (with Pareto order, cumulative percentages and a chart), Moving Average, Random Number Generation, Rank and Percentile, Regression (with residuals, standardized residuals and normal probability), Sampling, the three t-Tests and the z-Test. Each writes its results as Excel does, to a range or a new sheet. New functions for these: F.DIST, F.DIST.RT, F.INV, F.INV.RT, F.TEST, CHISQ.DIST, CHISQ.DIST.RT, CHISQ.INV, CHISQ.INV.RT, CHISQ.TEST, SKEW, KURT, MODE.SNGL, COVARIANCE.P/S, PERCENTRANK.INC/EXC, SUMXMY2, SUMX2MY2 and SUMX2PY2.

## Charts

Select a block of cells and choose **Insert** tab ▸ **Scatter**, **Line**, **Column**, **Bar**, **Area** or **Pie**. Click a chart to open the **Chart** tab; double-click it, or click **All Settings**, for every setting in the panel on the right.

- **Change Type** and **Add Series…** change what is plotted. Columns, bars and areas can be **Stacked** or **100% Stacked** (each category filled to the same height, to compare shares).
- Two or more columns of labels make a category axis with groups (each solvent under its catalyst, say). Clear **Multi-level Category Labels** in the panel to show them on one line.
- A **Bar** chart lists its categories from the bottom up, as Excel does. **Reverse** under **Vertical (Category) Axis** in the panel puts the first one at the top.
- **Titles…**, **Legend**, **Colors**, **Axes…** (limits, log scale, grid lines, number format) and **Data Labels**. Titles take subscripts and superscripts: `k_{obs}` and `s^{-1}`.
- Data labels show each number as its cell does; **Label Number Format** in the panel gives them a format of their own. A pie's labels show the percentage, the value or both (**Label Contains**).
- Formulas in labels, series names and the legend are drawn as their cells show them (KMnO₄), in pictures of the chart too. Excel, Word and PowerPoint show a chart's labels as plain text.
- **Doughnut** in a pie chart's panel makes it a doughnut, with a ring for each series, and **Doughnut Hole Size** sets its hole. **Angle of First Slice** turns the pie, in degrees clockwise from the top.
- **Error Bars**: a fixed amount, a percentage, standard deviations, or amounts from cells (a column of standard deviations from repeat runs). In the panel, **Direction** draws them both ways, or up (**Plus**) or down (**Minus**) only, as Excel's Direction does; it is saved with the chart for Excel, Word and PowerPoint.
- **Fit Line**: straight line, polynomial (x² or x³), exponential, logarithmic or power. The equation and R² appear in an empty corner of the chart, and you can drag the label. In the panel, **Put in cells…** writes the slope, intercept, R² and standard error to the sheet as live formulas.
- **Chemistry fits** (under **Fit Line**, after the line): **First-Order Decay** (y = y₀·e^(−kt), with k and t½; leave the intercept free or set y₀), **Second-Order Decay** (1/y = 1/y₀ + kt; y₀ free or set), **Arrhenius** (k against T: Eₐ and A), **Eyring** (k against T: ΔH‡, ΔS‡ and ΔG‡ at 298 K) and **Hammett** (log(k/k₀) against σ: ρ, optionally through the origin). Each is fitted on its straight-line form (ln y against t, 1/y against t, ln k or ln(k/T) against 1/T) and drawn on your axes, with the results under the equation. For Arrhenius and Eyring, choose whether T is in kelvin or °C, and whether energies are in kJ/mol or kcal/mol (**Energies in**; **Settings ▸ Analysis** sets the unit for charts that don't choose one). With kcal/mol, ΔS‡ is in cal/(mol·K). Excel has no such trendlines, so a first-order fit is saved as Excel's exponential trendline and a Hammett fit as a straight line; the others keep Chemweave's picture of the chart.
- **Copy as Picture** to paste the chart into Word, PowerPoint or a document or slide here; **Save as Picture…** for a PNG or SVG; **Delete Chart**.

### Combo, histogram, box, bubble and radar charts

The Insert tab also has **Combo**, **Histogram**, **Box**, **Bubble** and **Radar**:

- **Combo** draws columns and lines together. The first series is columns and the rest are lines on a second axis on the right (yield beside turnover number, say). In the panel, each series has **Drawn as** and **Second axis**, and the second axis has its own title, limits and number format.
- **Histogram** counts the numbers of one column in bins of equal width. Set **Bin width** or the number of bins in the panel, plus an **Overflow** and **Underflow** bin if you want the tails lumped together (the number of bins counts them, as Excel's does). Left on automatic, the width follows Scott's rule, as Excel's does.
- **Box** (box and whisker) shows the median, quartiles and spread of repeat runs. Put a label in the first column (the catalyst, say) and each different label gets its own box. Whiskers reach the furthest points within 1.5 × the box's height, and points beyond that are drawn as outliers. In the panel you can show or hide the mean (×), a line joining the means, the outliers and all the other points, and choose exclusive or inclusive quartiles (QUARTILE.EXC, Excel's default, or QUARTILE.INC).
- **Bubble** takes x, y and then a column of bubble sizes. Each bubble's area goes with its number.
- **Radar** draws one spoke for each row label and one shape for each column of numbers. Check **Filled** in the panel for filled shapes.
- **Templates** in the **Charts** gallery start from a ready-made chart with example numbers to type over. **Sensitivity Screen** is a condition-based sensitivity screen as a radar chart (Pitzer, Schäfers and Glorius, Angew. Chem. Int. Ed. 2019, 58, 8572): one row for each condition changed on its own (higher and lower concentration, added water, less and more oxygen, lower and higher temperature, dimmer and brighter light, a bigger scale) and the deviation of its yield from the standard yield, as a percent of the standard yield. The center is +50% and the rim −100% (no product), so a loss points outward; the dashed ring is the standard conditions (0%). Its data goes in at the selected cell, with the chart beside it. The same templates are in the chart pane in the other modes.

All five are saved as Excel's own chart types. Histograms and box charts use the newer chart format of Excel 2016 and later, so older versions of Excel show a note in their place.

### Charts of levels: Sankey, treemap and decomposition tree

**Sankey**, **Treemap** and **Decomp. tree** on the Insert tab all chart rows that fall into categories at several levels: solvent class, then kind of solvent, then the solvent itself, say. Select the block of cells. If its top row is all text, it names the levels. The rightmost column of numbers is the weight of each row (with no such column, every row counts once), and every other column is a level, from left to right. A row stops at its first blank cell: it counts at the levels before the blank and at none after it.

- **Sankey:** each level is a column of nodes, and each node is as tall as the rows that pass through it. Bands run from each node to the nodes of the next level, as wide as the rows they carry.
- **Treemap:** a box for each category of the first level, sized by its rows, with a box inside it for each of its categories at the next level, in lighter shades of its color. Select the chart, then click a box to **drill into** it. The chart then shows only what is inside that category, with a trail above it (**All › Halogenated**) whose steps take you back up.
- **Decomposition tree:** the total, then a bar for each category of the first level, filled to its share. Select the chart, then click a node to **expand** it: a new column splits it by the next level, with lines out to its parts. Click an expanded node again to close it, or click the total to close the whole tree.

In the chart panel, each level's **Categories** can be changed or the level removed, and for a treemap or decomposition tree the panel shows how far it is drilled or expanded, with a button to go back to the whole. Excel has no Sankey chart or decomposition tree, and its treemaps can't be drilled into, so all three are saved for Excel as a bar chart of the same cells. Open the file here again and the chart comes back as it was, drilled or expanded as you left it.

### Stick spectra

In the chart panel, each series of a scatter chart has **Sticks** (peaks drawn up or down from zero, as in a mass spectrum) and **Show x (m/z)** to label each peak with its value. You can use these for any spectrum you put in a sheet.

## Isotope patterns

To compare a measured HRMS isotope pattern with the calculated one:

1. Put the compound in a cell: draw a structure, or type SMILES or a formula such as `C14H12BrNO`.
2. With that cell selected, choose **Home** tab ▸ **Isotopes** (or **Insert ▸ Isotope Pattern…**, or the right-click menu).
3. Fill in the window:
   - **Compound:** the cell you are on, or a formula typed in. Text such as `CO2` or `C10` that is both a cell and a formula is read as the formula unless that cell holds a structure or text; write `$CO$2` for the cell.
   - **Ion:** [M+H]+ to start; pick another or type any adduct ([M+Na]+, [M−H]−, [M+2H]2+…).
   - **List peaks down to:** 0.5% of the tallest peak; lower it to list more small peaks.
   - **Columns for the peaks found, with the error in ppm.**
   - **Chart:** found above and calculated below (a mirror plot), found and calculated together, calculated only, or no chart.
4. Click **Insert**. A table appears beside your data, with one row per peak (M, M+1, M+2…) and its calculated m/z and height.
5. Type the m/z and heights from your spectrum into **Found m/z** and **Found (%)**. **Error (ppm)** fills itself in, and the chart's found peaks appear as you type.

The **Ion** cell in the table can be changed (to `[M+Na]+`, say), and the calculated columns and chart follow. Change the structure and the masses and heights follow too; the list of peaks stays as it was made, so make the table again if the new compound needs other peaks.

## Dashboards

A dashboard is a page of tiles that summarize a table: useful for a catalyst screen or a substrate scope. Add one with **Insert** tab ▸ **Dashboard**, or right-click a sheet tab ▸ **Insert Dashboard**. The **Dashboard** tab then adds tiles:

| Tile | What it shows |
|---|---|
| **Chart** | A chart of a table's columns. **Same labels** combines rows with the same label (average, sum, count…), for one bar per ligand rather than one per reaction. For a **Sankey** chart, **treemap** or **decomposition tree**, you choose the columns for its levels and the column that weighs each row |
| **Number** | One headline number (KPI): average, sum, median, smallest, largest, standard deviation, or a count; or any formula. A **Target** colors it green or red, and you choose whether higher is better |
| **Table** | Chosen columns, sortable by clicking a heading; structures are drawn |
| **Slicer** | A button for each value of a column (catalyst, solvent…). Clicking buttons filters every tile fed by the same table |
| **Gallery** | A card for each drawn structure in a table, with values such as the ID and yield under it |
| **Text** | A heading or a note |

Each new tile asks which table or block of cells to read. For a gallery, the structures need to be in a table made with **Format as Table**.

- **Move and resize:** drag a tile, or drag its bottom-right corner. Tiles snap to a grid. With a tile selected, the arrow keys move it, Shift+arrows resize it and Delete removes it.
- **Settings:** click a tile for its settings in the right-hand panel; click an empty spot, or **Dashboard Settings**, for the dashboard's columns, row height, gap and background.
- **Slicers:** click more buttons to pick several, and click a selected one again to drop it. Several slicers apply together. The ✕ on a slicer, or **Clear Filters**, shows everything again.
- **Rows hidden in the table:** rows its filter hides, or hidden by hand, are left out of every tile. A slicer or a click on a chart filters only the tiles that read the same table, even with another table beside it on the sheet.
- **Dates and other formatted cells** show on slicer buttons and chart labels as their cells show them. **Numbers** in a chart's panel sets another format for its labels.
- **Clicking a chart:** click a bar, a pie slice, a Sankey node or band, or a treemap box, and every other tile fed by the same table shows only the rows it stands for, just as a slicer would. A band stands for the rows that run between its two nodes. The chart you clicked keeps what you selected and fades the rest. To show everything again, click the same part again or click the chart where it has no bars; **Clear Chart Filter** on the right-click menu and **Clear Filters** work too. The panel lists what each chart is filtering by. A chart made with **Horizontal axis** set to **(1, 2, 3…)** has no label column, so clicking it can't filter the other tiles (a message says so): add the chart again with a column chosen for **Horizontal axis**, or set its **Labels** in the tile's settings.
- **Treemaps and decomposition trees:** click a treemap box that has categories inside it to drill into it, and click a step of the trail above it to go back up. Click a decomposition tree node to expand it, and click it again to close it. Either way, the other tiles are filtered by the category you opened, as in Power BI.

## Links

- **Insert ▸ Link…** (Ctrl+K, also on the **Insert** tab) links the selected cells to a web page or DOI, a file, an email address, or a cell in this workbook (pick the sheet and type the cell). The cell's text turns blue and underlined and keeps its value.
- **Ctrl+click** a linked cell to follow it; pointing at it shows where it goes. Right-click for **Edit Link…**, **Open Link**, **Copy Link** and **Remove Link**.
- Excel's `=HYPERLINK("https://…", "shown text")` works too.
- Excel files keep cell links as Excel's own, both ways.

## Pictures, shapes and text boxes

**Insert** tab ▸ **Pictures** puts a picture from a file (PNG, JPEG, GIF, SVG and others) over the cells: a TLC plate, a photo of a reaction, a spectrum. **Shapes** adds lines, arrows, rectangles, ovals, stars and block arrows, and **Text Box** a box of notes. Drag one to move it and its handles to size it (a picture keeps its shape from a corner; hold Shift for a shape to do the same). Arrow keys nudge it, Delete removes it. Type while a shape is selected, or double-click it, to put text in it. Right-click for **Format Shape** (fill, line, text look, size, rotation, and whether it moves and sizes with the cells), **Alt Text**, **Bring to Front**, **Send to Back** and **Duplicate**. They are saved in .xlsx files as Excel's own pictures and shapes, and pictures and shapes drawn in Excel open here.

## Printing

The **Page Layout** tab sets how a sheet prints, as in Excel: **Margins**, **Orientation**, paper **Size**, the **Print Area** (Set, Add another block on pages of its own, or Clear), **Breaks** (Insert Page Break starts a new page above and to the left of the active cell), **Print Titles** (rows repeated at the top of every page, columns at the left), **Header & Footer** (left, center and right parts; type &[Page], &[Pages], &[Date], &[Time], &[File] or &[Tab]), and **Scale to Fit** (a percentage, or so many pages wide and tall; fitting ignores breaks put in by hand, as Excel does). **Print Gridlines** and **Print Headings** print them; **Page Breaks** shows where pages end on the grid (dashed for automatic breaks, solid for your own). **Page Setup…** has everything in one window, with centering and page order too. **Print Preview** and **File ▸ Print…** open the Print screen, which shows each page before printing and prints the print area, the whole sheet, the selected cells or the entire workbook. All of it is saved in .xlsx files as Excel's own page setup, so the sheet prints the same from Excel.

## Saving and sharing

- **Save** (Ctrl+S) writes an Excel workbook (.xlsx). In Excel, structures are pictures with their SMILES in the cell, properties are plain numbers, and charts, trendlines, conditional formatting, tables, notes, comments and data validation are Excel's own. Stick spectra show as sticks in Excel too.
- Excel has no dashboards, so it gets a plain version: each chart tile becomes a real Excel chart showing what the tile shows, and numbers, tables and text become cells.
- Excel has no `ISOMZ`, `ISOABUND`, `ISOION` or other chemistry functions, so the saved file keeps their values.
- Open the .xlsx here again and the structures, chemistry formulas and full dashboard come back, even after Excel has saved the file.
- Objects from other programs in a workbook (a Word file, or a drawing embedded in Excel) don't show here, but are kept when you save. **Edit ▸ Data Tools ▸ Remove Embedded Objects** takes them out of the sheet.
- They come back in the right cells after rows or columns were inserted, deleted or sorted in Excel. A structure whose SMILES was changed in Excel stays as Excel left it, with the SMILES showing.
- Workbook settings and links made in Excel are kept on save: dates in workbooks that count from 1904 (an old Mac setting) show and save as they did in Excel, formulas that read other workbooks (`[1]Sheet1!A1`) keep their links for Excel to update, and array formulas entered with Ctrl+Shift+Enter keep filling their whole block.
- **Save As** also writes a CSV file or an SD file (.sdf). A CSV file keeps only the values of the sheet showing, separated by commas, or by semicolons or tabs if **Edit ▸ Settings ▸ Documents, Sheets and Export ▸ CSV separator** says so. An SD file keeps the structures of the sheet showing (those of one column; any others only as SMILES) and its values.
- **File ▸ Open** reads .xlsx, .xlsm, .xls and .ods workbooks, text files (.csv and tab-separated) and SD files (see [File types](files-and-sharing.md#file-types)). An SD file gives one row per structure, with its data fields as columns.
- Copy cells here and paste into Excel to get the values, with SMILES for structures. Cells copied in Excel paste here.
- **File ▸ Print…** (Ctrl+P) prints the sheet, the selected cells or the entire workbook, portrait or landscape, with or without gridlines. Structures print as pictures.

Next: [Getting started](getting-started.md) · [Canvas](drawing.md) · [Keyboard and mouse](keyboard-and-mouse.md) · [Presentation](slides.md) · [Document](documents.md) · [Design](design.md) · [Files and sharing](files-and-sharing.md) · [Feedback](feedback.md)
