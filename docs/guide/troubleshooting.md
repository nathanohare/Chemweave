# Troubleshooting

This page covers the problems people meet most often: Chemweave won't install or start, settings that went wrong, work that seems lost, and where Chemweave keeps its files. If your problem isn't here, see [Feedback, problems and ideas](feedback.md).

## Installing and starting

**The download "isn't commonly downloaded", or "Windows protected your PC".** Chemweave's installers are signed. Microsoft still warns about any file that few people have downloaded yet, which is true of every new release for a while. In Microsoft Edge, click **…** beside the download, then **Keep**, **Show more** and **Keep anyway**. If Windows then says "Windows protected your PC", click **More info**, check the publisher is not "Unknown publisher", then **Run anyway**. An IT department's rules can still block Chemweave; if so, ask them.

**Nothing happens when the app starts (Windows).** The app needs Microsoft's WebView2 Runtime. Windows 10 and 11 normally have it, but some managed computers remove it. Install the "Evergreen Standalone Installer" from Microsoft's WebView2 page, then start the app again.

**The window is bigger than the screen, or the status bar is cut off.** Maximize the window (double-click the menu bar), or make the whole interface smaller with **View ▸ Window and Colors ▸ Interface Size**.

**The menus or the window are the wrong colors.** **View ▸ Window and Colors ▸ Theme** chooses Dark Gray (the default), Light, Dark, or as the computer is set. The drawing's page has its own dark look: **View ▸ Reading Mode** (or the eye button).

## Settings

Settings (keyboard shortcuts, your abbreviations and templates, styles, palettes and every preference) are kept in one file, `settings.json`:

- **Windows:** `%APPDATA%\io.github.nathanohare.chemillustrator`
- **macOS:** `~/Library/Application Support/io.github.nathanohare.chemillustrator`
- **Linux:** `~/.config/io.github.nathanohare.chemillustrator`
- **Portable copy:** the **Chemweave Data** folder next to the app.
- **Web version:** the browser's storage for the page.

**Keeping a copy.** **Edit ▸ Settings File ▸ Export Settings…** saves every setting in one file, to keep or to set up another computer. **Import Settings…** reads it back.

**A damaged settings file.** Each time the settings read whole, Chemweave keeps a copy beside them (`settings.bak`). If `settings.json` is ever damaged (a power outage while saving, a sync conflict), Chemweave moves it aside as `settings.damaged-….json`, puts the last good copy back, and says so. Nothing is lost except changes made since that copy.

**Starting again from the defaults.** Export your settings first if you might want them back. Then close the app and delete (or rename) `settings.json` in the folder above. The next start uses the defaults.

## Work that seems lost

- **The app closed without saving** (a crash, a power outage, Windows restarting for updates): the next start offers your unsaved work back. To look again later, use **File ▸ Versions and Recovery ▸ Recover Unsaved Work…**.
- **You saved over something you wanted:** **File ▸ Versions and Recovery ▸ Version History…** lists earlier versions kept each time the file was saved; open one as a copy, or restore it.
- **A file isn't where it was:** **File ▸ Open Recent** names the folder each recent file was in (in the web version, Chrome and Edge only). A file moved or renamed since is taken off the list.

Recovery copies and versions are kept in the **Kept** folder of the app's data folder (on Windows, `%LOCALAPPDATA%\io.github.nathanohare.chemillustrator\Kept`). In the web version they are kept in the browser’s storage; Chemweave asks the browser to keep it, but a browser can still clear it, so save files you care about.

How often copies are made, and how many versions are kept, is in **File ▸ Versions and Recovery ▸ AutoSave and Recovery Options…**.

## Slow or stuck

- **A big drawing is slow:** **View ▸ Developer Tools** adds a Speed panel to the side panel that shows how long each frame takes. A report with those numbers (and the file, if you can share it) helps most.
- **"The chemistry engine is still loading":** the first start after installing can take a few seconds longer. If it never finishes, report it with **Help ▸ Report a Problem…**.
- **A file takes a long time to open, or never does:** report it with the file if you can, from **Help ▸ Report a Problem…**.

## Reporting a problem with the window or a file

These developer tools are in the **Developer** menu once **View ▸ Developer Tools** is on.

- **Naming a part of the window in a report:** with **View ▸ Developer Tools** on, **Developer ▸ Inspect Element** (Ctrl+Alt+Shift+I) names whatever you point at, with its size and spacing. Click a part, then **Copy Description** to paste a short description that says exactly which part you mean. Esc stops.
- **Marking several parts on a screenshot:** **Developer ▸ Annotate Window** (Ctrl+Alt+Shift+N) puts a numbered box on each part you click or drag round, named for you, with a note to type. Take the screenshot with your system's own tool, then **Copy Notes** for the matching numbered list. Ctrl+Z takes the last mark away; Esc finishes.
- **Checking what a file keeps:** **Developer ▸ Round-Trip Check…** saves the open document in its own file type (CDXML, PowerPoint, Word or Excel), reads it straight back and lists anything lost or changed, such as a label's alignment or an atom that came back as text. Nothing is written to disk. **Copy List** puts the list on the clipboard for a report.
- **Seeing what a command did:** **Developer ▸ Command Log** lists each command as it runs, how it was run and how many undo steps it made, beside the Undo History. Every command should be undone in one step; one that is not is marked in red.
- **Seeing the window at another size:** **Developer ▸ Window Size…** sets the window to a laptop's, an iPad's or the smallest size, or one you type.
- **Checking the window against the style guide:** **Developer ▸ Style Check** marks text cut off, covered controls, British spellings, commands not in Title Case and sizes off the standard ones, in the window as it is now. Open a menu or window and click **Check Again** to check it too.

## Getting help

- **Help ▸ Keyboard Shortcuts and Tips** lists the keys that matter most; [Keyboard and mouse](keyboard-and-mouse.md) has them all.
- **Help ▸ User Guide** opens these pages inside Chemweave.
- **Help ▸ Copy Diagnostics** copies the version, the computer and the newest part of the error log, to paste into a report or a message.
- **Help ▸ Report a Problem…** opens a report already filled in with the version and computer.

Next: [Getting started](getting-started.md) · [Files and sharing](files-and-sharing.md) · [Feedback, problems and ideas](feedback.md)
