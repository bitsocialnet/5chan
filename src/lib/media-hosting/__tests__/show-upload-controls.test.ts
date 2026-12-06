import { describe, expect, it, vi } from 'vitest';
import { getShowUploadControls } from '../show-upload-controls';

describe('getShowUploadControls', () => {
  it('returns false when uploadMode is none', () => {
    expect(getShowUploadControls('none')).toBe(false);
  });

  it('returns true when uploadMode is random or preferred', () => {
    expect(getShowUploadControls('random')).toBe(true);
    expect(getShowUploadControls('preferred')).toBe(true);
  });

  it('returns false on a web hostname no upload provider accepts', () => {
    const location = window.location;
    vi.stubGlobal('location', { ...location, hostname: 'my-5chan-fork.example' });
    try {
      expect(getShowUploadControls('random', 'web')).toBe(false);
      expect(getShowUploadControls('random', 'electron')).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
