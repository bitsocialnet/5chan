import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PassCode as PassCodeValue } from '../../lib/pass-code';
import { copyToClipboard } from '../../lib/utils/clipboard-utils';
import styles from './pass-code.module.css';

/** The Token and PIN of this device's 5chan Pass, shown so the holder can save them: they are the pass. */
const PassCode = ({ passCode }: { passCode: PassCodeValue }) => {
  const { t } = useTranslation();
  const [hasCopied, setHasCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await copyToClipboard(`${t('pass_token')}: ${passCode.token}\n${t('pass_pin')}: ${passCode.pin}`);
    } catch {
      // Both are shown in full, so they can still be selected and copied by hand.
      return;
    }
    setHasCopied(true);
    setTimeout(() => setHasCopied(false), 2000);
  };

  return (
    <div className={styles.passCode}>
      <table>
        <tbody>
          <tr>
            <th scope='row'>{t('pass_token')}</th>
            <td>
              <code>{passCode.token}</code>
            </td>
          </tr>
          <tr>
            <th scope='row'>{t('pass_pin')}</th>
            <td>
              <code>{passCode.pin}</code>
            </td>
          </tr>
        </tbody>
      </table>
      <button type='button' onClick={handleCopy}>
        {hasCopied ? t('copied') : t('copy')}
      </button>
      <p>
        <strong>{t('pass_code_keep_secret')}</strong>
      </p>
    </div>
  );
};

export default PassCode;
