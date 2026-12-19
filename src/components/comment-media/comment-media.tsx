import React, { memo, Suspense, useState } from 'react';
import { isDownloadFailure } from '../../lib/download-failures';
import { reloadAfterImportFailure } from '../../lib/import-failures';
import { isMp4Media } from '../../lib/utils/mp4';
import { useTranslation } from 'react-i18next';
import { CommentMediaInfo, getDisplayMediaInfoType, getHasThumbnail, getMobileFileSizeLabel } from '../../lib/utils/media-utils';
import { getHostname, parseHttpUrl } from '../../lib/utils/url-utils';
import { DEFAULT_SPOILER_THUMBNAIL } from '../../lib/spoiler-thumbnails';
import useExpandedMediaStore from '../../stores/use-expanded-media-store';
import useImageFiltersStore from '../../stores/use-image-filters-store';
import { requestMediaFileSize, useMediaFileSize } from '../../stores/use-media-file-size-store';
import useFetchGifFirstFrame from '../../hooks/use-fetch-gif-first-frame';
import useIsMobile from '../../hooks/use-is-mobile';
import { useYouTubeThumbnailFallback } from '../../hooks/use-youtube-thumbnail-fallback';
import styles from './comment-media.module.css';
import Embed from '../embed';
import GifFirstFrameCanvas from '../gif-first-frame-canvas';
import { canEmbed } from '../../lib/utils/embed-utils';
import MobileMediaInfo from './mobile-media-info';
import RufflePlayer from './ruffle-player';

interface MediaProps {
  onMp4Metadata?: (media: CommentMediaInfo) => void;
  commentMediaInfo?: CommentMediaInfo;
  deleted?: boolean;
  disableToggle?: boolean;
  displayHeight?: string;
  displayWidth?: string;
  isFloatingEmbed?: boolean;
  isOutOfFeed?: boolean;
  isReply?: boolean;
  linkHeight?: number;
  linkWidth?: number;
  parentCid?: string;
  purged?: boolean;
  removed?: boolean;
  spoiler?: boolean;
  spoilerThumbnail?: string;
  showThumbnail?: boolean;
  setShowThumbnail: (showThumbnail: boolean) => void;
  onMediaLoadFailureChange?: (url: string | undefined) => void;
}

type GifFrameState = ReturnType<typeof useFetchGifFirstFrame>;

const getMediaLoadFailureLabels = (url: string | undefined, t: ReturnType<typeof useTranslation>['t']) => {
  const hostname = url ? getHostname(url) : undefined;
  const label = t('media_failed_to_load');
  const source = hostname ? t('media_failed_to_load_source', { host: hostname }) : t('media_failed_to_load_source_unknown');
  const hint = t('media_failed_to_load_hint');
  const openSourceLabel = t('media_failed_to_load_open_source');
  const inline = hostname ? t('media_failed_to_load_inline', { host: hostname }) : t('media_failed_to_load_inline_unknown');
  const statusLabel = url ? `${label}. ${source}. ${hint}. ${openSourceLabel}.` : `${label}. ${source}. ${hint}.`;

  return { inline, openSourceLabel, statusLabel };
};

// A toggle button's label replaces its image's alt, so the author's description goes into the label.
const getToggleLabel = (action: string, alt: string | undefined) => (alt ? `${action}: ${alt}` : action);

const MediaLoadFailure = ({ compact = false, url }: { compact?: boolean; url?: string }) => {
  const { t } = useTranslation();
  const { inline, openSourceLabel, statusLabel } = getMediaLoadFailureLabels(url, t);

  if (compact) {
    return (
      <>
        <img className={styles.fileDeleted} src='assets/filedeleted-res.gif' alt='' aria-hidden='true' />
        <output className={styles.mediaLoadFailureStatus} aria-label={statusLabel} title={statusLabel} />
      </>
    );
  }

  return (
    <output className={styles.mediaLoadFailure} aria-label={statusLabel} title={statusLabel}>
      <img className={styles.fileDeleted} src='assets/filedeleted-res.gif' alt='' aria-hidden='true' />
      <span className={styles.mediaLoadFailureSource}>{inline}</span>
      {url && (
        <a className={styles.mediaLoadFailureLink} href={url} target='_blank' rel='noopener noreferrer'>
          {openSourceLabel}
        </a>
      )}
    </output>
  );
};

export const MediaLoadFailureInfo = ({ url }: { url?: string }) => {
  const { t } = useTranslation();
  const { inline, openSourceLabel, statusLabel } = getMediaLoadFailureLabels(url, t);

  return (
    <div className={styles.mediaLoadFailureInfo} title={statusLabel}>
      {inline}
      {url && (
        <>
          {' '}
          <a href={url} target='_blank' rel='noopener noreferrer'>
            {openSourceLabel}
          </a>
        </>
      )}
    </div>
  );
};

const Thumbnail = ({
  commentMediaInfo,
  deleted,
  displayHeight,
  gifFrameState,
  displayWidth,
  isFloatingEmbed,
  isOutOfFeed,
  isReply,
  purged,
  removed,
  spoiler,
  spoilerThumbnail = DEFAULT_SPOILER_THUMBNAIL,
  setShowThumbnail,
}: MediaProps & { gifFrameState: GifFrameState }) => {
  const isMobile = useIsMobile();
  const { alt, patternThumbnailUrl, thumbnail, type, url } = commentMediaInfo || {};

  let thumbnailComponent: React.ReactNode = null;
  const thumbnailDimensions = { '--width': displayWidth, '--height': displayHeight } as React.CSSProperties;
  const iframeThumbnail = patternThumbnailUrl || thumbnail;
  const {
    handleThumbnailError: handleIframeThumbnailError,
    handleThumbnailLoad: handleIframeThumbnailLoad,
    isUnavailable: isIframeThumbnailUnavailable,
    thumbnailUrl: resolvedIframeThumbnail,
  } = useYouTubeThumbnailFallback(iframeThumbnail);
  const { frameUrl: gifFrameUrl, status: gifFrameStatus } = gifFrameState;
  const hasThumbnail = getHasThumbnail(commentMediaInfo, url) && !isIframeThumbnailUnavailable;
  const handleOpenMedia = () => setShowThumbnail(false);

  if (type === 'gif') {
    thumbnailComponent =
      gifFrameStatus === 'loading' ? (
        <button type='button' className={`${styles.gifPlaceholder} ${styles.mediaToggleButton}`} aria-label='Loading GIF thumbnail' onClick={handleOpenMedia} />
      ) : (
        <button type='button' className={styles.mediaToggleButton} aria-label={getToggleLabel('Open GIF', alt)} onClick={handleOpenMedia}>
          {gifFrameUrl ? (
            <img src={gifFrameUrl} alt={alt ?? ''} onLoad={() => requestMediaFileSize(url)} />
          ) : (
            url && <GifFirstFrameCanvas src={url} onLoad={() => requestMediaFileSize(url)} />
          )}
        </button>
      );
  } else if (type === 'video') {
    thumbnailComponent = thumbnail ? (
      <img src={thumbnail} alt='Video thumbnail' onLoad={() => requestMediaFileSize(url)} />
    ) : (
      // show first frame of the video, as a workaround for Safari not loading thumbnails
      <button type='button' className={styles.mediaToggleButton} aria-label='Open video' onClick={handleOpenMedia}>
        <video src={`${url}#t=0.001`} aria-label='Video thumbnail' onLoadedMetadata={() => requestMediaFileSize(url)} />
      </button>
    );
  } else if (type === 'webpage') {
    thumbnailComponent = (
      <button type='button' className={styles.mediaToggleButton} aria-label='Open webpage preview' onClick={handleOpenMedia}>
        <img src={thumbnail} alt='' />
      </button>
    );
  } else if (type === 'iframe') {
    thumbnailComponent = resolvedIframeThumbnail ? (
      <button type='button' className={styles.mediaToggleButton} aria-label='Open embedded media preview' onClick={handleOpenMedia}>
        <img src={resolvedIframeThumbnail} alt='' onLoad={(event) => handleIframeThumbnailLoad(event.currentTarget)} onError={() => handleIframeThumbnailError()} />
      </button>
    ) : null;
  } else if (type === 'audio') {
    thumbnailComponent = <audio src={url} aria-label='Audio preview' controls onLoadedMetadata={() => requestMediaFileSize(url)} />;
  } else if (type === 'swf') {
    thumbnailComponent = (
      <button type='button' className={styles.swfPlaceholder} onClick={() => setShowThumbnail(false)}>
        [SWF]
      </button>
    );
  }

  const thumbnailSmallPadding = isMobile ? styles.thumbnailMobile : styles.thumbnailReplyDesktop;

  const linkWithoutThumbnail = url ? parseHttpUrl(url) : null;
  const fallbackLinkLabel = url ? getHostname(url) || (url.length > 30 ? `${url.slice(0, 30)}...` : url) : '';
  const noThumbnailLink =
    !hasThumbnail && linkWithoutThumbnail ? (
      canEmbed(linkWithoutThumbnail) ? (
        <button
          type='button'
          className={styles.noThumbnailButton}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setShowThumbnail(false);
            }
          }}
          onClick={() => setShowThumbnail(false)}
        >
          {fallbackLinkLabel}
        </button>
      ) : (
        <a href={url} target='_blank' rel='noopener noreferrer'>
          {fallbackLinkLabel}
        </a>
      )
    ) : null;

  return deleted || removed || purged ? (
    <img className={styles.fileDeleted} src='assets/filedeleted-res.gif' alt='File deleted' />
  ) : spoiler ? (
    <button type='button' className={styles.mediaToggleButton} aria-label='Open spoiler media' onClick={handleOpenMedia}>
      <img className={styles.spoiler} src={spoilerThumbnail} alt='' />
    </button>
  ) : isOutOfFeed ? (
    <span className={`${isFloatingEmbed ? styles.floatingEmbed : styles.communityAvatar}`}>{thumbnailComponent}</span>
  ) : isMobile || isReply ? (
    <span className={`${styles.thumbnailSmall} ${thumbnailSmallPadding}`} style={thumbnailDimensions}>
      {thumbnailComponent}
      {noThumbnailLink}
    </span>
  ) : (
    <span className={styles.thumbnailBig} style={thumbnailDimensions}>
      {thumbnailComponent}
      {noThumbnailLink}
    </span>
  );
};

const Media = ({ commentMediaInfo, disableToggle, fileSize, isReply, setShowThumbnail }: MediaProps & { fileSize?: number }) => {
  const { t } = useTranslation();
  const { alt, thumbnail, type, url } = commentMediaInfo || {};
  const isMobile = useIsMobile();
  const fitExpandedImagesToScreen = useExpandedMediaStore((s) => s.fitExpandedImagesToScreen);
  const unmuteExpandedVideoSound = useExpandedMediaStore((s) => s.unmuteExpandedVideoSound);
  const mediaClass = `${isMobile ? styles.mediaMobile : isReply ? styles.mediaDesktopReply : styles.mediaDesktopOp} ${
    fitExpandedImagesToScreen ? styles.fitToScreen : ''
  }`;
  // Opened media can skip its thumbnail (spoilers, inline embeds), so it requests its own size.
  const handleMediaLoad = () => requestMediaFileSize(url);

  return (
    <span className={mediaClass} data-expanded-media='true'>
      {type === 'iframe' && url ? (
        <Embed url={url} />
      ) : type === 'gif' ? (
        disableToggle ? (
          <img src={url} alt={alt ?? ''} onLoad={handleMediaLoad} />
        ) : (
          <button type='button' className={styles.mediaToggleButton} aria-label={getToggleLabel('Collapse GIF', alt)} onClick={() => setShowThumbnail(true)}>
            <img src={url} alt={alt ?? ''} onLoad={handleMediaLoad} />
          </button>
        )
      ) : type === 'video' ? (
        <video src={url} aria-label={t('video')} controls autoPlay loop muted={!unmuteExpandedVideoSound} onLoadedMetadata={handleMediaLoad} />
      ) : type === 'swf' && url ? (
        <RufflePlayer url={url} onLoad={handleMediaLoad} />
      ) : type === 'webpage' ? (
        disableToggle ? (
          <img src={thumbnail} alt='' />
        ) : (
          <button type='button' className={styles.mediaToggleButton} aria-label='Collapse webpage preview' onClick={() => setShowThumbnail(true)}>
            <img src={thumbnail} alt='' />
          </button>
        )
      ) : null}
      {isMobile && <MobileMediaInfo commentMediaInfo={commentMediaInfo} fileSize={fileSize} setShowThumbnail={setShowThumbnail} />}
    </span>
  );
};

interface ImageProps {
  commentMediaInfo: CommentMediaInfo;
  disableToggle?: boolean;
  displayHeight: string;
  displayWidth: string;
  fileSize?: number;
  initialExpanded?: boolean;
  isOutOfFeed: boolean;
  onMediaLoadFailureChange?: (url: string | undefined) => void;
  parentCid?: string;
  spoiler?: boolean;
  spoilerThumbnail?: string;
}

const Image = ({
  commentMediaInfo,
  disableToggle = false,
  displayHeight,
  displayWidth,
  fileSize,
  initialExpanded = false,
  isOutOfFeed,
  onMediaLoadFailureChange,
  parentCid,
  spoiler,
  spoilerThumbnail = DEFAULT_SPOILER_THUMBNAIL,
}: ImageProps) => {
  const { t } = useTranslation();
  const { alt, type, url } = commentMediaInfo || {};
  const isReply = parentCid;
  const isMobile = useIsMobile();
  const [isImageExpanded, setIsImageExpanded] = useState(initialExpanded);
  const fitExpandedImagesToScreen = useExpandedMediaStore((s) => s.fitExpandedImagesToScreen);
  const hashLoadedImage = useImageFiltersStore((s) => s.hashLoadedImage);
  const mediaClass = `${isMobile ? styles.mediaMobile : isReply ? styles.mediaDesktopReply : styles.mediaDesktopOp} ${
    fitExpandedImagesToScreen ? styles.fitToScreen : ''
  }`;
  const thumbnailSmallPadding = isMobile ? styles.thumbnailMobile : styles.thumbnailReplyDesktop;
  const thumbnailDimensions = { '--width': displayWidth, '--height': displayHeight } as React.CSSProperties;
  const expandedMediaAttribute = isImageExpanded ? 'true' : undefined;
  const imageMediaStyle = isImageExpanded ? undefined : thumbnailDimensions;

  const [failedUrl, setFailedUrl] = useState<string | undefined>();
  const hasError = failedUrl === url;
  const handleError = () => {
    setFailedUrl(url);
    onMediaLoadFailureChange?.(url);
  };
  const handleLoad = () => {
    setFailedUrl((currentFailedUrl) => (currentFailedUrl === url ? undefined : currentFailedUrl));
    onMediaLoadFailureChange?.(undefined);
    hashLoadedImage(url);
    requestMediaFileSize(url);
  };

  if (spoiler && !isImageExpanded) {
    const spoilerDimensions = { '--width': '150px', '--height': '150px' } as React.CSSProperties;
    return (
      <span
        className={`${isOutOfFeed ? styles.communityAvatar : styles.thumbnailBig} ${styles.thumbnail} ${isImageExpanded && isMobile ? styles.removeFloat : ''}`}
        style={spoilerDimensions}
      >
        <button type='button' className={styles.mediaToggleButton} aria-label='Open spoiler media' onClick={() => setIsImageExpanded(true)}>
          <img className={styles.spoiler} src={spoilerThumbnail} alt='' />
        </button>
      </span>
    );
  }

  return isMobile ? (
    <span className={`${styles.thumbnail} ${isImageExpanded && isMobile ? styles.removeFloat : ''}`}>
      <span
        className={isImageExpanded ? mediaClass : `${isOutOfFeed ? styles.communityAvatar : styles.thumbnailSmall} ${thumbnailSmallPadding}`}
        data-expanded-media={expandedMediaAttribute}
        style={imageMediaStyle}
      >
        {hasError ? (
          <MediaLoadFailure compact url={url} />
        ) : disableToggle ? (
          <img src={url} onError={handleError} onLoad={handleLoad} alt={alt ?? ''} />
        ) : (
          <button
            type='button'
            className={styles.mediaToggleButton}
            aria-label={getToggleLabel(isImageExpanded ? 'Collapse image' : 'Expand image', alt)}
            onClick={() => setIsImageExpanded(!isImageExpanded)}
          >
            <img src={url} onError={handleError} onLoad={handleLoad} alt={alt ?? ''} />
          </button>
        )}
      </span>
      {isImageExpanded && <MobileMediaInfo commentMediaInfo={commentMediaInfo} fileSize={fileSize} />}
      {type && !isImageExpanded && (
        <div
          className={styles.fileInfo}
        >{`${spoiler ? `${t('spoiler')} - ` : ''}${getMobileFileSizeLabel(url, fileSize) ?? ` ${getDisplayMediaInfoType(type, t)}`}`}</div>
      )}
    </span>
  ) : (
    <span
      className={isImageExpanded ? mediaClass : `${isOutOfFeed ? styles.communityAvatar : styles.thumbnailBig} ${styles.thumbnail}`}
      data-expanded-media={expandedMediaAttribute}
      style={imageMediaStyle}
    >
      {hasError ? (
        <MediaLoadFailure url={url} />
      ) : disableToggle ? (
        <img src={url} onError={handleError} onLoad={handleLoad} alt={alt ?? ''} />
      ) : (
        <button
          type='button'
          className={styles.mediaToggleButton}
          aria-label={getToggleLabel(isImageExpanded ? 'Collapse image' : 'Expand image', alt)}
          onClick={() => setIsImageExpanded(!isImageExpanded)}
        >
          <img src={url} onError={handleError} onLoad={handleLoad} alt={alt ?? ''} />
        </button>
      )}
    </span>
  );
};

// A failed player download must leave the surrounding thread and file link available.
const Mp4Player = React.lazy(() =>
  import('./mp4-player').catch((error: unknown) => {
    if (!isDownloadFailure(error)) throw error;
    return { default: Mp4LoadFailure };
  }),
);

const Mp4LoadFailure = () => {
  const { t } = useTranslation();
  return (
    <span role='alert'>
      <button type='button' onClick={reloadAfterImportFailure}>
        {`${t('thread_update_connection_error')} [${t('refresh')}]`}
      </button>
    </span>
  );
};

const CommentMedia = (props: MediaProps) => {
  const {
    commentMediaInfo,
    deleted,
    disableToggle,
    isFloatingEmbed,
    linkHeight,
    linkWidth,
    parentCid,
    purged,
    removed,
    showThumbnail,
    setShowThumbnail,
    spoiler,
    spoilerThumbnail,
    onMediaLoadFailureChange,
  } = props;
  const isReply = parentCid;
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const { thumbnailHeight, thumbnailWidth, url } = commentMediaInfo || {};
  const fileSize = useMediaFileSize(url);
  // Inline embeds cannot collapse to a thumbnail; audio's player still lives in Thumbnail.
  const needsThumbnail = !disableToggle || showThumbnail !== false || commentMediaInfo?.type === 'audio';
  const hiddenThumbnail = spoiler || deleted || removed || purged;
  const gifFrameState = useFetchGifFirstFrame(needsThumbnail && !hiddenThumbnail && commentMediaInfo?.type === 'gif' ? url : undefined);
  let type = commentMediaInfo?.type;
  const { status: gifFrameStatus } = gifFrameState;

  if (type === 'gif' && gifFrameStatus === 'ready') {
    type = 'animated gif';
  } else if (type === 'gif' && gifFrameStatus === 'failed') {
    type = 'static gif';
  }

  let displayWidth, displayHeight;
  const maxThumbnailSize = isMobile || isReply ? 125 : 250;

  if (linkWidth && linkHeight) {
    // use the dimensions from the pkc-js API
    let scale = Math.min(1, maxThumbnailSize / Math.max(linkWidth, linkHeight));
    displayWidth = `${linkWidth * scale}px`;
    displayHeight = `${linkHeight * scale}px`;
  } else if (thumbnailHeight && thumbnailWidth) {
    // use the dimensions from the thumbnail fetched by useCommentMediaInfo
    let scale = Math.min(1, maxThumbnailSize / Math.max(thumbnailWidth, thumbnailHeight));
    displayWidth = `${thumbnailWidth * scale}px`;
    displayHeight = `${thumbnailHeight * scale}px`;
  } else {
    // use the default size
    displayWidth = `${maxThumbnailSize}px`;
    displayHeight = `${maxThumbnailSize}px`;
  }

  // A spoiler unmounts the player on collapse. Remember its track until the URL changes.
  const [measured, setMeasured] = useState<CommentMediaInfo>();
  if (isMp4Media(commentMediaInfo) && !(showThumbnail && hiddenThumbnail)) {
    return (
      <Suspense fallback={null}>
        <Mp4Player
          key={url}
          {...props}
          commentMediaInfo={commentMediaInfo}
          displayWidth={displayWidth}
          displayHeight={displayHeight}
          fileSize={fileSize}
          measured={measured?.url === url ? measured : undefined}
          onMp4Metadata={(info) => {
            setMeasured(info);
            props.onMp4Metadata?.(info);
          }}
        />
      </Suspense>
    );
  }
  if (type === 'audio') {
    displayWidth = '100%';
    displayHeight = '100%';
  }
  const isOutOfFeed = isFloatingEmbed || spoiler || false; // virtuoso wrapper unneeded

  return (
    <span className={styles.content}>
      {commentMediaInfo?.type === 'image' ? (
        // images just enlarge when clicked, so they don't need two separate components
        // when showThumbnail is explicitly false (e.g., from embed button), start expanded
        <Image
          commentMediaInfo={commentMediaInfo}
          disableToggle={disableToggle}
          displayHeight={displayHeight}
          displayWidth={displayWidth}
          fileSize={fileSize}
          initialExpanded={showThumbnail === false}
          isOutOfFeed={isOutOfFeed}
          onMediaLoadFailureChange={onMediaLoadFailureChange}
          parentCid={parentCid}
          spoiler={spoiler}
          spoilerThumbnail={spoilerThumbnail}
        />
      ) : (
        <>
          {needsThumbnail && (
            <span className={`${showThumbnail ? styles.show : styles.hide} ${styles.thumbnail}`}>
              {url && (
                <Thumbnail
                  commentMediaInfo={commentMediaInfo}
                  displayHeight={displayHeight}
                  gifFrameState={gifFrameState}
                  displayWidth={displayWidth}
                  isFloatingEmbed={isFloatingEmbed}
                  isOutOfFeed={isOutOfFeed}
                  deleted={deleted}
                  purged={purged}
                  removed={removed}
                  spoiler={spoiler}
                  spoilerThumbnail={spoilerThumbnail}
                  setShowThumbnail={setShowThumbnail}
                />
              )}
              {isMobile && type && (
                <div className={styles.fileInfo}>
                  {`${spoiler ? `${t('spoiler')} - ` : ''}${getMobileFileSizeLabel(url, fileSize) ?? ` ${getDisplayMediaInfoType(type, t)}`}`}
                </div>
              )}
            </span>
          )}
          {!showThumbnail && (
            <Media commentMediaInfo={commentMediaInfo} disableToggle={disableToggle} fileSize={fileSize} isReply={!!parentCid} setShowThumbnail={setShowThumbnail} />
          )}
        </>
      )}
    </span>
  );
};

export default memo(CommentMedia, (prev, next) => {
  return (
    prev.commentMediaInfo === next.commentMediaInfo &&
    prev.deleted === next.deleted &&
    prev.disableToggle === next.disableToggle &&
    prev.isFloatingEmbed === next.isFloatingEmbed &&
    prev.isOutOfFeed === next.isOutOfFeed &&
    prev.isReply === next.isReply &&
    prev.linkHeight === next.linkHeight &&
    prev.linkWidth === next.linkWidth &&
    prev.onMediaLoadFailureChange === next.onMediaLoadFailureChange &&
    prev.onMp4Metadata === next.onMp4Metadata &&
    prev.parentCid === next.parentCid &&
    prev.purged === next.purged &&
    prev.removed === next.removed &&
    prev.showThumbnail === next.showThumbnail &&
    prev.setShowThumbnail === next.setShowThumbnail &&
    prev.spoiler === next.spoiler &&
    prev.spoilerThumbnail === next.spoilerThumbnail
  );
});
