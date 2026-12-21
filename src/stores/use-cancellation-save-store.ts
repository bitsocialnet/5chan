import { create } from 'zustand';
import { accountsStore } from '../lib/bitsocial-internals/stores';

type CancellationSave = {
  accountId: string;
  attemptId: string;
  saving: boolean;
  tryAgain: () => Promise<void>;
};

// Only live, failed cancellation writes have a callback. A stored row alone cannot resume one.
const useCancellationSaveStore = create<{ saves: CancellationSave[] }>(() => ({ saves: [] }));

export const offerCancellationSave = (accountId: string, attemptId: string, save: () => Promise<boolean>) => {
  const status = () => {
    const { accounts, accountsComments } = accountsStore.getState();
    const row = accounts[accountId] && accountsComments[accountId]?.find((item) => item.publishAttemptId === attemptId);
    if (!row?.cid && row?.state === 'stopped') return row.publishingState;
  };
  const expected = status();
  if (expected !== 'cancellation-pending' && expected !== 'unconfirmed') return;

  const remove = () => {
    unsubscribe();
    useCancellationSaveStore.setState(({ saves }) => ({ saves: saves.filter((item) => item.tryAgain !== tryAgain) }));
  };
  // The challenge and the row's view may both be gone. Follow the attempt across index changes.
  const unsubscribe = accountsStore.subscribe((state, previous) => {
    if (state.accounts === previous.accounts && state.accountsComments[accountId] === previous.accountsComments[accountId]) return;
    if (status() !== expected) remove();
  });
  const setSaving = (saving: boolean) =>
    useCancellationSaveStore.setState(({ saves }) => ({ saves: saves.map((item) => (item.tryAgain === tryAgain ? { ...item, saving } : item)) }));
  const tryAgain = async () => {
    const current = useCancellationSaveStore.getState().saves.find((item) => item.tryAgain === tryAgain);
    if (!current || current.saving || accountsStore.getState().activeAccountId !== accountId || status() !== expected) return;
    setSaving(true);
    try {
      // A successfully saved uncertain delivery stays unconfirmed.
      if (await save()) remove();
    } finally {
      setSaving(false);
    }
  };
  useCancellationSaveStore.setState(({ saves }) => ({ saves: [...saves, { accountId, attemptId, saving: false, tryAgain }] }));
};

export default useCancellationSaveStore;
