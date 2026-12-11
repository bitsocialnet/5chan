import { ALL_BOARDS_VISIBLE, BOARD_CODE_GROUPS, getAllBoardCodes } from '../../constants/board-codes';
import type { DirectoryCommunity } from './directory-list-utils';
import { getBoardProposal } from './directory-list-lookup-utils';
import { getDirectoryCode } from './route-utils';

const BUNDLED_BOARD_CODES: ReadonlySet<string> = new Set(getAllBoardCodes());

export interface BoardCodeGroups {
  /** The classic bracket groups, plus a trailing group when directories are missing from them. */
  groups: readonly (readonly string[])[];
  /** Every code across the groups. */
  codes: readonly string[];
  /** Directory codes outside the bundled groups, sorted. */
  publishedCodes: readonly string[];
}

/**
 * The bundled bracket layout only knows the boards that existed at build time. Directories published to
 * bitsocialnet/lists later arrive through useDirectories, so they get their own trailing group and older
 * releases still list them.
 */
export const getBoardCodeGroups = (directories: readonly DirectoryCommunity[]): BoardCodeGroups => {
  const active = new Set(directories.map(getDirectoryCode).filter((code): code is string => !!code));
  const sortedPublishedCodes = [...active].filter((code) => !BUNDLED_BOARD_CODES.has(code)).sort();
  const groups = BOARD_CODE_GROUPS.map((group) => group.filter((code) => active.has(code) || getBoardProposal(code, directories))).filter((group) => group.length);
  if (sortedPublishedCodes.length) groups.push(sortedPublishedCodes);
  return { groups, codes: groups.flat(), publishedCodes: sortedPublishedCodes };
};

/**
 * Which codes the boards bar shows. A selection saved as "all boards" (or one that keeps every bundled board) also
 * shows boards published after it was saved; any narrower selection shows exactly what it lists.
 */
export const createBoardCodeVisibility = (visibleDirectories: ReadonlySet<string>, publishedCodes: readonly string[]): ((code: string) => boolean) => {
  if (visibleDirectories.has(ALL_BOARDS_VISIBLE)) return () => true;
  const showsEveryBundledBoard = [...BUNDLED_BOARD_CODES].every((code) => visibleDirectories.has(code));
  const published = new Set(publishedCodes);
  return (code) => visibleDirectories.has(code) || (showsEveryBundledBoard && published.has(code));
};
