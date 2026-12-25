import type { ForgeUploadAuthorizer } from '../../lib/forge-upload-authorization';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { type ChallengeAnswersByIndex, type CommentGalleryItem, useAccount } from '@bitsocial/bitsocial-react-hooks';
import { getExpiringMediaLinkAlert, getPublishFileDisplayName, getPublishLinkOptions } from '../../lib/utils/media-link-validation-utils';
import { getTwimgMediaFilePublishUrl } from '../../lib/utils/media-utils';
import {
  getEffectiveReplyLinkFeatures,
  getMaxGalleryItems,
  getNoReplyLinks,
  getPostFilesValidationError,
  getUploadedGalleryValidationError,
  getPublishLinkValidationError,
  getRequireReplyLink,
  getRequireReplyLinkIsMedia,
} from '../../lib/utils/publish-link-requirements';
import { createTrackedImport } from '../../lib/tracked-import';
import {
  type PostOptionsValidationError,
  POST_OPTIONS_VALIDATION_DELAY_MS,
  appendSageMarker,
  getContentWithPostOptions,
  getPostOptionsDirectoryCode,
  getPostOptionsValidationError,
  hasNonokoOption,
  isPostOptionsValidationError,
  isSageSupportedByBoard,
} from '../../lib/utils/post-options-utils';
import { NONOKO_REPLY_ROUTE_STATE } from '../../lib/utils/pending-post-route-state';
import { isMathDirectoryCode } from '../../lib/math-tags';
import { hasModQueueAccessRole } from '../../lib/utils/mod-access';
import { getModerationPostingRoleLabel } from '../../lib/utils/author-display-utils';
import { isAllView, isModView, isSubscriptionsView } from '../../lib/utils/view-utils';
import useSelectedTextStore from '../../stores/use-selected-text-store';
import useReplyModalStore, { type ReplyModalDraft } from '../../stores/use-reply-modal-store';
import { getShowUploadControls } from '../../lib/media-hosting/show-upload-controls';
import useMediaHostingStore from '../../stores/use-media-hosting-store';
import { useDirectories } from '../../hooks/use-directories';
import { useDirectoryEntry } from '../../hooks/use-directory-entry';
import usePublishReply from '../../hooks/use-publish-reply';
import useTripcodeNameField from '../../hooks/use-tripcode-name-field';
import useIsMobile from '../../hooks/use-is-mobile';
import useModalStackZIndex from '../../hooks/use-modal-stack-z-index';
import { useFileUpload } from '../../hooks/use-file-upload';
import useSpamBlockerPrecheck from '../../hooks/use-spam-blocker-precheck';
import usePostingAnonymityConfirm from '../../hooks/use-posting-anonymity-confirm';
import { useShowLinkField } from '../../hooks/use-show-link-field';
import { getFileAttachment, getFileDropHandlers, getFilePasteHandler, uploadGalleryAttachments } from '../../lib/media-hosting/attached-media';
import type { AttachedMedia } from '../../lib/media-hosting/types';
import { useVideoThumbnailLinkConversion } from '../../hooks/use-video-thumbnail-link-conversion';
import usePublishSubmissionGuard from '../../hooks/use-publish-submission-guard';
import { startPostingAnalytics, type PostingAnalyticsAttempt } from '../../lib/posting-analytics';
import { useCommunityField } from '../../hooks/use-stable-community';
import { OEKAKI_NO_UPLOAD_WARNING_TEXT } from '../../lib/oekaki/oekaki-copy';
import BbcodeEditorToolbar, { BbcodePreview } from '../bbcode-editor-toolbar';
import BoardOfflineAlert from '../board-offline-alert';
import LoadingEllipsis from '../loading-ellipsis';
import OekakiDrawingControls from '../oekaki-drawing-controls';
import PassNotice from '../pass-notice';
import PostOptionsErrorMessage from '../post-options-error-message';
import TexLogo from '../tex-logo';
import TexPreviewModal from '../tex-preview-modal';
import Tooltip from '../tooltip';
import { preloadMathJax } from '../../lib/mathjax/mathjax-typeset';
import { isDirectoryRoute } from '../../lib/utils/route-utils';
import styles from './reply-modal.module.css';
import capitalize from 'lodash/capitalize';
import debounce from 'lodash/debounce';
import { useSpring, animated } from '@react-spring/web';
import { useDrag } from '@use-gesture/react';

const loadCommentFlagSelection = createTrackedImport(() => import('../../lib/comment-flag-selection'));

const FILE_LINK_PLACEHOLDER = 'https://website.com/image.jpg';
const NO_FILES: AttachedMedia[] = [];
const REPLY_MODAL_POSITION_SESSION_STORAGE_KEY = '5chan:reply-modal-position';

type ReplyModalPosition = {
  left: number;
  top: number;
};

const getCenteredReplyModalPosition = (): ReplyModalPosition => ({
  left: Math.round(window.innerWidth / 2 - 150),
  top: Math.round(window.innerHeight / 2 - 200),
});

const readReplyModalPosition = (): ReplyModalPosition | null => {
  try {
    const storedPosition = window.sessionStorage.getItem(REPLY_MODAL_POSITION_SESSION_STORAGE_KEY);
    if (!storedPosition) return null;

    const parsedPosition = JSON.parse(storedPosition) as Partial<ReplyModalPosition>;
    if (typeof parsedPosition.left !== 'number' || typeof parsedPosition.top !== 'number') return null;
    if (!Number.isFinite(parsedPosition.left) || !Number.isFinite(parsedPosition.top)) return null;

    return {
      left: Math.round(parsedPosition.left),
      top: Math.round(parsedPosition.top),
    };
  } catch (error) {
    console.warn('Failed to read reply modal position from sessionStorage:', error);
    return null;
  }
};

const writeReplyModalPosition = (position: ReplyModalPosition) => {
  try {
    window.sessionStorage.setItem(REPLY_MODAL_POSITION_SESSION_STORAGE_KEY, JSON.stringify(position));
  } catch (error) {
    console.warn('Failed to save reply modal position to sessionStorage:', error);
  }
};

const shouldUseStoredReplyModalPosition = () => window.innerWidth >= 640;

const getInitialReplyModalPosition = (): ReplyModalPosition => {
  const centeredPosition = getCenteredReplyModalPosition();
  if (!shouldUseStoredReplyModalPosition()) return centeredPosition;

  return readReplyModalPosition() ?? centeredPosition;
};

interface ReplyModalProps {
  closeModal: () => void;
  locationDraftKey: string;
  showReplyModal: boolean;
  parentCid: string;
  parentNumber: number | null;
  threadNumber: number | null;
  postCid: string;
  scrollY: number;
  communityAddress: string;
}

const ReplyModal = ({ closeModal, locationDraftKey, showReplyModal, parentCid, parentNumber, threadNumber, postCid, scrollY, communityAddress }: ReplyModalProps) => {
  const { getCommentFlagOptionsForDirectory, getCommentFlagPublishOptionsForDirectory } = use(loadCommentFlagSelection());
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams();
  const isInAllView = isAllView(location.pathname);
  const isInModView = isModView(location.pathname);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, params);
  const directories = useDirectories();
  const directoryEntry = useDirectoryEntry(communityAddress, params?.boardIdentifier);
  const showSpoilerForReply = directoryEntry?.features?.noSpoilerReplies !== true;
  const postOptionsDirectoryCode = getPostOptionsDirectoryCode(directoryEntry, location.pathname);
  const showOekakiControls = postOptionsDirectoryCode === 'i' || directoryEntry?.directoryCode === 'i';
  const showTexButton = isMathDirectoryCode(postOptionsDirectoryCode) || isMathDirectoryCode(directoryEntry?.directoryCode);
  const communityFeatures = useCommunityField(communityAddress, (community) => community?.features);
  const communityChallenges = useCommunityField(communityAddress, (community) => community?.challenges);
  const isSageSupported = useCommunityField(communityAddress, isSageSupportedByBoard) ?? false;
  const replyLinkFeatures = getEffectiveReplyLinkFeatures(communityFeatures, directoryEntry?.features);
  const requireReplyLink = getRequireReplyLink(replyLinkFeatures);
  const requireReplyLinkIsMedia = getRequireReplyLinkIsMedia(replyLinkFeatures, isInAllView || isInSubscriptionsView);
  const noReplyLinks = getNoReplyLinks(replyLinkFeatures);
  const { isResolvingExternalQuotes, publishReply, publishReplyError, publishReplyStateMessage, resetPublishReplyOptions, replyIndex, setPublishReplyOptions } =
    usePublishReply({
      cid: parentCid,
      communityAddress,
      postCid,
      // The thread's inline reply form keeps its own entry under the thread's cid, which can be this parentCid.
      storeKey: `${parentCid}:reply-modal`,
    });
  const confirmPostingAnonymity = usePostingAnonymityConfirm(communityAddress);
  const account = useAccount();
  const { nameFieldValue, saveNameField, readNameField } = useTripcodeNameField(account);
  const accountAddress = account?.author?.address;
  const roles = useCommunityField(communityAddress, (community) => community?.roles);
  const accountRole = accountAddress ? roles?.[accountAddress]?.role : undefined;
  const flagContext = { publicationType: 'reply' as const, authorRole: accountAddress ? (accountRole ?? null) : undefined };
  const showBbcodeToolbar = hasModQueueAccessRole(accountRole);
  const moderationPostingRoleLabel = getModerationPostingRoleLabel({ address: accountAddress, role: accountRole });
  const moderationPostingWarning = showBbcodeToolbar && moderationPostingRoleLabel ? `warning: posting as ${moderationPostingRoleLabel}` : undefined;
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const setTextRef = useRef((element: HTMLTextAreaElement | null) => {
    textRef.current = element;
    if (!element) return;

    window.setTimeout(() => {
      if (textRef.current === element) {
        element.focus();
      }
    }, 0);
  });
  const urlRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLInputElement>(null);
  const flagRef = useRef<HTMLSelectElement>(null);
  const nonokoRedirectPathRef = useRef<string | null>(null);
  const lastSelectionStartRef = useRef(0);
  const lastSelectionEndRef = useRef(0);
  const initializedReplyContentKeyRef = useRef('');
  const { selectedText } = useSelectedTextStore();
  const modalState = useReplyModalStore((state) => state.modals[locationDraftKey]);
  const updateStoredDraft = useReplyModalStore((state) => state.updateDraft);
  const updateDraft = useCallback((nextDraft: Partial<ReplyModalDraft>) => updateStoredDraft(locationDraftKey, nextDraft), [locationDraftKey, updateStoredDraft]);
  const openEmpty = modalState?.openEmpty ?? false;
  const quoteInsertRequestId = modalState?.quoteInsertRequestId ?? 0;
  const quoteInsertNumber = modalState?.quoteInsertNumber ?? null;
  const quoteInsertSelectedText = modalState?.quoteInsertSelectedText ?? null;
  const draft = modalState?.draft;
  const flagOptions = getCommentFlagOptionsForDirectory(directoryEntry, communityChallenges, flagContext, draft?.flag);
  const uploadMode = useMediaHostingStore((state) => state.uploadMode);
  const canAttachFile = getShowUploadControls(uploadMode) && !noReplyLinks;
  // An attachment can only be swapped by choosing another file, so one the modal can no longer upload
  // (uploads turned off, or replies here cannot carry links) is ignored instead of left stuck in it.
  const attachment = canAttachFile ? draft?.attachment : undefined;
  const galleryAttachments = (attachment && draft?.galleryAttachments) || NO_FILES;
  // The gallery a submitted reply's files became, when the board did not accept that reply. It goes only with the link
  // its first file became, so a cleared link never sends it on its own.
  const draftGallery = draft?.gallery?.length ? draft.gallery : undefined;
  const getDraftGallery = (link: string) => (draftGallery && link && link === draft?.link.trim() ? draftGallery : undefined);
  const maxGalleryItems = getMaxGalleryItems(communityFeatures, true, !!params?.boardIdentifier && isDirectoryRoute(params.boardIdentifier, directories));
  const initialDraftRef = useRef(draft);
  const lastProcessedQuoteInsertRequestIdRef = useRef(quoteInsertRequestId);

  const [error, setError] = useState<string | PostOptionsValidationError | null>(null);
  const [lengthError, setLengthError] = useState<string | null>(null);
  const [url, setUrl] = useState(draft?.link ?? '');
  const [isBbcodePreviewing, setIsBbcodePreviewing] = useState(false);
  const [bbcodePreviewContent, setBbcodePreviewContent] = useState('');
  const [showTexPreview, setShowTexPreview] = useState(false);
  // Hiding the modal discards any open BBCode or TeX preview.
  const [wasReplyModalShown, setWasReplyModalShown] = useState(showReplyModal);
  if (wasReplyModalShown !== showReplyModal) {
    setWasReplyModalShown(showReplyModal);
    if (!showReplyModal) {
      setIsBbcodePreviewing(false);
      setBbcodePreviewContent('');
      setShowTexPreview(false);
    }
  }
  const { isPublishSubmissionInFlight, runPublishSubmission } = usePublishSubmissionGuard();
  const texButtonRef = useRef<HTMLButtonElement>(null);
  // Blur in the close handler so the TeX button doesn't keep a lingering focus state
  // (focus-visible promotion on Escape, focus-triggered tooltip) after the preview closes.
  const closeTexPreview = useCallback(() => {
    setShowTexPreview(false);
    texButtonRef.current?.blur();
  }, []);

  const checkContentLengthRef = useRef(
    debounce((content: string, t: TFunction) => {
      const length = content.trim().length;
      if (length > 2000) {
        setError(null);
        setLengthError(`${t('error')}: ${t('comment_field_too_long', { length })}`);
      } else {
        setLengthError(null);
      }
    }, 1000),
  );

  const checkPostOptionsRef = useRef(
    debounce((options: string, directoryCode: string | undefined, isSageSupported: boolean) => {
      const nextOptionsError = getPostOptionsValidationError(options, directoryCode, isSageSupported);
      if (nextOptionsError) {
        setLengthError(null);
        setError(nextOptionsError);
      }
    }, POST_OPTIONS_VALIDATION_DELAY_MS),
  );

  const onPublishReply = () =>
    runPublishSubmission(async () => {
      const attempt = startPostingAnalytics({ kind: 'reply' });
      let handedOff = false;
      let outcome: Parameters<PostingAnalyticsAttempt['finish']>[0] = 'post_validation_failed';
      try {
        await applyPendingConversion();

        const currentContent = textRef.current?.value || '';
        const { displayName: currentDisplayName, tripcodeSecret } = readNameField(nameRef.current?.value);
        const currentUrl = urlRef.current?.value.trim() || '';
        const currentOptions = optionsRef.current?.value || '';
        const currentOptionsError = getPostOptionsValidationError(currentOptions, postOptionsDirectoryCode, isSageSupported);
        const publishContent = getContentWithPostOptions(currentContent, currentOptions, postOptionsDirectoryCode);

        checkContentLengthRef.current.cancel();
        checkPostOptionsRef.current.cancel();
        setLengthError(null);
        nonokoRedirectPathRef.current = null;

        if (currentOptionsError) {
          setError(currentOptionsError);
          return;
        }

        if (!publishContent.trim() && !currentUrl && !attachment) {
          setError(t('error') + ': ' + t('empty_comment_alert'));
          return;
        }

        const linkValidationError =
          getPublishLinkValidationError({
            link: currentUrl,
            attachment,
            noLinks: noReplyLinks,
            requireLink: requireReplyLink,
            requireMedia: requireReplyLinkIsMedia,
            requiredLinkAlertKey: 'reply_link_required_alert',
            requiredMediaLinkAlertKey: 'reply_media_link_required_alert',
            noLinksAlertKey: 'reply_links_not_allowed_alert',
            t,
          }) ??
          (attachment
            ? getPostFilesValidationError([attachment, ...galleryAttachments], maxGalleryItems, t)
            : getUploadedGalleryValidationError(getDraftGallery(currentUrl), maxGalleryItems, t));
        if (linkValidationError) {
          setError(linkValidationError);
          return;
        }
        const expiringMediaLinkAlert = currentUrl ? getExpiringMediaLinkAlert(currentUrl, t) : null;
        if (expiringMediaLinkAlert) {
          setError(expiringMediaLinkAlert);
          return;
        }

        if (publishContent.trim().length > 2000) {
          setError(t('error') + ': ' + t('field_too_long'));
          return;
        }

        if (!confirmPostingAnonymity()) {
          outcome = 'post_cancelled';
          return;
        }

        const flagPublishOptions = getCommentFlagPublishOptionsForDirectory(directoryEntry, flagRef.current?.value, communityChallenges, flagContext);

        setError(null);
        // Upload only after every check passed, and after the board's spam blocker checked the reply, so a
        // rejected reply never leaves a file on the host.
        let challengeRequest: { challengeAnswers: ChallengeAnswersByIndex } | undefined;
        let authorizeForgeUpload: ForgeUploadAuthorizer | undefined;
        if (attachment) {
          outcome = 'post_precheck_failed';
          const precheck = await runSpamBlockerPrecheck({
            authorRole: accountRole,
            challenges: communityChallenges,
            publication: { content: publishContent, displayName: currentDisplayName, parentCid, postCid },
          });
          if (!isReplyFormActiveRef.current) {
            // Hiding or unmounting alone is not an explicit cancellation signal.
            handedOff = true;
            return;
          }
          if (precheck.status === 'stopped') {
            outcome = precheck.message ? 'post_precheck_failed' : 'post_cancelled';
            if (precheck.message) setError(`${t('error')}: ${precheck.message}`);
            return;
          }
          // Each pre-answer is keyed by its own challenge's index, so the pass joins the flag's answer.
          if (precheck.status === 'passed')
            challengeRequest = { challengeAnswers: { ...flagPublishOptions.challengeRequest?.challengeAnswers, ...precheck.challengeAnswers } };
          if (precheck.status === 'passed' || precheck.status === 'exempt') authorizeForgeUpload = precheck.authorizeForgeUpload;
        }
        outcome = 'post_upload_failed';
        const uploadedFiles = attachment ? await uploadAttachedFiles(attachment, galleryAttachments, authorizeForgeUpload) : undefined;
        if (uploadedFiles === null) {
          if (!isReplyFormActiveRef.current) handedOff = true;
          return;
        }

        nonokoRedirectPathRef.current = hasNonokoOption(currentOptions) ? `/${postOptionsDirectoryCode || params.boardIdentifier || communityAddress}` : null;
        handedOff = true;
        await publishReply(
          {
            displayName: currentDisplayName,
            // The empty and length checks above ignore the sage marker, like 4chan ignores the options field.
            content: appendSageMarker(publishContent, currentOptions),
            // Explicit even when absent, like the gallery: the publish store may still hold an earlier reply's link or spoiler.
            link: uploadedFiles ? uploadedFiles.link : getPublishLinkOptions(currentUrl, true).link,
            // Explicit even when absent: the publish store may still hold an earlier reply's gallery.
            gallery: uploadedFiles ? uploadedFiles.gallery : getDraftGallery(currentUrl),
            ...flagPublishOptions,
            spoiler: Boolean(draft?.spoiler),
            ...(challengeRequest ? { challengeRequest } : {}),
          },
          attempt,
          tripcodeSecret,
        );
      } finally {
        if (!handedOff) attempt.finish(outcome);
      }
    });

  useEffect(() => {
    if (typeof replyIndex === 'number') {
      const nonokoRedirectPath = nonokoRedirectPathRef.current;
      nonokoRedirectPathRef.current = null;
      resetPublishReplyOptions();
      closeModal();
      if (nonokoRedirectPath) {
        navigate(nonokoRedirectPath, { state: NONOKO_REPLY_ROUTE_STATE });
      }
    }
  }, [replyIndex, resetPublishReplyOptions, closeModal, navigate]);

  const nodeRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const zIndex = useModalStackZIndex(showReplyModal);
  const [initialModalPosition] = useState(getInitialReplyModalPosition);

  const [{ left, top }, api] = useSpring(
    () => ({
      from: initialModalPosition,
    }),
    [],
  );

  const bodySelectionStyleBeforeDragRef = useRef<{ userSelect: string; webkitUserSelect: string } | null>(null);

  const disableBodyTextSelection = () => {
    if (!bodySelectionStyleBeforeDragRef.current) {
      bodySelectionStyleBeforeDragRef.current = {
        userSelect: document.body.style.userSelect,
        webkitUserSelect: document.body.style.webkitUserSelect,
      };
    }
    Object.assign(document.body.style, { userSelect: 'none', webkitUserSelect: 'none' });
  };

  const restoreBodyTextSelection = () => {
    const previousStyle = bodySelectionStyleBeforeDragRef.current;
    Object.assign(document.body.style, {
      userSelect: previousStyle?.userSelect ?? '',
      webkitUserSelect: previousStyle?.webkitUserSelect ?? '',
    });
    bodySelectionStyleBeforeDragRef.current = null;
  };

  const bind = useDrag(
    ({ active, event, offset: [ox, oy] }) => {
      const nextLeft = Math.round(ox);
      const nextTop = Math.round(oy);

      if (active) {
        event.preventDefault();
        disableBodyTextSelection();
      } else {
        restoreBodyTextSelection();
        if (!isMobile) {
          writeReplyModalPosition({ left: nextLeft, top: nextTop });
        }
      }
      api.start({ left: nextLeft, top: nextTop, immediate: true });
    },
    {
      from: () => [left.get(), top.get()],
      filterTaps: true,
      bounds: undefined,
    },
  );

  useEffect(() => {
    const checkContentLength = checkContentLengthRef.current;
    const checkPostOptions = checkPostOptionsRef.current;

    return () => {
      checkContentLength.cancel();
      checkPostOptions.cancel();
      restoreBodyTextSelection();
    };
  }, []);

  useEffect(() => {
    if (nodeRef.current && isMobile) {
      const viewportHeight = window.innerHeight;
      const centeredPosition = Math.round(scrollY + viewportHeight / 2 - 300);
      api.start({ top: centeredPosition, immediate: true });
    }
  }, [api, isMobile, scrollY]);

  const parentCidRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!showReplyModal || isMobile) {
      return;
    }

    const closeReplyModalOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };

    document.addEventListener('keydown', closeReplyModalOnEscape);
    return () => document.removeEventListener('keydown', closeReplyModalOnEscape);
  }, [showReplyModal, isMobile, closeModal]);

  useEffect(() => {
    if (parentCidRef.current) {
      const cidWidth = parentCidRef.current.offsetWidth;
      parentCidRef.current.style.width = `${cidWidth}px`;
    }
  }, [parentCid]);

  useEffect(() => {
    if (textRef.current) {
      const len = textRef.current.value.length;
      textRef.current.setSelectionRange(len, len);
    }
  }, []);

  const defaultParentQuote = `>>${parentNumber ?? '?'}\n`;

  // Enable spellcheck after initial content is injected into the textarea.
  useEffect(() => {
    if (!showReplyModal || !textRef.current) {
      initializedReplyContentKeyRef.current = '';
      return;
    }

    const initialDraft = initialDraftRef.current;
    const initialContent = initialDraft?.content ?? (openEmpty ? selectedText || '' : `${defaultParentQuote}${selectedText || ''}`);
    const initialContentKey = `${parentCid}:${openEmpty ? 'empty' : 'quoted'}:${initialContent}`;
    if (initializedReplyContentKeyRef.current === initialContentKey) {
      return;
    }
    initializedReplyContentKeyRef.current = initialContentKey;

    textRef.current.spellcheck = false;
    textRef.current.value = initialContent;
    const len = textRef.current.value.length;
    lastSelectionStartRef.current = len;
    lastSelectionEndRef.current = len;
    const publishContent = getContentWithPostOptions(initialContent, optionsRef.current?.value || '', postOptionsDirectoryCode);
    setPublishReplyOptions({
      content: publishContent,
      ...(initialDraft?.link ? { link: initialDraft.link } : {}),
      ...(initialDraft?.spoiler ? { spoiler: true } : {}),
    });
    checkContentLengthRef.current(publishContent, t);

    const spellcheckTimeout = window.setTimeout(() => {
      if (textRef.current) {
        textRef.current.spellcheck = true;
      }
    }, 100);

    return () => {
      window.clearTimeout(spellcheckTimeout);
    };
  }, [showReplyModal, parentCid, openEmpty, defaultParentQuote, selectedText, postOptionsDirectoryCode, setPublishReplyOptions, t]);

  useEffect(() => {
    if (!showReplyModal) {
      checkContentLengthRef.current.cancel();
      checkPostOptionsRef.current.cancel();
    }
  }, [showReplyModal]);

  const handleContentInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    lastSelectionStartRef.current = e.currentTarget.selectionStart ?? e.currentTarget.value.length;
    lastSelectionEndRef.current = e.currentTarget.selectionEnd ?? lastSelectionStartRef.current;
  };

  const handleContentValueChange = (content: string, selectionStart?: number, selectionEnd?: number, options = optionsRef.current?.value || '') => {
    updateDraft({ content });
    if (isBbcodePreviewing) {
      setBbcodePreviewContent(content);
    }
    if (typeof selectionStart === 'number') {
      lastSelectionStartRef.current = selectionStart;
      lastSelectionEndRef.current = selectionEnd ?? selectionStart;
    }
    const publishContent = getContentWithPostOptions(content, options, postOptionsDirectoryCode);
    setPublishReplyOptions({ content: publishContent });
    checkContentLengthRef.current(publishContent, t);
  };

  const handleOptionsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const options = e.target.value;
    updateDraft({ options });
    handleContentValueChange(textRef.current?.value || '', undefined, undefined, options);
    setError((currentError) => (isPostOptionsValidationError(currentError) ? null : currentError));
    checkPostOptionsRef.current(options, postOptionsDirectoryCode, isSageSupported);
  };

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    handleContentValueChange(e.target.value);
  };

  const handleBbcodePreviewToggle = () => {
    if (isBbcodePreviewing) {
      setIsBbcodePreviewing(false);
      window.requestAnimationFrame(() => textRef.current?.focus());
      return;
    }

    setBbcodePreviewContent(textRef.current?.value ?? '');
    setIsBbcodePreviewing(true);
  };

  const setLinkValue = (nextUrl: string) => {
    setUrl(nextUrl);
    updateDraft({ link: nextUrl });
    setPublishReplyOptions({ link: nextUrl });
  };

  const handleConvertedContentChange = (content: string, selectionStart: number, selectionEnd: number) => {
    if (textRef.current) {
      textRef.current.setSelectionRange(selectionStart, selectionEnd);
    }
    handleContentValueChange(content, selectionStart, selectionEnd);
  };

  const {
    applyPendingConversion,
    cancelPendingConversion,
    notice: thumbnailConversion,
    queueLinkConversion,
  } = useVideoThumbnailLinkConversion({
    enabled: !noReplyLinks,
    onContentChange: handleConvertedContentChange,
    onLinkChange: setLinkValue,
    textRef,
    urlRef,
  });

  const handleLinkChange = (nextUrl: string) => {
    setLinkValue(nextUrl);
    // A comment carries one link, so a typed link replaces the attached files, as chosen files replace the link,
    // and any edit to the link drops the gallery uploaded with it.
    if ((attachment && nextUrl.trim()) || draftGallery) updateDraft({ attachment: undefined, galleryAttachments: undefined, gallery: undefined });
    if (queueLinkConversion(nextUrl)) {
      setError(null);
    }
  };

  // Mirror the inline post form: normalize twimg `?format=` links to their `.jpg`/`.png` form once
  // the field loses focus, so the conversion that happens at publish time is visible in the input.
  const handleLinkBlur = () => {
    const currentValue = urlRef.current?.value ?? '';
    const twimgPublishUrl = getTwimgMediaFilePublishUrl(currentValue);
    if (twimgPublishUrl && twimgPublishUrl !== currentValue) {
      if (urlRef.current) {
        urlRef.current.value = twimgPublishUrl;
      }
      setLinkValue(twimgPublishUrl);
    }
  };

  useEffect(() => {
    const canInsertQuote = showReplyModal && quoteInsertRequestId !== 0 && !!textRef.current;

    const textarea = textRef.current;
    if (!canInsertQuote || !textarea) {
      return;
    }

    // Guard: skip if we already processed this exact request id.
    // setPublishReplyOptions identity changes after each call (store update -> new content -> new useCallback),
    // which re-triggers this effect. Without this guard, that creates an infinite update loop.
    if (quoteInsertRequestId === lastProcessedQuoteInsertRequestIdRef.current) {
      return;
    }
    lastProcessedQuoteInsertRequestIdRef.current = quoteInsertRequestId;

    const quote = `>>${quoteInsertNumber ?? '?'}`;
    const selectedQuote = quoteInsertSelectedText?.trimEnd() || '';
    const isFocused = document.activeElement === textarea;
    const rawStart = isFocused ? (textarea.selectionStart ?? textarea.value.length) : lastSelectionStartRef.current;
    const selectionEnd = isFocused ? (textarea.selectionEnd ?? rawStart) : lastSelectionEndRef.current;
    const start = Math.max(rawStart, 0);
    const end = Math.max(selectionEnd, 0);
    const before = textarea.value.slice(0, start);
    const after = textarea.value.slice(end);
    const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
    let insertion = `${needsLeadingNewline ? '\n' : ''}${quote}\n`;
    if (selectedQuote) {
      insertion += `${selectedQuote}\n`;
    }
    const nextValue = `${before}${insertion}${after}`;

    textarea.value = nextValue;
    const nextCursor = before.length + insertion.length;
    textarea.focus();
    textarea.setSelectionRange(nextCursor, nextCursor);
    lastSelectionStartRef.current = nextCursor;
    lastSelectionEndRef.current = nextCursor;

    const publishContent = getContentWithPostOptions(nextValue, optionsRef.current?.value || '', postOptionsDirectoryCode);
    updateDraft({ content: nextValue });
    setPublishReplyOptions({ content: publishContent });
    checkContentLengthRef.current(publishContent, t);
  }, [showReplyModal, quoteInsertRequestId, quoteInsertNumber, quoteInsertSelectedText, postOptionsDirectoryCode, setPublishReplyOptions, t, updateDraft]);

  const { isUploading: isUploadingFile, uploadPhase, chooseFile, chooseFiles, uploadAttachment } = useFileUpload();
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const isUploading = isUploadingFile || isUploadingFiles;
  const runSpamBlockerPrecheck = useSpamBlockerPrecheck({ communityAddress });
  const isReplyFormActiveRef = useRef(false);
  useEffect(() => {
    isReplyFormActiveRef.current = showReplyModal;
    return () => {
      isReplyFormActiveRef.current = false;
    };
  }, [showReplyModal]);
  const clearLink = () => {
    cancelPendingConversion();
    setLinkValue('');
    if (urlRef.current) {
      urlRef.current.value = '';
    }
  };
  // The last error about chosen files, which choosing files that the reply can send clears.
  const fileErrorRef = useRef<string | null>(null);
  const showFileError = (fileError: string) => {
    fileErrorRef.current = fileError;
    setError(fileError);
  };
  // A Bitsocial comment carries one link, so attached files replace the link field's value: the first file
  // becomes the link and the others, on a board that takes them, the comment's gallery.
  const attachMediaFiles = (files: AttachedMedia[]) => {
    if (!canAttachFile || files.length === 0) return;
    const filesError = getPostFilesValidationError(files, maxGalleryItems, t);
    if (filesError) {
      showFileError(filesError);
      return;
    }
    clearLink();
    updateDraft({ attachment: files[0], galleryAttachments: files.length > 1 ? files.slice(1) : undefined, gallery: undefined });
    setError((currentError) => (currentError === fileErrorRef.current ? null : currentError));
  };
  const handleChooseFile = async () => {
    if (maxGalleryItems > 0) {
      attachMediaFiles(await chooseFiles());
      return;
    }
    const chosen = await chooseFile();
    if (chosen) attachMediaFiles([chosen]);
  };
  const handleDetachDrawing = (file: File) => {
    if (draft?.attachment?.kind === 'file' && draft.attachment.file === file) {
      updateDraft({ attachment: undefined });
    }
  };
  // Uploads the attached files once the reply is submitted, the first as its link and the rest as its gallery, and
  // keeps them in the form, so a retry after a failed publish does not upload the files again.
  const uploadAttachedFiles = async (
    media: AttachedMedia,
    galleryMedia: AttachedMedia[],
    authorizeForgeUpload?: ForgeUploadAuthorizer,
  ): Promise<{ link: string; gallery: CommentGalleryItem[] | undefined } | null> => {
    // The modal stays locked from the first file to the last, so nothing chosen between two uploads is lost.
    setIsUploadingFiles(true);
    try {
      const upload = (attachment: AttachedMedia) => uploadAttachment(attachment, undefined, authorizeForgeUpload);
      const uploaded = await upload(media);
      // A modal closed during the upload must not publish, nor leave its link in the shared publish store.
      if (!uploaded || !isReplyFormActiveRef.current) return null;
      const galleryItems = await uploadGalleryAttachments(galleryMedia, upload, () => isReplyFormActiveRef.current);
      if (!galleryItems || !isReplyFormActiveRef.current) return null;
      const gallery = galleryItems.length > 0 ? galleryItems : undefined;
      updateDraft({ attachment: undefined, galleryAttachments: undefined, gallery });
      setLinkValue(uploaded.url);
      if (urlRef.current) {
        urlRef.current.value = uploaded.url;
      }
      return { link: uploaded.url, gallery };
    } finally {
      setIsUploadingFiles(false);
    }
  };
  const showLinkField = useShowLinkField({ requireMediaLink: requireReplyLinkIsMedia });
  const uploadedGallery = getDraftGallery(url.trim());
  const chosenFileNames = attachment
    ? [attachment, ...galleryAttachments].map((media) => media.name)
    : uploadedGallery
      ? [url, ...uploadedGallery.map((item) => item.url)]
      : [];
  const displayedFileName =
    chosenFileNames.length > 1 ? t('files_chosen', { count: chosenFileNames.length }) : getPublishFileDisplayName(url, attachment?.name, requireReplyLinkIsMedia);
  const thumbnailConversionNotice = !thumbnailConversion
    ? null
    : thumbnailConversion.site === 'vimeo'
      ? t('vimeo_thumbnail_link_conversion_notice', { count: thumbnailConversion.countdown })
      : t('youtube_thumbnail_link_conversion_notice', { count: thumbnailConversion.countdown });

  const modalContent = (
    <animated.div
      className={styles.container}
      ref={nodeRef}
      role='dialog'
      aria-modal='true'
      aria-labelledby='reply-modal-title'
      style={{
        left,
        top,
        zIndex,
        touchAction: 'none',
      }}
    >
      <div id='reply-modal-title' className={`replyModalHandle ${styles.title}`} {...(!isMobile ? bind() : {})}>
        {showTexButton && !isMobile && (
          <Tooltip content={t('preview_tex_equations')} className={styles.texButtonTooltip}>
            <button
              ref={texButtonRef}
              type='button'
              className={styles.texButton}
              onClick={(e) => {
                e.stopPropagation();
                preloadMathJax();
                setShowTexPreview(true);
              }}
              aria-label={t('preview_tex_equations')}
            >
              <TexLogo />
            </button>
          </Tooltip>
        )}
        {t('reply_to_no', { no: threadNumber ?? '?' })}
        <button
          type='button'
          className={styles.closeIcon}
          onClick={(e) => {
            e.stopPropagation();
            closeModal();
          }}
          title='close'
          aria-label={t('close')}
        />
      </div>
      {/* Locks the fields while the attachment uploads, so the reply cannot change after it was submitted. */}
      <fieldset
        className={styles.uploadLock}
        disabled={isUploading}
        {...getFileDropHandlers(
          attachMediaFiles,
          canAttachFile && !isUploading,
          () => showFileError(`${t('error')}: ${t('unsupported_file_type_alert')}`),
          maxGalleryItems > 0,
        )}
      >
        <div className={styles.name}>
          <input
            key={account?.id ?? account?.name ?? account?.author?.address}
            type='text'
            ref={nameRef}
            aria-label={t('name')}
            defaultValue={nameFieldValue}
            placeholder={nameFieldValue ? undefined : capitalize(t('name'))}
            onChange={(e) => {
              setPublishReplyOptions({ displayName: saveNameField(e.target.value) });
            }}
          />
        </div>
        <div className={styles.options}>
          <input
            type='text'
            ref={optionsRef}
            aria-label={t('options')}
            placeholder={capitalize(t('options'))}
            autoCorrect='off'
            autoComplete='off'
            spellCheck='false'
            defaultValue={draft?.options}
            onChange={handleOptionsChange}
          />
        </div>
        <div className={styles.content}>
          {showBbcodeToolbar && (
            <BbcodeEditorToolbar
              textareaRef={textRef}
              onChange={handleContentValueChange}
              isPreviewing={isBbcodePreviewing}
              onPreviewToggle={handleBbcodePreviewToggle}
            />
          )}
          {showBbcodeToolbar && isBbcodePreviewing && <BbcodePreview content={bbcodePreviewContent} postCid={postCid} communityAddress={communityAddress} />}
          <textarea
            cols={48}
            rows={4}
            wrap='soft'
            ref={setTextRef.current}
            aria-label={t('comment')}
            spellCheck={true}
            hidden={showBbcodeToolbar && isBbcodePreviewing}
            onInput={handleContentInput}
            onChange={handleContentChange}
            onPaste={getFilePasteHandler(attachMediaFiles, canAttachFile, () => showFileError(`${t('error')}: ${t('unsupported_file_type_alert')}`), maxGalleryItems > 0)}
            onSelect={(e) => {
              lastSelectionStartRef.current = e.currentTarget.selectionStart ?? e.currentTarget.value.length;
              lastSelectionEndRef.current = e.currentTarget.selectionEnd ?? lastSelectionStartRef.current;
            }}
            onBlur={(e) => {
              lastSelectionStartRef.current = e.currentTarget.selectionStart ?? e.currentTarget.value.length;
              lastSelectionEndRef.current = e.currentTarget.selectionEnd ?? lastSelectionStartRef.current;
            }}
          />
        </div>
        {/* Hidden rather than unmounted: publishing and uploads read and write the input through urlRef. */}
        <div className={styles.link} hidden={!showLinkField}>
          <input
            type='text'
            ref={urlRef}
            aria-label={requireReplyLinkIsMedia ? t('link_to_file') : t('link')}
            placeholder={requireReplyLinkIsMedia ? FILE_LINK_PLACEHOLDER : capitalize(t('link'))}
            disabled={isUploading || thumbnailConversion !== null || noReplyLinks}
            defaultValue={draft?.link}
            onChange={(e) => {
              handleLinkChange(e.target.value);
            }}
            onBlur={handleLinkBlur}
          />
        </div>
        {showOekakiControls && !noReplyLinks && (
          <div className={styles.oekakiRow}>
            <span className={styles.oekakiLabel}>Draw</span>
            <OekakiDrawingControls
              className={styles.oekakiControls}
              disabled={isUploading}
              canAttach={canAttachFile}
              onAttachDrawing={(file) => attachMediaFiles([getFileAttachment(file)])}
              onDetachDrawing={handleDetachDrawing}
            />
          </div>
        )}
        {showOekakiControls && !noReplyLinks && !canAttachFile ? <div className={styles.oekakiWarning}>{OEKAKI_NO_UPLOAD_WARNING_TEXT}</div> : null}
        {flagOptions.length > 0 && (
          <div>
            <select
              key={flagOptions
                .filter((option) => !option.disabled)
                .map((option) => option.value)
                .join('|')}
              name='flag'
              aria-label={t('flag')}
              className={styles.flagSelector}
              ref={flagRef}
              defaultValue={draft?.flag ?? flagOptions[0]?.value}
              onChange={(event) => updateDraft({ flag: event.target.value })}
            >
              {flagOptions.map((option) => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className={styles.footer}>
          {isUploading ? (
            // The file controls are disabled during the upload, so they give way and the status reads in full in this narrow footer.
            <span className={styles.uploadStatus}>
              <LoadingEllipsis string={t(uploadPhase === 'checking' ? 'running_automated_checks' : 'uploading')} />
            </span>
          ) : (
            <>
              {canAttachFile && (
                <span className={styles.uploadContainer}>
                  <span className={styles.uploadButton}>
                    <button type='button' onClick={handleChooseFile}>
                      {t('choose_file')}
                    </button>
                  </span>
                  <span className={styles.uploadFileName} title={chosenFileNames.length > 1 ? chosenFileNames.join('\n') : displayedFileName || t('no_file_chosen')}>
                    {displayedFileName || t('no_file_chosen')}
                  </span>
                </span>
              )}
              {showSpoilerForReply && (
                <span className={styles.spoilerButton}>
                  [
                  <label>
                    <input
                      type='checkbox'
                      aria-label={capitalize(t('spoiler'))}
                      defaultChecked={draft?.spoiler}
                      onChange={(e) => {
                        updateDraft({ spoiler: e.target.checked });
                        setPublishReplyOptions({ spoiler: e.target.checked });
                      }}
                    />
                    {capitalize(t('spoiler'))}?
                  </label>
                  ]
                </span>
              )}
            </>
          )}
          <button className={styles.publishButton} disabled={isResolvingExternalQuotes || isPublishSubmissionInFlight} type='button' onClick={onPublishReply}>
            {t('post')}
          </button>
        </div>
        <PassNotice />
        {moderationPostingWarning ? <div className={styles.error}>{moderationPostingWarning}</div> : null}
        {thumbnailConversionNotice ? (
          <div className={styles.error} aria-live='polite'>
            {thumbnailConversionNotice}
          </div>
        ) : lengthError ? (
          <div className={styles.error}>{lengthError}</div>
        ) : error ? (
          <div className={styles.error}>{isPostOptionsValidationError(error) ? <PostOptionsErrorMessage error={error} directories={directories} /> : error}</div>
        ) : (
          publishReplyError && <div className={styles.error}>{publishReplyError}</div>
        )}
        {publishReplyStateMessage && <div className={styles.status}>{publishReplyStateMessage}</div>}
        <BoardOfflineAlert className={styles.offlineBoard} hidden={isInAllView || isInSubscriptionsView || isInModView} communityAddress={communityAddress} />
      </fieldset>
    </animated.div>
  );

  return (
    showReplyModal && (
      <>
        {modalContent}
        {showTexPreview && <TexPreviewModal closeModal={closeTexPreview} />}
      </>
    )
  );
};

export default ReplyModal;
