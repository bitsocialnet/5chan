import { useTranslation } from 'react-i18next';
import { type CommentMediaInfo, formatFileSize, getDisplayMediaInfoType, getMediaDimensions } from '../../lib/utils/media-utils';
import styles from './comment-media.module.css';

interface MobileMediaInfoProps {
  commentMediaInfo?: CommentMediaInfo;
  fileSize?: number;
  setShowThumbnail?: (showThumbnail: boolean) => void;
}

const MobileMediaInfo = ({ commentMediaInfo, fileSize, setShowThumbnail }: MobileMediaInfoProps) => {
  const { t } = useTranslation();
  const { type, url } = commentMediaInfo || {};
  const mediaDimensions = getMediaDimensions(commentMediaInfo);
  return (
    <>
      {type && (
        <div className={styles.fileInfo}>
          <a href={url} target='_blank' rel='noopener noreferrer'>
            {url && url.length > 30 ? url.slice(0, 30) + '...' : url}
          </a>{' '}
          ({fileSize !== undefined ? formatFileSize(fileSize) : getDisplayMediaInfoType(type, t)}
          {mediaDimensions && `, ${mediaDimensions}`})
        </div>
      )}
      {setShowThumbnail && (type === 'iframe' || type === 'video' || type === 'audio' || type === 'swf') && (
        <div className={styles.closeButton}>
          <button
            type='button'
            className='button'
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setShowThumbnail(true);
              }
            }}
            onClick={() => setShowThumbnail(true)}
          >
            {t('close')}
          </button>
        </div>
      )}
    </>
  );
};
export default MobileMediaInfo;
