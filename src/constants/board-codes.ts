/**
 * Board code groups matching the classic imageboard bracket structure
 * Each group represents boards displayed together in brackets
 */
export const BOARD_CODE_GROUPS: string[][] = [
  // Group 1: [a / b / c / d / e / f / g / gif / h / hr / k / m / o / p / r / s / t / u / v / vg / vm / vmg / vr / vrpg / vst / w / wg]
  ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'gif', 'h', 'hr', 'k', 'm', 'o', 'p', 'r', 's', 't', 'u', 'v', 'vg', 'vm', 'vmg', 'vr', 'vrpg', 'vst', 'w', 'wg'],
  // Group 2: [i / ic / oc]
  ['i', 'ic', 'oc'],
  // Group 3: [r9k / s5s / vip / q]
  ['r9k', 's5s', 'vip', 'q'],
  // Group 4: [cm / hm / lgbt / y]
  ['cm', 'hm', 'lgbt', 'y'],
  // Group 5: [3 / aco / adv / an / bant / biz / cgl / ck / co / diy / fa / fit / gd / hc / his / int / jp / lit / mlp / mu / n / news / out / po / pol / pw / qst / sci / soc / sp / tg / toy / trv / tv / vp / vt / wsg / wsr / x / xs]
  [
    '3',
    'aco',
    'adv',
    'an',
    'bant',
    'biz',
    'cgl',
    'ck',
    'co',
    'diy',
    'fa',
    'fit',
    'gd',
    'hc',
    'his',
    'int',
    'jp',
    'lit',
    'mlp',
    'mu',
    'n',
    'news',
    'out',
    'po',
    'pol',
    'pw',
    'qst',
    'sci',
    'soc',
    'sp',
    'tg',
    'toy',
    'trv',
    'tv',
    'vp',
    'vt',
    'wsg',
    'wsr',
    'x',
    'xs',
  ],
];

/**
 * Get all board codes as a flat array
 */
export const getAllBoardCodes = (): string[] => {
  return BOARD_CODE_GROUPS.flat();
};

/**
 * Saved in the boards bar's visible list when the user keeps every board, so boards published later, or bundled by
 * a later release, still count as visible. It is never a board code.
 */
export const ALL_BOARDS_VISIBLE = '*';

// Proposal slots shown until the corresponding directory has been published.
export const PROPOSED_BOARDS: Record<string, { title: string; nsfw: boolean }> = {
  aco: { title: 'Adult Cartoons', nsfw: true },
  cgl: { title: 'Cosplay & EGL', nsfw: false },
  cm: { title: 'Cute/Male', nsfw: false },
  d: { title: 'Hentai/Alternative', nsfw: true },
  e: { title: 'Ecchi', nsfw: true },
  h: { title: 'Hentai', nsfw: true },
  hc: { title: 'Hardcore', nsfw: true },
  hm: { title: 'Handsome Men', nsfw: true },
  hr: { title: 'High Resolution', nsfw: true },
  lgbt: { title: 'LGBT', nsfw: false },
  s: { title: 'Sexy Beautiful Women', nsfw: true },
  u: { title: 'Yuri', nsfw: true },
  y: { title: 'Yaoi', nsfw: true },
};
