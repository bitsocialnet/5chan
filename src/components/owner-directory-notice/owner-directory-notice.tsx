import { Trans } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useDirectories, useDirectoryDefaults } from '../../hooks/use-directories';
import { isOwnBoard, useOwnBoards } from '../../hooks/use-own-boards';
import { useResolvedCommunityAddress } from '../../hooks/use-resolved-community-address';
import { useCommunityField } from '../../hooks/use-stable-community';
import { getCandidateDirectoryCodes } from '../../lib/directory-board-requirements';
import { isDirectoryRoute } from '../../lib/utils/route-utils';
import styles from './owner-directory-notice.module.css';

const DirectoryNotice = ({ communityAddress, aliases }: { communityAddress: string; aliases: string[] }) => {
  const directoryDefaults = useDirectoryDefaults().directories;
  const directories = useDirectories();
  // Joined into one string, so the board's routine updates do not rerender the notice.
  const candidateCodes = useCommunityField(communityAddress, (community) => getCandidateDirectoryCodes(community, directoryDefaults).join(' '));
  // A directory without a page to vote on takes boards through the directories list instead.
  const directoryCode = candidateCodes?.split(' ').find((code) => code && isDirectoryRoute(code, directories));
  // The board the directory opens now: it skips a board that is offline or no longer meets the requirements.
  const hostAddress = useResolvedCommunityAddress(directoryCode);
  if (!directoryCode || (hostAddress && aliases.includes(hostAddress))) return null;

  return (
    <output className={styles.notice}>
      <Trans
        i18nKey='board_owner_directory_notice'
        values={{ boardIdentifier: directoryCode }}
        components={{ 1: <Link to={`/${directoryCode}/directory?submit=${encodeURIComponent(communityAddress)}`} />, passLink: <Link to='/pass' /> }}
      />
    </output>
  );
};

/**
 * Tells a board's owner how the board gets its directory's address. A board set up for a directory opens there
 * only once it is submitted and has the most votes, and nothing else on the board's own page says so.
 */
const OwnerDirectoryNotice = ({ communityAddress }: { communityAddress: string | undefined }) => {
  const ownBoards = useOwnBoards();
  const ownBoard = ownBoards.find((board) => isOwnBoard([board], communityAddress));
  // Checking a board against every directory is only worth it for its owner.
  return communityAddress && ownBoard ? <DirectoryNotice communityAddress={communityAddress} aliases={ownBoard.aliases} /> : null;
};

export default OwnerDirectoryNotice;
