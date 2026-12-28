import { describe, expect, it } from 'vitest';
import type { ContestTally } from '@bitsocial/pubsub-voting';
import { getVotedBoards, rankDirectoryBoardsByVoteTally } from '../directory-vote-ranking';
import { TRASH_BOARD_ADDRESS, TRASH_BOARD_PUBLIC_KEY } from '../special-boards';
import { sortDirectoryBoardsByRank, type DirectoryList } from '../utils/directory-list-utils';
import { applyVotedBoards } from '../voted-boards';

const boards = [
  { address: 'manual-winner.bso', publicKey: '12D3KooWManual', score: 100, addedAt: 2 },
  { address: 'vote-winner.bso', publicKey: '12D3KooWVote', score: 1, addedAt: 1 },
  { address: 'no-votes.bso', publicKey: '12D3KooWNone', score: 50, addedAt: 3 },
];

describe('rankDirectoryBoardsByVoteTally', () => {
  it('keeps static list ranking while no live tally is available', () => {
    const ranked = rankDirectoryBoardsByVoteTally(boards, undefined);

    expect(ranked.map(({ board }) => board.address)).toEqual(['manual-winner.bso', 'no-votes.bso', 'vote-winner.bso']);
    expect(ranked.every(({ weight }) => weight === undefined)).toBe(true);
  });

  it('matches by public key and makes bigint vote weight authoritative', () => {
    const tally: ContestTally = {
      contestId: '5chan-dir-a-vote-test-1',
      ranking: [
        { community: { name: 'untrusted-alias.bso', publicKey: '12D3KooWVote' }, weight: BigInt(9), chainVerified: false, nameResolved: false },
        { community: { name: 'not-allowlisted.bso', publicKey: '12D3KooWOther' }, weight: BigInt(99), chainVerified: true, nameResolved: true },
        { community: { name: 'manual-winner.bso', publicKey: '12D3KooWManual' }, weight: BigInt(2), chainVerified: true, nameResolved: true },
      ],
    };

    const ranked = rankDirectoryBoardsByVoteTally(boards, tally);

    expect(ranked.map(({ board, weight }) => [board.address, weight?.toString()])).toEqual([
      ['not-allowlisted.bso', '99'],
      ['vote-winner.bso', '9'],
      ['manual-winner.bso', '2'],
      ['no-votes.bso', '0'],
    ]);
    expect(ranked[0]).toMatchObject({ nominated: true, board: { publicKey: '12D3KooWOther' } });
    expect(ranked[1]).toMatchObject({ chainVerified: false, nameResolved: false });
    expect(ranked[3]).toMatchObject({ chainVerified: true, weight: BigInt(0) });
  });

  it('uses the static non-score tie breakers when live weights match', () => {
    const tally: ContestTally = {
      contestId: '5chan-dir-a-vote-test-1',
      ranking: boards.map((board) => ({ community: { publicKey: board.publicKey }, weight: BigInt(1), chainVerified: true })),
    };

    expect(rankDirectoryBoardsByVoteTally(boards, tally).map(({ board }) => board.address)).toEqual(['vote-winner.bso', 'manual-winner.bso', 'no-votes.bso']);
  });

  it('appends voted boards missing from the list as nominations, hiding failed names', () => {
    const tally: ContestTally = {
      contestId: '5chan-dir-a-vote-test-1',
      ranking: [
        { community: { name: 'nominee.bso', publicKey: '12D3KooWNominee' }, weight: BigInt(3), chainVerified: true, nameResolved: undefined },
        { community: { publicKey: '12D3KooWKeyOnly' }, weight: BigInt(1), chainVerified: false },
        { community: { name: 'squatted.bso', publicKey: '12D3KooWSquat' }, weight: BigInt(5), chainVerified: true, nameResolved: false },
        { community: { name: 'zero.bso', publicKey: '12D3KooWZero' }, weight: BigInt(0), chainVerified: true, nameResolved: true },
      ],
    };

    const ranked = rankDirectoryBoardsByVoteTally(boards, tally);

    expect(ranked.filter(({ nominated }) => nominated).map(({ board }) => board.address)).toEqual(['nominee.bso', '12D3KooWKeyOnly']);
    expect(ranked.map(({ board }) => board.address)).toEqual(['nominee.bso', '12D3KooWKeyOnly', 'vote-winner.bso', 'manual-winner.bso', 'no-votes.bso']);
  });

  it('keeps listed boards in file order and nominations last when votes must not reorder', () => {
    const tally: ContestTally = {
      contestId: '5chan-dir-a-vote-test-1',
      ranking: [
        { community: { name: 'nominee.bso', publicKey: '12D3KooWNominee' }, weight: BigInt(7), chainVerified: true, nameResolved: true },
        { community: { name: 'vote-winner.bso', publicKey: '12D3KooWVote' }, weight: BigInt(9), chainVerified: true, nameResolved: true },
      ],
    };

    const ranked = rankDirectoryBoardsByVoteTally(boards, tally, { orderByVotes: false });

    expect(ranked.map(({ board, weight }) => [board.address, weight?.toString()])).toEqual([
      ['manual-winner.bso', '0'],
      ['no-votes.bso', '0'],
      ['vote-winner.bso', '9'],
      ['nominee.bso', '7'],
    ]);
  });

  it('matches a listed board without a public key by its resolved name', () => {
    const tally: ContestTally = {
      contestId: '5chan-dir-a-vote-test-1',
      ranking: [{ community: { name: 'keyless.bso', publicKey: '12D3KooWKeyless' }, weight: BigInt(4), chainVerified: true, nameResolved: true }],
    };

    const ranked = rankDirectoryBoardsByVoteTally([...boards, { address: 'keyless.bso', addedAt: 4 }], tally);

    expect(ranked[0]).toMatchObject({ board: { address: 'keyless.bso' }, weight: BigInt(4) });
    expect(ranked.some(({ nominated }) => nominated)).toBe(false);
  });

  it('keeps the published order until somebody votes', () => {
    const tally: ContestTally = { contestId: '5chan-dir-a-vote-test-1', ranking: [] };

    expect(rankDirectoryBoardsByVoteTally(boards, tally).map(({ board }) => board.address)).toEqual(['manual-winner.bso', 'no-votes.bso', 'vote-winner.bso']);
  });
});

describe('voted boards in the directory lists', () => {
  const applyVotes = (lists: DirectoryList[], tallies: Record<string, ContestTally>) => applyVotedBoards(lists, getVotedBoards(lists, tallies));
  const list = (directoryCode: string, ...entries: DirectoryList['boards']): DirectoryList => ({ directoryCode, title: `/${directoryCode}/ - Test`, boards: entries });
  const tally = (...rows: Array<[publicKey: string, weight: number, name?: string, nameResolved?: boolean]>): ContestTally => ({
    contestId: 'test',
    ranking: rows.map(([publicKey, weight, name, nameResolved = true]) => ({
      community: { publicKey, ...(name ? { name } : {}) },
      weight: BigInt(weight),
      chainVerified: true,
      ...(name ? { nameResolved } : {}),
    })),
  });
  const order = (lists: DirectoryList[], code: string) =>
    sortDirectoryBoardsByRank(lists.find((item) => item.directoryCode === code)!.boards).map(({ address }) => address);
  const biz = list('biz', { address: 'curated.bso', publicKey: 'KeyCurated', score: 1 }, { address: 'second.bso', publicKey: 'KeySecond' });
  const g = list('g', { address: 'tech.bso', publicKey: 'KeyTech' });

  it('returns the same lists while no board has a vote', () => {
    const lists = [biz, g];

    expect(applyVotes(lists, {})).toBe(lists);
    expect(applyVotes(lists, { biz: tally(['KeySecond', 0]) })).toBe(lists);
  });

  it('puts the most voted board first, ahead of the published score', () => {
    const voted = applyVotes([biz, g], { biz: tally(['KeySecond', 2], ['KeyCurated', 1]) });

    expect(order(voted, 'biz')).toEqual(['second.bso', 'curated.bso']);
    expect(voted[1]).toBe(g);
  });

  it('adds a submitted board and lets its votes win the directory', () => {
    const voted = applyVotes([biz, g], { biz: tally(['KeyNew', 3, 'new.bso'], ['KeyCurated', 1]) });

    expect(order(voted, 'biz')).toEqual(['new.bso', 'curated.bso', 'second.bso']);
    expect(voted[0].boards.find(({ address }) => address === 'new.bso')).toMatchObject({ publicKey: 'KeyNew' });
  });

  it('leaves out a submitted board whose name is not resolved to its key yet', () => {
    const lists = [biz];

    expect(applyVotes(lists, { biz: tally(['KeyNew', 3, 'curated.bso', false]) })).toBe(lists);
  });

  // The app maps each board to one directory, so a board that won two would take a route from one of them.
  it('gives a board only one directory: its published one, else the one with most votes', () => {
    const voted = applyVotes([biz, g], {
      biz: tally(['KeyTech', 9, 'tech.bso'], ['KeyNew', 2, 'new.bso']),
      g: tally(['KeyNew', 5, 'new.bso']),
    });

    expect(order(voted, 'biz')).toEqual(['curated.bso', 'second.bso']);
    expect(order(voted, 'g')).toEqual(['new.bso', 'tech.bso']);
  });

  it('keeps a submitted board where it was published since its votes were read', () => {
    const votedBoards = getVotedBoards([biz, g], { biz: tally(['KeyNew', 3, 'new.bso'], ['KeySecond', 1]) });
    const published = [biz, list('g', { address: 'tech.bso', publicKey: 'KeyTech' }, { address: 'new.bso', publicKey: 'KeyNew' })];

    const voted = applyVotedBoards(published, votedBoards);

    expect(order(voted, 'biz')).toEqual(['second.bso', 'curated.bso']);
    expect(voted[1]).toBe(published[1]);
  });

  it('drops a board the directory no longer lists once its votes are gone', () => {
    const votedBoards = getVotedBoards([biz], { biz: tally(['KeySecond', 1]) });

    expect(order(applyVotedBoards([list('biz', biz.boards[1])], votedBoards), 'biz')).toEqual(['second.bso']);
  });

  it('never lets votes put a special board in a directory', () => {
    const lists = [biz];

    expect(applyVotes(lists, { biz: tally([TRASH_BOARD_PUBLIC_KEY, 9, TRASH_BOARD_ADDRESS]) })).toBe(lists);
  });
});
