export type FlagFamily = 'country' | 'pol' | 'pony';
export const FLAG_FAMILIES: FlagFamily[] = ['country', 'pol', 'pony'];

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// Public community challenge descriptors expose no package name or path.
export const isFlagsChallenge = (challenge: unknown): challenge is Record<string, unknown> =>
  isRecord(challenge) && challenge.type === 'url/iframe' && challenge.description === 'Add verified flag assertions to Bitsocial comments.';

export interface PublicFlagPolicy {
  allowedFlags: FlagFamily[];
  requireFlag: boolean;
  challenge: Record<string, unknown>;
}

export const getPublicFlagPolicy = (challenge: unknown): PublicFlagPolicy | undefined => {
  if (!isFlagsChallenge(challenge) || !isRecord(challenge.publicOptions)) return;
  const { allowedFlags, requireFlag } = challenge.publicOptions;
  if (typeof allowedFlags !== 'string' || (requireFlag !== 'true' && requireFlag !== 'false')) return;
  const families = allowedFlags
    .split(',')
    .map((family) => family.trim().toLowerCase())
    .filter(Boolean);
  if (!families.length || !families.every((family): family is FlagFamily => FLAG_FAMILIES.some((kind) => kind === family))) return;
  return { allowedFlags: families, requireFlag: requireFlag === 'true', challenge };
};

export const hasPublicFlagPolicy = (challenges: unknown): boolean =>
  Array.isArray(challenges) && challenges.some((challenge) => getPublicFlagPolicy(challenge) !== undefined);
