import { useEffect, useRef, useState } from 'react';
import { setAccount, useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { PkcRpcChallengeSettings } from '@bitsocial/bitsocial-react-hooks';
import { accountsStore } from '../lib/bitsocial-internals/stores';
import { connectToForge, getForgeRpcUrl, hostBoardOnForge, readForgeHosting, requestForgeCredential } from '../lib/forge-hosting';
import type { ForgeHosting, ForgePkc } from '../lib/forge-hosting';

export type ForgeHostingState =
  | { status: 'off' }
  | { status: 'connecting' }
  | { status: 'connected'; challenges: Record<string, PkcRpcChallengeSettings> }
  | { status: 'failed'; error: string };

type ConnectionResult = { connectionKey: string } & ({ status: 'connected'; challenges: Record<string, PkcRpcChallengeSettings> } | { status: 'failed'; error: string });

// Writes to the latest stored account, so saving after an await cannot undo another edit.
const updateForgeHosting = async (accountId: string, update: (hosting: ForgeHosting) => ForgeHosting) => {
  const account = accountsStore.getState().accounts?.[accountId];
  if (!account) throw new Error('account not found');
  await setAccount({ ...account, forgeHosting: update(readForgeHosting(account)) });
};

const connectWithAccountKey = async (forgeRpcUrl: string, accountId: string) => {
  const account = accountsStore.getState().accounts?.[accountId];
  const accountPrivateKey: string | undefined = account?.signer?.privateKey;
  if (!accountPrivateKey) throw new Error('account has no signing key');
  const issueAuthKey = async () => {
    const authKey = await requestForgeCredential(forgeRpcUrl, accountPrivateKey);
    await updateForgeHosting(accountId, (hosting) => ({ ...hosting, authKeys: { ...hosting.authKeys, [forgeRpcUrl]: authKey } }));
    return authKey;
  };
  const savedAuthKey = readForgeHosting(account).authKeys[forgeRpcUrl];
  // A saved credential may have been revoked; get a new one once before giving up.
  return savedAuthKey
    ? connectToForge(forgeRpcUrl, savedAuthKey).catch(async () => connectToForge(forgeRpcUrl, await issueAuthKey()))
    : connectToForge(forgeRpcUrl, await issueAuthKey());
};

/**
 * Creating a board on the default host (Forge RPC) when no node is configured.
 * While `enabled`, it connects as soon as the caller mounts; the Forge client
 * lives only as long as the caller and is used for nothing else.
 */
export const useForgeHosting = (enabled: boolean) => {
  const account = useAccount();
  const accountId: string | undefined = account?.id;
  const forgeRpcUrl = getForgeRpcUrl();
  const connectionKey = enabled && forgeRpcUrl && accountId ? `${forgeRpcUrl} ${accountId}` : undefined;
  const [result, setResult] = useState<ConnectionResult>();
  const pkcRef = useRef<ForgePkc | undefined>(undefined);

  useEffect(() => {
    if (!connectionKey || !forgeRpcUrl || !accountId) return;
    let cancelled = false;
    let pkc: ForgePkc | undefined;
    const connect = async () => {
      try {
        const connection = await connectWithAccountKey(forgeRpcUrl, accountId);
        if (cancelled) {
          await connection.pkc.destroy().catch(() => {});
          return;
        }
        pkc = connection.pkc;
        pkcRef.current = pkc;
        setResult({ connectionKey, status: 'connected', challenges: connection.challenges });
      } catch (error) {
        if (!cancelled) setResult({ connectionKey, status: 'failed', error: error instanceof Error ? error.message : String(error) });
      }
    };
    void connect();
    return () => {
      cancelled = true;
      if (pkcRef.current === pkc) pkcRef.current = undefined;
      void pkc?.destroy().catch(() => {});
    };
  }, [connectionKey, forgeRpcUrl, accountId]);

  // A result from an earlier connection (another account or host) does not describe this one.
  const state: ForgeHostingState = !connectionKey
    ? { status: 'off' }
    : result?.connectionKey !== connectionKey
      ? { status: 'connecting' }
      : result.status === 'connected'
        ? { status: 'connected', challenges: result.challenges }
        : { status: 'failed', error: result.error };

  const createBoard = async (createOptions: Record<string, unknown>) => {
    const pkc = pkcRef.current;
    if (!pkc || !forgeRpcUrl || !accountId) throw new Error('not connected');
    const anchorSigner = await pkc.createSigner();
    // Saved before Forge sees the board, so the key that owns its address survives a closed tab.
    await updateForgeHosting(accountId, (hosting) => ({
      ...hosting,
      boards: { ...hosting.boards, [anchorSigner.address]: { forgeRpcUrl, anchorPrivateKey: anchorSigner.privateKey, createdAt: Date.now() } },
    }));
    return hostBoardOnForge(pkc, createOptions, anchorSigner);
  };

  return { state, createBoard };
};
