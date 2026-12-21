import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { applyCommunityWordfilters } from '../lib/bitsocial-internals/utils';
import type { TripcodeSecret } from '../lib/utils/tripcode-utils';
import { getCurrentCommunity } from './use-stable-community';

type TripcodePublishOptions = Parameters<typeof import('../lib/tripcode-crypto').createTripcodePublishOptions>[0]['publishOptions'];

const MAX_SIGNING_ATTEMPTS = 3;

const readBoard = (address?: string) => getCurrentCommunity(address) as { publicKey?: unknown; challenges?: unknown } | undefined;

// A refresh can replace the challenge array or rotate a captcha without changing the proof.
const signingRules = (board: ReturnType<typeof readBoard>) => {
  const filters = [];
  for (const challenge of Array.isArray(board?.challenges) ? board.challenges : []) {
    const options = challenge?.publicOptions;
    const rules = options?.['wordfilter/v1/rules'];
    if (typeof rules === 'string') filters.push([rules, options['wordfilter/v1/fieldNames']]);
  }
  return JSON.stringify([board?.publicKey, filters]);
};

// The queued check only needs public inputs, never the draft or the tripcode password.
const boardCheck = (address: string | undefined, rules: string, error: string) => () => (signingRules(readBoard(address)) === rules ? undefined : error);

interface SignTripcodeOptions<T extends TripcodePublishOptions> {
  secret: TripcodeSecret;
  /** The publish options as they are now. */
  readOptions: () => T | undefined;
  /** Keep the final board check with the request, separate from the options sent to the hooks. */
  writeOptions: (options: T & { displayName: string; timestamp: number }, getBoardError: () => string | undefined) => void;
  /** False once the publish was dropped, such as when its form closed. */
  isActive: () => boolean;
}

/**
 * Signs a comment's final publish options with the author's tripcode and saves them. Deriving the key takes
 * a moment, during which the options can change (an edit, or a closed form's reset), so the proof is signed
 * again over the latest options until they hold still, and nothing is saved once the publish was dropped.
 * Resolves to whether the options were signed; rejects with a message the form can show.
 */
const useSignTripcode = () => {
  const { t } = useTranslation();

  return useCallback(
    async <T extends TripcodePublishOptions>({ secret, readOptions, writeOptions, isActive }: SignTripcodeOptions<T>): Promise<boolean> => {
      try {
        const { createTripcodePublishOptions } = await import('../lib/tripcode-crypto');
        // Each attempt reads the options the previous one found changed, so attempts run one after another.
        const signLatestOptions = async (attemptsLeft: number): Promise<boolean> => {
          if (attemptsLeft === 0) throw new Error('The publish options kept changing while the tripcode was signed');
          const options = readOptions();
          if (!options || !isActive()) return false;
          const { communityAddress } = options;
          const community = readBoard(communityAddress);
          const getBoardError = boardCheck(communityAddress, signingRules(community), t('tripcode_sign_failed'));
          const signed = await createTripcodePublishOptions({ publishOptions: options, secret, community, applyWordfilters: applyCommunityWordfilters });
          if (!isActive()) return false;
          // The board can replace its wordfilter rules during key derivation, even on an unchanged draft.
          if (readOptions() !== options || getBoardError()) return signLatestOptions(attemptsLeft - 1);
          writeOptions({ ...options, ...signed }, getBoardError);
          return true;
        };
        return await signLatestOptions(MAX_SIGNING_ATTEMPTS);
      } catch (error) {
        console.error(error);
        throw new Error(`${t('error')}: ${t('tripcode_sign_failed')}`);
      }
    },
    [t],
  );
};

export default useSignTripcode;
