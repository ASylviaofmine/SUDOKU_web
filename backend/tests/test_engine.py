"""Pytest suite for the Python sudoku engine.

Covers the guarantees the app depends on: every generated puzzle has exactly
one solution, each difficulty lands in its technique band, generation is
deterministic, and the JavaScript twin reproduces the same puzzles.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

from sudoku import engine  # noqa: E402

VECTORS_PATH = Path(__file__).resolve().parents[2] / "shared" / "vectors.json"

DIFFICULTIES = ["easy", "intermediate", "hard", "devil"]


def valid_grid(grid) -> bool:
    """True when the grid satisfies every sudoku constraint."""
    for unit in engine.ALL_UNITS:
        seen = [grid[i] for i in unit]
        if len(set(seen)) != 9:
            return False
    return True


# --------------------------------------------------------------------------- #
# Core invariants
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("difficulty", DIFFICULTIES)
def test_generated_puzzle_has_unique_solution(difficulty):
    res = engine.generate(12345, difficulty)
    assert valid_grid(res["solution"]), "the solution must satisfy all constraints"
    assert engine.count_solutions(res["puzzle"], 3) == 1, "puzzle must have exactly one solution"


@pytest.mark.parametrize("difficulty", DIFFICULTIES)
def test_puzzle_clues_match_the_solution(difficulty):
    res = engine.generate(999, difficulty)
    for i in range(81):
        if res["puzzle"][i]:
            assert res["puzzle"][i] == res["solution"][i]


@pytest.mark.parametrize("difficulty", DIFFICULTIES)
def test_difficulty_lands_in_its_band(difficulty):
    spec = engine.LEVELS[difficulty]
    for seed in range(12):
        res = engine.generate(1000 + seed, difficulty)
        assert spec.min_tech <= res["tier"] <= spec.max_tech, (
            f"{difficulty} seed={1000 + seed} produced tier {res['tier']}, "
            f"expected {spec.min_tech}-{spec.max_tech}"
        )
        assert spec.min_givens <= res["givens"] <= spec.max_givens


@pytest.mark.parametrize("difficulty", DIFFICULTIES)
def test_generation_is_deterministic(difficulty):
    a = engine.generate(4242, difficulty)
    b = engine.generate(4242, difficulty)
    assert a["puzzle"] == b["puzzle"]
    assert a["solution"] == b["solution"]


def test_different_seeds_give_different_puzzles():
    a = engine.generate(1, "easy")
    b = engine.generate(2, "easy")
    assert a["puzzle"] != b["puzzle"]


def test_hash_seed_is_stable():
    assert engine.hash_seed("daily:2026-11-30:hard") == engine.hash_seed("daily:2026-11-30:hard")
    assert engine.hash_seed("a") != engine.hash_seed("b")


# --------------------------------------------------------------------------- #
# Tier model
# --------------------------------------------------------------------------- #
def test_tier_is_minimum_technique_set():
    """A puzzle solvable by naked singles alone must be tier 1."""
    puzzle = [0] * 81
    # A puzzle whose givens force a chain of single candidates.
    givens = [
        5, 3, 0, 0, 7, 0, 0, 0, 0,
        6, 0, 0, 1, 9, 5, 0, 0, 0,
        0, 9, 8, 0, 0, 0, 0, 6, 0,
        8, 0, 0, 0, 6, 0, 0, 0, 3,
        4, 0, 0, 8, 0, 3, 0, 0, 1,
        7, 0, 0, 0, 2, 0, 0, 0, 6,
        0, 6, 0, 0, 0, 0, 2, 8, 0,
        0, 0, 0, 4, 1, 9, 0, 0, 5,
        0, 0, 0, 0, 8, 0, 0, 7, 9,
    ]
    for i, v in enumerate(givens):
        puzzle[i] = v
    assert engine.min_technique_tier(puzzle) == 1
    assert engine.solve_with_tier(puzzle, 1)["solved"] is True


def test_solve_with_tier_refuses_to_guess():
    res = engine.generate(7, "devil")
    assert engine.solve_with_tier(res["puzzle"], 1)["solved"] is False
    assert engine.solve_with_tier(res["puzzle"], 5)["solved"] is False
    assert engine.min_technique_tier(res["puzzle"]) == 6


def test_check_grid_detects_errors():
    res = engine.generate(31337, "easy")
    wrong = list(res["puzzle"])
    for i in range(81):
        if wrong[i]:
            wrong[i] = (wrong[i] % 9) + 1
            break
    result = engine.check_grid(wrong, res["solution"])
    assert result["has_errors"] is True
    assert result["complete"] is False


def test_check_grid_reports_complete():
    res = engine.generate(31337, "easy")
    result = engine.check_grid(res["solution"], res["solution"])
    assert result["complete"] is True
    assert result["wrong"] == []
    assert result["missing"] == 0


def test_check_grid_finds_conflicts():
    grid = [0] * 81
    grid[0] = 5
    grid[1] = 5
    result = engine.check_grid(grid, [0] * 81)
    assert result["has_errors"] is True
    assert any(c["digit"] == 5 for c in result["conflicts"])


def test_next_hint_is_always_actionable():
    res = engine.generate(555, "easy")
    hint = engine.next_hint(res["puzzle"])
    assert hint["type"] in (
        "naked_single", "hidden_single", "pointing",
        "naked_pair", "hidden_pair", "xwing", "reveal",
    )
    if hint["type"] != "reveal":
        assert hint["cells"]


def test_hint_on_empty_board_reveals():
    hint = engine.next_hint([0] * 81)
    assert hint["type"] == "reveal"


# --------------------------------------------------------------------------- #
# Cross-language parity
# --------------------------------------------------------------------------- #
def test_shared_vectors_are_reproducible():
    """The Python engine must still produce the committed parity vectors."""
    if not VECTORS_PATH.exists():
        pytest.skip("vectors.json not generated yet")
    vectors = json.loads(VECTORS_PATH.read_text(encoding="utf-8"))
    for v in vectors:
        res = engine.generate(v["seed"], v["difficulty"])
        assert res["puzzle"] == v["puzzle"], f"puzzle mismatch for {v}"
        assert res["solution"] == v["solution"], f"solution mismatch for {v}"
        assert res["givens"] == v["givens"]
        assert res["tier"] == v["tier"]
