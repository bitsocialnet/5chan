import { useEffect, useRef, useState } from 'react';
import { setAccount, useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { PkcRpcChallengeSettings } from '@bitsocial/bitsocial-react-hooks';
import { accountsStore } from '../lib/bitsocial-internals/stores';
import { connectToForge, getForgeRpcUrl, hostBoardOnForge, readForgeHosting, requestForgeCredential } from '../lib/forge-hosting';
import type { ForgeHosting, ForgePkc } from '../lib/forge-hosting';

export type ForgeHostingState =
  | { status: 'idle' }
  | { status: 'connecting' }
  | { status: 'connected'; challenges: Record<string, PkcRpcChallengeSettings> }
  | { status: 'failed'; error: string };

// Writes to the latest stored account, so saving after an await cannot undo another edit.
const updateForgeHosting = async (accountId: string, update: (hosting: ForgeHosting) => ForgeHosting) => {
  const account = accountsStore.getState().accounts?.[accountId];
  if (!account) throw new Error('account not found');
  await setAccount({ ...account, forgeHosting: update(readForgeHosting(account)) });
};

/**
 * Creating a board on Forge RPC when no node is connected. The Forge client
 * exists only while the caller is mounted and is used for nothing else.
 */
export const useForgeHosting = () => {
  const account = useAccount();
  const forgeRpcUrl = getForgeRpcUrl();
  const [state, setState] = useState<ForgeHostingState>({ status: 'idle' });
  const pkcRef = useRef<ForgePkc | undefined>(undefined);

  useEffect(
    () => () => {
      void pkcRef.current?.destroy().catch(() => {});
      pkcRef.current = undefined;
    },
    [],
  );

  const connect = async () => {
    const accountId: string | undefined = account?.id;
    const accountPrivateKey: string | undefined = account?.signer?.privateKey;
    if (!forgeRpcUrl || !accountId || !accountPrivateKey) return;
    setState({ status: 'connecting' });
    try {
      const savedAuthKey = readForgeHosting(account).authKeys[forgeRpcUrl];
      const issueAuthKey = async () => {
        const authKey = await requestForgeCredential(forgeRpcUrl, accountPrivateKey);
        await updateForgeHosting(accountId, (hosting) => ({ ...hosting, authKeys: { ...hosting.authKeys, [forgeRpcUrl]: authKey } }));
        return authKey;
      };
      // A saved credential may have been revoked; get a new one once before giving up.
      const connection = savedAuthKey
        ? await connectToForge(forgeRpcUrl, savedAuthKey).catch(async () => connectToForge(forgeRpcUrl, await issueAuthKey()))
        : await connectToForge(forgeRpcUrl, await issueAuthKey());
      pkcRef.current = connection.pkc;
      setState({ status: 'connected', challenges: connection.challenges });
    } catch (error) {
      setState({ status: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  };

  const createBoard = async (createOptions: Record<string, unknown>) => {
    const pkc = pkcRef.current;
    const accountId: string | undefined = account?.id;
    if (!pkc || !forgeRpcUrl || !accountId) throw new Error('not connected to Forge');
    const anchorSigner = await pkc.createSigner();
    // Saved before Forge sees the board, so the key that owns its address survives a closed tab.
    await updateForgeHosting(accountId, (hosting) => ({
      ...hosting,
      boards: { ...hosting.boards, [anchorSigner.address]: { forgeRpcUrl, anchorPrivateKey: anchorSigner.privateKey, createdAt: Date.now() } },
    }));
    return hostBoardOnForge(pkc, createOptions, anchorSigner);
  };

  return { forgeRpcUrl, state, connect, createBoard };
};
