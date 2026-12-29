Changed: Help: What's New is a large window with every change of an update, grouped by area with their numbers, so a big update can be read through quickly. Long lists of fixes start collapsed.
Added: Help: What's New has a search box, check boxes for each kind of change, a choice of grouping by area or by kind, and the changes of older versions.
Added: Help: What's New starts with the highlights of the update, chosen by hand.
Added: Updates: the message about a new version has a What's New button, which lists every change since the version you have before you install it (versions you skipped are read from GitHub).
Changed: Help: after skipping versions, What's New shows their changes as one list, each marked with its version.
Changed: Web version: Help ▸ What's New opens in the app, not on GitHub.
Fixed: Desktop app: What's New opens in the app after an update and from the Help menu, with no connection needed. It opened the releases page on GitHub instead, and the note in the status bar never showed.
Fixed: Help: What's New lists the changes that were left out of a very large update's release notes.
Under the hood: the Changelog check asks for the area each change is about, and a check on the staging-to-main pull request asks for the maintainer's highlights.
