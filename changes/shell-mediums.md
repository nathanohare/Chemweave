Fixed: Chemistry: Structure to Name no longer puts the old name under a structure you edited (an element changed, a group moved along the chain) while the name was being worked out.
Fixed: Chemistry: switching a Newman Projection's energy chart from GFN2-xTB to MMFF94s+ while a scan runs no longer keeps the MMFF94s+ energies as the xTB chart, and an xTB chart is worked out again after the xTB solvent changes.
Fixed: Chemistry: changing how far a structure can be from an arrow (Scheme Settings) now changes the reaction roles at once, in Copy Reaction as RXN and Check Balance, in which text counts as an arrow's, and in the guides for new arrow text.
Fixed: SI Project: if the note that a project has unsaved changes can't be written, it is tried again on its own every few seconds (then up to once a minute), at the next change and a last time when the project closes, so a crash after it is written can't make Chemweave throw away the unsaved work.
Fixed: Compound Library: a charged structure added with counterions grouped with it, drawn (Br−) or typed as text (BF4−), keeps them in its structure, formula and weight as one entry, as the Analysis panel counts it; structures found in files are read the same way (Find Structure in Files reads each file again once).
Fixed: Document: page numbers from a linked SI project now count the pages of its spectrum PDFs, as the compiled SI does, without drawing the PDFs each time.
Fixed: Document: a linked SI project whose ID table was changed in another program is noticed when you come back to Chemweave or switch to the linked document.
Fixed: Compound Library: Library Location now takes the PDFs attached to references to the new place; the PDFs at the old place are kept, a PDF that can't be read (here or there) or written stops the move and is named, and an empty or cut-short copy left there before is replaced.
Fixed: Chemistry: a structure edited while Attach Descriptors works out its masses gets its formula and masses worked out again, instead of keeping the old ones.
Fixed: Copy and paste: pasting an RXN reaction with a structure that can't be read no longer leaves the structures before it on the page, or the file's text in a text box; a reaction paste that fails part way is taken back whole.
Fixed: Chemistry: Clear Atom Map on a large selected structure is quick again.
Fixed: Chemistry: Map Atoms no longer slows down on a large structure.
Fixed: Chemistry: Number Compounds no longer stops responding, or gives two compounds one ID, when Start at is an enormous number; a start past a billion, or roman numerals that would run past MMMCMXCIX, is refused with a message.
Fixed: SI Project: Fill from Pattern refuses a start too large to count from (a number of hundreds of digits gave "Infinity" IDs).
Fixed: Chemistry: Copy Reaction as RXN now copies a reaction with a structure too large to write as SMILES.
Fixed: Assistant: a structure too large to write as SMILES is sent as its name in a reaction, instead of being left out.
Fixed: Canvas: a WebP picture is no longer inserted on another slide or tab you switched to while it was being read.
Fixed: Files: Batch Convert no longer writes an empty file over the one you chose when nothing could be converted.
