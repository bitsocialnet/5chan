import { describe, expect, it } from 'vitest';
import {
  getCommentFlagOptionsForDirectory,
  getCommentFlagPublishOptionsForDirectory,
  getCommentFlagPublishOptionsFromSelection,
  getCommentFlagRequestFromSelection,
  hasCommentFlagsForDirectory,
} from '../comment-flag-selection';

// A board's `community.challenges` as pkc-js publishes them, with the flags challenge at index 2.
const flagsChallenge = { type: 'url/iframe', description: 'Add verified flag assertions to Bitsocial comments.' };
const boardChallenges = [
  { type: 'text/plain', challenge: 'What is 2+2?' },
  { type: 'url/iframe', challenge: 'https://spamblocker.bitsocial.net/api/v1/precheck' },
  flagsChallenge,
];

describe('comment-flag-selection', () => {
  it('does not expose options for boards without flags', () => {
    expect(getCommentFlagOptionsForDirectory({ features: {}, title: '/mu/ - Music' })).toEqual([]);
  });

  it('detects flag-capable directories from directory metadata', () => {
    expect(hasCommentFlagsForDirectory({ features: {}, title: '/mu/ - Music' })).toBe(false);
    expect(hasCommentFlagsForDirectory({ features: { hasFlags: true }, title: '/pol/ - Politically Incorrect' })).toBe(true);
  });

  it('uses geographic location as the default for other flag boards', () => {
    expect(
      getCommentFlagOptionsForDirectory({
        directoryCode: 'fit',
        features: { hasFlags: true },
        title: '/fit/ - Fitness',
      }),
    ).toEqual([{ label: 'Geographic Location', value: 'country:auto' }]);
  });

  it.each([
    { directoryCode: 'bant', title: '/bant/ - International/Random' },
    { directoryCode: 'int', title: '/int/ - International' },
    { directoryCode: 'sp', title: '/sp/ - Sports' },
  ])('does not expose a flag selector on /$directoryCode/ but still publishes geographic location', ({ directoryCode, title }) => {
    expect(
      getCommentFlagOptionsForDirectory({
        directoryCode,
        features: { hasFlags: true },
        title,
      }),
    ).toEqual([]);

    expect(
      getCommentFlagPublishOptionsForDirectory(
        {
          directoryCode,
          features: { hasFlags: true },
          title,
        },
        undefined,
        boardChallenges,
      ),
    ).toEqual({
      challengeRequest: {
        challengeAnswers: { 2: 'bitsocial-flags:5chan:flag:country:auto' },
      },
      flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }],
    });
  });

  it('matches the 4chan /pol/ flag order', () => {
    const options = getCommentFlagOptionsForDirectory({
      directoryCode: 'pol',
      features: { hasFlags: true },
      title: '/pol/ - Politically Incorrect',
    });

    expect(options.slice(0, 6)).toEqual([
      { label: 'Geographic Location', value: 'country:auto' },
      { label: 'Anarcho-Capitalist', value: 'pol:AC' },
      { label: 'Anarchist', value: 'pol:AN' },
      { label: 'Black Nationalist', value: 'pol:BL' },
      { label: 'Confederate', value: 'pol:CF' },
      { label: 'Communist', value: 'pol:CM' },
    ]);
    expect(options.slice(-6)).toEqual([
      { label: 'Republican', value: 'pol:RE' },
      { label: 'Task Force Z', value: 'pol:MZ' },
      { label: 'Templar', value: 'pol:TM' },
      { label: 'Tree Hugger', value: 'pol:TR' },
      { label: 'United Nations', value: 'pol:UN' },
      { label: 'White Supremacist', value: 'pol:WP' },
    ]);
  });

  it('matches the 4chan /mlp/ flag default', () => {
    const options = getCommentFlagOptionsForDirectory({
      directoryCode: 'mlp',
      features: { hasFlags: true },
      title: '/mlp/ - Pony',
    });

    expect(options.slice(0, 4)).toEqual([
      { label: 'None', value: 'none' },
      { label: '4cc /mlp/', value: 'pony:4CC' },
      { label: 'Adagio Dazzle', value: 'pony:ADA' },
      { label: 'Anon', value: 'pony:AN' },
    ]);
  });

  it('falls back to the board title when directoryCode is blank', () => {
    const options = getCommentFlagOptionsForDirectory({
      directoryCode: ' ',
      features: { hasFlags: true },
      title: '/mlp/ - Pony',
    });

    expect(options.slice(0, 2)).toEqual([
      { label: 'None', value: 'none' },
      { label: '4cc /mlp/', value: 'pony:4CC' },
    ]);
  });

  describe('signed public flag options', () => {
    const signedChallenges = (allowedFlags: unknown, requireFlag: unknown) => [boardChallenges[0], { ...flagsChallenge, publicOptions: { allowedFlags, requireFlag } }];

    it('uses signed settings on a board absent from the directory', () => {
      const challenges = signedChallenges('country,pol,pony', 'false');
      const options = getCommentFlagOptionsForDirectory(undefined, challenges);
      expect(options.slice(0, 3)).toEqual([
        { label: 'None', value: 'none' },
        { label: 'Geographic Location', value: 'country:auto' },
        { label: 'Anarcho-Capitalist', value: 'pol:AC' },
      ]);
      expect(options.some((option) => option.value === 'pony:AJ')).toBe(true);
      expect(getCommentFlagPublishOptionsForDirectory(undefined, 'pony:AJ', challenges).flairs).toEqual([{ type: 'pony', code: 'AJ', text: 'flag:pony:AJ' }]);
    });

    it('overrides directory families and hidden geolocation defaults', () => {
      const directory = { directoryCode: 'sp', features: { hasFlags: true } };
      const challenges = signedChallenges('pony', 'false');
      const options = getCommentFlagOptionsForDirectory(directory, challenges);
      expect(options[0]).toEqual({ label: 'None', value: 'none' });
      expect(options.some((option) => option.value.startsWith('country:') || option.value.startsWith('pol:'))).toBe(false);
      expect(getCommentFlagPublishOptionsForDirectory(directory, undefined, challenges)).toEqual({ challengeRequest: undefined, flairs: undefined });
    });

    it('normalizes the allowed family list using the challenge parser conventions', () => {
      const options = getCommentFlagOptionsForDirectory(undefined, signedChallenges(' PONY, , CoUnTrY,pony ', 'true'));
      expect(options[0]?.value).toBe('country:auto');
      expect(options.filter((option) => option.value === 'pony:AJ')).toHaveLength(1);
      expect(options.some((option) => option.value.startsWith('pol:') || option.value === 'none')).toBe(false);
    });

    it('publishes the required default when no selection was made', () => {
      const challenges = signedChallenges('country', 'true');
      for (const selection of [undefined]) {
        expect(getCommentFlagPublishOptionsForDirectory(undefined, selection, challenges)).toEqual({
          challengeRequest: { challengeAnswers: { 1: 'bitsocial-flags:5chan:flag:country:auto' } },
          flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }],
        });
      }
    });

    it('keeps a stale opt-out visible and recoverable when country is the only accepted flag', () => {
      const challenges = signedChallenges('country', 'true');
      expect(getCommentFlagOptionsForDirectory(undefined, challenges, {}, 'none')).toEqual([
        { label: 'None', value: 'none', disabled: true },
        { label: 'Geographic Location', value: 'country:auto' },
      ]);
      expect(getCommentFlagPublishOptionsForDirectory(undefined, 'none', challenges).flairs).toBeUndefined();
      expect(getCommentFlagOptionsForDirectory(undefined, challenges, {}, 'country:auto')).toEqual([{ label: 'Geographic Location', value: 'country:auto' }]);
      expect(getCommentFlagPublishOptionsForDirectory(undefined, 'country:auto', challenges).flairs?.[0].type).toBe('country');
    });

    it('does not replace an explicit None or stale selection with a country flag', () => {
      const challenges = signedChallenges('country', 'true');
      for (const selection of ['none', 'pony:AJ', 'pol:AC', 'unknown']) {
        expect(getCommentFlagPublishOptionsForDirectory(undefined, selection, challenges)).toEqual({ challengeRequest: undefined, flairs: undefined });
      }
    });

    it.each([
      ['a matching role', [{ roles: ['moderator'] }], { authorRole: 'moderator', publicationType: 'post' }],
      ['an unknown role', [{ roles: ['moderator'] }], { publicationType: 'post' }],
      ['an excluded publication type', [{ publicationType: { post: true } }], { authorRole: null, publicationType: 'post' }],
      ['an indeterminate score', [{ postScore: 100 }], { authorRole: null, publicationType: 'reply' }],
    ] as const)('preserves None for %s', (_case, exclude, context) => {
      const challenges = [{ ...flagsChallenge, publicOptions: { allowedFlags: 'country', requireFlag: 'true' }, exclude }];
      expect(getCommentFlagOptionsForDirectory(undefined, challenges, context)[0]?.value).toBe('none');
      expect(getCommentFlagPublishOptionsForDirectory(undefined, 'none', challenges, context)).toEqual({ challengeRequest: undefined, flairs: undefined });
    });

    it.each([
      [[{ roles: ['moderator'] }], { authorRole: null, publicationType: 'post' }],
      [[{ publicationType: { reply: true } }], { authorRole: null, publicationType: 'post' }],
      [[{ publicationType: { commentModeration: true, communityEdit: true } }], { authorRole: 'moderator', publicationType: 'reply' }],
      [[{ roles: ['moderator'], publicationType: { reply: true } }], { authorRole: 'moderator', publicationType: 'post' }],
    ] as const)('does not offer None for a definitely inapplicable exemption', (exclude, context) => {
      const challenges = [{ ...flagsChallenge, publicOptions: { allowedFlags: 'country', requireFlag: 'true' }, exclude }];
      expect(getCommentFlagOptionsForDirectory(undefined, challenges, context)).toEqual([{ label: 'Geographic Location', value: 'country:auto' }]);
    });

    it('allows an explicit None only when the flag is optional', () => {
      const challenges = signedChallenges('country,pol', 'false');
      expect(getCommentFlagOptionsForDirectory(undefined, challenges)[0]?.value).toBe('none');
      expect(getCommentFlagPublishOptionsForDirectory(undefined, 'none', challenges)).toEqual({ challengeRequest: undefined, flairs: undefined });
      expect(getCommentFlagPublishOptionsForDirectory(undefined, 'country:auto', challenges).challengeRequest).toEqual({
        challengeAnswers: { 1: 'bitsocial-flags:5chan:flag:country:auto' },
      });
    });

    it.each([
      ['missing requireFlag', { allowedFlags: 'country' }],
      ['missing allowedFlags', { requireFlag: 'true' }],
      ['empty family list', { allowedFlags: ' , ', requireFlag: 'true' }],
      ['unknown family', { allowedFlags: 'country,unknown', requireFlag: 'true' }],
      ['non-string families', { allowedFlags: ['country'], requireFlag: 'true' }],
      ['non-string requirement', { allowedFlags: 'country', requireFlag: true }],
      ['non-canonical requirement', { allowedFlags: 'country', requireFlag: 'yes' }],
    ])('retains legacy behavior for %s', (_case, publicOptions) => {
      const directory = { directoryCode: 'mlp', features: { hasFlags: true } };
      expect(getCommentFlagOptionsForDirectory(directory, [{ ...flagsChallenge, publicOptions }])).toEqual(getCommentFlagOptionsForDirectory(directory));
    });

    it.each([
      { type: 'text/plain', description: flagsChallenge.description },
      { type: 'url/iframe', description: 'An unrelated challenge.' },
    ])('does not treat options from an unrelated challenge as flag settings', (descriptor) => {
      const challenges = [{ ...descriptor, publicOptions: { allowedFlags: 'country', requireFlag: 'true' } }];
      expect(getCommentFlagOptionsForDirectory(undefined, challenges)).toEqual([]);
      expect(getCommentFlagPublishOptionsForDirectory(undefined, 'country:auto', challenges)).toEqual({ challengeRequest: undefined, flairs: undefined });
    });

    it('does not restrict a post to the families of a reply-exempt challenge', () => {
      const challenges = [
        { ...flagsChallenge, publicOptions: { allowedFlags: 'country', requireFlag: 'true' }, exclude: [{ publicationType: { post: true } }] },
        { ...flagsChallenge, publicOptions: { allowedFlags: 'pony', requireFlag: 'true' }, exclude: [{ publicationType: { reply: true } }] },
      ];
      expect(getCommentFlagOptionsForDirectory(undefined, challenges, { publicationType: 'post' }).every((option) => option.value.startsWith('pony:'))).toBe(true);
      expect(getCommentFlagOptionsForDirectory(undefined, challenges, { publicationType: 'reply' })).toEqual([{ label: 'Geographic Location', value: 'country:auto' }]);
    });

    it('does not fall back to directory families when published policies have no shared family', () => {
      const challenges = [...signedChallenges('country', 'true'), { ...flagsChallenge, publicOptions: { allowedFlags: 'pony', requireFlag: 'true' } }];
      expect(getCommentFlagOptionsForDirectory({ directoryCode: 'pol', features: { hasFlags: true } }, challenges)).toEqual([]);
      expect(getCommentFlagPublishOptionsForDirectory(undefined, 'country:auto', challenges)).toEqual({ challengeRequest: undefined, flairs: undefined });
    });

    it('uses only families accepted by every published flags challenge', () => {
      const challenges = [...signedChallenges('country,pol', 'false'), { ...flagsChallenge, publicOptions: { allowedFlags: 'country,pony', requireFlag: 'true' } }];
      expect(getCommentFlagOptionsForDirectory(undefined, challenges)).toEqual([{ label: 'Geographic Location', value: 'country:auto' }]);
      expect(getCommentFlagPublishOptionsForDirectory(undefined, undefined, challenges).challengeRequest).toEqual({
        challengeAnswers: { 1: 'bitsocial-flags:5chan:flag:country:auto', 2: 'bitsocial-flags:5chan:flag:country:auto' },
      });
    });
  });

  it('serializes selected flags as challenge-readable flag requests', () => {
    expect(getCommentFlagRequestFromSelection('country:auto')).toEqual({
      type: 'country',
      code: 'auto',
      text: 'flag:country:auto',
    });
    expect(getCommentFlagRequestFromSelection('pol:AC')).toEqual({
      type: 'pol',
      code: 'AC',
      text: 'flag:pol:AC',
    });
    expect(getCommentFlagRequestFromSelection('pony:AJ')).toEqual({
      type: 'pony',
      code: 'AJ',
      text: 'flag:pony:AJ',
    });
    expect(getCommentFlagRequestFromSelection('none')).toBeUndefined();
  });

  it("pre-answers a geographic flag under the flags challenge's index only", () => {
    expect(getCommentFlagPublishOptionsFromSelection('country:auto', boardChallenges)).toEqual({
      challengeRequest: {
        challengeAnswers: { 2: 'bitsocial-flags:5chan:flag:country:auto' },
      },
      flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }],
    });
    expect(getCommentFlagPublishOptionsFromSelection('country:auto', [flagsChallenge])?.challengeRequest).toEqual({
      challengeAnswers: { 0: 'bitsocial-flags:5chan:flag:country:auto' },
    });
  });

  it.each([
    ['the board challenges are not loaded', undefined],
    ['the board runs no flags challenge', boardChallenges.slice(0, 2)],
    ['an iframe challenge only shares the type', [{ type: 'url/iframe', description: 'Another iframe challenge.' }]],
    ['a challenge only shares the description', [{ ...flagsChallenge, type: 'text/plain' }]],
  ])('publishes a geographic flag as flairs alone when %s', (_case, challenges) => {
    expect(getCommentFlagPublishOptionsFromSelection('country:auto', challenges)).toEqual({
      challengeRequest: undefined,
      flairs: [{ type: 'country', code: 'auto', text: 'flag:country:auto' }],
    });
  });

  it('publishes board-choice flags as regular comment flairs without a challenge request', () => {
    expect(getCommentFlagPublishOptionsFromSelection('pony:AJ', boardChallenges)).toEqual({
      challengeRequest: undefined,
      flairs: [{ type: 'pony', code: 'AJ', text: 'flag:pony:AJ' }],
    });
  });

  it('clears flag publish data when no flag is selected', () => {
    expect(getCommentFlagPublishOptionsFromSelection('none')).toEqual({
      challengeRequest: undefined,
      flairs: undefined,
    });
    expect(getCommentFlagPublishOptionsFromSelection(undefined)).toEqual({
      challengeRequest: undefined,
      flairs: undefined,
    });
  });
});
