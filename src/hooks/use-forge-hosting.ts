import { useMemo, useSyncExternalStore } from 'react';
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
  // A transport failure gives no evidence that a credential was revoked.
  if (savedAuthKey) {
    try {
      return await connectToForge(forgeRpcUrl, savedAuthKey);
    } catch (error) {
      if (!(error instanceof Error) || !/^(?:Unauthorized|Unexpected server response: 401)$/i.test(error.message)) throw error;
    }
  }
  return connectToForge(forgeRpcUrl, await issueAuthKey());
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
      // The board exists from here on, whatever happens to starting it or subscribing to it.
      await updateForgeHosting(accountId, (hosting) => {
        const saved = hosting.boards[anchorSigner.address];
        return saved ? { ...hosting, boards: { ...hosting.boards, [anchorSigner.address]: { ...saved, created: true } } } : hosting;
      }).catch(() => {});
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

// Each settings view owns one private RPC subscription. Switching boards or accounts
// creates a fresh snapshot, so a late response can never populate another board's settings.
const createBoardConnection = (forgeRpcUrl?: string, accountId?: string, address?: string) => {
  let state: ForgeBoardState = forgeRpcUrl && accountId && address ? { status: 'connecting' } : { status: 'off' };
  let activeBoard: ForgeBoard | undefined;
  let notify: (() => void) | undefined;
  let cancel: (() => void) | undefined;

  const publish = (next: ForgeBoardState) => {
    state = next;
    notify?.();
  };
  const connect = () => {
    if (!forgeRpcUrl || !accountId || !address || !notify) return;
    cancel?.();
    let cancelled = false;
    let pkc: ForgePkc | undefined;
    const close = () => {
      cancelled = true;
      activeBoard = undefined;
      void pkc?.destroy().catch(() => {});
      pkc = undefined;
    };
    cancel = close;
    publish({ status: 'connecting' });
    const open = async () => {
      try {
        const client = await connectWithAccountKey(forgeRpcUrl, accountId);
        if (cancelled) {
          await client.pkc.destroy().catch(() => {});
          return;
        }
        pkc = client.pkc;
        const board = await openForgeBoard(pkc, address);
        if (cancelled) return;
        activeBoard = board;
        publish({ status: 'connected', community: readForgeBoard(board) });
      } catch (error) {
        if (cancelled) return;
        close();
        const message = error instanceof Error ? error.message : String(error);
        publish({ status: 'failed', error: message.replace(/wss?:\/\/\S+/gi, '[redacted]') });
      }
    };
    void open();
  };

  const subscribe = (listener: () => void) => {
    notify = listener;
    connect();
    return () => {
      notify = undefined;
      cancel?.();
    };
  };
  const edit = async (communityEdit: Record<string, unknown>) => {
    const board = activeBoard;
    if (!board) throw new Error('not connected');
    await editForgeBoard(board, communityEdit);
    if (activeBoard === board) publish({ status: 'connected', community: readForgeBoard(board) });
  };
  return { subscribe, getSnapshot: () => state, edit, retry: connect };
};

export const useForgeBoard = (communityAddress: string | undefined) => {
  const account = useAccount();
  const accountId: string | undefined = account?.id;
  const forgeRpcUrl = communityAddress ? readForgeHosting(account).boards[communityAddress]?.forgeRpcUrl : undefined;
  const connection = useMemo(() => createBoardConnection(forgeRpcUrl, accountId, communityAddress), [forgeRpcUrl, accountId, communityAddress]);
  const state = useSyncExternalStore(connection.subscribe, connection.getSnapshot);
  return { state, edit: connection.edit, retry: connection.retry };
};
