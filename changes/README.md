# Change files

Every pull request that changes the app adds one small file here saying what it changed, in plain words. When a version is published, these files become its release notes, the app's **Help ▸ What's New**, and its section of [CHANGELOG.md](../CHANGELOG.md) (made on `main` by `scripts/changelog.mjs` each time a version is published; a pull request never changes CHANGELOG.md).

## How to write one

Add `changes/<short-name>.md` (any name; the branch name works) in the same pull request. Each line is one change:

```
<Type>: <what changed, in one or two sentences>
```

The types, in the order the changelog lists them:

| Type | For |
|---|---|
| `Added` | a new feature, command, tool, file format, table or option |
| `Changed` | something that works or looks different or better than before, including speed people notice |
| `Fixed` | something that was wrong and now works |
| `Removed` | a feature or option taken out |
| `Under the hood` | tests, checks, builds, signing, developer docs, clean-ups: things people won't see |

For example:

```
Added: Slides: Summary Zoom slides jump to their section during a slide show.
Fixed: Canvas: undoing a pasted ChemDraw object removes it in one step. Fixes #123.
```

- Write for the people who use the app: what they can now do or what now works, not how the code changed. No file paths, function names or internal ids.
- Start with the area it is about, because What's New groups changes by it: Canvas, Schemes and Diagrams, Presentation, Spreadsheet, Document, Design, SI Project, NMR, Analysis, Knowledge Base, Libraries and References, Files, Assistant, App and Settings, or Command Line. A feature inside an area works too, and is shown with the change ("Energy Diagram: …", "SI Project ▸ Review: …", "Copy and paste: …"): `scripts/change-areas.mjs` lists the names each area goes by, and a new feature's name is added there. The **Changelog** check asks for one on every line a pull request adds, except `Under the hood` lines.
- Name the issue a fix closes ("Fixes #123"), so whoever reported it sees it in What's New.
- American spelling, menu paths with ▸, no names of people, and none of the style guide's banned words (caret, look, work out: docs/ui-style.md S26, S70), which the check finds in the lines a pull request adds.
- The pull request's number is added by itself.

## Highlights

What's New and the release notes start with a release's **highlights**: the 5 to 10 changes that matter most, which the maintainer chooses. Every pull request from `staging` into `main` needs them:

1. List what was added, changed and removed since the last release: `git fetch --tags origin`, then `node scripts/changelog.mjs candidates` on the newest `staging`. Look through the `Fixed` lines as well for one that many people would notice.
2. Draft 5 to 10 (fewer for a small release) in `changes/highlights/<date>.md` (such as `2027-01-05.md`), one to a line, each starting with its area, and in fewer words than the change file if that reads better:

   ```
   Status: draft

   - Presentation: Summary Zoom slides jump to their section during a slide show.
   - Canvas: mechanism arrows can start at a lone pair that isn't drawn yet.
   ```

3. **Ask the maintainer to choose**, before the merge, every time: show them the numbered draft with a few runners-up, and ask which to keep, change, add or drop. A draft is never confirmed for them, and no answer is not a yes.
4. Put in what they chose, change the first line to `Status: chosen` (or `Status: none`, with no highlights, if they want none), and merge it into `staging`.

The **highlights chosen** check on the pull request into `main` fails until step 4 is done. It isn't a required check, so an urgent release can go out without it: a draft is never shown to anyone. A file belongs to the first release that has it, so each release gets a new one.

## When there is nothing to say

A pull request that only changes tests, checks, workflows or documentation doesn't need one (an `Under the hood` line is still welcome). One that changes `src/`, `src-tauri/`, `index.html`, `public/` or `opsin-js/` but that nobody will notice can carry the `no changelog` label instead. The **Changelog** check on each pull request checks all of this.

Change files are never deleted once merged: CHANGELOG.md is made from them. `highlights/` holds each release's highlights. `history/` holds the changelog from before change files (written from every earlier pull request), which can be edited by hand. A `history/milestones.md` file, if added, is listed at the top of CHANGELOG.md (there is none now: the maintainer took the milestones out, so the next CHANGELOG.md the release job makes has no Milestones section).
