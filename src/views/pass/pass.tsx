import { useEffect } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { HashLink } from 'react-router-hash-link';
import { Link } from 'react-router-dom';
import HomeFooter from '../../components/home-footer';
import HomeLogo from '../../components/home-logo';
import { PASS_DEPLOYMENT } from '../../lib/pass-contract';
import { PASS_PAYOUT_ADDRESS } from '../../lib/pass-deployment-id';
import PassPurchase from './pass-purchase';
import styles from './pass.module.css';

const overviewQuestionLinks = [
  { id: 'whatpass', key: 'pass_question_what_is' },
  { id: 'available', key: 'pass_question_available' },
  { id: 'whatdoes', key: 'pass_question_what_does' },
  { id: 'governance', key: 'pass_question_governance' },
  { id: 'whatnot', key: 'pass_question_what_not' },
  { id: 'vip', key: 'pass_question_vip' },
  { id: 'challenge', key: 'pass_question_challenge' },
  { id: 'payment', key: 'pass_question_payment' },
  { id: 'pricing', key: 'pass_question_pricing' },
  { id: 'nft', key: 'pass_question_nft' },
  { id: 'proceeds', key: 'pass_question_proceeds' },
] as const;

const faqQuestionLinks = [
  { id: 'needpass', key: 'pass_question_need' },
  { id: 'fiat', key: 'pass_question_fiat' },
  { id: 'vpn', key: 'pass_question_vpn' },
  { id: 'bypass', key: 'pass_question_bypass' },
  { id: 'privileges', key: 'pass_question_privileges' },
] as const;

const Pass = () => {
  const { t } = useTranslation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    document.title = t('pass_document_title');
  }, [t]);

  return (
    <div className={styles.wrapper}>
      <div className={styles.content}>
        <HomeLogo />
        <div className={`${styles.box} ${styles.infoBox}`}>
          <div className={styles.boxBar}>
            <h2>{t('pass_heading')}</h2>
          </div>
          <div className={styles.boxContent}>
            <Trans
              i18nKey='pass_intro_body_launched'
              components={{
                strong: <strong />,
                vip: <Link to='/vip' />,
              }}
            />
            <div className={styles.login}>
              <Trans i18nKey='pass_login_prompt' components={{ 1: <Link to='/pass/auth' /> }} />
            </div>
          </div>
        </div>
        {PASS_DEPLOYMENT && <PassPurchase deployment={PASS_DEPLOYMENT} />}
        <div className={styles.columns}>
          <div className={`${styles.box} ${styles.leftBox}`}>
            <div className={styles.boxBar}>
              <h2>{t('pass_questions')}</h2>
            </div>
            <div className={styles.boxContent}>
              <ul className={styles.list}>
                <li>
                  <strong>
                    <HashLink to='#overview'>{t('pass_overview')}</HashLink>
                  </strong>
                  <ul>
                    {overviewQuestionLinks.map(({ id, key }) => (
                      <li key={id}>
                        <HashLink to={`#${id}`}>{t(key)}</HashLink>
                      </li>
                    ))}
                  </ul>
                </li>
                <li>
                  <strong>
                    <HashLink to='#faq'>{t('pass_faq')}</HashLink>
                  </strong>
                  <ul>
                    {faqQuestionLinks.map(({ id, key }) => (
                      <li key={id}>
                        <HashLink to={`#${id}`}>{t(key)}</HashLink>
                      </li>
                    ))}
                  </ul>
                </li>
              </ul>
            </div>
          </div>
          <div className={`${styles.box} ${styles.rightBox}`}>
            <div className={styles.boxBar}>
              <h2 id='overview'>{t('pass_overview')}</h2>
            </div>
            <div className={styles.boxContent}>
              <dl>
                <dt className={styles.first} id='whatpass'>
                  {t('pass_question_what_is')}
                </dt>
                <dd>
                  <Trans
                    i18nKey='pass_answer_what_is_launched'
                    components={{
                      vip: <Link to='/vip' />,
                    }}
                  />
                </dd>
                <dt id='available'>{t('pass_question_available')}</dt>
                <dd>{t('pass_answer_available_launched')}</dd>
                <dt id='whatdoes'>{t('pass_question_what_does')}</dt>
                <dd>
                  <Trans
                    i18nKey='pass_answer_what_does_launched'
                    components={{
                      vip: <Link to='/vip' />,
                    }}
                  />
                </dd>
                <dt id='governance'>{t('pass_question_governance')}</dt>
                <dd>{t('pass_answer_governance')}</dd>
                <dt id='whatnot'>{t('pass_question_what_not')}</dt>
                <dd>
                  <Trans
                    i18nKey='pass_answer_what_not_launched'
                    components={{
                      rules: <Link to='/rules' />,
                    }}
                  />
                </dd>
                <dt id='vip'>{t('pass_question_vip')}</dt>
                <dd>
                  <Trans
                    i18nKey='pass_answer_vip_launched'
                    components={{
                      vip: <Link to='/vip' />,
                    }}
                  />
                </dd>
                <dt id='challenge'>{t('pass_question_challenge')}</dt>
                <dd>{t('pass_answer_challenge_launched')}</dd>
                <dt id='payment'>{t('pass_question_payment')}</dt>
                <dd>{t('pass_answer_payment_launched')}</dd>
                <dt id='pricing'>{t('pass_question_pricing')}</dt>
                <dd>{t('pass_answer_pricing_launched')}</dd>
                <dt id='nft'>{t('pass_question_nft')}</dt>
                <dd>
                  <Trans
                    i18nKey='pass_answer_nft_launched'
                    components={{
                      mintPass: <a href='https://github.com/bitsocialnet/mintpass' target='_blank' rel='noopener noreferrer' aria-label='Mintpass' />,
                    }}
                  />
                </dd>
                <dt id='proceeds'>{t('pass_question_proceeds')}</dt>
                <dd>
                  {t('pass_answer_proceeds')}{' '}
                  <Trans
                    i18nKey='pass_answer_proceeds_safe'
                    values={{ address: PASS_PAYOUT_ADDRESS }}
                    components={{
                      safe: (
                        <a
                          href={`https://etherscan.io/address/${PASS_PAYOUT_ADDRESS}`}
                          target='_blank'
                          rel='noopener noreferrer'
                          aria-label={PASS_PAYOUT_ADDRESS}
                          className={styles.address}
                        />
                      ),
                    }}
                  />
                </dd>
                <dt id='faq'>{t('pass_question_need')}</dt>
                <dd id='needpass'>
                  <Trans
                    i18nKey='pass_answer_need'
                    components={{
                      vip: <Link to='/vip' />,
                    }}
                  />
                </dd>
                <dt id='fiat'>{t('pass_question_fiat')}</dt>
                <dd>{t('pass_answer_fiat_launched')}</dd>
                <dt id='vpn'>{t('pass_question_vpn')}</dt>
                <dd>{t('pass_answer_vpn_launched')}</dd>
                <dt id='bypass'>{t('pass_question_bypass')}</dt>
                <dd>{t('pass_answer_bypass')}</dd>
                <dt id='privileges'>{t('pass_question_privileges')}</dt>
                <dd>{t('pass_answer_privileges')}</dd>
              </dl>
            </div>
          </div>
        </div>
        <HomeFooter />
      </div>
    </div>
  );
};

export default Pass;
