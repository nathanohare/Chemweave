Fixed: Knowledge Base: negative values kept as text, such as the melting points of solvents and Hammett and pKa values, show a minus sign as other negative numbers do, instead of a hyphen, also after ≈, ≤ or ≥, after "ca." and in an exponent.
Fixed: Canvas: Check Figure for Journal's width line writes the printed size as "240%", with no space before the percent sign, as the line above it does.
Fixed: Command line: a Newman projection or torsion chart with no bond given now finds one in ethane, propane, ethanol or toluene, whose end atoms carry only hydrogens, choosing a carbon–carbon bond first (ethanol, acetic acid) and passing over one next to a triple bond, instead of asking for the bond.
Fixed: Command line: a Newman projection asked for at an eclipsed angle such as 120° fans its back groups apart as at 0°, instead of drawing them exactly over the front ones.
Fixed: SI Project: a project named like a Windows device (CON, AUX, NUL, COM1) can be opened and made on Windows, a long name cut short no longer ends in a space or a period, and a project file holding a file named like a device opens on Windows without that file.
Fixed: Desktop app: in the Windows app's Print window, pages given backward or past the last page are refused with a message, and a printer or pages that Windows refuses are reported, with a reason even when Windows gives none, instead of printing going to the system's Print window without the printer and copies chosen.
Fixed: Command line: when a 3-D model runs out of time, the message names the whole time limit (60 s) rather than the few seconds that were left of it, which could read "0 s".
Fixed: Desktop app: messages say "optimized" and "Canceled" in American spelling and write menu paths with ▸, such as Edit ▸ Settings ▸ AI Model, as does the Focus View message.
Fixed: Command line: Compare Drawings and the Newman and torsion figures say "rotated" and "rotate" rather than "turned" and "turn", and "style" rather than "look".
Fixed: Settings: the keyboard shortcut chooser and the Keyboard Shortcuts window no longer put the text of a label key (typed in the search box) into the page's markup.
Fixed: Canvas: the Fixed Angles message names the angle increment chosen in Settings (10°, 15° or 30°) instead of always saying 15°.
Fixed: Settings: in AI Model, removing the saved key of a service that needs one no longer tests the service afterward, so it no longer says the test did not work; a model on this computer (Other), which needs no key, is still tested.
Fixed: Canvas: in touch mode, a right-click or the mouse wheel over a text box being typed in opens the menu, zooms and scrolls as it does elsewhere on the drawing.
Fixed: Settings: Esc in an open drop-down list or color palette inside a window, such as Model in AI Model or Lane in the Diagram window, closes only the list or palette, not the whole window.
Fixed: Canvas: Esc, Delete and Backspace pressed on a floating box (Font, Selection), a drop-down of the ribbon or of a text box, or the Assistant no longer clear or delete what is selected on the drawing, while Undo, Copy and other shortcuts still work there.
Fixed: Diagram: clicking a shape in the preview goes to its own item when an item before it is blank, instead of the item one place too early.
Fixed: Diagram: a click on the page around the window while the icon picker is open closes only the picker, not the Diagram window.
Fixed: Files: Find Structure in Files still finds a compound whose name has spaces or is long, such as "Compound 4 (crude)", after its box is edited, even with the name changed too, instead of reading the name as part of the structure.
Fixed: Canvas: a number past its limits typed in the Font box, such as 500 for spacing, shows the number used (100) once applied.
Fixed: Canvas: the Canvas View tab's R/S Preview is no longer named Stereo Labels, the same as the Chemistry tab's command that adds the labels.
Fixed: Settings: Apps and System on macOS and Linux lists SI projects (.chemsi) among the files Chemweave is offered for.
Fixed: Links: a link written "file:/path", with one slash, "file:C:/path" or "file:name" opens that file, and one to a network folder ("file://server/share") keeps its server, instead of opening a file of that name in the document's folder.
Fixed: Slides: a name being typed in the Selection Pane or Layers when a keyboard shortcut switches the tab or the slide is dropped, instead of renaming an object in the other drawing or failing; it is kept when the pane is only shown again.
Fixed: Picture Format: Apply works when a box holds a number past its limits, applying the setting at the limit, instead of silently doing nothing.
Fixed: Several windows: Arrange, Arrange in a Grid, Slide Size, Background, Page Size, Analysis settings, Energy Diagram, Key Views and Diagram apply a number past its limits, or a spacing such as 7.5 pt, at the nearest value allowed instead of silently doing nothing.
