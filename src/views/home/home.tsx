import { memo, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import styles from './home.module.css';
import { type DirectoryCommunity, useDirectories, useDirectoryAddresses } from '../../hooks/use-directories';
import { sortDirectoryBoardsByRank, useDirectoryLists } from '../../hooks/use-directory-list';
import { CommunityStatsCollector, CommunityStatsMetadataLoader, useCommunitiesStatsStore } from '../../hooks/use-communities-stats';
import PopularThreadsBox from './popular-threads-box';
import BoardsList from './boards-list';
import LoadingEllipsis from '../../components/loading-ellipsis';
import ImportErrorBoundary from '../../components/import-error-boundary';
import HomeFooter from '../../components/home-footer';
import HomeLogo from '../../components/home-logo';
import useDirectoryModalStore from '../../stores/use-directory-modal-store';
import useHomepageStatsOptionsStore, { type HomepageStatsScope } from '../../stores/use-homepage-stats-options-store';
import useHomepageIntroductionStore from '../../stores/use-homepage-introduction-store';
import useStatsProvidersStore from '../../stores/use-stats-providers-store';
import { getStatsProviderSnapshot } from '../../lib/stats-provider-snapshot';
import { getStatsProvider } from '../../lib/stats-providers';
import { extractDirectoryFromTitle } from '../../lib/utils/route-utils';
import { installWebApp } from '../../lib/install-web-app';
import { getSearchSubmitPath } from '../../lib/search-navigation';
import { isWebRuntime } from '../../lib/media-hosting/show-upload-controls';
import { useFeedStateString } from '../../hooks/use-state-string';
import { usePromiseResult } from '../../hooks/use-promise-result';
import { lazyImport } from '../../lib/import-failures';

// The loading icon's hover tooltip is the home page's only floating-ui user, so floating-ui
// downloads after the first render instead of before it.
const Tooltip = lazyImport(() => import('../../components/tooltip'));

// https://github.com/bitsocialnet/lists/tree/master/5chan-directories

const SearchBar = () => {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { t } = useTranslation();
  const navigate = useNavigate();

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const destination = getSearchSubmitPath(searchInputRef.current?.value ?? '');
    if (destination) navigate(destination);
  };

  return (
    <div className={styles.searchBar}>
      <form onSubmit={handleSearchSubmit}>
        <input
          autoCorrect='off'
          autoComplete='off'
          spellCheck='false'
          autoCapitalize='off'
          type='text'
          aria-label={t('search_posts_or_board')}
          placeholder={t('search_posts_or_board')}
          ref={searchInputRef}
        />
        <button type='submit' className={styles.searchButton}>
          {t('go')}
        </button>
      </form>
    </div>
  );
};

const BENEFIT_KEYS = ['home_benefit_no_global_ban', 'home_benefit_no_central_server', 'home_benefit_own_board', 'home_benefit_boards_compete'];

const InstallWebAppButton = () => {
  const { t } = useTranslation();

  const handleClick = async () => {
    if (!(await installWebApp())) alert(t('install_web_app_manually'));
  };

  return (
    <button type='button' className={styles.installWebApp} onClick={handleClick}>
      {t('install_web_app')}
    </button>
  );
};

const InfoBox = () => {
  const { t } = useTranslation();
  const isWeb = isWebRuntime();
  const showIntroduction = useHomepageIntroductionStore((state) => state.showIntroduction);
  const setShowIntroduction = useHomepageIntroductionStore((state) => state.setShowIntroduction);

  if (!showIntroduction) return null;

  return (
    <div className={`${styles.box} ${styles.infoBox}`}>
      <div className={styles.infoboxBar}>
        <h2>{t('what_is_5chan')}</h2>
        <button type='button' className={styles.closeInfoBox} aria-label={t('close')} title={t('close')} onClick={() => setShowIntroduction(false)} />
      </div>
      <div className={styles.boxContent}>
        <Trans
          i18nKey='home_intro'
          shouldUnescape={true}
          components={{
            1: <Link key='rules-link' to='/rules' />,
            2: <Link key='faqs-link' to='/faq' />,
          }}
        />
        <ul className={styles.benefits}>
          {BENEFIT_KEYS.map((key) => (
            <li key={key}>
              <Trans i18nKey={key} shouldUnescape={true} components={{ b: <b /> }} />
            </li>
          ))}
          <li>
            {isWeb ? (
              <>
                <Trans
                  i18nKey='home_benefit_get_app'
                  shouldUnescape={true}
                  components={{
                    b: <b />,
                    1: <a key='releases-link' href='https://github.com/bitsocialnet/5chan/releases/latest' target='_blank' rel='noopener noreferrer' />,
                  }}
                />{' '}
                <InstallWebAppButton />
              </>
            ) : (
              t('app_p2p_info')
            )}
          </li>
        </ul>
      </div>
    </div>
  );
};

type HomepageStats = {
  allPostCount?: number;
  allReplyCount?: number;
  weekActiveUserCount?: number;
  state?: string;
};

const getDirectoryCode = (directory: DirectoryCommunity): string | null => directory.directoryCode ?? extractDirectoryFromTitle(directory.title ?? '');

const getUniqueAddresses = (addresses: string[]): string[] => [...new Set(addresses.filter((address) => address.length > 0))];

const hasLoadedStats = (stat: HomepageStats | undefined): stat is HomepageStats & { allPostCount: number } => stat?.allPostCount !== undefined;
const hasFailedStats = (stat: HomepageStats | undefined): boolean => stat?.state === 'failed';
const hasResolvedStats = (stat: HomepageStats | undefined): boolean => hasLoadedStats(stat) || hasFailedStats(stat);

// Only P2P collection gets slower as the scope grows, so only its labels mention load speed.
const STATS_SCOPE_OPTIONS: Array<{ scope: HomepageStatsScope; labelKey: string; p2pLabelKey: string }> = [
  { scope: 'directory', labelKey: 'stats_scope_directory_boards', p2pLabelKey: 'stats_scope_directory_boards_p2p' },
  { scope: 'all', labelKey: 'stats_scope_all_listed_boards', p2pLabelKey: 'stats_scope_all_listed_boards_p2p' },
];
const EMPTY_STATS_LIST: string[] = [];

const StatsOptionsModal = ({ isP2P }: { isP2P: boolean }) => {
  const { t } = useTranslation();
  const [showFilterModal, setShowFilterModal] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const statsScope = useHomepageStatsOptionsStore((state) => state.statsScope);
  const setStatsScope = useHomepageStatsOptionsStore((state) => state.setStatsScope);

  useEffect(() => {
    if (!showFilterModal) return;

    const handleClickOutside = (event: globalThis.MouseEvent) => {
      if (modalRef.current && !modalRef.current.contains(event.target as Node) && buttonRef.current && !buttonRef.current.contains(event.target as Node)) {
        setShowFilterModal(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showFilterModal]);

  const selectScope = (scope: HomepageStatsScope) => {
    setStatsScope(scope);
    setShowFilterModal(false);
  };

  const handleScopeKey = (event: ReactKeyboardEvent<HTMLButtonElement>, scope: HomepageStatsScope) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectScope(scope);
    }
  };

  return (
    <>
      <button
        type='button'
        ref={buttonRef}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!showFilterModal) setShowFilterModal(true);
          }
        }}
        onClick={() => !showFilterModal && setShowFilterModal(true)}
      >
        {t('options')} ▼
      </button>
      {showFilterModal && (
        <div ref={modalRef} className={styles.filterModal}>
          {STATS_SCOPE_OPTIONS.map((option) => (
            <button
              key={option.scope}
              type='button'
              className={`${styles.option} ${statsScope === option.scope ? styles.selected : ''}`}
              tabIndex={0}
              onKeyDown={(event) => handleScopeKey(event, option.scope)}
              onClick={() => selectScope(option.scope)}
            >
              {t(isP2P ? option.p2pLabelKey : option.labelKey)}
            </button>
          ))}
        </div>
      )}
    </>
  );
};

/**
 * Follows client states for every collected board, so it updates constantly while boards load.
 * The two components below own it instead of `Stats`, which otherwise rerendered the whole stats
 * box (and its tooltip portal) on every tick just to refresh this one string.
 */
const useStatsLoadingString = (addresses: string[]) => {
  const { t } = useTranslation();
  return useFeedStateString(addresses) || t('loading');
};

const StatsLoadingIndicator = memo(({ addresses }: { addresses: string[] }) => {
  const loadingStateString = useStatsLoadingString(addresses);
  const icon = <span className={`${styles.statsLoadingIcon} yellowOfflineIcon`} />;
  // Until the tooltip loads, and if it fails to, the icon renders in the span the tooltip wraps it in.
  const iconWithoutTooltip = <span>{icon}</span>;

  return (
    <span className={styles.statsLoadingIconWrapper}>
      <ImportErrorBoundary fallback={iconWithoutTooltip}>
        <Suspense fallback={iconWithoutTooltip}>
          <Tooltip content={loadingStateString}>{icon}</Tooltip>
        </Suspense>
      </ImportErrorBoundary>
    </span>
  );
});
StatsLoadingIndicator.displayName = 'StatsLoadingIndicator';

const StatsLoadingEllipsis = memo(({ addresses }: { addresses: string[] }) => {
  const loadingStateString = useStatsLoadingString(addresses);

  return <LoadingEllipsis string={loadingStateString} />;
});
StatsLoadingEllipsis.displayName = 'StatsLoadingEllipsis';

type StatsTotals = {
  boardsLoaded: number;
  boardsWithStats: number;
  currentUsers: number;
  totalPosts: number;
};

const StatsBox = ({ children, isP2P = false, title, titleSuffix }: { children: ReactNode; isP2P?: boolean; title?: string; titleSuffix?: ReactNode }) => {
  const { t } = useTranslation();

  return (
    <div className={styles.box}>
      <div className={`${styles.boxBar} ${styles.color2ColorBar}`}>
        <h2 className={styles.statsTitle} title={title}>
          {t('stats')}
          {titleSuffix}
        </h2>
        <StatsOptionsModal isP2P={isP2P} />
      </div>
      <div className={`${styles.boxContent} ${styles.stats}`}>{children}</div>
    </div>
  );
};

const StatsValues = ({ boardsLoaded, currentUsers, totalPosts }: StatsTotals) => {
  const { t } = useTranslation();

  return (
    <>
      <div className={styles.stat}>
        <b>{t('total_posts')}</b> {totalPosts}
      </div>
      <div className={styles.stat}>
        <b>{t('current_users')}</b> {currentUsers}
      </div>
      <div className={styles.stat}>
        <b>{t('boards_loaded')}</b> {boardsLoaded}
      </div>
    </>
  );
};

/** Collects every board's stats over P2P: the fallback when no stats provider answers. */
const P2PStats = ({ collectorAddresses }: { collectorAddresses: string[] }) => {
  const communitiesStats = useCommunitiesStatsStore((state) => state.communityStats);

  const totals = useMemo(() => {
    let totalPosts = 0;
    let currentUsers = 0;
    let boardsLoaded = 0;
    let boardsWithStats = 0;

    for (const address of collectorAddresses) {
      const stats = communitiesStats[address];
      if (!hasResolvedStats(stats)) {
        continue;
      }

      boardsLoaded++;
      if (hasLoadedStats(stats)) {
        boardsWithStats++;
        totalPosts += stats.allPostCount + (stats.allReplyCount ?? 0);
        currentUsers += stats.weekActiveUserCount || 0;
      }
    }

    return {
      totalPosts,
      currentUsers,
      boardsLoaded,
      boardsWithStats,
    };
  }, [collectorAddresses, communitiesStats]);
  const hasDisplayableStats = totals.boardsWithStats > 0 || (collectorAddresses.length > 0 && totals.boardsLoaded === collectorAddresses.length);
  const isStatsLoading = !hasDisplayableStats || totals.boardsLoaded < collectorAddresses.length;

  return (
    <>
      <CommunityStatsMetadataLoader communityAddresses={collectorAddresses} />
      {collectorAddresses.map((address) => (
        <CommunityStatsCollector key={address} communityAddress={address} />
      ))}
      <StatsBox isP2P titleSuffix={isStatsLoading && <StatsLoadingIndicator addresses={collectorAddresses} />}>
        {hasDisplayableStats ? <StatsValues {...totals} /> : <StatsLoadingEllipsis addresses={collectorAddresses} />}
      </StatsBox>
    </>
  );
};

/** Sums the per-board stats a stats provider reported, so the box does not wait for every board to load. */
const ProviderStats = ({ collectorAddresses }: { collectorAddresses: string[] }) => {
  const { t } = useTranslation();
  const snapshot = usePromiseResult(getStatsProviderSnapshot('stats'));

  const totals = useMemo(() => {
    const totals: StatsTotals = { boardsLoaded: 0, boardsWithStats: 0, currentUsers: 0, totalPosts: 0 };
    for (const address of collectorAddresses) {
      const stats = snapshot?.value?.boards.get(address)?.stats;
      if (!stats) continue;
      totals.boardsLoaded++;
      totals.boardsWithStats++;
      totals.totalPosts += stats.allPostCount + stats.allReplyCount;
      totals.currentUsers += stats.weekActiveUserCount;
    }
    return totals;
  }, [collectorAddresses, snapshot]);

  if (!snapshot) {
    return (
      <StatsBox>
        <LoadingEllipsis string={t('loading')} />
      </StatsBox>
    );
  }
  const provider = snapshot.value ? getStatsProvider(snapshot.value.providerId) : undefined;
  if (!provider || totals.boardsWithStats === 0) {
    return <P2PStats collectorAddresses={collectorAddresses} />;
  }
  return (
    <StatsBox title={t('stats_reported_by', { provider: provider.name })}>
      <StatsValues {...totals} />
    </StatsBox>
  );
};

const Stats = ({ directories }: { directories: DirectoryCommunity[] }) => {
  const statsScope = useHomepageStatsOptionsStore((state) => state.statsScope);
  const usePureP2PStats = useStatsProvidersStore((state) => state.usePureP2PStats);
  const defaultDirectoryAddresses = useMemo(() => directories.map((directory) => directory.address), [directories]);
  const allDirectoryCodes = useMemo(
    () =>
      getUniqueAddresses(
        directories.flatMap((directory) => {
          const directoryCode = getDirectoryCode(directory);
          return directoryCode ? [directoryCode] : [];
        }),
      ),
    [directories],
  );

  const { listsByCode } = useDirectoryLists(statsScope === 'all' ? allDirectoryCodes : EMPTY_STATS_LIST);

  const collectorAddresses = useMemo(() => {
    if (statsScope === 'directory') {
      return defaultDirectoryAddresses;
    }

    return getUniqueAddresses(
      directories.flatMap((directory) => {
        const directoryCode = getDirectoryCode(directory);
        const directoryList = directoryCode ? listsByCode[directoryCode] : null;
        const listAddresses = directoryList ? sortDirectoryBoardsByRank(directoryList.boards).map((board) => board.address) : [];
        return listAddresses.length > 0 ? listAddresses : [directory.address];
      }),
    );
  }, [defaultDirectoryAddresses, directories, listsByCode, statsScope]);

  if (usePureP2PStats) {
    return <P2PStats collectorAddresses={collectorAddresses} />;
  }
  return <ProviderStats collectorAddresses={collectorAddresses} />;
};

const Home = () => {
  const directories = useDirectories();
  const directoryAddresses = useDirectoryAddresses();
  const { closeDirectoryModal } = useDirectoryModalStore();

  useEffect(() => {
    document.title = '5chan';
  }, []);

  // Close directory modal when navigating away from home
  useEffect(() => {
    return () => {
      closeDirectoryModal();
    };
  }, [closeDirectoryModal]);

  return (
    <>
      <div className={styles.content}>
        <HomeLogo />
        <SearchBar />
        <InfoBox />
        <BoardsList multisub={directories} />
        <PopularThreadsBox directories={directories} directoryAddresses={directoryAddresses} />
        <Stats directories={directories} />
        <HomeFooter />
      </div>
    </>
  );
};

export default Home;
