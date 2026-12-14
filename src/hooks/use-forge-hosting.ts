import { useEffect, useRef, useState } from 'react';
import { setAccount, useAccount } from '@bitsocial/bitsocial-react-hooks';
import { accountsStore } from '../lib/bitsocial-internals/stores';
import {
  connectToForge,
  editForgeBoard,
  ForgeBoardLimitError,
  getForgeRpcUrl,
  hostBoardOnForge,
  openForgeBoard,
  readForgeBoard,
  readForgeHosting,
  requestForgeCredential,
} from '../lib/forge-hosting';
import type { ForgeBoard, ForgeHosting, ForgePkc } from '../lib/forge-hosting';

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

// The form needs no host data. Wait for submit before asking the user to pass Turnstile or issuing an app credential.
export const useForgeHosting = (enabled: boolean) => {
  const account = useAccount();
  const accountId: string | undefined = account?.id;
  const forgeRpcUrl = getForgeRpcUrl();
  if (!enabled || !forgeRpcUrl || !accountId) return undefined;

  return async (createOptions: Record<string, unknown>) => {
    const { pkc } = await connectWithAccountKey(forgeRpcUrl, accountId);
    try {
      const anchorSigner = await pkc.createSigner();
      // Save before Forge sees the board so that even a closed tab cannot lose the address.
      await updateForgeHosting(accountId, (hosting) => ({
        ...hosting,
        boards: { ...hosting.boards, [anchorSigner.address]: { forgeRpcUrl, anchorPrivateKey: anchorSigner.privateKey, createdAt: Date.now() } },
      }));
      const board = await hostBoardOnForge(pkc, createOptions, anchorSigner).catch(async (error: unknown) => {
        // A quota refusal comes before creation. Keep the key for uncertain failures such as a dropped connection.
        if (error instanceof ForgeBoardLimitError) {
          await updateForgeHosting(accountId, (hosting) => {
            const boards = { ...hosting.boards };
            delete boards[anchorSigner.address];
            return { ...hosting, boards };
          });
        }
        throw error;
      });
      try {
        await board.start();
        return { address: board.address };
      } catch (error) {
        // Creation is durable by this point. Keep the owner's export and dashboard actions reachable.
        return { address: board.address, startError: error instanceof Error ? error.message : String(error) };
      }
    } finally {
      await pkc.destroy().catch(() => {});
    }
  };
};

export type ForgeBoardState =
  | { status: 'off' }
  | { status: 'connecting' }
  | { status: 'connected'; community: Record<string, unknown> }
  | { status: 'failed'; error: string };

type BoardResult = { connectionKey: string } & ({ status: 'connected'; community: Record<string, unknown> } | { status: 'failed'; error: string });

/**
 * A board Forge hosts for this account, opened on Forge: only the hosting node
 * has a board's private settings, such as its challenges. Off for any other
 * board. The Forge client lives only as long as the caller.
 */
export const useForgeBoard = (communityAddress: string | undefined) => {
  const account = useAccount();
  const accountId: string | undefined = account?.id;
  const forgeRpcUrl = communityAddress ? readForgeHosting(account).boards[communityAddress]?.forgeRpcUrl : undefined;
  const [attempt, setAttempt] = useState(0);
  const connectionKey = forgeRpcUrl && accountId && communityAddress ? `${forgeRpcUrl} ${accountId} ${communityAddress} ${attempt}` : undefined;
  const [result, setResult] = useState<BoardResult>();
  const boardRef = useRef<ForgeBoard | undefined>(undefined);

  useEffect(() => {
    if (!connectionKey || !forgeRpcUrl || !accountId || !communityAddress) return;
    let cancelled = false;
    let pkc: ForgePkc | undefined;
    let board: ForgeBoard | undefined;
    const open = async () => {
      try {
        pkc = (await connectWithAccountKey(forgeRpcUrl, accountId)).pkc;
        if (cancelled) {
          await pkc.destroy().catch(() => {});
          return;
        }
        board = await openForgeBoard(pkc, communityAddress);
        if (cancelled) return;
        boardRef.current = board;
        setResult({ connectionKey, status: 'connected', community: readForgeBoard(board) });
      } catch (error) {
        if (cancelled) return;
        // RPC failures can include the credential in a WebSocket URL.
        const message = error instanceof Error ? error.message : String(error);
        setResult({ connectionKey, status: 'failed', error: message.replace(/wss?:\/\/\S+/gi, '[redacted]') });
      }
    };
    void open();
    return () => {
      cancelled = true;
      if (board && boardRef.current === board) boardRef.current = undefined;
      void pkc?.destroy().catch(() => {});
    };
  }, [connectionKey, forgeRpcUrl, accountId, communityAddress]);

  // A result from an earlier connection (another account or board) does not describe this one.
  const state: ForgeBoardState = !connectionKey
    ? { status: 'off' }
    : result?.connectionKey !== connectionKey
      ? { status: 'connecting' }
      : result.status === 'connected'
        ? { status: 'connected', community: result.community }
        : { status: 'failed', error: result.error };

  const edit = async (communityEdit: Record<string, unknown>) => {
    const board = boardRef.current;
    if (!board || !connectionKey) throw new Error('not connected');
    await editForgeBoard(board, communityEdit);
    setResult({ connectionKey, status: 'connected', community: readForgeBoard(board) });
  };

  return { state, edit, retry: () => setAttempt((current) => current + 1) };
};
