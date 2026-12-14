import { useTranslation } from 'react-i18next';
import { getCommentFlagFlairs, getAuthorFlagViewModels, type AuthorFlagViewModel } from '../../lib/comment-flags';
import { hasTransferredCommentMarker } from '../../lib/comment-transfer';
import styles from '../post-styles';
import { useCommunityField } from '../../hooks/use-stable-community';
import { hasPublicFlagPolicy } from '../../lib/flag-challenge-policy';

interface PostAuthorFlagsProps {
  author: unknown;
  comment: unknown;
  enabled: boolean;
  directoryEnabled: boolean;
  communityAddress?: string;
}

const getBackgroundPosition = (x: number, y: number) => `${x === 0 ? 0 : -x}px ${y === 0 ? 0 : -y}px`;
const transparentPixelSrc = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"%3E%3C/svg%3E';

const FlagImages = ({ flags }: { flags: AuthorFlagViewModel[] }) => {
  const { t } = useTranslation();

  return (
    <span className={styles.authorFlags}>
      {flags.map((flag) => {
        const label = flag.labelKey ? t(flag.labelKey, flag.label) : flag.label;
        return (
          <img
            key={flag.key}
            alt={label}
            className={styles.authorFlag}
            src={transparentPixelSrc}
            style={{
              backgroundImage: `url("${flag.spritePath}")`,
              backgroundPosition: getBackgroundPosition(flag.x, flag.y),
              width: flag.width,
              height: flag.height,
            }}
            title={label}
          />
        );
      })}
    </span>
  );
};

// Only posts with visible flag data need this scalar subscription; normal feed rows never mount it.
const CommunityFlagImages = ({ flags, communityAddress }: { flags: AuthorFlagViewModel[]; communityAddress?: string }) => {
  const enabled = useCommunityField(communityAddress, (community) => hasPublicFlagPolicy(community?.challenges));
  return enabled ? <FlagImages flags={flags} /> : null;
};

const PostAuthorFlags = ({ author, comment, enabled, directoryEnabled, communityAddress }: PostAuthorFlagsProps) => {
  if (!enabled || hasTransferredCommentMarker(comment)) return null;
  const flags = getAuthorFlagViewModels(getCommentFlagFlairs(comment, author));
  if (flags.length === 0) return null;
  return directoryEnabled ? <FlagImages flags={flags} /> : <CommunityFlagImages flags={flags} communityAddress={communityAddress} />;
};

export default PostAuthorFlags;
