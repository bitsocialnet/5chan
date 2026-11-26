import { useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { createForgeDashboardLink, readForgeHosting } from '../lib/forge-hosting';

export type ForgeDashboardLinkState = { status: 'idle' } | { status: 'opening' } | { status: 'opened'; url: string } | { status: 'failed'; error: string };

/**
 * Opens the Forge dashboard for a board this account hosts on Forge, signed in
 * to nothing yet: the dashboard asks the owner to sign in, then links the
 * account's Forge user there. Undefined for boards not hosted on Forge.
 */
export const useForgeDashboardLink = (communityAddress: string | undefined) => {
  const account = useAccount();
  const board = communityAddress ? readForgeHosting(account).boards[communityAddress] : undefined;
  const [state, setState] = useState<ForgeDashboardLinkState>({ status: 'idle' });
  if (!board) return undefined;

  const open = async () => {
    const accountPrivateKey: string | undefined = account?.signer?.privateKey;
    if (!accountPrivateKey) return;
    setState({ status: 'opening' });
    try {
      const url = await createForgeDashboardLink(board.forgeRpcUrl, accountPrivateKey);
      // A popup blocker may stop this after the await; the component then shows the link itself.
      window.open(url, '_blank', 'noopener,noreferrer');
      setState({ status: 'opened', url });
    } catch (error) {
      setState({ status: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  };
  return { state, open };
};
