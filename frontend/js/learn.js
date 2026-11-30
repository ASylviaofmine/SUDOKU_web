/*
 * Learning content: technique explanations (bilingual) + drill definitions.
 * Optional by design — nothing here gates gameplay.
 */
(function (global) {
  'use strict';

  /* Each lesson: tier, bilingual title/body, worked example, drill config. */
  const LESSONS = [
    {
      tier: 1,
      id: 'naked_single',
      zh: {
        title: '唯一候选数',
        body: '一个格子如果只剩一个候选数字，那它就只能填那个数字。这是最基础、也最该先用的技巧。',
        steps: [
          '先找那些被填了很多数字的格子（同行、同列、同宫都有数字）。',
          '看这个格子还能填哪几个数字。',
          '如果只剩一个可能，直接填进去。',
          '填完后新的空格子会变得更简单，继续重复。'
        ],
        example: '例：某格所在的一行已有 1、3、4、5、7、9，同列已有 2、8，那么这一格只能是 6。'
      },
      en: {
        title: 'Naked Single',
        body: 'If a cell has only one remaining candidate, that number must go there. This is the most basic technique and the one you should always try first.',
        steps: [
          'Look for cells that are already crowded — numbers in their row, column and box.',
          'See which digits are still possible in that cell.',
          'If only one remains, enter it.',
          'Each correct entry simplifies the remaining cells. Repeat.'
        ],
        example: 'Example: a cell whose row already has 1, 3, 4, 5, 7, 9 and whose column has 2 and 8 can only be 6.'
      }
    },
    {
      tier: 2,
      id: 'hidden_single',
      zh: {
        title: '隐性唯一数',
        body: '某个数字在一行、一列或一宫里只有一个位置可以放，那它就必须放在那里。注意：这个格子本身可能有很多候选数。',
        steps: [
          '选一行（或一列、一宫），找出还没出现的数字。',
          '逐个看这个数字可以放进哪几个空格。',
          '如果只有一个格子可以放它，填进去。',
          '这比唯一候选数需要多看一步，但经常是突破口。'
        ],
        example: '例：第 4 行还缺数字 7，但整行只有 R4C2 一个空格没被填过，那 7 就在 R4C2。'
      },
      en: {
        title: 'Hidden Single',
        body: 'If a digit has only one possible home in a row, column or box, it must go there. The cell itself may look like it has many candidates.',
        steps: [
          'Pick a row, column or box and find the digit that is missing from it.',
          'Check where that digit could possibly go.',
          'If only one cell is empty enough, enter it.',
          'This takes one step more than a naked single, but it is often the breakthrough.'
        ],
        example: 'Example: row 4 is missing the digit 7, but only R4C2 is still empty in that row — so 7 goes to R4C2.'
      }
    },
    {
      tier: 3,
      id: 'pointing',
      zh: {
        title: '区块摒除',
        body: '当一个数字在某个宫里只能待在同一行时，这一行其它格子就都不能填它。反过来也成立。',
        steps: [
          '找一个宫，看看哪个数字的候选位置被限制在同一行。',
          '这一行里其它格子就可以把这个数字划掉。',
          '反过来，如果某个数字在一行里只能待在同一个宫，就把这个宫其它格子的该数字划掉。',
          '划掉候选数有时会直接暴露出新的唯一候选数。'
        ],
        example: '例：数字 5 在左上宫里只能落在第 1 行，那么第 1 行其它格子都不能填 5。'
      },
      en: {
        title: 'Pointing / Claiming',
        body: 'When a digit can only sit in one row inside a box, no other cell in that row may hold it. The same logic works in reverse.',
        steps: [
          'Look at a box and find a digit whose candidate positions all lie in one row.',
          'Cross that digit out of every other cell in that row.',
          'Reverse it: if a digit in a row can only sit in one box, cross it out of the rest of that box.',
          'Removing candidates often reveals a new naked single.'
        ],
        example: 'Example: the digit 5 can only be in row 1 within the top-left box, so no other cell in row 1 may be 5.'
      }
    },
    {
      tier: 4,
      id: 'naked_pair',
      zh: {
        title: '数对摒除',
        body: '两个格子如果都只剩同样两个候选数，那么同一单位里的其它格子都不能填这两个数字。',
        steps: [
          '在同一行、列或宫里，找出候选数完全相同的两个格子。',
          '记下这两个数字，比如 {4, 9}。',
          '这一行、列或宫里的其它格子都可以划掉 4 和 9。',
          '隐性数对是反过来的：两个数字只能放进同样的两个格子。'
        ],
        example: '例：R1C2 和 R1C7 都只可能是 {4, 9}，那第 1 行其它格子都不可能是 4 或 9。'
      },
      en: {
        title: 'Pair Elimination',
        body: 'If two cells share exactly the same two candidates, no other cell in that unit can hold either of those digits.',
        steps: [
          'Find two cells in the same row, column or box with identical candidates.',
          'Note those two digits, say {4, 9}.',
          'Cross 4 and 9 out of every other cell in that unit.',
          'The hidden pair works the other way round: two digits confined to the same two cells.'
        ],
        example: 'Example: R1C2 and R1C7 both can only be {4, 9}, so no other cell in row 1 is 4 or 9.'
      }
    },
    {
      tier: 5,
      id: 'xwing',
      zh: {
        title: 'X-Wing 矩形',
        body: '同一个数字在两行里都只能待在同一对列，或者在两列里都只能待在同一对行，形成一个矩形。矩形之外的格子就都不能填这个数字。',
        steps: [
          '找一个数字，找出哪些行里它只有两个候选位置。',
          '如果两行的候选列完全相同，就构成一个 X-Wing。',
          '这两列里的其它行就都不能填这个数字。',
          '列方向同理。'
        ],
        example: '例：数字 6 在第 2 行和第 5 行都只能放在第 3、7 列，那么第 3、7 列的其它行都不能填 6。'
      },
      en: {
        title: 'X-Wing',
        body: 'When a digit is confined to the same pair of columns in two rows — or the same pair of rows in two columns — it forms a rectangle. Every other cell in those lines is ruled out for that digit.',
        steps: [
          'Pick a digit and find the rows where it has exactly two candidate positions.',
          'If two rows share the same candidate columns, that is an X-Wing.',
          'Every other row in those two columns is ruled out for that digit.',
          'The column orientation works exactly the same way.'
        ],
        example: 'Example: the digit 6 sits in columns 3 and 7 in both row 2 and row 5, so no other row in columns 3 or 7 can hold 6.'
      }
    },
    {
      tier: 6,
      id: 'guess',
      zh: {
        title: '需要试错',
        body: '当所有单一技巧都走不通时，就需要更高级的技巧链（XY-Wing、链、唯一矩形）或直接试错。这时不用勉强——用提示功能拿一个答案，然后继续。',
        steps: [
          '先确认前面几个技巧都真的用过了，而不是漏看。',
          '把候选数填满（铅笔模式），往往能看出新线索。',
          '实在卡住就用提示，一步步来。',
          '恶魔难度本来就允许试错，慢一点没关系。'
        ],
        example: '提示功能会直接告诉你答案，不会有限制。放松一点，先看看能不能自己推导出来。'
      },
      en: {
        title: 'Guessing required',
        body: 'When no single technique works, you need advanced chains (XY-Wing, forcing chains, unique rectangles) or a well-reasoned guess. You do not have to force it — take a hint and keep going.',
        steps: [
          'Double-check that the simpler techniques really do not apply.',
          'Fill in all the pencil marks — patterns often become visible.',
          'If you are truly stuck, use the hint and move on.',
          'Devil puzzles allow guessing by design, so there is no rush.'
        ],
        example: 'The hint button always works and is unlimited. Take a breath and try to derive it yourself first.'
      }
    }
  ];

  /* Drills: practice one technique in isolation. */
  const DRILLS = [
    { tier: 1, id: 'naked_single', label: { zh: '唯一候选数', en: 'Naked Single' }, sub: { zh: '只用最基础的推理', en: 'Pure deduction' } },
    { tier: 2, id: 'hidden_single', label: { zh: '隐性唯一数', en: 'Hidden Single' }, sub: { zh: '看行看列看宫', en: 'Scan the units' } },
    { tier: 3, id: 'pointing', label: { zh: '区块摒除', en: 'Pointing' }, sub: { zh: '宫与行的配合', en: 'Box meets row' } },
    { tier: 4, id: 'naked_pair', label: { zh: '数对摒除', en: 'Pairs' }, sub: { zh: '成对出现的候选', en: 'Candidates in pairs' } },
    { tier: 5, id: 'xwing', label: { zh: 'X-Wing 矩形', en: 'X-Wing' }, sub: { zh: '高级进阶技巧', en: 'Advanced pattern' } }
  ];

  global.Learn = {
    LESSONS: LESSONS,
    DRILLS: DRILLS,
    lessonForTier: function (tier) {
      for (let i = 0; i < LESSONS.length; i++) if (LESSONS[i].tier === tier) return LESSONS[i];
      return null;
    }
  };
})(window);
