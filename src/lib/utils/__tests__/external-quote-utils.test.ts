import { describe, expect, it } from 'vitest';
import { getExternalQuoteBoardAddress, getExternalQuoteBoardLabel } from '../external-quote-utils';

const directories = [
  {
    address: 'music-posting.bso',
    title: '/mu/ - Music',
  },
  {
    address: 'random.bso',
    directoryCode: 'b',
    title: 'Random',
  },
];

describe('external quote board resolution', () => {
  it('keeps a historical same-board quote scoped to its ENS name', () => {
    const reference = {
      communityAddress: 'music-posting.eth',
      kind: 'same-board' as const,
      number: 42,
      raw: '>>42',
    };

    expect(getExternalQuoteBoardAddress(reference, directories)).toBe('music-posting.eth');
    expect(getExternalQuoteBoardLabel(reference, directories)).toBe('music-posting.eth');
  });

  it('canonicalizes an exact cross-board name through the directories list', () => {
    const reference = {
      boardIdentifier: 'music-posting.bso',
      kind: 'cross-board' as const,
      number: 77,
      raw: '>>>/music-posting.bso/77',
    };

    expect(getExternalQuoteBoardAddress(reference, directories)).toBe('music-posting.bso');
    expect(getExternalQuoteBoardLabel(reference, directories)).toBe('mu');
  });
});
