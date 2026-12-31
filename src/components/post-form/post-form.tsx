import type { ForgeUploadAuthorizer } from '../../lib/forge-upload-authorization';
import { type ReactNode, type Ref, Suspense, use, useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Trans, useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  type ChallengeAnswersByIndex,
  Comment,
  CommentGalleryItem,
  useAccount,
  useAccountComment,
  useCommunity,
  useEditedComment,
} from '@bitsocial/bitsocial-react-hooks';
import getShortAddress from '../../lib/get-short-address';
import { communitiesPagesStore as useCommunitiesPagesStore } from '../../lib/bitsocial-internals/stores';
import { getDisplayMediaInfoType, getLinkMediaInfo, getTwimgMediaFilePublishUrl } from '../../lib/utils/media-utils';
import {
  canLoadMediaLinkInBrowser,
  getExpiringMediaLinkAlert,
  getPublishFileDisplayName,
  getPublishLinkOptions,
  isPublishFileMediaType,
  requiresBrowserMediaLoadValidation,
} from '../../lib/utils/media-link-validation-utils';
import {
  getEffectivePostLinkFeatures,
  getEffectiveReplyLinkFeatures,
  getMaxGalleryItems,
  getNoReplyLinks,
  getPostFilesValidationError,
  getUploadedGalleryValidationError,
  getPublishLinkValidationError,
  getRequirePostLink,
  getRequirePostLinkIsMedia,
  getRequireReplyLink,
  getRequireReplyLinkIsMedia,
} from '../../lib/utils/publish-link-requirements';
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
import { truncateWithEllipsisInMiddle } from '../../lib/utils/string-utils';
import { getHostname, isValidURL } from '../../lib/utils/url-utils';
import { getModerationPostingRoleLabel } from '../../lib/utils/author-display-utils';
import { hasModQueueAccessRole } from '../../lib/utils/mod-access';
import { getPageDraftKey } from '../../lib/utils/location-draft-utils';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getNonokoPendingRouteState, getPendingPostRoutePost, NONOKO_REPLY_ROUTE_STATE, PENDING_UPLOAD_POST_PATH } from '../../lib/utils/pending-post-route-state';
import { getBoardPath, isDirectoryRoute } from '../../lib/utils/route-utils';
import { getBoardCategoryCommunities } from '../../lib/utils/board-category-communities';
import { useBoardCategoryFromSearch } from '../../hooks/use-saved-multiboards';
import { isAllView, isCatalogView, isModQueueView, isModView, isPostPageView, isSubscriptionsView } from '../../lib/utils/view-utils';
import type { ChallengeContext } from '../../lib/challenge-exclusion';
import type { CommentFlagSelectOption } from '../../lib/comment-flag-selection';
import { createTrackedImport } from '../../lib/tracked-import';
import { markImportFailures } from '../../lib/import-failures';
import { usePromiseResult } from '../../hooks/use-promise-result';
import { hasCommentFlagsForDirectory } from '../../lib/board-flags';
import { hasPublicFlagPolicy } from '../../lib/flag-challenge-policy';
import { FLASH_TAG_OPTIONS, getFlashTagPublishOptionsForDirectoryCode, isFlashDirectoryCode, type FlashTagOption } from '../../lib/flash-tags';
import { isMathDirectoryCode } from '../../lib/math-tags';
import { isCodeTagDirectoryCode } from '../../lib/code-tags';
import { useAccountCommunityAddresses } from '../../hooks/use-account-community-addresses';
import { useDirectories } from '../../hooks/use-directories';
import { useDirectoryEntry } from '../../hooks/use-directory-entry';
import { useCommunityIdentifier } from '../../hooks/use-community-identifiers';
import { useCommunityField } from '../../hooks/use-stable-community';
import useIsMobile from '../../hooks/use-is-mobile';
import { useResolvedCommunityAddress } from '../../hooks/use-resolved-community-address';
import { normalizeAccountCommentIndex } from '../../lib/utils/account-comment-index-utils';
import useFetchGifFirstFrame from '../../hooks/use-fetch-gif-first-frame';
import { useVideoThumbnailLinkConversion } from '../../hooks/use-video-thumbnail-link-conversion';
import usePublishSubmissionGuard from '../../hooks/use-publish-submission-guard';
import { startPostingAnalytics, type PostingAnalyticsAttempt } from '../../lib/posting-analytics';
import usePublishPost from '../../hooks/use-publish-post';
import usePublishReply from '../../hooks/use-publish-reply';
import useTripcodeNameField from '../../hooks/use-tripcode-name-field';
import { useFileUpload } from '../../hooks/use-file-upload';
import useSpamBlockerPrecheck from '../../hooks/use-spam-blocker-precheck';
import usePostingAnonymityConfirm from '../../hooks/use-posting-anonymity-confirm';
import { useShowLinkField } from '../../hooks/use-show-link-field';
import { getFileAttachment, getFileDropHandlers, getFilePasteHandler, uploadGalleryAttachments, type FilePasteEvent } from '../../lib/media-hosting/attached-media';
import type { AttachedMedia, UploadPhase } from '../../lib/media-hosting/types';
import { getShowUploadControls } from '../../lib/media-hosting/show-upload-controls';
import { OEKAKI_NO_UPLOAD_WARNING_TEXT } from '../../lib/oekaki/oekaki-copy';
import { isCommentArchived } from '../../lib/utils/comment-moderation-utils';
import useMediaHostingStore from '../../stores/use-media-hosting-store';
import usePendingPostNavigationStore from '../../stores/use-pending-post-navigation-store';
import usePendingUploadPostStore from '../../stores/use-pending-upload-post-store';
import usePostFormDraftsStore, { EMPTY_POST_FORM_STATE, type PostFormDraft } from '../../stores/use-post-form-drafts-store';
import BoardOfflineAlert from '../board-offline-alert';
import BoardReachabilityAlert from '../board-reachability-alert';
import BbcodeEditorToolbar, { BbcodePreview } from '../bbcode-editor-toolbar';
import LoadingEllipsis from '../loading-ellipsis';
import ImportErrorBoundary from '../import-error-boundary';
import OekakiDrawingControls from '../oekaki-drawing-controls';
import TexLogo from '../tex-logo';
import PassNotice from '../pass-notice';
import PostOptionsErrorMessage from '../post-options-error-message';
import styles from './post-form.module.css';
import capitalize from 'lodash/capitalize';
import debounce from 'lodash/debounce';

// A slow preview must never suspend the editor or discard a draft.
const loadVerification = createTrackedImport(() => import('../board-verification'));
const Verification = ({ communityAddress, context }: { communityAddress: string; context: ChallengeContext }) => {
  const { PostingVerification } = use(loadVerification());
  // A board selected in a multiboard may not be loaded by the feed yet.
  const identifier = useCommunityIdentifier(communityAddress);
  const community = useCommunity(identifier ? { community: identifier } : undefined);
  return <PostingVerification community={community} context={context} />;
};

// Only flag boards need the picker. Keep their Post button disabled until the author can see the selection.
const importFlags = markImportFailures(() => import('../../lib/comment-flag-selection'));
const fetchFlags = () => importFlags().catch((error: unknown) => ({ error }));
let flagsPromise: ReturnType<typeof fetchFlags> | undefined;
const loadFlags = () => (flagsPromise ??= fetchFlags());

const FILE_LINK_PLACEHOLDER = 'https://website.com/image.jpg';
const POST_FORM_FILE_DISPLAY_MAX_LENGTH = 28;
const NO_FILES: AttachedMedia[] = [];
const NO_FILE_NAMES: string[] = [];

type LinkMediaLoadStatus = 'loading' | 'ready' | 'error';
type SettledLinkMediaLoadStatus = Exclude<LinkMediaLoadStatus, 'loading'>;

interface LinkMediaLoadResult {
  link: string;
  status: SettledLinkMediaLoadStatus;
}

const getLinkMediaLoadStatus = (link: string, result: LinkMediaLoadResult | null): LinkMediaLoadStatus | null => {
  const normalizedLink = link.trim();
  if (!normalizedLink || !requiresBrowserMediaLoadValidation(normalizedLink)) {
    return null;
  }
  return result?.link.trim() === normalizedLink ? result.status : 'loading';
};

const getLinkMediaLoadError = (link: string, t: TFunction): string => {
  const hostname = getHostname(link);
  return hostname ? `${t('error')}: ${t('image_cannot_be_embedded', { host: hostname })}.` : `${t('error')}: ${t('media_failed_to_load')}.`;
};

const mergeFlairs = (...flairGroups: Array<Comment['flairs'] | undefined>): Comment['flairs'] | undefined => {
  const flairs = flairGroups.flatMap((group) => (Array.isArray(group) ? group : []));
  return flairs.length > 0 ? flairs : undefined;
};

const getPostFormFileDisplayLabel = (url: string, attachedFileName: string | undefined, noFileLabel: string, requireFile: boolean): string => {
  const raw = getPublishFileDisplayName(url, attachedFileName, requireFile);
  if (!raw) return noFileLabel;
  return truncateWithEllipsisInMiddle(raw, POST_FORM_FILE_DISPLAY_MAX_LENGTH);
};

export const LinkTypePreviewer = ({
  link,
  requireFile = false,
  settledMediaLoadResult,
  onMediaLoadStatusChange,
}: {
  link: string;
  requireFile?: boolean;
  settledMediaLoadResult?: LinkMediaLoadResult | null;
  onMediaLoadStatusChange?: (link: string, status: SettledLinkMediaLoadStatus) => void;
}) => {
  const { t } = useTranslation();
  const mediaInfo = getLinkMediaInfo(link);
  const rawType = mediaInfo?.type;
  let type = rawType;
  const [localMediaLoadResult, setLocalMediaLoadResult] = useState<LinkMediaLoadResult | null>(null);
  const mediaLoadStatus = getLinkMediaLoadStatus(link, settledMediaLoadResult ?? localMediaLoadResult);
  const { status: gifFrameStatus } = useFetchGifFirstFrame(type === 'gif' ? mediaInfo?.url : undefined);

  const settleMediaLoad = (status: SettledLinkMediaLoadStatus) => {
    setLocalMediaLoadResult({ link, status });
    onMediaLoadStatusChange?.(link, status);
  };

  if (requireFile && isValidURL(link) && !isPublishFileMediaType(type)) {
    return <span className={styles.linkTypeError}>{t('not_a_file')}</span>;
  }

  if (mediaLoadStatus === 'error') {
    return (
      <span className={styles.linkTypeError} role='alert'>
        {t('failed')}
      </span>
    );
  }

  if (type === 'gif' && gifFrameStatus === 'ready') {
    type = t('animated_gif');
  } else if (type === 'gif') {
    type = t('gif');
  } else if (type) {
    type = getDisplayMediaInfoType(type, t);
  }

  return (
    <>
      {isValidURL(link) ? `${t('file')}: ${type}` : t('invalid_url')}
      {mediaLoadStatus === 'loading' ? ` (${t('loading')})` : null}
      {(rawType === 'image' || rawType === 'gif') && (
        <img hidden src={mediaInfo?.url} alt='' onLoad={() => settleMediaLoad('ready')} onError={() => settleMediaLoad('error')} />
      )}
    </>
  );
};

interface PostFormFieldsProps {
  t: TFunction;
  account: ReturnType<typeof useAccount>;
  displayName: string | undefined;
  saveNameField: (value: string) => string | undefined;
  nameRef: Ref<HTMLInputElement>;
  bbcodePreviewContent: string;
  isInPostView: boolean;
  isBbcodePreviewing: boolean;
  postCid: string;
  subjectRef: React.Ref<HTMLInputElement>;
  optionsRef: React.RefObject<HTMLInputElement | null>;
  flagRef: React.RefObject<HTMLSelectElement | null>;
  flashTagRef: React.RefObject<HTMLSelectElement | null>;
  textRef: React.RefObject<HTMLTextAreaElement | null>;
  urlRef: React.Ref<HTMLInputElement>;
  url: string;
  handleContentChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  handleContentPaste: (e: FilePasteEvent) => void;
  handleContentValueChange: (content: string, options?: string) => void;
  handleLinkChange: (link: string) => void;
  handleLinkBlur: () => void;
  handleOptionsChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  disableLinkInput: boolean;
  mediaLoadResult: LinkMediaLoadResult | null;
  onMediaLoadStatusChange: (link: string, status: SettledLinkMediaLoadStatus) => void;
  setPublishPostOptions: (opts: Record<string, unknown>) => void;
  setPublishReplyOptions: (opts: Record<string, unknown>) => void;
  isUploading: boolean;
  uploadPhase: UploadPhase | null;
  attachedFileName: string | undefined;
  /** Every file the post sends, when it sends several. */
  chosenFileNames: string[];
  showLinkField: boolean;
  showUploadControls: boolean;
  showOekakiControls: boolean;
  showSpoilerForPost: boolean;
  showSpoilerForReply: boolean;
  isInAllView: boolean;
  isInSubscriptionsView: boolean;
  isInModView: boolean;
  directories: ReturnType<typeof useDirectories>;
  accountCommunityAddresses: string[];
  subscriptions: string[];
  communityAddress: string | undefined;
  verification: ReactNode;
  rulesPath: string;
  requireCurrentLinkIsMedia: boolean;
  flagOptions: CommentFlagSelectOption[];
  flashTagOptions: FlashTagOption[];
  showFlashTagSelector: boolean;
  showFlashUploadPrompt: boolean;
  showMathTagsPrompt: boolean;
  showCodeTagsPrompt: boolean;
  showBbcodeToolbar: boolean;
  onBbcodePreviewToggle: () => void;
  onPublishReply: () => void | Promise<void>;
  onPublishPost: () => void | Promise<void>;
  handleChooseFile: () => void;
  onAttachDrawing: (file: File) => void;
  onDetachDrawing: (file: File) => void;
  isPublishSubmissionInFlight: boolean;
  disableReplyPublish: boolean;
  draft: PostFormDraft;
  updateDraft: (draft: Partial<PostFormDraft>) => void;
}

const PostFormFields = ({
  t,
  account,
  displayName,
  saveNameField,
  nameRef,
  bbcodePreviewContent,
  isInPostView,
  isBbcodePreviewing,
  postCid,
  subjectRef,
  optionsRef,
  flagRef,
  flashTagRef,
  textRef,
  urlRef,
  url,
  handleContentChange,
  handleContentPaste,
  handleContentValueChange,
  handleLinkChange,
  handleLinkBlur,
  handleOptionsChange,
  disableLinkInput,
  mediaLoadResult,
  onMediaLoadStatusChange,
  setPublishPostOptions,
  setPublishReplyOptions,
  isUploading,
  uploadPhase,
  attachedFileName,
  chosenFileNames,
  showLinkField,
  showUploadControls,
  showOekakiControls,
  showSpoilerForPost,
  showSpoilerForReply,
  isInAllView,
  isInSubscriptionsView,
  isInModView,
  directories,
  accountCommunityAddresses,
  subscriptions,
  communityAddress,
  verification,
  rulesPath,
  requireCurrentLinkIsMedia,
  flagOptions,
  flashTagOptions,
  showFlashTagSelector,
  showFlashUploadPrompt,
  showMathTagsPrompt,
  showCodeTagsPrompt,
  showBbcodeToolbar,
  onBbcodePreviewToggle,
  onPublishReply,
  onPublishPost,
  handleChooseFile,
  onAttachDrawing,
  onDetachDrawing,
  isPublishSubmissionInFlight,
  disableReplyPublish,
  draft,
  updateDraft,
}: PostFormFieldsProps) => (
  <>
    <tr>
      <td>{t('name')}</td>
      <td>
        <input
          key={account?.id ?? account?.name ?? account?.author?.address}
          type='text'
          ref={nameRef}
          aria-label={t('name')}
          placeholder={!displayName ? capitalize(t('anonymous')) : undefined}
          defaultValue={displayName || undefined}
          onChange={(e) => {
            const newDisplayName = saveNameField(e.target.value);
            if (isInPostView) {
              setPublishReplyOptions({ displayName: newDisplayName });
            } else {
              setPublishPostOptions({ displayName: newDisplayName });
            }
          }}
        />
        {isInPostView && (
          <button type='button' onClick={onPublishReply} disabled={disableReplyPublish || isPublishSubmissionInFlight || isUploading}>
            {t('post')}
          </button>
        )}
      </td>
    </tr>
    <tr>
      <td>{t('options')}</td>
      <td>
        <input
          type='text'
          aria-label={t('options')}
          ref={optionsRef}
          autoCorrect='off'
          autoComplete='off'
          spellCheck='false'
          defaultValue={draft.options}
          onChange={handleOptionsChange}
        />
      </td>
    </tr>
    {!isInPostView && (
      <tr>
        <td>{t('subject')}</td>
        <td>
          <input
            type='text'
            aria-label={t('subject')}
            ref={subjectRef}
            defaultValue={draft.title}
            onChange={(e) => {
              updateDraft({ title: e.target.value });
              setPublishPostOptions({ title: e.target.value });
            }}
          />
          <button type='button' onClick={onPublishPost} disabled={isPublishSubmissionInFlight}>
            {t('post')}
          </button>
        </td>
      </tr>
    )}
    {showBbcodeToolbar ? (
      <tr>
        <td>format</td>
        <td>
          <BbcodeEditorToolbar
            textareaRef={textRef}
            onChange={(content) => handleContentValueChange(content)}
            isPreviewing={isBbcodePreviewing}
            onPreviewToggle={onBbcodePreviewToggle}
          />
        </td>
      </tr>
    ) : null}
    <tr>
      <td>{t('comment')}</td>
      <td>
        {showBbcodeToolbar && isBbcodePreviewing && (
          <BbcodePreview content={bbcodePreviewContent} postCid={isInPostView ? postCid : undefined} communityAddress={communityAddress} />
        )}
        <textarea
          cols={48}
          rows={4}
          wrap='soft'
          ref={textRef}
          aria-label={t('comment')}
          hidden={showBbcodeToolbar && isBbcodePreviewing}
          defaultValue={draft.content}
          onChange={handleContentChange}
          onPaste={handleContentPaste}
        />
      </td>
    </tr>
    {flagOptions.length > 0 && (
      <tr>
        <td>{t('flag')}</td>
        <td>
          <select
            key={flagOptions
              .filter((option) => !option.disabled)
              .map((option) => option.value)
              .join('|')}
            name='flag'
            aria-label={t('flag')}
            className={styles.flagSelector}
            ref={flagRef}
            defaultValue={draft.flag ?? flagOptions[0]?.value}
            onChange={(event) => updateDraft({ flag: event.target.value })}
          >
            {flagOptions.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
        </td>
      </tr>
    )}
    {!(isInAllView || isInSubscriptionsView || isInModView) && verification}
    {/* Hidden rather than unmounted: publishing and uploads read and write the input through urlRef. */}
    <tr hidden={!showLinkField}>
      <td>{requireCurrentLinkIsMedia ? t('link_to_file') : t('link')}</td>
      <td className={styles.linkField}>
        <input
          type='text'
          aria-label={requireCurrentLinkIsMedia ? t('link_to_file') : t('link')}
          autoCorrect='off'
          autoComplete='off'
          spellCheck='false'
          placeholder={requireCurrentLinkIsMedia ? FILE_LINK_PLACEHOLDER : undefined}
          ref={urlRef}
          disabled={disableLinkInput}
          defaultValue={draft.link}
          onChange={(e) => {
            handleLinkChange(e.target.value);
          }}
          onBlur={handleLinkBlur}
        />
        <span className={styles.linkType}>
          {' '}
          {url && (
            <LinkTypePreviewer
              link={url}
              requireFile={requireCurrentLinkIsMedia}
              settledMediaLoadResult={mediaLoadResult}
              onMediaLoadStatusChange={onMediaLoadStatusChange}
            />
          )}
        </span>
      </td>
    </tr>
    {showUploadControls && (
      <tr className={styles.uploadButton}>
        <td>{t('file')}</td>
        <td>
          <button type='button' onClick={handleChooseFile} disabled={isUploading}>
            {t('choose_file')}
          </button>
          <span
            title={chosenFileNames.length > 1 ? chosenFileNames.join('\n') : getPublishFileDisplayName(url, attachedFileName, requireCurrentLinkIsMedia) || undefined}
          >
            {isUploading ? (
              <LoadingEllipsis string={t(uploadPhase === 'checking' ? 'running_automated_checks' : 'uploading')} />
            ) : chosenFileNames.length > 1 ? (
              t('files_chosen', { count: chosenFileNames.length })
            ) : (
              getPostFormFileDisplayLabel(url, attachedFileName, t('no_file_chosen'), requireCurrentLinkIsMedia)
            )}
          </span>
        </td>
      </tr>
    )}
    {showFlashTagSelector && (
      <tr>
        <td>{t('tag')}</td>
        <td>
          <select
            name='flashTag'
            aria-label={t('tag')}
            className={styles.flagSelector}
            ref={flashTagRef}
            defaultValue={draft.flashTag}
            onChange={(event) => updateDraft({ flashTag: event.target.value })}
          >
            <option value=''>{t('choose_one')}</option>
            {flashTagOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </td>
      </tr>
    )}
    {showOekakiControls && (
      <tr>
        <td>Draw</td>
        <td>
          <OekakiDrawingControls disabled={isUploading} canAttach={showUploadControls} onAttachDrawing={onAttachDrawing} onDetachDrawing={onDetachDrawing} />
        </td>
      </tr>
    )}
    {((isInPostView && showSpoilerForReply) || (!isInPostView && showSpoilerForPost)) && (
      <tr className={styles.spoilerButton}>
        <td>{capitalize(t('spoiler'))}</td>
        <td>
          [
          <label>
            <input
              type='checkbox'
              aria-label={capitalize(t('spoiler'))}
              defaultChecked={draft.spoiler}
              onChange={(e) => {
                updateDraft({ spoiler: e.target.checked });
                if (isInPostView) {
                  setPublishReplyOptions({ spoiler: e.target.checked });
                } else {
                  setPublishPostOptions({ spoiler: e.target.checked });
                }
              }}
            />
            {capitalize(t('spoiler'))}?
          </label>
          ]
        </td>
      </tr>
    )}
    {(isInAllView || isInSubscriptionsView || isInModView) && (
      <tr>
        <td>{t('board')}</td>
        <td>
          <select
            aria-label={t('board')}
            className={styles.boardSelector}
            onChange={(e) => {
              updateDraft({ communityAddress: e.target.value || undefined });
              setPublishPostOptions({ communityAddress: e.target.value });
            }}
            value={communityAddress || ''}
          >
            <option value=''>{t('choose_one')}</option>
            {isInAllView &&
              directories.map((community) =>
                community.title && community.address ? (
                  <option key={community.address} value={community.address}>
                    {community.title}
                  </option>
                ) : null,
              )}
            {isInModView &&
              accountCommunityAddresses.map((address: string) => (
                <option key={address} value={address}>
                  {address && getShortAddress(address)}
                </option>
              ))}
            {isInSubscriptionsView &&
              subscriptions.map((sub: string) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
          </select>
        </td>
      </tr>
    )}
    {(isInAllView || isInSubscriptionsView || isInModView) && verification}
    <PassNotice row />
    <tr className='rules'>
      <td colSpan={2}>
        <ul className='rules'>
          <li>
            <Trans
              i18nKey='post_form_rules_faq_prompt'
              components={{
                rules: <Link to={rulesPath} />,
                faq: <Link to='/faq' />,
              }}
            />
          </li>
          {showCodeTagsPrompt ? <li>{t('post_form_code_tags_prompt')}</li> : null}
          {showFlashUploadPrompt && <li>{t('post_form_flash_upload_prompt')}</li>}
          {showMathTagsPrompt && (
            <>
              <li>
                <Trans
                  i18nKey='post_form_math_tags_prompt'
                  components={{
                    tex: <TexLogo />,
                  }}
                />
              </li>
              <li>{t('post_form_math_right_click_prompt')}</li>
            </>
          )}
          {showOekakiControls && !showUploadControls ? <li>{OEKAKI_NO_UPLOAD_WARNING_TEXT}</li> : null}
        </ul>
      </td>
    </tr>
  </>
);

const PostFormErrorRow = ({ ariaLive, children }: { ariaLive?: 'polite'; children: ReactNode }) => (
  <tr className={styles.formErrorRow}>
    <td colSpan={2}>
      <div className={`${styles.error} ${styles.formError}`} aria-live={ariaLive}>
        {children}
      </div>
    </td>
  </tr>
);

const PostFormTable = ({ closeForm, draftKey, hideForm, postCid }: { closeForm: () => void; draftKey: string; hideForm: () => void; postCid: string }) => {
  const { t } = useTranslation();
  const params = useParams();
  const location = useLocation();
  const account = useAccount();
  const draft = usePostFormDraftsStore((state) => state.forms[draftKey]?.draft ?? EMPTY_POST_FORM_STATE.draft);
  const submissionError = usePostFormDraftsStore((state) => state.forms[draftKey]?.submissionError);
  const clearSubmissionError = usePostFormDraftsStore((state) => state.clearSubmissionError);
  const showSubmissionError = usePostFormDraftsStore((state) => state.showSubmissionError);
  const updateStoredDraft = usePostFormDraftsStore((state) => state.updateDraft);
  const updateDraft = useCallback((nextDraft: Partial<PostFormDraft>) => updateStoredDraft(draftKey, nextDraft), [draftKey, updateStoredDraft]);
  const hasRestoredDraftRef = useRef(Boolean(draft.communityAddress || draft.content || draft.link || draft.options || draft.spoiler || draft.title));
  const [url, setUrl] = useState(draft.link);
  const [mediaLoadResult, setMediaLoadResult] = useState<LinkMediaLoadResult | null>(null);
  const { nameFieldValue, saveNameField, readNameField } = useTripcodeNameField(account);
  const accountComment = useAccountComment({ commentIndex: normalizeAccountCommentIndex(params?.accountCommentIndex) });
  const resolvedAddress = useResolvedCommunityAddress();
  const communityAddress = resolvedAddress || getCommentCommunityAddress(accountComment) || getCommentCommunityAddress(getPendingPostRoutePost(location.state));
  const navigate = useNavigate();
  const nonokoRedirectPathRef = useRef<string | null>(null);
  const pendingPostBoardPathRef = useRef<string | undefined>(undefined);
  const handledPendingPostIndexRef = useRef<number | null>(null);
  const pendingPostNavigationIndexRef = useRef<number | null>(null);
  const duplicateMediaReturnPathRef = useRef<string | null>(null);
  const navigateToPendingPost = useCallback(
    (accountCommentIndex: number, pendingPost: Comment) => {
      const nonokoRedirectPath = nonokoRedirectPathRef.current;
      const boardPath = pendingPostBoardPathRef.current;
      handledPendingPostIndexRef.current = accountCommentIndex;
      pendingPostNavigationIndexRef.current = accountCommentIndex;

      if (nonokoRedirectPath) {
        flushSync(() => navigate(nonokoRedirectPath, { flushSync: true, state: getNonokoPendingRouteState(accountCommentIndex) }));
      } else {
        flushSync(() => usePendingPostNavigationStore.getState().beginPendingPostNavigation(accountCommentIndex));
        try {
          flushSync(() =>
            navigate(`/pending/${accountCommentIndex}`, {
              flushSync: true,
              state: { ...(boardPath ? { boardPath } : {}), pendingPost },
            }),
          );
        } catch (error) {
          handledPendingPostIndexRef.current = null;
          pendingPostNavigationIndexRef.current = null;
          usePendingPostNavigationStore.getState().clearPendingPostNavigation(accountCommentIndex);
          throw error;
        }
      }
      hideForm();
    },
    [hideForm, navigate],
  );
  const navigateAfterAbandon = useCallback(() => {
    const boardPath = pendingPostBoardPathRef.current;
    const duplicateMediaReturnPath = duplicateMediaReturnPathRef.current;
    const pendingPostNavigationIndex = pendingPostNavigationIndexRef.current;
    const activePendingPostNavigationIndex = usePendingPostNavigationStore.getState().pendingPostNavigationIndex;
    if (activePendingPostNavigationIndex !== null && activePendingPostNavigationIndex !== pendingPostNavigationIndex) {
      return;
    }
    duplicateMediaReturnPathRef.current = null;
    pendingPostNavigationIndexRef.current = null;
    if (pendingPostNavigationIndex !== null) {
      usePendingPostNavigationStore.getState().clearPendingPostNavigation(pendingPostNavigationIndex);
    }
    if (duplicateMediaReturnPath || boardPath) {
      flushSync(() => navigate(duplicateMediaReturnPath ?? `/${boardPath}`, { flushSync: true, replace: true }));
    }
  }, [navigate]);
  const clearPendingPostHandoffAfterPublishError = useCallback(() => {
    const pendingPostNavigationIndex = pendingPostNavigationIndexRef.current;
    pendingPostNavigationIndexRef.current = null;
    if (pendingPostNavigationIndex !== null) {
      usePendingPostNavigationStore.getState().clearPendingPostHandoff(pendingPostNavigationIndex);
    }
  }, []);
  const handleDuplicateMediaRejection = useCallback(
    (error: string) => {
      duplicateMediaReturnPathRef.current = draftKey;
      showSubmissionError(draftKey, `${t('error')}: ${error}`);
    },
    [draftKey, showSubmissionError, t],
  );
  const { setPublishPostOptions, postIndex, publishPost, publishPostError, publishPostOptions, resetPublishPostOptions } = usePublishPost({
    communityAddress,
    onAbandonPost: navigateAfterAbandon,
    onDuplicateMediaRejected: handleDuplicateMediaRejection,
    onPublishAccepted: closeForm,
    onPublishError: clearPendingPostHandoffAfterPublishError,
    onPendingPost: navigateToPendingPost,
  });
  const effectiveBoardAddress = communityAddress || draft.communityAddress || publishPostOptions.communityAddress;
  // A thread started from a multiboard view goes to the board picked in the form; a reply's board is the page's.
  const confirmPostingAnonymity = usePostingAnonymityConfirm(effectiveBoardAddress);

  const textRef = useRef<HTMLTextAreaElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLInputElement>(null);
  const flagRef = useRef<HTMLSelectElement>(null);
  const flashTagRef = useRef<HTMLSelectElement>(null);

  const isInPostView = isPostPageView(location.pathname, params);
  const isInAllView = isAllView(location.pathname);
  const isInModView = isModView(location.pathname);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, useParams());
  const subscriptions = account?.subscriptions || [];
  const directories = useDirectories();
  const allViewCategory = useBoardCategoryFromSearch(location.search);
  const directoryEntry = useDirectoryEntry(effectiveBoardAddress, params?.boardIdentifier);
  const effectiveBoardPath = effectiveBoardAddress ? getBoardPath(effectiveBoardAddress, directories) : undefined;
  const pendingPostBoardPath = effectiveBoardPath;
  const rulesPath = effectiveBoardPath && isDirectoryRoute(effectiveBoardPath, directories) ? `/rules#${effectiveBoardPath}` : '/rules';
  const showSpoilerForPost = directoryEntry?.features?.noSpoilers !== true;
  const showSpoilerForReply = directoryEntry?.features?.noSpoilerReplies !== true;
  const postOptionsDirectoryCode = getPostOptionsDirectoryCode(directoryEntry, location.pathname);
  const showOekakiControls = postOptionsDirectoryCode === 'i' || directoryEntry?.directoryCode === 'i';
  const communityFeatures = useCommunityField(effectiveBoardAddress, (community) => community?.features);
  const communityChallenges = useCommunityField(effectiveBoardAddress, (community) => community?.challenges);
  const isSageSupported = useCommunityField(effectiveBoardAddress, isSageSupportedByBoard) ?? false;
  const postLinkFeatures = getEffectivePostLinkFeatures(communityFeatures, directoryEntry?.features);
  const replyLinkFeatures = getEffectiveReplyLinkFeatures(communityFeatures, directoryEntry?.features);
  const requirePostLink = getRequirePostLink(postLinkFeatures);
  const requirePostLinkIsMedia = getRequirePostLinkIsMedia(postLinkFeatures, isInAllView || isInSubscriptionsView);
  const requireReplyLink = getRequireReplyLink(replyLinkFeatures);
  const requireReplyLinkIsMedia = getRequireReplyLinkIsMedia(replyLinkFeatures, isInAllView || isInSubscriptionsView);
  const noReplyLinks = getNoReplyLinks(replyLinkFeatures);
  const uploadMode = useMediaHostingStore((state) => state.uploadMode);
  const canAttachFile = getShowUploadControls(uploadMode) && !(isInPostView && noReplyLinks);
  // An attachment can only be swapped by choosing another file, so one the form can no longer upload
  // (uploads turned off, or replies here cannot carry links) is ignored instead of left stuck in it.
  const attachment = canAttachFile ? draft.attachment : undefined;
  const galleryAttachments = (attachment && draft.galleryAttachments) || NO_FILES;
  // The gallery a submitted post's files became, when the board did not accept that post. It goes only with the link
  // its first file became, so a cleared link, or one the open form never showed, never sends it on its own.
  const draftGallery = draft.gallery?.length ? draft.gallery : undefined;
  const getDraftGallery = (link: string) => (draftGallery && link && link === draft.link.trim() ? draftGallery : undefined);
  const maxGalleryItems = getMaxGalleryItems(communityFeatures, isInPostView, !!params?.boardIdentifier && isDirectoryRoute(params.boardIdentifier, directories));
  const uploadedGallery = getDraftGallery(url.trim());
  const chosenFileNames = attachment
    ? [attachment, ...galleryAttachments].map((media) => media.name)
    : uploadedGallery
      ? [url, ...uploadedGallery.map((item) => item.url)]
      : NO_FILE_NAMES;
  const requireCurrentLinkIsMedia = isInPostView ? requireReplyLinkIsMedia : requirePostLinkIsMedia;
  const currentMediaLoadError = getLinkMediaLoadStatus(url, mediaLoadResult) === 'error' ? getLinkMediaLoadError(url, t) : null;
  const showFlashUploadPrompt = isFlashDirectoryCode(postOptionsDirectoryCode);
  const showFlashTagSelector = showFlashUploadPrompt && !isInPostView;
  const showMathTagsPrompt = isMathDirectoryCode(postOptionsDirectoryCode) || isMathDirectoryCode(directoryEntry?.directoryCode);
  const showCodeTagsPrompt =
    isCodeTagDirectoryCode(postOptionsDirectoryCode) || isCodeTagDirectoryCode(directoryEntry?.directoryCode) || isCodeTagDirectoryCode(params?.boardIdentifier);

  const accountCommunityAddresses = useAccountCommunityAddresses();
  const accountAddress = account?.author?.address;
  const roles = useCommunityField(effectiveBoardAddress, (community) => community?.roles);
  const accountRole = accountAddress ? roles?.[accountAddress]?.role : undefined;
  const flagContext = { publicationType: isInPostView ? ('reply' as const) : ('post' as const), authorRole: accountAddress ? (accountRole ?? null) : undefined };
  const needsFlags = hasCommentFlagsForDirectory(directoryEntry) || hasPublicFlagPolicy(communityChallenges);
  const flags = usePromiseResult(needsFlags ? loadFlags() : undefined)?.value;
  if (flags && 'error' in flags) throw flags.error;
  const flagOptions = flags?.getCommentFlagOptionsForDirectory(directoryEntry, communityChallenges, flagContext, draft.flag) ?? [];
  const getFlagPublishOptions = () =>
    flags?.getCommentFlagPublishOptionsForDirectory(directoryEntry, flagRef.current?.value, communityChallenges, flagContext) ?? {
      challengeRequest: undefined,
      flairs: undefined,
    };
  const showBbcodeToolbar = hasModQueueAccessRole(accountRole) || (!effectiveBoardAddress && isInModView && accountCommunityAddresses.length > 0);
  const moderationPostingRoleLabel = getModerationPostingRoleLabel({ address: accountAddress, role: accountRole });
  const moderationPostingWarning = showBbcodeToolbar && moderationPostingRoleLabel ? `warning: posting as ${moderationPostingRoleLabel}` : undefined;

  const [lengthError, setLengthError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | PostOptionsValidationError | null>(null);
  const [isBbcodePreviewing, setIsBbcodePreviewing] = useState(false);
  const [bbcodePreviewContent, setBbcodePreviewContent] = useState('');
  const { isPublishSubmissionInFlight, runPublishSubmission } = usePublishSubmissionGuard();

  const checkContentLength = useRef(
    debounce((content: string, t: TFunction) => {
      const length = content.trim().length;
      if (length > 2000) {
        setLengthError(`${t('error')}: ${t('comment_field_too_long', { length })}`);
      } else {
        setLengthError(null);
      }
    }, 1000),
  ).current;

  const checkPostOptions = useRef(
    debounce((options: string, directoryCode: string | undefined, isSageSupported: boolean) => {
      const nextOptionsError = getPostOptionsValidationError(options, directoryCode, isSageSupported);
      if (nextOptionsError) {
        setFormError(nextOptionsError);
      }
    }, POST_OPTIONS_VALIDATION_DELAY_MS),
  ).current;

  const resetFields = useCallback(() => {
    if (textRef.current) {
      textRef.current.value = '';
    }
    if (urlRef.current) {
      urlRef.current.value = '';
    }
    if (subjectRef.current) {
      subjectRef.current.value = '';
    }
    if (optionsRef.current) {
      optionsRef.current.value = '';
    }
    if (flagRef.current) {
      flagRef.current.value = flagRef.current.options[0]?.value ?? '';
    }
    if (flashTagRef.current) {
      flashTagRef.current.value = '';
    }
    checkContentLength.cancel();
    checkPostOptions.cancel();
    setFormError(null);
    setIsBbcodePreviewing(false);
    setBbcodePreviewContent('');
  }, [checkContentLength, checkPostOptions]);

  const getBoardIndexPath = () => {
    if (effectiveBoardAddress) {
      return `/${getBoardPath(effectiveBoardAddress, directories)}`;
    }

    return params?.boardIdentifier ? `/${params.boardIdentifier}` : null;
  };

  const getMediaLoadError = async (link: string): Promise<string | null> => {
    const errorMessage = getLinkMediaLoadError(link, t);
    const status = getLinkMediaLoadStatus(link, mediaLoadResult);
    if (status === 'error') {
      return errorMessage;
    }
    if (status !== 'loading') {
      return null;
    }

    const didLoad = await canLoadMediaLinkInBrowser(link);
    setMediaLoadResult({ link, status: didLoad ? 'ready' : 'error' });
    return didLoad ? null : errorMessage;
  };

  // Uploads the attached files once the post is submitted, the first as its link and the rest as its gallery, and
  // keeps them in the form, so a retry after a failed publish does not upload the files again.
  const uploadAttachedFiles = async (
    attachment: AttachedMedia,
    galleryAttachments: AttachedMedia[],
    authorizeForgeUpload?: ForgeUploadAuthorizer,
  ): Promise<{ link: string; gallery: CommentGalleryItem[] | undefined } | null> => {
    // The form stays locked from the first file to the last, so nothing chosen between two uploads is lost.
    setIsUploadingFiles(true);
    try {
      const upload = (media: AttachedMedia) => uploadAttachment(media, undefined, authorizeForgeUpload);
      const uploaded = await upload(attachment);
      // A form closed during the upload must not publish, nor leave its options in the shared publish store.
      if (!uploaded || !isFormMountedRef.current) return null;
      const galleryItems = await uploadGalleryAttachments(galleryAttachments, upload, () => isFormMountedRef.current);
      if (!galleryItems || !isFormMountedRef.current) return null;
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

  const onPublishPost = () =>
    runPublishSubmission(async () => {
      const inFlightUpload = attachment
        ? usePendingUploadPostStore.getState().pendingUploadPosts.find((upload) => upload.draftKey === draftKey && upload.attachment === attachment)
        : undefined;
      const attempt = inFlightUpload ? undefined : startPostingAnalytics({ kind: 'thread' });
      let handedOff = false;
      try {
        const appliedThumbnailConversion = await applyPendingConversion();

        const currentTitle = subjectRef.current?.value.trim() || '';
        const { displayName: currentDisplayName, tripcodeSecret } = readNameField(nameRef.current?.value);
        const currentContent = textRef.current?.value || '';
        const currentUrl = urlRef.current?.value.trim() || '';
        const currentOptions = optionsRef.current?.value || '';
        // Sage only changes how replies bump a thread, so a new thread accepts it without a marker.
        const currentOptionsError = getPostOptionsValidationError(currentOptions, postOptionsDirectoryCode, isSageSupported);
        const publishContent = getContentWithPostOptions(currentContent, currentOptions, postOptionsDirectoryCode);

        checkContentLength.cancel();
        checkPostOptions.cancel();
        setLengthError(null);
        setFormError(null);
        clearSubmissionError(draftKey);
        nonokoRedirectPathRef.current = null;
        handledPendingPostIndexRef.current = null;
        pendingPostNavigationIndexRef.current = null;

        if (currentOptionsError) {
          setFormError(currentOptionsError);
          return;
        }

        if (!currentTitle && !publishContent.trim() && !currentUrl && !attachment) {
          setFormError(`${t('error')}: ${t('empty_comment_alert')}`);
          return;
        }
        const linkValidationError =
          getPublishLinkValidationError({
            link: currentUrl,
            attachment,
            requireLink: requirePostLink,
            requireMedia: requirePostLinkIsMedia,
            requiredLinkAlertKey: 'post_link_required_alert',
            requiredMediaLinkAlertKey: 'post_media_link_required_alert',
            t,
          }) ??
          (attachment
            ? getPostFilesValidationError([attachment, ...galleryAttachments], maxGalleryItems, t)
            : getUploadedGalleryValidationError(getDraftGallery(currentUrl), maxGalleryItems, t));
        if (linkValidationError) {
          setFormError(linkValidationError);
          return;
        }
        const mediaLoadError = await getMediaLoadError(currentUrl);
        if (mediaLoadError) {
          return;
        }
        const expiringMediaLinkAlert = currentUrl ? getExpiringMediaLinkAlert(currentUrl, t) : null;
        if (expiringMediaLinkAlert) {
          setFormError(expiringMediaLinkAlert);
          return;
        }

        if (publishContent.trim().length > 2000) {
          setFormError(`${t('error')}: ${t('field_too_long')}`);
          return;
        }

        if ((isInAllView || isInSubscriptionsView || isInModView) && !draft.communityAddress) {
          setFormError(`${t('error')}: ${t('no_board_selected_warning')}`);
          return;
        }

        const flagPublishOptions = getFlagPublishOptions();
        const flashTagPublishOptions = getFlashTagPublishOptionsForDirectoryCode(postOptionsDirectoryCode, flashTagRef.current?.value);
        const flairs = mergeFlairs(flagPublishOptions.flairs, flashTagPublishOptions.flairs);
        const publishOptions = {
          ...flagPublishOptions,
          ...(flairs ? { flairs } : {}),
        };

        const nonokoRedirectPath = hasNonokoOption(currentOptions) ? getBoardIndexPath() : null;

        // The form keeps a submitted post's draft until the board accepts it. Posted again while its check or upload
        // is still running, it opens that post's upload page instead of sending it a second time.
        if (inFlightUpload) {
          flushSync(() =>
            navigate(PENDING_UPLOAD_POST_PATH, {
              flushSync: true,
              state: {
                ...(inFlightUpload.boardPath ? { boardPath: inFlightUpload.boardPath } : {}),
                pendingPost: inFlightUpload.post,
                pendingUploadId: inFlightUpload.id,
              },
            }),
          );
          hideForm();
          return;
        }

        // Asked only for a post that is about to be sent: one already uploading was confirmed when it was
        // sent, and cancelling here could not stop it.
        if (!confirmPostingAnonymity()) {
          attempt?.finish('post_cancelled');
          return;
        }

        if (attachment) {
          // The post shows as pending at once while the board's spam blocker checks it and then its file
          // uploads, so a rejected post never leaves a file on the host. This form unmounts on the pending
          // page, so the publisher at the app root runs those steps and publishes with every option here.
          // Every option is explicit: the publish-post store this form fills as the user types is shared.
          const pendingPublishOptions: Comment = {
            communityAddress: effectiveBoardAddress,
            content: publishContent,
            displayName: currentDisplayName,
            title: currentTitle || undefined,
            spoiler: Boolean(publishPostOptions.spoiler || (hasRestoredDraftRef.current && draft.spoiler)),
            ...publishOptions,
          };
          const { displayName: _displayName, ...previewOptions } = pendingPublishOptions;
          const previewPost: Comment = {
            ...previewOptions,
            author: { address: account?.author?.address, displayName: currentDisplayName },
            timestamp: Math.floor(Date.now() / 1000),
          };
          const { id: pendingUploadId } = usePendingUploadPostStore.getState().startPendingUploadPost({
            accountId: account?.id,
            attachment,
            analyticsAttempt: attempt,
            ...(galleryAttachments.length > 0 ? { galleryAttachments } : {}),
            authorRole: accountRole,
            boardChallenges: communityChallenges,
            boardPath: pendingPostBoardPath,
            draftKey,
            nonokoRedirectPath,
            post: previewPost,
            publishOptions: pendingPublishOptions,
            tripcodeSecret,
          });
          handedOff = true;
          flushSync(() =>
            navigate(PENDING_UPLOAD_POST_PATH, {
              flushSync: true,
              state: { ...(pendingPostBoardPath ? { boardPath: pendingPostBoardPath } : {}), pendingPost: previewPost, pendingUploadId },
            }),
          );
          hideForm();
          return;
        }

        nonokoRedirectPathRef.current = nonokoRedirectPath;
        pendingPostBoardPathRef.current = pendingPostBoardPath;
        handedOff = true;
        await publishPost(
          {
            displayName: currentDisplayName,
            content: publishContent,
            ...getPublishLinkOptions(currentUrl, appliedThumbnailConversion || (hasRestoredDraftRef.current && Boolean(currentUrl))),
            // Explicit even when absent: the publish store this form shares may still hold an earlier post's gallery.
            gallery: getDraftGallery(currentUrl),
            ...publishOptions,
            ...(hasRestoredDraftRef.current && draft.communityAddress ? { communityAddress: draft.communityAddress } : {}),
            ...(hasRestoredDraftRef.current && draft.spoiler ? { spoiler: true } : {}),
            ...(hasRestoredDraftRef.current && currentTitle ? { title: currentTitle } : {}),
          },
          attempt,
          tripcodeSecret,
        );
      } finally {
        if (!handedOff) attempt?.finish('post_validation_failed');
      }
    });

  // redirect to pending page when pending comment is created
  useEffect(() => {
    if (typeof postIndex === 'number') {
      const alreadyNavigatedToPostIndex = handledPendingPostIndexRef.current === postIndex;
      handledPendingPostIndexRef.current = null;
      const nonokoRedirectPath = nonokoRedirectPathRef.current;
      nonokoRedirectPathRef.current = null;
      resetPublishPostOptions();
      if (alreadyNavigatedToPostIndex) {
        return;
      }
      resetFields();
      closeForm();
      if (nonokoRedirectPath) {
        navigate(nonokoRedirectPath, { state: getNonokoPendingRouteState(postIndex) });
      } else {
        pendingPostNavigationIndexRef.current = postIndex;
        usePendingPostNavigationStore.getState().beginPendingPostNavigation(postIndex);
        navigate(`/pending/${postIndex}`, pendingPostBoardPath ? { state: { boardPath: pendingPostBoardPath } } : undefined);
      }
    }
  }, [postIndex, pendingPostBoardPath, resetFields, resetPublishPostOptions, closeForm, navigate]);

  // in post page, publish a reply to the post
  const cid = params?.commentCid || '';
  const { isResolvingExternalQuotes, publishReply, publishReplyError, publishReplyStateMessage, resetPublishReplyOptions, replyIndex, setPublishReplyOptions } =
    usePublishReply({ cid, communityAddress, postCid });

  const isFormMountedRef = useRef(false);
  useEffect(() => {
    isFormMountedRef.current = true;
    return () => {
      isFormMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      checkContentLength.cancel();
      checkPostOptions.cancel();
      if (isInPostView) {
        resetPublishReplyOptions();
      } else {
        resetPublishPostOptions();
      }
    };
  }, [checkContentLength, checkPostOptions, isInPostView, resetPublishPostOptions, resetPublishReplyOptions]);

  const handleContentValueChange = (content: string, options = optionsRef.current?.value || '') => {
    updateDraft({ content });
    const publishContent = getContentWithPostOptions(content, options, postOptionsDirectoryCode);
    if (isBbcodePreviewing) {
      setBbcodePreviewContent(content);
    }
    if (isInPostView) {
      setPublishReplyOptions({ content: publishContent });
    } else {
      setPublishPostOptions({ content: publishContent });
    }
    checkContentLength(publishContent, t);
  };

  const handleConvertedContentChange = (content: string, selectionStart: number, selectionEnd: number) => {
    if (textRef.current) {
      textRef.current.setSelectionRange(selectionStart, selectionEnd);
    }
    handleContentValueChange(content);
  };

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    handleContentValueChange(e.target.value);
  };

  const handleOptionsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const options = e.target.value;
    updateDraft({ options });
    handleContentValueChange(textRef.current?.value || '', options);
    setFormError((currentError) => (isPostOptionsValidationError(currentError) ? null : currentError));
    checkPostOptions(options, postOptionsDirectoryCode, isSageSupported);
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

  const onPublishReply = () =>
    runPublishSubmission(async () => {
      const attempt = startPostingAnalytics({ kind: 'reply' });
      let handedOff = false;
      let outcome: Parameters<PostingAnalyticsAttempt['finish']>[0] = 'post_validation_failed';
      try {
        await applyPendingConversion();

        const currentUrl = urlRef.current?.value.trim() || '';
        const { displayName: currentDisplayName, tripcodeSecret } = readNameField(nameRef.current?.value);
        const currentOptions = optionsRef.current?.value || '';
        const currentOptionsError = getPostOptionsValidationError(currentOptions, postOptionsDirectoryCode, isSageSupported);
        const publishContent = getContentWithPostOptions(textRef.current?.value || '', currentOptions, postOptionsDirectoryCode);

        checkContentLength.cancel();
        checkPostOptions.cancel();
        setLengthError(null);
        setFormError(null);
        nonokoRedirectPathRef.current = null;

        if (currentOptionsError) {
          setFormError(currentOptionsError);
          return;
        }

        if (!publishContent.trim() && !currentUrl && !attachment) {
          setFormError(`${t('error')}: ${t('empty_comment_alert')}`);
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
          setFormError(linkValidationError);
          return;
        }
        const mediaLoadError = await getMediaLoadError(currentUrl);
        if (mediaLoadError) {
          return;
        }
        const expiringMediaLinkAlert = currentUrl ? getExpiringMediaLinkAlert(currentUrl, t) : null;
        if (expiringMediaLinkAlert) {
          setFormError(expiringMediaLinkAlert);
          return;
        }

        if (publishContent.trim().length > 2000) {
          setFormError(`${t('error')}: ${t('field_too_long')}`);
          return;
        }

        if (!confirmPostingAnonymity()) {
          outcome = 'post_cancelled';
          return;
        }

        const flagPublishOptions = getFlagPublishOptions();

        // The board's spam blocker checks the reply before its file is uploaded, so a rejected author never uploads.
        let challengeRequest: { challengeAnswers: ChallengeAnswersByIndex } | undefined;
        let authorizeForgeUpload: ForgeUploadAuthorizer | undefined;
        if (attachment) {
          outcome = 'post_precheck_failed';
          const precheck = await runSpamBlockerPrecheck({
            authorRole: accountRole,
            challenges: communityChallenges,
            publication: { content: publishContent, displayName: currentDisplayName, parentCid: cid || undefined, postCid },
          });
          if (!isFormMountedRef.current) {
            // Leaving a page is not an explicit cancellation signal.
            handedOff = true;
            return;
          }
          if (precheck.status === 'stopped') {
            outcome = precheck.message ? 'post_precheck_failed' : 'post_cancelled';
            if (precheck.message) setFormError(`${t('error')}: ${precheck.message}`);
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
          if (!isFormMountedRef.current) handedOff = true;
          return;
        }

        nonokoRedirectPathRef.current = hasNonokoOption(currentOptions) ? getBoardIndexPath() : null;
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
            spoiler: Boolean(draft.spoiler),
            ...(challengeRequest ? { challengeRequest } : {}),
          },
          attempt,
          tripcodeSecret,
        );
      } finally {
        if (!handedOff) attempt.finish(outcome);
      }
    });

  const setLinkValue = (nextUrl: string) => {
    setUrl(nextUrl);
    updateDraft({ link: nextUrl });
    if (isInPostView) {
      setPublishReplyOptions({ link: nextUrl });
    } else {
      setPublishPostOptions({ link: nextUrl });
    }
  };

  const {
    applyPendingConversion,
    cancelPendingConversion,
    notice: thumbnailConversionNotice,
    queueLinkConversion,
  } = useVideoThumbnailLinkConversion({
    enabled: requireCurrentLinkIsMedia && !(isInPostView && noReplyLinks),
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
      setFormError(null);
    }
  };

  const handleMediaLoadStatusChange = useCallback((link: string, status: SettledLinkMediaLoadStatus) => {
    setMediaLoadResult((current) => (current?.link === link && current.status === status ? current : { link, status }));
  }, []);

  // Normalize pbs.twimg.com `?format=` media links to their `.jpg`/`.png` form once the field
  // loses focus, so the conversion that happens at publish time is visible in the input. Done on
  // blur (not per keystroke) to avoid rewriting the URL while it is still being typed or pasted.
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

  // Like the postIndex effect above, this reacts to usePublishComment storing the pending reply,
  // which it reports only through its index state.
  useEffect(() => {
    if (typeof replyIndex === 'number') {
      const nonokoRedirectPath = nonokoRedirectPathRef.current;
      nonokoRedirectPathRef.current = null;
      // oxlint-disable-next-line react/set-state-in-effect -- the published index is the only signal that the reply was stored
      resetFields();
      closeForm();
      if (nonokoRedirectPath) {
        navigate(nonokoRedirectPath, { state: NONOKO_REPLY_ROUTE_STATE });
      }
    }
  }, [replyIndex, closeForm, navigate, resetFields]);

  const { isUploading: isUploadingFile, uploadPhase, chooseFile, chooseFiles, uploadAttachment } = useFileUpload();
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const isUploading = isUploadingFile || isUploadingFiles;
  const runSpamBlockerPrecheck = useSpamBlockerPrecheck({ communityAddress: effectiveBoardAddress });
  const clearLink = () => {
    cancelPendingConversion();
    setLinkValue('');
    if (urlRef.current) {
      urlRef.current.value = '';
    }
  };
  // The last error about chosen files, which choosing files that the post can send clears.
  const fileErrorRef = useRef<string | null>(null);
  const showFileError = (error: string) => {
    fileErrorRef.current = error;
    setFormError(error);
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
    setFormError((currentError) => (currentError === fileErrorRef.current ? null : currentError));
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
    if (draft.attachment?.kind === 'file' && draft.attachment.file === file) {
      updateDraft({ attachment: undefined });
    }
  };
  const showLinkField = useShowLinkField({ requireMediaLink: requireCurrentLinkIsMedia });

  return (
    <>
      {/* Locks the fields while the attachment uploads, so the post cannot change after it was submitted. */}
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
        <table className={styles.postFormTable}>
          <tbody>
            <PostFormFields
              t={t}
              account={account}
              displayName={nameFieldValue}
              saveNameField={saveNameField}
              nameRef={nameRef}
              bbcodePreviewContent={bbcodePreviewContent}
              isInPostView={isInPostView}
              isBbcodePreviewing={isBbcodePreviewing}
              postCid={postCid}
              subjectRef={subjectRef}
              optionsRef={optionsRef}
              flagRef={flagRef}
              flashTagRef={flashTagRef}
              textRef={textRef}
              urlRef={urlRef}
              url={url}
              handleContentChange={handleContentChange}
              handleContentPaste={getFilePasteHandler(
                attachMediaFiles,
                canAttachFile,
                () => showFileError(`${t('error')}: ${t('unsupported_file_type_alert')}`),
                maxGalleryItems > 0,
              )}
              handleContentValueChange={handleContentValueChange}
              handleLinkChange={handleLinkChange}
              handleLinkBlur={handleLinkBlur}
              handleOptionsChange={handleOptionsChange}
              disableLinkInput={isUploading || thumbnailConversionNotice !== null || (isInPostView && noReplyLinks)}
              mediaLoadResult={mediaLoadResult}
              onMediaLoadStatusChange={handleMediaLoadStatusChange}
              setPublishPostOptions={setPublishPostOptions}
              setPublishReplyOptions={setPublishReplyOptions}
              isUploading={isUploading}
              uploadPhase={uploadPhase}
              attachedFileName={attachment?.name}
              chosenFileNames={chosenFileNames}
              showLinkField={showLinkField}
              showUploadControls={canAttachFile}
              showOekakiControls={showOekakiControls && !(isInPostView && noReplyLinks)}
              showSpoilerForPost={showSpoilerForPost}
              showSpoilerForReply={showSpoilerForReply}
              isInAllView={isInAllView}
              isInSubscriptionsView={isInSubscriptionsView}
              isInModView={isInModView}
              // In a category or saved multiboard the board picker offers its boards only.
              directories={getBoardCategoryCommunities(directories, isInAllView ? allViewCategory : undefined)}
              accountCommunityAddresses={accountCommunityAddresses}
              subscriptions={subscriptions}
              communityAddress={effectiveBoardAddress}
              verification={
                effectiveBoardAddress && (
                  <tr>
                    <td>{t('verification')}</td>
                    <td>
                      <div className={styles.verification}>
                        <ImportErrorBoundary fallback={t('verification_unknown')}>
                          <Suspense fallback={<LoadingEllipsis string={t('loading')} />}>
                            <Verification key={effectiveBoardAddress} communityAddress={effectiveBoardAddress} context={flagContext} />
                          </Suspense>
                        </ImportErrorBoundary>
                      </div>
                    </td>
                  </tr>
                )
              }
              rulesPath={rulesPath}
              requireCurrentLinkIsMedia={requireCurrentLinkIsMedia}
              flagOptions={flagOptions}
              flashTagOptions={FLASH_TAG_OPTIONS}
              showFlashTagSelector={showFlashTagSelector}
              showFlashUploadPrompt={showFlashUploadPrompt}
              showMathTagsPrompt={showMathTagsPrompt}
              showCodeTagsPrompt={showCodeTagsPrompt}
              showBbcodeToolbar={showBbcodeToolbar}
              onBbcodePreviewToggle={handleBbcodePreviewToggle}
              onPublishReply={onPublishReply}
              onPublishPost={onPublishPost}
              handleChooseFile={handleChooseFile}
              onAttachDrawing={(file) => attachMediaFiles([getFileAttachment(file)])}
              onDetachDrawing={handleDetachDrawing}
              isPublishSubmissionInFlight={isPublishSubmissionInFlight || (needsFlags && !flags)}
              disableReplyPublish={isResolvingExternalQuotes}
              draft={draft}
              updateDraft={updateDraft}
            />
          </tbody>
          <tfoot>
            {moderationPostingWarning ? <PostFormErrorRow>{moderationPostingWarning}</PostFormErrorRow> : null}
            {lengthError ? <PostFormErrorRow>{lengthError}</PostFormErrorRow> : null}
            {thumbnailConversionNotice ? (
              <PostFormErrorRow ariaLive='polite'>
                {thumbnailConversionNotice.site === 'vimeo'
                  ? t('vimeo_thumbnail_link_conversion_notice', { count: thumbnailConversionNotice.countdown })
                  : t('youtube_thumbnail_link_conversion_notice', { count: thumbnailConversionNotice.countdown })}
              </PostFormErrorRow>
            ) : currentMediaLoadError ? (
              <PostFormErrorRow>{currentMediaLoadError}</PostFormErrorRow>
            ) : formError ? (
              <PostFormErrorRow>
                {isPostOptionsValidationError(formError) ? <PostOptionsErrorMessage error={formError} directories={directories} /> : formError}
              </PostFormErrorRow>
            ) : null}
            {submissionError ? <PostFormErrorRow>{submissionError}</PostFormErrorRow> : null}
            {publishPostError ? <PostFormErrorRow>{publishPostError}</PostFormErrorRow> : null}
            {publishReplyError ? <PostFormErrorRow>{publishReplyError}</PostFormErrorRow> : null}
          </tfoot>
        </table>
      </fieldset>
      {publishReplyStateMessage && <div className={styles.status}>{publishReplyStateMessage}</div>}
    </>
  );
};

const PostForm = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const params = useParams();
  const isInPostView = isPostPageView(location.pathname, params);
  const isInAllView = isAllView(location.pathname);
  const isInModView = isModView(location.pathname);
  const isInModQueueView = isModQueueView(location.pathname);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, params);
  const isInCatalogView = isCatalogView(location.pathname, params);
  const isMobile = useIsMobile();
  const draftKey = getPageDraftKey(location);
  const showForm = usePostFormDraftsStore((state) => state.forms[draftKey]?.isOpen ?? false);
  const openForm = usePostFormDraftsStore((state) => state.openForm);
  const clearForm = usePostFormDraftsStore((state) => state.clearForm);
  const hideStoredForm = usePostFormDraftsStore((state) => state.closeForm);
  const closeForm = useCallback(() => clearForm(draftKey), [clearForm, draftKey]);
  const hideForm = useCallback(() => hideStoredForm(draftKey), [draftKey, hideStoredForm]);
  const toggleForm = useCallback(() => {
    if (showForm) {
      closeForm();
    } else {
      openForm(draftKey);
    }
  }, [closeForm, draftKey, openForm, showForm]);

  const commentCid = params?.commentCid;
  const post = useCommunitiesPagesStore((state) => (commentCid ? state.comments[commentCid] : undefined));
  let comment: Comment | undefined = post;
  // handle pending mod or author edit
  const { editedComment } = useEditedComment({ comment });
  if (editedComment) {
    comment = editedComment;
  }

  const { deleted, locked, removed, postCid } = comment || {};
  const archived = isCommentArchived(comment);
  const isThreadClosed = deleted || locked || removed || archived;
  const threadStateKey = archived ? 'thread_archived' : 'thread_closed';

  const accountComment = useAccountComment({ commentIndex: normalizeAccountCommentIndex(params?.accountCommentIndex) });
  const resolvedAddress = useResolvedCommunityAddress();
  const communityAddress = resolvedAddress || accountComment?.communityAddress;

  const isInSingleBoardView = !(isInAllView || isInSubscriptionsView || isInModView);
  const shouldShowOfflineAlert = isInSingleBoardView && showForm;

  if (isMobile) {
    return (
      <div className={styles.postFormMobile}>
        {shouldShowOfflineAlert && <BoardOfflineAlert className={styles.offlineBoard} communityAddress={communityAddress} />}
        {isInSingleBoardView && <BoardReachabilityAlert className={styles.unreachableBoard} communityAddress={communityAddress} />}
        {isInModQueueView ? (
          <div className={styles.modQueueTitle}>{t('moderation_queue')}</div>
        ) : isThreadClosed ? (
          <div className={styles.closed}>
            {t(threadStateKey)}
            <br />
            {t('may_not_reply')}
          </div>
        ) : (
          <>
            <button type='button' className={`${styles.showFormButton} button`} onClick={toggleForm}>
              {showForm ? t('close_post_form') : isInPostView ? t('post_a_reply') : t('start_new_thread')}
            </button>
            {showForm && (
              <ImportErrorBoundary>
                <PostFormTable key={draftKey} closeForm={closeForm} draftKey={draftKey} hideForm={hideForm} postCid={postCid} />
              </ImportErrorBoundary>
            )}
          </>
        )}
        {isInCatalogView && <hr />}
      </div>
    );
  }

  return (
    <div className={styles.postFormDesktop}>
      {shouldShowOfflineAlert && <BoardOfflineAlert className={styles.offlineBoard} communityAddress={communityAddress} />}
      {isInSingleBoardView && <BoardReachabilityAlert className={styles.unreachableBoard} communityAddress={communityAddress} />}
      {isInModQueueView ? (
        <div className={styles.modQueueTitle}>{t('moderation_queue')}</div>
      ) : isThreadClosed ? (
        <div className={styles.closed}>
          {t(threadStateKey)}
          <br />
          {t('may_not_reply')}
        </div>
      ) : !showForm ? (
        <div className={`${styles.formToggle} ${isInCatalogView ? styles.catalogFormToggle : ''}`}>
          [
          <button type='button' className='button' onClick={() => openForm(draftKey)}>
            {isInPostView ? t('post_a_reply') : t('start_new_thread')}
          </button>
          ]
        </div>
      ) : (
        <ImportErrorBoundary>
          <PostFormTable key={draftKey} closeForm={closeForm} draftKey={draftKey} hideForm={hideForm} postCid={postCid} />
        </ImportErrorBoundary>
      )}
    </div>
  );
};

export default PostForm;
