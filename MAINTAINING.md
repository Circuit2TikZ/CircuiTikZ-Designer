# Maintaining CircuiTikZ-Designer

Notes for maintainers on branches, pull requests and releases. Contributors only need
[CONTRIBUTING.md](CONTRIBUTING.md).

## Branches and rules

| Branch | Receives                                 | Merge method          |
| ------ | ---------------------------------------- | --------------------- |
| `dev`  | all pull requests from contributors      | squash and merge      |
| `main` | only the release pull request from `dev` | create a merge commit |

Both branches are protected by rulesets: no direct pushes, no force pushes, no deletion, pull request required, and the status checks below must pass. The bypass list is empty.

| Check           | Workflow            | Required on   |
| --------------- | ------------------- | ------------- |
| `check`         | `ci.yml`            | `dev`, `main` |
| `build`         | `ci.yml`            | `dev`, `main` |
| `pr-title`      | `pr-title.yml`      | `dev`, `main` |
| `source-branch` | `source-branch.yml` | `main`        |

- `check` runs the type check and the formatting check on every pull request. `build` runs the production build, the [third-party notices](#third-party-notices) check and a desktop packaging and start test for pull requests targeting `main` or `dev`. `browser-tests` builds the app and tests its main workflows in Chromium, for the same pull requests as `build`. None of them runs for the release PR while it is a draft. Nothing runs on pushes, so a branch without a pull request is not checked.
- `pr-title` validates that the PR title is a conventional commit.
- `source-branch` fails for pull requests into `main` that don't come from `dev` of this repository.
- Do not enable "Require branches to be up to date" for `main`. After a release, `dev` is one merge commit behind `main`, and that setting would force a back-merge each time.

## Reviewing and merging a pull request

1. Check that the PR does **one thing**. If not, ask for a split. A squash commit with a good title is the goal.
2. Check the title: the right type, a scope if useful, and a description that reads well in release notes. Fix the title yourself if needed.
3. Check for breaking changes. They need `!` in the title, otherwise the version bump will be wrong.
4. Squash and merge. The commit message is the PR title (with the PR number appended).

Because the version and the notes are derived from the squash commit, a wrong title cannot be fixed by editing it after the merge.

## Releasing

Everything except the final merge and the website deployment is automatic.

1. Whenever `dev` contains a releasable change (`feat`, `fix`, `perf` or a breaking change since the last release), the `Release preview` workflow opens a **draft** pull request `chore(release): vX.Y.Z` from `dev` to `main`. On every further push to `dev` it updates the title with the next version and the description with the version and the notes. With only `chore`, `ci`, `docs`, `refactor`, `test` or `build` changes, no PR is opened.
2. When you want to release, review the version and notes in the description, mark the PR **Ready for review** (this starts `check` and `build`), wait for the checks and merge it with a **merge commit**.
3. The `Release` workflow runs on the push to `main`. It computes the version and the notes again, builds the website and the desktop app, and only when every build succeeded creates the tag and the GitHub release (with the notes and all files). If a build or the start check of a desktop app fails, nothing is released: fix the cause, or re-run the failed jobs from the Actions tab, and the release follows.
4. Deploy the website manually: download the zip from the release and unpack it on the server. It contains a hidden file `.htaccess` (from `src/website/`), which has to be next to `index.html`: it turns on compression and caching. File managers and `cp folder/*` skip hidden files. To check it: `curl -sI -H 'Accept-Encoding: gzip' https://circuit2tikz.tf.fau.de/designer/` should show `Content-Encoding: gzip`.

The release contains:

| File                                          | Content                               |
| --------------------------------------------- | ------------------------------------- |
| `circuitikz-designer-web-vX.Y.Z.zip`          | the website (what you deploy)         |
| `circuitikz-designer-X.Y.Z-win-x64-setup.exe` | Windows installer (Squirrel)          |
| `CircuiTikZ-Designer-win32-x64-X.Y.Z.zip`     | Windows, portable                     |
| `circuitikz-designer_X.Y.Z_amd64.deb`         | Debian/Ubuntu and derivatives (x64)   |
| `circuitikz-designer-X.Y.Z-1.x86_64.rpm`      | Fedora/openSUSE and derivatives (x64) |
| `CircuiTikZ-Designer-linux-x64-X.Y.Z.zip`     | Linux, any distribution, portable     |
| `CircuiTikZ-Designer-darwin-arm64-X.Y.Z.zip`  | macOS (Apple Silicon)                 |
| `SHA256SUMS.txt`                              | checksums of all files above          |

The desktop apps are **not code signed**. Windows shows a SmartScreen warning ("Windows protected your PC", then "More info", then "Run anyway") and macOS refuses to open the app at first (try to open it, then "Open Anyway" in System Settings > Privacy & Security). The macOS app only has an ad hoc signature, made in `forge.config.js`. It has to be valid, otherwise macOS reports the downloaded app as damaged and offers no way to open it. Signing needs a paid Apple Developer account for macOS and a certificate (or a signing service) for Windows, and is not set up yet. There is no Intel macOS or arm64 Linux build yet.

**Dry run:** to test the builds without releasing, run the `Release` workflow manually (Actions tab → Release → Run workflow, optionally with a dummy version). It builds the website and the desktop apps for all platforms and keeps the files as workflow artifacts for 3 days. It creates no tag and no release. Do this after changing the desktop packaging or the release workflow.

The desktop packaging is configured in `forge.config.js`, the icons are in `src/icons/` (`app.ico` and `app.icns` are generated from `android-icon-512x512.png`). Pull requests only package and start the app on Linux (in the `build` check), the installers are built by the release workflow. It also unpacks the portable zip of each platform and checks with `scripts/checkDesktop.mjs` that the app starts, on macOS also its signature. The deb is installed and checked the same way, the rpm and the Windows installer are not tested. To try the packaging locally: `npm run package` (then `node scripts/checkDesktop.mjs out/<folder>` starts the app and checks it; `npm run make` also creates the installers, which needs `dpkg`, `fakeroot` and `rpmbuild` on Linux). The source maps in `dist/` are not packaged into the desktop apps. The website zip contains them, so that errors on the deployed website can be debugged.

No commit is made for a release: the version in `package.json` (and the lockfile) is the placeholder `0.0.0` and is intentionally never changed. The tag is the source of truth. The website and desktop jobs of the release workflow run `npm version <version> --no-git-tag-version` in the CI workspace before building, so only the released builds contain the real version. Local and development builds show `v0.0.0`. Do not run `npm version` yourself or commit a version bump. A new build job in the release workflow needs the same step before it builds.

### Version rules

The version is calculated by `scripts/release.mjs` from the squashed commit titles since the latest `vX.Y.Z` tag:

| Base       | breaking | `feat` | `fix` / `perf` |
| ---------- | -------- | ------ | -------------- |
| 0.x        | minor    | minor  | patch          |
| 1.0 and up | major    | minor  | patch          |

Other types never release. A release is only created if at least one `feat`, `fix`, `perf` or breaking commit is included, or if the version is [overridden](#going-to-10-or-overriding-a-version). The preview in the PR description shows exactly what would be released. Commits whose title is not a conventional commit are silently ignored, so if something is missing from the preview, check its title.

### Going to 1.0 (or overriding a version)

Add a label named `release-as:X.Y.Z` (for example `release-as:1.0.0`) to the release PR **before merging**. The title and description update to the new version and the release uses it. The version must be greater than the latest release, otherwise the workflow fails with an error and nothing is released. The label can be created on the fly in the PR sidebar.

### Fixing a release PR

- **Wrong version or notes:** a title was wrong. The merged commit cannot be changed. Override the version with `release-as`, or edit the notes of the GitHub release after it has been created.
- **Release notes of an old commit are missing:** the commit title wasn't conventional. Add an empty commit with a proper `fix:` or `feat:` title through a PR (this is how the Firefox label fix was kept in the notes).
- **Release failed:** check the `Release` workflow run. Nothing is created until the last step, so fix the cause and re-run the workflow.

## Updating CircuiTikZ

The app draws its components with TypeScript code which `tools/ctikz-transpile` generates from the CircuiTikZ source. Dependabot can't update CircuiTikZ. Instead, the `CircuiTikZ update` workflow checks monthly for a new release and opens an issue. It reports each version once, closing the issue skips that version.

You need the Node.js version in `.nvmrc` (the import check and the tests don't run with every newer one) and a TeX installation with `pdflatex`, `latex` and `dvisvgm`. The CircuiTikZ of your TeX installation is not used and not changed.

1. Run the [checks](#checks-against-latex) with the current version and keep the results. A few known differences are always reported, so only new ones matter.
2. Set `version` in `tools/ctikz-transpile/circuitikz.json` and run `npm run ctikz:setup`. It stops because of the old checksums and prints the new ones. Copy them into the file and run it again.
3. Compare the two releases in `tools/ctikz-transpile/.circuitikz/` (e.g. `diff -r`) and read the release notes. Two things are not updated automatically:
    - **Code that was ported by hand:** changes in `pgfcircvoltage.tex`, `pgfcirccurrent.tex` and `pgfcirclabel.tex` belong into `src/scripts/ctikz/annotations.ts`, changes of how `pgfcircpath.tex` places a component on its path into `preparePathSymbol` in `src/scripts/ctikz/nodeDrawing.ts`.
    - **New options:** add those which the app should offer to `tools/ctikz-transpile/library.jsonc`. New components are added on their own, with the name in the manual.
4. Run `npm run ctikz` (a few minutes). See below if it stops.
5. Review the diff of `src/generated/ctikz/`: new, removed or renamed components and options in `library.ts` first, then the drawing code. Then run the checks again, `npm test`, and look at the changed components in the app (`npm start`).
6. Regenerate the [third-party notices](#third-party-notices), which name the CircuiTikZ version, and update the version at the beginning of `annotations.ts`.
7. Commit all of it together with `circuitikz.json`. Use `feat` for the title if there are new components or options, or `fix` if only drawings changed.

If `npm run ctikz` stops or prints errors:

- **`<shape>: <error>`, then `<component> can't be drawn with the generated code`:** CircuiTikZ uses TeX or PGF code which the transpiler doesn't know yet. It has to be added in `tools/ctikz-transpile/src/`.
- **`library.jsonc has no group for the section …`:** the manual has a new section, add it to a group in `library.jsonc`.
- **`the manual has no component …`, `… has no anchor …`, `the option … has no effect`:** something in `library.jsonc` was renamed or removed in CircuiTikZ.

A run that stopped leaves incomplete files in `src/generated/ctikz/`, which the type check and the tests may not notice. Never commit them, fix the cause and run it again.

Old save files have to keep working. If `npm test` fails because CircuiTikZ renamed or removed an option, don't change the entries in `src/scripts/save/legacyOptions.ts`, files with these names exist. Increase the version in `src/scripts/save/saveVersion.ts` and translate the old name in `src/scripts/save/convertSaveFile.ts`.

### Checks against LaTeX

They draw the components with the app's code and with LaTeX and compare the results. Run them in `tools/ctikz-transpile`, each takes a few minutes at most:

```sh
node dev/scalecheck.ts       # nodes and their pins
node dev/pathcheck.ts        # path components
node dev/annotationcheck.ts  # voltages, currents and labels
# the anchors in the TikZ import
node --experimental-transform-types --import ../../tests/import/register.mjs dev/importanchors.ts
```

They only use each option on its own. After a change of the transpiler, `FREE=all VARIANTS=3 node src/survey.ts` also compares all shapes with random combinations of options (up to 10 minutes).

`tools/symbol-convert` is the former way to create the symbols. It has its own CircuiTikZ version and doesn't have to be updated.

## Third-party notices

Every build ships `src/licenses/THIRD-PARTY-NOTICES.txt` (linked from the About dialog) with the licenses of the third-party packages, fonts and icons it contains. The file is generated by `scripts/generateNotices.mjs` from the source maps of a build, so it lists exactly the packages whose code is in the bundles, plus the packages whose files are only copied (MathJax and the icon font) and what only the desktop app ships (`electron-squirrel-startup`).

- The `build` check runs `npm run notices:check`. It fails if a package is in the bundles but missing in the file, or if the CircuiTikZ version is wrong, and tells you what to do. Version updates of packages alone don't make it fail.
- After adding a dependency (or when a new package shows up in the bundles): build into an **empty** directory and regenerate, then commit the file:
    ```sh
    npx vite build --outDir /tmp/notices-build
    node scripts/generateNotices.mjs --dist=/tmp/notices-build
    ```
    (`npm run build && npm run notices` works too if `dist/` is clean, the script refuses to read a `dist/` with the output of several builds.)
- The script stops with an error for things it can't resolve by itself: a dependency whose code isn't in any bundle (add it to `COPIED` if the build copies its files, or to `DESKTOP_EXTRAS` if only the desktop app ships it), or code that was compiled into another package (add it to `INLINED` with its license text). Packages whose metadata has a wrong license go to `OVERRIDES`.
- Fonts, icons and other data that aren't npm packages are described in the header of the file (in the script). Add new ones there, with the license text in `src/fonts/` or `src/icons/`, and link the license from the About dialog if the license requires the text to be shown.
- Code translated from CircuiTikZ or PGF/TikZ needs a notice at the beginning of its file, like the one in `src/scripts/ctikz/annotations.ts`, and an entry in the header of the file. The generated code gets both on its own.
- The notices of the desktop runtime (Electron and Chromium) are the files `LICENSE` and `LICENSES.chromium.html` next to the executable, they are created by Electron's packager.

## Secrets and settings

- **GitHub App for the release PR:** the `Release preview` workflow opens and updates the release PR with a short-lived token of a GitHub App owned by the organization, so the PR is authored by the app (`<app name>[bot]`), not by a person. PRs opened with the default `GITHUB_TOKEN` don't run the pull request workflows, so the required checks would never report; that's why an app token is used. It needs:
    - the repository **variable** `RELEASE_APP_CLIENT_ID` (the app's client ID) and the repository **secret** `RELEASE_APP_PRIVATE_KEY` (the full content of a private key generated for the app),
    - an app with the repository permissions _Pull requests: read and write_ and _Contents: read_ (nothing else), installed on this repository only.

    Without the variable the workflow falls back to `GITHUB_TOKEN`: the PR is still opened and updated, but it has to be closed and reopened once to run the required checks. The token is created per run and expires after an hour, so there is nothing to renew. To rotate the key, generate a new private key in the app's settings, update the secret and delete the old key. Because the app authors the release PR, a maintainer can approve it themselves if approvals are required.

- **Default branch** is `dev`, so new pull requests target it by default.
- **Merge settings:** allow squash merging (default message: the PR title) and merge commits. Rebase merging can stay disabled.
- **Dependabot** (`.github/dependabot.yml`) opens monthly updates against `dev`, for npm packages (grouped) and GitHub Actions. All updates of `svgo` and major updates of `typescript`, `hotkeys-js`, `electron` and `mathjax` are ignored and have to be done manually; the reasons are in the file. The Python packages of the symbol converter are not covered. CircuiTikZ is not covered either, `circuitikz-update.yml` reports new releases, see [Updating CircuiTikZ](#updating-circuitikz).

## Workflows

| File                    | Trigger                          | Purpose                                                    |
| ----------------------- | -------------------------------- | ---------------------------------------------------------- |
| `ci.yml`                | pull requests                    | type check, formatting, tests, browser tests, build        |
| `pr-title.yml`          | pull requests                    | conventional commit check for the PR title                 |
| `source-branch.yml`     | pull requests into `main`        | only `dev` may be merged into `main`                       |
| `release-preview.yml`   | push to `dev`, release PR events | opens/updates the draft release PR                         |
| `release.yml`           | push to `main`                   | version, tag, GitHub release, website zip and desktop apps |
| `circuitikz-update.yml` | monthly, manual                  | opens an issue for a new CircuiTikZ release                |

When changing the release logic, `scripts/release.mjs` can be run locally:
`node scripts/release.mjs --ref origin/dev --preview` prints the next version and the notes without changing anything.
