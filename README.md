# 52 Laps: A Markov Chain Grand Prix

IE 4520 Stochastic Modeling, final project unessay.

**Target audience:** IE sophomores who haven't taken Stochastic Modeling yet.

A browser game in which each lap of the 52-lap British Grand Prix is one step of a Markov chain.
The state is (position, tire compound), plus an absorbing DNF state, which gives 67 states.
The player chooses when to pit (1–2 stops, at least two compounds), and the transition matrix decides everything else.

- **Race tab:** the game. It opens with a setup screen that lists the model's assumptions.
- **Behind the scenes tab:** the math. It covers Markov chain basics, an interactive heatmap of the transition matrix, π₀Pⁿ with a lap slider (our project's P⁵² answer), the player's own strategy as a product of matrices with the exact answer compared to 1,000 simulated races, and the model's limitations.

## Running it

Open `index.html` in a browser. It doesn't need a server or a build step.

To publish it with GitHub Pages, go to the repo's **Settings → Pages → Deploy from a branch**, choose `main` and `/ (root)`. The site appears at `https://<user>.github.io/IE4520-Unessay/`.

## Updating the matrix

The game reads `matrix.js`, which is generated from `Transition Matrix.xlsx` (Sheet1, B2:BP68). After editing the spreadsheet, close it in Excel and run:

```
python build_matrix.py
```

## Files

| File | What it does |
|---|---|
| `index.html`, `style.css` | Page structure and styling |
| `model.js` | The Markov chain: row normalization, stay-out and pit transition rows, exact distributions, simulation |
| `charts.js` | SVG and canvas charts (distribution, race trace, line chart, heatmap) |
| `app.js` | The game and the Behind the scenes interactions |
| `matrix.js` | Generated transition matrix data |
| `build_matrix.py` | Spreadsheet → `matrix.js` |

## Modeling notes

- **Rows are rescaled to sum to 1.** In the spreadsheet, the DNF column was added on top of rows whose 66 position/tire entries already summed to 1, so row sums ranged from 1.00 to 1.07.
- **Stay-out lap:** the same-compound block of the row plus DNF, renormalized.
- **Pit lap:** the row's entries for the new compound (where cars that changed compound ended up), scaled by 1 − P(DNF). If the data has no pit stop from that exact (position, compound) to that compound, we use the pooled distribution of places lost across all observed stops instead (about 2.9 places on average).
