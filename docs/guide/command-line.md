# Command line and AI assistants

Chemweave has a command line for converting, drawing and describing chemistry files without opening the window, and an MCP server so that an AI assistant (Claude, or any program that speaks the Model Context Protocol) can do the same. Both use the app's own file readers and writers, so a file made this way is the same as one saved from the app.

To get it, either:

- **Claude Desktop:** download `chemweave-<version>.mcpb` from the newest release on the [Releases page](https://github.com/nathanohare/Chemweave/releases) and open it; Claude Desktop asks whether to install it, and its tools then appear in Claude (below). Nothing else is needed: Claude Desktop runs it with the Node.js it comes with.
- **The command line:** with [Node.js](https://nodejs.org) 20.19, 22.12, 24 or newer, download `chemweave-<version>.tgz` from the same release and install it with `npm install -g chemweave-<version>.tgz`; then `chemweave --help`.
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

**Writes:** the same chemistry formats, plus SVG, PNG, EMF and PDF pictures cut to the drawing. PNG pictures are 300 dpi with a transparent background unless you add `--dpi` or `--background white`; they are drawn from the SVG picture with the fonts the app puts in PDFs: its own free fonts, the stand-ins with the same letter widths for Arial, Times New Roman, Courier New, Calibri and Cambria (Arimo, Tinos, Cousine, Carlito, Caladea), and the Noto fonts for arrows, signs and other scripts. A character none of these has (such as the subscript digits ₂ and ₃, which drawings normally make as small letters instead) is drawn as an empty box, and the command says which. Fonts installed on your computer are not used, so a picture can differ slightly from **File ▸ Export** in the app. Each record of an SD file or line of a SMILES file is its own structure (a salt or mixture on one line, such as `[Na+].[Cl-]`, is one compound): converting one to a drawing format writes one file per structure, named after the record (`--out-dir` says where), while converting to .sdf or .smi keeps them in one file. SD files keep each record's name and its data fields (such as `> <CAS>`) when written as SD files again; other formats leave the data fields out.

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

`chemweave mcp` runs a Model Context Protocol server on standard input and output. In Claude Desktop, the `.mcpb` extension above sets it up. For other assistants, add it to their MCP settings as a command: in Claude Code, `claude mcp add chemweave -- chemweave mcp` once the command line is installed (or, with a copy of the source code, `claude mcp add chemweave -- node /path/to/Chemweave/dist-cli/chemweave.mjs mcp`); in an assistant that reads a JSON settings file:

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

Paths are files on your computer, relative to the folder the server was started in unless they are full paths. The server reads any file it is asked to and writes where it is told, but never replaces an existing file unless the assistant passes `"overwrite": true`, and never replaces the file it is reading, so check what your assistant asks before allowing it.
