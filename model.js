// Markov chain model: states, one-lap transition rows, exact distributions, simulation.
// State index s: tireIndex * 22 + (position - 1); DNF = 66.

const NPOS = 22;
const TIRES = ["S", "M", "H"];
const TIRE_NAME = { S: "Soft", M: "Medium", H: "Hard" };
const NS = 67;
const DNF = 66;
const LAPS = 52;

// Rescale every row to sum to exactly 1 (guards against rounding in the spreadsheet).
const P = MATRIX.map((row) => {
  const s = row.reduce((a, b) => a + b, 0);
  return row.map((v) => v / s);
});

const idx = (pos, t) => TIRES.indexOf(t) * NPOS + pos - 1;
const posOf = (s) => (s === DNF ? null : (s % NPOS) + 1);
const tireOf = (s) => (s === DNF ? null : TIRES[Math.floor(s / NPOS)]);

// Places lost in a pit stop, by [from compound][to compound]. Edit these to change the game.
// Compound changes: averaged from the off-block (pit stop) entries of our matrix, rounded.
// Same-compound stops can't be seen in the matrix, so they use the overall average (2.9 -> 3).
const PIT_LOSS = {
  S: { S: 3, M: 3, H: 4 },
  M: { S: 2, M: 3, H: 3 },
  H: { S: 2, M: 4, H: 3 },
};

// One-lap transition distribution from state s.
// action: "stay" (keep tire), a compound letter (pit for that compound), or "full" (raw matrix P).
const _rows = new Map();
function transRow(s, action) {
  const k = s + "|" + action;
  if (_rows.has(k)) return _rows.get(k);
  const out = new Float64Array(NS);
  if (s === DNF) {
    out[DNF] = 1;
  } else if (action === "full") {
    for (let j = 0; j < NS; j++) out[j] = P[s][j];
  } else if (action === "stay") {
    const b = Math.floor(s / NPOS);
    const row = P[s];
    let sum = row[DNF];
    for (let j = b * NPOS; j < (b + 1) * NPOS; j++) sum += row[j];
    for (let j = b * NPOS; j < (b + 1) * NPOS; j++) out[j] = row[j] / sum;
    out[DNF] = row[DNF] / sum;
  } else {
    // Pit lap: same DNF chance as a normal lap; otherwise drop exactly PIT_LOSS places onto the new tire.
    const d = P[s][DNF];
    const np = Math.min(NPOS, posOf(s) + PIT_LOSS[tireOf(s)][action]);
    out[DNF] = d;
    out[idx(np, action)] = 1 - d;
  }
  _rows.set(k, out);
  return out;
}

function step(vec, actionFor) {
  // actionFor: string, or function(state) -> action
  const out = new Float64Array(NS);
  for (let s = 0; s < NS; s++) {
    const v = vec[s];
    if (v < 1e-15) continue;
    const r = transRow(s, typeof actionFor === "function" ? actionFor(s) : actionFor);
    for (let j = 0; j < NS; j++) if (r[j] !== 0) out[j] += v * r[j];
  }
  return out;
}

function startVec(pos, tire) {
  const v = new Float64Array(NS);
  v[idx(pos, tire)] = 1;
  return v;
}

// strategy: { pos, tire, pits: [{lap, tire}] } ; lap L is the lap on which you stop (transition L-1 -> L)
function actionOnLap(strat, L) {
  const p = strat.pits.find((x) => x.lap === L);
  return p ? p.tire : "stay";
}

// Exact distributions pi_0..pi_52 for a strategy (or for the raw matrix if strat.full)
function exactPath(strat) {
  const path = [startVec(strat.pos, strat.tire)];
  for (let L = 1; L <= LAPS; L++) {
    path.push(step(path[L - 1], strat.full ? "full" : actionOnLap(strat, L)));
  }
  return path;
}

function sampleRow(r) {
  let u = Math.random();
  for (let j = 0; j < NS; j++) {
    u -= r[j];
    if (u <= 0) return j;
  }
  // floating-point leftovers: return last non-zero
  for (let j = NS - 1; j >= 0; j--) if (r[j] > 0) return j;
  return DNF;
}

function simulate(strat) {
  let s = idx(strat.pos, strat.tire);
  for (let L = 1; L <= LAPS; L++) {
    s = sampleRow(transRow(s, actionOnLap(strat, L)));
    if (s === DNF) return { state: DNF, pos: null, dnfLap: L };
  }
  return { state: s, pos: posOf(s), dnfLap: null };
}

// Summaries of a distribution over states
function summarize(vec) {
  const byPos = new Array(NPOS).fill(0);
  for (let s = 0; s < 66; s++) byPos[s % NPOS] += vec[s];
  const fin = byPos.reduce((a, b) => a + b, 0);
  const exp = fin > 0 ? byPos.reduce((a, p, i) => a + p * (i + 1), 0) / fin : NaN;
  return {
    byPos,
    dnf: vec[DNF],
    win: byPos[0],
    podium: byPos[0] + byPos[1] + byPos[2],
    points: byPos.slice(0, 10).reduce((a, b) => a + b, 0),
    expPos: exp,
  };
}

// Odds of gain / hold / lose / DNF for the next lap from state s with an action
function lapOdds(s, action) {
  const r = transRow(s, action);
  const pos = posOf(s);
  let gain = 0, hold = 0, lose = 0;
  for (let j = 0; j < 66; j++) {
    const p = posOf(j);
    if (p < pos) gain += r[j];
    else if (p === pos) hold += r[j];
    else lose += r[j];
  }
  return { gain, hold, lose, dnf: r[DNF] };
}

if (typeof module !== "undefined") {
  module.exports = { P, idx, posOf, tireOf, transRow, step, exactPath, simulate, summarize, lapOdds, PIT_LOSS, NPOS, TIRES, DNF, LAPS };
}
