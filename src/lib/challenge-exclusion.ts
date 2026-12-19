import { isRecord } from './flag-challenge-policy';

export interface ChallengeContext {
  publicationType?: 'post' | 'reply';
  /** null means the author has no board role; undefined means it has not been determined. */
  authorRole?: string | null;
}

/** The node resolves identities, scores and challenge results; only role/type exclusions can be certain here. */
export const getPublicationExclusion = (challenge: Record<string, unknown>, context: ChallengeContext): 'excluded' | 'possible' | 'none' => {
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
