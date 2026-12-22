import { createRef, useCallback, useMemo, useRef } from 'react';
import type { PublishCommentOptions, UsePublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import { getTripcodeCommentSource, parseTripcodeProof, type TripcodeSecret } from '../lib/utils/tripcode-utils';
import useSignTripcode from './use-sign-tripcode';

// Hooks can load newer board rules after signing. Check what a reader would see
// using the key from the same board record that filtered this attempt.
export const getTripcodeValidator =
  (displayName: string): NonNullable<UsePublishCommentOptions['validatePreparedComment']> =>
  async (prepared, communityPublicKey) => {
    const source = getTripcodeCommentSource(prepared);
    if (!communityPublicKey || !source || source.displayName !== displayName) return false;
    const proof = parseTripcodeProof(displayName);
    const { getVerifiedTrip } = await import('../lib/tripcode-crypto');
    return !!proof && !!getVerifiedTrip(proof, { ...source.fields, communityPublicKey });
  };

interface RepublishTripcode {
  /** The proof the post publishes now. */
  displayName: string;
  secret: TripcodeSecret;
  /** The name the proof signed, before the proof was added. */
  name: string | undefined;
}

/**
 * A tripcode's proof signs the post's timestamp, and after a wrong challenge answer the hooks publish the
 * post again with a new one, which would leave it without its trip. This keeps the signed post's password
 * in memory only, never in state or storage, and signs the proof again before each of its republishes.
 *
 * A form keeps one password at a time. A retry keeps one for each failed post because another retry
 * can take its place while a challenge is still open. The caller forgets it on success, abandonment or failure. A board that
 * rejects the post outright ends the publish without an error, so its password stays until this hook keeps
 * another one or unmounts; once unmounted, nothing but the finished publish refers to it.
 */
const useTripcodeRepublish = (retryPost?: object) => {
  const signTripcode = useSignTripcode();
  const formTripcode = useRef<RepublishTripcode | undefined>(undefined);
  // Retrying can shift another failed post into this component. Its callbacks must neither
  // replace nor forget the earlier retry's kept password while its challenge is still live.
  const tripcodeRef = useMemo(() => (retryPost ? createRef<RepublishTripcode | undefined>() : formTripcode), [retryPost]);

  /** Keeps the password of the post just signed, for its republishes. */
  const keepTripcode = useCallback(
    (tripcode: RepublishTripcode) => {
      tripcodeRef.current = tripcode;
    },
    [tripcodeRef],
  );

  /** Drops the kept password once the publish ended. */
  const forgetTripcode = useCallback(() => {
    tripcodeRef.current = undefined;
  }, [tripcodeRef]);

  /** The hooks' onBeforeRepublish: the options to republish with a proof signed over their new timestamp. */
  const onBeforeRepublish = useCallback(
    async (options: PublishCommentOptions): Promise<PublishCommentOptions> => {
      const tripcode = tripcodeRef.current;
      // A post published before the kept one is not signed with its password.
      if (!tripcode || tripcode.displayName !== options.author?.displayName) return options;

      // The same object on every read, so signing does not take the options for changed ones.
      const unsignedOptions = { ...options, author: { ...options.author, displayName: tripcode.name } };
      let resignedOptions: PublishCommentOptions | undefined;
      let getBoardError: (() => string | undefined) | undefined;
      try {
        await signTripcode({
          secret: tripcode.secret,
          readOptions: () => unsignedOptions,
          writeOptions: ({ displayName, timestamp }, checkBoard) => {
            getBoardError = checkBoard;
            resignedOptions = {
              ...unsignedOptions,
              timestamp,
              author: { ...unsignedOptions.author, displayName },
              validatePreparedComment: getTripcodeValidator(displayName),
            };
          },
          // The hooks drop the result themselves when the publish was abandoned meanwhile.
          isActive: () => true,
        });
        const boardError = getBoardError?.();
        if (boardError) throw new Error(boardError);
        if (!resignedOptions) throw new Error('The tripcode was not signed again before the republish');
        // An abandoned or superseded attempt must not retain the password again.
        if (tripcodeRef.current === tripcode) tripcodeRef.current = { ...tripcode, displayName: resignedOptions.author.displayName };
        return resignedOptions;
      } catch (error) {
        // The hooks end the publish with this error.
        if (tripcodeRef.current === tripcode) tripcodeRef.current = undefined;
        throw error;
      }
    },
    [signTripcode, tripcodeRef],
  );

  return { keepTripcode, forgetTripcode, onBeforeRepublish };
};

export default useTripcodeRepublish;
