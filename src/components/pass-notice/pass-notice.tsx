import { useTranslation } from 'react-i18next';
import { usePostingPass } from '../../hooks/use-posting-pass';
import styles from './pass-notice.module.css';

/**
 * 4chan's "You are using a 4chan Pass. [Logout]" line of the post form. Shown only once the contract confirms the
 * wallet posts carry holds a valid pass; [Logout] only when that wallet came from a login, since a pass held by
 * the device's own address has nothing to log out of. `row` renders it as a row of the post form's table.
 */
const PassNotice = ({ row = false }: { row?: boolean }) => {
  const { t } = useTranslation();
  const { isUsingPass, logOut } = usePostingPass();
  if (!isUsingPass) return null;

  const notice = (
    <div className={styles.notice}>
      {t('pass_notice_using')}
      {logOut && (
        <>
          {' '}
          [
          <button type='button' className={styles.logOut} onClick={() => void logOut().catch((error) => console.error('Failed to log out of the 5chan Pass', error))}>
            {t('log_out')}
          </button>
          ]
        </>
      )}
    </div>
  );
  return row ? (
    <tr>
      <td colSpan={2}>{notice}</td>
    </tr>
  ) : (
    notice
  );
};

export default PassNotice;
