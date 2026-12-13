// Markov chain model: states, one-lap transition rows, exact distributions, simulation.
// State index s: tireIndex * 22 + (position - 1); DNF = 66.

const NPOS = 22;
const TIRES = ["S", "M", "H"];
const TIRE_NAME = { S: "Soft", M: "Medium", H: "Hard" };
const NS = 67;
const DNF = 66;
const LAPS = 52;

// Rescale every row to sum to 1 (the spreadsheet's DNF column sits on top of rows that already sum to 1).
const P = MATRIX.map((row) => {
  const s = row.reduce((a, b) => a + b, 0);
  return row.map((v) => v / s);
});

const idx = (pos, t) => TIRES.indexOf(t) * NPOS + pos - 1;
const posOf = (s) => (s === DNF ? null : (s % NPOS) + 1);
const tireOf = (s) => (s === DNF ? null : TIRES[Math.floor(s / NPOS)]);

// Pooled "places lost in a pit stop" distribution over every off-block (compound-change) entry of P.
const PIT_SHIFT = (() => {
  const m = new Map();
  let tot = 0;
  for (let a = 0; a < 3; a++)
    for (let b = 0; b < 3; b++) {
      if (a === b) continue;
      for (let i = 0; i < NPOS; i++)
        for (let j = 0; j < NPOS; j++) {
          const v = P[a * NPOS + i][b * NPOS + j];
          if (v > 0) { m.set(j - i, (m.get(j - i) || 0) + v); tot += v; }
        }
    }
  for (const [k, v] of m) m.set(k, v / tot);
  return m;
})();
const PIT_SHIFT_MEAN = [...PIT_SHIFT].reduce((a, [k, v]) => a + k * v, 0);

function pitHasData(s, u) {
  const ui = TIRES.indexOf(u);
  for (let j = 0; j < NPOS; j++) if (P[s][ui * NPOS + j] > 0) return true;
  return false;
}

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
    const u = TIRES.indexOf(action);
    const row = P[s];
    const d = row[DNF];
    out[DNF] = d;
    let sum = 0;
    for (let j = 0; j < NPOS; j++) sum += row[u * NPOS + j];
    if (sum > 0) {
      for (let j = 0; j < NPOS; j++) out[u * NPOS + j] = ((1 - d) * row[u * NPOS + j]) / sum;
    } else {
      const pos = posOf(s);
      for (const [shift, w] of PIT_SHIFT) {
        const np = Math.min(NPOS, Math.max(1, pos + shift));
        out[u * NPOS + np - 1] += (1 - d) * w;
      }
    }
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
  module.exports = { P, idx, posOf, tireOf, transRow, step, exactPath, simulate, summarize, lapOdds, pitHasData, PIT_SHIFT, PIT_SHIFT_MEAN, NPOS, TIRES, DNF, LAPS };
}
