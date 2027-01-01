import { Fragment } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAccountCommunityAddresses } from '../../../hooks/use-account-community-addresses';
import usePrefetchIntent from '../../../hooks/use-prefetch-intent';
import { useDirectoriesState, DirectoryCommunity } from '../../../hooks/use-directories';
import { getBoardNameFromDirectoryTitle, getBoardPath, getDirectoryCode } from '../../../lib/utils/route-utils';
import { getBoardProposal } from '../../../lib/utils/directory-list-lookup-utils';
import { BOARD_CATEGORIES, getCustomBoardCategory, getSavedMultiboardSlug, getSearchWithBoardCategory } from '../../../lib/utils/board-category-utils';
import { useSavedMultiboards } from '../../../hooks/use-saved-multiboards';
import { getOwnBoardLabel, useOwnBoards } from '../../../hooks/use-own-boards';
import useDisclaimerModalStore from '../../../stores/use-disclaimer-modal-store';
import useDirectoryModalStore from '../../../stores/use-directory-modal-store';
import useCreateBoardModalStore from '../../../stores/use-create-board-modal-store';
import useBoardsFilterStore from '../../../stores/use-boards-filter-store';
import BoardsFilterModal from './boards-filter-modal';
import styles from '../home.module.css';

const NSFWBadge = () => {
  return (
    <>
      &nbsp;
      <h3 className={styles.nsfwBadge}>
        <span title='Not Safe For Work'>
          <sup>(NSFW)</sup>
        </span>
      </h3>
    </>
  );
};

interface BoardLinkProps {
  boardName: string;
  address: string | null;
  getBoardLink: (address: string) => string;
  onLinkClick: (e: React.MouseEvent<HTMLAnchorElement>, address: string) => void;
  onPlaceholderClick: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}

const BoardLink = ({ boardName, address, getBoardLink, onLinkClick, onPlaceholderClick }: BoardLinkProps) => {
  const prefetchBoard = usePrefetchIntent({ communityAddress: address ?? undefined });
  if (address) {
    return (
      <li>
        <Link to={getBoardLink(address)} onClick={(e) => onLinkClick(e, address)} {...prefetchBoard}>
          {boardName}
        </Link>
      </li>
    );
  }

  return (
    <li>
      <Link to='#' onClick={onPlaceholderClick} className={styles.placeholder}>
        {boardName}
      </Link>
    </li>
  );
};

const categoryColumns = [['japanese-culture', 'video-games'], ['interests'], ['creative'], ['other', 'misc'], ['adult']];
const categorizedCodes = new Set(BOARD_CATEGORIES.flatMap((category) => category.directoryCodes));

const ModeratedBoardsLink = ({ useCatalogLinks }: { useCatalogLinks: boolean }) => {
  const { t } = useTranslation();
  const accountCommunityAddresses = useAccountCommunityAddresses();

  if (accountCommunityAddresses.length === 0) {
    return null;
  }

  return (
    <li>
      <Link to={useCatalogLinks ? '/mod/catalog' : '/mod'}>{t('boards_you_moderate_nav')}</Link>
    </li>
  );
};

// The multiboards the account saved, each opening /all narrowed to its boards.
const SavedMultiboardLinks = ({ useCatalogLinks }: { useCatalogLinks: boolean }) => {
  const savedMultiboards = useSavedMultiboards();
  return savedMultiboards.map((multiboard) => (
    <li key={multiboard.id}>
      <Link to={{ pathname: useCatalogLinks ? '/all/catalog' : '/all', search: getSearchWithBoardCategory('', getSavedMultiboardSlug(multiboard.id)) }}>
        {multiboard.name}
      </Link>
    </li>
  ));
};

const BoardsList = ({ multisub }: { multisub: DirectoryCommunity[] }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const showDisclaimerModal = useDisclaimerModalStore((state) => state.showDisclaimerModal);
  const openDirectoryModal = useDirectoryModalStore((state) => state.openDirectoryModal);
  const openCreateBoardModal = useCreateBoardModalStore((state) => state.openCreateBoardModal);
  const useCatalogLinks = useBoardsFilterStore((state) => state.useCatalogLinks);
  const boardFilter = useBoardsFilterStore((state) => state.boardFilter);
  const { error } = useDirectoriesState();
  // A new board is on no directory's list, so without these its creator finds no link to it here.
  const ownBoards = useOwnBoards();

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, address: string) => {
    e.preventDefault();
    const boardPath = getBoardPath(address, multisub);
    const targetPath = boardPath + (useCatalogLinks ? '/catalog' : '');
    showDisclaimerModal(address, navigate, targetPath);
  };

  // Helper to generate link URL with optional catalog suffix
  const getBoardLink = (address: string | null): string => {
    if (!address) return '#';
    const boardPath = getBoardPath(address, multisub);
    return `/${boardPath}${useCatalogLinks ? '/catalog' : ''}`;
  };

  // Each category heading opens its boards as one multiboard.
  const getCategoryLink = (slug: string) => ({ pathname: useCatalogLinks ? '/all/catalog' : '/all', search: getSearchWithBoardCategory('', slug) });

  // Handler for placeholder board links
  const handlePlaceholderClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    openDirectoryModal();
  };

  const byCode = new Map(multisub.map((board) => [getDirectoryCode(board), board]));
  const uncategorized = [...byCode.keys()].filter((code): code is string => !!code && !categorizedCodes.has(code));
  const boardLinkProps = { getBoardLink, onLinkClick: handleLinkClick, onPlaceholderClick: handlePlaceholderClick };
  const groups = new Map(
    BOARD_CATEGORIES.map((category) => {
      const codes = category.slug === 'other' ? [...category.directoryCodes, ...uncategorized] : category.directoryCodes;
      const boards = codes.flatMap((code) => {
        const board = byCode.get(code);
        const proposal = getBoardProposal(code, multisub);
        if (!board && !proposal) return [];
        const nsfw = board?.nsfw ?? proposal?.nsfw ?? !!category.nsfw;
        if ((boardFilter === 'nsfw' && !nsfw) || (boardFilter === 'worksafe' && nsfw)) return [];
        const title = board ? (board.title ? getBoardNameFromDirectoryTitle(board.title) : `/${code}/`) : proposal!.title;
        return [{ code, title, address: board?.address ?? null }];
      });
      let slug = category.slug;
      if (category.slug === 'other' && uncategorized.length) {
        const activeCodes = codes.filter((code) => byCode.has(code));
        slug = getCustomBoardCategory({ codes: activeCodes, addresses: [] })?.slug ?? category.slug;
      }
      return [category.slug, { ...category, slug, boards }] as const;
    }),
  );

  return (
    <div className={styles.box}>
      <div className={`${styles.boxBar} ${styles.color2ColorBar} ${styles.boardsBar}`}>
        <h2 className='capitalize'>{t('boards')}</h2>
        <button type='button' className={styles.createBoard} aria-haspopup='dialog' onClick={() => openCreateBoardModal()}>
          {t('create_board')}
        </button>
        <BoardsFilterModal />
      </div>
      <div className={`${styles.boxContent} ${styles.boardsContent}`}>
        {error?.message && <div className='red'>{error.message}</div>}
        {categoryColumns.map((column) => {
          const visible = column.map((slug) => groups.get(slug)!).filter((group) => group.boards.length);
          if (!visible.length) return null;
          return (
            <div className={styles.boardsColumn} key={column[0]}>
              {visible.map((group) => (
                <Fragment key={group.name}>
                  <h3>
                    <Link to={getCategoryLink(group.slug)}>{group.name}</Link>
                  </h3>
                  {group.nsfw && <NSFWBadge />}
                  <ul>
                    {group.boards.map(({ code, title, address }) => (
                      <BoardLink key={code} boardName={title} address={address} {...boardLinkProps} />
                    ))}
                  </ul>
                </Fragment>
              ))}
            </div>
          );
        })}
        {/* Column 6: Meta. The multiboards mix in NSFW boards, so the worksafe filter hides them; own boards always show. */}
        {(ownBoards.length > 0 || boardFilter !== 'worksafe') && (
          <div className={styles.boardsColumn}>
            {ownBoards.length > 0 && (
              <>
                <h3>{t('your_boards')}</h3>
                <ul>
                  {ownBoards.map((board) => (
                    <li key={board.address}>
                      <Link to={`/${board.address}${useCatalogLinks ? '/catalog' : ''}`}>{getOwnBoardLabel(board)}</Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {boardFilter !== 'worksafe' && (
              <>
                <h3>Multiboards</h3>
                <NSFWBadge />
                <ul>
                  <li>
                    <Link to={useCatalogLinks ? '/all/catalog' : '/all'}>All 5chan Directories</Link>
                  </li>
                  <li>
                    <Link to={useCatalogLinks ? '/subs/catalog' : '/subs'}>Subscriptions</Link>
                  </li>
                  <ModeratedBoardsLink useCatalogLinks={useCatalogLinks} />
                  <SavedMultiboardLinks useCatalogLinks={useCatalogLinks} />
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default BoardsList;
