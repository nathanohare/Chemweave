Fixed: Double-clicking or pressing Space on a structure that mixes shown and hidden or locked atoms no longer selects the hidden or locked atoms.
Fixed: With Lock Structures active, sketching with the pen just past the end of a locked bond is no longer refused when the stroke stays clear of the bond and its atoms.
Fixed: Ring Fill, Focal Point, Hapto Bond, and Variable Attachment now select rings of up to 30 atoms, including macrocycles and rings surrounding a hidden or locked inner ring.
Fixed: Clicking an issue in Check Figure for Journal now reports locked or hidden structures only when the issue overlaps something locked or hidden, rather than whenever anything elsewhere in the drawing is locked or hidden.
Fixed: Hidden counterion labels and hidden counterion structures grouped with a shown ion are no longer counted in its formula, mass, or SMILES.
Fixed: Homolysis Arrows no longer orient fishhook arrows away from hidden structures.
Fixed: Ring placement and one-key atom and ring hotkeys now refuse to modify atoms or bonds belonging to hidden objects or locked figures even if called directly by atom or bond ID.
Fixed: The animation pairing summary now lists every left-out pair, shift, or slide rather than stopping after the first one.
Fixed: Copying, cutting, or Ctrl-dragging a whole structure now carries its linked labels, captions, descriptors, and pinned chiral flag along with it, matching what Delete removes.
Fixed: Pasting or typing a 3-D V2000 molfile with an atom-list block into a structure cell or dialog no longer drops the atom list during 3-D layout, and structure cells and dialogs now report narrowed atom lists and query bonds.
Fixed: Copying, cutting, deleting, or erasing a selected table now includes the structures in its cells, and pasting or Ctrl-dragging a table, diagram, framed structure, or ring fill over an existing structure no longer pulls the existing structure along with the copy.
Under the hood: Added command-level tests for Orient Like First, Match Focal Points, and Show Terminal Methyls with locked figures and Lock Structures, and animation pairing tests for 2-D flip-and-rotate steps with stray atom entries.
