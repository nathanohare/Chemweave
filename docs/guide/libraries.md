# Your libraries and Find Structure in Files

This page covers the two libraries Chemweave keeps for you between sessions, shared by every file and every mode: your **reference library** and your **compound library**. It also covers **File ▸ Find Structure in Files…**, which searches a folder of your files for a structure.

## Where the libraries are kept

Both libraries live in one file. By default it is in Chemweave's own data folder (in the web version, the browser's storage for the page). In the desktop app, **Chemistry ▸ Compound Library ▸ Library Location…** (also **Library Location…** in the reference window) lets you keep it in a folder you pick instead, such as one in OneDrive or on a group drive. The folder then holds `Chem Illustrator Library.json` and a `Chem Illustrator Library PDFs` folder for attached PDFs (the names use Chemweave's earlier name). To back up the library, copy both.

Each save reads what is in the file first and merges it in, so two computers (or two people) using the same folder keep each other's changes. If both change the same reference or compound, the later change wins. Moving the library to a new folder merges what is already there with what you have. A reference or compound you changed since Chemweave opened is kept there even where the copy in the new folder is dated later than now, since that date can only come from a computer whose clock is ahead; the message after the move names those kept this way, references and compounds alike. Where the copy in the new folder differs and you changed yours, your PDF is copied beside it as `name-2.pdf` and the other file stays, so a reference that still shows it keeps it. If the file can't be read (it was cut short or emptied while syncing, or a newer version of Chemweave saved it), the library windows say so and the file is left as it is. Changes you make meanwhile are kept in memory and saved once the file can be read again; if you close Chemweave before that, it asks first. A library that couldn't be read since Chemweave started can't be moved. If the file is empty, **Library Location…** offers to start a new library in it.

## The reference library

**Insert ▸ Reference Manager…** (in a document, **References** tab ▸ **Manage References…**) opens the references window. **My Library** is the first group in it, above the references of each open file. Copy references from the library into a file, or from a file into the library, with **Copy to…** or by dragging them onto a group's name. A file keeps its own copy, so a file sent to someone else still has its references.

- **Add by DOI…** looks a reference up on Crossref. **Add by PubMed ID…** looks it up on PubMed (type the number, `PMID: 31234567`, or paste the PubMed link; several at once is fine, on lines of their own too); where PubMed gives no pages, as for an article in *Molecules*, the article number comes from Crossref. Both need the internet.
- **Add by Hand…**, **Import BibTeX / RIS…** and **Paste BibTeX / RIS…** work as they do for a file.
- With My Library selected, **Show** filters the list by collection or tag. **Collections…** makes, renames, nests and deletes collections. **Tags and Collections…** sets them for the references selected.
- **Attach PDF…** keeps a PDF with a reference (a 📎 shows in the list), and **Open PDF** opens it in your PDF reader.
- **Sync with Zotero…** brings your Zotero library in: its items, their tags and its collections. It needs your Zotero user number (or a group's number or link) and an API key with read access, made at zotero.org ▸ Settings ▸ Security. Each sync brings only what changed since the last one, and the references here are updated in place, keeping your PDFs and your own tags. The sync only reads from Zotero; nothing is written back to it.

## The compound library

**Chemistry ▸ Compound Library ▸ Compound Library…** opens the list of your compounds: a picture of each, its number, name, formula, mass and the files it appears in.

- **Add Selected** adds the structures selected in the drawing (or right-click a structure ▸ **Add to Compound Library**). The number under a structure comes with it. **Add by Name or SMILES…** adds one by its name, a SMILES string, a CAS RN or a pasted molfile. **Add Numbered from File** adds every numbered structure in the file showing. **Import SD File…** and **Export SD File…** move compounds to and from other programs.
- A compound already in the library is not added twice; its number or name is filled in if it had none. Cisplatin and transplatin, or the two enantiomers of an allene or a hindered biaryl, are kept as two compounds.
- A polymer (brackets labeled `n`) is kept with its brackets and listed as **Polymer**, with no formula or mass, since the number of units isn't given. **Contains Drawn Structure** and **Find in Files…** search its repeat unit and its end groups, each on its own, so butane isn't found in CH₃–[CH₂CH₂]ₙ–CH₃. Select a polymer to find the ones with the same repeat unit.
- **Edit…** (or double-click a compound) changes its number, name, other names, CAS number, tags and notes, and lists the files it is in with an **Open** button for each.
- **Contains Drawn Structure** shows only the compounds containing the structure selected in the drawing; **Show All** shows them all again. The tag list filters by tag.
- **Check Library…** (also in **Chemistry ▸ Compound Library**) finds compounds that older versions saved as another one: a racemate or relative configuration saved without its flag, which a racemate added now doesn't match, and a structure with a numbered repeat group saved with the group once (CH3–[CH2]4–CH3 as propane). It lists them, and **Repair** saves the ones you leave checked as they were drawn. One that may be right as it is, such as real propane seen in a file with that hexane, is marked and not checked; its "i" says why. Nothing is deleted: two that are then the same compound both stay, for you to edit or delete. **Undo Repair**, in the Compound Library until the app is closed, takes it back. What was lost is found in the files the compound appears in, so only those on this computer, in the desktop app, are checked, and not SI Projects.
- **Insert** (also **Insert ▸ Compound from Library…**) puts the compound in the file showing: in a drawing with its number under it, in a document as a drawing, in a spreadsheet in the cell selected.

When you save or open a file, the library notes which of its compounds are in that file (by structure), so a compound's **Files** list fills in as you work. AutoSave doesn't count.

## Find Structure in Files (desktop app)

**File ▸ Find Structure in Files…** searches a folder for a structure: ChemDraw drawings (`.cdxml`, `.cdx`), Word documents, PowerPoint presentations and Excel workbooks (templates and macro-enabled files too).

1. Choose the folder. Leave **And the folders inside it** checked to search those too.
2. Select a structure in the drawing and click **Use Selected**, or type a name or SMILES. From the compound library, **Find in Files…** starts with the compound selected.
3. Pick **Any structure containing it** (a substructure search, the default) or **Only the same structure**, and click **Search** (or press Enter). **Stop** stops a long search.

Each find says the file, where in it (the drawing, slide 3, figure 2, `Sheet1!B4`), the number under the structure if it has one, and whether it is the same structure or contains it. Double-click a find (or pick it and click **Open**) to open the file at that spot with the structure selected.

Files read once aren't read again until they change, so searching the same folder a second time is quick. That index is kept on this computer only. Up to 20,000 files are searched at a time; pick a smaller folder for more.

---

Next: [Getting started](getting-started.md) · [Canvas](drawing.md) · [Keyboard and mouse](keyboard-and-mouse.md) · [Presentation](slides.md) · [Document](documents.md) · [Spreadsheet](sheets.md) · [Design](design.md) · [Files and sharing](files-and-sharing.md) · [Feedback](feedback.md)
