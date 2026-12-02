# Sudoku · 数独

A calm, bilingual (中文 / English) 9×9 sudoku game that runs entirely in the
browser — no account, no ads, no forced tutorial. Play one puzzle after
another forever, ask for help as often as you like, and learn techniques only
if you want to.

**Play now:** https://sudoku-web-46156.app.workbuddy.host/?sharecode=37WYMVIXBX

**Source:** https://github.com/ASylviaofmine/SUDOKU_web

### Enabling GitHub Pages (one click)

The Pages site must be created once with repo-admin rights, which a CI
workflow's own token cannot do. In the repo go to
**Settings → Pages → Build and deployment → Source → GitHub Actions → Save**.
The `Deploy to GitHub Pages` workflow then publishes every push to
`https://asylviaofmine.github.io/SUDOKU_web/`.

---

---

## 中文说明

**Sudoku · 数独** —— 一个纯浏览器运行的双语（中文 / English）9×9 数独游戏，
无需登录、无广告、无强制新手引导。可以一题接一题无限玩下去，随时可以求助，
只有在你想学技巧时才讲解。

**技术栈**：原生 JavaScript 前端 + 后端服务 + GitHub Pages 自动部署，
无构建依赖、无框架。核心是数独生成器（按技法难度分级而非随机填数）、
求解器与提示引擎。

**为什么放在这里**：这是我较早的一个前端练手项目，用来验证从题库设计、
生成算法到自动部署的完整工程链路。它和我的毕设课题没有直接关系，
但它是我第一个把"从零到部署"跑通的项目。


## Features

| | |
|---|---|
| **Four difficulty tiers** | 简单 Easy · 中等 Intermediate · 困难 Hard · 恶魔 Devil — each calibrated by the *technique tier* the puzzle actually requires, not by a guess |
| **Endless play** | Finish one, hit 下一题 / Next, get a fresh puzzle instantly. No level cap. |
| **Right-or-wrong feedback** | 检查 / Check grades the sheet: it marks the cells that are wrong and says how many are still blank. Nothing is flagged while you type — the game stays quiet until you ask. |
| **Unlimited hints** | 💡 explains *why* a cell must hold a digit, in your language. Only ever on request, never pushed on you. No limit, no penalty. |
| **Two languages** | 中文 / English, auto-detected, one tap to switch, remembered |
| **Device-agnostic** | Phone, tablet, desktop. Touch, mouse and keyboard all work. |
| **Optional learning** | A technique guide and focused drills — strictly optional, never blocks gameplay, never announced |
| **Daily puzzle** | The same puzzle for everyone on a given date, generated from a deterministic seed |
| **Progress kept** | Stats, streak, best times and your in-progress board survive a refresh |

---

## Why the difficulty tiers are real

Most generators label difficulty by "how many clues are left", which is a poor
proxy — a 24-clue puzzle can still be trivial. This project measures the
**minimum technique set** required to solve a puzzle without guessing:

| Tier | Technique required |
|---|---|
| 1 | Naked Single 唯一候选数 |
| 2 | + Hidden Single 隐性唯一数 |
| 3 | + Pointing / Claiming 区块摒除 |
| 4 | + Pair Elimination 数对摒除 |
| 5 | + X-Wing |
| 6 | None suffice — chains or guessing required 需要试错 |

Bands map onto those tiers: **Easy** = 1–2, **Intermediate** = 3, **Hard** = 4–5,
**Devil** = 6. Generation is verified to land in-band (see the test suite).

---

## Project layout

```
sudoku-web/
├── frontend/                 # Static app — works straight from the filesystem
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── engine.js         # Generator / solver / hint engine (pure logic)
│       ├── i18n.js           # Every user-facing string, zh + en
│       ├── learn.js          # Technique lessons + drill definitions
│       └── app.js            # UI controller and game state
├── backend/
│   ├── app/
│   │   ├── main.py           # FastAPI service (optional)
│   │   └── sudoku/engine.py  # The same engine in Python
│   ├── requirements.txt
│   └── tests/                # pytest suite + E2E browser test
├── shared/vectors.json       # Cross-language parity vectors
├── tools/                    # Parity checker, benchmark
└── docs/screenshots/
```

### Why there are two engines

The browser must work offline and on GitHub Pages, so the game logic lives in
JavaScript. The same logic is implemented in Python so it can be run, tested
and extended in PyCharm — and served over HTTP by FastAPI.

**Both implementations are bit-for-bit identical.** They share a 32-bit
`mulberry32` PRNG, the same traversal order and the same tier model, so
`generate(seed, difficulty)` returns an identical puzzle in both. This is what
makes the daily puzzle reproducible on every device, and it is enforced by a
parity test over 20 vectors.

---

## Running it

### Play it
Open `frontend/index.html`, or serve the folder:

```bash
cd frontend
python -m http.server 8000
```

### Backend (optional, PyCharm-friendly)

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Then open http://127.0.0.1:8000 — the API serves the frontend too.

### API

| Endpoint | Description |
|---|---|
| `GET /api/puzzle?difficulty=hard&seed=42` | Generate a puzzle (deterministic when `seed` is given) |
| `GET /api/daily?date=2026-11-30&difficulty=hard` | The daily puzzle |
| `GET /api/rate?grid=...` | Rate a puzzle's technique tier |
| `GET /api/hint?grid=...` | Next logical step for a position |
| `POST /api/check` | Compare a grid against a solution |
| `GET /api/techniques` | The technique ladder |

---

## Tests

```bash
# Python engine: uniqueness, difficulty bands, determinism, parity
cd backend
python -m pytest tests -q

# Cross-language parity (JS must reproduce the Python vectors exactly)
node tools/check_parity.js

# End-to-end browser test (needs playwright + Chrome)
python backend/tests/e2e_smoke.py
```

---

## Keyboard shortcuts

| Key | Action |
|---|---|
| `1`–`9` | Enter a digit |
| `Backspace` / `0` | Erase the selected cell |
| Arrow keys | Move the selection |
| `N` | Toggle pencil (notes) mode |
| `H` | Hint |
| `U` | Undo |
| `C` | Check |
| `Enter` | Next puzzle |
| `Esc` | Close any overlay |

---

## License

MIT
