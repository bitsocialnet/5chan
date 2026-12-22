import { useEffect } from 'react';
import { usePublishComment } from '@bitsocial/bitsocial-react-hooks';
import useFailedPostRetryStore, { type RetryRequest } from '../../stores/use-failed-post-retry-store';

// The row can move or unmount while its tripcode is being signed. Each explicit click hands off
// its own prepared options here, once, even if React remounts the publisher before the claim ends.
const started = new WeakSet<RetryRequest>();

const Publisher = ({ request }: { request: RetryRequest }) => {
  const { failed, options } = request;
  const { retryFailedComment } = usePublishComment(options);
  useEffect(() => {
    if (started.has(request)) return;
    started.add(request);
    const publish = async () => {
      const boardError = request.getBoardError?.();
      if (boardError) throw new Error(boardError);
      await retryFailedComment(failed);
    };
    void publish()
      .catch(options.onError)
      .finally(() => useFailedPostRetryStore.getState().finishRetry(failed.accountId, failed.publishAttemptId));
  }, [failed, options, request, retryFailedComment]);
  return null;
};

const FailedPostRetryPublisher = () => {
  const requests = useFailedPostRetryStore((state) => state.requests);
  return requests.map((request) => <Publisher key={`${request.failed.accountId}:${request.failed.publishAttemptId}`} request={request} />);
};

export default FailedPostRetryPublisher;
