"""Sudoku engine: deterministic generation, technique-tier rating and hints.

The implementation here is a line-for-line twin of frontend/js/engine.js.
Both engines share the same PRNG, traversal order and tier model, so a given
(seed, difficulty) produces an identical puzzle in Python and in the
browser. See tools/check_parity.js and tests/test_engine.py.
"""
