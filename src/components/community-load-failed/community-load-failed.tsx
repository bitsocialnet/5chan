import { useTranslation } from 'react-i18next';
import type { CommunityIdentifier } from '@bitsocial/bitsocial-react-hooks';
import { usePeerConnectionProblem, type PeerConnectionProblem } from '../../hooks/use-peer-connection-problem';
import CopyErrorLabel from '../copy-error-label';
import { getCommunityLoadFailureDetails } from './community-load-failure-details';
import styles from './community-load-failed.module.css';

interface CommunityLoadFailedProps {
  /** The board that failed to load, or every board of a multi-board feed when none of them loaded. */
  communityIdentifier: CommunityIdentifier | CommunityIdentifier[] | undefined;
  /** Set while the board is still being retried, when no peer has served it yet. */
  showOfflineHint?: boolean;
}

const PEER_CONNECTION_FIX_KEYS: Record<PeerConnectionProblem, string> = {
  'permission-denied': 'no_peers_permission_denied',
  'transports-disabled': 'no_peers_transports_disabled',
  'no-peers': 'no_peers_check_browser',
};

/** Why a board failed to load; clicking the red title copies everything known about the failure. */
const CommunityLoadFailed = ({ communityIdentifier, showOfflineHint = false }: CommunityLoadFailedProps) => {
  const { t } = useTranslation();
  const peerConnectionProblem = usePeerConnectionProblem();
  const getError = () =>
    Array.isArray(communityIdentifier) ? communityIdentifier.map(getCommunityLoadFailureDetails) : getCommunityLoadFailureDetails(communityIdentifier);
  return (
    <div className={styles.loadFailed}>
      <div className={styles.message}>
        <div className={styles.title}>
          <CopyErrorLabel label={peerConnectionProblem ? t('no_peers_connected') : t('failed')} getError={getError} />
        </div>
        {peerConnectionProblem ? (
          <>
            <p>{t('no_peers_explanation')}</p>
            <p>{t(PEER_CONNECTION_FIX_KEYS[peerConnectionProblem])}</p>
          </>
        ) : (
          showOfflineHint && <p>{t('board_may_be_offline')}</p>
        )}
      </div>
    </div>
  );
};

export default CommunityLoadFailed;
