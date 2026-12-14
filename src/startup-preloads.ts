import { scheduleIdlePreload } from './lib/utils/preload-utils';
import { loadBoardRoutes } from './route-modules';
import usePrefetchStore from './stores/use-prefetch-store';

// CPU idle time can arrive while the home page is still downloading everything needed to verify
// its first threads. Bound the wait in case there are no usable results or peers are unavailable.
const HOME_PRELOAD_TIMEOUT_MS = 15_000;

export const createStartupPreloader = (loadPublisher: () => void, loadViews: () => void) => {
  let publisherScheduled = false;
  let viewsScheduled = false;

  return (isHome: boolean) => {
    // A tab opened before a deploy must still have the publisher when a file upload finishes.
    if (!publisherScheduled) {
      publisherScheduled = true;
      scheduleIdlePreload(loadPublisher);
    }
    if (viewsScheduled) return;

    const warmViews = () => {
      viewsScheduled = true;
      scheduleIdlePreload(loadViews);
    };
    if (!isHome || usePrefetchStore.getState().popularThreadsReady) return warmViews();

    const finish = () => {
      stopWaiting();
      warmViews();
    };
    const timer = setTimeout(finish, HOME_PRELOAD_TIMEOUT_MS);
    const unsubscribe = usePrefetchStore.subscribe(({ popularThreadsReady, communityAddress, commentCid }) => {
      if (popularThreadsReady) finish();
      // The same deliberate hover or keyboard focus that starts fetching peer data.
      else if (communityAddress || commentCid) void loadBoardRoutes();
    });
    const stopWaiting = () => {
      clearTimeout(timer);
      unsubscribe();
    };
    return stopWaiting;
  };
};
