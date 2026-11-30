/*
 * Sudoku — main app controller.
 *
 * Responsibilities:
 *  - render the 9x9 board and the number pad
 *  - manage game state (values, pencil notes, undo, mistakes, timer)
 *  - Check / Next / Hint, with unlimited hints
 *  - bilingual UI (zh/en) and dark/light theme
 *  - optional learning pages and technique drills
 */
(function () {
  'use strict';

  const E = window.SudokuEngine;
  const I18n = window.I18n;
  const Learn = window.Learn;

  const STORE_KEY = 'sudoku.state.v1';
  const STATS_KEY = 'sudoku.stats.v1';
  const SETTINGS_KEY = 'sudoku.settings.v1';

  const $ = function (id) { return document.getElementById(id); };

  /* =================================================================== *
   * State
   * =================================================================== */
  const state = {
    puzzle: [],
    solution: [],
    values: [],          // 0 = empty
    notes: [],           // array of Set<number>
    givens: [],          // bool per cell
    selected: -1,
    difficulty: 'easy',
    notesMode: false,
    mistakes: 0,
    startedAt: 0,
    elapsed: 0,
    timerId: null,
    running: false,
    finished: false,
    seed: 0,
    tier: 1,
    drillTier: null,     // when set, only that technique is expected
    history: [],
    wrongCells: [],
    hintCells: []
  };

  const settings = {
    autoCheck: true,
    highlight: true,
    notesMode: false,
    timer: true
  };

  let stats = { solved: 0, streak: 0, best: {}, total: 0, byDifficulty: {} };

  /* =================================================================== *
   * Persistence
   * =================================================================== */
  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) Object.assign(settings, JSON.parse(raw));
    } catch (e) { /* ignore */ }
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }
  function loadStats() {
    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (raw) Object.assign(stats, JSON.parse(raw));
    } catch (e) { /* ignore */ }
    if (!stats.byDifficulty) stats.byDifficulty = {};
    if (!stats.best) stats.best = {};
  }
  function saveStats() {
    try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch (e) { /* ignore */ }
  }
  function saveGame() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        puzzle: state.puzzle,
        solution: state.solution,
        values: state.values,
        notes: state.notes.map(function (s) { return Array.from(s); }),
        difficulty: state.difficulty,
        mistakes: state.mistakes,
        elapsed: state.elapsed,
        seed: state.seed,
        tier: state.tier,
        drillTier: state.drillTier,
        running: state.running,
        startedAt: state.startedAt
      }));
    } catch (e) { /* ignore */ }
  }
  function clearSavedGame() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
  }

  /* =================================================================== *
   * Toast
   * =================================================================== */
  let toastTimer = null;
  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 1900);
  }

  /* =================================================================== *
   * Board rendering
   * =================================================================== */
  function buildBoard() {
    const board = $('board');
    board.innerHTML = '';
    for (let i = 0; i < 81; i++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('role', 'gridcell');
      cell.dataset.index = String(i);
      const r = Math.floor(i / 9);
      const c = i % 9;
      if (c === 2) cell.classList.add('c3');
      if (r === 2) cell.classList.add('b3');
      cell.addEventListener('click', onCellClick);
      board.appendChild(cell);
    }
  }

  function buildPad() {
    const pad = $('pad-numbers');
    pad.innerHTML = '';
    for (let d = 1; d <= 9; d++) {
      const btn = document.createElement('button');
      btn.className = 'num-btn';
      btn.textContent = String(d);
      btn.dataset.digit = String(d);
      btn.addEventListener('click', onNumberClick);
      pad.appendChild(btn);
    }
  }

  function renderBoard() {
    const cells = $('board').children;
    const sel = state.selected;
    const selValue = sel >= 0 ? state.values[sel] : 0;

    // Digits already fully placed -> dim the button
    const counts = countDigits();

    for (let i = 0; i < 81; i++) {
      const cell = cells[i];
      const v = state.values[i];
      cell.textContent = '';
      cell.className = 'cell';
      if (i % 9 === 2) cell.classList.add('c3');
      if (Math.floor(i / 9) === 2) cell.classList.add('b3');

      if (state.givens[i]) {
        cell.classList.add('given');
        cell.textContent = String(v);
      } else if (v) {
        cell.textContent = String(v);
        if (state.wrongCells.indexOf(i) !== -1) cell.classList.add('error');
      } else if (state.notes[i] && state.notes[i].size) {
        const wrap = document.createElement('div');
        wrap.className = 'notes';
        for (let d = 1; d <= 9; d++) {
          const s = document.createElement('span');
          s.textContent = state.notes[i].has(d) ? String(d) : '';
          wrap.appendChild(s);
        }
        cell.appendChild(wrap);
      }

      if (sel >= 0) {
        if (i === sel) cell.classList.add('selected');
        else if (settings.highlight && selValue) {
          if (state.values[i] === selValue) cell.classList.add('same');
          else if (isPeer(sel, i)) cell.classList.add('peer');
        }
      }
      if (state.hintCells.indexOf(i) !== -1) cell.classList.add('hint-target');
    }

    // pad button dimming
    const nums = $('pad-numbers').children;
    for (let d = 1; d <= 9; d++) {
      const btn = nums[d - 1];
      if (counts[d] === 9) btn.classList.add('done');
      else btn.classList.remove('done');
    }

    $('btn-notes').classList.toggle('active', state.notesMode);
    $('mistakes').hidden = state.mistakes === 0;
    $('mistakes').textContent = state.mistakes > 0 ? '✕ ' + state.mistakes : '';
  }

  function isPeer(a, b) {
    const ra = Math.floor(a / 9), ca = a % 9;
    const rb = Math.floor(b / 9), cb = b % 9;
    return ra === rb || ca === cb ||
      (Math.floor(ra / 3) === Math.floor(rb / 3) && Math.floor(ca / 3) === Math.floor(cb / 3));
  }

  function countDigits() {
    const counts = {};
    for (let d = 0; d <= 9; d++) counts[d] = 0;
    for (let i = 0; i < 81; i++) if (state.values[i]) counts[state.values[i]]++;
    return counts;
  }

  /* =================================================================== *
   * Game flow
   * =================================================================== */
  function newGame(difficulty, options) {
    options = options || {};
    const seed = options.seed !== undefined
      ? options.seed
      : (E.hashSeed(String(Date.now()) + ':' + Math.random() + ':' + difficulty));

    const res = E.generate(seed, difficulty);
    startGame(res, { seed: seed, drillTier: options.drillTier });
  }

  /* Begin playing an already-generated puzzle. */
  function startGame(res, options) {
    options = options || {};
    const seed = options.seed !== undefined ? options.seed : 0;

    state.puzzle = res.puzzle;
    state.solution = res.solution;
    state.difficulty = res.difficulty;
    state.tier = res.tier;
    state.drillTier = options.drillTier !== undefined ? options.drillTier : null;
    state.seed = seed;

    state.values = state.puzzle.slice();
    state.givens = state.puzzle.map(function (v) { return v !== 0; });
    state.notes = [];
    for (let i = 0; i < 81; i++) state.notes.push(new Set());
    state.selected = -1;
    state.mistakes = 0;
    state.wrongCells = [];
    state.hintCells = [];
    state.history = [];
    state.finished = false;
    state.elapsed = 0;
    state.startedAt = Date.now();
    state.running = true;

    if (settings.notesMode) state.notesMode = true;

    startTimer();
    renderBoard();
    updateStatus();
    updateDiffButtons();
    saveGame();
  }

  function startTimer() {
    stopTimer();
    if (!settings.timer) return;
    state.timerId = setInterval(function () {
      if (!state.running) return;
      state.elapsed = Date.now() - state.startedAt;
      renderTimer();
    }, 1000);
  }
  function stopTimer() {
    if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
  }
  function renderTimer() {
    const el = $('timer');
    el.hidden = !settings.timer;
    if (settings.timer) el.textContent = formatTime(state.elapsed);
  }

  function formatTime(ms) {
    const total = Math.floor(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function updateStatus() {
    const diffKey = 'diff.' + state.difficulty;
    $('pill-difficulty').textContent = I18n.t(diffKey);
    $('pill-tier').textContent = 'tier ' + state.tier;
    renderTimer();
  }

  function updateDiffButtons() {
    const btns = document.querySelectorAll('.diff-btn');
    for (let i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].dataset.difficulty === state.difficulty);
    }
  }

  /* =================================================================== *
   * Interaction
   * =================================================================== */
  function onCellClick(e) {
    const idx = Number(e.currentTarget.dataset.index);
    selectCell(idx);
  }

  function selectCell(idx) {
    state.selected = idx;
    renderBoard();
  }

  function onNumberClick(e) {
    const d = Number(e.currentTarget.dataset.digit);
    inputDigit(d);
  }

  function inputDigit(d) {
    if (state.finished) return;
    if (state.selected < 0) {
      toast(I18n.t('game.selectFirst') || '先选一个格子');
      return;
    }
    const i = state.selected;
    if (state.givens[i]) return;

    if (state.notesMode) {
      // pencil mode: toggle the note
      const set = state.notes[i];
      if (set.has(d)) set.delete(d); else set.add(d);
      state.values[i] = 0;
      state.history.push({ type: 'note', index: i, digit: d });
      trimHistory();
      renderBoard();
      saveGame();
      return;
    }

    if (state.values[i] === d) {
      // tapping the same digit clears it
      state.history.push({ type: 'value', index: i, prev: state.values[i], prevNotes: Array.from(state.notes[i]) });
      state.values[i] = 0;
      state.notes[i].clear();
      removeWrong(i);
      renderBoard();
      saveGame();
      return;
    }

    state.history.push({
      type: 'value',
      index: i,
      prev: state.values[i],
      prevNotes: Array.from(state.notes[i])
    });
    state.values[i] = d;
    state.notes[i].clear();
    trimHistory();

    // conflict / correctness feedback
    if (settings.autoCheck) {
      const conflict = hasConflict(i);
      if (conflict) {
        state.mistakes++;
        markWrong(i);
      } else {
        removeWrong(i);
      }
    }

    renderBoard();
    checkComplete();
    saveGame();
  }

  function hasConflict(i) {
    const v = state.values[i];
    if (!v) return false;
    const r = Math.floor(i / 9), c = i % 9;
    const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
    for (let k = 0; k < 9; k++) {
      if (k !== c && state.values[r * 9 + k] === v) return true;
      if (k !== r && state.values[k * 9 + c] === v) return true;
      const bIdx = (br + Math.floor(k / 3)) * 9 + bc + (k % 3);
      if (bIdx !== i && state.values[bIdx] === v) return true;
    }
    return false;
  }

  function markWrong(i) {
    if (state.wrongCells.indexOf(i) === -1) state.wrongCells.push(i);
  }
  function removeWrong(i) {
    const at = state.wrongCells.indexOf(i);
    if (at !== -1) state.wrongCells.splice(at, 1);
  }

  function trimHistory() {
    if (state.history.length > 120) state.history.shift();
  }

  function undo() {
    const last = state.history.pop();
    if (!last) return;
    if (last.type === 'value') {
      state.values[last.index] = last.prev;
      state.notes[last.index] = new Set(last.prevNotes || []);
      removeWrong(last.index);
    } else if (last.type === 'note') {
      const set = state.notes[last.index];
      if (set.has(last.digit)) set.delete(last.digit); else set.add(last.digit);
    }
    state.finished = false;
    renderBoard();
    saveGame();
  }

  function eraseSelected() {
    if (state.selected < 0) return;
    const i = state.selected;
    if (state.givens[i]) return;
    if (!state.values[i] && !state.notes[i].size) return;
    state.history.push({
      type: 'value', index: i,
      prev: state.values[i],
      prevNotes: Array.from(state.notes[i])
    });
    state.values[i] = 0;
    state.notes[i].clear();
    removeWrong(i);
    renderBoard();
    saveGame();
  }

  function toggleNotes() {
    state.notesMode = !state.notesMode;
    renderBoard();
    toast(I18n.t(state.notesMode ? 'game.notesOn' : 'game.notesOff'));
  }

  /* =================================================================== *
   * Check
   * =================================================================== */
  function doCheck() {
    const result = E.checkGrid(state.values, state.solution);
    state.wrongCells = result.wrong.slice();

    if (result.complete) {
      finishGame();
      return;
    }
    if (result.missing > 0 && result.wrong.length === 0 && result.conflicts.length === 0) {
      toast(I18n.t('game.allCorrect') + ' · ' + result.missing + ' left');
    } else if (result.wrong.length > 0) {
      toast(I18n.t('game.wrong') + ': ' + result.wrong.length);
    } else {
      toast(I18n.t('game.incomplete'));
    }
    renderBoard();
  }

  /* =================================================================== *
   * Hint (unlimited)
   * =================================================================== */
  let pendingHint = null;

  function doHint() {
    if (state.finished) return;
    const hint = E.nextHint(state.values);

    if (hint.type === 'reveal') {
      // No single technique applies — reveal a cell from the solution.
      let target = -1;
      for (let i = 0; i < 81; i++) {
        if (!state.givens[i] && state.values[i] !== state.solution[i]) { target = i; break; }
      }
      if (target === -1) target = -1;
      pendingHint = { type: 'reveal', cell: target, digit: state.solution[target] };
      $('hint-text').textContent = I18n.t('hint.reveal');
      $('btn-hint-apply').hidden = false;
      $('modal-hint').hidden = false;
      return;
    }

    pendingHint = hint;
    state.hintCells = hint.cells.slice();
    renderBoard();

    const vars = {
      digit: hint.digit !== undefined ? hint.digit : (hint.digits || []).join(', '),
      digits: (hint.digits || []).join(', '),
      unit: hint.unit_id !== undefined ? (hint.unit_id + 1) : '',
      unitName: I18n.t('hint.' + (hint.unit_type || 'row')),
      line: hint.line_id !== undefined ? (hint.line_id + 1) : ''
    };
    let text = I18n.t('hint.' + hint.explanation, vars);
    const meta = E.TECHNIQUE_META[hint.tier];
    if (meta) {
      const name = I18n.current === 'zh' ? meta.zh : meta.en;
      text = name + ' — ' + text;
    }
    $('hint-text').textContent = text;
    $('btn-hint-apply').hidden = false;
    $('modal-hint').hidden = false;
  }

  function applyHint() {
    if (!pendingHint) return;
    const h = pendingHint;
    if (h.type === 'reveal') {
      if (h.cell >= 0) {
        state.values[h.cell] = h.digit;
        state.givens[h.cell] = true;
        state.notes[h.cell].clear();
        removeWrong(h.cell);
      }
    } else if (h.cells && h.cells.length && h.digit) {
      const cell = h.cells[0];
      state.values[cell] = h.digit;
      state.notes[cell].clear();
      removeWrong(cell);
    } else if (h.cells && h.cells.length && h.digits) {
      // elimination hint — remove the impossible digits
      for (let k = 0; k < h.cells.length; k++) {
        for (let d = 0; d < h.digits.length; d++) state.notes[h.cells[k]].delete(h.digits[d]);
      }
    }
    pendingHint = null;
    state.hintCells = [];
    $('modal-hint').hidden = true;
    renderBoard();
    checkComplete();
    saveGame();
  }

  /* =================================================================== *
   * Completion
   * =================================================================== */
  function checkComplete() {
    const result = E.checkGrid(state.values, state.solution);
    if (result.complete) finishGame();
  }

  function finishGame() {
    if (state.finished) return;
    state.finished = true;
    state.running = false;
    stopTimer();
    state.elapsed = Date.now() - state.startedAt;

    stats.total++;
    stats.solved++;
    stats.streak++;
    const prevBest = stats.best[state.difficulty];
    const isRecord = !prevBest || state.elapsed < prevBest;
    if (isRecord) stats.best[state.difficulty] = state.elapsed;
    stats.byDifficulty[state.difficulty] = (stats.byDifficulty[state.difficulty] || 0) + 1;
    saveStats();
    clearSavedGame();
    updateStats();

    $('result-emoji').textContent = state.mistakes === 0 ? '🏆' : '🎉';
    $('result-title').textContent = I18n.t('result.win');
    let sub = I18n.t('diff.' + state.difficulty) + ' · ' + I18n.t('tier.' + state.tier);
    if (isRecord) sub += ' · ' + I18n.t('result.newRecord');
    if (state.mistakes === 0) sub += ' · ' + I18n.t('result.perfect');
    $('result-sub').textContent = sub;
    $('result-time').textContent = formatTime(state.elapsed);
    $('result-mistakes').textContent = String(state.mistakes);
    $('result-tier').textContent = String(state.tier);
    $('modal-result').hidden = false;
  }

  function updateStats() {
    $('stat-solved').textContent = String(stats.solved);
    $('stat-streak').textContent = String(stats.streak);
    $('stat-total').textContent = String(stats.total);
    const best = stats.best[state.difficulty];
    $('stat-best').textContent = best ? formatTime(best) : '--';
  }

  /* =================================================================== *
   * Daily puzzle
   * =================================================================== */
  function todayString() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function dailySeed(difficulty) {
    return E.hashSeed('daily:' + todayString() + ':' + difficulty);
  }

  function renderDaily() {
    $('daily-date').textContent = todayString();
    const box = $('daily-diff');
    box.innerHTML = '';
    ['easy', 'intermediate', 'hard', 'devil'].forEach(function (d) {
      const b = document.createElement('button');
      b.textContent = I18n.t('diff.' + d);
      b.dataset.diff = d;
      b.classList.toggle('active', d === state.difficulty);
      b.addEventListener('click', function () {
        state.difficulty = d;
        renderDaily();
        updateDiffButtons();
      });
      box.appendChild(b);
    });
  }

  /* =================================================================== *
   * Learning pages
   * =================================================================== */
  function renderLearn() {
    const body = $('learn-body');
    body.innerHTML = '';

    const note = document.createElement('p');
    note.className = 'page-intro';
    note.textContent = I18n.t('learn.free') + ' · ' + I18n.t('learn.freeNote');
    body.appendChild(note);

    Learn.LESSONS.forEach(function (lesson) {
      const lang = I18n.current;
      const data = lesson[lang];
      const card = document.createElement('div');
      card.className = 'lesson-card';

      const h3 = document.createElement('h3');
      const tier = document.createElement('span');
      tier.className = 'lesson-tier';
      tier.textContent = 'T' + lesson.tier;
      h3.appendChild(document.createTextNode(data.title));
      h3.appendChild(tier);
      card.appendChild(h3);

      const en = document.createElement('p');
      en.className = 'lesson-en';
      en.textContent = data.en;
      card.appendChild(en);

      const bodyP = document.createElement('p');
      bodyP.textContent = data.body;
      card.appendChild(bodyP);

      const ol = document.createElement('ol');
      data.steps.forEach(function (s) {
        const li = document.createElement('li');
        li.textContent = s;
        ol.appendChild(li);
      });
      card.appendChild(ol);

      const ex = document.createElement('div');
      ex.className = 'lesson-example';
      ex.textContent = data.example;
      card.appendChild(ex);

      body.appendChild(card);
    });
  }

  function renderDrills() {
    const list = $('drill-list');
    list.innerHTML = '';
    Learn.DRILLS.forEach(function (drill) {
      const lang = I18n.current;
      const card = document.createElement('button');
      card.className = 'drill-card';
      const h4 = document.createElement('h4');
      h4.textContent = drill.label[lang];
      const sub = document.createElement('span');
      sub.textContent = drill.sub[lang];
      card.appendChild(h4);
      card.appendChild(sub);
      card.addEventListener('click', function () {
        // A drill plays a puzzle whose required tier is exactly this
        // technique. Try a few seeds until the engine lands on it.
        const base = Date.now();
        let seed = E.hashSeed('drill:' + drill.tier + ':' + base);
        let res = E.generate(seed, drillTierToDifficulty(drill.tier));
        for (let attempt = 1; attempt < 24 && res.tier !== drill.tier; attempt++) {
          seed = E.hashSeed('drill:' + drill.tier + ':' + base + ':' + attempt);
          res = E.generate(seed, drillTierToDifficulty(drill.tier));
        }
        startGame(res, { seed: seed, drillTier: drill.tier });
        closePages();
      });
      list.appendChild(card);
    });
  }

  function drillTierToDifficulty(tier) {
    if (tier <= 2) return 'easy';
    if (tier === 3) return 'intermediate';
    if (tier <= 5) return 'hard';
    return 'devil';
  }

  /* =================================================================== *
   * Pages / drawer
   * =================================================================== */
  function openDrawer() {
    $('drawer').classList.add('open');
    $('drawer-backdrop').classList.add('open');
    updateStats();
  }
  function closeDrawer() {
    $('drawer').classList.remove('open');
    $('drawer-backdrop').classList.remove('open');
  }
  function openPage(id) {
    closeDrawer();
    ['page-learn', 'page-drill', 'page-daily'].forEach(function (p) {
      $(p).hidden = (p !== id);
    });
    if (id === 'page-learn') renderLearn();
    if (id === 'page-drill') renderDrills();
    if (id === 'page-daily') renderDaily();
  }
  function closePages() {
    ['page-learn', 'page-drill', 'page-daily'].forEach(function (p) { $(p).hidden = true; });
  }

  /* =================================================================== *
   * Language / theme
   * =================================================================== */
  function applyLanguage() {
    I18n.applyStatic(document);
    $('btn-lang').textContent = I18n.current === 'zh' ? 'EN' : '中';
    updateStatus();
    updateDiffButtons();
    updateStats();
    if (!$('page-learn').hidden) renderLearn();
    if (!$('page-drill').hidden) renderDrills();
    if (!$('page-daily').hidden) renderDaily();
    document.querySelectorAll('.diff-btn').forEach(function (btn) {
      const key = btn.dataset.difficulty;
      btn.querySelector('.diff-name').textContent = I18n.t('diff.' + key);
      btn.querySelector('.diff-meta').textContent =
        { easy: 'Easy', intermediate: 'Intermediate', hard: 'Hard', devil: 'Devil' }[key];
      btn.querySelector('.diff-tier').textContent = I18n.t('tier.' + ({
        easy: 1, intermediate: 2, hard: 4, devil: 6
      })[key]);
    });
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('sudoku.theme', next); } catch (e) { /* ignore */ }
  }

  /* =================================================================== *
   * Keyboard support
   * =================================================================== */
  function onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key;

    // Escape closes whatever overlay is open.
    if (key === 'Escape') {
      if (!$('modal-result').hidden) { $('modal-result').hidden = true; return; }
      if (!$('modal-hint').hidden) { $('modal-hint').hidden = true; state.hintCells = []; renderBoard(); return; }
      if ($('drawer').classList.contains('open')) { closeDrawer(); return; }
      closePages();
      return;
    }

    if (key >= '1' && key <= '9') {
      inputDigit(Number(key));
      e.preventDefault();
      return;
    }
    if (key === 'Backspace' || key === 'Delete' || key === '0') {
      eraseSelected();
      e.preventDefault();
      return;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
      moveSelection(key);
      e.preventDefault();
      return;
    }
    const k = key.toLowerCase();
    if (k === 'n') { toggleNotes(); e.preventDefault(); }
    else if (k === 'h') { doHint(); e.preventDefault(); }
    else if (k === 'u') { undo(); e.preventDefault(); }
    else if (k === 'c') { doCheck(); e.preventDefault(); }
    else if (k === 'enter') { nextPuzzle(); e.preventDefault(); }
  }

  function moveSelection(key) {
    let i = state.selected < 0 ? 0 : state.selected;
    let r = Math.floor(i / 9), c = i % 9;
    if (key === 'ArrowUp') r = (r + 8) % 9;
    else if (key === 'ArrowDown') r = (r + 1) % 9;
    else if (key === 'ArrowLeft') c = (c + 8) % 9;
    else if (key === 'ArrowRight') c = (c + 1) % 9;
    selectCell(r * 9 + c);
  }

  /* =================================================================== *
   * Next puzzle
   * =================================================================== */
  function nextPuzzle() {
    $('modal-result').hidden = true;
    closePages();
    newGame(state.difficulty, { drillTier: state.drillTier });
  }

  /* =================================================================== *
   * Restore a saved game
   * =================================================================== */
  function tryRestore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !data.puzzle || data.puzzle.length !== 81) return false;
      state.puzzle = data.puzzle;
      state.solution = data.solution;
      state.values = data.values;
      state.givens = state.puzzle.map(function (v) { return v !== 0; });
      state.notes = (data.notes || []).map(function (a) { return new Set(a || []); });
      while (state.notes.length < 81) state.notes.push(new Set());
      state.difficulty = data.difficulty || 'easy';
      state.mistakes = data.mistakes || 0;
      state.elapsed = data.elapsed || 0;
      state.seed = data.seed;
      state.tier = data.tier || 1;
      state.drillTier = data.drillTier || null;
      state.selected = -1;
      state.wrongCells = [];
      state.hintCells = [];
      state.history = [];
      state.finished = false;
      state.startedAt = Date.now() - state.elapsed;
      state.running = true;
      startTimer();
      renderBoard();
      updateStatus();
      updateDiffButtons();
      // A restored board may already be complete (e.g. the player solved it
      // and the page reloaded before the dialog was dismissed).
      if (E.checkGrid(state.values, state.solution).complete) {
        state.finished = true;
        state.running = false;
        stopTimer();
        finishGame();
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  /* =================================================================== *
   * Init
   * =================================================================== */
  function init() {
    loadSettings();
    loadStats();
    I18n.setLang(I18n.getLang());

    try {
      const theme = localStorage.getItem('sudoku.theme');
      document.documentElement.setAttribute('data-theme', theme || 'dark');
    } catch (e) {
      document.documentElement.setAttribute('data-theme', 'dark');
    }

    buildBoard();
    buildPad();
    applyLanguage();

    // Settings UI
    $('opt-autoCheck').checked = settings.autoCheck;
    $('opt-highlight').checked = settings.highlight;
    $('opt-notesMode').checked = settings.notesMode;
    $('opt-timer').checked = settings.timer;
    if (settings.notesMode) state.notesMode = true;

    $('opt-autoCheck').addEventListener('change', function () {
      settings.autoCheck = this.checked; saveSettings();
      if (!settings.autoCheck) { state.wrongCells = []; renderBoard(); }
    });
    $('opt-highlight').addEventListener('change', function () {
      settings.highlight = this.checked; saveSettings(); renderBoard();
    });
    $('opt-notesMode').addEventListener('change', function () {
      settings.notesMode = this.checked; saveSettings();
      state.notesMode = settings.notesMode; renderBoard();
    });
    $('opt-timer').addEventListener('change', function () {
      settings.timer = this.checked; saveSettings();
      if (settings.timer) startTimer(); else stopTimer();
      renderTimer();
    });

    // Buttons
    $('btn-menu').addEventListener('click', openDrawer);
    $('btn-close-drawer').addEventListener('click', closeDrawer);
    $('drawer-backdrop').addEventListener('click', closeDrawer);
    $('btn-theme').addEventListener('click', toggleTheme);
    $('btn-lang').addEventListener('click', function () {
      I18n.setLang(I18n.current === 'zh' ? 'en' : 'zh');
      applyLanguage();
    });

    document.querySelectorAll('.diff-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.difficulty = btn.dataset.difficulty;
        closeDrawer();
        updateDiffButtons();
        newGame(state.difficulty);
      });
    });

    $('btn-notes').addEventListener('click', toggleNotes);
    $('btn-erase').addEventListener('click', eraseSelected);
    $('btn-undo').addEventListener('click', undo);
    $('btn-hint').addEventListener('click', doHint);
    $('btn-check').addEventListener('click', doCheck);
    $('btn-next').addEventListener('click', nextPuzzle);

    $('btn-hint-close').addEventListener('click', function () {
      $('modal-hint').hidden = true;
      state.hintCells = [];
      renderBoard();
    });
    $('btn-hint-apply').addEventListener('click', applyHint);

    $('btn-result-next').addEventListener('click', nextPuzzle);
    $('btn-result-close').addEventListener('click', function () {
      $('modal-result').hidden = true;
    });

    $('btn-learn').addEventListener('click', function () { openPage('page-learn'); });
    $('btn-drill').addEventListener('click', function () { openPage('page-drill'); });
    $('btn-daily').addEventListener('click', function () { openPage('page-daily'); });
    $('btn-learn-back').addEventListener('click', closePages);
    $('btn-drill-back').addEventListener('click', closePages);
    $('btn-daily-back').addEventListener('click', closePages);
    $('btn-daily-start').addEventListener('click', function () {
      const seed = dailySeed(state.difficulty);
      newGame(state.difficulty, { seed: seed });
      closePages();
    });

    $('btn-reset-stats').addEventListener('click', function () {
      stats = { solved: 0, streak: 0, best: {}, total: 0, byDifficulty: {} };
      saveStats();
      updateStats();
      toast(I18n.t('toast.statsCleared'));
    });

    document.addEventListener('keydown', onKeyDown);

    // Restore an interrupted game, otherwise start fresh.
    if (!tryRestore()) {
      newGame(state.difficulty);
    }
    updateStats();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
