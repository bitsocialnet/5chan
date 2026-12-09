import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Crosspost, type UseCrosspostResult, useCrosspost } from '@bitsocial/bitsocial-react-hooks';
import capitalize from 'lodash/capitalize';
import getShortAddress from '../../lib/get-short-address';
import { getSpoilerThumbnail } from '../../lib/spoiler-thumbnails';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { type CommentMediaInfo, getCommentGalleryMediaInfos, getHasThumbnail } from '../../lib/utils/media-utils';
import { trimCommentText } from '../../lib/utils/post-options-utils';
import { getBoardPath } from '../../lib/utils/route-utils';
import { formatUserIDForDisplay, truncateWithEllipsisInMiddle } from '../../lib/utils/string-utils';
import { getFormattedDate } from '../../lib/utils/time-utils';
import { stripTripcodeProof } from '../../lib/utils/tripcode-utils';
import { isValidURL } from '../../lib/utils/url-utils';
import { useCommentMediaInfo } from '../../hooks/use-comment-media-info';
import { useDirectories } from '../../hooks/use-directories';
import CommentMedia from '../comment-media';
import Markdown from '../markdown';
import postStyles from '../post-styles';
import styles from './crosspost-embed.module.css';

interface EmbedFileProps {
  commentMediaInfo: CommentMediaInfo | undefined;
  linkHeight?: number;
  linkWidth?: number;
  parentCid?: string;
  spoiler?: boolean;
  spoilerThumbnail?: string;
}

/** One file of the reposted comment, opened and closed on its own like a post's file. */
const EmbedFile = ({ commentMediaInfo, linkHeight, linkWidth, parentCid, spoiler, spoilerThumbnail }: EmbedFileProps) => {
  const [showThumbnail, setShowThumbnail] = useState(true);

  return (
    commentMediaInfo && (
      <CommentMedia
        commentMediaInfo={commentMediaInfo}
        linkHeight={linkHeight}
        linkWidth={linkWidth}
        showThumbnail={showThumbnail}
        setShowThumbnail={setShowThumbnail}
        parentCid={parentCid}
        spoiler={spoiler}
        spoilerThumbnail={spoilerThumbnail}
      />
    )
  );
};

/** The reposted comment's link, then its gallery files, in a row above its text like a post's files. */
const EmbedFiles = ({ communityAddress, source, spoiler }: { communityAddress: string | undefined; source: UseCrosspostResult; spoiler: boolean }) => {
  const { t } = useTranslation();
  const directories = useDirectories();
  const { cid, isCommunityVerified, link, linkHeight, linkWidth, parentCid } = source;
  const hasLink = Boolean(link) && isValidURL(link);
  // The board sets thumbnailUrl, so it is not shown before the board's own update confirms the record.
  const linkMediaInfo = useCommentMediaInfo(link, isCommunityVerified ? source.thumbnailUrl : undefined, linkWidth, linkHeight);
  // A link with nothing to preview is a line of text, as in a post's file line, instead of an empty thumbnail.
  const hasLinkFile = hasLink && Boolean(spoiler || getHasThumbnail(linkMediaInfo, link));
  const galleryMediaInfos = getCommentGalleryMediaInfos(source.gallery);
  const spoilerThumbnail = spoiler ? getSpoilerThumbnail(communityAddress, directories) : undefined;

  return (
    <>
      {hasLink && !hasLinkFile && (
        <div className={styles.linkLine}>
          {t('link')}:{' '}
          <a href={link} target='_blank' rel='noopener noreferrer'>
            {truncateWithEllipsisInMiddle(link)}
          </a>
        </div>
      )}
      {(hasLinkFile || galleryMediaInfos.length > 0) && (
        <div className={postStyles.files}>
          {hasLinkFile && (
            <EmbedFile
              commentMediaInfo={linkMediaInfo}
              linkHeight={linkHeight}
              linkWidth={linkWidth}
              parentCid={parentCid}
              spoiler={spoiler}
              spoilerThumbnail={spoilerThumbnail}
            />
          )}
          {galleryMediaInfos.map((mediaInfo, index) => (
            <EmbedFile
              // Keyed by comment like a post's gallery files. A gallery can't be edited, so its order never changes.
              key={`${cid}:${index}`}
              commentMediaInfo={mediaInfo}
              linkHeight={mediaInfo.linkHeight}
              linkWidth={mediaInfo.linkWidth}
              parentCid={parentCid}
              spoiler={spoiler}
              spoilerThumbnail={spoilerThumbnail}
            />
          ))}
        </div>
      )}
    </>
  );
};

/**
 * The comment a crosspost reposts (BSIP-12), shown from the record its `crosspost` field embeds. That record is
 * signed by its author only, so until its board's own update for it loads, the board is the author's claim, the
 * board-set thumbnail stays out, and the embed is marked unverified. Unverified is not removed: only a loaded
 * update can say the comment was removed or deleted.
 */
const CrosspostEmbed = ({ crosspost, spoiler: inheritedSpoiler = false }: { crosspost: Crosspost; spoiler?: boolean }) => {
  const { t } = useTranslation();
  const directories = useDirectories();
  const source = useCrosspost({ crosspost });
  const { author, cid, content, deleted, isCommunityVerified, number, postCid, removed, timestamp, title } = source;
  // A spoiler mark on the crosspost that embeds this comment covers its files, and those of what it reposts in turn.
  const spoiler = Boolean(inheritedSpoiler || source.spoiler);
  const purged = source.commentModeration?.purged === true;
  const isUnavailable = isCommunityVerified && Boolean(removed || deleted || purged);
  const isLive = isCommunityVerified && !isUnavailable;

  // Before the comment store loads the record, it has only its signed fields, which name the board by name or key.
  const claimedBoard: unknown = source.communityName || source.communityPublicKey;
  const communityAddress = getCommentCommunityAddress(source) ?? (typeof claimedBoard === 'string' && claimedBoard ? claimedBoard : undefined);
  const boardPath = communityAddress ? getBoardPath(communityAddress, directories) : undefined;
  const boardLabel = boardPath && boardPath !== communityAddress ? boardPath : communityAddress && getShortAddress(communityAddress);
  // The link leads to the comment only once its board confirmed holding it.
  const sourcePath = boardPath && (isLive && cid ? `/${boardPath}/thread/${cid}` : `/${boardPath}`);

  const displayName = stripTripcodeProof(author?.displayName)?.trim();
  // A name is the author's claim until it resolves to the signing key, so an unresolved one falls back to the key.
  const userID = author?.name && author.nameResolved !== true ? getShortAddress(author.publicKey ?? '') : author?.shortAddress;
  const visibleContent = typeof content === 'string' ? trimCommentText(content) : '';
  const nestedCrosspost: Crosspost | undefined = source.crosspost;

  return (
    <div className={styles.crosspostEmbed} data-crosspost-cid={crosspost.cid}>
      <div>
        <span className={styles.label}>{t('crosspost')}:</span> {!isUnavailable && title && <span className={styles.subject}>{title} </span>}
        <span className={styles.name}>{displayName || capitalize(t('anonymous'))}</span> {userID && <>(ID: {formatUserIDForDisplay(userID)}) </>}
        {typeof timestamp === 'number' && <>{getFormattedDate(timestamp)} </>}
        {sourcePath && (
          <>
            <Link className={postStyles.quoteLink} to={sourcePath}>
              {'>>>'}/{boardLabel}/{isLive && typeof number === 'number' ? number : ''}
            </Link>{' '}
          </>
        )}
        {!isCommunityVerified && <span className={styles.status}>({t('crosspost_unverified')})</span>}
      </div>
      {isUnavailable ? (
        <div className={styles.message}>
          <span className={postStyles.grayEditMessage}>
            {purged ? capitalize(t('this_post_was_purged')) : removed ? `${capitalize(t('this_post_was_removed'))}.` : t('user_deleted_this_post')}
          </span>
        </div>
      ) : (
        <>
          <EmbedFiles communityAddress={communityAddress} source={source} spoiler={spoiler} />
          {visibleContent && (
            <div className={styles.message}>
              <Markdown content={visibleContent} postCid={postCid} communityAddress={communityAddress} />
            </div>
          )}
          {nestedCrosspost && <CrosspostEmbed crosspost={nestedCrosspost} spoiler={spoiler} />}
        </>
      )}
    </div>
  );
};

export default CrosspostEmbed;
