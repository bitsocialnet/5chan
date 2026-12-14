import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { useDirectories } from '../../hooks/use-directories';
import { isDirectoryRoute } from '../../lib/utils/route-utils';
import useCreateBoardModalStore from '../../stores/use-create-board-modal-store';
import styles from './directory-board-banner.module.css';

// Fills the slot where 4chan shows its top ad and [Advertise on 4chan]. A directory code like /x/
// serves whichever board wins that directory, so its banner invites readers to compete for it.
// No props, so parent rerenders never change its output.
const DirectoryBoardBanner = memo(() => {
  const { t } = useTranslation();
  const { boardIdentifier } = useParams();
  const directories = useDirectories();
  const openCreateBoardModal = useCreateBoardModalStore((state) => state.openCreateBoardModal);

  // A board opened by its address, even one listed in a directory, doesn't hold the directory code.
  if (!boardIdentifier || !isDirectoryRoute(boardIdentifier, directories)) {
    return null;
  }

  return (
    <div>
      <hr className={styles.aboveMidAd} />
      <hr />
      <button type='button' className={styles.slot} onClick={() => openCreateBoardModal(boardIdentifier)}>
        <img className={styles.logo} src='assets/logo/logo-transparent.png' alt='5chan' width={300} height={120} />
        <span className={styles.message}>
          <span className={styles.headline}>{t('directory_banner_headline', { boardIdentifier })}</span>
          <span className={styles.cta}>{t('directory_banner_cta', { boardIdentifier })}</span>
          <span className={styles.body}>{t('directory_banner_body', { boardIdentifier })}</span>
        </span>
        <span className={styles.action}>{t('create_a_board')}</span>
      </button>
      <div className={styles.adl}>
        [
        <Link to={`/${boardIdentifier}/directory`} className={styles.adlLink}>
          {t('directory_banner_vote', { boardIdentifier })}
        </Link>
        ]
      </div>
    </div>
  );
});
DirectoryBoardBanner.displayName = 'DirectoryBoardBanner';

export default DirectoryBoardBanner;
