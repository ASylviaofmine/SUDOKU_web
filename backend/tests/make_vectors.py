"""Generate cross-language parity vectors.

Writes shared/vectors.json, which the Node test (tools/check_parity.js)
replays against frontend/js/engine.js. Both engines must produce identical
puzzles and solutions for every vector.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

from sudoku import engine  # noqa: E402

VECTORS = []
for difficulty in ("easy", "intermediate", "hard", "devil"):
    for seed in (1, 42, 20261130, 987654321, 777):
        VECTORS.append({"seed": seed, "difficulty": difficulty})


def main() -> None:
    out = []
    for vec in VECTORS:
        res = engine.generate(vec["seed"], vec["difficulty"])
        out.append(
            {
                "seed": vec["seed"],
                "difficulty": vec["difficulty"],
                "puzzle": res["puzzle"],
                "solution": res["solution"],
                "givens": res["givens"],
                "tier": res["tier"],
                "technique": res["technique"],
            }
        )
    target = Path(__file__).resolve().parents[2] / "shared" / "vectors.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"wrote {len(out)} vectors -> {target}")
    for item in out:
        print(
            f"  {item['difficulty']:<13} seed={item['seed']:<10} "
            f"givens={item['givens']:>2} tier={item['tier']} {item['technique']}"
        )


if __name__ == "__main__":
    main()
