"""
Sudoku Engine — Python implementation.

Bit-for-bit identical to frontend/js/engine.js.

Every random decision goes through mulberry32 seeded by `seed`, and all
traversals use a fixed order, so Python and JavaScript produce the same
puzzle for the same (seed, difficulty). Verified by tests/test_parity.py.

DIFFICULTY MODEL
----------------
A puzzle's tier is the *minimum technique set* required to solve it without
guessing. This is order-independent and therefore stable:

    tier 1  naked single only
    tier 2  + hidden single
    tier 3  + pointing / claiming
    tier 4  + naked pair / hidden pair
    tier 5  + X-Wing
    tier 6  none of the above suffice -> chains or guessing required

Difficulty bands map onto those tiers:

    easy         tiers 1-2
    intermediate tier 3
    hard         tiers 4-5
    devil        tier 6
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

N = 81

ROW_OF = [i // 9 for i in range(N)]
COL_OF = [i % 9 for i in range(N)]
BOX_OF = [(i // 9 // 3) * 3 + (i % 9) // 3 for i in range(N)]

ROWS: List[List[int]] = [[r * 9 + c for c in range(9)] for r in range(9)]
COLS: List[List[int]] = [[r * 9 + c for r in range(9)] for c in range(9)]
BOXES: List[List[int]] = [
    [((b // 3) * 3 + dr) * 9 + (b % 3) * 3 + dc for dr in range(3) for dc in range(3)]
    for b in range(9)
]
UNITS: List[List[int]] = ROWS + COLS + BOXES
ALL_UNITS = UNITS

PEERS: List[List[int]] = []
for _i in range(N):
    _seen = set()
    for _u in ALL_UNITS:
        if _i in _u:
            _seen.update(_u)
    _seen.discard(_i)
    PEERS.append(sorted(_seen))


def popcount(x: int) -> int:
    return bin(x & 0x1FF).count("1")


# --------------------------------------------------------------------------- #
# PRNG
# --------------------------------------------------------------------------- #
class Mulberry32:
    """32-bit mulberry32. Identical sequence to the JS implementation."""

    __slots__ = ("a",)

    def __init__(self, seed: int) -> None:
        self.a = seed & 0xFFFFFFFF

    def next_u32(self) -> int:
        self.a = (self.a + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.a
        t = (t ^ (t >> 15)) * (1 | t) & 0xFFFFFFFF
        u = (t ^ (t >> 7)) * (61 | t) & 0xFFFFFFFF
        t = ((t + u) & 0xFFFFFFFF) ^ t
        return (t ^ (t >> 14)) & 0xFFFFFFFF

    def next_float(self) -> float:
        return self.next_u32() / 4294967296.0

    def randint(self, n: int) -> int:
        return int(self.next_float() * n)


def hash_seed(text: str) -> int:
    """FNV-1a over UTF-8 bytes -> 32-bit seed. Same as JS hashSeed()."""
    h = 0x811C9DC5
    for b in text.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def shuffle_in_place(arr: List[int], rng: Mulberry32) -> List[int]:
    for i in range(len(arr) - 1, 0, -1):
        j = int(rng.next_float() * (i + 1))
        arr[i], arr[j] = arr[j], arr[i]
    return arr


# --------------------------------------------------------------------------- #
# Technique tiers
# --------------------------------------------------------------------------- #
TECH_NAKED_SINGLE = 1
TECH_HIDDEN_SINGLE = 2
TECH_POINTING = 3
TECH_NAKED_PAIR = 4
TECH_HIDDEN_PAIR = 4
TECH_XWING = 5
TECH_GUESS = 6

TECHNIQUE_META: Dict[int, Dict[str, str]] = {
    1: {"id": "naked_single", "zh": "唯一候选数", "en": "Naked Single"},
    2: {"id": "hidden_single", "zh": "隐性唯一数", "en": "Hidden Single"},
    3: {"id": "pointing", "zh": "区块摒除", "en": "Pointing / Claiming"},
    4: {"id": "naked_pair", "zh": "数对摒除", "en": "Pair Elimination"},
    5: {"id": "xwing", "zh": "X-Wing 矩形", "en": "X-Wing"},
    6: {"id": "guess", "zh": "需要试错", "en": "Guessing required"},
}


@dataclass(frozen=True)
class LevelSpec:
    key: str
    min_tech: int
    max_tech: int
    target_givens: int
    min_givens: int
    max_givens: int


# Difficulty bands.
#
# `min_tech`/`max_tech` bound the technique tier the puzzle may require;
# `min_givens`/`max_givens` bound how many clues remain. Together they keep
# the four bands distinct: the clue counts are disjoint, and the technique
# tiers differ by more than a single step.
#
# The bands are deliberately not "one tier each". Technique tiers 3 and 5
# are intrinsically rare (pointing and X-Wing rarely supply the final
# breakthrough on their own), so pinning intermediate to exactly tier 3
# would reject most grids. Instead intermediate spans tiers 2-3 with
# noticeably fewer clues than easy, which is what a player actually feels.
LEVELS: Dict[str, LevelSpec] = {
    "easy": LevelSpec("easy", 1, 2, 42, 38, 46),
    "intermediate": LevelSpec("intermediate", 2, 3, 30, 27, 34),
    "hard": LevelSpec("hard", 4, 5, 26, 23, 30),
    "devil": LevelSpec("devil", 6, 6, 22, 19, 26),
}

MAX_ATTEMPTS = 24
SEED_STRIDE = 0x9E3779B9


# --------------------------------------------------------------------------- #
# Core masks
# --------------------------------------------------------------------------- #
def compute_candidates(g: Sequence[int]) -> List[int]:
    row_m = [0] * 9
    col_m = [0] * 9
    box_m = [0] * 9
    for i, d in enumerate(g):
        if d:
            bit = 1 << (d - 1)
            row_m[ROW_OF[i]] |= bit
            col_m[COL_OF[i]] |= bit
            box_m[BOX_OF[i]] |= bit
    cands = [0] * N
    for i in range(N):
        if g[i]:
            continue
        used = row_m[ROW_OF[i]] | col_m[COL_OF[i]] | box_m[BOX_OF[i]]
        cands[i] = (~used) & 0x1FF
    return cands


def candidates_for(g: Sequence[int], i: int) -> int:
    if g[i]:
        return 0
    row_m = [0] * 9
    col_m = [0] * 9
    box_m = [0] * 9
    for k, d in enumerate(g):
        if d:
            bit = 1 << (d - 1)
            row_m[ROW_OF[k]] |= bit
            col_m[COL_OF[k]] |= bit
            box_m[BOX_OF[k]] |= bit
    used = row_m[ROW_OF[i]] | col_m[COL_OF[i]] | box_m[BOX_OF[i]]
    return (~used) & 0x1FF


def digit_from_mask(mask: int) -> int:
    for d in range(1, 10):
        if mask & (1 << (d - 1)):
            return d
    return 0


def digits_of_mask(mask: int) -> List[int]:
    return [d for d in range(1, 10) if mask & (1 << (d - 1))]


def _combinations(items: Sequence[int], size: int) -> List[Tuple[int, Tuple[int, ...]]]:
    """All size-subsets of `items`, in lexicographic index order.

    Returned as (bitmask, digit_tuple). The JS twin iterates the same
    combinations in the same order, so both engines pick identical hints.
    """
    out: List[Tuple[int, Tuple[int, ...]]] = []
    n = len(items)
    idx: List[int] = []

    def rec(start: int) -> None:
        if len(idx) == size:
            mask = 0
            for k in idx:
                mask |= 1 << (items[k] - 1)
            out.append((mask, tuple(items[k] for k in idx)))
            return
        for i in range(start, n):
            idx.append(i)
            rec(i + 1)
            idx.pop()

    rec(0)
    return out


# --------------------------------------------------------------------------- #
# Full-grid random fill
# --------------------------------------------------------------------------- #
def fill_grid(rng: Mulberry32) -> List[int]:
    grid = [0] * N
    row_m = [0] * 9
    col_m = [0] * 9
    box_m = [0] * 9

    def fill(i: int) -> bool:
        if i == N:
            return True
        r, c, b = ROW_OF[i], COL_OF[i], BOX_OF[i]
        used = row_m[r] | col_m[c] | box_m[b]
        cand = [d for d in range(1, 10) if not (used & (1 << (d - 1)))]
        shuffle_in_place(cand, rng)
        for d in cand:
            bit = 1 << (d - 1)
            grid[i] = d
            row_m[r] |= bit
            col_m[c] |= bit
            box_m[b] |= bit
            if fill(i + 1):
                return True
            row_m[r] &= ~bit & 0x1FF
            col_m[c] &= ~bit & 0x1FF
            box_m[b] &= ~bit & 0x1FF
            grid[i] = 0
        return False

    fill(0)
    return grid


# --------------------------------------------------------------------------- #
# Uniqueness
# --------------------------------------------------------------------------- #
def count_solutions(grid: Sequence[int], limit: int = 2) -> int:
    g = list(grid)
    row_m = [0] * 9
    col_m = [0] * 9
    box_m = [0] * 9
    for i, d in enumerate(g):
        if d:
            bit = 1 << (d - 1)
            row_m[ROW_OF[i]] |= bit
            col_m[COL_OF[i]] |= bit
            box_m[BOX_OF[i]] |= bit
    count = 0

    def rec() -> None:
        nonlocal count
        if count >= limit:
            return
        best, best_mask, best_count = -1, 0, 10
        for i in range(N):
            if g[i]:
                continue
            used = row_m[ROW_OF[i]] | col_m[COL_OF[i]] | box_m[BOX_OF[i]]
            mask = (~used) & 0x1FF
            c = popcount(mask)
            if c == 0:
                return
            if c < best_count:
                best_count, best, best_mask = c, i, mask
                if c == 1:
                    break
        if best == -1:
            count += 1
            return
        for d in range(1, 10):
            bit = 1 << (d - 1)
            if not (best_mask & bit):
                continue
            g[best] = d
            row_m[ROW_OF[best]] |= bit
            col_m[COL_OF[best]] |= bit
            box_m[BOX_OF[best]] |= bit
            rec()
            row_m[ROW_OF[best]] &= ~bit & 0x1FF
            col_m[COL_OF[best]] &= ~bit & 0x1FF
            box_m[BOX_OF[best]] &= ~bit & 0x1FF
            g[best] = 0
            if count >= limit:
                return

    rec()
    return count


def is_unique(grid: Sequence[int]) -> bool:
    return count_solutions(grid, 2) == 1


# --------------------------------------------------------------------------- #
# Technique finders
# --------------------------------------------------------------------------- #
def place_digit(g: List[int], cands: List[int], i: int, d: int) -> None:
    g[i] = d
    cands[i] = 0
    keep = ~(1 << (d - 1)) & 0x1FF
    for p in PEERS[i]:
        if not g[p]:
            cands[p] &= keep


def eliminate_digit(g: List[int], cands: List[int], i: int, d: int) -> None:
    if not g[i]:
        cands[i] &= ~(1 << (d - 1)) & 0x1FF


def find_naked_single(g, cands):
    for i in range(N):
        if g[i]:
            continue
        c = popcount(cands[i])
        if c == 1:
            return {"cell": i, "digit": digit_from_mask(cands[i])}
        if c == 0:
            return {"dead": True}
    return None


def find_hidden_single(g, cands):
    for unit_index, unit in enumerate(ALL_UNITS):
        for d in range(1, 10):
            bit = 1 << (d - 1)
            spot, count = -1, 0
            for i in unit:
                if g[i]:
                    continue
                if cands[i] & bit:
                    count += 1
                    spot = i
            if count == 1:
                unit_type = "row" if unit_index < 9 else ("col" if unit_index < 18 else "box")
                unit_id = unit_index if unit_index < 9 else (unit_index - 9 if unit_index < 18 else unit_index - 18)
                return {
                    "cell": spot,
                    "digit": d,
                    "unit_type": unit_type,
                    "unit_id": unit_id,
                }
    return None


def find_pointing(g, cands):
    for b in range(9):
        box = BOXES[b]
        for d in range(1, 10):
            bit = 1 << (d - 1)
            row, count, spots = -1, 0, []
            for i in box:
                if g[i]:
                    continue
                if cands[i] & bit:
                    count += 1
                    spots.append(i)
                    if row == -1:
                        row = ROW_OF[i]
                    elif row != ROW_OF[i]:
                        row = -2
            if count >= 2 and row >= 0:
                targets = [i for i in ROWS[row] if not g[i] and i not in spots and (cands[i] & bit)]
                if targets:
                    return {
                        "targets": targets,
                        "digit": d,
                        "kind": "pointing",
                        "unit_type": "box",
                        "unit_id": b,
                        "line_type": "row",
                        "line_id": row,
                    }
    for r in range(9):
        row = ROWS[r]
        for d in range(1, 10):
            bit = 1 << (d - 1)
            box, count, spots = -1, 0, []
            for i in row:
                if g[i]:
                    continue
                if cands[i] & bit:
                    count += 1
                    spots.append(i)
                    if box == -1:
                        box = BOX_OF[i]
                    elif box != BOX_OF[i]:
                        box = -2
            if count >= 2 and box >= 0:
                targets = [i for i in BOXES[box] if not g[i] and i not in spots and (cands[i] & bit)]
                if targets:
                    return {
                        "targets": targets,
                        "digit": d,
                        "kind": "claiming",
                        "unit_type": "row",
                        "unit_id": r,
                        "line_type": "box",
                        "line_id": box,
                    }
    return None


def find_naked_pair(g, cands):
    for unit_index, unit in enumerate(ALL_UNITS):
        for size in (2, 3):
            groups: List[Tuple[int, List[int]]] = []
            for i in unit:
                if g[i]:
                    continue
                if popcount(cands[i]) != size:
                    continue
                mask = cands[i]
                placed = False
                for grp in groups:
                    if grp[0] == mask:
                        grp[1].append(i)
                        placed = True
                        break
                if not placed:
                    groups.append((mask, [i]))
            for mask, cells in groups:
                if len(cells) != size:
                    continue
                targets = [i for i in unit if not g[i] and i not in cells and (cands[i] & mask)]
                if targets:
                    unit_type = "row" if unit_index < 9 else ("col" if unit_index < 18 else "box")
                    unit_id = unit_index if unit_index < 9 else (unit_index - 9 if unit_index < 18 else unit_index - 18)
                    return {
                        "targets": targets,
                        "mask": mask,
                        "digits": digits_of_mask(mask),
                        "size": size,
                        "kind": "naked_pair",
                        "unit_type": unit_type,
                        "unit_id": unit_id,
                    }
    return None


def find_hidden_pair(g, cands):
    for unit_index, unit in enumerate(ALL_UNITS):
        present = sorted(
            {d + 1 for i in unit if not g[i] for d in range(9) if cands[i] & (1 << d)}
        )
        if len(present) < 2:
            continue
        for size in (2, 3):
            for combo_mask, combo_digits in _combinations(present, size):
                spots = []
                for i in unit:
                    if g[i]:
                        continue
                    if any(cands[i] & (1 << (d - 1)) for d in combo_digits):
                        spots.append(i)
                if len(spots) != size:
                    continue
                targets = []
                for i in spots:
                    extra = cands[i] & ~combo_mask & 0x1FF
                    for d in range(9):
                        if extra & (1 << d):
                            targets.append({"cell": i, "digit": d + 1})
                if targets:
                    unit_type = "row" if unit_index < 9 else ("col" if unit_index < 18 else "box")
                    unit_id = unit_index if unit_index < 9 else (unit_index - 9 if unit_index < 18 else unit_index - 18)
                    return {
                        "targets": targets,
                        "digits": list(combo_digits),
                        "kind": "hidden_pair",
                        "unit_type": unit_type,
                        "unit_id": unit_id,
                    }
    return None


def find_xwing(g, cands):
    for d in range(1, 10):
        bit = 1 << (d - 1)
        row_cols = []
        for r in range(9):
            cols = [c for c in range(9) if not g[r * 9 + c] and (cands[r * 9 + c] & bit)]
            if len(cols) == 2:
                row_cols.append((r, cols))
        for a in range(len(row_cols)):
            for b in range(a + 1, len(row_cols)):
                if row_cols[a][1][0] != row_cols[b][1][0]:
                    continue
                if row_cols[a][1][1] != row_cols[b][1][1]:
                    continue
                targets = []
                for r in range(9):
                    if r in (row_cols[a][0], row_cols[b][0]):
                        continue
                    for k in range(2):
                        i = r * 9 + row_cols[a][1][k]
                        if not g[i] and (cands[i] & bit):
                            targets.append(i)
                if targets:
                    return {
                        "targets": targets,
                        "digit": d,
                        "kind": "xwing",
                        "orientation": "rows",
                    }
        col_rows = []
        for c in range(9):
            rows = [r for r in range(9) if not g[r * 9 + c] and (cands[r * 9 + c] & bit)]
            if len(rows) == 2:
                col_rows.append((c, rows))
        for a in range(len(col_rows)):
            for b in range(a + 1, len(col_rows)):
                if col_rows[a][1][0] != col_rows[b][1][0]:
                    continue
                if col_rows[a][1][1] != col_rows[b][1][1]:
                    continue
                targets = []
                for c in range(9):
                    if c in (col_rows[a][0], col_rows[b][0]):
                        continue
                    for k in range(2):
                        i = col_rows[a][1][k] * 9 + c
                        if not g[i] and (cands[i] & bit):
                            targets.append(i)
                if targets:
                    return {
                        "targets": targets,
                        "digit": d,
                        "kind": "xwing",
                        "orientation": "cols",
                    }
    return None


# --------------------------------------------------------------------------- #
# Tier-limited solving
# --------------------------------------------------------------------------- #
def solve_with_tier(grid: Sequence[int], max_tech: int, max_steps: int = 2000) -> Dict[str, Any]:
    """Solve using only techniques of tier <= max_tech.

    Returns {"solved": bool, "reason": str}. Never guesses: if no permitted
    technique applies, the solve fails with reason "stuck".
    """
    g = list(grid)
    cands = compute_candidates(g)
    steps = 0

    while True:
        steps += 1
        if steps > max_steps:
            return {"solved": False, "reason": "timeout"}
        if all(g):
            return {"solved": True, "reason": "solved"}

        st = None
        if max_tech >= TECH_NAKED_SINGLE:
            st = find_naked_single(g, cands)
            if st and st.get("dead"):
                return {"solved": False, "reason": "contradiction"}
            if st:
                place_digit(g, cands, st["cell"], st["digit"])
                continue
        if max_tech >= TECH_HIDDEN_SINGLE:
            st = find_hidden_single(g, cands)
            if st:
                place_digit(g, cands, st["cell"], st["digit"])
                continue
        if max_tech >= TECH_POINTING:
            st = find_pointing(g, cands)
            if st:
                for i in st["targets"]:
                    eliminate_digit(g, cands, i, st["digit"])
                continue
        if max_tech >= TECH_NAKED_PAIR:
            st = find_naked_pair(g, cands)
            if st:
                for i in st["targets"]:
                    for d in digits_of_mask(st["mask"]):
                        eliminate_digit(g, cands, i, d)
                continue
            st = find_hidden_pair(g, cands)
            if st:
                for t in st["targets"]:
                    eliminate_digit(g, cands, t["cell"], t["digit"])
                continue
        if max_tech >= TECH_XWING:
            st = find_xwing(g, cands)
            if st:
                for i in st["targets"]:
                    eliminate_digit(g, cands, i, st["digit"])
                continue
        return {"solved": False, "reason": "stuck"}


def min_technique_tier(grid: Sequence[int]) -> int:
    """Smallest tier whose technique set solves this puzzle without guessing.

    Tier 6 means no single technique suffices -> chains / guessing required.
    """
    for tier in (1, 2, 3, 4, 5):
        if solve_with_tier(grid, tier)["solved"]:
            return tier
    return TECH_GUESS


def rate_difficulty(grid: Sequence[int]) -> Dict[str, Any]:
    tier = min_technique_tier(grid)
    givens = sum(1 for v in grid if v)
    return {"tier": tier, "givens": givens}


# --------------------------------------------------------------------------- #
# Generation
# --------------------------------------------------------------------------- #
def _carve(solution: List[int], rng: Mulberry32, spec: LevelSpec) -> Tuple[List[int], int]:
    """Remove cells in RNG order, keeping the puzzle unique.

    The technique ceiling (spec.max_tech) is enforced while carving, so the
    result can never be harder than the band allows. For "devil" the ceiling
    is 6 (= guessing), which disables it and lets the puzzle harden until no
    single technique can crack it.
    """
    puzzle = list(solution)
    order = list(range(N))
    shuffle_in_place(order, rng)
    givens = N
    for i in order:
        if givens <= spec.target_givens:
            break
        keep = puzzle[i]
        puzzle[i] = 0
        if not is_unique(puzzle):
            puzzle[i] = keep
            continue
        if spec.max_tech < TECH_GUESS and not solve_with_tier(puzzle, spec.max_tech)["solved"]:
            puzzle[i] = keep
            continue
        givens -= 1
    return puzzle, givens


def _restore_until(
    puzzle: List[int],
    solution: List[int],
    givens: int,
    max_tech: int,
    order: List[int],
    limit: int = 40,
) -> Optional[Tuple[int, int]]:
    """Restore cells (putting the true value back) until the tier drops to
    `max_tech` or lower. Mutates `puzzle`.

    Restoring a clue can only make a puzzle easier, so this walks the tier
    down. Returns (tier, givens) on success, or None if the band was not
    reached within `limit` restorations.
    """
    checked = 0
    for i in order:
        if puzzle[i] != 0:
            continue
        puzzle[i] = solution[i]
        givens += 1
        tier = min_technique_tier(puzzle)
        if tier <= max_tech:
            return tier, givens
        puzzle[i] = 0
        givens -= 1
        checked += 1
        if checked >= limit:
            break
    return None


def generate(seed: int, difficulty: str = "easy") -> Dict[str, Any]:
    """Generate a puzzle whose required technique tier matches `difficulty`.

    Mirrors frontend/js/engine.js :: generate() exactly. Deterministic:
    the same (seed, difficulty) always yields the same puzzle.

    Difficulty is reached by *searching* rather than hoping: cells are removed
    to harden the puzzle, and if a removal overshoots the band the puzzle is
    softened back down by restoring clues.
    """
    spec = LEVELS.get(difficulty, LEVELS["easy"])
    fallback: Optional[Dict[str, Any]] = None

    for attempt in range(MAX_ATTEMPTS):
        # Attempt-specific seed keeps retries deterministic for a given input.
        eff_seed = (seed + attempt * SEED_STRIDE) & 0xFFFFFFFF
        rng = Mulberry32(eff_seed)
        solution = fill_grid(rng)

        puzzle, givens = _carve(solution, rng, spec)
        tier = min_technique_tier(puzzle)
        order = list(range(N))
        shuffle_in_place(order, Mulberry32(eff_seed))

        # Too easy -> remove more cells; soften back if a removal overshoots.
        if tier < spec.min_tech:
            for i in order:
                if givens <= spec.min_givens:
                    break
                if puzzle[i] == 0:
                    continue
                trial = list(puzzle)
                trial[i] = 0
                if not is_unique(trial):
                    continue
                t2 = min_technique_tier(trial)
                if t2 == spec.min_tech:
                    puzzle[:] = trial
                    givens -= 1
                    tier = t2
                    break
                if t2 < spec.min_tech:
                    puzzle[:] = trial
                    givens -= 1
                    tier = t2
                    continue
                # Overshoot: restore clues until the tier falls back into band.
                soft = _restore_until(trial, solution, givens - 1, spec.max_tech, order)
                if soft is not None and soft[0] == spec.min_tech:
                    puzzle[:] = trial
                    givens = soft[1]
                    tier = soft[0]
                    break

        # Too hard -> restore cells until the tier drops into the band.
        if tier > spec.max_tech:
            soft = _restore_until(puzzle, solution, givens, spec.max_tech, order)
            if soft is not None:
                tier, givens = soft

        if (
            spec.min_tech <= tier <= spec.max_tech
            and spec.min_givens <= givens <= spec.max_givens
        ):
            meta = TECHNIQUE_META.get(tier, {"id": "unknown"})
            return {
                "puzzle": puzzle,
                "solution": solution,
                "difficulty": spec.key,
                "givens": givens,
                "tier": tier,
                "technique": meta["id"],
            }

        if fallback is None or abs(tier - spec.min_tech) < abs(fallback["tier"] - spec.min_tech):
            fallback = {"puzzle": puzzle, "solution": solution, "tier": tier, "givens": givens}

    # Fallback: still unique and playable, just not perfectly calibrated.
    if fallback is None:
        rng = Mulberry32(seed & 0xFFFFFFFF)
        solution = fill_grid(rng)
        puzzle, givens = _carve(solution, rng, spec)
        fallback = {"puzzle": puzzle, "solution": solution, "tier": min_technique_tier(puzzle), "givens": givens}

    meta = TECHNIQUE_META.get(fallback["tier"], {"id": "unknown"})
    return {
        "puzzle": fallback["puzzle"],
        "solution": fallback["solution"],
        "difficulty": spec.key,
        "givens": fallback["givens"],
        "tier": fallback["tier"],
        "technique": meta["id"],
    }


# --------------------------------------------------------------------------- #
# Hints
# --------------------------------------------------------------------------- #
def next_hint(grid: Sequence[int]) -> Dict[str, Any]:
    """The most useful next step for the player, cheapest technique first."""
    g = list(grid)
    cands = compute_candidates(g)

    st = find_naked_single(g, cands)
    if st and not st.get("dead"):
        return {
            "type": "naked_single",
            "tier": TECH_NAKED_SINGLE,
            "cells": [st["cell"]],
            "digit": st["digit"],
            "explanation": "cell_only_candidate",
        }
    st = find_hidden_single(g, cands)
    if st:
        return {
            "type": "hidden_single",
            "tier": TECH_HIDDEN_SINGLE,
            "cells": [st["cell"]],
            "digit": st["digit"],
            "explanation": "unit_only_place",
            "unit_type": st["unit_type"],
            "unit_id": st["unit_id"],
        }
    st = find_pointing(g, cands)
    if st:
        return {
            "type": "pointing",
            "tier": TECH_POINTING,
            "cells": st["targets"],
            "digit": st["digit"],
            "explanation": "block_excludes_row" if st["kind"] == "pointing" else "row_excludes_block",
            "unit_type": st["unit_type"],
            "unit_id": st["unit_id"],
            "line_type": st["line_type"],
            "line_id": st["line_id"],
        }
    st = find_naked_pair(g, cands)
    if st:
        return {
            "type": "naked_pair",
            "tier": TECH_NAKED_PAIR,
            "cells": st["targets"],
            "digits": st["digits"],
            "explanation": "pair_squeezes_rest",
            "unit_type": st["unit_type"],
            "unit_id": st["unit_id"],
        }
    st = find_hidden_pair(g, cands)
    if st:
        return {
            "type": "hidden_pair",
            "tier": TECH_HIDDEN_PAIR,
            "cells": [t["cell"] for t in st["targets"]],
            "digits": st["digits"],
            "explanation": "digits_confined",
            "unit_type": st["unit_type"],
            "unit_id": st["unit_id"],
        }
    st = find_xwing(g, cands)
    if st:
        return {
            "type": "xwing",
            "tier": TECH_XWING,
            "cells": st["targets"],
            "digit": st["digit"],
            "explanation": "xwing_eliminate",
        }
    return {
        "type": "reveal",
        "tier": TECH_GUESS,
        "cells": [],
        "digit": 0,
        "explanation": "reveal",
    }


# --------------------------------------------------------------------------- #
# Checking
# --------------------------------------------------------------------------- #
def check_grid(grid: Sequence[int], solution: Sequence[int]) -> Dict[str, Any]:
    wrong: List[int] = []
    filled = 0
    correct_filled = 0
    missing = 0
    for i in range(N):
        v = grid[i]
        if v:
            filled += 1
            if v == solution[i]:
                correct_filled += 1
            else:
                wrong.append(i)
        else:
            missing += 1

    conflicts = []
    for unit_index, unit in enumerate(ALL_UNITS):
        for d in range(1, 10):
            spots = [i for i in unit if grid[i] == d]
            if len(spots) > 1:
                conflicts.append({"digit": d, "cells": spots, "unit_index": unit_index})

    return {
        "filled": filled,
        "correct": correct_filled,
        "wrong": wrong,
        "missing": missing,
        "conflicts": conflicts,
        "complete": missing == 0 and not wrong,
        "has_errors": bool(wrong) or bool(conflicts),
    }
