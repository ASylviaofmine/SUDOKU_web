/*
 * Sudoku Engine — pure logic, zero DOM dependencies.
 * Mirrors backend/app/sudoku/engine.py EXACTLY (same PRNG, same traversal
 * order, same tier model) so a given (seed, difficulty) yields an identical
 * puzzle in the browser and in the Python backend. This makes the daily
 * puzzle reproducible across devices and is verified by tests/test_parity.py.
 *
 * DIFFICULTY MODEL
 * ----------------
 * A puzzle's tier is the minimum technique set required to solve it without
 * guessing — order-independent and therefore stable:
 *   tier 1 naked single only | tier 2 + hidden single | tier 3 + pointing
 *   tier 4 + pair elimination | tier 5 + X-Wing | tier 6 needs guessing
 * Bands: easy 1-2 | intermediate 3 | hard 4-5 | devil 6
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Deterministic PRNG: mulberry32 (32-bit, exact in JS and Python)
   * ------------------------------------------------------------------ */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* FNV-1a over UTF-8 bytes -> 32-bit seed. Same in Python. */
  function hashSeed(str) {
    const bytes = new TextEncoder().encode(String(str));
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function shuffleInPlace(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  /* ------------------------------------------------------------------ *
   * Board geometry
   * ------------------------------------------------------------------ */
  const N = 81;
  const ROW_OF = new Uint8Array(N);
  const COL_OF = new Uint8Array(N);
  const BOX_OF = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = (i / 9) | 0;
    const c = i % 9;
    ROW_OF[i] = r;
    COL_OF[i] = c;
    BOX_OF[i] = ((r / 3) | 0) * 3 + ((c / 3) | 0);
  }

  const ROWS = [];
  for (let r = 0; r < 9; r++) {
    const u = [];
    for (let c = 0; c < 9; c++) u.push(r * 9 + c);
    ROWS.push(u);
  }
  const COLS = [];
  for (let c = 0; c < 9; c++) {
    const u = [];
    for (let r = 0; r < 9; r++) u.push(r * 9 + c);
    COLS.push(u);
  }
  const BOXES = [];
  for (let b = 0; b < 9; b++) {
    const u = [];
    const br = ((b / 3) | 0) * 3;
    const bc = (b % 3) * 3;
    for (let dr = 0; dr < 3; dr++)
      for (let dc = 0; dc < 3; dc++) u.push((br + dr) * 9 + bc + dc);
    BOXES.push(u);
  }
  const ALL_UNITS = ROWS.concat(COLS, BOXES);

  const PEERS = (function () {
    const p = [];
    for (let i = 0; i < N; i++) {
      const s = new Set();
      for (let u = 0; u < ALL_UNITS.length; u++) {
        const unit = ALL_UNITS[u];
        if (unit.indexOf(i) !== -1) for (let k = 0; k < unit.length; k++) s.add(unit[k]);
      }
      s.delete(i);
      p.push(Array.from(s));
    }
    return p;
  })();

  function popcount(x) {
    x = x - ((x >> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >> 2) & 0x33333333);
    x = (x + (x >> 4)) & 0x0f0f0f0f;
    return (x * 0x01010101) >> 24;
  }

  /* ------------------------------------------------------------------ *
   * Technique tiers
   * ------------------------------------------------------------------ */
  const TECH_NAKED_SINGLE = 1;
  const TECH_HIDDEN_SINGLE = 2;
  const TECH_POINTING = 3;
  const TECH_NAKED_PAIR = 4;
  const TECH_HIDDEN_PAIR = 4;
  const TECH_XWING = 5;
  const TECH_GUESS = 6;

  const TECHNIQUE_META = {
    1: { id: 'naked_single', zh: '唯一候选数', en: 'Naked Single' },
    2: { id: 'hidden_single', zh: '隐性唯一数', en: 'Hidden Single' },
    3: { id: 'pointing', zh: '区块摒除', en: 'Pointing / Claiming' },
    4: { id: 'naked_pair', zh: '数对摒除', en: 'Pair Elimination' },
    5: { id: 'xwing', zh: 'X-Wing 矩形', en: 'X-Wing' },
    6: { id: 'guess', zh: '需要试错', en: 'Guessing required' }
  };

  const LEVELS = {
    easy: { key: 'easy', minTech: 1, maxTech: 2, targetGivens: 42, minGivens: 38, maxGivens: 46 },
    intermediate: { key: 'intermediate', minTech: 2, maxTech: 3, targetGivens: 30, minGivens: 27, maxGivens: 34 },
    hard: { key: 'hard', minTech: 4, maxTech: 5, targetGivens: 26, minGivens: 23, maxGivens: 30 },
    devil: { key: 'devil', minTech: 6, maxTech: 6, targetGivens: 22, minGivens: 19, maxGivens: 26 }
  };

  const MAX_ATTEMPTS = 24;
  const SEED_STRIDE = 0x9e3779b9;

  /* ------------------------------------------------------------------ *
   * Core masks
   * ------------------------------------------------------------------ */
  function computeCandidates(g) {
    const rowM = new Uint16Array(9);
    const colM = new Uint16Array(9);
    const boxM = new Uint16Array(9);
    for (let i = 0; i < N; i++) {
      const d = g[i];
      if (d) {
        const bit = 1 << (d - 1);
        rowM[ROW_OF[i]] |= bit;
        colM[COL_OF[i]] |= bit;
        boxM[BOX_OF[i]] |= bit;
      }
    }
    const cands = new Uint16Array(N);
    for (let i = 0; i < N; i++) {
      if (g[i]) continue;
      const used = rowM[ROW_OF[i]] | colM[COL_OF[i]] | boxM[BOX_OF[i]];
      cands[i] = (~used) & 0x1ff;
    }
    return cands;
  }

  function candidatesFor(g, i) {
    if (g[i]) return 0;
    const rowM = new Uint16Array(9);
    const colM = new Uint16Array(9);
    const boxM = new Uint16Array(9);
    for (let k = 0; k < N; k++) {
      const d = g[k];
      if (d) {
        const bit = 1 << (d - 1);
        rowM[ROW_OF[k]] |= bit;
        colM[COL_OF[k]] |= bit;
        boxM[BOX_OF[k]] |= bit;
      }
    }
    const used = rowM[ROW_OF[i]] | colM[COL_OF[i]] | boxM[BOX_OF[i]];
    return (~used) & 0x1ff;
  }

  function digitFromMask(mask) {
    for (let d = 1; d <= 9; d++) if (mask & (1 << (d - 1))) return d;
    return 0;
  }

  function digitsOfMask(mask) {
    const out = [];
    for (let d = 1; d <= 9; d++) if (mask & (1 << (d - 1))) out.push(d);
    return out;
  }

  function combinations(items, size) {
    const out = [];
    const n = items.length;
    const idx = [];
    (function rec(start) {
      if (idx.length === size) {
        let mask = 0;
        for (let k = 0; k < idx.length; k++) mask |= 1 << (items[idx[k]] - 1);
        out.push({ mask: mask, digits: idx.map((k) => items[k]) });
        return;
      }
      for (let i = start; i < n; i++) {
        idx.push(i);
        rec(i + 1);
        idx.pop();
      }
    })(0);
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Full-grid random fill
   * ------------------------------------------------------------------ */
  function fillGrid(rng) {
    const grid = new Uint8Array(N);
    const rowM = new Uint16Array(9);
    const colM = new Uint16Array(9);
    const boxM = new Uint16Array(9);

    function fill(i) {
      if (i === N) return true;
      const r = ROW_OF[i];
      const c = COL_OF[i];
      const b = BOX_OF[i];
      const used = rowM[r] | colM[c] | boxM[b];
      const cand = [];
      for (let d = 1; d <= 9; d++) if (!(used & (1 << (d - 1)))) cand.push(d);
      shuffleInPlace(cand, rng);
      for (let k = 0; k < cand.length; k++) {
        const d = cand[k];
        const bit = 1 << (d - 1);
        grid[i] = d;
        rowM[r] |= bit;
        colM[c] |= bit;
        boxM[b] |= bit;
        if (fill(i + 1)) return true;
        rowM[r] &= ~bit & 0x1ff;
        colM[c] &= ~bit & 0x1ff;
        boxM[b] &= ~bit & 0x1ff;
        grid[i] = 0;
      }
      return false;
    }
    fill(0);
    return grid;
  }

  /* ------------------------------------------------------------------ *
   * Uniqueness
   * ------------------------------------------------------------------ */
  function countSolutions(grid, limit) {
    limit = limit || 2;
    const g = Uint8Array.from(grid);
    const rowM = new Uint16Array(9);
    const colM = new Uint16Array(9);
    const boxM = new Uint16Array(9);
    for (let i = 0; i < N; i++) {
      const d = g[i];
      if (d) {
        const bit = 1 << (d - 1);
        rowM[ROW_OF[i]] |= bit;
        colM[COL_OF[i]] |= bit;
        boxM[BOX_OF[i]] |= bit;
      }
    }
    let count = 0;

    function rec() {
      if (count >= limit) return;
      let best = -1;
      let bestMask = 0;
      let bestCount = 10;
      for (let i = 0; i < N; i++) {
        if (g[i]) continue;
        const used = rowM[ROW_OF[i]] | colM[COL_OF[i]] | boxM[BOX_OF[i]];
        const mask = (~used) & 0x1ff;
        const c = popcount(mask);
        if (c === 0) return;
        if (c < bestCount) {
          bestCount = c;
          best = i;
          bestMask = mask;
          if (c === 1) break;
        }
      }
      if (best === -1) {
        count++;
        return;
      }
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        if (!(bestMask & bit)) continue;
        g[best] = d;
        rowM[ROW_OF[best]] |= bit;
        colM[COL_OF[best]] |= bit;
        boxM[BOX_OF[best]] |= bit;
        rec();
        rowM[ROW_OF[best]] &= ~bit & 0x1ff;
        colM[COL_OF[best]] &= ~bit & 0x1ff;
        boxM[BOX_OF[best]] &= ~bit & 0x1ff;
        g[best] = 0;
        if (count >= limit) return;
      }
    }
    rec();
    return count;
  }

  function isUnique(grid) {
    return countSolutions(grid, 2) === 1;
  }

  /* ------------------------------------------------------------------ *
   * Technique finders
   * ------------------------------------------------------------------ */
  function placeDigit(g, cands, i, d) {
    g[i] = d;
    cands[i] = 0;
    const keep = ~(1 << (d - 1));
    const peers = PEERS[i];
    for (let k = 0; k < peers.length; k++) {
      const p = peers[k];
      if (!g[p]) cands[p] &= keep;
    }
  }

  function eliminateDigit(g, cands, i, d) {
    if (!g[i]) cands[i] &= ~(1 << (d - 1));
  }

  function findNakedSingle(g, cands) {
    for (let i = 0; i < N; i++) {
      if (g[i]) continue;
      const c = popcount(cands[i]);
      if (c === 1) return { cell: i, digit: digitFromMask(cands[i]) };
      if (c === 0) return { dead: true };
    }
    return null;
  }

  function unitMeta(unitIndex) {
    if (unitIndex < 9) return { unit_type: 'row', unit_id: unitIndex };
    if (unitIndex < 18) return { unit_type: 'col', unit_id: unitIndex - 9 };
    return { unit_type: 'box', unit_id: unitIndex - 18 };
  }

  function findHiddenSingle(g, cands) {
    for (let unitIndex = 0; unitIndex < ALL_UNITS.length; unitIndex++) {
      const unit = ALL_UNITS[unitIndex];
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        let spot = -1;
        let count = 0;
        for (let k = 0; k < unit.length; k++) {
          const i = unit[k];
          if (g[i]) continue;
          if (cands[i] & bit) {
            count++;
            spot = i;
          }
        }
        if (count === 1) {
          const meta = unitMeta(unitIndex);
          return {
            cell: spot,
            digit: d,
            unit_type: meta.unit_type,
            unit_id: meta.unit_id
          };
        }
      }
    }
    return null;
  }

  function findPointing(g, cands) {
    for (let b = 0; b < 9; b++) {
      const box = BOXES[b];
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        let row = -1;
        let count = 0;
        const spots = [];
        for (let k = 0; k < box.length; k++) {
          const i = box[k];
          if (g[i]) continue;
          if (cands[i] & bit) {
            count++;
            spots.push(i);
            if (row === -1) row = ROW_OF[i];
            else if (row !== ROW_OF[i]) row = -2;
          }
        }
        if (count >= 2 && row >= 0) {
          const targets = [];
          for (let k = 0; k < ROWS[row].length; k++) {
            const i = ROWS[row][k];
            if (g[i]) continue;
            if (spots.indexOf(i) === -1 && cands[i] & bit) targets.push(i);
          }
          if (targets.length) {
            return {
              targets: targets,
              digit: d,
              kind: 'pointing',
              unit_type: 'box',
              unit_id: b,
              line_type: 'row',
              line_id: row
            };
          }
        }
      }
    }
    for (let r = 0; r < 9; r++) {
      const row = ROWS[r];
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        let box = -1;
        let count = 0;
        const spots = [];
        for (let k = 0; k < row.length; k++) {
          const i = row[k];
          if (g[i]) continue;
          if (cands[i] & bit) {
            count++;
            spots.push(i);
            if (box === -1) box = BOX_OF[i];
            else if (box !== BOX_OF[i]) box = -2;
          }
        }
        if (count >= 2 && box >= 0) {
          const targets = [];
          for (let k = 0; k < BOXES[box].length; k++) {
            const i = BOXES[box][k];
            if (g[i]) continue;
            if (spots.indexOf(i) === -1 && cands[i] & bit) targets.push(i);
          }
          if (targets.length) {
            return {
              targets: targets,
              digit: d,
              kind: 'claiming',
              unit_type: 'row',
              unit_id: r,
              line_type: 'box',
              line_id: box
            };
          }
        }
      }
    }
    return null;
  }

  function findNakedPair(g, cands) {
    for (let unitIndex = 0; unitIndex < ALL_UNITS.length; unitIndex++) {
      const unit = ALL_UNITS[unitIndex];
      for (let size = 2; size <= 3; size++) {
        const groups = [];
        for (let k = 0; k < unit.length; k++) {
          const i = unit[k];
          if (g[i]) continue;
          if (popcount(cands[i]) !== size) continue;
          const mask = cands[i];
          let placed = false;
          for (let gi = 0; gi < groups.length; gi++) {
            if (groups[gi].mask === mask) {
              groups[gi].cells.push(i);
              placed = true;
              break;
            }
          }
          if (!placed) groups.push({ mask: mask, cells: [i] });
        }
        for (let gi = 0; gi < groups.length; gi++) {
          const mask = groups[gi].mask;
          const cells = groups[gi].cells;
          if (cells.length !== size) continue;
          const targets = [];
          for (let k = 0; k < unit.length; k++) {
            const i = unit[k];
            if (g[i]) continue;
            if (cells.indexOf(i) !== -1) continue;
            if (cands[i] & mask) targets.push(i);
          }
          if (targets.length) {
            const meta = unitMeta(unitIndex);
            return {
              targets: targets,
              mask: mask,
              digits: digitsOfMask(mask),
              size: size,
              kind: 'naked_pair',
              unit_type: meta.unit_type,
              unit_id: meta.unit_id
            };
          }
        }
      }
    }
    return null;
  }

  function findHiddenPair(g, cands) {
    for (let unitIndex = 0; unitIndex < ALL_UNITS.length; unitIndex++) {
      const unit = ALL_UNITS[unitIndex];
      const presentSet = new Set();
      for (let k = 0; k < unit.length; k++) {
        const i = unit[k];
        if (g[i]) continue;
        for (let d = 0; d < 9; d++) if (cands[i] & (1 << d)) presentSet.add(d + 1);
      }
      const present = Array.from(presentSet).sort(function (a, b) { return a - b; });
      if (present.length < 2) continue;
      for (let size = 2; size <= 3; size++) {
        const combos = combinations(present, size);
        for (let ci = 0; ci < combos.length; ci++) {
          const comboMask = combos[ci].mask;
          const comboDigits = combos[ci].digits;
          const spots = [];
          for (let k = 0; k < unit.length; k++) {
            const i = unit[k];
            if (g[i]) continue;
            let hit = false;
            for (let b = 0; b < comboDigits.length; b++)
              if (cands[i] & (1 << (comboDigits[b] - 1))) hit = true;
            if (hit) spots.push(i);
          }
          if (spots.length !== size) continue;
          const targets = [];
          for (let k = 0; k < spots.length; k++) {
            const i = spots[k];
            const extra = cands[i] & ~comboMask & 0x1ff;
            for (let d = 0; d < 9; d++) if (extra & (1 << d)) targets.push({ cell: i, digit: d + 1 });
          }
          if (targets.length) {
            const meta = unitMeta(unitIndex);
            return {
              targets: targets,
              digits: comboDigits.slice(),
              kind: 'hidden_pair',
              unit_type: meta.unit_type,
              unit_id: meta.unit_id
            };
          }
        }
      }
    }
    return null;
  }

  function findXWing(g, cands) {
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      const rowCols = [];
      for (let r = 0; r < 9; r++) {
        const cols = [];
        for (let c = 0; c < 9; c++) {
          const i = r * 9 + c;
          if (!g[i] && cands[i] & bit) cols.push(c);
        }
        if (cols.length === 2) rowCols.push({ row: r, cols: cols });
      }
      for (let a = 0; a < rowCols.length; a++) {
        for (let b = a + 1; b < rowCols.length; b++) {
          if (rowCols[a].cols[0] !== rowCols[b].cols[0]) continue;
          if (rowCols[a].cols[1] !== rowCols[b].cols[1]) continue;
          const targets = [];
          for (let r = 0; r < 9; r++) {
            if (r === rowCols[a].row || r === rowCols[b].row) continue;
            for (let k = 0; k < 2; k++) {
              const i = r * 9 + rowCols[a].cols[k];
              if (!g[i] && cands[i] & bit) targets.push(i);
            }
          }
          if (targets.length) {
            return { targets: targets, digit: d, kind: 'xwing', orientation: 'rows' };
          }
        }
      }
      const colRows = [];
      for (let c = 0; c < 9; c++) {
        const rows = [];
        for (let r = 0; r < 9; r++) {
          const i = r * 9 + c;
          if (!g[i] && cands[i] & bit) rows.push(r);
        }
        if (rows.length === 2) colRows.push({ col: c, rows: rows });
      }
      for (let a = 0; a < colRows.length; a++) {
        for (let b = a + 1; b < colRows.length; b++) {
          if (colRows[a].rows[0] !== colRows[b].rows[0]) continue;
          if (colRows[a].rows[1] !== colRows[b].rows[1]) continue;
          const targets = [];
          for (let c = 0; c < 9; c++) {
            if (c === colRows[a].col || c === colRows[b].col) continue;
            for (let k = 0; k < 2; k++) {
              const i = colRows[a].rows[k] * 9 + c;
              if (!g[i] && cands[i] & bit) targets.push(i);
            }
          }
          if (targets.length) {
            return { targets: targets, digit: d, kind: 'xwing', orientation: 'cols' };
          }
        }
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Tier-limited solving
   * ------------------------------------------------------------------ */
  function solveWithTier(grid, maxTech, maxSteps) {
    maxSteps = maxSteps || 2000;
    const g = Uint8Array.from(grid);
    let cands = computeCandidates(g);
    let steps = 0;

    for (;;) {
      steps++;
      if (steps > maxSteps) return { solved: false, reason: 'timeout' };
      let empty = 0;
      for (let i = 0; i < N; i++) if (!g[i]) empty++;
      if (empty === 0) return { solved: true, reason: 'solved' };

      let st = null;
      if (maxTech >= TECH_NAKED_SINGLE) {
        st = findNakedSingle(g, cands);
        if (st && st.dead) return { solved: false, reason: 'contradiction' };
        if (st) {
          placeDigit(g, cands, st.cell, st.digit);
          continue;
        }
      }
      if (maxTech >= TECH_HIDDEN_SINGLE) {
        st = findHiddenSingle(g, cands);
        if (st) {
          placeDigit(g, cands, st.cell, st.digit);
          continue;
        }
      }
      if (maxTech >= TECH_POINTING) {
        st = findPointing(g, cands);
        if (st) {
          for (let k = 0; k < st.targets.length; k++) eliminateDigit(g, cands, st.targets[k], st.digit);
          continue;
        }
      }
      if (maxTech >= TECH_NAKED_PAIR) {
        st = findNakedPair(g, cands);
        if (st) {
          for (let k = 0; k < st.targets.length; k++) {
            for (let d = 1; d <= 9; d++) if (st.mask & (1 << (d - 1))) eliminateDigit(g, cands, st.targets[k], d);
          }
          continue;
        }
        st = findHiddenPair(g, cands);
        if (st) {
          for (let k = 0; k < st.targets.length; k++) eliminateDigit(g, cands, st.targets[k].cell, st.targets[k].digit);
          continue;
        }
      }
      if (maxTech >= TECH_XWING) {
        st = findXWing(g, cands);
        if (st) {
          for (let k = 0; k < st.targets.length; k++) eliminateDigit(g, cands, st.targets[k], st.digit);
          continue;
        }
      }
      return { solved: false, reason: 'stuck' };
    }
  }

  function minTechniqueTier(grid) {
    for (let tier = 1; tier <= 5; tier++) {
      if (solveWithTier(grid, tier).solved) return tier;
    }
    return TECH_GUESS;
  }

  function rateDifficulty(grid) {
    let givens = 0;
    for (let i = 0; i < N; i++) if (grid[i]) givens++;
    return { tier: minTechniqueTier(grid), givens: givens };
  }

  /* ------------------------------------------------------------------ *
   * Generation
   * ------------------------------------------------------------------ */
  function carve(solution, rng, spec) {
    const puzzle = Uint8Array.from(solution);
    const order = [];
    for (let i = 0; i < N; i++) order.push(i);
    shuffleInPlace(order, rng);
    let givens = N;
    for (let k = 0; k < order.length; k++) {
      if (givens <= spec.targetGivens) break;
      const i = order[k];
      const keep = puzzle[i];
      puzzle[i] = 0;
      if (!isUnique(puzzle)) {
        puzzle[i] = keep;
        continue;
      }
      if (spec.maxTech < TECH_GUESS && !solveWithTier(puzzle, spec.maxTech).solved) {
        puzzle[i] = keep;
        continue;
      }
      givens--;
    }
    return { puzzle: puzzle, givens: givens };
  }

  function restoreUntil(puzzle, solution, givens, maxTech, order, limit) {
    /* Restore clues until the tier drops to maxTech or lower.
       Mutates `puzzle`. Returns {tier, givens} or null. */
    limit = limit || 40;
    let checked = 0;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      if (puzzle[i] !== 0) continue;
      puzzle[i] = solution[i];
      givens++;
      const tier = minTechniqueTier(puzzle);
      if (tier <= maxTech) return { tier: tier, givens: givens };
      puzzle[i] = 0;
      givens--;
      checked++;
      if (checked >= limit) break;
    }
    return null;
  }

  function generate(seed, difficultyKey) {
    /* Mirrors backend/app/sudoku/engine.py :: generate() exactly. */
    const spec = LEVELS[difficultyKey] || LEVELS.easy;
    let fallback = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const effSeed = (seed + attempt * SEED_STRIDE) >>> 0;
      const rng = mulberry32(effSeed);
      const solution = fillGrid(rng);

      const carved = carve(solution, rng, spec);
      const puzzle = carved.puzzle;
      let givens = carved.givens;
      let tier = minTechniqueTier(puzzle);

      const order = [];
      for (let i = 0; i < N; i++) order.push(i);
      shuffleInPlace(order, mulberry32(effSeed));

      // Too easy -> remove more cells; soften back if a removal overshoots.
      if (tier < spec.minTech) {
        for (let k = 0; k < order.length; k++) {
          if (givens <= spec.minGivens) break;
          const i = order[k];
          if (puzzle[i] === 0) continue;
          const trial = Uint8Array.from(puzzle);
          trial[i] = 0;
          if (!isUnique(trial)) continue;
          const t2 = minTechniqueTier(trial);
          if (t2 === spec.minTech) {
            puzzle.set(trial);
            givens--;
            tier = t2;
            break;
          }
          if (t2 < spec.minTech) {
            puzzle.set(trial);
            givens--;
            tier = t2;
            continue;
          }
          // Overshoot: restore clues until the tier falls back into band.
          const soft = restoreUntil(trial, solution, givens - 1, spec.maxTech, order);
          if (soft && soft.tier === spec.minTech) {
            puzzle.set(trial);
            givens = soft.givens;
            tier = soft.tier;
            break;
          }
        }
      }

      // Too hard -> restore cells until the tier drops into the band.
      if (tier > spec.maxTech) {
        const soft = restoreUntil(puzzle, solution, givens, spec.maxTech, order);
        if (soft) {
          tier = soft.tier;
          givens = soft.givens;
        }
      }

      if (
        tier >= spec.minTech &&
        tier <= spec.maxTech &&
        givens >= spec.minGivens &&
        givens <= spec.maxGivens
      ) {
        return {
          puzzle: Array.from(puzzle),
          solution: Array.from(solution),
          difficulty: spec.key,
          givens: givens,
          tier: tier,
          technique: TECHNIQUE_META[tier] ? TECHNIQUE_META[tier].id : 'unknown'
        };
      }

      if (
        !fallback ||
        Math.abs(tier - spec.minTech) < Math.abs(fallback.tier - spec.minTech)
      ) {
        fallback = { puzzle: puzzle, solution: solution, tier: tier, givens: givens };
      }
    }

    if (!fallback) {
      const rng = mulberry32(seed >>> 0);
      const solution = fillGrid(rng);
      const carved = carve(solution, rng, spec);
      fallback = {
        puzzle: carved.puzzle,
        solution: solution,
        tier: minTechniqueTier(carved.puzzle),
        givens: carved.givens
      };
    }

    return {
      puzzle: Array.from(fallback.puzzle),
      solution: Array.from(fallback.solution),
      difficulty: spec.key,
      givens: fallback.givens,
      tier: fallback.tier,
      technique: TECHNIQUE_META[fallback.tier] ? TECHNIQUE_META[fallback.tier].id : 'unknown'
    };
  }

  /* ------------------------------------------------------------------ *
   * Hints
   * ------------------------------------------------------------------ */
  function nextHint(grid) {
    const g = Uint8Array.from(grid);
    let cands = computeCandidates(g);

    let st = findNakedSingle(g, cands);
    if (st && !st.dead) {
      return {
        type: 'naked_single',
        tier: TECH_NAKED_SINGLE,
        cells: [st.cell],
        digit: st.digit,
        explanation: 'cell_only_candidate'
      };
    }
    st = findHiddenSingle(g, cands);
    if (st) {
      return {
        type: 'hidden_single',
        tier: TECH_HIDDEN_SINGLE,
        cells: [st.cell],
        digit: st.digit,
        explanation: 'unit_only_place',
        unit_type: st.unit_type,
        unit_id: st.unit_id
      };
    }
    st = findPointing(g, cands);
    if (st) {
      return {
        type: 'pointing',
        tier: TECH_POINTING,
        cells: st.targets,
        digit: st.digit,
        explanation: st.kind === 'pointing' ? 'block_excludes_row' : 'row_excludes_block',
        unit_type: st.unit_type,
        unit_id: st.unit_id,
        line_type: st.line_type,
        line_id: st.line_id
      };
    }
    st = findNakedPair(g, cands);
    if (st) {
      return {
        type: 'naked_pair',
        tier: TECH_NAKED_PAIR,
        cells: st.targets,
        digits: st.digits,
        explanation: 'pair_squeezes_rest',
        unit_type: st.unit_type,
        unit_id: st.unit_id
      };
    }
    st = findHiddenPair(g, cands);
    if (st) {
      return {
        type: 'hidden_pair',
        tier: TECH_HIDDEN_PAIR,
        cells: st.targets.map((t) => t.cell),
        digits: st.digits,
        explanation: 'digits_confined',
        unit_type: st.unit_type,
        unit_id: st.unit_id
      };
    }
    st = findXWing(g, cands);
    if (st) {
      return {
        type: 'xwing',
        tier: TECH_XWING,
        cells: st.targets,
        digit: st.digit,
        explanation: 'xwing_eliminate'
      };
    }
    return { type: 'reveal', tier: TECH_GUESS, cells: [], digit: 0, explanation: 'reveal' };
  }

  /* ------------------------------------------------------------------ *
   * Checking
   * ------------------------------------------------------------------ */
  function checkGrid(grid, solution) {
    const wrong = [];
    let filled = 0;
    let correctFilled = 0;
    let missing = 0;
    for (let i = 0; i < N; i++) {
      const v = grid[i];
      if (v) {
        filled++;
        if (v === solution[i]) correctFilled++;
        else wrong.push(i);
      } else {
        missing++;
      }
    }
    const conflicts = [];
    for (let u = 0; u < ALL_UNITS.length; u++) {
      const unit = ALL_UNITS[u];
      for (let d = 1; d <= 9; d++) {
        const spots = [];
        for (let k = 0; k < unit.length; k++) if (grid[unit[k]] === d) spots.push(unit[k]);
        if (spots.length > 1) conflicts.push({ digit: d, cells: spots, unitIndex: u });
      }
    }
    return {
      filled: filled,
      correct: correctFilled,
      wrong: wrong,
      missing: missing,
      conflicts: conflicts,
      complete: missing === 0 && wrong.length === 0,
      hasErrors: wrong.length > 0 || conflicts.length > 0
    };
  }

  const SudokuEngine = {
    mulberry32: mulberry32,
    hashSeed: hashSeed,
    fillGrid: fillGrid,
    generate: generate,
    isUnique: isUnique,
    countSolutions: countSolutions,
    rateDifficulty: rateDifficulty,
    minTechniqueTier: minTechniqueTier,
    solveWithTier: solveWithTier,
    nextHint: nextHint,
    checkGrid: checkGrid,
    candidatesFor: candidatesFor,
    computeCandidates: computeCandidates,
    LEVELS: LEVELS,
    TECHNIQUE_META: TECHNIQUE_META,
    N: N
  };

  global.SudokuEngine = SudokuEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = SudokuEngine;
})(typeof window !== 'undefined' ? window : globalThis);
