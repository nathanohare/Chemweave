# Notes for coding agents

Chemweave is a chemistry drawing program with Office-style slides, documents and spreadsheets. Read
these before changing anything, and follow them as a person contributing would:

- [CONTRIBUTING.md](CONTRIBUTING.md): what may and may not go into the repository (nothing made by
  ChemDraw, Word, PowerPoint, Excel or another commercial program; libraries only under licenses
  compatible with GPL version 3, listed in THIRD-PARTY-NOTICES.md).
- [docs/developers.md](docs/developers.md): how to build and test, the **Rules for changes**, the
  **Checks for the standing rules** (R1 to R17: what each checks and how to run it) and the
  **Places that must stay in step**.
- [docs/ui-style.md](docs/ui-style.md): the UI style guide (S1 to S100) for anything people see:
  Office names for commands, American spelling, Title Case, real subscripts in formulas.
- [.github/pull_request_template.md](.github/pull_request_template.md): what every pull request
  says.

In short:

- No personal information and no real lab chemistry anywhere in the repository: placeholders
  ("Researcher", "Example Lab", `jdoe`) and textbook chemistry only, and "the maintainer" for a
  decision in a comment (CONTRIBUTING.md, Privacy; checked by `node scripts/privacy-check.mjs`).
- Build test files in the tests themselves; never commit drawings or Office files made by another
  program, or anyone's own files.
- Chemistry values in tests come from a cited outside source, with the reference in a comment,
  never from running the code under test.
- A check's known-problems list is for problems that were there before; never add a new problem to
  one to make a check pass, and never weaken a check.
- Every automatic value can be changed by hand; every command is undone in one step.
- Pick the best default, not the only answer: when some people could plausibly want the alternative,
  build both and let them choose (docs/developers.md, Rules for changes, says when not to).
- Every pull request that changes the app adds a change file to `changes/` saying in plain words what
  it changed (`changes/README.md`); it becomes the release notes, Help ▸ What's New and CHANGELOG.md.
  Never edit CHANGELOG.md by hand.
- Asked to put someone's Supporting Information or lab data into a Chemweave SI project (a `.chemsi` file or a folder with `project.json`)? That is not a code change: follow [docs/guide/si-import-for-ai.md](docs/guide/si-import-for-ai.md).
- Run the tests for what you changed (`npx vitest run tests/<file>`) and `npm run typecheck:strict`
  before committing, and `npm run precheck` before pushing.
