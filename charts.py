"""
charts.py: draws the charts as SVG (a text format for pictures that browsers understand).

Every function here just BUILDS A STRING of SVG code; main.py puts that string on the page.
Hovering works with SVG's built-in <title> tag: the browser shows it as a tooltip.

General recipe for every chart (pseudocode):
    pick a width and height, and leave margins for the axis labels
    write functions that turn data values into x/y pixel positions
    draw grid lines and axis labels
    draw the data (bars, lines, squares), each with a <title> tooltip
    wrap everything in <svg> ... </svg> and return it
"""

from model import NUM_POSITIONS, NUM_STATES, DNF, LAPS, TIRE_NAME, position_of, tire_of

TIRE_COLOR = {"S": "var(--tire-s)", "M": "var(--tire-m)", "H": "var(--tire-h)"}


def percent(x, decimals=1):
    """0.1234 -> '12.3%'  (very small but non-zero values show as '<0.1%')."""
    if 0 < x < 0.0005:
        return "<0.1%"
    return f"{x * 100:.{decimals}f}%"


def nice_top(value):
    """Round the top of a y-axis up to a tidy number like 10%, 15%, 20%..."""
    for top in [0.03, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0]:
        if top >= value * 1.08:
            return top
    return 1.0


# ----------------------------------------------------------------------------
def finish_chart(by_position, dnf, marker=None, label="Chance"):
    """
    Bar chart of finishing positions P1..P22 plus a red DNF bar.

    by_position: 22 numbers (fractions), dnf: one number
    marker:      a position (1-22) or "DNF" to flag with a yellow arrow ("your actual finish")

    Pseudocode:
        values = the 22 position values, then DNF
        top of the y-axis = a tidy number above the biggest value
        draw 4-5 horizontal grid lines labeled with percentages
        for each of the 23 categories:
            bar height = value / top x plot height
            draw the bar (blue, or red for DNF) with a tooltip
        if there is a marker: draw a yellow arrow above that bar
    """
    W, H = 760, 280
    left, right, top_m, bottom = 44, 10, 18, 34
    plot_w, plot_h = W - left - right, H - top_m - bottom

    values = list(by_position) + [dnf]
    names = [f"P{i + 1}" for i in range(NUM_POSITIONS)] + ["DNF"]
    top = nice_top(max(values))
    bar_w = (plot_w - 6) / len(values)

    def x_of(i):                       # left edge of bar i (small extra gap before DNF)
        return left + i * bar_w + (6 if i == NUM_POSITIONS else 0)

    def y_of(v):                       # pixel height for a value
        return top_m + plot_h - v / top * plot_h

    parts = [f'<svg viewBox="0 0 {W} {H}" width="100%">']

    # grid lines + y labels
    whole = round(top * 100)
    steps = 4 if whole % 4 == 0 else 5 if whole % 5 == 0 else 3 if whole % 3 == 0 else 4
    for k in range(steps + 1):
        v = top * k / steps
        y = y_of(v)
        parts.append(f'<line x1="{left}" x2="{W - right}" y1="{y}" y2="{y}" class="{"axis" if k == 0 else "grid"}"/>')
        parts.append(f'<text x="{left - 6}" y="{y + 4}" class="tick" text-anchor="end">{v * 100:.0f}%</text>')

    # bars
    for i, v in enumerate(values):
        x, y = x_of(i) + 1, y_of(v)
        height = top_m + plot_h - y
        css = "bar bar-dnf" if i == NUM_POSITIONS else "bar"
        tip = f"{'Did not finish' if names[i] == 'DNF' else 'Finish ' + names[i]}: {percent(v, 2)} ({label.lower()})"
        # an invisible full-height rectangle makes the tooltip easy to hit, even for tiny bars
        parts.append(f'<g><title>{tip}</title>'
                     f'<rect x="{x_of(i)}" y="{top_m}" width="{bar_w}" height="{plot_h}" class="hit"/>'
                     f'<rect x="{x}" y="{y}" width="{bar_w - 2}" height="{max(0, height)}" rx="3" class="{css}"/></g>')
        if i % 2 == 0 or i == NUM_POSITIONS:   # label every other position, plus DNF
            parts.append(f'<text x="{x_of(i) + bar_w / 2}" y="{H - bottom + 16}" class="tick" text-anchor="middle">{names[i]}</text>')

    # "your finish" marker
    if marker is not None:
        i = NUM_POSITIONS if marker == "DNF" else marker - 1
        cx = x_of(i) + bar_w / 2
        parts.append(f'<path d="M{cx - 6},{top_m - 12} L{cx + 6},{top_m - 12} L{cx},{top_m - 4} Z" class="youmark"/>')
        parts.append(f'<line x1="{cx}" x2="{cx}" y1="{top_m - 4}" y2="{top_m + plot_h}" class="youline"/>')

    parts.append("</svg>")
    return "".join(parts)


# ----------------------------------------------------------------------------
def race_chart(history):
    """
    Line chart of your position lap by lap, colored by the tire you were on.

    history: list of dicts like {"lap": 12, "position": 6, "tire": "S", "pit": False}
             (position is None on the lap you retired)

    Pseudocode:
        x-axis = lap 0..52, y-axis = P1 (top) .. P22 (bottom)
        for each lap after the start:
            draw a line from last lap's position to this lap's, in this lap's tire color
        on pit laps:     draw a tire-colored circle with the tire letter
        at the end:      a white dot (still racing) or a red X (DNF)
        every point gets a tooltip
    """
    W, H = 760, 250
    left, right, top_m, bottom = 40, 14, 12, 30
    plot_w, plot_h = W - left - right, H - top_m - bottom

    def x_of(lap):
        return left + lap / LAPS * plot_w

    def y_of(position):
        return top_m + (position - 1) / (NUM_POSITIONS - 1) * plot_h

    parts = [f'<svg viewBox="0 0 {W} {H}" width="100%">']
    for p in [1, 5, 10, 15, 20]:
        parts.append(f'<line x1="{left}" x2="{W - right}" y1="{y_of(p)}" y2="{y_of(p)}" class="grid"/>')
        parts.append(f'<text x="{left - 6}" y="{y_of(p) + 4}" class="tick" text-anchor="end">P{p}</text>')
    for lap in [0, 10, 20, 30, 40, 52]:
        parts.append(f'<text x="{x_of(lap)}" y="{H - bottom + 18}" class="tick" text-anchor="middle">{"Start" if lap == 0 else "L" + str(lap)}</text>')
    parts.append(f'<line x1="{left}" x2="{W - right}" y1="{top_m + plot_h}" y2="{top_m + plot_h}" class="axis"/>')

    # line segments
    for before, now in zip(history, history[1:]):
        if now["position"] is None:
            break
        parts.append(f'<line x1="{x_of(before["lap"])}" y1="{y_of(before["position"])}" '
                     f'x2="{x_of(now["lap"])}" y2="{y_of(now["position"])}" class="trace" style="stroke:{TIRE_COLOR[now["tire"]]}"/>')

    # points with tooltips + pit markers
    for h in history:
        if h["position"] is None:
            continue
        x, y = x_of(h["lap"]), y_of(h["position"])
        tip = f'{"Grid" if h["lap"] == 0 else "Lap " + str(h["lap"])}: P{h["position"]} on {TIRE_NAME[h["tire"]]}s' + (" (pit stop)" if h["pit"] else "")
        if h["pit"]:
            parts.append(f'<g><title>{tip}</title><circle cx="{x}" cy="{y}" r="8" class="pitdot" style="fill:{TIRE_COLOR[h["tire"]]}"/>'
                         f'<text x="{x}" y="{y + 3.5}" class="pitletter" text-anchor="middle">{h["tire"]}</text></g>')
        else:
            parts.append(f'<g><title>{tip}</title><circle cx="{x}" cy="{y}" r="6" class="hit"/></g>')

    # end marker
    last = history[-1]
    if last["position"] is None:
        x, y = x_of(last["lap"]), y_of(history[-2]["position"])
        parts.append(f'<path d="M{x - 6},{y - 6} L{x + 6},{y + 6} M{x + 6},{y - 6} L{x - 6},{y + 6}" class="dnfx"/>')
        parts.append(f'<text x="{x + 9}" y="{y + 4}" class="label-strong">DNF</text>')
    else:
        parts.append(f'<circle cx="{x_of(last["lap"])}" cy="{y_of(last["position"])}" r="5" class="nowdot"/>')

    parts.append("</svg>")
    return "".join(parts)


# ----------------------------------------------------------------------------
BLUES = ["#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"]


def heat_color(p):
    """
    Color for one probability: dark blue (small) to near-white (big).
    Uses the square root of p so the many small probabilities are still visible.
    """
    step = min(len(BLUES) - 1, int(p ** 0.5 * len(BLUES)))
    return BLUES[step]


def state_name(state):
    if state == DNF:
        return "DNF"
    return f"P{position_of(state)} {TIRE_NAME[tire_of(state)]}"


def heatmap(P):
    """
    The whole 67 x 67 transition matrix as a grid of colored squares.

    Pseudocode:
        draw one dark background square for the whole matrix
        for every row i (where you are) and column j (where you'll be):
            if P[i][j] > 0:
                draw a small square, colored by how big P[i][j] is,
                with a tooltip like "From P7 Soft to P6 Soft: 10.7%"
        draw lines between the Soft / Medium / Hard / DNF blocks and label them
    """
    cell, pad = 7, 26
    size = pad + NUM_STATES * cell
    parts = [f'<svg viewBox="0 0 {size + 14} {size + 2}" width="{size + 14}" class="heat">',
             f'<rect x="{pad}" y="{pad}" width="{NUM_STATES * cell}" height="{NUM_STATES * cell}" fill="#222326"/>']
    for i in range(NUM_STATES):
        for j in range(NUM_STATES):
            p = P[i][j]
            if p > 0:
                parts.append(f'<rect x="{pad + j * cell}" y="{pad + i * cell}" width="{cell - 0.5}" height="{cell - 0.5}" fill="{heat_color(p)}">'
                             f'<title>From {state_name(i)} to {state_name(j)}: {percent(p, 2)}</title></rect>')
    for k in [22, 44, 66]:
        a = pad + k * cell
        parts.append(f'<line x1="{a}" x2="{a}" y1="{pad}" y2="{size}" class="heat-line"/>')
        parts.append(f'<line x1="{pad}" x2="{size}" y1="{a}" y2="{a}" class="heat-line"/>')
    for name, center in [("Soft", 11), ("Medium", 33), ("Hard", 55)]:
        c = pad + center * cell
        parts.append(f'<text x="{c}" y="{pad - 8}" class="tick" text-anchor="middle">{name}</text>')
        parts.append(f'<text x="{pad - 8}" y="{c}" class="tick" text-anchor="middle" transform="rotate(-90 {pad - 8} {c})">{name}</text>')
    parts.append(f'<text x="{pad + 66.5 * cell}" y="{pad - 8}" class="tick" text-anchor="middle">DNF</text>')
    parts.append("</svg>")
    return "".join(parts)
