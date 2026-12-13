// Small hand-rolled SVG/canvas charts. No dependencies.

const SVGNS = "http://www.w3.org/2000/svg";
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const TIRE_COLOR = { S: "var(--tire-s)", M: "var(--tire-m)", H: "var(--tire-h)" };
const pct = (v, d = 1) => (v * 100 < 0.05 && v > 0 ? "<0.1%" : (v * 100).toFixed(d) + "%");

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function makeSvg(container, w, h) {
  container.innerHTML = "";
  const s = el("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", preserveAspectRatio: "xMidYMid meet", role: "img" });
  container.appendChild(s);
  return s;
}

// ---------- tooltip ----------
const tip = {
  node: null,
  show(html, evt) {
    this.node = this.node || document.getElementById("tip");
    this.node.innerHTML = html;
    this.node.classList.remove("hidden");
    const pad = 14, r = this.node.getBoundingClientRect();
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - pad;
    this.node.style.left = x + "px";
    this.node.style.top = y + "px";
  },
  hide() { if (this.node) this.node.classList.add("hidden"); },
};

function niceMax(v) {
  if (v <= 0) return 0.1;
  const steps = [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1];
  return steps.find((s) => s >= v * 1.08) || 1;
}

// ---------- distribution over finishing position (P1..P22 + DNF) ----------
// opts: { exact:{byPos,dnf}, sim:{byPos,dnf}|null, you: number(1-22)|'DNF'|null, simN }
function distChart(container, opts) {
  const W = 760, H = 280, m = { l: 44, r: 10, t: 18, b: 34 };
  const svg = makeSvg(container, W, H);
  const cats = [...Array(NPOS)].map((_, i) => "P" + (i + 1)).concat("DNF");
  const ex = opts.exact.byPos.concat(opts.exact.dnf);
  const sm = opts.sim ? opts.sim.byPos.concat(opts.sim.dnf) : null;
  const ymax = niceMax(Math.max(...ex, ...(sm || [0])));
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const gap = 6; // extra gap before DNF
  const bw = (pw - gap) / cats.length;
  const xOf = (i) => m.l + i * bw + (i === NPOS ? gap : 0);
  const yOf = (v) => m.t + ph - (v / ymax) * ph;

  // grid
  const ticks = 4;
  for (let k = 0; k <= ticks; k++) {
    const v = (ymax * k) / ticks, y = yOf(v);
    el("line", { x1: m.l, x2: W - m.r, y1: y, y2: y, class: k === 0 ? "axis" : "grid" }, svg);
    el("text", { x: m.l - 6, y: y + 4, class: "tick", "text-anchor": "end" }, svg).textContent = (v * 100).toFixed(ymax < 0.1 ? 1 : 0) + "%";
  }
  cats.forEach((c, i) => {
    if (i < NPOS && (i + 1) % 2 === 0 && i !== 0) return; // label odd positions + DNF to avoid crowding
    el("text", { x: xOf(i) + bw / 2, y: H - m.b + 16, class: "tick", "text-anchor": "middle" }, svg).textContent = c;
  });

  // bars
  ex.forEach((v, i) => {
    const x = xOf(i) + 1, w = bw - 2, y = yOf(v), h = Math.max(0, m.t + ph - y);
    if (h > 0.3) {
      const r = Math.min(4, w / 2, h);
      el("path", {
        d: `M${x},${m.t + ph} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${m.t + ph} Z`,
        class: i === NPOS ? "bar bar-dnf" : "bar",
      }, svg);
    }
  });
  // simulated markers
  if (sm) sm.forEach((v, i) => { if (v > 0) el("circle", { cx: xOf(i) + bw / 2, cy: yOf(v), r: 4.5, class: "simdot" }, svg); });
  // you marker
  if (opts.you != null) {
    const i = opts.you === "DNF" ? NPOS : opts.you - 1;
    const cx = xOf(i) + bw / 2;
    el("path", { d: `M${cx - 6},${m.t - 12} L${cx + 6},${m.t - 12} L${cx},${m.t - 4} Z`, class: "youmark" }, svg);
    el("line", { x1: cx, x2: cx, y1: m.t - 4, y2: m.t + ph, class: "youline" }, svg);
  }
  // hover targets
  cats.forEach((c, i) => {
    const r = el("rect", { x: xOf(i), y: m.t, width: bw, height: ph, class: "hit" }, svg);
    r.addEventListener("mousemove", (e) => {
      let h = `<b>${c === "DNF" ? "Did not finish" : "Finish " + c}</b><br>Exact: ${pct(ex[i], 2)}`;
      if (sm) h += `<br>Simulated: ${pct(sm[i], 2)}`;
      if (opts.you != null && (opts.you === "DNF" ? i === NPOS : opts.you - 1 === i)) h += `<br><i>Your actual result</i>`;
      tip.show(h, e);
    });
    r.addEventListener("mouseleave", () => tip.hide());
  });
}

// ---------- the game's position trace ----------
// history: [{lap, pos|null, tire, pit:bool}], dnfLap
function traceChart(container, history) {
  const W = 760, H = 250, m = { l: 40, r: 14, t: 12, b: 30 };
  const svg = makeSvg(container, W, H);
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const xOf = (l) => m.l + (l / LAPS) * pw;
  const yOf = (p) => m.t + ((p - 1) / (NPOS - 1)) * ph;

  [1, 5, 10, 15, 20].forEach((p) => {
    el("line", { x1: m.l, x2: W - m.r, y1: yOf(p), y2: yOf(p), class: "grid" }, svg);
    el("text", { x: m.l - 6, y: yOf(p) + 4, class: "tick", "text-anchor": "end" }, svg).textContent = "P" + p;
  });
  [0, 10, 20, 30, 40, 52].forEach((l) => {
    el("text", { x: xOf(l), y: H - m.b + 18, class: "tick", "text-anchor": "middle" }, svg).textContent = l === 0 ? "Start" : "L" + l;
  });
  el("line", { x1: m.l, x2: W - m.r, y1: m.t + ph, y2: m.t + ph, class: "axis" }, svg);

  // segments colored by the tire you were on during that lap
  for (let i = 1; i < history.length; i++) {
    const a = history[i - 1], b = history[i];
    if (b.pos == null) break;
    el("line", { x1: xOf(a.lap), y1: yOf(a.pos), x2: xOf(b.lap), y2: yOf(b.pos), class: "trace", style: `stroke:${TIRE_COLOR[b.tire]}` }, svg);
  }
  // pit markers
  history.forEach((h) => {
    if (!h.pit || h.pos == null) return;
    const g = el("g", {}, svg);
    el("circle", { cx: xOf(h.lap), cy: yOf(h.pos), r: 8, class: "pitdot", style: `fill:${TIRE_COLOR[h.tire]}` }, g);
    el("text", { x: xOf(h.lap), y: yOf(h.pos) + 3.5, class: "pitletter", "text-anchor": "middle" }, g).textContent = h.tire;
  });
  // current / end marker
  const last = history[history.length - 1];
  if (last.pos == null) {
    const prev = history[history.length - 2];
    const x = xOf(last.lap), y = yOf(prev.pos);
    el("path", { d: `M${x - 6},${y - 6} L${x + 6},${y + 6} M${x + 6},${y - 6} L${x - 6},${y + 6}`, class: "dnfx" }, svg);
    el("text", { x: x + 9, y: y + 4, class: "label-strong" }, svg).textContent = "DNF";
  } else {
    el("circle", { cx: xOf(last.lap), cy: yOf(last.pos), r: 5, class: "nowdot" }, svg);
  }

  // crosshair hover
  const cross = el("line", { y1: m.t, y2: m.t + ph, class: "cross hidden" }, svg);
  const hit = el("rect", { x: m.l, y: m.t, width: pw, height: ph, class: "hit" }, svg);
  hit.addEventListener("mousemove", (e) => {
    const r = svg.getBoundingClientRect();
    const lx = ((e.clientX - r.left) / r.width) * W;
    const lap = Math.round(((lx - m.l) / pw) * LAPS);
    const h = history.find((x) => x.lap === lap);
    if (!h) { tip.hide(); cross.classList.add("hidden"); return; }
    cross.setAttribute("x1", xOf(lap)); cross.setAttribute("x2", xOf(lap)); cross.classList.remove("hidden");
    tip.show(h.pos == null ? `<b>Lap ${lap}</b><br>Retired (DNF)` :
      `<b>${lap === 0 ? "Grid" : "Lap " + lap}</b><br>P${h.pos} on ${TIRE_NAME[h.tire]}s${h.pit ? "<br><i>Pit stop this lap</i>" : ""}`, e);
  });
  hit.addEventListener("mouseleave", () => { tip.hide(); cross.classList.add("hidden"); });
}

// ---------- multi-series line chart (limits section) ----------
// series: [{name, color, values:[...]}], x from x0
function lineChart(container, { series, x0, xLabel, yFmt, invert }) {
  const W = 760, H = 260, m = { l: 48, r: 92, t: 14, b: 36 };
  const svg = makeSvg(container, W, H);
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const n = series[0].values.length;
  const all = series.flatMap((s) => s.values);
  let lo = Math.floor(Math.min(...all)), hi = Math.ceil(Math.max(...all));
  if (hi - lo < 2) { hi += 1; lo -= 1; }
  const xOf = (i) => m.l + (i / (n - 1)) * pw;
  const yOf = (v) => (invert ? m.t + ((v - lo) / (hi - lo)) * ph : m.t + ph - ((v - lo) / (hi - lo)) * ph);
  const step = Math.max(1, Math.round((hi - lo) / 5));
  for (let v = lo; v <= hi; v += step) {
    el("line", { x1: m.l, x2: m.l + pw, y1: yOf(v), y2: yOf(v), class: "grid" }, svg);
    el("text", { x: m.l - 6, y: yOf(v) + 4, class: "tick", "text-anchor": "end" }, svg).textContent = yFmt(v);
  }
  [0, 9, 19, 29, 39, n - 1].forEach((i) => {
    if (i >= n) return;
    el("text", { x: xOf(i), y: H - m.b + 16, class: "tick", "text-anchor": "middle" }, svg).textContent = x0 + i;
  });
  el("text", { x: m.l + pw / 2, y: H - 4, class: "tick", "text-anchor": "middle" }, svg).textContent = xLabel;
  el("line", { x1: m.l, x2: m.l + pw, y1: m.t + ph, y2: m.t + ph, class: "axis" }, svg);

  const ends = [];
  series.forEach((s) => {
    el("polyline", { points: s.values.map((v, i) => `${xOf(i)},${yOf(v)}`).join(" "), class: "series-line", style: `stroke:${s.color}` }, svg);
    const bi = s.values.indexOf(Math.min(...s.values));
    el("circle", { cx: xOf(bi), cy: yOf(s.values[bi]), r: 5, class: "bestdot", style: `fill:${s.color}` }, svg);
    ends.push({ y: yOf(s.values[n - 1]), s });
  });
  // direct labels at line ends, nudged apart
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
  ends.forEach(({ y, s }) => { el("text", { x: m.l + pw + 8, y: y + 4, class: "label-strong" }, svg).textContent = s.name; });

  const cross = el("line", { y1: m.t, y2: m.t + ph, class: "cross hidden" }, svg);
  const hit = el("rect", { x: m.l, y: m.t, width: pw, height: ph, class: "hit" }, svg);
  hit.addEventListener("mousemove", (e) => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round((((e.clientX - r.left) / r.width) * W - m.l) / pw * (n - 1))));
    cross.setAttribute("x1", xOf(i)); cross.setAttribute("x2", xOf(i)); cross.classList.remove("hidden");
    tip.show(`<b>${xLabel} ${x0 + i}</b>` + series.map((s) => `<br><i class="sw" style="background:${s.color}"></i>${s.name}: ${yFmt(s.values[i], true)}`).join(""), e);
  });
  hit.addEventListener("mouseleave", () => { tip.hide(); cross.classList.add("hidden"); });
}

// ---------- transition matrix heatmap ----------
function heatmap(container, readout) {
  const cell = 7, lab = 26, n = NS;
  const size = lab + n * cell + 2;
  container.innerHTML = "";
  const cv = document.createElement("canvas");
  const dpr = window.devicePixelRatio || 1;
  cv.width = size * dpr; cv.height = size * dpr;
  cv.style.width = size + "px"; cv.style.height = size + "px";
  container.appendChild(cv);
  const ctx = cv.getContext("2d");
  ctx.scale(dpr, dpr);

  const ramp = ["#191919", "#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"];
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const RGB = ramp.map(hex);
  const color = (p) => {
    if (p <= 0) return "#222326";
    const t = Math.sqrt(p) * (RGB.length - 1);
    const i = Math.min(RGB.length - 2, Math.floor(t)), f = t - i;
    const c = RGB[i].map((v, k) => Math.round(v + (RGB[i + 1][k] - v) * f));
    return `rgb(${c})`;
  };
  const draw = (hl) => {
    ctx.clearRect(0, 0, size, size);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        ctx.fillStyle = color(P[i][j]);
        ctx.fillRect(lab + j * cell, lab + i * cell, cell - (j === n - 1 ? 0 : 0.5), cell - 0.5);
      }
    // block separators
    ctx.strokeStyle = css("--text-secondary");
    ctx.lineWidth = 1;
    [22, 44, 66].forEach((k) => {
      ctx.beginPath(); ctx.moveTo(lab + k * cell, lab); ctx.lineTo(lab + k * cell, lab + n * cell); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(lab, lab + k * cell); ctx.lineTo(lab + n * cell, lab + k * cell); ctx.stroke();
    });
    // labels
    ctx.fillStyle = css("--text-secondary");
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    [["Soft", 11], ["Medium", 33], ["Hard", 55]].forEach(([t, c]) => {
      ctx.fillText(t, lab + c * cell, lab - 8);
      ctx.save(); ctx.translate(lab - 8, lab + c * cell); ctx.rotate(-Math.PI / 2); ctx.fillText(t, 0, 0); ctx.restore();
    });
    ctx.fillText("DNF", lab + 66.5 * cell, lab - 8);
    if (hl) {
      ctx.strokeStyle = css("--accent-2");
      ctx.lineWidth = 1.5;
      ctx.strokeRect(lab, lab + hl.i * cell, n * cell, cell);
      ctx.strokeStyle = "#fff";
      ctx.strokeRect(lab + hl.j * cell - 0.5, lab + hl.i * cell - 0.5, cell + 1, cell + 1);
    }
  };
  draw();
  const name = (s) => (s === DNF ? "DNF" : `P${posOf(s)} ${TIRE_NAME[tireOf(s)]}`);
  cv.addEventListener("mousemove", (e) => {
    const r = cv.getBoundingClientRect();
    const j = Math.floor((e.clientX - r.left - lab) / cell), i = Math.floor((e.clientY - r.top - lab) / cell);
    if (i < 0 || j < 0 || i >= n || j >= n) { draw(); tip.hide(); return; }
    draw({ i, j });
    const html = `<b>From ${name(i)} &rarr; ${name(j)}</b><br>p = ${P[i][j].toFixed(4)} (${pct(P[i][j], 2)})`;
    tip.show(html, e);
    const o = i === DNF ? null : lapOdds(i, "full");
    readout.innerHTML = `<b>Row: ${name(i)}</b>` + (o
      ? `<br>Next lap: gain ${pct(o.gain)}, hold ${pct(o.hold)}, lose ${pct(o.lose)}, DNF ${pct(o.dnf)}`
      : `<br>Absorbing: p = 1 of staying in DNF`);
  });
  cv.addEventListener("mouseleave", () => { draw(); tip.hide(); });
}
