Fixed: Files: While a Save As to a slow drive was still going on, AutoSave wrote the newest changes to the file the drawing, document, slides or workbook came from, and the tab then stayed with that file. AutoSave now leaves that file as it was, and goes on in the new one once it is saved.
Fixed: Files: When two Save As to slow drives were under way for one tab, and the one asked for first ended first, the second had no effect: the tab stayed with the first file. It now goes with the one asked for last.
Fixed: SI Project: Save As of a project to a drive that stops answering says so and saves nothing there. It could write over a file that another program had just saved there.
Fixed: SI Project: Saving a project to a drive that stops answering as the file is chosen, or just after it is saved, no longer waits without end.
Fixed: Files: In a browser, saving to a file on a drive that stops answering no longer waits without end: Save says so or asks, and AutoSave tries again later.
