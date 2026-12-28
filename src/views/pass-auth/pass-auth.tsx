import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccount, type Account } from '@bitsocial/bitsocial-react-hooks';
import { privateKeyToAccount } from 'viem/accounts';
import PassCode from '../../components/pass-code';
import { usePassExpiry } from '../../hooks/use-pass-expiry';
import { useStoredPassCode } from '../../hooks/use-stored-pass';
import { getAccountVoteSigner } from '../../lib/directory-vote-signer';
import { getPassCodePrivateKey, parsePassCode } from '../../lib/pass-code';
import { PASS_DEPLOYMENT, readPassExpiry } from '../../lib/pass-contract';
import { authorizePassCode, logOutOfPass, PassCodeReplacedError } from '../../lib/posting-pass';
import { getPassLoginWalletAddress } from '../../lib/utils/pass-wallet-utils';
import styles from './pass-auth.module.css';

type LoginError = 'invalid_code' | 'no_pass' | 'replaced' | 'failed';

const ERROR_KEYS: Record<LoginError, string> = {
  invalid_code: 'pass_auth_code_invalid',
  no_pass: 'pass_auth_code_no_pass',
  replaced: 'pass_auth_replaced',
  failed: 'error',
};

// Karma and notifications can replace the account object while someone is typing.
const hasSameLoginWallet = (previous: Account, current: Account) =>
  previous.id === current.id &&
  previous.signer?.privateKey === current.signer?.privateKey &&
  previous.ethWalletDerivation === current.ethWalletDerivation &&
  previous.signerSeedExposed === current.signerSeedExposed &&
  previous.author?.wallets?.eth?.address === current.author?.wallets?.eth?.address;

// 5chan's counterpart of sys.4chan.org/auth, laid out like it: a Token and a PIN authorize the device. There is
// no server session behind them. They derive the wallet that holds the pass (see pass-code.ts), and a device
// that has them signs its posts' wallet proof and its votes with that wallet.
const PassAuth = () => {
  const { t, i18n } = useTranslation();
  const account = useAccount();
  const passCode = useStoredPassCode(account?.id);
  // A login with the Token and PIN that are stored already keeps the address, but it has just seen their pass.
  const [loginCount, setLoginCount] = useState(0);
  const passExpiry = usePassExpiry(PASS_DEPLOYMENT, passCode ? getAccountVoteSigner(account, passCode)?.address : undefined, loginCount);
  // Whether author.wallets.eth is a login is checked against the account's own wallet, which takes a moment.
  const [login, setLogin] = useState<{ account: Account; address?: string; failed?: boolean }>();
  const currentLogin = login && account && hasSameLoginWallet(login.account, account) ? login : undefined;

  useEffect(() => {
    if (!account || currentLogin) return;
    let cancelled = false;
    getPassLoginWalletAddress(account).then(
      (address) => {
        if (!cancelled) setLogin({ account, address });
      },
      () => {
        if (!cancelled) setLogin({ account, failed: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [account, currentLogin]);

  // A login made before passes had a Token and PIN put an outside wallet on the device; it can still be undone.
  const legacyWalletAddress = passCode ? undefined : currentLogin?.address;

  const [token, setToken] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<LoginError>();
  const [isSaving, setIsSaving] = useState(false);
  // The Token the logout warning was about: another tab can replace it before the second click.
  const [confirmingToken, setConfirmingToken] = useState<string>();
  const isConfirmingLogout = passCode !== undefined && confirmingToken === passCode.token;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    document.title = t('pass_auth_document_title');
  }, [t]);

  // A Token and PIN made for a payment that never landed hold no pass: the device is not authorized by them, and
  // entering others replaces them.
  const isAuthorized = passCode !== undefined && passExpiry.status !== 'none' && passExpiry.status !== 'loading';
  const isCheckingPass = passCode !== undefined && passExpiry.status === 'loading';

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!account) return;
    const enteredCode = parsePassCode(token, pin);
    if (!enteredCode) {
      setError('invalid_code');
      return;
    }
    setError(undefined);
    setIsSaving(true);
    // What the device has now: a payment confirmed while this login is checked stores other ones, which stay.
    const shown = passCode;
    try {
      // Only a Token and PIN whose wallet was issued a pass log in; an expired pass does, so it can be renewed here.
      if (!PASS_DEPLOYMENT) throw new Error('No 5chan Pass contract is deployed');
      const expiresAt = await readPassExpiry(PASS_DEPLOYMENT, privateKeyToAccount(getPassCodePrivateKey(enteredCode)).address);
      if (expiresAt === undefined) {
        setError('no_pass');
      } else {
        await authorizePassCode(account, enteredCode, { shown });
        setLoginCount((count) => count + 1);
        setToken('');
        setPin('');
      }
    } catch (loginError) {
      console.error(loginError);
      setError(loginError instanceof PassCodeReplacedError ? 'replaced' : 'failed');
    }
    setIsSaving(false);
  };

  const handleLogout = async () => {
    if (!account) return;
    // The Token and PIN leave the device with the logout, so the first click only warns.
    if (passCode && !isConfirmingLogout) {
      setConfirmingToken(passCode.token);
      return;
    }
    setError(undefined);
    setIsSaving(true);
    try {
      await logOutOfPass(account, passCode);
      setConfirmingToken(undefined);
    } catch (saveError) {
      console.error(saveError);
      setError('failed');
    }
    setIsSaving(false);
  };

  const logoutButton = (
    <button type='button' disabled={isSaving} onClick={handleLogout}>
      {t('log_out')}
    </button>
  );
  const passCodeLogout = passCode && (
    <>
      <PassCode passCode={passCode} />
      {isConfirmingLogout && (
        <p className={styles.passMissing} role='alert'>
          {t('pass_auth_logout_warning')}
        </p>
      )}
      {logoutButton}
    </>
  );
  // What the device can log out of while it is not authorized by a pass.
  const otherLogouts = (
    <>
      {passCodeLogout && <div className={styles.authorized}>{passCodeLogout}</div>}
      {legacyWalletAddress && (
        <div className={styles.authorized}>
          <p>{t('pass_auth_logged_in', { address: legacyWalletAddress, interpolation: { escapeValue: false } })}</p>
          {logoutButton}
        </div>
      )}
    </>
  );

  return (
    <div className={styles.content}>
      <h1 className={styles.title}>5chan Pass</h1>
      {(error || currentLogin?.failed) && (
        <h3 className={styles.error} role='alert'>
          {t(ERROR_KEYS[error ?? 'failed'])}
        </h3>
      )}
      {isAuthorized ? (
        <div className={styles.authorized}>
          {passExpiry.status !== 'expired' && error !== 'replaced' && <h3 className={styles.success}>{t('pass_auth_success')}</h3>}
          {(passExpiry.status === 'valid' || passExpiry.status === 'expired') && (
            <p className={passExpiry.status === 'valid' ? styles.passValid : styles.passMissing}>
              {t(passExpiry.status === 'valid' ? 'pass_auth_device_pass' : 'pass_buy_status_expired', {
                date: new Date(passExpiry.expiresAt * 1000).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' }),
              })}
            </p>
          )}
          {passCodeLogout}
        </div>
      ) : isCheckingPass ? (
        <div className={styles.authorized}>{passCodeLogout}</div>
      ) : !currentLogin || currentLogin.failed ? null : !PASS_DEPLOYMENT ? (
        <div className={styles.form}>
          {otherLogouts}
          <p>{t('pass_auth_not_on_sale')}</p>
        </div>
      ) : (
        <form className={styles.form} onSubmit={handleLogin}>
          {otherLogouts}
          <table>
            <tbody>
              <tr>
                <th scope='row'>
                  <label htmlFor='pass-auth-token'>{t('pass_token')}</label>
                </th>
                <td>
                  <input
                    id='pass-auth-token'
                    type='text'
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    autoCorrect='off'
                    autoCapitalize='characters'
                    autoComplete='off'
                    spellCheck='false'
                    required
                  />
                </td>
              </tr>
              <tr>
                <th scope='row'>
                  <label htmlFor='pass-auth-pin'>{t('pass_pin')}</label>
                </th>
                <td>
                  <input
                    id='pass-auth-pin'
                    type='password'
                    value={pin}
                    onChange={(event) => setPin(event.target.value)}
                    inputMode='numeric'
                    autoComplete='off'
                    required
                  />
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr className={styles.rowSpace}>
                <td colSpan={2}>
                  <button type='submit' disabled={isSaving || !account}>
                    {t('submit')}
                  </button>
                </td>
              </tr>
            </tfoot>
          </table>
        </form>
      )}
      <div className={styles.footer}>
        <hr />
        {PASS_DEPLOYMENT && <p>{t('pass_auth_lost')}</p>}
        <p>
          <Trans i18nKey='pass_auth_no_pass' components={{ 1: <Link to='/pass' /> }} />
        </p>
        <p>{t('pass_auth_privacy')}</p>
      </div>
    </div>
  );
};

export default PassAuth;
