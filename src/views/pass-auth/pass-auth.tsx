import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { setAccount, useAccount, validateEthWallet, type Account } from '@bitsocial/bitsocial-react-hooks';
import HomeLogo from '../../components/home-logo';
import LoadingEllipsis from '../../components/loading-ellipsis';
import { usePassExpiry } from '../../hooks/use-pass-expiry';
import { getAccountVoteSigner } from '../../lib/directory-vote-signer';
import { PASS_DEPLOYMENT } from '../../lib/pass-contract';
import { logOutOfPass } from '../../lib/posting-pass';
import { copyToClipboard } from '../../lib/utils/clipboard-utils';
import {
  getPassLoginWalletAddress,
  getPassWalletMessage,
  isEthWalletAddress,
  PassLoginRejectedError,
  PassLoginWalletMissingError,
  signPassLoginWithBrowserWallet,
  type PassWallet,
} from '../../lib/utils/pass-wallet-utils';
import styles from './pass-auth.module.css';

type LoginError = 'invalid_address' | 'invalid_signature' | 'no_wallet' | 'rejected' | 'failed';

const ERROR_KEYS: Record<LoginError, string> = {
  invalid_address: 'pass_auth_invalid_address',
  invalid_signature: 'pass_auth_invalid_signature',
  no_wallet: 'pass_buy_no_wallet',
  rejected: 'pass_auth_rejected',
  failed: 'error',
};

// Karma and notifications can replace the account object while someone is typing.
const hasSameLoginWallet = (previous: Account, current: Account) =>
  previous.id === current.id &&
  previous.signer?.privateKey === current.signer?.privateKey &&
  previous.ethWalletDerivation === current.ethWalletDerivation &&
  previous.signerSeedExposed === current.signerSeedExposed &&
  previous.author?.wallets?.eth?.address === current.author?.wallets?.eth?.address;

// 5chan's counterpart of sys.4chan.org/auth. A 5chan Pass is an NFT, so the login is the wallet that
// holds it plus a signature proving the wallet agreed to be used by this device; there is no server
// session, the proof is stored on the device and sent to a board with each post.
const PassAuth = () => {
  const { t, i18n } = useTranslation();
  const account = useAccount();
  // The proof names the device's key address, which stays the same when author.address is a name.
  const authorPublicKey: string | undefined = account?.signer?.address;
  // A login signed before BSIP-22 never shows here: bitsocial-react-hooks replaces a wallet whose proof is not
  // valid with the device's own wallet when the account loads, which logs the device out.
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

  // A pass bought on this device is issued to the device's own address. That pass needs no login, and a login
  // would put another wallet on the device's posts in its place, so the page says so instead of offering one.
  const devicePassExpiry = usePassExpiry(PASS_DEPLOYMENT, getAccountVoteSigner(account)?.address);
  const devicePassDate =
    devicePassExpiry.status === 'valid'
      ? new Date(devicePassExpiry.expiresAt * 1000).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' })
      : undefined;
  // Only a deployed pass can be checked; until then the login says which wallet it is and nothing about a pass.
  const passExpiry = usePassExpiry(PASS_DEPLOYMENT, currentLogin?.address);

  const [walletAddress, setWalletAddress] = useState('');
  const [signature, setSignature] = useState('');
  // Fixed when the form first asks for a signature, so the message the wallet signed is the one checked.
  const [timestamp] = useState(() => Math.floor(Date.now() / 1000));
  const [hasCopied, setHasCopied] = useState(false);
  const [error, setError] = useState<LoginError>();
  const [isSaving, setIsSaving] = useState(false);
  const [isAwaitingWallet, setIsAwaitingWallet] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    document.title = t('pass_auth_document_title');
  }, [t]);

  const message = getPassWalletMessage(authorPublicKey, walletAddress.trim(), timestamp);

  const handleCopyMessage = async () => {
    try {
      await copyToClipboard(message);
    } catch {
      // The message is also shown in the form, so it can still be selected and copied by hand.
      return;
    }
    setHasCopied(true);
    setTimeout(() => setHasCopied(false), 2000);
  };

  const saveLogin = async (wallet: PassWallet) => {
    if (!account || !authorPublicKey) return;
    try {
      await validateEthWallet(wallet, authorPublicKey);
    } catch {
      setError('invalid_signature');
      return;
    }
    try {
      await setAccount({ ...account, author: { ...account.author, wallets: { ...account.author?.wallets, eth: wallet } } });
      setWalletAddress('');
      setSignature('');
    } catch (saveError) {
      console.error(saveError);
      setError('failed');
    }
  };

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!account || !authorPublicKey) return;
    const address = walletAddress.trim();
    if (!isEthWalletAddress(address)) {
      setError('invalid_address');
      return;
    }
    setError(undefined);
    setIsSaving(true);
    await saveLogin({ address, timestamp, signature: { signature: signature.trim(), type: 'eip191' } });
    setIsSaving(false);
  };

  // The one-click login: the browser wallet gives its address and signs the same message the form shows.
  const handleConnectWallet = async () => {
    if (!account || !authorPublicKey) return;
    setError(undefined);
    setIsSaving(true);
    setIsAwaitingWallet(true);
    try {
      const wallet = await signPassLoginWithBrowserWallet(authorPublicKey);
      setIsAwaitingWallet(false);
      await saveLogin(wallet);
    } catch (walletError) {
      if (walletError instanceof PassLoginWalletMissingError) setError('no_wallet');
      else if (walletError instanceof PassLoginRejectedError) setError('rejected');
      else {
        console.error(walletError);
        setError('failed');
      }
    }
    setIsAwaitingWallet(false);
    setIsSaving(false);
  };

  const handleLogout = async () => {
    if (!account) return;
    setError(undefined);
    setIsSaving(true);
    try {
      await logOutOfPass(account);
    } catch (saveError) {
      console.error(saveError);
      setError('failed');
    }
    setIsSaving(false);
  };

  return (
    <div className={styles.content}>
      <HomeLogo />
      <h1 className={styles.title}>5chan Pass</h1>
      {!currentLogin || currentLogin.failed ? null : currentLogin.address ? (
        <div className={styles.loggedIn}>
          {/* A wallet known to hold no valid pass unlocks nothing, so the login is not called a success. */}
          {(passExpiry.status === 'valid' || passExpiry.status === 'unknown') && <h2 className={styles.success}>{t('pass_auth_success')}</h2>}
          <p>{t('pass_auth_logged_in', { address: currentLogin.address, interpolation: { escapeValue: false } })}</p>
          {passExpiry.status === 'none' ? (
            <p className={styles.passMissing}>{t('pass_auth_pass_none')}</p>
          ) : passExpiry.status === 'valid' || passExpiry.status === 'expired' ? (
            <p className={passExpiry.status === 'valid' ? styles.passValid : styles.passMissing}>
              {t(passExpiry.status === 'valid' ? 'pass_auth_pass_valid' : 'pass_auth_pass_expired', {
                date: new Date(passExpiry.expiresAt * 1000).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' }),
              })}
            </p>
          ) : null}
          {devicePassDate && passExpiry.status !== 'valid' && <p className={styles.passValid}>{t('pass_auth_device_pass_unused', { date: devicePassDate })}</p>}
          <button type='button' disabled={isSaving} onClick={handleLogout}>
            {t('log_out')}
          </button>
        </div>
      ) : devicePassDate ? (
        <div className={styles.loggedIn}>
          <h2 className={styles.success}>{t('pass_auth_device_pass', { date: devicePassDate })}</h2>
          <p>{t('pass_auth_device_pass_no_login')}</p>
        </div>
      ) : (
        <>
          <div className={styles.connect}>
            <button type='button' disabled={isSaving || !authorPublicKey} onClick={handleConnectWallet}>
              {t('pass_auth_connect_wallet')}
            </button>
            {isAwaitingWallet && (
              <p role='status'>
                <LoadingEllipsis string={t('pass_buy_step_connecting')} />
              </p>
            )}
          </div>
          <details className={styles.manual}>
            <summary>{t('pass_auth_manual')}</summary>
            <form className={styles.form} onSubmit={handleLogin}>
              <table className={styles.table}>
                <tbody>
                  <tr>
                    <th scope='row'>
                      <label htmlFor='pass-auth-wallet'>{t('wallet_address')}</label>
                    </th>
                    <td>
                      <input
                        id='pass-auth-wallet'
                        type='text'
                        value={walletAddress}
                        onChange={(event) => setWalletAddress(event.target.value)}
                        placeholder='0x...'
                        autoCorrect='off'
                        autoCapitalize='off'
                        autoComplete='off'
                        spellCheck='false'
                        required
                      />
                    </td>
                  </tr>
                  <tr>
                    <th scope='row'>
                      <label htmlFor='pass-auth-message'>{t('pass_auth_message')}</label>
                    </th>
                    <td>
                      <textarea id='pass-auth-message' value={message} placeholder={t('pass_auth_message_placeholder')} rows={4} readOnly />
                      <div className={styles.fieldTip}>
                        <Trans
                          i18nKey='copy_message_etherscan'
                          components={{
                            1: <button type='button' key='copy-message-button' onClick={handleCopyMessage} disabled={!message} />,
                            // eslint-disable-next-line
                            2: <a key='etherscan-link' href='https://etherscan.io/verifiedSignatures' target='_blank' rel='noopener noreferrer' />,
                          }}
                          values={{ copy: hasCopied ? t('copied') : t('copy') }}
                        />
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <th scope='row'>
                      <label htmlFor='pass-auth-signature'>{t('pass_auth_signature')}</label>
                    </th>
                    <td>
                      <input
                        id='pass-auth-signature'
                        type='text'
                        value={signature}
                        onChange={(event) => setSignature(event.target.value)}
                        placeholder='0x...'
                        autoCorrect='off'
                        autoCapitalize='off'
                        autoComplete='off'
                        spellCheck='false'
                        required
                      />
                    </td>
                  </tr>
                  <tr>
                    <td colSpan={2} className={styles.submitCell}>
                      <button type='submit' disabled={isSaving || !authorPublicKey}>
                        {t('submit')}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </form>
          </details>
        </>
      )}
      {(error || currentLogin?.failed) && (
        <p className={styles.error} role='alert'>
          {t(ERROR_KEYS[error ?? 'failed'])}
        </p>
      )}
      <hr className={styles.separator} />
      <p className={styles.note}>{t('pass_auth_privacy')}</p>
      <p className={styles.note}>
        <Trans i18nKey='pass_auth_no_pass' components={{ 1: <Link to='/pass' /> }} />
      </p>
    </div>
  );
};

export default PassAuth;
