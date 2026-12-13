"""
model.py: the Markov chain behind the game.

BIG PICTURE (pseudocode)
------------------------
    STATES: every (position, tire) pair, plus one DNF state
            22 positions x 3 tires = 66 states, + DNF = 67 states

    Each state gets a number from 0 to 66:
        Soft   P1..P22  ->  0..21
        Medium P1..P22  -> 22..43
        Hard   P1..P22  -> 44..65
        DNF             -> 66

    P = the 67 x 67 transition matrix from our spreadsheet
        P[i][j] = chance of going from state i to state j in ONE lap

    ONE LAP in the game:
        if you stay out:  use the same-tire part of your row of P
        if you pit:       drop back a fixed number of places onto the new tire

    PREDICTING the finish:  multiply "where you are" by the lap matrix, 52 times
    SIMULATING a race:      roll weighted dice from your row of P, 52 times

This file works on its own in normal Python too, e.g.:
    python -c "import model; print(model.simulate_race(10, 'M', {20: 'H'}))"
"""

import json
import random

# ----------------------------------------------------------------------------
# Constants
# ----------------------------------------------------------------------------
NUM_POSITIONS = 22
TIRES = ["S", "M", "H"]
TIRE_NAME = {"S": "Soft", "M": "Medium", "H": "Hard"}
NUM_STATES = 67
DNF = 66          # the state number for "did not finish"
LAPS = 52         # British Grand Prix

# Places lost in a pit stop: PIT_LOSS[from tire][to tire].
# Tire changes are averaged from the pit-stop cells of our matrix, then rounded.
# Same-tire stops can't be seen in the matrix, so they use the overall average (2.9, rounded to 3).
PIT_LOSS = {
    "S": {"S": 3, "M": 3, "H": 4},
    "M": {"S": 2, "M": 3, "H": 3},
    "H": {"S": 2, "M": 4, "H": 3},
}


# ----------------------------------------------------------------------------
# Loading the matrix
# ----------------------------------------------------------------------------
def load_matrix(path="matrix.json"):
    """
    Read the transition matrix that build_matrix.py saved from Excel.

    Pseudocode:
        open matrix.json and read the 67 x 67 grid of numbers
        for each row:
            divide every number by the row's total, so the row adds up to exactly 1
            (this only fixes tiny rounding errors; the spreadsheet rows already sum to 1)
        return the grid
    """
    with open(path) as f:
        grid = json.load(f)["matrix"]
    return [[value / sum(row) for value in row] for row in grid]


P = load_matrix()


# ----------------------------------------------------------------------------
# Converting between state numbers and (position, tire)
# ----------------------------------------------------------------------------
def state_number(position, tire):
    """(position, tire) -> state number.  Example: (1, 'M') -> 22."""
    return TIRES.index(tire) * NUM_POSITIONS + (position - 1)


def position_of(state):
    """State number -> position (1-22), or None for DNF."""
    if state == DNF:
        return None
    return state % NUM_POSITIONS + 1


def tire_of(state):
    """State number -> tire letter, or None for DNF."""
    if state == DNF:
        return None
    return TIRES[state // NUM_POSITIONS]


# ----------------------------------------------------------------------------
# One lap
# ----------------------------------------------------------------------------
_saved_rows = {}   # remembers rows we've already worked out, so we don't redo them


def next_lap_chances(state, action):
    """
    Where could you be after ONE lap?  Returns a list of 67 chances (they add up to 1).

    action is one of:
        "stay"         -> keep your tires
        "S", "M", "H"  -> pit for that tire this lap
        "random"       -> use the raw row of P, where pit stops happen at random
                          (this is what our project's P^52 uses)

    Pseudocode:
        if you're already DNF:
            you stay DNF (chance 1)

        if action is "random":
            just return your row of P

        if action is "stay":
            take your row of P
            keep only the columns for YOUR tire, plus the DNF column
            (throw away the small chances of pitting; in the game YOU decide when to pit)
            divide by their total so they add up to 1 again

        if action is a pit stop:
            dnf_chance = your row's DNF chance (same as a normal lap)
            new_position = your position + PIT_LOSS[old tire][new tire]  (but never past P22)
            chance of DNF                     = dnf_chance
            chance of (new_position, new tire) = 1 - dnf_chance
    """
    key = (state, action)
    if key in _saved_rows:
        return _saved_rows[key]

    chances = [0.0] * NUM_STATES

    if state == DNF:
        chances[DNF] = 1.0

    elif action == "random":
        chances = list(P[state])

    elif action == "stay":
        row = P[state]
        first = TIRES.index(tire_of(state)) * NUM_POSITIONS     # first column of my tire's block
        keep = list(range(first, first + NUM_POSITIONS)) + [DNF]
        total = sum(row[j] for j in keep)
        for j in keep:
            chances[j] = row[j] / total

    else:  # pit stop for tire `action`
        dnf_chance = P[state][DNF]
        loss = PIT_LOSS[tire_of(state)][action]
        new_position = min(NUM_POSITIONS, position_of(state) + loss)
        chances[DNF] = dnf_chance
        chances[state_number(new_position, action)] = 1 - dnf_chance

    _saved_rows[key] = chances
    return chances


# ----------------------------------------------------------------------------
# Predicting with matrix math  (exact answer, no randomness)
# ----------------------------------------------------------------------------
def one_lap_later(current, action):
    """
    Push a whole probability distribution forward by one lap.
    This is one vector-times-matrix multiplication:  next = current x (lap matrix).

    Pseudocode:
        start with next = all zeros
        for every state i you might be in now (with chance current[i]):
            row = next_lap_chances(i, action)
            for every state j:
                next[j] += current[i] * row[j]
        return next
    """
    nxt = [0.0] * NUM_STATES
    for i in range(NUM_STATES):
        if current[i] == 0:
            continue
        row = next_lap_chances(i, action)
        for j in range(NUM_STATES):
            if row[j] != 0:
                nxt[j] += current[i] * row[j]
    return nxt


def predict(start_position, start_tire, pits=None, random_pits=False):
    """
    Exact chances of every state after each lap.  Returns a list of 53 distributions:
    index 0 = the start, index 52 = the finish.

    pits = {lap number: new tire}, e.g. {20: "H"} means "pit on lap 20 for Hards"
    random_pits = True uses the raw matrix (our project's P^52)

    Pseudocode:
        start = all zeros, except 1 for (start_position, start_tire)
        results = [start]
        for lap = 1 to 52:
            if random_pits:            action = "random"
            else if we pit this lap:   action = the new tire
            else:                      action = "stay"
            results.append( one_lap_later(last result, action) )
        return results
    """
    pits = pits or {}
    start = [0.0] * NUM_STATES
    start[state_number(start_position, start_tire)] = 1.0
    results = [start]
    for lap in range(1, LAPS + 1):
        if random_pits:
            action = "random"
        else:
            action = pits.get(lap, "stay")
        results.append(one_lap_later(results[-1], action))
    return results


# ----------------------------------------------------------------------------
# Simulating with random numbers  (one possible race)
# ----------------------------------------------------------------------------
def pick_random(chances):
    """
    Roll weighted dice: pick a state, where state j has chance chances[j].

    Pseudocode:
        r = random number between 0 and 1
        walk through the states, subtracting each chance from r
        the first state that takes r to zero or below is the winner
    """
    r = random.random()
    for j in range(NUM_STATES):
        r -= chances[j]
        if r <= 0:
            return j
    # tiny rounding leftovers: return the last state that had any chance
    return max(j for j in range(NUM_STATES) if chances[j] > 0)


def simulate_race(start_position, start_tire, pits):
    """
    Run one random 52-lap race.  Returns the finishing position, or "DNF".

    Pseudocode:
        state = (start_position, start_tire)
        for lap = 1 to 52:
            action = new tire if we pit this lap, otherwise "stay"
            state = pick_random( next_lap_chances(state, action) )
            if state is DNF: return "DNF"
        return position_of(state)
    """
    state = state_number(start_position, start_tire)
    for lap in range(1, LAPS + 1):
        action = pits.get(lap, "stay")
        state = pick_random(next_lap_chances(state, action))
        if state == DNF:
            return "DNF"
    return position_of(state)


# ----------------------------------------------------------------------------
# Summaries
# ----------------------------------------------------------------------------
def summarize(chances):
    """
    Turn 67 state chances into easy numbers.

    Pseudocode:
        by_position[p] = chance of P(p) on any tire  (add up the 3 tire states)
        win     = by_position[1]
        podium  = by_position[1] + [2] + [3]
        top10   = by_position[1] + ... + [10]
        dnf     = chances[DNF]
        average = average finishing position, counting only races you finish
    """
    by_position = [0.0] * NUM_POSITIONS
    for state in range(66):
        by_position[state % NUM_POSITIONS] += chances[state]
    finished = sum(by_position)
    average = None
    if finished > 0:
        average = sum((p + 1) * c for p, c in enumerate(by_position)) / finished
    return {
        "by_position": by_position,
        "win": by_position[0],
        "podium": sum(by_position[:3]),
        "top10": sum(by_position[:10]),
        "dnf": chances[DNF],
        "average": average,
    }


def lap_odds(state, action):
    """
    Chances of gaining places, holding, losing places, or DNF on the next lap.

    Pseudocode:
        for every possible next state:
            if DNF                        -> add to dnf
            if better position than now   -> add to gain
            if same position              -> add to hold
            if worse position             -> add to lose
    """
    chances = next_lap_chances(state, action)
    now = position_of(state)
    odds = {"gain": 0.0, "hold": 0.0, "lose": 0.0, "dnf": chances[DNF]}
    for j in range(66):
        if position_of(j) < now:
            odds["gain"] += chances[j]
        elif position_of(j) == now:
            odds["hold"] += chances[j]
        else:
            odds["lose"] += chances[j]
    return odds
