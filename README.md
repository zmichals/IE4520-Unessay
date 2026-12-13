# 52 Laps: A Markov Chain Grand Prix

IE 4520 Stochastic Modeling, final project unessay.

**Target audience:** IE sophomores who haven't taken Stochastic Modeling yet.

A browser game in which each lap of the 52-lap British Grand Prix is one step of a Markov chain.
The state is (position, tire), plus an absorbing DNF state, which gives 67 states.
The player chooses when to pit (1–2 stops, at least two different tires), and the transition matrix decides everything else.

- **Race tab:** the game. It opens with a setup screen that lists the model's assumptions.
- **Behind the scenes tab:** a high-level explanation in four parts: what a Markov chain is, an interactive heatmap of the matrix, the finishing-position prediction (start × Pⁿ) with a lap slider (our project's P⁵² answer), and a 1,000-race simulation of the player's strategy.

## How it's built

All the logic is **Python**. [PyScript](https://pyscript.net) runs it inside the browser, so the site still works on GitHub Pages without a server. The first visit takes about 5–10 seconds while the browser downloads Python.

| File | What it does |
|---|---|
| `model.py` | The Markov chain: loading the matrix, one-lap transitions, exact predictions, random race simulation |
| `charts.py` | Builds the charts as SVG text (bar chart, race chart, heatmap) |
| `main.py` | Runs the page: game rules, button clicks, drawing each screen, and the 1,000-race simulation |
| `index.html` | Page layout and text |
| `style.css` | Colors and layout |
| `pyscript.toml` | Tells PyScript which files `main.py` needs |
| `matrix.json` | The transition matrix (generated from the spreadsheet) |
| `build_matrix.py` | Spreadsheet → `matrix.json` |

Every function has plain-English pseudocode in its docstring.

## Running it

- **Online:** in the repo's **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`. The game appears at `https://<user>.github.io/IE4520-Unessay/`.
- **On your computer:** PyScript needs a local web server; double-clicking `index.html` won't work. In this folder, run
  ```
  python -m http.server
  ```
  then open http://localhost:8000.
- **Testing the model without the page:**
  ```
  python -c "import model; print(model.simulate_race(10, 'M', {20: 'H'}))"
  ```

## Updating the matrix

After editing `Transition Matrix.xlsx` (Sheet1, B2:BP68), close it in Excel and run:

```
python build_matrix.py
```

## Modeling notes

- **Every row sums to 1**, DNF included. `model.py` divides each row by its total as a safeguard against rounding.
- **Stay-out lap:** the same-tire part of your row plus the DNF chance, rescaled to sum to 1.
- **Pit lap:** you drop a fixed number of places (`PIT_LOSS` in `model.py`, by from-tire and to-tire). Tire changes are averaged from the matrix's pit-stop cells; same-tire stops use the overall average of about 3. The DNF chance is the same as on a normal lap.
