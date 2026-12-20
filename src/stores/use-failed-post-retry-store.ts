import { create } from 'zustand';

interface FailedPostRetryState {
  // Retrying a thread deletes its old pending row. Keep the pending view in place
  // until the retry has stored its replacement or failed.
  retryingAccountCommentIndex: number | null;
  startRetry: (accountCommentIndex: number) => (onFinish: () => void) => void;
}

const useFailedPostRetryStore = create<FailedPostRetryState>((set) => {
  let currentRetry = 0;
  return {
    retryingAccountCommentIndex: null,
    startRetry: (accountCommentIndex) => {
      const retry = ++currentRetry;
      set({ retryingAccountCommentIndex: accountCommentIndex });
      return (onFinish) => {
        if (currentRetry !== retry) return;
        onFinish();
        set({ retryingAccountCommentIndex: null });
      };
    },
  };
});

export default useFailedPostRetryStore;
