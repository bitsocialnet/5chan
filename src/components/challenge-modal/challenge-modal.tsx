import { useRef, useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Challenge as ChallengeType, type ChallengeAnswersByIndex, useAccount, useComment } from '@bitsocial/bitsocial-react-hooks';
import {
  type ChallengePublication,
  getChallengeEntries,
  getPublicationPreview,
  getPublicationType,
  getVotePreview,
  publishPublicationChallengeAnswers,
} from '../../lib/utils/challenge-utils';
import { isSageSupportedByBoard, stripSageMarker } from '../../lib/utils/post-options-utils';
import { stripPostOptionMarkers } from '../../lib/utils/post-option-markers';
import { stripTripcodeProof } from '../../lib/utils/tripcode-utils';
import { getDirectoryCodeForIdentifier } from '../../lib/code-tags';
import { useDirectories } from '../../hooks/use-directories';
import useIsMobile from '../../hooks/use-is-mobile';
import useModalStackZIndex from '../../hooks/use-modal-stack-z-index';
import { useCommunityField } from '../../hooks/use-stable-community';
import useChallengesStore from '../../stores/use-challenges-store';
import useTrustedBoardUrlPermissionsStore from '../../stores/use-trusted-board-url-permissions-store';
import useTheme from '../../hooks/use-theme';
import styles from './challenge-modal.module.css';
import capitalize from 'lodash/capitalize';
import { useDrag } from '@use-gesture/react';
import getShortAddress from '../../lib/get-short-address';

const useParentAddress = (parentCid?: string) => {
  const parentComment = useComment({ commentCid: parentCid, onlyIfCached: true });
  return parentComment?.author?.shortAddress;
};

interface ChallengeProps {
  challenge: ChallengeType;
  closeModal: () => void;
  abandonModal: () => void;
  onAnswersFailed?: (error: unknown) => void;
}

/** One entry of a CHALLENGE message's `challenges`. */
type PendingChallenge = { challenge?: string; type?: string };

/**
 * One answer per pending challenge, under its challenge index; the board fails a challenge left out with
 * "No answer.". `answers` holds them by position in `challengeEntries`.
 */
const getAnswersByIndex = (challengeEntries: Array<[challengeIndex: string, challenge: PendingChallenge]>, answers: string[]): ChallengeAnswersByIndex =>
  Object.fromEntries(challengeEntries.map(([challengeIndex], position) => [challengeIndex, answers[position] ?? '']));

const getDisplayCommunityAddress = (shortCommunityAddress?: string, communityAddress?: string) =>
  shortCommunityAddress || (communityAddress ? getShortAddress(communityAddress) : '') || communityAddress || '';

const stripLegacyIframeConfirmDetails = (message: string) => message.split(/\r?\n\s*\r?\n/)[0] ?? message;

const TextChallenge = ({ challenge }: { challenge: string }) => <div className={styles.challengeMedia}>{challenge}</div>;

const MAX_IMAGE_CHALLENGE_BASE64_LENGTH = 2_000_000;
const isSafeBase64ImageChallenge = (challenge: string) => /^[A-Za-z0-9+/]*={0,2}$/.test(challenge) && challenge.length <= MAX_IMAGE_CHALLENGE_BASE64_LENGTH;

const ImageChallenge = ({ challenge }: { challenge: string }) =>
  isSafeBase64ImageChallenge(challenge) ? (
    <img alt='Challenge' className={styles.challengeMedia} src={`data:image/png;base64,${challenge}`} />
  ) : (
    <div className={styles.challengeMedia}>Invalid image challenge</div>
  );

// Answers that could not be published reach no publish callback (pkc-js keeps the publication waiting for answers),
// so the publisher that queued the challenge hears it from here.
const publishAnswers = (
  publication: ChallengePublication | undefined,
  challengeAnswers: ChallengeAnswersByIndex,
  onAnswersFailed: ((error: unknown) => void) | undefined,
) => {
  void publishPublicationChallengeAnswers(publication, challengeAnswers).catch((error: unknown) => {
    console.error('Failed to publish challenge answers:', error);
    onAnswersFailed?.(error);
  });
};

const isLocalIframeHostname = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');

type ValidatedIframeUrl = { status: 'valid'; finalUrl: string; origin: string } | { status: 'invalid'; error: unknown } | { status: 'unsupported' };

const validateIframeChallengeUrl = (iframeUrl: string, theme: string): ValidatedIframeUrl => {
  let validatedUrl: URL;
  try {
    validatedUrl = new URL(iframeUrl);
  } catch (error) {
    return { status: 'invalid', error };
  }

  const isHttps = validatedUrl.protocol === 'https:';
  const isLocalHttp = validatedUrl.protocol === 'http:' && isLocalIframeHostname(validatedUrl.hostname);
  if (!isHttps && !isLocalHttp) {
    return { status: 'unsupported' };
  }

  validatedUrl.pathname = validatedUrl.pathname.replace(/\/{2,}/g, '/');
  validatedUrl.searchParams.set('theme', theme);
  return { status: 'valid', finalUrl: validatedUrl.toString(), origin: validatedUrl.origin };
};

const postThemeToIframe = (iframe: HTMLIFrameElement | null, iframeOrigin: string, theme: string) => {
  if (!iframe || !iframeOrigin) return;
  try {
    iframe.contentWindow?.postMessage({ type: 'bitsocial-theme', theme, source: 'bitsocial-5chan' }, iframeOrigin);
  } catch (error) {
    console.warn('Could not send theme to iframe:', error);
  }
};

const getReadableIframeUrl = (challengeUrl: string) => {
  try {
    const url = new URL(challengeUrl);
    return url.host || url.hostname;
  } catch {
    return '';
  }
};

const getIframeSessionId = (challengeUrl: string) => {
  try {
    const url = new URL(challengeUrl);
    const match = url.pathname.match(/\/iframe\/([^/?#]+)/);
    return match?.[1] ?? '';
  } catch {
    return '';
  }
};

interface IframeChallengeProps {
  challenge: string;
  confirmMessage: string;
  onDone: () => void;
  onAutoComplete: (challengeAnswers: string[]) => void;
  onReady: () => void;
  openLabel: string;
  rememberPermissionLabel: string;
  publicationDetails: React.ReactNode;
}

type IframeOpenMode = 'trusted' | 'manual';
type IframeFrameState = { url: string; origin: string };

const SPAM_BLOCKER_ORIGIN = 'https://spamblocker.bitsocial.net';

const getIframeSandbox = (iframeOrigin: string) => {
  const permissions = ['allow-scripts', 'allow-forms', 'allow-popups', 'allow-top-navigation-by-user-activation'];
  if (iframeOrigin !== window.location.origin) {
    permissions.splice(3, 0, 'allow-same-origin');
  }
  // The spam blocker links to 5chan Pass, which needs a normal tab for its dialogs and downloads. No other challenge
  // gets this: in Firefox, a page opened that way can send this tab to another site.
  if (iframeOrigin === SPAM_BLOCKER_ORIGIN) permissions.push('allow-popups-to-escape-sandbox');
  return permissions.join(' ');
};

const IframeChallenge = ({
  challenge,
  confirmMessage,
  onDone,
  onAutoComplete,
  onReady,
  openLabel,
  rememberPermissionLabel,
  publicationDetails,
}: IframeChallengeProps) => {
  const account = useAccount();
  const [theme] = useTheme();
  const trustOrigin = useTrustedBoardUrlPermissionsStore((state) => state.trustOrigin);
  const [iframeFrame, setIframeFrame] = useState<IframeFrameState | null>(null);
  const [inlineErrorMessage, setInlineErrorMessage] = useState('');
  const [rememberPermission, setRememberPermission] = useState(false);
  // Set when the challenge page announces it posts the answer itself (the Bitsocial spam
  // blocker does, after showing the user any rejection). Finishing manually would submit
  // the challenge before the page knows its outcome, so the button is hidden.
  const [completionManaged, setCompletionManaged] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const attemptedLoadRef = useRef(false);
  const mountedRef = useRef(false);
  const handledAutoCompleteRef = useRef(false);
  const onAutoCompleteRef = useRef(onAutoComplete);
  onAutoCompleteRef.current = onAutoComplete;
  const expectedSessionId = getIframeSessionId(challenge);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const openValidatedIframe = useCallback(
    (validatedUrl: { finalUrl: string; origin: string }) => {
      queueMicrotask(() => {
        if (!mountedRef.current) return;
        setIframeFrame({ url: validatedUrl.finalUrl, origin: validatedUrl.origin });
        onReady();
      });
    },
    [onReady],
  );

  const handleLoadIframe = useCallback(
    (mode: IframeOpenMode) => {
      if (attemptedLoadRef.current) return;
      const iframeUrl = challenge;
      if (!iframeUrl) return;

      const rejectChallenge = (message: string) => {
        attemptedLoadRef.current = true;
        setInlineErrorMessage(message);
      };

      const rawUserAddress = account?.author?.address?.trim();
      const requiresUserAddress = iframeUrl.includes('{userAddress}');

      if (requiresUserAddress && !rawUserAddress) {
        rejectChallenge('Error: Unable to load challenge without your address. Please sign in and try again.');
        return;
      }

      const encodedAddress = rawUserAddress ? encodeURIComponent(rawUserAddress) : undefined;
      const replacedUrl = requiresUserAddress && encodedAddress ? iframeUrl.replace(/\{userAddress\}/g, encodedAddress) : iframeUrl;

      const validatedUrl = validateIframeChallengeUrl(replacedUrl, theme);
      if (validatedUrl.status === 'unsupported') {
        rejectChallenge('Error: Only HTTPS iframe challenges or localhost HTTP challenges are supported');
        return;
      }
      if (validatedUrl.status === 'invalid') {
        console.error('Invalid iframe challenge URL', { error: validatedUrl.error });
        rejectChallenge('Error: Invalid URL for authentication challenge');
        return;
      }

      const isTrusted = useTrustedBoardUrlPermissionsStore.getState().isOriginTrusted(validatedUrl.origin);
      if (!isTrusted && mode === 'trusted') {
        return;
      }
      attemptedLoadRef.current = true;
      if (!isTrusted && rememberPermission) {
        trustOrigin(validatedUrl.origin, getReadableIframeUrl(replacedUrl), null);
      }
      openValidatedIframe(validatedUrl);
    },
    [account, challenge, openValidatedIframe, rememberPermission, theme, trustOrigin],
  );

  useEffect(() => {
    handleLoadIframe('trusted');
  }, [handleLoadIframe]);

  const handleInlineConfirm = useCallback(() => {
    handleLoadIframe('manual');
  }, [handleLoadIframe]);

  const sendThemeToIframe = useCallback(() => {
    postThemeToIframe(iframeRef.current, iframeFrame?.origin ?? '', theme);
  }, [iframeFrame?.origin, theme]);

  const handleIframeLoad = () => {
    sendThemeToIframe();
  };

  useEffect(() => {
    if (iframeRef.current && iframeFrame) {
      sendThemeToIframe();
    }
  }, [iframeFrame, sendThemeToIframe]);

  // A layout effect runs in the same task as the commit that inserts the iframe, so the listener
  // exists before the iframe can post anything; a message sent before a passive effect runs is lost.
  useLayoutEffect(() => {
    const iframeOrigin = iframeFrame?.origin ?? '';
    if (!iframeOrigin || !expectedSessionId) {
      handledAutoCompleteRef.current = false;
      return;
    }

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== iframeOrigin) return;
      if (handledAutoCompleteRef.current) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      const messageType = (data as { type?: string }).type;
      if (messageType === 'challengeCompletionManaged') {
        if ((data as { sessionId?: unknown }).sessionId === expectedSessionId) setCompletionManaged(true);
        return;
      }
      if (messageType !== 'challengeAnswer') return;
      const challengeAnswers = (data as { challengeAnswers?: unknown }).challengeAnswers;
      if (!Array.isArray(challengeAnswers)) return;
      const sessionId = (data as { sessionId?: unknown }).sessionId;
      if (sessionId !== expectedSessionId) return;
      handledAutoCompleteRef.current = true;
      onAutoCompleteRef.current(challengeAnswers.filter((answer): answer is string => typeof answer === 'string'));
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [expectedSessionId, iframeFrame?.origin]);

  if (!iframeFrame) {
    return (
      <>
        {publicationDetails}
        <div className={`${styles.challengeMediaWrapper} ${styles.iframeConsentWrapper}`}>
          <div className={styles.iframeConsentMessage}>{inlineErrorMessage || confirmMessage}</div>
          {!inlineErrorMessage && (
            <label className={styles.iframeTrustCheckbox}>
              <input
                type='checkbox'
                aria-label={rememberPermissionLabel}
                checked={rememberPermission}
                onChange={(event) => setRememberPermission(event.target.checked)}
              />
              {rememberPermissionLabel}
            </label>
          )}
        </div>
        {!inlineErrorMessage && (
          <div className={`${styles.challengeFooter} ${styles.iframeFooter}`}>
            <button type='button' onClick={handleInlineConfirm}>
              {openLabel}
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className={`${styles.challengeMediaWrapper} ${styles.iframeWrapper}`}>
        <iframe
          ref={iframeRef}
          src={iframeFrame.url}
          sandbox={getIframeSandbox(iframeFrame.origin)}
          onLoad={handleIframeLoad}
          className={styles.iframe}
          title='Challenge authentication'
        />
      </div>
      {!completionManaged && (
        <div className={`${styles.challengeFooter} ${styles.iframeFooter}`}>
          <div className={styles.iframeCloseButton}>
            <button type='button' aria-label='Finish challenge' onClick={onDone}>
              Finish Challenge
            </button>
          </div>
        </div>
      )}
    </>
  );
};

const Challenge = ({ challenge, closeModal, abandonModal, onAnswersFailed }: ChallengeProps) => {
  const { t } = useTranslation();

  // Shown one at a time in challenge index order; `currentPosition` and `answers` count positions in this list.
  const challengeEntries = getChallengeEntries<PendingChallenge>(challenge?.[0]?.challenges);
  const publication = challenge?.[1];
  const publicationTarget = challenge?.[2];

  const publicationType = getPublicationType(publication);
  const votePreview = getVotePreview(publication);

  const { author, content, link, title, parentCid, shortCommunityAddress, communityAddress } = publication || {};
  // A sage reply's marker line stays hidden here, as it is on the published reply.
  const hidesSageMarker = useCommunityField(parentCid ? communityAddress : undefined, isSageSupportedByBoard);
  const shownContent = hidesSageMarker && content ? stripSageMarker(content) : content;
  // Only the markers the publication's board reads are hidden; elsewhere the text is published as typed.
  const directories = useDirectories();
  const directoryCode = getDirectoryCodeForIdentifier(communityAddress, directories);
  const publicationContent =
    publicationType === 'vote'
      ? getPublicationPreview(publicationTarget, directoryCode)
      : getPublicationPreview(publication && { ...publication, content: shownContent }, directoryCode);
  const visibleContent = shownContent ? stripPostOptionMarkers(shownContent, { directoryCode }) : '';
  const { displayName } = author || {};
  const parentAddress = useParentAddress(parentCid);
  const community = shortCommunityAddress || communityAddress;

  const [currentPosition, setCurrentPosition] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [readyIframeChallengeKey, setReadyIframeChallengeKey] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const nodeRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const zIndex = useModalStackZIndex();

  // Initial centered position, computed once. It is rendered as a stable transform so React never
  // re-applies it after mount (React skips unchanged style props), which lets the imperative drag
  // position below survive re-renders.
  const [initialPosition] = useState(() => ({ x: window.innerWidth / 2 - 150, y: window.innerHeight / 2 - 200 }));
  // Live dragged position: kept in a ref and written straight to the DOM, so dragging never
  // re-renders the modal. It must NOT come from react-spring's function-form useSpring, whose
  // every-render re-application of these initial centered values animated the modal back to the
  // center by itself after the user had dragged it elsewhere.
  const positionRef = useRef(initialPosition);

  const currentChallenge = challengeEntries[currentPosition]?.[1];
  const iframeChallengeKey = `${currentPosition}:${currentChallenge?.challenge ?? ''}`;
  const isTextChallenge = currentChallenge?.type === 'text/plain';
  const isImageChallenge = currentChallenge?.type === 'image/png';
  const isIframeChallenge = currentChallenge?.type === 'url/iframe';

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const bind = useDrag(
    ({ active, event, offset: [ox, oy] }) => {
      if (active) {
        event.preventDefault();
        Object.assign(document.body.style, { userSelect: 'none', webkitUserSelect: 'none' });
      } else {
        Object.assign(document.body.style, { userSelect: '', webkitUserSelect: '' });
      }
      positionRef.current = { x: ox, y: oy };
      const node = nodeRef.current;
      if (node) {
        node.style.transform = `translate3d(${Math.round(ox)}px, ${Math.round(oy)}px, 0)`;
      }
    },
    {
      from: () => [positionRef.current.x, positionRef.current.y],
      filterTaps: true,
      bounds: undefined,
    },
  );

  const isValidAnswer = (index: number) => !!answers[index] && answers[index].trim() !== '';

  const onAnswersChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAnswers((prevAnswers) => {
      const updatedAnswers = [...prevAnswers];
      updatedAnswers[currentPosition] = e.target.value;
      return updatedAnswers;
    });
  };

  const onSubmit = () => {
    if (!publication) return;
    publishAnswers(publication, getAnswersByIndex(challengeEntries, answers), onAnswersFailed);
    setAnswers([]);
    closeModal();
  };

  const completeCurrentChallenge = useCallback(
    (challengeAnswers: string[]) => {
      if (!publication) return;
      const resolvedAnswers = challengeAnswers.length ? challengeAnswers : [''];
      const updatedAnswers = [...answers];
      resolvedAnswers.forEach((answer, index) => {
        updatedAnswers[currentPosition + index] = answer;
      });

      const nextPosition = currentPosition + resolvedAnswers.length;
      if (challengeEntries[nextPosition]) {
        setAnswers(updatedAnswers);
        setCurrentPosition(nextPosition);
        setReadyIframeChallengeKey('');
        return;
      }

      publishAnswers(publication, getAnswersByIndex(challengeEntries, updatedAnswers), onAnswersFailed);
      setAnswers([]);
      closeModal();
    },
    [answers, challengeEntries, closeModal, currentPosition, onAnswersFailed, publication],
  );

  const onIframeDone = useCallback(() => {
    if (!publication) return;
    completeCurrentChallenge(['']);
  }, [completeCurrentChallenge, publication]);

  const onIframeAutoComplete = useCallback(
    (challengeAnswers: string[]) => {
      if (!publication) return;
      completeCurrentChallenge(challengeAnswers);
    },
    [completeCurrentChallenge, publication],
  );

  const onIframeReady = useCallback(() => {
    setReadyIframeChallengeKey(iframeChallengeKey);
  }, [iframeChallengeKey]);

  const onEnterKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    if (!isValidAnswer(currentPosition)) return;
    if (challengeEntries[currentPosition + 1]) {
      setCurrentPosition((prev) => prev + 1);
    } else {
      onSubmit();
    }
  };

  useEffect(() => {
    const onEscapeKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        abandonModal();
      }
    };
    document.addEventListener('keydown', onEscapeKey);
    return () => document.removeEventListener('keydown', onEscapeKey);
  }, [abandonModal]);

  const getChallengeUrl = useCallback(() => {
    const iframeUrl = currentChallenge?.challenge;
    if (!iframeUrl) return '';
    return getReadableIframeUrl(iframeUrl);
  }, [currentChallenge]);
  const readableUrl = getChallengeUrl();

  if (!challengeEntries.length || !publication || !currentChallenge) {
    return null;
  }

  const isIframeVisible = isIframeChallenge && readyIframeChallengeKey === iframeChallengeKey;

  const containerClasses = [styles.container];
  if (isIframeVisible) {
    containerClasses.push(styles.iframeContainer);
  }

  const extraTitleParts: string[] = [];
  if (community) extraTitleParts.push(community);
  if (publicationType === 'vote' && votePreview) extraTitleParts.push(votePreview.trim());
  if (publication?.parentCid) extraTitleParts.push(parentAddress ? `reply ${parentAddress}` : 'reply');
  if (publicationContent && publicationType !== 'vote') extraTitleParts.push(publicationContent);

  const mobileY = isIframeVisible ? Math.max(10, (window.innerHeight - 600) / 2) : window.innerHeight / 2 - 200;
  const mobileTransform = isIframeVisible ? `translate3d(5px, ${Math.round(mobileY)}px, 0)` : `translate3d(-50%, ${Math.round(mobileY)}px, 0)`;
  const displayCommunityAddress = getDisplayCommunityAddress(shortCommunityAddress, communityAddress) || t('board');
  const iframeConfirmMessage = stripLegacyIframeConfirmDetails(
    t('iframe_challenge_confirm', {
      board: displayCommunityAddress,
      interpolation: { escapeValue: false },
      site: readableUrl || t('webpage'),
    }),
  );
  const challengeTitle = `Challenge for ${publicationType || t('post')}`;

  const publicationDetails = (
    <>
      <div className={styles.name}>
        <input type='text' aria-label={capitalize(t('name'))} value={stripTripcodeProof(displayName)?.trim() || capitalize(t('anonymous'))} disabled readOnly />
      </div>
      {title && (
        <div className={styles.subject}>
          <input type='text' aria-label={capitalize(t('subject'))} value={title} disabled readOnly />
        </div>
      )}
      {visibleContent && (
        <div className={styles.content}>
          <textarea aria-label={capitalize(t('comment'))} value={visibleContent} disabled readOnly cols={48} rows={4} wrap='soft' />
        </div>
      )}
      {link && (
        <div className={styles.link}>
          <input type='text' aria-label={capitalize(t('link'))} value={link} disabled readOnly />
        </div>
      )}
    </>
  );

  return (
    <div
      className={containerClasses.join(' ')}
      ref={nodeRef}
      role='dialog'
      aria-modal='true'
      aria-labelledby='challenge-modal-title'
      style={{
        top: 0,
        left: isMobile && !isIframeVisible ? '50%' : 0,
        transform: isMobile ? mobileTransform : `translate3d(${Math.round(initialPosition.x)}px, ${Math.round(initialPosition.y)}px, 0)`,
        zIndex,
        touchAction: 'none',
      }}
    >
      <div id='challenge-modal-title' className={`challengeHandle ${styles.title}`} {...(!isMobile ? bind() : {})}>
        {challengeTitle}
        <button type='button' className={styles.closeIcon} onClick={abandonModal} title='close' aria-label={t('close')} />
      </div>
      <div className={styles.publication}>
        {isIframeChallenge ? (
          <IframeChallenge
            key={currentPosition}
            challenge={currentChallenge?.challenge ?? ''}
            confirmMessage={iframeConfirmMessage}
            onDone={onIframeDone}
            onAutoComplete={onIframeAutoComplete}
            onReady={onIframeReady}
            openLabel={t('open_challenge')}
            rememberPermissionLabel={t('trusted_board_link_checkbox')}
            publicationDetails={publicationDetails}
          />
        ) : (
          <>
            {publicationDetails}
            <div className={styles.challengeContainer}>
              <input
                ref={inputRef}
                className={styles.challengeAnswer}
                type='text'
                aria-label={t('challenge_answer')}
                autoComplete='off'
                autoCorrect='off'
                spellCheck='false'
                placeholder='TYPE THE ANSWER HERE AND PRESS ENTER'
                onKeyDown={onEnterKey}
                onChange={onAnswersChange}
                value={answers[currentPosition] || ''}
              />
              <div className={styles.challengeMediaWrapper}>
                {isTextChallenge && <TextChallenge challenge={currentChallenge?.challenge ?? ''} />}
                {isImageChallenge && <ImageChallenge challenge={currentChallenge?.challenge ?? ''} />}
              </div>
            </div>
            <div className={styles.challengeFooter}>
              <div className={styles.counter}>{t('challenge_counter', { index: currentPosition + 1, total: challengeEntries.length })}</div>
              <span className={styles.buttons}>
                {!challengeEntries[currentPosition + 1] && (
                  <button type='button' onClick={onSubmit} disabled={!isValidAnswer(currentPosition)}>
                    {t('submit')}
                  </button>
                )}
                <button type='button' onClick={abandonModal}>
                  Cancel
                </button>
                {challengeEntries.length > 1 && (
                  <button type='button' disabled={!challengeEntries[currentPosition - 1]} onClick={() => setCurrentPosition((prev) => prev - 1)}>
                    {t('previous')}
                  </button>
                )}
                {challengeEntries[currentPosition + 1] && (
                  <button type='button' onClick={() => setCurrentPosition((prev) => prev + 1)}>
                    {t('next')}
                  </button>
                )}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const ChallengeModal = () => {
  const { challenges, removeChallenge, abandonCurrentChallenge } = useChallengesStore();
  const isOpen = !!challenges.length;
  const closeModal = () => removeChallenge();
  const abandonModal = () => {
    void abandonCurrentChallenge();
  };
  const current = challenges[0];
  const challenge = current?.challenge;
  const challengeId = current?.id ?? 0;

  return isOpen && challenge ? (
    <Challenge key={challengeId} challenge={challenge} closeModal={closeModal} abandonModal={abandonModal} onAnswersFailed={current?.onAnswersFailed} />
  ) : null;
};

export default ChallengeModal;
