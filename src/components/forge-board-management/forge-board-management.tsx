import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { createForgeDashboardLink, getForgeRpcUrl, readForgeHosting } from '../../lib/forge-hosting';
import { getSettingsSectionPath } from '../../lib/utils/route-utils';

const DELEGATION_GUIDE = 'https://github.com/pkcprotocol/pkc-js/blob/master/docs/protocol/delegated-ipns.md#setting-delegation-up';

// A guest's boards belong to the key on this device. A generic dashboard URL would show an empty account.
// Signing here only opens a preview. The owner still confirms the account and the boards on Forge.
// A key Forge refused has no boards there yet: the same link lets a Forge login host its first one.
const ForgeBoardManagement = ({ communityAddress, forNewKey }: { communityAddress?: string; forNewKey?: boolean }) => {
  const { t } = useTranslation();
  const account = useAccount();
  const forgeRpcUrl = communityAddress ? readForgeHosting(account).boards[communityAddress]?.forgeRpcUrl : getForgeRpcUrl();
  const privateKey: string | undefined = account?.signer?.privateKey;
  const [status, setStatus] = useState<'idle' | 'opening' | 'failed'>('idle');
  if (!forgeRpcUrl || !privateKey) return null;

  const openDashboard = async () => {
    setStatus('opening');
    // Reserve the tab during the user gesture. Never put a transferable link proof in the page.
    const desktop = window.electronApi?.isElectron;
    const tab = desktop ? null : window.open('about:blank', '_blank');
    if (!desktop && !tab) {
      setStatus('failed');
      return;
    }
    if (tab) tab.opener = null;
    try {
      const url = await createForgeDashboardLink(forgeRpcUrl, privateKey);
      if (desktop) window.open(url, '_blank', 'noopener,noreferrer');
      else tab?.location.replace(url);
      setStatus('idle');
    } catch {
      tab?.close();
      setStatus('failed');
    }
  };

  return (
    <div>
      {communityAddress && (
        <p>
          <Trans
            i18nKey='create_board_backup_notice'
            components={{
              backup: <Link to={getSettingsSectionPath(`/${communityAddress}/settings`, 'advanced-settings')} />,
              guide: <a href={DELEGATION_GUIDE} target='_blank' rel='noopener noreferrer' />,
            }}
          />
        </p>
      )}
      <button type='button' onClick={openDashboard} disabled={status === 'opening'}>
        {status === 'opening' ? t('loading') : t(forNewKey ? 'link_forge_login' : 'manage_on_forge')}
      </button>{' '}
      {status === 'failed' && <span role='alert'>{t('failed')}</span>}
    </div>
  );
};

export default ForgeBoardManagement;
