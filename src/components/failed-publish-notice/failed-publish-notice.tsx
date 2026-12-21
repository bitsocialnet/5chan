import { type MouseEvent, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import useDeleteFailedPost from '../../hooks/use-delete-failed-post';
import { accountsStore as useAccountsStore } from '../../lib/bitsocial-internals/stores';
import useCancellationSaveStore from '../../stores/use-cancellation-save-store';
import styles from '../post-styles';

// A completed save can replace the button under the next tap with Retry or Delete.
// WebKit touch reports two first clicks, even across a row remount. Keep only the
// attempt key through the write and for 500 ms after it. Keyboard activation has detail 0.
const recentSaveClicks = new Set<string>();
const firstClick = (post: Comment, action: () => Promise<void>, kind?: 'save') => (event: MouseEvent<HTMLButtonElement>) => {
  if (event.detail > 1) return;
  if (event.detail === 1 && post.accountId && post.publishAttemptId) {
    const key = JSON.stringify([post.accountId, post.publishAttemptId]);
    if (recentSaveClicks.has(key)) return;
    if (kind === 'save') {
      recentSaveClicks.add(key);
      void action().finally(() => {
        setTimeout(() => recentSaveClicks.delete(key), 500);
      });
      return;
    }
  }
  void action();
};

const useCancellationSave = (post: Comment) => {
  const isOwner = useAccountsStore((state) => state.activeAccountId === post.accountId);
  return useCancellationSaveStore((state) =>
    isOwner ? state.saves.find((item) => item.accountId === post.accountId && item.attemptId === post.publishAttemptId) : undefined,
  );
};

const FailedPublishNotice = ({ post, deleteRedirectPath }: { post: Comment; deleteRedirectPath?: string }) => {
  const { t } = useTranslation();
  const { canDeleteFailedPost, retryUnavailableReason, isDeletingFailedPost, isRetryingFailedPost, onDeleteFailedPost, onRetryFailedPost } = useDeleteFailedPost(
    post,
    deleteRedirectPath,
  );
  const messageId = useId();
  const save = useCancellationSave(post);
  const isBusy = isDeletingFailedPost || isRetryingFailedPost || save?.saving;
  const remove = canDeleteFailedPost && (
    <span className={styles.failedDeletePostAction}>
      <span className={styles.failedDeletePostBracket}>[</span>
      <button type='button' className={styles.failedDeletePostButton} disabled={isBusy} onClick={firstClick(post, onDeleteFailedPost)}>
        {post.state === 'unconfirmed' ? t('remove_local_copy') : t('delete_post')}
      </button>
      <span className={styles.failedDeletePostBracket}>]</span>
    </span>
  );

  if (save) {
    return (
      <span className={styles.failedPublishNotice}>
        <span id={messageId} role='alert'>
          {post.state === 'unconfirmed' && t('post_delivery_unknown') + ' '}
          {save.saving ? t('board_settings_saving') + '…' : t('post_cancel_save_failed')}
        </span>
        <span className={styles.failedPublishActions}>
          <button type='button' aria-describedby={messageId} disabled={isBusy} onClick={firstClick(post, save.tryAgain, 'save')}>
            {t('try_saving_again')}
          </button>{' '}
          {remove}
        </span>
      </span>
    );
  }
  if (post.publishingState === 'cancellation-pending') return <span role='status'>{t('pending')}</span>;
  if (!canDeleteFailedPost && retryUnavailableReason) return <span className={styles.failedPublishNotice}>{t(retryUnavailableReason)}</span>;

  return (
    <span className={styles.failedPublishNotice}>
      {retryUnavailableReason ? t(retryUnavailableReason) : t('post_publish_failed')}
      <span className={styles.failedPublishActions}>
        {!retryUnavailableReason && (
          <>
            <span className={styles.failedDeletePostAction}>
              <span className={styles.failedDeletePostBracket}>[</span>
              <button type='button' className={styles.failedDeletePostButton} disabled={isBusy} onClick={firstClick(post, onRetryFailedPost)}>
                {t('retry_publish')}
              </button>
              <span className={styles.failedDeletePostBracket}>]</span>
            </span>{' '}
          </>
        )}
        {remove}
      </span>
    </span>
  );
};

export default FailedPublishNotice;
