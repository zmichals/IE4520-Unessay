// UI: the race game + the "Behind the scenes" tab.

const $ = (id) => document.getElementById(id);
const ordinal = (n) => "P" + n;
const tireBadge = (t, big) => `<span class="tire tire-${t}${big ? " tire-big" : ""}" title="${TIRE_NAME[t]}">${t}</span>`;

// ============================== TABS ==============================
function showTab(name) {
  document.querySelectorAll(".tab").forEach((b) => {
    const on = b.dataset.tab === name;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on);
  });
  $("tab-race").classList.toggle("hidden", name !== "race");
  $("tab-math").classList.toggle("hidden", name !== "math");
  if (name === "math") Math_.render();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

// ============================== SETUP ==============================
const setup = { pos: 10, tire: "M" };

function renderSetup() {
  const gp = $("grid-picker");
  gp.innerHTML = "";
  for (let p = 1; p <= NPOS; p++) {
    const b = document.createElement("button");
    b.className = "slot" + (p === setup.pos ? " active" : "") + (p % 2 === 0 ? " even" : "");
    b.textContent = ordinal(p);
    b.onclick = () => { setup.pos = p; renderSetup(); };
    gp.appendChild(b);
  }
  const tp = $("tire-picker");
  tp.innerHTML = "";
  const blurb = { S: "Grippy, quick out of the blocks", M: "The all-rounder", H: "Durable and steady" };
  TIRES.forEach((t) => {
    const b = document.createElement("button");
    b.className = "tire-btn" + (t === setup.tire ? " active" : "");
    b.innerHTML = `${tireBadge(t, true)}<span><b>${TIRE_NAME[t]}</b><br><span class="small muted">${blurb[t]}</span></span>`;
    b.onclick = () => { setup.tire = t; renderSetup(); };
    tp.appendChild(b);
  });
  $("tire-hint").textContent = "(Real-world flavor only: in the model each compound is just a different block of the matrix.)";
}

// ============================== GAME ==============================
let G = null;
let autoTimer = null;

function startRace() {
  G = {
    startPos: setup.pos, startTire: setup.tire,
    s: idx(setup.pos, setup.tire), lap: 0,
    pits: [], history: [{ lap: 0, pos: setup.pos, tire: setup.tire, pit: false }],
    log: [], done: false, dnfLap: null,
  };
  $("setup").classList.add("hidden");
  $("race").classList.remove("hidden");
  $("result").classList.add("hidden");
  renderRace();
  window.scrollTo({ top: 0 });
}

const curTire = () => tireOf(G.s) || G.history[G.history.length - 1].tire;
const curPos = () => posOf(G.s);
// F1 rule: at least one stop and at least two different compounds. Lap 51 is the last lap you can stop on.
const oneCompound = () => new Set([G.startTire, ...G.pits.map((p) => p.tire)]).size === 1;
const lastStopChance = () => G.pits.length === 1 || G.lap === LAPS - 2; // this stop is your last chance to switch
const mustPit = () => !G.done && oneCompound() && G.lap === LAPS - 2;
const canPit = (t) => !G.done && G.pits.length < 2 && G.lap < LAPS - 1 && !(t === curTire() && oneCompound() && lastStopChance());
function pitBlockReason(t) {
  if (G.pits.length >= 2) return "Max two stops";
  if (G.lap >= LAPS - 1) return "Too late to stop";
  if (t === curTire() && oneCompound() && lastStopChance()) return "F1 rules: you must use a second compound";
  return `Pit on the next lap: lose ${PIT_LOSS[curTire()][t]} places`;
}

function runLap(action = "stay") {
  if (G.done) return;
  if (action === "stay" && mustPit()) return;
  const from = G.s, fromPos = curPos();
  G.s = sampleRow(transRow(from, action));
  G.lap++;
  const pit = action !== "stay";
  if (pit) G.pits.push({ lap: G.lap, tire: action });
  if (G.s === DNF) {
    G.history.push({ lap: G.lap, pos: null, tire: tireOf(from), pit });
    G.done = true; G.dnfLap = G.lap;
    G.log.unshift({ lap: G.lap, html: `<b>Retired.</b> The chain landed in the DNF state (it was a ${pct(transRow(from, action)[DNF])} chance).`, cls: "bad" });
  } else {
    const p = curPos(), d = fromPos - p;
    G.history.push({ lap: G.lap, pos: p, tire: curTire(), pit });
    const chg = d > 0 ? `<span class="up">+${d}</span>` : d < 0 ? `<span class="down">${d}</span>` : `<span class="muted">&plusmn;0</span>`;
    G.log.unshift({ lap: G.lap, html: (pit ? `Pit for ${TIRE_NAME[action]}s ${tireBadge(action)} ` : "") + `${ordinal(fromPos)} &rarr; <b>${ordinal(p)}</b> ${chg}` });
    if (G.lap === LAPS) G.done = true;
  }
  if (G.done) stopAuto();
  renderRace();
  if (G.done) setTimeout(showResult, 450);
}

function runLaps(n) { for (let i = 0; i < n && !G.done && !mustPit(); i++) runLap("stay"); }

function toggleAuto() {
  if (autoTimer) return stopAuto();
  $("btn-flag").textContent = "Pause";
  autoTimer = setInterval(() => {
    if (G.done || mustPit()) return stopAuto();
    runLap("stay");
  }, 160);
}
function stopAuto() {
  clearInterval(autoTimer); autoTimer = null;
  $("btn-flag").textContent = "Auto-run ▶";
  if (G) renderControls();
}

function renderRace() {
  const t = curTire(), p = curPos();
  $("lap-now").textContent = G.lap;
  $("pos-now").innerHTML = p ? ordinal(p) : `<span class="bad">DNF</span>`;
  $("tire-now").innerHTML = tireBadge(t, true);
  $("stops-now").textContent = G.pits.length;
  $("lapbar-fill").style.width = (G.lap / LAPS) * 100 + "%";

  // tower
  const tw = $("tower");
  tw.innerHTML = "";
  for (let i = 1; i <= NPOS; i++) {
    const li = document.createElement("li");
    const you = i === p;
    li.className = you ? "you" : "";
    li.innerHTML = `<span class="tp">${i}</span>` + (you ? `<span class="tn">YOU</span>${tireBadge(t)}` : `<span class="tn ghost"></span>`);
    tw.appendChild(li);
  }
  if (!p) {
    const li = document.createElement("li");
    li.className = "you out";
    li.innerHTML = `<span class="tp">&mdash;</span><span class="tn">YOU &middot; DNF</span>${tireBadge(t)}`;
    tw.appendChild(li);
  }

  // trace
  traceChart($("trace"), G.history);
  const used = [...new Set(G.history.map((h) => h.tire))];
  $("trace-legend").innerHTML = used.map((x) => `<span><i class="sw" style="background:${TIRE_COLOR[x]}"></i>${TIRE_NAME[x]}</span>`).join("") + `<span><i class="sw sw-pit"></i>Pit stop</span>`;

  // odds
  renderOdds();
  renderControls();

  // log
  $("log").innerHTML = G.log.slice(0, 7).map((e) => `<li class="${e.cls || ""}"><span class="lapno">L${e.lap}</span>${e.html}</li>`).join("") ||
    `<li class="muted">Lights out! Run your first lap.</li>`;
}

function renderOdds() {
  const box = $("odds");
  if (G.done) {
    box.innerHTML = `<p class="muted small">Race over.</p>`;
    $("odds-src").textContent = "";
    return;
  }
  const t = curTire(), p = curPos();
  $("odds-src").innerHTML = `from the row for <b>(P${p}, ${TIRE_NAME[t]})</b> of our matrix`;
  const opts = [{ a: "stay", label: "Stay out" }].concat(
    TIRES.map((x) => ({ a: x, label: `Box for ${TIRE_NAME[x]}s`, disabled: !canPit(x) })),
  );
  box.innerHTML = opts.map(({ a, label, disabled }) => {
    const o = lapOdds(G.s, a);
    if (a !== "stay") {
      const loss = PIT_LOSS[t][a], np = Math.min(NPOS, p + loss);
      return `<div class="odds-row${disabled ? " dim" : ""}" title="${pitBlockReason(a)}">
        <div class="odds-label">${tireBadge(a)}${label}</div>
        <div class="pit-out">Rejoin in <b>P${np}</b> on ${TIRE_NAME[a]}s <span class="down">&minus;${np - p}</span>${np - p < loss ? ` <span class="muted small">(can't drop past P22)</span>` : ""}</div>
        <div class="odds-num small">DNF ${pct(o.dnf, 1)}</div>
      </div>`;
    }
    const seg = (v, cls, name) => v > 0.0005 ? `<span class="seg ${cls}" style="flex:${v}" title="${name}: ${pct(v)}">${v >= 0.07 ? pct(v, 0) : ""}</span>` : "";
    return `<div class="odds-row${disabled ? " dim" : ""}">
      <div class="odds-label">${a === "stay" ? "" : tireBadge(a)}${label}</div>
      <div class="odds-bar">${seg(o.gain, "gain", "Gain")}${seg(o.hold, "hold", "Hold")}${seg(o.lose, "lose", "Lose")}${seg(o.dnf, "dnf", "DNF")}</div>
      <div class="odds-num small">${pct(o.gain, 0)} / ${pct(o.hold, 0)} / ${pct(o.lose, 0)} / ${pct(o.dnf, 1)}</div>
    </div>`;
  }).join("");
}

function renderControls() {
  const locked = G.done || mustPit();
  $("btn-lap").disabled = locked;
  $("btn-5").disabled = locked;
  $("btn-flag").disabled = locked && !autoTimer;
  $("must-pit").classList.toggle("hidden", !mustPit());
  const row = $("pit-row");
  row.innerHTML = "";
  TIRES.forEach((t) => {
    const b = document.createElement("button");
    b.className = "btn btn-pit" + (mustPit() && canPit(t) ? " pulse" : "");
    b.innerHTML = `${tireBadge(t)} Box for ${TIRE_NAME[t]}s`;
    b.disabled = !canPit(t) || !!autoTimer;
    b.title = pitBlockReason(t);
    b.onclick = () => runLap(t);
    row.appendChild(b);
  });
}

function stratFromGame() {
  return { pos: G.startPos, tire: G.startTire, pits: G.pits.map((x) => ({ ...x })) };
}

function showResult() {
  const strat = stratFromGame();
  const ok = strat.pits.length > 0;
  const fin = curPos();
  const ex = ok ? summarize(exactPath(strat)[LAPS]) : null;
  $("result-eyebrow").textContent = fin ? "Checkered flag" : "Retired";
  $("result-title").textContent = fin ? `You finished ${ordinal(fin)}` : `DNF on lap ${G.dnfLap}`;
  const stops = strat.pits.map((x) => `lap ${x.lap} for ${TIRE_NAME[x.tire]}s`).join(" and ");
  let text = `You started ${ordinal(G.startPos)} on ${TIRE_NAME[G.startTire]}s` + (stops ? `, stopped on ${stops}` : "") + (fin ? `, and took the flag in ${ordinal(fin)}.` : `, and retired on lap ${G.dnfLap}.`);
  if (ex && fin) {
    const better = ex.byPos.slice(0, fin).reduce((a, b) => a + b, 0);
    text += ` With that exact strategy, the chain gives a <b>${pct(better)}</b> chance of finishing ${ordinal(fin)} or better.`;
  } else if (ex) {
    text += ` With that strategy, the chain gives a <b>${pct(ex.dnf)}</b> chance of a DNF. You weren't unlucky alone.`;
  }
  $("result-text").innerHTML = text;
  const finished = G.history.filter((h) => h.pos != null).map((h) => h.pos);
  const best = Math.min(...finished), worst = Math.max(...finished);
  $("result-stats").innerHTML = [
    ["Start", ordinal(G.startPos)], ["Finish", fin ? ordinal(fin) : "DNF"],
    ["Best / worst", `${ordinal(best)} / ${ordinal(worst)}`],
    ["Strategy's P(win)", ex ? pct(ex.win) : "&mdash;"],
  ].map(([k, v]) => `<div class="stat"><div class="stat-label">${k}</div><div class="stat-value">${v}</div></div>`).join("");
  $("btn-math").classList.toggle("hidden", !ok);
  $("result").classList.remove("hidden");
}

$("btn-start").onclick = startRace;
$("btn-lap").onclick = () => runLap("stay");
$("btn-5").onclick = () => runLaps(5);
$("btn-flag").onclick = toggleAuto;
$("btn-again").onclick = () => {
  stopAuto();
  $("result").classList.add("hidden");
  $("race").classList.add("hidden");
  $("setup").classList.remove("hidden");
  renderSetup();
};
$("btn-math").onclick = () => {
  $("result").classList.add("hidden");
  Math_.loadStrategy(stratFromGame(), fromGameResult());
  showTab("math");
  setTimeout(() => $("m-yours").scrollIntoView({ behavior: "smooth" }), 50);
};
function fromGameResult() { return { you: curPos() || "DNF" }; }

// ============================== BEHIND THE SCENES ==============================
const Math_ = {
  strat: { pos: 10, tire: "M", pits: [{ lap: 20, tire: "H" }] },
  you: null,
  fromGame: false,
  sim: null, simN: 0,
  heatDone: false,

  loadStrategy(strat, extra) {
    this.strat = strat;
    this.you = extra ? extra.you : null;
    this.fromGame = !!extra;
    this.sim = null;
    this.writeEditor();
    $("pw-pos").value = strat.pos;
    $("pw-tire").value = strat.tire;
  },

  init() {
    const posOpts = [...Array(NPOS)].map((_, i) => `<option value="${i + 1}">P${i + 1}</option>`).join("");
    const tireOpts = TIRES.map((t) => `<option value="${t}">${TIRE_NAME[t]}</option>`).join("");
    ["pw-pos", "st-pos"].forEach((id) => ($(id).innerHTML = posOpts));
    ["pw-tire", "st-tire", "st-t1", "st-t2"].forEach((id) => ($(id).innerHTML = tireOpts));
    $("pw-pos").value = this.strat.pos; $("pw-tire").value = this.strat.tire;
    $("pw-pos").onchange = $("pw-tire").onchange = () => { this.pwPath = null; this.renderPower(); };
    $("pw-n").oninput = () => this.renderPower();
    ["st-pos", "st-tire", "st-l1", "st-t1", "st-two", "st-l2", "st-t2"].forEach((id) =>
      $(id).addEventListener("change", () => this.readEditor()));
    $("btn-sim").onclick = () => { this.runSims(1000); this.renderYours(); };
    this.writeEditor();
    $("loss-table").innerHTML = `<tr><th>From &darr; / To &rarr;</th>${TIRES.map((t) => `<th>${tireBadge(t)} ${TIRE_NAME[t]}</th>`).join("")}</tr>` +
      TIRES.map((a) => `<tr><th>${tireBadge(a)} ${TIRE_NAME[a]}</th>${TIRES.map((b) => `<td>&minus;${PIT_LOSS[a][b]}${a === b ? "*" : ""}</td>`).join("")}</tr>`).join("");
    // copy the assumption list from the setup screen + two technical notes
    $("assume-copy").innerHTML = document.querySelector(".setup .assume-list").innerHTML +
      `<li><b>DNF comes from the data, too.</b> Many states never saw a retirement in our data, so the matrix gives them a 0% chance of DNF on any lap. With more races of data, those zeros would likely become small numbers.</li>` +
      `<li><b>Pit stop losses are fixed numbers</b> (see the table in section 4), averaged from the pit stops in our data. Real stops vary with traffic, pit crew speed, and safety cars.</li>`;
  },

  writeEditor() {
    const s = this.strat;
    $("st-pos").value = s.pos; $("st-tire").value = s.tire;
    $("st-l1").value = s.pits[0] ? s.pits[0].lap : 20;
    $("st-t1").value = s.pits[0] ? s.pits[0].tire : TIRES.find((t) => t !== s.tire);
    $("st-two").checked = s.pits.length > 1;
    $("st-l2").value = s.pits[1] ? s.pits[1].lap : 38;
    $("st-t2").value = s.pits[1] ? s.pits[1].tire : s.tire;
    $("st-l2").disabled = $("st-t2").disabled = !$("st-two").checked;
    $("strat-source").textContent = this.fromGame ? "(from your race, edit to explore)" : "(example, play a race to load yours)";
  },

  readEditor() {
    const s = { pos: +$("st-pos").value, tire: $("st-tire").value, pits: [] };
    const l1 = +$("st-l1").value, t1 = $("st-t1").value;
    const two = $("st-two").checked, l2 = +$("st-l2").value, t2 = $("st-t2").value;
    $("st-l2").disabled = $("st-t2").disabled = !two;
    let err = "";
    if (!(l1 >= 1 && l1 <= 51)) err = "Stop 1 must be on lap 1–51.";
    else if (two && !(l2 > l1 && l2 <= 51)) err = "Stop 2 must come after stop 1 and by lap 51.";
    else if (new Set([s.tire, t1].concat(two ? [t2] : [])).size < 2) err = "F1 rules: you have to use at least two different compounds.";
    $("st-err").textContent = err;
    $("st-err").classList.toggle("hidden", !err);
    if (err) return;
    s.pits.push({ lap: l1, tire: t1 });
    if (two) s.pits.push({ lap: l2, tire: t2 });
    this.strat = s;
    this.you = null; this.fromGame = false; this.sim = null;
    $("strat-source").textContent = "(edited)";
    $("leg-you").classList.add("hidden");
    this.renderYours();
    this.renderLimits();
  },

  render() {
    if (!this.heatDone) { heatmap($("heatmap"), $("heat-readout")); this.heatDone = true; }
    this.pwPath = null;
    this.renderPower();
    this.renderYours();
    this.renderLimits();
  },

  // ---- section 3: pi_0 P^n with the full matrix
  renderPower() {
    const pos = +$("pw-pos").value, tire = $("pw-tire").value, n = +$("pw-n").value;
    if (!this.pwPath || this.pwKey !== pos + tire) { this.pwPath = exactPath({ pos, tire, full: true }); this.pwKey = pos + tire; }
    $("pw-n-label").textContent = n;
    const sm = summarize(this.pwPath[n]);
    $("pw-kpis").innerHTML = kpis([
      ["Win", pct(sm.win)], ["Podium", pct(sm.podium)], ["Top 10", pct(sm.points)], ["DNF", pct(sm.dnf)],
      ["Expected finish*", isNaN(sm.expPos) ? "&mdash;" : "P" + sm.expPos.toFixed(1)],
    ]);
    distChart($("pw-chart"), { exact: sm });
  },

  // ---- section 4: the player's strategy
  runSims(k) {
    if (!this.sim) { this.sim = new Array(NPOS + 1).fill(0); this.simN = 0; }
    for (let i = 0; i < k; i++) {
      const r = simulate(this.strat);
      this.sim[r.pos ? r.pos - 1 : NPOS]++;
    }
    this.simN += k;
  },

  renderYours() {
    const s = this.strat;
    if (!this.sim) this.runSims(1000);
    const ex = summarize(exactPath(s)[LAPS]);
    const simDist = { byPos: this.sim.slice(0, NPOS).map((c) => c / this.simN), dnf: this.sim[NPOS] / this.simN };
    // equation
    const parts = [];
    let t = s.tire, last = 0;
    s.pits.forEach((p) => {
      const k = p.lap - 1 - last;
      if (k > 0) parts.push(`${t}<sup>${k}</sup>`);
      parts.push(`B<sub>${t}&rarr;${p.tire}</sub>`);
      t = p.tire; last = p.lap;
    });
    if (LAPS - last > 0) parts.push(`${t}<sup>${LAPS - last}</sup>`);
    $("yours-eq").innerHTML = `&pi;<sub>52</sub> = &pi;<sub>0</sub> &middot; ${parts.join(" &middot; ")}` +
      `<div class="small muted eq-note">&pi;<sub>0</sub> = all probability on (P${s.pos}, ${TIRE_NAME[s.tire]}). Exponents count laps; they add up to ${LAPS - s.pits.length}, plus ${s.pits.length} pit lap${s.pits.length > 1 ? "s" : ""} = 52.</div>`;
    $("sim-n").textContent = this.simN.toLocaleString();
    $("yr-kpis").innerHTML = kpis([
      ["Win", `${pct(ex.win)}<span class="vs">sim ${pct(simDist.byPos[0])}</span>`],
      ["Podium", `${pct(ex.podium)}<span class="vs">sim ${pct(simDist.byPos.slice(0, 3).reduce((a, b) => a + b, 0))}</span>`],
      ["DNF", `${pct(ex.dnf)}<span class="vs">sim ${pct(simDist.dnf)}</span>`],
      ["Expected finish*", `P${ex.expPos.toFixed(1)}`],
    ]);
    $("leg-you").classList.toggle("hidden", this.you == null);
    distChart($("yr-chart"), { exact: ex, sim: simDist, you: this.you });
  },

  // ---- section 5: one-stop sweep
  renderLimits() {
    const { pos, tire } = this.strat;
    const others = TIRES.filter((t) => t !== tire);
    const colors = ["var(--series-1)", "var(--series-2)"];
    const series = others.map((u, k) => ({
      name: `→ ${TIRE_NAME[u]}`,
      color: colors[k],
      values: [...Array(51)].map((_, i) => summarize(exactPath({ pos, tire, pits: [{ lap: i + 1, tire: u }] })[LAPS]).expPos),
    }));
    $("lim-title").textContent = `Start P${pos} on ${TIRE_NAME[tire]}s: expected finish (if you finish) vs. lap of your one stop`;
    $("lim-legend").innerHTML = series.map((s) => `<span><i class="sw" style="background:${s.color}"></i>Stop for ${s.name.slice(2)}s</span>`).join("") +
      `<span><i class="sw sw-dot"></i>Best lap</span>`;
    lineChart($("lim-chart"), {
      series, x0: 1, xLabel: "Pit lap", invert: true,
      yFmt: (v, precise) => "P" + (precise ? v.toFixed(2) : v),
    });
    let best = { v: Infinity };
    series.forEach((s, k) => s.values.forEach((v, i) => { if (v < best.v) best = { v, lap: i + 1, u: others[k] }; }));
    const mid = best.lap >= 15 && best.lap <= 37;
    $("lim-takeaway").innerHTML =
      `From P${pos} on ${TIRE_NAME[tire]}s, the model's best one-stop is <b>lap ${best.lap} for ${TIRE_NAME[best.u]}s</b> (expected finish P${best.v.toFixed(1)}). ` +
      (mid
        ? `That one lands mid-race, but not because of tire wear. It's where the position-dependent cost of a stop and the compounds' different odds happen to balance out. `
        : `A real team would almost never plan a stop that ${best.lap < 15 ? "early" : "late"}. They'd wait for the tires to wear. `) +
      `Since the stay-out odds are identical on every lap, a stop can only change two things: which compound's odds you race on afterward, and how many places the stop costs from wherever you happen to be. That's the Markov property showing its limits.`;
  },
};

function kpis(items) {
  return items.map(([k, v]) => `<div class="kpi"><div class="stat-label">${k}</div><div class="kpi-value">${v}</div></div>`).join("") +
    `<div class="kpi-note small muted">*Expected finishing position among the races where you finish.</div>`;
}

// ============================== BOOT ==============================
renderSetup();
Math_.init();
$("btn-flag").textContent = "Auto-run ▶";
