## What this changes

<!-- A few lines in plain words: what people will see or what now works. -->

## Changelog

<!-- Added a change file in changes/ (how: changes/README.md)? It becomes this change's line in the release notes, Help ▸ What's New and CHANGELOG.md, so write it for the people who use the app, start it with its area ("Canvas: …"), and name the issue it fixes ("Fixes #123"). Only for a change nobody will notice: the "no changelog" label instead. -->

- **Change file:** `changes/…md` / "no changelog" label (why):

## Fix tests

<!-- Only for a pull request whose change files gain `Fixed:` lines. One line for each new `Fixed:` line, starting with its number, 1, 2, 3 ... in the order the Fix tests check lists them (change files by file name, then top to bottom). Each fix needs a test of its own that fails on the code before that fix and passes with it: `tests/<file> > <test name>` (the name as Vitest writes it, a describe block's name and the test's joined by spaces or ` > `; the start of a name covers every test under it, e.g. a describe block; separate several with `; `). A whole file is not accepted, and neither are two fixes shown by exactly the same tests (if one test really shows two fixes, make them one `Fixed:` line, or give one a reason). If no test can show the bug, write `no failing test: <why>`. Two or more fixes need this section (the check fails without it). Example:

1. tests/example.test.ts > adds numbers carries past ten
2. no failing test: only shows in the real program (the Real-program check below)
-->

## Checklist

<!-- Delete what doesn't apply, but say "not needed" rather than leaving a line out. -->

- **Real-program check** (writers, or drawing meant to match ChemDraw): queued / done / not needed. Laptop items added:
  <!-- id, steps, expected result; run with CHEMWEAVE_CORPUS (docs/developers.md) -->
- **Fix tests** (a fix, with a `Fixed:` change line): each fix has its line in **Fix tests** above, with a test of its own that fails on the code before the fix (the Fix tests check runs it) or "no failing test: why" / not a fix. About 25 fixes at most in one pull request; split a larger batch.
- **Precheck:** `npm run precheck` passes (or what fails, and why).
- **Edge cases tested:** empty · very large · malformed file · a failure on the way (network, unreadable file) · the target changing while async work runs · the web build · the other desktop platforms. Not covered, and why:
- **License and IP** (only when adding data, fixtures, names, fonts or third-party code): follows [CONTRIBUTING](https://github.com/nathanohare/Chemweave/blob/main/CONTRIBUTING.md#what-not-to-contribute); sources and licenses:
- **Screens:** no visible change / screenshots attached (`node scripts/screenshot-matrix.mjs <screen>`), the maintainer's mockup pick linked (or the ChemDraw-match exception, S41), and new controls named, placed and behaving as in Office (or ChemDraw for drawing), with icon, label and tooltip ([UI style guide](https://github.com/nathanohare/Chemweave/blob/main/docs/ui-style.md)).
- **Privacy:** no real names, emails, usernames, home folders, institutions or real lab chemistry added ([CONTRIBUTING](https://github.com/nathanohare/Chemweave/blob/main/CONTRIBUTING.md#privacy)); `node scripts/privacy-check.mjs` passes.
- **Chemistry test values** come from a cited outside source, with the reference in a comment, never from running the code: yes / none added.
- **Choices:** where people could plausibly want another behavior, format or look, they can choose it (the default and where the choice is): … / left out, and why (docs/developers.md, Rules for changes): … / none.
- **Replaces:** … (removed here) / nothing.
- **Kept in step** with the places listed under "Places that must stay in step" in [docs/developers.md](https://github.com/nathanohare/Chemweave/blob/main/docs/developers.md#places-that-must-stay-in-step): yes / not affected.
