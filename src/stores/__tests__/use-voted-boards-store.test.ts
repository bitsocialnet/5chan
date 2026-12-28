import { beforeEach, describe, expect, it, vi } from 'vitest';

const load = async (state: unknown) => {
  localStorage.setItem('voted-boards', typeof state === 'string' ? state : JSON.stringify({ state, version: 0 }));
  vi.resetModules();
  return (await import('../use-voted-boards-store')).default.getState();
};

describe('useVotedBoardsStore', () => {
  beforeEach(() => localStorage.clear());

  it('restores the saved order', async () => {
    const votedBoards = { biz: [{ address: 'voted.bso', publicKey: 'KeyVoted' }] };

    expect(await load({ votedBoards })).toEqual({ votedBoards });
  });

  // Every page reads this order while it renders, so a damaged one must not reach it.
  it.each([
    null,
    {},
    { votedBoards: null },
    { votedBoards: { biz: {} } },
    { votedBoards: { biz: [null] } },
    { votedBoards: { biz: [{ publicKey: 'Key' }] } },
    'not json',
  ])('starts empty from a damaged saved order: %j', async (state) => {
    expect(await load(state)).toEqual({ votedBoards: {} });
  });
});
