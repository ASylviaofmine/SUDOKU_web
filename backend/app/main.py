"""
FastAPI backend for the Sudoku app.

The frontend works fully offline (the JS engine is self-contained), so this
service is optional. It exists to:
  - expose the same generator over HTTP for other clients
  - serve the learning content
  - provide the daily puzzle with a server-held seed

Run:  uvicorn app.main:app --reload --port 8000
"""
from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from sudoku import engine

app = FastAPI(
    title="Sudoku API",
    description="Deterministic 9x9 sudoku generation, rating and hints.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {"status": "ok", "engine": "sudoku-v1"}


@app.get("/api/puzzle")
def get_puzzle(
    difficulty: str = Query("easy", pattern="^(easy|intermediate|hard|devil)$"),
    seed: Optional[int] = Query(None, description="Deterministic seed; omit for a random one"),
) -> Dict[str, Any]:
    """Generate a puzzle. The same (seed, difficulty) always returns the same puzzle."""
    used_seed = seed if seed is not None else engine.hash_seed(
        f"{difficulty}:{__import__('time').time_ns()}"
    )
    result = engine.generate(used_seed, difficulty)
    return {
        "seed": used_seed,
        "difficulty": result["difficulty"],
        "givens": result["givens"],
        "tier": result["tier"],
        "technique": result["technique"],
        "puzzle": result["puzzle"],
        "solution": result["solution"],
    }


@app.get("/api/daily")
def get_daily(
    date: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    difficulty: str = Query("intermediate", pattern="^(easy|intermediate|hard|devil)$"),
) -> Dict[str, Any]:
    """The daily puzzle — identical for everyone on a given date."""
    import datetime as _dt

    day = date or _dt.date.today().isoformat()
    seed = engine.hash_seed(f"daily:{day}:{difficulty}")
    result = engine.generate(seed, difficulty)
    return {
        "date": day,
        "seed": seed,
        "difficulty": result["difficulty"],
        "givens": result["givens"],
        "tier": result["tier"],
        "technique": result["technique"],
        "puzzle": result["puzzle"],
        "solution": result["solution"],
    }


@app.get("/api/rate")
def rate(grid: str = Query(..., description="81 comma-separated digits, 0 for empty")) -> Dict[str, Any]:
    """Rate the difficulty of a puzzle by the technique tier it requires."""
    cells = [int(x) for x in grid.split(",")]
    if len(cells) != 81 or any(c < 0 or c > 9 for c in cells):
        raise HTTPException(status_code=400, detail="grid must be 81 digits between 0 and 9")
    rating = engine.rate_difficulty(cells)
    meta = engine.TECHNIQUE_META.get(rating["tier"], {})
    return {
        "tier": rating["tier"],
        "givens": rating["givens"],
        "technique": meta.get("id", "unknown"),
        "technique_zh": meta.get("zh", ""),
        "technique_en": meta.get("en", ""),
    }


@app.post("/api/check")
def check(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Compare a player's grid against the solution."""
    grid = payload.get("grid")
    solution = payload.get("solution")
    if not isinstance(grid, list) or not isinstance(solution, list):
        raise HTTPException(status_code=400, detail="grid and solution must be lists")
    if len(grid) != 81 or len(solution) != 81:
        raise HTTPException(status_code=400, detail="grid and solution must have 81 cells")
    return engine.check_grid(grid, solution)


@app.get("/api/hint")
def hint(grid: str = Query(..., description="81 comma-separated digits, 0 for empty")) -> Dict[str, Any]:
    """Return the next logical step for the current position."""
    cells = [int(x) for x in grid.split(",")]
    if len(cells) != 81 or any(c < 0 or c > 9 for c in cells):
        raise HTTPException(status_code=400, detail="grid must be 81 digits between 0 and 9")
    return engine.next_hint(cells)


@app.get("/api/techniques")
def techniques() -> List[Dict[str, Any]]:
    """The technique ladder used for difficulty rating."""
    return [
        {"tier": tier, "id": meta["id"], "zh": meta["zh"], "en": meta["en"]}
        for tier, meta in sorted(engine.TECHNIQUE_META.items())
    ]


# ---- Static frontend (optional; the app also works from the filesystem) ----
if FRONTEND_DIR.is_dir():
    app.mount("/app", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")

    @app.get("/")
    def index() -> FileResponse:
        return FileResponse(str(FRONTEND_DIR / "index.html"))
