![Chemweave: chemical drawing, documents, slides, spreadsheets and a live SI builder, woven into one program](docs/images/chemweave-banner.png)

# Chemweave

*Formerly Chem Illustrator.*

**Chemical drawing, documents, slides, spreadsheets and a live SI builder, woven into one program.**

Chemweave draws structures and reaction schemes with the keyboard shortcuts ChemDraw users already know, and it opens and saves your `.cdxml` files. Around the chemistry canvas it builds in the other programs a synthetic chemist spends the day in: presentations, spreadsheets, documents and a design page for posters and figures. Your structures stay editable in all of them, and the formula, masses, stereochemistry and warnings update as you draw.

It is free and open source (GPL v3), and runs on Windows, macOS and Linux, with a test version for iPad.

> **Beta.** Chemweave is under active development: new features arrive every few days and some things may not work as they should yet. Save often, and please [report anything that goes wrong](https://github.com/nathanohare/Chemweave/wiki/Feedback). If you would rather update less often, choose **Stable** updates in **Edit ▸ Settings ▸ General ▸ Update channel**: those versions are tried out on a real computer before they are offered.

### [▶ Try it in your browser](https://nathanohare.github.io/Chemweave/) · [Download the desktop app](https://github.com/nathanohare/Chemweave/releases/latest) · [Changelog](CHANGELOG.md)

Nothing to install: the browser version opens immediately. The desktop app adds what a browser can't do: editing drawings inside Word and PowerPoint, AutoSave to your own folders, and automatic updates.

**[User guide](https://github.com/nathanohare/Chemweave/wiki)** · **[Send feedback](https://github.com/nathanohare/Chemweave/wiki/Feedback)**

![A two-step reaction scheme in Canvas mode, with the Analysis box on the ribbon showing the product's formula and masses](docs/images/drawing.png)

## Smart reaction arrows

Draw an arrow between two structures and a **+** box appears above and below it. Click one and type the reagents: formulas get their subscripts as you type, the text sits just clear of the arrow, and the arrow grows to fit it, pushing the products along so nothing overlaps. **Chemistry ▸ Reactions and Schemes ▸ Scheme Settings** sets the gaps, the text size and alignment, and whether arrows fit their text.

![Typing reagents above and conditions below a new reaction arrow: the arrow lengthens to fit the text and the product moves along](docs/images/smart-arrows.gif)

## Schemes that lay themselves out

**Clean Up Reaction** spaces a scheme evenly in one click. **Arrange Scheme** turns a row of steps into rows, a snake, a column down the page, a branching tree or a catalytic cycle, previewing each layout as you click it. A caption on its own goes in the middle of the cycle.

![A row of four palladium intermediates turned into a Suzuki–Miyaura catalytic cycle with Arrange Scheme](docs/images/catalytic-cycle.gif)

## Reactions that move

**Chemistry ▸ Animate ▸ Animate Reaction…** turns a drawn scheme into an animation: the atoms of each structure move to their places in the next, bonds that break fade out and new ones fade in. An equivalency sign between two drawings of the same molecule turns it in 3-D. Save the clip as a GIF or MP4, or put it on a slide as a looping video that plays in PowerPoint too. Based on [cdxmorph](https://github.com/rshenvi/cdxmorph) by Ryan Shenvi, used with permission.

![A decalone turned in 3-D into its chair conformation, then its ketone reduced to the alcohol and acetylated, and back again; made with Save GIF](docs/images/reaction-animation.gif)

## Labels and frames that follow your structures

| Compound numbers stay with their compounds | Frames fit what they surround |
|---|---|
| ![Moving, growing and flipping structures: each compound number stays underneath its structure](docs/images/id-labels.gif) | ![A frame around a structure grows as bonds are added with keyboard shortcuts, and moves with it when it is dragged](docs/images/frames.gif) |
| **Number Compounds** ties each ID label to its structure. Move it, rotate it, flip it or add to it, and the number keeps its place underneath. | **Add Frame** draws a box that follows its contents: it grows as the structure grows and moves when it moves. |

## Color that means something

Fill rings with a color, a gradient, hatching or dots (patterns can be see-through over a color), add a drop shadow, and pick out parts of a structure with round or straight highlights, soft-edged, with a shadow, or centered between a double bond's lines. Fills and highlights move with their atoms and come along when you copy a structure.

![Estrone with each ring filled differently (gradient, hatching, dots, solid), and a kinase inhibitor with its parts highlighted in round, diamond and square shapes](docs/images/ring-fills.png)

## Metals and mechanisms

| Metal complexes, from templates | Arrow pushing that snaps into place |
|---|---|
| ![Placing an arene chromium tricarbonyl from the Metallocenes palette, typing Cr and CO onto it, and moving the benzene ring: the η⁶ bond follows the ring's middle, and the side panel shows C9H6CrO3](docs/images/metal-complex.gif) | ![A Diels–Alder reaction drawn with curved arrows: from each C=C of butadiene and acrolein to where a new bond forms, and from the last C=C into the middle bond, then the acrolein dragged away and back while the arrows follow it](docs/images/mechanism.gif) |
| Coordination geometries, metallocenes, piano stools and a library of nearly 300 ligands are a click away. Hapto (η) bonds go to the middle of a ring or π-bond and follow it, and formulas count metal carbonyls, Cp and phosphines the way a chemist would. | Drag from a lone pair, bond or atom to where the electrons go and the arrow snaps on, bending (or turning S-shaped) to stay clear of the structure. Arrows and lone pairs stay stuck to their atoms when you move, turn or flip the structure. |

## It knows the chemistry

| Abbreviations explained on hover | Name to Structure, offline |
|---|---|
| ![Resting the mouse on an OTBS label shows a tooltip with the group drawn out, its full name and formula](docs/images/group-tooltip.png) | ![Typing an IUPAC name into Name to Structure draws ibuprofen, and the Analysis box shows its formula and masses](docs/images/name-to-structure.gif) |
| Rest the mouse on OTBS, Boc, CO2Me or any other abbreviation to see what it stands for. | Type a systematic or common name and the structure is drawn. Names are read on your computer; others can be looked up on PubChem. |

Select anything and the side panel shows its formula, exact mass, m/z for the ion you pick, elemental analysis, isotope pattern, cLogP and TPSA. R/S and E/Z come from the IUPAC 2013 rules, including axial chirality, and atoms with impossible valences get a red mark.

It also draws **resonance structures** and the next step of a mechanism from its arrows, counts electrons on metal complexes, draws **π molecular orbitals**, MO and d-orbital splitting diagrams, Newman projections and 3-D conformers, and, in the desktop app, **predicts ¹H and ¹³C NMR spectra** on your own computer.

## Energy diagrams

**Chemistry ▸ Reactions and Schemes ▸ Energy Diagram…** draws a reaction coordinate diagram you shape by dragging its levels: compare pathways in different colors, mark the barrier, and put structures on the levels. Energies and geometries can be read from Gaussian and ORCA output files.

![An energy diagram comparing a thermal and a BF₃-catalyzed Diels–Alder pathway, with ΔG‡ marked, and its quick controls beside it for changing the energies (illustrative values)](docs/images/energy-diagram.png)

## Spelling and chemistry checked everywhere

Text on canvases, slides and documents is spell-checked, and a second check catches chemistry formatting slips: formulas without subscripts, deuterated solvents, a number glued to its unit (5mL), a hyphen in a range (10-15), and the nucleus before "NMR". Right-click a marked word for the fix. Formulas are also formatted as you type (CH2Cl2 becomes CH₂Cl₂).

![Right-clicking marked words in a caption: CH2Cl2, 5mL, 10-15, 1H and CDCl3 get their formatting fixed, and two misspellings are corrected](docs/images/spelling.gif)

## Dark mode

**View ▸ Reading Mode** shows the page dark on screen, with your structures in light ink. Files, printing and copies keep their white paper. Choose Graphite, Slate or Warm dark, or mix your own in **View ▸ Window and Colors ▸ Reading Mode Colors…**.

![Turning Reading Mode on, then switching its colors between palettes](docs/images/dark-mode.gif)

The interface itself starts in Dark Gray, as in the screenshots on this page; **View ▸ Window and Colors ▸ Theme** has Light, Dark and your system's own setting.

## Getting round a big drawing

Right-drag or middle-drag to pan, Ctrl+wheel to zoom in on the spot under the pointer, and Shift+wheel to scroll sideways. A small Document Map in the corner shows where you are in the whole drawing.

![Panning a long route with the right and middle mouse buttons, zooming at the pointer with Ctrl+wheel and scrolling sideways with Shift+wheel, with the keys and buttons shown as they are pressed](docs/images/navigation.gif)

## Make it yours

Every keyboard shortcut can be changed (**Edit ▸ Keyboard Shortcuts…**), and the keyboard shortcuts can be exported and shared. Toolboxes unlock to dock on any edge or float anywhere, and **Customize Toolboxes** rearranges any of them (or new ones of your own) by dragging icons about, as on a phone's home screen. The Reading Mode colors, each mode's accent color, the scheme spacing, custom templates, nicknames and drawing styles are all settings, kept in one file you can export and import on another computer.

![Toolboxes moved to new places around the drawing, with Reading Mode in its Slate colors](docs/images/customize.png)

## Presentations, spreadsheets, documents and designs

Chemweave has five modes, plus an **SI Project** tab for putting together a paper's Supporting Information: **Canvas** (Chemistry), **Presentation** (Slideshow), **Spreadsheet** (Tables, Charts, and Dashboards), **Document** (Text document) and **Design** (Posters, Graphical abstracts, Figures). Document, Spreadsheet and Presentation modes save .docx, .xlsx and .pptx files that open in Microsoft Word, Excel and PowerPoint, and add what those programs can't do for a chemist.

| Presentation | Spreadsheet |
|---|---|
| ![Presentation mode with the reaction scheme on a templated slide, the mouse pointing at a bond of the product](docs/images/slides.png) | ![Spreadsheet mode with structures in cells, formula and MW columns, and a chart](docs/images/sheet.png) |
| Layouts, about fifty design templates, transitions, animations and presenter view. The structures on a slide are real structures: point at one and edit it with the same tools and keyboard shortcuts. Saves as `.pptx` that opens in PowerPoint. | Excel's keys and formulas, structures in cells, columns that calculate formula, MW, HRMS m/z and more, charts and dashboards. Saves as `.xlsx`. |

| Document | Design |
|---|---|
| ![Document mode with an experimental paragraph and a structure in the text](docs/images/document.png) | ![Design mode with a three-column poster layout and the shape library](docs/images/design.png) |
| Word's styles and keys, structures in the text, numbered captions, references, tracked changes, comments and equations. Saves as `.docx`. | Posters, TOC graphics and graphical abstracts at the journals' sizes, with templates and a shape library that includes flowcharts and lab glassware. |

**Split Screen** shows any two tabs side by side: drag a tab down into the window, as with Snap in Windows. A canvas beside a document, spreadsheet or presentation lets you draw on one side and insert on the other.

![Split Screen: a document on the left, the scheme it describes on the right](docs/images/split-view.png)

### A reference manager in your documents

Add references by DOI, by hand or from BibTeX and RIS files, cite them as you write, and the bibliography numbers itself in citation order in the ACS, RSC, Nature or another journal's style. The references are saved inside the Word file.

![A document with numbered citations and a bibliography, with the References window listing four papers](docs/images/references.png)

## Supporting Information, compiled as you type

An **SI Project** holds a paper's Supporting Information: every compound with its structure, procedure, yield, NMR data, HRMS and spectra, checked as you enter them, with a live preview of the finished document beside them. It compiles to Word or PDF, and in the desktop app several people can work on the same project from a shared folder and review each other's changes.

![An SI project: the list of sections and compounds on the left, a compound's data page in the middle and the live preview on the right](docs/images/si-project.png)

## Works with your AI assistant

Chemweave has a command line and an MCP server, so an assistant such as Claude can convert, draw and describe chemistry files. In the desktop app, **Live Link** lets it read the drawing you have open and add to it, only after you turn it on and say yes. [Command line and AI assistants](https://github.com/nathanohare/Chemweave/wiki/Command-Line) has the details.

## Your files, in their own formats

Nothing is locked away. Each of the five modes saves the file type its program uses, so you can send your files to anyone.

| Mode | Opens | Saves | Works with |
|---|---|---|---|
| Canvas | `.cdxml`, `.cdx`, `.mol`, `.rxn`, `.mrv`, `.ket`, `.cml` and more | `.cdxml`, `.cdx`, `.mol`, `.sdf`, `.rxn` and more | ChemDraw. A ChemDraw file you open keeps everything you didn't change exactly as ChemDraw wrote it. Copy and paste with ChemDraw on Windows. |
| Presentation and Design | `.pptx` | `.pptx` | PowerPoint |
| Document | `.docx`, `.doc`, `.rtf`, `.odt` | `.docx`, `.rtf`, `.odt` | Word |
| Spreadsheet | `.xlsx`, `.xlsm`, `.xls`, `.ods`, `.csv`, `.sdf` | `.xlsx`, `.xlsm`, `.csv`, `.sdf` | Excel |
| SI Project | `.chemsi` | `.chemsi` (compiles to `.docx` and PDF) | Any program, since the project is a zip of plain files |

In Word, PowerPoint and Excel your structures show as sharp pictures; open the file in Chemweave again and they are editable structures, even after Office has saved it. Drawings also export as PDF, PNG, TIFF, SVG, EMF and EPS. [Files and sharing](https://github.com/nathanohare/Chemweave/wiki/Files-and-Sharing) has the details.

## Install

Download the installer for your computer from the **[latest release](https://github.com/nathanohare/Chemweave/releases/latest)**:

- **Windows**: the file ending in `x64-setup.exe`. The installer is signed, but Windows may still show **"Windows protected your PC"** while a new release has had few downloads: click **More info**, check that the publisher is not "Unknown publisher", then click **Run anyway**. It installs for you alone, so it doesn't need administrator rights. To run it from a flash drive or a folder without installing anything, take `x64-portable.zip` instead and unzip it ([portable copy](https://github.com/nathanohare/Chemweave/wiki/Getting-Started#windows-without-installing-portable-copy)).
- **macOS** (Apple silicon or Intel, macOS 12.3 or newer): the file ending in `universal.dmg`. Open it and drag **Chemweave** into **Applications**. The app is signed and notarized by Apple, so it opens without a warning.
- **Linux**: the `.AppImage` (any distribution), `.deb` (Ubuntu, Debian) or `.rpm` (Fedora).
- **iPad**: the iPad app is in testing through Apple's TestFlight. Install the free **[TestFlight](https://apps.apple.com/app/testflight/id899247664)** app from the App Store, then open **[this invitation](https://testflight.apple.com/join/hMdcFJBH)** on the iPad and tap **Accept**, then **Install**. TestFlight offers each new test version as it comes out. Draw with an Apple Pencil or your finger; see [Pen and touch](https://github.com/nathanohare/Chemweave/wiki/Keyboard-and-Mouse#pen-and-touch-tablets).

Once installed, Chemweave keeps itself up to date: it offers each new version when it starts. [Getting started](https://github.com/nathanohare/Chemweave/wiki/Getting-Started) has the details.

## Learn it

The **[user guide](https://github.com/nathanohare/Chemweave/wiki)** covers each mode, every shortcut key, and the files it reads and writes. Inside Chemweave, **Help ▸ Keyboard Shortcuts and Tips** lists the most used keys, and the **Search** box at the top (Alt+Q) finds any command by name.

Asking an AI assistant to move your Supporting Information into an SI project? Give it [Importing an SI with an AI assistant](https://github.com/nathanohare/Chemweave/wiki/SI-Import-with-AI) (in Chemweave: **Help ▸ Copy Guide for AI Assistants**).

## Feedback

Ideas, problems and questions are welcome. In Chemweave, use **Help ▸ Send Feedback**: it sends your report straight to the team, no account needed, and you choose whether it stays private or appears on the public [issues](https://github.com/nathanohare/Chemweave/issues) page. See [Feedback, problems and ideas](https://github.com/nathanohare/Chemweave/wiki/Feedback).

## Support Chemweave

Chemweave is free and always will be. If it saves you time, you can help keep it going by **[sponsoring its development on GitHub](https://github.com/sponsors/nathanohare)**, monthly or once. In Chemweave, it's **Help ▸ Support Chemweave**.

## Try it

**[▶ Try Chemweave in your browser](https://nathanohare.github.io/Chemweave/)**, or **[download the desktop app](https://github.com/nathanohare/Chemweave/releases/latest)** for Windows, macOS or Linux, or **[join the iPad test](https://testflight.apple.com/join/hMdcFJBH)**.

## For developers

Chemweave is written in TypeScript and runs as a [Tauri](https://tauri.app) desktop app, with [RDKit](https://www.rdkit.org) for the chemistry. [For developers](https://github.com/nathanohare/Chemweave/wiki/For-Developers) explains how to run it from the source code, how releases are made, and where things are in the code; [TECH-DECISION.md](TECH-DECISION.md) explains why it is built this way.

## License

Chemweave is free software: you can use, share and change it under the terms of the [GNU General Public License](LICENSE), version 3 or (at your option) any later version. It comes with no warranty. An [additional permission](APP-STORE-EXCEPTION.md) allows it to be distributed through Apple's App Store and TestFlight.

Everything it uses is free and open source, and keeps its own license: RDKit (BSD-3-Clause), OPSIN (MIT), cdxmorph (MIT), Tauri (MIT or Apache-2.0), the bundled fonts (SIL Open Font License) and others listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Reaction animation (Chemistry ▸ Animate ▸ Animate Reaction) is based on [cdxmorph](https://github.com/rshenvi/cdxmorph) by Ryan Shenvi (Shenvi Lab), used with permission.

ChemDraw is a trademark of Revvity Signals Software, Inc. Chemweave is not made by, connected with or endorsed by Revvity; it reads and writes ChemDraw's published CDXML and CDX file formats so that your files work in both.

Microsoft, Word, Excel, PowerPoint and Office are trademarks of the Microsoft group of companies. Chemweave is not made by, connected with or endorsed by Microsoft.
