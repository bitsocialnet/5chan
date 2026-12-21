import { useTranslation } from 'react-i18next';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import useDeleteFailedPost from '../../hooks/use-delete-failed-post';
import styles from '../post-styles';

const FailedPublishNotice = ({ post, deleteRedirectPath }: { post: Comment; deleteRedirectPath?: string }) => {
  const { t } = useTranslation();
  const { retryUnavailableReason, isDeletingFailedPost, isRetryingFailedPost, onDeleteFailedPost, onRetryFailedPost } = useDeleteFailedPost(post, deleteRedirectPath);
  const isBusy = isDeletingFailedPost || isRetryingFailedPost;

  return (
    <span className={styles.failedPublishNotice}>
      {retryUnavailableReason ? t(retryUnavailableReason) : t('post_publish_failed')}
      <span className={styles.failedPublishActions}>
        {!retryUnavailableReason && (
          <>
            <span className={styles.failedDeletePostAction}>
              <span className={styles.failedDeletePostBracket}>[</span>
              <button type='button' className={styles.failedDeletePostButton} disabled={isBusy} onClick={onRetryFailedPost}>
                {t('retry_publish')}
              </button>
              <span className={styles.failedDeletePostBracket}>]</span>
            </span>{' '}
          </>
        )}
        <span className={styles.failedDeletePostAction}>
          <span className={styles.failedDeletePostBracket}>[</span>
          <button type='button' className={styles.failedDeletePostButton} disabled={isBusy} onClick={onDeleteFailedPost}>
            {t('delete_post')}
          </button>
          <span className={styles.failedDeletePostBracket}>]</span>
        </span>
      </span>
    </span>
  );
};

export default FailedPublishNotice;
