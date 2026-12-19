import { type ReactNode, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18next, { type TFunction } from 'i18next';
import en from '../../../public/translations/en/verification.json';
import type { UseCommunityResult } from '@bitsocial/bitsocial-react-hooks';
import { type ChallengeContext, getPublicationExclusion } from '../../lib/challenge-exclusion';
import { isFlagsChallenge, isRecord } from '../../lib/flag-challenge-policy';
import { isCommunitySyncLoading } from '../../lib/utils/community-freshness-utils';
import LoadingEllipsis from '../loading-ellipsis';
import css from './board-verification.css?inline';

// Keep both the English fallback and the styles in this chunk, out of the startup shell.
// init() creates the resource store before it waits for a saved language to download.
if (i18next.isInitializing || i18next.isInitialized) i18next.addResourceBundle('en', 'verification', en);

// Public descriptors have no package name. Match known descriptions exactly and keep custom
// descriptions as plain text. Never open a challenge URL or render the challenge payload here.
const getLabel = (t: TFunction, challenge: Record<string, unknown>) => {
  const description = typeof challenge.description === 'string' ? challenge.description.trim() : '';
  const type = typeof challenge.type === 'string' ? challenge.type.trim() : '';
  if (isFlagsChallenge(challenge)) return t('verification_flags');
  if (type === 'image/png' && description === 'make custom image captcha') return 'CAPTCHA';
  if (type === 'url/iframe') {
    if (description === 'Post spam-blocker for untrusted or rate-exceeded users.') return t('verification_thread_spam');
    if (description === 'Reply spam-blocker for untrusted or rate-exceeded users.') return t('verification_reply_spam');
    if (description === 'Validate publications using Bitsocial SpamBlocker.') return 'Bitsocial SpamBlocker';
  }
  if (type === 'text/plain') {
    switch (description) {
      case 'Blocks authors with excessive failed captcha attempts.':
        return t('verification_attempt_limit');
      case 'Disables CommentEdit publications on this board.':
        return t('verification_no_edits');
      case 'Moderate Bitsocial publications with AI.':
        return t('verification_ai');
      case "Ask a question, like 'What is the password?'":
        return t('verification_question');
      case 'Ask a plain text math question, insecure, use ONLY for testing.':
        return t('verification_math');
      case 'Match publication properties against regex patterns.':
        return t('verification_pattern');
      case 'Whitelist author addresses.':
        return t('verification_allowlist');
      case 'Blacklist author addresses.':
        return t('verification_blocklist');
      case 'Replaces configured words before publications are signed.':
      case "Publications must already have the community's word replacements applied. The community does not rewrite text, it only rejects text that still contains a filtered word.":
        return t('verification_word_filter');
    }
  }
  return description || type || t('create_board_challenge_field', { ns: 'default' });
};

const VerificationContent = ({ checks, context, status }: { checks?: unknown[]; context?: ChallengeContext; status: ReactNode }) => {
  const { t } = useTranslation('verification');
  return (
    <div className='verificationContent'>
      {checks?.length ? (
        <ol className='verificationList'>
          {checks.map((value, index) => {
            const check = isRecord(value) ? value : {};
            const skipped = context && getPublicationExclusion(check, context) === 'excluded';
            return (
              <li key={index}>
                <bdi>{getLabel(t, check)}</bdi>
                {skipped ? <em> ({t('verification_skipped')})</em> : check.pendingApproval === true && <em> ({t('verification_approval')})</em>}
              </li>
            );
          })}
        </ol>
      ) : checks ? (
        t('none', { ns: 'default' })
      ) : (
        status
      )}
      <div className='verificationHint'>{context ? t('verification_post_hint') : t('verification_hint')}</div>
    </div>
  );
};

interface VerificationProps {
  community: UseCommunityResult | undefined;
  context?: ChallengeContext;
  disclosure: { open: boolean; onToggle: (open: boolean) => void };
}

export const BoardVerification = ({ community, context, disclosure }: VerificationProps) => {
  // A directory row only needs the default label and a number until the reader opens it.
  const { t } = useTranslation(context ? 'verification' : 'default');
  const checks: unknown[] | undefined = Array.isArray(community?.challenges) ? community.challenges : undefined;
  const loading = !community?.firstLoadFailed && isCommunitySyncLoading(community?.syncState);
  const pending = <LoadingEllipsis string={t('loading', { ns: 'default' })} />;
  const status = loading ? pending : t('verification_unknown', { ns: 'default' });
  const countLabel = context && checks && t('verification_board_challenges', { count: checks.length });

  if (context && !checks?.length) return countLabel ?? status;

  return (
    <details
      open={disclosure.open}
      className={context ? 'postingVerification' : 'directoryVerification'}
      onToggle={(event) => disclosure.onToggle(event.currentTarget.open)}
    >
      <summary>
        {context ? (
          <>
            {countLabel} [<span>{disclosure.open ? t('hide', { ns: 'default' }) : t('show', { ns: 'default' })}</span>]
          </>
        ) : (
          <>
            {t('verification', { ns: 'default' })}
            {checks && <> ({checks.length})</>}
          </>
        )}
      </summary>
      <style href='board-verification' precedence='default'>
        {css}
      </style>
      {disclosure.open && (
        <Suspense fallback={pending}>
          <VerificationContent checks={checks} context={context} status={status} />
        </Suspense>
      )}
    </details>
  );
};

export const PostingVerification = ({ community, context }: Omit<VerificationProps, 'disclosure'>) => {
  const [open, setOpen] = useState(false);
  return <BoardVerification community={community} context={context} disclosure={{ open, onToggle: setOpen }} />;
};
