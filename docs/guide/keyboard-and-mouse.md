# Keyboard and mouse

This page lists the keyboard shortcuts in Canvas mode and the other modes' own keys, explains how to change them, and describes what the mouse does with Shift, Ctrl and Alt held and what each mouse pointer means.

The keys are ChemDraw's wherever ChemDraw has one, so your fingers should already know most of them. On a Mac, Cmd works wherever this page says Ctrl, and Option wherever it says Alt; the menus show the Mac symbols (⌘, ⌥).

## How keyboard shortcuts work in a drawing

What a key does depends on what the mouse is pointing at:

- **Pointing at an atom** (it highlights blue): the key changes or grows from that atom.
- **Pointing at a bond**: the key changes that bond or fuses a ring onto it.
- **Pointing at empty space**: plain keys pick a tool.
- **Anywhere**: keys with Ctrl or Alt run menu commands.

Letters are case-sensitive: `f` and Shift+F do different things.

A key that grows something moves the highlight to the new atom, so you can keep typing: `8` then `1` makes an E double bond, `1 1 1` draws a chain. `1` and `0` pressed with the mouse still on an atom keep the highlight there, so pressing `1` three times adds three bonds to the same atom. (The Keyboard Shortcuts window has a box to turn this off, so `1` always follows.)

A highlight set by a key holds while the mouse stays still. Once the mouse moves, the highlight follows it again: whatever atom or bond is under the pointer, or nothing in empty space. **Undo** puts the highlight back where the key found it, so you can keep typing.

If you prefer ChemDraw's way, check the box in the Keyboard Shortcuts window that keeps the highlight in place: a highlight set by a key then stays put when the mouse moves off into empty space or passes over other atoms and bonds, and gives way when you rest the mouse on another atom or bond, or click.

If several atoms are selected and you point at one of them, a label key labels them all.

## Pointing at an atom

### Labels

| Key | Label | Key | Label |
|---|---|---|---|
| `c` | C | `o` or `q` | O |
| `n` or `w` | N | Shift+O | OMe |
| Shift+N | NO2 | `s` | S |
| `p` | P | Shift+S | Si |
| Shift+P | Ph | `f` | F |
| `h` | H | Shift+F | CF3 |
| `d` | D | `l` or Shift+C | Cl |
| `b` | Br | `i` | I |
| Shift+B | B | `x` | X |
| `r` | R | `m` | Me |
| `e` | Et | Shift+E | CO2Me |
| Shift+A | Ac | Shift+Z | N3 |
| Shift+M | MgBr | Shift+L | Li |
| `y` or Shift+Y | Boc | Shift+H | Cbz |
| Shift+Q | Fmoc | | |

### Growing and changing

| Key | Does |
|---|---|
| `1` | Grow a bond (zig-zag) |
| `0` | Grow a bond, ring style (the other side; longer on busy atoms) |
| `2` | C=O (an end atom becomes the C=O and the chain continues past it) |
| `3` or `a` | Phenyl |
| `4` | Wedge (plus Me on an end atom) |
| `5` | Hashed wedge (plus Me on an end atom) |
| `6` | Cyclohexyl, or a spiro ring on a ring atom |
| `7` | Cyclopentyl, or a spiro ring on a ring atom |
| `u` | Cyclobutyl, or a spiro ring on a CH₂ |
| `v` | Cyclopropyl, or a spiro ring on a CH₂ |
| `8` | =CH₂ (then `1` for E, `0` for Z) |
| `9` | Two methyls (iPr, gem-dimethyl) |
| Shift+K | t-Bu (on a CH₂ in a chain: a wedged and a plain methyl) |
| `j` / Shift+J | On a metal: η⁵-Cp / η⁶-benzene |
| `k` | Sulfonyl (SO₂) |
| `z` | Alkyne |
| `+` / `-` | Charge +1 / −1 |
| `'` | Show or hide the atom number |
| `.` | Attachment point |
| `=` | Choose an abbreviation from a list |
| `/` or `?` | The atom's settings in the Style panel |
| Enter | Type a label |
| Backspace or Delete | Remove the label, then the atom |
| `g` | Select the atom |
| Arrow keys | Move the highlight one step that way: from an atom to a bond, from a bond to the atom at its end |
| Shift+arrow keys | Move the highlight about three bonds that way |
| Space or Tab | Select the whole molecule the highlight is on |
| Enter (molecule selected) | Back to the highlight on it, ready for more keys |

Keys typed one after another build whole molecules. The arrow keys go by direction on the page, so a sequence works from a structure lying the way it was written for:

- **Pinacol boronate:** draw a level bond, point at its right-hand end and press `3` for a phenyl. The highlight moves to the phenyl's far atom; then `1B79←←←←o↓↓↓↓o→→9` gives the p-tolyl pinacol boronate (the bond's other end is the methyl).
- **NHS ester of acetic acid:** click once on the page with the bond tool. The highlight is on the new bond's end; then `2o1n1←5←2↓↓→→2`.
- **Indene:** point at a bond and press `a` then `z`. After `3` to `8` on a bond the highlight moves to the new ring's far bond; after `a` or `z` it stays, so the second ring goes on the other side.

Start a sequence from a highlight a key set (as above), not from the mouse resting on an atom: there the first `1` keeps the highlight on that atom.

## Pointing at a bond

| Key | Does | Key | Does |
|---|---|---|---|
| `1` | Single | `d` | Dashed |
| `2` | Double | Shift+D | Dashed double |
| `p` | Partial bond (transition state) | | |
| `3` | Triple | `b` | Bold |
| `w` | Wedge (again to reverse) | Shift+B | Bold double |
| `h` or Shift+W | Hashed wedge (again to reverse) | `y` | Wavy |
| Shift+H | Hashed | `l` / `c` / `r` | Double bond: second line left, centered, right |
| `a` | Fuse benzene | `z` | Fuse cyclopentadiene |
| `v`, `4` to `8` | Fuse a 3-membered, or a 4- to 8-membered ring | `9` / `0` | Fuse a chair cyclohexane (trans / cis on a chair) |
| `/` or `?` | The bond's settings in the Style panel | `g` | Select the bond |
| Delete or Backspace | Delete the bond | Arrow keys | Move the highlight |

## Pointing at empty space: tools

| Key | Tool | Key | Tool |
|---|---|---|---|
| Space | Select | `t` | Text |
| `x` | Single bond | Shift+X | Chain |
| `2` | Double bond | `e` | Reaction arrow |
| `w` | Wedge | `h` | Hashed wedge |
| `j` | Benzene | Shift+J | Cyclopentadiene |
| `3` to `8` | Cyclopropane to cyclooctane | Shift+T | Square brackets |

## Anywhere

| Key | Command |
|---|---|
| Ctrl+N, Ctrl+O | New canvas, Open |
| Ctrl+S, Ctrl+Shift+S | Save, Save As |
| Ctrl+P | Print |
| Ctrl+W | Close the tab |
| Ctrl+Tab, Ctrl+Shift+Tab | Next tab, previous tab |
| Ctrl+Z | Undo |
| Ctrl+Y or Ctrl+Shift+Z | Redo |
| Ctrl+X, Ctrl+C, Ctrl+V | Cut, Copy, Paste |
| Ctrl+Alt+C | Copy as SMILES |
| Ctrl+Alt+O | Copy as molfile text |
| Ctrl+D | Copy as CDXML text |
| Ctrl+Alt+P | Paste SMILES |
| Ctrl+A | Select all |
| Tab, Shift+Tab | Select the next or previous structure |
| Delete or Backspace | Delete the selection |
| Esc | Clear the selection |
| Arrow keys | Nudge the selection 1 pt |
| Shift+arrow keys | Nudge the selection 10 pt |
| Alt+← / Alt+→ | Rotate 1° counterclockwise / clockwise |
| Alt+↑ / Alt+↓ | Rotate 15° counterclockwise / clockwise |
| Ctrl+R | Rotate by an angle… |
| Ctrl+K | Scale… (in documents, presentations, spreadsheets and text being typed: Insert Link…) |
| Ctrl+Shift+H, Ctrl+Shift+V | Flip horizontal (left-right), flip vertical (top-bottom) |
| Ctrl+Alt+Shift+L, C, R | Align left, center, right |
| Ctrl+Alt+Shift+T, M, B | Align top, middle, bottom |
| Ctrl+Alt+Shift+H, V | Distribute horizontally, vertically |
| Ctrl+→ (or ←, ↑, ↓) | Reaction arrow and a copy of the selection that way |
| Ctrl+J | Join two selected atoms or bonds |
| Ctrl+G, Ctrl+Shift+G | Group, Ungroup |
| Ctrl+L | Fixed bond lengths on or off |
| Ctrl+E | Fixed angles on or off |
| Ctrl+Shift+K | Smart Clean (cleans up the selected scheme, cycle, mechanism arrows or structures) |
| Ctrl+Shift+R | Clean Up Reaction |
| Ctrl+Shift+8 | Show Reaction Roles on or off (every step's roles at once) |
| Alt+K | Aromatic rings: circle or Kekulé |
| Ctrl+Shift+N | Structure from Name or SMILES |
| Ctrl+= or Ctrl+Shift+=, Ctrl+- | Zoom in, zoom out |
| Ctrl+0 | Fit the drawing in the window |
| F5, F6, F7, F8 | Actual size, fit, zoom in, zoom out |
| Shift+F6 | Go to Selection |
| Ctrl+Alt+=, Ctrl+Alt+-, Ctrl+Alt+0 | Interface size: larger, smaller, normal (desktop app) |
| Alt+Q | Search for a command |
| F1 | The User Guide, at the part about the tool or kind of tab in use |
| Ctrl+Alt+Shift+I, Ctrl+Alt+Shift+N | Inspect Element, Annotate Window (with View ▸ Developer Tools on) |

### While typing text

| Key | Does |
|---|---|
| Ctrl+B, Ctrl+I, Ctrl+U | Bold, italic, underline |
| Ctrl+= or F9 | Subscript |
| Ctrl+Shift+= or F10 | Superscript |
| Ctrl+F | Formula style |
| Ctrl+Shift+V | Paste as plain text |
| Esc | Finish typing |

Presentations, spreadsheets and documents have their own keys (PowerPoint's, Excel's and Word's), which take priority while that tab type is showing. For example, F5 starts a slide show in a presentation, and Ctrl+D fills down in a spreadsheet. They are listed under [In a presentation, spreadsheet or document](#in-a-presentation-spreadsheet-or-document).

## In a presentation, spreadsheet or document

<!-- index: PowerPoint keys, Excel keys, Word keys -->

Each of these modes adds the keys of the Office program it works like. They take priority while that kind of tab is showing, and all of them can be changed (see [Changing keyboard shortcuts](#changing-keyboard-shortcuts)). The keys under [Anywhere](#anywhere) work in these modes too, except where a key below takes its place.

### Presentation

| Key | Does |
|---|---|
| Ctrl+M | New slide after this one |
| Ctrl+N | New presentation |
| Page Down, Page Up | Next slide, previous slide |
| Ctrl+D | Duplicate the selected slides (in the slide list) |
| F5, Shift+F5 | Slide show from the first slide, or from this slide |
| Alt+F5 | Presenter View |
| Alt+F10 | Selection Pane |
| Ctrl+K | Link |
| Alt+= | Equation |
| Ctrl+Alt+M | New comment |

The keys that work during the show are listed under [Giving the show](slides.md#giving-the-show) and [Laser pointer, pen and highlighter](slides.md#laser-pointer-pen-and-highlighter).

### Spreadsheet

| Key | Does |
|---|---|
| F2 | Edit the cell |
| Ctrl+Enter | Fill every selected cell with what you typed |
| Ctrl+D, Ctrl+R | Fill down, fill right |
| Ctrl+E | Flash Fill |
| Alt+= | AutoSum |
| Shift+F3 | Insert Function |
| Ctrl+F3, Ctrl+Shift+F3 | Name Manager, Create Names from Selection |
| Ctrl+B, Ctrl+I, Ctrl+U (or Ctrl+2, Ctrl+3, Ctrl+4) | Bold, italic, underline |
| Ctrl+1 | Format Cells |
| Ctrl+Shift+` , Ctrl+Shift+1, Ctrl+Shift+5, Ctrl+Shift+6 | General, number, percent and scientific format |
| Ctrl++ (or Ctrl+Shift+=), Ctrl+− | Insert cells, delete cells |
| Ctrl+9, Ctrl+Shift+9 | Hide rows, unhide rows |
| Ctrl+0, Ctrl+Shift+0 | Hide columns, unhide columns |
| Shift+Alt+→, Shift+Alt+← | Group, ungroup rows or columns |
| Ctrl+Shift+L | Filter |
| Ctrl+F, Ctrl+H, Shift+F4 | Find, Replace, Find Next |
| Ctrl+G or F5 | Go To |
| Ctrl+Alt+V | Paste Special |
| Alt+↓ | Pick from the cell's drop-down list |
| Ctrl+Shift+N | Structures from the selected names or SMILES |
| Ctrl+K | Link |
| Shift+F2, Ctrl+Alt+M | New note, new comment |
| Shift+F11 | New worksheet |
| Ctrl+N | New spreadsheet |

### Document

| Key | Does |
|---|---|
| Ctrl+L, Ctrl+E, Ctrl+R, Ctrl+J | Align left, center, right, justify |
| Ctrl+1, Ctrl+5, Ctrl+2 | Single, 1.5 and double line spacing |
| Ctrl+Shift+> or Ctrl+], Ctrl+Shift+< or Ctrl+[ | Bigger text, smaller text |
| Ctrl+Shift+K, Ctrl+Shift+A | Small caps, all caps |
| Shift+F3 | Change case |
| Ctrl+Space | Clear the character formatting |
| Ctrl+Shift+L | Bullets |
| Ctrl+Alt+1, Ctrl+Alt+2, Ctrl+Alt+3 | Heading 1, Heading 2, Heading 3 |
| Ctrl+Shift+N | Normal style |
| Ctrl+Alt+Shift+S | Styles pane |
| Ctrl+Shift+8 | Show/Hide ¶ |
| Ctrl+Enter, Ctrl+Shift+Enter | Page break, column break |
| Ctrl+F, Ctrl+H | Find, Replace |
| Ctrl+G or F5 | Go To |
| F7, Shift+F7 | Spelling & Grammar, Thesaurus |
| Ctrl+Shift+G | Word Count |
| Ctrl+K, Ctrl+Shift+F5 | Link, Bookmark |
| Alt+= | Equation |
| Ctrl+Alt+F, Ctrl+Alt+D | Footnote, endnote |
| Alt+Shift+N | Compound number |
| Alt+Shift+D | Date |
| Alt+Shift+X, Alt+Shift+I | Mark an index entry, mark a citation for the table of authorities |
| Ctrl+Shift+E | Track Changes |
| Ctrl+Alt+M | New comment |
| Ctrl+Alt+N, Ctrl+Alt+S | Draft view, Split |
| Alt+Shift+←, Alt+Shift+→ | Outline: promote, demote |
| Alt+Shift+↑, Alt+Shift+↓ | Outline: move up, move down |
| Alt+Shift++, Alt+Shift+− | Outline: expand, collapse |
| Alt+Shift+1 to 9, Alt+Shift+A | Outline: show headings to that level, or everything |
| Ctrl+N | New document |

## Navigating with the keyboard

- **F10**, or **Alt** pressed and let go on its own, goes to the menu bar; press it again (or Esc) to go back. The left and right arrow keys move along the menus and the down arrow opens one. In a menu, the right arrow opens a submenu and the left arrow closes it.
- **Alt** and a menu's underlined letter opens that menu: **F**ile, **E**dit, **V**iew, **I**nsert, F**o**rmat, **C**hemistry, **H**elp. The letters show while Alt is held.
- **Ctrl+F6** moves on around the window: the menus, the file tabs, the ribbon, the drawing tools, the canvas (or spreadsheet or document), and the side panel. **Ctrl+Shift+F6** goes back. They can be changed in the Keyboard Shortcuts window.
- **Tab** moves through the buttons as usual. It selects the next structure only when the drawing has the keys (after clicking it, or with Ctrl+F6) or the mouse is over the drawing.
- On the file tabs, the left and right arrow keys switch tabs and Delete closes one.
- Screen readers hear which drawing tool is on, and what is selected ("Selected C6H5Br, 7 atoms").

## Changing keyboard shortcuts

<!-- index: Hotkeys -->

Every key can be changed. Open **Edit ▸ Keyboard Shortcuts…**, or **Help ▸ Keyboard Shortcuts and Tips** and then **Show and change all keyboard shortcuts…**.

The window lists every action, grouped as above (pointing at an atom, at a bond, at empty space, anywhere, in presentations, in spreadsheets, in documents, and typing text), with the keys that do each one.

- Type in the box at the top to find an action or a key.
- Click **+** next to an action and press the key you want. Press Esc to cancel.
- Click **×** on a key to remove it from that action.
- If the key already did something else, the window tells you which action lost it. Nothing is blocked.
- **Reset** next to an action puts ChemDraw's keys back for it; **Change keyboard shortcuts to ChemDraw™ defaults** does it for everything.
- **Export…** saves your keys to a file, and **Import…** loads them, for example on another computer.

Changes work immediately and are saved in the settings file; the window shows where it is. New default keys added in later versions still reach you, because only your changes are stored.

## The mouse

### Clicking and selecting

- **Click** selects one thing. **Shift+click** or **Ctrl+click** adds to the selection, or takes out something already in it.
- **Drag across empty space** with the select tool to select everything in the box. Hold Shift to add to what is already selected.
- **Double-click** an atom or bond with the select tool to select the whole structure (Shift+double-click adds it to the selection). With other tools, double-clicking an atom types a label.
- **Double-click** a caption to edit its text, or a table cell to type in it.
- **Right-click** opens a menu for what you clicked (see [Canvas](drawing.md#the-right-click-menu)).
- **Space** (pointing at empty space) switches to the select tool.

### Dragging

- **Drag a selection** to move it, with any tool. With the select tool, dragging an atom or object that isn't selected moves just that one.
- **Ctrl+drag** makes a copy: the copy goes with the pointer and the original stays. Ctrl+dragging an unselected atom or bond copies its whole structure. (With a curved arrow tool, Ctrl+drag draws the arrow freehand instead.)
- **Shift while dragging** keeps the move straight across or straight up and down.
- **Alt while dragging** turns off snapping to guides (and, in presentations and designs, the smart guides), so you can move freely. It also lets you drop an atom on another without joining them (without Alt, an atom dragged onto another snaps to it and the two become one).
- **Alt while drawing** a bond, arrow or line lets it point at any angle instead of 15° steps (and ignores fixed bond lengths).
- **Holding the mouse with a template** on a bond shows a blue outline of where it will go. Move the pointer, or press **Tab** / **Shift+Tab**, to try the other ways it can join (trans or cis for conformers), and release to place it. See [Fusing conformers](drawing.md#fusing-conformers).

### Rotating

Drag the **round handle** above the selection to turn it, in 1° steps. Hold **Alt or Shift** while turning to go in 15° steps.

### Resizing with handles

Boxes, ovals, frames and pictures have square handles on their corners and sides.

- **Shift** on a corner handle keeps the proportions.
- **Ctrl** on a handle resizes about the middle instead of the opposite side.
- **Pictures** keep their proportions on their own. Hold **Alt** on a picture's handle to stretch it freely.
- **Arrow and line ends** snap to 15° steps; hold Alt to place them anywhere. Dragging a straight arrow's middle bends it in 15° steps; hold Alt to bend it freely. A curved arrow's middle bends it smoothly; hold Shift for 15° steps.

### Scrolling and zooming

- The **mouse wheel** scrolls up and down; **Shift+wheel** scrolls sideways. Scrolling stops a little way past the edge of the drawing.
- **Ctrl+wheel** zooms.
- **Middle-drag** or **right-drag** pans the drawing.

## Pen and touch (tablets)

<!-- index: Apple Pencil, Touch Mode, Touch screens -->

On a tablet or touch screen (an iPad with Apple Pencil, a Surface pen), **View ▸ Window and Colors ▸ Touch Mode** makes the buttons, menus and toolboxes big enough for a fingertip. It is **Automatic** to start with: it comes on automatically on a touch screen, or the first time a pen or finger touches the window.

- **The pen** works like the mouse with every tool, except that with a curved arrow tool it draws the arrow freehand.
- **Two fingers** pan and pinch-zoom the drawing. Once you have used the pen, **one finger** pans too, so a resting palm never draws.
- **Hold** the pen or a finger still for half a second for the right-click menu. **Two quick taps** are a double-click.
- **The atom keypad** along the bottom of the drawing gives the keys a keyboard would: element labels, charges, a new bond, double and triple bonds, wedges, rings, Undo and Redo. A key acts on the atom or bond you last drew, or the one selected. Hide it with its ×, or show it again with **View ▸ Window and Colors ▸ Touch Mode ▸ Atom Keypad**.

### Sketching with the pen

Pick the **Sketch** tool (the pen and squiggle in the toolbox, or ✎ on the keypad) and draw freehand. When the pen lifts:

- a **line** becomes a bond, and a **zig-zag** a chain (one bond for each straight stretch). Lines start and end on atoms they touch; a line drawn **along a bond** makes it double (again: triple);
- a **loop with corners** becomes a ring with that many atoms, and a **circle** a benzene ring. Drawn over a bond, the ring is fused there. A **circle inside a ring** makes it aromatic;
- a **scribble** (back and forth) erases the atoms and bonds under it;
- **letters** label the atom they are written on (C, N, O, S, P, F, Cl, Br, I, H, B), or make a new atom in empty space; **+** and **−** charge the nearest atom. Write a letter centered on the atom, up to about a bond high; in empty space keep it smaller than a bond, or it is read as a bond or ring.

To sketch with the pen whatever tool is selected (a finger or mouse still uses the tool), turn on **View ▸ Window and Colors ▸ Touch Mode ▸ Pen Always Sketches**.

In a text box, Apple Pencil's **Scribble** works in Touch Mode: write over the text box (or just to its right or below it) and your handwriting is typed where the pencil first touched. A tap with the pencil puts the cursor there.

If writing with the pen feels slow, **View ▸ Developer Tools** shows a **Pen stroke** line after each stroke: how often the pen reported, how often the screen caught up, and how long the app took for each.

## What the mouse pointer means

The pointer changes to show what a click or drag will do.

| Pointer | Where | What it means |
|---|---|---|
| Small square with a shadow | Empty space, select tool | Drag to draw a selection box. |
| Crosshair | Over an atom or bond (select tool), or anywhere with a drawing tool | Click to select or draw at that spot. |
| Open hand | Over something already selected, or an arrow's line (select tool) | Drag to move it. It closes while you drag. |
| Arc with arrows | Over the middle handle of an arrow | Drag to bend the arrow. |
| Arrow with a plus (copy) | Over the selection with Ctrl held | Drag to make a copy. |
| Eraser | Eraser tool | Click something to remove it. |
| Two-headed arrows | Over a resize handle | Drag to resize, in the direction shown. |
| Four-headed arrow | Over the end of an arrow or line | Drag to move that end anywhere. |
| Curved arrow | Over the round handle above the selection | Drag to rotate the selection. |
| I-beam | Text tool, or over text being typed | Click to type. |

In **Presentation** and **Design** tabs, the select tool keeps the usual arrow pointer over empty space, as in PowerPoint, and shows a four-headed arrow over things you can move. Over a text box it shows an I-beam, and one click there starts typing.

In **Document** and **Spreadsheet** tabs, a **pointing hand** over a structure means it is a drawing: a click picks it, and a **double-click** opens it for editing with the drawing tools.

---

Next: [Getting started](getting-started.md) · [Canvas](drawing.md) · [Presentation](slides.md) · [Document](documents.md) · [Spreadsheet](sheets.md) · [Design](design.md) · [Files and sharing](files-and-sharing.md) · [Feedback](feedback.md)
