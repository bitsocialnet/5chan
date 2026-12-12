import { PROPOSED_BOARDS } from '../../constants/board-codes';
import { getBoardProposal } from '../../lib/utils/directory-list-lookup-utils';
import { deriveCommunityNsfw, type DirectoryCommunity, type DirectoryDefaultsData } from '../../lib/utils/directory-list-utils';
import { extractDirectoryFromTitle, getBoardNameFromDirectoryTitle } from '../../lib/utils/route-utils';

export interface FramesBoard {
  code: string;
  title: string;
  address?: string;
  nsfw?: boolean;
}

export const getFramesBoards = (directories: DirectoryCommunity[], defaults: DirectoryDefaultsData): FramesBoard[] => {
  const directoriesByCode = new Map<string, DirectoryCommunity>();
  for (const directory of directories) {
    const code = directory.directoryCode ?? extractDirectoryFromTitle(directory.title ?? '');
    if (code && !directoriesByCode.has(code)) directoriesByCode.set(code, directory);
  }

  const codes = new Set([
    ...Object.keys(PROPOSED_BOARDS).filter((code) => getBoardProposal(code, directories)),
    ...Object.keys(defaults.directories),
    ...directoriesByCode.keys(),
  ]);
  return [...codes].sort().map((code) => {
    const directory = directoriesByCode.get(code);
    const defaultsEntry = defaults.directories[code];
    const fallback = getBoardProposal(code, directories);
    const title = directory?.title || defaultsEntry?.title || fallback?.title || `/${code}/`;
    return {
      code,
      title: getBoardNameFromDirectoryTitle(title),
      address: directory?.address,
      nsfw: deriveCommunityNsfw(defaultsEntry, directory) ?? fallback?.nsfw,
    };
  });
};
