import { requestMediaFileSize } from '../../stores/use-media-file-size-store';
import useExpandedMediaStore from '../../stores/use-expanded-media-store';
import useIsMobile from '../../hooks/use-is-mobile';
import { useTranslation } from 'react-i18next';
import { type CommentMediaInfo, getMobileFileSizeLabel, getDisplayMediaInfoType } from '../../lib/utils/media-utils';
import VideoStill from '../video-still';
import ExpandedVideo from './expanded-video';
import MobileMediaInfo from './mobile-media-info';
import styles from './comment-media.module.css';

interface VideoPlayerProps {
  commentMediaInfo: CommentMediaInfo;
  measured?: CommentMediaInfo;
  onVideoMetadata: (info: CommentMediaInfo) => void;
  fileSize?: number;
  showThumbnail?: boolean;
  setShowThumbnail: (showThumbnail: boolean) => void;
  parentCid?: string;
  isFloatingEmbed?: boolean;
  displayWidth?: string;
  displayHeight?: string;
}

const VideoPlayer = ({
  commentMediaInfo,
  measured,
  fileSize,
  onVideoMetadata,
  showThumbnail,
  setShowThumbnail,
  parentCid: isReply,
  isFloatingEmbed,
  displayWidth,
  displayHeight,
}: VideoPlayerProps) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const { url, thumbnail, type } = commentMediaInfo;
  const audio = measured?.type === 'audio';
  const fit = useExpandedMediaStore((s) => s.fitExpandedImagesToScreen);
  const mediaClass = `${isMobile ? styles.mediaMobile : isReply ? styles.mediaDesktopReply : styles.mediaDesktopOp} ${fit ? styles.fitToScreen : ''}`;
  const handleMetadata = ({ height: linkHeight, width: linkWidth }: { height: number; width: number }) => {
    onVideoMetadata({ ...commentMediaInfo, type: linkWidth && linkHeight ? 'video' : 'audio', linkWidth, linkHeight });
    requestMediaFileSize(url);
  };

  if (!showThumbnail) {
    return (
      <span className={styles.content}>
        <span className={mediaClass} data-expanded-media='true'>
          <ExpandedVideo
            audio={audio}
            onMetadata={handleMetadata}
            size={measured?.linkWidth && measured.linkHeight ? { height: measured.linkHeight, width: measured.linkWidth } : undefined}
            url={url}
          />
          {isMobile && <MobileMediaInfo commentMediaInfo={measured ?? commentMediaInfo} fileSize={fileSize} setShowThumbnail={setShowThumbnail} />}
        </span>
      </span>
    );
  }

  const sizeClass = isMobile || isReply ? `${styles.thumbnailSmall} ${isMobile ? styles.thumbnailMobile : styles.thumbnailReplyDesktop}` : styles.thumbnailBig;
  const previewClass = isFloatingEmbed ? styles.floatingEmbed : sizeClass;
  const dimensions = { '--width': audio ? '100%' : displayWidth, '--height': audio ? '100%' : displayHeight } as React.CSSProperties;
  const poster = type === 'video' && thumbnail;
  return (
    <span className={styles.content}>
      <span className={styles.thumbnail}>
        <span className={`${previewClass} ${styles.videoPreview}`} style={dimensions}>
          {poster ? (
            <img src={poster} alt='' onLoad={() => requestMediaFileSize(url)} />
          ) : audio ? (
            <audio src={url} aria-label='Audio preview' controls preload='metadata' />
          ) : (
            <VideoStill onStill={handleMetadata} url={url} />
          )}
          {(!audio || poster) && (
            <button
              type='button'
              className={`${styles.mediaToggleButton} ${styles.openVideo}`}
              aria-label={audio ? 'Open audio' : 'Open video'}
              onClick={() => setShowThumbnail(false)}
            />
          )}
        </span>
        {isMobile && <div className={styles.fileInfo}>{getMobileFileSizeLabel(url, fileSize) ?? getDisplayMediaInfoType(measured?.type ?? type, t)}</div>}
      </span>
    </span>
  );
};

export default VideoPlayer;
