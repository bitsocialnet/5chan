import { getBoardFlagDefinition, getBoardFlagDefinitions, hasCommentFlagsForDirectory, type BoardFlagKind } from './board-flags';
import type { ChallengeAnswersByIndex } from '@bitsocial/bitsocial-react-hooks';
import type { DirectoryCommunity } from './utils/directory-list-utils';
import { FLAG_FAMILIES, getPublicFlagPolicy, isFlagsChallenge, isRecord, type PublicFlagPolicy } from './flag-challenge-policy';
export { hasCommentFlagsForDirectory } from './board-flags';

const GEOGRAPHIC_LOCATION_FLAG_VALUE = 'country:auto';
const NO_FLAG_VALUE = 'none';
const FLAG_CHALLENGE_ANSWER_PREFIX = 'bitsocial-flags:5chan:';
export interface CommentFlagSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface CommentFlagRequest {
  type: 'country' | BoardFlagKind;
  code: string;
  text: string;
}

interface CommentFlagChallengeRequest {
  challengeAnswers: ChallengeAnswersByIndex;
}

export interface CommentFlagPublishOptions {
  challengeRequest: CommentFlagChallengeRequest | undefined;
  flairs: CommentFlagRequest[] | undefined;
}

export interface CommentFlagContext {
  publicationType?: 'post' | 'reply';
  /** null means the author has no board role; undefined means it has not been determined. */
  authorRole?: string | null;
}

const getPublicFlagPolicies = (challenges: unknown): PublicFlagPolicy[] =>
  Array.isArray(challenges)
    ? challenges.flatMap((challenge) => {
        const policy = getPublicFlagPolicy(challenge);
        return policy ? [policy] : [];
      })
    : [];

/** The node resolves identities, scores and challenge results; only role/type exclusions can be certain here. */
const getPublicationExclusion = (challenge: Record<string, unknown>, context: CommentFlagContext): 'excluded' | 'possible' | 'none' => {
  let result: 'possible' | 'none' = 'none';
  if (!Array.isArray(challenge.exclude)) return result;
  for (const exclude of challenge.exclude) {
    if (!isRecord(exclude) || Object.keys(exclude).length === 0) continue;
    if (isRecord(exclude.publicationType) && context.publicationType && exclude.publicationType[context.publicationType] !== true) continue;
    if (Array.isArray(exclude.roles) && context.authorRole !== undefined && !exclude.roles.includes(context.authorRole)) continue;
    const uncertain =
      (exclude.publicationType !== undefined && context.publicationType === undefined) ||
      (exclude.roles !== undefined && context.authorRole === undefined) ||
      Object.keys(exclude).some((key) => key !== 'roles' && key !== 'publicationType');
    if (!uncertain) return 'excluded';
    result = 'possible';
  }
  return result;
};

const getPublicFlagOptions = (policies: PublicFlagPolicy[], context: CommentFlagContext): CommentFlagSelectOption[] => {
  const applicablePolicies = policies.filter((policy) => getPublicationExclusion(policy.challenge, context) !== 'excluded');
  const required = applicablePolicies.some((policy) => policy.requireFlag && getPublicationExclusion(policy.challenge, context) === 'none');
  const families = FLAG_FAMILIES.filter((kind) =>
    applicablePolicies.length ? applicablePolicies.every((policy) => policy.allowedFlags.includes(kind)) : policies.some((policy) => policy.allowedFlags.includes(kind)),
  );
  return [...(!required ? [NO_FLAG_OPTION] : []), ...families.flatMap((kind) => (kind === 'country' ? [GEOGRAPHIC_LOCATION_OPTION] : getBoardFlagOptions(kind)))];
};

export type CommentFlagDirectory = Partial<Pick<DirectoryCommunity, 'directoryCode' | 'features' | 'title'>>;

const GEOGRAPHIC_LOCATION_OPTION: CommentFlagSelectOption = {
  value: GEOGRAPHIC_LOCATION_FLAG_VALUE,
  label: 'Geographic Location',
};

const NO_FLAG_OPTION: CommentFlagSelectOption = {
  value: NO_FLAG_VALUE,
  label: 'None',
};

/** Boards that always publish geographic location without showing a flag selector. */
const AUTO_GEOGRAPHIC_FLAG_DIRECTORY_CODES = new Set(['bant', 'int', 'sp']);

const getDirectoryCode = (directory: Pick<DirectoryCommunity, 'directoryCode' | 'title'> | undefined): string | undefined => {
  const directoryCode = directory?.directoryCode?.trim().toLowerCase();
  return directoryCode || directory?.title?.match(/^\/([^/]+)\//)?.[1]?.toLowerCase();
};

const getBoardFlagOptions = (kind: BoardFlagKind): CommentFlagSelectOption[] =>
  getBoardFlagDefinitions(kind).map((flag) => ({
    value: `${flag.kind}:${flag.code}`,
    label: flag.label,
  }));

export const getCommentFlagOptionsForDirectory = (
  directory: CommentFlagDirectory | undefined,
  challenges?: unknown,
  context: CommentFlagContext = {},
  savedValue?: string,
): CommentFlagSelectOption[] => {
  const policies = getPublicFlagPolicies(challenges);
  if (policies.length) {
    const options = getPublicFlagOptions(policies, context);
    if (options.length && savedValue && !options.some((option) => option.value === savedValue)) {
      const flag = getCommentFlagRequestFromSelection(savedValue);
      const label =
        savedValue === NO_FLAG_VALUE
          ? NO_FLAG_OPTION.label
          : flag?.type === 'country'
            ? GEOGRAPHIC_LOCATION_OPTION.label
            : getBoardFlagDefinition(flag?.type, flag?.code)?.label;
      // Preserve the author's earlier choice visibly until they choose a supported flag, including country-only boards.
      if (label) options.unshift({ value: savedValue, label, disabled: true });
    }
    return options;
  }

  if (!hasCommentFlagsForDirectory(directory)) {
    return [];
  }

  const directoryCode = getDirectoryCode(directory);
  if (directoryCode && AUTO_GEOGRAPHIC_FLAG_DIRECTORY_CODES.has(directoryCode)) {
    return [];
  }

  if (directoryCode === 'mlp') {
    return [NO_FLAG_OPTION, ...getBoardFlagOptions('pony')];
  }

  if (directoryCode === 'pol') {
    return [GEOGRAPHIC_LOCATION_OPTION, ...getBoardFlagOptions('pol')];
  }

  return [GEOGRAPHIC_LOCATION_OPTION];
};

/** `challenges` is the board's `community.challenges`, where a country flag's pre-answer finds the flags challenge. */
export const getCommentFlagPublishOptionsForDirectory = (
  directory: CommentFlagDirectory | undefined,
  selectedValue?: string,
  challenges?: unknown,
  context: CommentFlagContext = {},
): CommentFlagPublishOptions => {
  const policies = getPublicFlagPolicies(challenges);
  if (policies.length) {
    const options = getPublicFlagOptions(policies, context);
    const value = selectedValue ?? options[0]?.value;
    // Never replace an explicit None or stale selection with a geographic flag.
    return getCommentFlagPublishOptionsFromSelection(options.some((option) => option.value === value) ? value : undefined, challenges);
  }

  if (!hasCommentFlagsForDirectory(directory)) {
    return {
      challengeRequest: undefined,
      flairs: undefined,
    };
  }

  const directoryCode = getDirectoryCode(directory);
  if (directoryCode && AUTO_GEOGRAPHIC_FLAG_DIRECTORY_CODES.has(directoryCode)) {
    return getCommentFlagPublishOptionsFromSelection(GEOGRAPHIC_LOCATION_FLAG_VALUE, challenges);
  }

  const flagOptions = getCommentFlagOptionsForDirectory(directory);
  if (flagOptions.length === 0) {
    return {
      challengeRequest: undefined,
      flairs: undefined,
    };
  }

  return getCommentFlagPublishOptionsFromSelection(selectedValue ?? flagOptions[0]?.value, challenges);
};

export const getCommentFlagRequestFromSelection = (value: string | undefined): CommentFlagRequest | undefined => {
  if (!value || value === NO_FLAG_VALUE) {
    return undefined;
  }

  if (value === GEOGRAPHIC_LOCATION_FLAG_VALUE) {
    return {
      type: 'country',
      code: 'auto',
      text: 'flag:country:auto',
    };
  }

  const match = value.match(/^(pol|pony):([A-Z0-9]+)$/);
  if (!match) {
    return undefined;
  }

  const [, kind, code] = match;
  const flag = getBoardFlagDefinition(kind, code);
  return flag
    ? {
        type: flag.kind,
        code: flag.code,
        text: `flag:${flag.kind}:${flag.code}`,
      }
    : undefined;
};

/** The challenge index of each flags challenge in the board's `community.challenges`. */
const getFlagsChallengeIndexes = (challenges: unknown): number[] =>
  Array.isArray(challenges) ? challenges.flatMap((challenge, index) => (isFlagsChallenge(challenge) ? [index] : [])) : [];

/**
 * A country flag is also pre-answered to the flags challenge, which reads its own answer first. The answer goes
 * only under that challenge's index; without one on the board the challenge still reads the flag from `flairs`.
 */
const getCountryFlagChallengeRequest = (flag: CommentFlagRequest, challenges: unknown): CommentFlagChallengeRequest | undefined => {
  const flagsChallengeIndexes = getFlagsChallengeIndexes(challenges);
  if (flag.type !== 'country' || flagsChallengeIndexes.length === 0) return undefined;
  const answer = `${FLAG_CHALLENGE_ANSWER_PREFIX}${flag.text}`;
  return { challengeAnswers: Object.fromEntries(flagsChallengeIndexes.map((index) => [String(index), answer])) };
};

export const getCommentFlagPublishOptionsFromSelection = (value: string | undefined, challenges?: unknown): CommentFlagPublishOptions => {
  const flag = getCommentFlagRequestFromSelection(value);
  return flag
    ? {
        challengeRequest: getCountryFlagChallengeRequest(flag, challenges),
        flairs: [flag],
      }
    : {
        challengeRequest: undefined,
        flairs: undefined,
      };
};
