import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import useExpandedMediaStore from '../../stores/use-expanded-media-store';
import { requestMediaFileSize } from '../../stores/use-media-file-size-store';
import useIsMobile from '../../hooks/use-is-mobile';
import { type CommentMediaInfo, getMobileFileSizeLabel, getDisplayMediaInfoType } from '../../lib/utils/media-utils';
import { mp4PreviewSrc } from '../../lib/utils/mp4';
import MobileMediaInfo from './mobile-media-info';
import styles from './comment-media.module.css';

interface Mp4PlayerProps {
  commentMediaInfo: CommentMediaInfo;
  measured?: CommentMediaInfo;
  onMp4Metadata: (info: CommentMediaInfo) => void;
  fileSize?: number;
  showThumbnail?: boolean;
  setShowThumbnail: (showThumbnail: boolean) => void;
  parentCid?: string;
  isFloatingEmbed?: boolean;
  displayWidth?: string;
  displayHeight?: string;
}

// Keep the element and src stable through detection, expansion and collapse. Swapping to an
// <audio> element after loadedmetadata would start a second load on hosts that disable caching.
const Mp4Player = ({
  commentMediaInfo,
  measured,
  fileSize,
  onMp4Metadata,
  showThumbnail,
  setShowThumbnail,
  parentCid: isReply,
  isFloatingEmbed,
  displayWidth,
  displayHeight,
}: Mp4PlayerProps) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const unmute = useExpandedMediaStore((s) => s.unmuteExpandedVideoSound);
  const player = useRef<HTMLVideoElement>(null);
  const wasExpanded = useRef(false);
  const { url, thumbnail, type } = commentMediaInfo;
  const audio = measured?.type === 'audio';
  const expandedVideo = !showThumbnail && measured?.type === 'video';
  const fit = useExpandedMediaStore((s) => s.fitExpandedImagesToScreen);
  const mediaClass = `${isMobile ? styles.mediaMobile : isReply ? styles.mediaDesktopReply : styles.mediaDesktopOp} ${fit ? styles.fitToScreen : ''}`;

  useEffect(() => {
    const video = player.current;
    // Strict Mode and cached feeds can reconnect effects without a user opening or closing the player.
    if (wasExpanded.current === expandedVideo) return;
    wasExpanded.current = expandedVideo;
    if (!video) return;
    if (expandedVideo) void video.play().catch(() => {});
    else video.pause();
  }, [expandedVideo]);

  const sizeClass = isMobile || isReply ? `${styles.thumbnailSmall} ${isMobile ? styles.thumbnailMobile : styles.thumbnailReplyDesktop}` : styles.thumbnailBig;
  const previewClass = isFloatingEmbed ? styles.floatingEmbed : sizeClass;
  const dimensions = { '--width': audio ? '100%' : displayWidth, '--height': audio ? '100%' : displayHeight } as React.CSSProperties;
  const poster = showThumbnail && type === 'video' && thumbnail;
  return (
    <span className={styles.content}>
      <span className={showThumbnail ? styles.thumbnail : mediaClass} data-expanded-media={showThumbnail ? undefined : 'true'}>
        <span className={showThumbnail ? `${previewClass} ${styles.mp4Preview}` : undefined} style={showThumbnail ? dimensions : undefined}>
          {poster ? (
            <img src={poster} alt='' onLoad={() => requestMediaFileSize(url)} />
          ) : (
            <video
              ref={(element) => {
                player.current = element;
                // React can discard a pending render while this chunk loads. Only a mounted,
                // URL-keyed player should start a request and receive loadedmetadata.
                if (element && !element.hasAttribute('src')) element.src = mp4PreviewSrc(url);
              }}
              aria-label={audio ? 'Audio preview' : showThumbnail ? 'Video thumbnail' : t('video')}
              controls={audio || !showThumbnail}
              width={audio ? 300 : undefined}
              height={audio ? 54 : undefined}
              muted={expandedVideo && !unmute}
              loop={expandedVideo}
              playsInline
              onLoadedMetadata={({ currentTarget }) => {
                const { videoWidth: linkWidth, videoHeight: linkHeight } = currentTarget;
                const info = { ...commentMediaInfo, type: linkWidth && linkHeight ? 'video' : 'audio', linkWidth, linkHeight };
                onMp4Metadata(info);
                requestMediaFileSize(url);
              }}
            />
          )}
          {showThumbnail && (!audio || poster) && (
            <button
              type='button'
              className={`${styles.mediaToggleButton} ${styles.openMp4}`}
              aria-label={poster && audio ? 'Open audio' : 'Open video'}
              onClick={() => setShowThumbnail(false)}
            />
          )}
        </span>
        {isMobile &&
          (showThumbnail ? (
            <div className={styles.fileInfo}>{getMobileFileSizeLabel(url, fileSize) ?? getDisplayMediaInfoType(measured?.type ?? type, t)}</div>
          ) : (
            <MobileMediaInfo commentMediaInfo={measured ?? commentMediaInfo} fileSize={fileSize} setShowThumbnail={setShowThumbnail} />
          ))}
      </span>
    </span>
  );
};

export default Mp4Player;
