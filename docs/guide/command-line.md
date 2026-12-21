# Command line and AI assistants

Chemweave has a command line for converting, drawing and describing chemistry files without opening the window, and an MCP server so that an AI assistant (Claude, or any program that speaks the Model Context Protocol) can do the same. Both use the app's own file readers and writers, so a file made this way is the same as one saved from the app.

To get it, either:

- **Claude Desktop:** download `chemweave-<version>.mcpb` from the newest release on the [Releases page](https://github.com/nathanohare/Chemweave/releases) and open it; Claude Desktop asks whether to install it, and its tools then appear in Claude (below). Nothing else is needed: Claude Desktop runs it with the Node.js it comes with.
- **The command line:** with [Node.js](https://nodejs.org) 20.19, 22.12, 24 or newer, `npm install -g chemweave`; then `chemweave --help`. To try it without installing, `npx chemweave --help`. (Each release also has `chemweave-<version>.tgz`, which installs the same way: `npm install -g chemweave-<version>.tgz`.)
- **From the source code:** in a copy of the repository, `npm install`, `npm run build:cli`, then `node dist-cli/chemweave.mjs --help`.

## Commands

| Command | What it does |
|---|---|
| `chemweave convert <file>... --to <format>` | Converts files. Each is written beside its input (or in `--out-dir`) with the new extension. With one input, `-o <file>` names the output, and the format comes from its extension. |
| `chemweave draw <SMILES or name>... -o <file>` | Draws the structures side by side in one drawing and saves it. Each is read as SMILES first, then as a chemical name. `--smiles` or `--name` reads them only one way. |
| `chemweave info <file, SMILES or name>...` | Each structure's formula, molecular weight, exact mass, SMILES, InChI and InChIKey. `--json` prints them as JSON. A numbered repeat group (brackets labeled 3) is drawn out first, as in the Analysis panel, so CH3–[CH2CH2]3–CH3 is described as octane. One too big to draw out (up to 1,000,000 units) is counted unit by unit: formula and masses but no SMILES or InChI, with a line (`note` in the JSON) saying so. A structure that can't be counted either way gets an error and no formula. Each structure is numbered as `chemweave stereo --structure` counts them (`structure` in the JSON); a salt grouped with its counterions (Format ▸ Group) is listed once, with the counterions' numbers (`includes`). |
| `chemweave figure <type> [<settings>] -o <file>` | Adds a figure object (below) to a new drawing, or to the drawing given with `--input` (`--index <n>` picks one of its drawings), and saves it. The settings are JSON, typed in or in a `.json` file. |
| `chemweave stereo <file> -o <file>` | Sets a structure's chiral flag (`--flag abs`, `rel`, `rac` or `none`) and enhanced stereo groups (`--groups '[{"type": "and", "group": 1, "atoms": [2, 5]}]'`), as **Chemistry ▸ Stereo ▸ Chiral Flag** and **Chemistry ▸ Stereo ▸ Stereo Group** do. Atoms are numbered from 1 in the order the file holds them, as in the structure's molfile and in `chemweave objects` (for a structure drawn from SMILES, the SMILES's order; a 3-D molfile is laid flat and its hydrogen atoms are left out, so they are not counted); left out, a group takes all its stereocenters. `--structure <n>` picks a structure other than the first, `--index <n>` a drawing other than the first. |
| `chemweave save <file> -o <file>` | Saves one drawing (`--index <n>` picks which) in any format written here; `--v3000` writes molfiles, SD files and reaction files as V3000 even when V2000 could hold them, `--chemdraw-objects` saves structures in PowerPoint and Word files as ChemDraw objects instead of pictures, and `--dpi` and `--background` set a PNG picture's resolution and background. `figure` and `stereo` take these options too. Figure objects are left out of the chemistry formats (molfile, SD, SMILES, RXN, Marvin, Ketcher, CML), and the command says so. A numbered repeat group (brackets labeled 3) is drawn out in these formats, so CH3–[CH2CH2]3–CH3 is written as octane; a molfile also keeps its brackets and number. One too big to draw out is kept with its brackets and number in a molfile; a Marvin, Ketcher, CML or reaction file (or a drawing of several structures saved as an SD file) has no brackets to keep, so it is written there as one unit, and the command says so; a structure left out of a SMILES file is listed with the reason. |
| `chemweave objects <file>` | Lists the drawing's objects as the app selects them: each figure (its parts counted, not listed), structure, text, arrow and shape, with its box in points. `--json` prints them as JSON. |
| `chemweave compare <original> <copy>` | Compares a drawing with a copy another program saved (below). `--original-index <n>` and `--copy-index <n>` pick a drawing of a file that holds several; `--all` lists the objects that are the same too; `--json` prints every row; `--tolerance <points>` sets how far an object may move and still be the same (3 when left out). Ends with exit code 0 when every object is the same, 1 when anything differs, 2 when the command is given wrongly and 3 when a file can't be read or compared. |
| `chemweave sampler --out-dir <folder>` | Writes the CDXML sampler and the figure sampler (below). `--which cdxml` or `--which figures` writes only one; `--split` also writes each section of the CDXML sampler in a file of its own; `--cdx` writes each file as CDX too. |
| `chemweave formats` | The formats read and written. |
| `chemweave mcp` | Starts the MCP server (below). |

A Word, PowerPoint, CML or Marvin file with parts nested more than 2,000 levels deep is refused (real files nest a few dozen; deeper ones are slow to read here); `--max-nesting <levels>` sets another limit, up to the app's 5,000. A ChemDraw file is read to 1,000 levels, as in the app, or to a lower `--max-nesting`. Files that already exist are never replaced unless you add `--force`, and the file being read is never replaced, even with `--force`. `-o -` writes to the screen (standard output) instead of a file, for `figure`, `stereo` and `save`; a binary file (PNG, CDX, EMF, PDF, PowerPoint or Word) is only sent there when standard output goes into another program or a file. When a file holds several drawings and no `--index` is given, the first (index 0) is used and the command says so. A command given wrongly ends with exit code 2. Records of an SD or SMILES file that can't be read are left out and listed by record or line number, and the command then ends with exit code 1.

**Reads:** ChemDraw (.cdxml, .cdx), molfiles (.mol), SD files (.sdf), SMILES lists (.smi), reaction files (.rxn), Marvin (.mrv), Ketcher (.ket), CML (.cml) and ChemDoodle JSON (.json), and the drawings in PowerPoint (.pptx: one per slide, numbered by the slide's place, so `--index 2` is always the third slide; an empty slide is reported as empty) and Word (.docx: one per drawing, picture or ChemDraw object) files, and the macro-enabled files, templates and slide shows that are the same packages (.pptm, .potx, .potm, .ppsx, .ppsm, .docm, .dotx, .dotm).

**Writes:** the same chemistry formats, SVG, PNG, EMF and PDF pictures cut to the drawing, and PowerPoint (.pptx: the drawing on one blank wide slide) and Word (.docx: the drawing as the document's one figure) files, made by the app's own writers. They hold the same pictures, ChemDraw objects (with `--chemdraw-objects`), SMILES alt text and fonts as the files the app saves: the pictures Office shows are made as the PNG pictures are (below), and the app's own fonts the drawing uses are put inside the files. A PowerPoint file takes the drawing's style as its slide master's drawing style. A picture with a removed background or sharpening (Picture Format settings that Office can't do itself, and the command line has no canvas to apply) is saved in a PowerPoint file as the original photo, whole, with its settings kept for Chemweave, and the command says so; open the file in Chemweave and save it again to apply them. The other Picture Format settings (brightness, contrast, recolor, Crop to Shape, Transparent Color) are written as Office's own in a PowerPoint file. A Word file holds the drawing as one picture drawn by the command line, which does not apply Picture Format settings: a picture cut to a shape (Crop to Shape), with its background removed or with a Transparent Color is left out of it, and one with brightness, contrast, recolor, sharpening or transparency is saved as the plain photo, without them. The command says so for each of the two kinds; when the drawing holds nothing else, the Word file holds a gray box in its place. Open the drawing in Chemweave and save it as a Word file there to apply them. A cropped picture is left out of an SVG file, with a note, because the SVG would keep the part cropped away; PNG keeps only the part shown. PNG pictures are 300 dpi with a transparent background unless you add `--dpi` or `--background white`; they are drawn from the SVG picture with the fonts the app puts in PDFs: its own free fonts, the stand-ins with the same letter widths for Arial, Times New Roman, Courier New, Calibri and Cambria (Arimo, Tinos, Cousine, Carlito, Caladea), and the Noto fonts for arrows, signs and other scripts. A character none of these has (such as the subscript digits ₂ and ₃, which drawings normally make as small letters instead) is drawn as an empty box, and the command says which. Fonts installed on your computer are not used, so a picture can differ slightly from **File ▸ Export** in the app. Each record of an SD file or line of a SMILES file is its own structure (a salt or mixture on one line, such as `[Na+].[Cl-]`, is one compound): converting one to a drawing format writes one file per structure, named after the record (`--out-dir` says where), while converting to .sdf or .smi keeps them in one file. SD files keep each record's name and its data fields (such as `> <CAS>`) when written as SD files again; other formats leave the data fields out. A record with data fields keeps its hydrogen atoms and its atom order when written as SD again, so data fields numbered by atom (such as partial charges) still match the right atoms; if that can't be kept, the command says so.

Examples:

```
chemweave convert scheme.cdx --to cdxml
chemweave convert library.sdf --to svg --out-dir pictures
chemweave convert scheme.cdxml --to png --dpi 600 --background white
chemweave draw "CC(=O)Oc1ccccc1C(=O)O" "ethyl acetate" -o compounds.cdxml
chemweave info scheme.cdxml
```

### Figure objects

`chemweave figure` and the MCP tool `add_figure` make the same objects as the app's **Insert** commands, with the same code, so a TLC plate is one TLC plate that opens for editing, not loose ovals and lines. Each takes simple settings (all optional unless said):

| Type | What it makes | Settings |
|---|---|---|
| `tlc` | TLC plate | `lanes` (`[{"label": "SM", "spots": [0.55, {"rf": 0.3, "strength": "faint", "streak": true}]}]`), `solvent`, `stain` (`pencil`, `uv`, `kmno4`, `anisaldehyde`, `cam`, `pma`, `vanillin`, `ninhydrin`, `iodine`), `show_rf`, `lines` |
| `gel` | Electrophoresis gel | `lanes` (`[{"label": "M", "ladder": "1kb"}, {"label": "1", "bands": [3, 1.2]}]`), `unit` (`bp`, `kb`, `kDa`; DNA markers are converted to it, and protein markers need a gel of their own), `dye`, `note` |
| `mo` | MO diagram | `atoms` (`["N", "N"]`), or `molecule` (`H2O`, `NH3`, `CO2`, `BF3`…), or `levels` (`[{"column": "left", "label": "2p", "energy": 0.6, "orbitals": 3, "electrons": 4}]`) with `titles`; with `atoms` or `molecule`, `electrons` sets the electron count, no more than its orbitals hold |
| `energy` | Reaction energy diagram | `levels` (`[{"label": "SM", "energy": 0}, {"label": "TS‡", "energy": 22}]`) or `paths` (`[{"name": "catalyzed", "levels": [...]}]`), `quantity`, `unit`, `style` (`levels` or `curve`), `barrier`, `theory` |
| `torsion` | Torsional energy chart | `smiles` (needed), `bond` (two different whole atom numbers counted from 1 in the SMILES; left out, the first single bond between two inner atoms), `step` (degrees, a number that divides 360; 10 when left out), `points` (`[{"phi": 0, "energy": 5.1}]`, energies from another program instead of the scan, in the chart's `unit`: kcal/mol when left out, or kJ/mol) |
| `newman` | Newman or sawhorse projection, with the structure it shows | `smiles` (needed), `bond`, `dihedral` (degrees between the largest groups, drawn at that angle; left out, the most stable conformer), `kind` (`newman` or `sawhorse`) |
| `crystal` | Crystal structure | `cif` (the CIF file's text) or `cif_path` (a file that is never written to, even with `--force`), `block`, `style` (`ortep`, `ball`, `stick`, `fill`, `wire`), `hydrogens`, `labels` |
| `equation` | Equation | `tex` (needed: LaTeX), `size`, `font`, `color` |
| `chart` | Chart | `kind` (`column`, `bar`, `line`, `area`, `scatter`, `pie`, `combo`, `histogram`, `box`, `bubble`, `radar`), `data` (a table with a header row: `[["Catalyst", "Yield (%)"], ["A", 78]]`), `title`, `x_title`, `y_title`, `y2_title` (combo) |

Every type also takes `width` and `height` (points) and `at` (`{"x": 36, "y": 300}`, its top left corner; left out, it goes below what is drawn). Torsion charts and Newman projections are calculated with the MMFF94s+ force field, as in the app, for structures of up to 40 atoms other than hydrogen; the work for one structure is stopped after 60 seconds (give a larger `step`, or the energies as `points`), and the MCP server goes on answering meanwhile; xTB needs the desktop app with the xtb program, so it isn't offered here. Text in figures is measured with Arial's published widths, as the app's exported pictures are. In the app **Insert ▸ Equation** puts an equation on a slide, design or document; in a drawing made here it is a picture that keeps its LaTeX, and Chemweave draws the equation again from its LaTeX on opening. LaTeX commands not known here are shown as typed, and the command says which; unbalanced braces are an error. A `chart`'s `y2_title` titles the second axis of a `combo` chart, and each kind starts with the axis titles **Insert ▸ Chart** gives it.

### Comparing a round trip

`chemweave compare` and the MCP tool `compare_drawings` check what another program kept: give the file as written here and the copy ChemDraw, PowerPoint or Word saved from it. Each object of the original is **the same**, **changed** (moved or resized by more than the tolerance, its text or its settings changed: the reasons are listed), **changed kind** (in its place the copy has objects of other kinds, such as a TLC plate that came back as loose ovals, lines and text, or a crystal structure that came back as a plain picture), or **lost**; objects only the copy has are **added**. How far the copy as a whole moved on the page is taken off first. An arrow with one head that points the other way (a line, a two-headed or an equilibrium arrow drawn the other way round is the same), a crystal structure whose atoms moved, a chart whose title, axes, fonts, alt text or series (color, line, markers, trendline) changed, and a figure resized, rotated or flipped in Word are **changed**. Structures are numbered the same way in `info`, `objects` and `stereo`: a figure's own atoms are not a structure, and a structure inside a plain frame is.

### Samplers

`chemweave sampler` and the MCP tool `build_sampler` write test files to open in other programs: the CDXML sampler (`cdxml-sampler.cdxml`, every object of the CDX and CDXML specification and every value its property pages list, built from the specification) and the figure sampler (`figure-<type>.cdxml` for each figure type, and `figure-sampler.cdxml` with all of them).

Names are read by OPSIN, as **Name to Structure** does in the app, and structures are laid out as pasted SMILES are; the drawing is in the ACS Document 1996 style. Open the file in Chemweave to change anything.

## MCP server for AI assistants

`chemweave mcp` runs a Model Context Protocol server on standard input and output. In Claude Desktop, the `.mcpb` extension above sets it up. For other assistants, add it to their MCP settings as a command: in Claude Code, `claude mcp add chemweave -- npx -y chemweave mcp` (or `claude mcp add chemweave -- chemweave mcp` once the command line is installed; or, with a copy of the source code, `claude mcp add chemweave -- node /path/to/Chemweave/dist-cli/chemweave.mjs mcp`); in an assistant that reads a JSON settings file:

```json
{
  "mcpServers": {
    "chemweave": { "command": "chemweave", "args": ["mcp"] }
  }
}
```

The assistant then has these tools:

| Tool | What it does |
|---|---|
| `read_drawing` | Reads a file and reports each drawing's objects, text, and each structure's SMILES, formula, masses, InChI and InChIKey, with its number as `set_stereo` counts structures (50 drawings at a time; `offset` pages through a big file). |
| `convert_file` | Converts a file to another format: into one file (`output`), or one file per structure in a folder (`output_dir`). |
| `draw_structures` | Draws structures from SMILES or names into one drawing, saves it, and shows the assistant a picture of it to check. |
| `view_drawing` | Shows the assistant a picture of a file, so it can see the layout, labels and arrows. |
| `structure_info` | Describes a SMILES string or name without saving anything. |
| `list_formats` | The formats read and written. |
| `add_figure` | Adds a figure object (a TLC plate, gel, MO diagram, energy diagram, torsion chart, Newman projection, crystal structure, equation or chart; see **Figure objects**) to a drawing or a new one, saves it, and shows the assistant a picture. |
| `set_stereo` | Sets a structure's chiral flag and enhanced stereo groups, and saves the drawing. |
| `save_drawing` | Saves a drawing in any format written here, with V3000 molfiles and ChemDraw objects in Office files on request. |
| `describe_objects` | Lists a drawing's objects, each with its kind, box, text and what tells it apart. |
| `compare_drawings` | Compares a drawing with a copy another program saved, object by object (see **Comparing a round trip**). |
| `build_sampler` | Writes the CDXML sampler and the figure sampler into a folder. |
| `app_list_tabs` | Lists the tabs open in the Chemweave window (live link, below). |
| `app_read_drawing` | Reads the drawing in an open tab (the one in front unless told otherwise): what is in it, the structures selected there, and a picture. |
| `app_add_structures` | Draws structures from SMILES or names in the tab in front, or in place of the selected structures. |
| `app_add_file` | Adds the drawing from a file (such as a scheme it made with `draw_structures`) to the tab in front. |
| `app_add_text` | Adds text to the tab in front: a text box on a drawing, or after the selection in a document. |
| `app_read_si` | Reads an open SI Project: its sections, general procedures, each compound's printed ID, name and fields with their values and flags, and the Warnings page's warnings (one compound or one section when asked). |
| `app_set_si_field` | Sets one field of one compound in the SI Project in front, in the form its files keep it (a structure may be given as SMILES or a name). |
| `app_add_si_nmr` | Adds NMR peak reports to one compound, or to many at once, filling an empty report of that nucleus first, each with an optional label. |
| `app_flag_si_field` | Flags a field of a compound for you to check, or resolves its flag. |

Paths are files on your computer, relative to the folder the server was started in unless they are full paths. The server reads any file it is asked to and writes where it is told, but never replaces an existing file unless the assistant passes `"overwrite": true`, and never replaces the file it is reading, so check what your assistant asks before allowing it.

## Live link: the assistant and the open window

The `app_` tools work with the Chemweave desktop app while it is open, so an assistant can look at what you are drawing and add to it. They are off until you turn on **Edit ▸ Settings ▸ AI and Online ▸ Live Link** (the browser and iPad versions can't do this). Then:

- The first time an assistant sends a request, Chemweave asks: **Allow This Time** (until Chemweave closes or the link is turned off), **Always Allow** (remembered for that assistant; uncheck it on the Live Link page to be asked again), or **Don't Allow** (refused until Chemweave closes or the link is turned off). Enter picks Don't Allow. An assistant is known by the name it gives itself, such as Claude Desktop or Claude Code, which Chemweave can't check; one that gives no name can only be allowed one time. While Chemweave asks, the assistant is told at once that it is waiting for your approval, and its request is not carried out, even if you allow it: the assistant says so in its chat, and once you have allowed it, you ask it to try again. Chemweave asks about one assistant at a time, and waits a few seconds before asking again about one whose question you closed without answering. If Chemweave isn't the window in front when it asks, its taskbar button flashes (on a Mac, its Dock icon bounces).
- It can list your tabs and read the drawing in any Canvas tab, and in a Presentation or Design tab while it is in front. It can read any open SI Project (as saved: not what you are half-way through typing), and fill in fields, NMR reports and flags of the one in front, but not while you are typing in it, answering a window or showing slides: each change is one step of **Undo**. It never replaces text you typed, or resolves a flag someone else raised, unless it says **replace** (it should ask you first); each value is checked as the page checks it, and a value with problems saves nothing; a change that fails part way is taken back. Nothing changes in a project open read-only. Compounds are named by their printed ID or internal id. It changes only the tab in front, where you can see it, and not while you are dragging, typing (in a text box or an atom's label), answering a window, drawing a structure for a cell or the Knowledge Base, showing slides, or looking at the Slide Master, Slide Sorter, Outline View or Notes Page; an AI assistant asked to add text to a document that is protected against changes is told that nothing was added. Text boxes and shapes you hid (Selection Pane, Layers) are not sent when it reads a drawing, and only the tab in front has a selection. Each change is one step of **Undo**, its new structures are selected, and a message says which assistant made it. With **replace**, each structure with a selected atom is replaced whole.
- What it reads (tab names, text, structures) goes to the assistant and the AI service behind it, and text in a drawing can try to steer an assistant that reads it, so use the link with drawings you trust.
- Chemweave listens on this computer only. Each time the link is turned on it makes a new secret key and writes it, with the port it listens on, to `live-link.json` in its settings folder, which only your user account can read; the MCP server reads the key from there. Requests from web pages are refused. Any program running as you could read that file and use the link under any name, so allow only assistants you expect, and turn the link off when you aren't using it.
- In a portable copy, the settings are in its **Chemweave Data** folder: set the environment variable `CHEMWEAVE_LIVE_FILE` to the full path of `live-link.json` there, in the MCP server's settings, so it can find the app. Don't turn the link on in a portable copy kept on a shared drive, where other people can read that folder.
