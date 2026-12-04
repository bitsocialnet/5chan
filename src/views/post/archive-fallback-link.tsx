import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

const getEmptySnapshot = () => null;
const LIVE_THREAD_GRACE_MS = 10_000;

const ArchiveFallbackLink = ({ cid, hash, delay }: { cid: string; hash: string; delay: boolean }) => {
  const { t } = useTranslation();
  const { subscribeToLookup, getSnapshot } = useMemo(() => {
    let href: string | null = null;
    let request: Promise<string | null> | undefined;
    return {
      subscribeToLookup(onChange: () => void, shouldDelay: boolean) {
        let subscribed = true;
        const load = () => {
          request ??= import('../../lib/archive-post-link').then(({ get5archiveThreadUrl }) => get5archiveThreadUrl(cid, hash)).catch(() => null);
          void request.then((result) => {
            href = result;
            if (subscribed) onChange();
          });
        };
        const wait = shouldDelay && !request;
        const timer = wait ? setTimeout(load, LIVE_THREAD_GRACE_MS) : undefined;
        if (!wait) load();
        return () => {
          clearTimeout(timer);
          subscribed = false;
        };
      },
      getSnapshot: () => href,
    };
  }, [cid, hash]);
  const subscribe = useCallback((onChange: () => void) => subscribeToLookup(onChange, delay), [subscribeToLookup, delay]);
  const href = useSyncExternalStore(subscribe, getSnapshot, getEmptySnapshot);

  return href ? <a href={href}>{t('view_on_5archive')}</a> : null;
};

export default ArchiveFallbackLink;
