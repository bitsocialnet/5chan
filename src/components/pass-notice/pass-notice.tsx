import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { usePostingPass } from '../../hooks/use-posting-pass';
import styles from './pass-notice.module.css';

/**
 * 4chan's "You are using a 4chan Pass. [Logout]" line of the post form. Shown only once the contract confirms the
 * wallet posts carry holds a valid pass. [Logout] leads to the login page, which warns before it removes the
 * device's Token and PIN. `row` renders it as a row of the post form's table, styled like the form's rules.
 */
const PassNotice = ({ row = false }: { row?: boolean }) => {
  const { t } = useTranslation();
  const { isUsingPass, canLogOut } = usePostingPass();
  if (!isUsingPass) return null;

  const notice = (
    <div className={styles.notice}>
      {t('pass_notice_using')}
      {canLogOut && (
        <>
          {' '}
          [<Link to='/pass/auth'>{t('log_out')}</Link>]
        </>
      )}
    </div>
  );
  return row ? (
    <tr className='rules'>
      <td colSpan={2}>{notice}</td>
    </tr>
  ) : (
    notice
  );
};

export default PassNotice;
