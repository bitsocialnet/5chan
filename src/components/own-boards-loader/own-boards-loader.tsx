import { memo } from 'react';
import { useCommunities } from '@bitsocial/bitsocial-react-hooks';
import { useCommunityIdentifiers } from '../../hooks/use-community-identifiers';
import { useOwnBoardAddresses } from '../../hooks/use-own-boards';

// useCommunities rerenders its caller on every loading tick, so it runs here and renders nothing, as in
// ModQueueCommunityMetadataLoader. Only the title is read, so the boards are loaded once and not kept updating.
const Loader = memo(({ addresses }: { addresses: string[] }) => {
  useCommunities({ communities: useCommunityIdentifiers(addresses), autoUpdate: false });
  return null;
});

/** Loads the records of the boards the active account owns, so that links to them can show their titles. */
const OwnBoardsLoader = () => {
  const addresses = useOwnBoardAddresses();
  return addresses.length > 0 ? <Loader addresses={addresses} /> : null;
};

export default OwnBoardsLoader;
