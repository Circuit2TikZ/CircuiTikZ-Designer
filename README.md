# CircuiTi*k*Z-Designer

[![License](https://img.shields.io/github/license/circuit2tikz/circuitikz-designer)](LICENSE)
![GitHub last commit (dev)](https://img.shields.io/github/last-commit/circuit2tikz/circuitikz-designer/dev)
![GitHub commit activity (dev)](https://img.shields.io/github/commit-activity/m/circuit2tikz/circuitikz-designer/dev)
![GitHub Issues or Pull Requests](https://img.shields.io/github/issues/circuit2tikz/circuitikz-designer)

A visual editor for circuit diagrams in LaTeX: draw your circuit and export it as CircuiTi*k*Z code. It runs in the browser, **[try it online](https://circuit2tikz.tf.fau.de/designer/)**, or as a [desktop app](#desktop-app).

![A buck converter with its control loop in the editor](./examples/buck-converter.png)

## From the drawing to your document

The "CircuiTikZ" export gives you the code of the circuit above:

```latex
\begin{tikzpicture}[transform shape]
    % Paths, nodes and wires:
    \node[shape=rectangle, fill={rgb,255:red,240;green,240;blue,255}, draw, dash pattern={on 1.6pt off 1.6pt}, minimum width=6.75cm, minimum height=3.75cm] at (8.625, 3.125){} node[anchor=south west, align=left, text width=6.341cm, inner sep=6pt] at (5.243, 1.243){Control};
    \draw (2, 9) to[battery1, l_={$V_\mathrm{in}$}] (2, 7);
    \node[ground] at (2, 7){};
    \node[nigfete, bodydiode, rotate=90](M1) at (4.5, 10){};
    \draw (2, 9) |- (3.73, 10);
    \draw (5.27, 10) -- (6, 10);
    \draw (6, 7) to[full diode, l={$D$}] (6, 10);
    \node[ground] at (6, 7){};
    \draw (6, 10) to[cute inductor, l={$L$}, i>^=$i_L$] (9, 10);
    \draw (9, 10) to[capacitor, l_={$C$}] (9, 7);
    \node[ground] at (9, 7){};
    \draw (9, 10) -- (11, 10);
    \draw (11, 10) to[european resistor, l_={$R$}, v^=$v_\mathrm{out}$] (11, 7);
    \node[ground] at (11, 7){};
    \node[op amp, noinv input up, xscale=-1](A1) at (7, 3.5){};
    \draw (4.77, 9.02) |- (5.81, 3.5);
    \node[shape=rectangle, draw, minimum width=1.5cm, minimum height=1cm] at (10.5, 3.99){} node[anchor=center, align=center, text width=1.133cm, inner sep=5.4pt] at (10.5, 3.99){PI};
    \draw[-latex] (9.75, 3.99) -- (7.85, 3.99);
    \draw (8.19, 3.01) -- (8.75, 3.01);
    \draw (8.75, 3.01) to[vsourcetri] (8.75, 1.75);
    \node[tlground] at (8.75, 1.75){};
    \draw[-latex] (10.5, 2.25) -- (10.5, 3.49);
    \node[ocirc](V) at (10.5, 2.25){} node[anchor=west] at (V.east){$V_\mathrm{ref}$};
    \draw[-latex] (11, 10) -- (13, 10) |- (11.25, 3.99);
    \node[circ] at (6, 10){};
    \node[circ] at (9, 10){};
    \node[circ] at (11, 10){};
\end{tikzpicture}
```

Put it into your document, which only needs `\usepackage{circuitikz}`. This is what LaTeX makes of it:

<img src="./examples/buck-converter_latex.png" alt="The buck converter, set by LaTeX" width="600" />

You can also go the other way, and open CircuiTi*k*Z code in the editor.

## More examples

|                     Digital circuits, with pins that you can label                      |           Block diagrams, here in dark mode            |
| :-------------------------------------------------------------------------------------: | :----------------------------------------------------: |
| ![An edge detector with a multiplexer and two flip-flops](./examples/edge-detector.png) | ![A superheterodyne receiver](./examples/receiver.png) |

The save files of all three circuits are in [examples](./examples). Download one and choose "Open" in the app to try it.

## Features

- **Component library:** more than 400 components of CircuiTi*k*Z with a search, plus wires, arrows, texts, rectangles, ellipses and polygons
- **Drawn like in LaTeX:** the symbols are drawn by code that is generated from the source of CircuiTi*k*Z
- **Configurable components:** change their options, colors and lines, the number of pins of chips, multiplexers and gates, or the texts inside of them
- **Annotations:** labels, voltages and currents with LaTeX formulas
- **Arranging:** snap, rotate, flip, scale, align, distribute, group, and change the order of the layers
- **Global defaults:** set styles, sizes and colors once for the whole circuit
- **Import:** open existing CircuiTi*k*Z code, with a report of what could not be read
- **Export:** CircuiTi*k*Z code and SVG
- **Several circuits at once:** each browser tab has its own one, and it is still there after a reload
- **Light and dark mode**, for computers and tablets

## Help

The circled question mark in the top right corner of the app explains how to use it and lists all shortcuts. For everything else, ask in the [discussions](https://github.com/Circuit2TikZ/CircuiTikZ-Designer/discussions/categories/general).

## Desktop app

The [latest release](https://github.com/Circuit2TikZ/CircuiTikZ-Designer/releases/latest) has apps for Windows, Linux (both x64) and macOS (Apple Silicon). They are not code signed, so the system warns you when you open them for the first time:

- **Windows:** "More info", then "Run anyway"
- **macOS:** try to open the app, then choose "Open Anyway" in System Settings > Privacy & Security

## Run it from the source

You need [Node.js](https://nodejs.org/) 22.13 or newer.

```sh
git clone https://github.com/Circuit2TikZ/CircuiTikZ-Designer.git
cd CircuiTikZ-Designer
npm install
npm start
```

Then open the address that is shown in the terminal.

## Contributing

- **Bugs:** report them on the [issues page](https://github.com/Circuit2TikZ/CircuiTikZ-Designer/issues), with the steps to reproduce them.
- **Ideas:** discuss them on the [ideas page](https://github.com/Circuit2TikZ/CircuiTikZ-Designer/discussions/categories/ideas).
- **Code:** open a pull request against `dev`, with one feature or bug fix. [CONTRIBUTING.md](CONTRIBUTING.md) has the details.

## License

[GPL-3.0](LICENSE)
