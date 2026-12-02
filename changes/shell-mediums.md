Fixed: Chemistry: Structure to Name no longer puts the old name under a structure you edited (an element changed, say) while the name was being worked out.
Fixed: Chemistry: switching a Newman Projection's energy chart from GFN2-xTB to MMFF94s+ while a scan runs no longer keeps the MMFF94s+ energies as the xTB chart.
Fixed: Chemistry: changing how far a structure can be from an arrow (Scheme Settings) now changes the reaction roles at once, in Copy Reaction as RXN and Check Balance too.
Fixed: SI Project: if the note that a project has unsaved changes can't be written, it is written again at the next change, so a crash can't make Chemweave throw away the unsaved work.
Fixed: Compound Library: a structure added with a counterion typed as text and grouped with it (BF4− with its cation) keeps the counterion in its structure, formula and weight.
Fixed: Document: page numbers from a linked SI project now count the pages of its spectrum PDFs, as the compiled SI does.
Fixed: Document: a linked SI project whose ID table was changed in another program is noticed when you come back to Chemweave.
Fixed: Compound Library: Library Location now takes the PDFs attached to references to the new place; the PDFs at the old place are kept, and if one can't be copied the library stays where it was and says which.
Fixed: Chemistry: a structure edited while Attach Descriptors works out its masses gets its formula and masses worked out again, instead of keeping the old ones.
Fixed: Copy and paste: pasting an RXN reaction with a structure that can't be read no longer leaves the structures before it on the page.
Fixed: Chemistry: Clear Atom Map on a large selected structure is quick again.
Fixed: Chemistry: Number Compounds no longer stops responding when Start at is an enormous number; a start it can't count from (or a roman numeral past MMMCMXCIX) is refused with a message.
Fixed: Chemistry: Copy Reaction as RXN now copies a reaction with a structure too large to write as SMILES.
Fixed: Canvas: a WebP picture is no longer inserted on another slide or tab you switched to while it was being read.
Fixed: Files: Batch Convert no longer writes an empty file over the one you chose when nothing could be converted.
