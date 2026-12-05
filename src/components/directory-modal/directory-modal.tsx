import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import useCreateBoardModalStore from '../../stores/use-create-board-modal-store';
import useDirectoryModalStore from '../../stores/use-directory-modal-store';
import styles from './directory-modal.module.css';

const DIRECTORIES_LIST_URL = 'https://github.com/bitsocialnet/lists/tree/master/5chan-directories';

// Shown for a directory code no board holds yet. That code has no directory page to vote on, so a board gets it
// through the directories list.
const DirectoryModal = () => {
  const { t } = useTranslation();
  const { showModal, closeDirectoryModal } = useDirectoryModalStore();
  const openCreateBoardModal = useCreateBoardModalStore((state) => state.openCreateBoardModal);
  const location = useLocation();
  const isHomeView = location.pathname === '/';

  if (!showModal) {
    return null;
  }

  const createBoard = () => {
    closeDirectoryModal();
    openCreateBoardModal();
  };

  return (
    <div className={`${styles.backdrop} ${isHomeView ? styles.backdropHome : ''}`}>
      <button type='button' className={styles.backdropButton} aria-label='Close directory modal' onClick={closeDirectoryModal} />
      <dialog open className={styles.directoryDialog} aria-modal='true' aria-labelledby='directory-modal-title'>
        <div className={styles.hd}>
          <h2 id='directory-modal-title'>This board doesn&apos;t exist yet</h2>
          <button
            type='button'
            className={`${styles.closeButton} ${isHomeView ? styles.closeButtonHome : ''}`}
            onClick={closeDirectoryModal}
            title={t('close')}
            aria-label={t('close')}
          />
        </div>
        <div className={styles.bd}>
          <p>
            Anyone can create a board. To list yours here, open a pull request adding it to the{' '}
            <a href={DIRECTORIES_LIST_URL} target='_blank' rel='noopener noreferrer'>
              5chan directories list
            </a>
            .
          </p>
        </div>
        <div className={styles.directoryFooter}>
          <button type='button' onClick={createBoard}>
            {t('create_a_board')}
          </button>
          <button type='button' onClick={closeDirectoryModal}>
            {t('close')}
          </button>
        </div>
      </dialog>
    </div>
  );
};

export default DirectoryModal;
