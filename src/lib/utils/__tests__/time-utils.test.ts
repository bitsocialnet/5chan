import { describe, expect, it } from 'vitest';
import { getFormattedDate } from '../time-utils';

describe('getFormattedDate', () => {
  it('formats a timestamp in seconds', () => {
    expect(getFormattedDate(1700000000)).not.toBe('');
  });

  it('gives nothing for a timestamp past the Date range instead of throwing', () => {
    expect(getFormattedDate(8640000000001)).toBe('');
  });
});
