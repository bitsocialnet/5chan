import { type ReactNode, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { HashLink } from 'react-router-hash-link';
import HomeFooter from '../../components/home-footer';
import HomeLogo from '../../components/home-logo';
import { PASS_DEPLOYMENT_ID } from '../../lib/pass-deployment-id';
import styles from './faq.module.css';

const externalLinkProps = {
  target: '_blank',
  rel: 'noopener noreferrer',
} as const;

type FAQItem = {
  id: string;
  question: string;
  answer: ReactNode;
};

type FAQSection = {
  id: string;
  title: string;
  items: FAQItem[];
};

const FAQ_SECTIONS: FAQSection[] = [
  {
    id: 'basics',
    title: 'Basics',
    items: [
      {
        id: 'what5chan',
        question: 'What is 5chan?',
        answer: (
          <>
            5chan is meant to replace 4chan for people who already use it. It's a decentralized, open-source imageboard built on the{' '}
            <a href='https://bitsocial.net' {...externalLinkProps}>
              Bitsocial
            </a>{' '}
            protocol. It keeps 4chan's familiar board, thread, and anonymous posting flow, but boards are Bitsocial communities owned by their operators instead of by one
            global website administrator.
          </>
        ),
      },
      {
        id: 'justwebsite',
        question: 'Is 5chan just this website?',
        answer: (
          <>
            No. This website is one client for the Bitsocial network. The domain can move, disappear, be mirrored, or be replaced by an installed copy without changing
            the underlying boards. You can also{' '}
            <a href='https://github.com/bitsocialnet/5chan/releases/latest' {...externalLinkProps}>
              download 5chan
            </a>{' '}
            for Android, Windows, macOS, or Linux.
          </>
        ),
      },
      {
        id: 'howaccess',
        question: 'How do I access the boards?',
        answer: (
          <>
            Use the homepage directories, the top boards bar, <Link to='/all'>/all/</Link>, <Link to='/subs'>/subs/</Link>, a direct board link, or the search box. If you
            know a board address such as <code>music-posting.bso</code> or a public key, paste it into search and press Enter.
          </>
        ),
      },
      {
        id: 'directories',
        question: 'What are directories?',
        answer: (
          <>
            Directories are short paths such as <code>/g/</code>, <code>/biz/</code>, or <code>/mu/</code> that point to featured boards. The board a short path opens is
            handpicked through pull requests to the{' '}
            <a href='https://github.com/bitsocialnet/lists/tree/master/5chan-directories' {...externalLinkProps}>
              5chan directory files
            </a>
            . 5chan Pass holders' votes order each directory's page. A board does not need a directory slot to exist or be reachable.
          </>
        ),
      },
      {
        id: 'whatbasics',
        question: 'What should I know before I post?',
        answer: (
          <>
            Read the rules for the board you are using. 5chan has no global rules page that overrides every board. Each board owner and moderator team decides what
            belongs in that board, while each app or mirror can decide what it indexes or displays.
          </>
        ),
      },
    ],
  },
  {
    id: 'posting',
    title: 'Posting',
    items: [
      {
        id: 'howpost',
        question: 'How do I post on 5chan?',
        answer: (
          <>
            Open a board, fill out the post form, optionally add a name, subject, comment, and link, then submit. Some boards require a media link for new threads. Some
            boards also require an anti-spam challenge before the post is accepted.
          </>
        ),
      },
      {
        id: 'postanon',
        question: 'How do I post anonymously?',
        answer: (
          <>
            Leave the <code>[Name]</code> field blank. The post will display as Anonymous. 5chan has no user accounts, but it signs each post with a key kept on your
            device. Boards listed in the 5chan directories replace that key with a per-thread or per-reply ID before the post is published. A board never does this for
            its own owner, admins or moderators, whose posts keep the key. 5chan asks you first before posting anywhere your key would be published.
          </>
        ),
      },
      {
        id: 'register',
        question: 'Can I register a username?',
        answer: (
          <>
            No. There are no user accounts and no username registry, and <code>.bso</code> names are for boards only. You can type any name in the post form, and a{' '}
            <HashLink to='#tripcodes'>tripcode</HashLink> if you want to prove that several posts are yours. Display names by themselves are not proof of identity.
          </>
        ),
      },
      {
        id: 'tripcodes',
        question: 'Does 5chan use tripcodes?',
        answer: (
          <>
            Yes. Type <code>Name#password</code> in the name field for a tripcode, <code>Name##password</code> for a secure tripcode, or{' '}
            <code>Name#password##password</code> for both, and your posts show <code>!tripcode</code> or <code>!!tripcode</code> after your name. The password stays on
            your device: 5chan derives a signing key from it and adds a proof to your name that signs your post's text, board and thread, which 5chan checks before
            showing the tripcode, so nobody can post new text under your tripcode without the password, not even the board owner. Editing a post removes its tripcode. The
            same password gives a different tripcode here than on 4chan, and with no server secret a secure tripcode is only slower to compute, so use a long password: a
            short one can be guessed offline. Bitsocial clients without tripcode support show the proof as part of your name.
          </>
        ),
      },
      {
        id: 'howimage',
        question: 'How do I post an image or video?',
        answer: (
          <>
            Click <code>[Choose File]</code> to attach it; it is uploaded to a media hosting service when you submit the post. Or paste a direct media URL into the{' '}
            <code>[Link To File]</code> field. That field is hidden while an upload service is available; turn on Show "Link To File" field in{' '}
            <Link to='/all/settings?section=media-hosting-settings'>Media Hosting Providers settings</Link> to use it. 5chan detects images, GIFs, video, audio, and
            supported embeds. Direct links work best. If the link is detected as a webpage instead of media, try a direct file URL or a different host.
          </>
        ),
      },
      {
        id: 'uploadimage',
        question: 'Can I upload media directly?',
        answer: (
          <>
            Yes. When you submit a post, 5chan hands the file you attached with <code>[Choose File]</code> to a media hosting service: Forge Images in the browser, and
            Forge Images, Catbox, Imgur, or ImgBB in the Android and desktop apps. The board post itself stores text and links; the external media host may still see your
            IP address when you upload or when other users load the file.
          </>
        ),
      },
      {
        id: 'postimage',
        question: 'Must I post an image?',
        answer: (
          <>
            It depends on the board. Directory boards can require new threads to include a media link. 5chan also filters text-only threads out of some catalog views to
            preserve the imageboard feel, and you can adjust catalog filters when browsing.
          </>
        ),
      },
      {
        id: 'replyimage',
        question: 'Can I reply with an image?',
        answer: (
          <>
            Yes, unless that board disables or restricts media replies. Open the reply box and click <code>[Choose File]</code>, or add a direct media URL in the{' '}
            <code>[Link To File]</code> field before submitting.
          </>
        ),
      },
      {
        id: 'quote',
        question: 'How do I quote somebody?',
        answer: (
          <>
            Put <code>{'>'}text</code> at the start of a line for greentext. Use <code>{'>>'}123</code> to reference a post number in the current thread. Clicking a post
            number opens the reply box with the quote inserted, and selecting text before replying can insert the selected text.
          </>
        ),
      },
      {
        id: 'crossquote',
        question: 'Can I quote posts from other boards?',
        answer: (
          <>
            Yes. Cross-board quotes use the familiar <code>{'>>>/board/post'}</code> shape, such as <code>{'>>>/g/123'}</code>. 5chan resolves directory codes and board
            addresses when it can find the target.
          </>
        ),
      },
      {
        id: 'multireply',
        question: 'Can I reply to multiple posts?',
        answer: (
          <>
            Yes. Add multiple <code>{'>>'}number</code> references in one reply, one per line or wherever they make sense in your message.
          </>
        ),
      },
      {
        id: 'spoiler',
        question: 'Can I mark a submission as a spoiler?',
        answer: (
          <>
            Usually. Use the spoiler checkbox for media when the board allows it. For text, wrap the hidden part in <code>[spoiler]hidden text[/spoiler]</code>. Some
            boards disable spoilers for posts or replies.
          </>
        ),
      },
      {
        id: 'deletepost',
        question: 'How do I delete or edit my own post?',
        answer: (
          <>
            Use the post menu or edit controls when they are available. Author deletion and editing depend on the key kept on your device, the board's pseudonymity mode,
            and whether the app can prove that this device authored the post. Deleting publishes an edit to the board; it is not a global erase button for every copy that
            may already exist elsewhere.
          </>
        ),
      },
      {
        id: 'report',
        question: 'How do I report posts?',
        answer: (
          <>
            5chan does not use manual user reports. Moderation is handled automatically by AI moderation, and board moderators review flagged content through the mod
            queue. If you run a board, use the mod queue and edit controls available for that board.
          </>
        ),
      },
      {
        id: 'prunedelete',
        question: 'My post disappeared. Where did it go?',
        answer: (
          <>
            It may have been deleted by its author, removed or purged by board moderation, rejected by an anti-spam challenge, hidden locally by your filters, archived by
            board lifecycle rules, or unavailable because the board node or gateway is temporarily offline.
          </>
        ),
      },
      {
        id: 'bump',
        question: "Why won't my thread bump?",
        answer: (
          <>
            Boards can have thread limits, bump limits, locks, and archive rules. For example, directory metadata can define a bump limit. Once a thread reaches the
            board's limit or is locked or archived, new replies may no longer move it up.
          </>
        ),
      },
      {
        id: 'sage',
        question: 'What is "sage"?',
        answer: (
          <>
            On imageboards, entering <code>sage</code> in the <code>[Options]</code> field while replying means "do not bump this thread." Bitsocial boards compute their
            own bump order, so <code>sage</code> works on boards whose operator set that order to skip replies marked <code>sage</code>. 5chan marks the reply by adding{' '}
            <code>sage</code> as its last line and hides that line when showing the reply, though other Bitsocial clients may show it. On a board without that setting,
            5chan rejects the option instead of posting a reply that would still bump the thread. It is not a downvote.
          </>
        ),
      },
      {
        id: 'nonoko',
        question: 'How can I be returned to the board index after I post?',
        answer: (
          <>
            Enter <code>nonoko</code> in the <code>[Options]</code> field before submitting. 5chan normally sends you toward the new or pending post after submission;{' '}
            <code>nonoko</code> returns you to the board index instead. It works for new threads and replies.
          </>
        ),
      },
      {
        id: 'nonokosage',
        question: 'Can I use nonoko and sage at the same time?',
        answer: (
          <>
            Yes, on boards that support <code>sage</code>. Enter <code>nonokosage</code> in the <code>[Options]</code> field: your reply does not bump the thread and you
            return to the board index.
          </>
        ),
      },
      {
        id: 'archive',
        question: 'Can I retrieve an old post or image?',
        answer: (
          <>
            Not always. Bitsocial is optimized for current social content, not permanent archival storage. Old content may still exist on the board operator's node, on
            peers that cached it, in an archive view, or on the original media host, but 5chan cannot promise that every old post or image will remain available forever.
          </>
        ),
      },
    ],
  },
  {
    id: 'boards-moderation',
    title: 'Boards And Moderation',
    items: [
      {
        id: 'whooperate',
        question: 'Who operates 5chan?',
        answer: (
          <>
            The 5chan app is open-source software. The operator of a public domain is hosting a static client, not owning every board or every post. Boards are operated
            by their own Bitsocial community owners.
          </>
        ),
      },
      {
        id: 'whoadmin',
        question: 'Who is the administrator?',
        answer: (
          <>
            There is no global 5chan administrator with authority over every board. Each board has its own owner and can have its own moderators. App maintainers can
            change the client, defaults, and directory listings, but they do not become the owner of every Bitsocial community.
          </>
        ),
      },
      {
        id: 'whomod',
        question: 'Who are the moderators?',
        answer: (
          <>
            Moderators are assigned per board by the board owner or by the board's management setup. They can remove, purge, lock, pin, archive, ban, or review posts
            according to that board's policy and tools.
          </>
        ),
      },
      {
        id: 'capcode',
        question: 'What are owner and moderator labels?',
        answer: (
          <>
            Some posts show role labels or icons for board owners and moderators. Those labels are board-scoped. They are not global staff badges and do not imply
            authority on unrelated boards.
          </>
        ),
      },
      {
        id: 'createboard',
        question: 'Can I create my own board?',
        answer: (
          <>
            Yes. A 5chan board is a Bitsocial community, and the node that hosts it must stay online. In the 5chan desktop app, which runs a full node, or in any 5chan
            client connected to a node over RPC, click [Create Board] in the top bar. The owner and admins can later edit the board from [Board Settings] in any client,
            except private settings such as challenges, which only the node that hosts it can edit. To get imageboard lifecycle rules such as thread limits, bump limits,
            archived-thread retention, and purging of author-deleted content, also run{' '}
            <a href='https://github.com/bitsocialnet/5chan-board-manager' {...externalLinkProps}>
              5chan Board Manager
            </a>{' '}
            for the board on the same node. Its Docker setup can start the required Bitsocial node for you or connect to one you already operate.
          </>
        ),
      },
      {
        id: 'submitdirectory',
        question: 'How do I get my board into a directory?',
        answer: (
          <>
            Open a pull request against the relevant file in the{' '}
            <a href='https://github.com/bitsocialnet/lists/tree/master/5chan-directories' {...externalLinkProps}>
              5chan-directories folder
            </a>{' '}
            with the board title, address, and NSFW status. Current expectations include high uptime, active use, relevant topic fit, and responsible moderation.{' '}
            <Link to='/pass'>5chan Pass</Link> holders can also submit boards and vote for them on each directory's page, which is ordered by votes.
          </>
        ),
      },
      {
        id: 'banishment',
        question: 'Can I be banned?',
        answer: (
          <>
            A board can ban or restrict you inside that board. An app or mirror can also choose what it shows. There is no protocol-level super-admin who can erase your
            identity or confiscate every community from the network.
          </>
        ),
      },
      {
        id: 'banappeal',
        question: 'Can I appeal a ban?',
        answer: <>There is no global appeal form. Appeals, if any, are handled by the board owner or moderators for the board that banned you.</>,
      },
      {
        id: 'worksafe',
        question: 'What does work safe mean?',
        answer: (
          <>
            Directory entries can mark boards as safe-for-work or NSFW. Homepage and catalog filters can use that metadata, but users should still read the board title,
            topic, and rules before opening or posting.
          </>
        ),
      },
    ],
  },
  {
    id: 'features',
    title: 'Features',
    items: [
      {
        id: 'catalog',
        question: 'What is the catalog?',
        answer: (
          <>
            The catalog is a thumbnail-first board view. Use <code>/board/catalog</code> for one board, <Link to='/all/catalog'>/all/catalog</Link> for directory boards,
            or <Link to='/subs/catalog'>/subs/catalog</Link> for boards you subscribe to.
          </>
        ),
      },
      {
        id: 'filters',
        question: 'How do filters work?',
        answer: (
          <>
            Catalog filters can hide or prioritize matching threads by text, display name, user ID, board, or other local criteria. These are local browsing filters. They
            do not remove posts from the board.
          </>
        ),
      },
      {
        id: 'subscriptions',
        question: 'How do subscriptions work?',
        answer: (
          <>
            Subscribe to a board to keep it in your top bar and in <Link to='/subs'>/subs/</Link>. Subscriptions are stored on your device, so use Download Backup in the
            advanced settings if you want to move them to another device.
          </>
        ),
      },
      {
        id: 'yous',
        question: 'Why are my (You)s missing on another device?',
        answer: (
          <>
            5chan adds <code>(You)</code> to quotes of your posts. It recognizes them by the posting key stored in your browser, and every device or browser creates its
            own key, so it cannot recognize posts made from another one. To share one key, use Download Backup in the advanced settings on the device you posted from,
            then use Import Backup here. Each device then recognizes posts made from the other, except on boards that replace your address with a per-thread or per-reply
            ID. Unless such a board still runs older software that marks your posts, 5chan only knows the posts in this browser's history there, so posts made from the
            other device after the backup are not recognized until you import a newer one, which updates the copy you imported before. The import is a separate copy, so
            posts made from this device before the import keep their <code>(You)</code> only while the earlier copy is selected in the advanced settings.
          </>
        ),
      },
      {
        id: 'directlinks',
        question: 'Can I share direct links?',
        answer: (
          <>
            Yes. Post menus can copy a direct thread link, content ID, or user ID. Links usually use the current directory code when one exists, and fall back to the
            board address when needed.
          </>
        ),
      },
      {
        id: 'imagesource',
        question: 'How can I find the source of an image?',
        answer: <>On media posts, the post menu includes image search links such as Google Lens, Yandex, and SauceNAO when 5chan can identify a usable image URL.</>,
      },
      {
        id: 'downloads',
        question: 'Where can I get the apps?',
        answer: (
          <>
            Use the{' '}
            <a href='https://github.com/bitsocialnet/5chan/releases/latest' {...externalLinkProps}>
              latest GitHub release
            </a>{' '}
            for Android, Windows, macOS, and Linux builds. The web app remains available from public mirrors.
          </>
        ),
      },
      {
        id: 'mirrors',
        question: 'What mirrors exist?',
        answer: (
          <>
            Public mirrors can change over time. The Bitsocial app directory currently lists 5chan web access and mirrors such as <code>5chan.app</code>,{' '}
            <code>5chan.eth.limo</code>, <code>5chan.cc</code>, and <code>5channel.org</code>. If one mirror is unreachable, try another or use an installed app.
          </>
        ),
      },
      {
        id: 'analytics',
        question: 'Does 5chan collect analytics?',
        answer: (
          <>
            Only <code>5chan.app</code> does, using cookieless Vercel Web Analytics. It counts page views by board or page type, with thread IDs and unlisted board
            addresses removed, and counts failed post attempts without noting the board. If you arrived through a link with campaign tags such as <code>utm_source</code>,
            your page views in that tab carry those tags. To count how many visitors come back, your browser stores the day of its first visit and the campaign it came
            from, and reports a range such as 2-7 days later the first time it returns within each range; no ID is stored or sent. It never records successful posts or
            what you write. The desktop and Android apps and the other mirrors send no analytics.
          </>
        ),
      },
      {
        id: 'extension',
        question: 'Does 5chan have an official browser extension?',
        answer: (
          <>
            No official 5chan browser extension is required. To open <code>5chan.eth</code> directly without a gateway, use{' '}
            <a href='https://freedom.baby/' {...externalLinkProps}>
              Freedom Browser
            </a>
            , which runs its own IPFS node, or IPFS Companion with your own IPFS node. The ordinary web app does not require an extension.
          </>
        ),
      },
      {
        id: 'pass',
        question: 'What is 5chan Pass?',
        answer: PASS_DEPLOYMENT_ID ? (
          <>
            <Link to='/pass'>5chan Pass</Link> is a paid supporter pass. It is on sale now, for crypto only. It is meant for directory voting, posting on{' '}
            <code>/vip/</code>, and skipping posting challenges on boards whose owners enable the pass challenge. Final directory governance mechanics are still being
            designed and are expected to include BSO-holder alignment rather than pass-only final control.
          </>
        ) : (
          <>
            <Link to='/pass'>5chan Pass</Link> is a planned supporter pass. It is not available to buy, activate, or renew yet. The current plan is for pass holders to
            participate in directory voting, post on <code>/vip/</code>, and skip compatible posting challenges on boards that support the pass challenge. Final directory
            governance mechanics are still being designed and are expected to include BSO-holder alignment rather than pass-only final control.
          </>
        ),
      },
    ],
  },
  {
    id: 'issues',
    title: 'Issues',
    items: [
      {
        id: 'challenge',
        question: 'What is an anti-spam challenge?',
        answer: (
          <>
            A challenge is a board's posting check. It can be a captcha, rate limit, payment, token gate, allowlist, iframe flow, or custom code. 5chan shows the
            challenge before publishing when the board requires one.
          </>
        ),
      },
      {
        id: 'whychallenge',
        question: 'Why does 5chan use challenges?',
        answer: (
          <>
            Open peer-to-peer pubsub can be flooded by spam. Bitsocial keeps spam resistance local by letting each board choose its own challenge instead of forcing every
            board into one global CAPTCHA or account policy.
          </>
        ),
      },
      {
        id: 'whyspam',
        question: 'Why do I still see spam?',
        answer: (
          <>
            No anti-spam system is perfect, and each board chooses its own policy. Some boards may prefer open posting with lighter moderation. Others may use stricter
            challenges, moderator queues, bans, or allowlists.
          </>
        ),
      },
      {
        id: 'xbroken',
        question: 'Why does something not load?',
        answer: (
          <>
            The board node may be offline, the browser gateway may be slow, a media host may block embeds, your local cache may be stale, or a public router may not have
            enough peers yet. Try refreshing, waiting a moment, using another mirror, or opening the board in an installed app.
          </>
        ),
      },
      {
        id: 'downtime',
        question: 'Where should I go if 5chan is unreachable?',
        answer: (
          <>
            Try another mirror, an installed app, or the latest release build. For app-level outages and development discussion, check the{' '}
            <a href='https://github.com/bitsocialnet/5chan' {...externalLinkProps}>
              GitHub repo
            </a>{' '}
            or the{' '}
            <a href='https://t.me/fivechandev' {...externalLinkProps}>
              Telegram dev group
            </a>
            .
          </>
        ),
      },
      {
        id: 'torproxy',
        question: 'What is the Tor, VPN, and proxy policy?',
        answer: (
          <>
            5chan has no global IP policy, but individual boards, gateways, media hosts, or challenge providers may apply their own rules. Peer-to-peer networking can
            expose network metadata, so do not assume a VPN or Tor makes all activity anonymous.
          </>
        ),
      },
      {
        id: 'copyrighted',
        question: 'Will 5chan remove copyrighted material?',
        answer: (
          <>
            5chan usually embeds links to external media rather than hosting browser-uploaded media itself. Copyright complaints about hosted media should go to the media
            host. Board-specific content issues belong with that board's owner or moderators. App repository issues should be limited to the 5chan software itself.
          </>
        ),
      },
    ],
  },
  {
    id: 'technical',
    title: 'Technical',
    items: [
      {
        id: 'software',
        question: 'What software does 5chan use?',
        answer: (
          <>
            The 5chan client is free and open-source software under GPL-3.0-or-later. Boards are Bitsocial communities, typically run with{' '}
            <a href='https://github.com/bitsocialnet/5chan-board-manager' {...externalLinkProps}>
              5chan Board Manager
            </a>
            , which connects to the Bitsocial network and applies 5chan-specific board behavior.
          </>
        ),
      },
      {
        id: 'hardware',
        question: 'What hardware does a board need?',
        answer: (
          <>
            A board operator runs a Bitsocial node. Bitsocial is designed so community nodes can run on ordinary hardware such as a laptop, Raspberry Pi, or cheap VPS, as
            long as the operator can keep the board online.
          </>
        ),
      },
      {
        id: 'howp2p',
        question: 'How does the peer-to-peer network work?',
        answer: (
          <>
            Communities are addressed by public keys or readable names that resolve to public keys. Clients ask routers for peers that provide the community, fetch the
            latest metadata and content pointers, then fetch the post content from peers. Publishing uses peer-to-peer pubsub plus the board's challenge system.
          </>
        ),
      },
      {
        id: 'gateway',
        question: 'Can browsers connect peer-to-peer?',
        answer: (
          <>
            Yes. The web app can run a{' '}
            <a href='https://helia.io' {...externalLinkProps}>
              Helia
            </a>{' '}
            IPFS node in the browser, so it can load boards peer-to-peer without centralized IPFS RPC gateways. You can turn pure browser P2P on in advanced settings and
            inspect the connection in <Link to='/all/settings?section=p2p-stats-settings'>P2P stats</Link>. Browser nodes still have restrictions, such as limited inbound
            connectivity, so desktop apps remain the best way to host board data because they run a full Bitsocial node with IPFS Kubo.
          </>
        ),
      },
      {
        id: 'blockchain',
        question: 'Is 5chan on a blockchain?',
        answer: (
          <>
            No. Bitsocial avoids putting posts on-chain. Social media does not need global transaction ordering, and skipping a blockchain avoids gas fees, block-time
            delays, and permanent storage bloat.
          </>
        ),
      },
      {
        id: 'federation',
        question: 'Is 5chan federated like Mastodon?',
        answer: (
          <>
            No. Federation still depends on servers, admins, domains, and instance policies. Bitsocial communities are peer-to-peer communities addressed by keys, so
            hosting can change without turning one server into the owner of every account and post.
          </>
        ),
      },
      {
        id: 'bso',
        question: 'What are .bso addresses?',
        answer: (
          <>
            <code>.bso</code> names are readable Bitsocial names that resolve to public keys through Bitsocial TXT records in the <code>.bso</code> registry on Ethereum.
            A <code>.bso</code> name is not an alias of any other name.
          </>
        ),
      },
      {
        id: 'personalinfo',
        question: 'What personal information is collected?',
        answer: (
          <>
            5chan has no accounts and no signup. Your app stores its posting key, settings, subscriptions, and caches locally. Network peers, gateways, challenge
            providers, and external media hosts may still see normal network metadata. Public crypto addresses, on-chain pass activity, and linked media URLs should be
            treated as public.
          </>
        ),
      },
      {
        id: 'privacy',
        question: 'Is 5chan fully anonymous?',
        answer: (
          <>
            No. 5chan can avoid a central website administrator seeing every poster IP, but peer-to-peer systems still expose network-level information. Bitsocial
            encrypts publication content before it enters pubsub during publishing, but accepted board content is public. You should not treat 5chan as a complete
            anonymity tool.
          </>
        ),
      },
      {
        id: 'oldcontent',
        question: 'Does Bitsocial store everything forever?',
        answer: (
          <>
            No. Bitsocial keeps the latest community state and content pointers lightweight. Old posts may remain available through the board operator, peers, caches, or
            archives, but permanent availability is not guaranteed by the protocol.
          </>
        ),
      },
    ],
  },
  {
    id: 'culture-contribution',
    title: 'Culture And Contribution',
    items: [
      {
        id: 'anonymous',
        question: 'Who is Anonymous?',
        answer: (
          <>
            Anonymous is the default display name when no name is provided. It is a posting style, not one shared person. Depending on the board's pseudonymity mode,
            5chan may still show per-post or per-reply user IDs to help readers follow a thread without revealing a chosen name.
          </>
        ),
      },
      {
        id: 'contribwhat',
        question: 'What is considered positive contribution?',
        answer: (
          <>
            Post on-topic material, source useful links, respect each board's rules, avoid spam, and help new boards build a real culture. Since boards are independent,
            what counts as a good contribution depends on the board.
          </>
        ),
      },
      {
        id: 'shitposting',
        question: 'What is low-quality posting?',
        answer: (
          <>
            Repeated spam, off-topic flooding, malicious links, impersonation, and challenge abuse make boards worse and may get you filtered, removed, or banned by that
            board.
          </>
        ),
      },
      {
        id: 'contribhow',
        question: 'How can I contribute to the project?',
        answer: (
          <>
            Use the software, run boards, report app bugs, open pull requests, improve documentation, build compatible clients, or help with Bitsocial infrastructure. The
            app source is on{' '}
            <a href='https://github.com/bitsocialnet/5chan' {...externalLinkProps}>
              GitHub
            </a>
            .
          </>
        ),
      },
      {
        id: 'donations',
        question: 'How can I support 5chan financially?',
        answer: PASS_DEPLOYMENT_ID ? (
          <>
            Buy a <Link to='/pass'>5chan Pass</Link>, which is on sale now. Running boards, improving the client, testing releases, and helping the Bitsocial ecosystem
            mature also help.
          </>
        ) : (
          <>
            5chan Pass is the planned supporter path, but it is not live yet. Until then, the most useful support is running boards, improving the client, testing
            releases, and helping the Bitsocial ecosystem mature.
          </>
        ),
      },
      {
        id: 'events',
        question: 'Does 5chan hold official events?',
        answer: (
          <>
            There is no formal global event program. If you want to host a meetup, panel, or board-specific event, make it clear that it is community-run unless the core
            project explicitly says otherwise.
          </>
        ),
      },
      {
        id: 'about',
        question: 'Where can I learn more?',
        answer: (
          <>
            Read the{' '}
            <a href='https://bitsocial.net/docs/' {...externalLinkProps}>
              Bitsocial docs
            </a>
            , the{' '}
            <a href='https://github.com/bitsocialnet/5chan' {...externalLinkProps}>
              5chan source repository
            </a>
            , and the app directory on{' '}
            <a href='https://bitsocial.net/projects?category=apps' {...externalLinkProps}>
              bitsocial.net
            </a>
            .
          </>
        ),
      },
    ],
  },
];

const FAQ = () => {
  const { hash } = useLocation();

  useEffect(() => {
    document.title = 'FAQ - 5chan';

    const anchorId = hash.startsWith('#') ? hash.slice(1) : '';
    const anchorElement = anchorId ? document.getElementById(anchorId) : null;
    if (anchorElement) {
      anchorElement.scrollIntoView();
      return;
    }

    window.scrollTo(0, 0);
  }, [hash]);

  return (
    <div className={styles.wrapper}>
      <div className={styles.content}>
        <HomeLogo />
        <div className={`${styles.box} ${styles.infoBox}`}>
          <div className={styles.boxBar}>
            <h2>Frequently Asked Questions</h2>
          </div>
          <div className={styles.boxContent}>
            Welcome to 5chan's <strong>F</strong>requently <strong>A</strong>sked <strong>Q</strong>uestions page. After reading the FAQ, be sure to familiarize yourself
            with the <Link to='/rules'>Rules</Link>!
          </div>
        </div>
        <div className={styles.columns}>
          <div className={`${styles.box} ${styles.leftBox}`}>
            <div className={styles.boxBar}>
              <h2>Questions</h2>
            </div>
            <div className={styles.boxContent}>
              <ul className={styles.list}>
                {FAQ_SECTIONS.map((section) => (
                  <li key={section.id}>
                    <strong>
                      <HashLink to={`#${section.id}`}>{section.title}</HashLink>
                    </strong>
                    <ul>
                      {section.items.map((item) => (
                        <li key={item.id}>
                          <HashLink to={`#${item.id}`}>{item.question}</HashLink>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className={styles.rightColumn}>
            {FAQ_SECTIONS.map((section) => (
              <section key={section.id} id={section.id} className={`${styles.box} ${styles.rightBox} ${styles.section}`} aria-labelledby={`${section.id}-heading`}>
                <div className={styles.boxBar}>
                  <h2 id={`${section.id}-heading`}>{section.title}</h2>
                </div>
                <div className={styles.boxContent}>
                  <dl>
                    {section.items.map((item, itemIndex) => (
                      <div key={item.id}>
                        <dt className={itemIndex === 0 ? styles.first : undefined} id={item.id}>
                          {item.question}
                        </dt>
                        <dd>{item.answer}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </section>
            ))}
          </div>
        </div>
        <HomeFooter />
      </div>
    </div>
  );
};

export default FAQ;
