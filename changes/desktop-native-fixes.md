Fixed: Desktop app: A model linked on this computer (Ollama or LM Studio) is now always reached directly, even when the computer uses a system proxy, so nothing meant to stay on this computer goes through it.
Fixed: Desktop app: When two copies of the app open the same shared file at the same moment, only one takes the lock; the other leaves it alone and shows who has the file open.
Fixed: Desktop app: Settings ▸ AI Model: a saved key can be cleared even when the address box is empty.
Fixed: Desktop app: Find Structure no longer says its search was complete when it had to skip a folder it could not read.
Fixed: Desktop app: A structure reader download that is damaged but happens to be the right size is now noticed and downloaded again.
Fixed: Desktop app: A failed xTB run is no longer ranked as a success because it printed an energy, and an energy that is not a number is refused. xTB now works in a private temporary folder.
Fixed: Desktop app: The app now asks, in a window of its own, before it first runs an xtb program chosen by its path, and an out-of-range charge can no longer slip past the check.
Fixed: Desktop app: A picture read while the structure reader is switching to its fallback is no longer lost with an error, a read that never answers is given up after a while, and a reading problem inside the native reader no longer stops it until the app is restarted.
Fixed: Desktop app: Switching the title bar quickly back and forth on Linux no longer leaves the window and the program out of step.
Under the hood: The self-test now compares the bonds, including wedges and hashes, of the native and WebAssembly structure readings, not only the atoms.
Fixed: Desktop app: setting aside a damaged settings or keys file, and saving a downloaded recognition model, try again when Windows briefly holds the file.
Fixed: Desktop app: a lock file left empty or unreadable beside a shared file (an interrupted write, or a sync tool's leftover) no longer stops the file from being locked: once it is a few seconds old it is replaced.
Fixed: Desktop app: an xtb program is asked about again if it was replaced by another file after you allowed it.
