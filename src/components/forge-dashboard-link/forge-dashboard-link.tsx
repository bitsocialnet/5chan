import { Trans, useTranslation } from 'react-i18next';
import { useForgeDashboardLink } from '../../hooks/use-forge-dashboard-link';
import LoadingEllipsis from '../loading-ellipsis';
import styles from './forge-dashboard-link.module.css';

/** "Manage on Forge" for a board this account hosts on Forge RPC; renders nothing for other boards. */
const ForgeDashboardLink = ({ communityAddress }: { communityAddress: string | undefined }) => {
  const { t } = useTranslation();
  const link = useForgeDashboardLink(communityAddress);
  if (!link) return null;
  const { state, open } = link;

  return (
    <div className={styles.notice}>
      <p>{t('board_settings_forge_notice')}</p>
      <div className={styles.controls}>
        <button type='button' onClick={open} disabled={state.status === 'opening'}>
          {t('manage_on_forge')}
        </button>
        {state.status === 'opening' && <LoadingEllipsis string={t('create_board_forge_connecting')} />}
        {state.status === 'opened' && (
          <span>
            <Trans
              i18nKey='forge_dashboard_fallback'
              components={{
                1: (
                  <a href={state.url} target='_blank' rel='noopener noreferrer'>
                    Forge dashboard
                  </a>
                ),
              }}
            />
          </span>
        )}
        {state.status === 'failed' && <span className={styles.error}>{t('forge_dashboard_failed', { error: state.error, interpolation: { escapeValue: false } })}</span>}
      </div>
    </div>
  );
};

export default ForgeDashboardLink;
