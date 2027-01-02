# CircuiTikZ transpiler

Generates the TypeScript code with which the app draws the components of CircuiTikZ, from CircuiTikZ's own source. The result is committed in [`src/generated/ctikz/`](../../src/generated/ctikz). Never edit it by hand, the next run overwrites it.

You don't need this tool to build, run or change the app. To update CircuiTikZ, follow [Updating CircuiTikZ](../../MAINTAINING.md#updating-circuitikz). To add or rename components and options, see [`library.jsonc`](library.jsonc).

## Goals

- Every component and every option is drawn as LaTeX draws it, because the code is a translation of what LaTeX runs. Nothing is traced or fitted.
- A new CircuiTikZ release is a new run and a review of the generated diff.
- The app contains only the generated code and a small runtime, no TeX interpreter.

It isn't a general TeX or TikZ implementation: it supports what CircuiTikZ uses and stops with an error at anything else.

## How it works

CircuiTikZ is a program in TeX's macro language. Macros define other macros and whole shapes, and the control flow doesn't nest, so the source can't simply be parsed. The transpiler **runs** it and records what it does:

```
CircuiTikZ's .tex files (the version in circuitikz.json)
   │  lexer
   ▼
TeX engine ── runs the definitions ──► macros, pgfkeys, shapes
   ▼
the same engine, with the options as symbols ── per shape ──► expressions, ifs, loops (IR)
   ▼
optimizer and code generator ──► src/generated/ctikz/
                                      │
             runtime, written by hand: src/scripts/ctikz/
```

1. **Definitions.** The engine ([`src/tex/`](src/tex)) runs the package like TeX does when loading it. PGF and pgfkeys are not run from their source, [`src/pgf/`](src/pgf) replaces the commands that CircuiTikZ calls.
2. **Shapes.** The drawing and anchor code of each shape runs again, with the options, the line width, the transformation and the sizes of texts as symbols. What doesn't depend on them is computed at once, the rest becomes expressions in the intermediate representation ([`src/ir.ts`](src/ir.ts)).
    - **A condition** on a symbol runs both branches and joins them again.
    - **A choice** (e.g. american or european) runs once per value, because its value is part of other names.
    - **A loop** with a symbolic count runs once and becomes a loop. If its body has a symbolic condition, it is unrolled.
    - **An option that is needed while transpiling** is fixed at its default, and the shape is transpiled again. `DETAIL=1` in `src/survey.ts` lists them.
3. **Options.** [`src/options.ts`](src/options.ts) runs each key once and records which parameters it changes.
4. **Code.** [`src/opt.ts`](src/opt.ts) simplifies, [`src/codegen.ts`](src/codegen.ts) writes TypeScript. Functions that several shapes have in common are only written once.
5. **Library.** [`src/library.ts`](src/library.ts) builds the list of components from CircuiTikZ's manual, with their names, groups, pins and options. `library.jsonc` only says what should be different.

**Texts** in the symbols are typeset by LaTeX while generating and saved as outlines with their size. Texts of the user are typeset by MathJax in the app.

**Path components** are only partly generated: their symbols are, but the placement on the path, the leads, voltages, currents and labels are ported by hand, in `preparePathSymbol` ([`nodeDrawing.ts`](../../src/scripts/ctikz/nodeDrawing.ts)) and [`annotations.ts`](../../src/scripts/ctikz/annotations.ts). Changes of CircuiTikZ there have to be ported, too.

**Numbers:** TeX calculates lengths in steps of 1/65536 pt and pgfmath with five decimals, the generated code with floats. The checks allow a difference of 0.01 pt.

## Running it

You need a TeX installation with `pdflatex`, `latex` and `dvisvgm`, and the Node.js version in [`.nvmrc`](../../.nvmrc). In the repository root:

```sh
npm run ctikz:setup  # once: downloads the CircuiTikZ version of circuitikz.json and checks it
npm run ctikz        # generates everything (a few minutes)
```

If only names, groups, pins or texts changed, `node tools/ctikz-transpile/src/library.ts` is enough.

## Comparing with LaTeX

[`src/oracle.ts`](src/oracle.ts) makes LaTeX write down every line, curve, color, text and anchor that PGF draws, and compares it with the generated code. The scripts run in this folder. Their options are explained in their first lines; most have `ONLY=<regex>` for some components and `TOP=<n>` for more of the differences.

| Script                                | Compares                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| `src/survey.ts`                       | all shapes; with `FREE=all VARIANTS=3` also random combinations of all options  |
| `dev/scalecheck.ts`                   | nodes and their pins, scaled, rotated and mirrored                              |
| `dev/pathcheck.ts`                    | path components with leads and poles                                            |
| `dev/annotationcheck.ts`              | voltages, currents and labels, random samples                                   |
| `dev/voltagecheck.ts`                 | the same as complete combinations of styles, conventions and directions         |
| `dev/defaultscheck.ts`                | global defaults, and components that keep their look without them               |
| `dev/dialogcheck.ts`                  | every setting in the dialog of the global defaults                              |
| `dev/importanchors.ts`                | the positions of anchors in the TikZ import                                     |
| `dev/colorcheck.ts`                   | line and fill colors                                                            |
| `dev/symcompare.ts`, `nodecompare.ts` | the drawings and pins of [`tools/symbol-convert`](../symbol-convert), not LaTeX |

To run several at once, give each its own `OUT_DIR`, e.g. `OUT_DIR=$PWD/out-a`. It has to be in this folder (`out*/` is ignored by Git), because the generated code imports the runtime with a relative path.

## Finding a mistake

| Script                                       | Use                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------- |
| `SHAPES=<names> DETAIL=1 node src/survey.ts` | only some shapes, with the options of each case that is different   |
| `dev/diff.ts <shape>`                        | LaTeX's and our drawing commands side by side                       |
| `dev/onevar.ts <shape>`                      | which single option makes the difference                            |
| `dev/angle.ts <shape> <angle>`               | anchors given as an angle                                           |
| `dev/nodeanchors.ts <shape>`                 | the anchors that a node only defines when it is created             |
| `dev/lasttoks.ts <shape>`                    | the last tokens before an error without a position                  |
| `dev/key1.ts <key> [value]`                  | runs a single key                                                   |
| `dev/tex.ts '<code>' <macros>`               | runs TeX code in our engine and prints macros                       |
| `dev/time1.ts <shape>`                       | how long a shape takes; with `JOINS=1` why branches can't be joined |

An invalid combination of options, which also stops LaTeX, becomes `rt.fail(…)` in the generated code.

## Known differences

- PGF's fixed-point numbers are sometimes less exact than ours, e.g. 0.011 pt at IEEE gates with scale 2.
- Random combinations can be invalid for LaTeX, e.g. "Dimension too large". They are listed as `LaTeX error`.
- Arrow tips that CircuiTikZ doesn't use stop with an error.

## License

The generated code is a translation of CircuiTikZ, and parts of the runtime are ported from PGF. Both are used under the LaTeX Project Public License, which requires a notice of the changes, a pointer to the original, and that nobody blames the original authors for our mistakes. That is what the header of each generated file and the [third-party notices](../../MAINTAINING.md#third-party-notices) are for, so keep both.
