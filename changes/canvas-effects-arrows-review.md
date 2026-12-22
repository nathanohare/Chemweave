Fixed: Canvas: Remove White Background works on a picture whose edge is already see-through, so running it again with a higher White tolerance takes more of the background away.
Fixed: Canvas: Remove White Background says when it found nothing to remove, and no longer adds an Undo step for it.
Fixed: Canvas: the blurred shadow of an icon or another shape with holes leaves the holes clear, in files and pictures too.
Fixed: Canvas: the shadow of a shape with holes and a see-through fill shows through the holes, as it does round the shape.
Fixed: Canvas: Soft Edges, Reflection and the other Shape Effects leave an icon's holes clear.
Fixed: Canvas: an icon with a gradient fill keeps its holes in exported pictures.
Fixed: Canvas: an equilibrium arrow bent by its middle handle is two curves side by side with a half head on each, not a closed lens with four heads.
Fixed: Canvas: a retrosynthetic arrow bent by its middle handle keeps its double line, also when it is S-shaped and after the drawing is saved and opened.
Fixed: Canvas: an S-shaped equilibrium arrow is still an equilibrium arrow after the drawing is saved and opened.
Fixed: Canvas: on a bent equilibrium or retrosynthetic arrow, the cross of a reaction that does not go sits on the curve, and a click on either line selects the arrow.
Fixed: Canvas: a dashed arrow keeps its own dash spacing when it is curved, and after the drawing is saved and opened when it is S-shaped.
Fixed: Copy and paste: a drawing scaled as it is pasted scales its character spacing, column gap, tab stops, indents and bracket labels along with its text.
Fixed: Slides: a drawing sent to keyframe slides at another size scales its character spacing, column gaps, tab stops, indents and bracket labels too.
Fixed: Copy and paste: a table pasted from Google Sheets keeps the bold, italic, underline and text color set on whole cells, but not white or pale text without the dark fill it was on.
Fixed: Canvas: the electron count of a metal label reads a methylidene in brackets, as in Pd(CH2), as it reads PdCH2: two bonds to the metal.
Fixed: Canvas: in text such as H₃+ or O₂− with a real subscript, the subscript is the number of atoms and not the size of the charge.
Fixed: Files: a V2000 RXN file with more molecules than its counts line names no longer loses the extra ones without a word: they open as agents when the file gives no agent count, and otherwise the file is not read.
Fixed: Canvas: Arrange Scheme leaves a hidden reaction arrow where it is and does not count it as a step.
Fixed: Canvas: Clean Up Structure, Smart Clean, Clean Up Options and Contract Label no longer work on other structures when the selection changes while the chemistry engine is working. They stop and say so.
Fixed: Canvas: Expand Label leaves a label or text box that was changed while its structure was being made as it is now, and says so.
Fixed: Copy and paste: after the browser refuses to copy a drawing, text boxes, comments, sheet notes, grids and dialog boxes no longer paste the older text still on the clipboard, and a message says why.
Fixed: Canvas: rows with semicolons between the cells and decimal commas, such as TS;0,1, can be pasted into the Energy Diagram window.
Fixed: Canvas: the Energy Diagram window's preview handles line up with the levels after a structure is replaced by another with the same number of atoms.
Fixed: Copy and paste: orbitals pasted from two groups are no longer taken for one orbital when they are grouped together.
Fixed: Canvas: Animate Reaction refuses a slide of a bond onto itself, in a mapping file or typed in the window, and names the bond.
Fixed: Canvas: the Largest Ring focal point finds rings of more than 8 atoms, so a macrocycle lines up by its own middle and not by a small ring on it, and such a ring can be made the focal point.
Fixed: Canvas: superoxide typed with a real subscript (O₂⁻) is read as two oxygens with one negative charge, not as oxide, and an ion with no known structure, such as Cl₂⁻, is no longer read as one atom.
