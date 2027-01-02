# Contributing to CircuiTikZ-Designer

Thanks for helping out! This page explains how pull requests and releases work in this repository.

By submitting a contribution you agree to the [Contributor License Agreement](CLA.md).

## Reporting bugs and requesting features

- Bugs: use the [issues page](https://github.com/Circuit2TikZ/CircuiTikZ-Designer/issues) and describe the steps to reproduce the bug.
- Feature ideas: discuss them on the [ideas page](https://github.com/Circuit2TikZ/CircuiTikZ-Designer/discussions/categories/ideas) first, especially for larger changes.

## Opening a pull request

1. Fork the repository and create a branch from **`dev`**.
2. Make your change and test it thoroughly in the browser (`npm start`).
3. Open the pull request against **`dev`**.

Pull requests into `main` are rejected: `main` only receives the release pull request from `dev`, which is opened by a bot and merged by the maintainers. Direct pushes to `main` and `dev` are not possible.

### Changing the components

The components and the code which draws them are in `src/generated/ctikz/`. These files are generated from the CircuiTikZ source and its manual by `tools/ctikz-transpile`, so don't edit them by hand. The drawings follow CircuiTikZ: if a symbol looks the same in LaTeX, report the problem [there](https://github.com/circuitikz/circuitikz/issues).

What the app wants to be different from the manual is in `tools/ctikz-transpile/library.jsonc`: names, groups, pins and the options in the properties panel. After a change of this file:

```sh
npm run ctikz:setup                        # once, downloads the CircuiTikZ source
node tools/ctikz-transpile/src/library.ts  # after a change of names, groups, pins or labels
npm run ctikz                              # after any other change, a few minutes
```

Save files contain the CircuiTikZ names of the options, so labels can change freely. Files from v0.8.2 and older contain the labels from that time, `src/scripts/save/legacyOptions.ts` translates them. Never change or remove its entries. After a change of the options, run `npm test`.

`npm run ctikz` needs a TeX installation with `latex` and `dvisvgm`. Commit the generated files together with your change. How to update to a new CircuiTikZ release is described in [MAINTAINING.md](MAINTAINING.md#updating-circuitikz).

### One pull request, one change

Each pull request should contain **a single feature or a single bug fix**. Please do not bundle unrelated changes. If you notice something else while working, open a separate pull request for it.

Pull requests are squash merged, so the whole PR becomes one commit, and its title becomes both the commit message and the entry in the release notes. A PR that does several things cannot have a good title, so it will be asked to be split up.

### The pull request title

The title **must follow the [Conventional Commits](https://www.conventionalcommits.org/) format**. A check on the pull request validates it, and you can edit the title at any time (the check re-runs):

```
<type>(<optional scope>): <short description>
```

Write the description for the people reading the release notes: what changes for users, in the imperative mood, without a trailing period.

| Type                                               | Use for                                                               | Release                                 |
| -------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------- |
| `feat`                                             | a new feature or component                                            | minor version                           |
| `fix`                                              | a bug fix                                                             | patch version                           |
| `perf`                                             | a performance improvement                                             | patch version                           |
| `docs`, `refactor`, `test`, `build`, `ci`, `chore` | changes that don't affect users                                       | none, not listed in the release notes   |
| any of the above, with `!` (e.g. `feat(ui)!: ...`) | a breaking change (for example one that changes the save file format) | minor version below 1.0, major from 1.0 |

Examples:

- Good: `fix(ui): label position shift in Firefox after undo/redo`
- Good: `feat: add zener diode with adjustable voltage label`
- Good: `refactor(snapping): simplify grid snapping`
- Bad: `fixed stuff` (no type)
- Bad: `feat: various improvements and fixes` (several changes in one)
- Bad: `fix: bug` (says nothing in the release notes)

Mark breaking changes with `!` in the title and describe the impact in the PR description.

### Checks

Before pushing, you can run the checks that every pull request has to pass (you need the Node.js version from `engines` in [package.json](package.json) or newer):

```sh
npm ci
npx tsc --noEmit        # type check
npx svelte-check --tsconfig ./tsconfig.json  # type check of the Svelte files
npx prettier --check .  # formatting, fix with: npx prettier --write .
npm test                # tests, need Node.js 24 or newer
npm run test:browser    # builds the app and tests it in Chromium, once before: npx playwright install --only-shell chromium
npm run build           # production build
npm run notices:check   # after the build: are all bundled packages in the third-party notices?
```

If the last one fails, for example after adding a dependency, see [third-party notices](MAINTAINING.md#third-party-notices).

To add tests, create a file in `tests/` whose name ends with `.test.mjs` or `.test.ts`. `npm test` and the CI find it on their own. Use [`node:test`](https://nodejs.org/api/test.html), or a script that exits with an error code if something is wrong. Node runs the TypeScript files directly and only removes the types, so the code that tests load can't use enums or parameter properties (`constructor(private x: X)`).

Tests that need the interface are in `tests/browser/` and end with `.spec.ts`. They use [Playwright](https://playwright.dev/docs/writing-tests) and the helper in `tests/browser/app.ts`, and also fail if the app logs an error. To repeat them without a new build, run `npx playwright test`, with `--ui` to watch them.

Some of them try to break the app: `interrupt.spec.ts` interrupts everything that is done with the mouse (e.g. undo while a component is dragged), and `monkey.spec.ts` does random things. After changes to the selection, placing, dragging or undo, let it search longer: `MONKEY_RUNS=100 npx playwright test monkey`.

Loading the app takes longer than most actions, so prefer one test for a whole workflow over a test for each detail. Fixed bugs that belong to no other test are in `regressions.spec.ts`. For a bug that isn't fixed yet, use `test.fail`: the test is then expected to fail, and tells you when the bug is gone.

The pull request cannot be merged until the checks `check`, `build` and `pr-title` pass.

## How releases work

You don't need to do anything for releases, but it explains why the title matters:

- Merged pull requests collect on `dev`.
- A bot keeps a draft pull request from `dev` to `main` whose description shows the next version and the release notes. Both are generated from the titles of the merged pull requests.
- When the maintainers merge that pull request, a release with the website build and the desktop apps attached is created automatically.

Versions follow [semantic versioning](https://semver.org/). Maintainer details are in [MAINTAINING.md](MAINTAINING.md).
