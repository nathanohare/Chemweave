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
| `chemweave info <file, SMILES or name>...` | Each structure's formula, molecular weight, exact mass, SMILES, InChI and InChIKey. `--json` prints them as JSON. |
| `chemweave formats` | The formats read and written. |
| `chemweave mcp` | Starts the MCP server (below). |

Files that already exist are never replaced unless you add `--force`, and the file being read is never replaced, even with `--force`. `-o -` writes to the screen (standard output) instead of a file. Records of an SD or SMILES file that can't be read are left out and listed by record or line number, and the command then ends with exit code 1.

**Reads:** ChemDraw (.cdxml, .cdx), molfiles (.mol), SD files (.sdf), SMILES lists (.smi), reaction files (.rxn), Marvin (.mrv), Ketcher (.ket), CML (.cml) and ChemDoodle JSON (.json).

**Writes:** the same chemistry formats, plus SVG, PNG, EMF and PDF pictures cut to the drawing. PNG pictures are 300 dpi with a transparent background unless you add `--dpi` or `--background white`; they are drawn from the SVG picture with the fonts the app puts in PDFs: its own free fonts, the stand-ins with the same letter widths for Arial, Times New Roman, Courier New, Calibri and Cambria (Arimo, Tinos, Cousine, Carlito, Caladea), and the Noto fonts for arrows, signs and other scripts. A character none of these has (such as the subscript digits ₂ and ₃, which drawings normally make as small letters instead) is drawn as an empty box, and the command says which. Fonts installed on your computer are not used, so a picture can differ slightly from **File ▸ Export** in the app. Each record of an SD file or line of a SMILES file is its own structure (a salt or mixture on one line, such as `[Na+].[Cl-]`, is one compound): converting one to a drawing format writes one file per structure, named after the record (`--out-dir` says where), while converting to .sdf or .smi keeps them in one file. SD files keep each record's name and its data fields (such as `> <CAS>`) when written as SD files again; other formats leave the data fields out. A record with data fields keeps its hydrogen atoms and its atom order when written as SD again, so data fields numbered by atom (such as partial charges) still match the right atoms; if that can't be kept, the command says so.

Examples:

```
chemweave convert scheme.cdx --to cdxml
chemweave convert library.sdf --to svg --out-dir pictures
chemweave convert scheme.cdxml --to png --dpi 600 --background white
chemweave draw "CC(=O)Oc1ccccc1C(=O)O" "ethyl acetate" -o compounds.cdxml
chemweave info scheme.cdxml
```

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
| `read_drawing` | Reads a file and reports each drawing's objects, text, and each structure's SMILES, formula, masses, InChI and InChIKey (50 drawings at a time; `offset` pages through a big file). |
| `convert_file` | Converts a file to another format: into one file (`output`), or one file per structure in a folder (`output_dir`). |
| `draw_structures` | Draws structures from SMILES or names into one drawing, saves it, and shows the assistant a picture of it to check. |
| `view_drawing` | Shows the assistant a picture of a file, so it can see the layout, labels and arrows. |
| `structure_info` | Describes a SMILES string or name without saving anything. |
| `list_formats` | The formats read and written. |
| `app_list_tabs` | Lists the tabs open in the Chemweave window (live link, below). |
| `app_read_drawing` | Reads the drawing in an open tab (the one in front unless told otherwise): what is in it, the structures selected there, and a picture. |
| `app_add_structures` | Draws structures from SMILES or names in the tab in front, or in place of the selected structures. |
| `app_add_file` | Adds the drawing from a file (such as a scheme it made with `draw_structures`) to the tab in front. |
| `app_add_text` | Adds text to the tab in front: a text box on a drawing, or after the selection in a document. |
| `app_read_si` | Reads an open SI Project: its sections, general procedures, each compound's printed ID, name and fields with their values and flags, and the Warnings page's warnings (one compound or one section when asked). |
| `app_set_si_field` | Sets one field of one compound in the SI Project in front, in the form its files keep it (a structure may be given as SMILES or a name). |
| `app_add_si_nmr` | Adds NMR peak reports to one compound, or to many at once, filling an empty report of that nucleus first. |
| `app_flag_si_field` | Flags a field of a compound for you to check, or resolves its flag. |

Paths are files on your computer, relative to the folder the server was started in unless they are full paths. The server reads any file it is asked to and writes where it is told, but never replaces an existing file unless the assistant passes `"overwrite": true`, and never replaces the file it is reading, so check what your assistant asks before allowing it.

## Live link: the assistant and the open window

The `app_` tools work with the Chemweave desktop app while it is open, so an assistant can look at what you are drawing and add to it. They are off until you turn on **Edit ▸ Settings ▸ Live Link** (the browser and iPad versions can't do this). Then:

- The first time an assistant sends a request, Chemweave asks: **Allow This Time** (until Chemweave closes or the link is turned off), **Always Allow** (remembered for that assistant; uncheck it on the Live Link page to be asked again), or **Don't Allow** (refused until Chemweave closes or the link is turned off). Enter picks Don't Allow. An assistant is known by the name it gives itself, such as Claude Desktop or Claude Code, which Chemweave can't check; one that gives no name can only be allowed one time. While Chemweave asks, the assistant is told at once that it is waiting for your approval, and its request is not carried out, even if you allow it: the assistant says so in its chat, and once you have allowed it, you ask it to try again. Chemweave asks about one assistant at a time, and waits a few seconds before asking again about one whose question you closed without answering. If Chemweave isn't the window in front when it asks, its taskbar button flashes (on a Mac, its Dock icon bounces).
- It can list your tabs and read the drawing in any Canvas tab, and in a Presentation or Design tab while it is in front. It can read any open SI Project (as saved: not what you are half-way through typing), and fill in fields, NMR reports and flags of the one in front, but not while you are typing in it, answering a window or showing slides: each change is one step of **Undo**. It never replaces text you typed, or resolves a flag someone else raised, unless it says **replace** (it should ask you first); each value is checked as the page checks it, and a value with problems saves nothing; a change that fails part way is taken back. Nothing changes in a project open read-only. Compounds are named by their printed ID or internal id. It changes only the tab in front, where you can see it, and not while you are dragging, typing (in a text box or an atom's label), answering a window, drawing a structure for a cell or the Knowledge Base, showing slides, or looking at the Slide Master, Slide Sorter, Outline View or Notes Page; an AI assistant asked to add text to a document that is protected against changes is told that nothing was added. Text boxes and shapes you hid (Selection Pane, Layers) are not sent when it reads a drawing, and only the tab in front has a selection. Each change is one step of **Undo**, its new structures are selected, and a message says which assistant made it. With **replace**, each structure with a selected atom is replaced whole.
- What it reads (tab names, text, structures) goes to the assistant and the AI service behind it, and text in a drawing can try to steer an assistant that reads it, so use the link with drawings you trust.
- Chemweave listens on this computer only. Each time the link is turned on it makes a new secret key and writes it, with the port it listens on, to `live-link.json` in its settings folder, which only your user account can read; the MCP server reads the key from there. Requests from web pages are refused. Any program running as you could read that file and use the link under any name, so allow only assistants you expect, and turn the link off when you aren't using it.
- In a portable copy, the settings are in its **Chemweave Data** folder: set the environment variable `CHEMWEAVE_LIVE_FILE` to the full path of `live-link.json` there, in the MCP server's settings, so it can find the app. Don't turn the link on in a portable copy kept on a shared drive, where other people can read that folder.
