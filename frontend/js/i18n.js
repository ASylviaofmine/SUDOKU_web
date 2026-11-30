/*
 * Bilingual strings. Chinese and English.
 * Every visible string in the app lives here — no hardcoded text in the UI.
 */
(function (global) {
  'use strict';

  const STRINGS = {
    zh: {
      'menu.title': '菜单',
      'menu.difficulty': '难度',
      'menu.settings': '设置',
      'menu.learn': '学习',
      'menu.stats': '统计',
      'menu.daily': '每日一题',

      'settings.autoCheck': '填错自动标红',
      'settings.highlight': '高亮相同数字',
      'settings.notesMode': '默认铅笔模式',
      'settings.timer': '显示计时',

      'stats.solved': '已通关',
      'stats.streak': '连续',
      'stats.best': '最快',
      'stats.total': '总题数',
      'stats.reset': '清除记录',
      'stats.time': '用时',
      'stats.mistakes': '错误',
      'stats.tier': '技巧',

      'game.notes': '笔记',
      'game.erase': '擦除',
      'game.undo': '撤销',
      'game.hint': '提示',
      'game.check': '检查',
      'game.next': '下一题',
      'game.startDaily': '开始',
      'game.notesOn': '笔记模式：开',
      'game.notesOff': '笔记模式：关',
      'game.correct': '答对了！',
      'game.wrong': '有错误',
      'game.incomplete': '还没填完',
      'game.allCorrect': '目前填的都正确 ✓',
      'game.newPuzzle': '新题目',
      'game.paused': '已暂停',

      'result.win': '完成！',
      'result.stay': '留下看看',
      'result.newRecord': '新纪录！',
      'result.perfect': '完美通关',

      'hint.apply': '填入答案',
      'hint.title': '💡 提示',
      'hint.cell_only_candidate': '这一格只能填 {digit}，因为其他数字都已经被同行的数字排除了。',
      'hint.unit_only_place': '在第 {unit} {unitName}里，数字 {digit} 只有这一个位置可以放。',
      'hint.block_excludes_row': '第 {unit} {unitName}里 {digit} 只能出现在这一行，所以这一行其它格子都不能填 {digit}。',
      'hint.row_excludes_block': '第 {unit} {unitName}里 {digit} 只能出现在这一个宫，所以这个宫其它格子都不能填 {digit}。',
      'hint.pair_squeezes_rest': '这两个格子都只能填 {digits}，所以同一{unitName}的其它格子都不能填 {digits}。',
      'hint.digits_confined': '数字 {digits} 在第 {unit} {unitName}里只能放在这几个格子，所以这几个格子的其它候选数都被排除。',
      'hint.xwing_eliminate': 'X-Wing 技巧：数字 {digit} 形成矩形，所以这些格子不能填 {digit}。',
      'hint.reveal': '这一步需要更高级的技巧链。直接给你答案吧！',
      'hint.row': '行',
      'hint.col': '列',
      'hint.box': '宫',

      'learn.title': '技巧教程',
      'learn.drill': '专项训练',
      'learn.drillIntro': '选择一种技巧，练习只会用到它的题目。',
      'learn.dailyIntro': '全世界同一道题，用种子确定性生成。',
      'learn.free': '完全可选',
      'learn.freeNote': '这些内容不影响游戏进度，随时可以跳过。',
      'learn.tryIt': '试一试',
      'learn.backToGame': '返回游戏',

      'tier.1': '唯一候选数',
      'tier.2': '隐性唯一数',
      'tier.3': '区块摒除',
      'tier.4': '数对摒除',
      'tier.5': 'X-Wing 矩形',
      'tier.6': '需要试错',

      'diff.easy': '简单',
      'diff.intermediate': '中等',
      'diff.hard': '困难',
      'diff.devil': '恶魔',

      'common.close': '关闭',
      'common.ok': '好',

      'toast.newBest': '🎉 新纪录！',
      'toast.copied': '已复制',
      'toast.statsCleared': '记录已清除'
    },

    en: {
      'menu.title': 'Menu',
      'menu.difficulty': 'Difficulty',
      'menu.settings': 'Settings',
      'menu.learn': 'Learn',
      'menu.stats': 'Statistics',
      'menu.daily': 'Daily Puzzle',

      'settings.autoCheck': 'Mark mistakes red',
      'settings.highlight': 'Highlight same digits',
      'settings.notesMode': 'Pencil mode by default',
      'settings.timer': 'Show timer',

      'stats.solved': 'Solved',
      'stats.streak': 'Streak',
      'stats.best': 'Best',
      'stats.total': 'Played',
      'stats.reset': 'Clear records',
      'stats.time': 'Time',
      'stats.mistakes': 'Mistakes',
      'stats.tier': 'Technique',

      'game.notes': 'Notes',
      'game.erase': 'Erase',
      'game.undo': 'Undo',
      'game.hint': 'Hint',
      'game.check': 'Check',
      'game.next': 'Next',
      'game.startDaily': 'Start',
      'game.notesOn': 'Pencil mode: on',
      'game.notesOff': 'Pencil mode: off',
      'game.correct': 'Correct!',
      'game.wrong': 'Some wrong',
      'game.incomplete': 'Not finished yet',
      'game.allCorrect': 'Everything filled in is correct ✓',
      'game.newPuzzle': 'New puzzle',
      'game.paused': 'Paused',

      'result.win': 'Solved!',
      'result.stay': 'Stay here',
      'result.newRecord': 'New record!',
      'result.perfect': 'Flawless solve',

      'hint.apply': 'Fill it in',
      'hint.title': '💡 Hint',
      'hint.cell_only_candidate': 'This cell can only be {digit} — every other digit is already excluded by its row.',
      'hint.unit_only_place': 'In {unit} {unitName} {unit}, the digit {digit} has only one possible home.',
      'hint.block_excludes_row': 'In {unit} {unitName} {unit}, {digit} can only sit in this row, so no other cell in the row may hold {digit}.',
      'hint.row_excludes_block': 'In {unit} {unitName} {unit}, {digit} can only sit in this box, so no other cell in the box may hold {digit}.',
      'hint.pair_squeezes_rest': 'Both these cells must hold {digits}, so every other cell in the same {unitName} is ruled out for {digits}.',
      'hint.digits_confined': 'Digits {digits} in {unit} {unitName} {unit} can only occupy these cells, ruling out their other candidates.',
      'hint.xwing_eliminate': 'X-Wing: the digit {digit} forms a rectangle, so these cells cannot hold {digit}.',
      'hint.reveal': 'This step needs a more advanced technique chain. Here is the answer!',
      'hint.row': 'row',
      'hint.col': 'column',
      'hint.box': 'box',

      'learn.title': 'Technique Guide',
      'learn.drill': 'Drills',
      'learn.drillIntro': 'Pick a technique and practise puzzles that need it.',
      'learn.dailyIntro': 'The same puzzle for everyone, generated deterministically from a seed.',
      'learn.free': 'Entirely optional',
      'learn.freeNote': 'None of this affects your progress — skip it any time.',
      'learn.tryIt': 'Try it',
      'learn.backToGame': 'Back to game',

      'tier.1': 'Naked Single',
      'tier.2': 'Hidden Single',
      'tier.3': 'Pointing / Claiming',
      'tier.4': 'Pair Elimination',
      'tier.5': 'X-Wing',
      'tier.6': 'Guessing required',

      'diff.easy': 'Easy',
      'diff.intermediate': 'Intermediate',
      'diff.hard': 'Hard',
      'diff.devil': 'Devil',

      'common.close': 'Close',
      'common.ok': 'OK',

      'toast.newBest': '🎉 New record!',
      'toast.copied': 'Copied',
      'toast.statsCleared': 'Records cleared'
    }
  };

  let current = 'zh';

  function setLang(lang) {
    current = STRINGS[lang] ? lang : 'zh';
    document.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en';
    try { localStorage.setItem('sudoku.lang', current); } catch (e) { /* private mode */ }
  }

  function getLang() {
    try {
      const saved = localStorage.getItem('sudoku.lang');
      if (saved && STRINGS[saved]) return saved;
    } catch (e) { /* ignore */ }
    return navigator.language && navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }

  function t(key, vars) {
    const table = STRINGS[current] || STRINGS.zh;
    let out = table[key];
    if (out === undefined) out = STRINGS.zh[key];
    if (out === undefined) return key;
    if (vars) {
      out = out.replace(/\{(\w+)\}/g, function (m, name) {
        return vars[name] !== undefined ? String(vars[name]) : m;
      });
    }
    return out;
  }

  function applyStatic(root) {
    const scope = root || document;
    const nodes = scope.querySelectorAll('[data-i18n]');
    for (let i = 0; i < nodes.length; i++) {
      const key = nodes[i].getAttribute('data-i18n');
      nodes[i].textContent = t(key);
    }
  }

  global.I18n = {
    setLang: setLang,
    getLang: getLang,
    t: t,
    applyStatic: applyStatic,
    get current() { return current; }
  };
})(window);
