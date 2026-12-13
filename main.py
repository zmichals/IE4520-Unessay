"""
main.py: runs the page.  PyScript runs this Python file inside the browser.

HOW THE PAGE WORKS (pseudocode)
-------------------------------
    The HTML file has all the boxes, buttons, and empty spaces for charts.
    This file:
        1. listens for clicks and changes   (the @when(...) lines)
        2. updates the game state           (the `game` dictionary)
        3. redraws parts of the page        (by setting an element's innerHTML)

    RACE TAB
        setup screen  -> pick start position + tire -> "Lights out"
        race screen   -> run laps / pit -> after lap 52 (or a DNF) show the result
    BEHIND THE SCENES TAB
        section 2: heatmap of the matrix
        section 3: exact prediction (start x P^n) with a lap slider
        section 4: run 1,000 random races with a strategy and count the results

Two PyScript tools are used:
    document          -> the web page (find elements, change their text/HTML)
    @when(event, css) -> "run this function when that event happens on that element"
"""

import asyncio
from pyscript import document, when

from model import (
    NUM_POSITIONS, TIRES, TIRE_NAME, DNF, LAPS, PIT_LOSS, P,
    state_number, position_of, tire_of, next_lap_chances, pick_random,
    predict, simulate_race, summarize, lap_odds,
)
from charts import finish_chart, race_chart, heatmap, percent

SIM_RACES = 1000


# ----------------------------------------------------------------------------
# Small helpers for changing the page
# ----------------------------------------------------------------------------
def page(element_id):
    """Find an element on the page by its id."""
    return document.getElementById(element_id)


def show(element_id, visible=True):
    """Show or hide an element (the CSS class 'hidden' hides it)."""
    if visible:
        page(element_id).classList.remove("hidden")
    else:
        page(element_id).classList.add("hidden")


def tire_badge(tire, big=False):
    """HTML for the little colored tire circle with its letter."""
    return f'<span class="tire tire-{tire}{" tire-big" if big else ""}">{tire}</span>'


def stat_boxes(items):
    """HTML for a row of number boxes. items = [(label, value), ...]"""
    boxes = "".join(f'<div class="kpi"><div class="stat-label">{label}</div><div class="kpi-value">{value}</div></div>'
                    for label, value in items)
    return boxes + '<div class="kpi-note small muted">*Average finishing position among the races where you finish.</div>'


# ----------------------------------------------------------------------------
# Tabs
# ----------------------------------------------------------------------------
@when("click", ".tab")
def on_tab_click(event):
    show_tab(event.target.getAttribute("data-tab"))


def show_tab(name):
    """
    Pseudocode:
        highlight the clicked tab button
        show that tab's section, hide the other
        if it's the math tab: draw its charts
    """
    for button in document.querySelectorAll(".tab"):
        if button.getAttribute("data-tab") == name:
            button.classList.add("active")
        else:
            button.classList.remove("active")
    show("tab-race", name == "race")
    show("tab-math", name == "math")
    if name == "math":
        draw_math_tab()


# ============================================================================
# RACE TAB
# ============================================================================
setup = {"tire": "M"}          # the starting tire the player picked
game = {}                      # filled in when the race starts


@when("click", ".tire-btn")
def on_pick_tire(event):
    """Highlight the tire button that was clicked and remember the choice."""
    button = event.target.closest(".tire-btn")
    setup["tire"] = button.getAttribute("data-tire")
    for b in document.querySelectorAll(".tire-btn"):
        b.classList.remove("active")
    button.classList.add("active")


@when("click", "#btn-start")
def on_start(event):
    """
    Pseudocode:
        read the starting position and tire
        reset the game state (lap 0, no pit stops, empty history)
        switch from the setup screen to the race screen and draw it
    """
    position = int(page("start-pos").value)
    tire = setup["tire"]
    game.clear()
    game.update({
        "start_position": position,
        "start_tire": tire,
        "state": state_number(position, tire),
        "lap": 0,
        "pits": {},            # {lap: new tire}
        "history": [{"lap": 0, "position": position, "tire": tire, "pit": False}],
        "log": [],
        "done": False,
        "dnf_lap": None,
    })
    show("setup", False)
    show("race", True)
    show("result", False)
    draw_race()


# ---- Rules ------------------------------------------------------------------
def current_tire():
    return game["history"][-1]["tire"]


def only_one_tire_used():
    """True if every tire so far has been the same compound."""
    used = {game["start_tire"]} | set(game["pits"].values())
    return len(used) == 1


def must_pit_now():
    """
    F1 rule: you must use two different compounds.
    Lap 51 is the last lap you can pit on, so if you're about to run lap 51
    on your only compound so far, you MUST pit this lap.
    """
    return not game["done"] and only_one_tire_used() and game["lap"] == LAPS - 2


def can_pit(tire):
    """
    Pseudocode:
        no  -> if the race is over, you've already stopped twice, or it's the final lap
        no  -> if this stop is your last chance to use a 2nd compound and `tire` is the one you're on
        yes -> otherwise
    """
    if game["done"] or len(game["pits"]) >= 2 or game["lap"] >= LAPS - 1:
        return False
    last_chance = len(game["pits"]) == 1 or game["lap"] == LAPS - 2
    if tire == current_tire() and only_one_tire_used() and last_chance:
        return False
    return True


# ---- Running laps -----------------------------------------------------------
def run_lap(action):
    """
    Run ONE lap of the Markov chain.  action = "stay" or a tire letter (pit).

    Pseudocode:
        chances = next_lap_chances(current state, action)   <- one row of the lap matrix
        new state = pick_random(chances)                      <- roll the weighted dice
        lap += 1
        if we pitted: remember it
        if new state is DNF: the race is over
        else: write down the new position in the history and the lap log
        if lap == 52: the race is over
    """
    old_state = game["state"]
    old_position = position_of(old_state)
    chances = next_lap_chances(old_state, action)
    game["state"] = pick_random(chances)
    game["lap"] += 1
    lap = game["lap"]
    pitted = action != "stay"
    if pitted:
        game["pits"][lap] = action

    if game["state"] == DNF:
        game["history"].append({"lap": lap, "position": None, "tire": tire_of(old_state), "pit": pitted})
        game["done"] = True
        game["dnf_lap"] = lap
        game["log"].insert(0, (lap, f'<b class="bad">Retired.</b> The chain landed on DNF (a {percent(chances[DNF])} chance).'))
        return

    new_position = position_of(game["state"])
    game["history"].append({"lap": lap, "position": new_position, "tire": tire_of(game["state"]), "pit": pitted})
    change = old_position - new_position
    if change > 0:
        change_text = f'<span class="up">+{change}</span>'
    elif change < 0:
        change_text = f'<span class="down">{change}</span>'
    else:
        change_text = '<span class="muted">&plusmn;0</span>'
    pit_text = f"Pit for {TIRE_NAME[action]}s {tire_badge(action)} " if pitted else ""
    game["log"].insert(0, (lap, f"{pit_text}P{old_position} &rarr; <b>P{new_position}</b> {change_text}"))
    if lap == LAPS:
        game["done"] = True


def run_laps(count):
    """Run up to `count` laps, stopping early if the race ends or you must pit."""
    for _ in range(count):
        if game["done"] or must_pit_now():
            break
        run_lap("stay")
    after_laps()


@when("click", "#btn-lap")
def on_one_lap(event):
    run_laps(1)


@when("click", "#btn-5")
def on_five_laps(event):
    run_laps(5)


@when("click", "#btn-10")
def on_ten_laps(event):
    run_laps(10)


@when("click", ".btn-pit")
def on_pit(event):
    tire = event.target.closest(".btn-pit").getAttribute("data-tire")
    if can_pit(tire):
        run_lap(tire)
        after_laps()


def after_laps():
    """Redraw the race screen, and show the result if the race is over."""
    draw_race()
    if game["done"]:
        show_result()


# ---- Drawing the race screen ------------------------------------------------
def draw_race():
    """
    Pseudocode:
        update the lap / position / tire / stops numbers at the top
        redraw the running order (your car highlighted at your position)
        redraw the lap-by-lap chart
        redraw the odds for the next lap, and enable/disable the buttons
        show the last few lines of the lap log
    """
    tire = current_tire()
    position = position_of(game["state"])

    page("lap-now").innerText = str(game["lap"])
    page("pos-now").innerHTML = f"P{position}" if position else '<span class="bad">DNF</span>'
    page("tire-now").innerHTML = tire_badge(tire, big=True)
    page("stops-now").innerText = str(len(game["pits"]))
    page("lapbar-fill").style.width = f'{game["lap"] / LAPS * 100}%'

    # running order
    rows = []
    for p in range(1, NUM_POSITIONS + 1):
        if p == position:
            rows.append(f'<li class="you"><span class="tp">{p}</span><span class="tn">YOU</span>{tire_badge(tire)}</li>')
        else:
            rows.append(f'<li><span class="tp">{p}</span><span class="tn ghost"></span></li>')
    if position is None:
        rows.append(f'<li class="you out"><span class="tp">&mdash;</span><span class="tn">YOU &middot; DNF</span>{tire_badge(tire)}</li>')
    page("tower").innerHTML = "".join(rows)

    # chart + legend
    page("trace").innerHTML = race_chart(game["history"])
    used = []
    for h in game["history"]:
        if h["tire"] not in used:
            used.append(h["tire"])
    page("trace-legend").innerHTML = "".join(
        f'<span><i class="sw sw-{t}"></i>{TIRE_NAME[t]}</span>' for t in used) + '<span><i class="sw sw-pit"></i>Pit stop</span>'

    draw_odds()
    draw_buttons()

    log = "".join(f'<li><span class="lapno">L{lap}</span>{text}</li>' for lap, text in game["log"][:7])
    page("log").innerHTML = log or '<li class="muted">Lights out! Run your first lap.</li>'


def draw_odds():
    """
    The "Odds for the next lap" box.

    Pseudocode:
        row 1 ("Stay out"): gain / hold / lose / DNF chances from your row of the matrix,
                            drawn as a stacked bar
        rows 2-4 (one per tire): where a pit stop would put you
                            = your position + PIT_LOSS[current tire][new tire]
    """
    if game["done"]:
        page("odds").innerHTML = '<p class="muted small">Race over.</p>'
        page("odds-src").innerText = ""
        return
    tire = current_tire()
    position = position_of(game["state"])
    page("odds-src").innerHTML = f"from the row for <b>(P{position}, {TIRE_NAME[tire]})</b> of our matrix"

    odds = lap_odds(game["state"], "stay")
    segments = ""
    for key, name in [("gain", "Gain"), ("hold", "Hold"), ("lose", "Lose"), ("dnf", "DNF")]:
        value = odds[key]
        if value > 0.0005:
            text = percent(value, 0) if value >= 0.07 else ""
            segments += f'<span class="seg {key}" style="flex:{value}" title="{name}: {percent(value)}">{text}</span>'
    html = (f'<div class="odds-row"><div class="odds-label">Stay out</div>'
            f'<div class="odds-bar">{segments}</div>'
            f'<div class="odds-num small">{percent(odds["gain"], 0)} / {percent(odds["hold"], 0)} / '
            f'{percent(odds["lose"], 0)} / {percent(odds["dnf"])}</div></div>')

    for new_tire in TIRES:
        new_position = min(NUM_POSITIONS, position + PIT_LOSS[tire][new_tire])
        dim = "" if can_pit(new_tire) else " dim"
        html += (f'<div class="odds-row{dim}"><div class="odds-label">{tire_badge(new_tire)}Box for {TIRE_NAME[new_tire]}s</div>'
                 f'<div class="pit-out">Rejoin in <b>P{new_position}</b> on {TIRE_NAME[new_tire]}s '
                 f'<span class="down">&minus;{new_position - position}</span></div>'
                 f'<div class="odds-num small">DNF {percent(odds["dnf"])}</div></div>')
    page("odds").innerHTML = html


def draw_buttons():
    """Enable or disable the lap and pit buttons based on the rules."""
    locked = game["done"] or must_pit_now()
    for button_id in ["btn-lap", "btn-5", "btn-10"]:
        page(button_id).disabled = locked
    show("must-pit", must_pit_now())
    for button in document.querySelectorAll(".btn-pit"):
        tire = button.getAttribute("data-tire")
        button.disabled = not can_pit(tire)
        if must_pit_now() and can_pit(tire):
            button.classList.add("pulse")
        else:
            button.classList.remove("pulse")


# ---- Result popup -----------------------------------------------------------
def show_result():
    """
    Pseudocode:
        headline = "You finished P_" or "DNF on lap _"
        sentence describing the race (start, stops, finish)
        exact chance (matrix math) of doing at least this well with the same strategy
        a few number boxes, then show the popup
    """
    finish = position_of(game["state"])
    exact = summarize(predict(game["start_position"], game["start_tire"], game["pits"])[LAPS])

    page("result-eyebrow").innerText = "Checkered flag" if finish else "Retired"
    page("result-title").innerText = f"You finished P{finish}" if finish else f'DNF on lap {game["dnf_lap"]}'

    stops = " and ".join(f"lap {lap} for {TIRE_NAME[t]}s" for lap, t in game["pits"].items())
    text = f'You started P{game["start_position"]} on {TIRE_NAME[game["start_tire"]]}s'
    if stops:
        text += f", stopped on {stops}"
    if finish:
        at_least_this_good = sum(exact["by_position"][:finish])
        text += (f", and took the flag in P{finish}. With that exact strategy, the matrix gives a "
                 f"<b>{percent(at_least_this_good)}</b> chance of finishing P{finish} or better.")
    else:
        text += (f', and retired on lap {game["dnf_lap"]}. '
                 f'With that strategy, the matrix gives a <b>{percent(exact["dnf"])}</b> chance of a DNF.')
    page("result-text").innerHTML = text

    positions = [h["position"] for h in game["history"] if h["position"] is not None]
    boxes = [("Start", f'P{game["start_position"]}'), ("Finish", f"P{finish}" if finish else "DNF"),
             ("Best / worst", f"P{min(positions)} / P{max(positions)}"), ("Strategy's win chance", percent(exact["win"]))]
    page("result-stats").innerHTML = "".join(
        f'<div class="stat"><div class="stat-label">{k}</div><div class="stat-value">{v}</div></div>' for k, v in boxes)
    show("btn-math", len(game["pits"]) > 0)
    show("result", True)


@when("click", "#btn-again")
def on_race_again(event):
    show("result", False)
    show("race", False)
    show("setup", True)


@when("click", "#btn-math")
async def on_see_math(event):
    """Load this race's strategy into section 4, switch tabs, and run 1,000 races."""
    show("result", False)
    strategy["position"] = game["start_position"]
    strategy["tire"] = game["start_tire"]
    strategy["pits"] = dict(game["pits"])
    strategy["actual_finish"] = position_of(game["state"]) or "DNF"
    strategy["from_game"] = True
    fill_strategy_form()
    page("pred-pos").value = str(game["start_position"])
    page("pred-tire").value = game["start_tire"]
    show_tab("math")
    page("m-sim").scrollIntoView()
    await run_simulation()


# ============================================================================
# BEHIND THE SCENES TAB
# ============================================================================
strategy = {"position": 10, "tire": "M", "pits": {20: "H"}, "actual_finish": None, "from_game": False}
heatmap_drawn = False
simulation_done = False


def draw_math_tab():
    """Draw the heatmap (once), the prediction chart, and run the simulation the first time."""
    global heatmap_drawn
    if not heatmap_drawn:
        page("heatmap").innerHTML = heatmap(P)
        heatmap_drawn = True
    draw_prediction()
    if not simulation_done:
        asyncio.ensure_future(run_simulation())


# ---- Section 3: exact prediction ---------------------------------------------
@when("change", "#pred-pos, #pred-tire")
def on_prediction_change(event):
    draw_prediction()


@when("input", "#pred-lap")
def on_slider_move(event):
    draw_prediction()


def draw_prediction():
    """
    Pseudocode:
        read start position, start tire, and the lap from the slider
        distributions = predict(start, random_pits=True)     <- start x P, x P, x P ... 52 times
        show the distribution after that lap as numbers + a bar chart
    """
    position = int(page("pred-pos").value)
    tire = page("pred-tire").value
    lap = int(page("pred-lap").value)
    page("pred-lap-label").innerText = str(lap)
    s = summarize(predict(position, tire, random_pits=True)[lap])
    page("pred-kpis").innerHTML = stat_boxes([
        ("Win", percent(s["win"])), ("Podium", percent(s["podium"])), ("Top 10", percent(s["top10"])),
        ("DNF", percent(s["dnf"])), ("Average finish*", f'P{s["average"]:.1f}' if s["average"] else "&mdash;"),
    ])
    page("pred-chart").innerHTML = finish_chart(s["by_position"], s["dnf"], label="chance")


# ---- Section 4: 1,000 races ---------------------------------------------------
def fill_strategy_form():
    """Copy the current strategy into the form boxes."""
    pits = sorted(strategy["pits"].items())
    page("st-pos").value = str(strategy["position"])
    page("st-tire").value = strategy["tire"]
    page("st-l1").value = str(pits[0][0])
    page("st-t1").value = pits[0][1]
    two = len(pits) > 1
    page("st-two").checked = two
    page("st-l2").value = str(pits[1][0] if two else 38)
    page("st-t2").value = pits[1][1] if two else strategy["tire"]
    page("st-l2").disabled = not two
    page("st-t2").disabled = not two
    show("st-err", False)
    page("btn-sim").disabled = False
    page("strat-source").innerText = ("(from your race: edit it to try something else)" if strategy["from_game"]
                                      else "(example: play a race to load yours)")


@when("change", ".st-input")
async def on_strategy_change(event):
    """
    Read the form, check it follows the rules, then re-run the simulation.

    Pseudocode:
        read start, stop 1 (lap + tire), and stop 2 if ticked
        error if: stop lap isn't 1-51, stop 2 isn't after stop 1, or only one tire is used
        if no error: save the strategy and run 1,000 races
    """
    two = page("st-two").checked
    page("st-l2").disabled = not two
    page("st-t2").disabled = not two
    tire = page("st-tire").value
    lap1, tire1 = int(page("st-l1").value or 0), page("st-t1").value
    lap2, tire2 = int(page("st-l2").value or 0), page("st-t2").value

    error = ""
    if not 1 <= lap1 <= 51:
        error = "Stop 1 must be on lap 1-51."
    elif two and not lap1 < lap2 <= 51:
        error = "Stop 2 must come after stop 1 and by lap 51."
    elif len({tire, tire1} | ({tire2} if two else set())) < 2:
        error = "F1 rules: you have to use at least two different tires."
    page("st-err").innerText = error
    show("st-err", bool(error))
    page("btn-sim").disabled = bool(error)
    if error:
        return

    strategy["position"] = int(page("st-pos").value)
    strategy["tire"] = tire
    strategy["pits"] = {lap1: tire1}
    if two:
        strategy["pits"][lap2] = tire2
    strategy["actual_finish"] = None
    strategy["from_game"] = False
    page("strat-source").innerText = "(edited)"
    await run_simulation()


@when("click", "#btn-sim")
async def on_run_simulation(event):
    await run_simulation()


simulation_run_id = 0


async def run_simulation():
    """
    Run 1,000 random races and draw the results as they come in.

    Pseudocode:
        counts = 0 for every position and for DNF
        repeat 1,000 times:
            result = simulate_race(strategy)      <- one random 52-lap race
            counts[result] += 1
            every 50 races: redraw the chart and pause a moment (so you can watch it fill in)
        finally: write a short summary comparing the races to the matrix prediction
    """
    global simulation_run_id, simulation_done
    simulation_run_id += 1
    my_id = simulation_run_id            # if a newer run starts, this one stops
    simulation_done = True
    counts = {p: 0 for p in range(1, NUM_POSITIONS + 1)}
    counts["DNF"] = 0
    page("sim-note").innerHTML = "Racing&hellip;"

    for race in range(1, SIM_RACES + 1):
        result = simulate_race(strategy["position"], strategy["tire"], strategy["pits"])
        counts[result] += 1
        if race % 50 == 0:
            draw_simulation(counts, race)
            await asyncio.sleep(0.02)
            if my_id != simulation_run_id:
                return
    write_simulation_summary(counts)


def draw_simulation(counts, races_run):
    """Number boxes + bar chart for the races run so far."""
    finished = races_run - counts["DNF"]
    average = sum(p * counts[p] for p in range(1, NUM_POSITIONS + 1)) / finished if finished else None
    page("sim-n").innerText = f"{races_run:,}"
    page("sim-kpis").innerHTML = stat_boxes([
        ("Wins", counts[1]),
        ("Podiums", counts[1] + counts[2] + counts[3]),
        ("Top 10", sum(counts[p] for p in range(1, 11))),
        ("DNFs", counts["DNF"]),
        ("Average finish*", f"P{average:.1f}" if average else "&mdash;"),
    ])
    shares = [counts[p] / races_run for p in range(1, NUM_POSITIONS + 1)]
    show("leg-you", strategy["actual_finish"] is not None)
    page("sim-chart").innerHTML = finish_chart(shares, counts["DNF"] / races_run,
                                               marker=strategy["actual_finish"], label="share of races")


def write_simulation_summary(counts):
    """
    Pseudocode:
        say how many races were won and how many ended in DNF
        if this strategy came from the game: say what share of races your real result beat
        compare with the exact matrix prediction, and mention the law of large numbers
    """
    stops = " and ".join(f"lap {lap} for {TIRE_NAME[t]}s" for lap, t in sorted(strategy["pits"].items()))
    text = (f'Starting P{strategy["position"]} on {TIRE_NAME[strategy["tire"]]}s and stopping on {stops}, '
            f'you won <b>{counts[1]}</b> of {SIM_RACES} races and failed to finish <b>{counts["DNF"]}</b>. ')
    actual = strategy["actual_finish"]
    if actual == "DNF":
        text += f'Your real race ended in a DNF, which happened in {round(counts["DNF"] / SIM_RACES * 100)}% of these. '
    elif actual is not None:
        worse = counts["DNF"] + sum(counts[p] for p in range(actual + 1, NUM_POSITIONS + 1))
        text += f"Your real race (P{actual}) beat <b>{round(worse / SIM_RACES * 100)}%</b> of these. "
    exact = summarize(predict(strategy["position"], strategy["tire"], strategy["pits"])[LAPS])
    text += (f"Click <i>Run 1,000 races</i> again: the counts wobble a little each time but stay close to what the "
             f"matrix math predicts ({percent(exact['win'])} wins, {percent(exact['dnf'])} DNFs). The more races you run, "
             f"the closer they get. That's the <b>law of large numbers</b>.")
    page("sim-note").innerHTML = text


def fill_loss_table():
    """The 3 x 3 'places lost per pit stop' table, straight from PIT_LOSS."""
    header = "<tr><th>From &darr; / To &rarr;</th>" + "".join(f"<th>{tire_badge(t)} {TIRE_NAME[t]}</th>" for t in TIRES) + "</tr>"
    rows = ""
    for a in TIRES:
        cells = "".join(f'<td>&minus;{PIT_LOSS[a][b]}{"*" if a == b else ""}</td>' for b in TIRES)
        rows += f"<tr><th>{tire_badge(a)} {TIRE_NAME[a]}</th>{cells}</tr>"
    page("loss-table").innerHTML = header + rows


# ============================================================================
# START-UP: fill the dropdowns, then remove the loading screen
# ============================================================================
position_options = "".join(f'<option value="{p}">P{p}</option>' for p in range(1, NUM_POSITIONS + 1))
tire_options = "".join(f'<option value="{t}">{TIRE_NAME[t]}</option>' for t in TIRES)
for select_id in ["start-pos", "pred-pos", "st-pos"]:
    page(select_id).innerHTML = position_options
for select_id in ["pred-tire", "st-tire", "st-t1", "st-t2"]:
    page(select_id).innerHTML = tire_options
page("start-pos").value = "10"
page("pred-pos").value = "10"
page("pred-tire").value = "M"
fill_strategy_form()
fill_loss_table()
show("loading", False)
