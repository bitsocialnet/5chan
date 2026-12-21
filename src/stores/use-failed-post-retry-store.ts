import type { AccountComment, PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import { create } from 'zustand';

export type RetryRequest = { failed: AccountComment & { publishAttemptId: string }; options: PublishCommentOptions; getBoardError?: () => string | undefined };
type Attempt = { accountId: string; attemptId: string };
type PendingPage = { index: number; boardPath: string };

interface FailedPostRetryState {
  busy: Attempt[];
  requests: RetryRequest[];
  // The page follows the selected post until exit. A rejected claim still leaves that post on screen.
  pending?: Attempt & PendingPage & { replacementId?: string; cid?: string };
  startRetry: (accountId: string, attemptId: string, pending?: PendingPage) => boolean;
  enqueue: (request: RetryRequest) => void;
  finishRetry: (accountId: string, attemptId: string) => void;
  claimed: (accountId: string, attemptId: string, replacementId: string) => void;
  confirmed: (accountId: string, attemptId: string, cid: string) => void;
  showPending: (index: number, attemptId?: string) => void;
  clearPending: () => void;
}

const matches = (attempt: Attempt, accountId?: string, attemptId?: string) => attempt.accountId === accountId && attempt.attemptId === attemptId;

export const isRetrying = (state: FailedPostRetryState, accountId?: string, attemptId?: string) => state.busy.some((attempt) => matches(attempt, accountId, attemptId));

const useFailedPostRetryStore = create<FailedPostRetryState>((set, get) => ({
  busy: [],
  requests: [],
  startRetry: (accountId, attemptId, pending) => {
    if (isRetrying(get(), accountId, attemptId)) return false;
    const attempt = { accountId, attemptId };
    set((state) => ({ busy: [...state.busy, attempt], ...(pending && { pending: { ...attempt, ...pending } }) }));
    return true;
  },
  enqueue: (request) => set((state) => ({ requests: [...state.requests, request] })),
  finishRetry: (accountId, attemptId) =>
    set((state) => ({
      busy: state.busy.filter((attempt) => !matches(attempt, accountId, attemptId)),
      requests: state.requests.filter(({ failed }) => failed.accountId !== accountId || failed.publishAttemptId !== attemptId),
    })),
  claimed: (accountId, attemptId, replacementId) => {
    const { pending } = get();
    if (pending && matches(pending, accountId, attemptId) && isRetrying(get(), accountId, attemptId)) set({ pending: { ...pending, replacementId } });
  },
  confirmed: (accountId, attemptId, cid) => {
    const { pending } = get();
    if (pending?.replacementId && matches(pending, accountId, attemptId)) set({ pending: { ...pending, cid } });
  },
  showPending: (index, attemptId) => {
    const { pending } = get();
    if (pending && pending.index !== index) set({ pending: pending.attemptId === attemptId ? { ...pending, index } : undefined });
  },
  clearPending: () => set({ pending: undefined }),
}));

export default useFailedPostRetryStore;
