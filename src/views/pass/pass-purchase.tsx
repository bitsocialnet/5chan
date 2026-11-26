import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEther } from 'viem';
import { usePassPurchase, type PassPurchaseStatus } from '../../hooks/use-pass-purchase';
import { getPassTransactionUrl, isTestnetPassDeployment, type PassDeployment, type PassPlan } from '../../lib/pass-contract';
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

const PurchaseNotice = ({ deployment, purchase }: { deployment: PassDeployment; purchase: PassPurchaseStatus }) => {
  const { t } = useTranslation();
  if (purchase.status === 'idle') return null;
  if (purchase.status === 'pending') return <p role='status'>{t(STEP_KEYS[purchase.step])}</p>;
  if (purchase.status === 'purchased') {
    const transactionUrl = getPassTransactionUrl(deployment, purchase.hash);
    return (
      <p role='status'>
        {t('pass_buy_success')}{' '}
        {transactionUrl && (
          <a href={transactionUrl} target='_blank' rel='noopener noreferrer'>
            {t('pass_buy_view_transaction')}
          </a>
        )}
      </p>
    );
  }
  return (
    <p role='alert'>
      {purchase.status === 'no-wallet'
        ? t('pass_buy_no_wallet')
        : purchase.status === 'rejected'
          ? t('pass_buy_rejected')
          : t('pass_buy_failed', { error: purchase.error.message, interpolation: { escapeValue: false } })}
    </p>
  );
};

const PassPurchase = ({ deployment }: { deployment: PassDeployment }) => {
  const { t, i18n } = useTranslation();
  const { holder, pass, loadError, reload, purchase, buy } = usePassPurchase(deployment);
  const [selectedPlanId, setSelectedPlanId] = useState(0);
  const isPending = purchase.status === 'pending';
  const now = Math.floor(Date.now() / 1000);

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
              {t('pass_buy_holder')} <code className={styles.holderAddress}>{holder}</code>
            </p>
            <p>
              <strong>{t('pass_buy_backup')}</strong>
            </p>
            {pass?.expiresAt !== undefined && (
              <p>
                {t(pass.expiresAt > now ? 'pass_buy_status_valid' : 'pass_buy_status_expired', {
                  date: formatDate(pass.expiresAt, i18n.language),
                })}
              </p>
            )}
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
                <fieldset disabled={isPending}>
                  <legend>{t('pass_buy_choose_plan')}</legend>
                  {pass.plans.map((plan) => (
                    <label key={plan.id}>
                      <input type='radio' name='pass-plan' checked={selectedPlanId === plan.id} onChange={() => setSelectedPlanId(plan.id)} /> {planLabel(plan)}
                    </label>
                  ))}
                </fieldset>
                <button type='submit' disabled={isPending}>
                  {t('pass_buy_button')}
                </button>
                <p>{t('pass_buy_payer_note')}</p>
              </form>
            )}
            <PurchaseNotice deployment={deployment} purchase={purchase} />
          </>
        )}
      </div>
    </div>
  );
};

export default PassPurchase;
