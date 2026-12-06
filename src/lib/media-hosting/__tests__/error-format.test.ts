import { describe, expect, it } from 'vitest';
import { formatAggregatedError, formatAttemptDiagnostics } from '../error-format';

const t = (key: string) => `[${key}]`;

describe('formatAggregatedError', () => {
  it('names the provider and explains a known failure, keeping the raw error as detail', () => {
    const message = formatAggregatedError(
      [
        {
          provider: 'forge',
          success: false,
          error: 'Turnstile check failed: Turnstile error 110200',
          stage: 'blocked',
          elapsedMs: 1075,
          reasonKey: 'forge_check_site_not_allowed',
        },
      ],
      t,
    );
    expect(message).toBe('[upload_failed]. Forge Images: [forge_check_site_not_allowed] (Turnstile check failed: Turnstile error 110200)');
  });

  it('lists each provider on its own line when several failed', () => {
    const message = formatAggregatedError(
      [
        { provider: 'forge', success: false, error: 'Network error: offline' },
        { provider: 'catbox', success: false, error: 'timeout', stage: 'timeout' },
      ],
      t,
    );
    expect(message).toBe('[upload_failed]. [upload_failed_all_providers]:\n- Forge Images: Network error: offline\n- Catbox: timeout');
  });
});

describe('formatAttemptDiagnostics', () => {
  it('keeps stage, timing and selectors for the console', () => {
    expect(
      formatAttemptDiagnostics([
        { provider: 'imgur', success: false, error: 'no file input', stage: 'file_input', elapsedMs: 2200, matchedSelectors: ['#file', 'input[type=file]'] },
      ]),
    ).toBe('imgur: no file input, stage=file_input, 2200ms, tried=[#file, input[type=file]]');
  });
});
