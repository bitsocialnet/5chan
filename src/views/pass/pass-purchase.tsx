import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BaseError, formatEther } from 'viem';
import { usePassPurchase, type PassPurchaseStatus } from '../../hooks/use-pass-purchase';
import LoadingEllipsis from '../../components/loading-ellipsis';
import PassCode from '../../components/pass-code';
import { getPassPurchaseProblem, getPassTransactionUrl, isTestnetPassDeployment, type PassDeployment, type PassPlan } from '../../lib/pass-contract';
import styles from './pass.module.css';

const SECONDS_PER_DAY = 24 * 60 * 60;

const STEP_KEYS = {
  connecting: 'pass_buy_step_connecting',
  confirming: 'pass_buy_step_confirming',
  mining: 'pass_buy_step_mining',
} as const;

const formatDate = (unixSeconds: number, language: string) =>
  new Date(unixSeconds * 1000).toLocaleDateString(language, { year: 'numeric', month: 'long', day: 'numeric' });

// Four significant decimals is under a cent of ETH at any plausible price; the wallet shows the exact amount.
const formatEth = (wei: bigint) => Number(formatEther(wei)).toFixed(4);

const STEPS = ['connecting', 'confirming', 'mining'] as const;

// The step strings end in an ellipsis; only the running step keeps one, animated.
const TRAILING_ELLIPSIS_PATTERN = /\s*(?:\.\.\.|\u2026)\s*$/;

const PROBLEM_KEYS = {
  'prepaid-limit': 'pass_buy_prepaid_limit',
  'price-unavailable': 'pass_buy_price_unavailable',
} as const;

interface PurchaseNoticeProps {
  deployment: PassDeployment;
  purchase: PassPurchaseStatus;
  /** The pass's expiry as read after the payment; undefined until that read returns. */
  validUntil?: string;
  onCheck: () => void;
  onForget: () => void;
}

const PurchaseNotice = ({ deployment, purchase, validUntil, onCheck, onForget }: PurchaseNoticeProps) => {
  const { t } = useTranslation();
  const transactionUrl = 'hash' in purchase && purchase.hash ? getPassTransactionUrl(deployment, purchase.hash) : undefined;
  const transactionLink = transactionUrl && (
    <div>
      <a href={transactionUrl} target='_blank' rel='noopener noreferrer'>
        {t('pass_buy_view_transaction')}
      </a>
    </div>
  );
  if (purchase.status === 'idle') return null;
  if (purchase.status === 'pending') {
    const currentIndex = STEPS.indexOf(purchase.step);
    return (
      <div className={styles.notice} role='status'>
        <ol className={styles.steps}>
          {STEPS.map((step, index) => {
            const label = t(STEP_KEYS[step]);
            return index === currentIndex ? (
              <li key={step} className={styles.currentStep} aria-current='step'>
                <LoadingEllipsis string={label} />
              </li>
            ) : (
              <li key={step} className={index < currentIndex ? styles.doneStep : styles.upcomingStep}>
                {label.replace(TRAILING_ELLIPSIS_PATTERN, '')}
              </li>
            );
          })}
        </ol>
        {transactionLink}
      </div>
    );
  }
  if (purchase.status === 'purchased') {
    return (
      <div className={styles.notice} role='status'>
        <strong>{t(purchase.isEarlier ? 'pass_buy_paid_earlier' : 'pass_buy_success')}</strong>
        {validUntil && <div>{validUntil}</div>}
        {purchase.replacedLogin && <div>{t('pass_buy_login_replaced')}</div>}
        {transactionLink}
      </div>
    );
  }
  if (purchase.status === 'submitted') {
    return (
      <div className={styles.notice} role='alert'>
        <strong>{t('pass_buy_unconfirmed')}</strong>
        {transactionLink}
        <div>
          <button type='button' onClick={onCheck}>
            {t('pass_buy_check_again')}
          </button>{' '}
          <button type='button' onClick={onForget}>
            {t('pass_buy_forget_payment')}
          </button>
        </div>
      </div>
    );
  }
  if (purchase.status === 'unauthorized') {
    return (
      <div className={styles.notice} role='alert'>
        <strong>{t('pass_buy_unauthorized', { error: purchase.error.message, interpolation: { escapeValue: false } })}</strong>
        {transactionLink}
        <div>
          <button type='button' onClick={onCheck}>
            {t('pass_buy_check_again')}
          </button>
        </div>
      </div>
    );
  }
  const problem = purchase.status === 'failed' ? getPassPurchaseProblem(purchase.error) : undefined;
  return (
    <div className={styles.notice} role='alert'>
      <strong>
        {purchase.status === 'no-wallet'
          ? t('pass_buy_no_wallet')
          : purchase.status === 'rejected'
            ? t('pass_buy_rejected')
            : problem
              ? t(PROBLEM_KEYS[problem])
              : t('pass_buy_failed', {
                  error: purchase.error instanceof BaseError ? purchase.error.shortMessage : purchase.error.message,
                  interpolation: { escapeValue: false },
                })}
      </strong>
    </div>
  );
};

const PassPurchase = ({ deployment }: { deployment: PassDeployment }) => {
  const { t, i18n } = useTranslation();
  const { holder, passCode, isRenewable, pass, loadError, reload, purchase, buy, checkPayment, forgetPayment } = usePassPurchase(deployment);
  const [selectedPlanId, setSelectedPlanId] = useState(0);
  // A payment that was sent can still be included, so another one would pay twice. One that is paid needs no other.
  const isLocked = purchase.status === 'pending' || purchase.status === 'submitted' || purchase.status === 'unauthorized';
  const now = Math.floor(Date.now() / 1000);
  const isValid = pass?.expiresAt !== undefined && pass.expiresAt > now;
  const statusKey = isRenewable ? (isValid ? 'pass_buy_status_valid' : 'pass_buy_status_expired') : isValid ? 'pass_auth_device_pass' : undefined;
  const passStatus = pass?.expiresAt === undefined || !statusKey ? undefined : t(statusKey, { date: formatDate(pass.expiresAt, i18n.language) });
  // After a payment the new expiry is the result, so it is shown with the confirmation instead of above the form.
  const showsStatusInNotice = purchase.status === 'purchased' && isValid;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void buy(selectedPlanId);
  };

  const planLabel = (plan: PassPlan) =>
    t('pass_buy_plan', {
      days: Math.round(plan.durationSeconds / SECONDS_PER_DAY),
      price: (plan.priceUsdCents / 100).toFixed(2).replace(/\.00$/, ''),
      eth: formatEth(plan.quoteWei),
    });

  return (
    <div className={`${styles.box} ${styles.infoBox}`}>
      <div className={styles.boxBar}>
        <h2 id='buy'>{t('pass_buy_heading')}</h2>
      </div>
      <div className={`${styles.boxContent} ${styles.purchase}`}>
        {isTestnetPassDeployment(deployment) && (
          <p>
            <strong>{t('pass_buy_testnet', { network: deployment.chain.name })}</strong>
          </p>
        )}
        {!holder ? (
          <p>{t('loading')}...</p>
        ) : (
          <>
            <p>
              <strong>{t('pass_buy_code_notice')}</strong>
            </p>
            {passStatus && !showsStatusInNotice && <p className={isValid ? styles.passValid : styles.passExpired}>{passStatus}</p>}
            {loadError ? (
              <p role='alert'>
                {t('pass_buy_load_failed')}{' '}
                <button type='button' onClick={reload}>
                  {t('refresh')}
                </button>
              </p>
            ) : !pass ? (
              <p>{t('loading')}...</p>
            ) : (
              <form className={styles.purchaseForm} onSubmit={handleSubmit}>
                <fieldset disabled={isLocked}>
                  <legend>{t('pass_buy_choose_plan')}</legend>
                  {pass.plans.map((plan) => (
                    <label key={plan.id}>
                      <input type='radio' name='pass-plan' checked={selectedPlanId === plan.id} onChange={() => setSelectedPlanId(plan.id)} /> {planLabel(plan)}
                    </label>
                  ))}
                </fieldset>
                <button type='submit' disabled={isLocked}>
                  {t('pass_buy_button')}
                </button>
                <p>{t('pass_buy_payer_note')}</p>
              </form>
            )}
            <PurchaseNotice
              deployment={deployment}
              purchase={purchase}
              validUntil={showsStatusInNotice ? passStatus : undefined}
              onCheck={checkPayment}
              onForget={forgetPayment}
            />
            {/* Shown from the moment a payment starts, so they can be saved before the pass depends on them. */}
            {passCode && (pass?.expiresAt !== undefined || purchase.status !== 'idle') && <PassCode passCode={passCode} />}
          </>
        )}
      </div>
    </div>
  );
};

export default PassPurchase;
