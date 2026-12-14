import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStartupPreloader } from '../startup-preloads';
import { scheduleIdlePreload } from '../lib/utils/preload-utils';
import { loadBoardRoutes } from '../route-modules';
import usePrefetchStore from '../stores/use-prefetch-store';

vi.mock('../route-modules', () => ({ loadBoardRoutes: vi.fn() }));
vi.mock('../lib/utils/preload-utils', () => ({ scheduleIdlePreload: vi.fn() }));

describe('startup preloads', () => {
  const publisher = vi.fn();
  const views = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    usePrefetchStore.setState(usePrefetchStore.getInitialState());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the publisher warm, starts only board code on intent, and releases views once after the first threads', () => {
    const schedule = createStartupPreloader(publisher, views);
    schedule(true)?.();
    const stop = schedule(true);
    expect(vi.mocked(scheduleIdlePreload).mock.calls).toEqual([[publisher]]);
    expect(loadBoardRoutes).not.toHaveBeenCalled();

    usePrefetchStore.getState().setPrefetchTarget({ communityAddress: 'music.bso' });
    expect(loadBoardRoutes).toHaveBeenCalledTimes(1);
    expect(scheduleIdlePreload).toHaveBeenCalledTimes(1);

    usePrefetchStore.setState({ popularThreadsReady: true });
    expect(scheduleIdlePreload).toHaveBeenLastCalledWith(views);
    usePrefetchStore.getState().setPrefetchTarget({ commentCid: 'thread' });
    stop?.();
    schedule(false);
    vi.runAllTimers();
    expect(scheduleIdlePreload).toHaveBeenCalledTimes(2);
    expect(loadBoardRoutes).toHaveBeenCalledTimes(1);
  });

  it('bounds the wait on a home page that never gets results', () => {
    createStartupPreloader(publisher, views)(true);
    vi.advanceTimersByTime(14_999);
    expect(scheduleIdlePreload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(scheduleIdlePreload).toHaveBeenLastCalledWith(views);
    usePrefetchStore.setState({ popularThreadsReady: true });
    expect(scheduleIdlePreload).toHaveBeenCalledTimes(2);
  });

  it('cancels the wait when leaving home and does not delay other routes', () => {
    const schedule = createStartupPreloader(publisher, views);
    schedule(true)?.();
    usePrefetchStore.getState().setPrefetchTarget({ commentCid: 'thread' });
    vi.runAllTimers();
    expect(loadBoardRoutes).not.toHaveBeenCalled();
    expect(scheduleIdlePreload).toHaveBeenCalledTimes(1);
    schedule(false);
    expect(vi.mocked(scheduleIdlePreload).mock.calls).toEqual([[publisher], [views]]);
  });

  it('handles results already committed before the layout effect runs', () => {
    usePrefetchStore.setState({ popularThreadsReady: true });
    createStartupPreloader(publisher, views)(true);
    expect(vi.mocked(scheduleIdlePreload).mock.calls).toEqual([[publisher], [views]]);
  });
});
